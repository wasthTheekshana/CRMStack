import { Plus, Trash2, ChevronUp, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import type { LookupItem, LookupLists } from '@/services/tenantService'

interface LookupListSettingsProps {
  lists:     LookupLists
  onChange:  (lists: LookupLists) => void
  isSaving:  boolean
  error:     string | null
  onSave:    () => void
}

type ListKey = keyof LookupLists

const SECTIONS: { key: ListKey; title: string; description: string; addLabel: string }[] = [
  {
    key: 'regularInquirySources',
    title: 'Inquiry sources: Regular jobs',
    description: 'Channels offered on the Regular job inquiry form.',
    addLabel: 'Add source',
  },
  {
    key: 'inquirySources',
    title: 'Inquiry sources: Special and Pest Control jobs',
    description: 'Channels offered on the Special and Pest Control inquiry forms.',
    addLabel: 'Add source',
  },
  {
    key: 'revisionReasons',
    title: 'Revision reasons',
    description: 'Reasons offered when a price is revised.',
    addLabel: 'Add reason',
  },
]

// Ids are stable references: renaming an item never changes its id.
const newId = () => `custom_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function LookupListSettings({ lists, onChange, isSaving, error, onSave }: LookupListSettingsProps) {
  const setList = (key: ListKey, items: LookupItem[]) => onChange({ ...lists, [key]: items })

  const move = (key: ListKey, idx: number, delta: -1 | 1) => {
    const items = [...lists[key]]
    const target = idx + delta
    if (target < 0 || target >= items.length) return
    ;[items[idx], items[target]] = [items[target], items[idx]]
    setList(key, items)
  }

  return (
    <div className="space-y-6">
      {SECTIONS.map(({ key, title, description, addLabel }) => (
        <div key={key} className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-medium">{title}</h3>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setList(key, [...lists[key], { id: newId(), name: '' }])}
            >
              <Plus className="h-4 w-4 mr-1" /> {addLabel}
            </Button>
          </div>

          <div className="space-y-2">
            {lists[key].map((item, idx) => (
              <Card key={item.id}>
                <CardContent className="p-3">
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col">
                      <Button
                        variant="ghost" size="icon" className="h-5 w-5 p-0"
                        aria-label="Move up"
                        disabled={idx === 0}
                        onClick={() => move(key, idx, -1)}
                      >
                        <ChevronUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost" size="icon" className="h-5 w-5 p-0"
                        aria-label="Move down"
                        disabled={idx === lists[key].length - 1}
                        onClick={() => move(key, idx, 1)}
                      >
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                    </div>
                    <Input
                      value={item.name}
                      placeholder="Name"
                      maxLength={100}
                      onChange={(e) =>
                        setList(key, lists[key].map((it) => (it.id === item.id ? { ...it, name: e.target.value } : it)))
                      }
                      className="h-8 text-sm flex-1"
                    />
                    <Button
                      variant="ghost" size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      aria-label="Remove"
                      onClick={() => setList(key, lists[key].filter((it) => it.id !== item.id))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
            {lists[key].length === 0 && (
              <p className="text-sm text-muted-foreground">No items. Add one above.</p>
            )}
          </div>
        </div>
      ))}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <Button onClick={onSave} disabled={isSaving} className="w-full">
        {isSaving ? 'Saving…' : 'Save Lists'}
      </Button>
    </div>
  )
}
