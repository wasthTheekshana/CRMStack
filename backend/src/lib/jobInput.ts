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
  /** AES or ABL: Special jobs only (demo feedback, Dec 2026). */
  company?:             string
  /** New or Regular (existing) customer, who promoted the job, and free comments: every job type. */
  customerType?:       string
  promotedBy?:          string
  comments?:            string
  // Special and Pest Control only (scope document 5.4).
  inspectedBy?:         string
  quotationPreparedBy?: string
  /** Free text, Special jobs only. Who pays (demo feedback, Dec 2026). */
  paymentResponsibleBy?: string
  // Regular jobs: recorded only; both types follow every stage (AES answer to Q1).
  jobType?:            string
  /** Job No. (QAE number): free text typed by the team, never generated. */
  jobNo?:              string
}

export const MAX_JOB_NO = 100

/** A typed Job No.: trimmed, optional, up to 100 characters. */
export function cleanJobNo(v: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, value: null }
  if (typeof v !== 'string') return { ok: false, error: 'jobNo must be text' }
  const t = v.trim()
  if (t.length > MAX_JOB_NO) return { ok: false, error: `jobNo must be at most ${MAX_JOB_NO} characters` }
  return { ok: true, value: t || null }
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

  const companyRaw = typeof src.company === 'string' ? src.company.trim() : ''
  if (companyRaw && !(COMPANIES as readonly string[]).includes(companyRaw)) {
    return { ok: false, error: `company must be one of: ${COMPANIES.join(', ')}` }
  }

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
  const jobNo = cleanJobNo(src.jobNo)
  if (!jobNo.ok) return jobNo

  const companyId = typeof src.companyId === 'string' && src.companyId.trim() ? src.companyId.trim() : undefined
  return {
    ok: true,
    value: {
      ...(out as unknown as NewJobInput), jobType, ...(companyRaw ? { company: companyRaw } : {}), ...(companyId ? { companyId } : {}),
      ...keep('customerType', customerType), ...keep('promotedBy', promotedBy), ...keep('comments', comments),
      ...(jobNo.value ? { jobNo: jobNo.value } : {}),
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
  const payer = text('paymentResponsibleBy')
  if (payer && payer.length > MAX_LEN) return { ok: false, error: `paymentResponsibleBy must be at most ${MAX_LEN} characters` }
  const kept = (k: string) => !hidden.includes(k)
  const picked = Object.fromEntries(Object.entries(optional).filter(([k, v]) => v && kept(k)))
  return {
    ok: true,
    value: {
      ...common.value,
      ...picked,
      company: hidden.includes('company') ? 'AES' : (common.value.company ?? 'AES'),
      ...(payer && kept('paymentResponsibleBy') ? { paymentResponsibleBy: payer } : {}),
    },
  }
}
