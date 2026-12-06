-- ============================================================
-- 030_gm_role.sql
-- Adds the General Manager role. Rate approval is a fixed order:
-- Chaminda (approver) first, then the GM (gm).
-- ============================================================

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'sales', 'controller', 'approver', 'gm', 'om', 'legal'));
