/**
 * Alerts, exports and funnel summary for jobs. Pure: the caller loads role-scoped rows
 * (see findJobReportRows) and decides price visibility, so nothing here reads the database.
 */
import type { Role } from './permissions'
import { jobRef } from './jobRef'
import { canSeeJob, type JobAccessInfo } from './jobVisibility'
import { allStageConfig } from './regularWorkflow'
import { hoursInStage, isStageOverdue, overdueBy, STAGE_LIMIT_HOURS } from './stageDeadline'

export interface JobReportRow {
  leadId: string
  track: string
  serialNo: number
  companyName: string
  division: string
  omId: string
  stage: string
  status: string
  quotationSentAt: string | null
  agreementSignedAt: string | null
  agreementExpiresAt: string | null
  siteCode: string | null
  executionDate: string | null
  targetMonth: string | null
  dueDate: string | null
  createdAt: string
  latestAmount: number | null
  /** When the rate reached an approver (YYYY-MM-DD); drives the rate-delay alert. */
  approvalRequestedAt?: string | null
  /** When the job entered its current stage (ISO); drives the 48-hour stage deadline. */
  stageEnteredAt?: string | null
}

/** Lead times from the scope document (section 12, item 12). Admin-editable settings are a later step. */
export interface AlertConfig { stalledDays: number; agreementDays: number[]; executionDays: number[]; rateDays?: number; stageHours?: number }
export const DEFAULT_ALERT_CONFIG: AlertConfig = { stalledDays: 14, agreementDays: [45, 30], executionDays: [30, 14, 7], rateDays: 2 }

export type AlertKind = 'quote_stalled' | 'agreement_expiry' | 'execution_due' | 'execution_overdue' | 'rate_delay' | 'stage_overdue'
export interface JobAlert {
  leadId: string
  ref: string
  company: string
  kind: AlertKind
  severity: 'red' | 'amber'
  /** The threshold reached ('45', '30', 'expired', 'overdue', ...). One notification is sent per bucket. */
  bucket: string
  message: string
}

const DAY = 86_400_000
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

/** Alert kinds each role is told about (scope document section 8). */
export function alertKindsFor(role: Role): AlertKind[] {
  switch (role) {
    case 'admin':      return ['quote_stalled', 'agreement_expiry', 'execution_due', 'execution_overdue', 'rate_delay', 'stage_overdue']
    case 'sales':      return ['quote_stalled', 'agreement_expiry', 'execution_due', 'execution_overdue', 'stage_overdue']
    case 'approver':
    case 'gm':         return ['rate_delay', 'agreement_expiry', 'execution_due', 'execution_overdue', 'stage_overdue']
    case 'om':         return ['execution_due', 'execution_overdue', 'stage_overdue']
    case 'controller': return ['stage_overdue']
    case 'legal':      return ['agreement_expiry', 'stage_overdue']
    default:           return []
  }
}

/** A recipient is told only about their role's alert kinds, on jobs they are able to open. */
export function shouldNotify(user: { role: Role; id: string }, kind: AlertKind, job: JobAccessInfo): boolean {
  return alertKindsFor(user.role).includes(kind) && canSeeJob(user.role, user.id, job)
}

/** The smallest lead time that still covers `left` days: the band a job has reached. */
const tightest = (days: number[], left: number) => String(Math.min(...days.filter((d) => left <= d)))

/** Stages where an awarded Special or Pest Control job waits for its execution date. */
const SCHEDULED_STAGES = ['Scheduled Backlog', 'Pest Execution']
const QUOTE_OUT_STAGES = ['Client Follow-Up', 'Special Confirmation', 'Pest Follow-Up']

/** Last calendar day (YYYY-MM-DD) of a YYYY-MM month. */
function lastDayOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/**
 * When a scheduled job is due. An execution date is exact. A target month is due from its
 * first day and only overdue once the whole month has passed.
 */
function executionTiming(r: JobReportRow, today: string):
  { overdue: boolean; left: number; late: number; target: 'date' | 'month' } | null {
  if (r.executionDate) {
    const left = daysBetween(today, r.executionDate)
    return { overdue: left < 0, left, late: -left, target: 'date' }
  }
  if (r.targetMonth) {
    const lateBy = daysBetween(lastDayOfMonth(r.targetMonth), today)
    if (lateBy > 0) return { overdue: true, left: 0, late: lateBy, target: 'month' }
    return { overdue: false, left: Math.max(0, daysBetween(today, `${r.targetMonth}-01`)), late: 0, target: 'month' }
  }
  return null
}

