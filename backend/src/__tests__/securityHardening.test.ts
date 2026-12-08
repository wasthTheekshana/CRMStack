/** Security fixes and review findings, with AES roles: every role except admin is restricted. */
import type { Request, Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'

jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }))
jest.mock('../models/leadModel')
jest.mock('../models/jobModel')
jest.mock('../models/taskModel')
jest.mock('../models/activityModel')
jest.mock('../models/salesTargetModel')
jest.mock('../models/userModel')
jest.mock('../models/tenantModel')
jest.mock('../models/companyModel')
jest.mock('../models/tenantConfigModel')
jest.mock('../models/notificationModel')
jest.mock('../models/jobReportModel')
jest.mock('../services/notificationService')
jest.mock('../services/emailService')
jest.mock('../lib/audit')

import { query } from '../config/db'
import * as leadModel from '../models/leadModel'
import * as jobModel from '../models/jobModel'
import * as taskModel from '../models/taskModel'
import * as activityModel from '../models/activityModel'
import * as targetModel from '../models/salesTargetModel'
import * as userModel from '../models/userModel'
import * as tenantModel from '../models/tenantModel'
import * as companyModel from '../models/companyModel'
import * as reportModel from '../models/jobReportModel'
import * as notificationModel from '../models/notificationModel'
import { createTaskHandler } from '../controllers/taskController'
import { createActivityHandler } from '../controllers/activityController'
import { createTargetHandler } from '../controllers/salesTargetController'
import { updateUserHandler } from '../controllers/userController'
import { createRegularJob } from '../controllers/jobController'
import { requireAuth } from '../middleware/auth'
import { deliverJobAlerts } from '../services/jobAlertService'

const mocked = (fn: unknown) => fn as jest.Mock

const LEAD = '11111111-1111-4111-8111-111111111111'

function res() {
  const r: any = {}
  r.status = jest.fn().mockReturnValue(r)
  r.json = jest.fn().mockReturnValue(r)
  return r as Response & { status: jest.Mock; json: jest.Mock }
}

function req(role: string, body: unknown, params: Record<string, string> = {}) {
  return {
    user: { userId: 'me', tenantId: 't1', email: 'me@x.lk', role },
    body, params,
  } as unknown as Request
}

beforeEach(() => jest.resetAllMocks())

const lead = (ownerId: string) => {
  mocked(leadModel.findLeadById).mockResolvedValue({ id: LEAD, ownerId })
  mocked(leadModel.getLeadOwnerId).mockResolvedValue(ownerId)
}

const KINDS = [
  { name: 'task', handler: createTaskHandler, create: () => taskModel.createTask,
    body: { title: 'a', type: 'call', dueDate: '2026-12-10' } },
  { name: 'activity', handler: createActivityHandler, create: () => activityModel.createActivity,
    body: { type: 'call', description: 'a' } },
]

describe.each(KINDS)('creating a $name on a lead', ({ handler, create, body }) => {
  it.each(['sales', 'om', 'controller', 'legal'])('is refused for %s on someone else\'s plain lead', async (role) => {
    lead('other')
    mocked(jobModel.findJobByLeadId).mockResolvedValue(null)
    const r = res()
    await handler(req(role, { ...body, leadId: LEAD }), r)
    expect(r.status).toHaveBeenCalledWith(400)
    expect(create()).not.toHaveBeenCalled()
  })

  it('is allowed on a job the role can see', async () => {
    lead('other')
    mocked(jobModel.findJobByLeadId).mockResolvedValue({ omId: 'me', stage: 'Site Survey', ownerId: 'other' })
    mocked(create()).mockResolvedValue({ ownerId: 'me', title: 'a' })
    const r = res()
    await handler(req('om', { ...body, leadId: LEAD }), r)
    expect(r.status).toHaveBeenCalledWith(201)
  })
})

describe('sales target owner', () => {
  it('must be a user of the same tenant', async () => {
    mocked(userModel.findUserByIdInTenant).mockResolvedValue(null)
    const r = res()
    await createTargetHandler(req('admin', { year: 2026, month: 1, ownerId: 'outsider' }), r)
    expect(r.status).toHaveBeenCalledWith(400)
    expect(targetModel.upsertTarget).not.toHaveBeenCalled()
  })
})

