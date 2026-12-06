/**
 * Alerts, exports and funnel summary for jobs. Pure: the caller loads role-scoped rows
 * (see findJobReportRows) and decides price visibility, so nothing here reads the database.
 */
import type { Role } from './permissions'
import { jobRef } from './jobRef'
import { allStageConfig } from './regularWorkflow'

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
}

/** Lead times from the scope document (section 12, item 12). Admin-editable settings are a later step. */
export interface AlertConfig { stalledDays: number; agreementDays: number[]; executionDays: number[] }
export const DEFAULT_ALERT_CONFIG: AlertConfig = { stalledDays: 14, agreementDays: [45, 30], executionDays: [30, 14, 7] }

export type AlertKind = 'quote_stalled' | 'agreement_expiry' | 'execution_due' | 'execution_overdue'
export interface JobAlert {
  leadId: string
  ref: string
  company: string
  kind: AlertKind
  severity: 'red' | 'amber'
  message: string
}

const DAY = 86_400_000
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

/** Alert kinds each role is told about (scope document section 8). */
export function alertKindsFor(role: Role): AlertKind[] {
  switch (role) {
    case 'admin':
    case 'sales':      return ['quote_stalled', 'agreement_expiry', 'execution_due', 'execution_overdue']
    case 'approver':
    case 'gm':         return ['agreement_expiry', 'execution_due', 'execution_overdue']
    case 'om':         return ['execution_due', 'execution_overdue']
    case 'legal':      return ['agreement_expiry']
    default:           return []
  }
}

const QUOTE_OUT_STAGES = ['Client Follow-Up', 'Special Confirmation']

export function computeAlerts(
  rows: JobReportRow[], today: string, role: Role, cfg: AlertConfig = DEFAULT_ALERT_CONFIG,
): JobAlert[] {
  const wanted = new Set(alertKindsFor(role))
  const out: JobAlert[] = []
  for (const r of rows) {
    const base = { leadId: r.leadId, ref: jobRef(r.track, r.serialNo), company: r.companyName }
    const push = (kind: AlertKind, severity: 'red' | 'amber', message: string) => {
      if (wanted.has(kind)) out.push({ ...base, kind, severity, message })
    }

    if (QUOTE_OUT_STAGES.includes(r.stage) && r.quotationSentAt) {
      const waiting = daysBetween(r.quotationSentAt, today)
      if (waiting > cfg.stalledDays) push('quote_stalled', 'red', `Quotation waiting ${waiting} days for a reply`)
    }

    if (r.stage === 'Awarded' && r.agreementExpiresAt) {
      const left = daysBetween(today, r.agreementExpiresAt)
      const first = Math.max(...cfg.agreementDays)
      const last = Math.min(...cfg.agreementDays)
      if (left < 0) push('agreement_expiry', 'red', `Agreement expired ${-left} days ago`)
      else if (left <= first) push('agreement_expiry', left <= last ? 'red' : 'amber', `Agreement expires in ${left} days`)
    }

    if (r.stage === 'Scheduled Backlog') {
      const date = r.executionDate ?? (r.targetMonth ? `${r.targetMonth}-01` : null)
      if (date) {
        const left = daysBetween(today, date)
        if (left < 0) push('execution_overdue', 'red', `Execution date passed ${-left} days ago and the job is still pending`)
        else if (left <= Math.max(...cfg.executionDays)) {
          push('execution_due', left <= Math.min(...cfg.executionDays) ? 'red' : 'amber', `Scheduled execution in ${left} days`)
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

const executionDateOf = (r: JobReportRow) => r.executionDate ?? (r.targetMonth ? `${r.targetMonth}-01` : null)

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
      return rows.filter((r) => r.stage === 'Scheduled Backlog').map((r) => {
        const d = executionDateOf(r)
        return { ...shaped(r), overdue: d && d < today ? 'Yes' : 'No' }
      })
    case 'funnel':
      return summarize(rows, () => false).stages.map((s) => ({ stage: s.stage, count: s.count }))
  }
}

// ─── Funnel summary ─────────────────────────────────────────────────────────────

const AWARDED_STAGES = ['Awarded', 'Scheduled Backlog', 'Completed']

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

export interface ReportFilter { track?: string; division?: string; omId?: string; from?: string; to?: string }

/** Overview filters. `from` and `to` are inclusive YYYY-MM-DD bounds on the job's creation date. */
export function filterRows(rows: JobReportRow[], f: ReportFilter): JobReportRow[] {
  return rows.filter((r) =>
    (!f.track || r.track === f.track) && (!f.division || r.division === f.division) && (!f.omId || r.omId === f.omId) &&
    (!f.from || r.createdAt >= f.from) && (!f.to || r.createdAt <= f.to))
}
