-- ============================================================
-- 036_job_inactive.sql
-- Jobs are never removed. An admin makes a job inactive (the
-- lead is hidden) and gives a reason.
-- ============================================================

ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS inactive_reason TEXT;
