import { Request, Response } from 'express';
import { pool, query } from '../config/db';
import { parseHistorySheet, sheetYear, mapHistorySource, HistoryRecord, HistoryTrack } from '../lib/jobHistory';
import { toXlsxBuffer } from '../lib/xlsxExport';
import { recordAudit, actorOf } from '../lib/audit';

/** Roles that may see past rates. The history holds prices, so it follows the price rule: never sales, OM or legal. */
const HISTORY_ROLES = ['admin', 'controller', 'approver', 'gm'];
const MAX_SHEETS = 30;
const MAX_ROWS_PER_SHEET = 3000;
const MAX_RECORDS = 10000;

const COLUMNS = [
  { key: 'year', label: 'Year' }, { key: 'sheet', label: 'Month' }, { key: 'date', label: 'Date' },
  { key: 'refNo', label: 'Reference No' }, { key: 'inqNo', label: 'Inquiry No' }, { key: 'jobNo', label: 'Job No' },
  { key: 'client', label: 'Client' }, { key: 'finalRate', label: 'Final rate' }, { key: 'rate1', label: '1st rate' },
  { key: 'rate2', label: '2nd rate' }, { key: 'source', label: 'Inquiry source' }, { key: 'promotedBy', label: 'Promoted by' },
  { key: 'jobType', label: 'Type of job' }, { key: 'company', label: 'Company' }, { key: 'quotationStatus', label: 'Quotation sent' },
  { key: 'opm', label: 'OPM' }, { key: 'confirmation', label: 'Job confirmation' }, { key: 'siteCode', label: 'Site code' },
  { key: 'comments', label: 'Comments' },
];

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function shape(r: Record<string, unknown>) {
  return {
    id: r.id, track: r.track, year: r.year, sheet: r.sheet, date: r.job_day, refNo: r.ref_no, inqNo: r.inq_no, jobNo: r.job_no,
    // Sheets spell sources their own way; show them as AES's dropdown names them.
    client: r.client, finalRate: num(r.final_rate), rate1: num(r.rate1), rate2: num(r.rate2),
    source: mapHistorySource(r.source as string | null, r.track as HistoryTrack),
    promotedBy: r.promoted_by, jobType: r.job_type, company: r.company, quotationStatus: r.quotation_status,
    opm: r.opm, confirmation: r.confirmation, siteCode: r.site_code, comments: r.comments,
  };
}

async function select(req: Request) {
  const { tenantId } = req.user!;
  const params: unknown[] = [tenantId];
  const where = ['tenant_id = $1'];
  const track = String(req.query.track ?? '');
  if (track === 'regular' || track === 'special') { params.push(track); where.push(`track = $${params.length}`); }
  const year = Number(req.query.year);
  if (Number.isInteger(year)) { params.push(year); where.push(`year = $${params.length}`); }
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  if (q) {
    params.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`);
    where.push(`(client ILIKE $${params.length} OR ref_no ILIKE $${params.length} OR job_no ILIKE $${params.length})`);
  }
  const r = await query(
    `SELECT *, to_char(job_date, 'YYYY-MM-DD') AS job_day FROM job_history WHERE ${where.join(' AND ')}
      ORDER BY year DESC, job_day NULLS LAST, row_no LIMIT 5000`,
    params,
  );
  return r.rows.map(shape);
}

/** GET /api/jobs/history */
export async function listHistory(req: Request, res: Response) {
  try {
    if (!HISTORY_ROLES.includes(req.user!.role)) { res.status(403).json({ error: 'Your role cannot view job history' }); return; }
    res.json({ rows: await select(req) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** GET /api/jobs/history/export — Excel */
export async function exportHistory(req: Request, res: Response) {
  try {
    if (!HISTORY_ROLES.includes(req.user!.role)) { res.status(403).json({ error: 'Your role cannot view job history' }); return; }
    const buf = toXlsxBuffer(COLUMNS, await select(req), 'Job history');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="job-history.xlsx"');
    res.send(buf);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/**
 * POST /api/jobs/history/import — admin only.
 * Body: { track, year, sheets: [{ name, rows: unknown[][] }] }. Replaces that track and year, so re-importing a
 * corrected file does not duplicate rows. History is read-only afterwards.
 */
export async function importHistory(req: Request, res: Response) {
  try {
    const { tenantId } = req.user!;
    if (req.user!.role !== 'admin') { res.status(403).json({ error: 'Admin only' }); return; }
    const { track, year, sheets } = (req.body ?? {}) as { track?: unknown; year?: unknown; sheets?: unknown };
    if (track !== 'regular' && track !== 'special') { res.status(400).json({ error: 'track must be regular or special' }); return; }
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) { res.status(400).json({ error: 'year must be a four digit year' }); return; }
    if (!Array.isArray(sheets) || sheets.length < 1 || sheets.length > MAX_SHEETS) { res.status(400).json({ error: `Send between 1 and ${MAX_SHEETS} sheets` }); return; }

    const records: HistoryRecord[] = [];
    // A sheet named "JAN-26" belongs to 2026 even inside a file labelled 2025, so each row carries its own year.
    const recordYears: number[] = [];
    for (const s of sheets as { name?: unknown; rows?: unknown }[]) {
      if (typeof s?.name !== 'string' || !Array.isArray(s.rows) || s.rows.length > MAX_ROWS_PER_SHEET) {
        res.status(400).json({ error: `Each sheet needs a name and at most ${MAX_ROWS_PER_SHEET} rows` }); return;
      }
      const parsedRows = parseHistorySheet(track as HistoryTrack, s.name, s.rows as unknown[][]);
      const sy = sheetYear(s.name, year);
      records.push(...parsedRows);
      recordYears.push(...parsedRows.map(() => sy));
    }
    if (records.length > MAX_RECORDS) { res.status(400).json({ error: `At most ${MAX_RECORDS} rows can be imported at once` }); return; }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Re-importing a corrected file replaces those years for this track instead of duplicating rows.
      await client.query('DELETE FROM job_history WHERE tenant_id = $1 AND track = $2 AND year = ANY($3::int[])',
        [tenantId, track, [...new Set([year, ...recordYears])]]);
      for (let i = 0; i < records.length; i += 200) {
        const chunk = records.slice(i, i + 200);
        const params: unknown[] = [];
        const values = chunk.map((r, k) => {
          const base = params.length;
          params.push(tenantId, r.track, recordYears[i + k], r.sheet, r.rowNo, r.date, r.refNo, r.inqNo, r.jobNo, r.client, r.finalRate, r.rate1, r.rate2,
            r.source, r.promotedBy, r.jobType, r.company, r.quotationStatus, r.opm, r.confirmation, r.siteCode, r.comments);
          return `(${Array.from({ length: 22 }, (_, k) => `$${base + k + 1}`).join(',')})`;
        });
        await client.query(
          `INSERT INTO job_history (tenant_id, track, year, sheet, row_no, job_date, ref_no, inq_no, job_no, client, final_rate, rate1, rate2,
             source, promoted_by, job_type, company, quotation_status, opm, confirmation, site_code, comments)
           VALUES ${values.join(',')}`,
          params,
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    void recordAudit({ ...actorOf(req), entityType: 'tenant_config', entityId: tenantId, action: 'update', field: 'job_history', newValue: `${track} ${year}: ${records.length} rows imported` });
    res.json({ imported: records.length, track, year });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
