# AES Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the six AES roles with server-side enforcement, an audit log, 5 MB lead attachments, and Admin-editable inquiry-source / revision-reason lists.

**Architecture:** A pure `permissions` module is the single source of truth for roles and access rules; middleware, controllers and the frontend consume it. Audit entries and attachments are new tenant-scoped tables with thin models/controllers. Editable lists live in a new JSONB column on `tenant_configs`, following the existing `field_groups` pattern.

**Tech Stack:** Express + PostgreSQL (`pg`, raw SQL migrations), TypeScript, jest/ts-jest (backend only), `multer` (new), React 18 + Vite + Zustand + shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-04-aes-pipeline-design.md` (Phase 1 section). Client scope: `docs/AES/AES_Scope_Document_v0.1.docx`.

## Global Constraints

- Work only on branch `deploy/aes`. Never commit to `main` or `deploy/fmi`; check `git branch --show-current` before each commit. Do not push unless the user asks.
- Roles, exactly: `admin`, `sales` (Marketing / Sales), `controller`, `approver`, `om`, `legal`.
- Every table and query is tenant-scoped (`tenant_id`); never return another tenant's rows.
- Attachment limit: 5 MB (`5 * 1024 * 1024` bytes) per file.
- Special Jobs inquiry sources (seed, in this order): Personal Contact, Direct Call, Direct Email, Facebook, Instagram, BNI, Messenger, Tender, FMI, Kapruka, Invoicing only.
- Default revision reasons (seed): Customer Request / Negotiation, Management Decision, Scope Modification, Wage Increase.
- Migrations are the next numbers after `023_custom_fields_v2.sql`: 024, 025, 026, 027. Keep them idempotent (`IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS`).
- Commit messages are conventional (`feat(scope): ...`) and end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Backend verification: `cd backend && npx tsc --noEmit && npx jest`. Frontend verification: `cd frontend && npx tsc --noEmit && npm run build` (the frontend has no test runner; do not add one).
- Prices stay out of scope in this phase; do not add rate fields.

## Review Focus

- A user with a new role (e.g. `controller`) must not read or edit other users' leads through any existing endpoint. Pinned by Task 1 (`seesAllRecords`) and Task 2 (sweep).
- Changing a user's role in the database takes effect on their next request, not at token expiry. Pinned by Task 2.
- Upload boundaries: exactly 5 MB accepted, 5 MB + 1 byte rejected, empty file rejected, `.exe` rejected, filename `../../x.pdf` stored safely. Pinned by Task 6.
- An OM (or any role without view rights) can neither list nor download a `costing` attachment, and a guessed attachment id from another tenant returns 404. Pinned by Task 6.
- Audit rows never contain password hashes or untracked fields. Pinned by Task 3 (`diffFields` allowlist).
- Lookup lists with blank names, case-insensitive duplicate names, or unknown keys are rejected with 400. Pinned by Task 8.

## File Structure

Backend (`backend/`):
- Create `src/lib/permissions.ts` — roles, labels, access rules (pure).
- Create `src/lib/audit.ts` — `diffFields`, `recordAudit`, `parseAuditQuery`.
- Create `src/lib/attachments.ts` — `validateUpload`, `sanitizeFilename`, storage helpers.
- Create `src/lib/lookupLists.ts` — `validateLookupLists`.
- Create `src/models/auditModel.ts`, `src/models/attachmentModel.ts`.
- Create `src/controllers/auditController.ts`, `src/controllers/attachmentController.ts`.
- Create `src/routes/audit.ts`, `src/routes/attachments.ts`; modify `src/routes/index.ts`.
- Modify `src/middleware/auth.ts`, `src/models/userModel.ts`, `src/controllers/userController.ts`, the controllers listed in Task 2, `src/models/tenantConfigModel.ts`, `src/controllers/tenantConfigController.ts`.
- Create `migrations/024_extend_user_roles.sql`, `025_audit_log.sql`, `026_attachments.sql`, `027_lookup_lists.sql`.
- Tests in `src/__tests__/`: `permissions.test.ts`, `requireRole.test.ts`, `audit.test.ts`, `attachments.test.ts`, `lookupLists.test.ts`.

Frontend (`frontend/src/`):
- Create `lib/roles.ts`, `services/auditService.ts`, `services/attachmentService.ts`, `pages/admin/AuditLog.tsx`, `components/leads/AttachmentsPanel.tsx`, `components/settings/LookupListSettings.tsx`.
- Modify `models/index.ts`, `store/authStore.ts`, `components/auth/RoleGuard.tsx`, `App.tsx`, `components/layout/Sidebar.tsx`, `pages/admin/TeamManagement.tsx`, `services/tenantService.ts`, `pages/admin/WorkspaceSettings.tsx`, and the lead detail view (found in Task 7).

---

### Task 1: Permissions module

**Files:**
- Create: `backend/src/lib/permissions.ts`
- Test: `backend/src/__tests__/permissions.test.ts`

**Interfaces:**
- Produces:
  - `ROLES: readonly ['admin','sales','controller','approver','om','legal']`, `type Role`
  - `ROLE_LABELS: Record<Role, string>` — admin "System Admin", sales "Marketing / Sales", controller "Controllers", approver "Approvers", om "Operation Manager", legal "Legal"
  - `ATTACHMENT_CATEGORIES: readonly ['bdc','costing','client_email','other']`, `type AttachmentCategory`
  - `isRole(v: unknown): v is Role`, `isAttachmentCategory(v: unknown): v is AttachmentCategory`
  - `seesAllRecords(role: Role): boolean` — `true` only for `admin` in this phase
  - `canViewAttachment(role: Role, category: AttachmentCategory): boolean`
  - `canUploadAttachment(role: Role, category: AttachmentCategory): boolean`
  - `canViewAudit(role: Role): boolean` — `admin` only

Access matrix (the assistant's call; confirm with AES later):

| Category | View | Upload |
|---|---|---|
| bdc | admin, sales, controller, approver, om | admin, sales |
| costing | admin, controller, approver | admin, controller |
| client_email | admin, sales, controller, approver | admin, sales |
| other | admin, sales, controller, approver | admin, sales, controller, approver |

- [ ] **Step 1: Write the failing tests** in `permissions.test.ts`: `isRole('om')` true, `isRole('superadmin')` false, `isRole(undefined)` false; `seesAllRecords('admin')` true and false for each of the other five roles; `canViewAttachment('om','costing')` false; `canViewAttachment('controller','costing')` true; `canViewAttachment('legal','bdc')` false; `canUploadAttachment('sales','costing')` false; `canUploadAttachment('controller','costing')` true; one test that loops over `ROLES × ATTACHMENT_CATEGORIES` and asserts every upload-permitted pair is also view-permitted.
- [ ] **Step 2: Run** `cd backend && npx jest permissions` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `permissions.ts` per the interface and matrix above, using `as const` arrays and a per-category `Record<AttachmentCategory, readonly Role[]>` for view and upload.
- [ ] **Step 4: Run** `npx jest permissions` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(aes): add role and attachment permission rules`.

