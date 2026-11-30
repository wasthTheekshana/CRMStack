import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils/cn'

interface DateInputProps {
  /** ISO date string (YYYY-MM-DD) or '' */
  value: string
  /** Called with an ISO date string (YYYY-MM-DD), or '' when cleared / incomplete / invalid */
  onChange: (value: string) => void
  min?: string
  max?: string
  disabled?: boolean
  id?: string
  className?: string
  'aria-label'?: string
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function isoToDmy(iso: string): string {
  const m = ISO_RE.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** "DD/MM/YYYY" -> "YYYY-MM-DD", or null when it is not a real calendar date. */
function dmyToIso(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
  if (!m) return null
  const [, dd, mm, yyyy] = m
  const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd))
  const real = d.getFullYear() === Number(yyyy) && d.getMonth() === Number(mm) - 1 && d.getDate() === Number(dd)
  return real ? `${yyyy}-${mm}-${dd}` : null
}

/** Keep digits only and insert the slashes as the user types: 27112026 -> 27/11/2026 */
function maskDmy(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/**
 * Date field that always shows and accepts DD/MM/YYYY, whatever the browser's language is
 * (a native <input type="date"> follows the OS locale and cannot be forced). The calendar
 * button opens the native picker. The value stays an ISO string, so nothing else changes.
 */
export function DateInput({ value, onChange, min, max, disabled, id, className, ...rest }: DateInputProps) {
  const [text, setText] = useState(() => isoToDmy(value))
  const [invalid, setInvalid] = useState(false)
  const lastEmitted = useRef(value)
  const pickerRef = useRef<HTMLInputElement>(null)

  // Follow outside changes (form reset, saved value loaded, "today" default) but not our own typing.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value
      setText(isoToDmy(value))
      setInvalid(false)
    }
  }, [value])

  const emit = (iso: string) => {
    lastEmitted.current = iso
    onChange(iso)
  }

  const handleText = (raw: string) => {
    const masked = maskDmy(raw)
    setText(masked)
    if (masked === '') { setInvalid(false); emit(''); return }
    if (masked.length < 10) { setInvalid(false); emit(''); return }
    const iso = dmyToIso(masked)
    const outOfRange = !!iso && ((!!min && iso < min) || (!!max && iso > max))
    if (!iso || outOfRange) { setInvalid(true); emit(''); return }
    setInvalid(false)
    emit(iso)
  }

  const openPicker = () => {
    const el = pickerRef.current
    if (!el || disabled) return
    if (typeof el.showPicker === 'function') el.showPicker()
    else el.focus()
  }

  return (
    <div className="relative">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        value={text}
        disabled={disabled}
        aria-label={rest['aria-label']}
        aria-invalid={invalid || undefined}
        onChange={e => handleText(e.target.value)}
        className={cn('pr-9', invalid && 'border-destructive focus-visible:ring-destructive', className)}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={openPicker}
        aria-label="Open calendar"
        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground disabled:opacity-50"
      >
        <CalendarDays className="h-4 w-4" />
      </button>
      {/* Native picker, hidden: only used for its calendar popup */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        min={min}
        max={max}
        value={value}
        onChange={e => { if (e.target.value) { setText(isoToDmy(e.target.value)); setInvalid(false); emit(e.target.value) } }}
        className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
      />
    </div>
  )
}
