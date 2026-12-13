import { jobNumberParts, formatReferenceNo, formatJobNo } from '../lib/jobNumbers'

const at = new Date('2026-01-15T06:00:00Z')

describe('AES reference and job numbers (formats from the AES job sheets)', () => {
  it('Reference No is prefix, year, month and a number within the month', () => {
    expect(formatReferenceNo('regular', at, 1)).toBe('REG26/JAN01')
    expect(formatReferenceNo('special', at, 12)).toBe('SP26/JAN12')
    expect(formatReferenceNo('petty', at, 3)).toBe('PC26/JAN03')
    expect(formatReferenceNo('regular', at, 132)).toBe('REG26/JAN132')
  })
  it('Regular Job No is QAE, year and 5 digits; Special and Pest Control are year-4 digits', () => {
    expect(formatJobNo('regular', at, 2)).toBe('QAE2600002')
    expect(formatJobNo('special', at, 1)).toBe('26-0001')
    expect(formatJobNo('petty', at, 1145)).toBe('26-1145')
  })
  it('counts references per type and month, and job numbers per year; Pest Control shares the Special series', () => {
    expect(jobNumberParts('regular', at)).toEqual({ refSeries: 'ref-regular-2601', noSeries: 'no-regular-26' })
    expect(jobNumberParts('petty', at)).toEqual({ refSeries: 'ref-petty-2601', noSeries: 'no-special-26' })
  })
  it('uses the Sri Lanka date, not UTC', () => {
    const lateDec = new Date('2026-12-31T20:00:00Z') // already 1 January in Colombo
    expect(formatReferenceNo('regular', lateDec, 1)).toBe('REG27/JAN01')
    expect(formatJobNo('regular', lateDec, 1)).toBe('QAE2700001')
  })
})
