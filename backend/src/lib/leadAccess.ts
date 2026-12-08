/** Who may open a lead: job leads follow job visibility, plain leads are owner or admin. */
import { findLeadById } from '../models/leadModel'
import { findJobByLeadId } from '../models/jobModel'
import { canSeeJob } from './jobVisibility'
import { seesAllRecords, Role } from './permissions'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function canAccessLead(
  user: { userId: string; tenantId: string; role: Role }, leadId: unknown,
): Promise<boolean> {
  if (typeof leadId !== 'string' || !UUID.test(leadId)) return false
  const lead = await findLeadById(leadId, user.tenantId)
  if (!lead) return false
  const job = await findJobByLeadId(leadId, user.tenantId)
  if (job) return canSeeJob(user.role, user.userId, job)
  return seesAllRecords(user.role) || lead.ownerId === user.userId
}
