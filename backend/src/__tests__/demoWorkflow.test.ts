/**
 * Changes agreed after the AES prototype demo (2026-12-10): the GM is the one rate approver on Regular jobs,
 * Special jobs are costed by the Controllers and get their own Rate Approval stage, and Pest Control has its
 * own stages instead of borrowing the Special ones.
 */
import {
  PEST_STAGES, SPECIAL_STAGES, allStageConfig, allowedActionsFor, applyAction, fieldsSetByAction,
  JobState, ActionFacts, ActionInput, JobAction,
} from '../lib/regularWorkflow'
import { canSeeJob, visibleStages } from '../lib/jobVisibility'
import { canViewPrice } from '../lib/pricing'

const st = (stage: string, status: string, firstApproverId: string | null = null): JobState => ({ stage, status, firstApproverId })
const facts = (o: Partial<ActionFacts> = {}): ActionFacts => ({ hasBdcAttachment: true, priceVersionCount: 1, invoiceRecorded: false, ...o })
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

const QUOTE_INPUT = { quotationSentAt: '2026-12-01', dueDate: '2026-12-20', executionDate: '2027-01-10' }

describe('Regular: the GM is the one rate approver', () => {
  it('finishing costing sends the job straight to the GM', () => {
    const r = ok(st('Costing', 'In Progress'), 'complete_costing', inp('controller', { qaNo: 'QAE-1' }))
    expect(r.state).toEqual(st('Rate Approval', 'Pending GM Approval'))
    expect(r.notify).toEqual(['gm'])
  })
  it('the GM approves and the quote goes to sales', () => {
    const r = ok(st('Rate Approval', 'Pending GM Approval'), 'approve', inp('gm'))
    expect(r.state).toEqual(st('Quotation Dispatch', 'Ready to Send'))
    expect(r.notify).toEqual(['sales'])
  })
  it('admin may approve, the approver role may not', () => {
    ok(st('Rate Approval', 'Pending GM Approval'), 'approve', inp('admin'))
    err(st('Rate Approval', 'Pending GM Approval'), 'approve', inp('approver'))
  })
  it('the GM sends it back to the controller with a reason', () => {
    err(st('Rate Approval', 'Pending GM Approval'), 'request_revision', inp('gm'))
    const r = ok(st('Rate Approval', 'Pending GM Approval'), 'request_revision', inp('gm', { reason: 'Too low' }))
    expect(r.state).toEqual(st('Costing', 'In Progress'))
    expect(r.notify).toEqual(['controller'])
  })
  it('a rate revised after the quote went out goes back to the GM', () => {
    for (const stage of ['Quotation Dispatch', 'Client Follow-Up']) {
      const r = ok(st(stage, 'Ready to Send'), 'add_price', inp('sales'))
      expect(r.state).toEqual(st('Rate Approval', 'Pending GM Approval'))
      expect(r.notify).toEqual(['gm'])
    }
  })
})

describe('Special: costed by the Controllers, with its own Rate Approval stage', () => {
  it('has a Special Rate Approval stage between costing and quotation', () => {
    expect(SPECIAL_STAGES.indexOf('Special Rate Approval')).toBe(SPECIAL_STAGES.indexOf('Special Costing') + 1)
  })
  it('the controller prices and completes costing; management is told', () => {
    ok(st('Special Costing', 'Pending Costing'), 'add_price', inp('controller'))
    const r = ok(st('Special Costing', 'Pending Costing'), 'complete_costing', inp('controller'))
    expect(r.state).toEqual(st('Special Rate Approval', 'Pending Approval'))
    expect(r.notify).toEqual(['approver', 'gm'])
  })
  it('the OM can no longer cost a Special job', () => {
    err(st('Special Costing', 'Pending Costing'), 'add_price', inp('om'))
    err(st('Special Costing', 'Pending Costing'), 'complete_costing', inp('om'))
  })
  it('one management approval releases the quote', () => {
    for (const role of ['approver', 'gm', 'admin'] as const) {
      const r = ok(st('Special Rate Approval', 'Pending Approval'), 'approve', inp(role))
      expect(r.state).toEqual(st('Special Quotation', 'Ready to Send'))
    }
    err(st('Special Rate Approval', 'Pending Approval'), 'approve', inp('controller'))
  })
  it('a revision goes back to the controller', () => {
    const r = ok(st('Special Rate Approval', 'Pending Approval'), 'request_revision', inp('approver', { reason: 'Check labour' }))
    expect(r.state).toEqual(st('Special Costing', 'Pending Costing'))
    expect(r.notify).toEqual(['controller'])
  })
  it('a rate changed after the quote goes through approval again', () => {
    const r = ok(st('Special Quotation', 'Ready to Send'), 'add_price', inp('sales'))
    expect(r.state).toEqual(st('Special Rate Approval', 'Pending Approval'))
  })
})

