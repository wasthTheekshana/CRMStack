-- ============================================================
-- 034_job_forms_history.sql
-- Customisable job forms, the single rate editor, job type and
-- advance cheque amount on jobs, and read-only imported history.
-- ============================================================

ALTER TABLE tenant_configs
  ADD COLUMN IF NOT EXISTS job_forms    JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS job_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE lead_jobs
  ADD COLUMN IF NOT EXISTS job_type              VARCHAR(20),
  ADD COLUMN IF NOT EXISTS advance_cheque_amount NUMERIC(14,2);

CREATE TABLE IF NOT EXISTS job_history (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  track            VARCHAR(10) NOT NULL,
  year             INT         NOT NULL,
  sheet            VARCHAR(40) NOT NULL,
  row_no           INT         NOT NULL,
  job_date         DATE,
  ref_no           VARCHAR(100),
  inq_no           VARCHAR(100),
  job_no           VARCHAR(100),
  client           VARCHAR(500) NOT NULL,
  final_rate       NUMERIC(14,2),
  rate1            NUMERIC(14,2),
  rate2            NUMERIC(14,2),
  source           VARCHAR(500),
  promoted_by      VARCHAR(500),
  job_type         VARCHAR(500),
  company          VARCHAR(500),
  quotation_status VARCHAR(500),
  opm              VARCHAR(500),
  confirmation     VARCHAR(500),
  site_code        VARCHAR(500),
  comments         VARCHAR(500),
  imported_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_job_history_tenant ON job_history (tenant_id, track, year);
