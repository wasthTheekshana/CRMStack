import { Request, Response } from 'express';
import { seesAllRecords } from '../lib/permissions';
import { recordAudit, diffLeadFields, actorOf } from '../lib/audit';
import {
  findAllLeads,
  findDeletedLeads,
  findLeadById,
  getLeadOwnerId,
  createLead,
  updateLead,
  softDeleteLead,
  restoreLead,
  hardDeleteAllLeads,
} from '../models/leadModel';
import { findUserByIdInTenant } from '../models/userModel';
import { findJobByLeadId, setJobInactiveReason } from '../models/jobModel';
import { jobRef } from '../lib/jobRef';
import { notifySafe } from './jobController';
import { canSeeJob } from '../lib/jobVisibility';
import { lockedFieldChange } from '../lib/regularWorkflow';
import { canViewPrice } from '../lib/pricing';
import type { Role } from '../lib/permissions';
import { latestAmounts, listVersions } from '../models/priceModel';
import {
  notifyLeadAssigned,
  notifyLeadStageChanged,
  notifyLeadDeleted,
  notifyLeadRestored,
} from '../services/notificationService';
import { createActivity } from '../models/activityModel';
import { countActiveLeads, findTenantById } from '../models/tenantModel';
import { FieldConfig, findConfigByTenantId } from '../models/tenantConfigModel';
import { findCompanyById, findOrCreateCompany } from '../models/companyModel';
import { pool } from '../config/db';
import { evaluateFormula, topologicalSort } from '../utils/formulaEngine';

// Lead fields whose changes are written to the audit log (remarks / HO update live in customFields).
const AUDITED_LEAD_FIELDS = [
  'companyName', 'companyId', 'solution', 'salesStage', 'estimatedRevenue',
  'probability', 'position', 'ownerId', 'customFields',
] as const;

const MAX_STR      = 500;   // short fields: names, stages, emails
const MAX_TEXT     = 5000;  // free-text fields: remarks, hoUpdate
const MAX_CUSTOM_KEYS = 50;
const MAX_CUSTOM_VALUE_LEN = 1000;

function validateLeadFields(body: Record<string, unknown>): string | null {
  const shortFields = ['companyName', 'solution', 'salesStage', 'position', 'ownerEmail'] as const;
  for (const field of shortFields) {
    const val = body[field];
    if (typeof val === 'string' && val.length > MAX_STR) {
      return `${field} must be at most ${MAX_STR} characters`;
    }
  }

  for (const field of ['remarks', 'hoUpdate'] as const) {
    const val = body[field];
    if (typeof val === 'string' && val.length > MAX_TEXT) {
      return `${field} must be at most ${MAX_TEXT} characters`;
    }
  }

  if (body.customFields != null) {
    if (typeof body.customFields !== 'object' || Array.isArray(body.customFields)) {
      return 'customFields must be an object';
    }
    const cf = body.customFields as Record<string, unknown>;
    if (Object.keys(cf).length > MAX_CUSTOM_KEYS) {
      return `customFields must have at most ${MAX_CUSTOM_KEYS} keys`;
    }
    for (const [key, value] of Object.entries(cf)) {
      if (key.length > 100) return 'customFields key too long';
      if (typeof value === 'string' && value.length > MAX_CUSTOM_VALUE_LEN) {
        return `customFields value for "${key}" too long`;
      }
    }
  }

  return null; // valid
}

async function validateRequiredCustomFields(
  tenantId: string,
  customFields: Record<string, unknown>
): Promise<string | null> {
  const config = await findConfigByTenantId(tenantId)
  if (!config) return null
  for (const field of config.customFields) {
    if (!field.required) continue
    // Formula fields are computed server-side after validation runs (evaluateFormulaFields),
    // so they never have a value at this point — skip them here, not just client-side.
    if (field.type === 'formula') continue
    const value = customFields[field.id]
    const isEmpty =
      value == null ||
      (typeof value === 'string' && value.trim() === '') ||
      (field.type === 'checkbox' && value === false)
    if (isEmpty) {
      return `"${field.name}" is required`
    }
  }
  return null
}

