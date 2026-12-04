import type { Request, Response } from 'express'
import { requireRole } from '../middleware/auth'

function makeRes() {
  const res: any = {}
  res.status = jest.fn().mockReturnValue(res)
  res.json = jest.fn().mockReturnValue(res)
  return res as Response & { status: jest.Mock; json: jest.Mock }
}

describe('requireRole', () => {
  it('calls next for a listed role', () => {
    const next = jest.fn()
    const res = makeRes()
    requireRole('admin', 'approver')({ user: { role: 'approver' } } as unknown as Request, res, next)
    expect(next).toHaveBeenCalledTimes(1)
    expect(res.status).not.toHaveBeenCalled()
  })

  it('responds 403 for a role that is not listed', () => {
    const next = jest.fn()
    const res = makeRes()
    requireRole('admin', 'approver')({ user: { role: 'om' } } as unknown as Request, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(403)
    expect(res.json).toHaveBeenCalledWith({ error: 'Access denied' })
  })

  it('responds 403 when there is no authenticated user', () => {
    const next = jest.fn()
    const res = makeRes()
    requireRole('admin')({} as Request, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(403)
  })
})
