import { Router } from 'express';
import authRoutes          from './auth';
import userRoutes          from './users';
import leadRoutes          from './leads';
import taskRoutes          from './tasks';
import activityRoutes      from './activities';
import salesTargetRoutes   from './salesTargets';
import settingsRoutes      from './settings';
import kpiRoutes           from './kpis';
import tenantRoutes        from './tenants';
import tenantConfigRoutes  from './tenantConfig';
import superAdminRoutes    from './superAdmin';
import notificationRoutes  from './notifications';
import importRoutes        from './import';
import publicBrandingRoutes from './publicBranding';
import savedViewRoutes     from './savedViews';
import companyRoutes       from './companies';
import contactRoutes       from './contacts';
import auditRoutes         from './audit';
import attachmentRoutes    from './attachments';
import jobRoutes           from './jobs';

const router = Router();

router.use('/public/branding', publicBrandingRoutes);
router.use('/auth',          authRoutes);
router.use('/users',         userRoutes);
router.use('/',              attachmentRoutes); // /leads/:leadId/attachments, /attachments/:id — before /leads
router.use('/leads/import',  importRoutes);
router.use('/leads',         leadRoutes);
router.use('/tasks',         taskRoutes);
router.use('/activities',    activityRoutes);
router.use('/sales-targets', salesTargetRoutes);
router.use('/settings',      settingsRoutes);
router.use('/kpis',          kpiRoutes);
router.use('/tenants',       tenantRoutes);
router.use('/tenant/config', tenantConfigRoutes);
router.use('/super-admin',   superAdminRoutes);
router.use('/notifications', notificationRoutes);
router.use('/saved-views',   savedViewRoutes);
router.use('/companies',     companyRoutes);
router.use('/contacts',      contactRoutes);
router.use('/audit',         auditRoutes);
router.use('/jobs',          jobRoutes);

export default router;
