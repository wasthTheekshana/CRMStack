/**
 * Regular job workflow as data. Pure: no I/O, so every rule is unit-testable.
 * Phase 2 covers intake through the client decision; the Awarded branch
 * (site code, legal, invoicing) is Phase 3.
 */
import type { Role } from './permissions'

export const REGULAR_STAGES = [
  'Inquiry Received',
  'Site Survey',
  'Costing',
  'Rate Approval',
  'Quotation Dispatch',
  'Client Follow-Up',
  'Awarded',
  'Lost',
  'Rejected',
] as const

export type JobState = { stage: string; status: string; firstApproverId: string | null }

export type JobAction =
  | 'reject' | 'schedule_site_visit' | 'submit_bdc' | 'start_costing' | 'complete_costing'
  | 'approve' | 'request_revision' | 'send_quotation' | 'award' | 'lose' | 'add_price'

export type ActionFacts = { hasBdcAttachment: boolean; priceVersionCount: number }
export type ActionInput = { role: Role; userId: string; reason?: string; qaNo?: string; quotationSentAt?: string }
export type NotifyTarget = 'om' | 'controller' | 'approver' | 'gm' | 'sales'

export type ActionResult =
  | { ok: true; state: JobState; notify: NotifyTarget[] }
  | { ok: false; error: string }

type Rule = {
  action: JobAction
  from: { stage: string; status?: string }[]
  roles: Role[]
  /** Returns an error message when a requirement is unmet. */
  check?: (state: JobState, input: ActionInput, facts: ActionFacts) => string | null
  to: (state: JobState, input: ActionInput) => JobState
  notify: NotifyTarget[] | ((state: JobState) => NotifyTarget[])
}

const present = (v: string | undefined) => typeof v === 'string' && v.trim().length > 0
const needReason = (label: string) => (_s: JobState, i: ActionInput) =>
  present(i.reason) ? null : `${label} is required`
const to = (stage: string, status: string, firstApproverId: string | null = null): JobState =>
  ({ stage, status, firstApproverId })

const RULES: Rule[] = [
  {
    // Jobs are created at Site Survey, so a non-viable inquiry must be rejectable there too.
    action: 'reject', from: [{ stage: 'Inquiry Received' }, { stage: 'Site Survey' }], roles: ['sales', 'admin'],
    check: needReason('A rejection reason'),
    to: () => to('Rejected', 'Rejected'), notify: [],
  },
  {
    action: 'schedule_site_visit', from: [{ stage: 'Site Survey' }], roles: ['om', 'admin'],
    to: () => to('Site Survey', 'Site Visit Scheduled'), notify: [],
  },
  {
    action: 'submit_bdc', from: [{ stage: 'Site Survey' }], roles: ['sales', 'admin'],
    check: (_s, _i, f) => (f.hasBdcAttachment ? null : 'Upload the BDC document before submitting'),
    to: () => to('Costing', 'Pending Costing'), notify: ['controller'],
  },
  {
    action: 'start_costing', from: [{ stage: 'Costing', status: 'Pending Costing' }], roles: ['controller', 'admin'],
    to: () => to('Costing', 'In Progress'), notify: [],
  },
  {
    action: 'complete_costing', from: [{ stage: 'Costing', status: 'In Progress' }], roles: ['controller', 'admin'],
    check: (_s, i, f) =>
      !present(i.qaNo) ? 'A QA / QAE reference number is required'
      : f.priceVersionCount < 1 ? 'Enter a price before completing costing'
      : null,
    to: () => to('Rate Approval', 'Pending Chaminda Approval'), notify: ['approver'],
  },
  {
    // A3: a fixed order. Chaminda (role approver) first, then the General Manager (role gm).
    action: 'approve', from: [{ stage: 'Rate Approval', status: 'Pending Chaminda Approval' }], roles: ['approver', 'admin'],
    to: (_s, i) => to('Rate Approval', 'Pending GM Approval', i.userId), notify: ['gm'],
  },
  {
    action: 'approve', from: [{ stage: 'Rate Approval', status: 'Pending GM Approval' }], roles: ['gm', 'admin'],
    check: (s, i) => (s.firstApproverId && s.firstApproverId === i.userId
      ? 'The final approval must come from a different approver' : null),
    to: () => to('Quotation Dispatch', 'Ready to Send'), notify: ['sales'],
  },
  {
    action: 'request_revision', from: [{ stage: 'Rate Approval' }], roles: ['approver', 'gm', 'admin'],
    check: needReason('A revision reason'),
    to: () => to('Costing', 'In Progress'), notify: ['controller'],
  },
  {
    action: 'send_quotation', from: [{ stage: 'Quotation Dispatch', status: 'Ready to Send' }], roles: ['sales', 'admin'],
    check: (_s, i) => (present(i.quotationSentAt) ? null : 'The quotation sent date is required'),
    to: () => to('Client Follow-Up', 'Awaiting Confirmation'), notify: [],
  },
  {
    action: 'award', from: [{ stage: 'Client Follow-Up' }], roles: ['sales', 'admin'],
    to: () => to('Awarded', 'Awarded'), notify: [],
  },
  {
    action: 'lose', from: [{ stage: 'Client Follow-Up' }], roles: ['sales', 'admin'],
    check: needReason('A loss reason'),
    to: () => to('Lost', 'Lost'), notify: [],
  },
  {
    // A1: the controller prices the job while it is costed or awaiting approval.
    // Editing a rate that is already pending approval restarts approval at Chaminda.
    action: 'add_price', from: [{ stage: 'Costing' }, { stage: 'Rate Approval' }], roles: ['controller', 'admin'],
    to: (s) => (s.stage === 'Rate Approval' ? to('Rate Approval', 'Pending Chaminda Approval') : s),
    notify: (s) => (s.stage === 'Rate Approval' ? ['approver'] : []),
  },
  {
    // A1/A2: once the quote is out, sales revise the rate and it goes through approval again.
    action: 'add_price', from: [{ stage: 'Quotation Dispatch' }, { stage: 'Client Follow-Up' }], roles: ['sales', 'admin'],
    to: () => to('Rate Approval', 'Pending Chaminda Approval'), notify: ['approver'],
  },
]