describe('Pest Control: its own stages', () => {
  const A = 'Pest Assessment', C = 'Pest Costing', R = 'Pest Rate Approval', Q = 'Pest Quotation', F = 'Pest Follow-Up', X = 'Pest Execution'

  it('lists six working stages then the shared Completed, Lost and Rejected', () => {
    expect(PEST_STAGES).toEqual([A, C, R, Q, F, X, 'Completed', 'Lost', 'Rejected'])
  })
  it('sales hand the assessed inquiry to costing', () => {
    const r = ok(st(A, 'Pending Assessment'), 'submit_assessment', inp('sales'))
    expect(r.state).toEqual(st(C, 'Pending Costing'))
    expect(r.notify).toEqual(['controller'])
    err(st(A, 'Pending Assessment'), 'submit_assessment', inp('controller'))
  })
  it('the controller consolidates the costing and submits it to the GM', () => {
    err(st(C, 'Pending Costing'), 'complete_costing', inp('controller'), facts({ priceVersionCount: 0 }))
    const r = ok(st(C, 'Pending Costing'), 'complete_costing', inp('controller'))
    expect(r.state).toEqual(st(R, 'Pending GM Approval'))
    expect(r.notify).toEqual(['gm'])
  })
  it('only the GM (or admin) enters the final rate', () => {
    expect(ok(st(R, 'Pending GM Approval'), 'approve', inp('gm')).state).toEqual(st(Q, 'Ready to Send'))
    ok(st(R, 'Pending GM Approval'), 'approve', inp('admin'))
    err(st(R, 'Pending GM Approval'), 'approve', inp('approver'))
  })
  it('the GM can send it back to the controller', () => {
    const r = ok(st(R, 'Pending GM Approval'), 'request_revision', inp('gm', { reason: 'Chemicals' }))
    expect(r.state).toEqual(st(C, 'Pending Costing'))
  })
  it('quotation, confirmation, execution and completion', () => {
    err(st(Q, 'Ready to Send'), 'send_quotation', inp('sales', { quotationSentAt: '2026-12-01' }))
    expect(ok(st(Q, 'Ready to Send'), 'send_quotation', inp('sales', QUOTE_INPUT)).state).toEqual(st(F, 'Awaiting Confirmation'))
    expect(ok(st(F, 'Awaiting Confirmation'), 'award', inp('sales')).state).toEqual(st(X, 'Scheduled'))
    expect(ok(st(X, 'Scheduled'), 'complete_job', inp('sales')).state).toEqual(st('Completed', 'Completed'))
    err(st(F, 'Awaiting Confirmation'), 'lose', inp('sales'))
    expect(ok(st(F, 'Awaiting Confirmation'), 'lose', inp('sales', { reason: 'Price' })).state).toEqual(st('Lost', 'Lost'))
  })
  it('a rate revised after the quote goes back to the GM', () => {
    expect(ok(st(F, 'Awaiting Confirmation'), 'add_price', inp('sales')).state).toEqual(st(R, 'Pending GM Approval'))
  })
  it('sending the quotation records the schedule on the job', () => {
    const cols = fieldsSetByAction('send_quotation', inp('sales', QUOTE_INPUT), new Date(), st(Q, 'Ready to Send'))
    expect(cols).toMatchObject({ quotation_sent_at: '2026-12-01', execution_date: '2027-01-10', due_date: '2026-12-20' })
  })
  it('the controller sees the actions it can take at costing', () => {
    expect(allowedActionsFor(st(C, 'Pending Costing'), 'controller', 'u1')).toEqual(expect.arrayContaining(['add_price', 'complete_costing']))
  })
})

