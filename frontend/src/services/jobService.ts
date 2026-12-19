import { apiFetch } from '@/config/api'

export type JobAction =
  | 'reject' | 'schedule_site_visit' | 'submit_bdc' | 'start_costing' | 'complete_costing'
  | 'approve' | 'request_revision' | 'send_quotation' | 'award' | 'lose' | 'add_price'
  | 'enter_site_code' | 'sign_agreement' | 'record_invoice' | 'complete_job' | 'submit_assessment' | 'skip_quotation'

const REF_PREFIX: Record<string, string> = { regular: 'R', special: 'S', petty: 'P' }
/** Human-readable job reference; each track has its own serial series. */
export const jobRef = (track: string, serialNo: number) => `${REF_PREFIX[track] ?? 'J'}-${serialNo}`

/** Labels for the action buttons. add_price has its own panel, so it is not a button here. */
export const JOB_ACTION_LABELS: Record<JobAction, string> = {
  reject:              'Reject inquiry',
  schedule_site_visit: 'Site visit scheduled',
  submit_bdc:          'Submit BDC',
  start_costing:       'Start costing',
  complete_costing:    'Complete costing',
  approve:             'Approve',
  request_revision:    'Request revision',
  send_quotation:      'Quotation sent',
  award:               'Mark awarded',
  lose:                'Mark lost',
  add_price:           'Add price',
  enter_site_code:     'Enter site code',
  sign_agreement:      'Record agreement signed',
  record_invoice:      'Record first-month invoice',
  complete_job:        'Mark job completed',
  submit_assessment:   'Submit assessment',
  skip_quotation:      'Not sending quotation',
}

export const DIVISIONS = ['Janitorial', 'Pest Control', 'Tea Service', 'Special Jobs'] as const

export interface NewRegularJobInput {
  companyName:     string
  contactName:     string
  contactEmail:    string
  contactPhone:    string
  division:        string
  omId:            string
  inquirySourceId: string
  solution:        string
}

export const COMPANIES = ['AES', 'ABL'] as const
export const CUSTOMER_TYPES = ['New', 'Regular'] as const

/** Optional Special-only fields (scope document 5.4). */
export const JOB_TYPES = ['New Site', 'Ongoing Site'] as const

/** An extra field the admin added to a job form. */
export interface FormFieldDef {
  id: string
  label: string
  type: 'text' | 'number' | 'date' | 'select'
  required: boolean
  options?: string[]
}
export interface TrackFormConfig { hidden: string[]; extra: FormFieldDef[] }
export type JobFormsConfig = Record<'regular' | 'special' | 'petty', TrackFormConfig>

export interface SpecialJobExtras {
  jobType?:             string
  paymentResponsibleBy?: string
  quotationTaxStatus?:  string | null
  /** Values for the admin-added fields, keyed by field id. */
  extra?:               Record<string, string | number>
  company?:             string
  customerType?:        string
  inspectedBy?:         string
  quotationPreparedBy?: string
  promotedBy?:          string
  comments?:            string
  /** Job No. (QAE number): typed by the team, never generated. */
  jobNo?:               string
}

export interface JobDetail extends SpecialJobExtras {
  omName?:             string | null
  inquirySourceName?:  string | null
  referenceNo?:    string | null
  leadId:          string
  track:           string
  serialNo:        number
  executionDate:   string | null
  targetMonth:     string | null
  dueDate:         string | null
  completedAt:     string | null
  stage:           string
  status:          string
  division:        string
  omId:            string
  qaNo:            string | null
  quotationSentAt: string | null
  rejectReason:    string | null
  lossReason:      string | null
  approvedAt:         string | null
  siteCode:           string | null
  agreementSignedAt:  string | null
  agreementExpiresAt: string | null
  firstMonthInvoiced: boolean | null
  allowedActions:  JobAction[]
  /** Stages this user may set directly (jobs loaded from the sheets start "On Hold"). */
  settableStages?: string[]
  /** When the job entered its current stage (ISO). */
  stageEnteredAt?: string | null
  priceVisible:    boolean
  formFields?:     { id: string; label: string; type: string; value: string | number | null }[]
}

export interface PriceVersion {
  id:              string
  versionNo:       number
  amount:          number
  reasonId:        string | null
  notes:           string | null
  clientRequestAt: string | null
  createdAt:       string
}

export interface OperationManager {
  id:          string
  displayName: string
}

export const createRegularJob = (input: NewRegularJobInput & SpecialJobExtras) =>
  apiFetch<{ leadId: string; serialNo: number; referenceNo: string; jobNo: string | null }>('/api/jobs/regular', {
    method: 'POST',
    body:   JSON.stringify(input),
  })

export const createSpecialJob = (input: NewRegularJobInput & SpecialJobExtras, track: 'special' | 'petty' = 'special') =>
  apiFetch<{ leadId: string; serialNo: number; ref: string; referenceNo: string; jobNo: string | null }>(`/api/jobs/${track}`, {
    method: 'POST',
    body:   JSON.stringify(input),
  })

/** Type, change or clear the Job No. (QAE number). */
export const setJobNumber = (leadId: string, jobNo: string) =>
  apiFetch<{ jobNo: string | null }>(`/api/jobs/${leadId}/job-no`, {
    method: 'POST',
    body:   JSON.stringify({ jobNo }),
  })

export const setJobStage = (leadId: string, stage: string) =>
  apiFetch<{ stage: string; status: string }>(`/api/jobs/${leadId}/stage`, {
    method: 'POST',
    body:   JSON.stringify({ stage }),
  })

/** Continue a yearly job-number series after the last number used in AES's own sheets. */
export const setJobNumberStart = (series: 'regular' | 'special', lastNo: number) =>
  apiFetch<{ lastNo: number; next: string }>('/api/jobs/number-start', {
    method: 'POST',
    body:   JSON.stringify({ series, lastNo }),
  })

