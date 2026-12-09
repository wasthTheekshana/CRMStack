import { useEffect, useState } from 'react'
import { AlertTriangle, Award, Briefcase, Download, FileSpreadsheet, FileText, Info, Layers, Loader2, XCircle, ClipboardList } from 'lucide-react'
import { JobDistributionCard } from '@/components/jobs/JobDistributionCard'
import { KPICard } from '@/components/dashboard/KPICard'
import { toast } from 'sonner'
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
          <h1 className="flex items-center gap-3 text-2xl font-bold"><ClipboardList className="h-7 w-7 text-purple-600" />Job Overview</h1>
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
          {(reds.length > 0 || ambers.length > 0) && (
            <div className="space-y-2">
              {reds.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="alert">
                  <p className="flex items-center gap-2 font-semibold text-red-700"><AlertTriangle className="h-5 w-5" />{reds.length} Urgent {reds.length === 1 ? 'Job' : 'Jobs'}</p>
                  {reds.map((a) => <span key={`${a.leadId}-${a.kind}`} className="border-l border-red-200 pl-6"><b>{a.ref} {a.company}:</b> {a.message}</span>)}
                </div>
              )}
              {ambers.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <p className="font-semibold text-amber-700">{ambers.length} Coming Up</p>
                  {ambers.map((a) => <span key={`${a.leadId}-${a.kind}`} className="border-l border-amber-200 pl-6"><b>{a.ref} {a.company}:</b> {a.message}</span>)}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KPICard title="Jobs" value={data.total} colorScheme="purple" icon={<Briefcase className="h-6 w-6" />} />
            <KPICard title="Quotations Sent" value={conv?.quotationsSent ?? 0} colorScheme="blue" icon={<FileText className="h-6 w-6" />} />
            <KPICard title="Awarded" value={conv?.awarded ?? 0} colorScheme="green" icon={<Award className="h-6 w-6" />} />
            <KPICard title="Lost" value={conv?.lost ?? 0} colorScheme="red" icon={<XCircle className="h-6 w-6" />} />
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="rounded-2xl shadow-sm lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-3 text-lg"><Layers className="h-5 w-5 text-purple-600" />Jobs by Stage</CardTitle>
              </CardHeader>
              <CardContent>
                {stages.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No jobs match these filters.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-muted/60 text-left text-muted-foreground">
                        <th className="rounded-l-lg px-3 py-2 font-medium">#</th>
                        <th className="py-2 font-medium">Stage</th>
                        <th className="py-2 text-center font-medium">Jobs</th>
                        <th className="rounded-r-lg px-3 py-2 text-right font-medium">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stages.map((s, i) => (
                        <tr key={s.stage} className="border-b last:border-0">
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="py-2">{s.stage}</td>
                          <td className="py-2 text-center"><span className="inline-block min-w-8 rounded-full bg-blue-100 px-2.5 py-0.5 font-semibold text-blue-700">{s.count}</span></td>
                          <td className="px-3 py-2 text-right">{s.value === null ? <span className="text-muted-foreground">—</span> : money(s.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Info className="h-3.5 w-3.5" />A dash means you are not permitted to see the value at that stage.</p>
              </CardContent>
            </Card>

            <JobDistributionCard stages={data.stages} total={data.total} className="lg:col-span-2" />
          </div>

          {reports.length > 0 && (
            <Card className="rounded-2xl shadow-sm">
              <CardHeader><CardTitle className="flex items-center gap-3 text-lg"><Download className="h-5 w-5 text-purple-600" />Exports</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                {reports.map((r) => (
                  <div key={r.name} className="inline-flex">
                    <Button variant="outline" size="sm" className="rounded-r-none" disabled={busy !== null} onClick={() => void exportReport(r.name, 'xlsx')}>
                      {busy === `${r.name}.xlsx` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-2 h-4 w-4 text-green-600" />}
                      {r.label} (Excel)
                    </Button>
                    <Button variant="outline" size="sm" className="rounded-l-none border-l-0" disabled={busy !== null} onClick={() => void exportReport(r.name, 'csv')}>
                      {busy === `${r.name}.csv` ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Download className="mr-1 h-3.5 w-3.5" />CSV</>}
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
