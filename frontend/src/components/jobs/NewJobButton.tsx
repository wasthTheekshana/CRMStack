import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { NewRegularJobDialog } from '@/components/jobs/NewRegularJobDialog'

type Track = 'regular' | 'special' | 'petty'

const CHOICES: { track: Track; label: string; hint: string }[] = [
  { track: 'regular', label: 'Regular', hint: 'Standard service inquiry' },
  { track: 'special', label: 'Special', hint: 'Special job with its own approval' },
  { track: 'petty',   label: 'Pest Control', hint: 'Pest control job' },
]

interface Props {
  onCreated?: () => void
  className?: string
}

/** One "New Job" button: asks which type of job to log, then opens that type's inquiry form. */
export function NewJobButton({ onCreated, className }: Props) {
  const [choosing, setChoosing] = useState(false)
  const [track, setTrack] = useState<Track | null>(null)

  return (
    <>
      <Button onClick={() => setChoosing(true)} className={className}>
        <Plus className="h-4 w-4 mr-2" />
        New Job
      </Button>

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New Job</DialogTitle>
            <DialogDescription>What type of job do you want to log?</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {CHOICES.map((c) => (
              <Button
                key={c.track}
                variant="outline"
                className="h-auto justify-start py-3 text-left"
                onClick={() => { setChoosing(false); setTrack(c.track) }}
              >
                <span>
                  <span className="block font-medium">{c.label}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{c.hint}</span>
                </span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <NewRegularJobDialog
        open={track !== null}
        track={track ?? 'regular'}
        onClose={() => setTrack(null)}
        onCreated={() => onCreated?.()}
      />
    </>
  )
}