---

### Task 2: Extend roles in the database and enforce them server-side

**Files:**
- Create: `backend/migrations/024_extend_user_roles.sql`
- Modify: `backend/src/middleware/auth.ts`, `backend/src/models/userModel.ts`, `backend/src/controllers/userController.ts`
- Modify (least-privilege sweep): `activityController.ts`, `leadController.ts`, `salesTargetController.ts`, `settingsController.ts`, `taskController.ts` in `backend/src/controllers/`
- Test: `backend/src/__tests__/requireRole.test.ts`

**Interfaces:**
- Consumes: `Role`, `isRole`, `seesAllRecords` from Task 1.
- Produces:
  - `AuthPayload.role: Role` in `middleware/auth.ts`
  - `requireRole(...roles: Role[]): (req, res, next) => void` — 403 `{ error: 'Access denied' }` when `req.user.role` is not listed
  - `findUserAuthState(id: string): Promise<{ isActive: boolean; role: Role } | null>` in `userModel.ts` (replaces `isUserActive`)

- [ ] **Step 1: Write the failing test** `requireRole.test.ts` using hand-made `req`/`res` objects (`res.status().json()` spies): `requireRole('admin','approver')` calls `next` for role `approver`; responds 403 and does not call `next` for `om`; responds 403 when `req.user` is undefined.
- [ ] **Step 2: Run** `npx jest requireRole` — Expected: FAIL.
- [ ] **Step 3: Write migration 024** — drop `users_role_check` (`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`) and add it back with the six roles. Confirm the original constraint name with `\d users` or by reading migration 001 (it is an inline `CHECK`, so the name is `users_role_check`).
- [ ] **Step 4: Implement** `requireRole` and the `AuthPayload` type in `auth.ts`. Replace the `isUserActive` call in `requireAuth` with `findUserAuthState`: return 403 `ACCOUNT_DEACTIVATED` when missing or inactive (unchanged message), and set `req.user.role` from the database value so role changes apply immediately. Keep `requireAdmin` working.
- [ ] **Step 5: Validate roles on user create/update** in `userController.ts`: reject with 400 `{ error: 'Invalid role' }` when `role` is provided and `!isRole(role)`; keep `role || 'sales'` default on create.
- [ ] **Step 6: Least-privilege sweep.** In the five controllers, every `req.user!.role === 'sales'` (and `actor.role === 'sales'`) owner restriction becomes `!seesAllRecords(req.user!.role)`, so any non-admin role is owner-scoped exactly like `sales` today. Find them with `Grep` for `role === 'sales'`. Leave `role === 'admin'` checks alone. This stops the new roles from bypassing owner checks that currently only trigger for `sales`.
- [ ] **Step 7: Run** `npx tsc --noEmit && npx jest` — Expected: no type errors, all tests PASS.
- [ ] **Step 8: Commit** `feat(aes): add controller, approver, om and legal roles with server-side enforcement`.

