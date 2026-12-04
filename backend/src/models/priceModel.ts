import { pool, query } from '../config/db';
import { MAX_PRICE_VERSIONS } from '../lib/pricing';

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
 * Append the next version. Locks the lead row so concurrent adds get gap-free numbers,
 * and re-checks the cap inside the lock. Returns null when the cap was reached meanwhile.
 */
export async function insertNextVersion(p: {
  leadId: string; tenantId: string; userId: string;
  amount: number; reasonId?: string; notes?: string; clientRequestAt?: Date;
}): Promise<{ version: PriceVersion; previousAmount: number | null } | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM leads WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [p.leadId, p.tenantId]);
    const last = await client.query(
      `SELECT version_no, amount FROM price_versions
        WHERE lead_id = $1 AND tenant_id = $2 ORDER BY version_no DESC LIMIT 1`,
      [p.leadId, p.tenantId],
    );
    const count = last.rows[0] ? (last.rows[0].version_no as number) : 0;
    if (count >= MAX_PRICE_VERSIONS) {
      await client.query('ROLLBACK');
      return null;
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
