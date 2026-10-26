"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { AccessDenied } from '@/components/access-denied';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, updateDoc, doc, getDoc } from 'firebase/firestore';
import { CancellationRequest, ServiceSelection, normalizeRetentionStrategy, RETENTION_STRATEGIES } from '@/lib/types';
import { 
  getCancellationTypeInfo, 
  CANCELLATION_TYPE_CONFIG, 
  CancellationType,
  getDualCancellationType,
  DualCancellationTypeInfo,
  CancellationDualType
} from '@/lib/cancellation-reasons-mapper';

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import { Loader } from '@/components/ui/loader';
import { 
  TrendingDown, 
  TrendingUp, 
  Smile, 
  ShieldAlert, 
  DollarSign, 
  HelpCircle, 
  AlertTriangle, 
  Calendar as CalendarIcon, 
  Download, 
  Search, 
  Filter, 
  RefreshCw, 
  Layers, 
  BarChart2, 
  PieChart as PieChartIcon, 
  CheckCircle2, 
  Building,
  Sparkles,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Tag,
  Award,
  CalendarDays,
  Bot,
  ExternalLink,
  Info,
  Check,
  X,
  ChevronsUpDown
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  Tooltip as RechartsTooltip, 
  Legend, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  ResponsiveContainer 
} from 'recharts';
import { format, subDays, startOfMonth, endOfMonth, startOfDay, endOfDay, isWithinInterval, parseISO, startOfWeek, endOfWeek, isValid } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { fetch3MonthAvgInvoiceMRR } from '@/lib/cancellation-invoice-helper';
import { useToast } from '@/hooks/use-toast';

export const parseAnyDate = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? null : dateVal;
  if (typeof dateVal?.toDate === 'function') {
    try {
      const dt = dateVal.toDate();
      return isNaN(dt.getTime()) ? null : dt;
    } catch {}
  }
  const s = String(dateVal).trim();
  if (!s) return null;

  // Check Australian DD/MM/YYYY or D/M/YYYY
  const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    const dt = new Date(year, month, day);
    if (!isNaN(dt.getTime())) return dt;
  }

  try {
    let dt = parseISO(s);
    if (!isValid(dt)) dt = new Date(s);
    return isValid(dt) ? dt : null;
  } catch {
    return null;
  }
};

export const safeFormatDate = (dateStr?: any, formatPattern: string = 'dd MMM yyyy', fallback: string = 'N/A'): string => {
  const dt = parseAnyDate(dateStr);
  if (!dt) return fallback;
  return format(dt, formatPattern);
};

export const isDateInRange = (dateVal: any, range?: DateRange): boolean => {
  if (!range?.from) return true;
  const dt = parseAnyDate(dateVal);
  if (!dt) return false;
  const from = startOfDay(range.from);
  const to = endOfDay(range.to || range.from);
  return isWithinInterval(dt, { start: from, end: to });
};

export const calculateMRR = (services?: ServiceSelection[]): number => {
  if (!services || !Array.isArray(services) || services.length === 0) return 0;
  let mrr = 0;
  for (const service of services) {
    if (!service || !service.rate) continue;
    const rate = Number(service.rate) || 0;
    if (service.frequency === 'Adhoc') {
      mrr += rate * 1;
    } else if (Array.isArray(service.frequency)) {
      const weeklyDays = service.frequency.length;
      if (weeklyDays > 0) {
        mrr += rate * weeklyDays * 4.33;
      }
    } else if (typeof service.frequency === 'number') {
      mrr += rate * service.frequency * 4.33;
    }
  }
  return mrr;
};

export const formatServiceRates = (services?: ServiceSelection[]): string => {
  if (!services || !Array.isArray(services) || services.length === 0) return 'No rate data';
  return services
    .map(s => {
      const rate = Number(s.rate) || 0;
      return services.length > 1 ? `${s.name}: $${rate.toFixed(2)}` : `$${rate.toFixed(2)}`;
    })
    .join(', ');
};

export const formatServiceFrequencies = (services?: ServiceSelection[]): string => {
  if (!services || !Array.isArray(services) || services.length === 0) return 'N/A';
  return services
    .map(s => {
      let freqStr = 'N/A';
      if (s.frequency === 'Adhoc') {
        freqStr = 'Adhoc';
      } else if (Array.isArray(s.frequency)) {
        freqStr = `${s.frequency.length} days (${s.frequency.join(', ')})`;
      } else if (typeof s.frequency === 'number') {
        freqStr = `${s.frequency} days/wk`;
      } else if (typeof s.frequency === 'string') {
        freqStr = s.frequency;
      }
      return services.length > 1 ? `${s.name}: ${freqStr}` : freqStr;
    })
    .join(', ');
};

export const getLostMRR = (r: CancellationRequest): number => {
  if (r.avg3MonthInvoiceMRR !== undefined && r.avg3MonthInvoiceMRR !== null && r.avg3MonthInvoiceMRR > 0) {
    return r.avg3MonthInvoiceMRR;
  }
  if (r.originalMRR !== undefined && r.originalMRR !== null && r.originalMRR > 0) {
    return r.originalMRR;
  }
  if (r.isSignedCustomer) {
    return r.avg3MonthInvoiceMRR ?? 0;
  }
  return calculateMRR(r.originalServices);
};

export const getSavedMRR = (r: CancellationRequest): number => {
  if (r.savedMRR !== undefined && r.savedMRR !== null && r.savedMRR > 0) {
    return r.savedMRR;
  }
  if (r.newInvoiceMRR !== undefined && r.newInvoiceMRR !== null && r.newInvoiceMRR > 0) {
    return r.newInvoiceMRR;
  }
  return calculateMRR(r.updatedServices && r.updatedServices.length > 0 ? r.updatedServices : r.originalServices);
};

