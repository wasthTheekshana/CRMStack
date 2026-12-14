/**
 * Jobs loaded from AES's sheets wait in "On Hold" until someone says where each one really is.
 * Pure: decides who may set a job's stage directly and which status the job starts it in.
 */
import { REGULAR_STAGES, SPECIAL_STAGES, PEST_STAGES } from './regularWorkflow'
import type { Role } from './permissions'

export const HOLD_STAGE = 'On Hold'
export const HOLD_STATUS = 'To be updated'

const TRACK_STAGES: Record<string, readonly string[]> = {
  regular: REGULAR_STAGES, special: SPECIAL_STAGES, petty: PEST_STAGES,
}

const STATUS: Record<string, string> = {
  [HOLD_STAGE]: HOLD_STATUS,
  'Inquiry Received': 'New',
  'Site Survey': 'Pending BDC',
  'Costing': 'Pending Costing',
  'Rate Approval': 'Pending GM Approval',
  'Quotation Dispatch': 'Ready to Send',
  'Client Follow-Up': 'Awaiting Confirmation',
  'Awarded': 'Awarded',
  'Lost': 'Lost',
  'Rejected': 'Rejected',
  'Special Costing': 'Pending Costing',
  'Special Rate Approval': 'Pending Approval',
  'Special Quotation': 'Ready to Send',
  'Special Confirmation': 'Awaiting Confirmation',
  'Scheduled Backlog': 'Scheduled',
  'Completed': 'Completed',
  'Pest Assessment': 'Pending Assessment',
  'Pest Costing': 'Pending Costing',
  'Pest Rate Approval': 'Pending GM Approval',
  'Pest Quotation': 'Ready to Send',
  'Pest Follow-Up': 'Awaiting Confirmation',
  'Pest Execution': 'Scheduled',
}

export const stageStatus = (stage: string): string | undefined => STATUS[stage]

/** Stages this role may set on a job of this type that is now at `current`. */
export function settableStages(track: string, current: string, role: Role): string[] {
  const stages = TRACK_STAGES[track] ?? []
  if (current === HOLD_STAGE) return ['admin', 'sales', 'om'].includes(role) ? [...stages] : []
  // Putting right a wrong choice is left to an admin.
  return role === 'admin' ? [HOLD_STAGE, ...stages].filter((s) => s !== current) : []
}
