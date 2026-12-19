/**
 * Every active stage has a time limit (48 hours by default). A job that stays longer in its
 * current stage is overdue: the board shows it red and first, and the team is notified. Pure.
 */
export const STAGE_LIMIT_HOURS = 48

/** Stages that are waiting by design, finished, or not yet placed: they never go overdue. */
export const NO_DEADLINE_STAGES: readonly string[] = [
  'On Hold', 'Awarded', 'Scheduled Backlog', 'Pest Execution', 'Completed', 'Lost', 'Rejected',
]

export function hasStageDeadline(stage: string): boolean {
  return !NO_DEADLINE_STAGES.includes(stage)
}

/** Whole hours the job has been in this stage; null when the time is unknown. */
export function hoursInStage(enteredAt: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!enteredAt) return null
  const t = new Date(enteredAt).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((now.getTime() - t) / 3_600_000))
}

export function isStageOverdue(
  stage: string, enteredAt: string | Date | null | undefined, now: Date = new Date(), limitHours = STAGE_LIMIT_HOURS,
): boolean {
  if (!hasStageDeadline(stage)) return false
  const h = hoursInStage(enteredAt, now)
  return h !== null && h >= limitHours
}

/** "2 days" / "5 hours" for a message. */
export function overdueBy(hours: number, limitHours = STAGE_LIMIT_HOURS): string {
  const late = Math.max(0, hours - limitHours)
  const days = Math.floor(late / 24)
  return late >= 24 ? `${days} day${days === 1 ? '' : 's'}` : `${late} hour${late === 1 ? '' : 's'}`
}
