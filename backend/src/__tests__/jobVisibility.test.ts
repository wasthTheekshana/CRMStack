import { canSeeJob, QUEUE_STAGES } from '../lib/jobVisibility'

const job = (o: Partial<{ ownerId: string; omId: string; stage: string }> = {}) =>
  ({ ownerId: 'sales1', omId: 'om1', stage: 'Costing', ...o })

describe('canSeeJob', () => {
  it('admin sees every job at every stage', () => {
    for (const stage of ['Inquiry Received', 'Site Survey', 'Costing', 'Awarded']) {
      expect(canSeeJob('admin', 'admin1', job({ stage }))).toBe(true)
    }
  })

  it('sales sees only jobs they own', () => {
    expect(canSeeJob('sales', 'sales1', job())).toBe(true)
    expect(canSeeJob('sales', 'sales2', job())).toBe(false)
  })

  it('om sees only jobs assigned to them', () => {
    expect(canSeeJob('om', 'om1', job())).toBe(true)
    expect(canSeeJob('om', 'om2', job())).toBe(false)
  })

  it.each(['controller', 'approver', 'legal'] as const)('%s sees queue stages only', (role) => {
    for (const stage of QUEUE_STAGES) expect(canSeeJob(role, 'x', job({ stage }))).toBe(true)
    expect(canSeeJob(role, 'x', job({ stage: 'Inquiry Received' }))).toBe(false)
    expect(canSeeJob(role, 'x', job({ stage: 'Site Survey' }))).toBe(false)
    expect(canSeeJob(role, 'x', job({ stage: 'Rejected' }))).toBe(false)
  })

  it('a job with no owner or OM matches nobody by id', () => {
    expect(canSeeJob('sales', 'u1', { ownerId: undefined, omId: 'om1', stage: 'Costing' })).toBe(false)
    expect(canSeeJob('om', 'u1', { ownerId: 'sales1', omId: '', stage: 'Costing' })).toBe(false)
  })
})
