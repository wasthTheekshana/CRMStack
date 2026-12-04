-- ============================================================
-- 027_lookup_lists.sql
-- Admin-editable dropdown lists: inquiry sources and revision
-- reasons, stored per tenant on tenant_configs.
-- ============================================================

ALTER TABLE tenant_configs
  ADD COLUMN IF NOT EXISTS lookup_lists JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Seed untouched rows. Existing edits are never overwritten.
UPDATE tenant_configs
   SET lookup_lists = '{
     "inquirySources": [
       {"id":"src_personal","name":"Personal Contact"},
       {"id":"src_direct_call","name":"Direct Call"},
       {"id":"src_direct_email","name":"Direct Email"},
       {"id":"src_facebook","name":"Facebook"},
       {"id":"src_instagram","name":"Instagram"},
       {"id":"src_bni","name":"BNI"},
       {"id":"src_messenger","name":"Messenger"},
       {"id":"src_tender","name":"Tender"},
       {"id":"src_fmi","name":"FMI"},
       {"id":"src_kapruka","name":"Kapruka"},
       {"id":"src_invoicing_only","name":"Invoicing only"}
     ],
     "revisionReasons": [
       {"id":"rev_customer_request","name":"Customer Request / Negotiation"},
       {"id":"rev_management_decision","name":"Management Decision"},
       {"id":"rev_scope_modification","name":"Scope Modification"},
       {"id":"rev_wage_increase","name":"Wage Increase"}
     ]
   }'::jsonb
 WHERE lookup_lists = '{}'::jsonb;
