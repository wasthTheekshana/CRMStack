/** Turns a row of job history (AES's sheets) into the values a live job needs. Pure. */

export type ImportTrack = 'regular' | 'special'

/** The Operation Managers named in the OPM column of the Regular sheets. */
export const SHEET_OMS = [
  'Weragoda', 'Hapuarachchi', 'K.Indika', 'T.Indika', 'Kalum', 'Janaka', 'Menaka', 'Ranchagoda',
] as const
export const UNASSIGNED_OM = 'Unassigned'

export const usernameFor = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, '')

/** Special sheets have no OPM column, so those jobs wait for an admin to assign one. */
export function omUsername(track: ImportTrack, opm: string | null): string {
  const u = usernameFor(opm ?? '')
  const known = track === 'regular' && SHEET_OMS.some((n) => usernameFor(n) === u)
  return known ? u : usernameFor(UNASSIGNED_OM)
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * A date for every job, given the rows in sheet order. The sheets date only the first job of a day, and Excel
 * swapped day and month in some cells, which shows as the wrong month with the sheet's month as the day.
 */
export function jobDates(rows: { sheet: string; year: number; date: string | null }[]): string[] {
  let sheetKey = ''
  let last = ''
  return rows.map((r) => {
    const month = MONTHS.indexOf(r.sheet.trim().slice(0, 3).toUpperCase()) + 1 || 1
    const key = `${r.year}-${pad(month)}`
    if (key !== sheetKey) { sheetKey = key; last = `${key}-01` }
    if (r.date) {
      const [y, m, d] = r.date.split('-').map(Number)
      if (y === r.year && m === month) last = r.date
      else if (y === r.year && d === month && m <= 31) last = `${key}-${pad(m)}`
    }
    return last
  })
}

export function latestRate(r: { finalRate: number | null; rate1: number | null; rate2: number | null }): number | null {
  return [r.finalRate, r.rate2, r.rate1].find((n) => !!n && n > 0) ?? null
}

export function refSeries(track: ImportTrack, ref: string | null): { series: string; no: number } | null {
  const m = /^(?:REG|SP)(\d{2})\/([A-Z]{3})(\d+)$/.exec((ref ?? '').trim().toUpperCase())
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0
  return m && month ? { series: `ref-${track}-${m[1]}${pad(month)}`, no: Number(m[3]) } : null
}

export function jobNoSeries(track: ImportTrack, jobNo: string | null): { series: string; no: number } | null {
  const v = (jobNo ?? '').trim().toUpperCase()
  const m = track === 'regular' ? /^QAE(\d{2})(\d{5})$/.exec(v) : /^(\d{2})-(\d{1,6})$/.exec(v)
  return m ? { series: `no-${track}-${m[1]}`, no: Number(m[2]) } : null
}
