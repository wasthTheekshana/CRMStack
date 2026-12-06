-- ============================================================
-- 033_alert_delivery.sql
-- Admin-editable alert lead times, and a log so each alert
-- threshold is delivered once per job (not on every daily run).
-- ============================================================

ALTER TABLE tenant_configs
  ADD COLUMN IF NOT EXISTS alert_config JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS alert_log (
  tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id    UUID        NOT NULL REFERENCES leads(id)   ON DELETE CASCADE,
  kind       VARCHAR(30) NOT NULL,
  bucket     VARCHAR(20) NOT NULL,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, lead_id, kind, bucket)
);
