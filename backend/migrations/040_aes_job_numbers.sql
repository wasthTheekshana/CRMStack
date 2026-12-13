-- ============================================================
-- 040_aes_job_numbers.sql
-- AES numbering, assigned when a job is created:
--   reference_no  REG26/JAN01, SP26/JAN01, PC26/JAN01
--   qa_no         QAE2600001 (Regular), 26-0001 (Special, Pest Control)
-- Existing jobs get numbers in the order they were created; a
-- job number a Controller already typed is kept.
-- ============================================================

ALTER TABLE lead_jobs ADD COLUMN IF NOT EXISTS reference_no VARCHAR(30);

WITH n AS (
  SELECT lead_id, track, (created_at AT TIME ZONE 'Asia/Colombo') AS at,
         ROW_NUMBER() OVER (PARTITION BY tenant_id, track, to_char(created_at AT TIME ZONE 'Asia/Colombo', 'YYMM')
                            ORDER BY created_at, serial_no) AS seq
    FROM lead_jobs
)
UPDATE lead_jobs j SET reference_no =
       CASE n.track WHEN 'regular' THEN 'REG' WHEN 'special' THEN 'SP' ELSE 'PC' END
       || to_char(n.at, 'YY') || '/' || to_char(n.at, 'MON')
       || lpad(n.seq::text, GREATEST(2, length(n.seq::text)), '0')
  FROM n WHERE n.lead_id = j.lead_id AND j.reference_no IS NULL;

INSERT INTO job_counters (tenant_id, track, last_no)
SELECT tenant_id, 'ref-' || track || '-' || to_char(created_at AT TIME ZONE 'Asia/Colombo', 'YYMM'), COUNT(*)
  FROM lead_jobs GROUP BY 1, 2
ON CONFLICT (tenant_id, track) DO NOTHING;

WITH n AS (
  SELECT lead_id, track, to_char(created_at AT TIME ZONE 'Asia/Colombo', 'YY') AS yy,
         ROW_NUMBER() OVER (PARTITION BY tenant_id, (track = 'regular'), to_char(created_at AT TIME ZONE 'Asia/Colombo', 'YY')
                            ORDER BY created_at, serial_no) AS seq
    FROM lead_jobs WHERE COALESCE(qa_no, '') = ''
)
UPDATE lead_jobs j SET qa_no =
       CASE WHEN n.track = 'regular' THEN 'QAE' || n.yy || lpad(n.seq::text, 5, '0')
            ELSE n.yy || '-' || lpad(n.seq::text, 4, '0') END
  FROM n WHERE n.lead_id = j.lead_id;

-- Continue each year's series after the highest number in this format.
INSERT INTO job_counters (tenant_id, track, last_no)
SELECT tenant_id, 'no-regular-' || substr(qa_no, 4, 2), MAX(substr(qa_no, 6)::int)
  FROM lead_jobs WHERE track = 'regular' AND qa_no ~ '^QAE[0-9]{7}$' GROUP BY 1, 2
ON CONFLICT (tenant_id, track) DO NOTHING;

INSERT INTO job_counters (tenant_id, track, last_no)
SELECT tenant_id, 'no-special-' || substr(qa_no, 1, 2), MAX(substr(qa_no, 4)::int)
  FROM lead_jobs WHERE track <> 'regular' AND qa_no ~ '^[0-9]{2}-[0-9]{4}$' GROUP BY 1, 2
ON CONFLICT (tenant_id, track) DO NOTHING;
