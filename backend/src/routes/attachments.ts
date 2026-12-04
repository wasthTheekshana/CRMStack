import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { validateUUIDParam } from '../middleware/validateUUID';
import {
  uploadMiddleware, uploadAttachmentHandler, listAttachmentsHandler,
  downloadAttachmentHandler, deleteAttachmentHandler,
} from '../controllers/attachmentController';

const router = Router();

router.post('/leads/:leadId/attachments', requireAuth, validateUUIDParam('leadId'), uploadMiddleware, uploadAttachmentHandler);
router.get('/leads/:leadId/attachments',  requireAuth, validateUUIDParam('leadId'), listAttachmentsHandler);
router.get('/attachments/:id/download',   requireAuth, validateUUIDParam('id'),     downloadAttachmentHandler);
router.delete('/attachments/:id',         requireAuth, validateUUIDParam('id'),     deleteAttachmentHandler);

export default router;
