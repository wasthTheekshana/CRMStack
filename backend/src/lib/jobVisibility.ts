/**
 * Who may see a Regular job (assumption A5). Pure.
 * Controllers, approvers and legal work from queues: a job reaches them once
 * it is at Costing or later. Sales see what they own, OMs what is assigned.
 */
import type { Role } from './permissions'

export const QUEUE_STAGES = [
  'Costing', 'Rate Approval', 'Quotation Dispatch', 'Client Follow-Up', 'Awarded', 'Lost',
] as const

export interface JobAccessInfo {
  ownerId?: string
  omId?:    string
  stage:    string
}

export function canSeeJob(role: Role, userId: string, job: JobAccessInfo): boolean {
  switch (role) {
    case 'admin':      return true
    case 'sales':      return !!job.ownerId && job.ownerId === userId
    case 'om':         return !!job.omId && job.omId === userId
    case 'controller':
    case 'approver':
    case 'legal':      return (QUEUE_STAGES as readonly string[]).includes(job.stage)
    default:           return false
  }
}