export function computeAlerts(
  rows: JobReportRow[], today: string, role: Role, cfg: AlertConfig = DEFAULT_ALERT_CONFIG, now: Date = new Date(),
): JobAlert[] {
  const wanted = new Set(alertKindsFor(role))
  const out: JobAlert[] = []
  for (const r of rows) {
    const base = { leadId: r.leadId, ref: jobRef(r.track, r.serialNo), company: r.companyName }
    const push = (kind: AlertKind, severity: 'red' | 'amber', bucket: string, message: string) => {
      if (wanted.has(kind)) out.push({ ...base, kind, severity, bucket, message })
    }

    // Every active stage has a time limit (48 hours): past it the job is red and the team is told, once per stage visit.
    const limit = cfg.stageHours ?? STAGE_LIMIT_HOURS
    if (r.stageEnteredAt && isStageOverdue(r.stage, r.stageEnteredAt, now, limit)) {
      const h = hoursInStage(r.stageEnteredAt, now) ?? limit
      push('stage_overdue', 'red', `stage:${Math.floor(Date.parse(r.stageEnteredAt) / 1000)}`, `Stuck in ${r.stage} for ${overdueBy(h, limit)} past the ${limit}-hour limit`)
    }

    if (QUOTE_OUT_STAGES.includes(r.stage) && r.quotationSentAt) {
      const waiting = daysBetween(r.quotationSentAt, today)
      if (waiting > cfg.stalledDays) push('quote_stalled', 'red', `stalled:${r.quotationSentAt}`, `Quotation waiting ${waiting} days for a reply`)
    }

    if (/Rate Approval$/.test(r.stage) && r.approvalRequestedAt) {
      const waiting = daysBetween(r.approvalRequestedAt, today)
      if (waiting > (cfg.rateDays ?? 2)) push('rate_delay', 'red', `rate:${r.approvalRequestedAt}`, `Rate not approved after ${waiting} days`)
    }

    if (r.stage === 'Awarded' && r.agreementExpiresAt) {
      const left = daysBetween(today, r.agreementExpiresAt)
      const first = Math.max(...cfg.agreementDays)
      const last = Math.min(...cfg.agreementDays)
      if (left < 0) push('agreement_expiry', 'red', 'expired', `Agreement expired ${-left} days ago`)
      else if (left <= first) push('agreement_expiry', left <= last ? 'red' : 'amber', tightest(cfg.agreementDays, left), `Agreement expires in ${left} days`)
    }

    if (SCHEDULED_STAGES.includes(r.stage)) {
      const t = executionTiming(r, today)
      if (t) {
        const left = t.left
        if (t.overdue) push('execution_overdue', 'red', 'overdue', `Execution ${t.target === 'month' ? 'month' : 'date'} passed ${t.late} days ago and the job is still pending`)
        else if (left <= Math.max(...cfg.executionDays)) {
          push('execution_due', left <= Math.min(...cfg.executionDays) ? 'red' : 'amber', tightest(cfg.executionDays, left), `Scheduled execution in ${left} days`)
        }
      }
    }
  }
  return out.sort((a, b) => Number(b.severity === 'red') - Number(a.severity === 'red'))
}

// ─── CSV ────────────────────────────────────────────────────────────────────────

export interface CsvColumn { key: string; label: string }

function cell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = String(v)
  // Spreadsheet formula injection: a text cell starting with one of these would be evaluated.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(columns: CsvColumn[], rows: Record<string, unknown>[]): string {
  const lines = [columns.map((c) => cell(c.label)).join(',')]
  for (const r of rows) lines.push(columns.map((c) => cell(r[c.key])).join(','))
  return lines.join('\r\n') + '\r\n'
}

// ─── Reports ────────────────────────────────────────────────────────────────────

export type ReportName = 'pending_agreements' | 'pending_site_codes' | 'pending_special' | 'funnel'
export const REPORT_NAMES: ReportName[] = ['pending_agreements', 'pending_site_codes', 'pending_special', 'funnel']

const REPORT_ROLES: Record<ReportName, Role[]> = {
  pending_agreements: ['admin', 'legal', 'sales'],
  pending_site_codes: ['admin', 'controller', 'sales'],
  pending_special:    ['admin', 'sales', 'om', 'approver', 'gm'],
  funnel:             ['admin', 'sales', 'approver', 'gm'],
}
export const reportAllowed = (report: ReportName, role: Role) => REPORT_ROLES[report].includes(role)

const JOB_COLUMNS: CsvColumn[] = [
  { key: 'ref', label: 'Job' }, { key: 'company', label: 'Client' }, { key: 'division', label: 'Division' },
  { key: 'stage', label: 'Stage' }, { key: 'status', label: 'Status' },
]
export const REPORT_COLUMNS: Record<ReportName, CsvColumn[]> = {
  pending_agreements: [...JOB_COLUMNS, { key: 'siteCode', label: 'Site code' }],
  pending_site_codes: [...JOB_COLUMNS, { key: 'agreementSignedAt', label: 'Agreement signed' }],
  pending_special: [
    ...JOB_COLUMNS, { key: 'executionDate', label: 'Execution date' }, { key: 'targetMonth', label: 'Target month' },
    { key: 'dueDate', label: 'Due date' }, { key: 'overdue', label: 'Overdue' },
  ],
  funnel: [{ key: 'stage', label: 'Stage' }, { key: 'count', label: 'Jobs' }],
}


