/** Largest value a PostgreSQL INTEGER column holds. */
const MAX_INT = 2147483647

/**
 * A form value bound for an integer column. An empty form field arrives as '', which the database
 * rejects, so anything that is not a whole number that fits becomes "no value" (null).
 */
export function countColumn(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'string' && value.trim() === '') return null
  const n = Number(value)
  return Number.isInteger(n) && Math.abs(n) <= MAX_INT ? n : null
}
