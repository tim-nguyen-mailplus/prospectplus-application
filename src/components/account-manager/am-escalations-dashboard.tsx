"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { PageHeader } from '@/components/ui/page-header';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { calculateMonthlyValue } from '@/lib/mrr';
import type { CSRequest } from '@/lib/types';
import {
  ArrowRight,
  ExternalLink,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';

type EscalatedCSRequest = CSRequest & {
  source?: string;
  sourceEnquiryId?: string;
};

export function AmEscalationsDashboard() {
  const { user, userProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<EscalatedCSRequest[]>([]);
  const [amUsers, setAmUsers] = useState<Array<{ uid: string; displayName: string; email: string }>>([]);

  const userEmail = (user?.email || userProfile?.email || '').trim().toLowerCase();
  const isManagerOrAdmin = ['admin', 'superadmin', 'super user', 'customer success'].includes(
    (userProfile?.activeRole || '').toLowerCase()
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
  } = useStagedFilters({
    searchQuery: '',
    amEmail: isManagerOrAdmin ? 'all' : userEmail || 'all',
    amStatus: 'open',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [csSnap, cancelSnap, amRes] = await Promise.all([
        getDocs(query(collection(firestore, 'cs_requests'))),
        getDocs(query(collection(firestore, 'cancellations'), where('status', '==', 'Escalated to AM'))),
        authFetch('/api/accounts-enquiries/am-users').then((r) => r.json()).catch(() => ({ users: [] })),
      ]);

      if (Array.isArray(amRes?.users)) {
        setAmUsers(amRes.users);
      }

      const map = new Map<string, EscalatedCSRequest>();
      const ingest = (d: any) => {
        const data = d.data() || {};
        if (!data.amEscalation && data.status !== 'Escalated to AM') return;
        map.set(d.id, { id: d.id, ...data } as EscalatedCSRequest);
      };
      csSnap.docs.forEach(ingest);
      cancelSnap.docs.forEach((d) => {
        if (!map.has(d.id)) ingest(d);
      });

      const list = Array.from(map.values()).sort((a, b) => {
        const aDate = a.amEscalation?.escalatedAt || a.requestedDate || '';
        const bDate = b.amEscalation?.escalatedAt || b.requestedDate || '';
        return bDate.localeCompare(aDate);
      });
      setRequests(list);
    } catch (err) {
      console.error('[AmEscalationsDashboard] Failed to load:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      const escStatus = req.amEscalation?.status || 'pending';
      if (appliedFilters.amStatus === 'open') {
        if (escStatus !== 'pending' && escStatus !== 'in_progress') return false;
      } else if (appliedFilters.amStatus !== 'all') {
        if (escStatus !== appliedFilters.amStatus) return false;
      }

      if (appliedFilters.amEmail !== 'all') {
        const assigned = (req.amEscalation?.assignedAmEmail || '').toLowerCase();
        if (assigned !== appliedFilters.amEmail.toLowerCase()) return false;
      }

      if (q) {
        const hay = [
          req.companyName,
          req.franchiseeName || req.franchisee,
          req.amEscalation?.assignedAmName,
          req.amEscalation?.notes,
          ...(req.amEscalation?.reasons || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, appliedFilters]);

  const counts = useMemo(() => {
    const open = requests.filter(
      (r) => r.amEscalation?.status === 'pending' || r.amEscalation?.status === 'in_progress'
    ).length;
    const resolved = requests.filter(
      (r) => r.amEscalation?.status === 'resolved' || r.amEscalation?.status === 'returned_to_cs'
    ).length;
    return { total: requests.length, open, resolved };
  }, [requests]);

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6 space-y-5">
      <PageHeader
        title="AM Escalations"
        description="CS requests escalated to Account Managers for rate, frequency, service, or fuel surcharge discussions."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading} className="bg-white">
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" asChild className="bg-white">
              <Link href="/account-manager/overview">AM Overview</Link>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="bg-white border-l-4 border-l-amber-500">
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Open AM Escalations</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{counts.open}</div>
          </CardContent>
        </Card>
        <Card className="bg-white border-l-4 border-l-emerald-600">
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Resolved / Handed Back</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{counts.resolved}</div>
          </CardContent>
        </Card>
        <Card className="bg-white border-l-4 border-l-[#095c7b]">
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Total Escalated</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{counts.total}</div>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-white">
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                Search
              </label>
              <Input
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, applyFilters)}
                placeholder="Company, franchisee, reason..."
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                Account Manager
              </label>
              <SearchableSelect
                value={draftFilters.amEmail}
                onValueChange={(v) => updateDraftFilter('amEmail', v)}
                placeholder="All AMs"
                searchPlaceholder="Search AMs..."
                options={[
                  { value: 'all', label: 'All Account Managers' },
                  ...amUsers.map((u) => ({
                    value: u.email,
                    label: u.displayName,
                    sublabel: u.email,
                  })),
                ]}
                triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                Status
              </label>
              <SearchableSelect
                value={draftFilters.amStatus}
                onValueChange={(v) => updateDraftFilter('amStatus', v)}
                placeholder="Open"
                searchPlaceholder="Search status..."
                options={[
                  { value: 'open', label: `Open (${counts.open})` },
                  { value: 'pending', label: 'Pending AM Review' },
                  { value: 'in_progress', label: 'In Progress (SCF Sent)' },
                  { value: 'resolved', label: 'Resolved' },
                  { value: 'returned_to_cs', label: 'Returned to CS' },
                  { value: 'all', label: 'All Statuses' },
                ]}
                triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
              />
            </div>

            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-white overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/80">
              <TableHead className="text-xs font-semibold">Company</TableHead>
              <TableHead className="text-xs font-semibold">Assigned AM</TableHead>
              <TableHead className="text-xs font-semibold">Escalated By &amp; Reasons</TableHead>
              <TableHead className="text-xs font-semibold">Origin</TableHead>
              <TableHead className="text-xs font-semibold text-right">Est. MRR</TableHead>
              <TableHead className="text-xs font-semibold">AM Status</TableHead>
              <TableHead className="text-xs font-semibold text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-10 text-xs text-slate-500">
                  Loading AM escalations...
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-10 text-xs text-slate-500">
                  No escalations match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((req) => {
                const mrr =
                  typeof req.originalMRR === 'number'
                    ? req.originalMRR
                    : calculateMonthlyValue({ services: req.originalServices || [], customerStatus: 'Won' }, true);
                const escStatus = req.amEscalation?.status || 'pending';
                return (
                  <TableRow key={req.id} className="hover:bg-slate-50/60">
                    <TableCell className="align-top">
                      <div className="font-semibold text-xs text-slate-900">{req.companyName}</div>
                      <div className="text-[11px] text-slate-500">{req.franchiseeName || req.franchisee || '—'}</div>
                    </TableCell>
                    <TableCell className="align-top text-xs text-slate-800">
                      {req.amEscalation?.assignedAmName || 'Unassigned'}
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="text-xs font-medium text-slate-800">
                        {req.amEscalation?.escalatedBy || 'Customer Success'}
                      </div>
                      {req.amEscalation?.reasons?.length ? (
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {req.amEscalation.reasons.join(', ')}
                        </div>
                      ) : null}
                      {req.amEscalation?.notes ? (
                        <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                          {req.amEscalation.notes}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="align-top">
                      {req.sourceEnquiryId ? (
                        <Link
                          href={`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(req.sourceEnquiryId)}`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline"
                        >
                          Accounts → CS → AM
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      ) : (
                        <span className="text-[11px] text-slate-600">CS Request → AM</span>
                      )}
                    </TableCell>
                    <TableCell className="align-top text-right text-xs font-semibold tabular-nums text-slate-900">
                      ${mrr.toFixed(2)}
                    </TableCell>
                    <TableCell className="align-top">
                      <Badge
                        variant="outline"
                        className={
                          escStatus === 'resolved'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[11px]'
                            : escStatus === 'returned_to_cs'
                              ? 'bg-sky-50 text-sky-800 border-sky-200 text-[11px]'
                              : escStatus === 'in_progress'
                                ? 'bg-indigo-50 text-indigo-800 border-indigo-200 text-[11px]'
                                : 'bg-amber-100 text-amber-900 border-amber-300 text-[11px]'
                        }
                      >
                        {escStatus === 'resolved'
                          ? 'Resolved'
                          : escStatus === 'returned_to_cs'
                            ? 'Returned to CS'
                            : escStatus === 'in_progress'
                              ? 'In Progress'
                              : 'Pending AM Review'}
                      </Badge>
                    </TableCell>
                    <TableCell className="align-top text-right">
                      <Button asChild size="sm" className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white">
                        <Link href={`/account-manager/escalations/${encodeURIComponent(req.id)}`}>
                          Open Workspace
                          <ArrowRight className="w-3.5 h-3.5 ml-1" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
