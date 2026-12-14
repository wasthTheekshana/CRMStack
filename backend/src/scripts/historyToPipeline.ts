/**
 * Creates a Pipeline job, in "On Hold", for every row of Job History, keeping AES's reference and job numbers.
 *   node dist/scripts/historyToPipeline.js aes            show what would be created
 *   node dist/scripts/historyToPipeline.js aes --apply    create it (running again adds only what is missing)
 *   node dist/scripts/historyToPipeline.js aes --undo     remove every job this script created
 */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { pool } from '../config/db';
import { findConfigByTenantId, upsertConfig } from '../models/tenantConfigModel';
import { allStageConfig } from '../lib/regularWorkflow';
import { DEFAULT_LOOKUP_LISTS, sourcesFor } from '../lib/lookupLists';
import { HOLD_STAGE, HOLD_STATUS } from '../lib/stageSetup';
import { mapHistorySource } from '../lib/jobHistory';
import {
  ImportTrack, SHEET_OMS, UNASSIGNED_OM, usernameFor, omUsername, jobDates, latestRate, refSeries, jobNoSeries,
} from '../lib/historyToJob';

dotenv.config();

interface Row {
  track: ImportTrack; year: number; sheet: string; date: string | null; ref_no: string | null; job_no: string | null;
  client: string; final_rate: string | null; rate1: string | null; rate2: string | null; source: string | null;
  promoted_by: string | null; job_type: string | null; company: string | null; opm: string | null;
  site_code: string | null; comments: string | null;
}

const num = (v: string | null) => (v === null ? null : Number(v));
const keyOf = (track: string, ref: string | null, no: string | null, client: string) =>
  [track, ref ?? '', no ?? '', client.trim().slice(0, 255).toLowerCase()].join('|');

