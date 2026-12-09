import { useState } from 'react'
import { LogOut, Menu, Settings, Key, Search, ChevronDown } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuthStore } from '@/store/authStore'
import { Badge } from '@/components/ui/badge'
import { NotificationBell } from '@/components/notifications/NotificationBell'

interface HeaderProps {
  title?: string
  onMenuClick?: () => void
  showMenuButton?: boolean
}

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard', '/pipeline': 'Pipeline', '/analytics': 'Analytics', '/leads': 'Jobs',
  '/companies': 'Companies', '/contacts': 'Contacts', '/job-overview': 'Job Overview',
  '/job-history': 'Job History', '/reports': 'Reports', '/targets': 'Sales Targets',
  '/deleted-leads': 'Deleted & Inactive', '/team-activity': 'Team Activity',
  '/rep-comparison': 'Rep Comparison', '/quarterly-targets': 'Quarterly Targets',
  '/team-management': 'Team Management', '/workspace-settings': 'Workspace Settings',
  '/audit-log': 'Audit Log', '/profile': 'Profile',
}

export function Header({ title, onMenuClick, showMenuButton }: HeaderProps) {
  const { userProfile, logout } = useAuthStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const pageTitle = title || PAGE_TITLES[pathname] || 'Dashboard'
  const [query, setQuery] = useState('')

  const runSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    navigate(q ? `/leads?q=${encodeURIComponent(q)}` : '/leads')
  }

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  // Get greeting based on time of day
  const getGreeting = () => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good Morning'
    if (hour < 17) return 'Good Afternoon'
    return 'Good Evening'
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 md:h-16 items-center justify-between border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 px-4 md:px-6">
      <div className="flex items-center gap-3">
        {/* Mobile menu button */}
        {showMenuButton && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onMenuClick}
            className="md:hidden"
          >
            <Menu className="h-5 w-5" />
          </Button>
        )}
        <div>
          <p className="text-lg md:text-2xl font-bold truncate">{pageTitle}</p>
          <p className="text-xs md:text-sm text-muted-foreground hidden sm:block">
            {getGreeting()}, <span className="font-medium text-foreground">{userProfile?.displayName}</span>!
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        <form onSubmit={runSearch} role="search" className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search jobs, companies..."
            aria-label="Search jobs"
            className="h-10 w-64 rounded-xl pl-9 lg:w-80"
          />
        </form>
        <NotificationBell />

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex items-center gap-2 h-9 md:h-10 px-2 md:px-3">
              <div className="h-8 w-8 md:h-9 md:w-9 rounded-full bg-blue-600 font-semibold text-white flex items-center justify-center flex-shrink-0">
                {userProfile?.displayName?.charAt(0).toUpperCase()}
              </div>
              <div className="hidden md:block text-left">
                <p className="text-sm font-medium">{userProfile?.displayName}</p>
                <p className="text-xs text-muted-foreground capitalize">{userProfile?.role}</p>
              </div>
              <ChevronDown className="hidden md:block h-4 w-4 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5">
              <p className="text-sm font-medium">{userProfile?.displayName}</p>
              <p className="text-xs text-muted-foreground">{userProfile?.email}</p>
              <Badge variant="outline" className="mt-2 capitalize">
                {userProfile?.role}
              </Badge>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate('/profile')}>
              <Settings className="mr-2 h-4 w-4" />
              Profile Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/profile?tab=security')}>
              <Key className="mr-2 h-4 w-4" />
              Change Password
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="text-destructive">
              <LogOut className="mr-2 h-4 w-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
