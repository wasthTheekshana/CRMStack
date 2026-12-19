import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { validateUUIDParam } from '../middleware/validateUUID';
import { listPrices, addPrice } from '../controllers/priceController';
import { createRegularJob, createSpecialJob, createPettyJob, getJob, actOnJob, seedRegularStages, setJobNumberStart, changeOperationManager, listOperationManagers, setJobStage, setJobNumber } from '../controllers/jobController';

import { listHistory, exportHistory, importHistory } from '../controllers/jobHistoryController';
import { getOverview, exportReport, runAlerts } from '../controllers/jobReportController';

const router = Router();

router.post('/alerts/run',        requireAuth, runAlerts);
router.get('/overview',             requireAuth, getOverview);
router.get('/history',              requireAuth, listHistory);
router.get('/history/export',       requireAuth, exportHistory);
router.post('/history/import',      requireAuth, importHistory);
router.get('/reports/:name',        requireAuth, exportReport);
router.get('/operation-managers',   requireAuth, listOperationManagers);
router.post('/regular',             requireAuth, createRegularJob);
router.post('/special',             requireAuth, createSpecialJob);
router.post('/petty',               requireAuth, createPettyJob);
router.post('/regular/seed-stages', requireAuth, seedRegularStages);
router.post('/number-start',        requireAuth, setJobNumberStart);
router.post('/:leadId/operation-manager', requireAuth, validateUUIDParam('leadId'), changeOperationManager);
router.post('/:leadId/job-no',       requireAuth, validateUUIDParam('leadId'), setJobNumber);
router.post('/:leadId/stage',       requireAuth, validateUUIDParam('leadId'), setJobStage);
router.post('/:leadId/actions',     requireAuth, validateUUIDParam('leadId'), actOnJob);
router.get('/:leadId/prices',       requireAuth, validateUUIDParam('leadId'), listPrices);
router.post('/:leadId/prices',      requireAuth, validateUUIDParam('leadId'), addPrice);
router.get('/:leadId',   requireAuth, validateUUIDParam('leadId'), getJob);

export default router;
