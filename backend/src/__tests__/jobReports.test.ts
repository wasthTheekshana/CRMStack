import {
  computeAlerts, alertKindsFor, toCsv, filterRows, validateAlertConfig, reportRows, reportAllowed, summarize, DEFAULT_ALERT_CONFIG,
  JobReportRow,
} from '../lib/jobReports'

const row = (o: Partial<JobReportRow> = {}): JobReportRow => ({
  leadId: 'l1', track: 'regular', serialNo: 1, companyName: 'Acme', division: 'Janitorial', omId: 'om1',
  stage: 'Client Follow-Up', status: 'Awaiting Confirmation',
  quotationSentAt: null, agreementSignedAt: null, agreementExpiresAt: null, siteCode: null,
  executionDate: null, targetMonth: null, dueDate: null, createdAt: '2026-01-01', latestAmount: null, ...o,
})
const TODAY = '2026-12-06'
const kinds = (rows: JobReportRow[], role: Parameters<typeof alertKindsFor>[0] = 'admin') =>
  computeAlerts(rows, TODAY, role).map((a) => a.kind)

describe('quotation stalled (14 days)', () => {
  it('flags red after more than 14 days', () => {
    const a = computeAlerts([row({ quotationSentAt: '2026-11-20' })], TODAY, 'sales')
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ kind: 'quote_stalled', severity: 'red', ref: 'R-1' })
  })
  it('does not flag at exactly 14 days or less', () => {
    expect(kinds([row({ quotationSentAt: '2026-11-22' })])).toEqual([])
    expect(kinds([row({ quotationSentAt: '2026-12-05' })])).toEqual([])
  })
  it('applies to the Special confirmation stage too, and not to other stages', () => {
    expect(kinds([row({ track: 'special', stage: 'Special Confirmation', quotationSentAt: '2026-11-01' })])).toEqual(['quote_stalled'])
    expect(kinds([row({ stage: 'Awarded', quotationSentAt: '2026-01-01' })])).toEqual([])
  })
  it('ignores a job with no sent date', () => {
    expect(kinds([row()])).toEqual([])
  })
})

describe('agreement expiry (45 and 30 days)', () => {
  const awarded = (d: string) => row({ stage: 'Awarded', status: 'Site Code & Agreement Done', agreementExpiresAt: d })
  it('amber within 45 days, red within 30, red once expired', () => {
    expect(computeAlerts([awarded('2027-01-20')], TODAY, 'admin')[0]).toMatchObject({ kind: 'agreement_expiry', severity: 'amber' })
    expect(computeAlerts([awarded('2027-01-05')], TODAY, 'admin')[0]).toMatchObject({ severity: 'red' })
    expect(computeAlerts([awarded('2026-12-01')], TODAY, 'admin')[0]).toMatchObject({ severity: 'red', message: expect.stringMatching(/expired/i) })
  })
  it('stays quiet beyond 45 days', () => {
    expect(kinds([awarded('2027-02-01')])).toEqual([])
  })
})

describe('Special execution reminders', () => {
  const sched = (o: Partial<JobReportRow>) => row({ track: 'special', stage: 'Scheduled Backlog', status: 'Scheduled', ...o })
  it('reminds inside the 30 day window, red inside 7', () => {
    expect(computeAlerts([sched({ executionDate: '2027-01-04' })], TODAY, 'sales')[0]).toMatchObject({ kind: 'execution_due', severity: 'amber' })
    expect(computeAlerts([sched({ executionDate: '2026-12-12' })], TODAY, 'sales')[0]).toMatchObject({ severity: 'red' })
    expect(kinds([sched({ executionDate: '2027-03-01' })])).toEqual([])
  })
  it('treats a target month as due from its first day and overdue only after its last day', () => {
    expect(kinds([sched({ targetMonth: '2026-11' })])).toEqual(['execution_overdue'])
    expect(kinds([sched({ targetMonth: '2026-12' })])).toEqual(['execution_due'])
    expect(kinds([sched({ targetMonth: '2027-01' })])).toEqual(['execution_due'])
  })
  it('does not call a job overdue on the 2nd of its own target month', () => {
    const a = computeAlerts([sched({ targetMonth: '2027-01' })], '2027-01-02', 'sales')
    expect(a.map((x) => x.kind)).toEqual(['execution_due'])
    expect(computeAlerts([sched({ targetMonth: '2027-01' })], '2027-01-31', 'sales').map((x) => x.kind)).toEqual(['execution_due'])
    expect(computeAlerts([sched({ targetMonth: '2027-01' })], '2027-02-01', 'sales').map((x) => x.kind)).toEqual(['execution_overdue'])
  })
  it('reports a target-month job as not overdue in the pending_special export during its month', () => {
    const r = reportRows('pending_special', [sched({ targetMonth: '2027-01' })], '2027-01-02')
    expect(r[0].overdue).toBe('No')
  })
  it('flags a past execution date that is still pending as overdue (red)', () => {
    expect(computeAlerts([sched({ executionDate: '2026-12-01' })], TODAY, 'sales')[0]).toMatchObject({ kind: 'execution_overdue', severity: 'red' })
  })
  it('does not alert on a completed job', () => {
    expect(kinds([sched({ stage: 'Completed', status: 'Completed', executionDate: '2026-12-01' })])).toEqual([])
  })
})

