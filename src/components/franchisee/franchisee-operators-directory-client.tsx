'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Operator, Franchisee } from '@/lib/types';
import { matchesPhoneSearch } from '@/lib/phone-utils';
import { auth } from '@/lib/firebase';
import { FranchiseeSwitcher } from '@/components/franchisee-switcher';
import { FullScreenLoader, UnifiedLoaderCard } from '@/components/ui/loader';
import {
  Users,
  UserPlus,
  UserX,
  UserCheck,
  Phone,
  Mail,
  Search,
  Filter,
  AlertCircle,
  Briefcase,
  Store,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ArrowLeft,
  X,
  Plus,
  ShieldAlert,
  Send,
  Building,
} from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export const OPERATOR_STATUS_CONFIG: Record<string, { label: string; badgeClass: string; dotClass: string }> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  onboarding: {
    label: 'Onboarding',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  'on leave': {
    label: 'On Leave',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  suspended: {
    label: 'Suspended',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
    dotClass: 'bg-orange-500',
  },
  inactive: {
    label: 'Inactive',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-400',
  },
  terminated: {
    label: 'Terminated',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export function getStatusStyle(status?: string) {
  const norm = (status || '').trim().toLowerCase();
  return (
    OPERATOR_STATUS_CONFIG[norm] || {
      label: status || 'Unknown',
      badgeClass: 'bg-slate-50 text-slate-600 border-slate-200',
      dotClass: 'bg-slate-400',
    }
  );
}

const EMPLOYMENT_OPTIONS = [
  'Full Time',
  'Part Time',
  'Casual',
  'Contractor',
];

const INACTIVATION_REASON_OPTIONS = [
  'Resignation / Left MailPlus',
  'End of Contract / Assignment',
  'Temporary Relocation / Extended Leave',
  'Performance / Disciplinary',
  'Territory Roster Reallocation',
  'Other',
];

export default function FranchiseeOperatorsDirectoryClient() {
  const { user, userProfile, isSuperAdmin, isImpersonating } = useAuth();
  const { toast } = useToast();

  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [territoryInfo, setTerritoryInfo] = useState<{ id: string; name: string }>({ id: '', name: '' });

  // Filtering states
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    searchQuery: '',
    statusFilter: 'ALL',
  });

  // "Inactivate Operator" modal states
  const [selectedOperatorForInactivate, setSelectedOperatorForInactivate] = useState<Operator | null>(null);
  const [inactivationReason, setInactivationReason] = useState<string>('Resignation / Left MailPlus');
  const [inactivationEffectiveDate, setInactivationEffectiveDate] = useState<string>('');
  const [inactivationNotes, setInactivationNotes] = useState<string>('');
  const [isInactivating, setIsInactivating] = useState(false);

  // "Add Operator" modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newGivenNames, setNewGivenNames] = useState('');
  const [newSurname, setNewSurname] = useState('');
  const [newTitle, setNewTitle] = useState('Mr');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newEmployment, setNewEmployment] = useState('Full Time');
  const [newTerritoryId, setNewTerritoryId] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Active territory resolution
  const linkedFranchisees = useMemo(() => {
    return Array.isArray(userProfile?.linkedFranchisees) ? userProfile.linkedFranchisees : [];
  }, [userProfile]);

  const activeFranchiseeId = useMemo(() => {
    return String(
      (userProfile as any)?.activeFranchiseeId ||
      userProfile?.franchiseeId ||
      userProfile?.franchiseeInternalId ||
      linkedFranchisees[0]?.franchiseeId ||
      ''
    ).trim();
  }, [userProfile, linkedFranchisees]);

  const activeFranchiseeName = useMemo(() => {
    const matched = linkedFranchisees.find((f: any) => String(f.franchiseeId) === activeFranchiseeId);
    return String(
      matched?.franchiseeName ||
      userProfile?.franchisee ||
      (userProfile as any)?.franchiseeName ||
      'My Territory'
    ).trim();
  }, [userProfile, linkedFranchisees, activeFranchiseeId]);

  // Load operators from API
  const fetchOperators = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const params = new URLSearchParams();
      if (activeFranchiseeId) {
        params.set('franchiseeId', activeFranchiseeId);
      }

      const res = await fetch(`/api/franchisee/operators?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setOperators(Array.isArray(data.operators) ? data.operators : []);
        if (data.franchisee) {
          setTerritoryInfo(data.franchisee);
        }
      } else {
        toast({
          variant: 'destructive',
          title: 'Error loading operators',
          description: data?.message || 'Could not retrieve operators for your territory.',
        });
      }
    } catch (err: any) {
      console.error('[fetchOperators] Error:', err);
      toast({
        variant: 'destructive',
        title: 'Network Error',
        description: 'Failed to connect to the operators service.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeFranchiseeId, toast]);

  useEffect(() => {
    fetchOperators();
  }, [fetchOperators]);

  // Set default territory for add modal
  useEffect(() => {
    if (activeFranchiseeId) {
      setNewTerritoryId(activeFranchiseeId);
    }
  }, [activeFranchiseeId]);

  // Filtered operators
  const filteredOperators = useMemo(() => {
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    return operators.filter((op) => {
      // 1. Search filter
      if (q) {
        const fullName = `${op.givenNames || ''} ${op.surname || ''}`.toLowerCase();
        const id = (op.internalId || '').toLowerCase();
        const email = (op.contactEmail || '').toLowerCase();
        const phone = (op.contactPhone || '').toLowerCase();

        const matches =
          fullName.includes(q) ||
          id.includes(q) ||
          email.includes(q) ||
          phone.includes(q) ||
          matchesPhoneSearch(op.contactPhone, appliedFilters.searchQuery);

        if (!matches) return false;
      }

      // 2. Status filter
      if (appliedFilters.statusFilter !== 'ALL') {
        const opStatus = (op.operatorStatus || '').trim().toLowerCase();
        if (opStatus !== appliedFilters.statusFilter.toLowerCase()) {
          return false;
        }
      }

      return true;
    });
  }, [operators, appliedFilters]);

  // Metrics
  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let onLeave = 0;
    operators.forEach((op) => {
      const s = (op.operatorStatus || '').trim().toLowerCase();
      if (s === 'active') active++;
      else if (s === 'inactive' || s === 'terminated') inactive++;
      else if (s === 'on leave') onLeave++;
    });
    return {
      total: operators.length,
      active,
      inactive,
      onLeave,
    };
  }, [operators]);

  // Handle Inactivate Operator Submit
  const handleInactivateSubmit = async () => {
    if (!selectedOperatorForInactivate) return;
    setIsInactivating(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch(
        `/api/franchisee/operators/${encodeURIComponent(selectedOperatorForInactivate.internalId)}/status`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            status: 'Inactive',
            reason: inactivationReason,
            effectiveDate: inactivationEffectiveDate || new Date().toISOString().split('T')[0],
            notes: inactivationNotes,
          }),
        }
      );

      const data = await res.json();
      if (res.ok && data.success) {
        const opName = `${selectedOperatorForInactivate.givenNames || ''} ${selectedOperatorForInactivate.surname || ''}`.trim() || selectedOperatorForInactivate.internalId;
        toast({
          title: 'Operator Inactivated',
          description: `${opName} is now marked as Inactive. Dispatch (dispatcher@mailplus.com.au) has been notified via email.`,
        });

        // Update local state
        setOperators((prev) =>
          prev.map((op) =>
            op.internalId === selectedOperatorForInactivate.internalId
              ? { ...op, operatorStatus: 'Inactive' }
              : op
          )
        );

        setSelectedOperatorForInactivate(null);
        setInactivationNotes('');
        setInactivationEffectiveDate('');
      } else {
        toast({
          variant: 'destructive',
          title: 'Update Failed',
          description: data?.message || 'Could not inactivate operator.',
        });
      }
    } catch (err: any) {
      console.error('[handleInactivateSubmit] Error:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'An error occurred while updating status.',
      });
    } finally {
      setIsInactivating(false);
    }
  };

  // Handle Reactivate Operator
  const handleReactivateOperator = async (operator: Operator) => {
    const opName = `${operator.givenNames || ''} ${operator.surname || ''}`.trim() || operator.internalId;
    if (!confirm(`Are you sure you want to reactivate ${opName} as an Active operator?`)) {
      return;
    }

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch(
        `/api/franchisee/operators/${encodeURIComponent(operator.internalId)}/status`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            status: 'Active',
          }),
        }
      );

      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: 'Operator Reactivated',
          description: `${opName} is now Active.`,
        });

        setOperators((prev) =>
          prev.map((op) =>
            op.internalId === operator.internalId
              ? { ...op, operatorStatus: 'Active' }
              : op
          )
        );
      } else {
        toast({
          variant: 'destructive',
          title: 'Update Failed',
          description: data?.message || 'Could not reactivate operator.',
        });
      }
    } catch (err: any) {
      console.error('[handleReactivateOperator] Error:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to reactivate operator.',
      });
    }
  };

  // Handle Add Operator Submit
  const handleAddOperatorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};

    if (!newGivenNames.trim()) errors.givenNames = 'First name is required';
    if (!newSurname.trim()) errors.surname = 'Last name is required';
    if (!newContactPhone.trim()) errors.contactPhone = 'Phone number is required';
    if (!newContactEmail.trim()) {
      errors.contactEmail = 'Email address is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newContactEmail.trim())) {
      errors.contactEmail = 'Please enter a valid email address';
    }
    if (!newTerritoryId.trim()) errors.territoryId = 'Territory is required';

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setIsAdding(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/franchisee/operators', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          givenNames: newGivenNames.trim(),
          surname: newSurname.trim(),
          title: newTitle,
          contactPhone: newContactPhone.trim(),
          contactEmail: newContactEmail.trim(),
          employment: newEmployment,
          mainFranchiseeId: newTerritoryId.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.operator) {
        const createdOp: Operator = data.operator;
        const opName = `${createdOp.givenNames || ''} ${createdOp.surname || ''}`.trim();
        toast({
          title: 'Operator Added Successfully',
          description: `${opName} (${createdOp.internalId}) has been created and Dispatch (dispatcher@mailplus.com.au) has been notified.`,
        });

        // Add to state
        setOperators((prev) => [createdOp, ...prev]);

        // Reset form & close
        setNewGivenNames('');
        setNewSurname('');
        setNewContactPhone('');
        setNewContactEmail('');
        setNewEmployment('Full Time');
        setIsAddModalOpen(false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Failed to Add Operator',
          description: data?.message || 'Could not save operator.',
        });
      }
    } catch (err: any) {
      console.error('[handleAddOperatorSubmit] Error:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Failed to submit operator.',
      });
    } finally {
      setIsAdding(false);
    }
  };

  if (loading && operators.length === 0) {
    return <FullScreenLoader message="Loading territory operators..." />;
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* TOP HEADER SECTION */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <div className="mb-1.5">
            <Link
              href="/franchisee-home"
              className="text-xs font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Franchisee Home</span>
            </Link>
          </div>
          <div>
            <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
              Operators Directory
            </h1>
            <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
              Manage van drivers and operators delivering across{' '}
              <strong className="text-[#1A3D33] font-semibold">
                {territoryInfo.name || activeFranchiseeName}
              </strong>
              {activeFranchiseeId && ` (${activeFranchiseeId})`}.
            </p>
          </div>
        </div>

        {/* TOP ACTIONS */}
        <div className="flex items-center gap-3 flex-wrap">
          {linkedFranchisees.length > 1 && (
            <div className="flex items-center gap-2 bg-white/80 backdrop-blur-xs px-3 py-1.5 rounded-xl border border-slate-300 shadow-2xs">
              <Store className="h-4 w-4 text-[#095c7b]" />
              <FranchiseeSwitcher />
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchOperators(true)}
            disabled={refreshing || loading}
            className="bg-white/80 hover:bg-white text-slate-700 border-slate-300 shadow-2xs h-10 px-3 cursor-pointer"
          >
            <RefreshCw className={cn('h-4 w-4 mr-1.5', refreshing && 'animate-spin')} />
            <span>Refresh</span>
          </Button>

          <Button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="bg-[#095c7b] hover:bg-[#074861] text-white font-extrabold shadow-sm hover:shadow-md transition-all h-10 px-4 rounded-xl cursor-pointer flex items-center gap-2"
          >
            <UserPlus className="h-4 w-4 text-[#eaf143]" />
            <span>Add Operator</span>
          </Button>
        </div>
      </div>

      {/* KPI STATS CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="rounded-xl border border-slate-200/90 bg-white shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Operators</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{stats.total}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-100 text-slate-600">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-emerald-200/90 bg-white shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Active on Road</p>
              <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{stats.active}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600">
              <UserCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-amber-200/90 bg-white shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">On Leave</p>
              <p className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">{stats.onLeave}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600">
              <Building className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-slate-200/90 bg-white shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Inactive</p>
              <p className="text-2xl font-extrabold text-slate-700 mt-1 tabular-nums">{stats.inactive}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-100 text-slate-500">
              <UserX className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* FILTER & SEARCH TOOLBAR */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 flex-wrap">
        {/* Search input */}
        <div className="relative flex-1 min-w-[260px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            type="text"
            placeholder="Search by name, ID, phone, or email..."
            value={draftFilters.searchQuery}
            onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
            className="pl-9 h-10 bg-slate-50/50 border-slate-200 rounded-xl text-sm focus-visible:ring-[#095c7b]"
          />
          {draftFilters.searchQuery && (
            <button
              onClick={() => updateDraftFilter('searchQuery', '')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Status filter buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
            <Filter className="h-3.5 w-3.5" />
            Status:
          </span>
          {[
            { value: 'ALL', label: 'All' },
            { value: 'Active', label: 'Active' },
            { value: 'On Leave', label: 'On Leave' },
            { value: 'Inactive', label: 'Inactive' },
          ].map((pill) => {
            const isSelected = draftFilters.statusFilter === pill.value;
            return (
              <Button
                key={pill.value}
                type="button"
                variant={isSelected ? 'default' : 'ghost'}
                size="sm"
                onClick={() => updateDraftFilter('statusFilter', pill.value)}
                className={cn(
                  'h-8 px-3 text-xs font-bold rounded-lg cursor-pointer transition-all',
                  isSelected
                    ? 'bg-[#095c7b] text-white hover:bg-[#074861] shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                )}
              >
                {pill.label}
              </Button>
            );
          })}
        </div>

        <ApplyFiltersButton
          onApply={() => applyFilters()}
          hasUnappliedFilters={hasUnappliedFilters}
          hasActiveFilters={hasActiveFilters}
          onReset={() => resetFilters()}
        />
      </div>

      {/* OPERATORS TABLE CONTAINER */}
      {loading ? (
        <UnifiedLoaderCard
          mode="inline"
          minHeight="min-h-[45vh]"
          message="Loading territory operators..."
        />
      ) : (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        {filteredOperators.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
              <Users className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-slate-800">No operators found</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {appliedFilters.searchQuery || appliedFilters.statusFilter !== 'ALL'
                ? 'No operators matched your filter criteria. Try clearing your search or status filter.'
                : 'There are currently no operators registered under this franchisee territory. Click Add Operator to register your first team member.'}
            </p>
            {(appliedFilters.searchQuery || appliedFilters.statusFilter !== 'ALL') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => resetFilters()}
                className="mt-2 text-xs"
              >
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80 hover:bg-slate-50/80 border-b border-slate-200">
                  <TableHead className="w-[28%] font-bold text-xs text-slate-700 uppercase tracking-wider">Operator</TableHead>
                  <TableHead className="w-[24%] font-bold text-xs text-slate-700 uppercase tracking-wider">Contact</TableHead>
                  <TableHead className="w-[16%] font-bold text-xs text-slate-700 uppercase tracking-wider">Employment</TableHead>
                  <TableHead className="w-[14%] font-bold text-xs text-slate-700 uppercase tracking-wider">Status</TableHead>
                  <TableHead className="w-[18%] text-right font-bold text-xs text-slate-700 uppercase tracking-wider">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredOperators.map((operator) => {
                  const statusInfo = getStatusStyle(operator.operatorStatus);
                  const isInactive = (operator.operatorStatus || '').toLowerCase() === 'inactive' || (operator.operatorStatus || '').toLowerCase() === 'terminated';
                  const opFullName = `${operator.title ? `${operator.title} ` : ''}${operator.givenNames || ''} ${operator.surname || ''}`.trim() || operator.internalId;

                  return (
                    <TableRow key={operator.internalId} className="hover:bg-slate-50/60 transition-colors border-b border-slate-100">
                      {/* Operator Name & ID */}
                      <TableCell className="py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold text-sm shrink-0 border border-[#095c7b]/20">
                            {operator.givenNames ? operator.givenNames[0] : 'O'}
                            {operator.surname ? operator.surname[0] : ''}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-sm leading-tight truncate">
                              {opFullName}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <Badge
                                variant="outline"
                                className="font-mono text-[10px] font-semibold text-slate-500 bg-slate-50 border-slate-200 px-1.5 py-0"
                              >
                                {operator.internalId}
                              </Badge>
                              {operator.mainFranchiseeId && operator.mainFranchiseeId !== activeFranchiseeId && (
                                <Badge variant="secondary" className="text-[10px] px-1 py-0">
                                  Linked: {operator.mainFranchiseeId}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* Contact Info */}
                      <TableCell className="py-4">
                        <div className="space-y-1 text-xs">
                          {operator.contactPhone ? (
                            <a
                              href={`tel:${operator.contactPhone}`}
                              className="flex items-center gap-1.5 text-slate-700 hover:text-[#095c7b] font-medium transition-colors"
                            >
                              <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span>{operator.contactPhone}</span>
                            </a>
                          ) : (
                            <span className="text-slate-400 text-xs italic">No phone</span>
                          )}

                          {operator.contactEmail ? (
                            <a
                              href={`mailto:${operator.contactEmail}`}
                              className="flex items-center gap-1.5 text-slate-600 hover:text-[#095c7b] transition-colors truncate max-w-[200px]"
                            >
                              <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span className="truncate">{operator.contactEmail}</span>
                            </a>
                          ) : (
                            <span className="text-slate-400 text-xs italic">No email</span>
                          )}
                        </div>
                      </TableCell>

                      {/* Employment Type */}
                      <TableCell className="py-4">
                        <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
                          {operator.employment || 'Full Time'}
                        </span>
                      </TableCell>

                      {/* Status Badge */}
                      <TableCell className="py-4">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border',
                            statusInfo.badgeClass
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', statusInfo.dotClass)} />
                          {statusInfo.label}
                        </span>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="py-4 text-right">
                        {isInactive ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleReactivateOperator(operator)}
                            className="text-xs font-bold h-8 text-emerald-700 border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800 cursor-pointer"
                          >
                            <UserCheck className="h-3.5 w-3.5 mr-1" />
                            <span>Reactivate</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedOperatorForInactivate(operator);
                              setInactivationReason('Resignation / Left MailPlus');
                              setInactivationEffectiveDate(new Date().toISOString().split('T')[0]);
                              setInactivationNotes('');
                            }}
                            className="text-xs font-bold h-8 text-rose-700 border-rose-200 hover:bg-rose-50 hover:text-rose-800 cursor-pointer"
                          >
                            <UserX className="h-3.5 w-3.5 mr-1" />
                            <span>Inactivate</span>
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
      )}

      {/* MODAL 1: INACTIVATE OPERATOR CONFIRMATION DIALOG */}
      <Dialog
        open={Boolean(selectedOperatorForInactivate)}
        onOpenChange={(open) => {
          if (!open) setSelectedOperatorForInactivate(null);
        }}
      >
        <DialogContent className="sm:max-w-[520px] rounded-2xl p-6 bg-white border border-slate-200">
          <DialogHeader>
            <div className="flex items-center gap-2 text-rose-600 mb-1">
              <AlertCircle className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Franchisee Operator Management</span>
            </div>
            <DialogTitle className="text-xl font-extrabold text-slate-900">
              Inactivate Territory Operator
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 leading-relaxed">
              Marking an operator as Inactive will update your active roster and immediately dispatch an automated notification email to{' '}
              <strong className="text-slate-800 font-bold">dispatcher@mailplus.com.au</strong> so run allocations and scanner accesses are adjusted.
            </DialogDescription>
          </DialogHeader>

          {selectedOperatorForInactivate && (
            <div className="space-y-4 py-2">
              {/* Operator Details Summary Box */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Operator Name:</span>
                  <span className="font-bold text-slate-900">
                    {selectedOperatorForInactivate.givenNames} {selectedOperatorForInactivate.surname}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Internal ID:</span>
                  <span className="font-mono text-slate-700">{selectedOperatorForInactivate.internalId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Territory:</span>
                  <span className="font-semibold text-slate-800">
                    {territoryInfo.name || activeFranchiseeName} ({selectedOperatorForInactivate.mainFranchiseeId})
                  </span>
                </div>
              </div>

              {/* Inactivation Reason */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Reason for Inactivation <span className="text-rose-500">*</span>
                </Label>
                <Select value={inactivationReason} onValueChange={setInactivationReason}>
                  <SelectTrigger className="h-10 text-xs bg-white border-slate-200">
                    <SelectValue placeholder="Select reason" />
                  </SelectTrigger>
                  <SelectContent>
                    {INACTIVATION_REASON_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={opt} className="text-xs">
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Effective Date */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Effective Date <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="date"
                  value={inactivationEffectiveDate}
                  onChange={(e) => setInactivationEffectiveDate(e.target.value)}
                  className="h-10 text-xs bg-white border-slate-200"
                />
              </div>

              {/* Optional Notes */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Additional Notes for Dispatch <span className="text-slate-400 font-normal">(Optional)</span>
                </Label>
                <Textarea
                  placeholder="Provide any relevant context for MailPlus Dispatch regarding van run handovers or scanner returns..."
                  value={inactivationNotes}
                  onChange={(e) => setInactivationNotes(e.target.value)}
                  className="text-xs min-h-[80px] bg-white border-slate-200 resize-none"
                />
              </div>

              {/* Dispatch Warning Notice */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80 flex items-start gap-2.5 text-xs text-amber-900">
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  An automated email will be sent immediately to{' '}
                  <strong>dispatcher@mailplus.com.au</strong> with these details and a copy to your email.
                </span>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelectedOperatorForInactivate(null)}
              disabled={isInactivating}
              className="text-xs h-10 px-4 cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleInactivateSubmit}
              disabled={isInactivating}
              className="bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs h-10 px-4 cursor-pointer flex items-center gap-2"
            >
              {isInactivating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Notifying Dispatch & Updating...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Confirm Inactivation & Send Email</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: ADD OPERATOR DIALOG */}
      <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
        <DialogContent className="sm:max-w-[560px] rounded-2xl p-6 bg-white border border-slate-200">
          <DialogHeader>
            <div className="flex items-center gap-2 text-[#095c7b] mb-1">
              <UserPlus className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Territory Roster</span>
            </div>
            <DialogTitle className="text-xl font-extrabold text-slate-900">
              Add New Territory Operator
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 leading-relaxed">
              Register a new van operator/driver under your franchise territory. An automated onboarding notice will be emailed directly to{' '}
              <strong className="text-slate-800 font-bold">dispatcher@mailplus.com.au</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddOperatorSubmit} className="space-y-4 py-2">
            {/* Territory Picker (if multi-unit) */}
            {linkedFranchisees.length > 1 ? (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Franchise Territory <span className="text-rose-500">*</span>
                </Label>
                <Select value={newTerritoryId} onValueChange={setNewTerritoryId}>
                  <SelectTrigger className="h-10 text-xs bg-white border-slate-200">
                    <SelectValue placeholder="Select territory" />
                  </SelectTrigger>
                  <SelectContent>
                    {linkedFranchisees.map((f: any) => (
                      <SelectItem key={f.franchiseeId} value={String(f.franchiseeId)} className="text-xs">
                        {f.franchiseeName || f.franchiseeId} ({f.franchiseeId})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.territoryId && (
                  <p className="text-[11px] text-rose-500 font-semibold">{formErrors.territoryId}</p>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-500">Territory:</span>
                <span className="font-bold text-slate-900">
                  {territoryInfo.name || activeFranchiseeName} ({activeFranchiseeId})
                </span>
              </div>
            )}

            {/* Name Grid */}
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-3 space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">Title</Label>
                <Select value={newTitle} onValueChange={setNewTitle}>
                  <SelectTrigger className="h-10 text-xs bg-white border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Mr" className="text-xs">Mr</SelectItem>
                    <SelectItem value="Mrs" className="text-xs">Mrs</SelectItem>
                    <SelectItem value="Ms" className="text-xs">Ms</SelectItem>
                    <SelectItem value="Miss" className="text-xs">Miss</SelectItem>
                    <SelectItem value="Dr" className="text-xs">Dr</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="col-span-4 space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  First Name <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="text"
                  placeholder="e.g. John"
                  value={newGivenNames}
                  onChange={(e) => setNewGivenNames(e.target.value)}
                  className="h-10 text-xs bg-white border-slate-200"
                />
                {formErrors.givenNames && (
                  <p className="text-[11px] text-rose-500 font-semibold">{formErrors.givenNames}</p>
                )}
              </div>

              <div className="col-span-5 space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Surname <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="text"
                  placeholder="e.g. Smith"
                  value={newSurname}
                  onChange={(e) => setNewSurname(e.target.value)}
                  className="h-10 text-xs bg-white border-slate-200"
                />
                {formErrors.surname && (
                  <p className="text-[11px] text-rose-500 font-semibold">{formErrors.surname}</p>
                )}
              </div>
            </div>

            {/* Contact Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Mobile Phone <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="tel"
                  placeholder="e.g. 0412 345 678"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  className="h-10 text-xs bg-white border-slate-200"
                />
                {formErrors.contactPhone && (
                  <p className="text-[11px] text-rose-500 font-semibold">{formErrors.contactPhone}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">
                  Contact Email <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="email"
                  placeholder="e.g. john.smith@gmail.com"
                  value={newContactEmail}
                  onChange={(e) => setNewContactEmail(e.target.value)}
                  className="h-10 text-xs bg-white border-slate-200"
                />
                {formErrors.contactEmail && (
                  <p className="text-[11px] text-rose-500 font-semibold">{formErrors.contactEmail}</p>
                )}
              </div>
            </div>

            {/* Employment Type */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">
                Employment Type <span className="text-rose-500">*</span>
              </Label>
              <Select value={newEmployment} onValueChange={setNewEmployment}>
                <SelectTrigger className="h-10 text-xs bg-white border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EMPLOYMENT_OPTIONS.map((emp) => (
                    <SelectItem key={emp} value={emp} className="text-xs">
                      {emp}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Dispatch Notice Box */}
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Upon creation, an automated notification will be sent to{' '}
                <strong>dispatcher@mailplus.com.au</strong> with full operator details for scanner and run scheduling setup.
              </span>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddModalOpen(false)}
                disabled={isAdding}
                className="text-xs h-10 px-4 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isAdding}
                className="bg-[#095c7b] hover:bg-[#074861] text-white font-extrabold text-xs h-10 px-5 cursor-pointer flex items-center gap-2"
              >
                {isAdding ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Adding & Notifying Dispatch...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5 text-[#eaf143]" />
                    <span>Save Operator & Notify Dispatch</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
