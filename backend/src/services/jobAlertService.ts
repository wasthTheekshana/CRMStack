import { todayInColombo } from '../lib/dates';
import { query } from '../config/db';
import type { Role } from '../lib/permissions';
import { DEFAULT_ALERT_CONFIG, JobAlert, alertKindsFor, computeAlerts } from '../lib/jobReports';
import { findJobReportRows } from '../models/jobReportModel';
import { findConfigByTenantId } from '../models/tenantConfigModel';
import { findAllTenants } from '../models/tenantModel';
import { createNotification } from '../models/notificationModel';
import { sendJobAlertEmail } from './emailService';

const RECIPIENT_ROLES: Role[] = ['sales', 'admin', 'approver', 'gm', 'om', 'legal'];

interface Recipient { id: string; email: string; role: Role }

async function activeRecipients(tenantId: string): Promise<Recipient[]> {
  const r = await query(
    `SELECT id, email, role FROM users WHERE tenant_id = $1 AND is_active = TRUE AND role = ANY($2::text[])`,
    [tenantId, RECIPIENT_ROLES],
  );
  return r.rows.map((x) => ({ id: x.id as string, email: x.email as string, role: x.role as Role }));
}

/** True the first time this (job, kind, threshold) is seen; false when it was already delivered. */
async function claim(tenantId: string, a: JobAlert): Promise<boolean> {
  const r = await query(
    `INSERT INTO alert_log (tenant_id, lead_id, kind, bucket) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING RETURNING 1`,
    [tenantId, a.leadId, a.kind, a.bucket],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Deliver today's new job alerts for one tenant as in-app notifications and email.
 * Each threshold is delivered once per job. The OM only hears about their own jobs.
 */
export async function deliverJobAlerts(tenantId: string, today = todayInColombo()):
  Promise<{ alerts: number; notifications: number }> {
  const cfg = (await findConfigByTenantId(tenantId))?.alertConfig ?? DEFAULT_ALERT_CONFIG;
  const rows = await findJobReportRows(tenantId, '', 'admin');
  const omOf = new Map(rows.map((r) => [r.leadId, r.omId]));
  const recipients = await activeRecipients(tenantId);

  const fresh = new Map<string, JobAlert>();
  for (const role of RECIPIENT_ROLES) {
    for (const a of computeAlerts(rows, today, role, cfg)) fresh.set(`${a.leadId}|${a.kind}|${a.bucket}`, a);
  }

  let alerts = 0;
  let notifications = 0;
  for (const a of fresh.values()) {
    if (!(await claim(tenantId, a))) continue;
    alerts++;
    const title = `${a.severity === 'red' ? 'Urgent: ' : ''}Job ${a.ref} — ${a.message}`;
    for (const u of recipients) {
      if (!alertKindsFor(u.role).includes(a.kind)) continue;
      if (u.role === 'om' && omOf.get(a.leadId) !== u.id) continue;
      try {
        await createNotification({ tenantId, userId: u.id, type: 'job_alert', title, body: `${a.company}: ${a.message}`, link: `/?lead=${a.leadId}` });
        notifications++;
        if (process.env.SMTP_HOST) {
          await sendJobAlertEmail(u.email, title, `${a.company}\n${a.message}`).catch((err) =>
            console.error('[JobAlerts] email failed:', err));
        }
      } catch (err) {
        console.error('[JobAlerts] notify failed:', err);
      }
    }
  }
  return { alerts, notifications };
}

export async function deliverJobAlertsForAllTenants(): Promise<void> {
  try {
    for (const t of await findAllTenants()) {
      if (t.status === 'suspended') continue;
      const r = await deliverJobAlerts(t.id);
      if (r.alerts) console.log(`[JobAlerts] ${t.name}: ${r.alerts} new alerts, ${r.notifications} notifications`);
    }
  } catch (err) {
    console.error('[JobAlerts] run failed:', err);
  }
}