describe('who receives which alert', () => {
  it('sales and admin get every kind; the OM only execution; controller none; legal agreement expiry', () => {
    expect(alertKindsFor('sales')).toEqual(expect.arrayContaining(['quote_stalled', 'agreement_expiry', 'execution_due', 'execution_overdue']))
    // Every role is also told when a job in its stages passes the 48-hour stage limit.
    expect(alertKindsFor('om')).toEqual(['execution_due', 'execution_overdue', 'stage_overdue'])
    expect(alertKindsFor('controller')).toEqual(['stage_overdue'])
    expect(alertKindsFor('legal')).toEqual(['agreement_expiry', 'stage_overdue'])
  })
  it('drops alerts the role does not receive', () => {
    const rows = [row({ quotationSentAt: '2026-01-01' })]
    expect(computeAlerts(rows, TODAY, 'om')).toEqual([])
    expect(computeAlerts(rows, TODAY, 'sales')).toHaveLength(1)
  })
  it('puts red alerts first', () => {
    const rows = [
      row({ leadId: 'a', stage: 'Awarded', status: 'Site Code & Agreement Done', agreementExpiresAt: '2027-01-20' }),
      row({ leadId: 'b', quotationSentAt: '2026-01-01' }),
    ]
    expect(computeAlerts(rows, TODAY, 'admin').map((a) => a.leadId)).toEqual(['b', 'a'])
  })
  it('defaults match the scope document (plus the 2-day rate alert)', () => {
    expect(DEFAULT_ALERT_CONFIG).toEqual({ stalledDays: 14, agreementDays: [45, 30], executionDays: [30, 14, 7], rateDays: 2 })
  })
})

