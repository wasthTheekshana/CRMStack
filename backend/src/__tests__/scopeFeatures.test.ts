import { validateNewJob, validateNewSpecialJob } from '../lib/jobInput'
import { HIDEABLE, validateJobForms } from '../lib/jobForms'
import { filterRows, distinctStatuses, type JobReportRow } from '../lib/jobReports'
import { mapHistorySource } from '../lib/jobHistory'

const base = {
  companyName: 'Acme', contactName: 'N', contactEmail: 'n@a.lk', contactPhone: '077',
  division: 'Janitorial', omId: 'om-1', inquirySourceId: 'src_office', solution: 'Cleaning',
}

describe('Regular job: customer type, promoted by and comments', () => {
  it('keeps them on a Regular job', () => {
    const r = validateNewJob({ ...base, customerType: 'New', promotedBy: ' Sunil ', comments: ' Gate pass needed ' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toMatchObject({ customerType: 'New', promotedBy: 'Sunil', comments: 'Gate pass needed' })
  })

  it('refuses an unknown customer type and over-long comments', () => {
    expect(validateNewJob({ ...base, customerType: 'Maybe' }).ok).toBe(false)
    expect(validateNewJob({ ...base, comments: 'x'.repeat(2001) }).ok).toBe(false)
  })

  it('drops the ones the admin has hidden on that form', () => {
    const r = validateNewJob({ ...base, customerType: 'New', promotedBy: 'S', comments: 'c' }, ['customerType', 'comments'])
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.customerType).toBeUndefined()
      expect(r.value.comments).toBeUndefined()
      expect(r.value.promotedBy).toBe('S')
    }
  })

  it('Special and Pest Control jobs take comments too', () => {
    const r = validateNewSpecialJob({ ...base, comments: 'Night shift only' })
    expect(r.ok && r.value.comments).toBe('Night shift only')
  })

  it('lets the admin hide them on every form', () => {
    for (const t of ['regular', 'special', 'petty'] as const) expect(HIDEABLE[t]).toContain('comments')
    expect(HIDEABLE.regular).toEqual(expect.arrayContaining(['customerType', 'promotedBy']))
    expect(validateJobForms({ regular: { hidden: ['customerType', 'promotedBy', 'comments'], extra: [] } }).ok).toBe(true)
  })
})

const row = (o: Partial<JobReportRow>): JobReportRow => ({
  leadId: 'l', track: 'regular', serialNo: 1, companyName: 'A', division: 'Janitorial', omId: 'om-1', stage: 'Site Survey',
  status: 'Pending BDC', quotationSentAt: null, agreementSignedAt: null, agreementExpiresAt: null, siteCode: null,
  executionDate: null, targetMonth: null, dueDate: null, createdAt: '2026-12-01', latestAmount: null, ...o,
})

describe('Job Overview filters', () => {
  const rows = [
    row({ leadId: '1', stage: 'Costing', status: 'Pending Costing', omId: 'om-1' }),
    row({ leadId: '2', stage: 'Costing', status: 'Costing In Progress', omId: 'om-2' }),
    row({ leadId: '3', stage: 'Awarded', status: 'Awarded', omId: 'om-1', createdAt: '2026-11-15' }),
  ]
  const ids = (f: Parameters<typeof filterRows>[1]) => filterRows(rows, f).map((r) => r.leadId)

  it('filters by stage and by status', () => {
    expect(ids({ stage: 'Costing' })).toEqual(['1', '2'])
    expect(ids({ status: 'Costing In Progress' })).toEqual(['2'])
  })

  it('combines stage, OM and a date range', () => {
    expect(ids({ stage: 'Costing', omId: 'om-1' })).toEqual(['1'])
    expect(ids({ from: '2026-11-01', to: '2026-11-30' })).toEqual(['3'])
  })

  it('lists the distinct statuses present, sorted', () => {
    expect(distinctStatuses(rows)).toEqual(['Awarded', 'Costing In Progress', 'Pending Costing'])
  })
})

describe('history inquiry source names', () => {
  it('maps the sheet spellings onto the dropdown names', () => {
    expect(mapHistorySource('PERSONAL', 'regular')).toBe('Personal Contact')
    expect(mapHistorySource(' fb ', 'regular')).toBe('Facebook')
    expect(mapHistorySource('E-MAIL', 'regular')).toBe('Email')
    expect(mapHistorySource('DIRECT MAIL', 'regular')).toBe('Email')
    expect(mapHistorySource('Direct Call', 'regular')).toBe('Direct Call')
    expect(mapHistorySource('INSTA', 'special')).toBe('Instagram')
    expect(mapHistorySource('CUSTOMER INQURY', 'regular')).toBe('Customer Inquiry')
  })

  it('uses the list of the job type: Special has Direct Email, Regular has Email', () => {
    expect(mapHistorySource('E-MAIL', 'special')).toBe('Direct Email')
  })

  it('leaves unknown names as written and blanks as null', () => {
    expect(mapHistorySource('Radio ad', 'regular')).toBe('Radio ad')
    expect(mapHistorySource(null, 'regular')).toBeNull()
    expect(mapHistorySource('   ', 'regular')).toBeNull()
  })
})
