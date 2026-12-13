import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setJobNumberStart } from '@/services/jobService'
import { apiFetch } from '@/config/api'
import { useTenantStore } from '@/store/tenantStore'
import { JobFormsSettings } from '@/components/settings/JobFormsSettings'

const DEFAULTS = { stalledDays: 14, agreementDays: [45, 30], executionDays: [30, 14, 7] }
const toText = (a: number[]) => a.join(', ')
const toList = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean).map(Number)

/** Alert lead times and the one-time setup of the job board stages. */
export function JobSettings() {
  const { config, loadConfig, saveConfig } = useTenantStore()
  const [stalled, setStalled]     = useState(String(DEFAULTS.stalledDays))
  const [agreement, setAgreement] = useState(toText(DEFAULTS.agreementDays))
  const [execution, setExecution] = useState(toText(DEFAULTS.executionDays))
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const [seeding, setSeeding]     = useState(false)
  const [numberStart, setNumberStart] = useState({ regular: '', special: '' })
  const [stray, setStray]         = useState<number | null>(null)

  useEffect(() => {
    const a = config?.alertConfig
    if (!a) return
    setStalled(String(a.stalledDays))
    setAgreement(toText(a.agreementDays))
    setExecution(toText(a.executionDays))
  }, [config])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await saveConfig({ alertConfig: { stalledDays: Number(stalled), agreementDays: toList(agreement), executionDays: toList(execution) } })
      toast.success('Alert lead times saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const saveStart = async (series: 'regular' | 'special') => {
    const n = Number(numberStart[series])
    if (!numberStart[series].trim() || !Number.isInteger(n) || n < 0) { toast.error('Enter the last number used, digits only'); return }
    try {
      const r = await setJobNumberStart(series, n)
      toast.success(`Next job number: ${r.next}`)
      setNumberStart((v) => ({ ...v, [series]: '' }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save')
    }
  }

  const seed = async (force: boolean) => {
    setSeeding(true)
    try {
      await apiFetch('/api/jobs/regular/seed-stages', { method: 'POST', body: JSON.stringify(force ? { force: true } : {}) })
      setStray(null)
      toast.success('Job stages are set up on the board')
      await loadConfig()
    } catch (err) {
      // The server refuses when existing leads sit in stages the job board does not have.
      const m = err instanceof Error ? err.message : ''
      const n = Number(m.match(/^(\d+) existing lead/)?.[1])
      if (n) setStray(n); else toast.error(m || 'Could not set up the stages')
    } finally {
      setSeeding(false)
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="font-semibold">Alert lead times</h3>
          <p className="text-sm text-muted-foreground">
            When people are reminded. Several days may be listed, separated by commas (for example 30, 14, 7). Each is sent once per job.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="al-stalled">Quotation waiting (days)</Label>
            <Input id="al-stalled" value={stalled} onChange={(e) => setStalled(e.target.value)} inputMode="numeric" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="al-agreement">Agreement expiry (days before)</Label>
            <Input id="al-agreement" value={agreement} onChange={(e) => setAgreement(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="al-execution">Special / Pest Control execution (days before)</Label>
            <Input id="al-execution" value={execution} onChange={(e) => setExecution(e.target.value)} />
          </div>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save lead times'}</Button>
      </section>

      <section className="space-y-3 border-t pt-6">
        <div>
          <h3 className="font-semibold">Job board stages</h3>
          <p className="text-sm text-muted-foreground">
            Sets the pipeline board to the Regular, Special and Pest Control job stages. Do this once when the workspace is first set up.
          </p>
        </div>
        {stray !== null && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            {stray} existing lead(s) are in other stages and would disappear from the board.
            <div className="mt-2">
              <Button size="sm" variant="outline" disabled={seeding} onClick={() => void seed(true)}>Apply anyway</Button>
            </div>
          </div>
        )}
        <Button variant="outline" disabled={seeding} onClick={() => void seed(false)}>{seeding ? 'Setting up…' : 'Set up job stages'}</Button>
      </section>

      <section className="space-y-3 border-t pt-6">
        <div>
          <h3 className="font-semibold">Job numbers</h3>
          <p className="text-sm text-muted-foreground">
            To continue from your job sheets, enter the last number already used this year (digits only, without the year).
            For QAE2601369 enter 1369; for 26-1145 enter 1145. The series never goes backwards.
          </p>
        </div>
        {([['regular', 'Regular (QAE…)'], ['special', 'Special and Pest Control (26-…)']] as const).map(([series, label]) => (
          <div key={series} className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor={`num-${series}`}>{label}</Label>
              <Input id={`num-${series}`} inputMode="numeric" value={numberStart[series]}
                onChange={(e) => setNumberStart((v) => ({ ...v, [series]: e.target.value }))} />
            </div>
            <Button variant="outline" onClick={() => void saveStart(series)}>Set</Button>
          </div>
        ))}
      </section>

      <div className="border-t pt-6"><JobFormsSettings /></div>
    </div>
  )
}
