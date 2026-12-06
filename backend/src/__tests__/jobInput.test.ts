import { validateNewJob, validateNewSpecialJob, DIVISIONS } from '../lib/jobInput'

const valid = {
  companyName: 'Acme Ltd',
  contactName: 'Nimal',
  contactEmail: 'nimal@acme.lk',
  contactPhone: '0771234567',
  division: 'Janitorial',
  omId: '00000000-0000-0000-0000-000000000001',
  inquirySourceId: 'src_direct_call',
  solution: 'Office cleaning',
}

describe('validateNewJob', () => {
  it('accepts a complete input and trims strings', () => {
    const r = validateNewJob({ ...valid, companyName: '  Acme Ltd  ' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.companyName).toBe('Acme Ltd')
  })

  it.each(Object.keys(valid))('rejects a missing %s and names it', (field) => {
    const body: Record<string, unknown> = { ...valid }
    delete body[field]
    const r = validateNewJob(body)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain(field)
  })

  it('rejects a blank-only string as missing', () => {
    const r = validateNewJob({ ...valid, contactName: '   ' })
    expect(r.ok).toBe(false)
  })

  it('rejects an unknown division', () => {
    const r = validateNewJob({ ...valid, division: 'Plumbing' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('division')
  })

  it('accepts every listed division', () => {
    for (const division of DIVISIONS) expect(validateNewJob({ ...valid, division }).ok).toBe(true)
  })

  it('rejects an email without @', () => {
    const r = validateNewJob({ ...valid, contactEmail: 'nimal.acme.lk' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('contactEmail')
  })

  it('keeps an optional companyId and ignores unknown keys', () => {
    const r = validateNewJob({ ...valid, companyId: 'abc', evil: 'x' })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.companyId).toBe('abc')
      expect('evil' in r.value).toBe(false)
    }
  })

  it('rejects a non-object body', () => {
    expect(validateNewJob(null).ok).toBe(false)
    expect(validateNewJob('x').ok).toBe(false)
  })
})

describe('Ongoing Site job type (Q1) and Advance Cheque Amount (Q8)', () => {
  const base = {
    companyName: 'Acme', contactName: 'N', contactEmail: 'n@x.lk', contactPhone: '077', division: 'Janitorial',
    omId: 'om1', inquirySourceId: 'src_tender', solution: 'Cleaning',
  }
  it('defaults the job type to New Site and accepts Ongoing Site', () => {
    const a = validateNewJob(base)
    const b = validateNewJob({ ...base, jobType: 'Ongoing Site' })
    expect(a.ok && a.value.jobType).toBe('New Site')
    expect(b.ok && b.value.jobType).toBe('Ongoing Site')
  })
  it('rejects an unknown job type', () => {
    expect(validateNewJob({ ...base, jobType: 'Remote' }).ok).toBe(false)
  })
  it('ignores the job type when the admin has hidden it', () => {
    const r = validateNewJob({ ...base, jobType: 'Ongoing Site' }, ['jobType'])
    expect(r.ok && r.value.jobType).toBe('New Site')
  })
  it('accepts a non-negative advance cheque amount with at most 2 decimals on a special job', () => {
    const r = validateNewSpecialJob({ ...base, division: 'Special Jobs', advanceChequeAmount: 25000.5 })
    expect(r.ok && r.value.advanceChequeAmount).toBe(25000.5)
    expect(validateNewSpecialJob({ ...base, advanceChequeAmount: -1 }).ok).toBe(false)
    expect(validateNewSpecialJob({ ...base, advanceChequeAmount: 1.234 }).ok).toBe(false)
    expect(validateNewSpecialJob({ ...base, advanceChequeAmount: 'abc' }).ok).toBe(false)
  })
  it('drops special-only fields the admin has hidden', () => {
    const r = validateNewSpecialJob({ ...base, inspectedBy: 'Kamal', advanceChequeAmount: 100 }, ['inspectedBy', 'advanceChequeAmount'])
    expect(r.ok && r.value.inspectedBy).toBeUndefined()
    expect(r.ok && r.value.advanceChequeAmount).toBeUndefined()
  })
})
