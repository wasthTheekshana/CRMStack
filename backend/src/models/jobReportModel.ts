import { query } from '../config/db';
import { visibleStages } from '../lib/jobVisibility';
import type { Role } from '../lib/permissions';
import type { JobReportRow } from '../lib/jobReports';

/**
 * Jobs a user may see, shaped for reports. The scope mirrors canSeeJob (lib/jobVisibility):
 * admin and sales see every job, an OM the jobs assigned to them, other roles their stages.
 * latest_amount is returned for every row; the caller must blank it where the viewer may not see prices.
 */
/** Display names for the Operation Managers a viewer's jobs are assigned to (for the overview filter). */
export async function findOmNames(tenantId: string, ids: string[]): Promise<{ id: string; displayName: string }[]> {
  if (ids.length === 0) return [];
  const r = await query(
    `SELECT id, display_name FROM users WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY display_name`,
    [tenantId, ids],
  );
  return r.rows.map((x) => ({ id: x.id as string, displayName: x.display_name as string }));
}

export async function findJobReportRows(tenantId: string, userId: string, role: Role): Promise<JobReportRow[]> {
  const params: unknown[] = [tenantId];
  let scope = '';
  if (role === 'om') {
    params.push(userId);
    scope = ' AND j.om_id = $2';
  } else if (role !== 'admin' && role !== 'sales') {
    params.push([...(visibleStages(role) ?? [])]);
    scope = ' AND j.stage = ANY($2::text[])';
  }
  const r = await query(
    `SELECT j.lead_id, j.track, j.serial_no, COALESCE(c.name, l.company_name) AS company_name,
            j.division, j.om_id, j.stage, j.status, j.site_code, j.target_month,
            to_char(j.quotation_sent_at, 'YYYY-MM-DD')    AS quotation_sent_at,
            to_char(j.agreement_signed_at, 'YYYY-MM-DD')  AS agreement_signed_at,
            to_char(j.agreement_expires_at, 'YYYY-MM-DD') AS agreement_expires_at,
            to_char(j.execution_date, 'YYYY-MM-DD')       AS execution_date,
            to_char(j.due_date, 'YYYY-MM-DD')             AS due_date,
            to_char(j.created_at, 'YYYY-MM-DD')           AS created_at,
            to_char(j.approval_requested_at, 'YYYY-MM-DD') AS approval_requested_at,
            to_char(j.stage_entered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS stage_entered_at,
            (SELECT p.amount FROM price_versions p
              WHERE p.lead_id = j.lead_id AND p.tenant_id = j.tenant_id
              ORDER BY p.version_no DESC LIMIT 1)         AS latest_amount
       FROM lead_jobs j
       JOIN leads l ON l.id = j.lead_id AND l.tenant_id = j.tenant_id
       LEFT JOIN companies c ON c.id = l.company_id AND c.tenant_id = l.tenant_id
      WHERE j.tenant_id = $1 AND l.is_deleted = FALSE${scope}
      ORDER BY j.created_at DESC`,
    params,
  );
  return r.rows.map((x) => ({
    leadId: x.lead_id, track: x.track, serialNo: x.serial_no, companyName: x.company_name,
    division: x.division, omId: x.om_id, stage: x.stage, status: x.status,
    quotationSentAt: x.quotation_sent_at, agreementSignedAt: x.agreement_signed_at,
    agreementExpiresAt: x.agreement_expires_at, siteCode: x.site_code,
    executionDate: x.execution_date, targetMonth: x.target_month, dueDate: x.due_date,
    createdAt: x.created_at, approvalRequestedAt: x.approval_requested_at ?? null, stageEnteredAt: x.stage_entered_at ?? null,
    latestAmount: x.latest_amount == null ? null : parseFloat(x.latest_amount),
  }));
}