async function evaluateFormulaFields(
  tenantId: string,
  customFields: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const config = await findConfigByTenantId(tenantId)
  if (!config) return customFields

  const formulaFields = config.customFields.filter(f => f.type === 'formula' && f.formula)
  if (formulaFields.length === 0) return customFields

  const sortedIds = topologicalSort(formulaFields)
  const result = { ...customFields }
  const numericValues: Record<string, number> = {}

  // Only fields declared as 'number' or 'formula' are valid formula inputs — otherwise
  // a text field that happens to hold a numeric-looking string (e.g. a reference number)
  // would silently leak into formula scope with no validation error.
  const numericFieldIds = new Set(
    config.customFields.filter(f => f.type === 'number' || f.type === 'formula').map(f => f.id)
  )
  for (const [key, val] of Object.entries(result)) {
    if (!numericFieldIds.has(key)) continue
    if (typeof val === 'number') numericValues[key] = val
    else if (typeof val === 'string' && !isNaN(Number(val)) && val.trim() !== '') numericValues[key] = Number(val)
  }

  // Evaluate formulas in topological order
  for (const fieldId of sortedIds) {
    const field = formulaFields.find(f => f.id === fieldId)
    if (!field?.formula) continue
    try {
      const value = evaluateFormula(field.formula, numericValues)
      result[fieldId] = value
      numericValues[fieldId] = value
    } catch {
      result[fieldId] = 0
    }
  }

  return result
}

function mapLegacyFieldsToCustom(body: Record<string, unknown>): Record<string, unknown> {
  const cf = (body.customFields as Record<string, unknown>) ?? {}
  const mapping: Record<string, string> = {
    imageCount: 'std_image_count',
    boxCount:   'std_box_count',
    remarks:    'std_remarks',
    hoUpdate:   'std_ho_update',
  }
  for (const [oldKey, newKey] of Object.entries(mapping)) {
    if (body[oldKey] !== undefined && cf[newKey] === undefined) {
      cf[newKey] = body[oldKey]
    }
  }
  return cf
}

/** The rate a job lead shows: its latest price version, or null when the viewer may not see prices. */
async function displayedRevenue(role: Role, tenantId: string, job: { leadId: string; stage: string; track: string }): Promise<number | null> {
  if (!canViewPrice(role, job.stage, job.track)) return null;
  return (await latestAmounts(tenantId, [job.leadId])).get(job.leadId) ?? 0;
}

