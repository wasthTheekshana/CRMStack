-- When a job entered its current stage. Drives the 48-hour stage deadline (overdue = red, first, notified).
ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS stage_entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
-- Existing jobs: the best guess is their last change.
UPDATE lead_jobs SET stage_entered_at = updated_at WHERE updated_at IS NOT NULL;
