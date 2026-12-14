import { omUsername, jobDates, latestRate, refSeries, jobNoSeries } from '../lib/historyToJob'

describe('omUsername', () => {
  it('matches the OPM column of a Regular job to an Operation Manager', () => {
    expect(omUsername('regular', 'WERAGODA')).toBe('weragoda')
    expect(omUsername('regular', ' K.INDIKA ')).toBe('kindika')
    expect(omUsername('regular', 'T.Indika')).toBe('tindika')
  })
  it('leaves unknown names and Special jobs unassigned', () => {
    expect(omUsername('regular', 'AGM')).toBe('unassigned')
    expect(omUsername('regular', null)).toBe('unassigned')
    expect(omUsername('special', 'WERAGODA')).toBe('unassigned')
  })
})

describe('jobDates', () => {
  const rows = (...dates: (string | null)[]) => dates.map((date) => ({ sheet: 'JAN', year: 2026, date }))
  it('carries a date down to the rows beneath it', () => {
    expect(jobDates(rows('2026-01-05', null, null, '2026-01-08'))).toEqual(['2026-01-05', '2026-01-05', '2026-01-05', '2026-01-08'])
  })
  it('puts right a day and month that Excel swapped', () => {
    expect(jobDates(rows('2026-09-01'))).toEqual(['2026-01-09'])
  })
  it('starts on the first of the sheet month when nothing is dated, or the date is from elsewhere', () => {
    expect(jobDates(rows(null, '2024-07-15'))).toEqual(['2026-01-01', '2026-01-01'])
  })
  it('does not carry a date into the next sheet', () => {
    expect(jobDates([{ sheet: 'JAN', year: 2026, date: '2026-01-20' }, { sheet: 'MAR -26', year: 2026, date: null }]))
      .toEqual(['2026-01-20', '2026-03-01'])
  })
})

describe('latestRate', () => {
  it('prefers the final rate, then the second, then the first', () => {
    expect(latestRate({ finalRate: 3, rate1: 1, rate2: 2 })).toBe(3)
    expect(latestRate({ finalRate: null, rate1: 1, rate2: 2 })).toBe(2)
    expect(latestRate({ finalRate: null, rate1: 1, rate2: null })).toBe(1)
    expect(latestRate({ finalRate: 0, rate1: null, rate2: null })).toBeNull()
  })
})

describe('AES numbers', () => {
  it('reads the series and number so new jobs carry on after the sheets', () => {
    expect(refSeries('regular', 'REG26/JAN33')).toEqual({ series: 'ref-regular-2601', no: 33 })
    expect(refSeries('special', 'SP25/DEC07')).toEqual({ series: 'ref-special-2512', no: 7 })
    expect(jobNoSeries('regular', 'QAE2601369 ')).toEqual({ series: 'no-regular-26', no: 1369 })
    expect(jobNoSeries('special', '25-721')).toEqual({ series: 'no-special-25', no: 721 })
  })
  it('ignores blanks and text', () => {
    expect(refSeries('regular', null)).toBeNull()
    expect(jobNoSeries('special', 'CANCELLED')).toBeNull()
  })
})
