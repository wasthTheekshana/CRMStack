import { query } from '../config/db';

/** Number of price versions recorded for a lead (tenant-scoped). */
export async function countVersions(leadId: string, tenantId: string): Promise<number> {
  const r = await query(
    'SELECT COUNT(*)::int AS n FROM price_versions WHERE lead_id = $1 AND tenant_id = $2',
    [leadId, tenantId],
  );
  return r.rows[0].n as number;
}
