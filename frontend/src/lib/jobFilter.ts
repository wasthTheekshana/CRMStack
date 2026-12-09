export type JobTrackFilter = 'all' | 'regular' | 'special' | 'petty'

export const JOB_TRACK_OPTIONS: { value: JobTrackFilter; label: string }[] = [
  { value: 'all', label: 'All Jobs' },
  { value: 'regular', label: 'Regular' },
  { value: 'special', label: 'Special' },
  { value: 'petty', label: 'Pest Control' },
]

/** True when the lead belongs to the chosen job type. 'all' keeps everything, including plain leads that are not jobs. */
export function matchesJobTrack(lead: { jobTrack?: string | null }, filter: string): boolean {
  return filter === 'all' || lead.jobTrack === filter
}

/** Stages each role works from (who can act there), so "role" shows the jobs waiting on that role. */
export const ROLE_QUEUES: { value: string; label: string; stages: string[] }[] = [
  { value: 'sales',      label: 'Sales',            stages: ['Inquiry Received', 'Site Survey', 'Quotation Dispatch', 'Client Follow-Up', 'Special Quotation', 'Special Confirmation', 'Awarded'] },
  { value: 'om',         label: 'Operation Manager', stages: ['Site Survey', 'Special Costing', 'Scheduled Backlog'] },
  { value: 'controller', label: 'Controller',       stages: ['Costing', 'Awarded'] },
  { value: 'approver',   label: 'Approver',         stages: ['Rate Approval', 'Special Costing'] },
  { value: 'gm',         label: 'General Manager',  stages: ['Rate Approval', 'Special Costing'] },
  { value: 'legal',      label: 'Legal',            stages: ['Awarded'] },
]

/** True when the job is at a stage the chosen role works on. 'all' keeps everything. */
export function matchesRoleQueue(lead: { jobStage?: string | null }, role: string): boolean {
  if (role === 'all') return true
  const q = ROLE_QUEUES.find((r) => r.value === role)
  return !!q && !!lead.jobStage && q.stages.includes(lead.jobStage)
}
