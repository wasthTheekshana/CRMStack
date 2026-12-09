import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ClipboardList, ExternalLink, X } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { JobDistributionCard } from '@/components/jobs/JobDistributionCard'
import { fetchOverview, type JobOverview } from '@/services/jobService'

const SHOWN_ALERTS = 5
const SHOWN_STAGES = 6

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`rounded-lg border px-3 py-1.5 text-sm ${className}`}>{children}</span>
}

/**
 * Job Overview summary on the main dashboard, so the numbers and the urgent items are seen the moment
 * the user signs in. Limited to what the signed-in role may see. Renders nothing when there are no jobs.
 */
export function JobOverviewCard() {
  const [data, setData] = useState<JobOverview | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    let live = true
    fetchOverview()
      .then((d) => { if (live) setData(d) })
      .catch(() => { /* the dashboard still works without the card */ })
    return () => { live = false }
  }, [])

  if (!data || data.total === 0) return null

  const reds = data.alerts.filter((a) => a.severity === 'red')
  const ambers = data.alerts.filter((a) => a.severity === 'amber')
  const stages = data.stages.filter((s) => s.count > 0).slice(0, SHOWN_STAGES)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
    <Card className="rounded-2xl shadow-sm lg:col-span-2" aria-label="Job overview">
      <CardContent className="space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-4">
            <h2 className="flex items-center gap-3 text-xl font-bold">
              <ClipboardList className="h-6 w-6 text-blue-600" aria-hidden="true" />
              Job Overview
            </h2>
            <div className="flex flex-wrap gap-2">
              <Chip className="border-slate-200 bg-slate-50"><b>{data.total}</b> Jobs</Chip>
              <Chip className="border-red-200 bg-red-50 text-red-700"><b>{reds.length}</b> Urgent</Chip>
              <Chip className="border-amber-200 bg-amber-50 text-amber-700"><b>{ambers.length}</b> To Watch</Chip>
              <Chip className="border-blue-200 bg-blue-50 text-blue-700">Quotations Sent <b>{data.conversion.quotationsSent}</b></Chip>
              <Chip className="border-green-200 bg-green-50 text-green-700">Awarded <b>{data.conversion.awarded}</b></Chip>
              <Chip className="border-slate-200 bg-slate-50">Lost <b>{data.conversion.lost}</b></Chip>
            </div>
          </div>
          <Link
            to="/job-overview"
            className="inline-flex flex-shrink-0 items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 shadow-sm hover:bg-blue-50"
          >
            Open Job Overview <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {stages.length > 0 && (
          <div className="flex flex-wrap gap-y-1 text-sm text-muted-foreground">
            {stages.map((s, i) => (
              <span key={s.stage} className={i > 0 ? 'ml-4 border-l pl-4' : ''}>
                {s.stage}: <b className="text-foreground">{s.count}</b>
              </span>
            ))}
          </div>
        )}

        {reds.length > 0 && !dismissed && (
          <div className="relative rounded-xl border border-red-200 bg-red-50 p-4 text-red-900" role="alert">
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Hide urgent alerts"
              className="absolute right-3 top-3 rounded p-1 text-red-700 hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
            <p className="flex items-center gap-2 font-semibold text-red-700">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              {reds.length} Urgent {reds.length === 1 ? 'Alert' : 'Alerts'}
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-sm marker:text-red-500">
              {reds.slice(0, SHOWN_ALERTS).map((a) => (
                <li key={`${a.leadId}-${a.kind}`}><b>{a.ref} {a.company}:</b> {a.message}</li>
              ))}
            </ul>
            {reds.length > SHOWN_ALERTS && <p className="mt-1 text-sm">and {reds.length - SHOWN_ALERTS} more.</p>}
          </div>
        )}
      </CardContent>
    </Card>
    <JobDistributionCard stages={data.stages} total={data.total} />
    </div>
  )
}
