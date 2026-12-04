# AES Sales Pipeline, Quotation & Job Tracking — Design

Date: 2026-12-04 · Branch: `deploy/aes` (from `main`; separate line like `deploy/fmi`, never merged to `main` unless asked)
Client scope (for AES sign-off): `docs/AES/AES_Scope_Document_v0.1.docx`

## Intent and why

AES tracks inquiries and quotations in two Excel workbooks (Regular Jobs, Special Jobs). They want the existing Sale Funnel interface adapted to their process: three job tracks (Regular, Special, Petty Cost), role-owned stage hand-offs, versioned and confidential pricing, reminders, a funnel dashboard, exports and an audit trail.

## Goals

- Three tracks, each with its own form, reference series, stages and reminders, on top of the existing leads / companies / contacts / kanban.
- Six roles enforced on the server: Marketing/Sales, Controllers, Approvers, Operation Managers, Legal, Admin.
- Price versions (up to ~10) with mandatory reason, re-approval, and server-side price hiding.
- Audit log of every status change, field edit and price revision.
- Attachments (5 MB per file) on jobs.
- Admin-editable dropdowns: inquiry sources, revision reasons, stages, reminder lead times.

## Non-goals

- Oracle/ERP integration (site code is typed in).
- Monthly billing and post-costing.
- A separate app or new frontend framework.
- Importing Excel history (optional, decided later by AES).

## Anti-goals

- Hiding prices only in the UI. Restricted roles must not get prices from any API response.
- Changes to `main` or `deploy/fmi`.
- Overwriting a rate instead of versioning it.

## Constraints

- Stack stays Express + PostgreSQL + React/TypeScript/Zustand; multi-tenant (`tenant_id` on every table, queries scoped by tenant).
- `users.role` currently has `CHECK (role IN ('admin','sales'))`; JWT payload carries `role`.
- Existing per-tenant config lives in `tenant_configs` (stages, solutions, custom fields, visible fields, branding).
- Migrations are numbered SQL files in `backend/migrations` (latest on `main`: 023).
- AES answers to the scope document's open questions are pending; phase 2 depends on questions 3 and 4 (rate editor, re-approval routing).

## Approaches considered

1. **Two fixed pipelines hard-coded (Regular, Special).** Fastest first demo, but Petty Cost already makes it three, and every new track is code. Rejected.
2. **Separate "jobs" module beside leads.** Clean model but duplicates clients, contacts, kanban, notifications and the Excel import. Rejected.
3. **Tracks as configuration on the existing leads (chosen, assistant's call).** Each track defines stages, fields, owning roles and reminders; price versions, attachments and audit entries are side tables. Reuses the funnel UI. Cost: a more general stage/permission model up front.

## Decided

- Build in five phases, each independently working: (1) foundation, (2) Regular pipeline, (3) Awarded branch, (4) Special and Petty Cost, (5) dashboard, alerts, exports.
- Petty Cost uses the Special Jobs workflow; an Admin selects who can see its prices.
- Start with phase 1.

## Phase 1 — Foundation (first plan)

1. **Roles and permissions:** extend roles to `admin`, `sales` (Marketing/Sales), `controller`, `approver`, `om`, `legal`; replace the CHECK constraint; a central permission helper used by route middleware; JWT/role types updated on backend and frontend; user management UI can assign them.
2. **Audit log:** `audit_log` table (tenant, user, entity, entity id, action, field, old value, new value, reason, timestamp) plus a small service used by controllers.
3. **Attachments:** `attachments` table and upload/download endpoints for a lead (5 MB limit, allowed types, tenant-scoped storage path), access checked through the permission helper.
4. **Admin-editable lists:** inquiry sources (seeded with the Special Jobs list: Personal Contact, Direct Call, Direct Email, Facebook, Instagram, BNI, Messenger, Tender, FMI, Kapruka, Invoicing only) and revision reasons, editable in settings.

## Left to the builder

File layout, migration numbering on this branch, storage location for uploads, exact permission matrix wiring, and test approach, following existing code patterns.
