import { pool, query } from '../config/db';
import { MAX_PRICE_VERSIONS, versionPreconditionError } from '../lib/pricing';
import type { JobState } from '../lib/regularWorkflow';

export const mapPrice = (r: Record<string, unknown>) => ({
  id:              r.id as string,
  versionNo:       r.version_no as number,
  amount:          parseFloat(r.amount as string),
  reasonId:        (r.reason_id as string | null) ?? null,
  notes:           (r.notes as string | null) ?? null,
  clientRequestAt: r.client_request_at ?? null,
  createdBy:       r.created_by as string,
  createdAt:       r.created_at,
});
export type PriceVersion = ReturnType<typeof mapPrice>;

export async function listVersions(leadId: string, tenantId: string): Promise<PriceVersion[]> {
  const r = await query(
    'SELECT * FROM price_versions WHERE lead_id = $1 AND tenant_id = $2 ORDER BY version_no ASC',
    [leadId, tenantId],
  );
  return r.rows.map(mapPrice);
}

/**
 * Append the next version atomically with the job-state check and any state reset.
 * Locks the job row, so a concurrent action (e.g. the final approval) cannot slip
 * between "what state was the job in" and "insert the price". Also locks the lead
 * row for gap-free version numbers and re-checks the cap inside the lock.
 */
export async function insertNextVersion(p: {
  leadId: string; tenantId: string; userId: string;
  amount: number; reasonId?: string; notes?: string; clientRequestAt?: Date;
  expected: JobState; next: JobState; role?: string;
}): Promise<{ version: PriceVersion; previousAmount: number | null } | { conflict: true } | { limitReached: true } | { invalid: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await client.query(
      `SELECT stage, status, first_approver_id FROM lead_jobs
        WHERE lead_id = $1 AND tenant_id = $2 FOR UPDATE`,
      [p.leadId, p.tenantId],
    );
    const j = job.rows[0];
    if (!j || j.stage !== p.expected.stage || j.status !== p.expected.status
        || (j.first_approver_id ?? null) !== p.expected.firstApproverId) {
      await client.query('ROLLBACK');
      return { conflict: true };
    }
    await client.query('SELECT 1 FROM leads WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [p.leadId, p.tenantId]);
    const last = await client.query(
      `SELECT version_no, amount FROM price_versions
        WHERE lead_id = $1 AND tenant_id = $2 ORDER BY version_no DESC LIMIT 1`,
      [p.leadId, p.tenantId],
    );
    const count = last.rows[0] ? (last.rows[0].version_no as number) : 0;
    if (count >= MAX_PRICE_VERSIONS) {
      await client.query('ROLLBACK');
      return { limitReached: true };
    }
    const invalid = versionPreconditionError(count, p.reasonId, p.role);
    if (invalid) {
      await client.query('ROLLBACK');
      return { invalid };
    }
    const changed = p.expected.stage !== p.next.stage || p.expected.status !== p.next.status
      || p.expected.firstApproverId !== p.next.firstApproverId;
    if (changed) {
      await client.query(
        `UPDATE lead_jobs SET stage = $3, status = $4, first_approver_id = $5, updated_at = NOW(),
                approval_requested_at = CASE WHEN $3 LIKE '%Rate Approval' THEN NOW() ELSE approval_requested_at END
          WHERE lead_id = $1 AND tenant_id = $2`,
        [p.leadId, p.tenantId, p.next.stage, p.next.status, p.next.firstApproverId],
      );
      await client.query(
        'UPDATE leads SET sales_stage = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3',
        [p.next.stage, p.leadId, p.tenantId],
      );
    }
    const ins = await client.query(
      `INSERT INTO price_versions
         (tenant_id, lead_id, version_no, amount, reason_id, notes, client_request_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [p.tenantId, p.leadId, count + 1, p.amount, p.reasonId ?? null, p.notes ?? null,
       p.clientRequestAt ?? null, p.userId],
    );
    await client.query('COMMIT');
    return {
      version: mapPrice(ins.rows[0]),
      previousAmount: last.rows[0] ? parseFloat(last.rows[0].amount as string) : null,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Number of price versions recorded for a lead (tenant-scoped). */
export async function countVersions(leadId: string, tenantId: string): Promise<number> {
  const r = await query(
    'SELECT COUNT(*)::int AS n FROM price_versions WHERE lead_id = $1 AND tenant_id = $2',
    [leadId, tenantId],
  );
  return r.rows[0].n as number;
}

/** Latest rate per job lead (lead id -> amount). The caller decides who may see it. */
export async function latestAmounts(tenantId: string, leadIds: string[]): Promise<Map<string, number>> {
  if (leadIds.length === 0) return new Map();
  const r = await query(
    `SELECT DISTINCT ON (lead_id) lead_id, amount FROM price_versions
      WHERE tenant_id = $1 AND lead_id = ANY($2::uuid[])
      ORDER BY lead_id, version_no DESC`,
    [tenantId, leadIds],
  );
  return new Map(r.rows.map((x) => [x.lead_id as string, parseFloat(x.amount as string)]));
}
