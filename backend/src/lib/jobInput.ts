/** Validation for the Regular job intake form. Pure. */

export const DIVISIONS = ['Janitorial', 'Pest Control', 'Tea Service', 'Special Jobs'] as const

export interface NewJobInput {
  companyName:     string
  companyId?:      string
  contactName:     string
  contactEmail:    string
  contactPhone:    string
  division:        string
  omId:            string
  inquirySourceId: string
  solution:        string
  // Special track only (scope document 5.4). Absent on Regular jobs.
  company?:             string
  customerType?:        string
  inspectedBy?:         string
  quotationPreparedBy?: string
  promotedBy?:          string
  advanceChequeAmount?: number
  // Regular jobs: an Ongoing Site job skips the site visit and BDC (Q1).
  jobType?:             string
}

export const COMPANIES = ['AES', 'ABL'] as const
export const CUSTOMER_TYPES = ['New', 'Regular'] as const
export const JOB_TYPES = ['New Site', 'Ongoing Site'] as const

const REQUIRED = [
  'companyName', 'contactName', 'contactEmail', 'contactPhone',
  'division', 'omId', 'inquirySourceId', 'solution',
] as const

const MAX_LEN = 500

export function validateNewJob(
  body: unknown,
  hidden: string[] = [],
): { ok: true; value: NewJobInput } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'Invalid request body' }
  const src = body as Record<string, unknown>
  const out: Record<string, string> = {}

  for (const field of REQUIRED) {
    const raw = src[field]
    const v = typeof raw === 'string' ? raw.trim() : ''
    if (!v) return { ok: false, error: `${field} is required` }
    if (v.length > MAX_LEN) return { ok: false, error: `${field} must be at most ${MAX_LEN} characters` }
    out[field] = v
  }

  if (!(DIVISIONS as readonly string[]).includes(out.division)) {
    return { ok: false, error: `division must be one of: ${DIVISIONS.join(', ')}` }
  }
  if (!out.contactEmail.includes('@')) return { ok: false, error: 'contactEmail must be a valid email address' }

  const jobTypeRaw = typeof src.jobType === 'string' ? src.jobType.trim() : ''
  if (jobTypeRaw && !(JOB_TYPES as readonly string[]).includes(jobTypeRaw)) {
    return { ok: false, error: `jobType must be one of: ${JOB_TYPES.join(', ')}` }
  }
  const jobType = hidden.includes('jobType') || !jobTypeRaw ? 'New Site' : jobTypeRaw

  const companyId = typeof src.companyId === 'string' && src.companyId.trim() ? src.companyId.trim() : undefined
  return { ok: true, value: { ...(out as unknown as NewJobInput), jobType, ...(companyId ? { companyId } : {}) } }
}

/** Special intake: the common fields plus the optional Special-only columns. Company defaults to AES. */
export function validateNewSpecialJob(
  body: unknown,
  hidden: string[] = [],
): { ok: true; value: NewJobInput } | { ok: false; error: string } {
  const common = validateNewJob(body, hidden)
  if (!common.ok) return common
  const src = body as Record<string, unknown>
  const text = (k: string): string | undefined => {
    const v = typeof src[k] === 'string' ? (src[k] as string).trim() : ''
    return v ? v : undefined
  }

  const company = text('company') ?? 'AES'
  if (!(COMPANIES as readonly string[]).includes(company)) {
    return { ok: false, error: `company must be one of: ${COMPANIES.join(', ')}` }
  }
  const customerType = text('customerType')
  if (customerType && !(CUSTOMER_TYPES as readonly string[]).includes(customerType)) {
    return { ok: false, error: `customerType must be one of: ${CUSTOMER_TYPES.join(', ')}` }
  }
  const optional: Record<string, string | undefined> = {
    inspectedBy: text('inspectedBy'), quotationPreparedBy: text('quotationPreparedBy'), promotedBy: text('promotedBy'),
  }
  for (const [k, v] of Object.entries(optional)) {
    if (v && v.length > MAX_LEN) return { ok: false, error: `${k} must be at most ${MAX_LEN} characters` }
  }
  let advanceChequeAmount: number | undefined
  const advRaw = src.advanceChequeAmount
  if (advRaw !== undefined && advRaw !== null && advRaw !== '') {
    const n = typeof advRaw === 'number' ? advRaw : Number(advRaw)
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'advanceChequeAmount must be a number of zero or more' }
    if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return { ok: false, error: 'advanceChequeAmount can have at most 2 decimal places' }
    advanceChequeAmount = n
  }
  const kept = (k: string) => !hidden.includes(k)
  const picked = Object.fromEntries(Object.entries(optional).filter(([k, v]) => v && kept(k)))
  return {
    ok: true,
    value: {
      ...common.value, company: kept('company') ? company : 'AES',
      ...(customerType && kept('customerType') ? { customerType } : {}),
      ...picked,
      ...(advanceChequeAmount !== undefined && kept('advanceChequeAmount') ? { advanceChequeAmount } : {}),
    },
  }
}
