-- Marks jobs created from the imported job sheets (src/scripts/historyToPipeline.ts), so they can be removed again.
ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS from_history BOOLEAN NOT NULL DEFAULT FALSE;
