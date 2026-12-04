import { diffFields, diffLeadFields, parseAuditQuery } from '../lib/audit'

describe('diffLeadFields', () => {
  const FIELDS = ['companyName', 'companyId', 'salesStage'] as const

  it('ignores companyName when the lead is linked to a company (display name is derived from the company)', () => {
    const before = { companyId: 'c1', companyName: 'Acme Ltd (company record)', salesStage: 'Won' }
    const after  = { companyId: 'c1', companyName: 'Acme (stale lead column)',  salesStage: 'Won' }
    expect(diffLeadFields(before, after, FIELDS)).toEqual([])
  })

  it('still reports a companyName change when the lead has no company', () => {
    const before = { companyId: null, companyName: 'Old Name', salesStage: 'Won' }
    const after  = { companyId: null, companyName: 'New Name', salesStage: 'Won' }
    expect(diffLeadFields(before, after, FIELDS)).toEqual([
      { field: 'companyName', oldValue: 'Old Name', newValue: 'New Name' },
    ])
  })

  it('reports a companyId change and other fields as usual', () => {
    const before = { companyId: 'c1', companyName: 'A', salesStage: 'Lead' }
    const after  = { companyId: 'c2', companyName: 'B', salesStage: 'Won' }
    expect(diffLeadFields(before, after, FIELDS)).toEqual([
      { field: 'companyId', oldValue: 'c1', newValue: 'c2' },
      { field: 'salesStage', oldValue: 'Lead', newValue: 'Won' },
    ])
  })
})

describe('diffFields', () => {
  it('returns only changed, listed fields', () => {
    const result = diffFields(
      { a: 1, b: 'x', pw: 'h' },
      { a: 2, b: 'x', pw: 'h2' },
      ['a', 'b'],
    )
    expect(result).toEqual([{ field: 'a', oldValue: '1', newValue: '2' }])
  })

  it('treats null and undefined as the same empty value', () => {
    expect(diffFields({ a: null }, { a: undefined }, ['a'])).toEqual([])
  })

  it('converts Date values to ISO strings', () => {
    const d1 = new Date('2026-01-01T00:00:00.000Z')
    const d2 = new Date('2026-02-01T00:00:00.000Z')
    expect(diffFields({ d: d1 }, { d: d2 }, ['d'])).toEqual([
      { field: 'd', oldValue: '2026-01-01T00:00:00.000Z', newValue: '2026-02-01T00:00:00.000Z' },
    ])
  })

  it('serialises objects as JSON and detects changes inside them', () => {
    expect(diffFields({ c: { x: 1 } }, { c: { x: 2 } }, ['c'])).toEqual([
      { field: 'c', oldValue: '{"x":1}', newValue: '{"x":2}' },
    ])
    expect(diffFields({ c: { x: 1 } }, { c: { x: 1 } }, ['c'])).toEqual([])
  })

  it('records a field that was set from empty', () => {
    expect(diffFields({}, { a: 'new' }, ['a'])).toEqual([
      { field: 'a', oldValue: null, newValue: 'new' },
    ])
  })
})

describe('parseAuditQuery', () => {
  it('defaults limit to 50 and offset to 0', () => {
    const q = parseAuditQuery({})
    expect(q.limit).toBe(50)
    expect(q.offset).toBe(0)
  })

  it('clamps limit to the range 1..200', () => {
    expect(parseAuditQuery({ limit: '9999' }).limit).toBe(200)
    expect(parseAuditQuery({ limit: '0' }).limit).toBe(1)
    expect(parseAuditQuery({ limit: '-5' }).limit).toBe(1)
  })

  it('falls back to defaults for non-numeric paging values', () => {
    const q = parseAuditQuery({ limit: 'abc', offset: 'xyz' })
    expect(q.limit).toBe(50)
    expect(q.offset).toBe(0)
  })

  it('floors a negative offset at 0', () => {
    expect(parseAuditQuery({ offset: '-10' }).offset).toBe(0)
  })

  it('drops invalid dates and keeps valid ones', () => {
    expect(parseAuditQuery({ from: 'not-a-date' }).from).toBeUndefined()
    const q = parseAuditQuery({ from: '2026-01-01', to: '2026-12-31' })
    expect(q.from).toBeInstanceOf(Date)
    expect(q.to).toBeInstanceOf(Date)
  })

  it('passes through entity filters as strings', () => {
    const q = parseAuditQuery({ entityType: 'lead', entityId: 'abc', userId: 'u1' })
    expect(q.entityType).toBe('lead')
    expect(q.entityId).toBe('abc')
    expect(q.userId).toBe('u1')
  })
})
