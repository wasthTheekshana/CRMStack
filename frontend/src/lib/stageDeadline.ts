/**
 * 48-hour stage deadline, as the board shows it. Mirrors backend/src/lib/stageDeadline.ts:
 * a job that has stayed 48 hours or more in an active stage is overdue (red, listed first).
 */
export const STAGE_LIMIT_HOURS = 48

/** Waiting by design, finished, or not yet placed: these never go overdue. */
const NO_DEADLINE_STAGES = ['On Hold', 'Awarded', 'Scheduled Backlog', 'Pest Execution', 'Completed', 'Lost', 'Rejected']

interface TimedLead { jobStage?: string | null; jobStageEnteredAt?: string | null }

/** Whole hours past the limit, or null when the job is not overdue. */
export function hoursOverdue(lead: TimedLead, now: number = Date.now()): number | null {
  if (!lead.jobStage || !lead.jobStageEnteredAt || NO_DEADLINE_STAGES.includes(lead.jobStage)) return null
  const t = Date.parse(lead.jobStageEnteredAt)
  if (Number.isNaN(t)) return null
  const inStage = Math.floor((now - t) / 3_600_000)
  return inStage >= STAGE_LIMIT_HOURS ? inStage - STAGE_LIMIT_HOURS : null
}

export const isOverdue = (lead: TimedLead, now: number = Date.now()): boolean => hoursOverdue(lead, now) !== null

/** Overdue jobs first (the most overdue at the very top); everything else keeps its order. */
export function overdueFirst<T extends TimedLead>(leads: T[], now: number = Date.now()): T[] {
  const late = leads
    .map((lead) => ({ lead, h: hoursOverdue(lead, now) }))
    .filter((x): x is { lead: T; h: number } => x.h !== null)
    .sort((a, b) => b.h - a.h)
    .map((x) => x.lead)
  if (late.length === 0) return leads
  const lateSet = new Set(late)
  return [...late, ...leads.filter((l) => !lateSet.has(l))]
}

/** "Overdue 3d" / "Overdue 5h" for the badge. */
export function overdueLabel(hours: number): string {
  return hours >= 24 ? `Overdue ${Math.floor(hours / 24)}d` : `Overdue ${Math.max(1, hours)}h`
}
