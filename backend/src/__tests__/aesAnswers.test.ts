import { validateNewJob } from '../lib/jobInput'
import { HIDEABLE } from '../lib/jobForms'
import { DEFAULT_LOOKUP_LISTS, sourcesFor, validateLookupLists } from '../lib/lookupLists'

const base = {
  companyName: 'Acme Ltd', contactName: 'Nimal', contactEmail: 'n@acme.lk', contactPhone: '077',
  division: 'Janitorial', omId: 'om-1', inquirySourceId: 'src_office', solution: 'Cleaning',
}

describe('Company (AES / ABL) on Regular jobs', () => {
  const company = (body: object, hidden: string[] = []) => {
    const r = validateNewJob(body, hidden)
    return r.ok ? r.value.company : r.error
  }
  it('defaults to AES and accepts ABL', () => {
    expect(company(base)).toBe('AES')
    expect(company({ ...base, company: 'ABL' })).toBe('ABL')
  })
  it('refuses any other company', () => {
    expect(validateNewJob({ ...base, company: 'XYZ' }).ok).toBe(false)
  })
  it('can be switched off on the Regular form', () => {
    expect(HIDEABLE.regular).toContain('company')
    expect(company({ ...base, company: 'ABL' }, ['company'])).toBe('AES')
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
