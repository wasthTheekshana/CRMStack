/**
 * Customisable job intake forms. Pure.
 * Per track the admin can hide the optional built-in fields and add extra fields
 * (text, number, date, dropdown). Required built-ins can never be hidden.
 */
export type FormTrack = 'regular' | 'special' | 'petty'
export type ExtraType = 'text' | 'number' | 'date' | 'select'

export interface FormField {
  id: string
  label: string
  type: ExtraType
  required: boolean
  options?: string[]
}
export interface TrackForm { hidden: string[]; extra: FormField[] }
export type JobForms = Record<FormTrack, TrackForm>

const SPECIAL_OPTIONAL = ['company', 'customerType', 'inspectedBy', 'quotationPreparedBy', 'promotedBy', 'paymentResponsibleBy', 'comments']
const PEST_OPTIONAL = SPECIAL_OPTIONAL.filter((k) => k !== 'company' && k !== 'paymentResponsibleBy')
/** Built-in fields that may be hidden. Everything else on the form is required for the workflow. */
export const HIDEABLE: Record<FormTrack, string[]> = {
  regular: ['jobType', 'customerType', 'promotedBy', 'comments'],
  special: SPECIAL_OPTIONAL,
  petty: PEST_OPTIONAL,
}

export const DEFAULT_JOB_FORMS: JobForms = {
  regular: { hidden: [], extra: [] },
  special: { hidden: [], extra: [] },
  petty:   { hidden: [], extra: [] },
}

const MAX_EXTRA = 15
const MAX_LABEL = 80
const MAX_OPTIONS = 20
const MAX_TEXT = 500
const TYPES: ExtraType[] = ['text', 'number', 'date', 'select']
const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export function validateJobForms(body: unknown): Result<JobForms> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'jobForms must be an object' }
  const src = body as Record<string, unknown>
  const out: JobForms = { regular: { ...DEFAULT_JOB_FORMS.regular }, special: { ...DEFAULT_JOB_FORMS.special }, petty: { ...DEFAULT_JOB_FORMS.petty } }

  for (const [track, raw] of Object.entries(src)) {
    if (!(track in HIDEABLE)) return { ok: false, error: `Unknown job track: ${track}` }
    const t = track as FormTrack
    if (typeof raw !== 'object' || raw === null) return { ok: false, error: `${track} form is invalid` }
    const form = raw as Record<string, unknown>

    const hidden = Array.isArray(form.hidden) ? form.hidden : []
    for (const h of hidden) {
      if (typeof h !== 'string' || !HIDEABLE[t].includes(h)) return { ok: false, error: `"${String(h)}" cannot be hidden on the ${track} form` }
    }

    const extraRaw = Array.isArray(form.extra) ? form.extra : []
    if (extraRaw.length > MAX_EXTRA) return { ok: false, error: `A form can have at most ${MAX_EXTRA} extra fields` }
    const seen = new Set<string>()
    const extra: FormField[] = []
    for (const e of extraRaw) {
      const f = (e ?? {}) as Record<string, unknown>
      const id = typeof f.id === 'string' ? f.id : ''
      if (!/^[a-z0-9_]{1,40}$/.test(id)) return { ok: false, error: 'Field ids must be 1-40 lowercase letters, digits or underscores' }
      if (seen.has(id)) return { ok: false, error: `Duplicate field id: ${id}` }
      seen.add(id)
      const label = typeof f.label === 'string' ? f.label.trim() : ''
      if (!label || label.length > MAX_LABEL) return { ok: false, error: `Field "${id}" needs a label of up to ${MAX_LABEL} characters` }
      if (!TYPES.includes(f.type as ExtraType)) return { ok: false, error: `Field "${label}" has an invalid type` }
      const field: FormField = { id, label, type: f.type as ExtraType, required: f.required === true }
      if (field.type === 'select') {
        const opts = Array.isArray(f.options) ? f.options.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean) : []
        if (opts.length < 1 || opts.length > MAX_OPTIONS || opts.some((o) => o.length > MAX_LABEL)) {
          return { ok: false, error: `Dropdown "${label}" needs 1-${MAX_OPTIONS} options` }
        }
        field.options = [...new Set(opts)]
      }
      extra.push(field)
    }
    out[t] = { hidden: [...new Set(hidden as string[])], extra }
  }
  return { ok: true, value: out }
}

/** Check submitted values for a track's extra fields. Stored under `jf_<id>` in the lead's custom fields. */
export function validateExtraValues(defs: FormField[], body: unknown): Result<Record<string, string | number>> {
  const src = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const out: Record<string, string | number> = {}
  for (const d of defs) {
    const raw = src[d.id]
    const blank = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')
    if (blank) {
      if (d.required) return { ok: false, error: `${d.label} is required` }
      continue
    }
    if (d.type === 'number') {
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isFinite(n)) return { ok: false, error: `${d.label} must be a number` }
      out[`jf_${d.id}`] = n
    } else {
      const s = String(raw).trim()
      if (s.length > MAX_TEXT) return { ok: false, error: `${d.label} must be at most ${MAX_TEXT} characters` }
      if (d.type === 'date' && !isIsoDate(s)) return { ok: false, error: `${d.label} must be a valid date (YYYY-MM-DD)` }
      if (d.type === 'select' && !(d.options ?? []).includes(s)) return { ok: false, error: `${d.label} must be one of the listed options` }
      out[`jf_${d.id}`] = s
    }
  }
  return { ok: true, value: out }
}
