import { apiFetch } from './apiClient';
import type { Lead } from '../models';

// Job leads hide their price from some roles (null); the UI works with numbers.
export const getLeads = async () =>
  (await apiFetch<Lead[]>('/api/leads')).map((l) => ({ ...l, estimatedRevenue: l.estimatedRevenue ?? 0 }));

export const getDeletedLeads = () =>
  apiFetch<Lead[]>('/api/leads/deleted');

export const getLeadById = (id: string) =>
  apiFetch<Lead>(`/api/leads/${id}`);

export const createLead = (data: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>) =>
  apiFetch<Lead>('/api/leads', {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateLead = (id: string, data: Partial<Lead>) =>
  apiFetch<Lead>(`/api/leads/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const reassignLead = (leadId: string, ownerId: string) =>
  apiFetch<Lead>(`/api/leads/${leadId}/owner`, {
    method: 'PATCH',
    body: JSON.stringify({ ownerId }),
  });

/** For a job this makes it inactive (admin only) and needs a reason. */
export const deleteLead = (id: string, reason?: string) =>
  apiFetch<{ success: boolean }>(`/api/leads/${id}`, {
    method: 'DELETE',
    ...(reason ? { body: JSON.stringify({ reason }) } : {}),
  });

export const restoreLead = (id: string) =>
  apiFetch<Lead>(`/api/leads/${id}/restore`, { method: 'PUT' });

export const getLeadCountByUser = async (userId: string): Promise<number> => {
  const leads = await apiFetch<Lead[]>('/api/leads');
  return leads.filter(l => l.ownerId === userId).length;
};

export const bulkUpdateLeads = (
  ids: string[],
  update: { salesStage?: string; ownerId?: string; ownerEmail?: string }
) =>
  apiFetch<{ results: { id: string; ok: boolean }[]; updated: number }>('/api/leads/bulk', {
    method: 'PATCH',
    body: JSON.stringify({ ids, update }),
  });

export const bulkDeleteLeads = (ids: string[]) =>
  apiFetch<{ deleted: number; skippedJobs: number }>('/api/leads/bulk', {
    method: 'DELETE',
    body: JSON.stringify({ ids }),
  });

export const reassignLeads = async (
  fromUserId: string,
  toUserId: string,
  toUserEmail: string
): Promise<number> => {
  const leads = await apiFetch<Lead[]>('/api/leads');
  const toReassign = leads.filter(l => l.ownerId === fromUserId);
  await Promise.all(
    toReassign.map(l =>
      apiFetch(`/api/leads/${l.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ownerId: toUserId, ownerEmail: toUserEmail }),
      })
    )
  );
  return toReassign.length;
};
