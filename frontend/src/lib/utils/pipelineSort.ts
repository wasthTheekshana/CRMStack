import type { Lead } from '@/types'
import type { CustomFieldConfig } from '@/services/tenantService'
import { getLeadCreatedAt } from './leadAge'

/** What the pipeline can be sorted by. 'default' is the saved drag-and-drop order. */
export type SortKey = 'default' | 'submission' | 'awarded' | 'created'
export type SortDir = 'desc' | 'asc'

export interface PipelineSort {
  key: SortKey
  dir: SortDir
}

export const DEFAULT_SORT: PipelineSort = { key: 'default', dir: 'desc' }

export const SORT_KEY_LABELS: Record<Exclude<SortKey, 'default'>, string> = {
  submission: 'Date of submission',
  awarded: 'Date of awarded',
  created: 'Lead created date',
}

export const SORT_DIR_LABELS: Record<SortDir, string> = {
  desc: 'Newest first',
  asc: 'Oldest first',
}

export function sortLabel(sort: PipelineSort): string {
  return sort.key === 'default' ? 'Default order' : `${SORT_KEY_LABELS[sort.key]} · ${SORT_DIR_LABELS[sort.dir]}`
}

/** String form used by the dropdown's radio group, e.g. "submission:desc". */
export function sortToValue(sort: PipelineSort): string {
  return sort.key === 'default' ? 'default' : `${sort.key}:${sort.dir}`
}

export function sortFromValue(value: string): PipelineSort {
  const [key, dir] = value.split(':')
  if (key === 'submission' || key === 'awarded' || key === 'created') {
    return { key, dir: dir === 'asc' ? 'asc' : 'desc' }
  }
  return DEFAULT_SORT
}

export interface SortContext {
  cfConfigs: CustomFieldConfig[]
  submissionField?: CustomFieldConfig
  awardedField?: CustomFieldConfig
}

/** Milliseconds for a stored date (YYYY-MM-DD or a full timestamp), or null when empty / not a date. */
function toTime(raw: unknown): number | null {
  if (raw == null) return null
  const text = String(raw).trim()
  if (!text) return null
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  const time = dateOnly ? Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : Date.parse(text)
  return Number.isNaN(time) ? null : time
}

function getSortTime(lead: Lead, key: Exclude<SortKey, 'default'>, ctx: SortContext): number | null {
  if (key === 'created') return toTime(getLeadCreatedAt(lead, ctx.cfConfigs))
  const field = key === 'submission' ? ctx.submissionField : ctx.awardedField
  return field ? toTime(lead.customFields?.[field.id]) : null
}

/**
 * Returns the leads sorted by the chosen date. Leads without that date always go to the bottom,
 * and leads with equal dates keep the order they came in (the default order).
 */
export function sortLeads(leads: Lead[], sort: PipelineSort, ctx: SortContext): Lead[] {
  if (sort.key === 'default') return leads
  const key = sort.key
  const sign = sort.dir === 'asc' ? 1 : -1
  return leads
    .map((lead, index) => ({ lead, index, time: getSortTime(lead, key, ctx) }))
    .sort((a, b) => {
      if (a.time === null && b.time === null) return a.index - b.index
      if (a.time === null) return 1
      if (b.time === null) return -1
      return a.time === b.time ? a.index - b.index : (a.time - b.time) * sign
    })
    .map(entry => entry.lead)
}
