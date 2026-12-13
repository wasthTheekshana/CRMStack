/** Who may move a job to another Operation Manager, and to whom. Pure. */
import type { Role } from './permissions'

export function omChangeError(role: Role, currentOmId: string, newOmId: unknown): { status: number; error: string } | null {
  if (role !== 'admin') return { status: 403, error: 'Only an admin can change the Operation Manager' }
  if (typeof newOmId !== 'string' || !newOmId) return { status: 400, error: 'omId is required' }
  if (newOmId === currentOmId) return { status: 400, error: 'That person is already the Operation Manager of this job' }
  return null
}
