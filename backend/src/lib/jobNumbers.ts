/**
 * AES's own numbering, as used in their Regular and Special job sheets. Pure.
 *   Reference No: REG26/JAN01, SP26/JAN01, PC26/JAN01 (restarts each month)
 *   Job No:       QAE2600001 (Regular), 26-0001 (Special and Pest Control, one series); restarts each year
 */
export type NumberTrack = 'regular' | 'special' | 'petty'

const PREFIX: Record<NumberTrack, string> = { regular: 'REG', special: 'SP', petty: 'PC' }
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** Year (2 digits) and month of a moment as seen in Sri Lanka. */
function colombo(at: Date): { yy: string; month: number } {
  const [y, m] = at.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }).split('-')
  return { yy: y.slice(2), month: Number(m) }
}

/** Counter keys in job_counters for the two series. */
export function jobNumberParts(track: NumberTrack, at: Date): { refSeries: string; noSeries: string } {
  const { yy, month } = colombo(at)
  return {
    refSeries: `ref-${track}-${yy}${String(month).padStart(2, '0')}`,
    noSeries: `no-${track === 'regular' ? 'regular' : 'special'}-${yy}`,
  }
}

export function formatReferenceNo(track: NumberTrack, at: Date, seq: number): string {
  const { yy, month } = colombo(at)
  return `${PREFIX[track]}${yy}/${MONTHS[month - 1]}${String(seq).padStart(2, '0')}`
}

export function formatJobNo(track: NumberTrack, at: Date, seq: number): string {
  const { yy } = colombo(at)
  return track === 'regular' ? `QAE${yy}${String(seq).padStart(5, '0')}` : `${yy}-${String(seq).padStart(4, '0')}`
}