Note: the new roles are assignable but, until Phase 2 adds track-based visibility, they only see their own leads (same as `sales` today).

---

### Task 3: Audit log — table, model, helpers, API

**Files:**
- Create: `backend/migrations/025_audit_log.sql`, `backend/src/lib/audit.ts`, `backend/src/models/auditModel.ts`, `backend/src/controllers/auditController.ts`, `backend/src/routes/audit.ts`
- Modify: `backend/src/routes/index.ts` (mount at `/audit`)
- Test: `backend/src/__tests__/audit.test.ts`

**Interfaces:**
- Consumes: `requireAuth`, `requireRole('admin')`.
- Produces in `lib/audit.ts`:
  - `interface AuditEntry { tenantId: string; userId: string | null; userName: string; entityType: string; entityId: string | null; action: 'create' | 'update' | 'delete' | 'status_change' | 'upload' | 'download'; field?: string | null; oldValue?: string | null; newValue?: string | null; reason?: string | null }`
  - `diffFields(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly string[]): { field: string; oldValue: string | null; newValue: string | null }[]` — only listed fields, skips unchanged values, `undefined`/`null` → `null`, `Date` → ISO string, objects → `JSON.stringify`, everything else `String(v)`
  - `recordAudit(entry: AuditEntry | AuditEntry[]): Promise<void>` — inserts; on failure logs with `console.error` and resolves (never throws; the assistant's call: an audit write failure must not break the user's action)
  - `parseAuditQuery(q: Record<string, unknown>): { entityType?: string; entityId?: string; userId?: string; from?: Date; to?: Date; limit: number; offset: number }` — `limit` default 50, clamped to 1..200; `offset` default 0, minimum 0; invalid dates dropped
- Produces: `GET /api/audit` (admin only) returning `{ items: AuditRow[]; total: number }`, newest first, tenant-scoped.
- Table `audit_log`: `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`, `user_id UUID NULL`, `user_name TEXT`, `entity_type TEXT NOT NULL`, `entity_id TEXT`, `action TEXT NOT NULL`, `field TEXT`, `old_value TEXT`, `new_value TEXT`, `reason TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`; indexes on `(tenant_id, created_at DESC)` and `(tenant_id, entity_type, entity_id)`. Copy the UUID default style from `013_notifications.sql`.

