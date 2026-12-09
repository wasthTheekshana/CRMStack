import { TrendingUp, TrendingDown } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Sparkline } from '@/components/ui/sparkline'
import { cn } from '@/lib/utils/cn'

interface KPICardProps {
  title: string
  value: string | number
  subtitle?: string
  delta?: number
  icon?: React.ReactNode
  colorScheme?: 'blue' | 'green' | 'purple' | 'orange' | 'red'
  className?: string
}

const colorSchemes = {
  blue: 'bg-gradient-to-br from-blue-50 to-sky-100/70 border-blue-200',
  green: 'bg-gradient-to-br from-green-50 to-emerald-100/70 border-green-200',
  purple: 'bg-gradient-to-br from-purple-50 to-violet-100/70 border-purple-200',
  orange: 'bg-gradient-to-br from-orange-50 to-amber-100/70 border-orange-200',
  red: 'bg-gradient-to-br from-red-50 to-rose-100/70 border-red-200',
}

const iconColors = {
  blue: 'bg-blue-100 text-blue-600',
  green: 'bg-green-100 text-green-600',
  purple: 'bg-purple-100 text-purple-600',
  orange: 'bg-orange-100 text-orange-600',
  red: 'bg-red-100 text-red-600',
}

const lineColors = {
  blue: '#3b82f6',
  green: '#22c55e',
  purple: '#8b5cf6',
  orange: '#f97316',
  red: '#ef4444',
}

export function KPICard({
  title,
  value,
  subtitle,
  delta,
  icon,
  colorScheme = 'blue',
  className,
}: KPICardProps) {
  const isPositive = delta !== undefined && delta >= 0

  return (
    <Card className={cn('relative overflow-hidden border shadow-sm', colorSchemes[colorScheme], className)}>
      <Sparkline
        color={lineColors[colorScheme]}
        className="pointer-events-none absolute bottom-0 right-0 h-12 w-2/5 opacity-80"
      />
      <CardContent className="relative p-3 md:p-4 lg:p-5">
        <div className="flex items-start gap-3">
          {icon && (
            <div className={cn('p-2 md:p-3 rounded-xl flex-shrink-0 shadow-sm', iconColors[colorScheme])}>
              {icon}
            </div>
          )}
          <div className="space-y-0.5 md:space-y-1 min-w-0 flex-1">
            <p className="text-xs md:text-sm font-medium text-slate-600 truncate">
              {title}
            </p>
            <p className="text-xl md:text-2xl lg:text-3xl font-bold text-slate-900 break-all leading-tight">
              {value}
            </p>
            {subtitle && (
              <p className="text-xs md:text-sm text-slate-500">
                {subtitle}
              </p>
            )}
            {delta !== undefined && (
              <div
                className={cn(
                  'flex items-center gap-1 text-xs md:text-sm font-medium',
                  isPositive ? 'text-green-600' : 'text-red-600'
                )}
              >
                {isPositive ? (
                  <TrendingUp className="h-3 w-3 md:h-4 md:w-4" />
                ) : (
                  <TrendingDown className="h-3 w-3 md:h-4 md:w-4" />
                )}
                <span>
                  {isPositive ? '+' : ''}
                  {delta.toFixed(1)}%
                </span>
                <span className="text-muted-foreground font-normal hidden sm:inline">
                  vs last month
                </span>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

