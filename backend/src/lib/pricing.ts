/**
 * Price visibility and validation rules. Pure.
 * Assumptions A1 (rate editor) and A4 (who sees price) live here so a
 * different AES answer changes one function.
 */
import type { Role } from './permissions'

export const MAX_PRICE_VERSIONS = 10
/** Authorised revisions after the original rate. Only an admin may go beyond this (demo feedback, Dec 2026). */
export const MAX_AUTHORISED_REVISIONS = 3
const REVISION_LIMIT_ERROR = `A rate can be revised at most ${MAX_AUTHORISED_REVISIONS} revisions; ask an admin to authorise more`

/**
 * A1 (ruling): the controller prices the job while it is being costed; sales revise the
 * rate once the quote is out. This is the coarse role gate; the workflow's add_price
 * rules decide which stages each role may act at.
 */
export function canEditPrice(role: Role): boolean {
  // The OM costs Special jobs; the workflow only offers add_price to them at Special stages.
  return role === 'controller' || role === 'sales' || role === 'admin' || role === 'om'
}

export const SALES_VISIBLE_STAGES = [
  'Quotation Dispatch', 'Client Follow-Up', 'Awarded', 'Lost',
  'Special Quotation', 'Special Confirmation', 'Scheduled Backlog', 'Completed',
  'Pest Quotation', 'Pest Follow-Up', 'Pest Execution',
]

/**
 * A4: admin/controller/approver/gm always; sales once the quote can go out; legal never.
 * Q5 (ruling): the OM never sees a Regular rate, but costs Special jobs and so sees their rate
 * (callers have already limited the OM to jobs assigned to them).
 */
export function canViewPrice(role: Role, stage: string, track?: string): boolean {
  if (role === 'admin' || role === 'controller' || role === 'approver' || role === 'gm') return true
  if (role === 'sales') return SALES_VISIBLE_STAGES.includes(stage)
  if (role === 'om') return track === 'special' || track === 'petty'
  return false
}

/** canViewPrice as an SQL condition on lead_jobs (alias `j`), for totals. */
export function priceVisibleSql(role: Role): string {
  if (role === 'admin' || role === 'controller' || role === 'approver' || role === 'gm') return 'TRUE'
  // Stage names are the constants above, never user input.
  if (role === 'sales') return `j.stage IN (${SALES_VISIBLE_STAGES.map((s) => `'${s}'`).join(', ')})`
  if (role === 'om') return `j.track IN ('special', 'petty')`
  return 'FALSE'
}

export interface NewPrice {
  amount:           number
  reasonId?:        string
  notes?:           string
  clientRequestAt?: Date
}

const MAX_NOTES = 2000

export function validateNewPrice(
  body: unknown,
  versionCount: number,
  validReasonIds: string[],
  role?: string,
): { ok: true; value: NewPrice } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'Invalid request body' }
  const src = body as Record<string, unknown>

  if (versionCount >= MAX_PRICE_VERSIONS) {
    return { ok: false, error: `A job can have at most ${MAX_PRICE_VERSIONS} price versions` }
  }

  if (role && role !== 'admin' && versionCount >= 1 + MAX_AUTHORISED_REVISIONS) {
    return { ok: false, error: REVISION_LIMIT_ERROR }
  }

  const amount = src.amount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: 'amount must be a number of zero or more' }
  }
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    return { ok: false, error: 'amount can have at most 2 decimal places' }
  }

  let reasonId: string | undefined
  if (versionCount >= 1) {
    reasonId = typeof src.reasonId === 'string' ? src.reasonId : undefined
    if (!reasonId) return { ok: false, error: 'A revision reason is required for every price after the first' }
    if (!validReasonIds.includes(reasonId)) return { ok: false, error: 'Unknown revision reason' }
  }

  let notes: string | undefined
  if (typeof src.notes === 'string' && src.notes.trim()) {
    notes = src.notes.trim()
    if (notes.length > MAX_NOTES) return { ok: false, error: `notes must be at most ${MAX_NOTES} characters` }
  }

  let clientRequestAt: Date | undefined
  if (src.clientRequestAt !== undefined && src.clientRequestAt !== null && src.clientRequestAt !== '') {
    const d = new Date(String(src.clientRequestAt))
    if (Number.isNaN(d.getTime())) return { ok: false, error: 'clientRequestAt is not a valid date' }
    clientRequestAt = d
  }

  return { ok: true, value: { amount, ...(reasonId ? { reasonId } : {}), ...(notes ? { notes } : {}), ...(clientRequestAt ? { clientRequestAt } : {}) } }
}

/** Copy of a lead with its amount hidden when the viewer may not see prices. */
export function redactLead<T extends { estimatedRevenue?: unknown }>(lead: T, canView: boolean): T {
  return canView ? lead : { ...lead, estimatedRevenue: null }
}

/**
 * A1 (ruling): AES wants a single person to enter or change rates. When the admin designates a rate
 * editor, only that user (and admin) may price Regular jobs. The OM's costing of Special and
 * Pest Control jobs is separate and not limited by it.
 */
export function canChangeRate(p: { role: Role; userId: string; track: string; rateEditorId: string | null }): boolean {
  if (!canEditPrice(p.role)) return false
  if (p.role === 'admin') return true
  if (p.track !== 'regular') return true
  return !p.rateEditorId || p.userId === p.rateEditorId
}

/**
 * Rules that must hold at the moment a version is inserted, so they are checked again inside the
 * row lock (two first prices submitted together would both have passed the earlier, unlocked check).
 */
export function versionPreconditionError(existingVersions: number, reasonId: string | undefined, role?: string): string | null {
  if (role && role !== 'admin' && existingVersions >= 1 + MAX_AUTHORISED_REVISIONS) return REVISION_LIMIT_ERROR
  if (existingVersions >= 1 && !reasonId) return 'A revision reason is required for every price after the first'
  return null
}
