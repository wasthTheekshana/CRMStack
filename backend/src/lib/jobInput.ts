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
  /** AES or ABL, on every job type. */
  company?:             string
  /** New or Regular (existing) customer, who promoted the job, and free comments: every job type. */
  customerType?:       string
  promotedBy?:          string
  comments?:            string
  // Special and Pest Control only (scope document 5.4).
  inspectedBy?:         string
  quotationPreparedBy?: string
  advanceChequeAmount?: number
  // Regular jobs: recorded only; both types follow every stage (AES answer to Q1).
  jobType?:            string
}

export const COMPANIES = ['AES', 'ABL'] as const
export const CUSTOMER_TYPES = ['New', 'Regular'] as const
export const JOB_TYPES = ['New Site', 'Ongoing Site'] as const

const REQUIRED = [
  'companyName', 'contactName', 'contactEmail', 'contactPhone',
  'division', 'omId', 'inquirySourceId', 'solution',
] as const

const MAX_LEN = 500
const MAX_COMMENTS = 2000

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

  const companyRaw = (typeof src.company === 'string' && src.company.trim()) || 'AES'
  if (!(COMPANIES as readonly string[]).includes(companyRaw)) {
    return { ok: false, error: `company must be one of: ${COMPANIES.join(', ')}` }
  }
  const company = hidden.includes('company') ? 'AES' : companyRaw

  // Optional on every job type; the admin may hide each on a form.
  const customerType = typeof src.customerType === 'string' ? src.customerType.trim() : ''
  if (customerType && !(CUSTOMER_TYPES as readonly string[]).includes(customerType)) {
    return { ok: false, error: `customerType must be one of: ${CUSTOMER_TYPES.join(', ')}` }
  }
  const promotedBy = typeof src.promotedBy === 'string' ? src.promotedBy.trim() : ''
  if (promotedBy.length > MAX_LEN) return { ok: false, error: `promotedBy must be at most ${MAX_LEN} characters` }
  const comments = typeof src.comments === 'string' ? src.comments.trim() : ''
  if (comments.length > MAX_COMMENTS) return { ok: false, error: `comments must be at most ${MAX_COMMENTS} characters` }
  const keep = (k: string, v: string) => (v && !hidden.includes(k) ? { [k]: v } : {})

  const companyId = typeof src.companyId === 'string' && src.companyId.trim() ? src.companyId.trim() : undefined
  return {
    ok: true,
    value: {
      ...(out as unknown as NewJobInput), jobType, company, ...(companyId ? { companyId } : {}),
      ...keep('customerType', customerType), ...keep('promotedBy', promotedBy), ...keep('comments', comments),
    },
  }
}

/** Special intake: the common fields plus the optional Special-only columns. */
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

  const optional: Record<string, string | undefined> = {
    inspectedBy: text('inspectedBy'), quotationPreparedBy: text('quotationPreparedBy'),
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
      ...common.value,
      ...picked,
      ...(advanceChequeAmount !== undefined && kept('advanceChequeAmount') ? { advanceChequeAmount } : {}),
    },
  }
}
