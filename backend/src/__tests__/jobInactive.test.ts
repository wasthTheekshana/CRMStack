/** Jobs are never deleted: an admin makes them inactive, with a reason. */
import type { Request, Response } from 'express'

jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }))
jest.mock('../models/jobModel')
jest.mock('../models/notificationModel')
jest.mock('../services/notificationService')
jest.mock('../lib/audit')

import { query } from '../config/db'
import * as jobModel from '../models/jobModel'
import { recordAudit } from '../lib/audit'
import { deleteLeadHandler, bulkDeleteLeads, deleteAllLeadsHandler } from '../controllers/leadController'

const mocked = (fn: unknown) => fn as jest.Mock
const sqlRun = () => mocked(query).mock.calls.map((c) => String(c[0]))

function res() {
  const r: any = {}
  r.status = jest.fn().mockReturnValue(r)
  r.json = jest.fn().mockReturnValue(r)
  return r as Response & { status: jest.Mock; json: jest.Mock }
}

const req = (role: string, body?: unknown) => ({
  user: { userId: 'me', tenantId: 't1', email: 'me@x.lk', role }, body, params: { id: 'lead1' },
} as unknown as Request)

const JOB = { leadId: 'lead1', track: 'regular', serialNo: 7, ownerId: 'me', omId: 'om1', stage: 'Costing' }

beforeEach(() => {
  jest.resetAllMocks()
  mocked(query).mockResolvedValue({ rows: [{ id: 'lead1', owner_id: 'me' }], rowCount: 1 })
})

const hidTheLead = () => sqlRun().some((s) => s.includes('SET is_deleted = TRUE'))

describe('removing a job', () => {
  beforeEach(() => mocked(jobModel.findJobByLeadId).mockResolvedValue(JOB))

  it('is refused for the job owner', async () => {
    const r = res()
    await deleteLeadHandler(req('sales', { reason: 'x' }), r)
    expect(r.status).toHaveBeenCalledWith(403)
    expect(hidTheLead()).toBe(false)
  })

  it.each([undefined, {}, { reason: '   ' }, { reason: 5 }, { reason: 'x'.repeat(501) }])(
    'needs a usable reason (%j)', async (body) => {
      const r = res()
      await deleteLeadHandler(req('admin', body), r)
      expect(r.status).toHaveBeenCalledWith(400)
      expect(hidTheLead()).toBe(false)
    })

  it('makes it inactive and records why', async () => {
    const r = res()
    await deleteLeadHandler(req('admin', { reason: ' Client cancelled ' }), r)
    expect(hidTheLead()).toBe(true)
    expect(jobModel.setJobInactiveReason).toHaveBeenCalledWith('lead1', 't1', 'Client cancelled')
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ field: 'jobInactive', reason: 'Client cancelled' }))
    expect(r.json).toHaveBeenCalledWith({ success: true })
  })
})

describe('removing a plain lead', () => {
  it('still works for its owner without a reason', async () => {
    mocked(jobModel.findJobByLeadId).mockResolvedValue(null)
    const r = res()
    await deleteLeadHandler(req('sales'), r)
    expect(r.json).toHaveBeenCalledWith({ success: true })
    expect(hidTheLead()).toBe(true)
  })
})

describe('bulk delete', () => {
  it('skips jobs and says how many', async () => {
    mocked(jobModel.findJobByLeadId).mockImplementation(async (id: string) => (id === 'job' ? JOB : null))
    const r = res()
    await bulkDeleteLeads(req('admin', { ids: ['job', 'plain'] }), r)
    expect(r.json).toHaveBeenCalledWith({ deleted: 1, skippedJobs: 1 })
  })
})

describe('delete all leads', () => {
  it('never erases a job', async () => {
    await deleteAllLeadsHandler(req('admin'), res())
    expect(sqlRun().find((s) => s.startsWith('DELETE FROM leads'))).toMatch(/NOT EXISTS[\s\S]*lead_jobs/)
  })
})