/**
 * On a job lead, stage and price are owned by the workflow (actions and the price
 * endpoint). Returns an error message when a generic lead edit tries to change them.
 */
export function lockedFieldChange(
  existing: { salesStage: unknown; estimatedRevenue: unknown },
  incoming: { salesStage?: unknown; estimatedRevenue?: unknown },
): string | null {
  if (incoming.salesStage !== undefined && incoming.salesStage !== existing.salesStage) {
    return 'The stage of a job is controlled by its workflow and cannot be edited directly'
  }
  if (incoming.estimatedRevenue !== undefined && Number(incoming.estimatedRevenue) !== Number(existing.estimatedRevenue)) {
    return 'The price of a job is managed through price versions and cannot be edited directly'
  }
  return null
}

const STAGE_STYLE: Record<string, { color: string; probability: number }> = {
  'Inquiry Received':   { color: '#F97316', probability: 10 },
  'Site Survey':        { color: '#3B82F6', probability: 20 },
  'Costing':            { color: '#6366F1', probability: 30 },
  'Rate Approval':      { color: '#8B5CF6', probability: 45 },
  'Quotation Dispatch': { color: '#A855F7', probability: 60 },
  'Client Follow-Up':   { color: '#EC4899', probability: 75 },
  'Awarded':            { color: '#22C55E', probability: 100 },
  'Lost':               { color: '#6B7280', probability: 0 },
  'Rejected':           { color: '#9CA3AF', probability: 0 },
}

/** Kanban stage config (tenant salesStages shape) for the Regular pipeline. */
export function regularStageConfig() {
  return REGULAR_STAGES.map((name, order) => ({
    id: `reg_${order}`,
    name,
    color: STAGE_STYLE[name].color,
    probability: STAGE_STYLE[name].probability,
    order,
    isWon: name === 'Awarded',
  }))
}

/** Extra lead_jobs columns an action writes (column name → value). */
export function fieldsSetByAction(action: JobAction, input: ActionInput, now: Date): Record<string, unknown> {
  switch (action) {
    case 'submit_bdc':     return { bdc_submitted_at: now }
    case 'complete_costing': return { qa_no: input.qaNo!.trim() }
    case 'send_quotation': return { quotation_sent_at: input.quotationSentAt!.trim() }
    case 'reject':         return { reject_reason: input.reason!.trim() }
    case 'lose':           return { loss_reason: input.reason!.trim(), decided_at: now }
    case 'award':          return { decided_at: now }
    default:               return {}
  }
}

export const ACTIONS: readonly JobAction[] = [
  'reject', 'schedule_site_visit', 'submit_bdc', 'start_costing', 'complete_costing',
  'approve', 'request_revision', 'send_quotation', 'award', 'lose', 'add_price',
]

/**
 * Actions the user could take on a job right now, judged by role and stage only.
 * Missing inputs (reason, QA number, BDC upload, a price) do not hide an action:
 * the server then explains what is missing when it is attempted.
 */
export function allowedActionsFor(state: JobState, role: Role, userId: string): JobAction[] {
  const input: ActionInput = { role, userId, reason: 'x', qaNo: 'x', quotationSentAt: '2000-01-01' }
  const facts: ActionFacts = { hasBdcAttachment: true, priceVersionCount: 1 }
  return ACTIONS.filter((a) => applyAction(state, a, input, facts).ok)
}

export function applyAction(
  state: JobState,
  action: JobAction,
  input: ActionInput,
  facts: ActionFacts,
): ActionResult {
  const candidates = RULES.filter((r) => r.action === action)
  const rule = candidates.find((r) =>
    r.from.some((f) => f.stage === state.stage && (f.status === undefined || f.status === state.status)))
  if (!rule) return { ok: false, error: `"${action}" is not allowed at ${state.stage} / ${state.status}` }
  if (!rule.roles.includes(input.role)) return { ok: false, error: `Your role cannot perform "${action}"` }
  const problem = rule.check?.(state, input, facts)
  if (problem) return { ok: false, error: problem }
  const next = rule.to(state, input)
  const notify = typeof rule.notify === 'function' ? rule.notify(state) : rule.notify
  return { ok: true, state: next, notify }
}
