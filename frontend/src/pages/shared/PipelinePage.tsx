import { useState, useEffect, useMemo } from 'react'
import { Loader2, Filter } from 'lucide-react'
import { KanbanBoard } from '@/components/kanban/KanbanBoard'
import { NewJobButton } from '@/components/jobs/NewJobButton'
import { JOB_TRACK_OPTIONS, ROLE_QUEUES, matchesJobTrack, matchesRoleQueue } from '@/lib/jobFilter'
import { useLeads } from '@/hooks/useLeads'
import { useIsAdmin, useIsSales } from '@/store/authStore'
import { getSalesUsers } from '@/lib/api/collections'
import { User } from '@/types'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Kanban as KanbanPageIcon } from 'lucide-react'
import { PageTitle } from '@/components/layout/PageTitle'

export function PipelinePage() {
  const { leads, isLoading, updateLeadStage, updateLead, deleteLead, updateLeadPosition, refetch } = useLeads()
  const isAdmin = useIsAdmin()
  const isSales = useIsSales()
  const canLogJob = isAdmin || isSales
  const [selectedRole, setSelectedRole] = useState<string>('all')
  const [selectedJob, setSelectedJob] = useState<string>('all')
  const [salesUsers, setSalesUsers] = useState<User[]>([])
  const [selectedSalesPerson, setSelectedSalesPerson] = useState<string>('all')

  // Fetch sales users on mount (only for admin)
  useEffect(() => {
    if (!isAdmin) return
    const fetchSalesUsers = async () => {
      try {
        setSalesUsers(await getSalesUsers())
      } catch (error) {
        console.error('Error fetching sales users:', error)
      }
    }
    fetchSalesUsers()
  }, [isAdmin])

  // Filter leads by selected salesperson
  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (!matchesJobTrack(lead, selectedJob)) return false
      if (!isAdmin) return true
      if (selectedSalesPerson !== 'all' && lead.ownerId !== selectedSalesPerson) return false
      return matchesRoleQueue(lead, selectedRole)
    })
  }, [leads, selectedSalesPerson, selectedRole, selectedJob, isAdmin])

  // Get selected salesperson name for display
  const selectedSalesPersonName = useMemo(() => {
    if (selectedSalesPerson === 'all') return 'All Sales Reps'
    const user = salesUsers.find(u => u.uid === selectedSalesPerson)
    return user?.displayName || 'Unknown'
  }, [selectedSalesPerson, salesUsers])

  // Calculate stats for the selected filter
  const pipelineStats = useMemo(() => {
    const totalDeals = filteredLeads.length
    const totalRevenue = filteredLeads.reduce((sum, l) => sum + (l.estimatedRevenue || 0), 0)
    const weightedRevenue = filteredLeads.reduce(
      (sum, l) => sum + ((l.estimatedRevenue || 0) * (l.probability || 0)) / 100,
      0
    )
    return { totalDeals, totalRevenue, weightedRevenue }
  }, [filteredLeads])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  // Format currency for display
  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'LKR',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value)
  }

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <PageTitle icon={KanbanPageIcon}>Pipeline</PageTitle>
          <p className="text-sm text-muted-foreground">
            Drag and drop deals to update their stage
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Role filter - Admin only */}
          {isAdmin && (
            <Select value={selectedRole} onValueChange={setSelectedRole}>
              <SelectTrigger className="w-[150px]" aria-label="Filter by role">
                <SelectValue placeholder="Role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                {ROLE_QUEUES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {/* Salesperson Filter - Admin only */}
          {isAdmin && (
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <Select value={selectedSalesPerson} onValueChange={setSelectedSalesPerson}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue placeholder="Filter by rep" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sales Reps</SelectItem>
                  {salesUsers.map((user) => (
                    <SelectItem key={user.uid} value={user.uid}>
                      {user.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {canLogJob && <NewJobButton onCreated={() => refetch()} className="w-full sm:w-auto" />}
        </div>
      </div>

      {/* One pipeline per job type, each with its own stages */}
      <div role="tablist" aria-label="Job type pipeline" className="flex flex-wrap gap-1 border-b">
        {JOB_TRACK_OPTIONS.map((o) => (
          <button
            key={o.value}
            role="tab"
            aria-selected={selectedJob === o.value}
            onClick={() => setSelectedJob(o.value)}
            className={`px-4 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${
              selectedJob === o.value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {/* Active Filter Badge & Stats */}
      {isAdmin && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            {selectedSalesPerson !== 'all' && (
              <>
                <Badge variant="secondary" className="gap-1">
                  <Filter className="h-3 w-3" />
                  {selectedSalesPersonName}
                </Badge>
                <button
                  onClick={() => setSelectedSalesPerson('all')}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                >
                  Clear filter
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground">Deals:</span>
              <span className="font-semibold">{pipelineStats.totalDeals}</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground">Pipeline:</span>
              <span className="font-semibold text-blue-600">{formatCurrency(pipelineStats.totalRevenue)}</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground">Weighted:</span>
              <span className="font-semibold text-green-600">{formatCurrency(pipelineStats.weightedRevenue)}</span>
            </div>
          </div>
        </div>
      )}

      <KanbanBoard
        track={selectedJob}
        leads={filteredLeads}
        onStageChange={updateLeadStage}
        onLeadUpdate={updateLead}
        onLeadDelete={deleteLead}
        onJobChanged={refetch}
        onPositionChange={async (leadId, newPosition) => {
          await updateLeadPosition(leadId, newPosition)
        }}
      />
    </div>
  )
}
