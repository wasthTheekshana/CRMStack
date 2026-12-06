-- ============================================================
-- 031_awarded_branch.sql
-- Awarded branch of the Regular job: GM approval date, Oracle site
-- code, legal agreement (signed date, expiry one year later) and the
-- first-month invoice check. Site codes are unique per tenant.
-- ============================================================

ALTER TABLE lead_jobs
  ADD COLUMN IF NOT EXISTS approved_at           TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS site_code             VARCHAR(100),
  ADD COLUMN IF NOT EXISTS site_code_at          TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agreement_signed_at   DATE,
  ADD COLUMN IF NOT EXISTS agreement_expires_at  DATE,
  ADD COLUMN IF NOT EXISTS first_month_invoiced  BOOLEAN,
  ADD COLUMN IF NOT EXISTS invoice_recorded_at   TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_jobs_site_code
  ON lead_jobs (tenant_id, site_code) WHERE site_code IS NOT NULL;
