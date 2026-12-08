/**
 * Job workflow as data for the Regular and Special tracks. Pure: no I/O, so every
 * rule is unit-testable. Stage names are unique per track (apart from the shared
 * Lost and Rejected), so a rule's `from` stage selects the track it applies to.
 */
import type { Role } from './permissions'
import { todayInColombo } from './dates'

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

/**
 * Special track (6 stages: the first, "inquiry logged", is job creation, so the board starts at
 * Special Costing). Controllers are skipped: the OM costs it and management approves it.
 */
export const SPECIAL_STAGES = [
  'Special Costing',
  'Special Quotation',
  'Special Confirmation',
  'Scheduled Backlog',
  'Completed',
  'Lost',
  'Rejected',
] as const

export type JobState = { stage: string; status: string; firstApproverId: string | null }

export type JobAction =
  | 'reject' | 'schedule_site_visit' | 'submit_bdc' | 'start_costing' | 'complete_costing'
  | 'approve' | 'request_revision' | 'send_quotation' | 'award' | 'lose' | 'add_price'
  | 'enter_site_code' | 'sign_agreement' | 'record_invoice' | 'complete_job'

export type ActionFacts = { hasBdcAttachment: boolean; priceVersionCount: number; invoiceRecorded: boolean }
export type ActionInput = {
  role: Role; userId: string; reason?: string; qaNo?: string; quotationSentAt?: string
  siteCode?: string; agreementSignedAt?: string; invoiced?: boolean
  executionDate?: string; targetMonth?: string; dueDate?: string
}
export type NotifyTarget = 'om' | 'controller' | 'approver' | 'gm' | 'sales' | 'legal'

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
/** Matches the VARCHAR(100) columns for the site code and QA number. */
const MAX_CODE = 100
const tooLong = (v: string | undefined) => (v?.trim().length ?? 0) > MAX_CODE
const needReason = (label: string) => (_s: JobState, i: ActionInput) =>
  present(i.reason) ? null : `${label} is required`
