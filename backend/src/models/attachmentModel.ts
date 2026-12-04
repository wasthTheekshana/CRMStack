import { query } from '../config/db';

export interface AttachmentRow {
  id:             string;
  leadId:         string;
  category:       string;
  filename:       string;
  storedName:     string;
  mimeType:       string | null;
  size:           number;
  uploadedBy:     string | null;
  uploadedByName: string | null;
  createdAt:      string;
}

const mapAttachment = (r: Record<string, unknown>): AttachmentRow => ({
  id:             r.id as string,
  leadId:         r.entity_id as string,
  category:       r.category as string,
  filename:       r.filename as string,
  storedName:     r.stored_name as string,
  mimeType:       (r.mime_type as string) ?? null,
  size:           r.size_bytes as number,
  uploadedBy:     (r.uploaded_by as string) ?? null,
  uploadedByName: (r.uploaded_by_name as string) ?? null,
  createdAt:      r.created_at as string,
});

/** Public shape returned to clients — never exposes the on-disk stored name. */
export const toClient = (a: AttachmentRow) => ({
  id: a.id, leadId: a.leadId, category: a.category, filename: a.filename,
  size: a.size, uploadedByName: a.uploadedByName, createdAt: a.createdAt,
});

export async function insertAttachment(data: {
  tenantId: string; leadId: string; category: string; filename: string; storedName: string;
  mimeType: string | null; size: number; uploadedBy: string; uploadedByName: string;
}): Promise<AttachmentRow> {
  const result = await query(
    `INSERT INTO attachments
       (tenant_id, entity_type, entity_id, category, filename, stored_name, mime_type, size_bytes, uploaded_by, uploaded_by_name)
     VALUES ($1, 'lead', $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [data.tenantId, data.leadId, data.category, data.filename, data.storedName,
     data.mimeType, data.size, data.uploadedBy, data.uploadedByName]
  );
  return mapAttachment(result.rows[0]);
}

export async function listAttachmentsForLead(tenantId: string, leadId: string): Promise<AttachmentRow[]> {
  const result = await query(
    `SELECT * FROM attachments
      WHERE tenant_id = $1 AND entity_type = 'lead' AND entity_id = $2
      ORDER BY created_at DESC`,
    [tenantId, leadId]
  );
  return result.rows.map(mapAttachment);
}

export async function countAttachmentsByCategory(
  tenantId: string, leadId: string, category: string,
): Promise<number> {
  const result = await query(
    `SELECT COUNT(*)::int AS n FROM attachments
      WHERE tenant_id = $1 AND entity_type = 'lead' AND entity_id = $2 AND category = $3`,
    [tenantId, leadId, category]
  );
  return result.rows[0].n as number;
}

export async function findAttachmentById(id: string, tenantId: string): Promise<AttachmentRow | null> {
  const result = await query('SELECT * FROM attachments WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  return result.rows[0] ? mapAttachment(result.rows[0]) : null;
}

export async function deleteAttachmentById(id: string, tenantId: string): Promise<void> {
  await query('DELETE FROM attachments WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
}
