/**
 * Who may call PUT /api/users/:id. Pure.
 * Admins may update anyone. Everyone else may change only their own display name and password
 * (the profile page); role, email and active status stay admin-only. The handler still demands
 * the current password for an own-password change.
 */
const SELF_FIELDS = ['displayName', 'password', 'currentPassword']

export function selfUpdateError(actor: { role: string; userId: string }, targetId: string, body: unknown): string | null {
  if (actor.role === 'admin') return null
  // Exact match on purpose: a re-spelled id (upper case, no hyphens) is refused rather than normalised.
  if (targetId !== actor.userId) return 'Admin access required'
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'Admin access required'
  return Object.keys(body).every((k) => SELF_FIELDS.includes(k)) ? null : 'Admin access required'
}
