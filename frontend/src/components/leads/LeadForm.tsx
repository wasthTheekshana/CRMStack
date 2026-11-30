import { useState, useMemo, useEffect } from 'react'
import { CompanyPicker } from './CompanyPicker'
import { getContactsByCompany } from '@/services/contactService'
import { DropdownField } from './DropdownField'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Loader2, Plus, Trash2, UserPlus, Star, ChevronDown, ChevronRight } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/ui/date-input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent } from '@/components/ui/card'
import { LeadFormData, SalesStage, Contact, Lead } from '@/types'
import {
  useSalesStages,
  useSolutions,
  useDefaultProbability,
  useCustomFields,
  useFieldGroups,
  useCoreFieldVisibility,
} from '@/store/tenantStore'
import type { FieldConfig, FieldGroup } from '@/store/tenantStore'
import { cn } from '@/lib/utils/cn'

const leadSchema = z.object({
  companyName: z.string().min(1, 'Company name is required'),
  solution: z.string().min(1, 'Solution is required'),
  salesStage: z.string(),
  estimatedRevenue: z.coerce.number().min(0),
  probability: z.coerce.number().min(0).max(100),
})

type FormData = z.infer<typeof leadSchema>

interface LeadFormProps {
  open: boolean
  onClose: () => void
  onSave: (data: LeadFormData) => Promise<unknown>
  /** Leads the user can see; used to pre-fill contacts when an existing company is picked */
  existingLeads?: Lead[]
}

// Name without a leading title, lower-cased, for comparing contact names.
const normalizeContactName = (name: string) =>
  name.toLowerCase().replace(/[.,]/g, ' ').replace(/^\s*(mr|mrs|ms|miss|dr|eng|prof|rev)\s+/, '').replace(/\s+/g, ' ').trim()

function isSamePerson(a: Contact, b: Contact): boolean {
  if (a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) return true
  const pa = (a.phone ?? '').replace(/\D/g, '').slice(-9)
  const pb = (b.phone ?? '').replace(/\D/g, '').slice(-9)
  if (pa.length >= 7 && pa === pb) return true
  const na = normalizeContactName(a.name)
  const nb = normalizeContactName(b.name)
  if (na === nb) return true
  const [shorter, longer] = na.length <= nb.length ? [na, nb] : [nb, na]
  return longer.startsWith(shorter + ' ')
}

// Generate unique ID for contacts
const generateContactId = () => `contact_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`

