import { countColumn } from '../lib/countColumn'

describe('countColumn: a form value bound for an integer column', () => {
  it('treats an empty field as no value, not as text', () => {
    expect(countColumn('')).toBeNull()
    expect(countColumn('   ')).toBeNull()
    expect(countColumn(undefined)).toBeNull()
    expect(countColumn(null)).toBeNull()
  })

  it('keeps whole numbers, including zero', () => {
    expect(countColumn('12')).toBe(12)
    expect(countColumn(12)).toBe(12)
    expect(countColumn(0)).toBe(0)
    expect(countColumn('0')).toBe(0)
  })

  it('drops what the column cannot hold', () => {
    expect(countColumn('abc')).toBeNull()
    expect(countColumn('1.5')).toBeNull()
    expect(countColumn('3000000000')).toBeNull()
  })
})
