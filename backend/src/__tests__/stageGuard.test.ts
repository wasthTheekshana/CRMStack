import { checkStageEdit } from '../lib/stageGuard'

const PROTECTED = new Set(['Costing', 'Awarded'])
const before = [
  { id: 'a', name: 'Custom A' },
  { id: 'b', name: 'Costing' },
  { id: 'c', name: 'Awarded' },
]

describe('checkStageEdit', () => {
  it('allows renaming an unprotected stage', () => {
    expect(checkStageEdit(before, [{ id: 'a', name: 'Renamed' }, before[1], before[2]], PROTECTED)).toBeNull()
  })
  it('rejects renaming a job stage', () => {
    expect(checkStageEdit(before, [before[0], { id: 'b', name: 'Pricing' }, before[2]], PROTECTED)).toMatch(/Costing.*cannot be renamed/)
  })
  it('rejects a save that renames a custom stage AND a job stage, so the caller renames nothing', () => {
    expect(checkStageEdit(before, [{ id: 'a', name: 'Renamed' }, { id: 'b', name: 'Pricing' }, before[2]], PROTECTED)).not.toBeNull()
  })
  it('rejects removing a job stage', () => {
    expect(checkStageEdit(before, [before[0], before[2]], PROTECTED)).toMatch(/Costing.*cannot be removed/)
  })
  it('allows removing an unprotected stage and adding a new one', () => {
    expect(checkStageEdit(before, [before[1], before[2], { id: 'z', name: 'New' }], PROTECTED)).toBeNull()
  })
})
