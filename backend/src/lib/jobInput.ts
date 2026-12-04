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
}

const REQUIRED = [
  'companyName', 'contactName', 'contactEmail', 'contactPhone',
  'division', 'omId', 'inquirySourceId', 'solution',
] as const

const MAX_LEN = 500

export function validateNewJob(
  body: unknown,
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

  const companyId = typeof src.companyId === 'string' && src.companyId.trim() ? src.companyId.trim() : undefined
  return { ok: true, value: { ...(out as unknown as NewJobInput), ...(companyId ? { companyId } : {}) } }
}
