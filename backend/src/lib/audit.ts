import type { Request } from 'express';
import { insertAuditRows, AuditInsert } from '../models/auditModel';

/** Who is acting, taken from the authenticated request (email stands in for a display name). */
export function actorOf(req: Request): { tenantId: string; userId: string; userName: string } {
  return { tenantId: req.user!.tenantId, userId: req.user!.userId, userName: req.user!.email };
}

export interface AuditEntry {
  tenantId:   string;
  userId:     string | null;
  userName:   string;
  entityType: string;
  entityId:   string | null;
  action:     'create' | 'update' | 'delete' | 'status_change' | 'upload' | 'download';
  field?:     string | null;
  oldValue?:  string | null;
  newValue?:  string | null;
  reason?:    string | null;
}

function stringify(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * Compare only the listed fields. Unlisted fields (e.g. password hashes)
 * can never reach the audit log through this helper.
 */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): { field: string; oldValue: string | null; newValue: string | null }[] {
  const changes: { field: string; oldValue: string | null; newValue: string | null }[] = [];
  for (const field of fields) {
    const oldValue = stringify(before[field]);
    const newValue = stringify(after[field]);
    if (oldValue !== newValue) changes.push({ field, oldValue, newValue });
  }
  return changes;
}

/**
 * Lead variant of diffFields. When a lead is linked to a company, its
 * displayed companyName is derived from the company record, so a differing
 * raw lead column is not a user change and must not be logged.
 */
export function diffLeadFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): { field: string; oldValue: string | null; newValue: string | null }[] {
  const linked = before.companyId != null && after.companyId != null;
  const effective = linked ? fields.filter((f) => f !== 'companyName') : fields;
  return diffFields(before, after, effective);
}

/**
 * Persist audit entries. Never throws: a failed audit write is logged but
 * must not break the user's action.
 */
export async function recordAudit(entry: AuditEntry | AuditEntry[]): Promise<void> {
  const entries = Array.isArray(entry) ? entry : [entry];
  if (entries.length === 0) return;
  const rows: AuditInsert[] = entries.map((e) => ({
    tenantId:   e.tenantId,
    userId:     e.userId,
    userName:   e.userName,
    entityType: e.entityType,
    entityId:   e.entityId,
    action:     e.action,
    field:      e.field ?? null,
    oldValue:   e.oldValue ?? null,
    newValue:   e.newValue ?? null,
    reason:     e.reason ?? null,
  }));
  try {
    await insertAuditRows(rows);
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}

export interface AuditQuery {
  entityType?: string;
  entityId?:   string;
  userId?:     string;
  from?:       Date;
  to?:         Date;
  limit:       number;
  offset:      number;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function date(v: unknown): Date | undefined {
  if (typeof v !== 'string') return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseAuditQuery(q: Record<string, unknown>): AuditQuery {
  const limitRaw  = parseInt(String(q.limit ?? ''), 10);
  const offsetRaw = parseInt(String(q.offset ?? ''), 10);
  const limit  = Number.isNaN(limitRaw)  ? 50 : Math.min(200, Math.max(1, limitRaw));
  const offset = Number.isNaN(offsetRaw) ? 0  : Math.max(0, offsetRaw);
  return {
    entityType: str(q.entityType),
    entityId:   str(q.entityId),
    userId:     str(q.userId),
    from:       date(q.from),
    to:         date(q.to),
    limit,
    offset,
  };
}
