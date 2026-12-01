import { ArrowUpDown, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils/cn'
import {
  PipelineSort,
  SortKey,
  SORT_DIR_LABELS,
  SORT_KEY_LABELS,
  sortFromValue,
  sortLabel,
  sortToValue,
} from '@/lib/utils/pipelineSort'

interface SortMenuProps {
  /** The sort currently in effect */
  value: PipelineSort
  onChange: (sort: PipelineSort) => void
  /** Which workspace-specific date fields exist (created date is always available) */
  available: { submission: boolean; awarded: boolean }
  /** Compact icon button (used in a stage header) instead of the labelled board button */
  compact?: boolean
  title: string
  /** Stage menus only: lets the stage go back to following the whole board */
  onFollowBoard?: () => void
  followingBoard?: boolean
}

export function SortMenu({ value, onChange, available, compact, title, onFollowBoard, followingBoard }: SortMenuProps) {
  const keys = (['submission', 'awarded', 'created'] as Exclude<SortKey, 'default'>[]).filter(
    k => k === 'created' || available[k]
  )
  const active = value.key !== 'default'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-6 w-6', active && !followingBoard && 'text-primary bg-primary/10')}
            title={`${title} (${sortLabel(value)})`}
            aria-label={title}
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Button variant="outline" size="sm" className={cn('gap-2', active && 'border-primary text-primary')} title={title}>
            <ArrowUpDown className="h-4 w-4" />
            <span className="hidden sm:inline">Sort: {sortLabel(value)}</span>
            <span className="sm:hidden">Sort</span>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? 'end' : 'start'} className="w-56">
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        {onFollowBoard && (
          <DropdownMenuItem onSelect={onFollowBoard} className="gap-2">
            <Check className={cn('h-3.5 w-3.5', followingBoard ? 'opacity-100' : 'opacity-0')} />
            Same as all stages
          </DropdownMenuItem>
        )}
        <DropdownMenuRadioGroup
          value={onFollowBoard && followingBoard ? '' : sortToValue(value)}
          onValueChange={v => onChange(sortFromValue(v))}
        >
          <DropdownMenuRadioItem value="default">Default order</DropdownMenuRadioItem>
          {keys.map(key => (
            <div key={key}>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                {SORT_KEY_LABELS[key]}
              </DropdownMenuLabel>
              {(['desc', 'asc'] as const).map(dir => (
                <DropdownMenuRadioItem key={dir} value={`${key}:${dir}`}>
                  {SORT_DIR_LABELS[dir]}
                </DropdownMenuRadioItem>
              ))}
            </div>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
