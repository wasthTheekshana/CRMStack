import {
  SPECIAL_STAGES, allStageConfig, allowedActionsFor, applyAction, fieldsSetByAction,
  JobState, ActionFacts, ActionInput, JobAction,
} from '../lib/regularWorkflow'
import { canSeeJob, visibleStages, QUEUE_STAGES } from '../lib/jobVisibility'
import { canViewPrice, canEditPrice } from '../lib/pricing'
import { validateNewSpecialJob } from '../lib/jobInput'
import { jobRef } from '../lib/jobRef'

const st = (stage: string, status: string, firstApproverId: string | null = null): JobState => ({ stage, status, firstApproverId })
const facts = (o: Partial<ActionFacts> = {}): ActionFacts => ({ hasBdcAttachment: false, priceVersionCount: 1, invoiceRecorded: false, ...o })
const inp = (role: ActionInput['role'], o: Partial<ActionInput> = {}): ActionInput => ({ role, userId: 'u1', ...o })

function ok(state: JobState, action: JobAction, input: ActionInput, f = facts()) {
  const r = applyAction(state, action, input, f)
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`)
  return r
}
function err(state: JobState, action: JobAction, input: ActionInput, f = facts()) {
  const r = applyAction(state, action, input, f)
  if (r.ok) throw new Error('expected an error')
  return r.error
}

const COSTING = 'Special Costing', APPROVAL = 'Special Rate Approval', QUOTE = 'Special Quotation', CONFIRM = 'Special Confirmation'
const PENDING_COST = 'Pending Costing', PENDING_APPR = 'Pending Approval'

describe('Special workflow: costing by the controller and rate approval', () => {
  it('the controller enters the price and completes costing; management is notified', () => {
    const r = ok(st(COSTING, PENDING_COST), 'complete_costing', inp('controller'))
    expect(r.state).toEqual(st(APPROVAL, PENDING_APPR))
    expect(r.notify).toEqual(['approver', 'gm'])
  })
  it('costing needs a price, and no QA number', () => {
    expect(err(st(COSTING, PENDING_COST), 'complete_costing', inp('controller'), facts({ priceVersionCount: 0 }))).toMatch(/price/i)
  })
  it('the OM cannot cost a Special job any more', () => {
    err(st(COSTING, PENDING_COST), 'complete_costing', inp('om'))
    err(st(COSTING, PENDING_COST), 'add_price', inp('om'))
  })
  it('one management approval (approver, GM or admin) releases the quote to sales', () => {
    for (const role of ['approver', 'gm', 'admin'] as const) {
      const r = ok(st(APPROVAL, PENDING_APPR), 'approve', inp(role))
      expect(r.state).toEqual(st(QUOTE, 'Ready to Send'))
      expect(r.notify).toEqual(['sales'])
    }
  })
  it('only management approves; the OM and sales cannot', () => {
    err(st(APPROVAL, PENDING_APPR), 'approve', inp('om'))
    err(st(APPROVAL, PENDING_APPR), 'approve', inp('sales'))
  })
  it('approval is only possible once costing is complete', () => {
    err(st(COSTING, PENDING_COST), 'approve', inp('approver'))
  })
  it('a revision needs a reason and returns the job to the controller', () => {
    err(st(APPROVAL, PENDING_APPR), 'request_revision', inp('approver'))
    const r = ok(st(APPROVAL, PENDING_APPR), 'request_revision', inp('gm', { reason: 'Too low' }))
    expect(r.state).toEqual(st(COSTING, PENDING_COST))
    expect(r.notify).toEqual(['controller'])
  })
  it('the price cannot be edited while it awaits approval (request a revision instead)', () => {
    err(st(APPROVAL, PENDING_APPR), 'add_price', inp('controller'))
    expect(ok(st(COSTING, PENDING_COST), 'add_price', inp('controller')).state).toEqual(st(COSTING, PENDING_COST))
  })
  it('sales may reject a Special inquiry with a reason', () => {
    err(st(COSTING, PENDING_COST), 'reject', inp('sales'))
    expect(ok(st(COSTING, PENDING_COST), 'reject', inp('sales', { reason: 'Out of scope' })).state).toEqual(st('Rejected', 'Rejected'))
  })
})

describe('Special workflow: quotation and confirmation', () => {
  const full = { quotationSentAt: '2026-12-01', executionDate: '2027-01-15', dueDate: '2026-12-31' }
  it('sales send the quotation with a due date and an execution date', () => {
    const r = ok(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', full))
    expect(r.state).toEqual(st(CONFIRM, 'Awaiting Confirmation'))
  })
  it('a target month can stand in for the execution date', () => {
    ok(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { quotationSentAt: '2026-12-01', targetMonth: '2027-02', dueDate: '2026-12-31' }))
  })
  it('refuses without a sent date, a due date, or any execution timing', () => {
    err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, quotationSentAt: undefined }))
    expect(err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, dueDate: undefined }))).toMatch(/due/i)
    expect(err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, executionDate: undefined }))).toMatch(/execution/i)
  })
  it('refuses malformed or impossible dates and months', () => {
    err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, executionDate: '2027-02-30' }))
    err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, dueDate: 'soon' }))
    err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { quotationSentAt: '2026-12-01', targetMonth: '2027-13', dueDate: '2026-12-31' }))
  })
  it('the due date cannot be before the quotation date', () => {
    expect(err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('sales', { ...full, dueDate: '2026-11-30' }))).toMatch(/due/i)
  })
  it('only sales send quotations', () => {
    err(st(QUOTE, 'Ready to Send'), 'send_quotation', inp('om', full))
  })
  it('awarding goes straight to the scheduled backlog (no site code, no agreement) and tells the OM', () => {
    const r = ok(st(CONFIRM, 'Awaiting Confirmation'), 'award', inp('sales'))
    expect(r.state).toEqual(st('Scheduled Backlog', 'Scheduled'))
    expect(r.notify).toEqual(['om'])
  })
  it('losing needs a reason', () => {
    err(st(CONFIRM, 'Awaiting Confirmation'), 'lose', inp('sales'))
    expect(ok(st(CONFIRM, 'Awaiting Confirmation'), 'lose', inp('sales', { reason: 'Price' })).state).toEqual(st('Lost', 'Lost'))
  })
  it('a price revised after the quote went out re-enters approval', () => {
    for (const stage of [QUOTE, CONFIRM]) {
      for (const role of ['sales'] as const) {
        const r = ok(st(stage, 'Ready to Send'), 'add_price', inp(role))
        expect(r.state).toEqual(st(APPROVAL, PENDING_APPR))
        expect(r.notify).toEqual(['approver', 'gm'])
      }
    }
  })
  it('the price is locked once the job is scheduled or completed', () => {
    err(st('Scheduled Backlog', 'Scheduled'), 'add_price', inp('sales'))
    err(st('Scheduled Backlog', 'Scheduled'), 'add_price', inp('om'))
    err(st('Completed', 'Completed'), 'add_price', inp('admin'))
  })
})

describe('Special workflow: completion', () => {
  it('the OM, sales or admin complete a scheduled job', () => {
    for (const role of ['om', 'sales', 'admin'] as const) {
      expect(ok(st('Scheduled Backlog', 'Scheduled'), 'complete_job', inp(role)).state).toEqual(st('Completed', 'Completed'))
    }
  })
  it('legal, controller, approver and gm cannot complete a job', () => {
    for (const role of ['legal', 'controller', 'approver', 'gm'] as const) err(st('Scheduled Backlog', 'Scheduled'), 'complete_job', inp(role))
  })
  it('only a scheduled job can be completed, and only once', () => {
    err(st(CONFIRM, 'Awaiting Confirmation'), 'complete_job', inp('om'))
    err(st('Completed', 'Completed'), 'complete_job', inp('om'))
  })
  it('there is no site code or agreement step on a Special job (invoice is recorded after scheduling)', () => {
    for (const a of ['enter_site_code', 'sign_agreement'] as const) {
      err(st('Scheduled Backlog', 'Scheduled'), a, inp('admin', { siteCode: 'S', agreementSignedAt: '2026-12-01', invoiced: true }))
    }
  })
})

describe('Special allowed actions', () => {
  it('shows each role only its own buttons', () => {
    expect(allowedActionsFor(st(COSTING, PENDING_COST), 'om', 'u1')).toEqual([])
    expect(allowedActionsFor(st(COSTING, PENDING_COST), 'sales', 'u1')).toEqual(['reject'])
    expect(allowedActionsFor(st(APPROVAL, PENDING_APPR), 'approver', 'u1')).toEqual(['approve', 'request_revision'])
    expect(allowedActionsFor(st(APPROVAL, PENDING_APPR), 'legal', 'u1')).toEqual([])
    expect(allowedActionsFor(st('Scheduled Backlog', 'Scheduled'), 'om', 'u1')).toEqual(expect.arrayContaining(['complete_job']))
    expect(allowedActionsFor(st('Completed', 'Completed'), 'admin', 'u1')).toEqual(['record_invoice'])
  })
})

describe('Special fieldsSetByAction', () => {
  const now = new Date('2026-12-06T00:00:00Z')
  it('complete_costing needs no QA number', () => {
    expect(fieldsSetByAction('complete_costing', inp('controller'), now)).toEqual({})
  })
  it('send_quotation stores the dates (blank execution date when only a month is given)', () => {
    const before = st(QUOTE, 'Ready to Send')
    expect(fieldsSetByAction('send_quotation', inp('sales', { quotationSentAt: '2026-12-01', executionDate: '2027-01-15', dueDate: '2026-12-31' }), now, before))
      .toEqual({ quotation_sent_at: '2026-12-01', execution_date: '2027-01-15', target_month: null, due_date: '2026-12-31' })
    expect(fieldsSetByAction('send_quotation', inp('sales', { quotationSentAt: '2026-12-01', targetMonth: '2027-02', dueDate: '2026-12-31' }), now, before))
      .toEqual({ quotation_sent_at: '2026-12-01', execution_date: null, target_month: '2027-02', due_date: '2026-12-31' })
  })
  it('a Regular quotation never writes the Special columns', () => {
    expect(fieldsSetByAction('send_quotation', inp('sales', { quotationSentAt: '2026-12-01', dueDate: '2026-12-31' }), now, st('Quotation Dispatch', 'Ready to Send')))
      .toEqual({ quotation_sent_at: '2026-12-01' })
  })
  it('a Special approval stamps the approved date; completing stamps completed_at', () => {
    expect(fieldsSetByAction('approve', inp('approver'), now, st(APPROVAL, PENDING_APPR))).toEqual({ approved_at: now })
    expect(fieldsSetByAction('complete_job', inp('om'), now)).toEqual({ completed_at: now })
  })
})

describe('board stages for every track', () => {
  const cfg = allStageConfig()
  it('has unique ids and names, with Lost and Rejected last', () => {
    expect(new Set(cfg.map((s) => s.id)).size).toBe(cfg.length)
    expect(new Set(cfg.map((s) => s.name)).size).toBe(cfg.length)
    expect(cfg.slice(-2).map((s) => s.name)).toEqual(['Lost', 'Rejected'])
    expect(cfg.map((s) => s.order)).toEqual(cfg.map((_, n) => n))
  })
  it('includes every Special stage', () => {
    for (const s of SPECIAL_STAGES) expect(cfg.map((c) => c.name)).toContain(s)
  })
  it('counts a confirmed job as won once it is Awarded, Scheduled, Pest Execution or Completed', () => {
    expect(cfg.filter((s) => s.isWon).map((s) => s.name).sort()).toEqual(['Awarded', 'Completed', 'Pest Execution', 'Scheduled Backlog'])
  })
})

describe('Special visibility and price access', () => {
  const sj = (stage: string, omId = 'om1') => ({ stage, omId })
  it('legal never sees Special jobs; controllers see only the costing stages', () => {
    for (const stage of SPECIAL_STAGES) {
      expect(canSeeJob('legal', 'l', sj(stage))).toBe(false)
      expect(canSeeJob('controller', 'c', sj(stage))).toBe(['Special Costing', 'Special Rate Approval'].includes(stage))
    }
  })
  it('approver and GM see the Special queue stages', () => {
    for (const role of ['approver', 'gm'] as const) {
      for (const stage of SPECIAL_STAGES.filter((s) => s !== 'Rejected')) expect(canSeeJob(role, 'x', sj(stage))).toBe(true)
    }
    expect(visibleStages('approver')).toEqual([...QUEUE_STAGES])
  })
  it('the OM sees only their own Special jobs; sales see all', () => {
    expect(canSeeJob('om', 'om1', sj(COSTING))).toBe(true)
    expect(canSeeJob('om', 'om2', sj(COSTING))).toBe(false)
    expect(canSeeJob('sales', 'anyone', sj(COSTING))).toBe(true)
  })
  it('Q5: the OM sees the rate on Special jobs but never on Regular jobs', () => {
    expect(canViewPrice('om', COSTING, 'special')).toBe(true)
    expect(canViewPrice('om', 'Scheduled Backlog', 'special')).toBe(true)
    expect(canViewPrice('om', 'Costing', 'regular')).toBe(false)
    expect(canViewPrice('om', 'Costing')).toBe(false)
    expect(canViewPrice('legal', COSTING, 'special')).toBe(false)
  })
  it('sales see the Special rate only once the quote can go out', () => {
    expect(canViewPrice('sales', COSTING, 'special')).toBe(false)
    for (const stage of [QUOTE, CONFIRM, 'Scheduled Backlog', 'Completed']) expect(canViewPrice('sales', stage, 'special')).toBe(true)
  })
  it('the OM may edit prices (the workflow limits it to Special stages)', () => {
    expect(canEditPrice('om')).toBe(true)
    expect(canEditPrice('legal')).toBe(false)
  })
})

describe('validateNewSpecialJob', () => {
  const base = {
    companyName: 'Acme', contactName: 'Nimal', contactEmail: 'n@acme.lk', contactPhone: '077',
    division: 'Janitorial', omId: 'om1', inquirySourceId: 'src', solution: 'Deep clean',
  }
  it('accepts the common fields and defaults company to AES', () => {
    const r = validateNewSpecialJob(base)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.company).toBe('AES')
  })
  it('accepts optional Special fields', () => {
    const r = validateNewSpecialJob({ ...base, company: 'ABL', customerType: 'Regular', inspectedBy: ' Ravi ', quotationPreparedBy: 'Kamal', promotedBy: 'Sunil' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toMatchObject({ company: 'ABL', customerType: 'Regular', inspectedBy: 'Ravi', quotationPreparedBy: 'Kamal', promotedBy: 'Sunil' })
  })
  it('rejects an unknown company or customer type', () => {
    expect(validateNewSpecialJob({ ...base, company: 'XYZ' }).ok).toBe(false)
    expect(validateNewSpecialJob({ ...base, customerType: 'Maybe' }).ok).toBe(false)
  })
  it('still enforces the common required fields', () => {
    expect(validateNewSpecialJob({ ...base, solution: '' }).ok).toBe(false)
  })
})

describe('jobRef', () => {
  it('separates the track series', () => {
    expect(jobRef('regular', 7)).toBe('R-7')
    expect(jobRef('special', 7)).toBe('S-7')
    expect(jobRef('petty', 7)).toBe('P-7')
  })
})
