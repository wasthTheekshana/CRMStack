import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  Kanban,
  BarChart3,
  Users,
  Building2,
  FileText,
  GitCompare,
  UserCog,
  Settings,
  ChevronLeft,
  ChevronRight,
  X,
  Target,
  CalendarRange,
  Trash2,
  Activity,
  ScrollText,
  ClipboardList,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { useAuthStore, useIsAdmin } from '@/store/authStore'
import { useDashboardStore } from '@/store/dashboardStore'
import { useBranding } from '@/store/tenantStore'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  isMobile?: boolean
  onCloseMobile?: () => void
}

interface NavItemProps {
  to: string
  icon: React.ReactNode
  label: string
  collapsed: boolean
  onClick?: () => void
}

function NavItem({ to, icon, label, collapsed, onClick }: NavItemProps) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors',
          'active:scale-[0.98]',
          isActive
            ? 'bg-blue-600 text-white shadow-md shadow-blue-900/30 hover:bg-blue-600'
            : 'text-slate-300 hover:bg-white/10 hover:text-white'
        )
      }
    >
      {icon}
      {!collapsed && <span className="font-medium">{label}</span>}
    </NavLink>
  )
}

export function Sidebar({ collapsed, onToggle, isMobile, onCloseMobile }: SidebarProps) {
  const isAdmin = useIsAdmin()
  const { userProfile } = useAuthStore()
  const { settings } = useDashboardStore()
  const branding = useBranding()
  const companyName = branding.companyName || 'CRM STACK'
  const companyLetter = companyName.charAt(0).toUpperCase()
  const logoUrl = branding.logoUrl || '/crmstack_logo.png'

  // Check navigation visibility from settings
  const showSalesTargets = settings.navigation?.salesTargets !== false
  const showQuarterlyTargets = settings.navigation?.quarterlyTargets !== false

  const mainNavItems = [
    {
      to: '/',
      icon: <LayoutDashboard className="h-5 w-5 flex-shrink-0" />,
      label: 'Dashboard',
    },
    {
      to: '/pipeline',
      icon: <Kanban className="h-5 w-5 flex-shrink-0" />,
      label: 'Pipeline',
    },
    {
      to: '/analytics',
      icon: <BarChart3 className="h-5 w-5 flex-shrink-0" />,
      label: 'Analytics',
    },
    {
      to: '/leads',
      icon: <Users className="h-5 w-5 flex-shrink-0" />,
      label: 'Jobs',
    },
    {
      to: '/companies',
      icon: <Building2 className="h-5 w-5 flex-shrink-0" />,
      label: 'Companies',
    },
    {
      to: '/contacts',
      icon: <Users className="h-5 w-5 flex-shrink-0" />,
      label: 'Contacts',
    },
    {
      to: '/job-overview',
      icon: <ClipboardList className="h-5 w-5 flex-shrink-0" />,
      label: 'Job Overview',
    },
    // Past rates: only the roles that may see prices.
    ...(['admin', 'controller', 'approver', 'gm'].includes(userProfile?.role ?? '') ? [{
      to: '/job-history',
      icon: <ClipboardList className="h-5 w-5 flex-shrink-0" />,
      label: 'Job History',
    }] : []),
    {
      to: '/reports',
      icon: <FileText className="h-5 w-5 flex-shrink-0" />,
      label: 'Reports',
    },
    // Conditionally show Sales Targets
    ...(showSalesTargets ? [{
      to: '/targets',
      icon: <Target className="h-5 w-5 flex-shrink-0" />,
      label: 'Sales Targets',
    }] : []),
    {
      to: '/deleted-leads',
      icon: <Trash2 className="h-5 w-5 flex-shrink-0" />,
      label: 'Deleted & Inactive',
    },
  ]

  const adminNavItems = [
    {
      to: '/team-activity',
      icon: <Activity className="h-5 w-5 flex-shrink-0" />,
      label: 'Team Activity',
    },
    {
      to: '/rep-comparison',
      icon: <GitCompare className="h-5 w-5 flex-shrink-0" />,
      label: 'Rep Comparison',
    },
    // Conditionally show Quarterly Targets
    ...(showQuarterlyTargets ? [{
      to: '/quarterly-targets',
      icon: <CalendarRange className="h-5 w-5 flex-shrink-0" />,
      label: 'Quarterly Targets',
    }] : []),
    {
      to: '/team-management',
      icon: <UserCog className="h-5 w-5 flex-shrink-0" />,
      label: 'Team Management',
    },
    {
      to: '/workspace-settings',
      icon: <Settings className="h-5 w-5 flex-shrink-0" />,
      label: 'Workspace Settings',
    },
    {
      to: '/audit-log',
      icon: <ScrollText className="h-5 w-5 flex-shrink-0" />,
      label: 'Audit Log',
    },
  ]

  // On mobile, always show full sidebar (not collapsed)
  const showLabels = isMobile || !collapsed

  return (
    <aside
      className={cn(
        'h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 text-slate-300 border-r border-white/5 flex flex-col',
        isMobile ? 'w-72' : collapsed ? 'w-16' : 'w-64',
        'transition-all duration-300'
      )}
    >
      {/* Logo */}
      <div className="flex items-center justify-between h-16 px-4 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 flex-shrink-0 flex items-center justify-center">
            <img
              src={logoUrl}
              alt={companyName}
              className="h-8 w-8 object-contain"
              onError={(e) => {
                const target = e.currentTarget
                target.style.display = 'none'
                const parent = target.parentElement!
                // Build the fallback badge with DOM APIs (textContent) instead of
                // innerHTML so the company name can never inject markup.
                parent.replaceChildren()
                const badge = document.createElement('div')
                badge.className = 'h-8 w-8 rounded-lg bg-primary flex items-center justify-center'
                const letter = document.createElement('span')
                letter.className = 'text-lg font-bold text-white'
                letter.textContent = companyLetter
                badge.appendChild(letter)
                parent.appendChild(badge)
              }}
            />
          </div>
          {showLabels && (
            <span className="text-xl font-bold tracking-wide text-white">{companyName}</span>
          )}
        </div>
        {/* Mobile close button */}
        {isMobile && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onCloseMobile}
            className="md:hidden text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </Button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {mainNavItems.map((item) => (
          <NavItem
            key={item.to}
            collapsed={!showLabels}
            onClick={isMobile ? onCloseMobile : undefined}
            {...item}
          />
        ))}

        {isAdmin && (
          <>
            <Separator className="my-4 bg-white/10" />
            <div className={cn('px-3 py-1', !showLabels && 'sr-only')}>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Admin
              </span>
            </div>
            {adminNavItems.map((item) => (
              <NavItem
                key={item.to}
                collapsed={!showLabels}
                onClick={isMobile ? onCloseMobile : undefined}
                {...item}
              />
            ))}
          </>
        )}
      </nav>

      {/* User info */}
      <div className="p-3 border-t border-white/10">
        {showLabels && userProfile && (
          <div className="mb-3 flex items-center gap-3 rounded-xl bg-white/5 p-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-blue-600 font-semibold text-white">
              {userProfile.displayName?.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{userProfile.displayName}</p>
              <p className="text-xs capitalize text-slate-400">{userProfile.role}</p>
            </div>
          </div>
        )}
        {/* Only show collapse toggle on desktop */}
        {!isMobile && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggle}
            className="w-full flex items-center justify-center text-slate-400 hover:bg-white/10 hover:text-white"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </Button>
        )}
      </div>
    </aside>
  )
}
