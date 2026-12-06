import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PricePanel } from '@/components/jobs/PricePanel'
import {
  fetchJob, runJobAction, JOB_ACTION_LABELS,
  type JobAction, type JobDetail,
} from '@/services/jobService'

interface Props {
  leadId:     string
  /** Called after an action succeeds so the board can refresh the card's stage. */
  onChanged?: () => void
}

type InputKind = 'reason' | 'qaNo' | 'date' | 'siteCode' | 'agreementDate' | 'yesno'
const INPUT_FOR: Partial<Record<JobAction, { kind: InputKind; label: string }>> = {
  reject:           { kind: 'reason', label: 'Reason for rejecting (required)' },
  request_revision: { kind: 'reason', label: 'What needs revising? (required)' },
  lose:             { kind: 'reason', label: 'Reason the job was lost (required)' },
  complete_costing: { kind: 'qaNo',   label: 'QA / QAE reference number (required)' },
  send_quotation:   { kind: 'date',   label: 'Quotation sent date (required)' },
  enter_site_code:  { kind: 'siteCode', label: 'Oracle site code (required)' },
  sign_agreement:   { kind: 'agreementDate', label: 'Agreement signed date (required)' },
  record_invoice:   { kind: 'yesno',  label: 'Was the first-month invoice raised?' },
}

export function JobWorkflowPanel({ leadId, onChanged }: Props) {
  const [job, setJob]         = useState<JobDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<JobAction | null>(null)
  const [value, setValue]     = useState('')
  const [busy, setBusy]       = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setJob(await fetchJob(leadId))
    } catch {
      setJob(null)
    } finally {
      setLoading(false)
    }
  }, [leadId])

  useEffect(() => { setLoading(true); load() }, [load])

  const perform = async (action: JobAction, extra?: { reason?: string; qaNo?: string; quotationSentAt?: string; siteCode?: string; agreementSignedAt?: string; invoiced?: boolean }) => {
    setBusy(true)
    setError(null)
    try {
      await runJobAction(leadId, { action, ...extra })
      toast.success(`${JOB_ACTION_LABELS[action]} done`)
      setPending(null)
      setValue('')
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  const choose = (action: JobAction) => {
    setError(null)
    if (INPUT_FOR[action]) { setPending(action); setValue(''); return }
    void perform(action)
  }

  const confirmPending = () => {
    if (!pending) return
    const spec = INPUT_FOR[pending]!
    if (!value.trim()) { setError(`${spec.label.replace(' (required)', '')} is required`); return }
    void perform(pending, spec.kind === 'reason' ? { reason: value }
      : spec.kind === 'qaNo' ? { qaNo: value }
      : spec.kind === 'siteCode' ? { siteCode: value }
      : spec.kind === 'agreementDate' ? { agreementSignedAt: value }
      : { quotationSentAt: value })
  }

  if (loading) {
    return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
  }
  if (!job) return <p className="text-sm text-muted-foreground py-4">This lead is not a job.</p>

  const buttons = job.allowedActions.filter((a) => a !== 'add_price')
  const spec = pending ? INPUT_FOR[pending] : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Job #{job.serialNo}</span>
        <Badge variant="secondary">{job.division}</Badge>
        <Badge>{job.stage}</Badge>
        <Badge variant="outline">{job.status}</Badge>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {job.qaNo && (<><dt className="text-muted-foreground">QA / QAE no.</dt><dd>{job.qaNo}</dd></>)}
        {job.quotationSentAt && (<><dt className="text-muted-foreground">Quotation sent</dt><dd>{String(job.quotationSentAt).slice(0, 10)}</dd></>)}
        {job.siteCode && (<><dt className="text-muted-foreground">Site code</dt><dd>{job.siteCode}</dd></>)}
        {job.approvedAt && (<><dt className="text-muted-foreground">Rate approved</dt><dd>{String(job.approvedAt).slice(0, 10)}</dd></>)}
        {job.agreementSignedAt && (<><dt className="text-muted-foreground">Agreement signed</dt><dd>{job.agreementSignedAt}</dd></>)}
        {job.agreementExpiresAt && (<><dt className="text-muted-foreground">Agreement expires</dt><dd>{job.agreementExpiresAt}</dd></>)}
        {job.firstMonthInvoiced !== null && (<><dt className="text-muted-foreground">First-month invoice</dt><dd>{job.firstMonthInvoiced ? 'Raised' : 'Not raised'}</dd></>)}
        {job.rejectReason && (<><dt className="text-muted-foreground">Rejected because</dt><dd>{job.rejectReason}</dd></>)}
        {job.lossReason && (<><dt className="text-muted-foreground">Lost because</dt><dd>{job.lossReason}</dd></>)}
      </dl>

      {buttons.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {buttons.map((a) => (
              <Button
                key={a} size="sm" disabled={busy}
                variant={a === 'reject' || a === 'lose' || a === 'request_revision' ? 'outline' : 'default'}
                onClick={() => choose(a)}
              >
                {JOB_ACTION_LABELS[a]}
              </Button>
            ))}
          </div>
          {buttons.includes('submit_bdc') && (
            <p className="text-xs text-muted-foreground">Upload the BDC in the Attachments tab before submitting.</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing for you to do on this job right now.</p>
      )}

      {pending && spec && (
        <div className="rounded-md border p-3 space-y-2">
          <Label htmlFor="job-action-input">{spec.label}</Label>
          {spec.kind === 'yesno' ? null : spec.kind === 'reason' ? (
            <Textarea id="job-action-input" value={value} maxLength={1000} onChange={(e) => setValue(e.target.value)} />
          ) : (
            <Input
              id="job-action-input" value={value} maxLength={100}
              type={spec.kind === 'date' || spec.kind === 'agreementDate' ? 'date' : 'text'}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            {spec.kind === 'yesno' ? (
              <>
                <Button size="sm" disabled={busy} onClick={() => void perform(pending, { invoiced: true })}>Yes, raised</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void perform(pending, { invoiced: false })}>No, not yet</Button>
              </>
            ) : (
              <Button size="sm" disabled={busy} onClick={confirmPending}>{busy ? 'Saving…' : 'Confirm'}</Button>
            )}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { setPending(null); setError(null) }}>Cancel</Button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <PricePanel
        leadId={leadId}
        visible={job.priceVisible}
        canAdd={job.allowedActions.includes('add_price')}
        onChanged={async () => { await load(); onChanged?.() }}
      />
    </div>
  )
}
