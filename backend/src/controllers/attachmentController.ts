import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { findLeadById } from '../models/leadModel';
import { findJobByLeadId } from '../models/jobModel';
import { canSeeJob } from '../lib/jobVisibility';
import {
  insertAttachment, listAttachmentsForLead, findAttachmentById, deleteAttachmentById, toClient,
} from '../models/attachmentModel';
import {
  seesAllRecords, canViewAttachment, canUploadAttachment, isAttachmentCategory,
  AttachmentCategory, Role,
} from '../lib/permissions';
import {
  MAX_ATTACHMENT_BYTES, validateUpload, sanitizeFilename, resolveStoragePath,
} from '../lib/attachments';
import { recordAudit, actorOf } from '../lib/audit';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES } });

/** multer wrapper that turns its errors into clean JSON responses. */
export function uploadMiddleware(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) { next(); return; }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds 5 MB' });
      return;
    }
    res.status(400).json({ error: 'Invalid upload' });
  });
}

/** Same reach as the lead endpoints: admin sees all, everyone else only their own leads. */
/** Owner or admin as before; for a job lead, anyone who may see the job (controllers, OMs, ...). */
async function canReachLead(req: Request, leadId: string, ownerId: unknown): Promise<boolean> {
  const { role, userId, tenantId } = req.user!;
  if (seesAllRecords(role) || ownerId === userId) return true;
  const job = await findJobByLeadId(leadId, tenantId);
  return !!job && canSeeJob(role, userId, job);
}

export async function uploadAttachmentHandler(req: Request, res: Response) {
  try {
    const { tenantId, userId, role } = req.user!;
    const lead = await findLeadById(req.params.leadId, tenantId);
    if (!lead) { res.status(404).json({ error: 'Lead not found' }); return; }
    if (!(await canReachLead(req, lead.id as string, lead.ownerId))) { res.status(403).json({ error: 'Access denied' }); return; }

    const file = req.file;
    if (!file) { res.status(400).json({ error: 'No file uploaded' }); return; }

    const category = req.body?.category;
    const invalid = validateUpload(file, category);
    if (invalid) { res.status(400).json({ error: invalid }); return; }
    if (!canUploadAttachment(role as Role, category as AttachmentCategory)) {
      res.status(403).json({ error: 'Access denied' }); return;
    }

    const filename   = sanitizeFilename(file.originalname);
    const storedName = `${randomUUID()}${path.extname(filename).toLowerCase()}`;
    const target     = resolveStoragePath(tenantId, storedName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.buffer);

    let row;
    try {
      row = await insertAttachment({
        tenantId, leadId: lead.id as string, category: category as string, filename, storedName,
        mimeType: file.mimetype || null, size: file.size,
        uploadedBy: userId, uploadedByName: req.user!.email,
      });
    } catch (err) {
      await fs.unlink(target).catch(() => undefined);
      throw err;
    }

    void recordAudit({
      ...actorOf(req), entityType: 'attachment', entityId: row.id, action: 'upload',
      field: category as string, newValue: filename,
    });
    res.status(201).json(toClient(row));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function listAttachmentsHandler(req: Request, res: Response) {
  try {
    const { tenantId, role } = req.user!;
    const lead = await findLeadById(req.params.leadId, tenantId);
    if (!lead) { res.status(404).json({ error: 'Lead not found' }); return; }
    if (!(await canReachLead(req, lead.id as string, lead.ownerId))) { res.status(403).json({ error: 'Access denied' }); return; }

    const rows = await listAttachmentsForLead(tenantId, lead.id as string);
    res.json(
      rows
        .filter((a) => isAttachmentCategory(a.category) && canViewAttachment(role as Role, a.category))
        .map(toClient)
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function downloadAttachmentHandler(req: Request, res: Response) {
  try {
    const { tenantId, role } = req.user!;
    const a = await findAttachmentById(req.params.id, tenantId);
    if (!a) { res.status(404).json({ error: 'Attachment not found' }); return; }

    const lead = await findLeadById(a.leadId, tenantId);
    if (!lead) { res.status(404).json({ error: 'Attachment not found' }); return; }
    if (!(await canReachLead(req, lead.id as string, lead.ownerId))) { res.status(403).json({ error: 'Access denied' }); return; }
    if (!isAttachmentCategory(a.category) || !canViewAttachment(role as Role, a.category)) {
      res.status(403).json({ error: 'Access denied' }); return;
    }

    void recordAudit({
      ...actorOf(req), entityType: 'attachment', entityId: a.id, action: 'download',
      field: a.category, newValue: a.filename,
    });
    res.download(resolveStoragePath(tenantId, a.storedName), a.filename, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'File not found' });
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function deleteAttachmentHandler(req: Request, res: Response) {
  try {
    const { tenantId, userId, role } = req.user!;
    const a = await findAttachmentById(req.params.id, tenantId);
    if (!a) { res.status(404).json({ error: 'Attachment not found' }); return; }

    const lead = await findLeadById(a.leadId, tenantId);
    if (!lead) { res.status(404).json({ error: 'Attachment not found' }); return; }
    if (!(await canReachLead(req, lead.id as string, lead.ownerId))) { res.status(403).json({ error: 'Access denied' }); return; }

    const isAdmin = role === 'admin';
    const ownUpload = a.uploadedBy === userId
      && isAttachmentCategory(a.category) && canUploadAttachment(role as Role, a.category);
    if (!isAdmin && !ownUpload) { res.status(403).json({ error: 'Access denied' }); return; }

    await deleteAttachmentById(a.id, tenantId);
    await fs.unlink(resolveStoragePath(tenantId, a.storedName)).catch(() => undefined);

    void recordAudit({
      ...actorOf(req), entityType: 'attachment', entityId: a.id, action: 'delete',
      field: a.category, oldValue: a.filename,
    });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
