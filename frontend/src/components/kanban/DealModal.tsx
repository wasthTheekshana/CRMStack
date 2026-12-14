import { useState, useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Loader2, Save, Trash2, UserPlus, Star, AlertCircle, ChevronDown, ChevronRight } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { Lead, SalesStage, Contact } from '@/types'
import {
  useSalesStages,
  useSolutions,
  useDefaultProbability,
  useCustomFields,
  useFieldGroups,
  useCoreFieldVisibility,
} from '@/store/tenantStore'
import type { FieldConfig, FieldGroup } from '@/store/tenantStore'
import { useAuthStore, useIsAdmin } from '@/store/authStore'
import { ReassignOwnerSelect } from '@/components/leads/ReassignOwnerSelect'
import { LeadExpiryPanel } from '@/components/leads/LeadExpiryPanel'
import { getLeadCreatedAt } from '@/lib/utils/leadAge'
import { ActivityTasksTab } from '@/components/leads/ActivityTasksTab'
import { AttachmentsPanel } from '@/components/leads/AttachmentsPanel'
import { JobWorkflowPanel } from '@/components/jobs/JobWorkflowPanel'

import { cn } from '@/lib/utils/cn'
import { fieldsForJob } from '@/lib/jobDisplay'
import { canEditLead } from '@/lib/leadAccess'

const dealSchema = z.object({
  companyName: z.string().min(1, 'Company name is required'),
  solution: z.string().min(1, 'Solution is required'),
  salesStage: z.string(),
  estimatedRevenue: z.coerce.number().min(0),
  probability: z.coerce.number().min(0).max(100),
})

type DealFormData = z.infer<typeof dealSchema>

