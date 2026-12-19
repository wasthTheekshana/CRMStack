import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PricePanel } from '@/components/jobs/PricePanel'
import { OperationManagerField } from '@/components/jobs/OperationManagerField'
import { JobNumberField } from '@/components/jobs/JobNumberField'
import { hoursOverdue, overdueLabel } from '@/lib/stageDeadline'
import {
  fetchJob, runJobAction, setJobStage, jobRef, JOB_ACTION_LABELS,
  type ActionPayload, type JobAction, type JobDetail,
} from '@/services/jobService'

interface Props {
  leadId:     string
  /** Called after an action succeeds so the board can refresh the card's stage. */
  onChanged?: () => void
}

type InputKind = 'note' | 'reason' | 'date' | 'siteCode' | 'agreementDate' | 'yesno'
const INPUT_FOR: Partial<Record<JobAction, { kind: InputKind; label: string }>> = {
  reject:           { kind: 'reason', label: 'Reason for rejecting (required)' },
  skip_quotation:   { kind: 'reason', label: 'Why is the quotation not being sent? (required)' },
  request_revision: { kind: 'reason', label: 'What needs revising? (required)' },
  lose:             { kind: 'reason', label: 'Reason the job was lost (required)' },
  send_quotation:   { kind: 'date',   label: 'Quotation sent date (required)' },
  enter_site_code:  { kind: 'siteCode', label: 'Oracle site code (required)' },
  sign_agreement:   { kind: 'agreementDate', label: 'Agreement signed date (required)' },
  award:            { kind: 'note',  label: 'Confirmation source / remark (optional)' },
  approve:          { kind: 'note',  label: 'Remark (optional)' },
  record_invoice:   { kind: 'yesno',  label: 'Was the first-month invoice raised?' },
}

const inputFor = (action: JobAction) => INPUT_FOR[action]

const EMPTY_QUOTE = { sent: '', exec: '', month: '', due: '' }