export async function listLeads(req: Request, res: Response) {
  try {
    const { userId, tenantId, role } = req.user!;
    const leads = await findAllLeads(userId, tenantId, role);
    // Prices on job leads are hidden from roles that may not see them (defense in depth:
    // the amount is never stored on the lead, but nothing here should ever leak it).
    // Job leads show their latest rate (never stored on the lead), and only to roles allowed to see it.
    const latest = await latestAmounts(tenantId, leads.filter((l) => l.jobStage).map((l) => l.id as string));
    res.json(leads.map((l) => (l.jobStage
      ? { ...l, estimatedRevenue: canViewPrice(role, l.jobStage, l.jobTrack ?? undefined) ? (latest.get(l.id as string) ?? 0) : null }
      : l)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function listDeletedLeads(req: Request, res: Response) {
  try {
    const leads = await findDeletedLeads(req.user!.userId, req.user!.tenantId, req.user!.role === 'admin');
    res.json(leads);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function getLead(req: Request, res: Response) {
  try {
    const lead = await findLeadById(req.params.id, req.user!.tenantId);
    if (!lead) { res.status(404).json({ error: 'Lead not found' }); return; }
    const { role, userId, tenantId } = req.user!;
    const job = await findJobByLeadId(req.params.id, tenantId);
    if (job) {
      // 404 (not 403) so a job's existence is not leaked to roles that cannot see it.
      if (!canSeeJob(role, userId, job)) { res.status(404).json({ error: 'Lead not found' }); return; }
    } else if (!seesAllRecords(role) && lead.ownerId !== userId) {
      res.status(403).json({ error: 'Access denied' }); return;
    }
    res.json(job ? { ...lead, estimatedRevenue: await displayedRevenue(role, tenantId, job) } : lead);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function createLeadHandler(req: Request, res: Response) {
  const {
    companyName, companyId, solution, contacts, salesStage,
    estimatedRevenue, probability,
    position, ownerId, ownerEmail,
  } = req.body;

  if (!companyName || !solution || !salesStage) {
    res.status(400).json({ error: 'companyName, solution, salesStage required' });
    return;
  }

  const validationError = validateLeadFields(req.body);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }

  let actualOwnerId    = !seesAllRecords(req.user!.role) ? req.user!.userId : (ownerId || req.user!.userId);
  let actualOwnerEmail = !seesAllRecords(req.user!.role) ? req.user!.email  : (ownerEmail || req.user!.email);

  // An admin may assign the lead to another user, but only an active user of their own tenant.
  // The owner email is taken from that user, not from the request body.
  if (seesAllRecords(req.user!.role) && actualOwnerId !== req.user!.userId) {
    try {
      const owner = typeof actualOwnerId === 'string'
        ? await findUserByIdInTenant(actualOwnerId, req.user!.tenantId)
        : null
      if (!owner || !owner.isActive) {
        res.status(400).json({ error: 'ownerId must be an active user in your workspace' })
        return
      }
      actualOwnerId = owner.id
      actualOwnerEmail = owner.email
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Server error' })
      return
    }
  }

  if (companyId) {
    try {
      // Admins may attach a lead to any company in the tenant (same rule as updateLeadHandler);
      // reps are limited to their own companies.
      const isAdmin = req.user!.role === 'admin'
      const company = await findCompanyById(companyId, req.user!.tenantId, isAdmin ? undefined : actualOwnerId)
      if (!company) {
        res.status(400).json({ error: 'Invalid companyId' })
        return
      }
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Server error' })
      return
    }
  }

  try {
    // Map legacy field names into customFields for backward compat
    const mergedCf = mapLegacyFieldsToCustom(req.body)

    const cfError = await validateRequiredCustomFields(
      req.user!.tenantId,
      mergedCf
    )
    if (cfError) {
      res.status(400).json({ error: cfError })
      return
    }

    // Evaluate formula fields before persisting
    const cf = await evaluateFormulaFields(req.user!.tenantId, mergedCf)

    // Auto-create company record if only a name was provided (no existing company selected).
    // This ensures the Companies page stays populated for every lead.
    let resolvedCompanyId = companyId ?? null
    if (!resolvedCompanyId && companyName?.trim()) {
      const company = await findOrCreateCompany(req.user!.tenantId, actualOwnerId, companyName.trim())
      resolvedCompanyId = company.id
    }

    let lead
    // req.tenant is never populated on authenticated routes, so the plan limit is read from the
    // tenant row; otherwise the limit check below can never run.
    const leadLimit = (await findTenantById(req.user!.tenantId))?.leadLimit ?? null
    if (leadLimit != null) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // Advisory lock serializes concurrent lead creation per tenant
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [req.user!.tenantId])
        const countResult = await client.query(
          'SELECT COUNT(*) FROM leads WHERE tenant_id = $1 AND is_deleted = FALSE',
          [req.user!.tenantId]
        )
        const currentCount = parseInt(countResult.rows[0].count, 10)
        if (currentCount >= leadLimit) {
          await client.query('ROLLBACK')
          res.status(403).json({
            error: 'LEAD_LIMIT_REACHED',
            message: `Your plan allows up to ${leadLimit} leads. Please upgrade to add more.`,
            limit: leadLimit,
            current: currentCount,
          })
          return
        }
        const insertResult = await client.query(
          `INSERT INTO leads
             (company_name, company_id, solution, contacts, sales_stage,
              image_count, box_count, estimated_revenue, probability, remarks,
              ho_update, position, owner_id, owner_email, tenant_id, custom_fields)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING *`,
          [
            companyName, resolvedCompanyId, solution,
            JSON.stringify(contacts || []),
            salesStage,
            (cf['std_image_count'] as number) ?? 0,
            (cf['std_box_count'] as number) ?? 0,
            estimatedRevenue || 0, probability || 0,
            (cf['std_remarks'] as string) ?? '',
            (cf['std_ho_update'] as string) ?? '',
            position || null,
            actualOwnerId, actualOwnerEmail,
            req.user!.tenantId, JSON.stringify(cf),
          ]
        )
        await client.query('COMMIT')
        const { mapLead } = await import('../models/leadModel')
        lead = mapLead(insertResult.rows[0])
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      } finally {
        client.release()
      }
    } else {
      lead = await createLead({
        companyName,
        companyId:        resolvedCompanyId,
        solution,
        contacts:         contacts || [],
        salesStage,
        estimatedRevenue: estimatedRevenue || 0,
        probability:      probability || 0,
        position:         position || null,
        ownerId:          actualOwnerId,
        ownerEmail:       actualOwnerEmail,
        tenantId:         req.user!.tenantId,
        customFields:     cf,
      })
    }

    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: lead.id as string, action: 'create',
      field: 'companyName', newValue: lead.companyName as string,
    });
    void notifyLeadAssigned({
      tenantId:    req.user!.tenantId,
      assigneeId:  lead.ownerId as string,
      actorId:     req.user!.userId,
      companyName: lead.companyName as string,
    });
    res.status(201).json(lead);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function updateLeadHandler(req: Request, res: Response) {
  const {
    companyName, companyId, solution, contacts, salesStage,
    estimatedRevenue, probability,
    position, ownerId, ownerEmail,
  } = req.body;

  try {
    const existingLead = await findLeadById(req.params.id, req.user!.tenantId);
    if (!existingLead) { res.status(404).json({ error: 'Lead not found' }); return; }

    if (!seesAllRecords(req.user!.role) && existingLead.ownerId !== req.user!.userId) {
      res.status(403).json({ error: 'Access denied' }); return;
    }

    // Job leads: stage and price belong to the workflow, never to a generic edit.
    const existingJob = await findJobByLeadId(req.params.id, req.user!.tenantId);
    if (existingJob) {
      // The form echoes the displayed rate, so compare against that, not the (always zero) stored column.
      const shown = await displayedRevenue(req.user!.role, req.user!.tenantId, existingJob);
      const past = shown === null ? [] : (await listVersions(req.params.id, req.user!.tenantId)).map((v) => v.amount);
      const locked = lockedFieldChange({ ...existingLead, estimatedRevenue: shown ?? 0 }, { salesStage, estimatedRevenue: shown === null ? undefined : estimatedRevenue }, past);
      if (locked) { res.status(400).json({ error: locked }); return; }
    }

    // Non-admins cannot reassign lead ownership — silently ignore any ownerId/ownerEmail
    // they send (frontend always includes the full lead object, including current owner)
    let resolvedOwnerId    = req.user!.role === 'admin' ? ownerId    : undefined;
    let resolvedOwnerEmail = req.user!.role === 'admin' ? ownerEmail : undefined;

    // A changed owner must be an active user of the admin's own tenant; the email comes from that user.
    if (resolvedOwnerId !== undefined && resolvedOwnerId !== existingLead.ownerId) {
      const newOwner = typeof resolvedOwnerId === 'string'
        ? await findUserByIdInTenant(resolvedOwnerId, req.user!.tenantId)
        : null;
      if (!newOwner || !newOwner.isActive) {
        res.status(400).json({ error: 'ownerId must be an active user in your workspace' }); return;
      }
      resolvedOwnerId = newOwner.id;
      resolvedOwnerEmail = newOwner.email;
    }

    const validationError = validateLeadFields(req.body);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    // Map legacy field names into customFields for backward compat
    const incomingCf = mapLegacyFieldsToCustom(req.body)

    // Only enforce required custom fields when the client actually submits
    // customFields (i.e. the full edit form). Partial updates such as a Kanban
    // drag — which send only `position` or `salesStage` — must not be blocked
    // because a lead is missing a required custom-field value it never had.
    const hasCustomFields = req.body.customFields != null ||
      ['imageCount', 'boxCount', 'remarks', 'hoUpdate'].some(k => req.body[k] !== undefined)
    if (hasCustomFields) {
      const merged = {
        ...(existingLead.customFields as Record<string, unknown> ?? {}),
        ...incomingCf,
      }
      const cfError = await validateRequiredCustomFields(req.user!.tenantId, merged)
      if (cfError) {
        res.status(400).json({ error: cfError })
        return
      }
    }

    // Merge existing custom fields with incoming, then evaluate formulas
    let cf: Record<string, unknown> | undefined
    if (hasCustomFields) {
      const merged = {
        ...(existingLead.customFields as Record<string, unknown> ?? {}),
        ...incomingCf,
      }
      cf = await evaluateFormulaFields(req.user!.tenantId, merged)
    }

    if (companyId != null) {
      const isAdmin = req.user!.role === 'admin'
      const company = await findCompanyById(companyId, req.user!.tenantId, isAdmin ? undefined : req.user!.userId)
      if (!company) {
        res.status(400).json({ error: 'Invalid companyId' })
        return
      }
    }

    const lead = await updateLead(req.params.id, req.user!.tenantId, {
      companyName, companyId, solution, contacts, salesStage,
      // A job's rate lives in price_versions only; a generic edit must never write it onto the lead.
      estimatedRevenue: existingJob ? undefined : estimatedRevenue, probability, position,
      ownerId: resolvedOwnerId, ownerEmail: resolvedOwnerEmail,
      customFields: cf,
    });
    if (!lead) { res.status(404).json({ error: 'Lead not found' }); return; }

    void recordAudit(
      diffLeadFields(existingLead as Record<string, unknown>, lead as Record<string, unknown>, AUDITED_LEAD_FIELDS)
        .map((c) => ({
          ...actorOf(req), entityType: 'lead', entityId: lead.id as string,
          action: c.field === 'salesStage' ? 'status_change' as const : 'update' as const,
          field: c.field, oldValue: c.oldValue, newValue: c.newValue,
        }))
    );

    const newOwnerId = lead.ownerId   as string;
    const newStage   = lead.salesStage as string;
    const oldOwnerId = existingLead.ownerId   as string;
    const oldStage   = existingLead.salesStage as string;

    if (newOwnerId && newOwnerId !== oldOwnerId) {
      void notifyLeadAssigned({
        tenantId:    req.user!.tenantId,
        assigneeId:  newOwnerId,
        actorId:     req.user!.userId,
        companyName: lead.companyName as string,
      });
    }
    if (newStage && newStage !== oldStage) {
      void notifyLeadStageChanged({
        tenantId:    req.user!.tenantId,
        assigneeId:  newOwnerId,
        actorId:     req.user!.userId,
        companyName: lead.companyName as string,
        oldStage,
        newStage,
      });
      void createActivity({
        leadId:      lead.id as string,
        type:        'stage_change',
        description: `Stage changed: ${oldStage} → ${newStage}`,
        metadata:    null,
        ownerId:     req.user!.userId,
        tenantId:    req.user!.tenantId,
      });
    }

    res.json(existingJob ? { ...lead, estimatedRevenue: await displayedRevenue(req.user!.role, req.user!.tenantId, existingJob) } : lead);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

const MAX_REASON = 500;
type Job = NonNullable<Awaited<ReturnType<typeof findJobByLeadId>>>;

/** A job is never removed. An admin makes it inactive, which keeps its prices, files and history. */
async function makeJobInactive(req: Request, res: Response, job: Job) {
  const { tenantId, userId, role } = req.user!;
  if (role !== 'admin') {
    res.status(403).json({ error: 'Only an admin can make a job inactive' });
    return;
  }
  const raw = (req.body as { reason?: unknown } | undefined)?.reason;
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (!reason || reason.length > MAX_REASON) {
    res.status(400).json({ error: `A reason of up to ${MAX_REASON} characters is required` });
    return;
  }
  await softDeleteLead(job.leadId, tenantId);
  await setJobInactiveReason(job.leadId, tenantId, reason);
  void recordAudit({
    ...actorOf(req), entityType: 'lead', entityId: job.leadId, action: 'update',
    field: 'jobInactive', oldValue: 'false', newValue: 'true', reason,
  });
  if (job.ownerId && job.ownerId !== userId) {
    void notifySafe({
      tenantId, userId: job.ownerId, type: 'job_stage',
      title: `Job ${jobRef(job.track, job.serialNo)} made inactive`, body: reason,
    });
  }
  res.json({ success: true });
}

export async function deleteLeadHandler(req: Request, res: Response) {
  try {
    const job = await findJobByLeadId(req.params.id, req.user!.tenantId);
    if (job) { await makeJobInactive(req, res, job); return; }
    if (!seesAllRecords(req.user!.role)) {
      const existingOwnerId = await getLeadOwnerId(req.params.id, req.user!.tenantId);
      if (existingOwnerId !== req.user!.userId) { res.status(403).json({ error: 'Access denied' }); return; }
    }
    const existingLead = await findLeadById(req.params.id, req.user!.tenantId);
    await softDeleteLead(req.params.id, req.user!.tenantId);
    if (existingLead) {
      void recordAudit({
        ...actorOf(req), entityType: 'lead', entityId: existingLead.id as string, action: 'delete',
        field: 'companyName', oldValue: existingLead.companyName as string,
      });
      void notifyLeadDeleted({
        tenantId:    req.user!.tenantId,
        assigneeId:  existingLead.ownerId as string,
        actorId:     req.user!.userId,
        companyName: existingLead.companyName as string,
      });
    }
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function restoreLeadHandler(req: Request, res: Response) {
  try {
    const lead = await restoreLead(req.params.id, req.user!.tenantId);
    if (!lead) { res.status(404).json({ error: 'Lead not found' }); return; }
    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: lead.id as string, action: 'update',
      field: 'isDeleted', oldValue: 'true', newValue: 'false',
    });
    void notifyLeadRestored({
      tenantId:    req.user!.tenantId,
      assigneeId:  lead.ownerId as string,
      actorId:     req.user!.userId,
      companyName: lead.companyName as string,
    });
    res.json(lead);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function reassignLeadHandler(req: Request, res: Response) {
  const { id } = req.params;
  const { ownerId } = req.body;

  if (!ownerId) {
    res.status(400).json({ error: 'ownerId is required' }); return;
  }

  try {
    const existing = await findLeadById(id, req.user!.tenantId);
    if (!existing) {
      res.status(404).json({ error: 'Lead not found' }); return;
    }

    if (existing.ownerId === ownerId) {
      res.json(existing); return;
    }

    const newOwner = await findUserByIdInTenant(ownerId, req.user!.tenantId);
    if (!newOwner || !newOwner.isActive) {
      res.status(400).json({ error: 'Invalid owner: user not found or not in this tenant' }); return;
    }

    const updated = await updateLead(id, req.user!.tenantId, {
      ownerId:    newOwner.id    as string,
      ownerEmail: newOwner.email as string,
    });
    if (!updated) {
      res.status(404).json({ error: 'Lead not found' }); return;
    }

    void recordAudit({
      ...actorOf(req), entityType: 'lead', entityId: id, action: 'update',
      field: 'ownerId', oldValue: existing.ownerId as string, newValue: newOwner.id as string,
    });
    void notifyLeadAssigned({
      tenantId:    req.user!.tenantId,
      assigneeId:  newOwner.id  as string,
      actorId:     req.user!.userId,
      companyName: existing.companyName as string,
    });

    res.json(updated);
  } catch (err) {
    console.error('reassignLeadHandler error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function deleteAllLeadsHandler(req: Request, res: Response) {
  try {
    const count = await hardDeleteAllLeads(req.user!.tenantId);
    res.json({ deleted: count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function bulkUpdateLeads(req: Request, res: Response) {
  const { ids, update } = req.body as {
    ids:    string[]
    update: { salesStage?: string; ownerId?: string; ownerEmail?: string }
  }

  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ error: 'ids array required' })
    return
  }

  const MAX_BULK = 500
  if (ids.length > MAX_BULK) {
    res.status(400).json({ error: `Cannot bulk-process more than ${MAX_BULK} leads at once` })
    return
  }

  const ALLOWED_FIELDS = ['salesStage', 'ownerId', 'ownerEmail']
  const keys = Object.keys(update ?? {})
  if (keys.length === 0 || keys.some(k => !ALLOWED_FIELDS.includes(k))) {
    res.status(400).json({ error: 'update must contain only: salesStage, ownerId, ownerEmail' })
    return
  }

  if ((update.ownerId != null) !== (update.ownerEmail != null)) {
    res.status(400).json({ error: 'ownerId and ownerEmail must be provided together' })
    return
  }

  // Reassigning ownership is an admin-only action (mirrors PATCH /leads/:id/owner).
  // Non-admins must not be able to hand their leads to other users via bulk update.
  if (update.ownerId != null && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only admins can reassign lead ownership' })
    return
  }

  try {
    const { tenantId, userId, role } = req.user!

    if (update.ownerId != null) {
      const newOwner = await findUserByIdInTenant(update.ownerId, tenantId)
      if (!newOwner || !newOwner.isActive) {
        res.status(400).json({ error: 'Invalid ownerId: user not found or inactive in this tenant' })
        return
      }
    }

    const results: { id: string; ok: boolean }[] = []
    for (const id of ids) {
      const ownerId = await getLeadOwnerId(id, tenantId)
      if (!ownerId) { results.push({ id, ok: false }); continue }
      if (role !== 'admin' && ownerId !== userId) { results.push({ id, ok: false }); continue }
      // A job's stage is controlled by its workflow; skip job leads on a bulk stage move.
      if (update.salesStage !== undefined && await findJobByLeadId(id, tenantId)) {
        results.push({ id, ok: false }); continue
      }
      await updateLead(id, tenantId, update)
      results.push({ id, ok: true })
    }
    res.json({ results, updated: results.filter(r => r.ok).length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
}

export async function bulkDeleteLeads(req: Request, res: Response) {
  const { ids } = req.body as { ids: string[] }
  if (!Array.isArray(ids) || ids.length === 0) {
    res.status(400).json({ error: 'ids array required' })
    return
  }

  const MAX_BULK = 500
  if (ids.length > MAX_BULK) {
    res.status(400).json({ error: `Cannot bulk-process more than ${MAX_BULK} leads at once` })
    return
  }

  try {
    const { tenantId } = req.user!
    let deleted = 0
    let skippedJobs = 0
    for (const id of ids) {
      // A job needs its own reason, so it is made inactive one at a time.
      if (await findJobByLeadId(id, tenantId)) { skippedJobs++; continue }
      const ok = await softDeleteLead(id, tenantId)
      if (ok) deleted++
    }
    res.json({ deleted, skippedJobs })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Server error' })
  }
}
