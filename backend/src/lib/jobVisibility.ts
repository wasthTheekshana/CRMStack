/**
 * Who may see a Regular job (assumption A5). Pure.
 * Sales see every job (the team covers for each other), OMs the jobs assigned to them.
 * Controllers, approvers and the GM work from queues, legal from the agreements queue.
 * The lead list and the KPI totals build their SQL scope with leadScope: keep it in step with canSeeJob.
 */
import type { Role } from './permissions'

export const QUEUE_STAGES = [
  'Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded', 'Lost',
  // Special track: management approves these, so approvers and the GM see them. Controllers never do.
  'Special Costing', 'Special Rate Approval', 'Special Quotation', 'Special Confirmation', 'Scheduled Backlog', 'Completed',
  // Pest Control: management sees it from costing onward; the assessment is done offline.
  'Pest Costing', 'Pest Rate Approval', 'Pest Quotation', 'Pest Follow-Up', 'Pest Execution',
] as const

// Controllers cost Regular jobs and, since the demo, Special and Pest Control jobs too.
const CONTROLLER_STAGES = [
  'Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded',
  'Special Costing', 'Special Rate Approval', 'Pest Costing', 'Pest Rate Approval',
] as const
const LEGAL_STAGES = ['Awarded'] as const

/** Stages a stage-scoped role can see; null when the role is not scoped by stage. */
export function visibleStages(role: Role): readonly string[] | null {
  switch (role) {
    case 'controller': return [...CONTROLLER_STAGES]
    case 'approver':
    case 'gm':         return [...QUEUE_STAGES]
    case 'legal':      return [...LEGAL_STAGES]
    default:           return null
  }
}

/**
 * SQL condition limiting a lead query (aliases `l` leads, `j` lead_jobs; $1 is the tenant) to what
 * the role may see. Non-job leads stay owner-scoped; jobs follow canSeeJob below.
 */
export function leadScope(role: Role, userId: string): { sql: string; params: unknown[] } {
  if (role === 'admin') return { sql: '', params: [] }
  if (role === 'sales') return { sql: ' AND (j.lead_id IS NOT NULL OR l.owner_id = $2)', params: [userId] }
  if (role === 'om') return { sql: ' AND ((j.lead_id IS NULL AND l.owner_id = $2) OR j.om_id = $2)', params: [userId] }
  return {
    sql: ' AND ((j.lead_id IS NULL AND l.owner_id = $2) OR j.stage = ANY($3::text[]))',
    params: [userId, [...(visibleStages(role) ?? [])]],
  }
}

export interface JobAccessInfo {
  ownerId?: string
  omId?:    string
  stage:    string
}

export function canSeeJob(role: Role, userId: string, job: JobAccessInfo): boolean {
  switch (role) {
    case 'admin':      return true
    case 'sales':      return true
    case 'om':         return !!job.omId && job.omId === userId
    case 'controller':
    case 'approver':
    case 'gm':
    case 'legal':      return visibleStages(role)!.includes(job.stage)
    default:           return false
  }
}