export default function CancellationReportingClient() {
  const { userProfile } = useAuth();
  const { canView } = usePermissions();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<CancellationRequest[]>([]);
  const [showCharts, setShowCharts] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [cancellationTypeFilter, setCancellationTypeFilter] = useState<string>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [whyFilter, setWhyFilter] = useState<string>('all');
  const [reasonFilter, setReasonFilter] = useState<string>('all');
  const [strategyFilter, setStrategyFilter] = useState<string>('all');
  const [selectedFranchisees, setSelectedFranchisees] = useState<string[]>([]);
  const [franchiseeSearch, setFranchiseeSearch] = useState<string>('');
  const [commissionOnlyFilter, setCommissionOnlyFilter] = useState<boolean>(false);

  // Date filters
  const [dateBasis, setDateBasis] = useState<'requested' | 'processed' | 'effective' | 'any'>('requested');
  const [quickDateRange, setQuickDateRange] = useState<string>('thisMonth');
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date())
  });
  const [requestedDateRange, setRequestedDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date())
  });
  const [processedDateRange, setProcessedDateRange] = useState<DateRange | undefined>(undefined);
  const [effectiveDateRange, setEffectiveDateRange] = useState<DateRange | undefined>(undefined);

  // AI Summary States
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryText, setAiSummaryText] = useState<string | null>(null);

  // Access check
  const activeRoleLower = userProfile?.activeRole?.toLowerCase() || '';
  const isAuthorized = 
    canView('cancellationReporting') ||
    userProfile?.activeRole === 'admin' ||
    activeRoleLower === 'admin' ||
    activeRoleLower === 'superadmin' ||
    ['customer success', 'customer service', 'marketing manager'].includes(activeRoleLower);

  useEffect(() => {
    if (isAuthorized) {
      fetchRequests();
    }
  }, [isAuthorized]);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      // 1. Fetch from 'cancellations' collection
      const cancelSnap = await getDocs(collection(firestore, 'cancellations'));
      const cancelList: CancellationRequest[] = cancelSnap.docs.map(d => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          franchisee: data.franchisee || data.franchiseeName || 'Unassigned'
        } as CancellationRequest;
      });

      // 2. Fetch from 'cs_requests' collection
      const csSnap = await getDocs(collection(firestore, 'cs_requests'));
      const csList: CancellationRequest[] = csSnap.docs
        .map(d => {
          const data = d.data();
          if (data.requestType !== 'cancellation' && !data.cancellationReason && !data.cancellationTheme) {
            return null;
          }
          return {
            id: d.id,
            leadId: data.leadId || d.id,
            companyName: data.companyName || 'Unknown Company',
            contactName: data.contactName || '',
            contactEmail: data.contactEmail || '',
            contactPhone: data.contactPhone || '',
            requestedDate: data.requestedDate || data.createdAt || new Date().toISOString(),
            cancellationDate: data.cancellationDate || '',
            trueServiceCancellationDate: data.trueServiceCancellationDate || data.cancellationDate || '',
            cancellationReason: data.cancellationReason || 'Other',
            cancellationTheme: data.cancellationTheme || '',
            cancellationCategory: data.cancellationCategory || data.cancellationWhy || '',
            cancellationWhy: data.cancellationWhy || '',
            status: data.status || 'Pending',
            saveStrategy: data.saveStrategy,
            originalServices: data.originalServices || [],
            updatedServices: data.updatedServices || [],
            notes: data.notes || data.cancellationNotes || '',
            processedBy: data.processedBy || '',
            processedAt: data.processedAt || '',
            savedDate: data.savedDate || '',
            effectiveDate: data.effectiveDate || '',
            originalMRR: data.originalMRR,
            savedMRR: data.savedMRR,
            isSignedCustomer: data.isSignedCustomer,
            avg3MonthInvoiceMRR: data.avg3MonthInvoiceMRR,
            newInvoiceMRR: data.newInvoiceMRR,
            serviceRateChanged: data.serviceRateChanged,
            serviceFrequencyChanged: data.serviceFrequencyChanged,
            serviceDeleted: data.serviceDeleted,
            cancelledByFranchisee: data.cancelledByFranchisee || data.isFranchiseeCancelled,
            isFranchiseeCancelled: data.cancelledByFranchisee || data.isFranchiseeCancelled,
            isReductionTurnedCancellation: data.isReductionTurnedCancellation,
            reductionTurnedCancellationNotes: data.reductionTurnedCancellationNotes,
            franchisee: data.franchisee || data.franchiseeName || 'Unassigned'
          } as CancellationRequest;
        })
        .filter(Boolean) as CancellationRequest[];

      // Combine & Deduplicate intelligently
      // Priority scoring: Keep the most complete, authoritative record
      // (CS requests with user notes, human-processed records over automated 'API' syncs)
      const allItems = [...csList, ...cancelList];
      allItems.sort((a, b) => {
        const aQuality =
          (a.notes && a.notes.length > 5 ? 10 : 0) +
          (a.processedBy && a.processedBy !== 'API' ? 6 : 0) +
          ((a as any).attachments && (a as any).attachments.length > 0 ? 5 : 0) +
          ((a as any)._sourceCollection === 'cs_requests' ? 4 : 0) +
          (a.status === 'Cancelled' || a.status === 'Saved' ? 2 : 0);
        const bQuality =
          (b.notes && b.notes.length > 5 ? 10 : 0) +
          (b.processedBy && b.processedBy !== 'API' ? 6 : 0) +
          ((b as any).attachments && (b as any).attachments.length > 0 ? 5 : 0) +
          ((b as any)._sourceCollection === 'cs_requests' ? 4 : 0) +
          (b.status === 'Cancelled' || b.status === 'Saved' ? 2 : 0);
        return bQuality - aQuality;
      });

      const normalizeStr = (s?: string) => s ? s.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
      const retainedByLead = new Map<string, (CancellationRequest & { mirroredIds?: string[] })[]>();
      const dedupedList: (CancellationRequest & { mirroredIds?: string[] })[] = [];

      for (const item of allItems) {
        const leadKey = item.leadId ? `lead_${item.leadId}` : `comp_${normalizeStr(item.companyName)}`;
        const rawDate = item.requestedDate || item.processedAt || item.cancellationDate || (item as any).createdAt || 0;
        const itemTime = new Date(rawDate).getTime();

        const existingEvents = retainedByLead.get(leadKey) || [];
        // Check if there is an existing event for this same customer within 45 days
        const duplicateOf = existingEvents.find(existing => {
          const exRawDate = existing.requestedDate || existing.processedAt || existing.cancellationDate || (existing as any).createdAt || 0;
          const exTime = new Date(exRawDate).getTime();
          const diffDays = Math.abs(itemTime - exTime) / (1000 * 60 * 60 * 24);
          return diffDays <= 45;
        });

        if (!duplicateOf) {
          const newEntry: CancellationRequest & { mirroredIds?: string[] } = {
            ...item,
            mirroredIds: [item.id]
          };
          existingEvents.push(newEntry);
          retainedByLead.set(leadKey, existingEvents);
          dedupedList.push(newEntry);
        } else {
          // Merge missing complementary fields into the chosen primary record
          if (!duplicateOf.mirroredIds) duplicateOf.mirroredIds = [duplicateOf.id];
          if (!duplicateOf.mirroredIds.includes(item.id)) {
            duplicateOf.mirroredIds.push(item.id);
          }
          if (!duplicateOf.notes && item.notes) duplicateOf.notes = item.notes;
          if ((!duplicateOf.franchisee || duplicateOf.franchisee === 'Unassigned') && item.franchisee && item.franchisee !== 'Unassigned') {
            duplicateOf.franchisee = item.franchisee;
          }
          if (!duplicateOf.cancellationCategory && (item.cancellationCategory || item.cancellationWhy)) {
            duplicateOf.cancellationCategory = item.cancellationCategory || item.cancellationWhy;
          }
          if (!duplicateOf.cancellationWhy && item.cancellationWhy) {
            duplicateOf.cancellationWhy = item.cancellationWhy;
          }
          if (!duplicateOf.effectiveDate && item.effectiveDate) duplicateOf.effectiveDate = item.effectiveDate;
          if (!duplicateOf.savedDate && item.savedDate) duplicateOf.savedDate = item.savedDate;
          if (!duplicateOf.savedMRR && item.savedMRR) duplicateOf.savedMRR = item.savedMRR;
          if (!duplicateOf.originalMRR && item.originalMRR) duplicateOf.originalMRR = item.originalMRR;
          if (!duplicateOf.avg3MonthInvoiceMRR && item.avg3MonthInvoiceMRR) duplicateOf.avg3MonthInvoiceMRR = item.avg3MonthInvoiceMRR;
          if (!duplicateOf.newInvoiceMRR && item.newInvoiceMRR) duplicateOf.newInvoiceMRR = item.newInvoiceMRR;
          if (!duplicateOf.saveStrategy && item.saveStrategy) duplicateOf.saveStrategy = item.saveStrategy;
        }
      }

      dedupedList.sort((a, b) => {
        const dateA = new Date(a.processedAt || a.requestedDate || (a as any).createdAt || 0).getTime();
        const dateB = new Date(b.processedAt || b.requestedDate || (b as any).createdAt || 0).getTime();
        return dateB - dateA;
      });

      setRequests(dedupedList);
      enrichMissingFranchisees(dedupedList);
    } catch (e) {
      console.error("Error fetching cancellation requests for reporting:", e);
      toast({
        title: "Error Loading Records",
        description: "Failed to load cancellation records.",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Quick fallback check for any remaining 'Unassigned' franchisees
  const enrichMissingFranchisees = async (list: CancellationRequest[]) => {
    const unassignedItems = list.filter(r => !r.franchisee || r.franchisee === 'Unassigned');
    if (unassignedItems.length === 0) return;

    const updatesMap = new Map<string, string>();
    for (const req of unassignedItems) {
      try {
        if (!req.leadId) continue;
        const compSnap = await getDoc(doc(firestore, 'companies', req.leadId));
        if (compSnap.exists() && compSnap.data()?.franchisee) {
          updatesMap.set(req.id, compSnap.data()?.franchisee);
        } else {
          const leadSnap = await getDoc(doc(firestore, 'leads', req.leadId));
          if (leadSnap.exists() && leadSnap.data()?.franchisee) {
            updatesMap.set(req.id, leadSnap.data()?.franchisee);
          }
        }
      } catch (err) {
        console.error('Error fetching fallback franchisee for:', req.id, err);
      }
    }

    if (updatesMap.size > 0) {
      setRequests(prev => prev.map(r => {
        const fran = updatesMap.get(r.id);
        return fran ? { ...r, franchisee: fran } : r;
      }));
    }
  };

  const handleQuickDateChange = (val: string) => {
    setQuickDateRange(val);
    const now = new Date();
    let newRange: DateRange | undefined = undefined;

    if (val === '7days') {
      newRange = { from: subDays(now, 7), to: now };
    } else if (val === '30days') {
      newRange = { from: subDays(now, 30), to: now };
    } else if (val === '90days') {
      newRange = { from: subDays(now, 90), to: now };
    } else if (val === 'thisMonth') {
      newRange = { from: startOfMonth(now), to: endOfMonth(now) };
    } else if (val === 'lastMonth') {
      const prevMonth = subDays(startOfMonth(now), 1);
      newRange = { from: startOfMonth(prevMonth), to: endOfMonth(prevMonth) };
    } else if (val === 'allTime') {
      newRange = undefined;
    }

    setDateRange(newRange);
    if (!newRange) {
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
      return;
    }

    if (dateBasis === 'requested') {
      setRequestedDateRange(newRange);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (dateBasis === 'processed') {
      setProcessedDateRange(newRange);
      setRequestedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (dateBasis === 'effective') {
      setEffectiveDateRange(newRange);
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
    } else if (dateBasis === 'any') {
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    }
  };

  const handleDateBasisChange = (basis: 'requested' | 'processed' | 'effective' | 'any') => {
    setDateBasis(basis);
    if (basis === 'requested') {
      setRequestedDateRange(dateRange);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (basis === 'processed') {
      setProcessedDateRange(dateRange);
      setRequestedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (basis === 'effective') {
      setEffectiveDateRange(dateRange);
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
    } else if (basis === 'any') {
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    }
  };

  const handlePrimaryDateRangeSelect = (range: DateRange | undefined) => {
    setDateRange(range);
    setQuickDateRange('custom');
    if (dateBasis === 'requested') {
      setRequestedDateRange(range);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (dateBasis === 'processed') {
      setProcessedDateRange(range);
      setRequestedDateRange(undefined);
      setEffectiveDateRange(undefined);
    } else if (dateBasis === 'effective') {
      setEffectiveDateRange(range);
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
    } else if (dateBasis === 'any') {
      setRequestedDateRange(undefined);
      setProcessedDateRange(undefined);
      setEffectiveDateRange(undefined);
    }
  };

  // Toggle Cancelled by Franchisee (EOM Yellow Tag) inline
  const handleToggleFranchiseeCancelled = async (reqId: string, currentVal: boolean) => {
    const newVal = !currentVal;
    const req = requests.find(r => r.id === reqId);
    const targetIds = (req as any)?.mirroredIds?.length ? (req as any).mirroredIds : [reqId];

    // Optimistic update
    setRequests(prev => prev.map(r => r.id === reqId ? {
      ...r,
      cancelledByFranchisee: newVal,
      isFranchiseeCancelled: newVal,
      cancellationType: newVal ? 'YELLOW' : undefined
    } : r));

    try {
      for (const id of targetIds) {
        await updateDoc(doc(firestore, 'cancellations', id), {
          cancelledByFranchisee: newVal,
          isFranchiseeCancelled: newVal
        }).catch(() => {});
        await updateDoc(doc(firestore, 'cs_requests', id), {
          cancelledByFranchisee: newVal,
          isFranchiseeCancelled: newVal
        }).catch(() => {});
      }
      toast({
        title: newVal ? "Tagged as Franchisee EOM" : "Removed Franchisee EOM Tag",
        description: `Cancellation request updated successfully.`
      });
    } catch (e) {
      console.error("Failed to update Franchisee Cancelled tag:", e);
      fetchRequests();
    }
  };

  // Toggle Reduction Turned Cancellation (Commission Save Tag) inline
  const handleToggleReductionSave = async (reqId: string, currentVal: boolean) => {
    const newVal = !currentVal;
    const req = requests.find(r => r.id === reqId);
    const targetIds = (req as any)?.mirroredIds?.length ? (req as any).mirroredIds : [reqId];

    // Optimistic update
    setRequests(prev => prev.map(r => r.id === reqId ? {
      ...r,
      isReductionTurnedCancellation: newVal
    } : r));

    try {
      for (const id of targetIds) {
        await updateDoc(doc(firestore, 'cancellations', id), {
          isReductionTurnedCancellation: newVal
        }).catch(() => {});
        await updateDoc(doc(firestore, 'cs_requests', id), {
          isReductionTurnedCancellation: newVal
        }).catch(() => {});
      }
      toast({
        title: newVal ? "Tagged for Commission Save" : "Removed Commission Save Tag",
        description: `Reduction-turned-cancellation save tag updated.`
      });
    } catch (e) {
      console.error("Failed to update Commission Save tag:", e);
      fetchRequests();
    }
  };

  // Dynamic filter options
  const availableOptions = useMemo(() => {
    const themes = new Set<string>();
    const whys = new Set<string>();
    const reasons = new Set<string>();
    const strategies = new Set<string>();
    const franchisees = new Set<string>();

    requests.forEach(r => {
      if (r.cancellationTheme) themes.add(r.cancellationTheme.trim());
      const why = r.cancellationCategory || r.cancellationWhy;
      if (why && typeof why === 'string') whys.add(why.trim());
      if (r.cancellationReason && typeof r.cancellationReason === 'string') reasons.add(r.cancellationReason.trim());
      const strat = normalizeRetentionStrategy(r.saveStrategy);
      if (strat && strat !== 'Unspecified') strategies.add(strat);
      if (r.franchisee && r.franchisee.trim()) {
        franchisees.add(r.franchisee.trim());
      } else {
        franchisees.add('Unassigned');
      }
    });

    RETENTION_STRATEGIES.forEach(s => strategies.add(s));

    return {
      themes: Array.from(themes).filter(Boolean).sort(),
      whys: Array.from(whys).filter(Boolean).sort(),
      reasons: Array.from(reasons).filter(Boolean).sort(),
      strategies: Array.from(strategies).filter(Boolean).sort(),
      franchisees: Array.from(franchisees).filter(Boolean).sort()
    };
  }, [requests]);

  // Franchisee record count mapping
  const franchiseeCounts = useMemo(() => {
    const map = new Map<string, number>();
    requests.forEach(r => {
      const f = r.franchisee?.trim() || 'Unassigned';
      map.set(f, (map.get(f) || 0) + 1);
    });
    return map;
  }, [requests]);

  const filteredFranchiseesList = useMemo(() => {
    if (!franchiseeSearch.trim()) return availableOptions.franchisees;
    const q = franchiseeSearch.toLowerCase();
    return availableOptions.franchisees.filter(f => f.toLowerCase().includes(q));
  }, [availableOptions.franchisees, franchiseeSearch]);

  const handleSelectAllFilteredFranchisees = () => {
    if (!franchiseeSearch.trim()) {
      setSelectedFranchisees(availableOptions.franchisees);
    } else {
      setSelectedFranchisees(prev => Array.from(new Set([...prev, ...filteredFranchiseesList])));
    }
  };

  const handleClearFilteredFranchisees = () => {
    if (!franchiseeSearch.trim()) {
      setSelectedFranchisees([]);
    } else {
      setSelectedFranchisees(prev => prev.filter(f => !filteredFranchiseesList.includes(f)));
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setCancellationTypeFilter('all');
    setThemeFilter('all');
    setWhyFilter('all');
    setReasonFilter('all');
    setStrategyFilter('all');
    setSelectedFranchisees([]);
    setFranchiseeSearch('');
    setCommissionOnlyFilter(false);
    setDateBasis('requested');
    setQuickDateRange('thisMonth');
    const now = new Date();
    const currMonthRange: DateRange = {
      from: startOfMonth(now),
      to: endOfMonth(now)
    };
    setDateRange(currMonthRange);
    setRequestedDateRange(currMonthRange);
    setProcessedDateRange(undefined);
    setEffectiveDateRange(undefined);
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
    statusFilter !== 'all' ||
    cancellationTypeFilter !== 'all' ||
    themeFilter !== 'all' ||
    whyFilter !== 'all' ||
    reasonFilter !== 'all' ||
    strategyFilter !== 'all' ||
    selectedFranchisees.length > 0 ||
    commissionOnlyFilter ||
    requestedDateRange?.from ||
    processedDateRange?.from ||
    effectiveDateRange?.from
  );

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return requests.filter(req => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = req.companyName?.toLowerCase().includes(q);
        const matchContact = req.contactName?.toLowerCase().includes(q);
        const matchReason = req.cancellationReason?.toLowerCase().includes(q);
        const matchTheme = req.cancellationTheme?.toLowerCase().includes(q);
        const matchWhy = (req.cancellationCategory || req.cancellationWhy)?.toLowerCase().includes(q);
        const matchNotes = req.notes?.toLowerCase().includes(q);
        const matchBy = req.processedBy?.toLowerCase().includes(q);
        const matchFran = req.franchisee?.toLowerCase().includes(q);
        if (!matchName && !matchContact && !matchReason && !matchTheme && !matchWhy && !matchNotes && !matchBy && !matchFran) {
          return false;
        }
      }

      // Status
      if (statusFilter !== 'all' && req.status !== statusFilter) {
        return false;
      }

      // Cancellation Types Filter (Customer Cancellation vs Franchisee vs Change of Entity / Relocation / Datawash + sub-types)
      if (cancellationTypeFilter !== 'all') {
        const dual = getDualCancellationType(req);
        if ((cancellationTypeFilter === 'CUSTOMER_CANCELLATION' || cancellationTypeFilter === 'TRUE_CANCELLATION') && dual.type !== 'CUSTOMER_CANCELLATION' && dual.type !== 'TRUE_CANCELLATION') {
          return false;
        }
        if (cancellationTypeFilter === 'FRANCHISEE' && dual.type !== 'FRANCHISEE') {
          return false;
        }
        if (cancellationTypeFilter === 'NON_TRUE_CANCELLATION' && dual.type !== 'NON_TRUE_CANCELLATION') {
          return false;
        }
        if (cancellationTypeFilter === 'SUB_ENTITY' && dual.subCategory !== 'Change of Entity') {
          return false;
        }
        if (cancellationTypeFilter === 'SUB_RELOCATION' && dual.subCategory !== 'Relocation') {
          return false;
        }
        if (cancellationTypeFilter === 'SUB_DATAWASH' && dual.subCategory !== 'Datawash') {
          return false;
        }
      }

      // Franchisee Multi-select Filter
      if (selectedFranchisees.length > 0) {
        const reqFran = req.franchisee || 'Unassigned';
        if (!selectedFranchisees.includes(reqFran)) {
          return false;
        }
      }

      // Theme
      if (themeFilter !== 'all' && req.cancellationTheme !== themeFilter) {
        return false;
      }

      // Category / Why
      if (whyFilter !== 'all') {
        const reqWhy = req.cancellationCategory || req.cancellationWhy;
        if (reqWhy !== whyFilter) return false;
      }

      // Reason
      if (reasonFilter !== 'all' && req.cancellationReason !== reasonFilter) {
        return false;
      }

      // Retention Strategy
      if (strategyFilter !== 'all' && normalizeRetentionStrategy(req.saveStrategy) !== strategyFilter) {
        return false;
      }

      // Commission Saved Reductions Only
      if (commissionOnlyFilter && !req.isReductionTurnedCancellation) {
        return false;
      }

      // Date Requested Filter
      if (requestedDateRange?.from) {
        const reqDateVal = req.requestedDate || (req as any).createdAt;
        if (!isDateInRange(reqDateVal, requestedDateRange)) {
          return false;
        }
      }

      // Date Processed Filter
      if (processedDateRange?.from) {
        const procDateVal = req.processedAt || req.serviceCancelledOnDate || req.savedDate;
        if (!isDateInRange(procDateVal, processedDateRange)) {
          return false;
        }
      }

      // Effective Date Filter
      if (effectiveDateRange?.from) {
        const effDateVal = req.effectiveDate || req.trueServiceCancellationDate || req.cancellationDate;
        if (!isDateInRange(effDateVal, effectiveDateRange)) {
          return false;
        }
      }

      // General / Fallback Date filter (when dateBasis === 'any' and dateRange is set)
      if (dateBasis === 'any' && dateRange?.from) {
        const targetDateStr = (req.status === 'Saved' 
          ? (req.savedDate || req.processedAt || req.effectiveDate || req.requestedDate) 
          : (req.processedAt || req.requestedDate || req.cancellationDate || req.trueServiceCancellationDate || (req as any).createdAt));
        if (!isDateInRange(targetDateStr, dateRange)) {
          return false;
        }
      }

      return true;
    });
  }, [
    requests,
    searchQuery,
    statusFilter,
    cancellationTypeFilter,
    selectedFranchisees,
    themeFilter,
    whyFilter,
    reasonFilter,
    strategyFilter,
    commissionOnlyFilter,
    requestedDateRange,
    processedDateRange,
    effectiveDateRange,
    dateBasis,
    dateRange
  ]);

  // Comprehensive Metrics, Charts, & Tallies
  const metrics = useMemo(() => {
    const totalRequests = filteredRequests.length;
    const pendingRequests = filteredRequests.filter(r => r.status === 'Pending');
    const savedRequests = filteredRequests.filter(r => r.status === 'Saved');
    const cancelledRequests = filteredRequests.filter(r => r.status === 'Cancelled');

    // 1. Dual Classification Tallies (2 Types as defined by user)
    // Customer Cancellation are cancellations initiated by the customer (not Franchisee or Change of Entity, Relocation, Datawash).
    let dualCustomerCount = 0;
    let dualCustomerMRRLost = 0;
    let dualFranchiseeCount = 0;
    let dualFranchiseeMRRLost = 0;
    let dualNonTrueCount = 0;
    let dualNonTrueMRRLost = 0;
    let subEntityCount = 0;
    let subRelocationCount = 0;
    let subDatawashCount = 0;

    filteredRequests.forEach(r => {
      const dual = getDualCancellationType(r);
      const mrr = getLostMRR(r);
      if (dual.type === 'CUSTOMER_CANCELLATION' || dual.type === 'TRUE_CANCELLATION') {
        dualCustomerCount++;
        if (r.status === 'Cancelled') dualCustomerMRRLost += mrr;
      } else if (dual.type === 'FRANCHISEE') {
        dualFranchiseeCount++;
        if (r.status === 'Cancelled') dualFranchiseeMRRLost += mrr;
      } else {
        dualNonTrueCount++;
        if (r.status === 'Cancelled') dualNonTrueMRRLost += mrr;
        if (dual.subCategory === 'Change of Entity') subEntityCount++;
        else if (dual.subCategory === 'Relocation') subRelocationCount++;
        else subDatawashCount++;
      }
    });

    const dualTypePieData = [
      { 
        name: 'Customer Cancellation', 
        value: dualCustomerCount, 
        mrr: Math.round(dualCustomerMRRLost), 
        color: '#ef4444' 
      },
      { 
        name: 'Franchisee', 
        value: dualFranchiseeCount, 
        mrr: Math.round(dualFranchiseeMRRLost), 
        color: '#eab308' 
      },
      { 
        name: 'Change of Entity / Relocation / Datawash', 
        value: dualNonTrueCount, 
        mrr: Math.round(dualNonTrueMRRLost), 
        color: '#64748b' 
      }
    ].filter(d => d.value > 0);

    const totalProcessed = savedRequests.length + cancelledRequests.length;
    const saveRate = totalProcessed > 0 ? Math.round((savedRequests.length / totalProcessed) * 100) : 0;

    // Money Calculations
    let totalMRRSaved = 0;
    let totalMRRLost = 0;
    let reductionSavesCount = 0;
    let reductionMRRSaved = 0;

    savedRequests.forEach(r => {
      const savedAmount = getSavedMRR(r);
      totalMRRSaved += savedAmount;
      if (r.isReductionTurnedCancellation) {
        reductionSavesCount++;
        reductionMRRSaved += savedAmount;
      }
    });

    cancelledRequests.forEach(r => {
      totalMRRLost += getLostMRR(r);
    });

    // 2. Cancellation Theme Graphical Data
    const themeMap: Record<string, { count: number; lostMRR: number }> = {};
    filteredRequests.forEach(r => {
      if (r.status === 'Cancelled' || r.status === 'Pending') {
        const t = r.cancellationTheme?.trim() || 'Unspecified';
        if (!themeMap[t]) themeMap[t] = { count: 0, lostMRR: 0 };
        themeMap[t].count += 1;
        themeMap[t].lostMRR += getLostMRR(r);
      }
    });

    const themeColors = ['#095c7b', '#0284c7', '#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#64748b', '#059669', '#d97706'];
    const themeChartData = Object.entries(themeMap)
      .map(([theme, data], idx) => ({
        theme: theme.length > 25 ? `${theme.substring(0, 22)}...` : theme,
        fullTheme: theme,
        count: data.count,
        lostMRR: Math.round(data.lostMRR),
        color: themeColors[idx % themeColors.length]
      }))
      .sort((a, b) => b.count - a.count);

    // 3. Cancellation Category / Why Graphical Data
    const categoryMap: Record<string, { count: number; lostMRR: number }> = {};
    filteredRequests.forEach(r => {
      if (r.status === 'Cancelled' || r.status === 'Pending') {
        const c = (r.cancellationCategory || r.cancellationWhy)?.trim() || 'Unspecified';
        if (!categoryMap[c]) categoryMap[c] = { count: 0, lostMRR: 0 };
        categoryMap[c].count += 1;
        categoryMap[c].lostMRR += getLostMRR(r);
      }
    });

    const categoryChartData = Object.entries(categoryMap)
      .map(([category, data], idx) => ({
        category: category.length > 26 ? `${category.substring(0, 23)}...` : category,
        fullCategory: category,
        count: data.count,
        lostMRR: Math.round(data.lostMRR),
        color: themeColors[idx % themeColors.length]
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // 4. Saves & Retention Kinds Graphical Data
    const saveStrategyMap: Record<string, { count: number; savedMRR: number }> = {};
    savedRequests.forEach(r => {
      const strat = normalizeRetentionStrategy(r.saveStrategy) || 'Keep Existing Services & Pricing';
      if (!saveStrategyMap[strat]) saveStrategyMap[strat] = { count: 0, savedMRR: 0 };
      saveStrategyMap[strat].count += 1;
      saveStrategyMap[strat].savedMRR += getSavedMRR(r);
    });

    const saveColors = ['#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6'];
    const saveStrategyChartData = Object.entries(saveStrategyMap)
      .map(([strategy, data], idx) => ({
        strategy: strategy.length > 28 ? `${strategy.substring(0, 25)}...` : strategy,
        fullStrategy: strategy,
        count: data.count,
        savedMRR: Math.round(data.savedMRR),
        color: saveColors[idx % saveColors.length]
      }))
      .sort((a, b) => b.count - a.count);

    // Franchisee Tally Aggregation
    const franchiseeMap: Record<string, {
      total: number;
      savedCount: number;
      cancelledCount: number;
      trueCount: number;
      nonTrueCount: number;
      mrrSaved: number;
      mrrLost: number;
    }> = {};

    filteredRequests.forEach(r => {
      const fran = r.franchisee || 'Unassigned';
      if (!franchiseeMap[fran]) {
        franchiseeMap[fran] = {
          total: 0,
          savedCount: 0,
          cancelledCount: 0,
          trueCount: 0,
          nonTrueCount: 0,
          mrrSaved: 0,
          mrrLost: 0
        };
      }

      franchiseeMap[fran].total += 1;
      const dual = getDualCancellationType(r);
      if (dual.type === 'CUSTOMER_CANCELLATION' || dual.type === 'TRUE_CANCELLATION') franchiseeMap[fran].trueCount += 1;
      else franchiseeMap[fran].nonTrueCount += 1;

      if (r.status === 'Saved') {
        franchiseeMap[fran].savedCount += 1;
        franchiseeMap[fran].mrrSaved += getSavedMRR(r);
      } else if (r.status === 'Cancelled') {
        franchiseeMap[fran].cancelledCount += 1;
        franchiseeMap[fran].mrrLost += getLostMRR(r);
      }
    });

    const franchiseeData = Object.entries(franchiseeMap)
      .map(([name, data]) => ({
        name,
        ...data,
        mrrSaved: Math.round(data.mrrSaved),
        mrrLost: Math.round(data.mrrLost)
      }))
      .sort((a, b) => b.total - a.total);

    // Weekly Split Aggregation across filtered period
    const weekMap: Record<string, {
      weekLabel: string;
      total: number;
      savedCount: number;
      cancelledCount: number;
      trueCount: number;
      nonTrueCount: number;
      mrrSaved: number;
      mrrLost: number;
    }> = {};

    filteredRequests.forEach(r => {
      const dStr = r.processedAt || r.requestedDate || r.cancellationDate;
      let weekKey = 'Unknown';
      let weekLabel = 'Unknown';
      if (dStr) {
        try {
          let dt = parseISO(dStr);
          if (isNaN(dt.getTime())) {
            dt = new Date(dStr);
          }
          if (!isNaN(dt.getTime())) {
            const wStart = startOfWeek(dt, { weekStartsOn: 1 });
            const wEnd = endOfWeek(dt, { weekStartsOn: 1 });
            weekKey = format(wStart, 'yyyy-MM-dd');
            weekLabel = `${format(wStart, 'MMM dd')} - ${format(wEnd, 'MMM dd, yyyy')}`;
          }
        } catch {}
      }

      if (!weekMap[weekKey]) {
        weekMap[weekKey] = {
          weekLabel,
          total: 0,
          savedCount: 0,
          cancelledCount: 0,
          trueCount: 0,
          nonTrueCount: 0,
          mrrSaved: 0,
          mrrLost: 0
        };
      }

      weekMap[weekKey].total += 1;
      const dual = getDualCancellationType(r);
      if (dual.type === 'CUSTOMER_CANCELLATION' || dual.type === 'TRUE_CANCELLATION') weekMap[weekKey].trueCount += 1;
      else weekMap[weekKey].nonTrueCount += 1;

      if (r.status === 'Saved') {
        weekMap[weekKey].savedCount += 1;
        weekMap[weekKey].mrrSaved += getSavedMRR(r);
      } else if (r.status === 'Cancelled') {
        weekMap[weekKey].cancelledCount += 1;
        weekMap[weekKey].mrrLost += getLostMRR(r);
      }
    });

    const weeklySplitData = Object.entries(weekMap)
      .map(([key, data]) => ({
        weekKey: key,
        ...data,
        saveRate: (data.savedCount + data.cancelledCount) > 0 
          ? Math.round((data.savedCount / (data.savedCount + data.cancelledCount)) * 100)
          : 0,
        mrrSaved: Math.round(data.mrrSaved),
        mrrLost: Math.round(data.mrrLost)
      }))
      .sort((a, b) => a.weekKey.localeCompare(b.weekKey));

    return {
      totalRequests,
      pendingCount: pendingRequests.length,
      savedCount: savedRequests.length,
      cancelledCount: cancelledRequests.length,
      dualCustomerCount,
      dualFranchiseeCount,
      dualTrueCount: dualCustomerCount,
      dualNonTrueCount,
      subEntityCount,
      subRelocationCount,
      subDatawashCount,
      dualCustomerMRRLost: Math.round(dualCustomerMRRLost),
      dualFranchiseeMRRLost: Math.round(dualFranchiseeMRRLost),
      dualTrueMRRLost: Math.round(dualCustomerMRRLost),
      dualNonTrueMRRLost: Math.round(dualNonTrueMRRLost),
      saveRate,
      totalMRRSaved: Math.round(totalMRRSaved),
      totalMRRLost: Math.round(totalMRRLost),
      reductionSavesCount,
      reductionMRRSaved: Math.round(reductionMRRSaved),
      dualTypePieData,
      themeChartData,
      categoryChartData,
      saveStrategyChartData,
      franchiseeData,
      weeklySplitData,
      savedRequests,
      cancelledRequests
    };
  }, [filteredRequests]);

  // Handle Generating AI Summary
  const handleGenerateAISummary = async () => {
    setAiSummaryLoading(true);
    try {
      const res = await fetch('/api/cancellations/ai-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: filteredRequests,
          periodName: quickDateRange === 'thisMonth' ? 'this month' : quickDateRange === '7days' ? 'the past 7 days' : 'the filtered period'
        })
      });

      const data = await res.json();
      if (data.success) {
        setAiSummaryText(data.summary);
        toast({
          title: "AI Weekly Executive Summary Ready",
          description: "Genkit AI successfully analyzed current cancellation records."
        });
      } else {
        throw new Error(data.error || "AI generation failed");
      }
    } catch (e: any) {
      console.error("AI Summary error:", e);
      toast({
        title: "AI Summary Generation Failed",
        description: e?.message || "Could not generate AI summary.",
        variant: "destructive"
      });
    } finally {
      setAiSummaryLoading(false);
    }
  };

  // CSV Export with complete requested fields
  const exportToCSV = () => {
    if (filteredRequests.length === 0) return;

    const headers = [
      'Franchisee',
      'Company Name',
      'Contact Name',
      'Contact Email',
      'Contact Phone',
      'Status',
      'Cancellation Type (2 Types)',
      'Sub-Classification',
      'Date Request Created',
      'Date Processed',
      'Effective Date',
      'Cancellation Theme',
      'Cancellation Category / Why',
      'Cancellation Reason',
      'Retention Strategy / Save Kind',
      'New Service Rate',
      'New Frequency',
      'Old MRR ($)',
      'New / Retained MRR ($)',
      'MRR Lost ($)',
      'Franchisee EOM?',
      'Commission Save?',
      'Processed By',
      'Processed At',
      'Notes'
    ];

    const rows = filteredRequests.map(r => {
      const dual = getDualCancellationType(r);
      const isSigned = Boolean(r.isSignedCustomer);
      const avg3Month = r.avg3MonthInvoiceMRR ?? (isSigned ? (r.originalMRR ?? 0) : 0);
      const origMRR = r.originalMRR ?? (isSigned ? avg3Month : calculateMRR(r.originalServices));
      const savedMRR = r.status === 'Saved' ? (r.savedMRR ?? calculateMRR(r.updatedServices?.length ? r.updatedServices : r.originalServices)) : 0;
      const mrrLost = r.status === 'Cancelled' ? origMRR : 0;
      const services = r.updatedServices?.length ? r.updatedServices : r.originalServices;

      return [
        `"${(r.franchisee || 'Unassigned').replace(/"/g, '""')}"`,
        `"${(r.companyName || '').replace(/"/g, '""')}"`,
        `"${(r.contactName || '').replace(/"/g, '""')}"`,
        `"${(r.contactEmail || '').replace(/"/g, '""')}"`,
        `"${(r.contactPhone || '').replace(/"/g, '""')}"`,
        `"${r.status}"`,
        `"${dual.label}"`,
        `"${dual.subCategory || 'Customer Cancellation'}"`,
        `"${safeFormatDate(r.requestedDate || r.createdAt, 'dd MMM yyyy')}"`,
        `"${safeFormatDate(r.processedAt || r.serviceCancelledOnDate || r.savedDate, 'dd MMM yyyy', 'Pending')}"`,
        `"${safeFormatDate(r.effectiveDate || r.trueServiceCancellationDate || r.cancellationDate || r.savedDate, 'dd MMM yyyy')}"`,
        `"${(r.cancellationTheme || '').replace(/"/g, '""')}"`,
        `"${(r.cancellationCategory || r.cancellationWhy || '').replace(/"/g, '""')}"`,
        `"${(r.cancellationReason || '').replace(/"/g, '""')}"`,
        `"${(normalizeRetentionStrategy(r.saveStrategy) || '').replace(/"/g, '""')}"`,
        `"${formatServiceRates(services).replace(/"/g, '""')}"`,
        `"${formatServiceFrequencies(services).replace(/"/g, '""')}"`,
        origMRR.toFixed(2),
        savedMRR.toFixed(2),
        mrrLost.toFixed(2),
        `"${r.cancelledByFranchisee || r.isFranchiseeCancelled ? 'Yes' : 'No'}"`,
        `"${r.isReductionTurnedCancellation ? 'Yes' : 'No'}"`,
        `"${(r.processedBy || '').replace(/"/g, '""')}"`,
        `"${r.processedAt || ''}"`,
        `"${(r.notes || '').replace(/"/g, '""')}"`
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Cancellation_Reporting_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!isAuthorized) {
    return <AccessDenied />;
  }

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#d0dfcd]">
        <Loader />
      </div>
    );
  }

  return (
    <div className="p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen sidebar-nav-theme space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white/90 p-5 rounded-2xl border border-white/60 shadow-sm">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#095c7b] text-white rounded-xl shadow-xs">
              <TrendingDown className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl lg:text-3xl font-extrabold text-[#095c7b] tracking-tight">
                Cancellation & Retention Reporting
              </h1>
              <p className="text-slate-600 text-xs lg:text-sm mt-0.5">
                Graphical analytics for Cancellation Themes, Categories, Types (Customer vs Franchisee vs Entity/Relocation/Datawash), Saves distribution, and customer tables.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <Button 
            variant="outline" 
            onClick={() => setShowCharts(!showCharts)}
            className="bg-white border-slate-300 hover:bg-slate-50 gap-1.5 text-xs font-semibold text-[#095c7b]"
          >
            <BarChart2 className="h-3.5 w-3.5" />
            {showCharts ? 'Hide Visual Charts' : 'Show Visual Charts'}
          </Button>

          <Button 
            variant="outline" 
            onClick={fetchRequests} 
            disabled={refreshing}
            className="bg-white border-slate-300 hover:bg-slate-50 gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#095c7b] ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button 
            onClick={exportToCSV}
            className="bg-[#095c7b] text-white hover:bg-[#074760] gap-1.5 text-xs shadow-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* TOP FILTERS SECTION (POSITIONED ON TOP SO GRAPHS & KPIS REACT INSTANTLY) */}
      <Card className="bg-white/95 border-slate-200 shadow-sm rounded-2xl overflow-hidden">
        <CardHeader className="py-2.5 px-4 bg-slate-50/70 border-b border-slate-100 flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#095c7b]" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Filters & Dashboard Controls</span>
            <Badge variant="outline" className="text-[11px] bg-sky-50 text-[#095c7b] border-sky-200 font-semibold ml-1">
              {filteredRequests.length} of {requests.length} Records
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="h-7 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1 px-2 font-semibold"
              >
                <RotateCcw className="h-3 w-3" /> Reset All Filters
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          {/* Row 1: Primary Dimensions: Franchisee Multi-select, Cancellation Type, Status, Theme, Search */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {/* Franchisee Multiselect Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={`text-xs border-slate-300 font-medium justify-between px-3 h-9 gap-1.5 truncate ${
                    selectedFranchisees.length > 0
                      ? 'bg-blue-50/60 border-blue-300 text-[#095c7b] font-semibold'
                      : 'bg-white text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Building className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    <span className="truncate">
                      {selectedFranchisees.length === 0
                        ? `Franchisee: All (${availableOptions.franchisees.length})`
                        : selectedFranchisees.length === 1
                        ? `Franchisee: ${selectedFranchisees[0]}`
                        : `Franchisees: ${selectedFranchisees.length} selected`}
                    </span>
                  </div>
                  {selectedFranchisees.length > 0 && (
                    <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0 bg-blue-100 text-[#095c7b]">
                      {selectedFranchisees.length}
                    </Badge>
                  )}
                  {selectedFranchisees.length > 0 ? (
                    <span
                      title="Clear Franchisee selection"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFranchisees([]);
                      }}
                      className="inline-flex items-center"
                    >
                      <X className="h-3.5 w-3.5 ml-1 text-slate-400 hover:text-rose-600 shrink-0" />
                    </span>
                  ) : (
                    <ChevronsUpDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-3 space-y-2.5 z-[60]" align="start">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Building className="h-3.5 w-3.5 text-[#095c7b]" />
                    Filter Franchisees
                  </span>
                  {selectedFranchisees.length > 0 && (
                    <span className="text-[10px] bg-blue-50 text-[#095c7b] font-bold px-1.5 py-0.5 rounded">
                      {selectedFranchisees.length} selected
                    </span>
                  )}
                </div>

                {/* Search input inside popover */}
                <div className="relative">
                  <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    placeholder="Search franchisees..."
                    value={franchiseeSearch}
                    onChange={(e) => setFranchiseeSearch(e.target.value)}
                    className="h-7 pl-7 text-xs bg-slate-50 border-slate-200"
                  />
                </div>

                {/* Quick actions */}
                <div className="flex items-center justify-between text-[11px] px-0.5">
                  <button
                    type="button"
                    onClick={handleSelectAllFilteredFranchisees}
                    className="text-[#095c7b] hover:underline font-semibold"
                  >
                    Select All ({filteredFranchiseesList.length})
                  </button>
                  <button
                    type="button"
                    onClick={handleClearFilteredFranchisees}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    {franchiseeSearch.trim() ? 'Clear Filtered' : 'Clear All'}
                  </button>
                </div>

                {/* Scrollable checkbox list with counts */}
                <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1 divide-y divide-slate-50">
                  {filteredFranchiseesList.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400 italic">
                      No franchisees found.
                    </div>
                  ) : (
                    filteredFranchiseesList.map((f) => {
                      const isChecked = selectedFranchisees.includes(f);
                      return (
                        <div
                          key={f}
                          onClick={() => {
                            setSelectedFranchisees(prev =>
                              prev.includes(f) ? prev.filter(x => x !== f) : [...prev, f]
                            );
                          }}
                          className={`flex items-center justify-between p-1.5 rounded cursor-pointer text-xs transition-colors ${
                            isChecked ? 'bg-blue-50/70 font-semibold text-[#095c7b]' : 'hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <Checkbox checked={isChecked} />
                            <span className="truncate">{f}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono ml-1 shrink-0">
                            {franchiseeCounts.get(f) || 0}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </PopoverContent>
            </Popover>

            {/* Cancellation Type Classification Filter */}
            <Select value={cancellationTypeFilter} onValueChange={setCancellationTypeFilter}>
              <SelectTrigger className={`text-xs border-slate-300 font-semibold h-9 ${
                cancellationTypeFilter !== 'all' ? 'bg-rose-50/80 text-rose-800 border-rose-300' : 'bg-white text-slate-700'
              }`}>
                <SelectValue placeholder="Type: All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Type: All Cancellation Types</SelectItem>
                <SelectItem value="CUSTOMER_CANCELLATION">🔴 Customer Cancellation Only</SelectItem>
                <SelectItem value="FRANCHISEE">🟡 Franchisee Only</SelectItem>
                <SelectItem value="NON_TRUE_CANCELLATION">⚪ Entity / Relocation / Datawash</SelectItem>
                <SelectItem value="SUB_ENTITY">— Change of Entity Only</SelectItem>
                <SelectItem value="SUB_RELOCATION">— Relocation Only</SelectItem>
                <SelectItem value="SUB_DATAWASH">— Data Wash Only</SelectItem>
              </SelectContent>
            </Select>

            {/* Status Filter */}
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="text-xs bg-white border-slate-300 h-9">
                <SelectValue placeholder="Status: All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Status: All</SelectItem>
                <SelectItem value="Cancelled">Cancelled Only</SelectItem>
                <SelectItem value="Saved">Saved Only</SelectItem>
                <SelectItem value="Pending">Pending Only</SelectItem>
              </SelectContent>
            </Select>

            {/* Theme Filter */}
            <Select value={themeFilter} onValueChange={setThemeFilter}>
              <SelectTrigger className="text-xs bg-white border-slate-300 h-9">
                <SelectValue placeholder="Theme: All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Theme: All</SelectItem>
                {availableOptions.themes.map(t => (
                  <SelectItem key={t} value={t}>{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search company, contact..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 text-xs bg-white border-slate-300 h-9"
              />
            </div>
          </div>

          {/* Row 2: Date Filters: Date Requested, Date Processed, Effective Date, Presets & Commission */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 shrink-0">
              <CalendarIcon className="h-3.5 w-3.5 text-[#095c7b]" />
              Date Filters:
            </span>

            {/* Quick Date Range Preset */}
            <Select value={quickDateRange} onValueChange={handleQuickDateChange}>
              <SelectTrigger className="w-[125px] h-8 bg-white border-slate-300 text-xs font-medium">
                <SelectValue placeholder="Preset Range" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="thisMonth">This Month</SelectItem>
                <SelectItem value="lastMonth">Last Month</SelectItem>
                <SelectItem value="7days">Last 7 Days</SelectItem>
                <SelectItem value="30days">Last 30 Days</SelectItem>
                <SelectItem value="90days">Last 90 Days</SelectItem>
                <SelectItem value="allTime">All Time</SelectItem>
              </SelectContent>
            </Select>

            {/* Date Basis: Which date field quick presets bind to */}
            <Select value={dateBasis} onValueChange={(val: any) => handleDateBasisChange(val)}>
              <SelectTrigger className="w-[145px] h-8 bg-white border-slate-300 text-xs font-semibold text-[#095c7b]">
                <SelectValue placeholder="Date Basis" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="requested">On: Date Requested</SelectItem>
                <SelectItem value="processed">On: Date Processed</SelectItem>
                <SelectItem value="effective">On: Effective Date</SelectItem>
                <SelectItem value="any">On: Fallback / Any</SelectItem>
              </SelectContent>
            </Select>

            {/* Date Requested Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={`h-8 text-xs border-slate-300 gap-1.5 ${
                    requestedDateRange?.from
                      ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                      : 'bg-white text-slate-600'
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5 text-[#095c7b]" />
                  {requestedDateRange?.from ? (
                    <div className="flex items-center gap-1">
                      <span>Requested: {format(requestedDateRange.from, 'dd MMM')} - {requestedDateRange.to ? format(requestedDateRange.to, 'dd MMM yyyy') : format(requestedDateRange.from, 'dd MMM yyyy')}</span>
                      <X
                        className="h-3 w-3 ml-1 hover:text-rose-600 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRequestedDateRange(undefined);
                        }}
                      />
                    </div>
                  ) : (
                    <span>Date Requested: Any</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-3 space-y-2 z-[60]" align="start">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-800">Filter by Date Requested</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-slate-500 hover:text-rose-600 px-1.5"
                    onClick={() => setRequestedDateRange(undefined)}
                  >
                    Clear
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 pb-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setRequestedDateRange({ from: startOfMonth(now), to: endOfMonth(now) });
                    }}
                  >
                    This Month
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setRequestedDateRange({ from: subDays(now, 30), to: now });
                    }}
                  >
                    Last 30 Days
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => setRequestedDateRange(undefined)}
                  >
                    All Time
                  </Button>
                </div>
                <CalendarComponent
                  initialFocus
                  mode="range"
                  defaultMonth={requestedDateRange?.from || new Date()}
                  selected={requestedDateRange}
                  onSelect={setRequestedDateRange}
                  numberOfMonths={1}
                />
              </PopoverContent>
            </Popover>

            {/* Date Processed Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={`h-8 text-xs border-slate-300 gap-1.5 ${
                    processedDateRange?.from
                      ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                      : 'bg-white text-slate-600'
                  }`}
                >
                  <CalendarIcon className="h-3.5 w-3.5 text-[#095c7b]" />
                  {processedDateRange?.from ? (
                    <div className="flex items-center gap-1">
                      <span>Processed: {format(processedDateRange.from, 'dd MMM')} - {processedDateRange.to ? format(processedDateRange.to, 'dd MMM yyyy') : format(processedDateRange.from, 'dd MMM yyyy')}</span>
                      <X
                        className="h-3 w-3 ml-1 hover:text-rose-600 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProcessedDateRange(undefined);
                        }}
                      />
                    </div>
                  ) : (
                    <span>Date Processed: Any</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-3 space-y-2 z-[60]" align="start">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-800">Filter by Date Processed</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-slate-500 hover:text-rose-600 px-1.5"
                    onClick={() => setProcessedDateRange(undefined)}
                  >
                    Clear
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 pb-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setProcessedDateRange({ from: startOfMonth(now), to: endOfMonth(now) });
                    }}
                  >
                    This Month
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setProcessedDateRange({ from: subDays(now, 30), to: now });
                    }}
                  >
                    Last 30 Days
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => setProcessedDateRange(undefined)}
                  >
                    All Time
                  </Button>
                </div>
                <CalendarComponent
                  initialFocus
                  mode="range"
                  defaultMonth={processedDateRange?.from || new Date()}
                  selected={processedDateRange}
                  onSelect={setProcessedDateRange}
                  numberOfMonths={1}
                />
              </PopoverContent>
            </Popover>

            {/* Effective Date Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={`h-8 text-xs border-slate-300 gap-1.5 ${
                    effectiveDateRange?.from
                      ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                      : 'bg-white text-slate-600'
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5 text-[#095c7b]" />
                  {effectiveDateRange?.from ? (
                    <div className="flex items-center gap-1">
                      <span>Effective: {format(effectiveDateRange.from, 'dd MMM')} - {effectiveDateRange.to ? format(effectiveDateRange.to, 'dd MMM yyyy') : format(effectiveDateRange.from, 'dd MMM yyyy')}</span>
                      <X
                        className="h-3 w-3 ml-1 hover:text-rose-600 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEffectiveDateRange(undefined);
                        }}
                      />
                    </div>
                  ) : (
                    <span>Effective Date: Any</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-3 space-y-2 z-[60]" align="start">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-800">Filter by Effective Date</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-slate-500 hover:text-rose-600 px-1.5"
                    onClick={() => setEffectiveDateRange(undefined)}
                  >
                    Clear
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 pb-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setEffectiveDateRange({ from: startOfMonth(now), to: endOfMonth(now) });
                    }}
                  >
                    This Month
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const now = new Date();
                      setEffectiveDateRange({ from: subDays(now, 30), to: now });
                    }}
                  >
                    Last 30 Days
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => setEffectiveDateRange(undefined)}
                  >
                    All Time
                  </Button>
                </div>
                <CalendarComponent
                  initialFocus
                  mode="range"
                  defaultMonth={effectiveDateRange?.from || new Date()}
                  selected={effectiveDateRange}
                  onSelect={setEffectiveDateRange}
                  numberOfMonths={1}
                />
              </PopoverContent>
            </Popover>

            {/* Additional Filter: Commission Tracked */}
            <div className="flex items-center gap-2 ml-auto text-xs font-semibold text-slate-700">
              <Checkbox 
                id="commissionFilter" 
                checked={commissionOnlyFilter} 
                onCheckedChange={(checked) => setCommissionOnlyFilter(Boolean(checked))}
              />
              <Label htmlFor="commissionFilter" className="cursor-pointer flex items-center gap-1.5">
                <Award className="h-4 w-4 text-[#095c7b]" />
                Commission-Tracked Only
              </Label>
            </div>
          </div>

          {/* Active Filter Badges Row */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 text-xs">
              <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                <Tag className="h-3 w-3 text-[#095c7b]" />
                Active Filters:
              </span>

              {/* Franchisee Multiselect Badges */}
              {selectedFranchisees.length > 0 && (
                <>
                  {selectedFranchisees.length <= 3 ? (
                    selectedFranchisees.map(f => (
                      <Badge key={f} variant="secondary" className="bg-sky-50 text-[#095c7b] border border-sky-200 text-[11px] gap-1 px-2 py-0.5 font-semibold">
                        <Building className="h-3 w-3" />
                        {f}
                        <X 
                          className="h-3 w-3 cursor-pointer hover:text-rose-600" 
                          onClick={() => setSelectedFranchisees(prev => prev.filter(x => x !== f))} 
                        />
                      </Badge>
                    ))
                  ) : (
                    <Badge variant="secondary" className="bg-sky-50 text-[#095c7b] border border-sky-200 text-[11px] gap-1 px-2 py-0.5 font-semibold">
                      <Building className="h-3 w-3" />
                      Franchisees: {selectedFranchisees.length} selected
                      <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setSelectedFranchisees([])} />
                    </Badge>
                  )}
                </>
              )}

              {/* Cancellation Type Badge */}
              {cancellationTypeFilter !== 'all' && (
                <Badge variant="secondary" className="bg-rose-50 text-rose-800 border border-rose-200 text-[11px] gap-1 px-2 py-0.5 font-bold">
                  Type: {
                    (cancellationTypeFilter === 'CUSTOMER_CANCELLATION' || cancellationTypeFilter === 'TRUE_CANCELLATION') ? '🔴 Customer Cancellation' :
                    cancellationTypeFilter === 'FRANCHISEE' ? '🟡 Franchisee' :
                    cancellationTypeFilter === 'NON_TRUE_CANCELLATION' ? '⚪ Entity / Reloc / Wash' :
                    cancellationTypeFilter === 'SUB_ENTITY' ? 'Entity Change' :
                    cancellationTypeFilter === 'SUB_RELOCATION' ? 'Relocation' :
                    'Data Wash'
                  }
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setCancellationTypeFilter('all')} />
                </Badge>
              )}

              {/* Date Requested Badge */}
              {requestedDateRange?.from && (
                <Badge variant="secondary" className="bg-blue-50 text-blue-800 border border-blue-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Requested: {format(requestedDateRange.from, 'dd MMM')} - {requestedDateRange.to ? format(requestedDateRange.to, 'dd MMM yyyy') : format(requestedDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setRequestedDateRange(undefined)} />
                </Badge>
              )}

              {/* Date Processed Badge */}
              {processedDateRange?.from && (
                <Badge variant="secondary" className="bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Processed: {format(processedDateRange.from, 'dd MMM')} - {processedDateRange.to ? format(processedDateRange.to, 'dd MMM yyyy') : format(processedDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setProcessedDateRange(undefined)} />
                </Badge>
              )}

              {/* Effective Date Badge */}
              {effectiveDateRange?.from && (
                <Badge variant="secondary" className="bg-purple-50 text-purple-800 border border-purple-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Effective: {format(effectiveDateRange.from, 'dd MMM')} - {effectiveDateRange.to ? format(effectiveDateRange.to, 'dd MMM yyyy') : format(effectiveDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setEffectiveDateRange(undefined)} />
                </Badge>
              )}

              {/* Search Badge */}
              {searchQuery.trim() && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Search: "{searchQuery}"
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setSearchQuery('')} />
                </Badge>
              )}

              {/* Status Badge */}
              {statusFilter !== 'all' && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Status: {statusFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setStatusFilter('all')} />
                </Badge>
              )}

              {/* Theme Badge */}
              {themeFilter !== 'all' && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Theme: {themeFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setThemeFilter('all')} />
                </Badge>
              )}

              {/* Commission Only Badge */}
              {commissionOnlyFilter && (
                <Badge variant="secondary" className="bg-amber-50 text-amber-900 border border-amber-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  <Award className="h-3 w-3 text-amber-700" />
                  Commission Saves Only
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => setCommissionOnlyFilter(false)} />
                </Badge>
              )}

              {/* Clear All Shortcut */}
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] text-slate-400 hover:text-rose-600 font-semibold underline ml-auto"
              >
                Clear All
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* KPI Banner Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* CUSTOMER CANCELLATION */}
        <Card className="bg-white border-rose-300 border-l-6 border-l-rose-600 shadow-xs hover:shadow-md transition-shadow">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <Badge className="bg-rose-100 text-rose-800 border-rose-300 font-bold text-[10px] mb-1">
                🔴 Customer Cancellation
              </Badge>
              <h3 className="text-2xl font-extrabold text-rose-700">{metrics.dualCustomerCount ?? metrics.dualTrueCount}</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                Lost MRR: <span className="font-bold text-rose-600">${(metrics.dualCustomerMRRLost ?? metrics.dualTrueMRRLost).toLocaleString()}</span>
              </p>
            </div>
            <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl">
              <ShieldAlert className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* NON-TRUE CANCELLATION (ENTITY / RELOCATION / DATAWASH) */}
        <Card className="bg-white border-slate-300 border-l-6 border-l-slate-600 shadow-xs hover:shadow-md transition-shadow">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <Badge className="bg-slate-100 text-slate-800 border-slate-300 font-bold text-[10px] mb-1">
                ⚪ Entity / Relocation / Wash
              </Badge>
              <h3 className="text-2xl font-extrabold text-slate-800">{metrics.dualNonTrueCount}</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                E: {metrics.subEntityCount} | R: {metrics.subRelocationCount} | W: {metrics.subDatawashCount}
              </p>
            </div>
            <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl">
              <Layers className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* TOTAL SAVED REVENUE */}
        <Card className="bg-white border-emerald-300 border-l-6 border-l-emerald-600 shadow-xs hover:shadow-md transition-shadow">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 font-bold text-[10px] mb-1">
                🟢 Saved Revenue
              </Badge>
              <h3 className="text-2xl font-extrabold text-emerald-700">${metrics.totalMRRSaved.toLocaleString()}/mo</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {metrics.savedCount} Accounts Retained
              </p>
            </div>
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
              <Smile className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* COMMISSION SAVED REDUCTIONS */}
        <Card className="bg-white border-amber-300 border-l-6 border-l-amber-500 shadow-xs hover:shadow-md transition-shadow">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-bold text-[10px] mb-1">
                🏆 Commission Saves
              </Badge>
              <h3 className="text-2xl font-extrabold text-amber-800">{metrics.reductionSavesCount}</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                Saved: <span className="font-bold text-amber-800">${metrics.reductionMRRSaved.toLocaleString()}/mo</span>
              </p>
            </div>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <Award className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* SAVE RATE */}
        <Card className="bg-white border-sky-300 border-l-6 border-l-[#095c7b] shadow-xs hover:shadow-md transition-shadow">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <Badge className="bg-sky-100 text-[#095c7b] border-sky-300 font-bold text-[10px] mb-1">
                📈 Retention Rate
              </Badge>
              <h3 className="text-2xl font-extrabold text-[#095c7b]">{metrics.saveRate}%</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {metrics.savedCount} Saved / {metrics.savedCount + metrics.cancelledCount} Closed
              </p>
            </div>
            <div className="p-2.5 bg-sky-50 text-[#095c7b] rounded-xl">
              <TrendingUp className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* GRAPHICAL REPRESENTATIONS (4 CORE CHARTS) */}
      {showCharts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          
          {/* CHART 1: CANCELLATION TYPES (2 TYPES: TRUE VS NON-TRUE) */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-[#095c7b] flex items-center gap-2">
                    <PieChartIcon className="h-4 w-4 text-[#095c7b]" />
                    Cancellation Types Classification
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Customer Cancellation vs Franchisee vs Change of Entity, Relocation or Datawash
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-[11px] bg-slate-50 font-semibold">
                  {metrics.dualCustomerCount + metrics.dualFranchiseeCount + metrics.dualNonTrueCount} Total
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={metrics.dualTypePieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={4}
                      dataKey="value"
                      label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                      labelLine={false}
                    >
                      {metrics.dualTypePieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip 
                      formatter={(val: any, name: any, item: any) => [
                        `${val} requests ($${(item?.payload?.mrr || 0).toLocaleString()} Lost MRR)`,
                        name
                      ]}
                    />
                    <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Sub-breakdown Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t border-slate-100 text-xs">
                <div className="bg-rose-50 p-2 rounded-lg border border-rose-100 text-center">
                  <div className="text-[10px] text-rose-700 font-semibold">🔴 Customer</div>
                  <div className="font-extrabold text-rose-800 text-sm">{metrics.dualCustomerCount}</div>
                  <div className="text-[10px] text-slate-500">${metrics.dualCustomerMRRLost.toLocaleString()}</div>
                </div>
                <div className="bg-amber-50 p-2 rounded-lg border border-amber-100 text-center">
                  <div className="text-[10px] text-amber-700 font-semibold">🟡 Franchisee</div>
                  <div className="font-extrabold text-amber-800 text-sm">{metrics.dualFranchiseeCount}</div>
                  <div className="text-[10px] text-slate-500">${metrics.dualFranchiseeMRRLost.toLocaleString()}</div>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold">Entity Change</div>
                  <div className="font-extrabold text-slate-800 text-sm">{metrics.subEntityCount}</div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold">Relocation</div>
                  <div className="font-extrabold text-slate-800 text-sm">{metrics.subRelocationCount}</div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold">Data Wash</div>
                  <div className="font-extrabold text-slate-800 text-sm">{metrics.subDatawashCount}</div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* CHART 2: SAVES & RETENTION BREAKDOWN (WHAT KIND OF SAVE/RETENTION) */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-emerald-800 flex items-center gap-2">
                    <Smile className="h-4 w-4 text-emerald-600" />
                    Saves & Retention Breakdown (Save Kind / Strategy)
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    What kind of retention strategy was executed & retained monthly revenue
                  </CardDescription>
                </div>
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 font-bold text-[11px]">
                  +${metrics.totalMRRSaved.toLocaleString()}/mo Retained
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {metrics.saveStrategyChartData.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-slate-400 text-xs italic">
                  <Smile className="h-8 w-8 text-slate-300 mb-2" />
                  No saved customer records in selected filter range.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={metrics.saveStrategyChartData}
                      layout="vertical"
                      margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis type="number" fontSize={11} stroke="#94a3b8" />
                      <YAxis 
                        dataKey="strategy" 
                        type="category" 
                        width={130} 
                        fontSize={10} 
                        stroke="#64748b" 
                        tickLine={false}
                      />
                      <RechartsTooltip 
                        formatter={(val: any, _name: any, item: any) => [
                          `${val} saves (+${(item?.payload?.savedMRR || 0).toLocaleString()} Retained MRR)`,
                          item?.payload?.fullStrategy || 'Strategy'
                        ]}
                      />
                      <Bar dataKey="count" fill="#10b981" radius={[0, 4, 4, 0]}>
                        {metrics.saveStrategyChartData.map((entry, index) => (
                          <Cell key={`save-cell-${index}`} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-600">
                <span className="font-medium">Total Saved Accounts: <strong className="text-slate-800">{metrics.savedCount}</strong></span>
                <span className="font-medium">Commission-Tracked: <strong className="text-amber-800">{metrics.reductionSavesCount} accounts</strong></span>
                <span className="font-medium">Save Rate: <strong className="text-emerald-700">{metrics.saveRate}%</strong></span>
              </div>
            </CardContent>
          </Card>

          {/* CHART 3: CANCELLATION THEME BREAKDOWN */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-[#095c7b] flex items-center gap-2">
                    <BarChart2 className="h-4 w-4 text-[#095c7b]" />
                    Cancellation Themes Breakdown
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Distribution of cancellation volume and lost revenue across primary Themes
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-[11px] bg-slate-50 font-semibold">
                  {metrics.themeChartData.length} Themes
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={metrics.themeChartData}
                    layout="vertical"
                    margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" fontSize={11} stroke="#94a3b8" />
                    <YAxis 
                      dataKey="theme" 
                      type="category" 
                      width={140} 
                      fontSize={10} 
                      stroke="#64748b" 
                      tickLine={false}
                    />
                    <RechartsTooltip 
                      formatter={(val: any, _name: any, item: any) => [
                        `${val} requests ($${(item?.payload?.lostMRR || 0).toLocaleString()} Lost MRR)`,
                        item?.payload?.fullTheme || 'Theme'
                      ]}
                    />
                    <Bar dataKey="count" fill="#095c7b" radius={[0, 4, 4, 0]}>
                      {metrics.themeChartData.map((entry, index) => (
                        <Cell key={`theme-cell-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 text-center">
                Top drivers: {metrics.themeChartData.slice(0, 3).map(t => `${t.fullTheme} (${t.count})`).join(', ') || 'N/A'}
              </div>
            </CardContent>
          </Card>

          {/* CHART 4: CANCELLATION CATEGORY / WHY BREAKDOWN */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-[#095c7b] flex items-center gap-2">
                    <Tag className="h-4 w-4 text-[#095c7b]" />
                    Top Cancellation Categories / Whys
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Granular cancellation category distribution ranked by volume
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-[11px] bg-slate-50 font-semibold">
                  Top 10 Categories
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={metrics.categoryChartData}
                    layout="vertical"
                    margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" fontSize={11} stroke="#94a3b8" />
                    <YAxis 
                      dataKey="category" 
                      type="category" 
                      width={140} 
                      fontSize={10} 
                      stroke="#64748b" 
                      tickLine={false}
                    />
                    <RechartsTooltip 
                      formatter={(val: any, _name: any, item: any) => [
                        `${val} requests ($${(item?.payload?.lostMRR || 0).toLocaleString()} Lost MRR)`,
                        item?.payload?.fullCategory || 'Category'
                      ]}
                    />
                    <Bar dataKey="count" fill="#0284c7" radius={[0, 4, 4, 0]}>
                      {metrics.categoryChartData.map((entry, index) => (
                        <Cell key={`cat-cell-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 text-center">
                Includes Head Office Cancelled (Datawash), Taking In-House, Closing Business, Relocation, Entity Change.
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* MAIN TABS CONTAINER */}
      <Tabs defaultValue="cancelled" className="flex-1 flex flex-col space-y-4">
        <TabsList className="bg-white/90 p-1.5 rounded-xl border border-white/60 w-fit flex flex-wrap gap-1 shadow-xs">
          <TabsTrigger value="cancelled" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-300" /> Cancelled Customers ({metrics.cancelledRequests.length})
          </TabsTrigger>
          <TabsTrigger value="saves" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <Smile className="h-3.5 w-3.5 text-emerald-300" /> Saved Companies ({metrics.savedRequests.length})
          </TabsTrigger>
          <TabsTrigger value="all" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2">
            All Records ({metrics.totalRequests})
          </TabsTrigger>
          <TabsTrigger value="franchisees" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <Building className="h-3.5 w-3.5" /> Franchisee Tally ({metrics.franchiseeData.length})
          </TabsTrigger>
          <TabsTrigger value="weekly-split" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" /> Weekly Split Breakdown
          </TabsTrigger>
          <TabsTrigger value="ai-summary" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" /> AI Executive Summary
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: CANCELLED CUSTOMERS TABLE */}
        <TabsContent value="cancelled" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-xs overflow-hidden">
            <CardHeader className="py-3.5 px-4 bg-slate-50/70 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-rose-800 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  List of Cancelled Customers ({metrics.cancelledRequests.length})
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Comprehensive listing featuring Date Request Created, Date Processed, Effective Date, Franchisee, Cancellation Type classification, and revenue impact.
                </CardDescription>
              </div>
              <Badge className="bg-rose-100 text-rose-800 border-rose-300 font-bold">
                -${metrics.totalMRRLost.toLocaleString()}/mo Lost MRR
              </Badge>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Request Created</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Process</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Effective Date</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Franchisee</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Company & Contact</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Cancellation Type</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Theme & Category</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Reason Code</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Franchisee EOM?</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Commission Save?</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Lost MRR ($)</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.cancelledRequests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-12 text-slate-400 italic text-sm">
                        No cancelled customer records match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    metrics.cancelledRequests.map(req => {
                      const dual = getDualCancellationType(req);
                      const mrrLost = getLostMRR(req);

                      return (
                        <TableRow key={req.id} className="hover:bg-slate-50/80 transition-colors">
                          {/* Date Request Created */}
                          <TableCell className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {safeFormatDate(req.requestedDate || req.createdAt, 'dd MMM yyyy')}
                          </TableCell>

                          {/* Date Process */}
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(req.processedAt || req.serviceCancelledOnDate, 'dd MMM yyyy', req.status === 'Pending' ? 'Pending' : 'N/A')}
                          </TableCell>

                          {/* Effective Date */}
                          <TableCell className="text-xs font-medium text-slate-800 whitespace-nowrap">
                            {safeFormatDate(req.trueServiceCancellationDate || req.cancellationDate, 'dd MMM yyyy')}
                          </TableCell>

                          {/* Franchisee */}
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {req.franchisee && req.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {req.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>

                          {/* Company & Contact */}
                          <TableCell className="text-xs">
                            <a 
                              href={`/companies/${req.leadId}`} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                            >
                              {req.companyName}
                              <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                            </a>
                            <div className="text-[11px] text-slate-500 font-normal">
                              {req.contactName || 'No contact specified'} {req.contactEmail ? `(${req.contactEmail})` : ''}
                            </div>
                          </TableCell>

                          {/* 2 Cancellation Types Badge */}
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge className={`${dual.badgeClass} text-[11px] px-2 py-0.5`}>
                              {dual.shortLabel}
                            </Badge>
                          </TableCell>

                          {/* Theme & Category */}
                          <TableCell className="text-xs text-slate-600">
                            <div className="font-semibold text-slate-800">{req.cancellationTheme || 'N/A'}</div>
                            <div className="text-[11px] text-slate-500">{req.cancellationCategory || req.cancellationWhy || 'N/A'}</div>
                          </TableCell>

                          {/* Reason Code */}
                          <TableCell className="text-xs font-medium text-slate-700">
                            <Badge variant="outline" className="bg-slate-50 text-slate-700 text-[11px]">
                              {req.cancellationReason || 'Other'}
                            </Badge>
                          </TableCell>

                          {/* Franchisee EOM Checkbox */}
                          <TableCell className="text-xs text-center">
                            <Checkbox 
                              checked={Boolean(req.cancelledByFranchisee || req.isFranchiseeCancelled)}
                              onCheckedChange={() => handleToggleFranchiseeCancelled(req.id, Boolean(req.cancelledByFranchisee || req.isFranchiseeCancelled))}
                              title="Toggle Franchisee EOM Tag"
                            />
                          </TableCell>

                          {/* Commission Save Checkbox */}
                          <TableCell className="text-xs text-center">
                            <Checkbox 
                              checked={Boolean(req.isReductionTurnedCancellation)}
                              onCheckedChange={() => handleToggleReductionSave(req.id, Boolean(req.isReductionTurnedCancellation))}
                              title="Toggle Commission Save Tag"
                            />
                          </TableCell>

                          {/* Revenue Impact */}
                          <TableCell className="text-xs text-right font-bold text-rose-600 whitespace-nowrap">
                            -${mrrLost.toFixed(2)}/mo
                          </TableCell>

                          {/* Status */}
                          <TableCell className="text-center">
                            <Badge className="bg-rose-600 text-white text-[11px]">
                              {req.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: SAVED COMPANIES TABLE */}
        <TabsContent value="saves" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="py-3.5 px-4 bg-emerald-50/50 border-b border-emerald-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-emerald-800 flex items-center gap-2">
                  <Smile className="h-4 w-4 text-emerald-600" />
                  List of Saved Companies & Retention Changes ({metrics.savedRequests.length})
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Shows Date Request Created, Date Processed, Date Effective, Company Name, Franchisee, New Service Rate, New Frequency, and New MRR vs Old MRR comparison.
                </CardDescription>
              </div>
              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 font-bold">
                +${metrics.totalMRRSaved.toLocaleString()}/mo Retained Revenue
              </Badge>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Request Created</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Processed</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Effective</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Company Name</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Franchisee</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Retention Strategy</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">New Service Rate</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">New Frequency</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">New MRR vs Old MRR</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Commission Save?</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Processed By</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.savedRequests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-12 text-slate-400 italic text-sm">
                        No saved customer records found in the selected date range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    metrics.savedRequests.map(r => {
                      const oldMRR = getLostMRR(r) || r.originalMRR || calculateMRR(r.originalServices);
                      const newMRR = getSavedMRR(r);
                      const diff = newMRR - oldMRR;
                      const activeServices = r.updatedServices && r.updatedServices.length > 0 ? r.updatedServices : r.originalServices;

                      return (
                        <TableRow key={r.id} className="hover:bg-slate-50/80 transition-colors">
                          {/* Date Request Created */}
                          <TableCell className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {safeFormatDate(r.requestedDate || r.createdAt, 'dd MMM yyyy')}
                          </TableCell>

                          {/* Date Processed */}
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(r.processedAt || r.savedDate, 'dd MMM yyyy')}
                          </TableCell>

                          {/* Date Effective */}
                          <TableCell className="text-xs font-medium text-slate-800 whitespace-nowrap">
                            {safeFormatDate(r.effectiveDate || r.savedDate || r.trueServiceCancellationDate || r.cancellationDate, 'dd MMM yyyy')}
                          </TableCell>

                          {/* Company Name */}
                          <TableCell className="text-xs">
                            <a 
                              href={`/companies/${r.leadId}`} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                            >
                              {r.companyName}
                              <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                            </a>
                            <div className="text-[11px] text-slate-500 font-normal">
                              {r.contactName || ''} {r.contactEmail ? `(${r.contactEmail})` : ''}
                            </div>
                          </TableCell>

                          {/* Franchisee */}
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {r.franchisee && r.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {r.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>

                          {/* Retention Strategy Selected */}
                          <TableCell className="text-xs">
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold text-[11px]">
                              {normalizeRetentionStrategy(r.saveStrategy) || 'Keep Existing'}
                            </Badge>
                          </TableCell>

                          {/* New Service Rate */}
                          <TableCell className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                            {formatServiceRates(activeServices)}
                          </TableCell>

                          {/* New Frequency */}
                          <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                            {formatServiceFrequencies(activeServices)}
                          </TableCell>

                          {/* New MRR vs Old MRR */}
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1 font-bold">
                                <span className="text-slate-400 font-normal text-[11px]">Old:</span> ${oldMRR.toFixed(2)}
                                <span className="text-slate-300">→</span>
                                <span className="text-slate-400 font-normal text-[11px]">New:</span> 
                                <span className="text-emerald-700">${newMRR.toFixed(2)}</span>
                              </div>
                              <div className="text-[10px] font-semibold mt-0.5">
                                {diff > 0 ? (
                                  <span className="text-emerald-600">+${diff.toFixed(2)}/mo</span>
                                ) : diff < 0 ? (
                                  <span className="text-amber-600">-${Math.abs(diff).toFixed(2)}/mo</span>
                                ) : (
                                  <span className="text-slate-400">Same rate</span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* Commission Save? */}
                          <TableCell className="text-xs text-center">
                            {r.isReductionTurnedCancellation ? (
                              <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-bold text-[10px]">
                                🏆 Commission Save
                              </Badge>
                            ) : (
                              <span className="text-slate-400 text-[11px]">Standard</span>
                            )}
                          </TableCell>

                          {/* Processed By */}
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {r.processedBy || 'CS Team'}
                          </TableCell>

                          {/* Notes */}
                          <TableCell className="text-xs text-slate-500 max-w-xs truncate" title={r.notes || ''}>
                            {r.notes || 'No additional notes'}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: ALL RECORDS (OVERVIEW) */}
        <TabsContent value="all" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-xs overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Request Created</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Date Process</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Effective Date</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Franchisee</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Company & Contact</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Classification Type</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Theme & Category</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Reason Code</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Revenue Impact</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRequests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-12 text-slate-400 italic text-sm">
                        No cancellation records match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredRequests.map(req => {
                      const dual = getDualCancellationType(req);
                      const mrrLost = getLostMRR(req);
                      const mrrSaved = getSavedMRR(req);

                      return (
                        <TableRow key={req.id} className="hover:bg-slate-50/80 transition-colors">
                          <TableCell className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {safeFormatDate(req.requestedDate || req.createdAt, 'dd MMM yyyy')}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(req.processedAt || req.serviceCancelledOnDate || req.savedDate, 'dd MMM yyyy', req.status === 'Pending' ? 'Pending' : 'N/A')}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-800 whitespace-nowrap">
                            {safeFormatDate(req.effectiveDate || req.trueServiceCancellationDate || req.cancellationDate || req.savedDate, 'dd MMM yyyy')}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {req.franchisee && req.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {req.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            <a 
                              href={`/companies/${req.leadId}`} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="font-bold text-[#095c7b] hover:underline"
                            >
                              {req.companyName}
                            </a>
                            <div className="text-[11px] text-slate-500 font-normal">
                              {req.contactName} {req.contactEmail ? `(${req.contactEmail})` : ''}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge className={`${dual.badgeClass} text-[11px] px-2 py-0.5`}>
                              {dual.shortLabel}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            <div className="font-semibold text-slate-800">{req.cancellationTheme || 'N/A'}</div>
                            <div className="text-[11px] text-slate-500">{req.cancellationCategory || req.cancellationWhy || 'N/A'}</div>
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-700">
                            <Badge variant="outline" className="bg-slate-50 text-slate-700 text-[11px]">
                              {req.cancellationReason || 'Other'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-right font-bold whitespace-nowrap">
                            {req.status === 'Saved' ? (
                              <span className="text-emerald-700">+${mrrSaved.toFixed(2)}/mo</span>
                            ) : req.status === 'Cancelled' ? (
                              <span className="text-rose-600">-${mrrLost.toFixed(2)}/mo</span>
                            ) : (
                              <span className="text-slate-500">${mrrLost.toFixed(2)}/mo</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className={
                              req.status === 'Pending' ? 'bg-amber-500 text-white' :
                              req.status === 'Saved' ? 'bg-emerald-600 text-white' :
                              'bg-rose-600 text-white'
                            }>
                              {req.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: FRANCHISEE TALLY */}
        <TabsContent value="franchisees" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-[#095c7b] text-lg font-bold flex items-center gap-2">
                <Building className="h-5 w-5 text-[#095c7b]" /> Franchisee Cancellation & Retention Tally
              </CardTitle>
              <CardDescription className="text-xs">
                Tally of cancellations per Franchisee broken down by Customer Churn, Entity Change / Relocation / Datawash, Saves, and Financial impact.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Franchisee</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Total Requests</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">🔴 Customer Churn</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">⚪ Entity / Reloc / Wash</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Saves Count</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Retained Revenue ($)</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Lost Revenue ($)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.franchiseeData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12 text-slate-400 italic text-sm">
                        No franchisee data available for selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    metrics.franchiseeData.map((f, idx) => (
                      <TableRow key={idx} className="hover:bg-slate-50/80">
                        <TableCell className="text-xs font-bold text-[#095c7b]">
                          {f.name}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-slate-800">
                          {f.total}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-rose-700">
                          {f.trueCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-slate-600">
                          {f.nonTrueCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-emerald-600">
                          {f.savedCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-emerald-700 text-right">
                          ${f.mrrSaved.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-rose-600 text-right">
                          ${f.mrrLost.toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: WEEKLY SPLIT BREAKDOWN */}
        <TabsContent value="weekly-split" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-[#095c7b] text-lg font-bold flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#095c7b]" /> Weekly Split Breakdown (Filtered Period Variations)
              </CardTitle>
              <CardDescription className="text-xs">
                Compare weekly variations across the month/date range for true churn, entity/relocation/datawash, saves, and revenue impact.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold text-[#095c7b] text-xs">Week Range</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Total Requests</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">🔴 Customer Churn</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">⚪ Entity / Reloc / Wash</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Saves</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-center">Save Rate %</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Saved MRR ($)</TableHead>
                    <TableHead className="font-bold text-[#095c7b] text-xs text-right">Lost MRR ($)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.weeklySplitData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-12 text-slate-400 italic text-sm">
                        No weekly split data found for selected period.
                      </TableCell>
                    </TableRow>
                  ) : (
                    metrics.weeklySplitData.map((w, idx) => (
                      <TableRow key={idx} className="hover:bg-slate-50/80">
                        <TableCell className="text-xs font-extrabold text-[#095c7b]">
                          {w.weekLabel}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-slate-800">
                          {w.total}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-rose-700">
                          {w.trueCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-slate-600">
                          {w.nonTrueCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-emerald-600">
                          {w.savedCount}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-center text-[#095c7b]">
                          {w.saveRate}%
                        </TableCell>
                        <TableCell className="text-xs font-bold text-emerald-700 text-right">
                          ${w.mrrSaved.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-rose-600 text-right">
                          ${w.mrrLost.toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 6: AI EXECUTIVE SUMMARY */}
        <TabsContent value="ai-summary" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-[#095c7b] text-lg font-extrabold flex items-center gap-2">
                  <Bot className="h-5 w-5 text-[#095c7b]" /> Genkit AI Weekly Executive Summary
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Generate an AI synthesis of cancellations, retention performance, classification splits, franchisee drivers, and actionable advice.
                </CardDescription>
              </div>
              <Button 
                onClick={handleGenerateAISummary}
                disabled={aiSummaryLoading}
                className="bg-[#095c7b] text-white hover:bg-[#074760] text-xs gap-2 shadow-xs"
              >
                {aiSummaryLoading ? <Loader /> : <Sparkles className="h-4 w-4 text-amber-300" />}
                {aiSummaryLoading ? 'Analyzing Records...' : 'Generate Weekly AI Summary'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {!aiSummaryText && !aiSummaryLoading ? (
                <div className="text-center py-12 bg-slate-50 rounded-xl border border-dashed border-slate-300 p-8 space-y-3">
                  <Sparkles className="h-10 w-10 text-[#095c7b]/40 mx-auto" />
                  <h4 className="font-bold text-slate-700">Click "Generate Weekly AI Summary"</h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    The AI engine will analyze all {filteredRequests.length} currently filtered cancellation items, classify Customer Churn vs Franchisee vs Change of Entity / Relocation / Data Wash, and provide executive insights.
                  </p>
                </div>
              ) : aiSummaryLoading ? (
                <div className="flex flex-col items-center justify-center py-16 space-y-3">
                  <Loader />
                  <p className="text-xs text-slate-600 font-medium">Running Genkit AI analysis across cancellation dataset...</p>
                </div>
              ) : (
                <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 text-slate-800 text-sm leading-relaxed prose max-w-none shadow-2xs">
                  <div className="whitespace-pre-wrap font-sans">
                    {aiSummaryText}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
