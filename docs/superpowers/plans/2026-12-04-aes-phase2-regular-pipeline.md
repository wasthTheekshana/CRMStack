# AES Phase 2 — Regular Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Regular Job can be logged, surveyed, costed, price-versioned, approved in two steps, quoted and closed Awarded/Lost/Rejected, each step owned by the right role, with prices hidden server-side from restricted roles.

**Architecture:** A pure state machine (`regularWorkflow`) decides every transition from (state, action, role, facts); a pure `pricing` module decides who sees and edits prices and when a revision forces re-approval. Controllers are thin: load, call the pure function, persist, audit, notify. Job state lives in a side table `lead_jobs` (1:1 with `leads`); `leads.sales_stage` mirrors the job stage so the existing kanban works.

**Tech Stack:** Express + PostgreSQL, jest/ts-jest (backend), React 18 + TS + Zustand (frontend, no test runner; verified by `tsc` and `vite build`).

**Spec:** `docs/superpowers/specs/2026-12-04-aes-pipeline-design.md` (Phase 2). Workflow source: AES requirements pasted 2026-12-04 and `docs/AES/AES_Scope_Document_v0.1.docx`. Phase 1 plan: `docs/superpowers/plans/2026-12-04-aes-phase1-foundation.md`.

## Global Constraints

- Work only on branch `deploy/aes`. Never change or merge into `main` or `deploy/fmi`. No push unless the user asks.
- Every table has `tenant_id`; every query is scoped by it.
- Prices must never appear in any API response for a role that may not see them (leads list, lead get, job get, notifications, exports). Hiding in the UI alone is a defect.
- A rate is never overwritten: each change is a new `price_versions` row (max 10 per lead).
- Every status change, field edit and price revision writes an audit entry via `recordAudit` (the audit page is admin-only).
- Migrations are numbered SQL files in `backend/migrations`; this plan uses 028 and 029.
- Phase 2 ends at the client decision. Site code, legal agreement, invoicing, stalled-quote alerts, email delivery and exports are Phases 3 and 5. Special and Petty Cost are Phase 4.

## Assumptions (AES has not answered scope questions 3 and 4)

Defaults so work can proceed; each is isolated so a different answer changes one function.

- **A1 Rate editor (Q3):** any user with role `controller` (and `admin`) may add price versions. Isolated in `canEditPrice`.
- **A2 Re-approval routing (Q4):** a new price version after approval resets the job to Rate Approval / Pending Chaminda Approval, clears approvals, and notifies all `approver` users. Isolated in `applyAction` (`add_price`).
- **A3 Two approvers:** "Mr. Chaminda" and "GM" are both role `approver`; step 2 must be a different user than step 1. Isolated in the `approve` rule.
- **A4 Who sees price:** `admin`, `controller`, `approver` always; `sales` only once the job reaches Quotation Dispatch or later (they send the quote); `om` and `legal` never. Isolated in `canViewPrice`.
- **A5 Queue visibility:** `admin` all; `sales` own jobs; `om` jobs assigned to them; `controller`, `approver`, `legal` all Regular jobs at or beyond Costing. Isolated in `canSeeJob`.

## Review Focus

- A restricted role reading `GET /api/leads`, `GET /api/leads/:id` or the job endpoint gets `estimatedRevenue` and price versions stripped (Task 5).
- Two simultaneous creates never get the same serial number (atomic counter, Task 2).
- Adding a price on an Awarded/Lost/Rejected job is refused (Task 1).
- The same approver cannot do both approval steps (Task 1).
- An action on a job outside the actor's visibility returns 404, not 403, so existence is not leaked (Task 3).

## File Structure

