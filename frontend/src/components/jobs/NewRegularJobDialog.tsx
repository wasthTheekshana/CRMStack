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
  createRegularJob, createSpecialJob, listOperationManagers, DIVISIONS, COMPANIES, CUSTOMER_TYPES, JOB_TYPES,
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
  const [customVals, setCustomVals] = useState<Record<string, string>>({})
  const [jobType, setJobType] = useState<string>('New Site')
  const [oms, setOms]         = useState<OperationManager[]>([])
  const [error, setError]     = useState<string | null>(null)
  const [saving, setSaving]   = useState(false)

  useEffect(() => { loadConfig() }, [loadConfig])
  useEffect(() => {
    if (!open) return
    setForm(EMPTY)
    setExtras({ company: 'AES' })
    setCustomVals({})
    setJobType('New Site')
    setError(null)
    listOperationManagers().then(setOms).catch(() => setOms([]))
  }, [open])

  const sources = (special ? config?.lookupLists?.inquirySources : config?.lookupLists?.regularInquirySources) ?? []
  // The admin can hide optional built-in fields and add their own for each job type (Workspace Settings, Jobs tab).
  const formCfg = config?.jobForms?.[track]
  const hidden = formCfg?.hidden ?? []
  const shown = (k: string) => !hidden.includes(k)
  const customDefs = formCfg?.extra ?? []
  const set = (key: keyof NewRegularJobInput, value: string) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async () => {
    const missing = (Object.keys(FIELD_LABELS) as (keyof NewRegularJobInput)[]).find((k) => !form[k].trim())
    if (missing) { setError(`${FIELD_LABELS[missing]} is required`); return }
    const lacking = customDefs.find((d) => d.required && !(customVals[d.id] ?? '').trim())
    if (lacking) { setError(`${lacking.label} is required`); return }
    setSaving(true)
    setError(null)
    try {
      const extra: Record<string, string | number> = {}
      for (const d of customDefs) {
        const v = (customVals[d.id] ?? '').trim()
        if (v) extra[d.id] = d.type === 'number' ? Number(v) : v
      }
      const { leadId, serialNo, referenceNo, jobNo } = special
        ? await createSpecialJob({ ...form, ...extras, extra }, track === 'petty' ? 'petty' : 'special')
        : await createRegularJob({
            ...form, ...(shown('jobType') ? { jobType } : {}),
            customerType: extras.customerType, promotedBy: extras.promotedBy, comments: extras.comments,
            jobNo: extras.jobNo, extra,
          })
      toast.success(`${trackLabel} inquiry logged: ${referenceNo}${jobNo ? `, job no. ${jobNo}` : ''}`)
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

  const companySelect = track === 'special' && shown('company') && (
    <div className="space-y-1.5">
      <Label>Company</Label>
      <Select value={extras.company ?? 'AES'} onValueChange={(v) => setExtras((x) => ({ ...x, company: v }))}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>{COMPANIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  )

  return (
    <Dialog open={open}onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New {trackLabel} Job</DialogTitle>
          <DialogDescription>Log an inquiry. The reference number is assigned on save; the job number is typed by you.</DialogDescription>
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

          <div className="space-y-1.5">
            <Label htmlFor="job-jobNo">Job no. (QAE number), optional</Label>
            <Input id="job-jobNo" value={extras.jobNo ?? ''} maxLength={100} placeholder="Type it here if you already have one"
              onChange={(e) => setExtras((x) => ({ ...x, jobNo: e.target.value }))} />
          </div>

          {!special && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {companySelect}
              {shown('jobType') && (
                <div className="space-y-1.5">
                  <Label>Type of job</Label>
                  <Select value={jobType} onValueChange={setJobType}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{JOB_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}

          {(shown('customerType') || shown('promotedBy') || shown('comments')) && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Optional details</p>
              {shown('customerType') && (
                <div className="space-y-1.5">
                  <Label>Customer</Label>
                  <Select value={extras.customerType ?? ''} onValueChange={(v) => setExtras((x) => ({ ...x, customerType: v }))}>
                    <SelectTrigger><SelectValue placeholder="New or existing customer" /></SelectTrigger>
                    <SelectContent>
                      {CUSTOMER_TYPES.map((c) => <SelectItem key={c} value={c}>{c === 'Regular' ? 'Regular (existing)' : c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {shown('promotedBy') && (
                <div className="space-y-1.5">
                  <Label htmlFor="job-promotedBy">Job promoted by</Label>
                  <Input id="job-promotedBy" value={extras.promotedBy ?? ''} maxLength={500}
                    onChange={(e) => setExtras((x) => ({ ...x, promotedBy: e.target.value }))} />
                </div>
              )}
              {shown('comments') && (
                <div className="space-y-1.5">
                  <Label htmlFor="job-comments">Comments</Label>
                  <textarea id="job-comments" rows={3} maxLength={2000} value={extras.comments ?? ''}
                    className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onChange={(e) => setExtras((x) => ({ ...x, comments: e.target.value }))} />
                </div>
              )}
            </div>
          )}

          {special && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Optional details from the job sheet</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {companySelect}
              </div>
              {([['inspectedBy', 'Job inspected by'], ['quotationPreparedBy', 'Quotation prepared by']] as const).filter(([k]) => shown(k)).map(([k, label]) => (
                <div key={k} className="space-y-1.5">
                  <Label htmlFor={`job-${k}`}>{label}</Label>
                  <Input id={`job-${k}`} value={extras[k] ?? ''} maxLength={500}
                    onChange={(e) => setExtras((x) => ({ ...x, [k]: e.target.value }))} />
                </div>
              ))}
              {track === 'special' && shown('paymentResponsibleBy') && (
                <div className="space-y-1.5">
                  <Label htmlFor="job-payer">Payment responsible by</Label>
                  <Input id="job-payer" value={extras.paymentResponsibleBy ?? ''} maxLength={500}
                    onChange={(e) => setExtras((x) => ({ ...x, paymentResponsibleBy: e.target.value }))} />
                </div>
              )}
            </div>
          )}

          {customDefs.length > 0 && (
            <div className="space-y-3 rounded-md border p-3">
              {customDefs.map((d) => (
                <div key={d.id} className="space-y-1.5">
                  <Label htmlFor={`job-x-${d.id}`}>{d.label}{d.required ? ' *' : ''}</Label>
                  {d.type === 'select' ? (
                    <Select value={customVals[d.id] ?? ''} onValueChange={(v) => setCustomVals((c) => ({ ...c, [d.id]: v }))}>
                      <SelectTrigger id={`job-x-${d.id}`}><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>{(d.options ?? []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : (
                    <Input id={`job-x-${d.id}`} type={d.type === 'number' ? 'number' : d.type === 'date' ? 'date' : 'text'} maxLength={500}
                      value={customVals[d.id] ?? ''} onChange={(e) => setCustomVals((c) => ({ ...c, [d.id]: e.target.value }))} />
                  )}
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