- [ ] **Step 1: Write the failing tests** in `audit.test.ts`: `diffFields({a:1,b:'x',pw:'h'},{a:2,b:'x',pw:'h2'},['a','b'])` returns exactly `[{field:'a',oldValue:'1',newValue:'2'}]` (no `pw`, no unchanged `b`); `diffFields({a:null},{a:undefined},['a'])` returns `[]`; a `Date` value becomes its ISO string; `parseAuditQuery({limit:'9999'}).limit === 200`, `parseAuditQuery({limit:'0'}).limit === 1`, `parseAuditQuery({}).limit === 50`, `parseAuditQuery({from:'not-a-date'}).from === undefined`.
- [ ] **Step 2: Run** `npx jest audit` — Expected: FAIL.
- [ ] **Step 3: Implement** `diffFields` and `parseAuditQuery` in `lib/audit.ts`.
- [ ] **Step 4: Run** `npx jest audit` — Expected: PASS.
- [ ] **Step 5: Write migration 025, `auditModel.ts`** (`insertAuditRows(entries)`, `listAuditRows(tenantId, filters)` using parameterised SQL and a `COUNT(*)`), `recordAudit`, the controller (uses `parseAuditQuery`), the route, and mount it.
- [ ] **Step 6: Run** `npx tsc --noEmit && npx jest` — Expected: PASS.
- [ ] **Step 7: Commit** `feat(aes): add audit log table, helpers and admin API`.

---

### Task 4: Record audit entries from existing actions

**Files:**
- Modify: `backend/src/controllers/userController.ts`, `backend/src/controllers/tenantConfigController.ts`, `backend/src/controllers/leadController.ts`