export function JobWorkflowPanel({ leadId, onChanged }: Props) {
  const [job, setJob]         = useState<JobDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<JobAction | null>(null)
  const [value, setValue]     = useState('')
  const [quote, setQuote]     = useState(EMPTY_QUOTE)
  const [tax, setTax]         = useState<'' | 'Exclusive' | 'Inclusive'>('')
  const [remark, setRemark]   = useState('')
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

  const perform = async (action: JobAction, extra?: Omit<ActionPayload, 'action'>) => {
    setBusy(true)
    setError(null)
    try {
      await runJobAction(leadId, { action, ...(remark.trim() ? { remark: remark.trim() } : {}), ...extra })
      toast.success(`${JOB_ACTION_LABELS[action]} done`)
      setPending(null)
      setValue('')
      setRemark('')
      setTax('')
      setQuote(EMPTY_QUOTE)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  const moveTo = async (stage: string) => {
    if (!window.confirm(`Set this job to "${stage}"?`)) return
    setBusy(true)
    setError(null)
    try {
      await setJobStage(leadId, stage)
      toast.success(`Job set to ${stage}`)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set the stage')
    } finally {
      setBusy(false)
    }
  }

  const choose = (action: JobAction) => {
    setError(null)
    if (inputFor(action)) { setPending(action); setValue(''); setRemark(''); setTax(''); setQuote(EMPTY_QUOTE); return }
    void perform(action)
  }

  const isSpecialQuote = job?.track !== undefined && job.track !== 'regular' && pending === 'send_quotation'

  const confirmPending = () => {
    if (!pending) return
    if (pending === 'send_quotation' && !tax) { setError('Choose the tax status (Exclusive or Inclusive)'); return }
    if (isSpecialQuote) {
      if (!quote.sent) { setError('Quotation sent date is required'); return }
      if (!quote.due) { setError('Due / expiry date is required'); return }
      if (!quote.exec && !quote.month) { setError('Enter a scheduled execution date or a target month'); return }
      void perform(pending, {
        quotationSentAt: quote.sent, dueDate: quote.due, taxStatus: tax as 'Exclusive' | 'Inclusive',
        ...(quote.exec ? { executionDate: quote.exec } : {}),
        ...(quote.month ? { targetMonth: quote.month } : {}),
      })
      return
    }
    const spec = INPUT_FOR[pending]!
    if (spec.kind === 'note') { void perform(pending, value.trim() ? { remark: value.trim() } : undefined); return }
    if (!value.trim()) { setError(`${spec.label.replace(' (required)', '')} is required`); return }
    void perform(pending, spec.kind === 'reason' ? { reason: value }
      : spec.kind === 'siteCode' ? { siteCode: value }
      : spec.kind === 'agreementDate' ? { agreementSignedAt: value }
      : { quotationSentAt: value, ...(pending === 'send_quotation' && tax ? { taxStatus: tax } : {}) })
  }

  if (loading) {
    return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
  }
  if (!job) return <p className="text-sm text-muted-foreground py-4">This lead is not a job.</p>

  const late = hoursOverdue({ jobStage: job.stage, jobStageEnteredAt: job.stageEnteredAt })
  const buttons = job.allowedActions.filter((a) => a !== 'add_price')
  const spec = pending ? inputFor(pending) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Job {jobRef(job.track, job.serialNo)}</span>
        {job.track === 'special' && job.company && <Badge variant="outline">{job.company}</Badge>}
        <Badge variant="secondary">{job.division}</Badge>
        <Badge>{job.stage}</Badge>
        <Badge variant="outline">{job.status}</Badge>
      </div>

      {late !== null && (
        <p className="rounded-md border border-red-500 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
          {overdueLabel(late)}: this job has been in {job.stage} longer than 48 hours. Please move it on.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {job.inquirySourceName && (<><dt className="text-muted-foreground">Inquiry source</dt><dd>{job.inquirySourceName}</dd></>)}
        {job.omName && (<><dt className="text-muted-foreground">Operation Manager</dt><dd>
          <OperationManagerField leadId={leadId} omId={job.omId} omName={job.omName} onChanged={async () => { await load(); onChanged?.() }} />
        </dd></>)}
        {job.referenceNo && (<><dt className="text-muted-foreground">Reference no.</dt><dd>{job.referenceNo}</dd></>)}
        <dt className="text-muted-foreground">Job no.</dt>
        <dd><JobNumberField leadId={leadId} jobNo={job.qaNo} onChanged={async () => { await load(); onChanged?.() }} /></dd>
        {job.quotationSentAt && (<><dt className="text-muted-foreground">Quotation sent</dt><dd>{String(job.quotationSentAt).slice(0, 10)}</dd></>)}
        {job.siteCode && (<><dt className="text-muted-foreground">Site code</dt><dd>{job.siteCode}</dd></>)}
        {job.approvedAt && (<><dt className="text-muted-foreground">Rate approved</dt><dd>{String(job.approvedAt).slice(0, 10)}</dd></>)}
        {job.agreementSignedAt && (<><dt className="text-muted-foreground">Agreement signed</dt><dd>{job.agreementSignedAt}</dd></>)}
        {job.agreementExpiresAt && (<><dt className="text-muted-foreground">Agreement expires</dt><dd>{job.agreementExpiresAt}</dd></>)}
        {job.firstMonthInvoiced !== null && (<><dt className="text-muted-foreground">First-month invoice</dt><dd>{job.firstMonthInvoiced ? 'Raised' : 'Not raised'}</dd></>)}
        {job.executionDate && (<><dt className="text-muted-foreground">Scheduled execution</dt><dd>{job.executionDate}</dd></>)}
        {!job.executionDate && job.targetMonth && (<><dt className="text-muted-foreground">Target month</dt><dd>{job.targetMonth}</dd></>)}
        {job.dueDate && (<><dt className="text-muted-foreground">Due / expiry</dt><dd>{job.dueDate}</dd></>)}
        {job.completedAt && (<><dt className="text-muted-foreground">Completed</dt><dd>{String(job.completedAt).slice(0, 10)}</dd></>)}
        {job.customerType && (<><dt className="text-muted-foreground">Customer</dt><dd>{job.customerType}</dd></>)}
        {job.promotedBy && (<><dt className="text-muted-foreground">Promoted by</dt><dd>{job.promotedBy}</dd></>)}
        {job.inspectedBy && (<><dt className="text-muted-foreground">Inspected by</dt><dd>{job.inspectedBy}</dd></>)}
        {job.jobType && (<><dt className="text-muted-foreground">Type of job</dt><dd>{job.jobType}</dd></>)}
        {job.paymentResponsibleBy && (<><dt className="text-muted-foreground">Payment responsible by</dt><dd>{job.paymentResponsibleBy}</dd></>)}
        {job.quotationTaxStatus && (<><dt className="text-muted-foreground">Quotation tax</dt><dd>{job.quotationTaxStatus}</dd></>)}
        {(job.formFields ?? []).filter((f) => f.value !== null && f.value !== '').map((f) => (
          <span key={f.id} className="contents"><dt className="text-muted-foreground">{f.label}</dt><dd>{String(f.value)}</dd></span>
        ))}
        {job.quotationPreparedBy && (<><dt className="text-muted-foreground">Quotation prepared by</dt><dd>{job.quotationPreparedBy}</dd></>)}
        {job.comments && (<><dt className="text-muted-foreground">Comments</dt><dd className="whitespace-pre-wrap break-words">{job.comments}</dd></>)}
        {job.rejectReason && (<><dt className="text-muted-foreground">Rejected because</dt><dd>{job.rejectReason}</dd></>)}
        {job.lossReason && (<><dt className="text-muted-foreground">Lost because</dt><dd>{job.lossReason}</dd></>)}
      </dl>

      {!!job.settableStages?.length && (
        <div className="space-y-1.5 rounded-md border p-3">
          <Label htmlFor="job-set-stage">{job.stage === 'On Hold' ? 'Where is this job now?' : 'Correct the stage'}</Label>
          <select id="job-set-stage" value="" disabled={busy} onChange={(e) => void moveTo(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm">
            <option value="">Set current stage…</option>
            {job.settableStages.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}

      {buttons.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {buttons.map((a) => (
              <Button
                key={a} size="sm" disabled={busy}
                variant={a === 'reject' || a === 'lose' || a === 'request_revision' || a === 'skip_quotation' ? 'outline' : 'default'}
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
      ) : job.settableStages?.length ? null : (
        <p className="text-sm text-muted-foreground">Nothing for you to do on this job right now.</p>
      )}

      {pending && spec && (
        <div className="rounded-md border p-3 space-y-2">
          {isSpecialQuote ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sq-sent">Quotation sent date (required)</Label>
                <Input id="sq-sent" type="date" value={quote.sent} onChange={(e) => setQuote({ ...quote, sent: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sq-due">Due / expiry date (required)</Label>
                <Input id="sq-due" type="date" value={quote.due} onChange={(e) => setQuote({ ...quote, due: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sq-exec">Scheduled execution date</Label>
                <Input id="sq-exec" type="date" value={quote.exec} onChange={(e) => setQuote({ ...quote, exec: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sq-month">…or target month</Label>
                <Input id="sq-month" type="month" value={quote.month} onChange={(e) => setQuote({ ...quote, month: e.target.value })} />
              </div>
            </div>
          ) : (
            <Label htmlFor="job-action-input">{spec.label}</Label>
          )}
          {isSpecialQuote ? null : spec.kind === 'yesno' ? null : spec.kind === 'reason' ? (
            <Textarea id="job-action-input" value={value} maxLength={1000} onChange={(e) => setValue(e.target.value)} />
          ) : (
            <Input
              id="job-action-input" value={value} maxLength={100}
              type={spec.kind === 'date' || spec.kind === 'agreementDate' ? 'date' : 'text'}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          {pending === 'send_quotation' && (
            <div className="space-y-1.5">
              <Label htmlFor="job-tax">Tax status (required)</Label>
              <select id="job-tax" value={tax} onChange={(e) => setTax(e.target.value as '' | 'Exclusive' | 'Inclusive')}
                className="h-9 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Select…</option>
                <option value="Exclusive">Exclusive of tax</option>
                <option value="Inclusive">Inclusive of tax</option>
              </select>
            </div>
          )}
          {spec.kind !== 'reason' && spec.kind !== 'note' && (
            <div className="space-y-1.5">
              <Label htmlFor="job-remark">Remark (optional)</Label>
              <Input id="job-remark" value={remark} maxLength={1000} onChange={(e) => setRemark(e.target.value)} />
            </div>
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