function FieldGroupSection({
  group,
  fields,
  customFieldValues,
  setCustomFieldValues,
  isLoading,
}: {
  group: FieldGroup
  fields: FieldConfig[]
  customFieldValues: Record<string, string>
  setCustomFieldValues: React.Dispatch<React.SetStateAction<Record<string, string>>>
  isLoading: boolean
}) {
  const [collapsed, setCollapsed] = useState(group.collapsed ?? false)

  return (
    <div className="border rounded-lg overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-2 bg-muted/50 hover:bg-muted transition-colors text-sm font-semibold"
        onClick={() => setCollapsed(c => !c)}
      >
        <span>{group.name}</span>
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {!collapsed && (
        <div className="p-4 grid grid-cols-2 gap-4">
          {fields.map((cf) => (
            <div key={cf.id} className={cn('space-y-2', (cf.type === 'text' || cf.type === 'textarea' || cf.type === 'formula') && 'col-span-2')}>
              <Label htmlFor={`cf_${cf.id}`}>
                {cf.name}
                {cf.required && <span className="text-destructive ml-1">*</span>}
                {cf.prefix && <span className="text-muted-foreground ml-1 text-xs">({cf.prefix})</span>}
                {cf.suffix && <span className="text-muted-foreground ml-1 text-xs">({cf.suffix})</span>}
              </Label>

              {cf.type === 'formula' && (
                <div className="h-10 px-3 py-2 rounded-md border border-input bg-muted/30 text-muted-foreground text-sm flex items-center">
                  <span className="italic text-xs text-muted-foreground mr-2">[computed]</span>
                  {customFieldValues[cf.id] ?? '—'}
                </div>
              )}

              {cf.type === 'textarea' && (
                <Textarea
                  id={`cf_${cf.id}`}
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={e => setCustomFieldValues(p => ({ ...p, [cf.id]: e.target.value }))}
                  disabled={isLoading}
                  className="min-h-[100px] resize-y"
                />
              )}

              {cf.type === 'text' && (
                <Input
                  id={`cf_${cf.id}`}
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={e => setCustomFieldValues(p => ({ ...p, [cf.id]: e.target.value }))}
                  disabled={isLoading}
                />
              )}

              {cf.type === 'number' && (
                <Input
                  id={`cf_${cf.id}`}
                  type="number"
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={e => setCustomFieldValues(p => ({ ...p, [cf.id]: e.target.value }))}
                  disabled={isLoading}
                />
              )}

              {cf.type === 'date' && (
                <DateInput
                  id={`cf_${cf.id}`}
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={(v) => setCustomFieldValues(p => ({ ...p, [cf.id]: v }))}
                  disabled={isLoading}
                />
              )}

              {cf.type === 'select' && (
                <DropdownField
                  field={cf}
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={val => setCustomFieldValues(p => ({ ...p, [cf.id]: val }))}
                  disabled={isLoading}
                />
              )}

              {cf.type === 'checkbox' && (
                <div className="flex items-center gap-2 h-10">
                  <input
                    id={`cf_${cf.id}`}
                    type="checkbox"
                    className="h-4 w-4 rounded border-input accent-primary"
                    checked={customFieldValues[cf.id] === 'true'}
                    onChange={e => setCustomFieldValues(p => ({ ...p, [cf.id]: String(e.target.checked) }))}
                    disabled={isLoading}
                  />
                  <label htmlFor={`cf_${cf.id}`} className="text-sm text-muted-foreground">
                    {cf.name}
                  </label>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function LeadForm({ open, onClose, onSave, existingLeads = [] }: LeadFormProps) {
  const salesStages       = useSalesStages()
  const solutions         = useSolutions()
  const getDefaultProb    = useDefaultProbability()
  const customFields      = useCustomFields()
  const fieldGroups       = useFieldGroups()
  const coreFieldVis      = useCoreFieldVisibility()
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({})

  // Default the "Created Date" field, and any required date field, to today whenever the form
  // opens, without overwriting anything the user has already entered.
  useEffect(() => {
    if (!open) return
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const defaults: Record<string, string> = {}
    for (const cf of customFields) {
      if (cf.type !== 'date') continue
      if (cf.required || cf.name.trim().toLowerCase() === 'created date') defaults[cf.id] = today
    }
    if (Object.keys(defaults).length > 0) {
      setCustomFieldValues(prev => ({ ...defaults, ...prev }))
    }
  }, [open, customFields])

  const [companyId, setCompanyId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [contacts, setContacts] = useState<Contact[]>([
    { id: generateContactId(), name: '', phone: '', email: '', designation: '', isPrimary: true }
  ])
  const [contactError, setContactError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(leadSchema),
    defaultValues: {
      companyName: '',
      solution: '',
      salesStage: 'Meeting Pending',
      estimatedRevenue: 0,
      probability: 25,
    },
  })

  const probability = watch('probability')

  // Group custom fields by their group property, sorted by order
  const fieldsByGroup = useMemo(() => {
    const grouped = new Map<string, FieldConfig[]>()
    for (const cf of customFields) {
      const groupId = cf.group ?? 'grp_general'
      const list = grouped.get(groupId) ?? []
      list.push(cf)
      grouped.set(groupId, list)
    }
    // Sort fields within each group by order
    for (const [, list] of grouped) {
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    }
    return grouped
  }, [customFields])

  // Sort groups by order
  const sortedGroups = useMemo(() => {
    const groups = fieldGroups.length > 0
      ? [...fieldGroups].sort((a, b) => a.order - b.order)
      : [{ id: 'grp_general', name: 'Additional Fields', order: 0 }]
    return groups.filter(g => fieldsByGroup.has(g.id))
  }, [fieldGroups, fieldsByGroup])

  const addContact = () => {
    setContacts([
      ...contacts,
      { id: generateContactId(), name: '', phone: '', email: '', designation: '', isPrimary: false }
    ])
  }

  // When an existing company is picked, pre-fill the contact rows with the contacts we already know for it:
  // first the contacts used on its existing leads (newest lead first), then its saved company contacts.
  // Duplicates (same name) are merged. The rows stay fully editable; more can be added or removed as usual.
  const fillContactsFromCompany = async (selectedCompanyId: string, selectedCompanyName: string) => {
    type Candidate = { name?: string; phone?: string | null; email?: string | null; designation?: string | null }
    const candidates: Candidate[] = []

    const wantedName = selectedCompanyName.trim().toLowerCase()
    const sameCompany = existingLeads
      .filter(l => l.companyId === selectedCompanyId || (!l.companyId && l.companyName?.trim().toLowerCase() === wantedName))
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
    for (const lead of sameCompany) candidates.push(...(lead.contacts ?? []))

    try {
      candidates.push(...await getContactsByCompany(selectedCompanyId))
    } catch {
      // No accessible company contacts (or the lookup failed): the leads' contacts are still used.
    }

    // Merge records of the same person: same email, same phone (last 9 digits), or the same name once
    // titles (Mr/Ms/Dr...) are ignored and one name is the start of the other ("Sachithra" / "Ms. Sachithra W.").
    const unique: Contact[] = []
    for (const c of candidates) {
      const name = (c.name ?? '').trim()
      if (!name) continue
      const next: Contact = {
        id: generateContactId(),
        name,
        phone: (c.phone ?? '').trim(),
        email: (c.email ?? '').trim(),
        designation: (c.designation ?? '').trim(),
        isPrimary: false,
      }
      const seen = unique.find(u => isSamePerson(u, next))
      if (!seen) { unique.push(next); continue }
      // Keep the most complete name and fill any blanks from the duplicate.
      if (next.name.length > seen.name.length) seen.name = next.name
      if (!seen.phone) seen.phone = next.phone
      if (!seen.email) seen.email = next.email
      if (!seen.designation) seen.designation = next.designation
    }
    const fromCompany = unique.slice(0, 10)
    if (fromCompany.length === 0) return

    setContacts(prev => {
      const typed = prev.filter(c => c.name.trim() || c.phone.trim() || c.email?.trim() || c.designation?.trim())
      if (typed.length === 0) {
        fromCompany[0].isPrimary = true
        return fromCompany
      }
      // Keep what the user already typed; add the contacts that aren't there yet.
      const have = new Set(typed.map(c => c.name.trim().toLowerCase()))
      const extra = fromCompany.filter(c => !have.has(c.name.trim().toLowerCase()))
      const merged = [...typed, ...extra]
      if (!merged.some(c => c.isPrimary)) merged[0].isPrimary = true
      return merged
    })
    setContactError(null)
  }

  const removeContact = (id: string) => {
    if (contacts.length === 1) return
    const newContacts = contacts.filter(c => c.id !== id)
    // Ensure at least one is primary
    if (!newContacts.some(c => c.isPrimary) && newContacts.length > 0) {
      newContacts[0].isPrimary = true
    }
    setContacts(newContacts)
  }

  const updateContact = (id: string, field: keyof Contact, value: string | boolean) => {
    setContacts(contacts.map(c => {
      if (c.id === id) {
        return { ...c, [field]: value }
      }
      // If setting primary, unset others
      if (field === 'isPrimary' && value === true) {
        return { ...c, isPrimary: c.id === id }
      }
      return c
    }))
    setContactError(null)
  }

  const onSubmit = async (data: FormData) => {
    // Validate at least one contact has a name
    const hasValidContact = contacts.some(c => c.name.trim() !== '')
    if (!hasValidContact) {
      setContactError('At least one contact with a name is required')
      return
    }

    // Filter out empty contacts
    const validContacts = contacts.filter(c => c.name.trim() !== '')

    // Validate required custom fields (skip formula fields)
    for (const cf of customFields) {
      if (cf.type === 'formula') continue
      if (cf.required && !customFieldValues[cf.id]?.trim()) {
        toast.error(`"${cf.name}" is required`)
        return
      }
    }

    setIsLoading(true)
    try {
      await onSave({
        ...data,
        companyId: companyId || undefined,
        contacts: validContacts,
        salesStage: data.salesStage as SalesStage,
        customFields: customFieldValues,
      })
      toast.success('Lead created successfully')
      reset()
      setCompanyId('')
      setCustomFieldValues({})
      setContacts([{ id: generateContactId(), name: '', phone: '', email: '', designation: '', isPrimary: true }])
      onClose()
    } catch (error) {
      console.error('Error creating lead:', error)
      toast.error('Failed to create lead. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleClose = () => {
    reset()
    setCompanyId('')
    setContacts([{ id: generateContactId(), name: '', phone: '', email: '', designation: '', isPrimary: true }])
    setCustomFieldValues({})
    setContactError(null)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create New Lead</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="companyName">Company Name *</Label>
              <CompanyPicker
                value={companyId}
                name={watch('companyName')}
                onChange={(id, cname) => {
                  setCompanyId(id)
                  setValue('companyName', cname, { shouldValidate: true })
                  void fillContactsFromCompany(id, cname)
                }}
              />
              {errors.companyName && (
                <p className="text-xs text-red-500">{errors.companyName.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="solution">Solution *</Label>
              <Select
                value={watch('solution')}
                onValueChange={(value) => setValue('solution', value)}
                disabled={isLoading}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select solution" />
                </SelectTrigger>
                <SelectContent>
                  {solutions.map((s) => (
                    <SelectItem key={s.id} value={s.name}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.solution && (
                <p className="text-xs text-red-500">{errors.solution.message}</p>
              )}
            </div>
          </div>

          {/* Contacts Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-base">Contacts *</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addContact}
                disabled={isLoading}
              >
                <UserPlus className="h-4 w-4 mr-1" />
                Add Contact
              </Button>
            </div>

            {contactError && (
              <p className="text-xs text-red-500">{contactError}</p>
            )}

            <div className="space-y-3">
              {contacts.map((contact) => (
                <Card key={contact.id} className={cn(
                  'relative',
                  contact.isPrimary && 'ring-2 ring-primary'
                )}>
                  <CardContent className="p-3">
                    {contact.isPrimary && (
                      <span className="absolute -top-2 left-3 bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded">
                        Primary
                      </span>
                    )}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Name *</Label>
                        <Input
                          value={contact.name}
                          onChange={(e) => updateContact(contact.id, 'name', e.target.value)}
                          placeholder="Contact name"
                          disabled={isLoading}
                          className="h-9"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Phone</Label>
                        <Input
                          value={contact.phone}
                          onChange={(e) => updateContact(contact.id, 'phone', e.target.value)}
                          placeholder="Phone number"
                          disabled={isLoading}
                          className="h-9"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Email</Label>
                        <Input
                          value={contact.email || ''}
                          onChange={(e) => updateContact(contact.id, 'email', e.target.value)}
                          placeholder="Email"
                          disabled={isLoading}
                          className="h-9"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Designation</Label>
                        <Input
                          value={contact.designation || ''}
                          onChange={(e) => updateContact(contact.id, 'designation', e.target.value)}
                          placeholder="Title/Role"
                          disabled={isLoading}
                          className="h-9"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 mt-2">
                      {!contact.isPrimary && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => updateContact(contact.id, 'isPrimary', true)}
                          disabled={isLoading}
                          className="text-xs"
                        >
                          <Star className="h-3 w-3 mr-1" />
                          Set Primary
                        </Button>
                      )}
                      {contacts.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeContact(contact.id)}
                          disabled={isLoading}
                          className="text-destructive text-xs"
                        >
                          <Trash2 className="h-3 w-3 mr-1" />
                          Remove
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">

            <div className="space-y-2">
              <Label htmlFor="salesStage">Sales Stage</Label>
              <Select
                value={watch('salesStage')}
                onValueChange={(value) => {
                  setValue('salesStage', value)
                  setValue('probability', getDefaultProb(value as SalesStage))
                }}
                disabled={isLoading}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select stage" />
                </SelectTrigger>
                <SelectContent>
                  {salesStages.map((stage) => (
                    <SelectItem key={stage.id} value={stage.name}>
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full inline-block" style={{ backgroundColor: stage.color }} />
                        {stage.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="estimatedRevenue">Estimated Revenue (LKR)</Label>
              <Input
                id="estimatedRevenue"
                type="number"
                {...register('estimatedRevenue')}
                disabled={isLoading}
                placeholder="0"
              />
            </div>

            {coreFieldVis.probability !== false && (
              <div className="space-y-2 col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Probability</Label>
                  <span className="text-sm font-medium">{probability}%</span>
                </div>
                <Slider
                  value={[probability || 0]}
                  onValueChange={([value]) => setValue('probability', value)}
                  max={100}
                  step={5}
                  disabled={isLoading}
                />
              </div>
            )}
          </div>

          {/* Custom fields — grouped and collapsible */}
          {sortedGroups.length > 0 && (
            <div className="space-y-3">
              {sortedGroups.map((group) => {
                const fields = fieldsByGroup.get(group.id) ?? []
                return (
                  <FieldGroupSection
                    key={group.id}
                    group={group}
                    fields={fields}
                    customFieldValues={customFieldValues}
                    setCustomFieldValues={setCustomFieldValues}
                    isLoading={isLoading}
                  />
                )
              })}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span className="ml-2">Create Lead</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