| File | Responsibility |
|---|---|
| `backend/migrations/028_lead_jobs.sql` | `lead_jobs`, `job_counters` |
| `backend/migrations/029_price_versions.sql` | `price_versions` |
| `backend/src/lib/regularWorkflow.ts` | stages, `applyAction`, `fieldsSetByAction`, `allowedActionsFor` (pure) |
| `backend/src/lib/jobInput.ts` | `validateNewJob` (pure) |
| `backend/src/lib/pricing.ts` | price visibility/edit/validation, `redactLead` (pure) |
| `backend/src/lib/jobVisibility.ts` | `canSeeJob` (pure) |
| `backend/src/models/jobModel.ts`, `priceModel.ts` | SQL |
| `backend/src/controllers/jobController.ts`, `priceController.ts` | thin handlers |
| `backend/src/routes/jobs.ts` | job + price routes |
| `frontend/src/services/jobService.ts`, `store/jobStore.ts` | API client + state |
| `frontend/src/components/jobs/*` | intake dialog, workflow panel, price panel |

---

### Task 1: Regular workflow state machine

**Files:**
- Create: `backend/src/lib/regularWorkflow.ts`
- Test: `backend/src/__tests__/regularWorkflow.test.ts`

**Interfaces:**
- Consumes: `Role` from `lib/permissions`.
- Produces:
  - `REGULAR_STAGES` = `['Inquiry Received','Site Survey','Costing','Rate Approval','Quotation Dispatch','Client Follow-Up','Awarded','Lost','Rejected']` (last three terminal).
  - `type JobState = { stage: string; status: string; firstApproverId: string | null }`
  - `type JobAction = 'reject' | 'schedule_site_visit' | 'submit_bdc' | 'start_costing' | 'complete_costing' | 'approve' | 'request_revision' | 'send_quotation' | 'award' | 'lose' | 'add_price'`
  - `type ActionFacts = { hasBdcAttachment: boolean; priceVersionCount: number }`
  - `type ActionInput = { role: Role; userId: string; reason?: string; qaNo?: string; quotationSentAt?: string }`
  - `type NotifyTarget = 'om' | 'controller' | 'approver' | 'sales'`
  - `applyAction(state, action, input, facts): { ok: true; state: JobState; notify: NotifyTarget[] } | { ok: false; error: string }`

Rules (`admin` may perform any action its stage allows):

| Action | From stage / status | Role | Requires | To (stage / status) | Notify |
|---|---|---|---|---|---|
| reject | Inquiry Received | sales | reason | Rejected / Rejected | none |
| schedule_site_visit | Site Survey | om | none | Site Survey / Site Visit Scheduled | none |
| submit_bdc | Site Survey | sales | `hasBdcAttachment` | Costing / Pending Costing | controller |
| start_costing | Costing / Pending Costing | controller | none | Costing / In Progress | none |
| complete_costing | Costing / In Progress | controller | `qaNo`, `priceVersionCount >= 1` | Rate Approval / Pending Chaminda Approval | approver |
| approve | Rate Approval / Pending Chaminda Approval | approver | none | Rate Approval / Pending GM Approval, `firstApproverId = userId` | approver |
| approve | Rate Approval / Pending GM Approval | approver, `userId !== firstApproverId` | none | Quotation Dispatch / Ready to Send | sales |
| request_revision | Rate Approval (either pending status) | approver | reason | Costing / In Progress, `firstApproverId = null` | controller |
| send_quotation | Quotation Dispatch / Ready to Send | sales | `quotationSentAt` | Client Follow-Up / Awaiting Confirmation | none |
| award | Client Follow-Up | sales | none | Awarded / Awarded | none |
| lose | Client Follow-Up | sales | reason | Lost / Lost | none |
| add_price | Costing, Rate Approval, Quotation Dispatch or Client Follow-Up | controller | none | at Rate Approval, Quotation Dispatch or Client Follow-Up: Rate Approval / Pending Chaminda Approval, `firstApproverId = null`, notify approver; at Costing: unchanged | as left |

The create handler (Task 2) places a new job at Site Survey / Pending BDC and notifies the OM; `applyAction` never creates jobs. A blank or whitespace-only reason counts as missing.

