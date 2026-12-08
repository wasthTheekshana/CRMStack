import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import {
  findAllUsers,
  findSalesUsers,
  findUserById,
  findUserByIdInTenant,
  mapUser,
} from '../models/userModel';
import { pool, query } from '../config/db';
import { isRole } from '../lib/permissions';
import { recordAudit, diffFields, actorOf } from '../lib/audit';
import {
  notifyTeamMemberAdded,
  notifyUserDeactivated,
} from '../services/notificationService';

export async function listUsers(req: Request, res: Response) {
  try {
    const users = await findAllUsers(req.user!.tenantId);
    res.json(users);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function listSalesUsers(req: Request, res: Response) {
  try {
    const users = await findSalesUsers(req.user!.tenantId);
    res.json(users);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function getUser(req: Request, res: Response) {
  try {
    // H7: scope to caller's tenant to prevent cross-tenant user enumeration
    const user = await findUserByIdInTenant(req.params.id, req.user!.tenantId);
    if (!user) { res.status(404).json({ error: 'User not found' }); return; }
    res.json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function createUserHandler(req: Request, res: Response) {
  const { email, username, displayName, password, role } = req.body;
  if (!email || !username || !displayName || !password) {
    res.status(400).json({ error: 'email, username, displayName, password required' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
    return;
  }
  if (role !== undefined && !isRole(role)) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }
  // Hash before acquiring the DB lock — bcrypt is CPU-bound, not DB-bound
  const passwordHash = await bcrypt.hash(password, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock tenant row so concurrent requests can't both pass the seat check
    const tenantResult = await client.query(
      'SELECT plan, user_limit FROM tenants WHERE id = $1 FOR UPDATE',
      [req.user!.tenantId]
    );
    if (!tenantResult.rows[0]) {
      await client.query('ROLLBACK');
      res.status(500).json({ error: 'Tenant not found' });
      return;
    }
    const { plan, user_limit } = tenantResult.rows[0];
    if (plan !== 'enterprise') {
      const countResult = await client.query(
        'SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND is_active = TRUE',
        [req.user!.tenantId]
      );
      const currentCount = parseInt(countResult.rows[0].count, 10);
      if (currentCount >= user_limit) {
        await client.query('ROLLBACK');
        res.status(403).json({
          error: 'USER_LIMIT_REACHED',
          message: `Your plan allows ${user_limit} users. Contact support to add more licences.`,
          currentCount,
          limit: user_limit,
        });
        return;
      }
    }
    const insertResult = await client.query(
      `INSERT INTO users (email, username, display_name, password_hash, role, tenant_id)
       VALUES ($1, LOWER($2), $3, $4, $5, $6)
       RETURNING id, email, username, display_name, role, is_active, tenant_id, created_at`,
      [email, username, displayName, passwordHash, role || 'sales', req.user!.tenantId]
    );
    const createdUser = mapUser(insertResult.rows[0]);
    await client.query('COMMIT');

    void recordAudit([
      { ...actorOf(req), entityType: 'user', entityId: createdUser.id as string, action: 'create', field: 'email', newValue: createdUser.email as string },
      { ...actorOf(req), entityType: 'user', entityId: createdUser.id as string, action: 'create', field: 'role',  newValue: createdUser.role as string },
    ]);

    const adminResult = await query(
      `SELECT id FROM users WHERE tenant_id = $1 AND role = 'admin' AND is_active = TRUE`,
      [req.user!.tenantId]
    );
    const adminIds = adminResult.rows.map((r: { id: string }) => r.id);
    void notifyTeamMemberAdded({
      tenantId:     req.user!.tenantId,
      adminIds,
      newUserName:  createdUser.displayName as string,
      newUserEmail: createdUser.email as string,
    });

    res.status(201).json(createdUser);
  } catch (err: unknown) {
    await client.query('ROLLBACK');
    const pg = err as { code?: string };
    if (pg.code === '23505') { res.status(409).json({ error: 'Email or username already exists' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
}

export async function updateUserHandler(req: Request, res: Response) {
  const { displayName, email, role, isActive, password, currentPassword } = req.body;
  if (password !== undefined && (typeof password !== 'string' || password.length < 8 || password.length > 128)) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
    return;
  }
  if (role !== undefined && role !== null && !isRole(role)) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }
  // Changing your own password requires proof of the current one, so a hijacked or unattended
  // session cannot silently take over the account. (An admin resetting someone else's password
  // is a separate, intentional admin action and does not need the target's current password.)
  if (password) {
    try {
      // Compare the id the database returns, never the URL text: Postgres accepts the same UUID in
      // upper case or without hyphens, which would slip past a string comparison.
      const target = (await query('SELECT id, password_hash FROM users WHERE id = $1 AND tenant_id = $2', [req.params.id, req.user!.tenantId])).rows[0];
      if (target?.id === req.user!.userId) {
        if (typeof currentPassword !== 'string' || !currentPassword) {
          res.status(400).json({ error: 'Current password is required to change your password' });
          return;
        }
        if (!(await bcrypt.compare(currentPassword, target.password_hash as string))) {
          res.status(401).json({ error: 'Current password is incorrect' });
          return;
        }
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
      return;
    }
  }
  // Hash before acquiring the DB lock — bcrypt is CPU-bound, not DB-bound
  const passwordHash = password ? await bcrypt.hash(password, 10) : null;
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch (err) {
    console.error(err);
    res.status(503).json({ error: 'Service temporarily unavailable' });
    return;
  }
  try {
    await client.query('BEGIN');
    // Verify target user exists and belongs to the requester's tenant
    const userResult = await client.query(
      'SELECT id, is_active, tenant_id, role, email, display_name FROM users WHERE id = $1',
      [req.params.id]
    );
    if (!userResult.rows[0]) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const targetUser = userResult.rows[0];
    if (targetUser.tenant_id !== req.user!.tenantId) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    // Seat limit check — only when re-activating a currently-inactive user
    if (isActive === true && !targetUser.is_active) {
      const tenantResult = await client.query(
        'SELECT plan, user_limit FROM tenants WHERE id = $1 FOR UPDATE',
        [req.user!.tenantId]
      );
      const { plan, user_limit } = tenantResult.rows[0];
      if (plan !== 'enterprise') {
        const countResult = await client.query(
          'SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND is_active = TRUE',
          [req.user!.tenantId]
        );
        const currentCount = parseInt(countResult.rows[0].count, 10);
        if (currentCount >= user_limit) {
          await client.query('ROLLBACK');
          res.status(403).json({
            error: 'USER_LIMIT_REACHED',
            message: `Your plan allows ${user_limit} users. Contact support to add more licences.`,
            currentCount,
            limit: user_limit,
          });
          return;
        }
      }
    }
    // Check email uniqueness within tenant (excluding current user)
    if (email) {
      const emailCheck = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND tenant_id = $2 AND id != $3',
        [email, req.user!.tenantId, req.params.id]
      );
      if (emailCheck.rows.length > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Email already in use' });
        return;
      }
    }
    if (passwordHash) {
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, req.params.id]);
      // A password set by an admin must also invalidate any outstanding reset link, otherwise
      // someone holding an older link could overwrite the credential that was just set.
      await client.query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL', [req.params.id]);
    }
    const updateResult = await client.query(
      `UPDATE users
         SET display_name = COALESCE($1, display_name),
             email        = COALESCE($2, email),
             role         = COALESCE($3, role),
             is_active    = COALESCE($4, is_active)
       WHERE id = $5
       RETURNING id, email, username, display_name, role, is_active, tenant_id`,
      [displayName ?? null, email ?? null, role ?? null, isActive ?? null, req.params.id]
    );
    const updatedUser = mapUser(updateResult.rows[0]);
    await client.query('COMMIT');

    // Only an allowlist is diffed, so the password hash can never reach the audit log.
    const userChanges = diffFields(
      { role: targetUser.role, isActive: targetUser.is_active, displayName: targetUser.display_name, email: targetUser.email },
      updatedUser as Record<string, unknown>,
      ['role', 'isActive', 'displayName', 'email'],
    );
    void recordAudit([
      ...userChanges.map((c) => ({
        ...actorOf(req), entityType: 'user', entityId: req.params.id, action: 'update' as const,
        field: c.field, oldValue: c.oldValue, newValue: c.newValue,
      })),
      ...(passwordHash
        ? [{ ...actorOf(req), entityType: 'user', entityId: req.params.id, action: 'update' as const, field: 'password_reset' }]
        : []),
    ]);

    if (isActive === false && targetUser.is_active === true) {
      const adminResult = await query(
        `SELECT id FROM users WHERE tenant_id = $1 AND role = 'admin' AND is_active = TRUE`,
        [req.user!.tenantId]
      );
      const adminIds = adminResult.rows.map((r: { id: string }) => r.id);
      void notifyUserDeactivated({
        tenantId: req.user!.tenantId,
        adminIds,
        userName: updatedUser.displayName as string,
      });
    }

    res.json(updatedUser);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
}
