import { Request, Response } from 'express';
import {
  findConfigByTenantId,
  upsertConfig,
  FieldConfig,
  DEFAULT_STAGES,
  DEFAULT_SOLUTIONS,
} from '../models/tenantConfigModel';
import { renameLeadStage, renameLeadSolution } from '../models/leadModel';
import { detectCircularRefs } from '../utils/formulaEngine';
import { recordAudit, diffFields, actorOf } from '../lib/audit';
import { validateLookupLists, DEFAULT_LOOKUP_LISTS } from '../lib/lookupLists';
import { validateAlertConfig, DEFAULT_ALERT_CONFIG } from '../lib/jobReports';
import { allStageConfig } from '../lib/regularWorkflow';

import { validateJobForms, DEFAULT_JOB_FORMS } from '../lib/jobForms';
import { findUserByIdInTenant } from '../models/userModel';
import { checkStageEdit } from '../lib/stageGuard';
const JOB_STAGE_NAMES =new Set(allStageConfig().map((s) => s.name));

// Config sections whose changes are written to the audit log.
const AUDITED_CONFIG_KEYS = [
  'salesStages', 'solutions', 'customFields', 'visibleFields',
  'fieldGroups', 'dashboardWidgets', 'coreFieldVisibility', 'branding', 'lookupLists', 'alertConfig', 'jobForms', 'jobSettings',
] as const;

