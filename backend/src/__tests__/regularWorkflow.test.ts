import { REGULAR_STAGES, regularStageConfig, lockedFieldChange, allowedActionsFor, applyAction, fieldsSetByAction, agreementExpiry, isValidIsoDate, JobState, ActionFacts, ActionInput, JobAction } from '../lib/regularWorkflow'

describe('allowedActionsFor', () => {
  it('sales at Quotation Dispatch may only send the quotation', () => {
    expect(allowedActionsFor(st('Quotation Dispatch', 'Ready to Send'), 'sales', 'u1')).toEqual(['send_quotation', 'add_price'])
  })
  it('om at Site Survey may only schedule the visit', () => {
    expect(allowedActionsFor(st('Site Survey', 'Pending BDC'), 'om', 'u1')).toEqual(['schedule_site_visit'])
  })
  it('sales at Site Survey may reject or submit the BDC', () => {
    expect(allowedActionsFor(st('Site Survey', 'Pending BDC'), 'sales', 'u1')).toEqual(['reject', 'submit_bdc'])
  })
  it('controller at Pending Costing may start costing or add a price', () => {
    expect(allowedActionsFor(st('Costing', 'Pending Costing'), 'controller', 'u1')).toEqual(['start_costing', 'add_price'])
  })
  it('Chaminda may approve at his step; the GM cannot approve early but may send it back', () => {
    expect(allowedActionsFor(st('Rate Approval', 'Pending Chaminda Approval'), 'approver', 'a1'))
      .toEqual(['approve', 'request_revision'])
    expect(allowedActionsFor(st('Rate Approval', 'Pending Chaminda Approval'), 'gm', 'g1')).toEqual(['request_revision'])
  })
  it('only the GM approves at the GM step; Chaminda may still request a revision', () => {
    expect(allowedActionsFor(st('Rate Approval', 'Pending GM Approval', 'a1'), 'gm', 'g1'))
      .toEqual(['approve', 'request_revision'])
    expect(allowedActionsFor(st('Rate Approval', 'Pending GM Approval', 'a1'), 'approver', 'a1'))
      .toEqual(['request_revision'])
  })
  it('admin at Client Follow-Up may award or lose', () => {
    expect(allowedActionsFor(st('Client Follow-Up', 'Awaiting Confirmation'), 'admin', 'u1'))
      .toEqual(expect.arrayContaining(['award', 'lose']))
  })
  it('om and legal get nothing at Costing; terminal jobs offer nothing', () => {
    expect(allowedActionsFor(st('Costing', 'In Progress'), 'om', 'u1')).toEqual([])
    expect(allowedActionsFor(st('Costing', 'In Progress'), 'legal', 'u1')).toEqual([])
    expect(allowedActionsFor(st('Lost', 'Lost'), 'admin', 'u1')).toEqual([])
    expect(allowedActionsFor(st('Rejected', 'Rejected'), 'admin', 'u1')).toEqual([])
  })
  it('reject is offered from Site Survey (jobs are created there)', () => {
    ok(st('Site Survey', 'Pending BDC'), 'reject', inp('sales', { reason: 'Not viable' }))
  })
})

describe('lockedFieldChange', () => {
  const existing = { salesStage: 'Costing', estimatedRevenue: 0 }
  it('refuses a stage change on a job lead', () => {
    expect(lockedFieldChange(existing, { salesStage: 'Awarded' })).toMatch(/stage/i)
  })
  it('refuses a revenue change on a job lead', () => {
    expect(lockedFieldChange(existing, { estimatedRevenue: 5000 })).toMatch(/price/i)
  })
  it('allows echoing unchanged values (a full-form save)', () => {
    expect(lockedFieldChange(existing, { salesStage: 'Costing', estimatedRevenue: 0 })).toBeNull()
  })
  it('allows edits that touch neither field', () => {
    expect(lockedFieldChange(existing, {})).toBeNull()
  })
  it('treats a numeric string equal to the stored value as unchanged', () => {
    expect(lockedFieldChange(existing, { estimatedRevenue: '0' as unknown as number })).toBeNull()
  })
})

