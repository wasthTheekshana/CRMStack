/**
 * Guard for pipeline stage edits. Job workflow stages are tied to lead_jobs.stage, so renaming or
 * removing one would take its jobs off the board. Pure: the caller runs it over the WHOLE incoming
 * list before changing any lead, so a rejected save leaves nothing half-renamed.
 */
export interface StageRef { id: string; name: string }

export function checkStageEdit(
  existing: StageRef[],
  incoming: StageRef[],
  protectedNames: Set<string>,
): string | null {
  const incomingById = new Map(incoming.map((s) => [s.id, s.name]))
  for (const old of existing) {
    if (!protectedNames.has(old.name)) continue
    const next = incomingById.get(old.id)
    if (next === undefined) return `"${old.name}" is a job workflow stage and cannot be removed`
    if (next !== old.name) return `"${old.name}" is a job workflow stage and cannot be renamed`
  }
  return null
}
