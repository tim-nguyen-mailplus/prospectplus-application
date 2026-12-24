"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { AccessDenied } from '@/components/access-denied';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, updateDoc, doc, getDoc } from 'firebase/firestore';
import { CancellationRequest, ServiceSelection, normalizeRetentionStrategy, RETENTION_STRATEGIES } from '@/lib/types';
import { batchResolveFranchisees } from '@/lib/customer-franchisee-resolver';
import {
  getCancellationTypeInfo,
  CANCELLATION_TYPE_CONFIG,
  CancellationType,
  getDualCancellationType,
  DualCancellationTypeInfo,
  CancellationDualType,
  CANCELLATION_TYPE_OPTIONS
} from '@/lib/cancellation-reasons-mapper';

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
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
  ChevronsUpDown,
  Repeat,
  Edit3,
  MessageSquare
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
import type { InvoiceMrrSummary } from '@/lib/cancellation-invoice-calc';
import { useToast } from '@/hooks/use-toast';
import { ManageCancellationDialog } from '@/components/customer-success/manage-cancellation-dialog';

export const parseAnyDate = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? null : dateVal;
  if (typeof dateVal?.toDate === 'function') {
    try {
      const dt = dateVal.toDate();
      return isNaN(dt.getTime()) ? null : dt;
    } catch { }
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
      mrr += rate * 4.33;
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

export type LostMrrSource = 'invoice_net' | 'recorded' | 'service_estimate';

export const getLostMRRWithSource = (
  r: CancellationRequest,
  invoiceMrrMap?: Record<string, InvoiceMrrSummary>
): { amount: number; source: LostMrrSource; summary?: InvoiceMrrSummary } => {
  const key = getCustomerKey(r);
  const summary = invoiceMrrMap?.[key];
  if (summary && summary.source === 'invoice_net') {
    return { amount: summary.avgMonthlyInvoice, source: 'invoice_net', summary };
  }
  if (r.avg3MonthInvoiceMRR !== undefined && r.avg3MonthInvoiceMRR !== null && r.avg3MonthInvoiceMRR > 0) {
    return { amount: r.avg3MonthInvoiceMRR, source: 'recorded' };
  }
  if (r.originalMRR !== undefined && r.originalMRR !== null && r.originalMRR > 0) {
    return { amount: r.originalMRR, source: 'recorded' };
  }
  if (r.isSignedCustomer) {
    return { amount: r.avg3MonthInvoiceMRR ?? 0, source: 'recorded' };
  }
  return { amount: calculateMRR(r.originalServices), source: 'service_estimate' };
};

export const getLostMRR = (
  r: CancellationRequest,
  invoiceMrrMap?: Record<string, InvoiceMrrSummary>
): number => {
  return getLostMRRWithSource(r, invoiceMrrMap).amount;
};

export const getSavedMRR = (r: CancellationRequest): number => {
  if (isClosedNoChange(r.status)) {
    return 0;
  }
  if (r.savedMRR !== undefined && r.savedMRR !== null && r.savedMRR > 0) {
    return r.savedMRR;
  }
  if (r.newInvoiceMRR !== undefined && r.newInvoiceMRR !== null && r.newInvoiceMRR > 0) {
    return r.newInvoiceMRR;
  }
  return calculateMRR(r.updatedServices && r.updatedServices.length > 0 ? r.updatedServices : r.originalServices);
};

export const getCustomerKey = (r: { leadId?: string; companyName?: string; id?: string }): string => {
  if (r.leadId && r.leadId.trim()) return `lead_${r.leadId.trim()}`;
  const normName = (r.companyName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return normName ? `comp_${normName}` : `id_${r.id || 'unknown'}`;
};

export interface CustomerSummaryGroup {
  customerKey: string;
  leadId: string;
  companyName: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  franchisee: string;
  primaryRequest: CancellationRequest;
  requests: CancellationRequest[];
  requestCount: number;
  hasMultipleRequests: boolean;
  status: string;
  effectiveCancellationType: string;
  dualType: DualCancellationTypeInfo;
  cancellationTheme?: string;
  cancellationCategory?: string;
  cancellationReason?: string;
  saveStrategy?: string;
  mrrLost: number;
  mrrSaved: number;
  mrrDelta?: number;
  lostMrrSource?: LostMrrSource;
  invoiceSummary?: InvoiceMrrSummary;
}

export const isServiceChangeProcessed = (status?: string): boolean => {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  return s === 'completed' || s === 'service change processed' || s === 'service_change_processed' || s === 'service change completed';
};

export const isClosedNoChange = (status?: string): boolean => {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  return s === 'closed (no change)' || s === 'closed_no_change';
};

export const formatStatusBadge = (status?: string): { label: string; badgeClass: string } => {
  if (!status) return { label: 'Cancelled', badgeClass: 'bg-rose-600 text-white' };
  const s = status.trim().toLowerCase();
  if (s === 'pending') {
    return { label: 'Pending', badgeClass: 'bg-amber-500 text-white' };
  }
  if (s === 'saved') {
    return { label: 'Saved', badgeClass: 'bg-emerald-600 text-white' };
  }
  if (isClosedNoChange(status)) {
    return { label: 'Enquiry (No Change)', badgeClass: 'bg-slate-600 text-white' };
  }
  if (isServiceChangeProcessed(status)) {
    return { label: 'Service Change Processed', badgeClass: 'bg-sky-700 text-white' };
  }
  return { label: 'Cancelled', badgeClass: 'bg-rose-600 text-white' };
};

export const normalizeCancellationType = (
  type?: string,
  dual?: DualCancellationTypeInfo
): 'Customer' | 'Franchisee' | 'Change of Entity' | 'Relocation' | 'Data Wash' => {
  const clean = (type || '').trim();
  if (['Customer', 'Customer Cancellation', 'CUSTOMER_CANCELLATION', 'TRUE_CANCELLATION', 'RED'].includes(clean)) {
    return 'Customer';
  }
  if (['Franchisee', 'FRANCHISEE', 'YELLOW'].includes(clean) || clean.toLowerCase() === 'franchisee') {
    return 'Franchisee';
  }
  if (['Change of Entity', 'Entity Change', 'SUB_ENTITY'].includes(clean)) {
    return 'Change of Entity';
  }
  if (['Relocation', 'SUB_RELOCATION'].includes(clean)) {
    return 'Relocation';
  }
  if (['Data Wash', 'Datawash', 'datawash', 'data wash', 'SUB_DATAWASH', 'GREY'].includes(clean)) {
    return 'Data Wash';
  }

  if (dual) {
    if (dual.type === 'CUSTOMER_CANCELLATION' || dual.type === 'TRUE_CANCELLATION') return 'Customer';
    if (dual.type === 'FRANCHISEE') return 'Franchisee';
    if (dual.subCategory === 'Change of Entity') return 'Change of Entity';
    if (dual.subCategory === 'Relocation') return 'Relocation';
    return 'Data Wash';
  }

  return 'Customer';
};

export const getCancellationTypeBadgeClass = (type: string): string => {
  switch (type) {
    case 'Customer':
      return 'bg-rose-100 text-rose-800 border-rose-300 font-bold';
    case 'Franchisee':
      return 'bg-amber-100 text-amber-900 border-amber-300 font-semibold';
    case 'Change of Entity':
    case 'Relocation':
    case 'Data Wash':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 font-semibold';
  }
};

export const groupRequestsByCustomer = (
  reqList: CancellationRequest[],
  invoiceMrrMap?: Record<string, InvoiceMrrSummary>
): CustomerSummaryGroup[] => {
  const map = new Map<string, CustomerSummaryGroup>();

  for (const req of reqList) {
    const key = getCustomerKey(req);
    const existing = map.get(key);
    const lostInfo = getLostMRRWithSource(req, invoiceMrrMap);

    const rawSubmissions: CancellationRequest[] = (req as any).customerAllSubmissions || [req];
    const mirroredCount = Math.max(
      rawSubmissions.length,
      (req as any).mirroredIds?.length || 1,
      1
    );

    if (!existing) {
      const dual = getDualCancellationType(req);
      const effectiveType = normalizeCancellationType(req.cancellationType, dual);

      const delta = req.mrrDelta ?? (typeof req.savedMRR === 'number' && typeof req.originalMRR === 'number' ? req.savedMRR - req.originalMRR : 0);

      map.set(key, {
        customerKey: key,
        leadId: req.leadId || '',
        companyName: req.companyName || 'Unknown Company',
        contactName: req.contactName,
        contactEmail: req.contactEmail,
        contactPhone: req.contactPhone,
        franchisee: req.franchisee || 'Unassigned',
        primaryRequest: req,
        requests: [...rawSubmissions],
        requestCount: mirroredCount,
        hasMultipleRequests: mirroredCount > 1,
        status: req.status || 'Cancelled',
        effectiveCancellationType: effectiveType,
        dualType: dual,
        cancellationTheme: req.cancellationTheme,
        cancellationCategory: req.cancellationCategory || req.cancellationWhy,
        cancellationReason: req.cancellationReason,
        saveStrategy: req.saveStrategy,
        mrrLost: isClosedNoChange(req.status) ? 0 : lostInfo.amount,
        mrrSaved: getSavedMRR(req),
        mrrDelta: delta,
        lostMrrSource: lostInfo.source,
        invoiceSummary: lostInfo.summary
      });
    } else {
      // Add any submissions not already in existing.requests
      for (const sub of rawSubmissions) {
        if (!existing.requests.some(r => r.id === sub.id)) {
          existing.requests.push(sub);
        }
      }
      existing.requestCount = Math.max(existing.requestCount + 1, existing.requests.length);
      existing.hasMultipleRequests = true;

      // Keep most recent or most complete as primaryRequest
      const existingDate = new Date(existing.primaryRequest.processedAt || existing.primaryRequest.requestedDate || (existing.primaryRequest as any).createdAt || 0).getTime();
      const newDate = new Date(req.processedAt || req.requestedDate || (req as any).createdAt || 0).getTime();
      if (newDate >= existingDate) {
        existing.primaryRequest = req;
        existing.status = req.status || existing.status;
        if (req.franchisee && req.franchisee !== 'Unassigned') existing.franchisee = req.franchisee;
        if (req.cancellationTheme) existing.cancellationTheme = req.cancellationTheme;
        if (req.cancellationCategory || req.cancellationWhy) existing.cancellationCategory = req.cancellationCategory || req.cancellationWhy;
        if (req.cancellationReason) existing.cancellationReason = req.cancellationReason;
        if (req.saveStrategy) existing.saveStrategy = req.saveStrategy;
        const dual = getDualCancellationType(req);
        existing.dualType = dual;
        existing.effectiveCancellationType = normalizeCancellationType(req.cancellationType, dual);
      }
      if (lostInfo.source === 'invoice_net') {
        existing.mrrLost = lostInfo.amount;
        existing.lostMrrSource = lostInfo.source;
        existing.invoiceSummary = lostInfo.summary;
      } else if (existing.lostMrrSource !== 'invoice_net') {
        existing.mrrLost = Math.max(existing.mrrLost, lostInfo.amount);
      }
      existing.mrrSaved = Math.max(existing.mrrSaved, getSavedMRR(req));
      if (req.mrrDelta !== undefined) {
        existing.mrrDelta = req.mrrDelta;
      }
    }
  }

  return Array.from(map.values());
};

export const sortCustomerGroups = (
  groups: CustomerSummaryGroup[],
  field: string,
  dir: 'asc' | 'desc'
): CustomerSummaryGroup[] => {
  return [...groups].sort((a, b) => {
    let aVal: any = '';
    let bVal: any = '';

    switch (field) {
      case 'requestedDate':
        aVal = new Date(a.primaryRequest.requestedDate || (a.primaryRequest as any).createdAt || 0).getTime();
        bVal = new Date(b.primaryRequest.requestedDate || (b.primaryRequest as any).createdAt || 0).getTime();
        break;
      case 'processedAt':
        aVal = new Date(a.primaryRequest.processedAt || a.primaryRequest.serviceCancelledOnDate || a.primaryRequest.savedDate || 0).getTime();
        bVal = new Date(b.primaryRequest.processedAt || b.primaryRequest.serviceCancelledOnDate || b.primaryRequest.savedDate || 0).getTime();
        break;
      case 'effectiveDate':
        aVal = new Date(a.primaryRequest.effectiveDate || a.primaryRequest.trueServiceCancellationDate || a.primaryRequest.cancellationDate || a.primaryRequest.savedDate || 0).getTime();
        bVal = new Date(b.primaryRequest.effectiveDate || b.primaryRequest.trueServiceCancellationDate || b.primaryRequest.cancellationDate || b.primaryRequest.savedDate || 0).getTime();
        break;
      case 'franchisee':
        aVal = (a.franchisee || '').toLowerCase();
        bVal = (b.franchisee || '').toLowerCase();
        break;
      case 'companyName':
        aVal = (a.companyName || '').toLowerCase();
        bVal = (b.companyName || '').toLowerCase();
        break;
      case 'cancellationType':
        aVal = (a.effectiveCancellationType || a.dualType.label || '').toLowerCase();
        bVal = (b.effectiveCancellationType || b.dualType.label || '').toLowerCase();
        break;
      case 'cancellationTheme':
        aVal = (a.cancellationTheme || a.primaryRequest.cancellationTheme || '').toLowerCase();
        bVal = (b.cancellationTheme || b.primaryRequest.cancellationTheme || '').toLowerCase();
        break;
      case 'cancellationReason':
        aVal = (a.cancellationReason || a.primaryRequest.cancellationReason || '').toLowerCase();
        bVal = (b.cancellationReason || b.primaryRequest.cancellationReason || '').toLowerCase();
        break;
      case 'revenue':
        aVal = Math.max(a.mrrLost, a.mrrSaved, Math.abs(a.mrrDelta || 0));
        bVal = Math.max(b.mrrLost, b.mrrSaved, Math.abs(b.mrrDelta || 0));
        break;
      case 'status':
        aVal = (formatStatusBadge(a.status).label).toLowerCase();
        bVal = (formatStatusBadge(b.status).label).toLowerCase();
        break;
      case 'saveStrategy':
        aVal = (a.saveStrategy || a.primaryRequest.saveStrategy || '').toLowerCase();
        bVal = (b.saveStrategy || b.primaryRequest.saveStrategy || '').toLowerCase();
        break;
      case 'processedBy':
        aVal = (a.primaryRequest.processedBy || '').toLowerCase();
        bVal = (b.primaryRequest.processedBy || '').toLowerCase();
        break;
      case 'newRate': {
        const aServices = a.primaryRequest.updatedServices && a.primaryRequest.updatedServices.length > 0 ? a.primaryRequest.updatedServices : a.primaryRequest.originalServices;
        const bServices = b.primaryRequest.updatedServices && b.primaryRequest.updatedServices.length > 0 ? b.primaryRequest.updatedServices : b.primaryRequest.originalServices;
        aVal = formatServiceRates(aServices);
        bVal = formatServiceRates(bServices);
        break;
      }
      case 'newFrequency': {
        const aServices = a.primaryRequest.updatedServices && a.primaryRequest.updatedServices.length > 0 ? a.primaryRequest.updatedServices : a.primaryRequest.originalServices;
        const bServices = b.primaryRequest.updatedServices && b.primaryRequest.updatedServices.length > 0 ? b.primaryRequest.updatedServices : b.primaryRequest.originalServices;
        aVal = formatServiceFrequencies(aServices);
        bVal = formatServiceFrequencies(bServices);
        break;
      }
      case 'commission':
        aVal = a.requests.some(req => req.isReductionTurnedCancellation) ? 1 : 0;
        bVal = b.requests.some(req => req.isReductionTurnedCancellation) ? 1 : 0;
        break;
      case 'notes':
        aVal = (a.primaryRequest.notes || '').toLowerCase();
        bVal = (b.primaryRequest.notes || '').toLowerCase();
        break;
      default:
        aVal = a.companyName || '';
        bVal = b.companyName || '';
        break;
    }

    if (['requestedDate', 'processedAt', 'effectiveDate'].includes(field)) {
      const aTime = isNaN(aVal) ? 0 : aVal;
      const bTime = isNaN(bVal) ? 0 : bVal;
      // Missing or un-processed dates (0) should always appear at the end
      if (!aTime && bTime) return 1;
      if (aTime && !bTime) return -1;
      if (!aTime && !bTime) return 0;
      if (aTime === bTime) {
        return (a.companyName || '').localeCompare(b.companyName || '');
      }
      return dir === 'asc' ? aTime - bTime : bTime - aTime;
    }

    if (typeof aVal === 'number' && typeof bVal === 'number') {
      return dir === 'asc' ? aVal - bVal : bVal - aVal;
    }

    if (aVal < bVal) return dir === 'asc' ? -1 : 1;
    if (aVal > bVal) return dir === 'asc' ? 1 : -1;
    return (a.companyName || '').localeCompare(b.companyName || '');
  });
};

export const SortableHeader = ({
  field,
  currentField,
  direction,
  onSort,
  children,
  className = ''
}: {
  field: string;
  currentField: string;
  direction: 'asc' | 'desc';
  onSort: (field: string) => void;
  children: React.ReactNode;
  className?: string;
}) => {
  const isActive = currentField === field;
  return (
    <TableHead
      className={`font-bold text-[#095c7b] text-xs cursor-pointer select-none transition-colors hover:bg-slate-100/90 group ${className}`}
      onClick={() => onSort(field)}
      title={`Click to sort by ${typeof children === 'string' ? children : field}`}
    >
      <div className={`flex items-center gap-1.5 ${className.includes('text-right') ? 'justify-end' : className.includes('text-center') ? 'justify-center' : 'justify-start'}`}>
        <span>{children}</span>
        <span className={`inline-flex shrink-0 transition-opacity ${isActive ? 'opacity-100 text-[#095c7b]' : 'opacity-25 group-hover:opacity-60'}`}>
          {isActive ? (
            direction === 'asc' ? <ChevronUp className="h-3.5 w-3.5 stroke-[2.5]" /> : <ChevronDown className="h-3.5 w-3.5 stroke-[2.5]" />
          ) : (
            <ChevronsUpDown className="h-3.5 w-3.5" />
          )}
        </span>
      </div>
    </TableHead>
  );
};

const formatMonthLabel = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return format(new Date(y, m - 1, 1), 'MMM yyyy');
};

const LostMrrCell = ({
  mrrLost,
  source,
  summary,
  companyName,
  loading,
}: {
  mrrLost: number;
  source?: LostMrrSource;
  summary?: InvoiceMrrSummary;
  companyName: string;
  loading?: boolean;
}) => {
  const isInvoiceBacked = source === 'invoice_net' && summary;
  const hasCreditMemos = Boolean(isInvoiceBacked && summary.totalCreditMemosIncGst > 0);

  const subLabel = isInvoiceBacked
    ? `${summary.monthsFound}-mo Inv Avg`
    : source === 'recorded'
      ? 'Recorded MRR'
      : 'Est. (Services)';

  const content = (
    <div className="inline-flex flex-col items-end gap-0.5">
      <div className="inline-flex items-center gap-1 font-bold text-rose-600 tabular-nums">
        {loading && !isInvoiceBacked && (
          <RefreshCw className="h-2.5 w-2.5 animate-spin text-slate-400" aria-hidden="true" />
        )}
        <span>-${mrrLost.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/mo</span>
        {isInvoiceBacked && (
          <Info className="h-3 w-3 text-slate-400 hover:text-[#095c7b] transition-colors" aria-hidden="true" />
        )}
      </div>
      <div className="inline-flex items-center gap-1 flex-wrap justify-end">
        <span className={`text-[10px] leading-tight ${isInvoiceBacked ? 'text-slate-500 font-medium' : 'text-slate-400 italic'}`}>
          {subLabel}
        </span>
        {hasCreditMemos && summary && (
          <span
            className="inline-flex items-center px-1 py-0 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-semibold leading-tight"
            title={`Net after deducting $${summary.avgMonthlyCreditMemo.toFixed(2)}/mo in credit memos`}
          >
            Net of ${Math.round(summary.avgMonthlyCreditMemo).toLocaleString()} CM
          </span>
        )}
      </div>
    </div>
  );

  if (!isInvoiceBacked || !summary) {
    return content;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-right cursor-pointer rounded px-1 -mx-1 py-0.5 hover:bg-slate-100/80 transition-colors focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
          title="Click for invoice & credit memo breakdown"
        >
          {content}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3 space-y-2.5 z-[70] shadow-lg border-slate-200 text-left" align="end">
        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
          <div className="font-bold text-xs text-[#095c7b]">Invoice-Backed Lost MRR</div>
          <span className="text-[10px] font-medium text-slate-500 truncate max-w-[140px]" title={companyName}>
            {companyName}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 bg-slate-50 rounded-md p-2 border border-slate-100 text-[11px]">
          <div>
            <div className="text-[10px] text-slate-500">Gross Avg</div>
            <div className="font-semibold text-slate-700 tabular-nums">
              ${summary.grossAvgMonthlyInvoice.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-amber-700">Credit Memos</div>
            <div className="font-semibold text-amber-700 tabular-nums">
              -${summary.avgMonthlyCreditMemo.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-rose-700 font-semibold">Net Lost MRR</div>
            <div className="font-bold text-rose-700 tabular-nums">
              ${summary.avgMonthlyInvoice.toFixed(2)}
            </div>
          </div>
        </div>

        {summary.monthlyBreakdown.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {summary.monthsFound}-Month Billing Breakdown (Inc GST)
            </div>
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-md overflow-hidden">
              {summary.monthlyBreakdown.map((b) => (
                <div key={b.month} className="px-2 py-1.5 text-[11px] flex items-center justify-between bg-white">
                  <div>
                    <div className="font-semibold text-slate-700">{formatMonthLabel(b.month)}</div>
                    <div className="text-[10px] text-slate-400">
                      {b.invoicesCount} inv{b.invoicesCount !== 1 ? 's' : ''}
                      {b.creditMemosCount > 0 ? ` • ${b.creditMemosCount} CM` : ''}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-bold text-slate-800">${b.netIncGst.toFixed(2)}</div>
                    {b.creditIncGst > 0 && (
                      <div className="text-[10px] text-amber-700">
                        ${b.grossIncGst.toFixed(2)} - ${b.creditIncGst.toFixed(2)} CM
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default function CancellationReportingClient() {
  const { userProfile } = useAuth();
  const { canView } = usePermissions();
  const { toast } = useToast();
  const exportAccess = useExportAccess('account_management_customer_success', 'Cancellation Reporting');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<CancellationRequest[]>([]);
  const [invoiceMrrMap, setInvoiceMrrMap] = useState<Record<string, InvoiceMrrSummary>>({});
  const [invoiceMrrLoading, setInvoiceMrrLoading] = useState(false);
  const [showCharts, setShowCharts] = useState(true);

  // Sorting state for Customer Groups tables (Cancelled, Saved, Service Changes, All Records)
  // Default: Date Processed, Old to New (asc)
  const [sortField, setSortField] = useState<string>('processedAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Sorting state for Franchisee Tally
  const [franchiseeSortField, setFranchiseeSortField] = useState<string>('total');
  const [franchiseeSortDirection, setFranchiseeSortDirection] = useState<'asc' | 'desc'>('desc');

  // Sorting state for Weekly Split
  const [weeklySortField, setWeeklySortField] = useState<string>('weekLabel');
  const [weeklySortDirection, setWeeklySortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      if (field === 'processedAt') {
        setSortDirection('asc'); // Default old to new for Date Processed
      } else if (['requestedDate', 'effectiveDate', 'revenue'].includes(field)) {
        setSortDirection('desc');
      } else {
        setSortDirection('asc');
      }
    }
  };

  const handleFranchiseeSort = (field: string) => {
    if (franchiseeSortField === field) {
      setFranchiseeSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setFranchiseeSortField(field);
      setFranchiseeSortDirection(field === 'name' ? 'asc' : 'desc');
    }
  };

  const handleWeeklySort = (field: string) => {
    if (weeklySortField === field) {
      setWeeklySortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setWeeklySortField(field);
      setWeeklySortDirection(field === 'weekLabel' ? 'asc' : 'desc');
    }
  };

  // Filters
  const [franchiseeSearch, setFranchiseeSearch] = useState<string>('');
  const [manageTarget, setManageTarget] = useState<{
    req: CancellationRequest;
    status: 'Cancelled' | 'Saved';
  } | null>(null);
  const {
    draftFilters,
    appliedFilters,
    setDraftFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters: stagedResetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    statusFilter: string;
    cancellationTypeFilter: string;
    themeFilter: string;
    whyFilter: string;
    reasonFilter: string;
    strategyFilter: string;
    selectedFranchisees: string[];
    commissionOnlyFilter: boolean;
    multiRequestOnlyFilter: boolean;
    dateBasis: 'requested' | 'processed' | 'effective' | 'any';
    quickDateRange: string;
    dateRange: DateRange | undefined;
    requestedDateRange: DateRange | undefined;
    processedDateRange: DateRange | undefined;
    effectiveDateRange: DateRange | undefined;
  }>({
    searchQuery: '',
    statusFilter: 'all',
    cancellationTypeFilter: 'all',
    themeFilter: 'all',
    whyFilter: 'all',
    reasonFilter: 'all',
    strategyFilter: 'all',
    selectedFranchisees: [],
    commissionOnlyFilter: false,
    multiRequestOnlyFilter: false,
    dateBasis: 'processed',
    quickDateRange: 'thisMonth',
    dateRange: {
      from: startOfMonth(new Date()),
      to: endOfMonth(new Date()),
    },
    requestedDateRange: undefined,
    processedDateRange: {
      from: startOfMonth(new Date()),
      to: endOfMonth(new Date()),
    },
    effectiveDateRange: undefined,
  });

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
          leadId: data.leadId || d.id,
          prospectPlusId: data.prospectPlusId || data.prospectplusId || '',
          netsuiteId: data.netsuiteId || data.internalid || data.internalId || '',
          companyName: data.companyName || 'Unknown Company',
          mrrDelta: data.mrrDelta ?? 0,
          requestType: data.requestType || 'cancellation',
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
            prospectPlusId: data.prospectPlusId || data.prospectplusId || '',
            netsuiteId: data.netsuiteId || data.internalid || data.internalId || '',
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
            mrrDelta: data.mrrDelta ?? (typeof data.savedMRR === 'number' && typeof data.originalMRR === 'number' ? data.savedMRR - data.originalMRR : 0),
            requestType: data.requestType || (data.requestType === 'change_of_service' ? 'change_of_service' : 'cancellation'),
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
      // Exclude requests with Pending status from reporting
      const allItems = [...csList, ...cancelList].filter(r => {
        const s = (r.status || '').trim().toLowerCase();
        return s && s !== 'pending';
      });
      allItems.sort((a, b) => {
        const aQuality =
          (a.notes && a.notes.length > 5 ? 10 : 0) +
          (a.processedBy && a.processedBy !== 'API' ? 6 : 0) +
          ((a as any).attachments && (a as any).attachments.length > 0 ? 5 : 0) +
          ((a as any)._sourceCollection === 'cs_requests' ? 4 : 0) +
          (a.status === 'Cancelled' || a.status === 'Saved' || isServiceChangeProcessed(a.status) || isClosedNoChange(a.status) ? 2 : 0);
        const bQuality =
          (b.notes && b.notes.length > 5 ? 10 : 0) +
          (b.processedBy && b.processedBy !== 'API' ? 6 : 0) +
          ((b as any).attachments && (b as any).attachments.length > 0 ? 5 : 0) +
          ((b as any)._sourceCollection === 'cs_requests' ? 4 : 0) +
          (b.status === 'Cancelled' || b.status === 'Saved' || isServiceChangeProcessed(b.status) || isClosedNoChange(b.status) ? 2 : 0);
        return bQuality - aQuality;
      });

      const normalizeStr = (s?: string) => s ? s.toLowerCase().replace(/[^a-z0-9]/g, '') : '';

      // Pre-map all raw submissions per customer so any customer with multiple submissions can be identified and inspected
      const rawCustomerHistoryMap = new Map<string, CancellationRequest[]>();
      for (const item of allItems) {
        const leadKey = item.leadId ? `lead_${item.leadId}` : `comp_${normalizeStr(item.companyName)}`;
        const list = rawCustomerHistoryMap.get(leadKey) || [];
        list.push(item);
        rawCustomerHistoryMap.set(leadKey, list);
      }

      const retainedByLead = new Map<string, (CancellationRequest & { mirroredIds?: string[]; customerAllSubmissions?: CancellationRequest[] })[]>();
      const dedupedList: (CancellationRequest & { mirroredIds?: string[]; customerAllSubmissions?: CancellationRequest[] })[] = [];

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
          const newEntry: CancellationRequest & { mirroredIds?: string[]; customerAllSubmissions?: CancellationRequest[] } = {
            ...item,
            mirroredIds: [item.id],
            customerAllSubmissions: rawCustomerHistoryMap.get(leadKey) || [item]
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

      // Reliably resolve linked franchisee for any unassigned requests
      await batchResolveFranchisees(firestore, dedupedList);

      setRequests(dedupedList);
      // Enrich Lost MRR from actual invoices + credit memos in the background
      void enrichInvoiceMRR(dedupedList);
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

  const enrichInvoiceMRR = async (list: CancellationRequest[]) => {
    if (!list || list.length === 0) return;
    setInvoiceMrrLoading(true);
    try {
      // Deduplicate by customerKey so we only query each unique customer once
      const byCustomer = new Map<string, {
        customerKey: string;
        companyId?: string;
        leadId?: string;
        netsuiteId?: string;
        prospectPlusId?: string;
        referenceDate?: string;
      }>();

      for (const r of list) {
        const key = getCustomerKey(r);
        if (!byCustomer.has(key)) {
          byCustomer.set(key, {
            customerKey: key,
            companyId: r.leadId || undefined,
            leadId: r.leadId || undefined,
            netsuiteId: r.netsuiteId || undefined,
            prospectPlusId: r.prospectPlusId || undefined,
            referenceDate: r.trueServiceCancellationDate || r.cancellationDate || r.processedAt || undefined,
          });
        }
      }

      const items = Array.from(byCustomer.values());
      const mergedResults: Record<string, InvoiceMrrSummary> = {};

      // Chunk into requests of 150 customers max
      for (let i = 0; i < items.length; i += 150) {
        const chunk = items.slice(i, i + 150);
        const res = await fetch('/api/cancellations/invoice-mrr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: chunk }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.results) {
            Object.assign(mergedResults, data.results);
          }
        }
      }

      setInvoiceMrrMap(mergedResults);
    } catch (e) {
      console.error('Error enriching invoice MRR:', e);
    } finally {
      setInvoiceMrrLoading(false);
    }
  };

  // Quick fallback check for any remaining 'Unassigned' franchisees
  const enrichMissingFranchisees = async (list: CancellationRequest[]) => {
    const unassignedItems = list.filter(r => !r.franchisee || r.franchisee === 'Unassigned');
    if (unassignedItems.length === 0) return;

    await batchResolveFranchisees(firestore, unassignedItems);
    setRequests(prev => prev.map(r => {
      const match = unassignedItems.find(u => u.id === r.id);
      return match && match.franchisee && match.franchisee !== 'Unassigned'
        ? { ...r, franchisee: match.franchisee }
        : r;
    }));
  };

  const handleQuickDateChange = (val: string) => {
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

    setDraftFilters((prev) => ({
      ...prev,
      quickDateRange: val,
      dateRange: newRange,
      requestedDateRange: prev.dateBasis === 'requested' ? newRange : undefined,
      processedDateRange: prev.dateBasis === 'processed' ? newRange : undefined,
      effectiveDateRange: prev.dateBasis === 'effective' ? newRange : undefined,
    }));
  };

  const handleDateBasisChange = (basis: 'requested' | 'processed' | 'effective' | 'any') => {
    setDraftFilters((prev) => ({
      ...prev,
      dateBasis: basis,
      requestedDateRange: basis === 'requested' ? prev.dateRange : undefined,
      processedDateRange: basis === 'processed' ? prev.dateRange : undefined,
      effectiveDateRange: basis === 'effective' ? prev.dateRange : undefined,
    }));
  };

  const handlePrimaryDateRangeSelect = (range: DateRange | undefined) => {
    setDraftFilters((prev) => ({
      ...prev,
      dateRange: range,
      quickDateRange: 'custom',
      requestedDateRange: prev.dateBasis === 'requested' ? range : undefined,
      processedDateRange: prev.dateBasis === 'processed' ? range : undefined,
      effectiveDateRange: prev.dateBasis === 'effective' ? range : undefined,
    }));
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
        }).catch(() => { });
        await updateDoc(doc(firestore, 'cs_requests', id), {
          cancelledByFranchisee: newVal,
          isFranchiseeCancelled: newVal
        }).catch(() => { });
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
        }).catch(() => { });
        await updateDoc(doc(firestore, 'cs_requests', id), {
          isReductionTurnedCancellation: newVal
        }).catch(() => { });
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

  // Helper to get normalized cancellation type for any request
  const getEffectiveCancellationType = (r: any): string => {
    return normalizeCancellationType(r.cancellationType, getDualCancellationType(r));
  };

  // Update Cancellation Type inline
  const handleUpdateCancellationType = async (reqId: string, newType: string) => {
    const req = requests.find(r => r.id === reqId);
    if (!req) return;
    const custKey = getCustomerKey(req);
    // Find all matching requests for this customer to ensure complete consistency
    const customerReqs = requests.filter(r => getCustomerKey(r) === custKey);
    const targetIds = Array.from(new Set([
      reqId,
      ...((req as any)?.mirroredIds || []),
      ...customerReqs.map(r => r.id)
    ]));
    const isFranchisee = newType === 'Franchisee';

    // Optimistic update
    setRequests(prev => prev.map(r => targetIds.includes(r.id) ? {
      ...r,
      cancellationType: newType,
      cancelledByFranchisee: isFranchisee,
      isFranchiseeCancelled: isFranchisee
    } : r));

    try {
      for (const id of targetIds) {
        await updateDoc(doc(firestore, 'cancellations', id), {
          cancellationType: newType,
          cancelledByFranchisee: isFranchisee,
          isFranchiseeCancelled: isFranchisee
        }).catch(() => { });
        await updateDoc(doc(firestore, 'cs_requests', id), {
          cancellationType: newType,
          cancelledByFranchisee: isFranchisee,
          isFranchiseeCancelled: isFranchisee
        }).catch(() => { });
      }
      toast({
        title: "Cancellation Type Updated",
        description: `Set to "${newType}" for ${req.companyName || 'customer'}.`
      });
    } catch (e) {
      console.error("Failed to update cancellation type:", e);
      toast({
        title: "Update Failed",
        description: "Could not update cancellation type in database.",
        variant: "destructive"
      });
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
      franchisees: Array.from(franchisees).filter(Boolean).sort((a, b) => {
        if (a.toLowerCase() === 'unassigned') return -1;
        if (b.toLowerCase() === 'unassigned') return 1;
        return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
      })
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
      updateDraftFilter('selectedFranchisees', availableOptions.franchisees);
    } else {
      setDraftFilters(prev => ({
        ...prev,
        selectedFranchisees: Array.from(new Set([...prev.selectedFranchisees, ...filteredFranchiseesList])),
      }));
    }
  };

  const handleClearFilteredFranchisees = () => {
    if (!franchiseeSearch.trim()) {
      updateDraftFilter('selectedFranchisees', []);
    } else {
      setDraftFilters(prev => ({
        ...prev,
        selectedFranchisees: prev.selectedFranchisees.filter(f => !filteredFranchiseesList.includes(f)),
      }));
    }
  };

  const resetFilters = () => {
    setFranchiseeSearch('');
    stagedResetFilters();
  };

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return requests.filter(req => {
      // Exclude any requests with pending status
      if (!req.status || req.status.toLowerCase() === 'pending') {
        return false;
      }

      // Search
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase();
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
      if (appliedFilters.statusFilter !== 'all') {
        if (appliedFilters.statusFilter === 'Service Change Processed' || appliedFilters.statusFilter === 'Completed') {
          if (!isServiceChangeProcessed(req.status)) return false;
        } else if (appliedFilters.statusFilter === 'Closed (No Change)') {
          if (!isClosedNoChange(req.status)) return false;
        } else if (appliedFilters.statusFilter === 'Cancelled') {
          if (req.status !== 'Cancelled') return false;
        } else if (appliedFilters.statusFilter === 'Saved') {
          if (req.status !== 'Saved') return false;
        } else if (req.status !== appliedFilters.statusFilter) {
          return false;
        }
      }

      // Cancellation Types Filter (Customer Cancellation vs Franchisee vs Change of Entity / Relocation / Datawash + sub-types)
      if (appliedFilters.cancellationTypeFilter !== 'all') {
        const dual = getDualCancellationType(req);
        if ((appliedFilters.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' || appliedFilters.cancellationTypeFilter === 'TRUE_CANCELLATION') && dual.type !== 'CUSTOMER_CANCELLATION' && dual.type !== 'TRUE_CANCELLATION') {
          return false;
        }
        if (appliedFilters.cancellationTypeFilter === 'FRANCHISEE' && dual.type !== 'FRANCHISEE') {
          return false;
        }
        if (appliedFilters.cancellationTypeFilter === 'NON_TRUE_CANCELLATION' && dual.type !== 'NON_TRUE_CANCELLATION') {
          return false;
        }
        if (appliedFilters.cancellationTypeFilter === 'SUB_ENTITY' && dual.subCategory !== 'Change of Entity') {
          return false;
        }
        if (appliedFilters.cancellationTypeFilter === 'SUB_RELOCATION' && dual.subCategory !== 'Relocation') {
          return false;
        }
        if (appliedFilters.cancellationTypeFilter === 'SUB_DATAWASH' && dual.subCategory !== 'Datawash') {
          return false;
        }
      }

      // Franchisee Multi-select Filter
      if (appliedFilters.selectedFranchisees.length > 0) {
        const reqFran = req.franchisee || 'Unassigned';
        if (!appliedFilters.selectedFranchisees.includes(reqFran)) {
          return false;
        }
      }

      // Theme
      if (appliedFilters.themeFilter !== 'all' && req.cancellationTheme !== appliedFilters.themeFilter) {
        return false;
      }

      // Category / Why
      if (appliedFilters.whyFilter !== 'all') {
        const reqWhy = req.cancellationCategory || req.cancellationWhy;
        if (reqWhy !== appliedFilters.whyFilter) return false;
      }

      // Reason
      if (appliedFilters.reasonFilter !== 'all' && req.cancellationReason !== appliedFilters.reasonFilter) {
        return false;
      }

      // Retention Strategy
      if (appliedFilters.strategyFilter !== 'all' && normalizeRetentionStrategy(req.saveStrategy) !== appliedFilters.strategyFilter) {
        return false;
      }

      // Commission Saved Reductions Only
      if (appliedFilters.commissionOnlyFilter && !req.isReductionTurnedCancellation) {
        return false;
      }

      // Multi-Request Customers Only filter
      if (appliedFilters.multiRequestOnlyFilter) {
        const mirroredCount = (req as any).mirroredIds?.length || 1;
        const subCount = (req as any).customerAllSubmissions?.length || 1;
        if (mirroredCount <= 1 && subCount <= 1) {
          return false;
        }
      }

      // Date Requested Filter
      if (appliedFilters.requestedDateRange?.from) {
        const reqDateVal = req.requestedDate || (req as any).createdAt;
        if (!isDateInRange(reqDateVal, appliedFilters.requestedDateRange)) {
          return false;
        }
      }

      // Date Processed Filter
      if (appliedFilters.processedDateRange?.from) {
        const procDateVal = req.processedAt || req.serviceCancelledOnDate || req.savedDate;
        if (!isDateInRange(procDateVal, appliedFilters.processedDateRange)) {
          return false;
        }
      }

      // Effective Date Filter
      if (appliedFilters.effectiveDateRange?.from) {
        const effDateVal = req.effectiveDate || req.trueServiceCancellationDate || req.cancellationDate;
        if (!isDateInRange(effDateVal, appliedFilters.effectiveDateRange)) {
          return false;
        }
      }

      // General / Fallback Date filter (when dateBasis === 'any' and dateRange is set)
      if (appliedFilters.dateBasis === 'any' && appliedFilters.dateRange?.from) {
        const targetDateStr = (req.status === 'Saved'
          ? (req.savedDate || req.processedAt || req.effectiveDate || req.requestedDate)
          : (req.processedAt || req.requestedDate || req.cancellationDate || req.trueServiceCancellationDate || (req as any).createdAt));
        if (!isDateInRange(targetDateStr, appliedFilters.dateRange)) {
          return false;
        }
      }

      return true;
    });
  }, [requests, appliedFilters]);

  // Comprehensive Metrics, Charts, & Tallies (Grouped by Unique Customers)
  const metrics = useMemo(() => {
    const totalRequests = filteredRequests.length;
    const pendingRequests = filteredRequests.filter(r => r.status === 'Pending');
    const savedRequests = filteredRequests.filter(r => r.status === 'Saved');
    const cancelledRequests = filteredRequests.filter(r => r.status === 'Cancelled');
    const serviceChangeRequests = filteredRequests.filter(r => isServiceChangeProcessed(r.status));
    const noChangeRequests = filteredRequests.filter(r => isClosedNoChange(r.status));

    // 1. Group into Unique Customer Groups
    const cancelledCustomerGroups = groupRequestsByCustomer(cancelledRequests, invoiceMrrMap);
    const savedCustomerGroups = groupRequestsByCustomer(savedRequests, invoiceMrrMap);
    const serviceChangeCustomerGroups = groupRequestsByCustomer(serviceChangeRequests, invoiceMrrMap);
    const noChangeCustomerGroups = groupRequestsByCustomer(noChangeRequests, invoiceMrrMap);
    const allFilteredCustomerGroups = groupRequestsByCustomer(filteredRequests, invoiceMrrMap);

    const uniqueCancelledCount = cancelledCustomerGroups.length;
    const uniqueSavedCount = savedCustomerGroups.length;
    const uniqueServiceChangeCount = serviceChangeCustomerGroups.length;
    const uniqueNoChangeCount = noChangeCustomerGroups.length;
    const uniqueTotalCustomers = allFilteredCustomerGroups.length;

    // Multi-request / repeat customer counts
    const repeatCancelledCount = cancelledCustomerGroups.filter(g => g.hasMultipleRequests).length;
    const repeatSavedCount = savedCustomerGroups.filter(g => g.hasMultipleRequests).length;
    const repeatServiceChangeCount = serviceChangeCustomerGroups.filter(g => g.hasMultipleRequests).length;
    const repeatTotalCustomersCount = allFilteredCustomerGroups.filter(g => g.hasMultipleRequests).length;

    const totalCancelledRequests = cancelledCustomerGroups.reduce((acc, g) => acc + g.requestCount, 0);
    const totalSavedRequests = savedCustomerGroups.reduce((acc, g) => acc + g.requestCount, 0);
    const totalServiceChangeRequests = serviceChangeCustomerGroups.reduce((acc, g) => acc + g.requestCount, 0);
    const totalAllRequests = allFilteredCustomerGroups.reduce((acc, g) => acc + g.requestCount, 0);

    const netServiceChangeDelta = serviceChangeCustomerGroups.reduce((acc, g) => {
      return acc + (g.mrrDelta ?? (g.primaryRequest.mrrDelta ?? 0));
    }, 0);

    // 2. Dual Classification Tallies (Cancellation Types Donut Chart)
    // When viewing Saved Only, classify savedCustomerGroups; otherwise classify cancelledCustomerGroups
    const targetCustomerGroups = appliedFilters.statusFilter === 'Saved' ? savedCustomerGroups : cancelledCustomerGroups;

    let dualCustomerCount = 0; // UNIQUE CUSTOMERS!
    let dualCustomerRequestCount = 0;
    let dualCustomerRepeatCount = 0;
    let dualCustomerMRRLost = 0;

    let dualFranchiseeCount = 0; // UNIQUE CUSTOMERS!
    let dualFranchiseeRequestCount = 0;
    let dualFranchiseeRepeatCount = 0;
    let dualFranchiseeMRRLost = 0;

    let dualNonTrueCount = 0; // UNIQUE CUSTOMERS!
    let dualNonTrueRequestCount = 0;
    let dualNonTrueRepeatCount = 0;
    let dualNonTrueMRRLost = 0;

    let subEntityCount = 0; // UNIQUE CUSTOMERS!
    let subEntityRequestCount = 0;
    let subRelocationCount = 0; // UNIQUE CUSTOMERS!
    let subRelocationRequestCount = 0;
    let subDatawashCount = 0; // UNIQUE CUSTOMERS!
    let subDatawashRequestCount = 0;

    targetCustomerGroups.forEach(g => {
      const dual = g.dualType;
      const mrr = g.mrrLost;
      const reqCount = g.requestCount;
      const isRepeat = g.hasMultipleRequests;

      if (dual.type === 'CUSTOMER_CANCELLATION' || dual.type === 'TRUE_CANCELLATION') {
        dualCustomerCount++;
        dualCustomerRequestCount += reqCount;
        if (isRepeat) dualCustomerRepeatCount++;
        dualCustomerMRRLost += mrr;
      } else if (dual.type === 'FRANCHISEE') {
        dualFranchiseeCount++;
        dualFranchiseeRequestCount += reqCount;
        if (isRepeat) dualFranchiseeRepeatCount++;
        dualFranchiseeMRRLost += mrr;
      } else {
        dualNonTrueCount++;
        dualNonTrueRequestCount += reqCount;
        if (isRepeat) dualNonTrueRepeatCount++;
        dualNonTrueMRRLost += mrr;

        if (dual.subCategory === 'Change of Entity') {
          subEntityCount++;
          subEntityRequestCount += reqCount;
        } else if (dual.subCategory === 'Relocation') {
          subRelocationCount++;
          subRelocationRequestCount += reqCount;
        } else {
          subDatawashCount++;
          subDatawashRequestCount += reqCount;
        }
      }
    });

    const targetCustomerCount = targetCustomerGroups.length;
    const targetRequestCount = targetCustomerGroups.reduce((acc, g) => acc + g.requestCount, 0);
    const targetRepeatCount = targetCustomerGroups.filter(g => g.hasMultipleRequests).length;

    const dualTypePieData = [
      {
        name: 'Customer Cancellation',
        value: dualCustomerCount, // <--- UNIQUE CUSTOMERS!
        customerCount: dualCustomerCount,
        requestCount: dualCustomerRequestCount,
        repeatCustomers: dualCustomerRepeatCount,
        mrr: Math.round(dualCustomerMRRLost),
        color: '#ef4444'
      },
      {
        name: 'Franchisee',
        value: dualFranchiseeCount, // <--- UNIQUE CUSTOMERS!
        customerCount: dualFranchiseeCount,
        requestCount: dualFranchiseeRequestCount,
        repeatCustomers: dualFranchiseeRepeatCount,
        mrr: Math.round(dualFranchiseeMRRLost),
        color: '#eab308'
      },
      {
        name: 'Change of Entity / Relocation / Datawash',
        value: dualNonTrueCount, // <--- UNIQUE CUSTOMERS!
        customerCount: dualNonTrueCount,
        requestCount: dualNonTrueRequestCount,
        repeatCustomers: dualNonTrueRepeatCount,
        mrr: Math.round(dualNonTrueMRRLost),
        color: '#64748b'
      }
    ].filter(d => d.value > 0);

    const totalProcessedCustomers = uniqueSavedCount + uniqueCancelledCount;
    const saveRate = totalProcessedCustomers > 0 ? Math.round((uniqueSavedCount / totalProcessedCustomers) * 100) : 0;

    // Money Calculations
    let totalMRRSaved = 0;
    let totalMRRLost = 0;
    let reductionSavesCount = 0; // unique customers
    let reductionSavesRequestCount = 0;
    let reductionMRRSaved = 0;

    savedCustomerGroups.forEach(g => {
      totalMRRSaved += g.mrrSaved;
      if (g.primaryRequest.isReductionTurnedCancellation || g.requests.some(r => r.isReductionTurnedCancellation)) {
        reductionSavesCount++;
        reductionSavesRequestCount += g.requestCount;
        reductionMRRSaved += g.mrrSaved;
      }
    });

    cancelledCustomerGroups.forEach(g => {
      totalMRRLost += g.mrrLost;
    });

    // 3. Cancellation Theme Graphical Data (Unique Customers)
    const themeMap: Record<string, {
      customerCount: number;
      requestCount: number;
      repeatCustomers: number;
      lostMRR: number;
    }> = {};

    cancelledCustomerGroups.forEach(g => {
      const t = g.cancellationTheme?.trim() || 'Unspecified';
      if (!themeMap[t]) themeMap[t] = { customerCount: 0, requestCount: 0, repeatCustomers: 0, lostMRR: 0 };
      themeMap[t].customerCount += 1;
      themeMap[t].requestCount += g.requestCount;
      if (g.hasMultipleRequests) themeMap[t].repeatCustomers += 1;
      themeMap[t].lostMRR += g.mrrLost;
    });

    const themeColors = ['#095c7b', '#0284c7', '#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#64748b', '#059669', '#d97706'];
    const themeChartData = Object.entries(themeMap)
      .map(([theme, data], idx) => ({
        theme: theme.length > 25 ? `${theme.substring(0, 22)}...` : theme,
        fullTheme: theme,
        count: data.customerCount, // <--- UNIQUE CUSTOMERS!
        customerCount: data.customerCount,
        requestCount: data.requestCount,
        repeatCustomers: data.repeatCustomers,
        lostMRR: Math.round(data.lostMRR),
        color: themeColors[idx % themeColors.length]
      }))
      .sort((a, b) => b.count - a.count);

    // 4. Cancellation Category / Why Graphical Data (Unique Customers)
    const categoryMap: Record<string, {
      customerCount: number;
      requestCount: number;
      repeatCustomers: number;
      lostMRR: number;
    }> = {};

    cancelledCustomerGroups.forEach(g => {
      const c = g.cancellationCategory?.trim() || 'Unspecified';
      if (!categoryMap[c]) categoryMap[c] = { customerCount: 0, requestCount: 0, repeatCustomers: 0, lostMRR: 0 };
      categoryMap[c].customerCount += 1;
      categoryMap[c].requestCount += g.requestCount;
      if (g.hasMultipleRequests) categoryMap[c].repeatCustomers += 1;
      categoryMap[c].lostMRR += g.mrrLost;
    });

    const categoryChartData = Object.entries(categoryMap)
      .map(([category, data], idx) => ({
        category: category.length > 26 ? `${category.substring(0, 23)}...` : category,
        fullCategory: category,
        count: data.customerCount, // <--- UNIQUE CUSTOMERS!
        customerCount: data.customerCount,
        requestCount: data.requestCount,
        repeatCustomers: data.repeatCustomers,
        lostMRR: Math.round(data.lostMRR),
        color: themeColors[idx % themeColors.length]
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // 5. Saves & Retention Kinds Graphical Data (Unique Customers)
    const saveStrategyMap: Record<string, {
      customerCount: number;
      requestCount: number;
      repeatCustomers: number;
      savedMRR: number;
    }> = {};

    savedCustomerGroups.forEach(g => {
      const strat = normalizeRetentionStrategy(g.saveStrategy) || 'Keep Existing Services & Pricing';
      if (!saveStrategyMap[strat]) saveStrategyMap[strat] = { customerCount: 0, requestCount: 0, repeatCustomers: 0, savedMRR: 0 };
      saveStrategyMap[strat].customerCount += 1;
      saveStrategyMap[strat].requestCount += g.requestCount;
      if (g.hasMultipleRequests) saveStrategyMap[strat].repeatCustomers += 1;
      saveStrategyMap[strat].savedMRR += g.mrrSaved;
    });

    const saveColors = ['#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6'];
    const saveStrategyChartData = Object.entries(saveStrategyMap)
      .map(([strategy, data], idx) => ({
        strategy: strategy.length > 28 ? `${strategy.substring(0, 25)}...` : strategy,
        fullStrategy: strategy,
        count: data.customerCount, // <--- UNIQUE CUSTOMERS!
        customerCount: data.customerCount,
        requestCount: data.requestCount,
        repeatCustomers: data.repeatCustomers,
        savedMRR: Math.round(data.savedMRR),
        color: saveColors[idx % saveColors.length]
      }))
      .sort((a, b) => b.count - a.count);

    // 6. Franchisee Tally Aggregation (Unique Customers)
    const franchiseeMap: Record<string, {
      totalCustomers: number;
      totalRequests: number;
      savedCustomers: number;
      savedRequests: number;
      cancelledCustomers: number;
      cancelledRequests: number;
      trueCustomers: number;
      nonTrueCustomers: number;
      repeatCustomers: number;
      mrrSaved: number;
      mrrLost: number;
    }> = {};

    allFilteredCustomerGroups.forEach(g => {
      const fran = g.franchisee || 'Unassigned';
      if (!franchiseeMap[fran]) {
        franchiseeMap[fran] = {
          totalCustomers: 0,
          totalRequests: 0,
          savedCustomers: 0,
          savedRequests: 0,
          cancelledCustomers: 0,
          cancelledRequests: 0,
          trueCustomers: 0,
          nonTrueCustomers: 0,
          repeatCustomers: 0,
          mrrSaved: 0,
          mrrLost: 0
        };
      }

      franchiseeMap[fran].totalCustomers += 1;
      franchiseeMap[fran].totalRequests += g.requestCount;
      if (g.hasMultipleRequests) franchiseeMap[fran].repeatCustomers += 1;

      if (g.dualType.type === 'CUSTOMER_CANCELLATION' || g.dualType.type === 'TRUE_CANCELLATION') {
        franchiseeMap[fran].trueCustomers += 1;
      } else {
        franchiseeMap[fran].nonTrueCustomers += 1;
      }

      if (g.status === 'Saved') {
        franchiseeMap[fran].savedCustomers += 1;
        franchiseeMap[fran].savedRequests += g.requestCount;
        franchiseeMap[fran].mrrSaved += g.mrrSaved;
      } else {
        franchiseeMap[fran].cancelledCustomers += 1;
        franchiseeMap[fran].cancelledRequests += g.requestCount;
        franchiseeMap[fran].mrrLost += g.mrrLost;
      }
    });

    const franchiseeData = Object.entries(franchiseeMap)
      .map(([name, data]) => ({
        name,
        ...data,
        total: data.totalCustomers, // <--- UNIQUE CUSTOMERS!
        savedCount: data.savedCustomers,
        cancelledCount: data.cancelledCustomers,
        trueCount: data.trueCustomers,
        nonTrueCount: data.nonTrueCustomers,
        mrrSaved: Math.round(data.mrrSaved),
        mrrLost: Math.round(data.mrrLost)
      }))
      .sort((a, b) => b.totalCustomers - a.totalCustomers);

    // 7. Weekly Split Aggregation across filtered period (Unique Customers)
    const weekMap: Record<string, {
      weekLabel: string;
      totalCustomers: number;
      totalRequests: number;
      savedCustomers: number;
      cancelledCustomers: number;
      trueCustomers: number;
      nonTrueCustomers: number;
      repeatCustomers: number;
      mrrSaved: number;
      mrrLost: number;
    }> = {};

    allFilteredCustomerGroups.forEach(g => {
      const dStr = g.primaryRequest.processedAt || g.primaryRequest.requestedDate || g.primaryRequest.cancellationDate;
      let weekKey = 'Unknown';
      let weekLabel = 'Unknown';
      if (dStr) {
        try {
          let dt = parseISO(dStr);
          if (isNaN(dt.getTime())) dt = new Date(dStr);
          if (!isNaN(dt.getTime())) {
            const wStart = startOfWeek(dt, { weekStartsOn: 1 });
            const wEnd = endOfWeek(dt, { weekStartsOn: 1 });
            weekKey = format(wStart, 'yyyy-MM-dd');
            weekLabel = `${format(wStart, 'MMM dd')} - ${format(wEnd, 'MMM dd, yyyy')}`;
          }
        } catch { }
      }

      if (!weekMap[weekKey]) {
        weekMap[weekKey] = {
          weekLabel,
          totalCustomers: 0,
          totalRequests: 0,
          savedCustomers: 0,
          cancelledCustomers: 0,
          trueCustomers: 0,
          nonTrueCustomers: 0,
          repeatCustomers: 0,
          mrrSaved: 0,
          mrrLost: 0
        };
      }

      weekMap[weekKey].totalCustomers += 1;
      weekMap[weekKey].totalRequests += g.requestCount;
      if (g.hasMultipleRequests) weekMap[weekKey].repeatCustomers += 1;

      if (g.dualType.type === 'CUSTOMER_CANCELLATION' || g.dualType.type === 'TRUE_CANCELLATION') {
        weekMap[weekKey].trueCustomers += 1;
      } else {
        weekMap[weekKey].nonTrueCustomers += 1;
      }

      if (g.status === 'Saved') {
        weekMap[weekKey].savedCustomers += 1;
        weekMap[weekKey].mrrSaved += g.mrrSaved;
      } else {
        weekMap[weekKey].cancelledCustomers += 1;
        weekMap[weekKey].mrrLost += g.mrrLost;
      }
    });

    const weeklySplitData = Object.entries(weekMap)
      .map(([key, data]) => ({
        weekKey: key,
        ...data,
        total: data.totalCustomers, // <--- UNIQUE CUSTOMERS!
        savedCount: data.savedCustomers,
        cancelledCount: data.cancelledCustomers,
        trueCount: data.trueCustomers,
        nonTrueCount: data.nonTrueCustomers,
        saveRate: (data.savedCustomers + data.cancelledCustomers) > 0
          ? Math.round((data.savedCustomers / (data.savedCustomers + data.cancelledCustomers)) * 100)
          : 0,
        mrrSaved: Math.round(data.mrrSaved),
        mrrLost: Math.round(data.mrrLost)
      }))
      .sort((a, b) => a.weekKey.localeCompare(b.weekKey));

    return {
      totalRequests,
      uniqueTotalCustomers,
      uniqueCancelledCount,
      uniqueSavedCount,
      repeatCancelledCount,
      repeatSavedCount,
      repeatTotalCustomersCount,
      totalCancelledRequests,
      totalSavedRequests,
      totalAllRequests,
      targetCustomerCount,
      targetRequestCount,
      targetRepeatCount,
      pendingCount: pendingRequests.length,
      savedCount: uniqueSavedCount,
      cancelledCount: uniqueCancelledCount,
      dualCustomerCount,
      dualCustomerRequestCount,
      dualCustomerRepeatCount,
      dualFranchiseeCount,
      dualFranchiseeRequestCount,
      dualFranchiseeRepeatCount,
      dualTrueCount: dualCustomerCount,
      dualNonTrueCount,
      dualNonTrueRequestCount,
      dualNonTrueRepeatCount,
      subEntityCount,
      subEntityRequestCount,
      subRelocationCount,
      subRelocationRequestCount,
      subDatawashCount,
      subDatawashRequestCount,
      dualCustomerMRRLost: Math.round(dualCustomerMRRLost),
      dualFranchiseeMRRLost: Math.round(dualFranchiseeMRRLost),
      dualTrueMRRLost: Math.round(dualCustomerMRRLost),
      dualNonTrueMRRLost: Math.round(dualNonTrueMRRLost),
      saveRate,
      totalMRRSaved: Math.round(totalMRRSaved),
      totalMRRLost: Math.round(totalMRRLost),
      reductionSavesCount,
      reductionSavesRequestCount,
      reductionMRRSaved: Math.round(reductionMRRSaved),
      dualTypePieData,
      themeChartData,
      categoryChartData,
      saveStrategyChartData,
      franchiseeData,
      weeklySplitData,
      savedRequests,
      cancelledRequests,
      serviceChangeRequests,
      noChangeRequests,
      cancelledCustomerGroups,
      savedCustomerGroups,
      serviceChangeCustomerGroups,
      noChangeCustomerGroups,
      allFilteredCustomerGroups,
      uniqueServiceChangeCount,
      uniqueNoChangeCount,
      repeatServiceChangeCount,
      totalServiceChangeRequests,
      netServiceChangeDelta
    };
  }, [filteredRequests, appliedFilters.statusFilter, invoiceMrrMap]);

  // Sorted Customer Groups per Table
  const sortedCancelledGroups = useMemo(() => {
    return sortCustomerGroups(metrics.cancelledCustomerGroups, sortField, sortDirection);
  }, [metrics.cancelledCustomerGroups, sortField, sortDirection]);

  const sortedSavedGroups = useMemo(() => {
    return sortCustomerGroups(metrics.savedCustomerGroups, sortField, sortDirection);
  }, [metrics.savedCustomerGroups, sortField, sortDirection]);

  const sortedServiceChangeGroups = useMemo(() => {
    return sortCustomerGroups(metrics.serviceChangeCustomerGroups, sortField, sortDirection);
  }, [metrics.serviceChangeCustomerGroups, sortField, sortDirection]);

  const sortedNoChangeGroups = useMemo(() => {
    return sortCustomerGroups(metrics.noChangeCustomerGroups, sortField, sortDirection);
  }, [metrics.noChangeCustomerGroups, sortField, sortDirection]);

  const sortedAllGroups = useMemo(() => {
    return sortCustomerGroups(metrics.allFilteredCustomerGroups, sortField, sortDirection);
  }, [metrics.allFilteredCustomerGroups, sortField, sortDirection]);

  const sortedFranchiseeData = useMemo(() => {
    return [...metrics.franchiseeData].sort((a: any, b: any) => {
      let aVal = a[franchiseeSortField] ?? 0;
      let bVal = b[franchiseeSortField] ?? 0;
      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return franchiseeSortDirection === 'asc' ? aVal - bVal : bVal - aVal;
      }
      if (aVal < bVal) return franchiseeSortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return franchiseeSortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [metrics.franchiseeData, franchiseeSortField, franchiseeSortDirection]);

  const sortedWeeklySplitData = useMemo(() => {
    return [...metrics.weeklySplitData].sort((a: any, b: any) => {
      let aVal = a[weeklySortField] ?? 0;
      let bVal = b[weeklySortField] ?? 0;
      if (weeklySortField === 'weekLabel') {
        aVal = a.weekKey || a.weekLabel || '';
        bVal = b.weekKey || b.weekLabel || '';
      }
      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return weeklySortDirection === 'asc' ? aVal - bVal : bVal - aVal;
      }
      if (aVal < bVal) return weeklySortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return weeklySortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [metrics.weeklySplitData, weeklySortField, weeklySortDirection]);

  // Handle Generating AI Summary
  const handleGenerateAISummary = async () => {
    setAiSummaryLoading(true);
    try {
      const res = await fetch('/api/cancellations/ai-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: filteredRequests,
          periodName: appliedFilters.quickDateRange === 'thisMonth' ? 'this month' : appliedFilters.quickDateRange === '7days' ? 'the past 7 days' : 'the filtered period'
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
  const exportToCSV = async () => {
    if (filteredRequests.length === 0) return;
    const grant = exportAccess.getApprovedGrant('Cancellation Reporting CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Cancellation Reporting CSV', `${filteredRequests.length} requests`);
      return;
    }

    // Safety pass: ensure any remaining unassigned requests in the export have their franchisee resolved
    const unassignedInExport = filteredRequests.filter(r => !r.franchisee || r.franchisee === 'Unassigned');
    if (unassignedInExport.length > 0) {
      await batchResolveFranchisees(firestore, unassignedInExport);
      setRequests(prev => [...prev]);
    }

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
      'MRR Source',
      'Credit Memos Deducted ($/mo)',
      'Franchisee EOM?',
      'Commission Save?',
      'Processed By',
      'Processed At',
      'Notes'
    ];

    const rows = filteredRequests.map(r => {
      const dual = getDualCancellationType(r);
      const lostInfo = getLostMRRWithSource(r, invoiceMrrMap);
      const origMRR = lostInfo.amount;
      const savedMRR = r.status === 'Saved' ? (r.savedMRR ?? calculateMRR(r.updatedServices?.length ? r.updatedServices : r.originalServices)) : 0;
      const mrrLost = r.status === 'Cancelled' ? origMRR : 0;
      const mrrSourceLabel = lostInfo.source === 'invoice_net'
        ? `${lostInfo.summary?.monthsFound || 0}-mo Invoice Avg (Net)`
        : lostInfo.source === 'recorded'
          ? 'Recorded MRR'
          : 'Service Estimate';
      const creditMemosDeducted = lostInfo.source === 'invoice_net'
        ? (lostInfo.summary?.avgMonthlyCreditMemo || 0)
        : 0;
      const services = r.updatedServices?.length ? r.updatedServices : r.originalServices;
      const resolvedFranchisee = r.franchisee && r.franchisee !== 'Unassigned' ? r.franchisee : 'Unassigned';

      return [
        `"${resolvedFranchisee.replace(/"/g, '""')}"`,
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
        `"${mrrSourceLabel}"`,
        creditMemosDeducted.toFixed(2),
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
    if (grant) {
      await exportAccess.consumeGrant(grant.id);
    }
  };

  if (!isAuthorized) {
    return <AccessDenied />;
  }

  if (loading) {
    return <FullScreenLoader />;
  }

  const totalActionedCustomers = Math.max(1, metrics.uniqueSavedCount + metrics.uniqueCancelledCount);
  const customerChurnShare = Math.round((metrics.dualCustomerCount / Math.max(1, metrics.targetCustomerCount)) * 100);
  const nonTrueShare = Math.round((metrics.dualNonTrueCount / Math.max(1, metrics.targetCustomerCount)) * 100);
  const commissionSaveShare = metrics.uniqueSavedCount > 0 ? Math.round((metrics.reductionSavesCount / metrics.uniqueSavedCount) * 100) : 0;

  return (
    <div className="p-4 sm:p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen sidebar-nav-theme space-y-5">

      {/* Top Executive Header */}
      <PageHeader
        eyebrow={
          <Badge className="bg-white text-emerald-800 border-emerald-200 font-bold text-xs px-2.5 py-0.5 flex items-center gap-1.5 shadow-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            {metrics.saveRate}% Retention Rate
          </Badge>
        }
        title="Cancellation & Retention Reporting"
        description="Understand why customers cancel, who saves them, and overall retention rates."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setShowCharts(!showCharts)}
              className="bg-white border-slate-200 hover:bg-slate-50 gap-1.5 text-xs font-semibold text-[#095c7b] h-9 cursor-pointer shadow-2xs"
            >
              <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
              {showCharts ? 'Hide Visual Charts' : 'Show Visual Charts'}
            </Button>

            <Button
              variant="outline"
              onClick={fetchRequests}
              disabled={refreshing}
              className="bg-white border-slate-200 hover:bg-slate-50 gap-1.5 text-xs font-medium text-slate-700 h-9 cursor-pointer shadow-2xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#095c7b] ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>

            <Button
              onClick={exportToCSV}
              className="bg-[#095c7b] text-white hover:bg-[#074760] gap-1.5 text-xs shadow-xs font-semibold h-9 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </>
        }
      />

      {/* TOP FILTERS SECTION (POSITIONED ON TOP SO GRAPHS & KPIS REACT INSTANTLY) */}
      <Card className="bg-white/95 backdrop-blur-sm border-slate-200/80 shadow-sm rounded-2xl overflow-hidden">
        <CardHeader className="py-2.5 px-4 bg-slate-50/80 border-b border-slate-100 flex flex-row items-center justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <Filter className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Filters & Cohort Controls</span>
            <Badge variant="outline" className="text-[11px] bg-sky-50 text-[#095c7b] border-sky-200 font-semibold ml-1 tabular-nums">
              {metrics.uniqueTotalCustomers} Customers ({filteredRequests.length} Requests)
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              onReset={resetFilters}
              resetLabel="Reset All Filters"
            />
          </div>
        </CardHeader>
        <CardContent className="p-4 space-y-3">
          {/* Row 1: Primary Dimensions: Franchisee, Cancellation Type, Status, Theme, Category/Why, Save Strategy, Search */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {/* Franchisee Multiselect Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={`text-xs border-slate-200 font-medium justify-between px-3 h-9 gap-1.5 truncate cursor-pointer ${draftFilters.selectedFranchisees.length > 0
                    ? 'bg-sky-50/70 border-sky-300 text-[#095c7b] font-semibold'
                    : 'bg-white text-slate-700'
                    }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Building className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {draftFilters.selectedFranchisees.length === 0
                        ? `Franchisee: All (${availableOptions.franchisees.length})`
                        : draftFilters.selectedFranchisees.length === 1
                          ? `${draftFilters.selectedFranchisees[0]}`
                          : `${draftFilters.selectedFranchisees.length} Franchisees`}
                    </span>
                  </div>
                  {draftFilters.selectedFranchisees.length > 0 && (
                    <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0 bg-sky-100 text-[#095c7b] tabular-nums">
                      {draftFilters.selectedFranchisees.length}
                    </Badge>
                  )}
                  {draftFilters.selectedFranchisees.length > 0 ? (
                    <span
                      title="Clear Franchisee selection"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateDraftFilter('selectedFranchisees', []);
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
                    <Building className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                    Filter Franchisees
                  </span>
                  {draftFilters.selectedFranchisees.length > 0 && (
                    <span className="text-[10px] bg-sky-50 text-[#095c7b] font-bold px-1.5 py-0.5 rounded tabular-nums">
                      {draftFilters.selectedFranchisees.length} selected
                    </span>
                  )}
                </div>

                {/* Search input inside popover */}
                <div className="relative">
                  <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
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
                    className="text-[#095c7b] hover:underline font-semibold cursor-pointer"
                  >
                    Select All ({filteredFranchiseesList.length})
                  </button>
                  <button
                    type="button"
                    onClick={handleClearFilteredFranchisees}
                    className="text-slate-500 hover:text-slate-800 cursor-pointer"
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
                      const isChecked = draftFilters.selectedFranchisees.includes(f);
                      return (
                        <div
                          key={f}
                          onClick={() => {
                            setDraftFilters(prev => ({
                              ...prev,
                              selectedFranchisees: prev.selectedFranchisees.includes(f)
                                ? prev.selectedFranchisees.filter(x => x !== f)
                                : [...prev.selectedFranchisees, f],
                            }));
                          }}
                          className={`flex items-center justify-between p-1.5 rounded cursor-pointer text-xs transition-colors ${isChecked ? 'bg-sky-50/70 font-semibold text-[#095c7b]' : 'hover:bg-slate-100 text-slate-700'
                            }`}
                        >
                          <div className="flex items-center gap-2 truncate">
                            <Checkbox checked={isChecked} />
                            <span className="truncate">{f}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono ml-1 shrink-0 tabular-nums">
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
            <SearchableSelect
              value={draftFilters.cancellationTypeFilter}
              onValueChange={(v) => updateDraftFilter('cancellationTypeFilter', v)}
              placeholder="Type: All Types"
              searchPlaceholder="Search types..."
              options={[
                { value: "all", label: "Type: All Classifications" },
                { value: "CUSTOMER_CANCELLATION", label: "Customer Cancellation Only" },
                { value: "FRANCHISEE", label: "Franchisee Only" },
                { value: "NON_TRUE_CANCELLATION", label: "Entity / Relocation / Datawash" },
                { value: "SUB_ENTITY", label: "— Change of Entity Only" },
                { value: "SUB_RELOCATION", label: "— Relocation Only" },
                { value: "SUB_DATAWASH", label: "— Data Wash Only" },
              ]}
              triggerClassName={`text-xs border-slate-200 font-semibold h-9 ${draftFilters.cancellationTypeFilter !== 'all' ? 'bg-rose-50/80 text-rose-800 border-rose-300' : 'bg-white text-slate-700'
                }`}
            />

            {/* Status Filter */}
            <SearchableSelect
              value={draftFilters.statusFilter}
              onValueChange={(v) => updateDraftFilter('statusFilter', v)}
              placeholder="Status: All"
              searchPlaceholder="Search statuses..."
              options={[
                { value: "all", label: `Status: All Records (${metrics.uniqueTotalCustomers})` },
                { value: "Cancelled", label: `Cancelled Only (${metrics.uniqueCancelledCount})` },
                { value: "Saved", label: `Saved Only (${metrics.uniqueSavedCount})` },
                { value: "Service Change Processed", label: `Service Changes (${metrics.uniqueServiceChangeCount})` },
                { value: "Closed (No Change)", label: `Enquiry / No Change (${metrics.uniqueNoChangeCount})` },
              ]}
              triggerClassName={`text-xs border-slate-200 h-9 ${draftFilters.statusFilter !== 'all' ? 'bg-sky-50/70 text-[#095c7b] border-sky-300 font-semibold' : 'bg-white text-slate-700'
                }`}
            />

            {/* Theme Filter */}
            <SearchableSelect
              value={draftFilters.themeFilter}
              onValueChange={(v) => updateDraftFilter('themeFilter', v)}
              placeholder="Theme: All"
              searchPlaceholder="Search themes..."
              options={[
                { value: "all", label: "Theme: All Themes" },
                ...availableOptions.themes.map(t => ({ value: t, label: t }))
              ]}
              triggerClassName={`text-xs border-slate-200 h-9 ${draftFilters.themeFilter !== 'all' ? 'bg-sky-50/70 text-[#095c7b] border-sky-300 font-semibold' : 'bg-white text-slate-700'
                }`}
            />

            {/* Category / Why Filter */}
            <SearchableSelect
              value={draftFilters.whyFilter}
              onValueChange={(v) => updateDraftFilter('whyFilter', v)}
              placeholder="Category: All"
              searchPlaceholder="Search categories..."
              options={[
                { value: "all", label: "Category: All Whys" },
                ...availableOptions.whys.map(w => ({ value: w, label: w }))
              ]}
              triggerClassName={`text-xs border-slate-200 h-9 ${draftFilters.whyFilter !== 'all' ? 'bg-sky-50/70 text-[#095c7b] border-sky-300 font-semibold' : 'bg-white text-slate-700'
                }`}
            />

            {/* Retention Strategy Filter */}
            <SearchableSelect
              value={draftFilters.strategyFilter}
              onValueChange={(v) => updateDraftFilter('strategyFilter', v)}
              placeholder="Strategy: All"
              searchPlaceholder="Search strategies..."
              options={[
                { value: "all", label: "Strategy: All Saves" },
                ...availableOptions.strategies.map(s => ({ value: s, label: s }))
              ]}
              triggerClassName={`text-xs border-slate-200 h-9 ${draftFilters.strategyFilter !== 'all' ? 'bg-emerald-50/80 text-emerald-800 border-emerald-300 font-semibold' : 'bg-white text-slate-700'
                }`}
            />

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
              <Input
                placeholder="Search company, contact..."
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="pl-8 pr-7 text-xs bg-white border-slate-200 h-9"
              />
              {draftFilters.searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => updateDraftFilter('searchQuery', '')}
                  className="absolute right-2 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Date Filters: Date Requested, Date Processed, Effective Date, Presets & Commission */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 shrink-0">
              <CalendarIcon className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
              Date Filters:
            </span>

            {/* Quick Date Range Preset */}
            <SearchableSelect
              value={draftFilters.quickDateRange}
              onValueChange={handleQuickDateChange}
              placeholder="Preset Range"
              searchPlaceholder="Search presets..."
              options={[
                { value: "thisMonth", label: "This Month" },
                { value: "lastMonth", label: "Last Month" },
                { value: "7days", label: "Last 7 Days" },
                { value: "30days", label: "Last 30 Days" },
                { value: "90days", label: "Last 90 Days" },
                { value: "allTime", label: "All Time" },
              ]}
              triggerClassName="w-[125px] h-8 bg-white border-slate-200 text-xs font-medium"
            />

            {/* Date Basis: Which date field quick presets bind to */}
            <SearchableSelect
              value={draftFilters.dateBasis}
              onValueChange={(val: any) => handleDateBasisChange(val)}
              placeholder="Date Basis"
              searchPlaceholder="Search basis..."
              options={[
                { value: "requested", label: "On: Date Requested" },
                { value: "processed", label: "On: Date Processed" },
                { value: "effective", label: "On: Effective Date" },
                { value: "any", label: "On: Fallback / Any" },
              ]}
              triggerClassName="w-[145px] h-8 bg-white border-slate-200 text-xs font-semibold text-[#095c7b]"
            />

            {/* Date Requested Filter */}
            <div className="w-56">
              <DateRangePicker
                value={draftFilters.requestedDateRange}
                onChange={(r) => updateDraftFilter('requestedDateRange', r)}
                placeholder="Date Requested: Any"
                numberOfMonths={1}
                triggerClassName={`h-8 text-xs ${draftFilters.requestedDateRange?.from
                  ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                  : 'bg-white text-slate-600'
                  }`}
              />
            </div>

            {/* Date Processed Filter */}
            <div className="w-56">
              <DateRangePicker
                value={draftFilters.processedDateRange}
                onChange={(r) => updateDraftFilter('processedDateRange', r)}
                placeholder="Date Processed: Any"
                numberOfMonths={1}
                triggerClassName={`h-8 text-xs ${draftFilters.processedDateRange?.from
                  ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                  : 'bg-white text-slate-600'
                  }`}
              />
            </div>

            {/* Effective Date Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={`h-8 text-xs border-slate-200 gap-1.5 cursor-pointer ${draftFilters.effectiveDateRange?.from
                    ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/40 font-semibold'
                    : 'bg-white text-slate-600'
                    }`}
                >
                  <CalendarDays className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                  {draftFilters.effectiveDateRange?.from ? (
                    <div className="flex items-center gap-1">
                      <span>Effective: {format(draftFilters.effectiveDateRange.from, 'dd MMM')} - {draftFilters.effectiveDateRange.to ? format(draftFilters.effectiveDateRange.to, 'dd MMM yyyy') : format(draftFilters.effectiveDateRange.from, 'dd MMM yyyy')}</span>
                      <X
                        className="h-3 w-3 ml-1 hover:text-rose-600 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateDraftFilter('effectiveDateRange', undefined);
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
                    onClick={() => updateDraftFilter('effectiveDateRange', undefined)}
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
                      updateDraftFilter('effectiveDateRange', { from: startOfMonth(now), to: endOfMonth(now) });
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
                      updateDraftFilter('effectiveDateRange', { from: subDays(now, 30), to: now });
                    }}
                  >
                    Last 30 Days
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px] px-2"
                    onClick={() => updateDraftFilter('effectiveDateRange', undefined)}
                  >
                    All Time
                  </Button>
                </div>
                <CalendarComponent
                  initialFocus
                  mode="range"
                  defaultMonth={draftFilters.effectiveDateRange?.from || new Date()}
                  selected={draftFilters.effectiveDateRange}
                  onSelect={(r) => updateDraftFilter('effectiveDateRange', r)}
                  numberOfMonths={1}
                />
              </PopoverContent>
            </Popover>

            {/* Additional Filter: Multi-Request Customers & Commission Tracked */}
            <div className="flex items-center gap-2.5 ml-auto flex-wrap justify-end">
              {metrics.repeatTotalCustomersCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateDraftFilter('multiRequestOnlyFilter', !draftFilters.multiRequestOnlyFilter)}
                  className={`h-8 text-xs font-semibold gap-1.5 transition-all cursor-pointer ${draftFilters.multiRequestOnlyFilter
                    ? 'bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border-slate-200'
                    }`}
                >
                  <Repeat className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span>Multi-Request Customers</span>
                  <Badge className="bg-amber-200 text-amber-900 text-[10px] px-1.5 py-0 font-bold ml-0.5 tabular-nums">
                    {metrics.repeatTotalCustomersCount}
                  </Badge>
                </Button>
              )}

              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Checkbox
                  id="commissionFilter"
                  checked={draftFilters.commissionOnlyFilter}
                  onCheckedChange={(checked) => updateDraftFilter('commissionOnlyFilter', Boolean(checked))}
                />
                <Label htmlFor="commissionFilter" className="cursor-pointer flex items-center gap-1.5">
                  <Award className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                  Commission-Tracked Only
                </Label>
              </div>
            </div>
          </div>

          {/* Active Filter Badges Row */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 text-xs">
              <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                <Tag className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
                Active Filters:
              </span>

              {/* Franchisee Multiselect Badges */}
              {appliedFilters.selectedFranchisees.length > 0 && (
                <>
                  {appliedFilters.selectedFranchisees.length <= 3 ? (
                    appliedFilters.selectedFranchisees.map(f => (
                      <Badge key={f} variant="secondary" className="bg-sky-50 text-[#095c7b] border border-sky-200 text-[11px] gap-1 px-2 py-0.5 font-semibold">
                        <Building className="h-3 w-3" aria-hidden="true" />
                        {f}
                        <X
                          className="h-3 w-3 cursor-pointer hover:text-rose-600"
                          onClick={() => applyFilters(prev => ({ ...prev, selectedFranchisees: prev.selectedFranchisees.filter(x => x !== f) }))}
                        />
                      </Badge>
                    ))
                  ) : (
                    <Badge variant="secondary" className="bg-sky-50 text-[#095c7b] border border-sky-200 text-[11px] gap-1 px-2 py-0.5 font-semibold">
                      <Building className="h-3 w-3" aria-hidden="true" />
                      Franchisees: {appliedFilters.selectedFranchisees.length} selected
                      <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, selectedFranchisees: [] }))} />
                    </Badge>
                  )}
                </>
              )}

              {/* Multi-Request Customers Badge */}
              {appliedFilters.multiRequestOnlyFilter && (
                <Badge variant="secondary" className="bg-amber-50 text-amber-900 border border-amber-300 text-[11px] gap-1 px-2 py-0.5 font-bold">
                  <Repeat className="h-3 w-3 text-amber-700" aria-hidden="true" />
                  Multi-Request Customers Only ({metrics.repeatTotalCustomersCount})
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, multiRequestOnlyFilter: false }))} />
                </Badge>
              )}

              {/* Cancellation Type Badge */}
              {appliedFilters.cancellationTypeFilter !== 'all' && (
                <Badge variant="secondary" className="bg-rose-50 text-rose-800 border border-rose-200 text-[11px] gap-1.5 px-2 py-0.5 font-bold">
                  <span className={`h-2 w-2 rounded-full ${(appliedFilters.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' || appliedFilters.cancellationTypeFilter === 'TRUE_CANCELLATION') ? 'bg-rose-600' :
                    appliedFilters.cancellationTypeFilter === 'FRANCHISEE' ? 'bg-amber-500' : 'bg-slate-400'
                    }`} aria-hidden="true" />
                  Type: {
                    (appliedFilters.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' || appliedFilters.cancellationTypeFilter === 'TRUE_CANCELLATION') ? 'Customer Cancellation' :
                      appliedFilters.cancellationTypeFilter === 'FRANCHISEE' ? 'Franchisee' :
                        appliedFilters.cancellationTypeFilter === 'NON_TRUE_CANCELLATION' ? 'Entity / Reloc / Wash' :
                          appliedFilters.cancellationTypeFilter === 'SUB_ENTITY' ? 'Entity Change' :
                            appliedFilters.cancellationTypeFilter === 'SUB_RELOCATION' ? 'Relocation' :
                              'Data Wash'
                  }
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, cancellationTypeFilter: 'all' }))} />
                </Badge>
              )}

              {/* Date Requested Badge */}
              {appliedFilters.requestedDateRange?.from && (
                <Badge variant="secondary" className="bg-blue-50 text-blue-800 border border-blue-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Requested: {format(appliedFilters.requestedDateRange.from, 'dd MMM')} - {appliedFilters.requestedDateRange.to ? format(appliedFilters.requestedDateRange.to, 'dd MMM yyyy') : format(appliedFilters.requestedDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, requestedDateRange: undefined }))} />
                </Badge>
              )}

              {/* Date Processed Badge */}
              {appliedFilters.processedDateRange?.from && (
                <Badge variant="secondary" className="bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Processed: {format(appliedFilters.processedDateRange.from, 'dd MMM')} - {appliedFilters.processedDateRange.to ? format(appliedFilters.processedDateRange.to, 'dd MMM yyyy') : format(appliedFilters.processedDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, processedDateRange: undefined }))} />
                </Badge>
              )}

              {/* Effective Date Badge */}
              {appliedFilters.effectiveDateRange?.from && (
                <Badge variant="secondary" className="bg-purple-50 text-purple-800 border border-purple-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Effective: {format(appliedFilters.effectiveDateRange.from, 'dd MMM')} - {appliedFilters.effectiveDateRange.to ? format(appliedFilters.effectiveDateRange.to, 'dd MMM yyyy') : format(appliedFilters.effectiveDateRange.from, 'dd MMM yyyy')}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, effectiveDateRange: undefined }))} />
                </Badge>
              )}

              {/* Search Badge */}
              {appliedFilters.searchQuery.trim() && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Search: &ldquo;{appliedFilters.searchQuery}&rdquo;
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, searchQuery: '' }))} />
                </Badge>
              )}

              {/* Status Badge */}
              {appliedFilters.statusFilter !== 'all' && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Status: {appliedFilters.statusFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, statusFilter: 'all' }))} />
                </Badge>
              )}

              {/* Theme Badge */}
              {appliedFilters.themeFilter !== 'all' && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Theme: {appliedFilters.themeFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, themeFilter: 'all' }))} />
                </Badge>
              )}

              {/* Category / Why Badge */}
              {appliedFilters.whyFilter !== 'all' && (
                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Category: {appliedFilters.whyFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, whyFilter: 'all' }))} />
                </Badge>
              )}

              {/* Retention Strategy Badge */}
              {appliedFilters.strategyFilter !== 'all' && (
                <Badge variant="secondary" className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  Strategy: {appliedFilters.strategyFilter}
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, strategyFilter: 'all' }))} />
                </Badge>
              )}

              {/* Commission Only Badge */}
              {appliedFilters.commissionOnlyFilter && (
                <Badge variant="secondary" className="bg-amber-50 text-amber-900 border border-amber-200 text-[11px] gap-1 px-2 py-0.5 font-medium">
                  <Award className="h-3 w-3 text-amber-700" aria-hidden="true" />
                  Commission Saves Only
                  <X className="h-3 w-3 cursor-pointer hover:text-rose-600" onClick={() => applyFilters(prev => ({ ...prev, commissionOnlyFilter: false }))} />
                </Badge>
              )}

              {/* Clear All Shortcut */}
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] text-slate-400 hover:text-rose-600 font-semibold underline ml-auto cursor-pointer"
              >
                Clear All
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Interactive KPI Banner Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* CUSTOMER CANCELLATION */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() => applyFilters(prev => ({ ...prev, cancellationTypeFilter: prev.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' ? 'all' : 'CUSTOMER_CANCELLATION' }))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applyFilters(prev => ({ ...prev, cancellationTypeFilter: prev.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' ? 'all' : 'CUSTOMER_CANCELLATION' })); } }}
          className={`bg-white/95 backdrop-blur-sm border-l-4 border-l-rose-600 shadow-xs hover:shadow-md transition-all cursor-pointer ${appliedFilters.cancellationTypeFilter === 'CUSTOMER_CANCELLATION' ? 'ring-2 ring-rose-500 border-rose-300 bg-rose-50/30' : 'border-slate-200/80'
            }`}
        >
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Badge className="bg-rose-50 text-rose-800 border-rose-200 font-bold text-[10px] mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5">
                  <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />
                  Customer Cancellation
                </Badge>
                <div className="flex items-baseline gap-1.5">
                  <h3 className="text-2xl font-extrabold text-rose-700 tabular-nums"><AnimatedMetric value={metrics.dualCustomerCount} /></h3>
                  <span className="text-xs font-semibold text-slate-500">Customers</span>
                </div>
              </div>
              <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl shrink-0">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 font-medium tabular-nums">
                Lost MRR: <span className="font-bold text-rose-700">${metrics.dualCustomerMRRLost.toLocaleString()}</span>
                {metrics.dualCustomerRequestCount > metrics.dualCustomerCount && (
                  <span className="ml-1 text-[10px] font-semibold text-amber-800 bg-amber-50 px-1 py-0.2 rounded border border-amber-200">
                    {metrics.dualCustomerRequestCount} reqs
                  </span>
                )}
              </p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
                <div className="bg-rose-600 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `scaleX(${Math.min(100, Math.max(0, customerChurnShare)) / 100})` }} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* NON-TRUE CANCELLATION (ENTITY / RELOCATION / DATAWASH) */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() => applyFilters(prev => ({ ...prev, cancellationTypeFilter: prev.cancellationTypeFilter === 'NON_TRUE_CANCELLATION' ? 'all' : 'NON_TRUE_CANCELLATION' }))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applyFilters(prev => ({ ...prev, cancellationTypeFilter: prev.cancellationTypeFilter === 'NON_TRUE_CANCELLATION' ? 'all' : 'NON_TRUE_CANCELLATION' })); } }}
          className={`bg-white/95 backdrop-blur-sm border-l-4 border-l-slate-600 shadow-xs hover:shadow-md transition-all cursor-pointer ${appliedFilters.cancellationTypeFilter === 'NON_TRUE_CANCELLATION' ? 'ring-2 ring-slate-600 border-slate-300 bg-slate-50/60' : 'border-slate-200/80'
            }`}
        >
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Badge className="bg-slate-100 text-slate-800 border-slate-300 font-bold text-[10px] mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5">
                  <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" />
                  Entity / Reloc / Wash
                </Badge>
                <div className="flex items-baseline gap-1.5">
                  <h3 className="text-2xl font-extrabold text-slate-800 tabular-nums"><AnimatedMetric value={metrics.dualNonTrueCount} /></h3>
                  <span className="text-xs font-semibold text-slate-500">Customers</span>
                </div>
              </div>
              <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl shrink-0">
                <Layers className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 font-medium tabular-nums">
                Entity: <strong>{metrics.subEntityCount}</strong> • Reloc: <strong>{metrics.subRelocationCount}</strong> • Wash: <strong>{metrics.subDatawashCount}</strong>
              </p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
                <div className="bg-slate-500 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `scaleX(${Math.min(100, Math.max(0, nonTrueShare)) / 100})` }} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* TOTAL SAVED REVENUE */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() => applyFilters(prev => ({ ...prev, statusFilter: prev.statusFilter === 'Saved' ? 'all' : 'Saved' }))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applyFilters(prev => ({ ...prev, statusFilter: prev.statusFilter === 'Saved' ? 'all' : 'Saved' })); } }}
          className={`bg-white/95 backdrop-blur-sm border-l-4 border-l-emerald-600 shadow-xs hover:shadow-md transition-all cursor-pointer ${appliedFilters.statusFilter === 'Saved' ? 'ring-2 ring-emerald-600 border-emerald-300 bg-emerald-50/30' : 'border-slate-200/80'
            }`}
        >
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 font-bold text-[10px] mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  Saved Revenue
                </Badge>
                <h3 className="text-2xl font-extrabold text-emerald-700 tabular-nums"><AnimatedMetric value={`$${metrics.totalMRRSaved.toLocaleString()}`} />/mo</h3>
              </div>
              <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl shrink-0">
                <Smile className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 font-medium tabular-nums">
                <strong className="text-emerald-800">{metrics.uniqueSavedCount}</strong> Customers Retained
                {metrics.totalSavedRequests > metrics.uniqueSavedCount && (
                  <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                    ({metrics.totalSavedRequests} reqs)
                  </span>
                )}
              </p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
                <div className="bg-emerald-500 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `scaleX(${Math.min(100, Math.max(0, Number(metrics.saveRate) || 0)) / 100})` }} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* COMMISSION SAVED REDUCTIONS */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() => applyFilters(prev => ({ ...prev, commissionOnlyFilter: !prev.commissionOnlyFilter }))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applyFilters(prev => ({ ...prev, commissionOnlyFilter: !prev.commissionOnlyFilter })); } }}
          className={`bg-white/95 backdrop-blur-sm border-l-4 border-l-amber-500 shadow-xs hover:shadow-md transition-all cursor-pointer ${appliedFilters.commissionOnlyFilter ? 'ring-2 ring-amber-500 border-amber-300 bg-amber-50/30' : 'border-slate-200/80'
            }`}
        >
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Badge className="bg-amber-50 text-amber-900 border-amber-200 font-bold text-[10px] mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5">
                  <Award className="h-3 w-3 text-amber-600" aria-hidden="true" />
                  Commission Saves
                </Badge>
                <div className="flex items-baseline gap-1.5">
                  <h3 className="text-2xl font-extrabold text-amber-800 tabular-nums"><AnimatedMetric value={metrics.reductionSavesCount} /></h3>
                  <span className="text-xs font-semibold text-slate-500">Customers</span>
                </div>
              </div>
              <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl shrink-0">
                <Award className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 font-medium tabular-nums">
                Saved: <span className="font-bold text-amber-800">${metrics.reductionMRRSaved.toLocaleString()}/mo</span>
              </p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
                <div className="bg-amber-500 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `scaleX(${Math.min(100, Math.max(0, commissionSaveShare)) / 100})` }} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* SAVE RATE */}
        <Card className="bg-white/95 backdrop-blur-sm border-slate-200/80 border-l-4 border-l-[#095c7b] shadow-xs hover:shadow-md transition-all">
          <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Badge className="bg-sky-50 text-[#095c7b] border-sky-200 font-bold text-[10px] mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5">
                  <TrendingUp className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
                  Retention Rate
                </Badge>
                <h3 className="text-2xl font-extrabold text-[#095c7b] tabular-nums"><AnimatedMetric value={`${metrics.saveRate}%`} /></h3>
              </div>
              <div className="p-2.5 bg-sky-50 text-[#095c7b] rounded-xl shrink-0">
                <TrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-600 font-medium tabular-nums">
                <strong>{metrics.uniqueSavedCount}</strong> Saved / <strong>{totalActionedCustomers}</strong> Actioned
              </p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
                <div className="bg-[#095c7b] w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `scaleX(${Math.min(100, Math.max(0, Number(metrics.saveRate) || 0)) / 100})` }} />
              </div>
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
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="text-[11px] bg-slate-50 font-bold text-slate-800">
                    {metrics.targetCustomerCount} Unique Customers
                  </Badge>
                  {metrics.targetRequestCount > metrics.targetCustomerCount && (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 font-semibold gap-1">
                      <Repeat className="h-3 w-3 text-amber-600" />
                      {metrics.targetRequestCount} Requests
                    </Badge>
                  )}
                </div>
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
                      formatter={(val: any, name: any, item: any) => {
                        const reqCount = item?.payload?.requests || val;
                        const repeatCount = item?.payload?.repeatCount || 0;
                        const mrr = item?.payload?.mrr || 0;
                        const reqInfo = reqCount > val
                          ? ` (${reqCount} requests • ${repeatCount} multi-request)`
                          : ` (${reqCount} request${reqCount > 1 ? 's' : ''})`;
                        return [
                          `${val} unique customers${reqInfo} • $${mrr.toLocaleString()} Lost MRR`,
                          name
                        ];
                      }}
                    />
                    <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Sub-breakdown Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t border-slate-100 text-xs">
                <div className="bg-rose-50/80 p-2 rounded-lg border border-rose-100 text-center">
                  <div className="text-[10px] text-rose-700 font-semibold inline-flex items-center justify-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />
                    Customer
                  </div>
                  <div className="font-extrabold text-rose-800 text-sm tabular-nums">
                    {metrics.dualCustomerCount} <span className="text-[10px] font-normal text-rose-600">Cust</span>
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">${metrics.dualCustomerMRRLost.toLocaleString()}</div>
                  {metrics.dualCustomerRequestCount > metrics.dualCustomerCount && (
                    <div className="text-[9px] font-bold text-amber-700 mt-0.5 tabular-nums">
                      {metrics.dualCustomerRequestCount} reqs ({metrics.dualCustomerRepeatCount} multi)
                    </div>
                  )}
                </div>
                <div className="bg-amber-50/80 p-2 rounded-lg border border-amber-100 text-center">
                  <div className="text-[10px] text-amber-800 font-semibold inline-flex items-center justify-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                    Franchisee
                  </div>
                  <div className="font-extrabold text-amber-900 text-sm tabular-nums">
                    {metrics.dualFranchiseeCount} <span className="text-[10px] font-normal text-amber-700">Cust</span>
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">${metrics.dualFranchiseeMRRLost.toLocaleString()}</div>
                  {metrics.dualFranchiseeRequestCount > metrics.dualFranchiseeCount && (
                    <div className="text-[9px] font-bold text-amber-700 mt-0.5 tabular-nums">
                      {metrics.dualFranchiseeRequestCount} requests
                    </div>
                  )}
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold inline-flex items-center justify-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                    Entity Change
                  </div>
                  <div className="font-extrabold text-slate-800 text-sm tabular-nums">
                    {metrics.subEntityCount} <span className="text-[10px] font-normal text-slate-500">Cust</span>
                  </div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                  {metrics.subEntityRequestCount > metrics.subEntityCount && (
                    <div className="text-[9px] font-bold text-slate-600 mt-0.5 tabular-nums">
                      {metrics.subEntityRequestCount} requests
                    </div>
                  )}
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold inline-flex items-center justify-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                    Relocation
                  </div>
                  <div className="font-extrabold text-slate-800 text-sm tabular-nums">
                    {metrics.subRelocationCount} <span className="text-[10px] font-normal text-slate-500">Cust</span>
                  </div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                  {metrics.subRelocationRequestCount > metrics.subRelocationCount && (
                    <div className="text-[9px] font-bold text-slate-600 mt-0.5 tabular-nums">
                      {metrics.subRelocationRequestCount} requests
                    </div>
                  )}
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-200 text-center">
                  <div className="text-[10px] text-slate-600 font-semibold inline-flex items-center justify-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                    Data Wash
                  </div>
                  <div className="font-extrabold text-slate-800 text-sm tabular-nums">
                    {metrics.subDatawashCount} <span className="text-[10px] font-normal text-slate-500">Cust</span>
                  </div>
                  <div className="text-[10px] text-slate-500">Non-True</div>
                  {metrics.subDatawashRequestCount > metrics.subDatawashCount && (
                    <div className="text-[9px] font-bold text-slate-600 mt-0.5 tabular-nums">
                      {metrics.subDatawashRequestCount} requests
                    </div>
                  )}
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
                        formatter={(val: any, _name: any, item: any) => {
                          const reqs = item?.payload?.requests || val;
                          const reqInfo = reqs > val ? ` (${reqs} requests)` : '';
                          return [
                            `${val} customers${reqInfo} (+${(item?.payload?.savedMRR || 0).toLocaleString()} Retained MRR)`,
                            item?.payload?.fullStrategy || 'Strategy'
                          ];
                        }}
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
                <span className="font-medium">
                  Total Saved Accounts: <strong className="text-slate-800">{metrics.uniqueSavedCount}</strong>
                  {metrics.totalSavedRequests > metrics.uniqueSavedCount && (
                    <span className="text-slate-500 ml-1">({metrics.totalSavedRequests} requests)</span>
                  )}
                </span>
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
                      formatter={(val: any, _name: any, item: any) => {
                        const reqs = item?.payload?.requests || val;
                        const reqInfo = reqs > val ? ` (${reqs} requests)` : '';
                        return [
                          `${val} customers${reqInfo} ($${(item?.payload?.lostMRR || 0).toLocaleString()} Lost MRR)`,
                          item?.payload?.fullTheme || 'Theme'
                        ];
                      }}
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
                Top drivers: {metrics.themeChartData.slice(0, 3).map(t => `${t.fullTheme} (${t.count} cust${t.requestCount > t.count ? ` / ${t.requestCount} reqs` : ''})`).join(', ') || 'N/A'}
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
                      formatter={(val: any, _name: any, item: any) => {
                        const reqs = item?.payload?.requests || val;
                        const reqInfo = reqs > val ? ` (${reqs} requests)` : '';
                        return [
                          `${val} customers${reqInfo} ($${(item?.payload?.lostMRR || 0).toLocaleString()} Lost MRR)`,
                          item?.payload?.fullCategory || 'Category'
                        ];
                      }}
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
            <ShieldAlert className="h-3.5 w-3.5 text-rose-300" /> Cancelled Customers ({metrics.uniqueCancelledCount})
          </TabsTrigger>
          <TabsTrigger value="saves" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <Smile className="h-3.5 w-3.5 text-emerald-300" /> Saved Companies ({metrics.uniqueSavedCount})
          </TabsTrigger>
          <TabsTrigger value="service-changes" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <RefreshCw className="h-3.5 w-3.5 text-sky-300" /> Service Changes Processed ({metrics.uniqueServiceChangeCount})
          </TabsTrigger>
          <TabsTrigger value="no-change" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2 flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 text-slate-300" /> Enquiry / No Change ({metrics.uniqueNoChangeCount})
          </TabsTrigger>
          <TabsTrigger value="all" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white text-xs font-bold px-4 py-2">
            All Records ({metrics.uniqueTotalCustomers})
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
                  List of Cancelled Customers ({metrics.uniqueCancelledCount})
                  {metrics.totalCancelledRequests > metrics.uniqueCancelledCount && (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 font-semibold gap-1 ml-1">
                      <Repeat className="h-3 w-3 text-amber-600" />
                      {metrics.totalCancelledRequests} Total Requests
                    </Badge>
                  )}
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
                    <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Request Created</SortableHeader>
                    <SortableHeader field="processedAt" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Processed</SortableHeader>
                    <SortableHeader field="effectiveDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Effective Date</SortableHeader>
                    <SortableHeader field="franchisee" currentField={sortField} direction={sortDirection} onSort={handleSort}>Franchisee</SortableHeader>
                    <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort}>Company & Contact</SortableHeader>
                    <SortableHeader field="cancellationType" currentField={sortField} direction={sortDirection} onSort={handleSort}>Cancellation Type</SortableHeader>
                    <SortableHeader field="cancellationTheme" currentField={sortField} direction={sortDirection} onSort={handleSort}>Theme & Category</SortableHeader>
                    <SortableHeader field="cancellationReason" currentField={sortField} direction={sortDirection} onSort={handleSort}>Reason Code</SortableHeader>
                    <SortableHeader field="revenue" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-right">Lost MRR ($)</SortableHeader>
                    <SortableHeader field="status" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-center">Status</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedCancelledGroups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-12 text-slate-400 italic text-sm">
                        No cancelled customer records match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedCancelledGroups.map(group => {
                      const req = group.primaryRequest;
                      const dual = group.dualType;
                      const mrrLost = group.mrrLost;
                      const currentType = normalizeCancellationType(group.effectiveCancellationType, group.dualType);
                      const badgeClass = getCancellationTypeBadgeClass(currentType);

                      return (
                        <TableRow key={group.customerKey} className="hover:bg-slate-50/80 transition-colors">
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
                            {group.franchisee && group.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {group.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>

                          {/* Company & Contact */}
                          <TableCell className="text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={`/companies/${group.leadId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                              >
                                {group.companyName}
                                <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                              </a>
                              {group.hasMultipleRequests && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded text-[10px] font-bold cursor-pointer transition-colors shadow-2xs"
                                      title="Click to view all requests submitted by this customer"
                                    >
                                      <Repeat className="h-2.5 w-2.5 text-amber-700" />
                                      {group.requestCount}x Requests
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-80 p-3 space-y-2.5 z-[70] shadow-lg border-amber-200" align="start">
                                    <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
                                      <div className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
                                        <Repeat className="h-3.5 w-3.5 text-amber-700" />
                                        Customer Request History ({group.requestCount})
                                      </div>
                                      <span className="text-[10px] font-medium text-slate-500">
                                        {group.companyName}
                                      </span>
                                    </div>
                                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                      {group.requests.map((r, idx) => (
                                        <div key={r.id || idx} className="p-2 bg-amber-50/60 rounded-md border border-amber-100/80 text-[11px] space-y-1">
                                          <div className="flex items-center justify-between font-semibold">
                                            <span className="text-slate-700">
                                              #{idx + 1} • {safeFormatDate(r.requestedDate || r.createdAt, 'dd MMM yyyy')}
                                            </span>
                                            <Badge className={`text-[10px] px-1.5 py-0 ${r.status === 'Cancelled' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>
                                              {r.status}
                                            </Badge>
                                          </div>
                                          <div className="text-slate-600 flex justify-between">
                                            <span>Type: <strong>{getEffectiveCancellationType(r)}</strong></span>
                                            <span className="text-rose-700 font-semibold">-${getLostMRR(r, invoiceMrrMap).toFixed(2)}/mo</span>
                                          </div>
                                          {r.cancellationTheme && (
                                            <div className="text-slate-500 text-[10px] truncate" title={r.cancellationTheme}>
                                              Theme: {r.cancellationTheme}
                                            </div>
                                          )}
                                          {r.notes && (
                                            <div className="text-slate-500 text-[10px] italic truncate" title={r.notes}>
                                              "{r.notes}"
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                              {group.contactName || 'No contact specified'} {group.contactEmail ? `(${group.contactEmail})` : ''}
                            </div>
                          </TableCell>

                          {/* Cancellation Type Selector */}
                          <TableCell className="text-xs whitespace-nowrap">
                            <Select
                              value={currentType}
                              onValueChange={(val) => handleUpdateCancellationType(req.id, val)}
                            >
                              <SelectTrigger
                                className={`h-7 w-[145px] text-[11px] font-bold px-2 py-0 border ${badgeClass} rounded-md shadow-2xs focus:ring-1 focus:ring-[#095c7b] cursor-pointer`}
                                title="Click to change cancellation type"
                              >
                                <SelectValue placeholder={currentType}>
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className={`h-2 w-2 rounded-full shrink-0 ${currentType === 'Customer' ? 'bg-rose-600' :
                                      currentType === 'Franchisee' ? 'bg-amber-500' :
                                        'bg-slate-400'
                                      }`} aria-hidden="true" />
                                    {currentType}
                                  </span>
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent align="start">
                                {CANCELLATION_TYPE_OPTIONS.map(opt => (
                                  <SelectItem key={opt.value} value={opt.value} className="text-xs font-semibold">
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className={`h-2 w-2 rounded-full shrink-0 ${opt.value === 'Customer' ? 'bg-rose-600' :
                                        opt.value === 'Franchisee' ? 'bg-amber-500' :
                                          'bg-slate-400'
                                        }`} aria-hidden="true" />
                                      {opt.value}
                                    </span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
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

                          {/* Revenue Impact */}
                          <TableCell className="text-xs text-right whitespace-nowrap">
                            <LostMrrCell
                              mrrLost={mrrLost}
                              source={group.lostMrrSource}
                              summary={group.invoiceSummary}
                              companyName={group.companyName}
                              loading={invoiceMrrLoading}
                            />
                          </TableCell>

                          {/* Status & Manage */}
                          <TableCell className="text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <Badge className="bg-rose-600 text-white text-[11px]">
                                {group.status}
                              </Badge>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setManageTarget({ req, status: 'Cancelled' })}
                                title="Edit cancellation date, reason, AI Retention Coach, or mark as Saved"
                                aria-label={`Manage cancellation for ${group.companyName}`}
                                className="h-7 w-7 text-slate-500 hover:text-[#095c7b] hover:bg-sky-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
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
                  List of Saved Companies & Retention Changes ({metrics.uniqueSavedCount})
                  {metrics.totalSavedRequests > metrics.uniqueSavedCount && (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 font-semibold gap-1 ml-1">
                      <Repeat className="h-3 w-3 text-amber-600" />
                      {metrics.totalSavedRequests} Total Requests
                    </Badge>
                  )}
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
                    <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Request Created</SortableHeader>
                    <SortableHeader field="processedAt" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Processed</SortableHeader>
                    <SortableHeader field="effectiveDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Effective</SortableHeader>
                    <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort}>Company Name</SortableHeader>
                    <SortableHeader field="franchisee" currentField={sortField} direction={sortDirection} onSort={handleSort}>Franchisee</SortableHeader>
                    <SortableHeader field="saveStrategy" currentField={sortField} direction={sortDirection} onSort={handleSort}>Retention Strategy</SortableHeader>
                    <SortableHeader field="newRate" currentField={sortField} direction={sortDirection} onSort={handleSort}>New Service Rate</SortableHeader>
                    <SortableHeader field="newFrequency" currentField={sortField} direction={sortDirection} onSort={handleSort}>New Frequency</SortableHeader>
                    <SortableHeader field="revenue" currentField={sortField} direction={sortDirection} onSort={handleSort}>New MRR vs Old MRR</SortableHeader>
                    <SortableHeader field="commission" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-center">Commission Save?</SortableHeader>
                    <SortableHeader field="processedBy" currentField={sortField} direction={sortDirection} onSort={handleSort}>Processed By</SortableHeader>
                    <SortableHeader field="notes" currentField={sortField} direction={sortDirection} onSort={handleSort}>Notes</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedSavedGroups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-12 text-slate-400 italic text-sm">
                        No saved customer records found in the selected date range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedSavedGroups.map(group => {
                      const r = group.primaryRequest;
                      const oldMRR = getLostMRR(r) || r.originalMRR || calculateMRR(r.originalServices);
                      const newMRR = group.mrrSaved || getSavedMRR(r);
                      const diff = newMRR - oldMRR;
                      const activeServices = r.updatedServices && r.updatedServices.length > 0 ? r.updatedServices : r.originalServices;

                      return (
                        <TableRow key={group.customerKey} className="hover:bg-slate-50/80 transition-colors">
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

                          {/* Company Name & Multi-request Popover */}
                          <TableCell className="text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={`/companies/${group.leadId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                              >
                                {group.companyName}
                                <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                              </a>
                              {group.hasMultipleRequests && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded text-[10px] font-bold cursor-pointer transition-colors shadow-2xs"
                                      title="Click to view all requests submitted by this customer"
                                    >
                                      <Repeat className="h-2.5 w-2.5 text-amber-700" />
                                      {group.requestCount}x Requests
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-80 p-3 space-y-2.5 z-[70] shadow-lg border-amber-200" align="start">
                                    <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
                                      <div className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
                                        <Repeat className="h-3.5 w-3.5 text-amber-700" />
                                        Customer Request History ({group.requestCount})
                                      </div>
                                      <span className="text-[10px] font-medium text-slate-500">
                                        {group.companyName}
                                      </span>
                                    </div>
                                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                      {group.requests.map((reqItem, idx) => (
                                        <div key={reqItem.id || idx} className="p-2 bg-amber-50/60 rounded-md border border-amber-100/80 text-[11px] space-y-1">
                                          <div className="flex items-center justify-between font-semibold">
                                            <span className="text-slate-700">
                                              #{idx + 1} • {safeFormatDate(reqItem.requestedDate || reqItem.createdAt, 'dd MMM yyyy')}
                                            </span>
                                            <Badge className="bg-emerald-600 text-white text-[10px] px-1.5 py-0">
                                              {reqItem.status}
                                            </Badge>
                                          </div>
                                          <div className="text-slate-600 flex justify-between">
                                            <span>Strategy: <strong>{normalizeRetentionStrategy(reqItem.saveStrategy) || 'Save'}</strong></span>
                                            <span className="text-emerald-700 font-semibold">+${getSavedMRR(reqItem).toFixed(2)}/mo</span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                              {group.contactName || ''} {group.contactEmail ? `(${group.contactEmail})` : ''}
                            </div>
                          </TableCell>

                          {/* Franchisee */}
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {group.franchisee && group.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {group.franchisee}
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
                            {group.requests.some(req => req.isReductionTurnedCancellation) ? (
                              <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-bold text-[10px] inline-flex items-center gap-1">
                                <Award className="h-3 w-3 text-amber-700" aria-hidden="true" />
                                Commission Save
                              </Badge>
                            ) : (
                              <span className="text-slate-400 text-[11px]">Standard</span>
                            )}
                          </TableCell>

                          {/* Processed By */}
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {r.processedBy || 'CS Team'}
                          </TableCell>

                          {/* Notes & Manage */}
                          <TableCell className="text-xs text-slate-500 max-w-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate" title={r.notes || ''}>
                                {r.notes || 'No additional notes'}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setManageTarget({ req: r, status: 'Saved' })}
                                title="Switch Saved customer back to Cancelled"
                                aria-label={`Manage outcome for ${group.companyName}`}
                                className="h-7 w-7 shrink-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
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

        {/* TAB 3: PROCESSED SERVICE CHANGES TABLE */}
        <TabsContent value="service-changes" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-xs overflow-hidden">
            <CardHeader className="py-3.5 px-4 bg-sky-50/50 border-b border-sky-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-sky-900 flex items-center gap-2">
                  <RefreshCw className="h-4 w-4 text-sky-700" />
                  List of Processed Service Changes ({metrics.uniqueServiceChangeCount})
                  {metrics.totalServiceChangeRequests > metrics.uniqueServiceChangeCount && (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 font-semibold gap-1 ml-1">
                      <Repeat className="h-3 w-3 text-amber-600" />
                      {metrics.totalServiceChangeRequests} Total Requests
                    </Badge>
                  )}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Listing of customer leads and companies with completed or scheduled service changes and adjustments.
                </CardDescription>
              </div>
              <Badge className={metrics.netServiceChangeDelta >= 0 ? "bg-emerald-100 text-emerald-800 border-emerald-300 font-bold" : "bg-amber-100 text-amber-800 border-amber-300 font-bold"}>
                {metrics.netServiceChangeDelta >= 0 ? `+$${metrics.netServiceChangeDelta.toFixed(2)}/mo Net Impact` : `-$${Math.abs(metrics.netServiceChangeDelta).toFixed(2)}/mo Net Impact`}
              </Badge>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Request Created</SortableHeader>
                    <SortableHeader field="processedAt" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Processed</SortableHeader>
                    <SortableHeader field="effectiveDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Effective Date</SortableHeader>
                    <SortableHeader field="franchisee" currentField={sortField} direction={sortDirection} onSort={handleSort}>Franchisee</SortableHeader>
                    <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort}>Company & Contact</SortableHeader>
                    <SortableHeader field="cancellationType" currentField={sortField} direction={sortDirection} onSort={handleSort}>Classification Type</SortableHeader>
                    <SortableHeader field="cancellationTheme" currentField={sortField} direction={sortDirection} onSort={handleSort}>Theme & Category</SortableHeader>
                    <SortableHeader field="cancellationReason" currentField={sortField} direction={sortDirection} onSort={handleSort}>Reason Code</SortableHeader>
                    <SortableHeader field="revenue" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-right">Revenue Impact</SortableHeader>
                    <SortableHeader field="status" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-center">Status</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedServiceChangeGroups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-12 text-slate-400 italic text-sm">
                        No processed service changes match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedServiceChangeGroups.map(group => {
                      const req = group.primaryRequest;
                      const delta = group.mrrDelta ?? (req.mrrDelta ?? 0);
                      const currentType = normalizeCancellationType(group.effectiveCancellationType, group.dualType);
                      const badgeClass = getCancellationTypeBadgeClass(currentType);

                      return (
                        <TableRow key={group.customerKey} className="hover:bg-slate-50/80 transition-colors">
                          <TableCell className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {safeFormatDate(req.requestedDate || (req as any).createdAt, 'dd MMM yyyy')}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(req.processedAt || req.savedDate, 'dd MMM yyyy', 'N/A')}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-800 whitespace-nowrap">
                            {safeFormatDate(req.effectiveDate || req.trueServiceCancellationDate, 'dd MMM yyyy')}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {group.franchisee && group.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {group.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={`/companies/${group.leadId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                              >
                                {group.companyName}
                                <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                              </a>
                              {group.hasMultipleRequests && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded text-[10px] font-bold cursor-pointer transition-colors shadow-2xs"
                                      title="Click to view all requests submitted by this customer"
                                    >
                                      <Repeat className="h-2.5 w-2.5 text-amber-700" />
                                      {group.requestCount}x Requests
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-80 p-3 space-y-2.5 z-[70] shadow-lg border-amber-200" align="start">
                                    <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
                                      <div className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
                                        <Repeat className="h-3.5 w-3.5 text-amber-700" />
                                        Request History ({group.requestCount} Submissions)
                                      </div>
                                    </div>
                                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                      {group.requests.map((r, idx) => (
                                        <div key={r.id || idx} className="text-[11px] p-2 bg-slate-50 rounded border border-slate-200 space-y-1">
                                          <div className="flex items-center justify-between text-slate-600 font-medium">
                                            <span>Req #{idx + 1}: {safeFormatDate(r.requestedDate || (r as any).createdAt, 'dd MMM yyyy')}</span>
                                            <Badge className="text-[10px] px-1.5 py-0 bg-sky-700 text-white">
                                              Service Change Processed
                                            </Badge>
                                          </div>
                                          <div className="text-slate-500 text-[10px]">
                                            Eff: {safeFormatDate(r.effectiveDate || r.trueServiceCancellationDate, 'dd MMM yyyy')} | Theme: {r.cancellationTheme || 'Service Change'}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                              {group.contactName || 'Primary Contact'}
                              {group.contactEmail ? ` (${group.contactEmail})` : ''}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge variant="outline" className={`${badgeClass} text-[11px]`}>
                              {currentType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            <div className="font-semibold text-slate-800">{req.cancellationTheme || 'Service Change'}</div>
                            <div className="text-[11px] text-slate-500">{req.cancellationCategory || req.cancellationWhy || 'N/A'}</div>
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-700">
                            <Badge variant="outline" className="bg-slate-50 text-slate-700 text-[11px]">
                              {req.cancellationReason || 'Other'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-right font-bold whitespace-nowrap">
                            {delta > 0 ? (
                              <span className="text-emerald-700">+${delta.toFixed(2)}/mo</span>
                            ) : delta < 0 ? (
                              <span className="text-amber-700">-${Math.abs(delta).toFixed(2)}/mo</span>
                            ) : (
                              <span className="text-slate-500">$0.00/mo</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className="bg-sky-700 text-white font-medium text-[11px]">
                              Service Change Processed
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

        {/* TAB 3B: ENQUIRY / NO CHANGE */}
        <TabsContent value="no-change" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-xs overflow-hidden">
            <CardHeader className="py-3.5 px-4 bg-slate-50/70 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-slate-600" />
                  Enquiry Answered — Closed (No Change) ({metrics.uniqueNoChangeCount})
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  CS Requests answered as enquiries with no service, rate, or cancellation changes (excluded from Saved &amp; Cancelled counts).
                </CardDescription>
              </div>
              <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 font-bold">
                $0.00 MRR Impact
              </Badge>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Request Created</SortableHeader>
                    <SortableHeader field="processedAt" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Processed</SortableHeader>
                    <SortableHeader field="franchisee" currentField={sortField} direction={sortDirection} onSort={handleSort}>Franchisee</SortableHeader>
                    <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort}>Company &amp; Contact</SortableHeader>
                    <TableHead className="text-xs font-semibold text-slate-700">Processed By</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Resolution Notes</TableHead>
                    <SortableHeader field="status" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-center">Status</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedNoChangeGroups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12 text-slate-400 italic text-sm">
                        No Enquiry / Closed (No Change) records match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedNoChangeGroups.map((group) => {
                      const req = group.primaryRequest;
                      return (
                        <TableRow key={group.customerKey} className="hover:bg-slate-50/80 transition-colors">
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(req.requestedDate || (req as any).createdAt, 'dd MMM yyyy')}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {safeFormatDate(req.processedAt, 'dd MMM yyyy', 'N/A')}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-slate-700 whitespace-nowrap">
                            {group.franchisee}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-bold text-slate-900">{group.companyName}</div>
                            {group.contactName && <div className="text-[11px] text-slate-500">{group.contactName}</div>}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {req.processedBy || 'Customer Success'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 max-w-md">
                            <div className="line-clamp-2" title={req.notes || ''}>{req.notes || '—'}</div>
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className={formatStatusBadge(group.status).badgeClass}>
                              {formatStatusBadge(group.status).label}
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

        {/* TAB 4: ALL RECORDS (OVERVIEW) */}
        <TabsContent value="all" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-xs overflow-hidden">
            <CardHeader className="py-3 px-4 bg-slate-50/70 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-slate-800">
                  All Cancellation & Save Records ({metrics.uniqueTotalCustomers} Customers)
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Complete dataset of all customer accounts ({filteredRequests.length} total requests)
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Request Created</SortableHeader>
                    <SortableHeader field="processedAt" currentField={sortField} direction={sortDirection} onSort={handleSort}>Date Processed</SortableHeader>
                    <SortableHeader field="effectiveDate" currentField={sortField} direction={sortDirection} onSort={handleSort}>Effective Date</SortableHeader>
                    <SortableHeader field="franchisee" currentField={sortField} direction={sortDirection} onSort={handleSort}>Franchisee</SortableHeader>
                    <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort}>Company & Contact</SortableHeader>
                    <SortableHeader field="cancellationType" currentField={sortField} direction={sortDirection} onSort={handleSort}>Classification Type</SortableHeader>
                    <SortableHeader field="cancellationTheme" currentField={sortField} direction={sortDirection} onSort={handleSort}>Theme & Category</SortableHeader>
                    <SortableHeader field="cancellationReason" currentField={sortField} direction={sortDirection} onSort={handleSort}>Reason Code</SortableHeader>
                    <SortableHeader field="revenue" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-right">Revenue Impact</SortableHeader>
                    <SortableHeader field="status" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-center">Status</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedAllGroups.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-12 text-slate-400 italic text-sm">
                        No cancellation records match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedAllGroups.map(group => {
                      const req = group.primaryRequest;
                      const dual = group.dualType;
                      const mrrLost = group.mrrLost;
                      const mrrSaved = group.mrrSaved;
                      const currentType = normalizeCancellationType(group.effectiveCancellationType, group.dualType);
                      const badgeClass = getCancellationTypeBadgeClass(currentType);

                      return (
                        <TableRow key={group.customerKey} className="hover:bg-slate-50/80 transition-colors">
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
                            {group.franchisee && group.franchisee !== 'Unassigned' ? (
                              <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200 font-semibold text-[11px]">
                                {group.franchisee}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={`/companies/${group.leadId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                              >
                                {group.companyName}
                                <ExternalLink className="h-3 w-3 text-slate-400 opacity-60" />
                              </a>
                              {group.hasMultipleRequests && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded text-[10px] font-bold cursor-pointer transition-colors shadow-2xs"
                                      title="Click to view all requests submitted by this customer"
                                    >
                                      <Repeat className="h-2.5 w-2.5 text-amber-700" />
                                      {group.requestCount}x Requests
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-80 p-3 space-y-2.5 z-[70] shadow-lg border-amber-200" align="start">
                                    <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
                                      <div className="font-bold text-xs text-amber-900 flex items-center gap-1.5">
                                        <Repeat className="h-3.5 w-3.5 text-amber-700" />
                                        Customer Request History ({group.requestCount})
                                      </div>
                                      <span className="text-[10px] font-medium text-slate-500">
                                        {group.companyName}
                                      </span>
                                    </div>
                                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                      {group.requests.map((r, idx) => (
                                        <div key={r.id || idx} className="p-2 bg-amber-50/60 rounded-md border border-amber-100/80 text-[11px] space-y-1">
                                          <div className="flex items-center justify-between font-semibold">
                                            <span className="text-slate-700">
                                              #{idx + 1} • {safeFormatDate(r.requestedDate || r.createdAt, 'dd MMM yyyy')}
                                            </span>
                                            <Badge className={`text-[10px] px-1.5 py-0 ${r.status === 'Cancelled' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>
                                              {r.status}
                                            </Badge>
                                          </div>
                                          <div className="text-slate-600 flex justify-between">
                                            <span>Type: <strong>{getEffectiveCancellationType(r)}</strong></span>
                                            {r.status === 'Saved' ? (
                                              <span className="text-emerald-700 font-semibold">+${getSavedMRR(r).toFixed(2)}/mo</span>
                                            ) : (
                                              <span className="text-rose-700 font-semibold">-${getLostMRR(r, invoiceMrrMap).toFixed(2)}/mo</span>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                              {group.contactName} {group.contactEmail ? `(${group.contactEmail})` : ''}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge className={`${badgeClass} text-[11px] px-2 py-0.5`}>
                              {currentType}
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
                            {group.status === 'Saved' ? (
                              <span className="text-emerald-700">+${mrrSaved.toFixed(2)}/mo</span>
                            ) : isClosedNoChange(group.status) ? (
                              <span className="text-slate-500">$0.00/mo</span>
                            ) : isServiceChangeProcessed(group.status) ? (
                              (group.mrrDelta ?? 0) > 0 ? (
                                <span className="text-emerald-700">+${(group.mrrDelta ?? 0).toFixed(2)}/mo</span>
                              ) : (group.mrrDelta ?? 0) < 0 ? (
                                <span className="text-amber-700">-${Math.abs(group.mrrDelta ?? 0).toFixed(2)}/mo</span>
                              ) : (
                                <span className="text-slate-500">$0.00/mo</span>
                              )
                            ) : (
                              <LostMrrCell
                                mrrLost={mrrLost}
                                source={group.lostMrrSource}
                                summary={group.invoiceSummary}
                                companyName={group.companyName}
                                loading={invoiceMrrLoading}
                              />
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className={formatStatusBadge(group.status).badgeClass}>
                              {formatStatusBadge(group.status).label}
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
          <Card className="bg-white/95 border-slate-200 shadow-sm overflow-hidden">
            <CardHeader>
              <CardTitle className="text-[#095c7b] text-lg font-bold flex items-center gap-2">
                <Building className="h-5 w-5 text-[#095c7b]" aria-hidden="true" /> Franchisee Cancellation & Retention Tally
              </CardTitle>
              <CardDescription className="text-xs">
                Tally of unique customer accounts per Franchisee broken down by Customer Churn, Entity Change / Relocation / Datawash, Saves, and Financial impact.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <SortableHeader field="name" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort}>Franchisee</SortableHeader>
                    <SortableHeader field="total" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-center">Total Customers</SortableHeader>
                    <SortableHeader field="trueCount" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-center">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />
                        Customer Churn
                      </span>
                    </SortableHeader>
                    <SortableHeader field="nonTrueCount" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-center">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
                        Entity / Reloc / Wash
                      </span>
                    </SortableHeader>
                    <SortableHeader field="savedCount" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-center">Saves Count</SortableHeader>
                    <SortableHeader field="mrrSaved" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-right">Retained Revenue ($)</SortableHeader>
                    <SortableHeader field="mrrLost" currentField={franchiseeSortField} direction={franchiseeSortDirection} onSort={handleFranchiseeSort} className="text-right">Lost Revenue ($)</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedFranchiseeData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12 text-slate-400 italic text-sm">
                        No franchisee data available for selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {sortedFranchiseeData.map((f, idx) => (
                        <TableRow key={idx} className="hover:bg-slate-50/80">
                          <TableCell className="text-xs font-bold text-[#095c7b]">
                            {f.name}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-slate-800 tabular-nums">
                            {f.total}
                            {f.totalRequests > f.total && (
                              <span className="text-[10px] text-slate-400 font-normal block">
                                ({f.totalRequests} reqs)
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-rose-700 tabular-nums">
                            {f.trueCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-slate-600 tabular-nums">
                            {f.nonTrueCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-emerald-600 tabular-nums">
                            {f.savedCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-emerald-700 text-right tabular-nums">
                            ${f.mrrSaved.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-rose-600 text-right tabular-nums">
                            ${f.mrrLost.toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                      {/* Summary Total Row */}
                      <TableRow className="bg-slate-100/90 border-t-2 border-slate-200 font-extrabold">
                        <TableCell className="text-xs font-extrabold text-slate-900">
                          Total ({sortedFranchiseeData.length} Franchisees)
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-slate-900 tabular-nums">
                          {sortedFranchiseeData.reduce((s, f) => s + f.total, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-rose-700 tabular-nums">
                          {sortedFranchiseeData.reduce((s, f) => s + f.trueCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-slate-700 tabular-nums">
                          {sortedFranchiseeData.reduce((s, f) => s + f.nonTrueCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-emerald-700 tabular-nums">
                          {sortedFranchiseeData.reduce((s, f) => s + f.savedCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-emerald-800 text-right tabular-nums">
                          ${sortedFranchiseeData.reduce((s, f) => s + f.mrrSaved, 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-rose-700 text-right tabular-nums">
                          ${sortedFranchiseeData.reduce((s, f) => s + f.mrrLost, 0).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: WEEKLY SPLIT BREAKDOWN */}
        <TabsContent value="weekly-split" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm overflow-hidden">
            <CardHeader>
              <CardTitle className="text-[#095c7b] text-lg font-bold flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#095c7b]" aria-hidden="true" /> Weekly Split Breakdown (Filtered Period Variations)
              </CardTitle>
              <CardDescription className="text-xs">
                Compare weekly variations across the month/date range for true churn, entity/relocation/datawash, saves, and revenue impact based on unique customer accounts.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <SortableHeader field="weekLabel" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort}>Week Range</SortableHeader>
                    <SortableHeader field="total" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-center">Total Customers</SortableHeader>
                    <SortableHeader field="trueCount" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-center">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-rose-600" aria-hidden="true" />
                        Customer Churn
                      </span>
                    </SortableHeader>
                    <SortableHeader field="nonTrueCount" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-center">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
                        Entity / Reloc / Wash
                      </span>
                    </SortableHeader>
                    <SortableHeader field="savedCount" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-center">Saves</SortableHeader>
                    <SortableHeader field="saveRate" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-center">Save Rate %</SortableHeader>
                    <SortableHeader field="mrrSaved" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-right">Saved MRR ($)</SortableHeader>
                    <SortableHeader field="mrrLost" currentField={weeklySortField} direction={weeklySortDirection} onSort={handleWeeklySort} className="text-right">Lost MRR ($)</SortableHeader>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedWeeklySplitData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-12 text-slate-400 italic text-sm">
                        No weekly split data found for selected period.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {sortedWeeklySplitData.map((w, idx) => (
                        <TableRow key={idx} className="hover:bg-slate-50/80">
                          <TableCell className="text-xs font-extrabold text-[#095c7b]">
                            {w.weekLabel}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-slate-800 tabular-nums">
                            {w.total}
                            {w.totalRequests > w.total && (
                              <span className="text-[10px] text-slate-400 font-normal block">
                                ({w.totalRequests} reqs)
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-rose-700 tabular-nums">
                            {w.trueCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-slate-600 tabular-nums">
                            {w.nonTrueCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-emerald-600 tabular-nums">
                            {w.savedCount}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-center text-[#095c7b] tabular-nums">
                            {w.saveRate}%
                          </TableCell>
                          <TableCell className="text-xs font-bold text-emerald-700 text-right tabular-nums">
                            ${w.mrrSaved.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-rose-600 text-right tabular-nums">
                            ${w.mrrLost.toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                      {/* Summary Total Row */}
                      <TableRow className="bg-slate-100/90 border-t-2 border-slate-200 font-extrabold">
                        <TableCell className="text-xs font-extrabold text-slate-900">
                          Period Total ({sortedWeeklySplitData.length} Weeks)
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-slate-900 tabular-nums">
                          {sortedWeeklySplitData.reduce((s, w) => s + w.total, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-rose-700 tabular-nums">
                          {sortedWeeklySplitData.reduce((s, w) => s + w.trueCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-slate-700 tabular-nums">
                          {sortedWeeklySplitData.reduce((s, w) => s + w.nonTrueCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-emerald-700 tabular-nums">
                          {sortedWeeklySplitData.reduce((s, w) => s + w.savedCount, 0)}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-center text-[#095c7b] tabular-nums">
                          {metrics.saveRate}%
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-emerald-800 text-right tabular-nums">
                          ${sortedWeeklySplitData.reduce((s, w) => s + w.mrrSaved, 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-extrabold text-rose-700 text-right tabular-nums">
                          ${sortedWeeklySplitData.reduce((s, w) => s + w.mrrLost, 0).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    </>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 6: AI EXECUTIVE SUMMARY */}
        <TabsContent value="ai-summary" className="m-0 space-y-4">
          <Card className="bg-white/95 border-slate-200 shadow-sm">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-[#095c7b] text-lg font-extrabold flex items-center gap-2">
                  <Bot className="h-5 w-5 text-[#095c7b]" aria-hidden="true" /> Genkit AI Weekly Executive Summary
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Generate an AI synthesis of cancellations, retention performance, classification splits, franchisee drivers, and actionable advice.
                </CardDescription>
              </div>
              <Button
                onClick={handleGenerateAISummary}
                disabled={aiSummaryLoading}
                className="bg-[#095c7b] text-white hover:bg-[#074760] text-xs gap-2 shadow-xs cursor-pointer"
              >
                {aiSummaryLoading ? <Loader /> : <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />}
                {aiSummaryLoading ? 'Analyzing Records...' : 'Generate Weekly AI Summary'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {!aiSummaryText && !aiSummaryLoading ? (
                <div className="text-center py-12 bg-slate-50 rounded-xl border border-dashed border-slate-300 p-8 space-y-3">
                  <Sparkles className="h-10 w-10 text-[#095c7b]/40 mx-auto" aria-hidden="true" />
                  <h4 className="font-bold text-slate-700">Click &ldquo;Generate Weekly AI Summary&rdquo;</h4>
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
      {manageTarget && (
        <ManageCancellationDialog
          open={Boolean(manageTarget)}
          onOpenChange={(open) => {
            if (!open) setManageTarget(null);
          }}
          leadId={manageTarget.req.leadId}
          companyName={manageTarget.req.companyName || 'Customer'}
          requestId={manageTarget.req.id}
          currentStatus={manageTarget.status}
          initialCancellationDate={
            manageTarget.req.trueServiceCancellationDate ||
            manageTarget.req.cancellationDate ||
            undefined
          }
          initialThemeId={(manageTarget.req as any).cancellationThemeId || undefined}
          initialWhyId={(manageTarget.req as any).cancellationWhyId || undefined}
          initialReasonId={(manageTarget.req as any).cancellationReasonId || undefined}
          initialCancellationType={manageTarget.req.cancellationType || undefined}
          initialNotes={manageTarget.req.notes || undefined}
          initialSaveStrategy={(manageTarget.req as any).saveStrategy || undefined}
          initialProcessCommission={Boolean(
            (manageTarget.req as any).processCommission ?? (manageTarget.req as any).isEligibleForCommission
          )}
          initialAttachments={(manageTarget.req as any).attachments || undefined}
          onSuccess={() => {
            setManageTarget(null);
            fetchRequests();
          }}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
