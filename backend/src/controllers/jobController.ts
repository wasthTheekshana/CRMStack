import { Request, Response } from 'express';
import { validateNewJob } from '../lib/jobInput';
import { recordAudit, actorOf } from '../lib/audit';
import { findCompanyById, findOrCreateCompany } from '../models/companyModel';
import { findLeadById } from '../models/leadModel';
import { createNotification } from '../models/notificationModel';
import {
  ACTIONS, allowedActionsFor, applyAction, fieldsSetByAction, regularStageConfig, REGULAR_STAGES,
  JobAction, NotifyTarget,
} from '../lib/regularWorkflow';
import { canSeeJob } from '../lib/jobVisibility';
import { canViewPrice } from '../lib/pricing';
import { upsertConfig } from '../models/tenantConfigModel';
import { countAttachmentsByCategory } from '../models/attachmentModel';
import { countVersions } from '../models/priceModel';
import {
  countLeadsOutsideStages, findActiveOperationManagers, findActiveUserIdsByRole, findActiveUserWithRole,
  Job, findJobByLeadId, insertJobWithLead, updateJobState,
} from '../models/jobModel';

const INTAKE_STAGE  = 'Site Survey';
const INTAKE_STATUS = 'Pending BDC';

/** Best-effort in-app notification: a failure here must never break the user's action. */
export async function notifySafe(params: {
  tenantId: string; userId: string; type: string; title: string; body: string; link?: string;
}) {
  try { await createNotification(params); } catch (err) { console.error('[jobs] notify failed:', err); }
}

export function jobVisibleTo(req: Request, job: Job): boolean {
  return canSeeJob(req.user!.role, req.user!.userId, job);
}

export async function notifyTargets(job: Job, targets: NotifyTarget[], title: string, actorId: string) {
  for (const target of targets) {
    let ids: string[] = [];
    if (target === 'om') ids = [job.omId];
    else if (target === 'sales') ids = job.ownerId ? [job.ownerId] : [];
    else ids = await findActiveUserIdsByRole(job.tenantId, target);
    for (const userId of ids.filter((id) => id !== actorId)) {
      await notifySafe({
        tenantId: job.tenantId, userId, type: 'job_stage',
        title, body: `Job #${job.serialNo} needs your attention.`,
        link: `/?lead=${job.leadId}`,
      });
    }
  }
}

