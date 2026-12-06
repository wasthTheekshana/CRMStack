import * as XLSX from 'xlsx'
import { parseHistorySheet } from '../lib/jobHistory'
import { toXlsxBuffer } from '../lib/xlsxExport'

const REG_HEAD = ['DATE', 'REFERENCE NO', 'JOB NO', 'CLIENT NAME', 'FINAL RATE', 'AMOUNT  (1STRATE)', 'AMOUNT (2ND RATE', 'INQUIRY SOURCE',
  'JOB PROMOTED BY', 'TYPE OF JOB', 'QUOTATION STATUS', 'OPM', 'JOB CONFIRMATION', 'SITE CODE NO', 'SPECIAL COMMENTS']
const SPC_HEAD = ['DATE', 'REFERENCE NO', 'INQ NO', 'JOB NO', 'CLIENT NAME', 'AMOUNT  1ST RATE ', 'AMOUNT  2ND RATE', 'INQUIRY SOURCE',
  'JOB PROMOTED BY', 'COMPANY (AES/ABL)', 'QUOTATION STATUS', 'JOB CONFIRMATION', 'SPECIAL COMMENTS']

describe('parseHistorySheet', () => {
  it('reads a Regular sheet below the title rows, mapping columns by header name', () => {
    const rows = [
      ['MONTHLY REGULAR JOBS INQUIRIES'], [null, null, null, '2026-01-01'], [],
      REG_HEAD,
      ['2026-01-05', 'REG26/JAN01', 'QAE2600002', 'MAS CAMPUS - BIYAGAMA', 2055000, null, null, 'PERSONAL', 'KUMARA', 'NEW SITE', true, 'JANAKA', 'WON', 'S1', 'ok'],
    ]
    const [r] = parseHistorySheet('regular', 'JAN', rows)
    expect(r).toMatchObject({
      track: 'regular', sheet: 'JAN', date: '2026-01-05', refNo: 'REG26/JAN01', jobNo: 'QAE2600002',
      client: 'MAS CAMPUS - BIYAGAMA', finalRate: 2055000, rate1: null, source: 'PERSONAL', promotedBy: 'KUMARA',
      jobType: 'NEW SITE', quotationStatus: 'Yes', opm: 'JANAKA', confirmation: 'WON', siteCode: 'S1', comments: 'ok',
    })
  })
  it('reads a Special sheet with company and inquiry number', () => {
    const rows = [['T'], [], SPC_HEAD, ['2025-01-03', 'SP25/JAN01', '25-0001', 'J1', 'Mr Muhammed', 10500, 9000, 'PERSONAL', 'SHARFAZ', 'ABL', true, 'JOB DONE', null]]
    const [r] = parseHistorySheet('special', 'JAN', rows)
    expect(r).toMatchObject({ inqNo: '25-0001', client: 'Mr Muhammed', rate1: 10500, rate2: 9000, company: 'ABL', confirmation: 'JOB DONE' })
  })
  it('skips blank rows and rows with no client, and converts Excel serial dates and comma numbers', () => {
    const rows = [REG_HEAD, [], [45000, 'R', null, null, 5], [45000, 'R2', 'J', 'Client X', '1,250,000']]
    const out = parseHistorySheet('regular', 'FEB', rows)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ client: 'Client X', finalRate: 1250000, date: '2023-03-15', rowNo: 4 })
  })
  it('returns nothing for a sheet without a header row', () => {
    expect(parseHistorySheet('regular', 'X', [['a', 'b'], [1, 2]])).toEqual([])
  })
})

describe('toXlsxBuffer', () => {
  it('writes a readable workbook with a header row', () => {
    const buf = toXlsxBuffer([{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }], [{ a: 1, b: 'x' }, { a: 2, b: '=SUM(1,1)' }], 'Data')
    const wb = XLSX.read(buf, { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Data'])
    expect(rows).toEqual([{ Alpha: 1, Beta: 'x' }, { Alpha: 2, Beta: '=SUM(1,1)' }])
    expect(wb.Sheets['Data']['B3'].t).toBe('s') // formula-looking text stays a string cell
  })
})

describe('sheetYear', () => {
  const { sheetYear } = require('../lib/jobHistory') as typeof import('../lib/jobHistory')
  it('uses a two digit year suffix on the sheet name, else the fallback', () => {
    expect(sheetYear('JAN-26', 2025)).toBe(2026)
    expect(sheetYear('MAR -26', 2025)).toBe(2026)
    expect(sheetYear('May-26', 2025)).toBe(2026)
    expect(sheetYear('JAN', 2025)).toBe(2025)
    expect(sheetYear('JULY', 2026)).toBe(2026)
  })
})

describe('history dates', () => {
  it('drops an impossible date typed in the spreadsheet instead of storing it', () => {
    const rows = [['DATE', 'CLIENT NAME'], ['3036-05-12', 'Typo Ltd'], ['2026-05-12', 'Fine Ltd']]
    const out = parseHistorySheet('regular', 'JAN', rows)
    expect(out.map((r) => r.date)).toEqual([null, '2026-05-12'])
  })
})
