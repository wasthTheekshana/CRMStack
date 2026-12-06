/**
 * AES roles. Mirrors backend/src/lib/permissions.ts on purpose — the backend
 * and frontend are separate packages. The server stays the source of truth
 * for access; this file only drives labels, dropdowns and route guards.
 */
export const ROLES = ['admin', 'sales', 'controller', 'approver', 'gm', 'om', 'legal'] as const
export type Role = typeof ROLES[number]

export const ROLE_LABELS: Record<Role, string> = {
  admin:      'System Admin',
  sales:      'Marketing / Sales',
  controller: 'Controllers',
  approver:   'Approver (Chaminda)',
  gm:         'General Manager',
  om:         'Operation Manager',
  legal:      'Legal',
}

export const isAdminRole = (role: Role | undefined | null): boolean => role === 'admin'
