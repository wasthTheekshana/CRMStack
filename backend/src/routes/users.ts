import { Router, Request, Response, NextFunction } from 'express';
import { selfUpdateError } from '../lib/selfUpdate';
import { requireAuth, requireAdmin } from '../middleware/auth';
import {
  listUsers,
  listSalesUsers,
  getUser,
  createUserHandler,
  updateUserHandler,
} from '../controllers/userController';

const router = Router();

/** Admins may edit anyone; others only their own display name and password. */
function selfOrAdmin(req: Request, res: Response, next: NextFunction) {
  const denied = selfUpdateError(req.user!, req.params.id, req.body);
  if (denied) { res.status(403).json({ error: denied }); return; }
  next();
}

router.get('/',       requireAuth, requireAdmin, listUsers);
router.get('/sales',  requireAuth,               listSalesUsers);
router.get('/:id',    requireAuth,               getUser);
router.post('/',      requireAuth, requireAdmin, createUserHandler);
router.put('/:id',    requireAuth, selfOrAdmin,  updateUserHandler);

export default router;
