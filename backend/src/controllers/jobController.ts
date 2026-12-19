import { findTenantById } from '../models/tenantModel';
import { findConfigByTenantId } from '../models/tenantConfigModel';
import { Request, Response } from 'express';
import { validateNewJob, validateNewSpecialJob, cleanJobNo } from '../lib/jobInput';
import { jobRef } from '../lib/jobRef';
import { recordAudit, actorOf } from '../lib/audit';
import { findCompanyById, findOrCreateCompany } from '../models/companyModel';
import { settableStages, stageStatus } from '../lib/stageSetup';
import { formatJobNo, jobNumberParts } from '../lib/jobNumbers';
import { omChangeError } from '../lib/omChange';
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
import { sourcesFor, DEFAULT_LOOKUP_LISTS } from '../lib/lookupLists';
import { canChangeRate } from '../lib/pricing';
import { countAttachmentsByCategory } from '../models/attachmentModel';
import { countVersions } from '../models/priceModel';
import { findOmNames } from '../models/jobReportModel';
import {
  countLeadsOutsideStages, findActiveOperationManagers, findActiveUserIdsByRole, findActiveUserWithRole,
  Job, findJobByLeadId, insertJobWithLead, updateJobState, raiseCounter, setJobOperationManager, setJobQaNo,
} from '../models/jobModel';

