import { todayInColombo } from '../lib/dates'

describe('todayInColombo (UTC+5:30)', () => {
  it('is already tomorrow just after 18:30 UTC', () => {
    expect(todayInColombo(new Date('2026-12-05T18:31:00Z'))).toBe('2026-12-06')
  })
  it('is still the same day just before 18:30 UTC', () => {
    expect(todayInColombo(new Date('2026-12-05T18:29:00Z'))).toBe('2026-12-05')
  })
  it('matches UTC in the middle of the day', () => {
    expect(todayInColombo(new Date('2026-12-06T09:00:00Z'))).toBe('2026-12-06')
  })
})
