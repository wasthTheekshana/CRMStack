-- ============================================================
-- 039_demo_workflow_stages.sql
-- Moves jobs already in flight onto the new pipelines:
--   Regular: one GM approval (the Chaminda step is removed)
--   Special: costing by the Controller, then Special Rate Approval
--   Pest Control: its own stages
-- ============================================================

UPDATE lead_jobs SET status = 'Pending GM Approval', first_approver_id = NULL
 WHERE track = 'regular' AND stage = 'Rate Approval' AND status = 'Pending Chaminda Approval';
UPDATE lead_jobs SET first_approver_id = NULL WHERE track = 'regular' AND first_approver_id IS NOT NULL;

UPDATE lead_jobs SET stage = 'Special Rate Approval', approval_requested_at = COALESCE(approval_requested_at, NOW())
 WHERE track = 'special' AND stage = 'Special Costing' AND status = 'Pending Approval';

UPDATE lead_jobs SET stage = 'Pest Rate Approval', status = 'Pending GM Approval', approval_requested_at = COALESCE(approval_requested_at, NOW())
 WHERE track = 'petty' AND stage = 'Special Costing' AND status = 'Pending Approval';
UPDATE lead_jobs SET stage = 'Pest Costing'    WHERE track = 'petty' AND stage = 'Special Costing';
UPDATE lead_jobs SET stage = 'Pest Quotation'  WHERE track = 'petty' AND stage = 'Special Quotation';
UPDATE lead_jobs SET stage = 'Pest Follow-Up'  WHERE track = 'petty' AND stage = 'Special Confirmation';
UPDATE lead_jobs SET stage = 'Pest Execution'  WHERE track = 'petty' AND stage = 'Scheduled Backlog';

UPDATE leads l SET sales_stage = j.stage
  FROM lead_jobs j WHERE j.lead_id = l.id AND l.sales_stage IS DISTINCT FROM j.stage;