async function main() {
  const [subdomain, flag] = process.argv.slice(2);
  if (!subdomain || (flag && flag !== '--apply' && flag !== '--undo')) {
    throw new Error('Usage: historyToPipeline <subdomain> [--apply | --undo]');
  }
  const tenant = (await pool.query('SELECT id FROM tenants WHERE subdomain = $1', [subdomain])).rows[0];
  if (!tenant) throw new Error(`No workspace with subdomain "${subdomain}"`);
  const tenantId = tenant.id as string;

  if (flag === '--undo') {
    // Prices and job records go with the lead (ON DELETE CASCADE).
    const gone = await pool.query(
      'DELETE FROM leads WHERE tenant_id = $1 AND id IN (SELECT lead_id FROM lead_jobs WHERE tenant_id = $1 AND from_history)',
      [tenantId],
    );
    console.log(`Removed ${gone.rowCount} jobs that came from the sheets, including any updates made to them.`);
    return;
  }

  const admin = (await pool.query(
    `SELECT id, email FROM users WHERE tenant_id = $1 AND role = 'admin' AND is_active ORDER BY created_at LIMIT 1`, [tenantId],
  )).rows[0];
  if (!admin) throw new Error('The workspace has no active admin to own the jobs');

  const rows = (await pool.query(
    `SELECT track, year, sheet, to_char(job_date, 'YYYY-MM-DD') AS date, ref_no, job_no, client, final_rate, rate1, rate2,
            source, promoted_by, job_type, company, opm, site_code, comments
       FROM job_history WHERE tenant_id = $1
      ORDER BY track, year, sheet, row_no`, [tenantId],
  )).rows as Row[];
  const dates = jobDates(rows);

  const have = new Set((await pool.query(
    `SELECT j.track, j.reference_no, j.qa_no, l.company_name FROM lead_jobs j JOIN leads l ON l.id = j.lead_id
      WHERE j.tenant_id = $1`, [tenantId],
  )).rows.map((r) => keyOf(r.track, r.reference_no, r.qa_no, r.company_name)));
  const todo = rows.map((r, i) => ({ r, date: dates[i] }))
    .filter(({ r }) => !have.has(keyOf(r.track, r.ref_no?.slice(0, 30) ?? null, r.job_no?.slice(0, 100) ?? null, r.client)));

  const perOm: Record<string, number> = {};
  for (const { r } of todo) perOm[omUsername(r.track, r.opm)] = (perOm[omUsername(r.track, r.opm)] ?? 0) + 1;
  console.log(`Job history rows: ${rows.length}. Already jobs: ${rows.length - todo.length}. To create: ${todo.length}.`);
  console.log('By Operation Manager:', perOm);
  if (flag !== '--apply') {
    console.log('Nothing changed. Run again with --apply to create them.');
    return;
  }

  const config = await findConfigByTenantId(tenantId);
  const lists = config?.lookupLists ?? DEFAULT_LOOKUP_LISTS;
  const client = await pool.connect();
  const newOms: string[] = [];
  try {
    await client.query('BEGIN');

    const omId: Record<string, string> = {};
    for (const name of [...SHEET_OMS, UNASSIGNED_OM]) {
      const username = usernameFor(name);
      let id = (await client.query('SELECT id FROM users WHERE tenant_id = $1 AND username = $2', [tenantId, username])).rows[0]?.id;
      if (!id) {
        // Nobody knows this password; an admin sets a real one before the person signs in.
        const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), 12);
        id = (await client.query(
          `INSERT INTO users (email, username, display_name, password_hash, role, tenant_id)
           VALUES ($1, $2, $3, $4, 'om', $5) RETURNING id`,
          [`${username}@${subdomain}.crmstack.site`, username, name, hash, tenantId],
        )).rows[0].id;
        newOms.push(name);
      }
      omId[username] = id as string;
    }

    const serial: Record<string, number> = {};
    for (const x of (await client.query(
      'SELECT track, MAX(serial_no) AS n FROM lead_jobs WHERE tenant_id = $1 GROUP BY track', [tenantId])).rows) {
      serial[x.track] = Number(x.n);
    }
    const highest = new Map<string, number>();
    const note = (s: { series: string; no: number } | null) => {
      if (s) highest.set(s.series, Math.max(highest.get(s.series) ?? 0, s.no));
    };
    const companies = new Map<string, string>();

    for (const { r, date } of todo) {
      const name = r.client.trim().slice(0, 255);
      let companyId = companies.get(name.toLowerCase());
      if (!companyId) {
        companyId = (await client.query(
          `INSERT INTO companies (tenant_id, owner_id, name) VALUES ($1, $2, $3)
           ON CONFLICT (tenant_id, owner_id, lower(name)) WHERE is_deleted = FALSE
           DO UPDATE SET updated_at = companies.updated_at RETURNING id`,
          [tenantId, admin.id, name],
        )).rows[0].id as string;
        companies.set(name.toLowerCase(), companyId);
      }
      // History keeps the sheet's spelling ("PERSONAL"); match it to the dropdown name.
      const sourceName = mapHistorySource(r.source, r.track);
      const source = sourcesFor(lists, r.track).find((s) => s.name === sourceName);
      const comments = [
        r.comments,
        r.site_code ? `Site code in the sheet: ${r.site_code}` : null,
        !source && r.source ? `Inquiry source in the sheet: ${r.source}` : null,
      ].filter(Boolean).join(' | ') || null;
      const at = `${date}T09:00:00+05:30`;

      const leadId = (await client.query(
        `INSERT INTO leads (company_name, company_id, solution, contacts, sales_stage, estimated_revenue,
                            probability, owner_id, owner_email, tenant_id, created_at, updated_at)
         VALUES ($1, $2, $3, '[]'::jsonb, $4, 0, 0, $5, $6, $7, $8, $8) RETURNING id`,
        [name, companyId, r.track === 'regular' ? 'Regular service' : 'Special job', HOLD_STAGE,
         admin.id, admin.email, tenantId, at],
      )).rows[0].id as string;

      serial[r.track] = (serial[r.track] ?? 0) + 1;
      await client.query(
        `INSERT INTO lead_jobs (lead_id, tenant_id, track, serial_no, division, om_id, inquiry_source_id, stage, status,
                                company, promoted_by, job_type, comments, reference_no, qa_no, from_history, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE,$16,$16)`,
        [leadId, tenantId, r.track, serial[r.track], r.track === 'regular' ? 'Janitorial' : 'Special Jobs',
         omId[omUsername(r.track, r.opm)], source?.id ?? '', HOLD_STAGE, HOLD_STATUS,
         r.company?.slice(0, 10) ?? null, r.promoted_by?.slice(0, 500) ?? null,
         r.track === 'regular' ? (/ongoing/i.test(r.job_type ?? '') ? 'Ongoing Site' : 'New Site') : null,
         comments, r.ref_no?.slice(0, 30) ?? null, r.job_no?.slice(0, 100) ?? null, at],
      );

      const amount = latestRate({ finalRate: num(r.final_rate), rate1: num(r.rate1), rate2: num(r.rate2) });
      if (amount !== null) {
        await client.query(
          `INSERT INTO price_versions (tenant_id, lead_id, version_no, amount, notes, created_by, created_at)
           VALUES ($1, $2, 1, $3, 'From the job sheet', $4, $5)`,
          [tenantId, leadId, amount, admin.id, at],
        );
      }
      note(refSeries(r.track, r.ref_no));
      note(jobNoSeries(r.track, r.job_no));
    }

    // New jobs carry on after the sheets, and after anything created here already.
    for (const [series, no] of [...highest, ...Object.entries(serial)]) {
      await client.query(
        `INSERT INTO job_counters (tenant_id, track, last_no) VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, track) DO UPDATE SET last_no = GREATEST(job_counters.last_no, EXCLUDED.last_no)`,
        [tenantId, series, no],
      );
    }
    await client.query('COMMIT');
    console.log(`Created ${todo.length} jobs in "${HOLD_STAGE}".`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await upsertConfig(tenantId, { salesStages: allStageConfig() });
  console.log('Pipeline stages set up.');
  if (newOms.length) console.log('New Operation Manager accounts (set a password for each):', newOms.join(', '));
}

main()
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; })
  .finally(() => pool.end());
