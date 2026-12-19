import { hasStageDeadline, hoursInStage, isStageOverdue, overdueBy } from '../lib/stageDeadline'
import { computeAlerts, alertKindsFor, JobReportRow } from '../lib/jobReports'
import { cleanJobNo, validateNewJob } from '../lib/jobInput'

const NOW = new Date('2026-12-19T12:00:00Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()

describe('stage deadline (48 hours)', () => {
  it('is not overdue under 48 hours and is overdue from 48 hours', () => {
    expect(isStageOverdue('Costing', hoursAgo(47), NOW)).toBe(false)
    expect(isStageOverdue('Costing', hoursAgo(48), NOW)).toBe(true)
  })

  it('never expires On Hold, finished or waiting-by-design stages', () => {
    for (const s of ['On Hold', 'Awarded', 'Lost', 'Rejected', 'Completed', 'Scheduled Backlog', 'Pest Execution']) {
      expect(hasStageDeadline(s)).toBe(false)
      expect(isStageOverdue(s, hoursAgo(500), NOW)).toBe(false)
    }
    expect(hasStageDeadline('Client Follow-Up')).toBe(true)
  })

  it('an unknown or invalid time is never overdue', () => {
    expect(hoursInStage(null, NOW)).toBeNull()
    expect(hoursInStage('not a date', NOW)).toBeNull()
    expect(isStageOverdue('Costing', null, NOW)).toBe(false)
  })

  it('describes how late it is', () => {
    expect(overdueBy(53)).toBe('5 hours')
    expect(overdueBy(48 + 72)).toBe('3 days')
    expect(overdueBy(48 + 24)).toBe('1 day')
  })
})

const row = (over: Partial<JobReportRow>): JobReportRow => ({
  leadId: 'l1', track: 'regular', serialNo: 1, companyName: 'Acme', division: 'Janitorial', omId: 'om1',
  stage: 'Costing', status: 'In Progress', quotationSentAt: null, agreementSignedAt: null, agreementExpiresAt: null,
  siteCode: null, executionDate: null, targetMonth: null, dueDate: null, createdAt: '2026-12-01', latestAmount: null,
  ...over,
})

describe('stage_overdue alert', () => {
  it('is raised red for a job past 48 hours, once per stage visit (bucket fits alert_log)', () => {
    const entered = hoursAgo(60)
    const a = computeAlerts([row({ stageEnteredAt: entered })], '2026-12-19', 'admin', undefined, NOW)
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ kind: 'stage_overdue', severity: 'red' })
    expect(a[0].bucket.length).toBeLessThanOrEqual(20)
    expect(a[0].message).toContain('Costing')
  })

  it('is not raised in time, or on On Hold jobs', () => {
    expect(computeAlerts([row({ stageEnteredAt: hoursAgo(10) })], '2026-12-19', 'admin', undefined, NOW)).toEqual([])
    expect(computeAlerts([row({ stage: 'On Hold', stageEnteredAt: hoursAgo(900) })], '2026-12-19', 'admin', undefined, NOW)).toEqual([])
  })

  it('goes to the people who work the stage', () => {
    for (const r of ['admin', 'sales', 'om', 'controller', 'gm'] as const) expect(alertKindsFor(r)).toContain('stage_overdue')
  })

  it('a custom limit applies', () => {
    const cfg = { stalledDays: 14, agreementDays: [45, 30], executionDays: [30, 14, 7], stageHours: 24 }
    expect(computeAlerts([row({ stageEnteredAt: hoursAgo(30) })], '2026-12-19', 'admin', cfg, NOW)).toHaveLength(1)
  })
})

describe('typed Job No.', () => {
  it('is trimmed, optional and capped', () => {
    expect(cleanJobNo('  QAE2601370 ')).toEqual({ ok: true, value: 'QAE2601370' })
    expect(cleanJobNo('   ')).toEqual({ ok: true, value: null })
    expect(cleanJobNo(undefined)).toEqual({ ok: true, value: null })
    expect(cleanJobNo('x'.repeat(101)).ok).toBe(false)
    expect(cleanJobNo(5).ok).toBe(false)
  })

  const body = {
    companyName: 'Acme', contactName: 'A', contactEmail: 'a@b.c', contactPhone: '1', division: 'Janitorial',
    omId: 'om', inquirySourceId: 's', solution: 'x',
  }
  it('a new job carries it only when the team typed one', () => {
    const none = validateNewJob(body)
    expect(none.ok && none.value.jobNo).toBeUndefined()
    const typed = validateNewJob({ ...body, jobNo: ' QAE2601370 ' })
    expect(typed.ok && typed.value.jobNo).toBe('QAE2601370')
  })
})
