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
