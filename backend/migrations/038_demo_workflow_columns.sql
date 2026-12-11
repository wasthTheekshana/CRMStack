-- ============================================================
-- 038_demo_workflow_columns.sql
-- Demo feedback (Dec 2026): Payment Responsible By (free text,
-- Special jobs), Tax Status on each quotation, and the time a
-- rate was sent for approval (drives the 2-day delay alert).
-- Advance Cheque Amount is no longer collected; the column stays.
-- ============================================================

ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS payment_responsible_by VARCHAR(500);
ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS quotation_tax_status   VARCHAR(20);
ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS approval_requested_at  TIMESTAMPTZ;