describe('changing your own password', () => {
  // The database matches a UUID whatever its spelling, so "ME" in the URL is the same user as "me".
  it.each(['me', 'ME'])('needs the current password when the URL id is %s', async (id) => {
    mocked(query).mockResolvedValue({ rows: [{ id: 'me', password_hash: 'x' }] })
    const r = res()
    await updateUserHandler(req('admin', { password: 'newpassword1' }, { id }), r)
    expect(r.status).toHaveBeenCalledWith(400)
    expect(r.json).toHaveBeenCalledWith({ error: 'Current password is required to change your password' })
  })

  it('refuses a wrong current password', async () => {
    mocked(query).mockResolvedValue({ rows: [{ id: 'me', password_hash: await bcrypt.hash('right-one', 4) }] })
    const r = res()
    await updateUserHandler(req('sales', { password: 'newpassword1', currentPassword: 'wrong-one' }, { id: 'me' }), r)
    expect(r.status).toHaveBeenCalledWith(401)
  })
})

describe('request-time trial expiry', () => {
  it('returns 402 once the trial has ended', async () => {
    process.env.JWT_SECRET = 'test-secret'
    const token = jwt.sign({ userId: 'me', tenantId: 't1', role: 'sales', email: 'me@x.lk' }, 'test-secret')
    const m = tenantModel as unknown as Record<string, jest.Mock | undefined>
    m.getTenantAccess?.mockResolvedValue({ status: 'trial', trialEndsAt: new Date(Date.now() - 1000) })
    mocked(tenantModel.getTenantStatus).mockResolvedValue('trial')
    mocked(userModel.findUserAuthState).mockResolvedValue({ isActive: true, role: 'sales' })
    const r = res()
    const next = jest.fn()
    await requireAuth({ headers: { authorization: `Bearer ${token}` }, cookies: {} } as unknown as Request, r, next)
    expect(r.status).toHaveBeenCalledWith(402)
    expect(next).not.toHaveBeenCalled()
  })
})

describe('job intake', () => {
  const body = {
    companyName: 'ACME', companyId: 'c1', contactName: 'A', contactEmail: 'a@b.lk', contactPhone: '1',
    division: 'Janitorial', omId: 'om1', inquirySourceId: 'src_office', solution: 'x',
  }

  beforeEach(() => {
    mocked(jobModel.findActiveUserWithRole).mockResolvedValue({ id: 'om1' })
    mocked(jobModel.insertJobWithLead).mockResolvedValue({ leadId: LEAD, serialNo: 1 })
    mocked(companyModel.findCompanyById).mockResolvedValue({ id: 'c1' })
  })

  it('limits sales to their own companies', async () => {
    await createRegularJob(req('sales', body), res())
    expect(companyModel.findCompanyById).toHaveBeenCalledWith('c1', 't1', 'me')
  })

  it('lets admin use any company in the tenant', async () => {
    await createRegularJob(req('admin', body), res())
    expect(companyModel.findCompanyById).toHaveBeenCalledWith('c1', 't1', undefined)
  })

  it('applies the plan lead limit from the tenant record', async () => {
    mocked(tenantModel.findTenantById).mockResolvedValue({ leadLimit: 5 })
    await createRegularJob(req('sales', body), res())
    expect(mocked(jobModel.insertJobWithLead).mock.calls[0][0].leadLimit).toBe(5)
  })
})

describe('alert delivery', () => {
  const row = {
    leadId: LEAD, track: 'special', serialNo: 1, companyName: 'ACME', stage: 'Scheduled Backlog',
    omId: 'om1', executionDate: '2026-12-01', targetMonth: null, quotationSentAt: null, agreementExpiresAt: null,
  }

  it('only notifies people who can see the job', async () => {
    mocked(reportModel.findJobReportRows).mockResolvedValue([row])
    mocked(query).mockImplementation(async (sql: string) => (sql.includes('FROM users')
      ? { rows: [
          { id: 'om1', email: 'a@x', role: 'om' },
          { id: 'om2', email: 'b@x', role: 'om' },
          { id: 'sales1', email: 'c@x', role: 'sales' },
          { id: 'legal1', email: 'd@x', role: 'legal' },
        ] }
      : { rows: [{}], rowCount: 1 }))
    await deliverJobAlerts('t1', '2026-12-08')
    const told = mocked(notificationModel.createNotification).mock.calls.map((c) => c[0].userId).sort()
    expect(told).toEqual(['om1', 'sales1'])
  })
})
