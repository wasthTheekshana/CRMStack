import { apiFetch } from './apiClient'

export interface AuditRow {
  id:         string
  userId:     string | null
  userName:   string | null
  entityType: string
  entityId:   string | null
  action:     string
  field:      string | null
  oldValue:   string | null
  newValue:   string | null
  reason:     string | null
  createdAt:  string
}

export interface AuditListParams {
  entityType?: string
  entityId?:   string
  userId?:     string
  from?:       string
  to?:         string
  limit?:      number
  offset?:     number
}

export const listAudit = (params: AuditListParams = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v))
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<{ items: AuditRow[]; total: number }>(`/api/audit${suffix}`)
}
