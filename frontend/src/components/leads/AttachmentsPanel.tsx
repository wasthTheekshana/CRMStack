import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Loader2, Paperclip, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ATTACHMENT_CATEGORY_LABELS, MAX_ATTACHMENT_BYTES,
  attachmentDownloadUrl, deleteAttachment, listAttachments, uploadAttachment,
  type Attachment, type AttachmentCategory,
} from '@/services/attachmentService'
import { formatDateTime } from '@/utils/formatters'

const CATEGORIES = Object.keys(ATTACHMENT_CATEGORY_LABELS) as AttachmentCategory[]

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function AttachmentsPanel({ leadId }: { leadId: string }) {
  const [items, setItems] = useState<Attachment[]>([])
  const [category, setCategory] = useState<AttachmentCategory>('bdc')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await listAttachments(leadId))
      setError(null)
    } catch (err) {
      setError((err as Error).message || 'Failed to load attachments')
    } finally {
      setLoading(false)
    }
  }, [leadId])

  useEffect(() => { void load() }, [load])

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError('File exceeds 5 MB')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await uploadAttachment(leadId, file, category)
      toast.success('File uploaded')
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const onDelete = async (a: Attachment) => {
    if (!window.confirm(`Delete ${a.filename}?`)) return
    try {
      await deleteAttachment(a.id)
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={category} onValueChange={(v) => setCategory(v as AttachmentCategory)}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>{ATTACHMENT_CATEGORY_LABELS[c]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input ref={fileInput} type="file" className="hidden" onChange={onPick} />
        <Button type="button" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
          <span className="ml-2">Upload file</span>
        </Button>
        <span className="text-xs text-muted-foreground">Max 5 MB per file</span>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No attachments yet.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{a.filename}</span>
                  <Badge variant="outline" className="text-xs">{ATTACHMENT_CATEGORY_LABELS[a.category] ?? a.category}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {formatSize(a.size)} · {a.uploadedByName ?? 'Unknown'} · {formatDateTime(a.createdAt)}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button asChild type="button" variant="outline" size="sm">
                  <a href={attachmentDownloadUrl(a.id)} download>
                    <Download className="h-4 w-4" />
                  </a>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => onDelete(a)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
