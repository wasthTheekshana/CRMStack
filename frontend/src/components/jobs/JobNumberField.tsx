import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuthStore } from '@/store/authStore'
import { setJobNumber } from '@/services/jobService'

interface Props {
  leadId:    string
  jobNo:     string | null
  onChanged: () => void | Promise<void>
}

const CAN_EDIT = ['admin', 'sales', 'om', 'controller']

/** The Job No. (QAE number): a plain text box the team fills in when they have the number. Never generated. */
export function JobNumberField({ leadId, jobNo, onChanged }: Props) {
  const role = useAuthStore((s) => s.userProfile?.role)
  const [value, setValue] = useState<string | null>(null)   // null = not editing
  const [busy, setBusy]   = useState(false)

  if (!role || !CAN_EDIT.includes(role)) return <>{jobNo ?? '—'}</>

  const save = async () => {
    setBusy(true)
    try {
      await setJobNumber(leadId, value ?? '')
      toast.success('Job number saved')
      setValue(null)
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the job number')
    } finally {
      setBusy(false)
    }
  }

  if (value === null) {
    return (
      <span className="flex items-center gap-2">
        <span>{jobNo ?? <span className="text-muted-foreground">Not entered</span>}</span>
        <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setValue(jobNo ?? '')}>
          {jobNo ? 'Edit' : 'Add'}
        </Button>
      </span>
    )
  }

  return (
    <span className="flex items-center gap-1.5">
      <Input id="job-no-edit" value={value} maxLength={100} placeholder="e.g. QAE2601370" className="h-8"
        onChange={(e) => setValue(e.target.value)} />
      <Button type="button" size="sm" className="h-8" disabled={busy} onClick={() => void save()}>Save</Button>
      <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => setValue(null)}>Cancel</Button>
    </span>
  )
}
