import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useIsAdmin } from '@/store/authStore'
import { changeOperationManager, listOperationManagers, type OperationManager } from '@/services/jobService'

interface Props {
  leadId:    string
  omId?:     string
  omName:    string
  onChanged: () => void | Promise<void>
}

/** The job's Operation Manager; an admin can move the job to another one. */
export function OperationManagerField({ leadId, omId, omName, onChanged }: Props) {
  const isAdmin = useIsAdmin()
  const [options, setOptions] = useState<OperationManager[] | null>(null)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)

  if (!isAdmin) return <>{omName}</>

  const open = async () => {
    try {
      setSelected(omId ?? '')
      setOptions(await listOperationManagers())
    } catch {
      toast.error('Could not load the Operation Managers')
    }
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await changeOperationManager(leadId, selected)
      toast.success(`Operation Manager changed to ${r.omName}`)
      setOptions(null)
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change the Operation Manager')
    } finally {
      setBusy(false)
    }
  }

  if (!options) {
    return (
      <span className="flex items-center gap-2">
        {omName}
        <button type="button" className="text-xs text-primary underline" onClick={() => void open()}>Change</button>
      </span>
    )
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <select aria-label="Operation Manager" value={selected} onChange={(e) => setSelected(e.target.value)}
        className="h-9 rounded-md border bg-background px-2 text-sm">
        {options.map((o) => <option key={o.id} value={o.id}>{o.displayName}</option>)}
      </select>
      <Button size="sm" disabled={busy || !selected || selected === omId} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => setOptions(null)}>Cancel</Button>
    </span>
  )
}
