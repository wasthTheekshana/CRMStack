import { Request, Response } from 'express';
import { recordAudit, actorOf } from '../lib/audit';
import { canChangeRate, canEditPrice, canViewPrice, validateNewPrice } from '../lib/pricing';
import { applyAction } from '../lib/regularWorkflow';
import { findConfigByTenantId } from '../models/tenantConfigModel';
import { findJobByLeadId } from '../models/jobModel';
import { countVersions, insertNextVersion, listVersions } from '../models/priceModel';
import { jobRef } from '../lib/jobRef';
import { jobVisibleTo, notifyTargets } from './jobController';

/** GET /api/jobs/:leadId/prices — only roles that may see this job's price */
export async function listPrices(req: Request, res: Response) {
  try {
    const { role, tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    if (!canViewPrice(role, job.stage, job.track)) {
      res.status(403).json({ error: 'You cannot view prices for this job' });
      return;
    }
    res.json(await listVersions(job.leadId, tenantId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/:leadId/prices — controller / admin add a new rate version */
export async function addPrice(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    if (!job || !jobVisibleTo(req, job)) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    if (!canEditPrice(role)) {
      res.status(403).json({ error: 'You cannot add prices' });
      return;
    }

    const config = await findConfigByTenantId(tenantId);
    if (!canChangeRate({ role, userId, track: job.track, rateEditorId: config?.jobSettings.rateEditorId ?? null })) {
      res.status(403).json({ error: 'Only the designated rate editor can change rates on this job' });
      return;
    }
    const reasonIds = (config?.lookupLists.revisionReasons ?? []).map((r) => r.id);
    const count = await countVersions(job.leadId, tenantId);
    const parsed = validateNewPrice(req.body, count, reasonIds, role);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const before = { stage: job.stage, status: job.status, firstApproverId: job.firstApproverId };
    const result = applyAction(before, 'add_price', { role, userId }, { hasBdcAttachment: true, priceVersionCount: count, invoiceRecorded: job.firstMonthInvoiced !== null });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    // Re-approval (A2): a rate change after approval resets the approval state. The state check,
    // the reset and the insert happen in one transaction so a concurrent action cannot slip between.
    const stateChanged = before.stage !== result.state.stage || before.status !== result.state.status
      || before.firstApproverId !== result.state.firstApproverId;
    const inserted = await insertNextVersion({
      leadId: job.leadId, tenantId, userId, ...parsed.value, expected: before, next: result.state, role,
    });
    if ('conflict' in inserted) {
      res.status(409).json({ error: 'This job was just updated by someone else. Reload and try again.' });
      return;
    }
    if ('limitReached' in inserted) {
      res.status(409).json({ error: 'A job can have at most 10 price versions' });
      return;
    }
    if ('invalid' in inserted) {
      res.status(400).json({ error: inserted.invalid });
      return;
    }

    const actor = actorOf(req);
    void recordAudit([
      {
        ...actor, entityType: 'lead', entityId: job.leadId, action: 'update', field: 'price',
        oldValue: inserted.previousAmount == null ? null : String(inserted.previousAmount),
        newValue: String(inserted.version.amount), reason: parsed.value.reasonId ?? null,
      },
      ...(stateChanged ? [{
        ...actor, entityType: 'lead', entityId: job.leadId, action: 'status_change' as const,
        field: 'status', oldValue: before.status, newValue: result.state.status,
        reason: 'Price revised: re-approval required',
      }] : []),
    ]);
    void notifyTargets(job, result.notify, `Job ${jobRef(job.track, job.serialNo)}: price revised`, userId);

    res.status(201).json(inserted.version);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
