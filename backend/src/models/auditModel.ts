import { query } from '../config/db';

export interface AuditInsert {
  tenantId:   string;
  userId:     string | null;
  userName:   string;
  entityType: string;
  entityId:   string | null;
  action:     string;
  field:      string | null;
  oldValue:   string | null;
  newValue:   string | null;
  reason:     string | null;
}

export interface AuditFilters {
  entityType?: string;
  entityId?:   string;
  userId?:     string;
  from?:       Date;
  to?:         Date;
  limit:       number;
  offset:      number;
}

export const mapAuditRow = (r: Record<string, unknown>) => ({
  id:         r.id,
  userId:     r.user_id,
  userName:   r.user_name,
  entityType: r.entity_type,
  entityId:   r.entity_id,
  action:     r.action,
  field:      r.field,
  oldValue:   r.old_value,
  newValue:   r.new_value,
  reason:     r.reason,
  createdAt:  r.created_at,
});

export async function insertAuditRows(rows: AuditInsert[]): Promise<void> {
  for (const r of rows) {
    await query(
      `INSERT INTO audit_log
         (tenant_id, user_id, user_name, entity_type, entity_id, action, field, old_value, new_value, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [r.tenantId, r.userId, r.userName, r.entityType, r.entityId, r.action, r.field, r.oldValue, r.newValue, r.reason]
    );
  }
}

export async function listAuditRows(tenantId: string, f: AuditFilters) {
  const where: string[] = ['tenant_id = $1'];
  const params: unknown[] = [tenantId];
  const add = (clause: string, value: unknown) => {
    params.push(value);
    where.push(clause.replace('?', `$${params.length}`));
  };
  if (f.entityType) add('entity_type = ?', f.entityType);
  if (f.entityId)   add('entity_id = ?',   f.entityId);
  if (f.userId)     add('user_id::text = ?', f.userId);
  if (f.from)       add('created_at >= ?', f.from);
  if (f.to)         add('created_at <= ?', f.to);
  const whereSql = where.join(' AND ');

  const countResult = await query(`SELECT COUNT(*) FROM audit_log WHERE ${whereSql}`, params);
  const total = parseInt(countResult.rows[0].count, 10);

  const listParams = [...params, f.limit, f.offset];
  const result = await query(
    `SELECT * FROM audit_log WHERE ${whereSql}
     ORDER BY created_at DESC, id DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return { items: result.rows.map(mapAuditRow), total };
}