- [ ] **Step 1: Write failing tests:** one passing test per table row (assert `state` and `notify`); refusals for wrong role, wrong stage, `reject` without reason, `submit_bdc` with `hasBdcAttachment: false`, `complete_costing` without `qaNo` and with `priceVersionCount: 0`, second `approve` by the same user (error mentions a different approver), `send_quotation` without date, `lose` without reason, `add_price` on Awarded, Lost, Rejected and Inquiry Received; `admin` can run `complete_costing`; `'   '` reason rejected; `add_price` at Quotation Dispatch resets to Pending Chaminda Approval and clears `firstApproverId`.
- [ ] **Step 2: Run** `npm --prefix backend test -- regularWorkflow` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `regularWorkflow.ts`, driving it from a rules array (action → `{fromStage, fromStatus?, roles, require?, to}`) so the table is data, not nested ifs. Error strings name the missing requirement.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(aes): regular job workflow state machine`.

### Task 2: Job storage and creating a Regular job

**Files:**
- Create: `backend/migrations/028_lead_jobs.sql`, `backend/src/models/jobModel.ts`, `backend/src/controllers/jobController.ts`, `backend/src/routes/jobs.ts`, `backend/src/lib/jobInput.ts`
- Modify: `backend/src/routes/index.ts` (mount `/jobs`)
- Test: `backend/src/__tests__/jobInput.test.ts`

**Interfaces:**
- Consumes: `createLead` in `models/leadModel.ts`; `recordAudit`, `actorOf`; `createNotification`; `DEFAULT_LOOKUP_LISTS`.
- Produces:
  - Table `lead_jobs(lead_id UUID PRIMARY KEY REFERENCES leads ON DELETE CASCADE, tenant_id UUID NOT NULL, track VARCHAR(20) NOT NULL DEFAULT 'regular', serial_no INTEGER NOT NULL, division VARCHAR(40) NOT NULL, om_id UUID NOT NULL REFERENCES users(id), inquiry_source_id VARCHAR(100) NOT NULL, stage VARCHAR(40) NOT NULL, status VARCHAR(40) NOT NULL, first_approver_id UUID, qa_no VARCHAR(100), reject_reason TEXT, loss_reason TEXT, bdc_submitted_at TIMESTAMPTZ, quotation_sent_at DATE, decided_at TIMESTAMPTZ, created_at, updated_at, UNIQUE(tenant_id, track, serial_no))` and `job_counters(tenant_id UUID, track VARCHAR(20), last_no INTEGER NOT NULL, PRIMARY KEY(tenant_id, track))`.
  - `DIVISIONS = ['Janitorial','Pest Control','Tea Service','Special Jobs']`.
  - `validateNewJob(body: unknown): { ok: true; value: NewJobInput } | { ok: false; error: string }`, `NewJobInput = { companyName; companyId?; contactName; contactEmail; contactPhone; division; omId; inquirySourceId; solution }`. All required except `companyId`; division must be in `DIVISIONS`; email must contain `@`; strings trimmed, blank = missing.
  - `nextSerial(tenantId, track): Promise<number>` using `INSERT ... ON CONFLICT (tenant_id, track) DO UPDATE SET last_no = job_counters.last_no + 1 RETURNING last_no` (atomic).
  - `POST /api/jobs/regular` (roles `sales`, `admin`): validates; checks `omId` is an active `om` user in the tenant; creates the lead (stage Site Survey, owner = actor) and the `lead_jobs` row (Site Survey / Pending BDC); audits create; notifies the OM; returns `{ leadId, serialNo }`.
  - `GET /api/jobs/:leadId`: job plus lead summary (visibility from Task 4, redaction from Task 5).

- [ ] **Step 1: Write failing tests** for `validateNewJob`: valid input passes and trims; each missing field is rejected by name; bad division and bad email rejected; blank-only string rejected; extra keys ignored.
- [ ] **Step 2: Run** `npm --prefix backend test -- jobInput` — Expected: FAIL.
- [ ] **Step 3: Implement** `jobInput.ts`, migration 028, `jobModel.ts` (`insertJob`, `findJobByLeadId`, `updateJobState`, `nextSerial`), handler and route. Create lead and job in one transaction if `config/db` offers one; otherwise delete the lead if the job insert fails.
- [ ] **Step 4: Run** `npm --prefix backend test` and `npx tsc --noEmit` in `backend` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(aes): regular job intake with serial numbers`.

