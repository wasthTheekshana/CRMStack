-- ============================================================
-- 026_attachments.sql
-- File attachments on leads (BDC, costing sheet, client email,
-- other). Files live on disk under UPLOAD_DIR/<tenant_id>/.
-- ============================================================

CREATE TABLE IF NOT EXISTS attachments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type      TEXT NOT NULL DEFAULT 'lead',
  entity_id        UUID NOT NULL,
  category         TEXT NOT NULL CHECK (category IN ('bdc', 'costing', 'client_email', 'other')),
  filename         TEXT NOT NULL,
  stored_name      TEXT NOT NULL,
  mime_type        TEXT,
  size_bytes       INT  NOT NULL,
  uploaded_by      UUID,
  uploaded_by_name TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments (tenant_id, entity_type, entity_id);
