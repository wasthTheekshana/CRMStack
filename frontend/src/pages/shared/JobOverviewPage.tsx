import { useEffect, useState } from 'react'
import { AlertTriangle, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuthStore } from '@/store/authStore'
import {
  DIVISIONS, REPORTS, downloadReport, fetchOverview,
  type JobOverview, type ReportName,
} from '@/services/jobService'

const ALL = 'all'
const money = (n: number) => `LKR ${n.toLocaleString('en-LK')}`

export function JobOverviewPage() {
  const role = useAuthStore((s) => s.userProfile?.role)
  const [track, setTrack]       = useState(ALL)
  const [division, setDivision] = useState(ALL)
  const [omId, setOmId]         = useState(ALL)
  const [stage, setStage]       = useState(ALL)
  const [status, setStatus]     = useState(ALL)
  const [from, setFrom]         = useState('')
  const [to, setTo]             = useState('')
  // The filter choices come from the first (unfiltered) answer, so picking one does not shrink the others.
  const [options, setOptions]   = useState<{ statuses: string[]; oms: JobOverview['operationManagers']; stages: string[] } | null>(null)
  const [data, setData]         = useState<JobOverview | null>(null)
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState<string | null>(null)
  const [busy, setBusy]         = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setLoading(true)
    const pick = (v: string) => (v === ALL || v === '' ? undefined : v)
    fetchOverview({
      track: pick(track), division: pick(division), omId: pick(omId), stage: pick(stage), status: pick(status),
      from: pick(from), to: pick(to),
    })
      .then((d) => {
        if (!live) return
        setData(d); setError(null)
        setOptions((o) => o ?? { statuses: d.statuses, oms: d.operationManagers, stages: d.stages.map((s) => s.stage) })
      })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : 'Could not load the overview') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [track, division, omId, stage, status, from, to])

  const filtered = [track, division, omId, stage, status].some((v) => v !== ALL) || from !== '' || to !== ''
  const clearFilters = () => {
    setTrack(ALL); setDivision(ALL); setOmId(ALL); setStage(ALL); setStatus(ALL); setFrom(''); setTo('')
  }

  const exportReport = async (name: ReportName, format: 'csv' | 'xlsx' = 'csv') => {
    setBusy(`${name}.${format}`)
    try { await downloadReport(name, format) } catch (e) { toast.error(e instanceof Error ? e.message : 'Export failed') } finally { setBusy(null) }
  }

  const reports = REPORTS.filter((r) => role && r.roles.includes(role))
  const stages = data?.stages.filter((s) => s.count > 0) ?? []
  const reds = data?.alerts.filter((a) => a.severity === 'red') ?? []
  const ambers = data?.alerts.filter((a) => a.severity === 'amber') ?? []
  const conv = data?.conversion

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Job Overview</h1>
          <p className="text-sm text-muted-foreground">Where every job stands, and what needs attention.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={track} onValueChange={setTrack}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All tracks</SelectItem>
              <SelectItem value="regular">Regular</SelectItem>
              <SelectItem value="special">Special</SelectItem>
              <SelectItem value="petty">Pest Control</SelectItem>
            </SelectContent>
          </Select>
          <Select value={division} onValueChange={setDivision}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All divisions</SelectItem>
              {DIVISIONS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2" aria-label="Filters">
        {role !== 'om' && (options?.oms.length ?? 0) > 0 && (
          <Select value={omId} onValueChange={setOmId}>
            <SelectTrigger className="w-48" aria-label="Operation Manager"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Operation Managers</SelectItem>
              {options?.oms.map((o) => <SelectItem key={o.id} value={o.id}>{o.displayName}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={stage} onValueChange={setStage}>
          <SelectTrigger className="w-48" aria-label="Stage"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All stages</SelectItem>
            {options?.stages.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-52" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {options?.statuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="text-xs text-muted-foreground">Logged from
          <Input type="date" className="mt-1 w-40" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-xs text-muted-foreground">to
          <Input type="date" className="mt-1 w-40" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
        {filtered && <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading && !data && <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>}

      {data && (
        <>
          {reds.length > 0 && (
            <div className="rounded-md border border-red-300 bg-red-50 p-3 text-red-900" role="alert">
              <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />{reds.length} urgent</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {reds.map((a) => <li key={`${a.leadId}-${a.kind}`}><b>{a.ref}</b> {a.company}: {a.message}</li>)}
              </ul>
            </div>
          )}
          {ambers.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <p className="font-semibold">{ambers.length} coming up</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {ambers.map((a) => <li key={`${a.leadId}-${a.kind}`}><b>{a.ref}</b> {a.company}: {a.message}</li>)}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card><CardHeader className="pb-1"><CardTitle className="text-sm text-muted-foreground">Jobs</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{data.total}</CardContent></Card>
            <Card><CardHeader className="pb-1"><CardTitle className="text-sm text-muted-foreground">Quotations sent</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{conv?.quotationsSent}</CardContent></Card>
            <Card><CardHeader className="pb-1"><CardTitle className="text-sm text-muted-foreground">Awarded</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{conv?.awarded}</CardContent></Card>
            <Card><CardHeader className="pb-1"><CardTitle className="text-sm text-muted-foreground">Lost</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{conv?.lost}</CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Jobs by stage</CardTitle></CardHeader>
            <CardContent>
              {stages.length === 0 ? (
                <p className="text-sm text-muted-foreground">No jobs match these filters.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-1">Stage</th><th>Jobs</th><th className="text-right">Value</th></tr></thead>
                  <tbody>
                    {stages.map((s) => (
                      <tr key={s.stage} className="border-t">
                        <td className="py-1.5">{s.stage}</td>
                        <td><Badge variant="secondary">{s.count}</Badge></td>
                        <td className="text-right">{s.value === null ? <span className="text-muted-foreground">—</span> : money(s.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-xs text-muted-foreground">A dash means you are not permitted to see the value at that stage.</p>
            </CardContent>
          </Card>

          {reports.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Exports</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {reports.map((r) => (
                  <div key={r.name} className="inline-flex">
                    <Button variant="outline" size="sm" className="rounded-r-none" disabled={busy !== null} onClick={() => void exportReport(r.name, 'xlsx')}>
                      {busy === `${r.name}.xlsx` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                      {r.label} (Excel)
                    </Button>
                    <Button variant="outline" size="sm" className="rounded-l-none border-l-0" disabled={busy !== null} onClick={() => void exportReport(r.name, 'csv')}>
                      {busy === `${r.name}.csv` ? <Loader2 className="h-4 w-4 animate-spin" /> : 'CSV'}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
