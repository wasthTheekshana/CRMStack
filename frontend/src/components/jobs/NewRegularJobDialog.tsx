import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { useTenantStore } from '@/store/tenantStore'
import {
  createRegularJob, createSpecialJob, listOperationManagers, DIVISIONS, COMPANIES, CUSTOMER_TYPES,
  type NewRegularJobInput, type OperationManager, type SpecialJobExtras,
} from '@/services/jobService'

interface Props {
  open:      boolean
  onClose:   () => void
  onCreated: (leadId: string, serialNo: number) => void
  /** Which track's intake form to show. Defaults to Regular. */
  track?:    'regular' | 'special' | 'petty'
}

const EMPTY: NewRegularJobInput = {
  companyName: '', contactName: '', contactEmail: '', contactPhone: '',
  division: '', omId: '', inquirySourceId: '', solution: '',
}

const FIELD_LABELS: Record<keyof NewRegularJobInput, string> = {
  companyName: 'Company name', contactName: 'Contact person', contactEmail: 'Contact email',
  contactPhone: 'Contact phone', division: 'Division', omId: 'Operation Manager',
  inquirySourceId: 'Inquiry source', solution: 'Service / scope',
}

export function NewRegularJobDialog({ open, onClose, onCreated, track = 'regular' }: Props) {
  const special = track !== 'regular'
  const trackLabel = track === 'petty' ? 'Pest Control' : track === 'special' ? 'Special' : 'Regular'
  const { config, loadConfig } = useTenantStore()
  const [form, setForm]       = useState<NewRegularJobInput>(EMPTY)
  const [extras, setExtras]   = useState<SpecialJobExtras>({ company: 'AES' })
  const [oms, setOms]         = useState<OperationManager[]>([])
  const [error, setError]     = useState<string | null>(null)
  const [saving, setSaving]   = useState(false)

  useEffect(() => { loadConfig() }, [loadConfig])
  useEffect(() => {
    if (!open) return
    setForm(EMPTY)
    setExtras({ company: 'AES' })
    setError(null)
    listOperationManagers().then(setOms).catch(() => setOms([]))
  }, [open])

  const sources = config?.lookupLists?.inquirySources ?? []
  const set = (key: keyof NewRegularJobInput, value: string) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async () => {
    const missing = (Object.keys(FIELD_LABELS) as (keyof NewRegularJobInput)[]).find((k) => !form[k].trim())
    if (missing) { setError(`${FIELD_LABELS[missing]} is required`); return }
    setSaving(true)
    setError(null)
    try {
      const { leadId, serialNo } = special
        ? await createSpecialJob({ ...form, ...extras }, track === 'petty' ? 'petty' : 'special')
        : await createRegularJob(form)
      toast.success(`${trackLabel} inquiry ${track === 'petty' ? 'P' : special ? 'S' : 'R'}-${serialNo} logged`)
      onCreated(leadId, serialNo)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log the inquiry')
    } finally {
      setSaving(false)
    }
  }

  const text = (key: keyof NewRegularJobInput, type = 'text') => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{FIELD_LABELS[key]}</Label>
      <Input
        id={`job-${key}`} type={type} value={form[key]} maxLength={500}
        onChange={(e) => set(key, e.target.value)}
      />
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New {trackLabel} Job</DialogTitle>
          <DialogDescription>Log an inquiry. A serial number is assigned on save.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {text('companyName')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {text('contactName')}
            {text('contactPhone', 'tel')}
          </div>
          {text('contactEmail', 'email')}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{FIELD_LABELS.division}</Label>
              <Select value={form.division} onValueChange={(v) => set('division', v)}>
                <SelectTrigger><SelectValue placeholder="Select division" /></SelectTrigger>
                <SelectContent>
                  {DIVISIONS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{FIELD_LABELS.inquirySourceId}</Label>
              <Select value={form.inquirySourceId} onValueChange={(v) => set('inquirySourceId', v)}>
                <SelectTrigger><SelectValue placeholder="Select source" /></SelectTrigger>
                <SelectContent>
                  {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{FIELD_LABELS.omId}</Label>
            <Select value={form.omId} onValueChange={(v) => set('omId', v)}>
              <SelectTrigger><SelectValue placeholder={oms.length ? 'Select Operation Manager' : 'No Operation Managers yet'} /></SelectTrigger>
              <SelectContent>
                {oms.map((o) => <SelectItem key={o.id} value={o.id}>{o.displayName}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {text('solution')}

          {special && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Optional details from the job sheet</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Company</Label>
                  <Select value={extras.company ?? 'AES'} onValueChange={(v) => setExtras((x) => ({ ...x, company: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{COMPANIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Customer</Label>
                  <Select value={extras.customerType ?? ''} onValueChange={(v) => setExtras((x) => ({ ...x, customerType: v }))}>
                    <SelectTrigger><SelectValue placeholder="New or regular" /></SelectTrigger>
                    <SelectContent>{CUSTOMER_TYPES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              {([['promotedBy', 'Job promoted by'], ['inspectedBy', 'Job inspected by'], ['quotationPreparedBy', 'Quotation prepared by']] as const).map(([k, label]) => (
                <div key={k} className="space-y-1.5">
                  <Label htmlFor={`job-${k}`}>{label}</Label>
                  <Input id={`job-${k}`} value={extras[k] ?? ''} maxLength={500}
                    onChange={(e) => setExtras((x) => ({ ...x, [k]: e.target.value }))} />
                </div>
              ))}
            </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving}>{saving ? 'Saving…' : 'Log inquiry'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
