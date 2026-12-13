import { canEditPrice, canViewPrice, validateNewPrice, redactLead, MAX_PRICE_VERSIONS } from '../lib/pricing'
import { ROLES } from '../lib/permissions'

const REASONS = ['rev_customer_request', 'rev_wage_increase']

describe('canEditPrice', () => {
  it('only controller, sales, om and admin may add rates (the workflow decides the stage; the OM costs Special jobs)', () => {
    const allowed = ROLES.filter((r) => canEditPrice(r))
    expect(allowed.sort()).toEqual(['admin', 'controller', 'om', 'sales'])
  })
})

describe('canViewPrice', () => {
  it('admin, controller and approver always see price', () => {
    for (const role of ['admin', 'controller', 'approver', 'gm'] as const) {
      for (const stage of ['Site Survey', 'Costing', 'Rate Approval', 'Awarded']) {
        expect(canViewPrice(role, stage)).toBe(true)
      }
    }
  })
  it('sales see price only from Quotation Dispatch onward', () => {
    expect(canViewPrice('sales', 'Costing')).toBe(false)
    expect(canViewPrice('sales', 'Rate Approval')).toBe(false)
    expect(canViewPrice('sales', 'Quotation Dispatch')).toBe(true)
    expect(canViewPrice('sales', 'Client Follow-Up')).toBe(true)
    expect(canViewPrice('sales', 'Awarded')).toBe(true)
    expect(canViewPrice('sales', 'Lost')).toBe(true)
  })
  it('om and legal never see price', () => {
    for (const stage of ['Costing', 'Quotation Dispatch', 'Awarded']) {
      expect(canViewPrice('om', stage)).toBe(false)
      expect(canViewPrice('legal', stage)).toBe(false)
    }
  })
})

describe('validateNewPrice', () => {
  it('accepts a first version without a reason', () => {
    const r = validateNewPrice({ amount: 125000.5 }, 0, REASONS)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.amount).toBe(125000.5)
  })
  it('requires a reason from the second version on', () => {
    expect(validateNewPrice({ amount: 100 }, 1, REASONS).ok).toBe(false)
    expect(validateNewPrice({ amount: 100, reasonId: 'rev_wage_increase' }, 1, REASONS).ok).toBe(true)
  })
  it('rejects an unknown reason', () => {
    const r = validateNewPrice({ amount: 100, reasonId: 'nope' }, 1, REASONS)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/reason/i)
  })
  it.each([[-1], [NaN], [Infinity], ['abc'], [null], [undefined], [10.123]])('rejects amount %p', (amount) => {
    expect(validateNewPrice({ amount }, 0, REASONS).ok).toBe(false)
  })
  it('accepts zero and two-decimal amounts', () => {
    expect(validateNewPrice({ amount: 0 }, 0, REASONS).ok).toBe(true)
    expect(validateNewPrice({ amount: 19.99 }, 0, REASONS).ok).toBe(true)
  })
  it('refuses the eleventh version', () => {
    expect(MAX_PRICE_VERSIONS).toBe(10)
    expect(validateNewPrice({ amount: 1, reasonId: 'rev_wage_increase' }, 9, REASONS).ok).toBe(true)
    const r = validateNewPrice({ amount: 1, reasonId: 'rev_wage_increase' }, 10, REASONS)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/10/)
  })
  it('parses an optional client request time and notes', () => {
    const r = validateNewPrice(
      { amount: 5, notes: ' headcount +2 ', clientRequestAt: '2026-12-01T09:30:00Z' }, 0, REASONS)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.notes).toBe('headcount +2')
      expect(r.value.clientRequestAt?.toISOString()).toBe('2026-12-01T09:30:00.000Z')
    }
  })
  it('rejects an invalid client request time', () => {
    expect(validateNewPrice({ amount: 5, clientRequestAt: 'yesterday-ish' }, 0, REASONS).ok).toBe(false)
  })
  it('rejects a non-object body', () => {
    expect(validateNewPrice(null, 0, REASONS).ok).toBe(false)
  })
})

