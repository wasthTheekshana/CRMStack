-- ============================================================
-- 024_extend_user_roles.sql
-- AES roles: admin, sales (Marketing / Sales), controller,
-- approver, om (Operation Manager), legal.
-- Widens the users.role CHECK constraint from ('admin','sales').
-- ============================================================

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'sales', 'controller', 'approver', 'om', 'legal'));
