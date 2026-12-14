import { HOLD_STAGE, settableStages, stageStatus } from '../lib/stageSetup'
import { allStageConfig, stageProbability, REGULAR_STAGES, SPECIAL_STAGES, PEST_STAGES } from '../lib/regularWorkflow'

describe('On Hold stage', () => {
  it('is the first column and belongs to every job type', () => {
    const first = allStageConfig()[0]
    expect(first.name).toBe(HOLD_STAGE)
    expect(first.track).toBe('all')
    expect(stageProbability(HOLD_STAGE)).toBe(0)
  })
})

describe('settableStages', () => {
  it('lets admin, sales and the Operation Manager move a held job to any stage of its own type', () => {
    for (const role of ['admin', 'sales', 'om'] as const) {
      expect(settableStages('regular', HOLD_STAGE, role)).toEqual([...REGULAR_STAGES])
      expect(settableStages('special', HOLD_STAGE, role)).toEqual([...SPECIAL_STAGES])
      expect(settableStages('petty', HOLD_STAGE, role)).toEqual([...PEST_STAGES])
    }
  })
  it('gives nothing to other roles', () => {
    for (const role of ['controller', 'gm', 'approver', 'legal'] as const) {
      expect(settableStages('regular', HOLD_STAGE, role)).toEqual([])
    }
  })
  it('lets only an admin correct a job that already left On Hold, including putting it back', () => {
    expect(settableStages('regular', 'Costing', 'sales')).toEqual([])
    const admin = settableStages('regular', 'Costing', 'admin')
    expect(admin[0]).toBe(HOLD_STAGE)
    expect(admin).not.toContain('Costing')
    expect(admin).toContain('Awarded')
  })
})

describe('stageStatus', () => {
  it('starts each stage in the status its next workflow step expects', () => {
    expect(stageStatus('Site Survey')).toBe('Pending BDC')
    expect(stageStatus('Costing')).toBe('Pending Costing')
    expect(stageStatus('Rate Approval')).toBe('Pending GM Approval')
    expect(stageStatus('Quotation Dispatch')).toBe('Ready to Send')
    expect(stageStatus('Awarded')).toBe('Awarded')
    expect(stageStatus('Special Rate Approval')).toBe('Pending Approval')
    expect(stageStatus('Scheduled Backlog')).toBe('Scheduled')
    expect(stageStatus('Pest Assessment')).toBe('Pending Assessment')
  })
  it('knows every stage a job can be set to', () => {
    for (const s of [...REGULAR_STAGES, ...SPECIAL_STAGES, ...PEST_STAGES, HOLD_STAGE]) expect(stageStatus(s)).toBeTruthy()
  })
})
