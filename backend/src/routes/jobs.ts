import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { validateUUIDParam } from '../middleware/validateUUID';
import { createRegularJob, getJob, actOnJob, seedRegularStages } from '../controllers/jobController';

const router = Router();

router.post('/regular',             requireAuth, createRegularJob);
router.post('/regular/seed-stages', requireAuth, seedRegularStages);
router.post('/:leadId/actions',     requireAuth, validateUUIDParam('leadId'), actOnJob);
router.get('/:leadId',   requireAuth, validateUUIDParam('leadId'), getJob);

export default router;
