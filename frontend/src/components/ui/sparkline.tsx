import { useId } from 'react'

interface SparklineProps {
  /** Stroke colour, any CSS colour. */
  color: string
  className?: string
}

/**
 * Decorative trend line for stat cards. It carries no data on purpose: the number on the card is the
 * information, the line only gives the card the look of the design.
 */
export function Sparkline({ color, className }: SparklineProps) {
  const id = useId()
  return (
    <svg viewBox="0 0 120 40" className={className} aria-hidden="true" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 34 C 15 28, 22 36, 38 26 S 62 14, 76 22 S 100 6, 120 8 L120 40 L0 40 Z" fill={`url(#${id})`} />
      <path d="M0 34 C 15 28, 22 36, 38 26 S 62 14, 76 22 S 100 6, 120 8" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
