import { validateNewJob, validateNewSpecialJob } from '../lib/jobInput'
import { HIDEABLE } from '../lib/jobForms'
import { DEFAULT_LOOKUP_LISTS, sourcesFor, validateLookupLists } from '../lib/lookupLists'

const base = {
  companyName: 'Acme Ltd', contactName: 'Nimal', contactEmail: 'n@acme.lk', contactPhone: '077',
  division: 'Janitorial', omId: 'om-1', inquirySourceId: 'src_office', solution: 'Cleaning',
}

describe('Company (AES / ABL) is a Special-job field only', () => {
  it('a Regular job carries no company, even when one is sent', () => {
    const r = validateNewJob(base)
    expect(r.ok && r.value.company).toBeUndefined()
  })
  it('a Special job defaults to AES and accepts ABL', () => {
    const co = (b: object, h: string[] = []) => { const r = validateNewSpecialJob(b, h); return r.ok ? r.value.company : r.error }
    expect(co(base)).toBe('AES')
    expect(co({ ...base, company: 'ABL' })).toBe('ABL')
    expect(co({ ...base, company: 'ABL' }, ['company'])).toBe('AES')
  })
  it('refuses any other company', () => {
    expect(validateNewSpecialJob({ ...base, company: 'XYZ' }).ok).toBe(false)
  })
  it('is not offered on the Regular or Pest Control forms', () => {
    expect(HIDEABLE.regular).not.toContain('company')
    expect(HIDEABLE.special).toContain('company')
  })
})

describe('inquiry sources per job type', () => {
  const names = (track: 'regular' | 'special' | 'petty') => sourcesFor(DEFAULT_LOOKUP_LISTS, track).map((s) => s.name)

  it('gives Regular jobs the AES Regular list', () => {
    expect(names('regular')).toEqual([
      'Personal Contact', 'Direct Call', 'Email', 'Facebook', 'Instagram', 'BNI',
      'Messenger', 'Office', 'Tender', 'Customer Inquiry', 'FMI',
    ])
  })
  it('gives Special and Pest Control jobs the AES Special list', () => {
    const special = [
      'Personal Contact', 'Direct Call', 'Direct Email', 'Facebook', 'Instagram', 'BNI',
      'Messenger', 'Tender', 'FMI', 'Kapruka', 'Invoicing only',
    ]
    expect(names('special')).toEqual(special)
    expect(names('petty')).toEqual(special)
  })
  it('lets the admin edit the Regular list like the others', () => {
    expect(validateLookupLists({ regularInquirySources: [{ id: 'x', name: 'Walk-in' }] })).toBeNull()
  })
})
