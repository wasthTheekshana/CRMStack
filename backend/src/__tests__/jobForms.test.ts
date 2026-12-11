import { validateJobForms, validateExtraValues, HIDEABLE, DEFAULT_JOB_FORMS } from '../lib/jobForms'

const field = (o = {}) => ({ id: 'site_area', label: 'Site area', type: 'number', required: false, ...o })

describe('validateJobForms', () => {
  it('accepts hidden optional fields and extra fields per track', () => {
    const r = validateJobForms({ special: { hidden: ['inspectedBy'], extra: [field()] } })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.special.hidden).toEqual(['inspectedBy'])
      expect(r.value.special.extra[0]).toMatchObject({ id: 'site_area', type: 'number' })
      expect(r.value.regular).toEqual(DEFAULT_JOB_FORMS.regular)
    }
  })
  it('rejects hiding a field that is required for every job', () => {
    expect(validateJobForms({ regular: { hidden: ['companyName'], extra: [] } }).ok).toBe(false)
    expect(validateJobForms({ regular: { hidden: ['inspectedBy'], extra: [] } }).ok).toBe(false) // special-only field
  })
  it('rejects unknown tracks, bad ids, duplicate ids, bad types and too many fields', () => {
    expect(validateJobForms({ bogus: { hidden: [], extra: [] } }).ok).toBe(false)
    expect(validateJobForms({ special: { hidden: [], extra: [field({ id: 'Bad Id' })] } }).ok).toBe(false)
    expect(validateJobForms({ special: { hidden: [], extra: [field(), field()] } }).ok).toBe(false)
    expect(validateJobForms({ special: { hidden: [], extra: [field({ type: 'file' })] } }).ok).toBe(false)
    const many = Array.from({ length: 16 }, (_, i) => field({ id: `f${i}` }))
    expect(validateJobForms({ special: { hidden: [], extra: many } }).ok).toBe(false)
  })
  it('requires options for a dropdown and none are needed otherwise', () => {
    expect(validateJobForms({ special: { hidden: [], extra: [field({ type: 'select' })] } }).ok).toBe(false)
    expect(validateJobForms({ special: { hidden: [], extra: [field({ type: 'select', options: ['A', 'B'] })] } }).ok).toBe(true)
  })
  it('hides only optional built-ins', () => {
    expect(HIDEABLE.regular).toEqual(['jobType', 'customerType', 'promotedBy', 'comments'])
    expect(HIDEABLE.special).toContain('paymentResponsibleBy')
    expect(HIDEABLE.petty).not.toContain('company')
  })
})

describe('validateExtraValues', () => {
  const defs = [
    { id: 'area', label: 'Area', type: 'number' as const, required: true },
    { id: 'when', label: 'Visit', type: 'date' as const, required: false },
    { id: 'kind', label: 'Kind', type: 'select' as const, required: false, options: ['A', 'B'] },
    { id: 'note', label: 'Note', type: 'text' as const, required: false },
  ]
  it('stores valid values under a jf_ key and drops blanks', () => {
    const r = validateExtraValues(defs, { area: '120', when: '2026-12-01', kind: 'A', note: '' })
    expect(r).toEqual({ ok: true, value: { jf_area: 120, jf_when: '2026-12-01', jf_kind: 'A' } })
  })
  it('enforces required, number, date and dropdown values', () => {
    expect(validateExtraValues(defs, {}).ok).toBe(false)
    expect(validateExtraValues(defs, { area: 'abc' }).ok).toBe(false)
    expect(validateExtraValues(defs, { area: 1, when: '2026-13-40' }).ok).toBe(false)
    expect(validateExtraValues(defs, { area: 1, kind: 'Z' }).ok).toBe(false)
  })
  it('ignores values for fields that are not configured', () => {
    const r = validateExtraValues(defs, { area: 1, other: 'x' })
    expect(r).toEqual({ ok: true, value: { jf_area: 1 } })
  })
})