**Interfaces:**
- Consumes: `recordAudit`, `diffFields` from Task 3.
- Audited actions (entity types in quotes):
  - `"user"`: create (new user's email and role), update (diff of `role`, `isActive`, `displayName`, `email`; never the password — log a `password_reset` field with `null` old and new values only when a password was changed)
  - `"tenant_config"`: update (one row per top-level key that changed, newValue is the JSON string, truncated to 2,000 characters)
  - `"lead"`: create, update (`diffFields` over the lead's business fields: `companyName`, `solution`, `salesStage`, `position`, `ownerId`, `probability`, `remarks`, `hoUpdate`, `customFields`; a `salesStage` change uses action `status_change`), delete, restore. Verify the key names against the `Lead` type in `leadModel.ts` and use the camelCase keys the model returns.
- Every `userName` comes from the authenticated user (`req.user.email` is acceptable if no display name is on the token).

- [ ] **Step 1: Add** `const AUDITED_LEAD_FIELDS = [...] as const` at the top of `leadController.ts` and call `recordAudit` after each successful lead create/update/delete/restore, passing the before-state already fetched in `updateLeadHandler` (`existingLead`).
- [ ] **Step 2: Add** the user and tenant-config audit calls after the successful write (after `COMMIT` in the user handlers).
- [ ] **Step 3: Run** `npx tsc --noEmit && npx jest` — Expected: PASS.
- [ ] **Step 4: Manual check** (needs a local DB: `docker compose up -d db`, `npm run migrate`, `npm run dev`): log in as admin, change a lead's stage, then `GET /api/audit?entityType=lead` shows one `status_change` row with old and new stage names. Record the result in the commit body.
- [ ] **Step 5: Commit** `feat(aes): record audit entries for users, config and leads`.

---

### Task 5: Frontend roles, Team management and Audit Log page

**Files:**
- Create: `frontend/src/lib/roles.ts`, `frontend/src/services/auditService.ts`, `frontend/src/pages/admin/AuditLog.tsx`
- Modify: `frontend/src/models/index.ts`, `frontend/src/store/authStore.ts`, `frontend/src/components/auth/RoleGuard.tsx`, `frontend/src/App.tsx`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/pages/admin/TeamManagement.tsx`

**Interfaces:**
- Consumes: `GET /api/audit` from Task 3 (`items: { id; userName; entityType; entityId; action; field; oldValue; newValue; reason; createdAt }[]`, `total`).
- Produces: `frontend/src/lib/roles.ts` exporting `ROLES`, `type Role`, `ROLE_LABELS` (same six values and labels as Task 1; duplicated on purpose, frontend and backend are separate packages) and `isAdminRole`. `auditService.listAudit(params): Promise<{ items: AuditRow[]; total: number }>`.

- [ ] **Step 1: Replace every `'admin' | 'sales'` role type** in `models/index.ts`, `authStore.ts` and `RoleGuard.tsx` (`allowedRoles: Role[]`) with `Role`. Keep `useIsAdmin` and `useIsSales`.
- [ ] **Step 2: In `TeamManagement.tsx`** add a role `Select` (all six roles, labelled with `ROLE_LABELS`) to the create and edit user dialogs, send `role` in the create/update calls, and show the role label in the user list. Keep the existing "sales rep" filters (`u.role === 'sales'`) unchanged.
- [ ] **Step 3: Build `AuditLog.tsx`** — admin-only table (time, user, entity, action, field, old → new, reason) with filters for entity type and date range and page size 50 using `limit`/`offset`; add a route `/admin/audit` wrapped in `RoleGuard allowedRoles={['admin']}` in `App.tsx` and a sidebar link next to the other admin pages.
- [ ] **Step 4: Run** `cd frontend && npx tsc --noEmit && npm run build` — Expected: no errors.
- [ ] **Step 5: Manual check:** as admin create a user with role Controllers; log in as that user and confirm the admin pages redirect to `/`; as admin open Audit Log and see the user-create row.
- [ ] **Step 6: Commit** `feat(aes): role selection in team management and audit log page`.

---

### Task 6: Attachments backend

**Files:**
- Create: `backend/migrations/026_attachments.sql`, `backend/src/lib/attachments.ts`, `backend/src/models/attachmentModel.ts`, `backend/src/controllers/attachmentController.ts`, `backend/src/routes/attachments.ts`
- Modify: `backend/package.json` (add `multer`, `@types/multer`), `backend/src/routes/index.ts`, `docker-compose.prod.yml` (persistent volume for uploads)
- Test: `backend/src/__tests__/attachments.test.ts`

**Interfaces:**
- Consumes: `canViewAttachment`, `canUploadAttachment`, `isAttachmentCategory`, `seesAllRecords` (Task 1); `recordAudit` (Task 3); existing `findLeadById` and `requireAuth`.
- Produces in `lib/attachments.ts`:
  - `MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024`
  - `ALLOWED_EXTENSIONS: readonly string[]` = `.pdf .doc .docx .xls .xlsx .csv .png .jpg .jpeg .msg .eml`
  - `validateUpload(file: { size: number; originalname: string }, category: unknown): string | null` — error text or `null`; errors for: unknown category, size 0 ("File is empty"), size over the limit ("File exceeds 5 MB"), extension not allowed
  - `sanitizeFilename(name: string): string` — strips directory parts (both `/` and `\`), removes control characters, trims, truncates to 150 characters, falls back to `file` when empty
  - `resolveStoragePath(tenantId: string, storedName: string): string` — `${UPLOAD_DIR}/${tenantId}/${storedName}`; `UPLOAD_DIR` env, default `<backend>/uploads`
- Produces endpoints:
  - `POST /api/leads/:leadId/attachments` — multipart field `file`, text field `category`; 201 with `{ id, leadId, category, filename, size, uploadedByName, createdAt }`
  - `GET /api/leads/:leadId/attachments` — list, filtered to categories the caller can view
  - `GET /api/attachments/:id/download` — streams the file with `Content-Disposition: attachment`
  - `DELETE /api/attachments/:id` — admin, or the uploader if still allowed to upload that category
- Table `attachments`: `id UUID PK`, `tenant_id UUID NOT NULL REFERENCES tenants(id)`, `entity_type TEXT NOT NULL DEFAULT 'lead'`, `entity_id UUID NOT NULL`, `category TEXT NOT NULL CHECK (category IN ('bdc','costing','client_email','other'))`, `filename TEXT NOT NULL`, `stored_name TEXT NOT NULL`, `mime_type TEXT`, `size_bytes INT NOT NULL`, `uploaded_by UUID`, `uploaded_by_name TEXT`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`; index on `(tenant_id, entity_type, entity_id)`.
- Access rule (the assistant's call): the caller must be able to reach the lead (`seesAllRecords(role)` or lead owner, same as the lead endpoints), then `canViewAttachment` / `canUploadAttachment` for the category. A lead or attachment from another tenant is a 404, a category the caller may not view is a 403 on download and is omitted from lists.

- [ ] **Step 1: Write the failing tests** in `attachments.test.ts`: `validateUpload({size:5*1024*1024,originalname:'a.pdf'},'bdc')` is `null`; size `5*1024*1024+1` returns a message containing `5 MB`; size `0` returns a message containing `empty`; `a.exe` returns a message containing `type`; category `'secret'` returns a message containing `category`; `sanitizeFilename('../../etc/x.pdf') === 'x.pdf'`; `sanitizeFilename('C:\\a\\b.docx') === 'b.docx'`; `sanitizeFilename('   ') === 'file'`; `sanitizeFilename('a'.repeat(300) + '.pdf').length <= 150`.
- [ ] **Step 2: Run** `npx jest attachments` — Expected: FAIL.
- [ ] **Step 3: Implement** `lib/attachments.ts`.
- [ ] **Step 4: Run** `npx jest attachments` — Expected: PASS.
- [ ] **Step 5: `npm install multer` and `npm install -D @types/multer`**, write migration 026, the model (every query includes `tenant_id`), the controller (multer `memoryStorage` with `limits.fileSize = MAX_ATTACHMENT_BYTES`; map multer's `LIMIT_FILE_SIZE` to 413 `File exceeds 5 MB`; store as `${randomUUID()}${ext}`; delete the stored file if the database insert fails; audit `upload`, `download` and `delete` with entity type `attachment`), the routes, and mount them. Add an `uploads` named volume mounted at the path matching `UPLOAD_DIR` to the backend service in `docker-compose.prod.yml`.
- [ ] **Step 6: Run** `npx tsc --noEmit && npx jest` — Expected: PASS.
- [ ] **Step 7: Manual check** with `curl` against the dev server: upload a small PDF as admin (201); upload a 5 MB + 1 byte file (413); as an `om` user list a lead's attachments after an admin uploaded a `costing` file (empty list) and call its download URL (403); request an attachment id that does not exist (404).
- [ ] **Step 8: Commit** `feat(aes): lead attachments with 5 MB limit and category access rules`.

---

### Task 7: Attachments in the lead UI

**Files:**
- Create: `frontend/src/services/attachmentService.ts`, `frontend/src/components/leads/AttachmentsPanel.tsx`
- Modify: the lead detail dialog/page (find it with `Grep` for the component that shows a single lead's tabs or sections under `frontend/src/components/leads/` or `frontend/src/pages/sales/`)

**Interfaces:**
- Consumes: the Task 6 endpoints.
- Produces: `attachmentService` with `list(leadId): Promise<Attachment[]>`, `upload(leadId, file: File, category): Promise<Attachment>`, `remove(id): Promise<void>`, `downloadUrl(id): string`; `<AttachmentsPanel leadId={string} />`.

- [ ] **Step 1: Implement the service** with the existing `apiFetch`. Send `FormData` without a manual `Content-Type` header; read `apiFetch` first to see whether it forces JSON headers and adjust only if needed.
- [ ] **Step 2: Implement `AttachmentsPanel`** — category select (BDC, Costing sheet, Client email, Other), file input, a client-side 5 MB check with the message "File exceeds 5 MB", list with name, category, size, uploader, date, and Download / Delete actions. The server stays the source of truth for access: show its error message on failure.
- [ ] **Step 3: Mount the panel** in the lead detail view.
- [ ] **Step 4: Run** `cd frontend && npx tsc --noEmit && npm run build` — Expected: no errors.
- [ ] **Step 5: Manual check:** upload, download and delete a PDF on a lead; try a 6 MB file and an `.exe`; confirm the messages.
- [ ] **Step 6: Commit** `feat(aes): attachments panel on the lead view`.

---

### Task 8: Admin-editable inquiry sources and revision reasons

**Files:**
- Create: `backend/migrations/027_lookup_lists.sql`, `backend/src/lib/lookupLists.ts`, `frontend/src/components/settings/LookupListSettings.tsx`
- Modify: `backend/src/models/tenantConfigModel.ts`, `backend/src/controllers/tenantConfigController.ts`, `frontend/src/services/tenantService.ts`, `frontend/src/pages/admin/WorkspaceSettings.tsx`
- Test: `backend/src/__tests__/lookupLists.test.ts`

**Interfaces:**
- Produces:
  - `interface LookupItem { id: string; name: string }`, `interface LookupLists { inquirySources: LookupItem[]; revisionReasons: LookupItem[] }` (backend model and `tenantService.ts`)
  - `TenantConfig.lookupLists: LookupLists`; `upsertConfig` accepts `lookupLists?`
  - `validateLookupLists(v: unknown): string | null` in `lib/lookupLists.ts` — error text or `null`. Rules: must be an object with only the keys `inquirySources` and `revisionReasons` (unknown key → error); each value an array of at most 50 items; each item has a non-empty string `id` (max 50 characters) and a `name` that is 1–100 characters after trimming; ids unique within a list; names unique within a list ignoring case.
  - `PUT /api/tenant/config` accepts `lookupLists` and responds 400 `{ error }` with the validator's message.
- Migration 027: `ALTER TABLE tenant_configs ADD COLUMN IF NOT EXISTS lookup_lists JSONB NOT NULL DEFAULT '{}'::jsonb;` then, for rows where `lookup_lists = '{}'::jsonb`, set it to the seed lists from Global Constraints using ids `src_personal`, `src_direct_call`, `src_direct_email`, `src_facebook`, `src_instagram`, `src_bni`, `src_messenger`, `src_tender`, `src_fmi`, `src_kapruka`, `src_invoicing_only` and `rev_customer_request`, `rev_management_decision`, `rev_scope_modification`, `rev_wage_increase`. `getConfig` returns the same seeds when a tenant has no config row.
- Item ids are stable references for later phases; renaming an item does not change its id.

- [ ] **Step 1: Write the failing tests** in `lookupLists.test.ts`: a valid object is `null`; `{ inquirySources: [{id:'a',name:'  '}], revisionReasons: [] }` is an error; `[{id:'a',name:'Email'},{id:'b',name:'email'}]` is an error (duplicate ignoring case); duplicate ids is an error; `{ foo: [] }` is an error; 51 items is an error; a 101-character name is an error; a missing list key (`{ inquirySources: [...] }` only) is `null`.
- [ ] **Step 2: Run** `npx jest lookupLists` — Expected: FAIL.
- [ ] **Step 3: Implement** `validateLookupLists`.
- [ ] **Step 4: Run** `npx jest lookupLists` — Expected: PASS.
- [ ] **Step 5: Wire the backend:** migration 027, `mapConfig`/`upsertConfig`/default-config response, and validation plus the audit entry in `updateConfig` (the config audit rows come from Task 4).
- [ ] **Step 6: Build `LookupListSettings.tsx`** — one card per list with add, rename, remove, and move up/down; saves through the existing config update call; shows the server's validation error. Add both lists to `WorkspaceSettings.tsx`, matching the other settings sections' style.
- [ ] **Step 7: Run** `cd backend && npx tsc --noEmit && npx jest` and `cd ../frontend && npx tsc --noEmit && npm run build` — Expected: PASS.
- [ ] **Step 8: Manual check:** Workspace Settings shows the 11 sources and 4 reasons; add "Walk-in", save, reload, it persists; saving a duplicate name shows the error.
- [ ] **Step 9: Commit** `feat(aes): admin-editable inquiry sources and revision reasons`.

---

### Task 9: Phase 1 verification

**Files:** none (verification only; fix defects in the task that owns them).

- [ ] **Step 1: Full checks:** `cd backend && npx tsc --noEmit && npx jest`, then `cd ../frontend && npx tsc --noEmit && npm run build` — Expected: all pass.
- [ ] **Step 2: Fresh database run:** drop and recreate the local database, run `npm run migrate`, confirm migrations 024–027 apply once and a second run reports "All migrations already applied."
- [ ] **Step 3: Role walkthrough** against the dev server with one user per role: `controller`, `approver`, `om`, `legal` each cannot call `GET /api/users` (403), cannot read an admin-owned lead by id (403/404), and cannot call `GET /api/audit` (403); `sales` and `admin` behave as before.
- [ ] **Step 4: Run** `git status` and `git log --oneline main..deploy/aes`; confirm only intended files are committed and no client data files (`docs/AES/*.xlsx`) are staged.
- [ ] **Step 5: Report** to the user: what passed, anything skipped (for example the manual steps if no local database was available), and the open AES questions that block Phase 2 (rate editor, re-approval routing).
