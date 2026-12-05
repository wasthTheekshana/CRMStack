import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { useTenantStore } from '@/store/tenantStore'
import { listPrices, addPrice, type PriceVersion } from '@/services/jobService'
import { formatCurrency } from '@/lib/utils/formatters'

interface Props {
  leadId:     string
  /** Server decision: may this user see prices for this job at its current stage? */
  visible:    boolean
  /** Server decision: may this user add a rate right now? */
  canAdd:     boolean
  onChanged?: () => void | Promise<void>
}

export function PricePanel({ leadId, visible, canAdd, onChanged }: Props) {
  const { config } = useTenantStore()
  const reasons = config?.lookupLists?.revisionReasons ?? []
  const [versions, setVersions] = useState<PriceVersion[]>([])
  const [amount, setAmount]     = useState('')
  const [reasonId, setReasonId] = useState('')
  const [notes, setNotes]       = useState('')
  const [requestedAt, setRequestedAt] = useState('')
  const [busy, setBusy]         = useState(false)
  const [error, setError]       = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!visible) { setVersions([]); return }
    try { setVersions(await listPrices(leadId)) } catch { setVersions([]) }
  }, [leadId, visible])

  useEffect(() => { void load() }, [load])

  // Hidden entirely for roles that may not see prices: nothing about the amount is rendered.
  if (!visible) return null

  const reasonName = (id: string | null) => reasons.find((r) => r.id === id)?.name ?? id ?? '—'
  const needsReason = versions.length >= 1

  const submit = async () => {
    const n = Number(amount)
    if (!amount.trim() || !Number.isFinite(n) || n < 0) { setError('Enter a valid amount'); return }
    if (needsReason && !reasonId) { setError('Choose a revision reason'); return }
    setBusy(true)
    setError(null)
    try {
      await addPrice(leadId, {
        amount: n,
        ...(needsReason ? { reasonId } : {}),
        ...(notes.trim() ? { notes } : {}),
        ...(requestedAt ? { clientRequestAt: new Date(requestedAt).toISOString() } : {}),
      })
      toast.success(needsReason ? 'Price revised — sent for re-approval if already approved' : 'Price saved')
      setAmount(''); setReasonId(''); setNotes(''); setRequestedAt('')
      await load()
      await onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save the price')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">Price versions</h3>

      {versions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No price entered yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-2 font-medium">#</th>
              <th className="py-1 pr-2 font-medium">Amount</th>
              <th className="py-1 pr-2 font-medium">Reason</th>
              <th className="py-1 font-medium">Date</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id} className="border-t">
                <td className="py-1 pr-2">{v.versionNo}</td>
                <td className="py-1 pr-2">{formatCurrency(v.amount)}</td>
                <td className="py-1 pr-2">{v.versionNo === 1 ? 'Initial price' : reasonName(v.reasonId)}</td>
                <td className="py-1">{String(v.createdAt).slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canAdd && (
        <div className="rounded-md border p-3 space-y-2">
          <p className="text-sm font-medium">{needsReason ? 'Revise price' : 'Enter price'}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="price-amount">Amount (LKR)</Label>
              <Input id="price-amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            {needsReason && (
              <div className="space-y-1">
                <Label>Revision reason</Label>
                <Select value={reasonId} onValueChange={setReasonId}>
                  <SelectTrigger><SelectValue placeholder="Select reason" /></SelectTrigger>
                  <SelectContent>
                    {reasons.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {needsReason && (
            <div className="space-y-1">
              <Label htmlFor="price-requested">Client request time (optional)</Label>
              <Input id="price-requested" type="datetime-local" value={requestedAt} onChange={(e) => setRequestedAt(e.target.value)} />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="price-notes">Notes (optional)</Label>
            <Textarea id="price-notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button size="sm" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save price'}</Button>
        </div>
      )}
    </div>
  )
}
