import { findTenantById } from '../models/tenantModel';
import { findConfigByTenantId } from '../models/tenantConfigModel';
import { Request, Response } from 'express';
import { validateNewJob, validateNewSpecialJob } from '../lib/jobInput';
import { jobRef } from '../lib/jobRef';
import { recordAudit, actorOf } from '../lib/audit';
import { findCompanyById, findOrCreateCompany } from '../models/companyModel';
import { findLeadById } from '../models/leadModel';
import { createNotification } from '../models/notificationModel';
import {
  ACTIONS, allowedActionsFor, applyAction, fieldsSetByAction, allStageConfig,
  JobAction, NotifyTarget,
} from '../lib/regularWorkflow';
import { canSeeJob } from '../lib/jobVisibility';
import { canViewPrice } from '../lib/pricing';
import { upsertConfig } from '../models/tenantConfigModel';
import { validateExtraValues, DEFAULT_JOB_FORMS, FormTrack } from '../lib/jobForms';
import { canChangeRate } from '../lib/pricing';
import { countAttachmentsByCategory } from '../models/attachmentModel';
import { countVersions } from '../models/priceModel';
import {
  countLeadsOutsideStages, findActiveOperationManagers, findActiveUserIdsByRole, findActiveUserWithRole,
  Job, findJobByLeadId, insertJobWithLead, updateJobState,
} from '../models/jobModel';

type Track = 'regular' | 'special' | 'petty';
/** Where a new inquiry lands. Special jobs skip the site survey and go straight to the OM's costing. */
const INTAKE: Record<Track, { stage: string; status: string; label: string }> = {
  regular: { stage: 'Site Survey', status: 'Pending BDC', label: 'Regular' },
  special: { stage: 'Special Costing', status: 'Pending Costing', label: 'Special' },
  // Pest Control follows the Special process exactly (same stages and rules); only the series and form differ.
  petty:   { stage: 'Special Costing', status: 'Pending Costing', label: 'Pest Control' },
};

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
        title, body: `Job ${jobRef(job.track, job.serialNo)} needs your attention.`,
        link: `/?lead=${job.leadId}`,
      });
    }
  }
}

