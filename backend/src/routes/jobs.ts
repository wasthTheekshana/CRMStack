import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { validateUUIDParam } from '../middleware/validateUUID';
import { createRegularJob, getJob } from '../controllers/jobController';

const router = Router();

router.post('/regular',  requireAuth, createRegularJob);
router.get('/:leadId',   requireAuth, validateUUIDParam('leadId'), getJob);

export default router;
