/**
 * Read-only job history imported from AES's Excel sheets (Regular 2026, Special 2025). Pure.
 * The files have title rows above a header row, one sheet per month, and slightly different columns
 * for Regular and Special jobs, so columns are located by header name.
 */
import { DEFAULT_LOOKUP_LISTS } from './lookupLists'

export type HistoryTrack = 'regular' | 'special'

export interface HistoryRecord {
  track: HistoryTrack
  sheet: string
  rowNo: number
  date: string | null
  refNo: string | null
  inqNo: string | null
  jobNo: string | null
  client: string
  finalRate: number | null
  rate1: number | null
  rate2: number | null
  source: string | null
  promotedBy: string | null
  jobType: string | null
  company: string | null
  quotationStatus: string | null
  opm: string | null
  confirmation: string | null
  siteCode: string | null
  comments: string | null
}

const MAX_TEXT = 500
const key = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

type Field = keyof HistoryRecord
function fieldOf(header: unknown): Field | null {
  const k = key(header)
  if (!k) return null
  if (k === 'DATE') return 'date'
  if (k === 'REFERENCENO') return 'refNo'
  if (k === 'INQNO') return 'inqNo'
  if (k === 'JOBNO') return 'jobNo'
  if (k === 'CLIENTNAME') return 'client'
  if (k === 'FINALRATE') return 'finalRate'
  if (k.startsWith('AMOUNT') && k.includes('1ST')) return 'rate1'
  if (k.startsWith('AMOUNT') && k.includes('2ND')) return 'rate2'
  if (k === 'INQUIRYSOURCE') return 'source'
  if (k === 'JOBPROMOTEDBY') return 'promotedBy'
  if (k === 'TYPEOFJOB') return 'jobType'
  if (k.startsWith('COMPANY')) return 'company'
  if (k === 'QUOTATIONSTATUS') return 'quotationStatus'
  if (k === 'OPM') return 'opm'
  if (k === 'JOBCONFIRMATION') return 'confirmation'
  if (k === 'SITECODENO') return 'siteCode'
  if (k === 'SPECIALCOMMENTS') return 'comments'
  return null
}

function text(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  const s = String(v).trim()
  return s ? s.slice(0, MAX_TEXT) : null
}

function amount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null
  if (typeof v !== 'string') return null
  const n = Number(v.replace(/[,\s]/g, ''))
  return Number.isFinite(n) && n >= 0 && v.trim() !== '' ? n : null
}

function isoDate(v: unknown): string | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10)
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim())) {
    // The sheets contain typos such as a date in the year 3036; keep only plausible years.
    const y = Number(v.trim().slice(0, 4))
    return y >= 2000 && y <= 2100 ? v.trim().slice(0, 10) : null
  }
  return null
}

export function parseHistorySheet(track: HistoryTrack, sheet: string, rows: unknown[][]): HistoryRecord[] {
  const headerAt = rows.slice(0, 20).findIndex((r) => Array.isArray(r) && r.some((c) => key(c) === 'CLIENTNAME'))
  if (headerAt < 0) return []
  const cols = new Map<number, Field>()
  rows[headerAt].forEach((h, i) => { const f = fieldOf(h); if (f && ![...cols.values()].includes(f)) cols.set(i, f) })

  const out: HistoryRecord[] = []
  for (let i = headerAt + 1; i < rows.length; i++) {
    const row = rows[i]
    if (!Array.isArray(row)) continue
    const rec: Record<string, unknown> = {}
    for (const [idx, f] of cols) rec[f] = row[idx]
    const client = text(rec.client)
    if (!client || key(client) === 'CLIENTNAME') continue
    out.push({
      track, sheet: sheet.slice(0, 40), rowNo: i + 1, date: isoDate(rec.date),
      refNo: text(rec.refNo), inqNo: text(rec.inqNo), jobNo: text(rec.jobNo), client,
      finalRate: amount(rec.finalRate), rate1: amount(rec.rate1), rate2: amount(rec.rate2),
      source: text(rec.source), promotedBy: text(rec.promotedBy), jobType: text(rec.jobType), company: text(rec.company),
      quotationStatus: text(rec.quotationStatus), opm: text(rec.opm), confirmation: text(rec.confirmation),
      siteCode: text(rec.siteCode), comments: text(rec.comments),
    })
  }
  return out
}

// How the sheets spell each source, keyed by letters and digits only, mapped to the dropdown names.
const SOURCE_SPELLINGS: Record<string, string> = {
  PERSONAL: 'Personal Contact', PERSONALCONTACT: 'Personal Contact',
  DIRECTCALL: 'Direct Call', CALL: 'Direct Call', PHONE: 'Direct Call',
  EMAIL: 'Email', DIRECTMAIL: 'Email', DIRECTEMAIL: 'Email', MAIL: 'Email',
  FB: 'Facebook', FACEBOOK: 'Facebook', INSTA: 'Instagram', INSTAGRAM: 'Instagram', IG: 'Instagram',
  BNI: 'BNI', MESSENGER: 'Messenger', OFFICE: 'Office', TENDER: 'Tender',
  CUSTOMERINQUIRY: 'Customer Inquiry', CUSTOMERINQURY: 'Customer Inquiry', CUSTOMER: 'Customer Inquiry', FMI: 'FMI',
  KAPRUKA: 'Kapruka', INVOICINGONLY: 'Invoicing only',
}

/**
 * An imported inquiry source written the way AES's dropdown names it. Special has "Direct Email", Regular has
 * "Email". A name that matches nothing is kept as written so no information is lost.
 */
export function mapHistorySource(raw: string | null | undefined, track: HistoryTrack): string | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  const mapped = SOURCE_SPELLINGS[key(s)]
  if (!mapped) return s
  const list = track === 'regular' ? DEFAULT_LOOKUP_LISTS.regularInquirySources : DEFAULT_LOOKUP_LISTS.inquirySources
  if (list.some((i) => i.name === mapped)) return mapped
  return mapped === 'Email' ? 'Direct Email' : s
}

/** The year a sheet belongs to: a trailing two digit year in its name ("JAN-26"), otherwise the file's default year. */
export function sheetYear(name: string, fallback: number): number {
  const m = /-\s*(\d{2})\s*$/.exec(name.trim())
  return m ? 2000 + Number(m[1]) : fallback
}
