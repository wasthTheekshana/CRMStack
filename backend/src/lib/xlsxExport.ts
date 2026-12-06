import * as XLSX from 'xlsx'

export interface XlsxColumn { key: string; label: string }

/** Build an .xlsx workbook (one sheet). Text is written as string cells, so a value like "=SUM(1,1)" is never evaluated. */
export function toXlsxBuffer(columns: XlsxColumn[], rows: Record<string, unknown>[], sheetName = 'Sheet1'): Buffer {
  const aoa: unknown[][] = [columns.map((c) => c.label)]
  for (const r of rows) aoa.push(columns.map((c) => (r[c.key] === undefined ? null : r[c.key])))
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = columns.map((c) => ({ wch: Math.min(40, Math.max(12, c.label.length + 2)) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31))
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}
