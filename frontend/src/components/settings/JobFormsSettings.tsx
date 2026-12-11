import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTenantStore } from '@/store/tenantStore'
import { getAllUsers } from '@/services/userService'
import type { User } from '@/models'
import type { FormFieldDef, JobFormsConfig, TrackFormConfig } from '@/services/jobService'

type Track = 'regular' | 'special' | 'petty'
const TRACKS: { id: Track; label: string }[] = [
  { id: 'regular', label: 'Regular job' }, { id: 'special', label: 'Special job' }, { id: 'petty', label: 'Pest Control job' },
]
const SPECIAL_OPTIONAL = [
  ['company', 'Company (AES / ABL)'], ['customerType', 'Customer (New / Regular)'], ['promotedBy', 'Job promoted by'],
  ['inspectedBy', 'Job inspected by'], ['quotationPreparedBy', 'Quotation prepared by'], ['paymentResponsibleBy', 'Payment responsible by'],
  ['comments', 'Comments'],
] as const
const PEST_OPTIONAL = SPECIAL_OPTIONAL.filter(([k]) => k !== 'company' && k !== 'paymentResponsibleBy')
/** Built-in fields the admin may switch off. Everything else is needed by the workflow. */
const HIDEABLE: Record<Track, readonly (readonly [string, string])[]> = {
  regular: [
    ['jobType', 'Type of job (New / Ongoing site)'],
    ['customerType', 'Customer (New / Regular)'], ['promotedBy', 'Job promoted by'], ['comments', 'Comments'],
  ],
  special: SPECIAL_OPTIONAL,
  petty: PEST_OPTIONAL,
}
const EMPTY: JobFormsConfig = {
  regular: { hidden: [], extra: [] }, special: { hidden: [], extra: [] }, petty: { hidden: [], extra: [] },
}
const FIELD_TYPES: { id: FormFieldDef['type']; label: string }[] = [
  { id: 'text', label: 'Text' }, { id: 'number', label: 'Number' }, { id: 'date', label: 'Date' }, { id: 'select', label: 'Dropdown' },
]
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30)

/** Rate editor (who may price Regular jobs) and per-track job form customisation. */
export function JobFormsSettings() {
  const { config, saveConfig } = useTenantStore()
  const [forms, setForms] = useState<JobFormsConfig>(EMPTY)
  const [track, setTrack] = useState<Track>('regular')
  const [users, setUsers] = useState<User[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (config?.jobForms) setForms({ ...EMPTY, ...config.jobForms }) }, [config])
  useEffect(() => { getAllUsers().then(setUsers).catch(() => setUsers([])) }, [])

  const editors = users.filter((u) => u.isActive && ['controller', 'sales', 'admin'].includes(u.role))
  const editorId = config?.jobSettings?.rateEditorId ?? ''
  const idOf = (u: User) => u.id ?? u.uid

  const setEditor = async (value: string) => {
    try {
      await saveConfig({ jobSettings: { rateEditorId: value === 'none' ? null : value } })
      toast.success(value === 'none' ? 'Anyone permitted can enter rates' : 'Rate editor saved')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save') }
  }

  const form = forms[track]
  const patch = (next: Partial<TrackFormConfig>) => setForms((f) => ({ ...f, [track]: { ...f[track], ...next } }))
  const setField = (i: number, next: Partial<FormFieldDef>) =>
    patch({ extra: form.extra.map((f, k) => (k === i ? { ...f, ...next } : f)) })
  const addField = () => {
    let n = form.extra.length + 1
    while (form.extra.some((f) => f.id === `field_${n}`)) n++
    patch({ extra: [...form.extra, { id: `field_${n}`, label: '', type: 'text', required: false }] })
  }
  const toggleHidden = (key: string, show: boolean) =>
    patch({ hidden: show ? form.hidden.filter((h) => h !== key) : [...new Set([...form.hidden, key])] })

  const save = async () => {
    setError(null)
    // New fields get an id from their label so a later rename keeps the stored values attached.
    const used = new Set<string>()
    const extra = form.extra.map((f) => {
      const keep = !/^field_\d+$/.test(f.id)
      let id = keep ? f.id : slug(f.label) || f.id
      while (used.has(id)) id = `${id}_2`
      used.add(id)
      return { ...f, id, label: f.label.trim() }
    })
    if (extra.some((f) => !f.label)) { setError('Every field needs a label'); return }
    if (extra.some((f) => f.type === 'select' && !(f.options ?? []).filter(Boolean).length)) { setError('A dropdown needs at least one option'); return }
    setSaving(true)
    try {
      await saveConfig({ jobForms: { ...forms, [track]: { hidden: form.hidden, extra } } })
      toast.success('Job form saved')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally { setSaving(false) }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="font-semibold">Rate editor</h3>
          <p className="text-sm text-muted-foreground">
            Choose the one person who enters and changes rates on Regular jobs. Admin can always do it. The Operation Manager's costing of Special and Pest Control jobs is not affected.
          </p>
        </div>
        <Select value={editorId || 'none'} onValueChange={(v) => void setEditor(v)}>
          <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Anyone permitted (Controller, Sales)</SelectItem>
            {editors.map((u) => <SelectItem key={idOf(u)} value={idOf(u)}>{u.displayName} ({u.role})</SelectItem>)}
          </SelectContent>
        </Select>
      </section>

      <section className="space-y-4 border-t pt-6">
        <div>
          <h3 className="font-semibold">Job forms</h3>
          <p className="text-sm text-muted-foreground">
            Switch optional fields off or add your own fields. The core fields (company, contact, division, Operation Manager, source, scope) always stay.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {TRACKS.map((t) => (
            <Button key={t.id} size="sm" variant={track === t.id ? 'default' : 'outline'} onClick={() => { setTrack(t.id); setError(null) }}>{t.label}</Button>
          ))}
        </div>

        <div className="space-y-2">
          <Label>Built-in optional fields</Label>
          {HIDEABLE[track].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!form.hidden.includes(key)} onChange={(e) => toggleHidden(key, e.target.checked)} />
              {label}
            </label>
          ))}
        </div>

        <div className="space-y-3">
          <Label>Your own fields</Label>
          {form.extra.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
          {form.extra.map((f, i) => (
            <div key={f.id} className="space-y-2 rounded-md border p-3">
              <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto_auto]">
                <Input placeholder="Field name" value={f.label} maxLength={80} onChange={(e) => setField(i, { label: e.target.value })} />
                <Select value={f.type} onValueChange={(v) => setField(i, { type: v as FormFieldDef['type'] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{FIELD_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Required
                </label>
                <Button variant="ghost" size="icon" aria-label="Remove field" onClick={() => patch({ extra: form.extra.filter((_, k) => k !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              {f.type === 'select' && (
                <Input placeholder="Options, separated by commas" value={(f.options ?? []).join(', ')}
                  onChange={(e) => setField(i, { options: e.target.value.split(',').map((o) => o.trim()) })} />
              )}
            </div>
          ))}
          <Button variant="outline" size="sm" disabled={form.extra.length >= 15} onClick={addField}><Plus className="mr-2 h-4 w-4" />Add field</Button>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : `Save ${TRACKS.find((t) => t.id === track)?.label.toLowerCase()} form`}</Button>
      </section>
    </div>
  )
}
