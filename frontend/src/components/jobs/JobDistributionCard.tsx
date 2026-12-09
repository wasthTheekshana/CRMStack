import { BarChart3 } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { StageSummary } from '@/services/jobService'

const DONUT_COLORS = ['#3b82f6', '#8b5cf6', '#22c55e', '#f97316', '#ef4444', '#c4b5fd']

interface Props {
  stages: StageSummary[]
  total: number
  className?: string
}

/** Donut of jobs per stage: the five biggest stages, everything else grouped as "Others". */
export function JobDistributionCard({ stages, total, className }: Props) {
  const ranked = stages.filter((s) => s.count > 0).sort((a, b) => b.count - a.count)
  const rest = ranked.slice(5).reduce((n, s) => n + s.count, 0)
  const distribution = [
    ...ranked.slice(0, 5).map((s) => ({ stage: s.stage, count: s.count })),
    ...(rest > 0 ? [{ stage: 'Others', count: rest }] : []),
  ]

  return (
    <Card className={`rounded-2xl shadow-sm ${className ?? ''}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-3 text-lg"><BarChart3 className="h-5 w-5 text-purple-600" />Job Distribution</CardTitle>
      </CardHeader>
      <CardContent>
        {distribution.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs match these filters.</p>
        ) : (
          <div className="flex flex-col items-center gap-4 xl:flex-row">
            <div className="relative h-44 w-44 flex-shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={distribution} dataKey="count" nameKey="stage" innerRadius="62%" outerRadius="100%" paddingAngle={1} stroke="none">
                    {distribution.map((d, i) => <Cell key={d.stage} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold">{total}</span>
                <span className="text-xs text-muted-foreground">Jobs</span>
              </div>
            </div>
            <ul className="w-full space-y-1.5 text-sm">
              {distribution.map((d, i) => (
                <li key={d.stage} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                  <span className="flex-1 truncate">{d.stage}</span>
                  <b>{d.count}</b>
                  <span className="w-14 text-right text-muted-foreground">({((d.count / total) * 100).toFixed(1)}%)</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
