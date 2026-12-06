/**
 * Who may see a Regular job (assumption A5). Pure.
 * Sales see every job (the team covers for each other), OMs the jobs assigned to them.
 * Controllers, approvers and the GM work from queues, legal from the agreements queue.
 * findAllLeads in leadModel.ts builds its SQL scope from visibleStages: keep them together.
 */
import type { Role } from './permissions'

export const QUEUE_STAGES = [
  'Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded', 'Lost',
  // Special track: management approves these, so approvers and the GM see them. Controllers never do.
  'Special Costing', 'Special Quotation', 'Special Confirmation', 'Scheduled Backlog', 'Completed',
] as const

const CONTROLLER_STAGES = ['Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded'] as const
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
