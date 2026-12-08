import { selfUpdateError } from '../lib/selfUpdate'

const me = { role: 'sales', userId: '11111111-aaaa-bbbb-cccc-000000000001' }

describe('selfUpdateError (who may call PUT /api/users/:id)', () => {
  it('lets a non-admin change their own display name and password', () => {
    expect(selfUpdateError(me, me.userId, { displayName: 'New Name' })).toBeNull()
    expect(selfUpdateError(me, me.userId, { password: 'x'.repeat(10), currentPassword: 'old' })).toBeNull()
  })
  it.each(['role', 'isActive', 'email'])('refuses a non-admin changing their own %s', (key) => {
    expect(selfUpdateError(me, me.userId, { displayName: 'a', [key]: 'admin' })).not.toBeNull()
    expect(selfUpdateError(me, me.userId, { [key]: null })).not.toBeNull()
  })
  it('refuses a non-admin touching another account, including a re-spelled own id', () => {
    expect(selfUpdateError(me, '22222222-aaaa-bbbb-cccc-000000000002', { password: 'x'.repeat(10) })).not.toBeNull()
    expect(selfUpdateError(me, me.userId.toUpperCase(), { displayName: 'a' })).not.toBeNull()
  })
  it('refuses a body that is not an object', () => {
    expect(selfUpdateError(me, me.userId, null)).not.toBeNull()
    expect(selfUpdateError(me, me.userId, [])).not.toBeNull()
  })
  it('leaves admins unrestricted', () => {
    expect(selfUpdateError({ role: 'admin', userId: 'a' }, 'b', { role: 'sales', isActive: false })).toBeNull()
  })
})