### Task 3: Workflow actions endpoint, audit, notifications

**Files:**
- Modify: `backend/src/lib/regularWorkflow.ts`, `backend/src/controllers/jobController.ts`, `backend/src/routes/jobs.ts`, `backend/src/models/jobModel.ts`
- Create: `backend/src/models/priceModel.ts` (read-only `countVersions(leadId, tenantId)` for now; Task 5 extends it)
- Test: `backend/src/__tests__/regularWorkflow.test.ts` (new `describe` blocks)

**Interfaces:**
- Consumes: Task 1 exports; Task 2 `findJobByLeadId`, `updateJobState`; attachment count for category `bdc`.
- Produces:
  - `fieldsSetByAction(action: JobAction, input: ActionInput, now: Date): Record<string, unknown>` — `submit_bdc` sets `bdc_submitted_at`; `complete_costing` sets `qa_no`; `send_quotation` sets `quotation_sent_at`; `reject` sets `reject_reason`; `lose` sets `loss_reason` and `decided_at`; `award` sets `decided_at`; other actions return `{}`.
  - `POST /api/jobs/:leadId/actions` body `{ action, reason?, qaNo?, quotationSentAt? }`: load the job (404 if missing or not visible to the actor), build facts, call `applyAction`; on `ok:false` return 400 with the error; otherwise in one transaction update `lead_jobs`, set `leads.sales_stage` to the new stage, write audit entries for `stage` and `status` (with `reason` when given), then notify each `NotifyTarget` (users of that role; for `om` the job's `om_id`; for `sales` the lead owner) via `createNotification` with link `/?lead=<leadId>`. Notification text never includes an amount.
  - `POST /api/jobs/regular/seed-stages` (admin): writes the nine `REGULAR_STAGES` into the tenant `salesStages` config (order, colors, probability 10 to 100, `isWon` on Awarded) so the kanban shows the pipeline; 409 if the tenant has leads in other stages unless body `{ force: true }`.

- [ ] **Step 1: Write failing tests** for `fieldsSetByAction` (each row above, plus `{}` for `approve`). Run `npm --prefix backend test -- regularWorkflow` — Expected: FAIL.
- [ ] **Step 2: Implement** `fieldsSetByAction`, the handler, routes and seed endpoint. Roles are enforced inside `applyAction`; routes need only `requireAuth` (seed also `requireAdmin`).
- [ ] **Step 3: Run** full backend tests and `tsc` — Expected: PASS.
- [ ] **Step 4: Commit** `feat(aes): regular job actions with audit and notifications`.

### Task 4: Role-based job visibility

**Files:**
- Create: `backend/src/lib/jobVisibility.ts`
- Modify: `backend/src/models/leadModel.ts` (`findAllLeads`), `backend/src/controllers/leadController.ts` (`getLead`), `backend/src/models/jobModel.ts`
- Test: `backend/src/__tests__/jobVisibility.test.ts`

**Interfaces:**
- Consumes: `Role`, `seesAllRecords`, `REGULAR_STAGES`.
- Produces: `QUEUE_STAGES = ['Costing','Rate Approval','Quotation Dispatch','Client Follow-Up','Awarded','Lost']`; `canSeeJob(role: Role, userId: string, job: { ownerId: string; omId: string; stage: string }): boolean` (admin all; sales own; om assigned; controller/approver/legal if stage in `QUEUE_STAGES`). `findAllLeads` gains the matching predicate for non-admin roles: a lead is visible if it has no job and the user owns it (Phase 1 behavior), or it is a job the user may see. `getLead` applies the same rule.

- [ ] **Step 1: Write failing tests** for `canSeeJob`: sales sees own job not others'; om sees assigned not others'; controller and approver see a Costing job but not Inquiry Received or Site Survey; legal sees an Awarded job; admin sees all; a mismatched user id never matches.
- [ ] **Step 2: Run** `npm --prefix backend test -- jobVisibility` — Expected: FAIL.
- [ ] **Step 3: Implement** the module and apply it to lead list and get.
- [ ] **Step 4: Run** full tests and `tsc` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(aes): role-based queues for regular jobs`.

### Task 5: Price versions and server-side redaction

**Files:**
- Create: `backend/migrations/029_price_versions.sql`, `backend/src/lib/pricing.ts`, `backend/src/controllers/priceController.ts`
- Modify: `backend/src/models/priceModel.ts`, `backend/src/routes/jobs.ts`, `backend/src/controllers/leadController.ts`, `backend/src/controllers/jobController.ts`
- Test: `backend/src/__tests__/pricing.test.ts`

**Interfaces:**
- Consumes: `applyAction('add_price')`; `DEFAULT_LOOKUP_LISTS.revisionReasons`; `recordAudit`.
- Produces:
  - Table `price_versions(id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL, lead_id UUID NOT NULL REFERENCES leads ON DELETE CASCADE, version_no INTEGER NOT NULL, amount NUMERIC(15,2) NOT NULL CHECK (amount >= 0), reason_id VARCHAR(100), notes TEXT, client_request_at TIMESTAMPTZ, created_by UUID NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(lead_id, version_no))`.
  - `MAX_PRICE_VERSIONS = 10`; `canEditPrice(role: Role): boolean` (controller, admin); `canViewPrice(role: Role, stage: string): boolean` per A4.
  - `validateNewPrice(body: unknown, versionCount: number, validReasonIds: string[]): { ok: true; value: { amount: number; reasonId?: string; notes?: string; clientRequestAt?: Date } } | { ok: false; error: string }`: amount finite, >= 0, at most 2 decimals; first version needs no reason; later versions need a `reasonId` in `validReasonIds`; refuses when `versionCount >= MAX_PRICE_VERSIONS`.
  - `redactLead<T extends { estimatedRevenue?: unknown }>(lead: T, canView: boolean): T` returns a copy with `estimatedRevenue: null` when `canView` is false; never mutates the input.
  - `POST /api/jobs/:leadId/prices` and `GET /api/jobs/:leadId/prices` (GET returns 403 for roles that may not view). Add runs `applyAction('add_price')`, inserts the version with the next `version_no` inside a transaction that locks the lead row (gap-free numbering), sets `leads.estimated_revenue` to the new amount, applies the resulting state and notifications via Task 3's shared helper, and audits `price` (old and new amount, reason).
  - Every handler returning a job lead (`listLeads`, `getLead`, `GET /jobs/:leadId`, create and update responses) applies `redactLead` for roles failing `canViewPrice`. `updateLeadHandler` ignores incoming `estimatedRevenue` for job leads (price changes go only through the price endpoint).

- [ ] **Step 1: Write failing tests:** view/edit matrix for all six roles (sales hidden at Costing, visible at Quotation Dispatch; om and legal never); `validateNewPrice` first version without reason passes, second without reason fails, unknown reason fails, negative, NaN and 3-decimal amounts fail, the 11th version fails; `redactLead` nulls only when told and does not mutate its input.
- [ ] **Step 2: Run** `npm --prefix backend test -- pricing` — Expected: FAIL.
- [ ] **Step 3: Implement** module, migration, model, controller, routes and redaction wiring.
- [ ] **Step 4: Run** full tests and `tsc` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(aes): versioned prices with server-side redaction`.

### Task 6: Allowed actions, frontend service, store and intake form

**Files:**
- Modify: `backend/src/lib/regularWorkflow.ts`, `backend/src/controllers/jobController.ts`, `frontend/src/models/index.ts`, the kanban page toolbar
- Create: `frontend/src/services/jobService.ts`, `frontend/src/store/jobStore.ts`, `frontend/src/components/jobs/NewRegularJobDialog.tsx`
- Test: `backend/src/__tests__/regularWorkflow.test.ts`

**Interfaces:**
- Consumes: `POST /api/jobs/regular`, `GET /api/jobs/:leadId`, `GET /api/users` filtered to `om`, tenant `lookupLists.inquirySources`.
- Produces:
  - `allowedActionsFor(state: JobState, role: Role, userId: string, facts: ActionFacts): JobAction[]` (backend; tries each action through `applyAction` with placeholder required inputs and keeps the ones that would be accepted on role and stage). `GET /api/jobs/:leadId` returns it as `allowedActions`.
  - Frontend `createRegularJob(input): Promise<{ leadId: string; serialNo: number }>`, `fetchJob(leadId): Promise<JobDetail>`, `JobDetail = { leadId; serialNo; stage; status; division; omId; qaNo?; quotationSentAt?; allowedActions: JobAction[]; priceVisible: boolean }`.
  - "New Regular Job" button visible to `sales` and `admin`; dialog validates the same required fields as `validateNewJob` and shows server error text.

- [ ] **Step 1: Write failing tests** for `allowedActionsFor`: sales at Quotation Dispatch gets `['send_quotation']`; om at Site Survey gets `['schedule_site_visit']`; controller at Costing / Pending Costing gets `['start_costing','add_price']`; approver at Pending GM Approval who was first approver gets `['request_revision']` only; om at Costing gets `[]`.
- [ ] **Step 2: Run** `npm --prefix backend test -- regularWorkflow` — Expected: FAIL.
- [ ] **Step 3: Implement** `allowedActionsFor`, expose it in the job GET, then the frontend service, store, types and dialog.
- [ ] **Step 4: Run** `npm --prefix backend test`, `npx tsc --noEmit` in both packages, `npm --prefix frontend run build` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(aes): regular job intake form`.

### Task 7: Frontend workflow and price panels

**Files:**
- Create: `frontend/src/components/jobs/JobWorkflowPanel.tsx`, `frontend/src/components/jobs/PricePanel.tsx`
- Modify: `frontend/src/components/kanban/DealModal.tsx` (a "Job" tab when the lead is a job; estimated revenue input hidden for job leads), `frontend/src/services/jobService.ts`

**Interfaces:**
- Consumes: `fetchJob`, `JobDetail.allowedActions`, `POST /api/jobs/:leadId/actions`, `GET/POST /api/jobs/:leadId/prices`, tenant `lookupLists.revisionReasons`.
- Produces: `JobWorkflowPanel({ leadId })` shows stage and status and one button per allowed action; actions needing input open a small dialog (reason for `reject`, `lose`, `request_revision`; QA/QAE number for `complete_costing`; quotation date for `send_quotation`); server errors shown inline. `PricePanel({ leadId })` renders nothing when `priceVisible` is false; otherwise lists versions (number, amount, reason, date) and, for `controller` and `admin`, shows an add form that requires a reason from the second version on.

- [ ] **Step 1: Implement** both components and wire them into `DealModal`.
- [ ] **Step 2: Run** `npx tsc --noEmit` and `npm --prefix frontend run build` — Expected: pass.
- [ ] **Step 3: Commit** `feat(aes): job workflow and price panels`.

### Task 8: Verification and hand-off

- [ ] **Step 1: Run** `npm --prefix backend test`, `npx tsc --noEmit` (both packages), `npm --prefix frontend run build` — Expected: all green.
- [ ] **Step 2: Manual path** (needs Postgres; skip and ledger if unavailable): apply migrations 028 and 029; as `sales` create a job; as `om` schedule a visit; as `sales` upload a `bdc` attachment and submit it; as `controller` start costing, add price 1, complete costing with a QA number; as two different `approver` users approve twice; as `sales` send the quotation and award. Confirm `om` and `legal` never receive a price from any endpoint (`curl` the lead list and job endpoint as each).
- [ ] **Step 3: Commit** any fixes; report assumptions A1–A5 to the user for AES confirmation.
