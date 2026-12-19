import { formatReferenceNo, jobNumberParts } from '../lib/jobNumbers';
import type { PoolClient } from 'pg';
import { pool, query } from '../config/db';
import type { NewJobInput } from '../lib/jobInput';
import { JobState, stageProbability } from '../lib/regularWorkflow';

type Db = Pick<PoolClient, 'query'>;

export const mapJob = (r: Record<string, unknown>) => ({
  leadId:          r.lead_id as string,
  tenantId:        r.tenant_id as string,
  track:           r.track as string,
  serialNo:        r.serial_no as number,
  division:        r.division as string,
  omId:            r.om_id as string,
  inquirySourceId: r.inquiry_source_id as string,
  stage:           r.stage as string,
  status:          r.status as string,
  firstApproverId: (r.first_approver_id as string | null) ?? null,
  qaNo:            (r.qa_no as string | null) ?? null,
  referenceNo:     (r.reference_no as string | null) ?? null,
  rejectReason:    (r.reject_reason as string | null) ?? null,
  lossReason:      (r.loss_reason as string | null) ?? null,
  bdcSubmittedAt:  r.bdc_submitted_at ?? null,
  quotationSentAt: r.quotation_sent_at ?? null,
  decidedAt:       r.decided_at ?? null,
  approvedAt:      r.approved_at ?? null,
  siteCode:        (r.site_code as string | null) ?? null,
  agreementSignedAt:  (r.agreement_signed_at as string | null) ?? null,
  agreementExpiresAt: (r.agreement_expires_at as string | null) ?? null,
  firstMonthInvoiced: typeof r.first_month_invoiced === 'boolean' ? r.first_month_invoiced : null,
  executionDate:   (r.execution_date as string | null) ?? null,
  targetMonth:     (r.target_month as string | null) ?? null,
  dueDate:         (r.due_date as string | null) ?? null,
  completedAt:     r.completed_at ?? null,
  company:         (r.company as string | null) ?? null,
  customerType:    (r.customer_type as string | null) ?? null,
  inspectedBy:     (r.inspected_by as string | null) ?? null,
  quotationPreparedBy: (r.quotation_prepared_by as string | null) ?? null,
  promotedBy:      (r.promoted_by as string | null) ?? null,
  comments:        (r.comments as string | null) ?? null,
  jobType:        (r.job_type as string | null) ?? null,
  advanceChequeAmount: r.advance_cheque_amount == null ? null : Number(r.advance_cheque_amount),
  paymentResponsibleBy: (r.payment_responsible_by as string | null) ?? null,
  quotationTaxStatus: (r.quotation_tax_status as string | null) ?? null,
  approvalRequestedAt: r.approval_requested_at ?? null,
  stageEnteredAt:  r.stage_entered_at ?? null,
  ownerId:        (r.owner_id as string | undefined),
});
export type Job = ReturnType<typeof mapJob>;

/** Atomic per-tenant, per-track serial number. Safe under concurrent creates. */
export async function nextSerial(tenantId: string, track: string, db: Db = pool): Promise<number> {
  const r = await db.query(
    `INSERT INTO job_counters (tenant_id, track, last_no) VALUES ($1, $2, 1)
     ON CONFLICT (tenant_id, track) DO UPDATE SET last_no = job_counters.last_no + 1
     RETURNING last_no`,
    [tenantId, track],
  );
  return r.rows[0].last_no as number;
}

