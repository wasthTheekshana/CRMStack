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
  { value: 'sales',      label: 'Sales',            stages: ['Inquiry Received', 'Site Survey', 'Quotation Dispatch', 'Client Follow-Up', 'Special Quotation', 'Special Confirmation', 'Pest Assessment', 'Pest Quotation', 'Pest Follow-Up', 'Awarded'] },
  { value: 'om',         label: 'Operation Manager', stages: ['Site Survey', 'Scheduled Backlog', 'Pest Execution'] },
  { value: 'controller', label: 'Controller',       stages: ['Costing', 'Special Costing', 'Pest Costing', 'Awarded'] },
  { value: 'approver',   label: 'Approver',         stages: ['Special Rate Approval'] },
  { value: 'gm',         label: 'General Manager',  stages: ['Rate Approval', 'Special Rate Approval', 'Pest Rate Approval'] },
  { value: 'legal',      label: 'Legal',            stages: ['Awarded'] },
]

/** True when the job is at a stage the chosen role works on. 'all' keeps everything. */
export function matchesRoleQueue(lead: { jobStage?: string | null }, role: string): boolean {
  if (role === 'all') return true
  const q = ROLE_QUEUES.find((r) => r.value === role)
  return !!q && !!lead.jobStage && q.stages.includes(lead.jobStage)
}

const TRACK_PREFIX: Record<string, string> = { regular: 'R', special: 'S', petty: 'P' }

/** True when the search text matches the Reference No, the Job No (e.g. QAE2600001) or the short ref (R-12). */
export function matchesJobNumber(
  lead: { jobTrack?: string | null; jobSerialNo?: number | null; jobQaNo?: string | null; jobReferenceNo?: string | null },
  term: string,
): boolean {
  const t = term.trim().toLowerCase()
  if (!t) return false
  if ([lead.jobQaNo, lead.jobReferenceNo].some((n) => n?.toLowerCase().includes(t))) return true
  if (lead.jobSerialNo == null) return false
  const ref = `${TRACK_PREFIX[lead.jobTrack ?? ''] ?? 'j'}-${lead.jobSerialNo}`.toLowerCase()
  return ref === t || ref.includes(t) && t.length >= 2
}

/** Division, Operation Manager and Inquiry Source filters ('all' keeps everything). */
export function matchesJobAttributes(
  lead: { jobDivision?: string | null; jobOmId?: string | null; jobInquirySourceId?: string | null },
  f: { division: string; om: string; source: string },
): boolean {
  return (f.division === 'all' || lead.jobDivision === f.division)
    && (f.om === 'all' || lead.jobOmId === f.om)
    && (f.source === 'all' || lead.jobInquirySourceId === f.source)
}
