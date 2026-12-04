import { applyAction, JobState, ActionFacts, ActionInput, JobAction } from '../lib/regularWorkflow'

const st = (stage: string, status: string, firstApproverId: string | null = null): JobState => ({ stage, status, firstApproverId })
const facts = (o: Partial<ActionFacts> = {}): ActionFacts => ({ hasBdcAttachment: true, priceVersionCount: 1, ...o })
const inp = (role: ActionInput['role'], o: Partial<ActionInput> = {}): ActionInput => ({ role, userId: 'u1', ...o })

function ok(state: JobState, action: JobAction, input: ActionInput, f = facts()) {
  const r = applyAction(state, action, input, f)
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`)
  return r
}
function err(state: JobState, action: JobAction, input: ActionInput, f = facts()) {
  const r = applyAction(state, action, input, f)
  if (r.ok) throw new Error('expected refusal')
  return r.error
}

describe('applyAction — happy path', () => {
  it('reject', () => {
    const r = ok(st('Inquiry Received', 'Active'), 'reject', inp('sales', { reason: 'Not viable' }))
    expect(r.state).toMatchObject({ stage: 'Rejected', status: 'Rejected' })
    expect(r.notify).toEqual([])
  })
  it('schedule_site_visit', () => {
    const r = ok(st('Site Survey', 'Pending BDC'), 'schedule_site_visit', inp('om'))
    expect(r.state).toMatchObject({ stage: 'Site Survey', status: 'Site Visit Scheduled' })
  })
  it('submit_bdc notifies controllers', () => {
    const r = ok(st('Site Survey', 'Site Visit Scheduled'), 'submit_bdc', inp('sales'))
    expect(r.state).toMatchObject({ stage: 'Costing', status: 'Pending Costing' })
    expect(r.notify).toEqual(['controller'])
  })
  it('start_costing', () => {
    expect(ok(st('Costing', 'Pending Costing'), 'start_costing', inp('controller')).state.status).toBe('In Progress')
  })
  it('complete_costing notifies approvers', () => {
    const r = ok(st('Costing', 'In Progress'), 'complete_costing', inp('controller', { qaNo: 'QA-1' }))
    expect(r.state).toMatchObject({ stage: 'Rate Approval', status: 'Pending Chaminda Approval' })
    expect(r.notify).toEqual(['approver'])
  })
  it('first approve records the approver', () => {
    const r = ok(st('Rate Approval', 'Pending Chaminda Approval'), 'approve', inp('approver', { userId: 'a1' }))
    expect(r.state).toEqual({ stage: 'Rate Approval', status: 'Pending GM Approval', firstApproverId: 'a1' })
    expect(r.notify).toEqual(['approver'])
  })
  it('second approve by a different approver releases to sales', () => {
    const r = ok(st('Rate Approval', 'Pending GM Approval', 'a1'), 'approve', inp('approver', { userId: 'a2' }))
    expect(r.state).toMatchObject({ stage: 'Quotation Dispatch', status: 'Ready to Send' })
    expect(r.notify).toEqual(['sales'])
  })
  it('request_revision returns to costing and clears approver', () => {
    const r = ok(st('Rate Approval', 'Pending GM Approval', 'a1'), 'request_revision', inp('approver', { reason: 'Too low' }))
    expect(r.state).toEqual({ stage: 'Costing', status: 'In Progress', firstApproverId: null })
    expect(r.notify).toEqual(['controller'])
  })
  it('send_quotation', () => {
    const r = ok(st('Quotation Dispatch', 'Ready to Send'), 'send_quotation', inp('sales', { quotationSentAt: '2026-12-01' }))
    expect(r.state).toMatchObject({ stage: 'Client Follow-Up', status: 'Awaiting Confirmation' })
  })
  it('award', () => {
    expect(ok(st('Client Follow-Up', 'Awaiting Confirmation'), 'award', inp('sales')).state)
      .toMatchObject({ stage: 'Awarded', status: 'Awarded' })
  })
  it('lose', () => {
    expect(ok(st('Client Follow-Up', 'Awaiting Confirmation'), 'lose', inp('sales', { reason: 'Price' })).state)
      .toMatchObject({ stage: 'Lost', status: 'Lost' })
  })
  it('admin may run a role-owned action', () => {
    ok(st('Costing', 'In Progress'), 'complete_costing', inp('admin', { qaNo: 'QA-2' }))
  })
})

describe('applyAction — add_price', () => {
  it('at Costing leaves state unchanged and notifies nobody', () => {
    const s = st('Costing', 'In Progress')
    const r = ok(s, 'add_price', inp('controller'))
    expect(r.state).toEqual(s)
    expect(r.notify).toEqual([])
  })
  it('after dispatch resets to first approval and clears approver', () => {
    const r = ok(st('Quotation Dispatch', 'Ready to Send', 'a1'), 'add_price', inp('controller'))
    expect(r.state).toEqual({ stage: 'Rate Approval', status: 'Pending Chaminda Approval', firstApproverId: null })
    expect(r.notify).toEqual(['approver'])
  })
  it('at Client Follow-Up also forces re-approval', () => {
    expect(ok(st('Client Follow-Up', 'Awaiting Confirmation'), 'add_price', inp('controller')).state.status)
      .toBe('Pending Chaminda Approval')
  })
  it.each([['Awarded'], ['Lost'], ['Rejected'], ['Inquiry Received'], ['Site Survey']])('refused at %s', (stage) => {
    err(st(stage, 'x'), 'add_price', inp('controller'))
  })
  it('refused for sales', () => {
    err(st('Costing', 'In Progress'), 'add_price', inp('sales'))
  })
})

describe('applyAction — refusals', () => {
  it('wrong role', () => {
    err(st('Inquiry Received', 'Active'), 'reject', inp('controller', { reason: 'x' }))
    err(st('Site Survey', 'Pending BDC'), 'schedule_site_visit', inp('sales'))
  })
  it('wrong stage', () => {
    err(st('Costing', 'In Progress'), 'award', inp('sales'))
  })
  it('reject needs a reason, blank counts as missing', () => {
    err(st('Inquiry Received', 'Active'), 'reject', inp('sales'))
    err(st('Inquiry Received', 'Active'), 'reject', inp('sales', { reason: '   ' }))
  })
  it('submit_bdc needs a BDC attachment', () => {
    expect(err(st('Site Survey', 'Pending BDC'), 'submit_bdc', inp('sales'), facts({ hasBdcAttachment: false }))).toMatch(/BDC/)
  })
  it('complete_costing needs QA number and a price', () => {
    err(st('Costing', 'In Progress'), 'complete_costing', inp('controller'))
    err(st('Costing', 'In Progress'), 'complete_costing', inp('controller', { qaNo: 'Q' }), facts({ priceVersionCount: 0 }))
  })
  it('same approver cannot approve twice', () => {
    expect(err(st('Rate Approval', 'Pending GM Approval', 'a1'), 'approve', inp('approver', { userId: 'a1' }))).toMatch(/different/i)
  })
  it('request_revision needs a reason', () => {
    err(st('Rate Approval', 'Pending Chaminda Approval'), 'request_revision', inp('approver'))
  })
  it('send_quotation needs a date', () => {
    err(st('Quotation Dispatch', 'Ready to Send'), 'send_quotation', inp('sales'))
  })
  it('lose needs a reason', () => {
    err(st('Client Follow-Up', 'Awaiting Confirmation'), 'lose', inp('sales'))
  })
  it('terminal stages accept nothing', () => {
    err(st('Awarded', 'Awarded'), 'award', inp('sales'))
    err(st('Lost', 'Lost'), 'lose', inp('sales', { reason: 'x' }))
  })
})