/** True for a real calendar date written YYYY-MM-DD. */
export function isValidIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** The agreement runs one year from its signed date (a 29 February start ends on 28 February). */
export function agreementExpiry(signedAt: string): string {
  const [y, m, d] = signedAt.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  const day = Math.min(d, lastDay)
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const todayIso = () => todayInColombo()

// Statuses inside the Awarded stage. Site code (Controllers) and the legal agreement run in parallel.
const AWARDED = 'Awarded'
const SITE_DONE = 'Site Code Entered'
const AGREEMENT_DONE = 'Agreement Signed'
const BOTH_DONE = 'Site Code & Agreement Done'

const to = (stage: string, status: string, firstApproverId: string | null = null): JobState =>
  ({ stage, status, firstApproverId })

function siteCodeRules(): Rule[] {
  const base = {
    action: 'enter_site_code' as const, roles: ['controller', 'admin'] as Role[],
    check: (_s: JobState, i: ActionInput) =>
      (!present(i.siteCode) ? 'The Oracle site code is required'
      : tooLong(i.siteCode) ? `The site code must be at most ${MAX_CODE} characters` : null),
    notify: ['sales'] as NotifyTarget[],
  }
  return [
    { ...base, from: [{ stage: 'Awarded', status: AWARDED }], to: () => to('Awarded', SITE_DONE) },
    { ...base, from: [{ stage: 'Awarded', status: AGREEMENT_DONE }], to: () => to('Awarded', BOTH_DONE) },
  ]
}

function agreementRules(): Rule[] {
  const base = {
    action: 'sign_agreement' as const, roles: ['legal', 'sales', 'admin'] as Role[],
    check: (_s: JobState, i: ActionInput) => {
      const d = i.agreementSignedAt?.trim()
      if (!d) return 'The agreement signed date is required'
      if (!isValidIsoDate(d)) return 'The agreement signed date is not a valid date'
      return d > todayIso() ? 'The agreement signed date cannot be in the future' : null
    },
    notify: [] as NotifyTarget[],
  }
  return [
    { ...base, from: [{ stage: 'Awarded', status: AWARDED }], to: () => to('Awarded', AGREEMENT_DONE) },
    { ...base, from: [{ stage: 'Awarded', status: SITE_DONE }], to: () => to('Awarded', BOTH_DONE) },
  ]
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const S_COSTING = 'Special Costing'
const S_QUOTE = 'Special Quotation'
const S_CONFIRM = 'Special Confirmation'
const S_BACKLOG = 'Scheduled Backlog'
const S_PENDING_COST = 'Pending Costing'
const S_PENDING_APPR = 'Pending Approval'
const MANAGEMENT: Role[] = ['approver', 'gm', 'admin']

/** The quotation needs a due date and either an execution date or a target month (section 4, stage 3). */
function specialQuotationCheck(_s: JobState, i: ActionInput): string | null {
  const sent = i.quotationSentAt?.trim()
  if (!sent) return 'The quotation sent date is required'
  if (!isValidIsoDate(sent)) return 'The quotation sent date is not a valid date'
  const due = i.dueDate?.trim()
  if (!due) return 'The due / expiry date is required'
  if (!isValidIsoDate(due)) return 'The due / expiry date is not a valid date'
  if (due < sent) return 'The due date cannot be before the quotation date'
  const exec = i.executionDate?.trim()
  const month = i.targetMonth?.trim()
  if (!exec && !month) return 'A scheduled execution date or a target month is required'
  if (exec && !isValidIsoDate(exec)) return 'The execution date is not a valid date'
  if (month && !MONTH_RE.test(month)) return 'The target month must be written YYYY-MM'
  return null
}

/**
 * Special track. No site code, no legal agreement. Ruling Q5: the OM costs the job and sees its rate;
 * one management approval (Chaminda or the GM) releases it, since the two-step chain is a Regular rule.
 */
function specialRules(): Rule[] {
  return [
    {
      action: 'reject', from: [{ stage: S_COSTING }], roles: ['sales', 'admin'],
      check: needReason('A rejection reason'),
      to: () => to('Rejected', 'Rejected'), notify: [],
    },
    {
      action: 'add_price', from: [{ stage: S_COSTING }], roles: ['om', 'admin'],
      to: () => to(S_COSTING, S_PENDING_COST), notify: [],
    },
    {
      action: 'complete_costing', from: [{ stage: S_COSTING, status: S_PENDING_COST }], roles: ['om', 'admin'],
      check: (_s, _i, f) => (f.priceVersionCount < 1 ? 'Enter a price before completing costing' : null),
      to: () => to(S_COSTING, S_PENDING_APPR), notify: ['approver', 'gm'],
    },
    {
      action: 'approve', from: [{ stage: S_COSTING, status: S_PENDING_APPR }], roles: MANAGEMENT,
      to: () => to(S_QUOTE, 'Ready to Send'), notify: ['sales'],
    },
    {
      action: 'request_revision', from: [{ stage: S_COSTING, status: S_PENDING_APPR }], roles: MANAGEMENT,
      check: needReason('A revision reason'),
      to: () => to(S_COSTING, S_PENDING_COST), notify: ['om'],
    },
    {
      // A rate changed after approval goes through approval again.
      action: 'add_price', from: [{ stage: S_QUOTE }, { stage: S_CONFIRM }], roles: ['sales', 'om', 'admin'],
      to: () => to(S_COSTING, S_PENDING_APPR), notify: ['approver', 'gm'],
    },
    {
      action: 'send_quotation', from: [{ stage: S_QUOTE, status: 'Ready to Send' }], roles: ['sales', 'admin'],
      check: specialQuotationCheck,
      to: () => to(S_CONFIRM, 'Awaiting Confirmation'), notify: [],
    },
    {
      action: 'award', from: [{ stage: S_CONFIRM }], roles: ['sales', 'admin'],
      to: () => to(S_BACKLOG, 'Scheduled'), notify: ['om'],
    },
    {
      action: 'lose', from: [{ stage: S_CONFIRM }], roles: ['sales', 'admin'],
      check: needReason('A loss reason'),
      to: () => to('Lost', 'Lost'), notify: [],
    },
    {
      action: 'complete_job', from: [{ stage: S_BACKLOG, status: 'Scheduled' }], roles: ['om', 'sales', 'admin'],
      to: () => to('Completed', 'Completed'), notify: [],
    },
  ]
}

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
      : tooLong(i.qaNo) ? `The QA / QAE number must be at most ${MAX_CODE} characters`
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
    check: (_s, i) =>
      (!present(i.quotationSentAt) ? 'The quotation sent date is required'
      : !isValidIsoDate(i.quotationSentAt!.trim()) ? 'The quotation sent date is not a valid date' : null),
    to: () => to('Client Follow-Up', 'Awaiting Confirmation'), notify: [],
  },
  {
    action: 'award', from: [{ stage: 'Client Follow-Up' }], roles: ['sales', 'admin'],
    to: () => to('Awarded', AWARDED), notify: ['controller', 'legal'],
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
  ...siteCodeRules(),
  ...agreementRules(),
  {
    // Stage 10: after the site code exists, sales record whether the first-month invoice was raised.
    action: 'record_invoice', from: [{ stage: 'Awarded', status: SITE_DONE }, { stage: 'Awarded', status: BOTH_DONE }],
    roles: ['sales', 'admin'],
    check: (_s, i, f) => (typeof i.invoiced !== 'boolean' ? 'Say whether the first-month invoice was raised (Yes or No)'
      : f.invoiceRecorded ? 'The first-month invoice has already been recorded' : null),
    to: (s) => s, notify: [],
  },
  {
    // A1/A2: once the quote is out, sales revise the rate and it goes through approval again.
    action: 'add_price', from: [{ stage: 'Quotation Dispatch' }, { stage: 'Client Follow-Up' }], roles: ['sales', 'admin'],
    to: () => to('Rate Approval', 'Pending Chaminda Approval'), notify: ['approver'],
  },
  ...specialRules(),
]

/**
 * On a job lead, stage and price are owned by the workflow (actions and the price
 * endpoint). Returns an error message when a generic lead edit tries to change them.
 */
export function lockedFieldChange(
  existing: { salesStage: unknown; estimatedRevenue: unknown },
  incoming: { salesStage?: unknown; estimatedRevenue?: unknown },
  /** Every price the job has had. A form opened before a revision echoes one of these (or 0). */
  pastAmounts: number[] = [],
): string | null {
  if (incoming.salesStage !== undefined && incoming.salesStage !== existing.salesStage) {
    return 'The stage of a job is controlled by its workflow and cannot be edited directly. If the job moved while you had it open, reopen it and save again.'
  }
  if (incoming.estimatedRevenue === undefined) return null
  const amount = Number(incoming.estimatedRevenue)
  // A stale echo is not an edit; the caller never writes a job's amount onto the lead anyway.
  const stale = pastAmounts.length > 0 && (amount === 0 || pastAmounts.includes(amount))
  if (amount !== Number(existing.estimatedRevenue) && !stale) {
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
  'Special Costing':      { color: '#0EA5E9', probability: 30 },
  'Special Quotation':    { color: '#14B8A6', probability: 60 },
  'Special Confirmation': { color: '#F59E0B', probability: 75 },
  'Scheduled Backlog':    { color: '#16A34A', probability: 100 },
  'Completed':            { color: '#15803D', probability: 100 },
}

/** Win probability of a job stage, as shown on the board. */
export const stageProbability = (stage: string): number => STAGE_STYLE[stage]?.probability ?? 0

const WON_STAGES = ['Awarded', 'Scheduled Backlog', 'Completed']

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

/**
 * Kanban stage config for every track on one board: Regular stages, then Special stages,
 * with the shared Lost and Rejected columns last. Regular ids keep their `reg_` numbers.
 */
export function allStageConfig() {
  const regularActive = REGULAR_STAGES.slice(0, 7)
  const specialActive = SPECIAL_STAGES.filter((s) => s !== 'Lost' && s !== 'Rejected')
  const entries: { id: string; name: string }[] = [
    ...regularActive.map((name, i) => ({ id: `reg_${i}`, name })),
    ...specialActive.map((name, i) => ({ id: `spc_${i}`, name })),
    { id: 'reg_7', name: 'Lost' },
    { id: 'reg_8', name: 'Rejected' },
  ]
  return entries.map(({ id, name }, order) => ({
    id, name, order,
    color: STAGE_STYLE[name].color,
    probability: STAGE_STYLE[name].probability,
    isWon: WON_STAGES.includes(name),
  }))
}

/** Extra lead_jobs columns an action writes (column name → value). */
export function fieldsSetByAction(
  action: JobAction, input: ActionInput, now: Date, before?: JobState,
): Record<string, unknown> {
  switch (action) {
    case 'approve':        return before?.status === 'Pending GM Approval' || before?.stage === S_COSTING ? { approved_at: now } : {}
    case 'complete_job':   return { completed_at: now }
    case 'enter_site_code': return { site_code: input.siteCode!.trim(), site_code_at: now }
    case 'sign_agreement': {
      const d = input.agreementSignedAt!.trim()
      return { agreement_signed_at: d, agreement_expires_at: agreementExpiry(d) }
    }
    case 'record_invoice': return { first_month_invoiced: input.invoiced, invoice_recorded_at: now }
    case 'submit_bdc':     return { bdc_submitted_at: now }
    case 'complete_costing': return input.qaNo?.trim() ? { qa_no: input.qaNo.trim() } : {}
    case 'send_quotation':
      if (before?.stage === S_QUOTE) {
        return {
          quotation_sent_at: input.quotationSentAt!.trim(),
          execution_date: input.executionDate?.trim() || null,
          target_month: input.targetMonth?.trim() || null,
          due_date: input.dueDate!.trim(),
        }
      }
      return { quotation_sent_at: input.quotationSentAt!.trim() }
    case 'reject':         return { reject_reason: input.reason!.trim() }
    case 'lose':           return { loss_reason: input.reason!.trim(), decided_at: now }
    case 'award':          return { decided_at: now }
    default:               return {}
  }
}

export const ACTIONS: readonly JobAction[] = [
  'reject', 'schedule_site_visit', 'submit_bdc', 'start_costing', 'complete_costing',
  'approve', 'request_revision', 'send_quotation', 'award', 'lose', 'add_price',
  'enter_site_code', 'sign_agreement', 'record_invoice', 'complete_job',
]

/**
 * Actions the user could take on a job right now, judged by role and stage only.
 * Missing inputs (reason, QA number, BDC upload, a price) do not hide an action:
 * the server then explains what is missing when it is attempted.
 */
export function allowedActionsFor(state: JobState, role: Role, userId: string, invoiceRecorded = false): JobAction[] {
  const input: ActionInput = {
    role, userId, reason: 'x', qaNo: 'x', quotationSentAt: '2000-01-01',
    siteCode: 'x', agreementSignedAt: '2000-01-01', invoiced: true,
    executionDate: '2000-01-02', dueDate: '2000-01-02',
  }
  const facts: ActionFacts = { hasBdcAttachment: true, priceVersionCount: 1, invoiceRecorded }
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
