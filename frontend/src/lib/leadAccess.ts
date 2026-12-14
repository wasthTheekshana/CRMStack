/** Mirrors the server's rule for saving a lead's details: only its owner or an admin. Pure: no imports. */
export function canEditLead(
  lead: { ownerId: string },
  user: { id?: string; role: string } | null | undefined,
): boolean {
  return !!user && (user.role === 'admin' || lead.ownerId === user.id)
}
