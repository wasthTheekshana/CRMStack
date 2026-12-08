/** Review findings 10-12. */
import type { Request, Response } from 'express'

jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }))
jest.mock('../models/leadModel')
jest.mock('../models/jobModel')
jest.mock('../models/taskModel')
jest.mock('../models/activityModel')
jest.mock('../services/notificationService')

import * as leadModel from '../models/leadModel'
import * as jobModel from '../models/jobModel'
import * as taskModel from '../models/taskModel'
import * as activityModel from '../models/activityModel'
import { listActivitiesByLead } from '../controllers/activityController'
import { listTasksByLead } from '../controllers/taskController'
import { shouldNotify } from '../lib/jobReports'
import { lockedFieldChange } from '../lib/regularWorkflow'
import { leadScope } from '../lib/jobVisibility'
import { canViewPrice, priceVisibleSql } from '../lib/pricing'
import { ROLES } from '../lib/permissions'

const mocked = (fn: unknown) => fn as jest.Mock
const LEAD = '11111111-1111-4111-8111-111111111111'

describe('10: an alert only reaches someone who can open the job', () => {
  const job = { stage: 'Awarded', omId: 'om-1' }
  it('tells legal about an expiring agreement on an Awarded job only', () => {
    expect(shouldNotify({ role: 'legal', id: 'l' }, 'agreement_expiry', job)).toBe(true)
    expect(shouldNotify({ role: 'legal', id: 'l' }, 'agreement_expiry', { ...job, stage: 'Costing' })).toBe(false)
  })
  it('keeps an OM to their own jobs and each role to its alert kinds', () => {
    const due = { stage: 'Scheduled Backlog', omId: 'om-1' }
    expect(shouldNotify({ role: 'om', id: 'om-1' }, 'execution_due', due)).toBe(true)
    expect(shouldNotify({ role: 'om', id: 'om-2' }, 'execution_due', due)).toBe(false)
    expect(shouldNotify({ role: 'legal', id: 'l' }, 'execution_due', job)).toBe(false)
  })
})

describe('11: a save from a form opened before a price change', () => {
  const existing = { salesStage: 'Costing', estimatedRevenue: 7000 }
  it('accepts the old amount (or none yet) echoed back by the form', () => {
    expect(lockedFieldChange(existing, { estimatedRevenue: 5000 }, [5000, 7000])).toBeNull()
    expect(lockedFieldChange(existing, { estimatedRevenue: 0 }, [7000])).toBeNull()
  })
  it('still refuses an amount that was never a price on the job', () => {
    expect(lockedFieldChange(existing, { estimatedRevenue: 6000 }, [5000, 7000])).toMatch(/price/i)
  })
})

describe('12: dashboard data follows the same rules as the lead list', () => {
  it('shows price totals exactly where canViewPrice allows them', () => {
    expect(priceVisibleSql('controller')).toBe('TRUE')
    expect(priceVisibleSql('approver')).toBe('TRUE')
    expect(priceVisibleSql('gm')).toBe('TRUE')
    expect(priceVisibleSql('om')).toBe(`j.track IN ('special', 'petty')`)
    expect(priceVisibleSql('legal')).toBe('FALSE')
    expect(priceVisibleSql('sales')).toContain(`'Quotation Dispatch'`)
    for (const role of ROLES) {
      expect(priceVisibleSql(role) === 'FALSE').toBe(!canViewPrice(role, 'Awarded', 'special'))
    }
  })
  it('scopes leads per role', () => {
    expect(leadScope('admin', 'me')).toEqual({ sql: '', params: [] })
    expect(leadScope('om', 'me').sql).toContain('j.om_id = $2')
    expect(leadScope('gm', 'me').sql).toContain('j.stage = ANY($3::text[])')
    expect(leadScope('gm', 'me').params).toHaveLength(2)
  })
})

describe('12: activities and tasks of a job can be read by those who can open it', () => {
  const res = () => {
    const r: any = {}
    r.status = jest.fn().mockReturnValue(r)
    r.json = jest.fn().mockReturnValue(r)
    return r as Response & { status: jest.Mock; json: jest.Mock }
  }
  const req = (role: string) => ({ user: { userId: 'me', tenantId: 't1', role }, params: { leadId: LEAD } }) as unknown as Request

  beforeEach(() => {
    jest.resetAllMocks()
    mocked(leadModel.findLeadById).mockResolvedValue({ id: LEAD, ownerId: 'someone-else' })
    mocked(leadModel.getLeadOwnerId).mockResolvedValue('someone-else')
    mocked(jobModel.findJobByLeadId).mockResolvedValue({ leadId: LEAD, stage: 'Costing', ownerId: 'someone-else', omId: 'om-1' })
    mocked(activityModel.findActivitiesByLead).mockResolvedValue([])
    mocked(taskModel.findTasksByLead).mockResolvedValue([])
  })

  it.each([['activities', listActivitiesByLead], ['tasks', listTasksByLead]])('%s: controller yes, legal no (job still in Costing)', async (_n, handler) => {
    const ok = res()
    await handler(req('controller'), ok)
    expect(ok.status).not.toHaveBeenCalled()
    expect(ok.json).toHaveBeenCalledWith([])
    const no = res()
    await handler(req('legal'), no)
    expect(no.status).toHaveBeenCalledWith(403)
  })
})
