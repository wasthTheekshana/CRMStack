import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { fetchOverview, type JobAlert } from '@/services/jobService'

const SHOWN = 5

/**
 * Red alerts (stalled quotations, expired agreements, overdue jobs) across the top of the main dashboard,
 * limited to what the signed-in role is told about. Renders nothing when there is nothing urgent.
 */
export function UrgentAlertsBanner() {
  const [reds, setReds] = useState<JobAlert[]>([])

  useEffect(() => {
    let live = true
    fetchOverview()
      .then((d) => { if (live) setReds(d.alerts.filter((a) => a.severity === 'red')) })
      .catch(() => { /* the dashboard still works without the banner */ })
    return () => { live = false }
  }, [])

  if (reds.length === 0) return null
  return (
    <div className="mb-4 rounded-md border border-red-300 bg-red-50 p-3 text-red-900" role="alert">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        {reds.length} urgent {reds.length === 1 ? 'alert' : 'alerts'}
      </p>
      <ul className="mt-1 space-y-0.5 text-sm">
        {reds.slice(0, SHOWN).map((a) => (
          <li key={`${a.leadId}-${a.kind}`}><b>{a.ref}</b> {a.company}: {a.message}</li>
        ))}
      </ul>
      <p className="mt-1 text-sm">
        {reds.length > SHOWN && <span>and {reds.length - SHOWN} more. </span>}
        <Link to="/job-overview" className="font-medium underline">Open Job Overview</Link>
      </p>
    </div>
  )
}
