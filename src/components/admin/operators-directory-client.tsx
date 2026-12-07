'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { Operator, Franchisee } from '@/lib/types';
import { getAllFranchisees } from '@/services/firebase';
import { collection, getDocs, doc, updateDoc } from 'firebase/firestore';
import { auth, firestore } from '@/lib/firebase';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/loader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { CompactMultiSelect, MultiSelectOption } from '@/components/ui/compact-multi-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { Search, Download, Mail, Phone, X, Loader2, FilterX } from 'lucide-react';
import { SmsDialog } from '@/components/sms-dialog';
import { EmailDialog } from '@/components/email-dialog';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { BulkImportOperators } from '@/components/admin/bulk-import-operators';
import { cn } from '@/lib/utils';
import { matchesPhoneSearch } from '@/lib/phone-utils';
import { resolveOperatorFranchisees, ResolvedOperatorFranchisees } from '@/lib/operator-franchisee-utils';

export const OPERATOR_STATUS_OPTIONS = [
  { value: 'Active', label: 'Active', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', dotClass: 'bg-emerald-500' },
  { value: 'Onboarding', label: 'Onboarding', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200', dotClass: 'bg-sky-500' },
  { value: 'On Leave', label: 'On Leave', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200', dotClass: 'bg-amber-500' },
  { value: 'Suspended', label: 'Suspended', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200', dotClass: 'bg-orange-500' },
  { value: 'Inactive', label: 'Inactive', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200', dotClass: 'bg-slate-400' },
  { value: 'Terminated', label: 'Terminated', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200', dotClass: 'bg-rose-500' },
] as const;

export function getOperatorStatusStyle(status?: string) {
  const normalized = (status || '').trim().toLowerCase();
  const match = OPERATOR_STATUS_OPTIONS.find(opt => opt.value.toLowerCase() === normalized);
  if (match) return match;
  return {
    value: status || 'Unknown',
    label: status || 'Unknown',
    badgeClass: 'bg-slate-50 text-slate-600 border-slate-200',
    dotClass: 'bg-slate-400',
  };
}

export default function OperatorsDirectoryClient() {
  const exportAccess = useExportAccess('franchisee_operations_directory', 'Operators Directory');
  const [operators, setOperators] = useState<Operator[]>([]);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter states (staged)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    selectedFranchisees: string[];
    emailFilter: string;
    phoneFilter: string;
    selectedStatuses: string[];
  }>({
    searchQuery: '',
    selectedFranchisees: [],
    emailFilter: '',
    phoneFilter: '',
    selectedStatuses: [],
  });

  // Status update tracking
  const [updatingOperatorIds, setUpdatingOperatorIds] = useState<Record<string, boolean>>({});

  const [emailDialogTarget, setEmailDialogTarget] = useState<{ email: string, name: string } | null>(null);
  const [smsDialogTarget, setSmsDialogTarget] = useState<{ phone: string, name: string } | null>(null);
  const router = useRouter();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const isUserRole =
    userProfile?.activeRole === 'user' ||
    userProfile?.activeRole?.toLowerCase() === 'user' ||
    userProfile?.role === 'user';

  const activeRoleLower = (userProfile?.activeRole || userProfile?.role || '').toLowerCase();

  useEffect(() => {
    if (activeRoleLower === 'franchisee') {
      router.replace('/franchisee/operators');
    }
  }, [activeRoleLower, router]);
  const isAdmin = Boolean(
    isSuperAdmin ||
    activeRoleLower === 'admin' ||
    activeRoleLower === 'super user' ||
    activeRoleLower === 'superadmin' ||
    userProfile?.role === 'admin'
  );

  const loadData = async () => {
    try {
      const [opsSnap, frs] = await Promise.all([
        getDocs(collection(firestore, 'operators')),
        getAllFranchisees()
      ]);
      
      const ops = opsSnap.docs.map(d => ({ ...d.data(), internalId: d.id } as Operator));
      setOperators(ops);
      setFranchisees(frs);
    } catch (error) {
      console.error('Failed to load operators:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getFranchiseeName = (id: string) => {
    if (!id) return 'N/A';
    return (
      franchisees.find(
        (f) => String(f.internalId) === String(id) || String(f.id) === String(id)
      )?.name || id
    );
  };

  // Pre-resolve franchisee IDs and display names for each operator (handles comma-separated values & names)
  const resolvedFranchiseesByOp = useMemo(() => {
    const map = new Map<string, ResolvedOperatorFranchisees>();
    operators.forEach((op) => {
      map.set(op.internalId, resolveOperatorFranchisees(op, franchisees));
    });
    return map;
  }, [operators, franchisees]);

  // Build Franchisee multi-select options with operator counts
  const franchiseeOptions: MultiSelectOption[] = useMemo(() => {
    const countMap = new Map<string, number>();
    operators.forEach((op) => {
      const resolved = resolvedFranchiseesByOp.get(op.internalId);
      const ids = new Set<string>(resolved?.allFranchiseeIds || []);
      ids.forEach((id) => {
        countMap.set(id, (countMap.get(id) || 0) + 1);
      });
    });

    const optionMap = new Map<string, MultiSelectOption>();

    franchisees.forEach((f) => {
      const id = String(f.internalId);
      optionMap.set(id, {
        value: id,
        label: f.name || id,
        count: countMap.get(id) || 0,
      });
    });

    // Also include any franchisee IDs referenced by operators that aren't in the franchisees collection
    countMap.forEach((count, id) => {
      if (!optionMap.has(id)) {
        optionMap.set(id, {
          value: id,
          label: id,
          count,
        });
      }
    });

    return Array.from(optionMap.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [franchisees, operators, resolvedFranchiseesByOp]);

  // Build Status multi-select options combining standard statuses and any custom statuses in data
  const statusOptions: MultiSelectOption[] = useMemo(() => {
    const countMap = new Map<string, number>();
    operators.forEach((op) => {
      const st = (op.operatorStatus || '').trim() || 'Unknown';
      countMap.set(st, (countMap.get(st) || 0) + 1);
    });

    const optionMap = new Map<string, MultiSelectOption>();
    OPERATOR_STATUS_OPTIONS.forEach((st) => {
      optionMap.set(st.value, {
        value: st.value,
        label: st.label,
        count: countMap.get(st.value) || 0,
      });
    });

    countMap.forEach((count, st) => {
      if (!optionMap.has(st)) {
        optionMap.set(st, {
          value: st,
          label: st,
          count,
        });
      }
    });

    return Array.from(optionMap.values());
  }, [operators]);

  const filteredOperators = useMemo(() => {
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    const emailQ = appliedFilters.emailFilter.trim().toLowerCase();
    const phoneQRaw = appliedFilters.phoneFilter.trim().toLowerCase();

    return operators.filter((op) => {
      const resolved = resolvedFranchiseesByOp.get(op.internalId);

      // 1. General search (name, email, phone, franchisee name)
      if (q) {
        const name = `${op.givenNames || ''} ${op.surname || ''}`.toLowerCase();
        const franNames = (resolved?.displayNames || []).join(' ').toLowerCase();
        const matchesGeneral =
          name.includes(q) ||
          (op.contactEmail || '').toLowerCase().includes(q) ||
          (op.contactPhone || '').toLowerCase().includes(q) ||
          matchesPhoneSearch(op.contactPhone, appliedFilters.searchQuery) ||
          franNames.includes(q);
        if (!matchesGeneral) return false;
      }

      // 2. Franchisee filter (multi-select)
      if (appliedFilters.selectedFranchisees.length > 0) {
        const opFranIds = new Set<string>(resolved?.allFranchiseeIds || []);
        const matchesFranchisee = appliedFilters.selectedFranchisees.some((selId) => opFranIds.has(String(selId)));
        if (!matchesFranchisee) return false;
      }

      // 3. Email filter
      if (emailQ) {
        const opEmail = (op.contactEmail || '').toLowerCase();
        if (!opEmail.includes(emailQ)) return false;
      }

      // 4. Phone filter
      if (phoneQRaw) {
        const opPhone = (op.contactPhone || '').toLowerCase();
        const matchesRaw = opPhone.includes(phoneQRaw);
        const matchesNormalized = matchesPhoneSearch(op.contactPhone, appliedFilters.phoneFilter);
        if (!matchesRaw && !matchesNormalized) return false;
      }

      // 5. Status filter
      if (appliedFilters.selectedStatuses.length > 0) {
        const opStatus = (op.operatorStatus || '').trim() || 'Unknown';
        const matchesStatus = appliedFilters.selectedStatuses.some(
          (sel) => sel.toLowerCase() === opStatus.toLowerCase()
        );
        if (!matchesStatus) return false;
      }

      return true;
    });
  }, [operators, appliedFilters, franchisees]);

  const clearAllFilters = () => {
    resetFilters();
  };

  const handleStatusChange = async (operator: Operator, newStatus: string) => {
    if (!isAdmin) return;
    const opId = operator.internalId;
    if (!opId || operator.operatorStatus === newStatus) return;

    setUpdatingOperatorIds((prev) => ({ ...prev, [opId]: true }));
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const response = await fetch(`/api/operators/${encodeURIComponent(opId)}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ operatorStatus: newStatus }),
      });

      if (!response.ok) {
        // Fallback to direct Firestore update if API route fails
        await updateDoc(doc(firestore, 'operators', opId), {
          operatorStatus: newStatus,
        });
      }

      setOperators((prev) =>
        prev.map((op) =>
          op.internalId === opId ? { ...op, operatorStatus: newStatus } : op
        )
      );

      const opName = `${operator.givenNames || ''} ${operator.surname || ''}`.trim() || opId;
      toast({
        title: 'Status Updated',
        description: `${opName} is now marked as ${newStatus}.`,
      });
    } catch (error: any) {
      console.error('Failed to update operator status:', error);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: error?.message || 'Could not update operator status.',
      });
    } finally {
      setUpdatingOperatorIds((prev) => ({ ...prev, [opId]: false }));
    }
  };

  const downloadCSV = () => {
    const grant = exportAccess.getApprovedGrant('Operators Directory CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Operators Directory CSV', `${filteredOperators.length} operators`);
      return;
    }
    const header = [
      "Internal ID", "Title", "Given Names", "Surname", "Phone", "Email", 
      "Status", "Employment", "Main Franchisee", "Linked Franchisees"
    ];
    
    const rows = filteredOperators.map(op => {
      const resolved = resolvedFranchiseesByOp.get(op.internalId);
      const mainNames = (resolved?.mainFranchiseeIds || []).map(getFranchiseeName).join(', ');
      const allNames = (resolved?.displayNames || []).join(', ');
      return [
        op.internalId,
        op.title,
        op.givenNames,
        op.surname,
        op.contactPhone,
        op.contactEmail,
        op.operatorStatus,
        op.employment,
        mainNames || getFranchiseeName(op.mainFranchiseeId),
        allNames || (op.linkedFranchiseeIds || []).map(getFranchiseeName).join(', ')
      ];
    });

    const csvContent = [
      header.join(","),
      ...rows.map(row => row.map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", "operators_directory.csv");
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return <div className="flex justify-center p-8"><Loader /></div>;
  }

  return (
    <div className="space-y-4">
      {/* Top Bar: General Search & Actions */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by operator name..."
            className="pl-8 pr-8 h-9 text-sm bg-white"
            value={draftFilters.searchQuery}
            onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
          />
          {draftFilters.searchQuery && (
            <button
              type="button"
              onClick={() => updateDraftFilter('searchQuery', '')}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <BulkImportOperators onSuccess={loadData} />
          <Button variant="outline" size="sm" onClick={downloadCSV} className="h-9 flex items-center gap-2">
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Dedicated Filter Controls */}
      <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-lg border bg-slate-50/70">
        {/* Multi-Select Franchisee Filter */}
        <CompactMultiSelect
          label="Franchisee"
          placeholder="All Franchisees"
          options={franchiseeOptions}
          selected={draftFilters.selectedFranchisees}
          onChange={(val) => updateDraftFilter('selectedFranchisees', val)}
          popoverWidth="w-72"
          triggerClassName="min-w-[180px]"
          searchable={true}
        />

        {/* Multi-Select Status Filter */}
        <CompactMultiSelect
          label="Status"
          placeholder="All Statuses"
          options={statusOptions}
          selected={draftFilters.selectedStatuses}
          onChange={(val) => updateDraftFilter('selectedStatuses', val)}
          popoverWidth="w-60"
          triggerClassName="min-w-[150px]"
          searchable={true}
        />

        {/* Email Filter */}
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Mail className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Filter by email..."
            className="pl-8 pr-7 h-9 text-xs bg-white"
            value={draftFilters.emailFilter}
            onChange={(e) => updateDraftFilter('emailFilter', e.target.value)}
            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
          />
          {draftFilters.emailFilter && (
            <button
              type="button"
              onClick={() => updateDraftFilter('emailFilter', '')}
              className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear email filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Phone Filter */}
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Phone className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Filter by phone..."
            className="pl-8 pr-7 h-9 text-xs bg-white"
            value={draftFilters.phoneFilter}
            onChange={(e) => updateDraftFilter('phoneFilter', e.target.value)}
            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
          />
          {draftFilters.phoneFilter && (
            <button
              type="button"
              onClick={() => updateDraftFilter('phoneFilter', '')}
              className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear phone filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <ApplyFiltersButton
          onApply={() => applyFilters()}
          hasUnappliedFilters={hasUnappliedFilters}
          hasActiveFilters={hasActiveFilters}
          onReset={clearAllFilters}
          resetLabel="Reset Filters"
        />

        <div className="ml-auto text-xs text-muted-foreground font-medium">
          Showing <span className="text-foreground font-semibold">{filteredOperators.length}</span> of{' '}
          <span className="text-foreground font-semibold">{operators.length}</span> operators
        </div>
      </div>

      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Main Franchisee</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Employment</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredOperators.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                  No operators found matching the current filters.
                </TableCell>
              </TableRow>
            ) : (
              filteredOperators.map((op) => {
                const statusStyle = getOperatorStatusStyle(op.operatorStatus);
                const isUpdating = Boolean(updatingOperatorIds[op.internalId]);
                const currentStatusValue = (op.operatorStatus || '').trim();
                const allSelectStatuses = OPERATOR_STATUS_OPTIONS.some(
                  (s) => s.value.toLowerCase() === currentStatusValue.toLowerCase()
                ) || !currentStatusValue
                  ? OPERATOR_STATUS_OPTIONS
                  : [
                      ...OPERATOR_STATUS_OPTIONS,
                      {
                        value: currentStatusValue,
                        label: currentStatusValue,
                        badgeClass: 'bg-slate-50 text-slate-600 border-slate-200',
                        dotClass: 'bg-slate-400',
                      },
                    ];

                return (
                  <TableRow key={op.internalId} className="hover:bg-muted/50 transition-colors">
                    <TableCell className="font-medium">{`${op.givenNames || ''} ${op.surname || ''}`.trim() || 'N/A'}</TableCell>
                    <TableCell>
                      {resolvedFranchiseesByOp.get(op.internalId)?.displayNames.join(', ') ||
                        getFranchiseeName(op.mainFranchiseeId)}
                    </TableCell>
                    <TableCell>
                      {op.contactPhone ? (
                        !isUserRole ? (
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              setSmsDialogTarget({ phone: op.contactPhone!, name: `${op.givenNames} ${op.surname}`.trim() || 'Operator' });
                            }}
                            className="text-primary hover:underline text-left bg-transparent border-none p-0 cursor-pointer"
                            title="Send SMS via App"
                          >
                            {op.contactPhone}
                          </button>
                        ) : (
                          <span>{op.contactPhone}</span>
                        )
                      ) : (
                        <span className="text-muted-foreground">N/A</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {op.contactEmail ? (
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setEmailDialogTarget({ email: op.contactEmail!, name: `${op.givenNames} ${op.surname}`.trim() || 'Operator' });
                          }}
                          className="text-primary hover:underline text-left bg-transparent border-none p-0 cursor-pointer"
                          title="Send Email via App"
                        >
                          {op.contactEmail}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">N/A</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {isAdmin ? (
                        <div className="flex items-center gap-1.5">
                          <Select
                            value={
                              OPERATOR_STATUS_OPTIONS.find(
                                (s) => s.value.toLowerCase() === currentStatusValue.toLowerCase()
                              )?.value || currentStatusValue || undefined
                            }
                            onValueChange={(val) => handleStatusChange(op, val)}
                            disabled={isUpdating}
                          >
                            <SelectTrigger
                              className={cn(
                                'h-7 w-[140px] text-xs font-medium px-2.5 py-1 rounded-full border transition-colors',
                                statusStyle.badgeClass
                              )}
                            >
                              <div className="flex items-center gap-1.5 truncate">
                                {isUpdating ? (
                                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                                ) : (
                                  <span className={cn('h-2 w-2 rounded-full shrink-0', statusStyle.dotClass)} />
                                )}
                                <SelectValue placeholder="Set Status">
                                  {statusStyle.label}
                                </SelectValue>
                              </div>
                            </SelectTrigger>
                            <SelectContent>
                              {allSelectStatuses.map((st) => (
                                <SelectItem key={st.value} value={st.value} className="text-xs">
                                  <div className="flex items-center gap-2">
                                    <span className={cn('h-2 w-2 rounded-full shrink-0', st.dotClass)} />
                                    <span>{st.label}</span>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <Badge
                          variant="outline"
                          className={cn('font-medium gap-1.5', statusStyle.badgeClass)}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', statusStyle.dotClass)} />
                          {statusStyle.label}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{op.employment || 'Unknown'}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {emailDialogTarget && (
        <EmailDialog
          isOpen={!!emailDialogTarget}
          onClose={() => setEmailDialogTarget(null)}
          toEmail={emailDialogTarget.email}
          recipientName={emailDialogTarget.name}
          senderEmail={user?.email || undefined}
        />
      )}

      {smsDialogTarget && (
        <SmsDialog
          isOpen={!!smsDialogTarget}
          onClose={() => setSmsDialogTarget(null)}
          phoneNumber={smsDialogTarget.phone}
          recipientName={smsDialogTarget.name}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
