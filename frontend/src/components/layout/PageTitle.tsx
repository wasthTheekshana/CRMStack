import type { LucideIcon } from 'lucide-react'

interface PageTitleProps {
  icon: LucideIcon
  children: React.ReactNode
}

/** Page heading with the coloured icon used on every screen. */
export function PageTitle({ icon: Icon, children }: PageTitleProps) {
  return (
    <h1 className="flex items-center gap-3 text-xl md:text-2xl font-bold">
      <Icon className="h-6 w-6 md:h-7 md:w-7 flex-shrink-0 text-blue-600" aria-hidden="true" />
      {children}
    </h1>
  )
}