type Track = 'regular' | 'special' | 'petty';
/** Where a new inquiry lands. Special jobs skip the site survey and go straight to costing by the Controllers. */
const INTAKE: Record<Track, { stage: string; status: string; label: string }> = {
  regular: { stage: 'Site Survey', status: 'Pending BDC', label: 'Regular' },
  special: { stage: 'Special Costing', status: 'Pending Costing', label: 'Special' },
  // Pest Control has its own stages: the specialists assess offline, then a Controller consolidates the costing.
  petty:   { stage: 'Pest Assessment', status: 'Pending Assessment', label: 'Pest Control' },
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

/**
 * POST /api/jobs/number-start: the last job number already used outside the system
 * (AES's job sheets), so the numbers created here continue after it.
 */
export async function setJobNumberStart(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    if (role !== 'admin') {
      res.status(403).json({ error: 'Admin only' });
      return;
    }
    const { series, lastNo } = (req.body ?? {}) as { series?: unknown; lastNo?: unknown };
    if (series !== 'regular' && series !== 'special') {
      res.status(400).json({ error: 'series must be regular or special' });
      return;
    }
    if (typeof lastNo !== 'number' || !Number.isInteger(lastNo) || lastNo < 0 || lastNo > 999999) {
      res.status(400).json({ error: 'lastNo must be a whole number from 0 to 999999' });
      return;
    }
    const at = new Date();
    const saved = await raiseCounter(tenantId, jobNumberParts(series, at).noSeries, lastNo);
    res.json({ lastNo: saved, next: formatJobNo(series, at, saved + 1) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/:leadId/operation-manager — admin moves a job to another Operation Manager. */
export async function changeOperationManager(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const omId = (req.body as { omId?: unknown } | undefined)?.omId;
    const refused = omChangeError(role, job.omId, omId);
    if (refused) {
      res.status(refused.status).json({ error: refused.error });
      return;
    }
    const next = omId as string;
    if (!(await findActiveUserWithRole(next, tenantId, 'om'))) {
      res.status(400).json({ error: 'omId must be an active Operation Manager in this workspace' });
      return;
    }
    const names = await findOmNames(tenantId, [job.omId, next]);
    const nameOf = (id: string) => names.find((n) => n.id === id)?.displayName ?? id;
    if (!(await setJobOperationManager(job.leadId, tenantId, job.omId, next))) {
      res.status(409).json({ error: 'This job was just updated by someone else. Reload and try again.' });
      return;
    }
    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: job.leadId, action: 'update',
      field: 'operation_manager', oldValue: nameOf(job.omId), newValue: nameOf(next),
    });
    void notifyTargets({ ...job, omId: next }, ['om'], `Job ${jobRef(job.track, job.serialNo)} is now assigned to you`, userId);
    res.json({ omId: next, omName: nameOf(next) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/:leadId/actions */
export async function actOnJob(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const { action, reason, qaNo, quotationSentAt, siteCode, agreementSignedAt, invoiced, executionDate, targetMonth, dueDate, remark, taxStatus } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof action !== 'string' || !(ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({ error: 'Unknown action' });
      return;
    }
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    if (taxStatus !== undefined && taxStatus !== 'Exclusive' && taxStatus !== 'Inclusive') {
      res.status(400).json({ error: 'taxStatus must be Exclusive or Inclusive' });
      return;
    }
    if (typeof remark === 'string' && remark.length > 1000) {
      res.status(400).json({ error: 'remark must be at most 1000 characters' });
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
    const now = new Date();
    const extra: Record<string, unknown> = { ...fieldsSetByAction(action as JobAction, input, now, before) };
    if (action === 'send_quotation' && typeof taxStatus === 'string') extra.quotation_tax_status = taxStatus;
    // The 2-day "rate not entered" alert counts from the moment the rate reached an approver.
    if (/Rate Approval$/.test(result.state.stage) && /^Pending (GM )?Approval$/.test(result.state.status)
      && before.stage !== result.state.stage) extra.approval_requested_at = now;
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
    const reasonText = input.reason?.trim() || (typeof remark === 'string' ? remark.trim() : '') || null;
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
    const sources = sourcesFor(config?.lookupLists ?? DEFAULT_LOOKUP_LISTS, track);
    if (!sources.some((s) => s.id === input.inquirySourceId)) {
      res.status(400).json({ error: `Choose an inquiry source from the ${intake.label} list` });
      return;
    }
    const extra =validateExtraValues(form.extra, (req.body as { extra?: unknown } | null)?.extra);
    if (!extra.ok) {
      res.status(400).json({ error: extra.error });
      return;
    }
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
      track, stage: intake.stage, status: intake.status, customFields: extra.value,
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
      field: 'job', newValue: `${intake.label} job ${jobRef(track, result.serialNo)} (${result.referenceNo}${result.jobNo ? `, ${result.jobNo}` : ''})`,
    });
    const newTitle = `New ${intake.label} inquiry ${jobRef(track, result.serialNo)}`;
    if (track === 'special') {
      // Special costing is done by the Controllers now (demo feedback), not the OM.
      const created = await findJobByLeadId(result.leadId, tenantId);
      if (created) void notifyTargets(created, ['controller'], newTitle, userId);
    } else {
      void notifySafe({
        tenantId, userId: input.omId, type: 'job_assigned', title: newTitle,
        body: track === 'petty'
          ? `${input.companyName} (${input.division}) — assess the site and submit the assessment.`
          : `${input.companyName} (${input.division}) — schedule the site inspection and prepare the BDC.`,
        link: `/?lead=${result.leadId}`,
      });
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
    const omName = (await findOmNames(tenantId, [job.omId]))[0]?.displayName ?? null;
    const inquirySourceName = sourcesFor(cfg?.lookupLists ?? DEFAULT_LOOKUP_LISTS, job.track as FormTrack)
      .find((s) => s.id === job.inquirySourceId)?.name ?? null;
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
      settableStages: settableStages(job.track, job.stage, role),
      omName,
      inquirySourceName,
      // Legacy Advance Cheque values are money: shown only where the price is (no longer collected).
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

/** POST /api/jobs/:leadId/job-no — type, change or clear the Job No. (QAE number). Free text, never generated. */
export async function setJobNumber(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    if (!['admin', 'sales', 'om', 'controller'].includes(role)) {
      res.status(403).json({ error: 'You cannot change the job number' });
      return;
    }
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const cleaned = cleanJobNo((req.body as { jobNo?: unknown } | undefined)?.jobNo);
    if (!cleaned.ok) {
      res.status(400).json({ error: cleaned.error });
      return;
    }
    await setJobQaNo(job.leadId, tenantId, cleaned.value);
    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: job.leadId, action: 'update',
      field: 'job_no', oldValue: job.qaNo ?? '', newValue: cleaned.value ?? '',
    });
    res.json({ jobNo: cleaned.value });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/:leadId/stage — say where a job loaded from the sheets really is (see lib/stageSetup). */
export async function setJobStage(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    const { stage } = (req.body ?? {}) as { stage?: unknown };
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    if (typeof stage !== 'string' || !settableStages(job.track, job.stage, role).includes(stage)) {
      res.status(400).json({ error: 'You cannot set this job to that stage' });
      return;
    }
    const before = { stage: job.stage, status: job.status, firstApproverId: job.firstApproverId };
    const state = { stage, status: stageStatus(stage)!, firstApproverId: null };
    // The "rate not entered" alert counts from the moment the rate reached an approver.
    const extra: Record<string, unknown> = /Rate Approval$/.test(stage) ? { approval_requested_at: new Date() } : {};
    if (!(await updateJobState(job.leadId, tenantId, before, state, extra))) {
      res.status(409).json({ error: 'This job was just updated by someone else. Reload and try again.' });
      return;
    }
    void recordAudit([{ ...actorOf(req), entityType: 'lead', entityId: job.leadId, action: 'status_change',
      field: 'stage', oldValue: before.stage, newValue: stage, reason: null }]);
    res.json({ stage: state.stage, status: state.status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
