import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Download, Loader2, Upload } from 'lucide-react'
import * as XLSX from 'xlsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuthStore } from '@/store/authStore'
import {
  HISTORY_ROLES, downloadHistory, fetchHistory, importHistory, type HistoryRow,
} from '@/services/jobService'
import { ClipboardList as ClipboardListPageIcon } from 'lucide-react'
import { PageTitle } from '@/components/layout/PageTitle'

const money = (n: number | null) => (n === null ? '' : n.toLocaleString('en-LK'))
const YEARS = ['2025', '2026']

/** Read every sheet of an Excel file into plain rows. Dates become YYYY-MM-DD text; trailing empty cells are dropped. */
async function readWorkbook(file: File): Promise<{ name: string; rows: unknown[][] }[]> {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  return wb.SheetNames.map((name) => ({
    name,
    rows: (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }) as unknown[][]).map((row) => {
      const out = row.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c))
      while (out.length && out[out.length - 1] === null) out.pop()
      return out
    }),
  }))
}

/** Read-only job history imported from AES's Excel sheets. Shows past rates, so only price-visible roles see it. */
export function JobHistoryPage() {
  const role = useAuthStore((s) => s.userProfile?.role)
  const [track, setTrack] = useState('all')
  const [year, setYear] = useState('all')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<HistoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [importTrack, setImportTrack] = useState<'regular' | 'special'>('regular')
  const [importYear, setImportYear] = useState('2026')

  const allowed = !!role && HISTORY_ROLES.includes(role)

  const load = useCallback(() => {
    if (!allowed) return
    setLoading(true)
    fetchHistory({ track, year, q })
      .then(setRows)
      .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not load history'))
      .finally(() => setLoading(false))
  }, [allowed, track, year, q])

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [load])

  if (!allowed) {
    return <div className="p-6 text-sm text-muted-foreground">Job history is available to Admin, Controller, Approver and GM.</div>
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const sheets = await readWorkbook(file)
      const r = await importHistory({ track: importTrack, year: Number(importYear), sheets })
      toast.success(`${r.imported} rows imported`)
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const exportXlsx = async () => {
    setBusy(true)
    try { await downloadHistory({ track, year, q }) } catch (e) { toast.error(e instanceof Error ? e.message : 'Export failed') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <PageTitle icon={ClipboardListPageIcon}>Job History</PageTitle>
        <p className="text-sm text-muted-foreground">Past jobs imported from the Excel sheets. Read-only.</p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-6">
          <Select value={track} onValueChange={setTrack}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All jobs</SelectItem>
              <SelectItem value="regular">Regular</SelectItem>
              <SelectItem value="special">Special</SelectItem>
            </SelectContent>
          </Select>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {YEARS.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input className="w-64" placeholder="Search client, reference or job no" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="outline" disabled={busy} onClick={() => void exportXlsx()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Export Excel
          </Button>
        </CardContent>
      </Card>

      {role === 'admin' && (
        <Card>
          <CardHeader><CardTitle className="text-base">Import from Excel</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <Select value={importTrack} onValueChange={(v) => setImportTrack(v as 'regular' | 'special')}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="regular">Regular jobs file</SelectItem>
                <SelectItem value="special">Special jobs file</SelectItem>
              </SelectContent>
            </Select>
            <Input className="w-28" value={importYear} onChange={(e) => setImportYear(e.target.value)} inputMode="numeric" aria-label="Default year" />
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            <Button disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload className="mr-2 h-4 w-4" /> Choose Excel file
            </Button>
            <p className="basis-full text-xs text-muted-foreground">
              One sheet per month. A sheet named like JAN-26 is filed under 2026; other sheets use the year above. Importing again replaces those years for this file type.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          {loading ? (
            <div className="p-6 text-sm text-muted-foreground">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">No history rows. {role === 'admin' ? 'Import an Excel file above.' : 'Ask an admin to import the Excel files.'}</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  {['Date', 'Reference', 'Job no', 'Client', 'Final rate', '1st rate', '2nd rate', 'Source', 'Promoted by', 'Type', 'Company', 'Quoted', 'Confirmation', 'Site code'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="whitespace-nowrap px-3 py-2">{r.date ?? ''}</td>
                    <td className="whitespace-nowrap px-3 py-2">{r.refNo ?? ''}</td>
                    <td className="whitespace-nowrap px-3 py-2">{r.jobNo ?? ''}</td>
                    <td className="min-w-[14rem] px-3 py-2 font-medium">{r.client}</td>
                    <td className="px-3 py-2 text-right">{money(r.finalRate)}</td>
                    <td className="px-3 py-2 text-right">{money(r.rate1)}</td>
                    <td className="px-3 py-2 text-right">{money(r.rate2)}</td>
                    <td className="px-3 py-2">{r.source ?? ''}</td>
                    <td className="px-3 py-2">{r.promotedBy ?? ''}</td>
                    <td className="px-3 py-2">{r.jobType ?? ''}</td>
                    <td className="px-3 py-2">{r.company ?? ''}</td>
                    <td className="px-3 py-2">{r.quotationStatus ?? ''}</td>
                    <td className="px-3 py-2">{r.confirmation ?? ''}</td>
                    <td className="px-3 py-2">{r.siteCode ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      {rows.length >= 5000 && <Badge variant="outline">Showing the first 5,000 rows. Narrow the filters to see the rest.</Badge>}
    </div>
  )
}