describe('First-month invoice is recorded on every track', () => {
  it.each([['Scheduled Backlog', 'Scheduled'], ['Pest Execution', 'Scheduled'], ['Completed', 'Completed']])(
    'sales record it at %s', (stage, status) => {
      expect(ok(st(stage, status), 'record_invoice', inp('sales', { invoiced: true })).state).toEqual(st(stage, status))
    })
  it('only once, and Yes or No must be said', () => {
    err(st('Completed', 'Completed'), 'record_invoice', inp('sales'))
    err(st('Completed', 'Completed'), 'record_invoice', inp('sales', { invoiced: false }), facts({ invoiceRecorded: true }))
  })
})

describe('Who can see the new stages', () => {
  it('controllers work the Special and Pest costing queues', () => {
    for (const s of ['Special Costing', 'Special Rate Approval', 'Pest Costing', 'Pest Rate Approval']) {
      expect(canSeeJob('controller', 'u', { stage: s })).toBe(true)
    }
    expect(canSeeJob('controller', 'u', { stage: 'Pest Assessment' })).toBe(false)
  })
  it('management sees Pest jobs once they are costed', () => {
    for (const role of ['approver', 'gm'] as const) {
      for (const s of ['Pest Rate Approval', 'Pest Quotation', 'Pest Follow-Up', 'Pest Execution', 'Special Rate Approval']) {
        expect(visibleStages(role)).toContain(s)
      }
    }
  })
  it('sales see a Pest rate only after approval', () => {
    expect(canViewPrice('sales', 'Pest Costing', 'petty')).toBe(false)
    expect(canViewPrice('sales', 'Pest Rate Approval', 'petty')).toBe(false)
    for (const s of ['Pest Quotation', 'Pest Follow-Up', 'Pest Execution']) expect(canViewPrice('sales', s, 'petty')).toBe(true)
  })
})

describe('Board stage config', () => {
  const cfg = allStageConfig()
  it('every stage is tagged with its job type, shared ones with all', () => {
    const track = (n: string) => cfg.find((s) => s.name === n)?.track
    expect(track('Costing')).toBe('regular')
    expect(track('Special Rate Approval')).toBe('special')
    expect(track('Pest Costing')).toBe('petty')
    expect(track('Lost')).toBe('all')
    expect(track('Completed')).toBe('all')
  })
  it('has unique ids and names', () => {
    expect(new Set(cfg.map((s) => s.id)).size).toBe(cfg.length)
    expect(new Set(cfg.map((s) => s.name)).size).toBe(cfg.length)
  })
  it('keeps the shared Lost and Rejected columns last', () => {
    expect(cfg.slice(-2).map((s) => s.name)).toEqual(['Lost', 'Rejected'])
  })
})

describe('quotation not sent', () => {
  const stages = [['Quotation Dispatch', 'Ready to Send'], ['Special Quotation', 'Ready to Send'], ['Pest Quotation', 'Ready to Send']] as const
  it('sales or admin close a priced job without sending the quotation, on every track, with a reason', () => {
    for (const [stage, status] of stages) {
      for (const role of ['sales', 'admin'] as const) {
        expect(allowedActionsFor(st(stage, status), role, 'u1')).toContain('skip_quotation')
        const r = ok(st(stage, status), 'skip_quotation', inp(role, { reason: 'Corporate rate only' }))
        expect(r.state).toEqual(st('Rejected', 'Rejected'))
      }
      err(st(stage, status), 'skip_quotation', inp('sales'))
      err(st(stage, status), 'skip_quotation', inp('controller', { reason: 'x' }))
    }
  })
  it('is not offered once the quotation has gone out, or before the rate is approved', () => {
    err(st('Client Follow-Up', 'Awaiting Confirmation'), 'skip_quotation', inp('sales', { reason: 'x' }))
    err(st('Rate Approval', 'Pending GM Approval'), 'skip_quotation', inp('sales', { reason: 'x' }))
  })
  it('records why, so it reads differently from a rejected inquiry', () => {
    expect(fieldsSetByAction('skip_quotation', inp('sales', { reason: ' Price too low ' }), new Date()))
      .toEqual({ reject_reason: 'Quotation not sent: Price too low' })
  })
})
