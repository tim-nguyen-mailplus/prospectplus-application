import { auth } from '@/lib/firebase';
import { Lead, Operator } from '@/lib/types';
import {
  CustomerRunScheduleSummary,
  CustomerScheduleDriftItem,
  CustomerScheduledVisit,
  DailyRunException,
  FranchiseeRunScheduleDoc,
} from '@/lib/run-schedule-types';

async function buildAuthHeaders(uid?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    headers['x-user-uid'] = currentUser.uid;
    try {
      const token = await currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    } catch {
      // Fallback to x-user-uid header
    }
  } else if (uid) {
    headers['x-user-uid'] = uid;
  }
  return headers;
}

export interface CustomerScheduleLookupResponse {
  success: boolean;
  customerId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  hasSavedSchedule: boolean;
  savedVisits: CustomerScheduledVisit[];
  suggestedVisits: CustomerScheduledVisit[];
  runScheduleSummary: CustomerRunScheduleSummary | null;
  operators: Operator[];
  message?: string;
}

export interface FranchiseeScheduleLookupResponse {
  success: boolean;
  scheduleDoc: FranchiseeRunScheduleDoc | null;
  customers: Array<Lead & { id: string; companyName: string }>;
  operators: Operator[];
  driftItems: CustomerScheduleDriftItem[];
  message?: string;
}

export async function fetchCustomerRunSchedule(
  customerId: string,
  uid?: string
): Promise<CustomerScheduleLookupResponse> {
  const headers = await buildAuthHeaders(uid);
  const params = new URLSearchParams({ customerId });
  if (uid) params.set('uid', uid);

  const res = await fetch(`/api/run-schedules?${params.toString()}`, {
    method: 'GET',
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to load customer run schedule.');
  }
  return data;
}

export async function fetchFranchiseeRunSchedule(params: {
  franchiseeId?: string;
  franchiseeName?: string;
  uid?: string;
}): Promise<FranchiseeScheduleLookupResponse> {
  const headers = await buildAuthHeaders(params.uid);
  const search = new URLSearchParams();
  if (params.franchiseeId) search.set('franchiseeId', params.franchiseeId);
  if (params.franchiseeName) search.set('franchiseeName', params.franchiseeName);
  if (params.uid) search.set('uid', params.uid);

  const res = await fetch(`/api/run-schedules?${search.toString()}`, {
    method: 'GET',
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to load franchisee run schedule.');
  }
  return data;
}

export async function saveCustomerRunSchedule(payload: {
  customerId: string;
  franchiseeId?: string;
  franchiseeName?: string;
  visits: CustomerScheduledVisit[];
  defaultOperatorId?: string;
  defaultOperatorName?: string;
  accessNotes?: string;
  uid?: string;
}): Promise<{ success: boolean; runSchedule: CustomerRunScheduleSummary }> {
  const headers = await buildAuthHeaders(payload.uid);
  const res = await fetch('/api/run-schedules', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'upsert_customer_schedule',
      ...payload,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to save customer run schedule.');
  }
  return data;
}

export async function syncFranchiseeScheduleFromServices(payload: {
  franchiseeId?: string;
  franchiseeName?: string;
  customerIds?: string[];
  defaultOperatorId?: string;
  defaultOperatorName?: string;
  uid?: string;
}): Promise<{
  success: boolean;
  message: string;
  scheduleDoc: FranchiseeRunScheduleDoc;
  driftItems: CustomerScheduleDriftItem[];
}> {
  const headers = await buildAuthHeaders(payload.uid);
  const res = await fetch('/api/run-schedules', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'sync_from_services',
      ...payload,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to sync schedules from customer services.');
  }
  return data;
}

export async function saveFranchiseeRunSchedule(payload: {
  franchiseeId?: string;
  franchiseeName?: string;
  visits: CustomerScheduledVisit[];
  exceptions?: DailyRunException[];
  defaultAmStartTime?: string;
  defaultPmStartTime?: string;
  defaultStopDurationMinutes?: number;
  uid?: string;
}): Promise<{
  success: boolean;
  scheduleDoc: FranchiseeRunScheduleDoc;
}> {
  const headers = await buildAuthHeaders(payload.uid);
  const res = await fetch('/api/run-schedules', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'save_franchisee_schedule',
      ...payload,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to save franchisee run schedule.');
  }
  return data;
}

export async function updateSingleScheduledVisit(payload: {
  franchiseeId?: string;
  franchiseeName?: string;
  visit: CustomerScheduledVisit;
  uid?: string;
}): Promise<{
  success: boolean;
  visit: CustomerScheduledVisit;
  scheduleDoc: FranchiseeRunScheduleDoc;
}> {
  const headers = await buildAuthHeaders(payload.uid);
  const res = await fetch('/api/run-schedules', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to update scheduled visit.');
  }
  return data;
}

export async function deleteScheduledVisit(params: {
  visitId?: string;
  customerId?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  uid?: string;
}): Promise<{ success: boolean; visits: CustomerScheduledVisit[] }> {
  const headers = await buildAuthHeaders(params.uid);
  const search = new URLSearchParams();
  if (params.visitId) search.set('visitId', params.visitId);
  if (params.customerId) search.set('customerId', params.customerId);
  if (params.franchiseeId) search.set('franchiseeId', params.franchiseeId);
  if (params.franchiseeName) search.set('franchiseeName', params.franchiseeName);
  if (params.uid) search.set('uid', params.uid);

  const res = await fetch(`/api/run-schedules?${search.toString()}`, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || 'Failed to delete scheduled visit.');
  }
  return data;
}
