import { validateLookupLists, DEFAULT_LOOKUP_LISTS } from '../lib/lookupLists'

const item = (id: string, name: string) => ({ id, name })

describe('validateLookupLists', () => {
  it('accepts a valid object with both lists', () => {
    expect(validateLookupLists({
      inquirySources: [item('a', 'Email'), item('b', 'Phone')],
      revisionReasons: [item('r1', 'Wage Increase')],
    })).toBeNull()
  })

  it('accepts an object with only one list', () => {
    expect(validateLookupLists({ inquirySources: [item('a', 'Email')] })).toBeNull()
  })

  it('rejects a non-object', () => {
    expect(validateLookupLists(null)).not.toBeNull()
    expect(validateLookupLists([])).not.toBeNull()
    expect(validateLookupLists('x')).not.toBeNull()
  })

  it('rejects a blank name', () => {
    expect(validateLookupLists({ inquirySources: [item('a', '   ')], revisionReasons: [] })).toContain('name')
  })

  it('rejects duplicate names ignoring case', () => {
    expect(validateLookupLists({
      inquirySources: [item('a', 'Email'), item('b', 'email')],
    })).toContain('duplicate')
  })

  it('rejects duplicate ids', () => {
    expect(validateLookupLists({
      inquirySources: [item('a', 'Email'), item('a', 'Phone')],
    })).toContain('duplicate')
  })

  it('rejects an unknown key', () => {
    expect(validateLookupLists({ foo: [] })).toContain('foo')
  })

  it('rejects a list that is not an array', () => {
    expect(validateLookupLists({ inquirySources: 'Email' })).not.toBeNull()
  })

  it('rejects more than 50 items', () => {
    const many = Array.from({ length: 51 }, (_, i) => item(`id${i}`, `Name ${i}`))
    expect(validateLookupLists({ inquirySources: many })).toContain('50')
  })

  it('accepts exactly 50 items', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => item(`id${i}`, `Name ${i}`))
    expect(validateLookupLists({ inquirySources: fifty })).toBeNull()
  })

  it('rejects a name longer than 100 characters', () => {
    expect(validateLookupLists({ inquirySources: [item('a', 'x'.repeat(101))] })).toContain('100')
  })

  it('rejects a missing or non-string id', () => {
    expect(validateLookupLists({ inquirySources: [{ name: 'Email' }] })).toContain('id')
    expect(validateLookupLists({ inquirySources: [{ id: 5, name: 'Email' }] })).toContain('id')
  })
})

describe('DEFAULT_LOOKUP_LISTS', () => {
  it('seeds the 11 Special Jobs inquiry sources in order', () => {
    expect(DEFAULT_LOOKUP_LISTS.inquirySources.map((s) => s.name)).toEqual([
      'Personal Contact', 'Direct Call', 'Direct Email', 'Facebook', 'Instagram', 'BNI',
      'Messenger', 'Tender', 'FMI', 'Kapruka', 'Invoicing only',
    ])
  })

  it('seeds the 4 default revision reasons', () => {
    expect(DEFAULT_LOOKUP_LISTS.revisionReasons.map((s) => s.name)).toEqual([
      'Customer Request / Negotiation', 'Management Decision', 'Scope Modification', 'Wage Increase',
    ])
  })

  it('passes its own validation', () => {
    expect(validateLookupLists(DEFAULT_LOOKUP_LISTS)).toBeNull()
  })
})