export async function insertJobWithLead(p: {
  tenantId: string; ownerId: string; ownerEmail: string; companyId: string | null;
  input: NewJobInput; track: 'regular' | 'special' | 'petty'; stage: string; status: string; leadLimit: number | null;
  customFields?: Record<string, unknown>;
}): Promise<{ leadId: string; serialNo: number; referenceNo: string; jobNo: string | null } | { limitReached: true; limit: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [p.tenantId]);
    if (p.leadLimit != null) {
      const c = await client.query(
        'SELECT COUNT(*) FROM leads WHERE tenant_id = $1 AND is_deleted = FALSE', [p.tenantId]);
      if (parseInt(c.rows[0].count, 10) >= p.leadLimit) {
        await client.query('ROLLBACK');
        return { limitReached: true, limit: p.leadLimit };
      }
    }
    const contacts = [{
      id: 'c1', name: p.input.contactName, phone: p.input.contactPhone,
      email: p.input.contactEmail, isPrimary: true,
    }];
    const lead = await client.query(
      `INSERT INTO leads
         (company_name, company_id, solution, contacts, sales_stage, estimated_revenue,
          probability, owner_id, owner_email, tenant_id, custom_fields)
       VALUES ($1,$2,$3,$4,$5,0,$10,$6,$7,$8,$9::jsonb)
       RETURNING id`,
      [p.input.companyName, p.companyId, p.input.solution, JSON.stringify(contacts),
       p.stage, p.ownerId, p.ownerEmail, p.tenantId, JSON.stringify(p.customFields ?? {}), stageProbability(p.stage)],
    );
    const leadId = lead.rows[0].id as string;
    const serialNo = await nextSerial(p.tenantId, p.track, client);
    // AES's own numbers, assigned as the job starts (see lib/jobNumbers).
    const at = new Date();
    const series = jobNumberParts(p.track, at);
    const referenceNo = formatReferenceNo(p.track, at, await nextSerial(p.tenantId, series.refSeries, client));
    // The Job No. (QAE number) is typed in by the team, never generated: blank unless they enter one.
    const jobNo = p.input.jobNo ?? null;
    await client.query(
      `INSERT INTO lead_jobs
         (lead_id, tenant_id, track, serial_no, division, om_id, inquiry_source_id, stage, status,
          company, customer_type, inspected_by, quotation_prepared_by, promoted_by, job_type, payment_responsible_by, comments, reference_no, qa_no)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [leadId, p.tenantId, p.track, serialNo, p.input.division, p.input.omId,
       p.input.inquirySourceId, p.stage, p.status,
       p.input.company ?? null, p.input.customerType ?? null, p.input.inspectedBy ?? null,
       p.input.quotationPreparedBy ?? null, p.input.promotedBy ?? null,
       p.track === 'regular' ? (p.input.jobType ?? 'New Site') : null, p.input.paymentResponsibleBy ?? null,
       p.input.comments ?? null, referenceNo, jobNo],
    );
    await client.query('COMMIT');
    return { leadId, serialNo, referenceNo, jobNo };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function findJobByLeadId(leadId: string, tenantId: string): Promise<Job | null> {
  const r = await query(
    `SELECT j.*, l.owner_id,
            to_char(j.quotation_sent_at, 'YYYY-MM-DD') AS quotation_sent_at,
            to_char(j.agreement_signed_at, 'YYYY-MM-DD') AS agreement_signed_at,
            to_char(j.agreement_expires_at, 'YYYY-MM-DD') AS agreement_expires_at,
            to_char(j.execution_date, 'YYYY-MM-DD') AS execution_date,
            to_char(j.due_date, 'YYYY-MM-DD') AS due_date
       FROM lead_jobs j JOIN leads l ON l.id = j.lead_id
      WHERE j.lead_id = $1 AND j.tenant_id = $2 AND l.is_deleted = FALSE`,
    [leadId, tenantId],
  );
  return r.rows[0] ? mapJob(r.rows[0]) : null;
}

/**
 * Persist a state change plus any extra columns, and mirror the stage onto the lead.
 * Compare-and-set: the update only applies if the job is still in the `expected` state,
 * so two concurrent actions (e.g. both approvers at once) cannot both succeed.
 * Returns false when the job moved on in the meantime.
 */
export async function updateJobState(
  leadId: string, tenantId: string, expected: JobState, state: JobState,
  extra: Record<string, unknown> = {},
): Promise<boolean> {
  const allowed = [
    'qa_no', 'reject_reason', 'loss_reason', 'bdc_submitted_at', 'quotation_sent_at', 'decided_at',
    'approved_at', 'site_code', 'site_code_at', 'agreement_signed_at', 'agreement_expires_at',
    'first_month_invoiced', 'invoice_recorded_at',
    'execution_date', 'target_month', 'due_date', 'completed_at',
    'quotation_tax_status', 'approval_requested_at',
  ];
  const cols = Object.keys(extra).filter((k) => allowed.includes(k));
  // stage_entered_at restarts only when the stage changes (the right side reads the old row).
  const sets = ['stage = $3::varchar', 'status = $4', 'first_approver_id = $5', 'updated_at = NOW()',
    'stage_entered_at = CASE WHEN stage IS DISTINCT FROM $3::varchar THEN NOW() ELSE stage_entered_at END',
    ...cols.map((c, i) => `${c} = $${i + 9}`)];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE lead_jobs SET ${sets.join(', ')}
        WHERE lead_id = $1 AND tenant_id = $2
          AND stage = $6 AND status = $7 AND first_approver_id IS NOT DISTINCT FROM $8
          ${cols.includes('first_month_invoiced') ? 'AND first_month_invoiced IS NULL' : ''}`,
      [leadId, tenantId, state.stage, state.status, state.firstApproverId,
       expected.stage, expected.status, expected.firstApproverId, ...cols.map((c) => extra[c])],
    );
    if (upd.rowCount === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(
      'UPDATE leads SET sales_stage = $1, probability = $4, updated_at = NOW() WHERE id = $2 AND tenant_id = $3',
      [state.stage, leadId, tenantId, stageProbability(state.stage)],
    );
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function findActiveUserIdsByRole(tenantId: string, role: string): Promise<string[]> {
  const r = await query(
    'SELECT id FROM users WHERE tenant_id = $1 AND role = $2 AND is_active = TRUE',
    [tenantId, role],
  );
  return r.rows.map((x) => x.id as string);
}

export async function findActiveOperationManagers(tenantId: string): Promise<{ id: string; displayName: string }[]> {
  const r = await query(
    `SELECT id, display_name FROM users
      WHERE tenant_id = $1 AND role = 'om' AND is_active = TRUE ORDER BY display_name`,
    [tenantId],
  );
  return r.rows.map((x) => ({ id: x.id as string, displayName: x.display_name as string }));
}

export async function countLeadsOutsideStages(tenantId: string, stages: readonly string[]): Promise<number> {
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM leads
      WHERE tenant_id = $1 AND is_deleted = FALSE AND NOT (sales_stage = ANY($2::text[]))`,
    [tenantId, stages],
  );
  return r.rows[0].n as number;
}

export async function findActiveUserWithRole(userId: string, tenantId: string, role: string) {
  const r = await query(
    `SELECT id, display_name FROM users
      WHERE id = $1 AND tenant_id = $2 AND role = $3 AND is_active = TRUE`,
    [userId, tenantId, role],
  );
  return r.rows[0] ?? null;
}

export async function setJobInactiveReason(leadId: string, tenantId: string, reason: string): Promise<void> {
  await query('UPDATE lead_jobs SET inactive_reason = $3 WHERE lead_id = $1 AND tenant_id = $2', [leadId, tenantId, reason]);
}

/** Continue a yearly job-number series from a number already used outside the system. Never goes backwards. */
export async function raiseCounter(tenantId: string, series: string, lastNo: number): Promise<number> {
  const r = await query(
    `INSERT INTO job_counters (tenant_id, track, last_no) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, track) DO UPDATE SET last_no = GREATEST(job_counters.last_no, EXCLUDED.last_no)
     RETURNING last_no`,
    [tenantId, series, lastNo],
  );
  return r.rows[0].last_no as number;
}

/** Set or clear the typed Job No. (QAE number). */
export async function setJobQaNo(leadId: string, tenantId: string, jobNo: string | null): Promise<void> {
  await query('UPDATE lead_jobs SET qa_no = $3, updated_at = NOW() WHERE lead_id = $1 AND tenant_id = $2', [leadId, tenantId, jobNo]);
}

/** Move a job to another Operation Manager. False when someone else changed it first. */
export async function setJobOperationManager(leadId: string, tenantId: string, expectedOmId: string, omId: string): Promise<boolean> {
  const r = await query(
    'UPDATE lead_jobs SET om_id = $4, updated_at = NOW() WHERE lead_id = $1 AND tenant_id = $2 AND om_id = $3',
    [leadId, tenantId, expectedOmId, omId],
  );
  return (r.rowCount ?? 0) > 0;
}
