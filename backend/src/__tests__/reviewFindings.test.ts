/** AES review findings 5 (job weighted revenue) and 7 (bad input must be a validation error). */
import { applyAction, stageProbability, ActionInput } from '../lib/regularWorkflow'

const facts = { hasBdcAttachment: true, priceVersionCount: 1, invoiceRecorded: false }
const run = (stage: string, status: string, action: any, input: Partial<ActionInput>) =>
  applyAction({ stage, status, firstApproverId: null }, action,
    { role: 'admin', userId: 'u', ...input }, facts)

describe('stage probability', () => {
  it('gives each job stage its board probability so weighted revenue is not zero', () => {
    expect(stageProbability('Quotation Dispatch')).toBe(60)
    expect(stageProbability('Awarded')).toBe(100)
    expect(stageProbability('Lost')).toBe(0)
  })
})

describe('bad job action input', () => {
  it.each(['2026-02-30', 'tomorrow', '08/12/2026'])('rejects quotation date %s', (quotationSentAt) => {
    const r = run('Quotation Dispatch', 'Ready to Send', 'send_quotation', { quotationSentAt })
    expect(r).toMatchObject({ ok: false })
  })

  it('rejects a site code longer than the column', () => {
    const r = run('Awarded', 'Awarded', 'enter_site_code', { siteCode: 'x'.repeat(101) })
    expect(r).toMatchObject({ ok: false })
  })

  it('rejects a QA number longer than the column', () => {
    const r = run('Costing', 'In Progress', 'complete_costing', { qaNo: 'x'.repeat(101) })
    expect(r).toMatchObject({ ok: false })
  })
})
