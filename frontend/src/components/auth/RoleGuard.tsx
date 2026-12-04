import { Navigate } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'
import type { Role } from '@/lib/roles'

interface RoleGuardProps {
  children: React.ReactNode
  allowedRoles: Role[]
  fallback?: React.ReactNode
}

export function RoleGuard({ children, allowedRoles, fallback }: RoleGuardProps) {
  const { userProfile } = useAuthStore()

  if (!userProfile) {
    return <Navigate to="/login" replace />
  }

  const hasAccess = allowedRoles.includes(userProfile.role)

  if (!hasAccess) {
    if (fallback) {
      return <>{fallback}</>
    }
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}
