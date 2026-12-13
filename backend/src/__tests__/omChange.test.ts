import { omChangeError } from '../lib/omChange'
import type { Role } from '../lib/permissions'

describe('changing a job\'s Operation Manager', () => {
  it('is allowed for an admin moving the job to another Operation Manager', () => {
    expect(omChangeError('admin', 'om1', 'om2')).toBeNull()
  })
  it('is refused for every other role', () => {
    for (const role of ['sales', 'om', 'controller', 'approver', 'gm', 'legal'] as Role[]) {
      expect(omChangeError(role, 'om1', 'om2')).toEqual({ status: 403, error: 'Only an admin can change the Operation Manager' })
    }
  })
  it('needs a new, different Operation Manager', () => {
    expect(omChangeError('admin', 'om1', undefined)).toEqual({ status: 400, error: 'omId is required' })
    expect(omChangeError('admin', 'om1', 42)).toEqual({ status: 400, error: 'omId is required' })
    expect(omChangeError('admin', 'om1', 'om1')).toEqual({ status: 400, error: 'That person is already the Operation Manager of this job' })
  })
})