describe('redactLead', () => {
  const lead = { id: 'l1', estimatedRevenue: 5000, companyName: 'Acme' }
  it('nulls the amount when the viewer may not see it, without mutating the input', () => {
    const out = redactLead(lead, false)
    expect(out.estimatedRevenue).toBeNull()
    expect(out.companyName).toBe('Acme')
    expect(lead.estimatedRevenue).toBe(5000)
  })
  it('returns the lead untouched when the viewer may see it', () => {
    expect(redactLead(lead, true).estimatedRevenue).toBe(5000)
  })
})

describe('canChangeRate (A1: a single designated rate editor)', () => {
  const { canChangeRate } = require('../lib/pricing') as typeof import('../lib/pricing')
  it('lets any permitted role change a Regular rate when no editor is designated', () => {
    expect(canChangeRate({ role: 'controller', userId: 'u1', track: 'regular', rateEditorId: null })).toBe(true)
  })
  it('limits Regular rates to the designated editor, and admin', () => {
    const cfg = { track: 'regular', rateEditorId: 'u1' }
    expect(canChangeRate({ role: 'controller', userId: 'u1', ...cfg })).toBe(true)
    expect(canChangeRate({ role: 'controller', userId: 'u2', ...cfg })).toBe(false)
    expect(canChangeRate({ role: 'sales', userId: 'u3', ...cfg })).toBe(false)
    expect(canChangeRate({ role: 'admin', userId: 'u9', ...cfg })).toBe(true)
  })
  it('does not apply to Special and Pest Control costing by the OM', () => {
    expect(canChangeRate({ role: 'om', userId: 'u5', track: 'special', rateEditorId: 'u1' })).toBe(true)
    expect(canChangeRate({ role: 'om', userId: 'u5', track: 'petty', rateEditorId: 'u1' })).toBe(true)
  })
  it('still requires a role that may edit prices at all', () => {
    expect(canChangeRate({ role: 'legal', userId: 'u1', track: 'regular', rateEditorId: 'u1' })).toBe(false)
  })
})

describe('versionPreconditionError (checked again inside the price lock)', () => {
  const { versionPreconditionError } = require('../lib/pricing') as typeof import('../lib/pricing')
  it('requires a revision reason for any version after the first', () => {
    expect(versionPreconditionError(1, undefined)).toMatch(/reason/i)
    expect(versionPreconditionError(3, undefined)).toMatch(/reason/i)
  })
  it('accepts the first version without a reason, and later ones with a reason', () => {
    expect(versionPreconditionError(0, undefined)).toBeNull()
  })
  it('enforces the 3-revision limit inside the lock for non-admins only', () => {
    expect(versionPreconditionError(4, 'rev_customer_request', 'controller')).toMatch(/3 revisions/)
    expect(versionPreconditionError(4, 'rev_customer_request', 'admin')).toBeNull()
    expect(versionPreconditionError(3, 'rev_customer_request', 'controller')).toBeNull()
    expect(versionPreconditionError(2, 'rev_customer_request')).toBeNull()
  })
})

describe('revision limit (max 3 authorised revisions)', () => {
  it('lets a non-admin add the original rate and 3 revisions, then blocks', () => {
    expect(validateNewPrice({ amount: 1, reasonId: 'r1' }, 3, ['r1'], 'controller').ok).toBe(true)
    const r = validateNewPrice({ amount: 1, reasonId: 'r1' }, 4, ['r1'], 'controller')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/3 revisions/)
  })
  it('lets an admin go past 3, up to the hard cap', () => {
    expect(validateNewPrice({ amount: 1, reasonId: 'r1' }, 4, ['r1'], 'admin').ok).toBe(true)
    expect(validateNewPrice({ amount: 1, reasonId: 'r1' }, MAX_PRICE_VERSIONS, ['r1'], 'admin').ok).toBe(false)
  })
})
