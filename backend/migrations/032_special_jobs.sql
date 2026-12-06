-- ============================================================
-- 032_special_jobs.sql
-- Special track columns on lead_jobs. Special jobs have no site
-- code or agreement; they carry execution timing for reminders
-- (Phase 5) and the optional fields found in the Excel files.
-- ============================================================

ALTER TABLE lead_jobs
  ADD COLUMN IF NOT EXISTS execution_date         DATE,
  ADD COLUMN IF NOT EXISTS target_month           VARCHAR(7),
  ADD COLUMN IF NOT EXISTS due_date               DATE,
  ADD COLUMN IF NOT EXISTS completed_at           TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS company                VARCHAR(10),
  ADD COLUMN IF NOT EXISTS customer_type          VARCHAR(10),
  ADD COLUMN IF NOT EXISTS inspected_by           VARCHAR(500),
  ADD COLUMN IF NOT EXISTS quotation_prepared_by  VARCHAR(500),
  ADD COLUMN IF NOT EXISTS promoted_by            VARCHAR(500);

-- Reminders and the pending / overdue report scan scheduled jobs by execution date.
CREATE INDEX IF NOT EXISTS idx_lead_jobs_execution
  ON lead_jobs (tenant_id, execution_date) WHERE execution_date IS NOT NULL;
