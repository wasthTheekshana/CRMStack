/**
 * Single source of truth for AES roles and access rules.
 * Pure functions only — no I/O — so the rules are unit-testable and shared
 * by middleware, controllers and (mirrored in) the frontend.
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

export const ATTACHMENT_CATEGORIES = ['bdc', 'costing', 'client_email', 'other'] as const
export type AttachmentCategory = typeof ATTACHMENT_CATEGORIES[number]

export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v)
}

export function isAttachmentCategory(v: unknown): v is AttachmentCategory {
  return typeof v === 'string' && (ATTACHMENT_CATEGORIES as readonly string[]).includes(v)
}

/**
 * Phase 1: only admin sees every record. Every other role is owner-scoped
 * until Phase 2 introduces track-based visibility.
 */
export function seesAllRecords(role: Role): boolean {
  return role === 'admin'
}

const VIEW: Record<AttachmentCategory, readonly Role[]> = {
  bdc:          ['admin', 'sales', 'controller', 'approver', 'gm', 'om'],
  costing:      ['admin', 'controller', 'approver', 'gm'],
  client_email: ['admin', 'sales', 'controller', 'approver', 'gm'],
  other:        ['admin', 'sales', 'controller', 'approver', 'gm'],
}

const UPLOAD: Record<AttachmentCategory, readonly Role[]> = {
  bdc:          ['admin', 'sales'],
  costing:      ['admin', 'controller'],
  client_email: ['admin', 'sales'],
  other:        ['admin', 'sales', 'controller', 'approver'],
}

export function canViewAttachment(role: Role, category: AttachmentCategory): boolean {
  return VIEW[category].includes(role)
}

export function canUploadAttachment(role: Role, category: AttachmentCategory): boolean {
  return UPLOAD[category].includes(role)
}

export function canViewAudit(role: Role): boolean {
  return role === 'admin'
}
