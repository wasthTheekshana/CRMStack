-- ============================================================
-- 035_job_probability.sql
-- Jobs were created with probability 0, so weighted revenue was
-- always 0. Backfill from the stage (see stageProbability).
-- ============================================================

UPDATE leads l SET probability = CASE l.sales_stage
    WHEN 'Inquiry Received'     THEN 10
    WHEN 'Site Survey'          THEN 20
    WHEN 'Costing'              THEN 30
    WHEN 'Rate Approval'        THEN 45
    WHEN 'Quotation Dispatch'   THEN 60
    WHEN 'Client Follow-Up'     THEN 75
    WHEN 'Awarded'              THEN 100
    WHEN 'Special Costing'      THEN 30
    WHEN 'Special Quotation'    THEN 60
    WHEN 'Special Confirmation' THEN 75
    WHEN 'Scheduled Backlog'    THEN 100
    WHEN 'Completed'            THEN 100
    WHEN 'Lost'                 THEN 0
    WHEN 'Rejected'             THEN 0
    ELSE l.probability
  END
 WHERE EXISTS (SELECT 1 FROM lead_jobs j WHERE j.lead_id = l.id AND j.tenant_id = l.tenant_id);
