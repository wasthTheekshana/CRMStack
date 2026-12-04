-- ============================================================
-- 028_lead_jobs.sql
-- Job workflow state for a lead (1:1) and per-tenant serial
-- counters. leads.sales_stage mirrors lead_jobs.stage so the
-- kanban keeps working.
-- ============================================================

CREATE TABLE IF NOT EXISTS lead_jobs (
  lead_id            UUID PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  track              VARCHAR(20) NOT NULL DEFAULT 'regular',
  serial_no          INTEGER NOT NULL,
  division           VARCHAR(40) NOT NULL,
  om_id              UUID NOT NULL REFERENCES users(id),
  inquiry_source_id  VARCHAR(100) NOT NULL,
  stage              VARCHAR(40) NOT NULL,
  status             VARCHAR(40) NOT NULL,
  first_approver_id  UUID,
  qa_no              VARCHAR(100),
  reject_reason      TEXT,
  loss_reason        TEXT,
  bdc_submitted_at   TIMESTAMPTZ,
  quotation_sent_at  DATE,
  decided_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, track, serial_no)
);

CREATE INDEX IF NOT EXISTS idx_lead_jobs_tenant_stage ON lead_jobs (tenant_id, stage);
CREATE INDEX IF NOT EXISTS idx_lead_jobs_om           ON lead_jobs (tenant_id, om_id);

CREATE TABLE IF NOT EXISTS job_counters (
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  track      VARCHAR(20) NOT NULL,
  last_no    INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, track)
);