export function reportRows(report: ReportName, rows: JobReportRow[], today: string): Record<string, string | number | null>[] {
  const shaped = (r: JobReportRow) => ({
    leadId: r.leadId, ref: jobRef(r.track, r.serialNo), company: r.companyName, division: r.division,
    stage: r.stage, status: r.status, siteCode: r.siteCode, agreementSignedAt: r.agreementSignedAt,
    executionDate: r.executionDate, targetMonth: r.targetMonth, dueDate: r.dueDate,
  })
  switch (report) {
    case 'pending_agreements':
      return rows.filter((r) => r.stage === 'Awarded' && ['Awarded', 'Site Code Entered'].includes(r.status)).map(shaped)
    case 'pending_site_codes':
      return rows.filter((r) => r.stage === 'Awarded' && ['Awarded', 'Agreement Signed'].includes(r.status)).map(shaped)
    case 'pending_special':
      return rows.filter((r) => SCHEDULED_STAGES.includes(r.stage)).map((r) => {
        return { ...shaped(r), overdue: executionTiming(r, today)?.overdue ? 'Yes' : 'No' }
      })
    case 'funnel':
      return summarize(rows, () => false).stages.map((s) => ({ stage: s.stage, count: s.count }))
  }
}

// ─── Funnel summary ─────────────────────────────────────────────────────────────

const AWARDED_STAGES = ['Awarded', 'Scheduled Backlog', 'Pest Execution', 'Completed']

export interface StageSummary { stage: string; count: number; value: number | null }

/** Counts per stage and conversion. A stage value is summed only over jobs the viewer may price-see. */
export function summarize(rows: JobReportRow[], canSeePrice: (r: JobReportRow) => boolean) {
  const stages: StageSummary[] = allStageConfig().map((s) => {
    const inStage = rows.filter((r) => r.stage === s.name)
    const priced = inStage.filter((r) => canSeePrice(r) && r.latestAmount !== null)
    return {
      stage: s.name, count: inStage.length,
      value: priced.length ? priced.reduce((sum, r) => sum + (r.latestAmount ?? 0), 0) : null,
    }
  })
  return {
    total: rows.length,
    stages,
    conversion: {
      quotationsSent: rows.filter((r) => r.quotationSentAt).length,
      awarded: rows.filter((r) => AWARDED_STAGES.includes(r.stage)).length,
      lost: rows.filter((r) => r.stage === 'Lost').length,
    },
  }
}

export interface ReportFilter {
  track?: string; division?: string; omId?: string; stage?: string; status?: string; from?: string; to?: string
}

/** Overview filters. `from` and `to` are inclusive YYYY-MM-DD bounds on the job's creation date. */
export function filterRows(rows: JobReportRow[], f: ReportFilter): JobReportRow[] {
  return rows.filter((r) =>
    (!f.track || r.track === f.track) && (!f.division || r.division === f.division) && (!f.omId || r.omId === f.omId) &&
    (!f.stage || r.stage === f.stage) && (!f.status || r.status === f.status) &&
    (!f.from || r.createdAt >= f.from) && (!f.to || r.createdAt <= f.to))
}

/** Statuses that exist among these jobs, for the status filter's choices. */
export const distinctStatuses = (rows: JobReportRow[]): string[] => [...new Set(rows.map((r) => r.status))].sort()

/** Validates admin-edited alert lead times. Lists are de-duplicated and sorted largest first. */
export function validateAlertConfig(v: unknown): { ok: true; value: AlertConfig } | { ok: false; error: string } {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'alertConfig must be an object' }
  const src = v as Record<string, unknown>
  const day = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 365
  if (!day(src.stalledDays)) return { ok: false, error: 'stalledDays must be a whole number of days from 1 to 365' }
  const list = (key: 'agreementDays' | 'executionDays'): number[] | string => {
    const a = src[key]
    if (!Array.isArray(a) || a.length < 1 || a.length > 4 || !a.every(day)) {
      return `${key} must list 1 to 4 whole numbers of days from 1 to 365`
    }
    return [...new Set(a as number[])].sort((x, y) => y - x)
  }
  const agreementDays = list('agreementDays')
  if (typeof agreementDays === 'string') return { ok: false, error: agreementDays }
  const executionDays = list('executionDays')
  if (typeof executionDays === 'string') return { ok: false, error: executionDays }
  return { ok: true, value: { stalledDays: src.stalledDays, agreementDays, executionDays } }
}
