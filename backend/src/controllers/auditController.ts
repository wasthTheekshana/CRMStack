import { Request, Response } from 'express';
import { parseAuditQuery } from '../lib/audit';
import { listAuditRows } from '../models/auditModel';

/** GET /api/audit — admin-only, tenant-scoped, newest first */
export async function listAudit(req: Request, res: Response) {
  try {
    const filters = parseAuditQuery(req.query as Record<string, unknown>);
    const result = await listAuditRows(req.user!.tenantId, filters);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