interface DealModalProps {
  lead: Lead | null
  open: boolean
  onClose: () => void
  onSave: (id: string, data: Partial<Lead>) => Promise<unknown>
  onDelete?: (id: string, reason?: string) => Promise<unknown>
  onExpiryChanged?: () => void
  /** Called after a job workflow action or price change so the board can reload. */
  onJobChanged?: () => void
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
                <Input
                  id={`cf_${cf.id}`}
                  type="date"
                  value={customFieldValues[cf.id] ?? ''}
                  onChange={e => setCustomFieldValues(p => ({ ...p, [cf.id]: e.target.value }))}
                  disabled={isLoading}
                />
              )}

              {cf.type === 'select' && (
                <Select
                  value={customFieldValues[cf.id] ?? ''}
                  onValueChange={val => setCustomFieldValues(p => ({ ...p, [cf.id]: val }))}
                  disabled={isLoading}
                >
                  <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>
                    {cf.options.map(opt => (
                      <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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

export function DealModal({
  lead,
  open,
  onClose,
  onSave,
  onDelete,
  onExpiryChanged,
  onJobChanged,
}: DealModalProps) {
  const salesStages      = useSalesStages()
  const solutions        = useSolutions()
  const getDefaultProb   = useDefaultProbability()
  const isAdmin          = useIsAdmin()
  const userProfile      = useAuthStore((state) => state.userProfile)
  const tenantFields     = useCustomFields()
  const fieldGroups      = useFieldGroups()
  const coreFieldVis     = useCoreFieldVisibility()

  const [activeTab, setActiveTab] = useState<'details' | 'activity' | 'attachments' | 'job'>('details')
  const [isLoading, setIsLoading] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [validationError, setValidationError] = useState<string | null>(null)
  const [ownerState, setOwnerState] = useState<{ ownerId: string; ownerEmail: string } | null>(null)
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({})

  // Jobs leave out the document scanning fields; their saved values are kept untouched.
  const customFields = useMemo(
    () => (lead?.jobStage ? fieldsForJob(tenantFields) : tenantFields),
    [tenantFields, lead?.jobStage],
  )

  // Reset tab when modal opens a different lead
  useEffect(() => {
    setActiveTab(lead?.jobStage ? 'job' : 'details')
  }, [lead?.id, lead?.jobStage])

  // A job's stage and price belong to its workflow, not to the generic form.
  const isJob = !!lead?.jobStage

  // Sync local owner state when lead changes
  useEffect(() => {
    if (lead) {
      setOwnerState({ ownerId: lead.ownerId, ownerEmail: lead.ownerEmail })
    } else {
      setOwnerState(null)
    }
  }, [lead])

  // Pre-populate customFieldValues from lead.customFields when lead changes
  useEffect(() => {
    if (lead) {
      const vals: Record<string, string> = {}
      for (const cf of tenantFields) {
        const saved = lead.customFields?.[cf.id]
        vals[cf.id] = saved != null ? String(saved) : ''
      }
      setCustomFieldValues(vals)
    }
  }, [lead, tenantFields])

  // Initialize contacts when lead changes
  useEffect(() => {
    if (lead) {
      if (lead.contacts && lead.contacts.length > 0) {
        setContacts(lead.contacts.map(c => ({ ...c, id: c.id || generateContactId() })))
      } else if (lead.contactName) {
        // Legacy: convert single contact to array
        setContacts([{
          id: generateContactId(),
          name: lead.contactName,
          phone: lead.contactNumber || '',
          isPrimary: true
        }])
      } else {
        setContacts([{ id: generateContactId(), name: '', phone: '', isPrimary: true }])
      }
    }
  }, [lead])

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<DealFormData>({
    resolver: zodResolver(dealSchema),
    defaultValues: {
      companyName: '',
      solution: '',
      salesStage: 'Meeting Pending',
      estimatedRevenue: 0,
      probability: 25,
    },
  })

  // Reset form when lead changes
  useEffect(() => {
    if (lead) {
      reset({
        companyName: lead.companyName,
        solution: lead.solution,
        salesStage: lead.salesStage,
        estimatedRevenue: lead.estimatedRevenue,
        probability: lead.probability,
      })
    }
  }, [lead, reset])

  const probability = watch('probability')
  const salesStage = watch('salesStage')
  const estimatedRevenue = watch('estimatedRevenue')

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

  const removeContact = (id: string) => {
    if (contacts.length === 1) return
    const newContacts = contacts.filter(c => c.id !== id)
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
      if (field === 'isPrimary' && value === true) {
        return { ...c, isPrimary: c.id === id }
      }
      return c
    }))
  }

  const onSubmit = async (data: DealFormData) => {
    if (!lead) return

    setValidationError(null)

    // Validate: Proposal Sent stage requires Estimated Revenue > 0
    if (data.salesStage === 'Proposal Sent' && (!data.estimatedRevenue || data.estimatedRevenue <= 0)) {
      setValidationError('Estimated Revenue must be greater than 0 for Proposal Sent stage')
      return
    }

    // Validate at least one contact
    const validContacts = contacts.filter(c => c.name.trim() !== '')
    if (validContacts.length === 0) {
      setValidationError('At least one contact with a name is required')
      return
    }

    setIsLoading(true)
    try {
      // Clean contacts: replace undefined values with empty strings to prevent Firestore errors
      const cleanedContacts = validContacts.map(c => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email || '',
        designation: c.designation || '',
        isPrimary: c.isPrimary,
      }))

      // Validate required custom fields (skip formula fields)
      for (const cf of customFields) {
        if (cf.type === 'formula') continue
        if (cf.required && !customFieldValues[cf.id]?.trim()) {
          setValidationError(`"${cf.name}" is required`)
          return
        }
      }

      await onSave(lead.id, {
        companyName: data.companyName,
        solution: data.solution,
        salesStage: data.salesStage as SalesStage,
        estimatedRevenue: data.estimatedRevenue,
        probability: data.probability,
        contacts: cleanedContacts,
        ownerId: ownerState?.ownerId ?? lead.ownerId,
        ownerEmail: ownerState?.ownerEmail ?? lead.ownerEmail,
        customFields: customFieldValues,
      })
      toast.success('Deal updated successfully')
      onClose()
    } catch (error: unknown) {
      console.error('Error saving deal:', error)
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred'
      toast.error(`Failed to update deal: ${errorMessage}`)
    } finally {
      setIsLoading(false)
    }
  }

  const handleDelete = async () => {
    if (!lead || !onDelete) return

    let reason: string | undefined
    if (isJob) {
      reason = window.prompt('Why is this job being made inactive?')?.trim()
      if (!reason) return
    } else if (!confirm('Are you sure you want to delete this deal?')) return

    setIsDeleting(true)
    try {
      await onDelete(lead.id, reason)
      toast.success(isJob ? 'Job made inactive' : 'Deal deleted successfully')
      onClose()
    } catch (error: unknown) {
      console.error('Error deleting deal:', error)
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred'
      toast.error(`Failed to ${isJob ? 'make the job inactive' : 'delete deal'}: ${errorMessage}`)
    } finally {
      setIsDeleting(false)
    }
  }

  if (!lead) return null

  // Others who can see the lead (e.g. a job's Operation Manager) get the Details tab read-only.
  const canEdit = canEditLead(lead, userProfile)
  const locked = isLoading || !canEdit

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Job</DialogTitle>
        </DialogHeader>

        {/* Tab bar — only when editing an existing lead */}
        {lead && (
          <div className="flex border-b mb-4 -mt-2">
            {isJob && (
              <button
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === 'job'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => setActiveTab('job')}
              >
                Job
              </button>
            )}
            <button
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'details'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => setActiveTab('details')}
            >
              Details
            </button>
            <button
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'activity'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => setActiveTab('activity')}
            >
              Activity & Tasks
            </button>
            <button
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === 'attachments'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => setActiveTab('attachments')}
            >
              Attachments
            </button>
          </div>
        )}

        {activeTab === 'details' && (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {validationError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {validationError}
            </div>
          )}

          {!canEdit && (
            <p className="p-3 rounded-lg border bg-muted/50 text-sm text-muted-foreground">
              Read only. Only {ownerState?.ownerEmail ?? lead.ownerEmail} (the owner) or an admin can change these details.
            </p>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="companyName">Company Name *</Label>
              <Input
                id="companyName"
                {...register('companyName')}
                disabled={locked}
              />
              {errors.companyName && (
                <p className="text-xs text-red-500">{errors.companyName.message}</p>
              )}
            </div>

            <div className="space-y-2">
              {isJob ? (
                <>
                  {/* A job's "solution" is the free-text scope typed when it was logged. */}
                  <Label htmlFor="solution">Service / scope *</Label>
                  <Input id="solution" {...register('solution')} disabled={locked} />
                </>
              ) : (
                <>
                  <Label htmlFor="solution">Solution *</Label>
                  <Select
                    value={watch('solution')}
                    onValueChange={(value) => setValue('solution', value)}
                    disabled={locked}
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
                </>
              )}
            </div>
          </div>

          {/* Contacts Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-base">Contacts</Label>
              {canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addContact}
                  disabled={locked}
                >
                  <UserPlus className="h-4 w-4 mr-1" />
                  Add
                </Button>
              )}
            </div>

            <div className="space-y-2">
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
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      <Input
                        value={contact.name}
                        onChange={(e) => updateContact(contact.id, 'name', e.target.value)}
                        placeholder="Name"
                        disabled={locked}
                        className="h-8 text-sm"
                      />
                      <Input
                        value={contact.phone}
                        onChange={(e) => updateContact(contact.id, 'phone', e.target.value)}
                        placeholder="Phone"
                        disabled={locked}
                        className="h-8 text-sm"
                      />
                      <Input
                        value={contact.email || ''}
                        onChange={(e) => updateContact(contact.id, 'email', e.target.value)}
                        placeholder="Email"
                        disabled={locked}
                        className="h-8 text-sm"
                      />
                      <Input
                        value={contact.designation || ''}
                        onChange={(e) => updateContact(contact.id, 'designation', e.target.value)}
                        placeholder="Designation"
                        disabled={locked}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1 mt-2">
                      {canEdit && !contact.isPrimary && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => updateContact(contact.id, 'isPrimary', true)}
                          disabled={locked}
                          className="h-6 text-xs px-2"
                        >
                          <Star className="h-3 w-3 mr-1" />
                          Primary
                        </Button>
                      )}
                      {canEdit && contacts.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeContact(contact.id)}
                          disabled={locked}
                          className="h-6 text-xs px-2 text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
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
                  setValidationError(null)
                }}
                disabled={locked || isJob}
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
              <Label htmlFor="estimatedRevenue" className={cn(
                salesStage === 'Proposal Sent' && 'text-primary font-medium'
              )}>
                Estimated Revenue (LKR) {salesStage === 'Proposal Sent' && '*'}
              </Label>
              <Input
                id="estimatedRevenue"
                type="number"
                {...register('estimatedRevenue')}
                disabled={locked || isJob}
                className={cn(
                  salesStage === 'Proposal Sent' && (!estimatedRevenue || estimatedRevenue <= 0) && 'border-red-500'
                )}
              />
              {salesStage === 'Proposal Sent' && (
                <p className="text-xs text-muted-foreground">
                  Required for Proposal Sent stage
                </p>
              )}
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
                  disabled={locked}
                />
              </div>
            )}

            <div className="space-y-2 col-span-2">
              <Label>Owner</Label>
              {isAdmin ? (
                <ReassignOwnerSelect
                  leadId={lead.id}
                  currentOwnerId={ownerState?.ownerId ?? lead.ownerId}
                  onReassigned={(updated) => {
                    // ReassignOwnerSelect already persisted the change; sync display state.
                    setOwnerState({ ownerId: updated.ownerId, ownerEmail: updated.ownerEmail })
                  }}
                />
              ) : (
                <span className="text-sm text-muted-foreground py-1">
                  {ownerState?.ownerEmail ?? lead.ownerEmail}
                </span>
              )}
            </div>

            <div className="space-y-2 col-span-2">
              <Label>Timeline</Label>
              <LeadExpiryPanel
                leadId={lead.id}
                ownerId={ownerState?.ownerId ?? lead.ownerId}
                createdAt={getLeadCreatedAt(lead, tenantFields)}
                onChanged={onExpiryChanged}
              />
            </div>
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
                    isLoading={locked}
                  />
                )
              })}
            </div>
          )}

          <DialogFooter className="flex justify-between">
            <div>
              {canEdit && onDelete && (!isJob || isAdmin) && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={isLoading || isDeleting}
                >
                  {isDeleting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span className="ml-2">{isJob ? 'Make inactive' : 'Delete'}</span>
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isLoading}
              >
                {canEdit ? 'Cancel' : 'Close'}
              </Button>
              {canEdit && (
                <Button type="submit" disabled={locked}>
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span className="ml-2">Save Changes</span>
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
        )}

        {activeTab === 'activity' && lead && (
          <div className="overflow-y-auto max-h-[60vh] px-1">
            <ActivityTasksTab leadId={lead.id} />
          </div>
        )}

        {activeTab === 'job' && lead && isJob && (
          <div className="overflow-y-auto max-h-[60vh] px-1">
            <JobWorkflowPanel leadId={lead.id} onChanged={onJobChanged} />
          </div>
        )}

        {activeTab === 'attachments' && lead && (
          <div className="overflow-y-auto max-h-[60vh] px-1">
            <AttachmentsPanel leadId={lead.id} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
