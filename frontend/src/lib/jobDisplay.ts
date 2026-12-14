/** Display rules for jobs. Pure: no imports, so each rule can be checked on its own. */

type ContactLike = { name?: string; phone?: string; isPrimary?: boolean }

/** A job keeps its contacts in a list; older leads have the single contact fields. */
export function primaryContact(lead: {
  contacts?: ContactLike[]; contactName?: string; contactNumber?: string
}): { name: string; phone: string } {
  const c = lead.contacts?.find((x) => x.isPrimary) ?? lead.contacts?.[0]
  return { name: c?.name || lead.contactName || '', phone: c?.phone || lead.contactNumber || '' }
}

/** A value's share of a total with one decimal; 0.0 when there is no total yet. */
export function sharePercent(value: number, total: number): string {
  return (total > 0 ? (value / total) * 100 : 0).toFixed(1)
}

/** Seeded on every tenant for document scanning work; they mean nothing on a job. */
const SCANNING_FIELDS = new Set(['std_image_count', 'std_box_count', 'std_ho_update'])

export function fieldsForJob<T extends { id: string }>(fields: T[]): T[] {
  return fields.filter((f) => !SCANNING_FIELDS.has(f.id))
}

/** Notification and email links are `/?lead=<id>`; the Jobs page is what opens a job. */
export function jobLinkTarget(search: string): string | null {
  const id = new URLSearchParams(search).get('lead')
  return id ? `/leads?lead=${encodeURIComponent(id)}` : null
}

/**
 * A save answers with the lead's own columns only: the job fields come back empty, and a job's rate
 * (which lives in its price history) comes back as 0. Keep what the list already has for those.
 */
export function mergeSavedLead<T extends { estimatedRevenue?: number; jobStage?: unknown }>(current: T, saved: Partial<T>): T {
  if (!current.jobStage) return { ...current, ...saved }
  const own = Object.fromEntries(
    Object.entries(saved).filter(([key]) => !key.startsWith('job') && key !== 'estimatedRevenue'),
  ) as Partial<T>
  return { ...current, ...own }
}
