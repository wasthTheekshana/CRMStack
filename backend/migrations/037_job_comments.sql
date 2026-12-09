-- ============================================================
-- 037_job_comments.sql
-- Free comments on a job, entered on the intake form of any
-- job type (scope document 5.3, 5.4).
-- ============================================================

ALTER TABLE lead_jobs
  ADD COLUMN IF NOT EXISTS comments VARCHAR(2000);