/** POST /api/jobs/:leadId/actions */
export async function actOnJob(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const { action, reason, qaNo, quotationSentAt, siteCode, agreementSignedAt, invoiced } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof action !== 'string' || !(ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({ error: 'Unknown action' });
      return;
    }
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const facts = {
      hasBdcAttachment: (await countAttachmentsByCategory(tenantId, job.leadId, 'bdc')) > 0,
      priceVersionCount: await countVersions(job.leadId, tenantId),
      invoiceRecorded: job.firstMonthInvoiced !== null,
    };
    const input = {
      role, userId,
      reason: typeof reason === 'string' ? reason : undefined,
      qaNo: typeof qaNo === 'string' ? qaNo : undefined,
      quotationSentAt: typeof quotationSentAt === 'string' ? quotationSentAt : undefined,
      siteCode: typeof siteCode === 'string' ? siteCode : undefined,
      agreementSignedAt: typeof agreementSignedAt === 'string' ? agreementSignedAt : undefined,
      invoiced: typeof invoiced === 'boolean' ? invoiced : undefined,
    };
    const before = { stage: job.stage, status: job.status, firstApproverId: job.firstApproverId };
    const result = applyAction(before, action as JobAction, input, facts);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const extra = fieldsSetByAction(action as JobAction, input, new Date(), before);
    let applied: boolean;
    try {
      applied = await updateJobState(job.leadId, tenantId, before, result.state, extra);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        res.status(400).json({ error: 'That site code is already used by another job' });
        return;
      }
      throw err;
    }
    if (!applied) {
      res.status(409).json({ error: 'This job was just updated by someone else. Reload and try again.' });
      return;
    }

    const actor = actorOf(req);
    const reasonText = input.reason?.trim() || null;
    const entries = [];
    if (before.stage !== result.state.stage) {
      entries.push({ ...actor, entityType: 'lead', entityId: job.leadId, action: 'status_change' as const,
        field: 'stage', oldValue: before.stage, newValue: result.state.stage, reason: reasonText });
    }
    if (before.status !== result.state.status) {
      entries.push({ ...actor, entityType: 'lead', entityId: job.leadId, action: 'status_change' as const,
        field: 'status', oldValue: before.status, newValue: result.state.status, reason: reasonText });
    }
    for (const field of ['site_code', 'agreement_signed_at', 'first_month_invoiced'] as const) {
      if (extra[field] !== undefined) {
        entries.push({ ...actor, entityType: 'lead', entityId: job.leadId, action: 'update' as const,
          field, oldValue: null, newValue: String(extra[field]), reason: null });
      }
    }
    void recordAudit(entries);
    void notifyTargets(job, result.notify, `Job #${job.serialNo}: ${result.state.status}`, userId);

    res.json({ stage: result.state.stage, status: result.state.status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/regular/seed-stages — admin only */
export async function seedRegularStages(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    if (role !== 'admin') {
      res.status(403).json({ error: 'Admin only' });
      return;
    }
    const force = (req.body as { force?: unknown } | undefined)?.force === true;
    const stray = await countLeadsOutsideStages(tenantId, REGULAR_STAGES);
    if (stray > 0 && !force) {
      res.status(409).json({
        error: `${stray} existing lead(s) are in other stages and would disappear from the board. Resend with { "force": true } to apply anyway.`,
        leadsOutsideStages: stray,
      });
      return;
    }
    await upsertConfig(tenantId, { salesStages: regularStageConfig() });
    void recordAudit({
      ...actorOf(req), entityType: 'config', entityId: null, action: 'update',
      field: 'salesStages', newValue: REGULAR_STAGES.join(', '),
    });
    res.json({ stages: regularStageConfig() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** GET /api/jobs/operation-managers — for the intake form's OM dropdown (sales and admin) */
export async function listOperationManagers(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    if (role !== 'sales' && role !== 'admin') {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    res.json(await findActiveOperationManagers(tenantId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/regular — sales and admin only */
export async function createRegularJob(req: Request, res: Response) {
  try {
    const { role, userId, tenantId, email } = req.user!;
    if (role !== 'sales' && role !== 'admin') {
      res.status(403).json({ error: 'Only Marketing / Sales can log an inquiry' });
      return;
    }
    const parsed = validateNewJob(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const input = parsed.value;

    const om = await findActiveUserWithRole(input.omId, tenantId, 'om');
    if (!om) {
      res.status(400).json({ error: 'omId must be an active Operation Manager in this workspace' });
      return;
    }

    let companyId: string | null = null;
    if (input.companyId) {
      const company = await findCompanyById(input.companyId, tenantId);
      if (!company) {
        res.status(400).json({ error: 'companyId not found' });
        return;
      }
      companyId = company.id;
    } else {
      companyId = (await findOrCreateCompany(tenantId, userId, input.companyName)).id;
    }

    const result = await insertJobWithLead({
      tenantId, ownerId: userId, ownerEmail: email, companyId, input,
      stage: INTAKE_STAGE, status: INTAKE_STATUS,
      leadLimit: req.tenant?.leadLimit ?? null,
    });
    if ('limitReached' in result) {
      res.status(403).json({
        error: 'LEAD_LIMIT_REACHED',
        message: `Your plan allows up to ${result.limit} leads. Please upgrade to add more.`,
        limit: result.limit,
      });
      return;
    }

    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: result.leadId, action: 'create',
      field: 'job', newValue: `Regular job #${result.serialNo}`,
    });
    void notifySafe({
      tenantId, userId: input.omId, type: 'job_assigned',
      title: `New inquiry #${result.serialNo}`,
      body: `${input.companyName} (${input.division}) — schedule the site inspection and prepare the BDC.`,
      link: `/?lead=${result.leadId}`,
    });
    res.status(201).json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** GET /api/jobs/:leadId */
export async function getJob(req: Request, res: Response) {
  try {
    const { tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    // 404, never 403, so a job's existence is not leaked to roles that cannot see it.
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const lead = await findLeadById(req.params.leadId, tenantId);
    const { role, userId } = req.user!;
    const state = { stage: job.stage, status: job.status, firstApproverId: job.firstApproverId };
    res.json({
      ...job,
      companyName: lead?.companyName ?? null,
      contacts: lead?.contacts ?? [],
      allowedActions: allowedActionsFor(state, role, userId, job.firstMonthInvoiced !== null),
      priceVisible: canViewPrice(role, job.stage),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
