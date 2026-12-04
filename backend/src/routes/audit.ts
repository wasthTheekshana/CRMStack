import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { listAudit } from '../controllers/auditController';

const router = Router();

router.get('/', requireAuth, requireRole('admin'), listAudit);

export default router;
