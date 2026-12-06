import { canSeeJob, visibleStages, QUEUE_STAGES } from '../lib/jobVisibility'

const job = (o: Partial<{ ownerId: string; omId: string; stage: string }> = {}) =>
  ({ ownerId: 'sales1', omId: 'om1', stage: 'Costing', ...o })

describe('canSeeJob', () => {
  it('admin sees every job at every stage', () => {
    for (const stage of ['Inquiry Received', 'Site Survey', 'Costing', 'Awarded']) {
      expect(canSeeJob('admin', 'admin1', job({ stage }))).toBe(true)
    }
  })

  it('every sales user sees every job, so the team can cover for each other', () => {
    expect(canSeeJob('sales', 'sales1', job())).toBe(true)
    expect(canSeeJob('sales', 'sales2', job())).toBe(true)
    expect(canSeeJob('sales', 'sales2', job({ stage: 'Site Survey' }))).toBe(true)
  })

  it('om sees only jobs assigned to them', () => {
    expect(canSeeJob('om', 'om1', job())).toBe(true)
    expect(canSeeJob('om', 'om2', job())).toBe(false)
  })

  it.each(['approver', 'gm'] as const)('%s sees Costing and later, not intake stages', (role) => {
    for (const stage of QUEUE_STAGES) expect(canSeeJob(role, 'x', job({ stage }))).toBe(true)
    for (const stage of ['Inquiry Received', 'Site Survey', 'Rejected']) {
      expect(canSeeJob(role, 'x', job({ stage }))).toBe(false)
    }
  })

  it('controller sees Costing through Awarded, not intake, Lost or Rejected', () => {
    for (const stage of ['Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded']) {
      expect(canSeeJob('controller', 'x', job({ stage }))).toBe(true)
    }
    for (const stage of ['Inquiry Received', 'Site Survey', 'Lost', 'Rejected']) {
      expect(canSeeJob('controller', 'x', job({ stage }))).toBe(false)
    }
  })

  it('legal sees only awarded jobs (the agreements queue)', () => {
    expect(canSeeJob('legal', 'x', job({ stage: 'Awarded' }))).toBe(true)
    for (const stage of ['Site Survey', 'Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Lost']) {
      expect(canSeeJob('legal', 'x', job({ stage }))).toBe(false)
    }
  })

  it('visibleStages mirrors canSeeJob for the stage-scoped roles', () => {
    expect(visibleStages('legal')).toEqual(['Awarded'])
    expect(visibleStages('sales')).toBeNull()
    expect(visibleStages('om')).toBeNull()
    expect(visibleStages('approver')).toEqual([...QUEUE_STAGES])
  })

  it('a job with no OM matches no OM', () => {
    expect(canSeeJob('om', 'u1', { ownerId: 'sales1', omId: '', stage: 'Costing' })).toBe(false)
  })
})
