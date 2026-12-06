/** AES works in Sri Lanka time (UTC+5:30). "Today" must follow it, or between 00:00 and 05:30 local time it is still yesterday. */
const COLOMBO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' })

export function todayInColombo(now: Date = new Date()): string {
  return COLOMBO.format(now) // en-CA formats as YYYY-MM-DD
}