/** GET /api/tenant/config — returns the config for the requesting tenant */
export async function getConfig(req: Request, res: Response) {
  try {
    const config = await findConfigByTenantId(req.user!.tenantId);

    // If no config row yet, return defaults so the frontend always gets something useful
    if (!config) {
      res.json({
        tenantId:             req.user!.tenantId,
        salesStages:          DEFAULT_STAGES,
        solutions:            DEFAULT_SOLUTIONS,
        customFields:         [],
        visibleFields:        {},
        fieldGroups:          [],
        dashboardWidgets:     [],
        coreFieldVisibility:  { probability: true },
        branding:             {},
        lookupLists:          DEFAULT_LOOKUP_LISTS,
        alertConfig:          DEFAULT_ALERT_CONFIG,
        jobForms:             DEFAULT_JOB_FORMS,
        jobSettings:          { rateEditorId: null },
      });
      return;
    }

    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** PUT /api/tenant/config — admin saves a full or partial config update */
export async function updateConfig(req: Request, res: Response) {
  const {
    salesStages, solutions, customFields, visibleFields,
    fieldGroups, dashboardWidgets, coreFieldVisibility, branding, lookupLists, alertConfig, jobForms, jobSettings,
  } = req.body;

  // Shape checks first: the validations below dereference these fields outside any try/catch, and
  // an uncaught throw in an async Express 4 handler is an unhandled rejection.
  const isPlainObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const invalidList = (v: unknown) => v != null && (!Array.isArray(v) || !v.every(isPlainObject));
  if (invalidList(salesStages) || invalidList(customFields) || invalidList(dashboardWidgets)) {
    res.status(400).json({ error: 'salesStages, customFields and dashboardWidgets must be arrays of objects' });
    return;
  }

  let alertConfigValue;
  if (alertConfig != null) {
    const checked = validateAlertConfig(alertConfig);
    if (!checked.ok) {
      res.status(400).json({ error: checked.error });
      return;
    }
    alertConfigValue = checked.value;
  }

  let jobFormsValue;
  if (jobForms != null) {
    const checked = validateJobForms(jobForms);
    if (!checked.ok) {
      res.status(400).json({ error: checked.error });
      return;
    }
    jobFormsValue = checked.value;
  }

  let jobSettingsValue;
  if (jobSettings != null) {
    const id = (jobSettings as { rateEditorId?: unknown }).rateEditorId;
    if (id !== null && id !== undefined && typeof id !== 'string') {
      res.status(400).json({ error: 'rateEditorId must be a user id or null' });
      return;
    }
    if (typeof id === 'string' && id) {
      const u = await findUserByIdInTenant(id, req.user!.tenantId);
      if (!u || !u.isActive || !['controller', 'sales', 'admin'].includes(String(u.role))) {
        res.status(400).json({ error: 'The rate editor must be an active controller, sales or admin user in this workspace' });
        return;
      }
    }
    jobSettingsValue = { rateEditorId: typeof id === 'string' && id ? id : null };
  }

  if (lookupLists != null) {
    const lookupError = validateLookupLists(lookupLists);
    if (lookupError) {
      res.status(400).json({ error: lookupError });
      return;
    }
  }

  // Validate that at least one stage is a Won stage (the job tracks have several: Awarded, Scheduled, Completed)
  if (salesStages != null) {
    const wonStages = (salesStages as { isWon?: boolean }[]).filter(s => s.isWon);
    if (wonStages.length < 1) {
      res.status(400).json({ error: 'At least one stage must be marked as a Won stage' });
      return;
    }
  }

  // Validate formula fields for circular references
  if (customFields != null) {
    const formulaFields = (customFields as FieldConfig[]).filter(
      (f: FieldConfig) => f.type === 'formula' && f.formula
    )
    if (formulaFields.length > 0) {
      let cycle: string[] | null
      try {
        cycle = detectCircularRefs(formulaFields)
      } catch {
        // e.g. a reference chain deep enough to overflow the recursive search
        res.status(400).json({ error: 'Formula references are too deeply nested' })
        return
      }
      if (cycle) {
        res.status(400).json({
          error: `Circular reference detected: ${cycle.join(' → ')}`
        })
        return
      }
    }
  }

  // Validate dashboardWidgets
  const VALID_WIDGET_TYPES = new Set(['sum', 'average', 'count', 'min', 'max', 'group_by'])
  const VALID_CHART_TYPES  = new Set(['number', 'bar', 'pie', 'table'])
  const VALID_ROLES        = new Set(['both', 'admin', 'sales'])

  if (Array.isArray(dashboardWidgets)) {
    for (const w of dashboardWidgets) {
      if (!VALID_WIDGET_TYPES.has(w.type)) {
        res.status(400).json({ error: `Invalid widget type: ${w.type}` })
        return
      }
      if (!VALID_CHART_TYPES.has(w.chart_type)) {
        res.status(400).json({ error: `Invalid chart type: ${w.chart_type}` })
        return
      }
      if (!VALID_ROLES.has(w.role)) {
        res.status(400).json({ error: `Invalid widget role: ${w.role}` })
        return
      }
      if (w.type !== 'count' && !w.field_id) {
        res.status(400).json({ error: `Widget "${w.name}" requires a field_id` })
        return
      }
      // A group_by widget without group_by_field falls into kpiController's scalar
      // branch at read time and returns {value} instead of an array — the frontend's
      // bar/pie/table renderers require an array, so it renders empty with no error.
      if (w.type === 'group_by' && !w.group_by_field) {
        res.status(400).json({ error: `Widget "${w.name}" requires a "Group By" field` })
        return
      }
    }
  }

  try {
    const tenantId = req.user!.tenantId;

    // Cascade stage renames to all leads before saving the new config
    if (salesStages != null) {
      const existing = await findConfigByTenantId(tenantId);
      const existingStages = existing?.salesStages ?? DEFAULT_STAGES;
      const existingMap = new Map(existingStages.map(s => [s.id, s.name]));
      // Validate the whole list first so a rejected save has not already renamed some leads.
      const blocked = checkStageEdit(existingStages, salesStages as { id: string; name: string }[], JOB_STAGE_NAMES);
      if (blocked) {
        res.status(400).json({ error: blocked });
        return;
      }
      for (const stage of salesStages as { id: string; name: string }[]) {
        const oldName = existingMap.get(stage.id);
        if (oldName != null && oldName !== stage.name) {
          await renameLeadStage(tenantId, oldName, stage.name);
        }
      }
    }

    // Cascade solution renames to all leads before saving the new config
    if (solutions != null) {
      const existing = await findConfigByTenantId(tenantId);
      const existingMap = new Map((existing?.solutions ?? DEFAULT_SOLUTIONS).map(s => [s.id, s.name]));
      for (const solution of solutions as { id: string; name: string }[]) {
        const oldName = existingMap.get(solution.id);
        if (oldName != null && oldName !== solution.name) {
          await renameLeadSolution(tenantId, oldName, solution.name);
        }
      }
    }

    const before = await findConfigByTenantId(tenantId);
    const config = await upsertConfig(tenantId, {
      salesStages, solutions, customFields, visibleFields,
      fieldGroups, dashboardWidgets, coreFieldVisibility, branding, lookupLists, alertConfig: alertConfigValue,
      jobForms: jobFormsValue, jobSettings: jobSettingsValue,
    });
    const clip = (v: string | null) => (v !== null && v.length > 2000 ? v.slice(0, 2000) : v);
    void recordAudit(
      diffFields((before ?? {}) as unknown as Record<string, unknown>, config as unknown as Record<string, unknown>, AUDITED_CONFIG_KEYS)
        .map((c) => ({
          ...actorOf(req), entityType: 'tenant_config', entityId: tenantId, action: 'update' as const,
          field: c.field, oldValue: clip(c.oldValue), newValue: clip(c.newValue),
        }))
    );
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
