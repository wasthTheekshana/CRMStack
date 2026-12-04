-- ============================================================
-- 029_price_versions.sql
-- Append-only price history for a job. A rate is never
-- overwritten: every change is a new version (max 10, enforced
-- in application code).
-- ============================================================

CREATE TABLE IF NOT EXISTS price_versions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id            UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  version_no         INTEGER NOT NULL,
  amount             NUMERIC(15,2) NOT NULL CHECK (amount >= 0),
  reason_id          VARCHAR(100),
  notes              TEXT,
  client_request_at  TIMESTAMPTZ,
  created_by         UUID NOT NULL REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lead_id, version_no)
);

CREATE INDEX IF NOT EXISTS idx_price_versions_lead ON price_versions (tenant_id, lead_id);
