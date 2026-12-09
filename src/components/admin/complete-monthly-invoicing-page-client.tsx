'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageHeader } from '@/components/ui/page-header';
import { FullScreenLoader, Loader } from '@/components/ui/loader';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { Lead, Invoice, Franchisee } from '@/lib/types';
import { isFranchiseeRole, isSignedOrWonCompany, isLostCustomerOrLead, canFranchiseeAccessLead } from '@/lib/lead-permissions';
import { isEligibleCustomerForBillingMonth, buildCustomerQueueItem } from '@/lib/service-period-proration';
import { isEligibleForCustomerInvoicingList, isNpPrefixedCustomer, isDashbackCustomer } from '@/lib/special-customer-utils';
import { buildFranchiseeLookup, resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';
import {
  getCompaniesFromFirebase,
  getCompanyInvoicesByIdsFromFirebase,
  getAllFranchisees,
  resolveInvoicesForMonthFromGrouped,
  resolveMpProductsInvoicesForMonthFromGrouped,
  type MpProductsMonthSummary,
} from '@/services/firebase';
import {
  INVOICING_QUEUE_STORAGE_KEY,
  readPersistedInvoicingState,
} from '@/components/admin/customer-invoicing-client';
import {
  CheckCircle2,
  AlertTriangle,
  Ban,
  CalendarOff,
  Send,
  Search,
  FilePlus,
  Building2,
  MailCheck,
  Info,
  Sparkles,
  UserPlus,
  Plus,
  Trash2,
  MapPin,
  Check,
  Package,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowRight,
  ArrowLeft,
  Lock,
  BarChart3,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
} from 'lucide-react';
import { endOfMonth, format, parse, subMonths } from 'date-fns';
import type {
  UninvoicedDisposition,
  CustomerReconciliationState,
  MissingCustomerAssistanceItem,
} from '@/components/admin/complete-monthly-invoicing-dialog';

const CANCELLATION_REASON_PRESETS = [
  'Customer no longer requires services',
  'Business closed or relocated',
  'Service never commenced',
  'Moved to a competitor',
  'Pricing / budget constraints',
  'Seasonal / temporary pause',
  'Other reason',
];

export function CompleteMonthlyInvoicingPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { user, userProfile } = useAuth();

  const missingCompanyInputRef = useRef<HTMLInputElement>(null);

  const isFranchisee = isFranchiseeRole(userProfile);
  const userUid = user?.uid || userProfile?.uid || '';
  const userEmail = userProfile?.email || user?.email || '';
  const userFranchisee = userProfile?.franchisee || '';
  const userFranchiseeId =
    userProfile?.franchiseeId ||
    userProfile?.franchiseeInternalId ||
    (userProfile as any)?.activeFranchiseeId ||
    '';

  const defaultMonth = useMemo(() => format(new Date(), 'yyyy-MM'), []);
  const initialPersisted = useMemo(
    () => readPersistedInvoicingState(searchParams, defaultMonth, isFranchisee),
    [searchParams, defaultMonth, isFranchisee]
  );

  const billingMonth = initialPersisted.selectedMonth;
  const billingMonthLabel = useMemo(() => {
    try {
      const parsed = parse(`${billingMonth}-01`, 'yyyy-MM-dd', new Date());
      return format(parsed, 'MMMM yyyy');
    } catch {
      return billingMonth;
    }
  }, [billingMonth]);

  const [selectedAdminFranchisee, setSelectedAdminFranchisee] = useState<string>(
    initialPersisted.filters.franchisee || 'all'
  );

  // Data fetching states
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [companies, setCompanies] = useState<Lead[]>([]);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [groupedInvoices, setGroupedInvoices] = useState<Record<string, Invoice[]>>({});
  const [resolvedFranchiseeName, setResolvedFranchiseeName] = useState<string>('');
  const [existingCompletion, setExistingCompletion] = useState<any | null>(null);

  // Workflow state
  const [step, setStep] = useState<1 | 2>(1);
  const [rateSearchTerm, setRateSearchTerm] = useState('');
  const [rateFilter, setRateFilter] = useState<'all' | 'variance' | 'new'>('all');
  const [rateCurrentPage, setRateCurrentPage] = useState(1);
  const [ratePageSize, setRatePageSize] = useState(25);
  const [showMissingSection, setShowMissingSection] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingToIt, setIsSendingToIt] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [uninvoicedCurrentPage, setUninvoicedCurrentPage] = useState(1);
  const [uninvoicedPageSize, setUninvoicedPageSize] = useState(25);
  const [dispositions, setDispositions] = useState<Record<string, CustomerReconciliationState>>({});
  const [missingCustomerItems, setMissingCustomerItems] = useState<MissingCustomerAssistanceItem[]>(
    []
  );
  const [sentToItItems, setSentToItItems] = useState<
    Array<{ id: string; companyName: string; notes: string; sentAt: string }>
  >([]);
  const [newMissingCompanyName, setNewMissingCompanyName] = useState('');
  const [newMissingCompanyNotes, setNewMissingCompanyNotes] = useState('');

  const goToStep = (nextStep: 1 | 2) => {
    setStep(nextStep);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const defaultEndOfMonthDate = useMemo(() => {
    try {
      const parsed = parse(`${billingMonth}-01`, 'yyyy-MM-dd', new Date());
      return format(endOfMonth(parsed), 'yyyy-MM-dd');
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  }, [billingMonth]);

  // Fetch franchisees for admin territory resolution
  useEffect(() => {
    getAllFranchisees()
      .then((list) => setFranchisees(list))
      .catch(() => {});
  }, []);

  const franchiseeLookup = useMemo(() => buildFranchiseeLookup(franchisees), [franchisees]);

  // Fetch companies + invoices
  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (!userProfile) return;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        let loadedCompanies: Lead[] | null = null;
        let initialInvoices: Record<string, Invoice[]> | null = null;

        try {
          const params = new URLSearchParams();
          if (userUid) params.set('uid', userUid);
          if (userEmail) params.set('email', userEmail);
          if (isFranchisee) {
            if (userFranchisee) params.set('franchisee', userFranchisee);
            if (userFranchiseeId) params.set('franchiseeId', String(userFranchiseeId));
          }
          params.set('isFranchisee', isFranchisee ? 'true' : 'false');
          params.set('includeInvoices', isFranchisee ? 'true' : 'false');

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25000);
          const res = await fetch(`/api/invoices/customer-invoicing?${params.toString()}`, {
            cache: 'no-store',
            signal: controller.signal,
          });
          clearTimeout(timer);

          if (res.ok) {
            const payload = await res.json();
            if (payload?.success && Array.isArray(payload.companies)) {
              if (isFranchisee) {
                if (payload.resolvedFranchiseeName) {
                  setResolvedFranchiseeName(payload.resolvedFranchiseeName);
                } else if (userFranchisee) {
                  setResolvedFranchiseeName(userFranchisee);
                }
              }
              loadedCompanies = payload.companies;
              if (payload.groupedInvoices && Object.keys(payload.groupedInvoices).length > 0) {
                initialInvoices = payload.groupedInvoices;
              }
            }
          }
        } catch (err) {
          console.warn('Server API customer-invoicing fetch failed, falling back:', err);
        }

        if (!loadedCompanies) {
          const data = await getCompaniesFromFirebase({
            skipCoordinateCheck: true,
            franchisee: isFranchisee ? userFranchisee || undefined : undefined,
          });
          let signedWonOnly = data.filter(
            (c) => isSignedOrWonCompany(c) || isEligibleCustomerForBillingMonth(c, billingMonth)
          );
          if (isFranchisee) {
            signedWonOnly = signedWonOnly.filter((c) => canFranchiseeAccessLead(c, userProfile));
          }
          const companiesById = new Map(data.map((c) => [c.id, c]));
          loadedCompanies = signedWonOnly.filter((c) =>
            isEligibleForCustomerInvoicingList(c, companiesById)
          );
        }

        setCompanies(loadedCompanies);
        if (initialInvoices) {
          setGroupedInvoices(initialInvoices);
        } else if (loadedCompanies.length > 0 && (isFranchisee || loadedCompanies.length <= 300)) {
          const CHUNK_SIZE = 100;
          const allIds = loadedCompanies.map((c) => c.id);
          const mergedInvoices: Record<string, Invoice[]> = {};
          for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
            const chunk = allIds.slice(i, i + CHUNK_SIZE);
            try {
              const invRes = await fetch(
                `/api/invoices/customer-invoicing?onlyInvoices=true&companyIds=${encodeURIComponent(
                  chunk.join(',')
                )}`,
                { cache: 'no-store' }
              );
              if (invRes.ok) {
                const payload = await invRes.json();
                if (payload?.success && payload.groupedInvoices) {
                  Object.assign(mergedInvoices, payload.groupedInvoices);
                }
              }
            } catch {
              const invMap = await getCompanyInvoicesByIdsFromFirebase(chunk);
              Object.assign(mergedInvoices, invMap);
            }
          }
          setGroupedInvoices(mergedInvoices);
        }
      } catch (err) {
        console.error('Error loading invoicing completion data:', err);
        toast({
          variant: 'destructive',
          title: 'Load Error',
          description: 'Could not load customer invoicing records. Please refresh.',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userProfile, userUid, userEmail, isFranchisee, userFranchisee, userFranchiseeId, toast]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // For Admin global view (> 300 companies), fetch monthly invoice summaries for the active billingMonth
  useEffect(() => {
    if (loading || isFranchisee || companies.length <= 300 || !billingMonth) return;
    const controller = new AbortController();
    fetch(
      `/api/invoices/customer-invoicing?onlyInvoices=true&billingMonth=${encodeURIComponent(
        billingMonth
      )}`,
      { cache: 'no-store', signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.success && payload.groupedInvoices) {
          setGroupedInvoices((prev) => ({ ...prev, ...payload.groupedInvoices }));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [loading, isFranchisee, companies.length, billingMonth]);

  // Companies eligible for the active billingMonth (excludes pre-month Lost Customers)
  const billingMonthEligibleCompanies = useMemo(() => {
    const eligible = companies.filter((c) => isEligibleCustomerForBillingMonth(c, billingMonth));
    const npIds = eligible.filter((c) => isNpPrefixedCustomer(c)).map((c) => c.id);
    if (npIds.length === 0) return eligible;
    const { monthInvoicesMap: npInvoicesMap } = resolveInvoicesForMonthFromGrouped(
      groupedInvoices,
      npIds,
      billingMonth
    );
    return eligible.filter((c) => !isNpPrefixedCustomer(c) || Boolean(npInvoicesMap[c.id]));
  }, [companies, billingMonth, groupedInvoices]);

  // Alphabetically sorted unique franchisees for Admin selector
  const uniqueFranchisees = useMemo(() => {
    const counts: Record<string, number> = {};
    billingMonthEligibleCompanies.forEach((c) => {
      const f =
        resolveFranchiseeDisplayName(c.franchisee, c, franchisees) || (c.franchisee || '').trim();
      if (f) {
        counts[f] = (counts[f] || 0) + 1;
      }
    });
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [billingMonthEligibleCompanies, franchisees]);

  const franchiseeSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return [
      { value: 'all', label: `All Territories (${billingMonthEligibleCompanies.length})` },
      ...uniqueFranchisees.map((f) => ({
        value: f.name,
        label: `${f.name} (${f.count})`,
      })),
    ];
  }, [uniqueFranchisees, billingMonthEligibleCompanies.length]);

  const activeFranchiseeName = useMemo(() => {
    if (isFranchisee) {
      return (
        userFranchisee ||
        resolvedFranchiseeName ||
        uniqueFranchisees[0]?.name ||
        userProfile?.displayName ||
        'Franchisee'
      );
    }
    if (selectedAdminFranchisee !== 'all') {
      return selectedAdminFranchisee;
    }
    if (uniqueFranchisees.length === 1) {
      return uniqueFranchisees[0].name;
    }
    return 'All Territories';
  }, [
    isFranchisee,
    userFranchisee,
    resolvedFranchiseeName,
    uniqueFranchisees,
    userProfile,
    selectedAdminFranchisee,
  ]);

  const franchiseeScopedCompanies = useMemo(() => {
    if (isFranchisee) {
      const targetName = (userFranchisee || resolvedFranchiseeName || '').trim().toLowerCase();
      const targetId = String(userFranchiseeId || '').trim().toLowerCase();
      if (!targetName && !targetId) return billingMonthEligibleCompanies;
      return billingMonthEligibleCompanies.filter((c) => {
        const cName = String(c.franchisee || '').trim().toLowerCase();
        const cId = String(
          c.franchisee_id || (c as any).franchiseeId || (c as any).franchiseeInternalId || ''
        )
          .trim()
          .toLowerCase();
        if (targetName && cName) return cName === targetName;
        if (targetId && cId) return cId === targetId;
        return targetName ? cName === targetName : true;
      });
    }
    if (selectedAdminFranchisee === 'all') return billingMonthEligibleCompanies;
    return billingMonthEligibleCompanies.filter((c) =>
      franchiseeLookup.matchesFilter(c as any, [selectedAdminFranchisee])
    );
  }, [
    billingMonthEligibleCompanies,
    isFranchisee,
    userFranchisee,
    resolvedFranchiseeName,
    userFranchiseeId,
    selectedAdminFranchisee,
    franchiseeLookup,
  ]);

  // For Admin switching territory, ensure invoices for scoped companies are fetched
  useEffect(() => {
    if (loading || isFranchisee || franchiseeScopedCompanies.length === 0) return;
    if (selectedAdminFranchisee === 'all' && franchiseeScopedCompanies.length > 300) return;
    const missingIds = franchiseeScopedCompanies
      .map((c) => c.id)
      .filter((id) => !groupedInvoices[id]);
    if (missingIds.length === 0) return;

    const CHUNK_SIZE = 100;
    (async () => {
      for (let i = 0; i < missingIds.length; i += CHUNK_SIZE) {
        const chunk = missingIds.slice(i, i + CHUNK_SIZE);
        try {
          const res = await fetch(
            `/api/invoices/customer-invoicing?onlyInvoices=true&companyIds=${encodeURIComponent(
              chunk.join(',')
            )}`,
            { cache: 'no-store' }
          );
          if (res.ok) {
            const payload = await res.json();
            if (payload?.success && payload.groupedInvoices) {
              setGroupedInvoices((prev) => ({ ...prev, ...payload.groupedInvoices }));
            }
          }
        } catch {}
      }
    })();
  }, [loading, isFranchisee, franchiseeScopedCompanies, groupedInvoices]);

  // Fetch completion status for active franchisee + billingMonth
  useEffect(() => {
    if (!activeFranchiseeName || !billingMonth) return;
    const controller = new AbortController();
    fetch(
      `/api/invoices/complete-month?franchisee=${encodeURIComponent(
        activeFranchiseeName
      )}&billingMonth=${encodeURIComponent(billingMonth)}`,
      { cache: 'no-store', signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setExistingCompletion(data?.completed ? data.completion : null);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [activeFranchiseeName, billingMonth]);

  // Derive monthly stats and uninvoiced customers
  const { monthInvoicesMap, mpProductsByCompanyId } = useMemo(() => {
    if (franchiseeScopedCompanies.length === 0) {
      return {
        monthInvoicesMap: {} as Record<string, Invoice | null>,
        mpProductsByCompanyId: {} as Record<string, MpProductsMonthSummary>,
      };
    }
    const targetIds = franchiseeScopedCompanies.map((c) => c.id);
    const resolved = resolveInvoicesForMonthFromGrouped(groupedInvoices, targetIds, billingMonth);
    const mpProducts = resolveMpProductsInvoicesForMonthFromGrouped(
      groupedInvoices,
      targetIds,
      billingMonth
    );
    return {
      monthInvoicesMap: resolved.monthInvoicesMap,
      mpProductsByCompanyId: mpProducts,
    };
  }, [franchiseeScopedCompanies, groupedInvoices, billingMonth]);

  const {
    totalSignedCustomers,
    invoicedCustomersCount,
    totalInvoicedAmount,
    uninvoicedCustomers,
  } = useMemo(() => {
    let invoiced = 0;
    let totalSigned = 0;
    let totalAmt = 0;
    const uninvoiced: Lead[] = [];
    for (const c of franchiseeScopedCompanies) {
      const inv = monthInvoicesMap[c.id];
      if (inv) {
        totalSigned++;
        invoiced++;
        const amt = Number(inv.invoiceTotal ?? (inv as any).totalAmount ?? 0);
        if (!isNaN(amt)) totalAmt += amt;
      } else if (!isLostCustomerOrLead(c)) {
        totalSigned++;
        if (!(isFranchisee && isDashbackCustomer(c))) {
          uninvoiced.push(c);
        }
      }
    }
    return {
      totalSignedCustomers: totalSigned,
      invoicedCustomersCount: invoiced,
      totalInvoicedAmount: totalAmt,
      uninvoicedCustomers: uninvoiced,
    };
  }, [franchiseeScopedCompanies, monthInvoicesMap, isFranchisee]);

  const isCompletedAndLocked = Boolean(existingCompletion);

  // Initialize dispositions & sent-to-IT history
  useEffect(() => {
    const initialMap: Record<string, CustomerReconciliationState> = {};
    const prevReconciliations: any[] = existingCompletion?.reconciliations || [];

    for (const c of uninvoicedCustomers) {
      const prev = prevReconciliations.find((r) => r.companyId === c.id && !r.isMissingCustomer);
      const alreadyRequestedCancel =
        (c as any).cancellationRequested === true ||
        c.customerStatus === 'Cancellation Requested';

      const prevAction = prev?.action === 'no_services' || prev?.action === 'cancel' ? prev.action : '';
      const initialAction: UninvoicedDisposition =
        prevAction || (alreadyRequestedCancel ? 'cancel' : '');

      initialMap[c.id] = {
        action: initialAction,
        notes: prev?.notes || '',
        cancellationReason:
          prev?.cancellationReason ||
          (c as any).cancellationReason ||
          'Customer no longer requires services',
        cancellationDate: prev?.cancellationDate || defaultEndOfMonthDate,
      };
    }
    setDispositions((prev) => {
      // Preserve user's in-progress selections on manual refresh if not locked
      if (Object.keys(prev).length > 0 && !existingCompletion) {
        const merged = { ...initialMap };
        for (const key of Object.keys(merged)) {
          if (prev[key]?.action) {
            merged[key] = prev[key];
          }
        }
        return merged;
      }
      return initialMap;
    });

    const prevMissing = prevReconciliations
      .filter((r) => r.isMissingCustomer)
      .map((r, idx) => ({
        id: r.companyId || `missing_${idx}_${Date.now()}`,
        companyName: r.companyName || '',
        notes: r.notes || '',
      }));
    if (prevMissing.length > 0) {
      setMissingCustomerItems(prevMissing);
      setShowMissingSection(true);
    }

    if (activeFranchiseeName && billingMonth) {
      const controller = new AbortController();
      authFetch(
        `/api/invoices/notify-missing-companies?franchiseeName=${encodeURIComponent(
          activeFranchiseeName
        )}&billingMonth=${encodeURIComponent(billingMonth)}`,
        { signal: controller.signal }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.success && Array.isArray(data.items)) {
            setSentToItItems(data.items);
          } else {
            setSentToItItems([]);
          }
        })
        .catch(() => {});
      return () => controller.abort();
    }
  }, [uninvoicedCustomers, existingCompletion, defaultEndOfMonthDate, activeFranchiseeName, billingMonth]);

  const threeMonthComparison = useMemo(() => {
    const companiesList = franchiseeScopedCompanies || [];
    const targetIds = companiesList.map((c) => c.id);
    const invMap = groupedInvoices || {};

    let baseDate = new Date();
    try {
      baseDate = parse(`${billingMonth}-01`, 'yyyy-MM-dd', new Date());
    } catch {}

    const priorMonths = [1, 2, 3].map((offset) => {
      const d = subMonths(baseDate, offset);
      return {
        monthKey: format(d, 'yyyy-MM'),
        shortLabel: format(d, 'MMM yyyy'),
      };
    });

    const getInvoiceAmt = (inv: Invoice | null | undefined): number => {
      if (!inv) return 0;
      const raw = inv.invoiceTotal ?? (inv as any).totalAmount ?? (inv as any).totalIncGst ?? 0;
      const num = typeof raw === 'number' ? raw : parseFloat(String(raw || '0'));
      return isNaN(num) ? 0 : num;
    };

    const currentResolved = resolveInvoicesForMonthFromGrouped(invMap, targetIds, billingMonth);
    const priorResolvedList = priorMonths.map((pm) => {
      const res = resolveInvoicesForMonthFromGrouped(invMap, targetIds, pm.monthKey);
      let total = 0;
      let count = 0;
      for (const cid of targetIds) {
        const inv = res.monthInvoicesMap[cid];
        if (inv) {
          count++;
          total += getInvoiceAmt(inv);
        }
      }
      return {
        ...pm,
        monthInvoicesMap: res.monthInvoicesMap,
        total,
        count,
        avgPerCustomer: count > 0 ? total / count : 0,
      };
    });

    const priorTotalSum = priorResolvedList.reduce((sum, m) => sum + m.total, 0);
    const priorCountSum = priorResolvedList.reduce((sum, m) => sum + m.count, 0);
    const avg3MonthTotal = priorTotalSum / 3;
    const avg3MonthCount = priorCountSum / 3;
    const avg3MonthPerCustomer = priorCountSum > 0 ? priorTotalSum / priorCountSum : 0;

    const currentPerCustomer =
      invoicedCustomersCount > 0 ? totalInvoicedAmount / invoicedCustomersCount : 0;
    const totalDiff = totalInvoicedAmount - avg3MonthTotal;
    const totalDiffPct = avg3MonthTotal > 0 ? (totalDiff / avg3MonthTotal) * 100 : null;
    const perCustomerDiff = currentPerCustomer - avg3MonthPerCustomer;
    const perCustomerDiffPct =
      avg3MonthPerCustomer > 0 ? (perCustomerDiff / avg3MonthPerCustomer) * 100 : null;

    const customerRows: Array<{
      companyId: string;
      companyName: string;
      entityId: string;
      currentAmount: number | null;
      avg3MonthAmount: number | null;
      priorMonthsCount: number;
      diffAmount: number;
      diffPercent: number | null;
      isNewThisMonth: boolean;
    }> = [];

    for (const c of companiesList) {
      const currInv = currentResolved.monthInvoicesMap[c.id];
      const currentAmount = currInv ? getInvoiceAmt(currInv) : null;

      const priorAmounts: number[] = [];
      for (const pm of priorResolvedList) {
        const pInv = pm.monthInvoicesMap[c.id];
        if (pInv) {
          priorAmounts.push(getInvoiceAmt(pInv));
        }
      }

      if (currentAmount === null && priorAmounts.length === 0) continue;

      const avg3MonthAmount =
        priorAmounts.length > 0
          ? priorAmounts.reduce((a, b) => a + b, 0) / priorAmounts.length
          : null;

      const diffAmount = (currentAmount ?? 0) - (avg3MonthAmount ?? 0);
      const diffPercent =
        avg3MonthAmount !== null && avg3MonthAmount > 0 && currentAmount !== null
          ? ((currentAmount - avg3MonthAmount) / avg3MonthAmount) * 100
          : null;

      customerRows.push({
        companyId: c.id,
        companyName: c.companyName || 'Unnamed Customer',
        entityId: String(c.entityId || (c as any).netsuiteId || c.id || ''),
        currentAmount,
        avg3MonthAmount,
        priorMonthsCount: priorAmounts.length,
        diffAmount,
        diffPercent,
        isNewThisMonth: currentAmount !== null && priorAmounts.length === 0,
      });
    }

    customerRows.sort((a, b) => {
      if (a.currentAmount !== null && b.currentAmount === null) return -1;
      if (a.currentAmount === null && b.currentAmount !== null) return 1;
      return Math.abs(b.diffAmount) - Math.abs(a.diffAmount);
    });

    return {
      priorMonthsSummary: [...priorResolvedList]
        .reverse()
        .map(({ monthInvoicesMap: _m, ...rest }) => rest),
      avg3MonthTotal,
      avg3MonthCount,
      avg3MonthPerCustomer,
      currentPerCustomer,
      totalDiff,
      totalDiffPct,
      perCustomerDiff,
      perCustomerDiffPct,
      customerRows,
    };
  }, [
    franchiseeScopedCompanies,
    groupedInvoices,
    billingMonth,
    totalInvoicedAmount,
    invoicedCustomersCount,
  ]);

  const filteredRateRows = useMemo(() => {
    const q = rateSearchTerm.trim().toLowerCase();
    return threeMonthComparison.customerRows.filter((row) => {
      if (q) {
        const matches =
          row.companyName.toLowerCase().includes(q) || row.entityId.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (rateFilter === 'variance') {
        return row.diffPercent !== null && Math.abs(row.diffPercent) >= 15;
      }
      if (rateFilter === 'new') {
        return row.isNewThisMonth;
      }
      return true;
    });
  }, [threeMonthComparison.customerRows, rateSearchTerm, rateFilter]);

  const totalRatePages = Math.max(1, Math.ceil(filteredRateRows.length / ratePageSize));
  const safeRatePage = Math.min(rateCurrentPage, totalRatePages);

  useEffect(() => {
    setRateCurrentPage(1);
  }, [rateSearchTerm, rateFilter, ratePageSize, selectedAdminFranchisee]);

  useEffect(() => {
    if (rateCurrentPage > totalRatePages) {
      setRateCurrentPage(totalRatePages);
    }
  }, [rateCurrentPage, totalRatePages]);

  const paginatedRateRows = useMemo(() => {
    const start = (safeRatePage - 1) * ratePageSize;
    return filteredRateRows.slice(start, start + ratePageSize);
  }, [filteredRateRows, safeRatePage, ratePageSize]);

  const filteredUninvoiced = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return uninvoicedCustomers;
    return uninvoicedCustomers.filter((c) => {
      const name = (c.companyName || '').toLowerCase();
      const eid = String(c.entityId || (c as any).netsuiteId || c.id || '').toLowerCase();
      return name.includes(q) || eid.includes(q);
    });
  }, [uninvoicedCustomers, searchTerm]);

  const totalUninvoicedPages = Math.max(
    1,
    Math.ceil(filteredUninvoiced.length / uninvoicedPageSize)
  );
  const safeUninvoicedPage = Math.min(uninvoicedCurrentPage, totalUninvoicedPages);

  useEffect(() => {
    setUninvoicedCurrentPage(1);
  }, [searchTerm, uninvoicedPageSize, selectedAdminFranchisee]);

  useEffect(() => {
    if (uninvoicedCurrentPage > totalUninvoicedPages) {
      setUninvoicedCurrentPage(totalUninvoicedPages);
    }
  }, [uninvoicedCurrentPage, totalUninvoicedPages]);

  const paginatedUninvoiced = useMemo(() => {
    const start = (safeUninvoicedPage - 1) * uninvoicedPageSize;
    return filteredUninvoiced.slice(start, start + uninvoicedPageSize);
  }, [filteredUninvoiced, safeUninvoicedPage, uninvoicedPageSize]);

  const counts = useMemo(() => {
    let noServices = 0;
    let cancel = 0;
    let unselected = 0;

    for (const c of uninvoicedCustomers) {
      const st = dispositions[c.id];
      if (!st || !st.action) {
        unselected++;
      } else if (st.action === 'no_services') {
        noServices++;
      } else if (st.action === 'cancel') {
        cancel++;
      }
    }

    const reconciledCount = uninvoicedCustomers.length - unselected;

    let unselectedMpProductsCount = 0;
    if (mpProductsByCompanyId) {
      for (const c of uninvoicedCustomers) {
        if (mpProductsByCompanyId[c.id] && !dispositions[c.id]?.action) {
          unselectedMpProductsCount++;
        }
      }
    }

    return {
      noServices,
      cancel,
      missingCount: missingCustomerItems.length,
      unselected,
      reconciledCount,
      unselectedMpProductsCount,
      total: uninvoicedCustomers.length,
    };
  }, [uninvoicedCustomers, dispositions, missingCustomerItems.length, mpProductsByCompanyId]);

  const reconciliationProgressPct = useMemo(() => {
    if (counts.total === 0) return 100;
    return Math.round((counts.reconciledCount / counts.total) * 100);
  }, [counts.reconciledCount, counts.total]);

  const handleSetAction = (companyId: string, action: UninvoicedDisposition) => {
    setDispositions((prev) => {
      const current = prev[companyId] || {
        action: '',
        notes: '',
        cancellationReason: 'Customer no longer requires services',
        cancellationDate: defaultEndOfMonthDate,
      };
      return {
        ...prev,
        [companyId]: {
          ...current,
          action,
        },
      };
    });
  };

  const handleUpdateField = (
    companyId: string,
    field: keyof CustomerReconciliationState,
    value: string
  ) => {
    setDispositions((prev) => ({
      ...prev,
      [companyId]: {
        ...(prev[companyId] || {
          action: '',
          notes: '',
          cancellationReason: 'Customer no longer requires services',
          cancellationDate: defaultEndOfMonthDate,
        }),
        [field]: value,
      },
    }));
  };

  const handleQueueMissingCompany = () => {
    const trimmedName = newMissingCompanyName.trim();
    if (!trimmedName) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter the company name before adding it to the queue.',
      });
      missingCompanyInputRef.current?.focus();
      return;
    }
    setMissingCustomerItems((prev) => [
      ...prev,
      {
        id: `missing_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        companyName: trimmedName,
        notes: newMissingCompanyNotes.trim(),
      },
    ]);
    setNewMissingCompanyName('');
    setNewMissingCompanyNotes('');
    requestAnimationFrame(() => {
      missingCompanyInputRef.current?.focus();
    });
  };

  const handleSendMissingToIt = async () => {
    const trimmedCurrentName = newMissingCompanyName.trim();
    const batchToSend: MissingCustomerAssistanceItem[] = [
      ...missingCustomerItems,
      ...(trimmedCurrentName
        ? [
            {
              id: `missing_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              companyName: trimmedCurrentName,
              notes: newMissingCompanyNotes.trim(),
            },
          ]
        : []),
    ];

    if (batchToSend.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter at least one company name before sending to IT.',
      });
      missingCompanyInputRef.current?.focus();
      return;
    }

    const emptyRow = batchToSend.find((item) => !item.companyName.trim());
    if (emptyRow) {
      toast({
        variant: 'destructive',
        title: 'Missing Company Name',
        description: 'Please enter the company name for each queued entry, or remove the empty row.',
      });
      return;
    }

    setIsSendingToIt(true);
    try {
      const submittedByName =
        userProfile?.displayName ||
        [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
        userProfile?.email ||
        'Franchisee User';

      const response = await authFetch('/api/invoices/notify-missing-companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          franchiseeName: activeFranchiseeName,
          franchiseeId: userFranchiseeId || undefined,
          billingMonth,
          billingMonthLabel,
          submittedByUid: userUid || undefined,
          submittedByName,
          submittedByEmail: userEmail || undefined,
          companies: batchToSend.map((item) => ({
            companyName: item.companyName.trim(),
            notes: item.notes.trim(),
          })),
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to send missing company notification to IT.');
      }

      const sentAtIso = result.sentAt || new Date().toISOString();
      const newlySent = batchToSend.map((item, idx) => ({
        id: `${result.id || Date.now()}_${idx}`,
        companyName: item.companyName.trim(),
        notes: item.notes.trim(),
        sentAt: sentAtIso,
      }));

      setSentToItItems((prev) => [...newlySent, ...prev]);
      setMissingCustomerItems([]);
      setNewMissingCompanyName('');
      setNewMissingCompanyNotes('');

      toast({
        title: 'Sent to IT',
        description: `Notified mailplusit@mailplus.com.au about ${batchToSend.length} missing ${
          batchToSend.length === 1 ? 'company' : 'companies'
        }.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Send to IT',
        description: error?.message || 'Could not send notification email. Your entries were kept.',
      });
    } finally {
      setIsSendingToIt(false);
    }
  };

  const handleUpdateMissingCustomer = (
    id: string,
    field: keyof MissingCustomerAssistanceItem,
    value: string
  ) => {
    setMissingCustomerItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveMissingCustomer = (id: string) => {
    setMissingCustomerItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleMarkMpProductsAsNoServices = () => {
    if (!mpProductsByCompanyId) return;
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        if (mpProductsByCompanyId[c.id] && !next[c.id]?.action) {
          next[c.id] = {
            ...(next[c.id] || {
              cancellationReason: 'Customer no longer requires services',
              cancellationDate: defaultEndOfMonthDate,
            }),
            action: 'no_services',
            notes: next[c.id]?.notes?.trim()
              ? next[c.id].notes
              : `MP Products invoice only — no courier services for ${billingMonthLabel}`,
          };
        }
      }
      return next;
    });
  };

  const handleMarkRemainingAsNoServices = () => {
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        if (!next[c.id]?.action) {
          next[c.id] = {
            ...(next[c.id] || {
              notes: '',
              cancellationReason: 'Customer no longer requires services',
              cancellationDate: defaultEndOfMonthDate,
            }),
            action: 'no_services',
          };
        }
      }
      return next;
    });
  };

  const handleMarkAllAsNoServices = () => {
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        next[c.id] = {
          ...(next[c.id] || {
            notes: '',
            cancellationReason: 'Customer no longer requires services',
            cancellationDate: defaultEndOfMonthDate,
          }),
          action: 'no_services',
        };
      }
      return next;
    });
  };

  const handleInvoiceCustomerNow = (company: Lead) => {
    try {
      const queueList = franchiseeScopedCompanies
        .filter((c) => {
          if (isNpPrefixedCustomer(c)) return false;
          if (isFranchisee && isDashbackCustomer(c, monthInvoicesMap[c.id])) return false;
          return true;
        })
        .map((c) => buildCustomerQueueItem(c, Boolean(monthInvoicesMap[c.id]), billingMonth));
      sessionStorage.setItem(
        INVOICING_QUEUE_STORAGE_KEY,
        JSON.stringify({
          billingMonth,
          franchisee: activeFranchiseeName,
          customers: queueList,
          updatedAt: Date.now(),
        })
      );
    } catch {}

    const targetUrl = `/companies/${company.id}/invoices/create?month=${encodeURIComponent(
      billingMonth
    )}`;
    if (typeof window !== 'undefined') {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    } else {
      router.push(targetUrl);
    }
  };

  const backHref = useMemo(() => {
    const params = new URLSearchParams();
    params.set('month', billingMonth);
    if (!isFranchisee && selectedAdminFranchisee !== 'all') {
      params.set('franchisee', selectedAdminFranchisee);
    }
    return `/admin/customer-invoicing?${params.toString()}`;
  }, [billingMonth, isFranchisee, selectedAdminFranchisee]);

  const canSubmit = counts.unselected === 0 && !isSubmitting && !isCompletedAndLocked;

  const handleSubmit = async () => {
    if (isCompletedAndLocked) return;
    if (counts.unselected > 0) {
      toast({
        variant: 'destructive',
        title: 'Action Required',
        description: `Please select either "No Services" or "Need to Cancel" for all ${counts.unselected} remaining uninvoiced customer(s).`,
      });
      return;
    }

    for (const item of missingCustomerItems) {
      if (!item.companyName.trim()) {
        toast({
          variant: 'destructive',
          title: 'Missing Company Name',
          description:
            'Please enter the company name for each missing company entry, or remove the empty row.',
        });
        return;
      }
    }

    for (const c of uninvoicedCustomers) {
      const st = dispositions[c.id];
      if (st?.action === 'cancel' && !st.cancellationReason.trim()) {
        toast({
          variant: 'destructive',
          title: 'Missing Cancellation Reason',
          description: `Please select or enter a cancellation reason for ${c.companyName}.`,
        });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const submittedByName =
        userProfile?.displayName ||
        [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
        userProfile?.email ||
        'Franchisee User';

      const customerReconciliations = uninvoicedCustomers.map((c) => {
        const st = dispositions[c.id];
        return {
          companyId: c.id,
          companyName: c.companyName || 'Unknown Company',
          entityId: String(c.entityId || (c as any).netsuiteId || c.id || ''),
          netsuiteId: String((c as any).netsuiteId || c.entityId || c.id || ''),
          prospectPlusId: String((c as any).prospectPlusId || c.entityId || c.id || ''),
          action: st.action as 'no_services' | 'cancel',
          notes: st.notes?.trim() || '',
          cancellationReason: st.action === 'cancel' ? st.cancellationReason : undefined,
          cancellationDate: st.action === 'cancel' ? st.cancellationDate : undefined,
          cancellationTheme: st.action === 'cancel' ? 'Company Profile Request' : undefined,
          cancellationWhy:
            st.action === 'cancel'
              ? 'No Services / Franchisee Invoicing Reconciliation'
              : undefined,
        };
      });

      const missingReconciliations = missingCustomerItems.map((m) => ({
        companyId: m.id,
        companyName: m.companyName.trim(),
        entityId: 'Unlisted',
        netsuiteId: '',
        prospectPlusId: '',
        action: 'accounts_assistance' as const,
        isMissingCustomer: true,
        issueReason: 'Customer not listed or missing from Invoicing Portal',
        notes: m.notes?.trim() || '',
      }));

      const reconciliations = [...customerReconciliations, ...missingReconciliations];

      const response = await fetch('/api/invoices/complete-month', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          franchiseeName: activeFranchiseeName,
          franchiseeId: userFranchiseeId || undefined,
          billingMonth,
          billingMonthLabel,
          submittedByUid: userUid || undefined,
          submittedByName,
          submittedByEmail: userEmail || undefined,
          totalSignedCustomers,
          invoicedCustomersCount,
          totalInvoicedAmount,
          companyIds: franchiseeScopedCompanies.map((c) => c.id),
          reconciliations,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to complete monthly invoicing');
      }

      const extraMessages: string[] = [];
      if (missingReconciliations.length > 0) {
        extraMessages.push(
          `${missingReconciliations.length} missing company/companies reported to Accounts.`
        );
      }
      if (data.cancelledCount > 0) {
        extraMessages.push(
          `${data.cancelledCount} cancellation request(s) created in CS Requests.`
        );
      }

      toast({
        title: `Invoicing Completed for ${billingMonthLabel}`,
        description: `Notification sent to accounts@mailplus.com.au.${
          extraMessages.length > 0 ? ` ${extraMessages.join(' ')}` : ''
        }`,
      });

      setExistingCompletion(data.completion);
      router.push(backHref);
    } catch (error: any) {
      console.error('Failed to complete monthly invoicing:', error);
      toast({
        variant: 'destructive',
        title: 'Submission Failed',
        description: error?.message || 'Could not complete monthly invoicing.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="flex-1 space-y-5 p-4 md:p-8 pt-6 pb-28 lg:pb-10">
      <PageHeader
        eyebrow={
          <div className="flex items-center gap-2">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:text-[#074861] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Customer Invoicing
            </Link>
            <span className="text-xs text-[#1A3D33]/40">/</span>
            <span className="text-xs font-medium text-[#2A4E43]">
              Complete Monthly Invoicing
            </span>
          </div>
        }
        title={`Complete Monthly Invoicing — ${billingMonthLabel}`}
        description={
          <>
            Territory: <strong className="text-[#1A3D33]">{activeFranchiseeName}</strong> &bull;
            Review your 3-month baseline, reconcile uninvoiced accounts, and notify{' '}
            <strong className="text-[#1A3D33]">accounts@mailplus.com.au</strong>.
          </>
        }
        actions={
          <>
            {!isFranchisee && uniqueFranchisees.length > 1 && (
              <div className="w-64">
                <SearchableSelect
                  options={franchiseeSelectOptions}
                  value={selectedAdminFranchisee}
                  onValueChange={(val) => setSelectedAdminFranchisee(val || 'all')}
                  placeholder="Select territory..."
                  searchPlaceholder="Search franchisee..."
                />
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 font-medium h-9"
            >
              <RefreshCw
                className={`h-4 w-4 mr-1.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 font-semibold h-9"
            >
              <Link href={backHref}>
                <ArrowLeft className="h-4 w-4 mr-1.5" aria-hidden="true" />
                Back to List
              </Link>
            </Button>
          </>
        }
      />

      {/* Stepper & Live Status Strip */}
      <section
        aria-label="Monthly invoicing completion progress"
        className="rounded-xl border border-[#1A3D33]/10 bg-white p-4 shadow-xs"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <nav
            aria-label="Monthly invoicing completion steps"
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <button
              type="button"
              onClick={() => goToStep(1)}
              aria-current={step === 1 ? 'step' : undefined}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                step === 1
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              {step === 2 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
              ) : (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px] font-bold">
                  1
                </span>
              )}
              <span>Step 1: Rate Comparison</span>
            </button>

            <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={() => goToStep(2)}
              aria-current={step === 2 ? 'step' : undefined}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                step === 2
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  step === 2 ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                2
              </span>
              <span>Step 2: Uninvoiced Customers &amp; Lock</span>
            </button>
          </nav>

          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <Badge className="bg-sky-50 text-[#095c7b] hover:bg-sky-50 border border-sky-200 text-xs px-2.5 py-1 font-semibold">
              {invoicedCustomersCount} / {totalSignedCustomers} Invoiced ($
              {totalInvoicedAmount.toLocaleString('en-AU', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
              )
            </Badge>
            {uninvoicedCustomers.length > 0 && (
              <Badge
                className={`text-xs px-2.5 py-1 font-semibold border ${
                  counts.unselected === 0
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-50'
                }`}
              >
                {counts.reconciledCount} / {uninvoicedCustomers.length} Reconciled
              </Badge>
            )}
            {isCompletedAndLocked && (
              <Badge className="bg-emerald-600 text-white hover:bg-emerald-600 border-0 text-xs px-2.5 py-1 font-semibold gap-1">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Locked
              </Badge>
            )}
          </div>
        </div>
      </section>

      {step === 1 ? (
        <div className="space-y-4">
          {/* Unified 3-Column Financial Comparison Strip */}
          <section
            aria-label="Current month vs past 3 months average summary"
            className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {billingMonthLabel} vs. Past 3 Months Average
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Compare this month&apos;s invoicing volume and customer rates against your 3-month
                  baseline before continuing.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
              {/* Metric 1: Monthly Total */}
              <div className="p-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    Monthly Total Invoiced
                  </span>
                  {threeMonthComparison.totalDiffPct !== null && (
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-bold tabular-nums gap-1 ${
                        threeMonthComparison.totalDiff >= 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {threeMonthComparison.totalDiff >= 0 ? (
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-3 w-3" aria-hidden="true" />
                      )}
                      {threeMonthComparison.totalDiff >= 0 ? '+' : ''}
                      {threeMonthComparison.totalDiffPct.toFixed(1)}%
                    </Badge>
                  )}
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  $
                  {totalInvoicedAmount.toLocaleString('en-AU', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  3-Mo Avg:{' '}
                  <strong className="text-slate-800">
                    $
                    {threeMonthComparison.avg3MonthTotal.toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </strong>{' '}
                  <span
                    className={
                      threeMonthComparison.totalDiff >= 0
                        ? 'text-emerald-700 font-medium'
                        : 'text-rose-700 font-medium'
                    }
                  >
                    ({threeMonthComparison.totalDiff >= 0 ? '+' : '-'}$
                    {Math.abs(threeMonthComparison.totalDiff).toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    )
                  </span>
                </div>
              </div>

              {/* Metric 2: Avg Invoice Rate per Customer */}
              <div className="p-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">Avg Rate / Customer</span>
                  {threeMonthComparison.perCustomerDiffPct !== null && (
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-bold tabular-nums gap-1 ${
                        threeMonthComparison.perCustomerDiff >= 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {threeMonthComparison.perCustomerDiff >= 0 ? (
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-3 w-3" aria-hidden="true" />
                      )}
                      {threeMonthComparison.perCustomerDiff >= 0 ? '+' : ''}
                      {threeMonthComparison.perCustomerDiffPct.toFixed(1)}%
                    </Badge>
                  )}
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  $
                  {threeMonthComparison.currentPerCustomer.toLocaleString('en-AU', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  3-Mo Avg:{' '}
                  <strong className="text-slate-800">
                    $
                    {threeMonthComparison.avg3MonthPerCustomer.toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </strong>{' '}
                  <span
                    className={
                      threeMonthComparison.perCustomerDiff >= 0
                        ? 'text-emerald-700 font-medium'
                        : 'text-rose-700 font-medium'
                    }
                  >
                    ({threeMonthComparison.perCustomerDiff >= 0 ? '+' : '-'}$
                    {Math.abs(threeMonthComparison.perCustomerDiff).toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    )
                  </span>
                </div>
              </div>

              {/* Metric 3: Customers Invoiced */}
              <div className="p-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">Customers Invoiced</span>
                  <Badge
                    variant="outline"
                    className="text-[11px] font-bold tabular-nums bg-sky-50 text-[#095c7b] border-sky-200"
                  >
                    {totalSignedCustomers > 0
                      ? `${Math.round((invoicedCustomersCount / totalSignedCustomers) * 100)}% of Signed`
                      : '0%'}
                  </Badge>
                </div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                  {invoicedCustomersCount}{' '}
                  <span className="text-sm font-medium text-slate-500">
                    / {totalSignedCustomers}
                  </span>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  3-Mo Avg:{' '}
                  <strong className="text-slate-800">
                    {threeMonthComparison.avg3MonthCount.toFixed(1)}
                  </strong>{' '}
                  customers/month
                </div>
              </div>
            </div>

            {/* 4-Month Proportional Trend Strip */}
            {(() => {
              const maxMonthTotal = Math.max(
                totalInvoicedAmount,
                ...threeMonthComparison.priorMonthsSummary.map((m) => m.total),
                1
              );
              return (
                <div className="px-5 py-3.5 bg-slate-50/70 border-t border-slate-200">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {threeMonthComparison.priorMonthsSummary.map((pm) => {
                      const pct = Math.max(4, Math.round((pm.total / maxMonthTotal) * 100));
                      return (
                        <div
                          key={pm.monthKey}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                            <span>{pm.shortLabel}</span>
                            <span className="tabular-nums text-slate-500">{pm.count} inv</span>
                          </div>
                          <div className="text-sm font-bold text-slate-900 tabular-nums">
                            $
                            {pm.total.toLocaleString('en-AU', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-slate-400/70 transition-all duration-200"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    <div className="rounded-lg border border-[#095c7b]/40 bg-sky-50/70 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#095c7b]">
                        <span>{billingMonthLabel}</span>
                        <span className="tabular-nums">{invoicedCustomersCount} inv</span>
                      </div>
                      <div className="text-sm font-extrabold text-[#095c7b] tabular-nums">
                        $
                        {totalInvoicedAmount.toLocaleString('en-AU', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#095c7b]/15 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#095c7b] transition-all duration-200"
                          style={{
                            width: `${Math.max(
                              4,
                              Math.round((totalInvoicedAmount / maxMonthTotal) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </section>

          {/* Full-Height Per-Customer Comparison Table */}
          <section
            aria-label="Customer invoicing rate comparison"
            className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
          >
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  value={rateSearchTerm}
                  onChange={(e) => setRateSearchTerm(e.target.value)}
                  placeholder="Filter customers by name or ID..."
                  aria-label="Filter customer rate comparison"
                  className="pl-9 h-9 text-xs bg-slate-50/70 focus:bg-white"
                />
              </div>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filter rate comparison"
              >
                {(['all', 'variance', 'new'] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    size="sm"
                    variant={rateFilter === mode ? 'default' : 'outline'}
                    onClick={() => setRateFilter(mode)}
                    className={`h-8 text-xs px-3 transition-colors duration-150 ${
                      rateFilter === mode
                        ? 'bg-[#095c7b] hover:bg-[#074861] text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {mode === 'all'
                      ? `All (${threeMonthComparison.customerRows.length})`
                      : mode === 'variance'
                        ? 'Variance ≥ 15%'
                        : 'New This Month'}
                  </Button>
                ))}
              </div>
            </div>

            {filteredRateRows.length === 0 ? (
              <div className="p-10 text-center space-y-1">
                <p className="text-sm font-semibold text-slate-700">No matching customer records</p>
                <p className="text-xs text-slate-500">
                  Try clearing your search or switching the filter above.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table className="text-xs">
                    <TableHeader className="bg-slate-50">
                      <TableRow className="hover:bg-slate-50">
                        <TableHead className="h-10 text-[11px] font-semibold text-slate-600 px-5">
                          Customer
                        </TableHead>
                        <TableHead className="h-10 text-[11px] font-semibold text-slate-600 text-right px-5">
                          {billingMonthLabel}
                        </TableHead>
                        <TableHead className="h-10 text-[11px] font-semibold text-slate-600 text-right px-5">
                          Past 3-Mo Avg
                        </TableHead>
                        <TableHead className="h-10 text-[11px] font-semibold text-slate-600 text-right px-5">
                          Variance
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedRateRows.map((row) => {
                      const isUp = row.diffAmount > 0.01;
                      const isDown = row.diffAmount < -0.01;
                      return (
                        <TableRow key={row.companyId} className="hover:bg-slate-50/80">
                          <TableCell className="px-5 py-3">
                            <div className="font-semibold text-slate-900">{row.companyName}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              #{row.entityId}
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right font-bold text-slate-900 tabular-nums">
                            {row.currentAmount !== null ? (
                              `$${row.currentAmount.toFixed(2)}`
                            ) : (
                              <span className="text-slate-400 font-normal italic">
                                Not invoiced
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-slate-700 tabular-nums">
                            {row.avg3MonthAmount !== null ? (
                              <div>
                                <span className="font-semibold">
                                  ${row.avg3MonthAmount.toFixed(2)}
                                </span>
                                <span className="text-[10px] text-slate-500 ml-1">
                                  ({row.priorMonthsCount}/3 mo)
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right tabular-nums">
                            {row.isNewThisMonth ? (
                              <Badge className="bg-sky-100 text-[#095c7b] hover:bg-sky-100 border-0 text-[10px]">
                                New
                              </Badge>
                            ) : (
                              <span
                                className={`inline-flex items-center justify-end gap-1 font-semibold ${
                                  isUp
                                    ? 'text-emerald-700'
                                    : isDown
                                      ? 'text-rose-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {isUp ? (
                                  <TrendingUp className="h-3 w-3" aria-hidden="true" />
                                ) : isDown ? (
                                  <TrendingDown className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <Minus className="h-3 w-3" aria-hidden="true" />
                                )}
                                {row.diffAmount >= 0 ? '+' : '-'}$
                                {Math.abs(row.diffAmount).toFixed(2)}
                                {row.diffPercent !== null && (
                                  <span className="text-[10px] opacity-80">
                                    ({row.diffPercent >= 0 ? '+' : ''}
                                    {row.diffPercent.toFixed(0)}%)
                                  </span>
                                )}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    </TableBody>
                  </Table>
                </div>
                <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 tabular-nums">
                    Showing{' '}
                    <span className="font-semibold text-slate-900">
                      {(safeRatePage - 1) * ratePageSize + 1}
                    </span>{' '}
                    to{' '}
                    <span className="font-semibold text-slate-900">
                      {Math.min(filteredRateRows.length, safeRatePage * ratePageSize)}
                    </span>{' '}
                    of{' '}
                    <span className="font-semibold text-slate-900">
                      {filteredRateRows.length}
                    </span>{' '}
                    customers
                  </p>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">Rows:</span>
                      <Select
                        value={String(ratePageSize)}
                        onValueChange={(val) => setRatePageSize(Number(val))}
                      >
                        <SelectTrigger
                          className="h-8 w-[72px] text-xs bg-white"
                          aria-label="Rows per page"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="25">25</SelectItem>
                          <SelectItem value="50">50</SelectItem>
                          <SelectItem value="100">100</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setRateCurrentPage(1)}
                        disabled={safeRatePage <= 1}
                        className="h-8 w-8 p-0 bg-white"
                        title="First Page"
                        aria-label="First Page"
                      >
                        <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setRateCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={safeRatePage <= 1}
                        className="h-8 w-8 p-0 bg-white"
                        title="Previous Page"
                        aria-label="Previous Page"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      </Button>

                      <span className="px-2 text-xs font-medium text-slate-700 tabular-nums">
                        Page {safeRatePage} of {totalRatePages}
                      </span>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setRateCurrentPage((prev) => Math.min(totalRatePages, prev + 1))
                        }
                        disabled={safeRatePage >= totalRatePages}
                        className="h-8 w-8 p-0 bg-white"
                        title="Next Page"
                        aria-label="Next Page"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setRateCurrentPage(totalRatePages)}
                        disabled={safeRatePage >= totalRatePages}
                        className="h-8 w-8 p-0 bg-white"
                        title="Last Page"
                        aria-label="Last Page"
                      >
                        <ChevronsRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Step 1 Footer Bar */}
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-slate-700 font-medium flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
              Step 1 of 2: Review {billingMonthLabel} vs. 3-month average, then continue to
              reconcile {uninvoicedCustomers.length} uninvoiced customer
              {uninvoicedCustomers.length === 1 ? '' : 's'}.
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              <Button asChild type="button" variant="outline" className="bg-white">
                <Link href={backHref}>Cancel</Link>
              </Button>
              <Button
                type="button"
                onClick={() => goToStep(2)}
                className="bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
              >
                Next: Uninvoiced Customers
                <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Main Left Column: Banners, Missing Company Form, Uninvoiced Customers */}
          <div className="lg:col-span-8 space-y-4">
            {/* Lock Warning Banner */}
            <div
              role="status"
              className={`rounded-xl border p-4 flex items-start gap-3 text-xs shadow-xs ${
                isCompletedAndLocked
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                {isCompletedAndLocked ? (
                  <span>
                    <strong>Invoicing Completed &amp; Locked:</strong> All invoices for{' '}
                    <strong>{billingMonthLabel}</strong> are locked and can no longer be changed or
                    updated.
                  </span>
                ) : (
                  <span>
                    <strong>Final Confirmation Locks Invoices:</strong> Once you confirm and send,
                    all <strong>{billingMonthLabel}</strong> invoices will be locked and cannot be
                    changed or updated.
                  </span>
                )}
              </div>
            </div>

            {/* Collapsible Missing / Unlisted Company Section */}
            <section
              aria-label="Report a missing company"
              className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setShowMissingSection((prev) => !prev)}
                aria-expanded={showMissingSection}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-900">
                      Can&apos;t find a customer in your list?
                    </span>
                    <span className="text-xs text-slate-500 ml-1.5 hidden sm:inline">
                      Notify IT (mailplusit@mailplus.com.au) about missing customers
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {missingCustomerItems.length > 0 && (
                    <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold tabular-nums">
                      {missingCustomerItems.length} Queued
                    </Badge>
                  )}
                  {sentToItItems.length > 0 && (
                    <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold tabular-nums">
                      {sentToItItems.length} Sent to IT
                    </Badge>
                  )}
                  {showMissingSection ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  )}
                </div>
              </button>

              {showMissingSection && (
                <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-4 space-y-1">
                      <Label
                        htmlFor="missing-company-name"
                        className="text-[11px] font-semibold text-slate-700"
                      >
                        Company Name
                      </Label>
                      <Input
                        ref={missingCompanyInputRef}
                        id="missing-company-name"
                        disabled={isCompletedAndLocked || isSendingToIt}
                        value={newMissingCompanyName}
                        onChange={(e) => setNewMissingCompanyName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQueueMissingCompany();
                          }
                        }}
                        placeholder="Type missing company name..."
                        className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                      />
                    </div>
                    <div className="sm:col-span-4 space-y-1">
                      <Label
                        htmlFor="missing-company-notes"
                        className="text-[11px] font-semibold text-slate-700"
                      >
                        Optional Details for IT
                      </Label>
                      <Input
                        id="missing-company-notes"
                        disabled={isCompletedAndLocked || isSendingToIt}
                        value={newMissingCompanyNotes}
                        onChange={(e) => setNewMissingCompanyNotes(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQueueMissingCompany();
                          }
                        }}
                        placeholder="e.g. Suburb, ABN, or services provided..."
                        className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                      />
                    </div>
                    <div className="sm:col-span-4 flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isCompletedAndLocked || isSendingToIt}
                        onClick={handleQueueMissingCompany}
                        className="h-9 text-xs font-semibold border-slate-300 text-slate-700 hover:bg-slate-50 shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        Add another
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isCompletedAndLocked || isSendingToIt}
                        onClick={handleSendMissingToIt}
                        className="flex-1 h-9 text-xs bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
                      >
                        {isSendingToIt ? (
                          <>
                            <Loader className="h-3.5 w-3.5 mr-1.5" />
                            Sending...
                          </>
                        ) : (
                          <>
                            <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            {missingCustomerItems.length > 0
                              ? `Send ${
                                  missingCustomerItems.length +
                                  (newMissingCompanyName.trim() ? 1 : 0)
                                } to IT`
                              : 'Send to IT'}
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {missingCustomerItems.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Queued to send to IT (will be sent together in one email):
                      </p>
                      <div className="divide-y divide-slate-100">
                        {missingCustomerItems.map((item, idx) => (
                          <div
                            key={item.id}
                            className="py-2 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2"
                          >
                            <div className="flex items-center gap-2 sm:w-5/12 min-w-0">
                              <span className="h-5 w-5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {idx + 1}
                              </span>
                              <Input
                                disabled={isCompletedAndLocked || isSendingToIt}
                                value={item.companyName}
                                onChange={(e) =>
                                  handleUpdateMissingCustomer(item.id, 'companyName', e.target.value)
                                }
                                aria-label={`Missing company ${idx + 1} name`}
                                className="h-8 text-xs font-semibold text-slate-900 bg-white border-slate-200"
                              />
                            </div>
                            <div className="sm:flex-1">
                              <Input
                                disabled={isCompletedAndLocked || isSendingToIt}
                                value={item.notes}
                                onChange={(e) =>
                                  handleUpdateMissingCustomer(item.id, 'notes', e.target.value)
                                }
                                placeholder="Add details for IT (optional)..."
                                aria-label={`Missing company ${idx + 1} notes`}
                                className="h-8 text-xs text-slate-700 bg-white border-slate-200"
                              />
                            </div>
                            {!isCompletedAndLocked && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isSendingToIt}
                                onClick={() => handleRemoveMissingCustomer(item.id)}
                                className="h-8 px-2.5 text-xs text-rose-700 hover:text-rose-800 hover:bg-rose-50 shrink-0 self-end sm:self-center"
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                Remove
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {sentToItItems.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                        <MailCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Already Sent to IT ({billingMonthLabel}):
                      </p>
                      <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 divide-y divide-emerald-100">
                        {sentToItItems.map((item) => (
                          <div
                            key={item.id}
                            className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900">
                                {item.companyName}
                              </span>
                              {item.notes && (
                                <span className="text-slate-600 ml-2">— {item.notes}</span>
                              )}
                            </div>
                            <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100 border border-emerald-200 text-[10px] font-semibold shrink-0 w-fit">
                              <Check className="h-3 w-3 mr-1" aria-hidden="true" />
                              Sent {format(new Date(item.sentAt), 'd MMM, h:mm a')}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Uninvoiced Customers List */}
            {uninvoicedCustomers.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center space-y-2.5 shadow-xs">
                <CheckCircle2 className="h-11 w-11 text-emerald-600 mx-auto" aria-hidden="true" />
                <h3 className="text-base font-bold text-emerald-950">
                  All Listed Signed Customers Have Been Invoiced!
                </h3>
                <p className="text-sm text-slate-600 max-w-lg mx-auto">
                  Every listed signed customer for <strong>{activeFranchiseeName}</strong> has a
                  submitted invoice for <strong>{billingMonthLabel}</strong>. Use the confirmation
                  panel to send your completion notification to{' '}
                  <strong>accounts@mailplus.com.au</strong>.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Search & Bulk Action Toolbar */}
                <div className="lg:sticky lg:top-4 z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div className="relative flex-1 max-w-xs">
                      <Search
                        className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <Input
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder={`Search ${uninvoicedCustomers.length} uninvoiced customers...`}
                        className="pl-9 h-9 text-xs bg-slate-50/70 focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isCompletedAndLocked && counts.unselectedMpProductsCount > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleMarkMpProductsAsNoServices}
                        className="h-8 text-xs border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-semibold tabular-nums"
                      >
                        <Package className="h-3.5 w-3.5 mr-1.5 text-indigo-600" aria-hidden="true" />
                        Mark {counts.unselectedMpProductsCount} MP Products as &ldquo;No Services&rdquo;
                      </Button>
                    )}
                    {!isCompletedAndLocked && counts.unselected > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleMarkRemainingAsNoServices}
                        className="h-8 text-xs border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 font-semibold"
                      >
                        <Sparkles className="h-3.5 w-3.5 mr-1.5 text-sky-600" aria-hidden="true" />
                        Mark {counts.unselected} Unselected as &ldquo;No Services&rdquo;
                      </Button>
                    )}
                    {!isCompletedAndLocked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleMarkAllAsNoServices}
                        className="h-8 text-xs text-slate-600 hover:text-slate-900 font-medium"
                      >
                        All No Services
                      </Button>
                    )}
                  </div>
                </div>

                {/* Uninvoiced Customer Cards */}
                <div className="space-y-3">
                  {paginatedUninvoiced.map((company, index) => {
                    const st = dispositions[company.id] || {
                      action: '',
                      notes: '',
                      cancellationReason: 'Customer no longer requires services',
                      cancellationDate: defaultEndOfMonthDate,
                    };
                    const isNoServices = st.action === 'no_services';
                    const isCancel = st.action === 'cancel';
                    const displayId =
                      company.entityId || (company as any).netsuiteId || company.id;

                    const addressFormatted = company.address
                      ? [
                          company.address.street,
                          company.address.city,
                          company.address.state,
                          company.address.zip,
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : '';

                    return (
                      <div
                        key={company.id}
                        className={`rounded-xl border p-4 transition-all shadow-2xs ${
                          isCancel
                            ? 'border-rose-300 bg-white ring-1 ring-rose-200'
                            : isNoServices
                              ? 'border-sky-300 bg-white ring-1 ring-sky-100'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 tabular-nums">
                              {(safeUninvoicedPage - 1) * uninvoicedPageSize + index + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-bold text-sm sm:text-base text-slate-900 break-words leading-snug">
                                  {company.companyName || 'Unnamed Customer'}
                                </h4>
                                <Badge
                                  variant="outline"
                                  className="font-mono text-[11px] px-2 py-0 bg-slate-50 text-slate-700 border-slate-300 shrink-0"
                                >
                                  #{displayId}
                                </Badge>
                                {(company as any).cancellationRequested && (
                                  <Badge
                                    variant="destructive"
                                    className="text-[10px] px-1.5 py-0 shrink-0"
                                  >
                                    Cancellation Previously Requested
                                  </Badge>
                                )}
                                {mpProductsByCompanyId?.[company.id] && (
                                  <Badge
                                    variant="outline"
                                    className="text-[11px] px-2 py-0 bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold shrink-0 gap-1 tabular-nums"
                                  >
                                    <Package
                                      className="h-3 w-3 text-indigo-600"
                                      aria-hidden="true"
                                    />
                                    MP Products Invoiced ($
                                    {mpProductsByCompanyId[company.id].totalAmount.toFixed(2)})
                                  </Badge>
                                )}
                              </div>

                              {addressFormatted && (
                                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                                  <MapPin
                                    className="h-3 w-3 text-slate-400 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{addressFormatted}</span>
                                </p>
                              )}
                              {mpProductsByCompanyId?.[company.id] && (
                                <p className="text-[11px] text-indigo-800 mt-1">
                                  An MP Products invoice already exists for {billingMonthLabel}. Mark
                                  &ldquo;No Services for Month&rdquo; if no courier services were
                                  provided, or click &ldquo;Invoice Now&rdquo; to add a Service
                                  invoice.
                                </p>
                              )}
                            </div>
                          </div>

                          {!isCompletedAndLocked && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleInvoiceCustomerNow(company)}
                              className="h-8 px-3 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50 font-semibold shrink-0"
                              title="Create an invoice for this customer in a new tab"
                            >
                              <FilePlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                              Invoice Now
                            </Button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-slate-100">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isCompletedAndLocked}
                            variant={isNoServices ? 'default' : 'outline'}
                            onClick={() => handleSetAction(company.id, 'no_services')}
                            aria-pressed={isNoServices}
                            className={`h-9 text-xs justify-start px-3.5 font-semibold transition-colors duration-150 ${
                              isNoServices
                                ? 'bg-[#095c7b] hover:bg-[#074861] text-white shadow-xs'
                                : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <CalendarOff className="h-3.5 w-3.5 mr-2 shrink-0" aria-hidden="true" />
                            <span className="truncate">No Services for Month</span>
                            {isNoServices && (
                              <Check className="h-3.5 w-3.5 ml-auto shrink-0" aria-hidden="true" />
                            )}
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            disabled={isCompletedAndLocked}
                            variant={isCancel ? 'destructive' : 'outline'}
                            onClick={() => handleSetAction(company.id, 'cancel')}
                            aria-pressed={isCancel}
                            className={`h-9 text-xs justify-start px-3.5 font-semibold transition-colors duration-150 ${
                              isCancel
                                ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                                : 'border-rose-200 bg-rose-50/40 text-rose-800 hover:bg-rose-100/70'
                            }`}
                          >
                            <Ban className="h-3.5 w-3.5 mr-2 shrink-0" aria-hidden="true" />
                            <span className="truncate">Need to Cancel</span>
                            {isCancel && (
                              <Check className="h-3.5 w-3.5 ml-auto shrink-0" aria-hidden="true" />
                            )}
                          </Button>
                        </div>

                        {isNoServices && (
                          <div className="mt-3 pt-3 border-t border-sky-100 bg-sky-50/40 -mx-4 -mb-4 px-4 py-3 rounded-b-xl flex flex-col sm:flex-row sm:items-center gap-2">
                            <Label className="text-xs font-semibold text-sky-900 shrink-0 sm:w-32">
                              Optional Note:
                            </Label>
                            <Input
                              disabled={isCompletedAndLocked}
                              value={st.notes}
                              onChange={(e) =>
                                handleUpdateField(company.id, 'notes', e.target.value)
                              }
                              placeholder={`Why were there no services in ${billingMonthLabel}? (Optional)`}
                              className="h-8 text-xs bg-white border-sky-200"
                            />
                          </div>
                        )}

                        {isCancel && (
                          <div className="mt-3 pt-3 border-t border-rose-200 bg-rose-50/50 -mx-4 -mb-4 px-4 py-3 rounded-b-xl space-y-2.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-800">
                              <Info
                                className="h-3.5 w-3.5 shrink-0 text-rose-700"
                                aria-hidden="true"
                              />
                              <span>
                                Automatically raises a formal Cancellation Request in{' '}
                                <strong>CS Requests</strong> for Customer Success to process.
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <Label className="text-[11px] font-semibold text-rose-950">
                                  Cancellation Reason *
                                </Label>
                                <Select
                                  disabled={isCompletedAndLocked}
                                  value={st.cancellationReason}
                                  onValueChange={(val) =>
                                    handleUpdateField(company.id, 'cancellationReason', val)
                                  }
                                >
                                  <SelectTrigger className="h-8 text-xs bg-white border-rose-300">
                                    <SelectValue placeholder="Select reason..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {CANCELLATION_REASON_PRESETS.map((reason) => (
                                      <SelectItem key={reason} value={reason} className="text-xs">
                                        {reason}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1">
                                <Label className="text-[11px] font-semibold text-rose-950">
                                  Effective Last Service Date
                                </Label>
                                <Input
                                  disabled={isCompletedAndLocked}
                                  type="date"
                                  value={st.cancellationDate}
                                  onChange={(e) =>
                                    handleUpdateField(
                                      company.id,
                                      'cancellationDate',
                                      e.target.value
                                    )
                                  }
                                  className="h-8 text-xs bg-white border-rose-300"
                                />
                              </div>

                              <div className="space-y-1">
                                <Label className="text-[11px] font-semibold text-rose-950">
                                  Additional Notes for CS Team
                                </Label>
                                <Input
                                  disabled={isCompletedAndLocked}
                                  value={st.notes}
                                  onChange={(e) =>
                                    handleUpdateField(company.id, 'notes', e.target.value)
                                  }
                                  placeholder="Any details for Customer Success..."
                                  className="h-8 text-xs bg-white border-rose-300"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredUninvoiced.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
                      <p className="text-xs text-slate-600 tabular-nums">
                        Showing{' '}
                        <span className="font-semibold text-slate-900">
                          {(safeUninvoicedPage - 1) * uninvoicedPageSize + 1}
                        </span>{' '}
                        to{' '}
                        <span className="font-semibold text-slate-900">
                          {Math.min(
                            filteredUninvoiced.length,
                            safeUninvoicedPage * uninvoicedPageSize
                          )}
                        </span>{' '}
                        of{' '}
                        <span className="font-semibold text-slate-900">
                          {filteredUninvoiced.length}
                        </span>{' '}
                        uninvoiced customers
                      </p>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500">Per page:</span>
                          <Select
                            value={String(uninvoicedPageSize)}
                            onValueChange={(val) => setUninvoicedPageSize(Number(val))}
                          >
                            <SelectTrigger
                              className="h-8 w-[72px] text-xs bg-white"
                              aria-label="Uninvoiced customers per page"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="25">25</SelectItem>
                              <SelectItem value="50">50</SelectItem>
                              <SelectItem value="100">100</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setUninvoicedCurrentPage(1)}
                            disabled={safeUninvoicedPage <= 1}
                            className="h-8 w-8 p-0 bg-white"
                            title="First Page"
                            aria-label="First Page"
                          >
                            <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setUninvoicedCurrentPage((prev) => Math.max(1, prev - 1))
                            }
                            disabled={safeUninvoicedPage <= 1}
                            className="h-8 w-8 p-0 bg-white"
                            title="Previous Page"
                            aria-label="Previous Page"
                          >
                            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                          </Button>

                          <span className="px-2 text-xs font-medium text-slate-700 tabular-nums">
                            Page {safeUninvoicedPage} of {totalUninvoicedPages}
                          </span>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setUninvoicedCurrentPage((prev) =>
                                Math.min(totalUninvoicedPages, prev + 1)
                              )
                            }
                            disabled={safeUninvoicedPage >= totalUninvoicedPages}
                            className="h-8 w-8 p-0 bg-white"
                            title="Next Page"
                            aria-label="Next Page"
                          >
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setUninvoicedCurrentPage(totalUninvoicedPages)}
                            disabled={safeUninvoicedPage >= totalUninvoicedPages}
                            className="h-8 w-8 p-0 bg-white"
                            title="Last Page"
                            aria-label="Last Page"
                          >
                            <ChevronsRight className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Sticky Summary & Confirmation Sidebar */}
          <aside className="lg:col-span-4 lg:sticky lg:top-6 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Completion Summary</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{billingMonthLabel}</p>
                </div>
                <Badge
                  variant="outline"
                  className="text-xs font-bold tabular-nums bg-sky-50 text-[#095c7b] border-sky-200"
                >
                  {reconciliationProgressPct}% Ready
                </Badge>
              </div>

              {/* Reconciliation Progress Bar */}
              {uninvoicedCustomers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-600">Uninvoiced Reconciled</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {counts.reconciledCount} / {counts.total}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        counts.unselected === 0 ? 'bg-emerald-600' : 'bg-[#095c7b]'
                      }`}
                      style={{ width: `${reconciliationProgressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Breakdown Rows */}
              <div className="space-y-2 text-xs pt-1 tabular-nums">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Signed Customers</span>
                  <span className="font-bold text-slate-900">{totalSignedCustomers}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600">Invoiced Customers</span>
                  <span className="font-bold text-emerald-700">
                    {invoicedCustomersCount} ($
                    {totalInvoicedAmount.toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    )
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 flex items-center gap-1.5">
                    <CalendarOff className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                    No Services for Month
                  </span>
                  <span className="font-bold text-slate-900">{counts.noServices}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 flex items-center gap-1.5">
                    <Ban className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                    Need to Cancel
                  </span>
                  <span className="font-bold text-rose-700">{counts.cancel}</span>
                </div>
                {counts.missingCount > 0 && (
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-600 flex items-center gap-1.5">
                      <UserPlus className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                      Missing Queued
                    </span>
                    <span className="font-bold text-amber-700">{counts.missingCount}</span>
                  </div>
                )}
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-slate-700">Unselected Remaining</span>
                  <span
                    className={`font-extrabold ${
                      counts.unselected === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {counts.unselected}
                  </span>
                </div>
              </div>

              {/* Validation / Readiness Status */}
              {isCompletedAndLocked ? (
                <div
                  role="status"
                  className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-start gap-2"
                >
                  <Lock className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Completed &amp; locked for {billingMonthLabel}.</span>
                </div>
              ) : counts.unselected > 0 ? (
                <div
                  role="status"
                  className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2"
                >
                  <AlertTriangle
                    className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Select an option for {counts.unselected} remaining uninvoiced customer
                    {counts.unselected === 1 ? '' : 's'} to enable submission.
                  </span>
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-start gap-2"
                >
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    Ready to lock &amp; notify <strong>accounts@mailplus.com.au</strong>.
                  </span>
                </div>
              )}

              {/* Actions */}
              <div className="space-y-2 pt-1">
                {!isCompletedAndLocked && (
                  <Button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!canSubmit}
                    className="w-full h-10 bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader className="mr-2 h-4 w-4 animate-spin" />
                        Locking &amp; Sending...
                      </>
                    ) : (
                      <>
                        <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                        Confirm, Lock &amp; Send
                      </>
                    )}
                  </Button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => goToStep(1)}
                    disabled={isSubmitting}
                    className="bg-white text-xs h-9"
                  >
                    <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Back to Step 1
                  </Button>
                  <Button
                    asChild
                    type="button"
                    variant="outline"
                    className="bg-white text-xs h-9"
                  >
                    <Link href={backHref}>
                      {isCompletedAndLocked ? 'Done' : 'Cancel'}
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