describe('toCsv', () => {
  it('writes a header and quotes commas, quotes and newlines', () => {
    const csv = toCsv([{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], [{ a: 'x,y', b: 'say "hi"\nnow' }])
    expect(csv).toBe('A,B\r\n"x,y","say ""hi""\nnow"\r\n')
  })
  it('neutralises spreadsheet formulas', () => {
    const csv = toCsv([{ key: 'a', label: 'A' }], [{ a: '=SUM(A1)' }, { a: '+1' }, { a: '@x' }, { a: '-2' }])
    expect(csv.split('\r\n').slice(1, 5)).toEqual(["'=SUM(A1)", "'+1", "'@x", "'-2"])
  })
  it('renders null and undefined as empty', () => {
    expect(toCsv([{ key: 'a', label: 'A' }], [{ a: null }, {}])).toBe('A\r\n\r\n\r\n')
  })
})

describe('reports', () => {
  const rows = [
    row({ leadId: '1', stage: 'Awarded', status: 'Awarded' }),
    row({ leadId: '2', stage: 'Awarded', status: 'Site Code Entered', siteCode: 'S1' }),
    row({ leadId: '3', stage: 'Awarded', status: 'Agreement Signed' }),
    row({ leadId: '4', stage: 'Awarded', status: 'Site Code & Agreement Done' }),
    row({ leadId: '5', track: 'special', stage: 'Scheduled Backlog', status: 'Scheduled', executionDate: '2026-12-01' }),
    row({ leadId: '6', track: 'special', stage: 'Scheduled Backlog', status: 'Scheduled', executionDate: '2027-02-01' }),
    row({ leadId: '7', track: 'special', stage: 'Completed', status: 'Completed' }),
  ]
  it('pending agreements: awarded without a signed agreement', () => {
    expect(reportRows('pending_agreements', rows, TODAY).map((r) => r.leadId)).toEqual(['1', '2'])
  })
  it('pending site codes: awarded without a site code', () => {
    expect(reportRows('pending_site_codes', rows, TODAY).map((r) => r.leadId)).toEqual(['1', '3'])
  })
  it('pending special jobs, with an overdue flag', () => {
    const r = reportRows('pending_special', rows, TODAY)
    expect(r.map((x) => [x.leadId, x.overdue])).toEqual([['5', 'Yes'], ['6', 'No']])
  })
  it('is role gated', () => {
    expect(reportAllowed('pending_agreements', 'legal')).toBe(true)
    expect(reportAllowed('pending_agreements', 'om')).toBe(false)
    expect(reportAllowed('pending_site_codes', 'controller')).toBe(true)
    expect(reportAllowed('pending_site_codes', 'legal')).toBe(false)
    expect(reportAllowed('pending_special', 'om')).toBe(true)
    expect(reportAllowed('funnel', 'om')).toBe(false)
    expect(reportAllowed('funnel', 'gm')).toBe(true)
  })
})

describe('summarize', () => {
  const rows = [
    row({ leadId: '1', stage: 'Costing', latestAmount: 100 }),
    row({ leadId: '2', stage: 'Client Follow-Up', quotationSentAt: '2026-12-01', latestAmount: 200 }),
    row({ leadId: '3', stage: 'Awarded', quotationSentAt: '2026-11-01', latestAmount: 300 }),
    row({ leadId: '4', stage: 'Lost', quotationSentAt: '2026-11-01', latestAmount: 50 }),
    row({ leadId: '5', track: 'special', stage: 'Completed', quotationSentAt: '2026-11-01', latestAmount: 10 }),
  ]
  it('counts jobs per stage', () => {
    const s = summarize(rows, () => true)
    expect(s.stages.find((x) => x.stage === 'Costing')?.count).toBe(1)
    expect(s.total).toBe(5)
  })
  it('conversion: quotations sent vs awarded vs lost (Completed counts as awarded)', () => {
    const s = summarize(rows, () => true)
    expect(s.conversion).toEqual({ quotationsSent: 4, awarded: 2, lost: 1 })
  })
  it('shows no value for a stage where no visible job has a price yet', () => {
    const s = summarize([row({ stage: 'Site Survey', latestAmount: null })], () => true)
    expect(s.stages.find((x) => x.stage === 'Site Survey')).toMatchObject({ count: 1, value: null })
  })
  it('sums values only where the viewer may see the price', () => {
    const s = summarize(rows, (r) => r.stage !== 'Costing')
    expect(s.stages.find((x) => x.stage === 'Costing')).toMatchObject({ count: 1, value: null })
    expect(s.stages.find((x) => x.stage === 'Awarded')?.value).toBe(300)
  })
})

describe('filterRows', () => {
  const rows = [
    row({ leadId: '1', track: 'regular', division: 'Janitorial', omId: 'a', createdAt: '2026-03-01' }),
    row({ leadId: '2', track: 'special', division: 'Pest Control', omId: 'b', createdAt: '2026-06-15' }),
  ]
  it('filters by track, division, OM and an inclusive date range', () => {
    expect(filterRows(rows, { track: 'special' }).map((r) => r.leadId)).toEqual(['2'])
    expect(filterRows(rows, { division: 'Janitorial' }).map((r) => r.leadId)).toEqual(['1'])
    expect(filterRows(rows, { omId: 'b' }).map((r) => r.leadId)).toEqual(['2'])
    expect(filterRows(rows, { from: '2026-03-01', to: '2026-03-01' }).map((r) => r.leadId)).toEqual(['1'])
    expect(filterRows(rows, {}).length).toBe(2)
  })
})

describe('alert buckets (one notification per threshold crossed)', () => {
  const bucketOf = (r: JobReportRow) => computeAlerts([r], TODAY, 'admin')[0]?.bucket
  const awarded = (d: string) => row({ stage: 'Awarded', status: 'Site Code & Agreement Done', agreementExpiresAt: d })
  const sched = (d: string) => row({ track: 'special', stage: 'Scheduled Backlog', status: 'Scheduled', executionDate: d })
  it('agreement: 45 then 30 then expired', () => {
    expect(bucketOf(awarded('2027-01-20'))).toBe('45')
    expect(bucketOf(awarded('2027-01-05'))).toBe('30')
    expect(bucketOf(awarded('2026-12-01'))).toBe('expired')
  })
  it('execution: 30, 14, 7 then overdue', () => {
    expect(bucketOf(sched('2027-01-04'))).toBe('30')
    expect(bucketOf(sched('2026-12-19'))).toBe('14')
    expect(bucketOf(sched('2026-12-12'))).toBe('7')
    expect(bucketOf(sched('2026-12-01'))).toBe('overdue')
  })
  it('a stalled quotation has one bucket per sent date', () => {
    expect(bucketOf(row({ quotationSentAt: '2026-11-01' }))).toBe('stalled:2026-11-01')
  })
})

describe('validateAlertConfig', () => {
  it('accepts valid lead times and sorts them largest first', () => {
    expect(validateAlertConfig({ stalledDays: 10, agreementDays: [30, 60], executionDays: [7, 21] }))
      .toEqual({ ok: true, value: { stalledDays: 10, agreementDays: [60, 30], executionDays: [21, 7] } })
  })
  it('rejects non-integers, out of range values, empty and oversized lists', () => {
    expect(validateAlertConfig({ stalledDays: 0, agreementDays: [30], executionDays: [7] }).ok).toBe(false)
    expect(validateAlertConfig({ stalledDays: 14, agreementDays: [], executionDays: [7] }).ok).toBe(false)
    expect(validateAlertConfig({ stalledDays: 14, agreementDays: [1.5], executionDays: [7] }).ok).toBe(false)
    expect(validateAlertConfig({ stalledDays: 14, agreementDays: [400], executionDays: [7] }).ok).toBe(false)
    expect(validateAlertConfig({ stalledDays: 14, agreementDays: [1, 2, 3, 4, 5], executionDays: [7] }).ok).toBe(false)
    expect(validateAlertConfig('x').ok).toBe(false)
  })
  it('removes duplicates', () => {
    const r = validateAlertConfig({ stalledDays: 14, agreementDays: [30, 30], executionDays: [7] })
    expect(r.ok && r.value.agreementDays).toEqual([30])
  })
})

describe('stalled quotation alerts fire again after a re-sent quotation', () => {
  it('uses a different bucket for each sent date', () => {
    const first = computeAlerts([row({ quotationSentAt: '2026-11-01' })], TODAY, 'sales')[0]
    const second = computeAlerts([row({ quotationSentAt: '2026-11-20' })], TODAY, 'sales')[0]
    expect(first.kind).toBe('quote_stalled')
    expect(first.bucket).not.toBe(second.bucket)
    expect(first.bucket.length).toBeLessThanOrEqual(20) // alert_log.bucket is VARCHAR(20)
  })
  it('keeps the same bucket on later days so it is still delivered only once per sent date', () => {
    const a = computeAlerts([row({ quotationSentAt: '2026-11-01' })], '2026-12-06', 'sales')[0]
    const b = computeAlerts([row({ quotationSentAt: '2026-11-01' })], '2026-12-20', 'sales')[0]
    expect(a.bucket).toBe(b.bucket)
  })
})

describe('rate not entered within 2 days', () => {
  const pending = (o: Partial<JobReportRow> = {}) =>
    row({ stage: 'Rate Approval', status: 'Pending GM Approval', approvalRequestedAt: '2026-12-03', ...o })
  it('alerts the GM, approver and admin once the rate has waited more than 2 days', () => {
    for (const role of ['gm', 'approver', 'admin'] as const) {
      expect(kinds([pending()], role)).toEqual(['rate_delay'])
    }
  })
  it('is quiet within 2 days, and for roles that do not approve', () => {
    expect(kinds([pending({ approvalRequestedAt: '2026-12-05' })], 'gm')).toEqual([])
    expect(kinds([pending()], 'sales')).toEqual([])
    expect(kinds([pending()], 'controller')).toEqual([])
  })
  it('covers the Special and Pest approval stages and says how long it has waited', () => {
    const a = computeAlerts([pending({ track: 'petty', stage: 'Pest Rate Approval' })], TODAY, 'gm')
    expect(a[0]).toMatchObject({ kind: 'rate_delay', severity: 'red' })
    expect(a[0].message).toMatch(/3 days/)
    expect(kinds([pending({ track: 'special', stage: 'Special Rate Approval', status: 'Pending Approval' })], 'approver')).toEqual(['rate_delay'])
  })
  it('ignores a job that is not waiting on a rate or has no request date', () => {
    expect(kinds([pending({ stage: 'Costing', status: 'In Progress' })], 'gm')).toEqual([])
    expect(kinds([pending({ approvalRequestedAt: null })], 'gm')).toEqual([])
  })
})