describe('regularStageConfig', () => {
  const cfg = regularStageConfig()
  it('lists every regular stage in order with unique ids', () => {
    expect(cfg.map((s) => s.name)).toEqual([...REGULAR_STAGES])
    expect(cfg.map((s) => s.order)).toEqual(REGULAR_STAGES.map((_, n) => n))
    expect(new Set(cfg.map((s) => s.id)).size).toBe(cfg.length)
  })
  it('marks only Awarded as won and keeps probabilities within 0..100', () => {
    expect(cfg.filter((s) => s.isWon).map((s) => s.name)).toEqual(['Awarded'])
    for (const s of cfg) expect(s.probability >= 0 && s.probability <= 100).toBe(true)
  })
})

describe('fieldsSetByAction', () => {
  const now = new Date('2026-12-04T10:00:00.000Z')
  const i = (o: Partial<ActionInput> = {}): ActionInput => ({ role: 'admin', userId: 'u1', ...o })

  it('submit_bdc stamps bdc_submitted_at', () => {
    expect(fieldsSetByAction('submit_bdc', i(), now)).toEqual({ bdc_submitted_at: now })
  })
  it('complete_costing stores the trimmed QA number', () => {
    expect(fieldsSetByAction('complete_costing', i({ qaNo: '  QA-9 ' }), now)).toEqual({ qa_no: 'QA-9' })
  })
  it('send_quotation stores the sent date', () => {
    expect(fieldsSetByAction('send_quotation', i({ quotationSentAt: '2026-12-01' }), now))
      .toEqual({ quotation_sent_at: '2026-12-01' })
  })
  it('reject stores the reason', () => {
    expect(fieldsSetByAction('reject', i({ reason: ' no ' }), now)).toEqual({ reject_reason: 'no' })
  })
  it('lose stores reason and decision time', () => {
    expect(fieldsSetByAction('lose', i({ reason: 'price' }), now)).toEqual({ loss_reason: 'price', decided_at: now })
  })
  it('award stamps decided_at', () => {
    expect(fieldsSetByAction('award', i(), now)).toEqual({ decided_at: now })
  })
  it('other actions set nothing', () => {
    expect(fieldsSetByAction('approve', i(), now)).toEqual({})
    expect(fieldsSetByAction('add_price', i(), now)).toEqual({})
  })
})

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
    expect(r.notify).toEqual(['gm'])
  })
  it('the GM approval releases to sales', () => {
    const r = ok(st('Rate Approval', 'Pending GM Approval', 'a1'), 'approve', inp('gm', { userId: 'g1' }))
    expect(r.state).toMatchObject({ stage: 'Quotation Dispatch', status: 'Ready to Send' })
    expect(r.notify).toEqual(['sales'])
  })
  it('request_revision returns to costing and clears approver', () => {
    const r = ok(st('Rate Approval', 'Pending GM Approval', 'a1'), 'request_revision', inp('gm', { reason: 'Too low' }))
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
  it('sales revising after dispatch resets to first approval and clears approver', () => {
    const r = ok(st('Quotation Dispatch', 'Ready to Send', 'a1'), 'add_price', inp('sales'))
    expect(r.state).toEqual({ stage: 'Rate Approval', status: 'Pending Chaminda Approval', firstApproverId: null })
    expect(r.notify).toEqual(['approver'])
  })
  it('at Client Follow-Up also forces re-approval', () => {
    expect(ok(st('Client Follow-Up', 'Awaiting Confirmation'), 'add_price', inp('sales')).state.status)
      .toBe('Pending Chaminda Approval')
  })
  it('controller may revise while the rate is pending approval (resets to Chaminda)', () => {
    expect(ok(st('Rate Approval', 'Pending GM Approval', 'a1'), 'add_price', inp('controller')).state)
      .toEqual({ stage: 'Rate Approval', status: 'Pending Chaminda Approval', firstApproverId: null })
  })
  it.each([['Awarded'], ['Lost'], ['Rejected'], ['Inquiry Received'], ['Site Survey']])('refused at %s', (stage) => {
    err(st(stage, 'x'), 'add_price', inp('controller'))
    err(st(stage, 'x'), 'add_price', inp('sales'))
  })
  it('sales cannot price during costing; the controller cannot revise after dispatch', () => {
    err(st('Costing', 'In Progress'), 'add_price', inp('sales'))
    err(st('Quotation Dispatch', 'Ready to Send'), 'add_price', inp('controller'))
    err(st('Client Follow-Up', 'Awaiting Confirmation'), 'add_price', inp('controller'))
  })
  it('gm, approver, om and legal never add a price', () => {
    for (const role of ['gm', 'approver', 'om', 'legal'] as const) {
      err(st('Costing', 'In Progress'), 'add_price', inp(role))
      err(st('Quotation Dispatch', 'Ready to Send'), 'add_price', inp(role))
    }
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
  it('Chaminda cannot give the GM approval, and an admin cannot approve both steps', () => {
    err(st('Rate Approval', 'Pending GM Approval', 'a1'), 'approve', inp('approver', { userId: 'a1' }))
    expect(err(st('Rate Approval', 'Pending GM Approval', 'adm'), 'approve', inp('admin', { userId: 'adm' }))).toMatch(/different/i)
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

describe('Awarded branch (site code, legal agreement, first-month invoice)', () => {
  const NONE = 'Awarded', SITE = 'Site Code Entered', AGR = 'Agreement Signed', BOTH = 'Site Code & Agreement Done'

  it('award notifies controllers and legal', () => {
    expect(ok(st('Client Follow-Up', 'Awaiting Confirmation'), 'award', inp('sales')).notify).toEqual(['controller', 'legal'])
  })
  it('the controller enters the site code; it needs a value', () => {
    const r = ok(st('Awarded', NONE), 'enter_site_code', inp('controller', { siteCode: ' S-101 ' }))
    expect(r.state).toMatchObject({ stage: 'Awarded', status: SITE })
    expect(r.notify).toEqual(['sales'])
    err(st('Awarded', NONE), 'enter_site_code', inp('controller'))
    err(st('Awarded', NONE), 'enter_site_code', inp('controller', { siteCode: '  ' }))
  })
  it('site code and agreement are parallel and reach Done in either order', () => {
    expect(ok(st('Awarded', AGR), 'enter_site_code', inp('controller', { siteCode: 'S1' })).state.status).toBe(BOTH)
    expect(ok(st('Awarded', SITE), 'sign_agreement', inp('legal', { agreementSignedAt: '2026-12-01' })).state.status).toBe(BOTH)
    expect(ok(st('Awarded', NONE), 'sign_agreement', inp('legal', { agreementSignedAt: '2026-12-01' })).state.status).toBe(AGR)
  })
  it('each step happens once', () => {
    err(st('Awarded', SITE), 'enter_site_code', inp('controller', { siteCode: 'S2' }))
    err(st('Awarded', BOTH), 'enter_site_code', inp('controller', { siteCode: 'S2' }))
    err(st('Awarded', AGR), 'sign_agreement', inp('legal', { agreementSignedAt: '2026-12-01' }))
    err(st('Awarded', BOTH), 'sign_agreement', inp('legal', { agreementSignedAt: '2026-12-01' }))
  })
  it('the agreement needs a valid signed date that is not in the future', () => {
    err(st('Awarded', NONE), 'sign_agreement', inp('legal'))
    err(st('Awarded', NONE), 'sign_agreement', inp('legal', { agreementSignedAt: '2026-02-30' }))
    err(st('Awarded', NONE), 'sign_agreement', inp('legal', { agreementSignedAt: 'tomorrow' }))
    err(st('Awarded', NONE), 'sign_agreement', inp('legal', { agreementSignedAt: '2999-01-01' }))
  })
  it('only the right roles act', () => {
    err(st('Awarded', NONE), 'enter_site_code', inp('sales', { siteCode: 'S' }))
    err(st('Awarded', NONE), 'enter_site_code', inp('legal', { siteCode: 'S' }))
    err(st('Awarded', NONE), 'sign_agreement', inp('controller', { agreementSignedAt: '2026-12-01' }))
    err(st('Awarded', NONE), 'sign_agreement', inp('om', { agreementSignedAt: '2026-12-01' }))
    ok(st('Awarded', NONE), 'sign_agreement', inp('sales', { agreementSignedAt: '2026-12-01' }))
    ok(st('Awarded', NONE), 'enter_site_code', inp('admin', { siteCode: 'S' }))
  })
  it('the first-month invoice is recorded by sales only after the site code exists, once', () => {
    err(st('Awarded', NONE), 'record_invoice', inp('sales', { invoiced: true }), facts({ invoiceRecorded: false }))
    err(st('Awarded', AGR), 'record_invoice', inp('sales', { invoiced: true }), facts({ invoiceRecorded: false }))
    for (const status of [SITE, BOTH]) {
      const r = ok(st('Awarded', status), 'record_invoice', inp('sales', { invoiced: false }), facts({ invoiceRecorded: false }))
      expect(r.state).toMatchObject({ stage: 'Awarded', status })
    }
    err(st('Awarded', SITE), 'record_invoice', inp('sales'), facts({ invoiceRecorded: false }))
    err(st('Awarded', SITE), 'record_invoice', inp('sales', { invoiced: true }), facts({ invoiceRecorded: true }))
    err(st('Awarded', SITE), 'record_invoice', inp('controller', { invoiced: true }), facts({ invoiceRecorded: false }))
  })
  it('allowedActionsFor lists the open steps per role', () => {
    expect(allowedActionsFor(st('Awarded', NONE), 'controller', 'u1')).toEqual(['enter_site_code'])
    expect(allowedActionsFor(st('Awarded', NONE), 'legal', 'u1')).toEqual(['sign_agreement'])
    expect(allowedActionsFor(st('Awarded', SITE), 'sales', 'u1')).toEqual(['sign_agreement', 'record_invoice'])
    expect(allowedActionsFor(st('Awarded', BOTH), 'legal', 'u1')).toEqual([])
  })
  it('record_invoice is no longer offered once the invoice is recorded', () => {
    expect(allowedActionsFor(st('Awarded', SITE), 'sales', 'u1', true)).toEqual(['sign_agreement'])
  })
  it('fieldsSetByAction records the Awarded columns', () => {
    const now = new Date('2026-12-06T00:00:00Z')
    expect(fieldsSetByAction('enter_site_code', inp('controller', { siteCode: ' S-101 ' }), now))
      .toEqual({ site_code: 'S-101', site_code_at: now })
    expect(fieldsSetByAction('sign_agreement', inp('legal', { agreementSignedAt: '2026-12-01' }), now))
      .toEqual({ agreement_signed_at: '2026-12-01', agreement_expires_at: '2027-12-01' })
    expect(fieldsSetByAction('record_invoice', inp('sales', { invoiced: true }), now))
      .toEqual({ first_month_invoiced: true, invoice_recorded_at: now })
  })
  it('the GM approval stamps the job-approved date (rate validity starts at agreement)', () => {
    const now = new Date('2026-12-06T00:00:00Z')
    expect(fieldsSetByAction('approve', inp('gm'), now, st('Rate Approval', 'Pending GM Approval', 'a1'))).toEqual({ approved_at: now })
    expect(fieldsSetByAction('approve', inp('approver'), now, st('Rate Approval', 'Pending Chaminda Approval'))).toEqual({})
  })
})

describe('agreementExpiry and isValidIsoDate', () => {
  it('adds one year', () => {
    expect(agreementExpiry('2026-12-01')).toBe('2027-12-01')
    expect(agreementExpiry('2026-12-31')).toBe('2027-12-31')
  })
  it('a leap day expires on the last day of February the next year', () => {
    expect(agreementExpiry('2028-02-29')).toBe('2029-02-28')
  })
  it('validates real calendar dates only', () => {
    expect(isValidIsoDate('2026-12-01')).toBe(true)
    expect(isValidIsoDate('2026-02-30')).toBe(false)
    expect(isValidIsoDate('2026-1-1')).toBe(false)
    expect(isValidIsoDate('')).toBe(false)
  })
})