export const changeOperationManager = (leadId: string, omId: string) =>
  apiFetch<{ omId: string; omName: string }>(`/api/jobs/${leadId}/operation-manager`, {
    method: 'POST',
    body:   JSON.stringify({ omId }),
  })

export const fetchJob = (leadId: string) =>
  apiFetch<JobDetail>(`/api/jobs/${leadId}`)

export const listOperationManagers = () =>
  apiFetch<OperationManager[]>('/api/jobs/operation-managers')

export interface ActionPayload {
  action:           JobAction
  reason?:          string
  qaNo?:            string
  quotationSentAt?: string
  siteCode?:          string
  agreementSignedAt?: string
  invoiced?:          boolean
  executionDate?:     string
  targetMonth?:       string
  dueDate?:           string
  /** Optional note stored with the stage change in the job history. */
  remark?:            string
  taxStatus?:         'Exclusive' | 'Inclusive'
}

export const runJobAction = (leadId: string, payload: ActionPayload) =>
  apiFetch<{ stage: string; status: string }>(`/api/jobs/${leadId}/actions`, {
    method: 'POST',
    body:   JSON.stringify(payload),
  })

export const listPrices = (leadId: string) =>
  apiFetch<PriceVersion[]>(`/api/jobs/${leadId}/prices`)

export interface NewPriceInput {
  amount:           number
  reasonId?:        string
  notes?:           string
  clientRequestAt?: string
}

export const addPrice = (leadId: string, input: NewPriceInput) =>
  apiFetch<PriceVersion>(`/api/jobs/${leadId}/prices`, {
    method: 'POST',
    body:   JSON.stringify(input),
  })

// ─── Overview, alerts and exports ────────────────────────────────────────────────

export interface StageSummary { stage: string; count: number; value: number | null }
export interface JobAlert {
  leadId: string; ref: string; company: string
  kind: 'quote_stalled' | 'agreement_expiry' | 'execution_due' | 'execution_overdue' | 'rate_delay'
  severity: 'red' | 'amber'; message: string
}
export interface JobOverview {
  total: number
  stages: StageSummary[]
  conversion: { quotationsSent: number; awarded: number; lost: number }
  alerts: JobAlert[]
  /** Choices for the filters: what exists among the jobs this user may see. */
  statuses: string[]
  operationManagers: { id: string; displayName: string }[]
}

export interface OverviewFilter {
  track?: string; division?: string; omId?: string; stage?: string; status?: string; from?: string; to?: string
}

export const fetchOverview = (filter: OverviewFilter = {}) => {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString()
  return apiFetch<JobOverview>(`/api/jobs/overview${qs ? `?${qs}` : ''}`)
}

export type ReportName = 'pending_agreements' | 'pending_site_codes' | 'pending_special' | 'funnel'

/** Which roles may export which report. The server enforces the same rules. */
export const REPORTS: { name: ReportName; label: string; roles: string[] }[] = [
  { name: 'funnel',             label: 'Funnel and conversion',   roles: ['admin', 'sales', 'approver', 'gm'] },
  { name: 'pending_agreements', label: 'Pending agreements',      roles: ['admin', 'legal', 'sales'] },
  { name: 'pending_site_codes', label: 'Pending site codes',      roles: ['admin', 'controller', 'sales'] },
  { name: 'pending_special',    label: 'Pending Special jobs',    roles: ['admin', 'sales', 'om', 'approver', 'gm'] },
]

/** Fetch a file with the session cookie and save it; a plain link cannot do this when the API is on another origin. */
async function saveFile(path: string, filename: string): Promise<void> {
  const { API_BASE_URL } = await import('@/config/api')
  const res = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include' })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Export failed (${res.status})`)
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Download a report as CSV or Excel. */
export const downloadReport = (name: ReportName, format: 'csv' | 'xlsx' = 'csv') =>
  saveFile(`/api/jobs/reports/${name}.${format}`, `${name}-${new Date().toISOString().slice(0, 10)}.${format}`)

// ─── Imported history (read-only) ──────────────────────────────────────────────

export interface HistoryRow {
  id: string; track: 'regular' | 'special'; year: number; sheet: string; date: string | null
  refNo: string | null; inqNo: string | null; jobNo: string | null; client: string
  finalRate: number | null; rate1: number | null; rate2: number | null
  source: string | null; promotedBy: string | null; jobType: string | null; company: string | null
  quotationStatus: string | null; opm: string | null; confirmation: string | null
  siteCode: string | null; comments: string | null
}

export const HISTORY_ROLES = ['admin', 'controller', 'approver', 'gm']

export interface HistoryFilter { track?: string; year?: string; q?: string }
const historyQuery = (f: HistoryFilter) => {
  const p = new URLSearchParams()
  if (f.track && f.track !== 'all') p.set('track', f.track)
  if (f.year && f.year !== 'all') p.set('year', f.year)
  if (f.q?.trim()) p.set('q', f.q.trim())
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const fetchHistory = (f: HistoryFilter) =>
  apiFetch<{ rows: HistoryRow[] }>(`/api/jobs/history${historyQuery(f)}`).then((r) => r.rows)

export const downloadHistory = (f: HistoryFilter) =>
  saveFile(`/api/jobs/history/export${historyQuery(f)}`, `job-history-${new Date().toISOString().slice(0, 10)}.xlsx`)

export const importHistory = (body: { track: 'regular' | 'special'; year: number; sheets: { name: string; rows: unknown[][] }[] }) =>
  apiFetch<{ imported: number }>('/api/jobs/history/import', { method: 'POST', body: JSON.stringify(body) })
