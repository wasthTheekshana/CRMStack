// The process stays on UTC (stored dates are read back as UTC days); only the daily
// run needs the customer's clock, e.g. SCHEDULER_TIMEZONE=Asia/Colombo.
export function schedulerOptions(env: Record<string, string | undefined>): { timezone?: string } {
  return env.SCHEDULER_TIMEZONE ? { timezone: env.SCHEDULER_TIMEZONE } : {}
}
