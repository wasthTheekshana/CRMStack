import { Request, Response } from 'express';
import { validateNewJob } from '../lib/jobInput';
import { recordAudit, actorOf } from '../lib/audit';
import { findCompanyById, findOrCreateCompany } from '../models/companyModel';
import { findLeadById } from '../models/leadModel';
import { createNotification } from '../models/notificationModel';
import {
  findActiveUserWithRole, findJobByLeadId, insertJobWithLead,
} from '../models/jobModel';

const INTAKE_STAGE  = 'Site Survey';
const INTAKE_STATUS = 'Pending BDC';

/** Best-effort in-app notification: a failure here must never break the user's action. */
export async function notifySafe(params: {
  tenantId: string; userId: string; type: string; title: string; body: string; link?: string;
}) {
  try { await createNotification(params); } catch (err) { console.error('[jobs] notify failed:', err); }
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
    const { role, userId, tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.leadId, tenantId);
    // Interim visibility (replaced by canSeeJob in the visibility task). 404, never 403, so existence is not leaked.
    const visible = job && (role === 'admin' || job.ownerId === userId || job.omId === userId);
    if (!job || !visible) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const lead = await findLeadById(req.params.leadId, tenantId);
    res.json({ ...job, companyName: lead?.companyName ?? null, contacts: lead?.contacts ?? [] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