/** POST /api/jobs/:leadId/actions */
export async function actOnJob(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const { action, reason, qaNo, quotationSentAt, siteCode, agreementSignedAt, invoiced, executionDate, targetMonth, dueDate } = (req.body ?? {}) as Record<string, unknown>;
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
      executionDate: typeof executionDate === 'string' ? executionDate : undefined,
      targetMonth: typeof targetMonth === 'string' ? targetMonth : undefined,
      dueDate: typeof dueDate === 'string' ? dueDate : undefined,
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
    for (const field of ['site_code', 'agreement_signed_at', 'first_month_invoiced', 'execution_date', 'target_month', 'due_date'] as const) {
      if (extra[field] !== undefined && extra[field] !== null) {
        entries.push({ ...actor, entityType: 'lead', entityId: job.leadId, action: 'update' as const,
          field, oldValue: null, newValue: String(extra[field]), reason: null });
      }
    }
    void recordAudit(entries);
    void notifyTargets(job, result.notify, `Job ${jobRef(job.track, job.serialNo)}: ${result.state.status}`, userId);

    res.json({ stage: result.state.stage, status: result.state.status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/regular/seed-stages — admin only. Seeds the board with the stages of every track. */
export async function seedRegularStages(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    if (role !== 'admin') {
      res.status(403).json({ error: 'Admin only' });
      return;
    }
    const force = (req.body as { force?: unknown } | undefined)?.force === true;
    const stages = allStageConfig();
    const stray = await countLeadsOutsideStages(tenantId, stages.map((st) => st.name));
    if (stray > 0 && !force) {
      res.status(409).json({
        error: `${stray} existing lead(s) are in other stages and would disappear from the board. Resend with { "force": true } to apply anyway.`,
        leadsOutsideStages: stray,
      });
      return;
    }
    await upsertConfig(tenantId, { salesStages: stages });
    void recordAudit({
      ...actorOf(req), entityType: 'config', entityId: null, action: 'update',
      field: 'salesStages', newValue: stages.map((st) => st.name).join(', '),
    });
    res.json({ stages });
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
export const createRegularJob = (req: Request, res: Response) => createJob(req, res, 'regular');

/** POST /api/jobs/special — sales and admin only */
export const createSpecialJob = (req: Request, res: Response) => createJob(req, res, 'special');

/** POST /api/jobs/petty — sales and admin only */
export const createPettyJob = (req: Request, res: Response) => createJob(req, res, 'petty');

async function createJob(req: Request, res: Response, track: Track) {
  try {
    const intake = INTAKE[track];
    const { role, userId, tenantId, email } = req.user!;
    if (role !== 'sales' && role !== 'admin') {
      res.status(403).json({ error: 'Only Marketing / Sales can log an inquiry' });
      return;
    }
    const config = await findConfigByTenantId(tenantId);
    const form = (config?.jobForms ?? DEFAULT_JOB_FORMS)[track];
    const parsed = track !== 'regular' ? validateNewSpecialJob(req.body, form.hidden) : validateNewJob(req.body, form.hidden);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const input = parsed.value;
    const extra = validateExtraValues(form.extra, (req.body as { extra?: unknown } | null)?.extra);
    if (!extra.ok) {
      res.status(400).json({ error: extra.error });
      return;
    }
    // Q1 (ruling): an Ongoing Site job skips the site visit and BDC and goes straight to costing.
    const ongoing = track === 'regular' && input.jobType === 'Ongoing Site';
    const start = ongoing ? { stage: 'Costing', status: 'Pending Costing' } : { stage: intake.stage, status: intake.status };

    const om = await findActiveUserWithRole(input.omId, tenantId, 'om');
    if (!om) {
      res.status(400).json({ error: 'omId must be an active Operation Manager in this workspace' });
      return;
    }

    let companyId: string | null = null;
    if (input.companyId) {
      // Companies belong to the user who created them; only admin may use any of them.
      const company = await findCompanyById(input.companyId, tenantId, role === 'admin' ? undefined : userId);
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
      track, stage: start.stage, status: start.status, customFields: extra.value,
      leadLimit: (await findTenantById(tenantId))?.leadLimit ?? null,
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
      field: 'job', newValue: `${intake.label} job ${jobRef(track, result.serialNo)}`,
    });
    void notifySafe({
      tenantId, userId: input.omId, type: 'job_assigned',
      title: `New ${intake.label} inquiry ${jobRef(track, result.serialNo)}`,
      body: track !== 'regular'
        ? `${input.companyName} (${input.division}) — enter the costing for this ${intake.label} job.`
        : ongoing
          ? `${input.companyName} (${input.division}) — ongoing site, no site visit needed. Controllers will cost it.`
          : `${input.companyName} (${input.division}) — schedule the site inspection and prepare the BDC.`,
      link: `/?lead=${result.leadId}`,
    });
    if (ongoing) {
      for (const id of await findActiveUserIdsByRole(tenantId, 'controller')) {
        void notifySafe({
          tenantId, userId: id, type: 'job_stage',
          title: `Ongoing Site job ${jobRef(track, result.serialNo)} is ready for costing`,
          body: `${input.companyName} (${input.division}) needs a price.`,
          link: `/?lead=${result.leadId}`,
        });
      }
    }
    res.status(201).json({ ...result, ref: jobRef(track, result.serialNo) });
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
    const cfg = await findConfigByTenantId(tenantId);
    const rateEditorId = cfg?.jobSettings.rateEditorId ?? null;
    const priceVisible = canViewPrice(role, job.stage, job.track);
    res.json({
      ...job,
      companyName: lead?.companyName ?? null,
      contacts: lead?.contacts ?? [],
      // A1: with a designated rate editor, other users are not offered the add-price action.
      allowedActions: allowedActionsFor(state, role, userId, job.firstMonthInvoiced !== null)
        .filter((a) => a !== 'add_price' || canChangeRate({ role, userId, track: job.track, rateEditorId })),
      priceVisible,
      // Advance Cheque Amount is money: shown only where the price is.
      advanceChequeAmount: priceVisible ? job.advanceChequeAmount : null,
      formFields: ((cfg?.jobForms ?? DEFAULT_JOB_FORMS)[job.track as FormTrack]?.extra ?? []).map((f) => ({
        id: f.id, label: f.label, type: f.type, value: ((lead?.customFields ?? {}) as Record<string, unknown>)[`jf_${f.id}`] ?? null,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
