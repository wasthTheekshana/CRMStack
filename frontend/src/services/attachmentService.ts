import { API_BASE_URL, apiFetch } from '@/config/api'

export type AttachmentCategory = 'bdc' | 'costing' | 'client_email' | 'other'

export const ATTACHMENT_CATEGORY_LABELS: Record<AttachmentCategory, string> = {
  bdc:          'BDC',
  costing:      'Costing sheet',
  client_email: 'Client email',
  other:        'Other',
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

export interface Attachment {
  id:             string
  leadId:         string
  category:       AttachmentCategory
  filename:       string
  size:           number
  uploadedByName: string | null
  createdAt:      string
}

export const listAttachments = (leadId: string) =>
  apiFetch<Attachment[]>(`/api/leads/${leadId}/attachments`)

export const deleteAttachment = (id: string) =>
  apiFetch<{ success: boolean }>(`/api/attachments/${id}`, { method: 'DELETE' })

export const attachmentDownloadUrl = (id: string) =>
  `${API_BASE_URL}/api/attachments/${id}/download`

/**
 * Multipart upload. apiFetch forces a JSON Content-Type header, which would
 * break the multipart boundary, so this uses fetch directly.
 */
export async function uploadAttachment(
  leadId: string,
  file: File,
  category: AttachmentCategory,
): Promise<Attachment> {
  const form = new FormData()
  form.append('category', category)
  form.append('file', file)
  const res = await fetch(`${API_BASE_URL}/api/leads/${leadId}/attachments`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `Upload failed (${res.status})`)
  }
  return res.json()
}
