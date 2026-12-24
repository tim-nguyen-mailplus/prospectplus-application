"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { MAILPLUS_OG_LOGO_DATA_URI } from '@/lib/mailplus-logo-data';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Calendar,
  CalendarOff,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Sparkles,
  DollarSign,
  HelpCircle,
  Lock,
  Layers,
  Search,
  Check,
  ChevronsUpDown,
  ChevronDown,
  Eye,
  Building2,
  FileText,
  MapPin,
  Edit3,
  RotateCcw,
  Mail,
  Copy,
  Camera,
  Download,
  ExternalLink,
  Bookmark,
  Save,
  ShieldCheck,
  Link2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  SkipForward,
  CheckCircle2,
  MailCheck,
  Zap,
  Ban,
  History,
  X
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import html2canvas from 'html2canvas-pro';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, query, where, limit, doc, updateDoc, getDoc } from 'firebase/firestore';
import type { Lead, ServiceSelection, Franchisee, CustomerInvoiceTemplate, CapturedExtra, Invoice } from '@/lib/types';
import { groupCapturedExtrasForInvoice, normalizeServiceDocToCatalogItem } from '@/lib/captured-extras';
import {
  findPreviousServiceMemoSuggestions,
  type PreviousServiceMemoSuggestion,
} from '@/lib/previous-invoice-memos';
import {
  extractViewerFranchiseeIdentity,
  resolveCustomerBillingWindowForFranchisee,
} from '@/lib/customer-territory-transfer';
import {
  getCustomerInvoiceTemplate,
  saveCustomerInvoiceTemplate,
  deleteCustomerInvoiceTemplate
} from '@/services/customer-invoice-template-service';
import {
  getAllFranchisees,
  extractInvoiceYearMonth,
  getInvoiceForCompanyByMonth,
  isExcludedCustomerInvoicingInvoice,
} from '@/services/firebase';
import {
  calculateServiceWorkingDays,
  normalizeState,
  normalizeFrequencyDays,
  isFortnightlyFrequency,
  ServiceFrequencyCalculation
} from '@/lib/australian-state-holidays';
import {
  STANDARD_NETSUITE_SERVICES,
  AVAILABLE_SERVICES as DEFAULT_SERVICES,
  AVAILABLE_EXTRAS as DEFAULT_EXTRAS,
  resolveServiceCatalogItem,
  areSameServiceItem,
  deduplicateCompanyServices,
  resolveCanonicalServiceIdentity,
  canCreateCustomerInvoice,
  isSecureCashParentAllowedService,
  SECURE_CASH_PARENT_ALLOWED_SERVICES,
  ServiceCatalogItem,
  isLineGstApplied,
  isCogsLineItem,
  isFuelSurchargeExemptLineItem,
  calculateFuelSurchargeBaseSubtotal,
  calculateFuelSurchargeAmount
} from '@/lib/invoice-services-catalog';
import {
  resolveSpecialCustomerInfo,
  cleanSpecialCustomerName,
  isSpecialCustomer,
  isDashbackCustomer,
  isNpPrefixedCustomer,
} from '@/lib/special-customer-utils';
import {
  resolveServiceBillingSegments,
  resolveCompanyCancellationYmd,
  isEligibleCustomerForBillingMonth,
  ymdToDmy,
  type CustomerQueueItem,
  type ServiceHistorySnapshot,
  type ScheduledServiceChangeInput,
  type ServiceSegmentTag,
} from '@/lib/service-period-proration';
import {
  isSignedOrWonCompany,
  isLostCustomerOrLead,
  canEditCompanyInvoicingAndFuelRules,
  canEditLockedHeadOfficeInvoice,
  isFranchiseeRole as checkIsFranchiseeRole,
} from '@/lib/lead-permissions';
import { isCompanyOwnedFranchisee } from '@/lib/accounting-types';
import {
  isHistoricalLockedBillingMonth,
  isHistoricalLockedInvoice,
  resolveDefaultInvoiceBillingMonth,
} from '@/lib/customer-invoicing-utils';
import {
  calculateBillableLineItemsTotal,
  validateCogsLineItemMemos,
  validateInvoiceLineItemsTotal,
} from '@/lib/invoice-line-validation';
import { format, startOfMonth, endOfMonth, subMonths, addDays } from 'date-fns';

/**
 * Resolves the display month and year (e.g. "September 2026") from a dd/MM/yyyy date string.
 */
function getInvoiceBillingMonth(dateStr: string): string {
  if (!dateStr) return format(new Date(), 'MMMM yyyy');
  const parts = dateStr.split('/');
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      return format(new Date(year, month, day), 'MMMM yyyy');
    }
  }
  return format(new Date(), 'MMMM yyyy');
}

function getInvoiceBillingYearMonth(dateStr?: string, fallbackYm?: string): string {
  if (dateStr) {
    const clean = String(dateStr).trim();
    if (/^\d{4}-\d{2}$/.test(clean)) return clean;
    if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 7);
    const parts = clean.split('/');
    if (parts.length === 3) {
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
    }
  }
  if (fallbackYm && /^\d{4}-\d{2}$/.test(fallbackYm.trim())) {
    return fallbackYm.trim();
  }
  return format(new Date(), 'yyyy-MM');
}

interface InvoiceLineDraft {
  id: string;
  itemId: string;
  itemName: string;
  itemCode?: string;
  displayName?: string;
  itemType: 'service' | 'extra';
  isFixedRate: boolean;
  frequency: string; // e.g. "Mon,Wed,Fri" or "Daily" or "Fortnightly" or "Adhoc"
  rateType?: 'per_service' | 'monthly';
  qty: number;
  rate: number;
  amount: number;
  itemDetails: string;
  isAutoCalculated: boolean;
  calcBreakdown?: ServiceFrequencyCalculation;
  billingTarget?: 'parent' | 'linked';
  gstApplicable?: 'Yes' | 'No' | boolean;
  segmentStartDate?: string;
  segmentEndDate?: string;
  isHistoricalSegment?: boolean;
  isFutureScheduled?: boolean;
  segmentTag?: ServiceSegmentTag;
  isMobileCapturedExtra?: boolean;
  capturedExtraIds?: string[];
}

export type { CustomerQueueItem };

export interface InvoicePeriodLockPolicySnapshot {
  lockedUpToMonth: string;
  unlockedOverrides: string[];
}

let cachedPeriodLockPolicy: InvoicePeriodLockPolicySnapshot | null = null;

function computeMonthPeriodDates(
  targetMonth: Date,
  cancellationYmd?: string | null,
  now: Date = new Date()
): {
  sStart: string;
  sEnd: string;
  invDate: string;
  preset: 'lastMonth' | 'thisMonth' | 'custom';
} {
  const targetStartYmd = format(startOfMonth(targetMonth), 'yyyy-MM-dd');
  const targetEndYmd = format(endOfMonth(targetMonth), 'yyyy-MM-dd');
  const isCancelledInTargetMonth = Boolean(
    cancellationYmd &&
    cancellationYmd >= targetStartYmd &&
    cancellationYmd < targetEndYmd
  );

  const sStart = format(startOfMonth(targetMonth), 'dd/MM/yyyy');
  const sEnd = isCancelledInTargetMonth && cancellationYmd
    ? ymdToDmy(cancellationYmd)
    : format(endOfMonth(targetMonth), 'dd/MM/yyyy');
  const invDate = sEnd;

  const targetYm = format(targetMonth, 'yyyy-MM');
  const thisYm = format(now, 'yyyy-MM');
  const lastYm = format(subMonths(now, 1), 'yyyy-MM');
  const preset: 'lastMonth' | 'thisMonth' | 'custom' =
    targetYm === thisYm
      ? 'thisMonth'
      : targetYm === lastYm
        ? 'lastMonth'
        : 'custom';

  return { sStart, sEnd, invDate, preset };
}

export interface CreateInvoiceWorkbenchProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  company: Partial<Lead> & { id: string };
  onInvoiceCreated?: (invoiceId: string) => void;
  onInvoiceDeleted?: (invoiceId: string) => void;
  onTemplateChanged?: (hasTemplate: boolean) => void;
  isStandalonePage?: boolean;
  onCancel?: () => void;
  initialBillingMonth?: string; // YYYY-MM
  existingMonthInvoice?: any | null;
  isMonthLocked?: boolean;
  initialEditMode?: boolean;
  customerQueue?: CustomerQueueItem[];
  onNavigateCustomer?: (customerId: string) => void;
  onBackToInvoicingHub?: () => void;
  onCompleteMonthlyInvoicing?: () => void;
  initialPeriodLockPolicy?: InvoicePeriodLockPolicySnapshot | null;
  skipInitialLiveDocFetch?: boolean;
}

export type CreateInvoiceDialogProps = CreateInvoiceWorkbenchProps;

/**
 * Resolves the NetSuite Franchisee ID and Name from company object, franchisees collection, or user profile.
 */
export function resolveFranchiseeDetails(
  comp: any,
  franchisees: Franchisee[],
  userProf: any
): { id: string; name: string; obj?: Franchisee } | null {
  if (!comp) return null;

  // 1. Direct franchisee_id from company document (Absolute Primary Source of Truth)
  const directId =
    comp.franchisee_id ||
    comp.franchiseeId ||
    comp.franchiseeInternalId ||
    comp.franchisee_internal_id;

  if (directId && String(directId).trim() && String(directId).trim() !== 'Unassigned') {
    const cleanId = String(directId).trim();
    const found = franchisees.find(f =>
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId ||
      String((f as any).prospectPlusId || '').trim() === cleanId ||
      (comp.franchisee && (f.name || '').trim().toLowerCase() === String(comp.franchisee).trim().toLowerCase())
    );
    return {
      id: cleanId,
      name: found?.name || comp.franchisee || comp.franchiseeName || `Franchisee (${cleanId})`,
      obj: found
    };
  }

  // 2. Check if comp.franchisee is actually numeric ID (e.g. "71187521")
  if (comp.franchisee && !isNaN(Number(comp.franchisee)) && String(comp.franchisee).trim() !== '') {
    const cleanId = String(comp.franchisee).trim();
    const found = franchisees.find(f =>
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId
    );
    if (found) {
      return { id: String(found.internalId || found.id), name: found.name, obj: found };
    }
    return { id: cleanId, name: `Franchisee (${cleanId})` };
  }

  // 3. Check linkedFranchisees array / linkedFranchiseeIds
  if (Array.isArray(comp.linkedFranchisees) && comp.linkedFranchisees.length > 0) {
    for (const lf of comp.linkedFranchisees) {
      const lId = lf.franchiseeId || lf.internalId || lf.id;
      if (lId) {
        const cleanId = String(lId).trim();
        const found = franchisees.find(f =>
          String(f.internalId || '').trim() === cleanId ||
          String(f.id || '').trim() === cleanId
        );
        if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
        return { id: cleanId, name: lf.franchiseeName || lf.name || cleanId };
      }
    }
  }

  if (Array.isArray(comp.linkedFranchiseeIds) && comp.linkedFranchiseeIds.length > 0) {
    const firstId = String(comp.linkedFranchiseeIds[0]).trim();
    if (firstId) {
      const found = franchisees.find(f =>
        String(f.internalId || '').trim() === firstId ||
        String(f.id || '').trim() === firstId
      );
      if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
      return { id: firstId, name: `Franchisee (${firstId})` };
    }
  }

  // 4. Franchisee Name match in franchisees list
  const nameCandidate = comp.franchisee || comp.franchiseeName || comp.partner || comp.territoryName || comp.territory;
  if (nameCandidate && typeof nameCandidate === 'string' && nameCandidate.trim() && nameCandidate.trim() !== 'Unassigned') {
    const rawName = nameCandidate.trim().toLowerCase();

    // 4a. Exact name or internalId match
    let matched = franchisees.find(f =>
      (f.name || '').trim().toLowerCase() === rawName ||
      String(f.internalId || '').trim().toLowerCase() === rawName ||
      String(f.id || '').trim().toLowerCase() === rawName
    );

    // 4b. Substring or token match (e.g. "Waterloo" vs "MailPlus Waterloo Alexandria" or "Waterloo, NSW")
    if (!matched) {
      const cleanTarget = rawName.replace(/mailplus|pty|ltd|nsw|vic|qld|wa|sa|act|tas/gi, '').replace(/[^a-z0-9]/g, ' ').trim();
      const targetTokens = cleanTarget.split(/\s+/).filter(t => t.length >= 3);

      matched = franchisees.find(f => {
        const fNameLower = (f.name || '').toLowerCase();
        if (fNameLower === rawName) return true;
        if (fNameLower.includes(rawName) || rawName.includes(fNameLower)) return true;
        if (cleanTarget && fNameLower.includes(cleanTarget)) return true;
        return targetTokens.some(token => fNameLower.includes(token));
      });
    }

    if (matched) {
      return { id: String(matched.internalId || matched.id), name: matched.name, obj: matched };
    }
  }

  // 5. If logged-in user is a franchisee
  const userFranId = userProf?.franchiseeId || userProf?.franchiseeInternalId || userProf?.activeFranchiseeId;
  if (userFranId) {
    const cleanId = String(userFranId).trim();
    const found = franchisees.find(f =>
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId
    );
    if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
    return { id: cleanId, name: userProf?.franchisee || cleanId };
  }

  // 6. Suburb / Postcode territory match
  const addr = comp.billingAddress || comp.address || comp.customerAddress || {};
  const suburb = (addr.suburb || addr.city || comp.suburb || comp.city || '').toLowerCase().trim();
  const postcode = String(addr.postcode || addr.postalCode || comp.postcode || comp.postalCode || '').trim();

  if (suburb || postcode) {
    const territoryMatched = franchisees.find(f => {
      const checkSubList = (list: any[]) => {
        if (!Array.isArray(list)) return false;
        return list.some((t: any) => {
          const s = (t.suburbs || t.suburb || '').toLowerCase();
          const p = String(t.post_code || t.postcode || '');
          if (suburb && (s === suburb || s.includes(suburb))) return true;
          if (postcode && p === postcode) return true;
          return false;
        });
      };
      return (
        checkSubList(f.territoryJson) ||
        checkSubList(f.ausPostSuburbsJson) ||
        checkSubList(f.tgeSuburbsJSON || []) ||
        checkSubList(f.starTrackSuburbsJson || []) ||
        checkSubList(f.ironMountainSuburbsJson || [])
      );
    });

    if (territoryMatched) {
      return { id: String(territoryMatched.internalId || territoryMatched.id), name: territoryMatched.name, obj: territoryMatched };
    }
  }

  return null;
}

// Helper for editing line item rate with clear currency formatting ($12.50)
// Shows empty input with placeholder when value is 0 (e.g. newly selected service with no rate in company.services)
function LineRateInput({
  value,
  isFixed,
  onChange,
}: {
  value: number;
  isFixed?: boolean;
  onChange: (val: number) => void;
}) {
  const numVal = Number(value || 0);
  const [localStr, setLocalStr] = useState<string>(numVal > 0 ? numVal.toFixed(2) : '');
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      const nextVal = Number(value || 0);
      setLocalStr(nextVal > 0 ? nextVal.toFixed(2) : '');
    }
  }, [value]);

  if (isFixed) {
    return (
      <div
        className="h-7 px-2 flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-md text-xs font-mono font-bold text-slate-700 cursor-not-allowed select-none"
        title="Rate is fixed in service catalog"
      >
        <span className="text-slate-400 font-normal text-[10px]">$</span>
        <span>{Number(value || 0).toFixed(2)}</span>
        <Lock className="w-2.5 h-2.5 text-slate-400 ml-0.5" />
      </div>
    );
  }

  return (
    <div className={`h-7 flex items-center border rounded-md bg-white shadow-xs hover:border-[#095c7b] focus-within:border-[#095c7b] focus-within:ring-1 focus-within:ring-[#095c7b]/30 overflow-hidden transition-all ${numVal <= 0 ? 'border-amber-400 ring-1 ring-amber-400/20' : 'border-slate-300'
      }`}>
      <span className="h-full bg-slate-50 text-slate-500 text-[11px] font-bold px-1.5 flex items-center border-r border-slate-200 select-none">
        $
      </span>
      <input
        type="text"
        inputMode="decimal"
        value={localStr}
        placeholder="0.00"
        title="Click to enter or edit rate"
        onFocus={() => {
          if (!isFocusedRef.current) {
            isFocusedRef.current = true;
            setLocalStr((prev) => {
              if (!prev || prev === '0' || prev === '0.00') return '';
              if (prev.endsWith('.00')) return prev.slice(0, -3);
              if (prev.includes('.') && prev.endsWith('0')) return prev.replace(/0+$/, '');
              return prev;
            });
          }
        }}
        onChange={(e) => {
          const val = e.target.value;
          if (/^\d*\.?\d*$/.test(val)) {
            setLocalStr(val);
            const parsed = parseFloat(val);
            if (!isNaN(parsed)) {
              onChange(Math.round(parsed * 100) / 100);
            } else if (val === '' || val === '.') {
              onChange(0);
            }
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          isFocusedRef.current = false;
          const parsed = parseFloat(localStr);
          const finalVal = isNaN(parsed) ? 0 : Math.max(0, Math.round(parsed * 100) / 100);
          setLocalStr(finalVal > 0 ? finalVal.toFixed(2) : '');
          onChange(finalVal);
        }}
        className="w-[72px] h-full text-xs font-bold text-right px-1.5 focus:outline-none bg-transparent font-mono text-slate-900 placeholder:text-slate-300 placeholder:font-normal"
      />
    </div>
  );
}

// Helper for editing line item quantity or days without glitching or blank states
function LineQtyInput({
  value,
  isService,
  onChange,
}: {
  value: number;
  isService: boolean;
  onChange: (val: number) => void;
}) {
  const [localStr, setLocalStr] = useState<string>(String(value ?? 0));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setLocalStr(String(value ?? 0));
    }
  }, [value]);

  return (
    <input
      type="text"
      inputMode="numeric"
      value={localStr}
      onFocus={() => {
        if (!isFocusedRef.current) {
          isFocusedRef.current = true;
          setLocalStr((prev) => (prev === '0' ? '' : prev));
        }
      }}
      onChange={(e) => {
        const rawVal = e.target.value;
        if (/^\d*$/.test(rawVal)) {
          setLocalStr(rawVal);
          const parsed = parseInt(rawVal, 10);
          onChange(isNaN(parsed) ? 0 : parsed);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          const current = parseInt(localStr, 10);
          const next = (isNaN(current) ? 0 : current) + 1;
          setLocalStr(String(next));
          onChange(next);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          const current = parseInt(localStr, 10);
          const next = Math.max(0, (isNaN(current) ? 0 : current) - 1);
          setLocalStr(String(next));
          onChange(next);
        } else if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const parsed = parseInt(localStr, 10);
        const finalVal = isNaN(parsed) ? 0 : Math.max(0, parsed);
        setLocalStr(String(finalVal));
        onChange(finalVal);
      }}
      className="h-7 w-14 text-xs font-bold text-center bg-white border border-slate-300 rounded-md focus:border-[#095c7b] focus:ring-1 focus:ring-[#095c7b]/30 focus:outline-none font-mono text-slate-900"
      placeholder="0"
    />
  );
}

export function CreateInvoiceWorkbench({
  open = true,
  onOpenChange = () => { },
  company,
  onInvoiceCreated,
  onInvoiceDeleted,
  onTemplateChanged,
  isStandalonePage = false,
  onCancel,
  initialBillingMonth,
  existingMonthInvoice = null,
  isMonthLocked = false,
  initialEditMode = false,
  customerQueue = [],
  onNavigateCustomer,
  onBackToInvoicingHub,
  onCompleteMonthlyInvoicing,
  initialPeriodLockPolicy = null,
  skipInitialLiveDocFetch = false,
}: CreateInvoiceWorkbenchProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const [deletedInvoiceOverride, setDeletedInvoiceOverride] = useState<boolean>(false);

  // Track if invoice has been submitted in this session or already exists for the billing month
  const [submittedInvoiceId, setSubmittedInvoiceId] = useState<string | null>(null);
  const [isEditingExistingInvoice, setIsEditingExistingInvoice] = useState<boolean>(false);
  const originalInvoiceLinesRef = useRef<InvoiceLineDraft[]>([]);
  const appliedExistingInvoiceIdRef = useRef<string | null>(null);
  const [isCustomerSwitcherOpen, setIsCustomerSwitcherOpen] = useState<boolean>(false);
  const [customerSwitcherQuery, setCustomerSwitcherQuery] = useState<string>('');
  const [queueFilterTab, setQueueFilterTab] = useState<'all' | 'pending' | 'invoiced'>('all');
  const [autoAdvanceQueue, setAutoAdvanceQueue] = useState<boolean>(false);
  const [isAutoAdvancing, setIsAutoAdvancing] = useState<boolean>(false);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('mp_invoice_auto_advance');
      if (saved === 'true') {
        setAutoAdvanceQueue(true);
      }
    } catch { }
  }, []);

  const handleToggleAutoAdvance = () => {
    setAutoAdvanceQueue((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mp_invoice_auto_advance', String(next));
      } catch { }
      if (!next && autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
        setIsAutoAdvancing(false);
      }
      toast({
        title: next ? 'Auto-Advance Enabled' : 'Auto-Advance Paused',
        description: next
          ? 'Will automatically jump to the next uninvoiced customer 1.5s after submitting an invoice.'
          : 'You will stay on the current customer after submitting an invoice.',
      });
      return next;
    });
  };

  const cancelPendingAutoAdvance = () => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAutoAdvancing(false);
  };

  // Billing period state
  const [periodPreset, setPeriodPreset] = useState<'lastMonth' | 'thisMonth' | 'custom'>('lastMonth');
  const [startDateStr, setStartDateStr] = useState<string>('');
  const [endDateStr, setEndDateStr] = useState<string>('');
  const [invoiceDateStr, setInvoiceDateStr] = useState<string>('');
  const [fetchedMonthInvoice, setFetchedMonthInvoice] = useState<any | null>(null);

  const activeBillingYearMonth = useMemo(() => {
    return getInvoiceBillingYearMonth(
      startDateStr || endDateStr || invoiceDateStr,
      initialBillingMonth
    );
  }, [startDateStr, endDateStr, invoiceDateStr, initialBillingMonth]);

  useEffect(() => {
    setIsAutoAdvancing(false);
    setDeletedInvoiceOverride(false);
    setIsEditingExistingInvoice(false);
    appliedExistingInvoiceIdRef.current = null;
    setDismissedMemoSuggestionKeys({});
    setSelectedMemoLineIds({});
    setAppliedPrevMemoOfferSaveTemplate(false);
    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [company?.id, activeBillingYearMonth]);

  // Dynamically check Firestore if this customer already has a service invoice for the selected billing month
  useEffect(() => {
    if (!open || !company?.id || !activeBillingYearMonth) {
      setFetchedMonthInvoice(null);
      setPreviousInvoices([]);
      setLoadingPreviousInvoices(false);
      return;
    }

    let isMounted = true;
    setLoadingPreviousInvoices(true);
    getInvoiceForCompanyByMonth(company.id, activeBillingYearMonth)
      .then(({ monthInvoice, previousInvoices: prevInvs }) => {
        if (!isMounted) return;
        setFetchedMonthInvoice(monthInvoice || null);
        setPreviousInvoices(Array.isArray(prevInvs) ? prevInvs : []);
      })
      .catch(() => {
        if (isMounted) {
          setFetchedMonthInvoice(null);
          setPreviousInvoices([]);
        }
      })
      .finally(() => {
        if (isMounted) setLoadingPreviousInvoices(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open, company?.id, activeBillingYearMonth]);

  const validExistingMonthInvoice = useMemo(() => {
    if (deletedInvoiceOverride) return null;
    if (existingMonthInvoice && !isExcludedCustomerInvoicingInvoice(existingMonthInvoice)) {
      const yms = extractInvoiceYearMonth(existingMonthInvoice);
      if (yms.length === 0 || yms.includes(activeBillingYearMonth)) {
        return existingMonthInvoice;
      }
    }
    if (fetchedMonthInvoice && !isExcludedCustomerInvoicingInvoice(fetchedMonthInvoice)) {
      return fetchedMonthInvoice;
    }
    return null;
  }, [existingMonthInvoice, fetchedMonthInvoice, activeBillingYearMonth, deletedInvoiceOverride]);

  useEffect(() => {
    if (validExistingMonthInvoice) {
      const existingId =
        validExistingMonthInvoice.invoiceDocumentID ||
        validExistingMonthInvoice.documentId ||
        validExistingMonthInvoice.id ||
        'Submitted';
      setSubmittedInvoiceId(String(existingId));
    } else {
      setSubmittedInvoiceId(null);
    }
  }, [company?.id, activeBillingYearMonth, validExistingMonthInvoice, deletedInvoiceOverride]);

  const isFranchiseeUser = Boolean(
    userProfile && checkIsFranchiseeRole(userProfile) && !isSuperAdmin
  );
  const isRestrictedPartnerForFranchisee = Boolean(
    isFranchiseeUser &&
    (isNpPrefixedCustomer(company) ||
      isDashbackCustomer(company, validExistingMonthInvoice))
  );

  const [franchiseesList, setFranchiseesList] = useState<Franchisee[]>([]);
  const [periodLockPolicy, setPeriodLockPolicy] = useState<InvoicePeriodLockPolicySnapshot | null>(
    () => {
      if (initialPeriodLockPolicy) {
        cachedPeriodLockPolicy = initialPeriodLockPolicy;
        return initialPeriodLockPolicy;
      }
      return cachedPeriodLockPolicy;
    }
  );
  const hasUserEditedDatesRef = useRef<boolean>(false);

  useEffect(() => {
    if (initialPeriodLockPolicy) {
      cachedPeriodLockPolicy = initialPeriodLockPolicy;
      setPeriodLockPolicy(initialPeriodLockPolicy);
    }
  }, [initialPeriodLockPolicy]);

  useEffect(() => {
    if (!open || initialPeriodLockPolicy || cachedPeriodLockPolicy) return;
    let cancelled = false;
    fetch('/api/invoices/period-lock', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.success || !data.policy) return;
        const nextPolicy: InvoicePeriodLockPolicySnapshot = {
          lockedUpToMonth: String(data.policy.lockedUpToMonth || ''),
          unlockedOverrides: Array.isArray(data.policy.unlockedOverrides)
            ? data.policy.unlockedOverrides.map(String)
            : [],
        };
        cachedPeriodLockPolicy = nextPolicy;
        setPeriodLockPolicy(nextPolicy);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, initialPeriodLockPolicy]);

  const isHeadOfficeOwned = useMemo(() => {
    const franId = String((company as any)?.franchiseeId || '').trim();
    const franName = String(
      company?.franchisee || (validExistingMonthInvoice as any)?.franchisee || ''
    ).trim();
    const matched = franchiseesList.find(
      (f) =>
        (franId && (String(f.internalId || '') === franId || String(f.id || '') === franId)) ||
        (franName && String(f.name || '').trim().toLowerCase() === franName.toLowerCase())
    );
    return (
      (validExistingMonthInvoice as any)?.isCompanyOwned === true ||
      isCompanyOwnedFranchisee(matched || null, franName)
    );
  }, [company, validExistingMonthInvoice, franchiseesList]);

  const hasExistingInvoice = Boolean(submittedInvoiceId || validExistingMonthInvoice);
  const isHistoricalLocked = Boolean(
    isHistoricalLockedBillingMonth(
      activeBillingYearMonth,
      periodLockPolicy?.lockedUpToMonth,
      periodLockPolicy?.unlockedOverrides
    ) ||
      isHistoricalLockedInvoice(
        validExistingMonthInvoice,
        null,
        periodLockPolicy?.lockedUpToMonth,
        periodLockPolicy?.unlockedOverrides
      )
  );
  const isRawPeriodOrInvoiceLocked = Boolean(
    isMonthLocked || (validExistingMonthInvoice as any)?.isLocked || isHistoricalLocked
  );
  const canOverridePeriodLock = Boolean(
    !isHistoricalLocked &&
      (isSuperAdmin ||
        (hasExistingInvoice &&
          canEditLockedHeadOfficeInvoice(userProfile, isSuperAdmin, isHeadOfficeOwned)))
  );
  const isPeriodCompletedLocked = Boolean(
    (isRawPeriodOrInvoiceLocked && !canOverridePeriodLock) ||
      isRestrictedPartnerForFranchisee ||
      isHistoricalLocked
  );
  const isInvoiceLocked = Boolean(
    (hasExistingInvoice && !isEditingExistingInvoice) || isPeriodCompletedLocked
  );
  // Once an invoice is submitted, company profile changes must not alter the displayed snapshot
  // until the user explicitly enters edit mode.
  const isLockedToSubmittedSnapshot = Boolean(hasExistingInvoice && !isEditingExistingInvoice);
  const isLockedToSubmittedSnapshotRef = useRef<boolean>(isLockedToSubmittedSnapshot);
  isLockedToSubmittedSnapshotRef.current = isLockedToSubmittedSnapshot;

  // Customer Queue Navigation Helpers
  const effectiveCustomerQueue = useMemo(() => {
    if (!customerQueue || customerQueue.length === 0) return [];
    return customerQueue.filter((c) => {
      if (c.isNpCustomer || /^np\s*-/i.test(c.companyName || '')) return false;
      if (isFranchiseeUser && (c.isDashback || /^\[?dashback\]?\s*[-:–—]/i.test(c.companyName || ''))) {
        return false;
      }
      return true;
    });
  }, [customerQueue, isFranchiseeUser]);

  const currentQueueIndex = useMemo(() => {
    if (!effectiveCustomerQueue || effectiveCustomerQueue.length === 0) return -1;
    return effectiveCustomerQueue.findIndex((c) => c.id === company.id);
  }, [effectiveCustomerQueue, company.id]);

  const prevCustomer = useMemo(() => {
    if (currentQueueIndex <= 0) return null;
    return effectiveCustomerQueue[currentQueueIndex - 1] || null;
  }, [effectiveCustomerQueue, currentQueueIndex]);

  const nextCustomer = useMemo(() => {
    if (currentQueueIndex < 0 || currentQueueIndex >= effectiveCustomerQueue.length - 1) return null;
    return effectiveCustomerQueue[currentQueueIndex + 1] || null;
  }, [effectiveCustomerQueue, currentQueueIndex]);

  const nextUninvoicedCustomer = useMemo(() => {
    if (!effectiveCustomerQueue || effectiveCustomerQueue.length === 0) return null;
    const isActionable = (item: CustomerQueueItem) =>
      !item.isInvoiced && item.isEligible !== false && item.id !== company.id;
    const startIdx = currentQueueIndex >= 0 ? currentQueueIndex + 1 : 0;
    for (let i = startIdx; i < effectiveCustomerQueue.length; i++) {
      if (isActionable(effectiveCustomerQueue[i])) {
        return effectiveCustomerQueue[i];
      }
    }
    for (let i = 0; i < startIdx; i++) {
      if (isActionable(effectiveCustomerQueue[i])) {
        return effectiveCustomerQueue[i];
      }
    }
    return null;
  }, [effectiveCustomerQueue, currentQueueIndex, company.id]);

  const triggerAutoAdvanceIfEnabled = () => {
    if (!isStandalonePage || !autoAdvanceQueue || !nextUninvoicedCustomer || !onNavigateCustomer) {
      return;
    }
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
    }
    setIsAutoAdvancing(true);
    const targetCustomer = nextUninvoicedCustomer;
    autoAdvanceTimerRef.current = setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      setIsAutoAdvancing(false);
      onNavigateCustomer(targetCustomer.id);
    }, 1500);
  };

  const queueStats = useMemo(() => {
    let invoiced = 0;
    let cancelled = 0;
    for (const item of effectiveCustomerQueue) {
      const isDone = Boolean(item.isInvoiced || (item.id === company.id && isInvoiceLocked));
      if (isDone) {
        invoiced++;
      } else if (item.isEligible === false) {
        cancelled++;
      }
    }
    return {
      total: effectiveCustomerQueue.length,
      invoiced,
      cancelled,
      pending: Math.max(0, effectiveCustomerQueue.length - invoiced - cancelled),
    };
  }, [effectiveCustomerQueue, company.id, isInvoiceLocked]);

  const filteredQueueCustomers = useMemo(() => {
    const q = customerSwitcherQuery.trim().toLowerCase();
    return effectiveCustomerQueue.filter((c) => {
      const isDone = Boolean(c.isInvoiced || (c.id === company.id && isInvoiceLocked));
      const isCancelledIneligible = !isDone && c.isEligible === false;
      if (queueFilterTab === 'pending' && (isDone || isCancelledIneligible)) return false;
      if (queueFilterTab === 'invoiced' && !isDone) return false;
      if (!q) return true;
      return (
        (c.companyName || '').toLowerCase().includes(q) ||
        String(c.entityId || c.id || '').toLowerCase().includes(q)
      );
    });
  }, [effectiveCustomerQueue, customerSwitcherQuery, queueFilterTab, company.id, isInvoiceLocked]);

  const submitInFlightRef = useRef<boolean>(false);

  // Keyboard shortcuts for sequential queue navigation on standalone page (Alt+Left, Alt+Right, Alt+N)
  useEffect(() => {
    if (!isStandalonePage || !onNavigateCustomer) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (submitInFlightRef.current) return;
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' && prevCustomer) {
        e.preventDefault();
        onNavigateCustomer(prevCustomer.id);
      } else if (e.key === 'ArrowRight' && nextCustomer) {
        e.preventDefault();
        onNavigateCustomer(nextCustomer.id);
      } else if ((e.key === 'n' || e.key === 'N') && nextUninvoicedCustomer) {
        e.preventDefault();
        onNavigateCustomer(nextUninvoicedCustomer.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isStandalonePage, onNavigateCustomer, prevCustomer, nextCustomer, nextUninvoicedCustomer]);

  const handleClose = () => {
    if (submitting || submitInFlightRef.current) return;
    if (onCancel) {
      onCancel();
    }
    onOpenChange?.(false);
  };

  // Role validation
  const hasAccess = canCreateCustomerInvoice(userProfile, isSuperAdmin);

  // Dynamic services from Firestore 'services' collection
  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>([]);
  const catalogItemsRef = useRef<ServiceCatalogItem[]>([]);
  const [loadingServices, setLoadingServices] = useState<boolean>(false);

  useEffect(() => {
    catalogItemsRef.current = catalogItems;
  }, [catalogItems]);

  // Live company services & history from Firestore 'companies' collection
  const [liveCompanyServices, setLiveCompanyServices] = useState<ServiceSelection[]>(
    Array.isArray(company.services) ? company.services : []
  );
  const [liveServiceHistory, setLiveServiceHistory] = useState<ServiceHistorySnapshot[]>(
    Array.isArray((company as any).serviceHistory) ? (company as any).serviceHistory : []
  );
  const [liveScheduledServiceChange, setLiveScheduledServiceChange] = useState<ScheduledServiceChangeInput | null>(
    (company as any).scheduledServiceChange || null
  );

  useEffect(() => {
    setLiveCompanyServices(Array.isArray(company.services) ? company.services : []);
    setLiveServiceHistory(Array.isArray((company as any).serviceHistory) ? (company as any).serviceHistory : []);
    setLiveScheduledServiceChange((company as any).scheduledServiceChange || null);
  }, [company.id]);

  // Role permissions for managing invoice terms (Admin, Super Admin & Finance only; never Franchisee)
  const canEditInvoiceTerms = canEditCompanyInvoicingAndFuelRules(userProfile, isSuperAdmin);

  // Resolve customer invoice terms: customerInvoiceTerms -> invoiceTerms -> default 'Net 15 Days'
  const defaultTermsFromCompany = useMemo(() => {
    return (company.customerInvoiceTerms?.trim() || company.invoiceTerms?.trim() || 'Net 15 Days');
  }, [company.customerInvoiceTerms, company.invoiceTerms]);

  const [selectedTerms, setSelectedTerms] = useState<string>(defaultTermsFromCompany);

  useEffect(() => {
    setSelectedTerms(defaultTermsFromCompany);
  }, [defaultTermsFromCompany, open]);

  // Customer identifiers (Maintained internally, hidden from user view/edit)
  const [customerId, setCustomerId] = useState<string>('');
  const [franchiseeId, setFranchiseeId] = useState<string>('');
  const [franchiseeName, setFranchiseeName] = useState<string>('');
  const [loadingFranchisees, setLoadingFranchisees] = useState<boolean>(false);
  const [isFranchiseePickerOpen, setIsFranchiseePickerOpen] = useState<boolean>(false);
  const [franchiseeFilterQuery, setFranchiseeFilterQuery] = useState<string>('');

  // Editable fields
  const [customerPo, setCustomerPo] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [department, setDepartment] = useState<string>('');
  const [invoiceType, setInvoiceType] = useState<string>('Service');

  // Franchisee role lockout for invoiceType
  const isFranchiseeRole = useMemo(() => {
    const activeRole = String(userProfile?.activeRole || '').toLowerCase().trim();
    if (activeRole === 'franchisee' || activeRole.includes('franchisee')) {
      return true;
    }
    const fallbackRole = String(userProfile?.role || '').toLowerCase().trim();
    return fallbackRole.includes('franchisee') && !isSuperAdmin;
  }, [userProfile, isSuperAdmin]);

  // Editable Billing Address state
  const [billingName, setBillingName] = useState<string>('');
  const [billingPoBox, setBillingPoBox] = useState<string>('');
  const [billingStreet1, setBillingStreet1] = useState<string>('');
  const [billingStreet2, setBillingStreet2] = useState<string>('');
  const [billingSuburb, setBillingSuburb] = useState<string>('');
  const [billingState, setBillingState] = useState<string>('NSW');
  const [billingPostcode, setBillingPostcode] = useState<string>('');
  const [billingAbn, setBillingAbn] = useState<string>('');
  const [liveMaapBankAcctNo, setLiveMaapBankAcctNo] = useState<string>(
    String(
      company.maapBankAcctNo ||
      (company as any)?.maap_bank_acct_no ||
      (company as any)?.maapBankAccountNo ||
      ''
    ).trim()
  );
  const [livePricingNotes, setLivePricingNotes] = useState<string>(
    String(company.pricingNotes || (company as any)?.pricing_notes || '').trim()
  );
  const [isEditingAddress, setIsEditingAddress] = useState<boolean>(false);

  // Line items state
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);

  // Special Customer Resolution: Secure Cash Parent Account
  const specInfo = useMemo(() => resolveSpecialCustomerInfo(company), [company]);
  const isSecureCashParent = useMemo(() => {
    return (
      specInfo.isSpecial &&
      specInfo.type === 'Secure Cash' &&
      (company.specialBillingRole === 'Parent Company' || specInfo.role === 'Parent Company')
    );
  }, [specInfo, company.specialBillingRole]);

  // Linked counterpart company state for Secure Cash
  const [linkedCompany, setLinkedCompany] = useState<Lead | null>(null);
  const [loadingLinkedCompany, setLoadingLinkedCompany] = useState<boolean>(false);
  const [previewTarget, setPreviewTarget] = useState<'parent' | 'linked'>('parent');

  // Franchisee name with "MailPlus" prefix for remittance section
  const displayFranchiseeWithPrefix = useMemo(() => {
    const targetComp = (isSecureCashParent && previewTarget === 'linked' && linkedCompany) ? linkedCompany : company;
    const rawName = String(
      franchiseeName ||
      targetComp?.franchisee ||
      (targetComp as any)?.franchiseeName ||
      (targetComp as any)?.partner ||
      (targetComp as any)?.territoryName ||
      company?.franchisee ||
      ''
    ).trim();
    const cleanName = rawName.replace(/^mail\s*plus\s*/i, '').trim();
    return cleanName ? `MailPlus ${cleanName}` : 'MailPlus';
  }, [franchiseeName, company, linkedCompany, isSecureCashParent, previewTarget]);

  // Admin fee state
  const [includeAdminFee, setIncludeAdminFee] = useState<boolean>(true);
  const [adminFeeQty, setAdminFeeQty] = useState<number>(1);
  const [adminFeeRate, setAdminFeeRate] = useState<number>(9.00);
  const [liveAdminFeeNotApplicable, setLiveAdminFeeNotApplicable] = useState<string | undefined>(
    company.accountAdminFeeNotApplicable
  );

  // Fuel Surcharge state
  const [includeFuelSurcharge, setIncludeFuelSurcharge] = useState<boolean>(false);
  const [fuelSurchargePercent, setFuelSurchargePercent] = useState<number>(28.60);
  const [fuelSurchargeInput, setFuelSurchargeInput] = useState<string>('28.60');
  const [isEditingFuelRate, setIsEditingFuelRate] = useState<boolean>(false);
  const [fuelSurchargeLoading, setFuelSurchargeLoading] = useState<boolean>(false);
  const [fuelSurchargeSource, setFuelSurchargeSource] = useState<'company' | 'mailplus' | 'none'>('mailplus');
  const [fuelSurchargeSourceMonth, setFuelSurchargeSourceMonth] = useState<string>('');
  const [fuelSurchargeExactMatch, setFuelSurchargeExactMatch] = useState<boolean>(true);
  const [liveServiceFuelSurcharge, setLiveServiceFuelSurcharge] = useState<string | undefined>(
    company.serviceFuelSurcharge
  );

  useEffect(() => {
    setLiveAdminFeeNotApplicable(company.accountAdminFeeNotApplicable);
    setLiveServiceFuelSurcharge(company.serviceFuelSurcharge);
  }, [company.id, company.accountAdminFeeNotApplicable, company.serviceFuelSurcharge]);

  // Customer-level eligibility for Admin Fee ("Yes" on accountAdminFeeNotApplicable blocks it)
  const isAdminFeeAllowed = useMemo(() => {
    const companyName = String(company?.companyName ?? (company as any)?.name ?? '').trim().toUpperCase();
    if (companyName.startsWith('SC -')) return false;
    const notApplicableVal = String(
      liveAdminFeeNotApplicable ?? company?.accountAdminFeeNotApplicable ?? ''
    ).trim().toLowerCase();
    if (notApplicableVal === 'yes') return false;
    const legacyAdminFee = String((company as any)?.accountAdminFee ?? '').trim().toLowerCase();
    if (legacyAdminFee === 'no') return false;
    return true;
  }, [liveAdminFeeNotApplicable, company]);

  // Customer-level eligibility for Fuel Surcharge ("No" on serviceFuelSurcharge blocks it)
  const isFuelSurchargeAllowed = useMemo(() => {
    const rawFuelSurcharge = String(
      liveServiceFuelSurcharge ?? (company as any)?.serviceFuelSurcharge ?? ''
    ).trim().toLowerCase();
    return rawFuelSurcharge !== 'no';
  }, [liveServiceFuelSurcharge, company]);

  useEffect(() => {
    if (isLockedToSubmittedSnapshot) return;
    if (!isAdminFeeAllowed && includeAdminFee) {
      setIncludeAdminFee(false);
    }
  }, [isLockedToSubmittedSnapshot, isAdminFeeAllowed, includeAdminFee]);

  useEffect(() => {
    if (isLockedToSubmittedSnapshot) return;
    if (!isFuelSurchargeAllowed && includeFuelSurcharge) {
      setIncludeFuelSurcharge(false);
    }
  }, [isLockedToSubmittedSnapshot, isFuelSurchargeAllowed, includeFuelSurcharge]);

  useEffect(() => {
    if (!isEditingFuelRate) {
      setFuelSurchargeInput(fuelSurchargePercent.toFixed(2));
    }
  }, [fuelSurchargePercent, isEditingFuelRate]);

  // Customer Invoice Template state
  const [template, setTemplate] = useState<CustomerInvoiceTemplate | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState<boolean>(false);
  const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
  const [deletingTemplate, setDeletingTemplate] = useState<boolean>(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
  const [isTemplateApplied, setIsTemplateApplied] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  // Previous-month service line memo suggestions state
  const [previousInvoices, setPreviousInvoices] = useState<Invoice[]>([]);
  const [loadingPreviousInvoices, setLoadingPreviousInvoices] = useState<boolean>(false);
  const [dismissedMemoSuggestionKeys, setDismissedMemoSuggestionKeys] = useState<Record<string, boolean>>({});
  const [selectedMemoLineIds, setSelectedMemoLineIds] = useState<Record<string, boolean>>({});
  const [appliedPrevMemoOfferSaveTemplate, setAppliedPrevMemoOfferSaveTemplate] = useState<boolean>(false);

  // Submission state & error diagnostics
  const [submitting, setSubmitting] = useState<boolean>(false);
  const updateSubmitting = useCallback((next: boolean) => {
    submitInFlightRef.current = next;
    setSubmitting(next);
  }, []);

  useEffect(() => {
    if (!submitting) return;
    setIsCustomerSwitcherOpen(false);
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [submitting]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<{
    message: string;
    rawResponse?: any;
    debugPayload?: any;
    timestamp?: string;
  } | null>(null);
  const [copiedError, setCopiedError] = useState<boolean>(false);
  const [capturingScreenshot, setCapturingScreenshot] = useState<boolean>(false);

  // Row popover open state for item picker
  const [activePickerRowId, setActivePickerRowId] = useState<string | null>(null);
  const [pickerSearchQuery, setPickerSearchQuery] = useState<string>('');
  const [serviceMenuSearch, setServiceMenuSearch] = useState<string>('');
  const [extraMenuSearch, setExtraMenuSearch] = useState<string>('');
  const [expandedMemoRowIds, setExpandedMemoRowIds] = useState<Record<string, boolean>>({});
  const [rateDecisionByLineId, setRateDecisionByLineId] = useState<Record<string, 'moving_forward' | 'one_off'>>({});
  const [isRateDiffDialogOpen, setIsRateDiffDialogOpen] = useState<boolean>(false);
  const [isZeroLineTotalDialogOpen, setIsZeroLineTotalDialogOpen] = useState<boolean>(false);
  const lineItemsCardRef = useRef<HTMLDivElement | null>(null);
  const [pendingCapturedExtras, setPendingCapturedExtras] = useState<CapturedExtra[]>([]);
  const [loadingCapturedExtras, setLoadingCapturedExtras] = useState<boolean>(false);

  // Company-scoped addresses (Only addresses belonging to this company and its sites/branches/parent)
  const [companyAddresses, setCompanyAddresses] = useState<Array<{
    id: string;
    label: string;
    companyName: string;
    poBox: string;
    street1: string;
    street2: string;
    suburb: string;
    state: string;
    postcode: string;
    abn: string;
    isDefault?: boolean;
  }>>([]);
  const [loadingCompanyAddresses, setLoadingCompanyAddresses] = useState<boolean>(false);
  const [addressFilterQuery, setAddressFilterQuery] = useState<string>('');
  const [isAddressPickerOpen, setIsAddressPickerOpen] = useState<boolean>(false);

  // Load all addresses belonging specifically to this company
  useEffect(() => {
    if (!open || !company?.id) return;

    let isMounted = true;
    async function fetchAllCompanyAddresses() {
      setLoadingCompanyAddresses(true);
      const list: Array<{
        id: string;
        label: string;
        companyName: string;
        poBox: string;
        street1: string;
        street2: string;
        suburb: string;
        state: string;
        postcode: string;
        abn: string;
        isDefault?: boolean;
      }> = [];

      const seenKeys = new Set<string>();
      const addIfUnique = (item: {
        id: string;
        label: string;
        companyName: string;
        poBox?: string;
        street1?: string;
        street2?: string;
        suburb?: string;
        state?: string;
        postcode?: string;
        abn?: string;
        isDefault?: boolean;
      }) => {
        const po = (item.poBox || '').trim();
        const s1 = (item.street1 || '').trim();
        const sub = (item.suburb || '').trim();
        const st = (item.state || 'NSW').trim().toUpperCase();
        const pc = (item.postcode || '').trim();
        const key = `${po}|${s1}|${sub}|${st}|${pc}`.toLowerCase();

        if ((!po && !s1 && !sub) || seenKeys.has(key)) return;
        seenKeys.add(key);

        list.push({
          id: item.id,
          label: item.label,
          companyName: item.companyName || company.companyName || 'Valued Customer',
          poBox: po,
          street1: s1,
          street2: (item.street2 || '').trim(),
          suburb: sub,
          state: st || 'NSW',
          postcode: pc,
          abn: item.abn || company.abn || '',
          isDefault: Boolean(item.isDefault)
        });
      };

      // 1. Company Primary Billing Address
      const billAddr = (company as any).billingAddress || {};
      addIfUnique({
        id: 'primary-billing',
        label: 'Primary Billing Address',
        companyName: billAddr.name || billAddr.companyName || company.companyName || '',
        poBox: (company as any).poBox || billAddr.poBox || '',
        street1: billAddr.street1 || billAddr.street || (company as any).street || '',
        street2: billAddr.street2 || '',
        suburb: billAddr.suburb || billAddr.city || (company as any).city || '',
        state: billAddr.state || company.state || 'NSW',
        postcode: billAddr.postcode || billAddr.postalCode || (company as any).postcode || '',
        abn: billAddr.abn || company.abn || '',
        isDefault: true
      });

      // 2. Company Physical / Head Office Address
      const physAddr = (company as any).address || (company as any).customerAddress || {};
      addIfUnique({
        id: 'head-office-phys',
        label: 'Head Office / Physical Address',
        companyName: company.companyName || '',
        poBox: (company as any).poBox || physAddr.poBox || '',
        street1: physAddr.street1 || physAddr.street || (company as any).street || '',
        street2: physAddr.street2 || '',
        suburb: physAddr.suburb || physAddr.city || (company as any).city || '',
        state: physAddr.state || company.state || 'NSW',
        postcode: physAddr.postcode || physAddr.postalCode || (company as any).postcode || '',
        abn: company.abn || ''
      });

      // 3. Company Embedded Locations Array
      if (Array.isArray((company as any).locations)) {
        (company as any).locations.forEach((loc: any, idx: number) => {
          const lAddr = loc.address || loc;
          addIfUnique({
            id: `loc-${idx}-${loc.id || loc.name || idx}`,
            label: `Location: ${loc.name || loc.locationName || `Site #${idx + 1}`}`,
            companyName: loc.name || company.companyName || '',
            poBox: loc.poBox || lAddr.poBox || '',
            street1: lAddr.street1 || lAddr.street || '',
            street2: lAddr.street2 || '',
            suburb: lAddr.suburb || lAddr.city || '',
            state: lAddr.state || 'NSW',
            postcode: lAddr.postcode || lAddr.postalCode || '',
            abn: loc.abn || company.abn || ''
          });
        });
      }

      // 4. Company Embedded Sites Array
      if (Array.isArray((company as any).sites)) {
        (company as any).sites.forEach((site: any, idx: number) => {
          const sAddr = site.address || site;
          addIfUnique({
            id: `site-${idx}-${site.id || site.name || idx}`,
            label: `Site: ${site.name || site.siteName || `Site #${idx + 1}`}`,
            companyName: site.name || company.companyName || '',
            poBox: site.poBox || sAddr.poBox || '',
            street1: sAddr.street1 || sAddr.street || '',
            street2: sAddr.street2 || '',
            suburb: sAddr.suburb || sAddr.city || '',
            state: sAddr.state || 'NSW',
            postcode: sAddr.postcode || sAddr.postalCode || '',
            abn: site.abn || company.abn || ''
          });
        });
      }

      // 5. Subcollection addresses from Firestore: companies/{company.id}/addresses
      try {
        const addrSubSnap = await getDocs(collection(firestore, 'companies', company.id, 'addresses'));
        if (!addrSubSnap.empty) {
          addrSubSnap.docs.forEach((docSnap) => {
            const d = docSnap.data();
            addIfUnique({
              id: `sub-addr-${docSnap.id}`,
              label: d.label || d.name || 'Additional Branch Address',
              companyName: d.companyName || company.companyName || '',
              poBox: d.poBox || '',
              street1: d.street1 || d.street || '',
              street2: d.street2 || '',
              suburb: d.suburb || d.city || '',
              state: d.state || 'NSW',
              postcode: d.postcode || d.postalCode || '',
              abn: d.abn || company.abn || ''
            });
          });
        }
      } catch (e) {
        console.warn('Could not fetch subcollection addresses:', e);
      }

      // 6. Child Branches in Firestore companies collection where parentCompanyId === company.id
      try {
        const childSnap = await getDocs(query(collection(firestore, 'companies'), where('parentCompanyId', '==', company.id), limit(25)));
        if (!childSnap.empty) {
          childSnap.docs.forEach((childDoc) => {
            const cd = childDoc.data();
            const cAddr = cd.billingAddress || cd.address || cd.customerAddress || {};
            addIfUnique({
              id: `child-${childDoc.id}`,
              label: `Branch: ${cd.companyName || cd.name || 'Branch'}`,
              companyName: cd.companyName || cd.name || company.companyName || '',
              poBox: cd.poBox || cAddr.poBox || '',
              street1: cAddr.street1 || cAddr.street || cd.street || '',
              street2: cAddr.street2 || '',
              suburb: cAddr.suburb || cAddr.city || cd.city || '',
              state: cAddr.state || cd.state || 'NSW',
              postcode: cAddr.postcode || cAddr.postalCode || cd.postcode || '',
              abn: cd.abn || company.abn || ''
            });
          });
        }
      } catch (e) {
        console.warn('Could not fetch child companies:', e);
      }

      // 7. Parent Company Address if this company has parentCompanyId
      const parentId = (company as any).parentCompanyId || (company as any).parentId;
      if (parentId) {
        try {
          const parentSnap = await getDocs(query(collection(firestore, 'companies'), where('__name__', '==', parentId), limit(1)));
          if (!parentSnap.empty) {
            const pd = parentSnap.docs[0].data();
            const pAddr = pd.billingAddress || pd.address || pd.customerAddress || {};
            addIfUnique({
              id: `parent-${parentSnap.docs[0].id}`,
              label: `Head Office / Parent: ${pd.companyName || 'Parent Company'}`,
              companyName: pd.companyName || company.companyName || '',
              poBox: pd.poBox || pAddr.poBox || '',
              street1: pAddr.street1 || pAddr.street || pd.street || '',
              street2: pAddr.street2 || '',
              suburb: pAddr.suburb || pAddr.city || pd.city || '',
              state: pAddr.state || pd.state || 'NSW',
              postcode: pAddr.postcode || pAddr.postalCode || pd.postcode || '',
              abn: pd.abn || company.abn || ''
            });
          }
        } catch (e) {
          console.warn('Could not fetch parent company:', e);
        }
      }

      if (isMounted) {
        setCompanyAddresses(list);
        setLoadingCompanyAddresses(false);
      }
    }

    fetchAllCompanyAddresses();
    return () => {
      isMounted = false;
    };
  }, [open, company?.id]);

  // Fetch linked counterpart account for Secure Cash customer
  useEffect(() => {
    if (!open || !isSecureCashParent) {
      setLinkedCompany(null);
      return;
    }

    let isMounted = true;
    async function fetchLinkedCounterpart() {
      setLoadingLinkedCompany(true);
      try {
        const targetId = company.linkedSpecialAccountId;
        const targetCol = company.linkedSpecialAccountCollection || 'companies';

        if (targetId) {
          let snap = await getDoc(doc(firestore, targetCol, targetId));
          if (!snap.exists() && targetCol === 'companies') {
            snap = await getDoc(doc(firestore, 'leads', targetId));
          }
          if (snap.exists() && isMounted) {
            setLinkedCompany({ id: snap.id, ...snap.data() } as Lead);
            return;
          }
        }

        // Try finding by specialCustomerGroupId
        if (company.specialCustomerGroupId) {
          const qSnap = await getDocs(query(
            collection(firestore, 'companies'),
            where('specialCustomerGroupId', '==', company.specialCustomerGroupId),
            limit(5)
          ));
          const match = qSnap.docs.find(d => d.id !== company.id && (d.data().specialBillingRole === 'End Customer' || !d.data().companyName?.toLowerCase().startsWith('sc - ')));
          if (match && isMounted) {
            setLinkedCompany({ id: match.id, ...match.data() } as Lead);
            return;
          }
        }

        // Fallback: search by clean company name
        const cleanName = cleanSpecialCustomerName(company.companyName);
        if (cleanName) {
          const qSnap = await getDocs(query(collection(firestore, 'companies'), limit(150)));
          const match = qSnap.docs.find(d => {
            if (d.id === company.id) return false;
            const dName = cleanSpecialCustomerName(d.data().companyName);
            return dName.toLowerCase() === cleanName.toLowerCase();
          });
          if (match && isMounted) {
            setLinkedCompany({ id: match.id, ...match.data() } as Lead);
            return;
          }
        }
      } catch (e) {
        console.warn('[CreateInvoiceDialog] Failed to fetch linked counterpart company:', e);
      } finally {
        if (isMounted) setLoadingLinkedCompany(false);
      }
    }

    fetchLinkedCounterpart();

    return () => {
      isMounted = false;
    };
  }, [open, isSecureCashParent, company.linkedSpecialAccountId, company.linkedSpecialAccountCollection, company.specialCustomerGroupId, company.companyName, company.id]);

  // Helper to toggle a single day (Mon, Tue, Wed, Thu, Fri) in frequency
  const toggleWeekdayInFrequency = (lineId: string, dayToToggle: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri') => {
    setLines(prev =>
      prev.map(item => {
        if (item.id !== lineId) return item;

        const wasFortnightly = isFortnightlyFrequency(item.frequency);
        const currentNorm = normalizeFrequencyDays(item.frequency);
        const currentDays: string[] = Array.isArray(currentNorm) ? [...currentNorm] : [];

        let nextDays: string[];
        if (currentDays.includes(dayToToggle)) {
          nextDays = currentDays.filter(d => d !== dayToToggle);
        } else {
          const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
          nextDays = [...currentDays, dayToToggle].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        }

        const nextFreq = wasFortnightly
          ? (nextDays.length > 0 ? `Fortnightly (${nextDays.join(',')})` : 'Fortnightly')
          : (nextDays.length > 0 ? nextDays.join(',') : '');

        if (item.rateType === 'monthly') {
          return {
            ...item,
            frequency: nextFreq,
            qty: item.qty > 0 ? item.qty : 1,
            amount: Number(((item.qty > 0 ? item.qty : 1) * item.rate).toFixed(2)),
            isAutoCalculated: false,
            calcBreakdown: undefined
          };
        }

        let newQty = 0;
        let calc: ServiceFrequencyCalculation | undefined;
        if (nextFreq && startDateStr && endDateStr) {
          calc = calculateServiceWorkingDays(startDateStr, endDateStr, nextFreq, customerState);
          newQty = calc.billableDaysCount;
        }

        return {
          ...item,
          frequency: nextFreq,
          qty: newQty,
          amount: Number((newQty * item.rate).toFixed(2)),
          isAutoCalculated: Boolean(nextFreq),
          calcBreakdown: calc
        };
      })
    );
  };

  // Customer state for public holiday calculation (automatically adapts if billing state changes)
  const customerState = useMemo(() => {
    return normalizeState(billingState || company.address?.state || company.state || 'NSW');
  }, [billingState, company]);

  // Helper to deduplicate draft invoice lines that represent the same service (e.g. code vs netsuiteItemName)
  const deduplicateDraftLines = useCallback((draftLines: InvoiceLineDraft[], catalog: ServiceCatalogItem[]): InvoiceLineDraft[] => {
    const result: InvoiceLineDraft[] = [];
    for (const line of draftLines) {
      if (line.itemType !== 'service') {
        result.push(line);
        continue;
      }
      const existingIdx = result.findIndex(existing =>
        existing.itemType === 'service' &&
        (existing.billingTarget || 'parent') === (line.billingTarget || 'parent') &&
        areSameServiceItem(existing, line, catalog) &&
        (existing.segmentStartDate || '') === (line.segmentStartDate || '') &&
        (existing.segmentEndDate || '') === (line.segmentEndDate || '') &&
        ((!existing.segmentStartDate && !line.segmentStartDate) || Number(existing.rate || 0) === Number(line.rate || 0))
      );
      if (existingIdx === -1) {
        result.push(line);
      } else {
        const existing = result[existingIdx];
        const existingHasFreq = Boolean((existing.frequency || '').trim());
        const incomingHasFreq = Boolean((line.frequency || '').trim());
        const preferIncoming = (!existingHasFreq && incomingHasFreq) || (existing.qty === 0 && line.qty > 0);
        const mergedRate = (line.rate != null && line.rate > 0) ? line.rate : existing.rate;
        const base = preferIncoming ? line : existing;
        const finalQty = base.qty;
        const finalAmount = Number((finalQty * mergedRate).toFixed(2));
        result[existingIdx] = {
          ...existing,
          ...base,
          id: existing.id,
          itemId: base.itemId || existing.itemId,
          itemName: base.itemName || existing.itemName,
          itemCode: base.itemCode || existing.itemCode,
          displayName: base.displayName || base.itemName || existing.displayName,
          itemDetails: (base.itemDetails || '').trim() || (existing.itemDetails || '').trim(),
          rate: mergedRate,
          qty: finalQty,
          amount: finalAmount,
        };
      }
    }
    const seenIds = new Set<string>();
    return result.map((line, idx) => {
      let resolvedId = line.id || `line-item-${idx}-${line.itemId || line.itemCode || idx}`;
      if (seenIds.has(resolvedId)) {
        resolvedId = `${resolvedId}-${idx}`;
      }
      seenIds.add(resolvedId);
      return resolvedId === line.id ? line : { ...line, id: resolvedId };
    });
  }, []);

  // Fetch Firestore 'services' collection when dialog opens
  useEffect(() => {
    if (!open) return;

    let isMounted = true;
    setLoadingServices(true);

    const fetchFirestoreServices = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'services'));

        if (!snap.empty && isMounted) {
          const loaded: ServiceCatalogItem[] = snap.docs
            .map(doc => normalizeServiceDocToCatalogItem(doc.id, doc.data()))
            .filter(Boolean) as ServiceCatalogItem[];

          // Sort by itemName
          loaded.sort((a, b) => a.itemName.localeCompare(b.itemName));
          catalogItemsRef.current = loaded;
          setCatalogItems(loaded);

          // Update any active draft line items to match resolved netsuiteItemId & netsuiteItemName
          setLines(prevLines => {
            if (prevLines.length === 0) return prevLines;
            const mapped = prevLines.map(line => {
              const matched = resolveServiceCatalogItem(line, loaded);
              if (!matched) return line;
              const isExtraLine = (line.itemType || matched.itemType) === 'extra' || matched.itemType === 'extra';
              const isFixed = isExtraLine ? (matched.isFixedRate ?? line.isFixedRate) : false;
              const shouldSnapFixedRate =
                isFixed &&
                !line.id.startsWith('line-existing-') &&
                matched.defaultRate > 0;
              const nextRate = shouldSnapFixedRate ? matched.defaultRate : line.rate;
              return {
                ...line,
                itemId: matched.netsuiteItemId || matched.itemId || line.itemId,
                itemName: matched.netsuiteItemName || matched.itemName || line.itemName,
                itemCode: matched.code || line.itemCode,
                displayName: matched.netsuiteItemName || line.displayName,
                itemType: (isExtraLine ? 'extra' : 'service') as 'extra' | 'service',
                isFixedRate: isFixed,
                rate: nextRate,
                amount: shouldSnapFixedRate ? Number((line.qty * nextRate).toFixed(2)) : line.amount,
                gstApplicable: line.gstApplicable ?? matched.gstApplicable ?? 'Yes'
              };
            });
            return deduplicateDraftLines(mapped, loaded);
          });
        }
      } catch (err) {
        console.warn('[CreateInvoiceDialog] Failed to fetch services collection:', err);
      } finally {
        if (isMounted) setLoadingServices(false);
      }
    };

    fetchFirestoreServices();

    return () => {
      isMounted = false;
    };
  }, [open, deduplicateDraftLines]);

  // Load all franchisees from Firestore
  useEffect(() => {
    if (!open) return;
    let isMounted = true;
    async function fetchFranchisees() {
      setLoadingFranchisees(true);
      try {
        const list = await getAllFranchisees();
        if (isMounted) {
          setFranchiseesList(list || []);
        }
      } catch (err) {
        console.warn('[CreateInvoiceDialog] Failed to fetch franchisees:', err);
      } finally {
        if (isMounted) setLoadingFranchisees(false);
      }
    }
    fetchFranchisees();
    return () => {
      isMounted = false;
    };
  }, [open]);

  const mergeCapturedExtrasIntoDraftLines = useCallback((
    currentLines: InvoiceLineDraft[],
    extras: CapturedExtra[],
    catalog: ServiceCatalogItem[]
  ): InvoiceLineDraft[] => {
    if (!extras || extras.length === 0) return currentLines;
    const alreadyIncludedIds = new Set<string>();
    for (const l of currentLines) {
      if (Array.isArray(l.capturedExtraIds)) {
        for (const id of l.capturedExtraIds) alreadyIncludedIds.add(id);
      }
    }
    const remaining = extras.filter(ext => !alreadyIncludedIds.has(ext.id));
    if (remaining.length === 0) return currentLines;

    const grouped = groupCapturedExtrasForInvoice(remaining, catalog);
    if (grouped.length === 0) return currentLines;

    const appended: InvoiceLineDraft[] = grouped.map((g, idx) => ({
      id: `line-mobile-extra-${Date.now()}-${idx}-${g.itemId}`,
      itemId: g.itemId,
      itemName: g.itemName,
      itemCode: g.itemCode,
      displayName: g.itemName,
      itemType: 'extra',
      isFixedRate: g.isFixedRate,
      frequency: 'Adhoc',
      rateType: 'per_service',
      qty: g.qty,
      rate: g.rate,
      amount: g.amount,
      itemDetails: g.itemDetails,
      isAutoCalculated: false,
      billingTarget: isSecureCashParent ? 'linked' : 'parent',
      gstApplicable: g.gstApplicable,
      isMobileCapturedExtra: true,
      capturedExtraIds: g.capturedExtraIds,
    }));

    return [...currentLines, ...appended];
  }, [isSecureCashParent]);

  // Fetch pending mobile-captured extras for this customer & billingMonth
  useEffect(() => {
    if (!open || !company?.id || !activeBillingYearMonth) {
      setPendingCapturedExtras([]);
      return;
    }

    let isMounted = true;
    setLoadingCapturedExtras(true);
    fetch(
      `/api/invoices/captured-extras?companyId=${encodeURIComponent(company.id)}&billingMonth=${encodeURIComponent(activeBillingYearMonth)}&status=pending`
    )
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!isMounted) return;
        const extras: CapturedExtra[] = Array.isArray(data?.extras) ? data.extras : [];
        setPendingCapturedExtras(extras);
      })
      .catch(err => {
        console.warn('[CreateInvoiceDialog] Failed to fetch pending captured extras:', err);
        if (isMounted) setPendingCapturedExtras([]);
      })
      .finally(() => {
        if (isMounted) setLoadingCapturedExtras(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open, company?.id, activeBillingYearMonth]);

  // Automatically merge pending mobile-captured extras into new (non-existing) invoices once template/defaults finish loading
  useEffect(() => {
    if (!open || loadingTemplate || loadingCapturedExtras) return;
    if (validExistingMonthInvoice) return;
    if (pendingCapturedExtras.length === 0) return;

    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
    setLines(prev => mergeCapturedExtrasIntoDraftLines(prev, pendingCapturedExtras, activeCatalog));
  }, [
    open,
    loadingTemplate,
    loadingCapturedExtras,
    validExistingMonthInvoice,
    pendingCapturedExtras,
    catalogItems,
    mergeCapturedExtrasIntoDraftLines,
  ]);

  // Split into available services and available extras
  const availableServices = useMemo(() => {
    return catalogItems.filter(item => item.itemType === 'service');
  }, [catalogItems]);

  const availableExtras = useMemo(() => {
    return catalogItems.filter(item => item.itemType === 'extra');
  }, [catalogItems]);

  // Filtered franchisees for search in selector (strictly sorted in alphabetical order)
  const filteredFranchisees = useMemo(() => {
    const list = [...franchiseesList].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true })
    );
    if (!franchiseeFilterQuery.trim()) return list;
    const q = franchiseeFilterQuery.toLowerCase().trim();
    return list.filter(f =>
      (f.name || '').toLowerCase().includes(q) ||
      String(f.internalId || '').toLowerCase().includes(q) ||
      String(f.id || '').toLowerCase().includes(q)
    );
  }, [franchiseesList, franchiseeFilterQuery]);

  const handleSelectFranchisee = (f: Franchisee) => {
    const resolvedId = String(f.internalId || f.id || '').trim();
    setFranchiseeId(resolvedId);
    setFranchiseeName(f.name);
    setIsFranchiseePickerOpen(false);
    setErrorMessage(null);

    // Auto-persist to company profile in background
    if (company?.id && resolvedId) {
      const compRef = doc(firestore, 'companies', company.id);
      updateDoc(compRef, {
        franchisee_id: resolvedId,
        franchisee: f.name
      }).catch(() => { });
    }
  };

  // Set default dates on preset change
  const setPresetDates = useCallback((preset: 'lastMonth' | 'thisMonth' | 'custom') => {
    if (isFranchiseeRole) return;
    hasUserEditedDatesRef.current = true;
    setPeriodPreset(preset);
    const now = new Date();
    if (preset === 'lastMonth') {
      const prevMonthDate = subMonths(now, 1);
      const start = startOfMonth(prevMonthDate);
      const end = endOfMonth(prevMonthDate);
      const sStart = format(start, 'dd/MM/yyyy');
      const sEnd = format(end, 'dd/MM/yyyy');
      setStartDateStr(sStart);
      setEndDateStr(sEnd);
      setInvoiceDateStr(sEnd);
    } else if (preset === 'thisMonth') {
      const start = startOfMonth(now);
      const end = endOfMonth(now);
      const sStart = format(start, 'dd/MM/yyyy');
      const sEnd = format(end, 'dd/MM/yyyy');
      setStartDateStr(sStart);
      setEndDateStr(sEnd);
      setInvoiceDateStr(sEnd);
    }
  }, [isFranchiseeRole]);

  // Resolve the company's existing rate for a service from the companies collection (company.services / liveCompanyServices).
  // Returns the numeric rate if the service already exists on the company with a positive rate, or null if not.
  const getCompanyServiceRate = useCallback((serviceItem: ServiceCatalogItem | string): number | null => {
    const primaryServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (Array.isArray(company.services) ? company.services : []);
    const linkedServices = Array.isArray(linkedCompany?.services) ? linkedCompany.services : [];
    const combinedServices = [...primaryServices, ...linkedServices];
    if (combinedServices.length === 0) return null;

    const matched = combinedServices.find((s: any) => areSameServiceItem(s, serviceItem, catalogItems));
    if (!matched) return null;

    const rawRate = (matched as any).rate ?? (matched as any).price;
    if (rawRate === undefined || rawRate === null || String(rawRate).trim() === '') return null;
    const parsed = Number(rawRate);
    if (isNaN(parsed) || parsed <= 0) return null;
    return parsed;
  }, [liveCompanyServices, company.services, linkedCompany?.services, catalogItems]);

  // Compare a service line's invoice rate against the rate stored in the companies collection
  const getLineRateDiffFromCompany = useCallback((line: InvoiceLineDraft): {
    isDifferent: boolean;
    companyRate: number | null;
    invoiceRate: number;
    existsOnCompany: boolean;
  } => {
    const invoiceRate = Number((Number(line.rate) || 0).toFixed(2));
    if (line.itemType !== 'service') {
      return { isDifferent: false, companyRate: null, invoiceRate, existsOnCompany: false };
    }

    const primaryServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (Array.isArray(company.services) ? company.services : []);
    const linkedServices = Array.isArray(linkedCompany?.services) ? linkedCompany.services : [];
    const combinedServices = [...primaryServices, ...linkedServices];

    const matched = combinedServices.find((s: any) =>
      areSameServiceItem(s, line.itemCode || line.itemName || line, catalogItems)
    );

    if (!matched) {
      return {
        isDifferent: invoiceRate > 0,
        companyRate: null,
        invoiceRate,
        existsOnCompany: false,
      };
    }

    const rawRate = (matched as any).rate ?? (matched as any).price;
    const parsed = rawRate !== undefined && rawRate !== null && String(rawRate).trim() !== ''
      ? Number(rawRate)
      : 0;
    const companyRate = !isNaN(parsed) && parsed >= 0 ? Number(parsed.toFixed(2)) : 0;

    return {
      isDifferent: Math.abs(invoiceRate - companyRate) > 0.005,
      companyRate,
      invoiceRate,
      existsOnCompany: true,
    };
  }, [liveCompanyServices, company.services, linkedCompany?.services, catalogItems]);

  // Resolve the company's existing frequency for a service from the companies collection
  const getCompanyServiceFrequency = useCallback((serviceItem: ServiceCatalogItem | string): string | null => {
    const primaryServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (Array.isArray(company.services) ? company.services : []);
    const linkedServices = Array.isArray(linkedCompany?.services) ? linkedCompany.services : [];
    const combinedServices = [...primaryServices, ...linkedServices];
    if (combinedServices.length === 0) return null;

    const matched = combinedServices.find((s: any) => areSameServiceItem(s, serviceItem, catalogItems));
    if (!matched || matched.frequency === undefined || matched.frequency === null) return null;

    if (isFortnightlyFrequency(matched.frequency)) {
      const norm = normalizeFrequencyDays(matched.frequency);
      if (Array.isArray(norm) && norm.length > 0) {
        return `Fortnightly (${norm.join(',')})`;
      }
      return 'Fortnightly';
    }
    const norm = normalizeFrequencyDays(matched.frequency);
    if (norm === 'Adhoc') return 'Adhoc';
    if (Array.isArray(norm) && norm.length > 0) return norm.join(',');
    return null;
  }, [liveCompanyServices, company.services, linkedCompany?.services, catalogItems]);

  // Resolve the company's billing rateType ('per_service' | 'monthly') for a service
  const getCompanyServiceRateType = useCallback((serviceItem: ServiceCatalogItem | string): 'per_service' | 'monthly' => {
    const primaryServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (Array.isArray(company.services) ? company.services : []);
    const linkedServices = Array.isArray(linkedCompany?.services) ? linkedCompany.services : [];
    const combinedServices = [...primaryServices, ...linkedServices];
    if (combinedServices.length === 0) return 'per_service';

    const matched = combinedServices.find((s: any) => areSameServiceItem(s, serviceItem, catalogItems));
    return (matched as any)?.rateType === 'monthly' ? 'monthly' : 'per_service';
  }, [liveCompanyServices, company.services, linkedCompany?.services, catalogItems]);

  // Resolve the company's configured description / details for a service
  const getCompanyServiceDescription = useCallback((serviceItem: ServiceCatalogItem | string): string => {
    const primaryServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (Array.isArray(company.services) ? company.services : []);
    const linkedServices = Array.isArray(linkedCompany?.services) ? linkedCompany.services : [];
    const combinedServices = [...primaryServices, ...linkedServices];
    if (combinedServices.length === 0) return '';

    const matched = combinedServices.find((s: any) => areSameServiceItem(s, serviceItem, catalogItems));
    if (!matched) return '';
    return String(matched.description || (matched as any).details || '').trim();
  }, [liveCompanyServices, company.services, linkedCompany?.services, catalogItems]);

  const companyCancellationYmd = useMemo(
    () => resolveCompanyCancellationYmd(company),
    [company]
  );

  const territorySplitWindow = useMemo(() => {
    if (!isFranchiseeRole) return null;
    const monthKey =
      (initialBillingMonth && /^\d{4}-\d{2}$/.test(initialBillingMonth)
        ? initialBillingMonth
        : activeBillingYearMonth) || '';
    if (!monthKey) return null;
    const identity = extractViewerFranchiseeIdentity(userProfile);
    return resolveCustomerBillingWindowForFranchisee(
      company,
      identity.ids,
      identity.names,
      monthKey
    );
  }, [isFranchiseeRole, initialBillingMonth, activeBillingYearMonth, userProfile, company]);

  // Helper to build standard line items from company services
  const buildDefaultCompanyLines = useCallback((sStart: string, sEnd: string, stateOverride?: string): InvoiceLineDraft[] => {
    const effectiveState = stateOverride ? normalizeState(stateOverride) : customerState;
    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
    const initialLines: InvoiceLineDraft[] = [];
    const sourceServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (company.services || []);
    const resolvedSegments = resolveServiceBillingSegments({
      periodStart: sStart,
      periodEnd: sEnd,
      currentServices: sourceServices,
      serviceHistory: liveServiceHistory,
      scheduledServiceChange: liveScheduledServiceChange,
      catalog: activeCatalog,
      cancellationDate: companyCancellationYmd,
    });

    if (resolvedSegments.length > 0) {
      resolvedSegments.forEach((seg, idx: number) => {
        const s = seg.service;
        const cat = resolveServiceCatalogItem(s, activeCatalog);
        const normFreq = normalizeFrequencyDays(s.frequency);
        const isAdhocFreq = normFreq === 'Adhoc';
        let freq = '';
        if (isAdhocFreq) {
          freq = 'Adhoc';
        } else if (Array.isArray(normFreq) && normFreq.length > 0) {
          freq = normFreq.join(',');
        } else if (Array.isArray(s.frequency) && s.frequency.length > 0) {
          freq = s.frequency.join(',');
        } else if (typeof s.frequency === 'string' && s.frequency.trim()) {
          freq = s.frequency.trim();
        }

        const isExtra = cat?.itemType === 'extra';
        const isFixed = isExtra ? (cat?.isFixedRate ?? false) : false;
        const isMonthlyRate = !isExtra && (s as any).rateType === 'monthly';
        const companyRate = s.rate != null && !isNaN(Number(s.rate)) && Number(s.rate) > 0 ? Number(s.rate) : 0;
        const rate = isFixed ? (cat?.defaultRate || 0) : companyRate;

        const segStart = seg.segmentStartDate || sStart;
        const segEnd = seg.segmentEndDate || sEnd;
        const calc = (!isExtra && !isMonthlyRate && freq && !isAdhocFreq) ? calculateServiceWorkingDays(segStart, segEnd, freq, effectiveState) : undefined;
        const computedQty = (isExtra || isMonthlyRate) ? 1 : (calc ? calc.billableDaysCount : 0);
        const computedAmount = Number((computedQty * rate).toFixed(2));

        const resolvedItemId = String(
          cat?.netsuiteItemId ||
          cat?.itemId ||
          (s as any).netsuiteItemId ||
          (s as any).itemId ||
          (s as any).id ||
          ''
        ).trim();
        const resolvedItemName = String(
          cat?.netsuiteItemName ||
          cat?.itemName ||
          (s as any).netsuiteItemName ||
          s.name ||
          (s as any).code ||
          (s as any).service ||
          ''
        ).trim();
        const resolvedCode = String(
          cat?.code ||
          (s as any).code ||
          s.name ||
          (s as any).service ||
          ''
        ).trim();

        const isAllowedOnParent = isSecureCashParentAllowedService(resolvedCode) || isSecureCashParentAllowedService(resolvedItemName);
        const billingTarget: 'parent' | 'linked' = isSecureCashParent
          ? (isAllowedOnParent ? 'parent' : 'linked')
          : 'parent';
        const serviceDesc = String(s.description || (s as any).details || '').trim();

        initialLines.push({
          id: `line-init-${idx}-${resolvedItemId || resolvedCode}-${seg.segmentStartYmd}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          displayName: resolvedItemName,
          itemType: isExtra ? 'extra' : 'service',
          isFixedRate: isFixed,
          frequency: isExtra ? 'Adhoc' : (isAdhocFreq ? 'Adhoc' : freq),
          rateType: isMonthlyRate ? 'monthly' : 'per_service',
          qty: computedQty,
          rate: rate,
          amount: computedAmount,
          itemDetails: serviceDesc,
          isAutoCalculated: !isExtra && !isMonthlyRate && Boolean(freq) && !isAdhocFreq,
          calcBreakdown: calc,
          billingTarget,
          gstApplicable: cat?.gstApplicable ?? 'Yes',
          segmentStartDate: seg.isProratedSplit ? segStart : undefined,
          segmentEndDate: seg.isProratedSplit ? segEnd : undefined,
          isHistoricalSegment: seg.isHistoricalSegment,
          isFutureScheduled: seg.isFutureScheduled,
          segmentTag: seg.segmentTag,
        });
      });
    }

    // For Secure Cash Parent accounts: ensure Counter Banking is present on the parent invoice
    if (isSecureCashParent) {
      const hasParentCB = initialLines.some(l => l.billingTarget === 'parent' || isSecureCashParentAllowedService(l.itemCode || l.itemName));
      if (!hasParentCB) {
        const cbCat = activeCatalog.find(c => c.itemId === '30' || c.code === 'CB');
        const calc = calculateServiceWorkingDays(sStart, sEnd, 'Mon,Tue,Wed,Thu,Fri', effectiveState);
        const cbCompanyRate = getCompanyServiceRate(cbCat || 'CB');
        const defaultRate = cbCompanyRate !== null ? cbCompanyRate : 0;
        const cbDesc = getCompanyServiceDescription(cbCat || 'CB');
        initialLines.unshift({
          id: `line-cb-default-${cbCat?.netsuiteItemId || cbCat?.itemId || '30'}`,
          itemId: cbCat?.netsuiteItemId || cbCat?.itemId || '30',
          itemName: cbCat?.netsuiteItemName || cbCat?.itemName || 'Counter Banking',
          itemCode: cbCat?.code || 'CB',
          displayName: cbCat?.netsuiteItemName || cbCat?.itemName || 'Counter Banking',
          itemType: 'service',
          isFixedRate: false,
          frequency: 'Mon,Tue,Wed,Thu,Fri',
          qty: calc.billableDaysCount,
          rate: defaultRate,
          amount: Number((calc.billableDaysCount * defaultRate).toFixed(2)),
          itemDetails: cbDesc,
          isAutoCalculated: true,
          calcBreakdown: calc,
          billingTarget: 'parent',
          gstApplicable: cbCat?.gstApplicable ?? 'Yes'
        });
      }
    }

    return deduplicateDraftLines(initialLines, activeCatalog);
  }, [company, liveCompanyServices, liveServiceHistory, liveScheduledServiceChange, catalogItems, customerState, isSecureCashParent, deduplicateDraftLines, getCompanyServiceRate, getCompanyServiceDescription]);

  // Helper to determine if account administration fee is applicable for this customer
  const isCompanyAccountAdminFeeApplicable = useCallback((comp: any): boolean => {
    // Added only if "accountAdminFeeNotApplicable" is not present or blank.
    // If set to "Yes" (or company name starts with "SC -"), then admin fee should not be added.
    const companyName = String(comp?.companyName ?? comp?.name ?? '').trim().toUpperCase();
    if (companyName.startsWith('SC -')) return false;
    const notApplicableVal = String(comp?.accountAdminFeeNotApplicable ?? '').trim().toLowerCase();
    if (notApplicableVal === 'yes') return false;
    const legacyAdminFee = String(comp?.accountAdminFee ?? '').trim().toLowerCase();
    if (legacyAdminFee === 'no') return false;
    return true;
  }, []);

  // Helper to apply a loaded CustomerInvoiceTemplate
  const applyTemplateToDialog = useCallback((tmpl: CustomerInvoiceTemplate, sStart: string, sEnd: string, stateOverride?: string) => {
    const effectiveState = stateOverride ? normalizeState(stateOverride) : customerState;
    setTemplate(tmpl);
    setIsTemplateApplied(true);
    setHasUnsavedChanges(false);

    const shouldIncludeAdmin = isCompanyAccountAdminFeeApplicable(company);
    if (!shouldIncludeAdmin) {
      setIncludeAdminFee(false);
    } else if (tmpl.includeAdminFee !== undefined) {
      setIncludeAdminFee(tmpl.includeAdminFee);
    } else {
      setIncludeAdminFee(true);
    }
    // Admin fee rate ($9.00) and quantity (1) are fixed and cannot be overridden by templates or users
    setAdminFeeQty(1);
    setAdminFeeRate(9.00);

    // Fuel surcharge rate is strictly controlled by company profile or MailPlus monthly default (never overridden by template)
    const rawFuelSurcharge = String((company as any)?.serviceFuelSurcharge ?? '').trim().toLowerCase();
    const rawFuelValue = (company as any)?.serviceFuelSurchargeValue;
    const isFixedFuel = (company as any)?.fixedFuelSurcharge === true;
    if (rawFuelSurcharge === 'no') {
      setIncludeFuelSurcharge(false);
      setFuelSurchargeSource('none');
    } else {
      if (tmpl.includeFuelSurcharge !== undefined) {
        setIncludeFuelSurcharge(tmpl.includeFuelSurcharge);
      }
      if (isFixedFuel && rawFuelValue !== undefined && rawFuelValue !== null && String(rawFuelValue).trim() !== '') {
        const parsed = parseFloat(String(rawFuelValue).replace('%', '').trim());
        if (!isNaN(parsed)) {
          setFuelSurchargePercent(parsed);
          setFuelSurchargeSource('company');
        }
      }
    }
    if (tmpl.invoiceType) {
      const rawType = String(tmpl.invoiceType).trim();
      const lowerType = rawType.toLowerCase();
      setInvoiceType(
        !rawType ||
          rawType === '- None -' ||
          lowerType === 'service invoice' ||
          lowerType === 'serivce invoice' ||
          lowerType === 'serivce' ||
          lowerType === 'standard service'
          ? 'Service'
          : rawType
      );
    }
    if (tmpl.location) setLocation(tmpl.location);
    if (tmpl.department) setDepartment(tmpl.department);

    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
    const mappedLines: InvoiceLineDraft[] = (tmpl.lines || [])
      .filter(l => {
        const name = String(l.itemName || l.displayName || (l as any).service || '').trim().toLowerCase();
        const code = String(l.itemCode || '').trim().toLowerCase();
        const id = String(l.itemId || '').trim().toLowerCase();
        return (
          id !== 'fuel_surcharge' &&
          !id.includes('fuel_surcharge') &&
          !code.includes('fuel_surcharge') &&
          !name.includes('fuel surcharge')
        );
      })
      .map((l, idx) => {
        const cat = resolveServiceCatalogItem(l, activeCatalog);
        const resolvedItemId = cat?.netsuiteItemId || cat?.itemId || String(l.itemId || '').trim();
        const resolvedItemName = cat?.netsuiteItemName || cat?.itemName || String(l.itemName || '').trim();
        const resolvedCode = cat?.code || String(l.itemCode || l.itemName || '').trim();

        const resolvedItemType = (cat?.itemType === 'extra' || l.itemType === 'extra') ? 'extra' : 'service';
        const isFixed = resolvedItemType === 'extra' ? Boolean(cat?.isFixedRate || l.isFixedRate) : false;
        const resolvedRate = isFixed && cat && cat.defaultRate > 0
          ? cat.defaultRate
          : (Number(l.rate || 0) > 0
            ? Number(l.rate)
            : (resolvedItemType === 'extra'
              ? (cat?.defaultRate ?? 0)
              : (getCompanyServiceRate(resolvedCode || resolvedItemName) ?? 0)));

        const isAdhocFreq = normalizeFrequencyDays(l.frequency) === 'Adhoc';
        const resolvedFrequency = isAdhocFreq ? 'Adhoc' : (l.frequency || '');
        const resolvedRateType: 'per_service' | 'monthly' =
          resolvedItemType === 'service' &&
            (l.rateType === 'monthly' || getCompanyServiceRateType(resolvedCode || resolvedItemName) === 'monthly')
            ? 'monthly'
            : 'per_service';

        let qty = l.qty || 0;
        let amount = l.amount || 0;
        let calc: ServiceFrequencyCalculation | undefined;

        if (resolvedRateType === 'monthly') {
          qty = qty > 0 ? qty : 1;
          amount = Number((qty * resolvedRate).toFixed(2));
        } else if (l.isAutoCalculated && resolvedFrequency && !isAdhocFreq && resolvedItemType === 'service') {
          calc = calculateServiceWorkingDays(sStart, sEnd, resolvedFrequency, effectiveState);
          qty = calc.billableDaysCount;
          amount = Number((qty * resolvedRate).toFixed(2));
        } else {
          amount = Number((qty * resolvedRate).toFixed(2));
        }

        const isAllowedOnParent = isSecureCashParentAllowedService(resolvedCode || resolvedItemName);
        const target: 'parent' | 'linked' = isSecureCashParent
          ? (isAllowedOnParent ? 'parent' : 'linked')
          : ((l as any).billingTarget || 'parent');
        const fallbackDesc = resolvedItemType === 'service'
          ? getCompanyServiceDescription(cat || resolvedCode || resolvedItemName)
          : '';

        return {
          id: l.id || `line-tmpl-${idx}-${resolvedItemId || resolvedCode}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          displayName: resolvedItemName || l.displayName || l.itemName || '',
          itemType: resolvedItemType,
          isFixedRate: isFixed,
          frequency: resolvedFrequency,
          rateType: resolvedRateType,
          qty,
          rate: resolvedRate,
          amount,
          itemDetails: (l.itemDetails && l.itemDetails.trim()) ? l.itemDetails : fallbackDesc,
          isAutoCalculated: resolvedRateType === 'monthly' ? false : (Boolean(l.isAutoCalculated) && !isAdhocFreq),
          calcBreakdown: calc,
          billingTarget: target,
          gstApplicable: l.gstApplicable ?? (cat?.gstApplicable ?? 'Yes')
        };
      });

    const sourceServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
      ? liveCompanyServices
      : (company.services || []);
    const proratedSegments = resolveServiceBillingSegments({
      periodStart: sStart,
      periodEnd: sEnd,
      currentServices: sourceServices,
      serviceHistory: liveServiceHistory,
      scheduledServiceChange: liveScheduledServiceChange,
      catalog: activeCatalog,
      cancellationDate: companyCancellationYmd,
    });
    const hasMidMonthSplit = proratedSegments.some(seg => seg.isProratedSplit);

    if (hasMidMonthSplit && proratedSegments.length > 0) {
      const extraLines = mappedLines.filter(l => l.itemType === 'extra');
      const segmentLines: InvoiceLineDraft[] = proratedSegments.map((seg, idx) => {
        const s = seg.service;
        const cat = resolveServiceCatalogItem(s, activeCatalog);
        const normFreq = normalizeFrequencyDays(s.frequency);
        const isAdhocFreq = normFreq === 'Adhoc';
        const freq = isAdhocFreq
          ? 'Adhoc'
          : (Array.isArray(normFreq) && normFreq.length > 0 ? normFreq.join(',') : String(s.frequency || ''));
        const isMonthlyRate = (s as any).rateType === 'monthly';
        const rate = s.rate != null && !isNaN(Number(s.rate)) && Number(s.rate) > 0 ? Number(s.rate) : 0;
        const segStart = seg.segmentStartDate || sStart;
        const segEnd = seg.segmentEndDate || sEnd;
        const calc = (!isMonthlyRate && freq && !isAdhocFreq)
          ? calculateServiceWorkingDays(segStart, segEnd, freq, effectiveState)
          : undefined;
        const qty = isMonthlyRate ? 1 : (calc ? calc.billableDaysCount : 0);
        const resolvedItemId = String(cat?.netsuiteItemId || cat?.itemId || (s as any).itemId || '').trim();
        const resolvedItemName = String(cat?.netsuiteItemName || cat?.itemName || s.name || '').trim();
        const resolvedCode = String(cat?.code || (s as any).code || s.name || '').trim();
        const isAllowedOnParent = isSecureCashParentAllowedService(resolvedCode || resolvedItemName);
        const target: 'parent' | 'linked' = isSecureCashParent ? (isAllowedOnParent ? 'parent' : 'linked') : 'parent';

        const matchingTmplLine = mappedLines.find(
          ml =>
            ml.itemType === 'service' &&
            ((resolvedItemId && ml.itemId === resolvedItemId) ||
              (resolvedCode && ml.itemCode === resolvedCode) ||
              (resolvedItemName && ml.itemName === resolvedItemName))
        );
        const serviceDesc = String(s.description || (s as any).details || '').trim();

        return {
          id: `line-tmpl-seg-${idx}-${resolvedItemId || resolvedCode}-${seg.segmentStartYmd}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          displayName: resolvedItemName,
          itemType: 'service',
          isFixedRate: false,
          frequency: freq,
          rateType: isMonthlyRate ? 'monthly' : 'per_service',
          qty,
          rate,
          amount: Number((qty * rate).toFixed(2)),
          itemDetails: (matchingTmplLine?.itemDetails && matchingTmplLine.itemDetails.trim())
            ? matchingTmplLine.itemDetails
            : serviceDesc,
          isAutoCalculated: !isMonthlyRate && Boolean(freq) && !isAdhocFreq,
          calcBreakdown: calc,
          billingTarget: target,
          gstApplicable: cat?.gstApplicable ?? 'Yes',
          segmentStartDate: seg.isProratedSplit ? segStart : undefined,
          segmentEndDate: seg.isProratedSplit ? segEnd : undefined,
          isHistoricalSegment: seg.isHistoricalSegment,
          isFutureScheduled: seg.isFutureScheduled,
          segmentTag: seg.segmentTag,
        };
      });
      setLines(deduplicateDraftLines([...segmentLines, ...extraLines], activeCatalog));
    } else {
      setLines(deduplicateDraftLines(mappedLines, activeCatalog));
    }
  }, [customerState, isSecureCashParent, catalogItems, company, liveCompanyServices, liveServiceHistory, liveScheduledServiceChange, isCompanyAccountAdminFeeApplicable, deduplicateDraftLines, getCompanyServiceRate, getCompanyServiceDescription]);

  const initializedDialogKeyRef = useRef<string | null>(null);
  const lastCalcPeriodKeyRef = useRef<string>('');

  // Keep franchisee details synced when franchiseesList or userProfile loads without resetting lines
  useEffect(() => {
    if (!open || !company?.id) return;
    const resolvedFran = resolveFranchiseeDetails(company, franchiseesList, userProfile);
    if (resolvedFran?.id) {
      setFranchiseeId(prev => prev || resolvedFran.id);
      setFranchiseeName(prev => prev || resolvedFran.name);
    }
  }, [open, company?.id, franchiseesList, userProfile]);

  // Initialize dialog values ONCE when opened for a given company + billing month
  useEffect(() => {
    if (!open) {
      initializedDialogKeyRef.current = null;
      lastCalcPeriodKeyRef.current = '';
      hasUserEditedDatesRef.current = false;
      setErrorMessage(null);
      setErrorDetails(null);
      setTemplate(null);
      setIsTemplateApplied(false);
      setHasUnsavedChanges(false);
      setRateDecisionByLineId({});
      setIsRateDiffDialogOpen(false);
      return;
    }

    const dialogInitKey = `${company?.id || ''}::${initialBillingMonth || ''}`;
    if (initializedDialogKeyRef.current === dialogInitKey) {
      return;
    }
    initializedDialogKeyRef.current = dialogInitKey;
    hasUserEditedDatesRef.current = false;
    setRateDecisionByLineId({});
    setIsRateDiffDialogOpen(false);
    setLivePricingNotes(
      String(company.pricingNotes || (company as any)?.pricing_notes || '').trim()
    );

    // 1. Resolve NetSuite Customer ID (Same value as companyId / company.id)
    const resolvedCustomerId =
      company.id ||
      company.internalid ||
      company.internalId ||
      company.customerEntityId;
    setCustomerId(String(resolvedCustomerId || '').trim());

    // 2. Resolve Franchisee ID and Name via multi-step cascade
    const resolvedFran = resolveFranchiseeDetails(company, franchiseesList, userProfile);
    if (resolvedFran?.id) {
      setFranchiseeId(resolvedFran.id);
      setFranchiseeName(resolvedFran.name);

      // Auto-persist back to company in background if franchisee_id was missing
      if (company?.id && !company.franchisee_id) {
        const compRef = doc(firestore, 'companies', company.id);
        updateDoc(compRef, {
          franchisee_id: resolvedFran.id,
          franchisee: resolvedFran.name
        }).catch(() => { });
      }
    } else {
      const directFallbackId = String(
        company.franchisee_id ||
        (company as any).franchiseeId ||
        (company as any).franchiseeInternalId ||
        userProfile?.franchiseeId ||
        userProfile?.franchiseeInternalId ||
        ''
      ).trim();
      setFranchiseeId(directFallbackId);
      setFranchiseeName(company.franchisee || (company as any).franchiseeName || directFallbackId);
    }

    // 2b. Always fetch live document from Firestore in parallel to guarantee fresh franchisee_id & customer details
    // (Skip when the standalone page just loaded the full company record from the server API.)
    if (company?.id && !skipInitialLiveDocFetch) {
      const loadLiveDoc = async () => {
        try {
          let snap = await getDoc(doc(firestore, 'companies', company.id));
          if (!snap.exists()) {
            snap = await getDoc(doc(firestore, 'leads', company.id));
          }
          if (snap.exists()) {
            const liveData = snap.data();
            if (Array.isArray(liveData?.serviceHistory)) {
              setLiveServiceHistory(liveData.serviceHistory);
            }
            if (liveData?.scheduledServiceChange !== undefined) {
              setLiveScheduledServiceChange(liveData.scheduledServiceChange || null);
            }
            if (Array.isArray(liveData?.services)) {
              setLiveCompanyServices(prev => {
                if (JSON.stringify(prev) === JSON.stringify(liveData.services)) {
                  return prev;
                }
                return liveData.services;
              });
              // Backfill any missing service rates and descriptions in-place without resetting line IDs or user-entered quantities
              if (!isLockedToSubmittedSnapshotRef.current) {
                setLines(prevLines => {
                  if (prevLines.length === 0) return prevLines;
                  const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
                  let changed = false;
                  const updated = prevLines.map(line => {
                    if (line.itemType !== 'service') return line;
                    const matched = liveData.services.find((s: any) =>
                      areSameServiceItem(s, line.itemCode || line.itemName, activeCatalog)
                    );
                    if (!matched) return line;
                    const liveRate = Number(matched?.rate ?? matched?.price ?? 0);
                    const liveDesc = String(matched?.description || matched?.details || '').trim();
                    const needsRateBackfill = line.rate <= 0 && !isNaN(liveRate) && liveRate > 0;
                    const needsDescBackfill = !String(line.itemDetails || '').trim() && liveDesc.length > 0;
                    if (needsRateBackfill || needsDescBackfill) {
                      changed = true;
                      const nextRate = needsRateBackfill ? liveRate : line.rate;
                      return {
                        ...line,
                        ...(needsRateBackfill ? {
                          rate: nextRate,
                          amount: Number(((line.qty || 0) * nextRate).toFixed(2)),
                        } : {}),
                        ...(needsDescBackfill ? { itemDetails: liveDesc } : {}),
                      };
                    }
                    return line;
                  });
                  return changed ? updated : prevLines;
                });
              }
            }
            if (liveData?.accountAdminFeeNotApplicable !== undefined) {
              const liveAdminNotApplicable = String(liveData.accountAdminFeeNotApplicable ?? '').trim();
              setLiveAdminFeeNotApplicable(liveAdminNotApplicable);
              if (!isLockedToSubmittedSnapshotRef.current && liveAdminNotApplicable.toLowerCase() === 'yes') {
                setIncludeAdminFee(false);
              }
            }
            if (liveData?.serviceFuelSurcharge !== undefined) {
              const liveFuelStatus = String(liveData.serviceFuelSurcharge ?? '').trim().toLowerCase();
              setLiveServiceFuelSurcharge(String(liveData.serviceFuelSurcharge ?? '').trim());
              if (!isLockedToSubmittedSnapshotRef.current) {
                const liveIsFixed = liveData.fixedFuelSurcharge === true;
                if (liveFuelStatus === 'no') {
                  setIncludeFuelSurcharge(false);
                  setFuelSurchargePercent(0);
                  setFuelSurchargeSource('none');
                } else if (
                  liveIsFixed &&
                  liveData.serviceFuelSurchargeValue !== undefined &&
                  liveData.serviceFuelSurchargeValue !== null &&
                  String(liveData.serviceFuelSurchargeValue).trim() !== ''
                ) {
                  const parsedFuel = parseFloat(String(liveData.serviceFuelSurchargeValue).replace('%', '').trim());
                  if (!isNaN(parsedFuel)) {
                    setFuelSurchargePercent(parsedFuel);
                    setFuelSurchargeSource('company');
                  }
                }
              }
            }
            const liveFran = resolveFranchiseeDetails({ ...company, ...liveData }, franchiseesList, userProfile);
            if (liveFran?.id) {
              setFranchiseeId(liveFran.id);
              setFranchiseeName(liveFran.name);
            }
            const liveCustomerId = company.id || liveData?.id || liveData?.internalid || liveData?.internalId || liveData?.customerEntityId;
            if (liveCustomerId) {
              setCustomerId(String(liveCustomerId).trim());
            }
            const livePo =
              liveData?.customerPO ??
              liveData?.customerPo ??
              liveData?.poNumber ??
              liveData?.purchaseOrderNumber;
            if (!isLockedToSubmittedSnapshotRef.current && livePo !== undefined && livePo !== null && String(livePo).trim() !== '') {
              setCustomerPo(String(livePo).trim());
            }
            const liveMaap =
              liveData?.maapBankAcctNo ??
              liveData?.maap_bank_acct_no ??
              liveData?.maapBankAccountNo;
            if (!isLockedToSubmittedSnapshotRef.current && liveMaap !== undefined && liveMaap !== null && String(liveMaap).trim() !== '') {
              setLiveMaapBankAcctNo(String(liveMaap).trim());
            }
            const fetchedPricingNotes = liveData?.pricingNotes ?? liveData?.pricing_notes;
            if (fetchedPricingNotes !== undefined && fetchedPricingNotes !== null) {
              setLivePricingNotes(String(fetchedPricingNotes).trim());
            }
          }
        } catch (e) {
          console.warn('Could not fetch live doc for invoice creation:', e);
        }
      };
      loadLiveDoc();
    }

    // 3. Customer PO# & MAAP Bank Account Number
    setLiveMaapBankAcctNo(
      String(
        company.maapBankAcctNo ||
        (company as any)?.maap_bank_acct_no ||
        (company as any)?.maapBankAccountNo ||
        ''
      ).trim()
    );
    const initialPo =
      (company as any).customerPO ||
      (company as any).customerPo ||
      (company as any).poNumber ||
      (company as any).purchaseOrderNumber ||
      '';
    setCustomerPo(String(initialPo || '').trim());

    // 4. Initialize Billing Address
    const addr = (company as any)?.billingAddress || company?.address || (company as any)?.customerAddress || {};
    const initName = company?.companyName || (company as any)?.name || 'Valued Customer';
    const initPoBox = (company as any)?.poBox || addr?.poBox || addr?.box || '';
    const initStreet1 = addr?.street1 || addr?.street || (company as any)?.street || (company as any)?.address1 || '';
    const initStreet2 = addr?.street2 || (company as any)?.address2 || '';
    const initSuburb = addr?.suburb || addr?.city || (company as any)?.suburb || (company as any)?.city || '';
    const initState = addr?.state || company?.state || 'NSW';
    const initPostcode = addr?.postcode || addr?.postalCode || (company as any)?.postcode || (company as any)?.postalCode || '';
    const initAbn = company?.abn || (company as any)?.custentity_abn || '';

    setBillingName(initName);
    setBillingPoBox(initPoBox);
    setBillingStreet1(initStreet1);
    setBillingStreet2(initStreet2);
    setBillingSuburb(initSuburb);
    setBillingState(initState);
    setBillingPostcode(initPostcode);
    setBillingAbn(initAbn);
    setIsEditingAddress(false);

    // 5. Set default dates according to initialBillingMonth or role, timing, and period lock
    // The only time the date needs to be that of the previous month, is if the invoice is being created in the 1st 2 weeks of a month (days 1-14) AND that month is not locked.
    // Otherwise (after day 14, or if the previous month is already locked), default to the next unlocked month (e.g. current month).
    // The invoice date is always defaulted to the end of the month being billed for.
    const now = new Date();
    const resolvedDefault = resolveDefaultInvoiceBillingMonth({
      now,
      lockedUpToMonth: periodLockPolicy?.lockedUpToMonth,
      unlockedOverrides: periodLockPolicy?.unlockedOverrides,
    });
    let targetMonth = new Date(resolvedDefault.year, resolvedDefault.monthIndex, 1);

    if (initialBillingMonth && /^\d{4}-\d{2}$/.test(initialBillingMonth)) {
      const [yStr, mStr] = initialBillingMonth.split('-');
      const yNum = parseInt(yStr, 10);
      const mNum = parseInt(mStr, 10) - 1;
      if (!isNaN(yNum) && !isNaN(mNum)) {
        targetMonth = new Date(yNum, mNum, 1);
      }
    }

    const { sStart: baseStart, sEnd: baseEnd, invDate: baseInvDate, preset } = computeMonthPeriodDates(
      targetMonth,
      companyCancellationYmd,
      now
    );
    const sStart = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodStartDmy : baseStart;
    const sEnd = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodEndDmy : baseEnd;
    const invDate = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodEndDmy : baseInvDate;
    const resolvedState = normalizeState(initState || 'NSW');
    lastCalcPeriodKeyRef.current = '';
    setPeriodPreset(preset);
    setStartDateStr(sStart);
    setEndDateStr(sEnd);
    setInvoiceDateStr(invDate);

    // 5b. Default Admin Fee and Fuel Surcharge according to company profile rules
    const shouldIncludeAdmin = isCompanyAccountAdminFeeApplicable(company);
    setIncludeAdminFee(shouldIncludeAdmin);
    setAdminFeeQty(1);
    setAdminFeeRate(9.00);

    const rawFuelSurcharge = String((company as any)?.serviceFuelSurcharge ?? '').trim().toLowerCase();
    const rawFuelValue = (company as any)?.serviceFuelSurchargeValue;
    const isFixedFuel = (company as any)?.fixedFuelSurcharge === true;
    if (rawFuelSurcharge === 'no') {
      setIncludeFuelSurcharge(false);
      setFuelSurchargePercent(0);
      setFuelSurchargeSource('none');
    } else if (isFixedFuel && rawFuelValue !== undefined && rawFuelValue !== null && String(rawFuelValue).trim() !== '') {
      const parsed = parseFloat(String(rawFuelValue).replace('%', '').trim());
      if (!isNaN(parsed)) {
        setIncludeFuelSurcharge(true);
        setFuelSurchargePercent(parsed);
        setFuelSurchargeSource('company');
      } else {
        setIncludeFuelSurcharge(true);
        setFuelSurchargeSource('mailplus');
      }
    } else {
      setIncludeFuelSurcharge(true);
      setFuelSurchargeSource('mailplus');
    }

    // 5c. Default Customer Invoice Terms from company rules
    const companyTerms = (company.customerInvoiceTerms?.trim() || company.invoiceTerms?.trim() || 'Net 15 Days');
    setSelectedTerms(companyTerms);

    // 6. Check for saved customer invoice template, otherwise use company defaults
    setLoadingTemplate(true);
    getCustomerInvoiceTemplate(company.id)
      .then(tmpl => {
        if (tmpl && Array.isArray(tmpl.lines) && tmpl.lines.length > 0) {
          applyTemplateToDialog(tmpl, sStart, sEnd, resolvedState);
        } else {
          setTemplate(null);
          setIsTemplateApplied(false);
          setHasUnsavedChanges(false);
          const defaultLines = buildDefaultCompanyLines(sStart, sEnd, resolvedState);
          setLines(defaultLines);
        }
      })
      .catch(err => {
        console.warn('[CreateInvoiceDialog] Failed to check customer template, using defaults:', err);
        setTemplate(null);
        setIsTemplateApplied(false);
        setHasUnsavedChanges(false);
        const defaultLines = buildDefaultCompanyLines(sStart, sEnd, resolvedState);
        setLines(defaultLines);
      })
      .finally(() => {
        // Reset appliedExistingInvoiceIdRef so if a validExistingMonthInvoice is active,
        // the existing-invoice effect re-applies the actual submitted invoice lines after template load completes.
        appliedExistingInvoiceIdRef.current = null;
        setLoadingTemplate(false);
      });

  }, [open, company?.id, initialBillingMonth]);

  // If period lock policy loads after initial render and the defaulted month is locked, advance dates to the next unlocked month.
  useEffect(() => {
    if (!open || !periodLockPolicy) return;
    if (initialBillingMonth && /^\d{4}-\d{2}$/.test(initialBillingMonth)) return;
    if (hasExistingInvoice || hasUserEditedDatesRef.current) return;

    const now = new Date();
    const resolved = resolveDefaultInvoiceBillingMonth({
      now,
      lockedUpToMonth: periodLockPolicy.lockedUpToMonth,
      unlockedOverrides: periodLockPolicy.unlockedOverrides,
    });

    if (resolved.yearMonth === activeBillingYearMonth) return;

    const targetMonth = new Date(resolved.year, resolved.monthIndex, 1);
    const { sStart: baseStart, sEnd: baseEnd, invDate: baseInvDate, preset } = computeMonthPeriodDates(
      targetMonth,
      companyCancellationYmd,
      now
    );
    const sStart = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodStartDmy : baseStart;
    const sEnd = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodEndDmy : baseEnd;
    const invDate = territorySplitWindow?.isSplitMonth ? territorySplitWindow.periodEndDmy : baseInvDate;

    lastCalcPeriodKeyRef.current = '';
    setPeriodPreset(preset);
    setStartDateStr(sStart);
    setEndDateStr(sEnd);
    setInvoiceDateStr(invDate);

    if (!hasUnsavedChanges) {
      if (template && Array.isArray(template.lines) && template.lines.length > 0) {
        applyTemplateToDialog(template, sStart, sEnd);
      } else {
        setLines(buildDefaultCompanyLines(sStart, sEnd));
      }
    }
  }, [
    open,
    periodLockPolicy,
    initialBillingMonth,
    hasExistingInvoice,
    activeBillingYearMonth,
    companyCancellationYmd,
    hasUnsavedChanges,
    template,
    applyTemplateToDialog,
    buildDefaultCompanyLines,
  ]);

  const applyExistingInvoiceToDialog = useCallback((inv: any) => {
    if (!inv || typeof inv !== 'object') return;
    const rawItems = Array.isArray(inv.items)
      ? inv.items
      : Array.isArray(inv.lines)
        ? inv.lines
        : [];
    if (rawItems.length === 0) return;

    const isFuelLine = (it: any) => {
      const id = String(it?.itemId || '').toLowerCase().trim();
      const code = String(it?.itemCode || it?.code || '').toLowerCase().trim();
      const name = String(it?.itemName || it?.service || '').toLowerCase().trim();
      return (
        id === 'fuel_surcharge' ||
        id.includes('fuel_surcharge') ||
        code === 'fuel_surcharge' ||
        code.includes('fuel_surcharge') ||
        name.includes('fuel surcharge')
      );
    };

    const isAdminLine = (it: any) => {
      const id = String(it?.itemId || '').toLowerCase().trim();
      const code = String(it?.itemCode || it?.code || '').toLowerCase().trim();
      const name = String(it?.itemName || it?.service || '').toLowerCase().trim();
      return (
        id === '10909' ||
        code === 'admin fee' ||
        name === 'account administration fee' ||
        name === 'admin fee' ||
        name.includes('administration fee')
      );
    };

    if (Array.isArray(inv.adminFeeRows) && inv.adminFeeRows.length > 0) {
      const af = inv.adminFeeRows[0];
      const q = Number(af?.qty ?? 1);
      setIncludeAdminFee(q > 0);
      setAdminFeeQty(q > 0 ? q : 1);
      setAdminFeeRate(Number(af?.rate ?? 9.0));
    } else {
      const adminItem = rawItems.find(isAdminLine);
      if (adminItem) {
        const q = Number(adminItem.qty ?? 1);
        setIncludeAdminFee(q > 0);
        setAdminFeeQty(q > 0 ? q : 1);
        setAdminFeeRate(Number(adminItem.rate ?? 9.0));
      } else {
        setIncludeAdminFee(false);
      }
    }

    if (inv.includeFuelSurcharge !== undefined) {
      setIncludeFuelSurcharge(Boolean(inv.includeFuelSurcharge));
      if (inv.fuelSurchargePercent !== undefined) {
        setFuelSurchargePercent(Number(inv.fuelSurchargePercent || 0));
      }
    }

    if (inv.customerPO || inv.poNumber) {
      setCustomerPo(String(inv.customerPO || inv.poNumber).trim());
    }
    if (inv.maapBankAcctNo || inv.maap_bank_acct_no || inv.maapBankAccountNo || inv.accountNo) {
      setLiveMaapBankAcctNo(
        String(
          inv.maapBankAcctNo || inv.maap_bank_acct_no || inv.maapBankAccountNo || inv.accountNo
        ).trim()
      );
    }
    if (inv.customerInvoiceTerms || inv.terms) {
      setSelectedTerms(String(inv.customerInvoiceTerms || inv.terms).trim());
    }
    if (inv.invoiceDate) {
      setInvoiceDateStr(String(inv.invoiceDate).trim());
    }
    if (inv.periodStartDate) {
      setStartDateStr(String(inv.periodStartDate).trim());
    }
    if (inv.periodEndDate) {
      setEndDateStr(String(inv.periodEndDate).trim());
    }
    const invAddr = inv.billingAddress || inv.companyAddress;
    if (invAddr && typeof invAddr === 'object') {
      if (invAddr.companyName || invAddr.name || inv.companyName || inv.customerName) {
        setBillingName(
          String(invAddr.companyName || invAddr.name || inv.companyName || inv.customerName).trim()
        );
      }
      if (invAddr.poBox !== undefined || invAddr.box !== undefined) {
        setBillingPoBox(String(invAddr.poBox || invAddr.box || '').trim());
      }
      if (invAddr.street1 !== undefined || invAddr.street !== undefined) {
        setBillingStreet1(String(invAddr.street1 || invAddr.street || '').trim());
      }
      if (invAddr.street2 !== undefined) {
        setBillingStreet2(String(invAddr.street2 || '').trim());
      }
      if (invAddr.suburb !== undefined || invAddr.city !== undefined) {
        setBillingSuburb(String(invAddr.suburb || invAddr.city || '').trim());
      }
      if (invAddr.state) {
        setBillingState(String(invAddr.state).trim());
      }
      if (invAddr.postcode !== undefined || invAddr.postalCode !== undefined) {
        setBillingPostcode(String(invAddr.postcode || invAddr.postalCode || '').trim());
      }
      if (invAddr.abn || inv.companyAbn || inv.abn) {
        setBillingAbn(String(invAddr.abn || inv.companyAbn || inv.abn || '').trim());
      }
    }

    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
    const mappedExistingLines: InvoiceLineDraft[] = rawItems
      .filter((it: any) => it && !isFuelLine(it) && !isAdminLine(it))
      .map((it: any, idx: number) => {
        const cat = resolveServiceCatalogItem(it, activeCatalog);
        const resolvedItemId = String(
          cat?.netsuiteItemId || cat?.itemId || it.itemId || ''
        ).trim();
        const resolvedItemName = String(
          cat?.netsuiteItemName || cat?.itemName || it.itemName || it.service || ''
        ).trim();
        const resolvedCode = String(
          cat?.code || it.itemCode || it.code || resolvedItemName
        ).trim();
        const isExtra = cat?.itemType === 'extra' || it.itemType === 'extra';
        const isFixed = isExtra ? Boolean(cat?.isFixedRate) : false;
        const qty = Number(it.qty ?? 1);
        const rate = Number(it.rate ?? 0);
        const amount = Number(
          it.totalAmount ?? it.amount ?? Number((qty * rate).toFixed(2))
        );
        const isAllowedOnParent = isSecureCashParentAllowedService(resolvedCode || resolvedItemName);
        const billingTarget: 'parent' | 'linked' = isSecureCashParent
          ? (isAllowedOnParent ? 'parent' : 'linked')
          : 'parent';

        const resolvedFreq =
          it.frequency ||
          (!isExtra ? getCompanyServiceFrequency(resolvedCode || resolvedItemName) : null) ||
          (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri');
        const resolvedRateType: 'per_service' | 'monthly' =
          !isExtra && (it.rateType === 'monthly' || getCompanyServiceRateType(resolvedCode || resolvedItemName) === 'monthly')
            ? 'monthly'
            : 'per_service';

        return {
          id: `line-existing-${idx}-${resolvedItemId || resolvedCode}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          displayName: resolvedItemName,
          itemType: isExtra ? 'extra' : 'service',
          isFixedRate: isFixed,
          frequency: normalizeFrequencyDays(resolvedFreq) === 'Adhoc' ? 'Adhoc' : resolvedFreq,
          rateType: resolvedRateType,
          qty: isNaN(qty) ? 1 : qty,
          rate: isNaN(rate) ? 0 : rate,
          amount: isNaN(amount) ? 0 : amount,
          itemDetails: String(it.itemDetails || ''),
          isAutoCalculated: false,
          billingTarget,
          gstApplicable: it.gstApplicable ?? (cat?.gstApplicable ?? 'Yes'),
        };
      });

    if (mappedExistingLines.length > 0) {
      originalInvoiceLinesRef.current = mappedExistingLines;
      setIsTemplateApplied(false);
      setHasUnsavedChanges(false);
      setLines(mappedExistingLines);
    }
  }, [catalogItems, isSecureCashParent, getCompanyServiceFrequency]);

  useEffect(() => {
    if (!validExistingMonthInvoice || loadingTemplate) return;
    const invKey = String(
      validExistingMonthInvoice.id ||
      validExistingMonthInvoice.invoiceDocumentID ||
      validExistingMonthInvoice.documentId ||
      ''
    );
    if (!invKey || appliedExistingInvoiceIdRef.current === invKey) return;
    appliedExistingInvoiceIdRef.current = invKey;
    applyExistingInvoiceToDialog(validExistingMonthInvoice);
  }, [validExistingMonthInvoice, loadingTemplate, applyExistingInvoiceToDialog]);

  const handleStartEditExistingInvoice = useCallback(() => {
    cancelPendingAutoAdvance();
    if (validExistingMonthInvoice) {
      applyExistingInvoiceToDialog(validExistingMonthInvoice);
    } else {
      originalInvoiceLinesRef.current = [...lines];
    }
    setErrorMessage(null);
    setErrorDetails(null);
    setIsEditingExistingInvoice(true);
  }, [validExistingMonthInvoice, applyExistingInvoiceToDialog, lines]);

  const autoEditAppliedRef = useRef<boolean>(false);
  useEffect(() => {
    if (
      initialEditMode &&
      !autoEditAppliedRef.current &&
      validExistingMonthInvoice &&
      !loadingTemplate &&
      !isPeriodCompletedLocked
    ) {
      autoEditAppliedRef.current = true;
      handleStartEditExistingInvoice();
    }
  }, [
    initialEditMode,
    validExistingMonthInvoice,
    loadingTemplate,
    isPeriodCompletedLocked,
    handleStartEditExistingInvoice,
  ]);

  const handleCancelEditExistingInvoice = useCallback(() => {
    setErrorMessage(null);
    setErrorDetails(null);
    if (validExistingMonthInvoice) {
      applyExistingInvoiceToDialog(validExistingMonthInvoice);
    } else if (originalInvoiceLinesRef.current.length > 0) {
      setLines([...originalInvoiceLinesRef.current]);
    }
    setIsEditingExistingInvoice(false);
  }, [validExistingMonthInvoice, applyExistingInvoiceToDialog]);

  // Billing month derived from invoice date / start date
  const currentBillingMonth = useMemo(() => {
    return getInvoiceBillingMonth(startDateStr || invoiceDateStr);
  }, [startDateStr, invoiceDateStr]);

  // Fetch live MailPlus monthly fuel surcharge when billing month changes
  useEffect(() => {
    if (!open || !company?.id) return;
    if (isLockedToSubmittedSnapshot) return;

    const rawFuelSurcharge = String((company as any)?.serviceFuelSurcharge ?? '').trim().toLowerCase();
    if (rawFuelSurcharge === 'no') return;

    const isFixedFuel = (company as any)?.fixedFuelSurcharge === true;
    if (isFixedFuel) {
      // Company has a fixed/custom rate in database, preserve it and do not update from monthly website rate
      return;
    }

    let isMounted = true;
    setFuelSurchargeLoading(true);
    fetch(`/api/surcharges?month=${encodeURIComponent(currentBillingMonth)}`)
      .then(res => res.json())
      .then(data => {
        if (!isMounted) return;
        if (data && typeof data.resolvedRate === 'number' && data.resolvedRate > 0) {
          setFuelSurchargePercent(data.resolvedRate);
          setFuelSurchargeSource('mailplus');
          setFuelSurchargeSourceMonth(data.matchedMonth || currentBillingMonth);
          setFuelSurchargeExactMatch(Boolean(data.isExactMonthMatch));
        }
      })
      .catch(err => {
        console.warn('[CreateInvoiceDialog] Failed to fetch monthly surcharge rate:', err);
      })
      .finally(() => {
        if (isMounted) setFuelSurchargeLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open, company?.id, currentBillingMonth]);

  // Recalculate quantities when dates or state changes for services
  useEffect(() => {
    if (!startDateStr || !endDateStr || lines.length === 0) return;
    if (isLockedToSubmittedSnapshot) return;

    const currentPeriodKey = `${startDateStr}|${endDateStr}|${customerState}`;
    if (lastCalcPeriodKeyRef.current === currentPeriodKey) return;
    lastCalcPeriodKeyRef.current = currentPeriodKey;

    setLines(prevLines => {
      let hasChanged = false;
      const nextLines = prevLines.map(line => {
        if (!line.isAutoCalculated) return line;

        const calc = calculateServiceWorkingDays(
          line.segmentStartDate || startDateStr,
          line.segmentEndDate || endDateStr,
          line.frequency,
          customerState
        );

        const newQty = calc.billableDaysCount;
        const newAmount = Number((newQty * line.rate).toFixed(2));

        if (
          line.qty !== newQty ||
          line.amount !== newAmount ||
          !line.calcBreakdown ||
          line.calcBreakdown.excludedHolidays.length !== calc.excludedHolidays.length
        ) {
          hasChanged = true;
          return {
            ...line,
            qty: newQty,
            amount: newAmount,
            calcBreakdown: calc
          };
        }
        return line;
      });
      return hasChanged ? nextLines : prevLines;
    });
  }, [startDateStr, endDateStr, customerState, lines.length]);

  // Helper to find a catalog item by code or name
  const findItemInCatalog = useCallback((nameOrCode: string): ServiceCatalogItem | undefined => {
    const lower = nameOrCode.toLowerCase().trim();
    return (
      catalogItems.find(i => (i.code || '').toLowerCase() === lower) ||
      catalogItems.find(i => (i.netsuiteItemName || i.itemName).toLowerCase() === lower) ||
      catalogItems.find(i => (i.description || '').toLowerCase() === lower) ||
      resolveServiceCatalogItem(nameOrCode, catalogItems) ||
      undefined
    );
  }, [catalogItems]);

  // Handler to change an item from catalog
  const handleSelectItem = (id: string, catalogItem: ServiceCatalogItem) => {
    setLines(prev =>
      prev.map(item => {
        if (item.id !== id) return item;

        const isExtra = catalogItem.itemType === 'extra';
        const isFixed = isExtra ? (catalogItem.isFixedRate ?? false) : false;
        const defaultRate = catalogItem.defaultRate;
        const companyFreq = !isExtra ? getCompanyServiceFrequency(catalogItem) : null;
        const defaultFreq = companyFreq || catalogItem.defaultFrequency || (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri');
        const isAdhocFreq = normalizeFrequencyDays(defaultFreq) === 'Adhoc';
        const companyRateType = !isExtra ? getCompanyServiceRateType(catalogItem) : 'per_service';
        const isMonthlyRate = !isExtra && companyRateType === 'monthly';

        let newQty = item.qty;
        let calc: ServiceFrequencyCalculation | undefined;

        if (!isExtra) {
          if (isMonthlyRate) {
            newQty = 1;
          } else if (isAdhocFreq) {
            newQty = 0;
          } else {
            calc = calculateServiceWorkingDays(startDateStr, endDateStr, defaultFreq, customerState);
            newQty = calc.billableDaysCount;
          }
        } else {
          newQty = item.qty > 0 ? item.qty : 1;
        }

        const companyRate = !isExtra ? getCompanyServiceRate(catalogItem) : null;
        const rate = isExtra
          ? (isFixed ? defaultRate : (item.rate > 0 && !item.isFixedRate ? item.rate : defaultRate))
          : (companyRate !== null ? companyRate : 0);
        const amount = Number((newQty * rate).toFixed(2));

        const finalItemId = catalogItem.netsuiteItemId || catalogItem.itemId;
        const finalItemName = catalogItem.netsuiteItemName || catalogItem.itemName;

        const isAllowedOnParent = isSecureCashParentAllowedService(catalogItem);
        const billingTarget: 'parent' | 'linked' = isSecureCashParent
          ? (isAllowedOnParent ? 'parent' : 'linked')
          : (item.billingTarget || 'parent');
        const companyDesc = !isExtra ? getCompanyServiceDescription(catalogItem) : '';

        return {
          ...item,
          itemId: finalItemId,
          itemName: finalItemName,
          itemCode: catalogItem.code,
          displayName: finalItemName,
          itemType: catalogItem.itemType,
          isFixedRate: isFixed,
          frequency: isAdhocFreq ? 'Adhoc' : defaultFreq,
          rateType: companyRateType,
          qty: newQty,
          rate: rate,
          amount: amount,
          itemDetails: item.itemName === finalItemName ? item.itemDetails : companyDesc,
          isAutoCalculated: !isExtra && !isMonthlyRate && !isAdhocFreq,
          calcBreakdown: calc,
          billingTarget,
          gstApplicable: catalogItem.gstApplicable ?? 'Yes'
        };
      })
    );

    setActivePickerRowId(null);
    setPickerSearchQuery('');
    setHasUnsavedChanges(true);
    setRateDecisionByLineId(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  // Handler to update a line item field
  const updateLine = (id: string, field: keyof InvoiceLineDraft, value: any) => {
    setHasUnsavedChanges(true);
    if (field === 'rate') {
      setRateDecisionByLineId(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
    setLines(prev =>
      prev.map(item => {
        if (item.id !== id) return item;

        // If rate is fixed (only applicable to fixed-rate extras), prevent manual edit
        if (field === 'rate' && item.itemType === 'extra' && item.isFixedRate) {
          return item;
        }

        const updated = { ...item, [field]: value };

        if (field === 'qty' || field === 'rate') {
          const q = field === 'qty' ? Math.max(0, Number(value || 0)) : item.qty;
          const r = field === 'rate' ? Math.max(0, Number(value || 0)) : item.rate;
          updated.qty = q;
          updated.rate = r;
          updated.amount = Number((q * r).toFixed(2));
          if (field === 'qty') {
            updated.isAutoCalculated = false; // User manually overrode quantity
          }
        }

        if (field === 'rateType' && updated.itemType === 'service') {
          const nextRateType: 'per_service' | 'monthly' = value === 'monthly' ? 'monthly' : 'per_service';
          updated.rateType = nextRateType;
          if (nextRateType === 'monthly') {
            updated.qty = 1;
            updated.amount = Number((1 * updated.rate).toFixed(2));
            updated.calcBreakdown = undefined;
            updated.isAutoCalculated = false;
          } else {
            const normFreq = normalizeFrequencyDays(updated.frequency);
            const isAdhoc = normFreq === 'Adhoc';
            if (!isAdhoc && String(updated.frequency || '').trim().length > 0) {
              const calc = calculateServiceWorkingDays(
                updated.segmentStartDate || startDateStr,
                updated.segmentEndDate || endDateStr,
                updated.frequency,
                customerState
              );
              updated.qty = calc.billableDaysCount;
              updated.amount = Number((calc.billableDaysCount * updated.rate).toFixed(2));
              updated.calcBreakdown = calc;
              updated.isAutoCalculated = true;
            } else {
              updated.qty = 0;
              updated.amount = 0;
              updated.calcBreakdown = undefined;
              updated.isAutoCalculated = false;
            }
          }
        }

        if (field === 'frequency') {
          if (updated.itemType === 'service') {
            const normFreq = normalizeFrequencyDays(value);
            if (updated.rateType === 'monthly') {
              updated.frequency = normFreq === 'Adhoc' ? 'Adhoc' : value;
              const preservedQty = updated.qty > 0 ? updated.qty : 1;
              updated.qty = preservedQty;
              updated.amount = Number((preservedQty * updated.rate).toFixed(2));
              updated.calcBreakdown = undefined;
              updated.isAutoCalculated = false;
            } else if (normFreq === 'Adhoc') {
              updated.frequency = 'Adhoc';
              const preservedQty = !item.isAutoCalculated && item.qty > 0 ? item.qty : 0;
              updated.qty = preservedQty;
              updated.amount = Number((preservedQty * updated.rate).toFixed(2));
              updated.calcBreakdown = undefined;
              updated.isAutoCalculated = false;
            } else {
              const hasFreq = String(value || '').trim().length > 0;
              if (hasFreq) {
                const calc = calculateServiceWorkingDays(
                  updated.segmentStartDate || startDateStr,
                  updated.segmentEndDate || endDateStr,
                  value,
                  customerState
                );
                updated.qty = calc.billableDaysCount;
                updated.amount = Number((calc.billableDaysCount * updated.rate).toFixed(2));
                updated.calcBreakdown = calc;
                updated.isAutoCalculated = true;
              } else {
                updated.qty = 0;
                updated.amount = 0;
                updated.calcBreakdown = undefined;
                updated.isAutoCalculated = false;
              }
            }
          }
        }

        return updated;
      })
    );
  };

  // Add a Service line item
  const handleAddService = (serviceItem?: ServiceCatalogItem, targetOverride?: 'parent' | 'linked') => {
    const selected = serviceItem || availableServices[0];
    if (!selected) return;
    setHasUnsavedChanges(true);
    const companyFreq = getCompanyServiceFrequency(selected);
    const resolvedFreq = companyFreq || selected.defaultFrequency || 'Mon,Tue,Wed,Thu,Fri';
    const isAdhocFreq = normalizeFrequencyDays(resolvedFreq) === 'Adhoc';
    const companyRateType = getCompanyServiceRateType(selected);
    const isMonthlyRate = companyRateType === 'monthly';
    const calc = (isAdhocFreq || isMonthlyRate)
      ? undefined
      : calculateServiceWorkingDays(
        startDateStr,
        endDateStr,
        resolvedFreq,
        customerState
      );

    const finalItemId = selected.netsuiteItemId || selected.itemId;
    const finalItemName = selected.netsuiteItemName || selected.itemName;

    let target: 'parent' | 'linked' = targetOverride || 'parent';
    if (isSecureCashParent) {
      if (targetOverride) {
        target = targetOverride;
      } else {
        target = isSecureCashParentAllowedService(selected) ? 'parent' : 'linked';
      }
    }

    const companyRate = getCompanyServiceRate(selected);
    const resolvedRate = companyRate !== null ? companyRate : 0;
    const resolvedQty = isMonthlyRate ? 1 : (calc ? calc.billableDaysCount : 0);
    const companyDesc = getCompanyServiceDescription(selected);

    const newLine: InvoiceLineDraft = {
      id: `line-srv-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      itemId: finalItemId,
      itemName: finalItemName,
      itemCode: selected.code,
      displayName: finalItemName,
      itemType: 'service',
      isFixedRate: false,
      frequency: isAdhocFreq ? 'Adhoc' : resolvedFreq,
      rateType: companyRateType,
      qty: resolvedQty,
      rate: resolvedRate,
      amount: Number((resolvedQty * resolvedRate).toFixed(2)),
      itemDetails: companyDesc,
      isAutoCalculated: !isAdhocFreq && !isMonthlyRate,
      calcBreakdown: calc,
      billingTarget: target,
      gstApplicable: selected.gstApplicable ?? 'Yes'
    };
    setLines(prev => [...prev, newLine]);
  };

  // Add an Extra / Ancillary line item
  const handleAddExtra = (extraItem?: ServiceCatalogItem, targetOverride?: 'parent' | 'linked') => {
    const selected = extraItem || availableExtras[0];
    if (!selected) return;
    setHasUnsavedChanges(true);
    const isFixed = selected.isFixedRate ?? false;
    const finalItemId = selected.netsuiteItemId || selected.itemId;
    const finalItemName = selected.netsuiteItemName || selected.itemName;

    let target: 'parent' | 'linked' = targetOverride || 'parent';
    if (isSecureCashParent) {
      target = targetOverride || 'linked';
    }

    const newLine: InvoiceLineDraft = {
      id: `line-ext-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      itemId: finalItemId,
      itemName: finalItemName,
      itemCode: selected.code,
      displayName: finalItemName,
      itemType: 'extra',
      isFixedRate: isFixed,
      frequency: 'Adhoc',
      qty: 1,
      rate: selected.defaultRate,
      amount: Number(selected.defaultRate.toFixed(2)),
      itemDetails: '',
      isAutoCalculated: false,
      billingTarget: target,
      gstApplicable: selected.gstApplicable ?? 'Yes'
    };
    setLines(prev => [...prev, newLine]);
  };

  // Remove a line item
  const removeLine = (id: string) => {
    setHasUnsavedChanges(true);
    setLines(prev => prev.filter(l => l.id !== id));
  };

  // Filtered allowed services for Secure Cash Parent
  const secureCashAllowedServices = useMemo(() => {
    return catalogItems.filter(item => isSecureCashParentAllowedService(item));
  }, [catalogItems]);

  // Non-Counter Banking services available for Linked Account
  const linkedAvailableServices = useMemo(() => {
    if (!isSecureCashParent) return availableServices;
    return availableServices.filter(item => !isSecureCashParentAllowedService(item));
  }, [availableServices, isSecureCashParent]);

  // Line item partition into Parent lines (Counter Banking) and Linked lines (all other services)
  const parentLines = useMemo(() => {
    if (!isSecureCashParent) return lines;
    return lines.filter(l => l.billingTarget === 'parent' || isSecureCashParentAllowedService(l.itemCode || l.itemName));
  }, [lines, isSecureCashParent]);

  const linkedLines = useMemo(() => {
    if (!isSecureCashParent) return [];
    return lines.filter(l => l.billingTarget === 'linked' || !isSecureCashParentAllowedService(l.itemCode || l.itemName));
  }, [lines, isSecureCashParent]);

  // Totals calculations
  const parentLinesSubtotal = useMemo(() => {
    return parentLines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
  }, [parentLines]);

  const linkedLinesSubtotal = useMemo(() => {
    return linkedLines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
  }, [linkedLines]);

  const linesSubtotal = useMemo(() => {
    return lines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
  }, [lines]);

  const billableLineItemsSummary = useMemo(() => {
    return calculateBillableLineItemsTotal(lines);
  }, [lines]);

  const isZeroBillableLinesTotal = useMemo(() => {
    if (isPeriodCompletedLocked) return false;
    if (hasExistingInvoice && !isEditingExistingInvoice) return false;
    if (lines.length === 0) return false;
    return billableLineItemsSummary.billableLinesTotal <= 0;
  }, [
    isEditingExistingInvoice,
    hasExistingInvoice,
    isPeriodCompletedLocked,
    lines.length,
    billableLineItemsSummary.billableLinesTotal,
  ]);

  const hasZeroSecureCashSplit = useMemo(() => {
    if (!isSecureCashParent || isPeriodCompletedLocked) {
      return false;
    }
    if (hasExistingInvoice && !isEditingExistingInvoice) {
      return false;
    }
    return (
      (parentLines.length > 0 && Number(parentLinesSubtotal.toFixed(2)) <= 0) ||
      (linkedLines.length > 0 && Number(linkedLinesSubtotal.toFixed(2)) <= 0)
    );
  }, [
    isSecureCashParent,
    isEditingExistingInvoice,
    hasExistingInvoice,
    isPeriodCompletedLocked,
    parentLines.length,
    parentLinesSubtotal,
    linkedLines.length,
    linkedLinesSubtotal,
  ]);

  const cogsMemoValidation = useMemo(() => {
    if (isEditingExistingInvoice) {
      return { valid: true, missingMemoLines: [] as Array<{ id?: string; itemName: string }>, error: undefined };
    }
    return validateCogsLineItemMemos(lines);
  }, [isEditingExistingInvoice, lines]);

  const hasMissingCogsMemo = !cogsMemoValidation.valid;

  const isSubmitDisabled =
    submitting ||
    (isSecureCashParent ? (parentLines.length === 0 && linkedLines.length === 0) : lines.length === 0) ||
    isZeroBillableLinesTotal ||
    hasZeroSecureCashSplit ||
    hasMissingCogsMemo;

  const adminFeeTotal = useMemo(() => {
    if (!includeAdminFee) return 0;
    return (Number(adminFeeQty) || 1) * (Number(adminFeeRate) || 0);
  }, [includeAdminFee, adminFeeQty, adminFeeRate]);

  // Whole invoice subtotal before fuel surcharge
  const subtotalBeforeFuel = useMemo(() => {
    return Number((linesSubtotal + adminFeeTotal).toFixed(2));
  }, [linesSubtotal, adminFeeTotal]);

  // Eligible subtotal for fuel surcharge (excludes COGS (No GST) / COGS (GST) line items)
  const fuelSurchargeBaseSubtotal = useMemo(() => {
    return calculateFuelSurchargeBaseSubtotal(lines, adminFeeTotal);
  }, [lines, adminFeeTotal]);

  const hasFuelExemptLineItems = useMemo(() => {
    return lines.some(l => isFuelSurchargeExemptLineItem(l));
  }, [lines]);

  // Fuel surcharge amount calculated over eligible invoice lines
  const fuelSurchargeAmount = useMemo(() => {
    return calculateFuelSurchargeAmount(fuelSurchargeBaseSubtotal, fuelSurchargePercent, includeFuelSurcharge);
  }, [includeFuelSurcharge, fuelSurchargePercent, fuelSurchargeBaseSubtotal]);

  // For Secure Cash: Parent invoice is strictly Counter Banking only (no admin fee).
  // Admin fee is billed under the linked account. Fuel surcharge applies proportionally.
  const parentFuelSurchargeBaseSubtotal = useMemo(() => {
    return calculateFuelSurchargeBaseSubtotal(parentLines, 0);
  }, [parentLines]);

  const parentFuelSurcharge = useMemo(() => {
    return calculateFuelSurchargeAmount(parentFuelSurchargeBaseSubtotal, fuelSurchargePercent, includeFuelSurcharge);
  }, [includeFuelSurcharge, fuelSurchargePercent, parentFuelSurchargeBaseSubtotal]);

  const linkedFuelSurchargeBaseSubtotal = useMemo(() => {
    return calculateFuelSurchargeBaseSubtotal(linkedLines, adminFeeTotal);
  }, [linkedLines, adminFeeTotal]);

  const linkedFuelSurcharge = useMemo(() => {
    return calculateFuelSurchargeAmount(linkedFuelSurchargeBaseSubtotal, fuelSurchargePercent, includeFuelSurcharge);
  }, [includeFuelSurcharge, fuelSurchargePercent, linkedFuelSurchargeBaseSubtotal]);

  const parentGrandTotal = useMemo(() => {
    return Number((parentLinesSubtotal + parentFuelSurcharge).toFixed(2));
  }, [parentLinesSubtotal, parentFuelSurcharge]);

  const linkedGrandTotal = useMemo(() => {
    return Number((linkedLinesSubtotal + adminFeeTotal + linkedFuelSurcharge).toFixed(2));
  }, [linkedLinesSubtotal, adminFeeTotal, linkedFuelSurcharge]);

  const combinedGrandTotal = useMemo(() => {
    return Number((parentGrandTotal + linkedGrandTotal).toFixed(2));
  }, [parentGrandTotal, linkedGrandTotal]);

  const invoiceGrandTotal = useMemo(() => {
    if (isSecureCashParent) {
      return combinedGrandTotal;
    }
    return Number((subtotalBeforeFuel + fuelSurchargeAmount).toFixed(2));
  }, [isSecureCashParent, combinedGrandTotal, subtotalBeforeFuel, fuelSurchargeAmount]);

  // GST calculations based on line item setup (10% if isLineGstApplied(line) is true, 0% if false)
  const linesGstTotal = useMemo(() => {
    return lines.reduce((acc, l) => isLineGstApplied(l) ? acc + (Number(l.amount) || 0) * 0.10 : acc, 0);
  }, [lines]);

  const parentLinesGst = useMemo(() => {
    return parentLines.reduce((acc, l) => isLineGstApplied(l) ? acc + (Number(l.amount) || 0) * 0.10 : acc, 0);
  }, [parentLines]);

  const linkedLinesGst = useMemo(() => {
    return linkedLines.reduce((acc, l) => isLineGstApplied(l) ? acc + (Number(l.amount) || 0) * 0.10 : acc, 0);
  }, [linkedLines]);

  const adminFeeGst = useMemo(() => {
    if (!includeAdminFee) return 0;
    return Number((adminFeeTotal * 0.10).toFixed(2));
  }, [includeAdminFee, adminFeeTotal]);

  const fuelSurchargeGst = useMemo(() => {
    if (!includeFuelSurcharge) return 0;
    return Number((fuelSurchargeAmount * 0.10).toFixed(2));
  }, [includeFuelSurcharge, fuelSurchargeAmount]);

  const parentFuelSurchargeGst = useMemo(() => {
    if (!includeFuelSurcharge) return 0;
    return Number((parentFuelSurcharge * 0.10).toFixed(2));
  }, [includeFuelSurcharge, parentFuelSurcharge]);

  const linkedFuelSurchargeGst = useMemo(() => {
    if (!includeFuelSurcharge) return 0;
    return Number((linkedFuelSurcharge * 0.10).toFixed(2));
  }, [includeFuelSurcharge, linkedFuelSurcharge]);

  const parentGstTotal = useMemo(() => {
    return Number((parentLinesGst + parentFuelSurchargeGst).toFixed(2));
  }, [parentLinesGst, parentFuelSurchargeGst]);

  const parentGrandTotalIncGst = useMemo(() => {
    return Number((parentGrandTotal + parentGstTotal).toFixed(2));
  }, [parentGrandTotal, parentGstTotal]);

  const linkedGstTotal = useMemo(() => {
    return Number((linkedLinesGst + adminFeeGst + linkedFuelSurchargeGst).toFixed(2));
  }, [linkedLinesGst, adminFeeGst, linkedFuelSurchargeGst]);

  const linkedGrandTotalIncGst = useMemo(() => {
    return Number((linkedGrandTotal + linkedGstTotal).toFixed(2));
  }, [linkedGrandTotal, linkedGstTotal]);

  const combinedGstTotal = useMemo(() => {
    return Number((parentGstTotal + linkedGstTotal).toFixed(2));
  }, [parentGstTotal, linkedGstTotal]);

  const combinedGrandTotalIncGst = useMemo(() => {
    return Number((parentGrandTotalIncGst + linkedGrandTotalIncGst).toFixed(2));
  }, [parentGrandTotalIncGst, linkedGrandTotalIncGst]);

  const invoiceGstTotal = useMemo(() => {
    if (isSecureCashParent) {
      return combinedGstTotal;
    }
    return Number((linesGstTotal + adminFeeGst + fuelSurchargeGst).toFixed(2));
  }, [isSecureCashParent, combinedGstTotal, linesGstTotal, adminFeeGst, fuelSurchargeGst]);

  const invoiceGrandTotalIncGst = useMemo(() => {
    if (isSecureCashParent) {
      return combinedGrandTotalIncGst;
    }
    return Number((invoiceGrandTotal + invoiceGstTotal).toFixed(2));
  }, [isSecureCashParent, combinedGrandTotalIncGst, invoiceGrandTotal, invoiceGstTotal]);

  // Save / Update Customer Invoice Template
  const saveCustomerTemplateWithLines = async (
    targetLines: InvoiceLineDraft[],
    successToast?: { title: string; description: string }
  ) => {
    if (!company?.id) {
      toast({
        title: 'Cannot save template',
        description: 'Missing customer/company ID.',
        variant: 'destructive'
      });
      return;
    }

    if (targetLines.length === 0) {
      toast({
        title: 'Cannot save template',
        description: 'Please add at least one line item.',
        variant: 'destructive'
      });
      return;
    }

    setSavingTemplate(true);
    try {
      const templatePayload = {
        companyId: company.id,
        customerId: customerId || company.id,
        companyName: company.companyName || 'Valued Customer',
        invoiceType: invoiceType || 'Service',
        location: location || '',
        department: department || '',
        includeAdminFee,
        adminFeeQty,
        adminFeeRate,
        includeFuelSurcharge,
        fuelSurchargePercent,
        lines: targetLines.map(l => {
          const isOneOff = l.itemType === 'service' && rateDecisionByLineId[l.id] === 'one_off';
          const rateDiff = l.itemType === 'service' ? getLineRateDiffFromCompany(l) : null;
          const templateRate = (isOneOff && rateDiff?.existsOnCompany && rateDiff.companyRate !== null)
            ? rateDiff.companyRate
            : (l.rate || 0);
          return {
            id: l.id,
            itemId: String(l.itemId || '').trim(),
            itemName: String(l.itemName || '').trim(),
            itemCode: String(l.itemCode || '').trim(),
            displayName: l.displayName || l.itemName || '',
            itemType: l.itemType,
            isFixedRate: l.isFixedRate,
            frequency: l.frequency || '',
            rateType: l.rateType || 'per_service',
            qty: l.qty || 0,
            rate: templateRate,
            amount: Number(((l.qty || 0) * templateRate).toFixed(2)),
            itemDetails: l.itemDetails || '',
            isAutoCalculated: l.isAutoCalculated,
            gstApplicable: l.gstApplicable ?? 'Yes'
          };
        })
      };

      const saved = await saveCustomerInvoiceTemplate(
        company.id,
        templatePayload,
        {
          uid: user?.uid,
          name: userProfile?.displayName || userProfile?.name,
          role: userProfile?.activeRole
        }
      );

      setTemplate(saved);
      setIsTemplateApplied(true);
      setHasUnsavedChanges(false);
      setAppliedPrevMemoOfferSaveTemplate(false);
      onTemplateChanged?.(true);

      toast({
        title: successToast?.title || 'Invoice Template Saved',
        description:
          successToast?.description ||
          `Template saved for ${company.companyName || 'this customer'}. It will automatically load on future invoices.`,
        className: 'bg-teal-700 text-white font-medium'
      });
    } catch (err: any) {
      console.error('[CreateInvoiceDialog] Failed to save template:', err);
      toast({
        title: 'Failed to Save Template',
        description: err?.message || 'Could not save customer invoice template.',
        variant: 'destructive'
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSaveTemplate = () => saveCustomerTemplateWithLines(lines);

  const previousMemoSuggestions = useMemo<PreviousServiceMemoSuggestion[]>(() => {
    if (
      !open ||
      loadingTemplate ||
      loadingPreviousInvoices ||
      hasExistingInvoice ||
      isEditingExistingInvoice ||
      isPeriodCompletedLocked ||
      previousInvoices.length === 0 ||
      lines.length === 0
    ) {
      return [];
    }
    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
    const allSuggestions = findPreviousServiceMemoSuggestions(previousInvoices, lines, {
      catalog: activeCatalog,
      skipLinesWithExistingMemo: isTemplateApplied,
    });
    return allSuggestions.filter(
      (s) => !dismissedMemoSuggestionKeys[`${s.lineId}::${s.memo}`]
    );
  }, [
    open,
    loadingTemplate,
    loadingPreviousInvoices,
    hasExistingInvoice,
    isEditingExistingInvoice,
    isPeriodCompletedLocked,
    previousInvoices,
    lines,
    catalogItems,
    isTemplateApplied,
    dismissedMemoSuggestionKeys,
  ]);

  const selectedPreviousMemoSuggestions = useMemo(() => {
    return previousMemoSuggestions.filter((s) => selectedMemoLineIds[s.lineId] !== false);
  }, [previousMemoSuggestions, selectedMemoLineIds]);

  const handleApplyPreviousMemos = async (andSaveAsTemplate: boolean) => {
    if (selectedPreviousMemoSuggestions.length === 0) return;

    const memoByLineId = new Map<string, string>();
    const expandedPatch: Record<string, boolean> = {};
    const dismissedPatch: Record<string, boolean> = {};
    for (const s of selectedPreviousMemoSuggestions) {
      memoByLineId.set(s.lineId, s.memo);
      expandedPatch[s.lineId] = true;
      dismissedPatch[`${s.lineId}::${s.memo}`] = true;
    }

    const nextLines = lines.map((line) => {
      const nextMemo = memoByLineId.get(line.id);
      if (nextMemo === undefined) return line;
      return {
        ...line,
        itemDetails: nextMemo,
      };
    });

    setLines(nextLines);
    setExpandedMemoRowIds((prev) => ({ ...prev, ...expandedPatch }));
    setDismissedMemoSuggestionKeys((prev) => ({ ...prev, ...dismissedPatch }));
    setHasUnsavedChanges(true);

    if (andSaveAsTemplate) {
      await saveCustomerTemplateWithLines(nextLines, {
        title: 'Memos Added & Template Saved',
        description: `Applied ${selectedPreviousMemoSuggestions.length} service memo${selectedPreviousMemoSuggestions.length === 1 ? '' : 's'} to this invoice and saved as the customer template for future invoices.`,
      });
    } else {
      setAppliedPrevMemoOfferSaveTemplate(true);
      toast({
        title: 'Service Memo Added',
        description: `Added ${selectedPreviousMemoSuggestions.length} memo${selectedPreviousMemoSuggestions.length === 1 ? '' : 's'} from previous invoices. You can save this as a template for future invoices.`,
        className: 'bg-[#095c7b] text-white font-medium',
      });
    }
  };

  const handleDismissPreviousMemos = () => {
    if (previousMemoSuggestions.length === 0) return;
    const patch: Record<string, boolean> = {};
    for (const s of previousMemoSuggestions) {
      patch[`${s.lineId}::${s.memo}`] = true;
    }
    setDismissedMemoSuggestionKeys((prev) => ({ ...prev, ...patch }));
  };

  // Confirm delete of template
  const handleConfirmDeleteTemplate = async () => {
    if (!company?.id) return;

    setDeletingTemplate(true);
    try {
      await deleteCustomerInvoiceTemplate(company.id);
      setTemplate(null);
      setIsTemplateApplied(false);
      setHasUnsavedChanges(false);
      setIsDeleteDialogOpen(false);
      onTemplateChanged?.(false);

      const defaultLines = buildDefaultCompanyLines(startDateStr, endDateStr);
      setLines(defaultLines);
      setRateDecisionByLineId({});

      setIncludeAdminFee(isCompanyAccountAdminFeeApplicable(company));
      setAdminFeeQty(1);
      setAdminFeeRate(9.00);

      const rawFuelSurcharge = String((company as any)?.serviceFuelSurcharge ?? '').trim().toLowerCase();
      const rawFuelValue = (company as any)?.serviceFuelSurchargeValue;
      const isFixedFuel = (company as any)?.fixedFuelSurcharge === true;
      if (rawFuelSurcharge === 'no') {
        setIncludeFuelSurcharge(false);
        setFuelSurchargePercent(0);
        setFuelSurchargeSource('none');
      } else if (isFixedFuel && rawFuelValue !== undefined && rawFuelValue !== null && String(rawFuelValue).trim() !== '') {
        const parsed = parseFloat(String(rawFuelValue).replace('%', '').trim());
        setIncludeFuelSurcharge(true);
        setFuelSurchargePercent(!isNaN(parsed) ? parsed : 28.60);
        setFuelSurchargeSource('company');
      } else {
        setIncludeFuelSurcharge(true);
        setFuelSurchargeSource('mailplus');
      }

      toast({
        title: 'Invoice Template Deleted',
        description: `The invoice template for ${company.companyName || 'this customer'} has been removed. Reverted to company defaults.`
      });
    } catch (err: any) {
      console.error('[CreateInvoiceDialog] Failed to delete template:', err);
      toast({
        title: 'Failed to Delete Template',
        description: err?.message || 'Could not delete invoice template.',
        variant: 'destructive'
      });
    } finally {
      setDeletingTemplate(false);
    }
  };

  // Reset to company default services
  const handleResetToDefaults = () => {
    const defaultLines = buildDefaultCompanyLines(startDateStr, endDateStr);
    setLines(defaultLines);
    setRateDecisionByLineId({});

    setIncludeAdminFee(isCompanyAccountAdminFeeApplicable(company));
    setAdminFeeQty(1);
    setAdminFeeRate(9.00);

    const rawFuelSurcharge = String((company as any)?.serviceFuelSurcharge ?? '').trim().toLowerCase();
    const rawFuelValue = (company as any)?.serviceFuelSurchargeValue;
    const isFixedFuel = (company as any)?.fixedFuelSurcharge === true;
    if (rawFuelSurcharge === 'no') {
      setIncludeFuelSurcharge(false);
      setFuelSurchargePercent(0);
      setFuelSurchargeSource('none');
    } else if (isFixedFuel && rawFuelValue !== undefined && rawFuelValue !== null && String(rawFuelValue).trim() !== '') {
      const parsed = parseFloat(String(rawFuelValue).replace('%', '').trim());
      setIncludeFuelSurcharge(true);
      setFuelSurchargePercent(!isNaN(parsed) ? parsed : 28.60);
      setFuelSurchargeSource('company');
    } else {
      setIncludeFuelSurcharge(true);
      setFuelSurchargeSource('mailplus');
    }

    setIsTemplateApplied(false);
    setHasUnsavedChanges(false);
    toast({
      title: 'Reset to Company Defaults',
      description: 'Template discarded for this invoice. Default company services loaded.'
    });
  };

  // Active service lines whose invoice rate differs from the companies collection rate
  const differingServiceLines = useMemo(() => {
    return lines
      .filter(l => {
        if (l.itemType !== 'service') return false;
        const id = String(l.itemId || '').toLowerCase().trim();
        const name = String(l.itemName || l.displayName || '').toLowerCase().trim();
        const code = String(l.itemCode || '').toLowerCase().trim();
        if (
          id === 'fuel_surcharge' ||
          id.includes('fuel_surcharge') ||
          code.includes('fuel_surcharge') ||
          name.includes('fuel surcharge')
        ) {
          return false;
        }
        if (isEditingExistingInvoice && (l.qty ?? 0) <= 0) {
          return false;
        }
        return getLineRateDiffFromCompany(l).isDifferent;
      })
      .map(l => ({
        line: l,
        diff: getLineRateDiffFromCompany(l),
      }));
  }, [lines, isEditingExistingInvoice, getLineRateDiffFromCompany]);

  // Submit or Update invoice in NetSuite
  const executeSubmitInvoice = async (
    overrideDecisions?: Record<string, 'moving_forward' | 'one_off'>
  ) => {
    if (submitting || submitInFlightRef.current) return;

    const effectiveDecisions = overrideDecisions || rateDecisionByLineId;
    const shouldUpdateLineRateMovingForward = (lineId: string): boolean => {
      return (effectiveDecisions[lineId] ?? 'moving_forward') !== 'one_off';
    };

    if (isInvoiceLocked) {
      toast({
        title: 'Invoice Locked',
        description: `Click "Edit Invoice" first if you wish to modify the invoice for ${currentBillingMonth}.`,
      });
      return;
    }

    setErrorMessage(null);

    if (!customerId) {
      setErrorMessage('Could not resolve NetSuite Customer ID for this record.');
      return;
    }

    let effectiveFranchiseeId =
      territorySplitWindow?.targetFranchiseeId?.trim() || franchiseeId?.trim();
    if (!effectiveFranchiseeId) {
      const fallbackResolved = resolveFranchiseeDetails(company, franchiseesList, userProfile);
      if (fallbackResolved?.id) {
        effectiveFranchiseeId = fallbackResolved.id;
        setFranchiseeId(fallbackResolved.id);
        setFranchiseeName(fallbackResolved.name);
      }
    }

    if (!effectiveFranchiseeId) {
      setErrorMessage('Could not resolve NetSuite Franchisee ID. Please select a Franchisee under Customer Information.');
      return;
    }
    if (!startDateStr || !endDateStr) {
      setErrorMessage('Please enter valid Start and End billing period dates.');
      return;
    }
    const isFuelItem = (l: any) => {
      const id = String(l?.itemId || '').toLowerCase().trim();
      const name = String(l?.itemName || l?.displayName || l?.service || '').toLowerCase().trim();
      const code = String(l?.itemCode || l?.code || '').toLowerCase().trim();
      return (
        id === 'fuel_surcharge' ||
        id.includes('fuel_surcharge') ||
        code.includes('fuel_surcharge') ||
        name.includes('fuel surcharge')
      );
    };

    const nonFuelLines = lines.filter(l => !isFuelItem(l));
    if (nonFuelLines.length === 0) {
      setErrorMessage(
        isEditingExistingInvoice
          ? 'Invoices cannot be updated with only an administration fee or fuel surcharge. Please add at least one service or extra line item.'
          : 'Invoices cannot be created with only an administration fee or fuel surcharge. Please add at least one service or extra line item.'
      );
      return;
    }

    const lineValidation = validateInvoiceLineItemsTotal(lines, {
      mode: isEditingExistingInvoice ? 'update' : 'create',
    });
    if (!lineValidation.valid || hasZeroSecureCashSplit) {
      setIsZeroLineTotalDialogOpen(true);
      return;
    }

    if (!isEditingExistingInvoice) {
      const memoValidation = validateCogsLineItemMemos(lines);
      if (!memoValidation.valid) {
        setErrorMessage(memoValidation.error || 'Memo is required for COGS line items.');
        toast({
          title: 'Memo Required',
          description: memoValidation.error || 'Please enter a memo for all COGS (GST) and COGS (No GST) line items.',
          variant: 'destructive',
        });
        return;
      }
    }

    updateSubmitting(true);

    const targetCustomerId = String(company.id || customerId).trim();

    // =========================================================================
    // UPDATE EXISTING INVOICE IN NETSUITE & FIREBASE
    // =========================================================================
    if (isEditingExistingInvoice && hasExistingInvoice) {
      try {
        const targetInvId = String(
          validExistingMonthInvoice?.invoiceInternalID ||
          validExistingMonthInvoice?.id ||
          validExistingMonthInvoice?.documentId ||
          validExistingMonthInvoice?.invoiceDocumentID ||
          submittedInvoiceId ||
          ''
        )
          .trim()
          .replace(/^#/, '');

        if (!targetInvId) {
          throw new Error('Could not resolve existing Invoice ID to update in NetSuite.');
        }

        const currentItemIds = new Set(
          nonFuelLines.map(l => String(l.itemId || '').trim()).filter(Boolean)
        );
        const removedLines = (originalInvoiceLinesRef.current || []).filter(
          orig => !isFuelItem(orig) && !currentItemIds.has(String(orig.itemId || '').trim())
        );

        const updatePayload = {
          companyId: company.id,
          customerId: targetCustomerId,
          invoiceId: targetInvId,
          firestoreInvoiceDocId:
            validExistingMonthInvoice?.id ||
            validExistingMonthInvoice?.documentId ||
            targetInvId,
          ...(customerPo.trim() ? { customerPo: customerPo.trim(), poNumber: customerPo.trim() } : { customerPo: '', poNumber: '' }),
          ...(location.trim() ? { location: location.trim() } : {}),
          ...(department.trim() ? { department: department.trim() } : {}),
          periodStartDate: startDateStr.trim(),
          periodEndDate: endDateStr.trim(),
          invoiceDate: invoiceDateStr,
          dueDate: invoiceDueDateStr,
          terms: selectedTerms,
          customerInvoiceTerms: selectedTerms,
          maapBankAcctNo: String(
            liveMaapBankAcctNo ||
            company.maapBankAcctNo ||
            (company as any)?.maap_bank_acct_no ||
            (company as any)?.maapBankAccountNo ||
            ''
          ).trim(),
          invoiceType: invoiceType,
          billingAddress: {
            name: billingName,
            companyName: billingName,
            poBox: billingPoBox,
            street: billingStreet1,
            street1: billingStreet1,
            street2: billingStreet2,
            suburb: billingSuburb,
            city: billingSuburb,
            state: billingState,
            postcode: billingPostcode,
            postalCode: billingPostcode,
            abn: billingAbn,
          },
          companyAbn: billingAbn,
          lines: nonFuelLines.map(l => ({
            qty: String(l.qty ?? 0),
            amount: (l.qty ?? 0) > 0 ? Number(l.amount || 0).toFixed(2) : '0.00',
            itemId: String(l.itemId || '').trim(),
            itemName: String(l.itemName || '').trim(),
            itemCode: String(l.itemCode || '').trim(),
            itemType: l.itemType || 'service',
            rate: Number(l.rate || 0).toFixed(2),
            itemDetails: l.itemDetails || '',
            frequency: l.frequency || '',
            rateType: l.rateType || 'per_service',
            isHistoricalSegment: Boolean(l.isHistoricalSegment),
            updateRateMovingForward: (l.isHistoricalSegment || l.isFutureScheduled) ? false : shouldUpdateLineRateMovingForward(l.id),
            gstApplicable: l.gstApplicable ?? 'Yes',
          })),
          removedLines: removedLines.map(l => ({
            qty: '0',
            amount: '0.00',
            itemId: String(l.itemId || '').trim(),
            itemName: String(l.itemName || '').trim(),
            itemCode: String(l.itemCode || '').trim(),
            rate: Number(l.rate || 0).toFixed(2),
            itemDetails: l.itemDetails || '',
          })),
          adminFeeRows: includeAdminFee
            ? [{ qty: String(adminFeeQty || 1), rate: Number(adminFeeRate).toFixed(2) }]
            : [],
          includeAdminFee,
          includeFuelSurcharge,
          fuelSurchargePercent,
          fuelSurchargeAmount,
          capturedExtraIds: nonFuelLines.flatMap(l => l.capturedExtraIds || []),
          requestorUid: userProfile?.uid || user?.uid,
          requestorName: userProfile?.displayName || userProfile?.name || [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() || user?.displayName || user?.email || userProfile?.email || 'Administrator',
          requestorRole: userProfile?.activeRole || 'Admin',
          requestorEmail: user?.email || userProfile?.email || '',
        };

        console.log('🚀 [UpdateInvoice] Dispatching Update to NetSuite API:', updatePayload);

        const res = await fetch('/api/invoices/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatePayload),
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
          const errorMsg =
            data?.error || 'The invoice was not updated successfully in NetSuite.';
          setErrorMessage(errorMsg);
          setErrorDetails({
            message: errorMsg,
            rawResponse: data?.rawResponse,
            debugPayload: data?.debugPayload || updatePayload,
            timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' }),
          });
          toast({
            title: 'Invoice Not Updated',
            description: errorMsg,
            variant: 'destructive',
          });
          return;
        }

        setErrorDetails(null);
        setErrorMessage(null);

        const activeRemainingLines = lines.filter(l => (l.qty ?? 0) > 0);
        setLines(activeRemainingLines);
        originalInvoiceLinesRef.current = activeRemainingLines;

        if (company) {
          const baseServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
            ? [...liveCompanyServices]
            : (Array.isArray(company.services) ? [...company.services] : []);
          const updatedServices = deduplicateCompanyServices(baseServices, catalogItems);
          activeRemainingLines.forEach(l => {
            if (l.itemType === 'extra') return;
            const identity = resolveCanonicalServiceIdentity(l, catalogItems);
            const canonicalCode = identity.code || l.itemCode || l.itemName;
            const match = updatedServices.find(s => areSameServiceItem(s, l, catalogItems));
            const normFreq = normalizeFrequencyDays(l.frequency);
            const freqVal = normFreq === 'Adhoc'
              ? 'Adhoc'
              : (Array.isArray(normFreq) && normFreq.length > 0
                ? normFreq
                : (l.frequency ? (l.frequency.includes(',') ? l.frequency.split(',').map(s => s.trim()) : [l.frequency.trim()]) : []));
            const shouldUpdateRate = shouldUpdateLineRateMovingForward(l.id);
            if (match) {
              if (canonicalCode) match.name = canonicalCode as any;
              if (freqVal && (freqVal === 'Adhoc' || freqVal.length > 0)) match.frequency = freqVal as any;
              if (shouldUpdateRate && l.rate > 0) match.rate = l.rate;
              if (shouldUpdateRate && l.rateType) (match as any).rateType = l.rateType;
            } else if (canonicalCode) {
              updatedServices.push({
                name: canonicalCode as any,
                frequency: (freqVal && (freqVal === 'Adhoc' || freqVal.length > 0) ? freqVal : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) as any,
                rate: shouldUpdateRate ? l.rate : 0,
                ...(shouldUpdateRate && l.rateType ? { rateType: l.rateType } : {}),
              });
            }
          });
          const dedupedServices = deduplicateCompanyServices(updatedServices, catalogItems);
          (company as any).services = dedupedServices;
          setLiveCompanyServices(dedupedServices);
        }

        if (data.invoice) {
          appliedExistingInvoiceIdRef.current = String(
            data.invoice.id || data.invoiceId || targetInvId
          );
          setFetchedMonthInvoice(data.invoice);
        }
        setIsEditingExistingInvoice(false);

        toast({
          title: 'Invoice Updated Successfully',
          description: `Invoice #${data.invoiceId || targetInvId} has been updated in NetSuite and Firebase.`,
          className: 'bg-emerald-700 text-white font-medium',
        });

        if (onInvoiceCreated) {
          onInvoiceCreated(String(data.invoiceId || targetInvId));
        }
      } catch (err: any) {
        const errorMsg =
          err?.message || 'Failed to update invoice in NetSuite. Please review line items and try again.';
        setErrorMessage(errorMsg);
        setErrorDetails({
          message: errorMsg,
          timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' }),
        });
        toast({
          title: 'Invoice Not Updated',
          description: errorMsg,
          variant: 'destructive',
        });
      } finally {
        updateSubmitting(false);
      }
      return;
    }

    // Pre-flight check: ensure no service invoice already exists for this customer in the target billing month
    try {
      const targetYearMonth = getInvoiceBillingYearMonth(startDateStr || endDateStr || invoiceDateStr, initialBillingMonth);
      if (company?.id && targetYearMonth) {
        const { monthInvoice } = await getInvoiceForCompanyByMonth(company.id, targetYearMonth);
        if (monthInvoice && !isExcludedCustomerInvoicingInvoice(monthInvoice)) {
          const existingId = String(
            monthInvoice.invoiceDocumentID || monthInvoice.documentId || monthInvoice.id || ''
          ).trim();
          setFetchedMonthInvoice(monthInvoice);
          setDeletedInvoiceOverride(false);
          if (existingId) {
            setSubmittedInvoiceId(existingId);
          }
          const dupMsg = `A service invoice (#${existingId || 'existing'}) has already been created for ${company.companyName || 'this customer'} for ${currentBillingMonth}. Users cannot create multiple service invoices for the same month.`;
          setErrorMessage(dupMsg);
          toast({
            title: 'Service Invoice Already Exists',
            description: dupMsg,
            variant: 'destructive',
          });
          updateSubmitting(false);
          return;
        }
      }
    } catch (preCheckErr) {
      console.warn('[CreateInvoice] Pre-flight duplicate check warning:', preCheckErr);
    }

    // =========================================================================
    // SECURE CASH DUAL-ACCOUNT INVOICING PIPELINE
    // Rule:
    // 1. Parent Company Account: ONLY Counter Banking line items (no admin fee).
    // 2. Linked Account: All other services & extras (with admin fee if toggled).
    // =========================================================================
    if (isSecureCashParent) {
      if (linkedLines.length > 0 && !linkedCompany?.id && !company.linkedSpecialAccountId) {
        setErrorMessage(
          `Cannot bill other services: No linked end-customer account was found for ${company.companyName || 'this customer'}. Please link an account first or remove non-Counter Banking line items.`
        );
        updateSubmitting(false);
        return;
      }

      try {
        const results: { type: 'parent' | 'linked'; invoiceId: string; accountName: string }[] = [];

        // 1. Submit Parent Account Invoice (if parentLines has items)
        if (parentLines.length > 0) {
          const parentPayload = {
            companyId: company.id,
            customerId: targetCustomerId,
            franchiseeId: effectiveFranchiseeId,
            franchiseeName: displayFranchiseeWithPrefix,
            ...(customerPo.trim() ? { customerPo: customerPo.trim(), poNumber: customerPo.trim() } : {}),
            ...(location.trim() ? { location: location.trim() } : {}),
            ...(department.trim() ? { department: department.trim() } : {}),
            periodStartDate: startDateStr.trim(),
            periodEndDate: endDateStr.trim(),
            invoiceDate: invoiceDateStr,
            tranDate: invoiceDateStr,
            dueDate: invoiceDueDateStr,
            terms: selectedTerms,
            customerInvoiceTerms: selectedTerms,
            maapBankAcctNo: String(
              liveMaapBankAcctNo ||
              company.maapBankAcctNo ||
              (company as any)?.maap_bank_acct_no ||
              (company as any)?.maapBankAccountNo ||
              ''
            ).trim(),
            invoiceType: invoiceType,
            billingAddress: {
              name: billingName,
              companyName: billingName,
              poBox: billingPoBox,
              street: billingStreet1,
              street1: billingStreet1,
              street2: billingStreet2,
              suburb: billingSuburb,
              city: billingSuburb,
              state: billingState,
              postcode: billingPostcode,
              postalCode: billingPostcode,
              abn: billingAbn
            },
            companyAbn: billingAbn,
            lines: parentLines
              .filter(l => !isFuelItem(l))
              .map(l => ({
                qty: String(l.qty || 0),
                amount: Number(l.amount || 0).toFixed(2),
                itemId: String(l.itemId || '').trim(),
                itemName: String(l.itemName || '').trim(),
                itemCode: String(l.itemCode || '').trim(),
                itemType: l.itemType || 'service',
                rate: Number(l.rate || 0).toFixed(2),
                itemDetails: l.itemDetails || '',
                frequency: l.frequency || '',
                rateType: l.rateType || 'per_service',
                isHistoricalSegment: Boolean(l.isHistoricalSegment),
                updateRateMovingForward: (l.isHistoricalSegment || l.isFutureScheduled) ? false : shouldUpdateLineRateMovingForward(l.id),
                gstApplicable: l.gstApplicable ?? 'Yes'
              })),
            adminFeeRows: [], // Parent account strictly receives only Counter Banking, no admin fee
            requestorUid: userProfile?.uid || user?.uid,
            requestorName: userProfile?.displayName || userProfile?.name || [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() || user?.displayName || user?.email || userProfile?.email || 'Administrator',
            requestorRole: userProfile?.activeRole || 'Admin',
            requestorEmail: user?.email || userProfile?.email || ''
          };

          console.log('🚀 [CreateInvoice] Submitting Parent Account Invoice (Counter Banking Only):', parentPayload);

          const resP = await fetch('/api/invoices/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(parentPayload)
          });
          const dataP = await resP.json();
          if (!resP.ok || !dataP.success) {
            throw new Error(`Parent Invoice (${company.companyName}) failed: ${dataP.error || 'NetSuite creation error'}`);
          }
          results.push({ type: 'parent', invoiceId: dataP.invoiceId, accountName: company.companyName || 'Parent Account' });
        }

        // 2. Submit Linked Account Invoice (if linkedLines has items)
        if (linkedLines.length > 0) {
          const targetLinkedId = String(linkedCompany?.id || company.linkedSpecialAccountId).trim();
          const linkedName = linkedCompany?.companyName || company.linkedSpecialAccountName || cleanSpecialCustomerName(company.companyName) || 'Linked End Customer';
          const lAddr = (linkedCompany as any)?.billingAddress || linkedCompany?.address || {};

          const linkedPayload = {
            companyId: targetLinkedId,
            customerId: targetLinkedId,
            franchiseeId: effectiveFranchiseeId,
            franchiseeName: displayFranchiseeWithPrefix,
            ...(customerPo.trim() ? { customerPo: customerPo.trim(), poNumber: customerPo.trim() } : {}),
            ...(location.trim() ? { location: location.trim() } : {}),
            ...(department.trim() ? { department: department.trim() } : {}),
            periodStartDate: startDateStr.trim(),
            periodEndDate: endDateStr.trim(),
            invoiceDate: invoiceDateStr,
            tranDate: invoiceDateStr,
            dueDate: invoiceDueDateStr,
            terms: selectedTerms,
            customerInvoiceTerms: selectedTerms,
            maapBankAcctNo: String(
              linkedCompany?.maapBankAcctNo ||
              (linkedCompany as any)?.maap_bank_acct_no ||
              (linkedCompany as any)?.maapBankAccountNo ||
              liveMaapBankAcctNo ||
              company.maapBankAcctNo ||
              (company as any)?.maap_bank_acct_no ||
              (company as any)?.maapBankAccountNo ||
              ''
            ).trim(),
            invoiceType: invoiceType,
            billingAddress: {
              name: linkedName,
              companyName: linkedName,
              poBox: lAddr.poBox || '',
              street: lAddr.street1 || lAddr.street || billingStreet1,
              street1: lAddr.street1 || lAddr.street || billingStreet1,
              street2: lAddr.street2 || '',
              suburb: lAddr.suburb || lAddr.city || billingSuburb,
              city: lAddr.suburb || lAddr.city || billingSuburb,
              state: lAddr.state || billingState,
              postcode: lAddr.postcode || lAddr.postalCode || billingPostcode,
              postalCode: lAddr.postcode || lAddr.postalCode || billingPostcode,
              abn: linkedCompany?.abn || billingAbn
            },
            companyAbn: linkedCompany?.abn || billingAbn,
            lines: linkedLines
              .filter(l => !isFuelItem(l))
              .map(l => ({
                qty: String(l.qty || 0),
                amount: Number(l.amount || 0).toFixed(2),
                itemId: String(l.itemId || '').trim(),
                itemName: String(l.itemName || '').trim(),
                itemCode: String(l.itemCode || '').trim(),
                itemType: l.itemType || 'service',
                rate: Number(l.rate || 0).toFixed(2),
                itemDetails: l.itemDetails || '',
                frequency: l.frequency || '',
                rateType: l.rateType || 'per_service',
                isHistoricalSegment: Boolean(l.isHistoricalSegment),
                updateRateMovingForward: (l.isHistoricalSegment || l.isFutureScheduled) ? false : shouldUpdateLineRateMovingForward(l.id),
                gstApplicable: l.gstApplicable ?? 'Yes'
              })),
            adminFeeRows: includeAdminFee
              ? [{ qty: String(adminFeeQty || 1), rate: Number(adminFeeRate).toFixed(2) }]
              : [],
            requestorUid: userProfile?.uid || user?.uid,
            requestorName: userProfile?.displayName || userProfile?.name || [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() || user?.displayName || user?.email || userProfile?.email || 'Administrator',
            requestorRole: userProfile?.activeRole || 'Admin',
            requestorEmail: user?.email || userProfile?.email || ''
          };

          console.log('🚀 [CreateInvoice] Submitting Linked Account Invoice (Other Services):', linkedPayload);

          const resL = await fetch('/api/invoices/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(linkedPayload)
          });
          const dataL = await resL.json();
          if (!resL.ok || !dataL.success) {
            throw new Error(`Linked Account Invoice (${linkedName}) failed: ${dataL.error || 'NetSuite creation error'}`);
          }
          results.push({ type: 'linked', invoiceId: dataL.invoiceId, accountName: linkedName });
        }

        setErrorDetails(null);
        setErrorMessage(null);

        if (company) {
          const baseServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
            ? [...liveCompanyServices]
            : (Array.isArray(company.services) ? [...company.services] : []);
          const updatedServices = deduplicateCompanyServices(baseServices, catalogItems);
          lines.forEach(l => {
            if (l.itemType === 'extra') return;
            const identity = resolveCanonicalServiceIdentity(l, catalogItems);
            const canonicalCode = identity.code || l.itemCode || l.itemName;
            const match = updatedServices.find(s => areSameServiceItem(s, l, catalogItems));
            const normFreq = normalizeFrequencyDays(l.frequency);
            const freqVal = normFreq === 'Adhoc'
              ? 'Adhoc'
              : (Array.isArray(normFreq) && normFreq.length > 0
                ? normFreq
                : (l.frequency ? (l.frequency.includes(',') ? l.frequency.split(',').map(s => s.trim()) : [l.frequency.trim()]) : []));
            const shouldUpdateRate = shouldUpdateLineRateMovingForward(l.id);
            if (match) {
              if (canonicalCode) match.name = canonicalCode as any;
              match.frequency = freqVal as any;
              if (shouldUpdateRate) match.rate = l.rate;
              if (shouldUpdateRate && l.rateType) (match as any).rateType = l.rateType;
            } else if (canonicalCode) {
              updatedServices.push({
                name: canonicalCode as any,
                frequency: freqVal as any,
                rate: shouldUpdateRate ? l.rate : 0,
                ...(shouldUpdateRate && l.rateType ? { rateType: l.rateType } : {}),
              });
            }
          });
          const dedupedServices = deduplicateCompanyServices(updatedServices, catalogItems);
          (company as any).services = dedupedServices;
          setLiveCompanyServices(dedupedServices);
        }

        // Auto-save template
        try {
          await saveCustomerInvoiceTemplate(
            company.id,
            {
              companyId: company.id,
              customerId: targetCustomerId || company.id,
              companyName: company.companyName || 'Valued Customer',
              invoiceType: invoiceType || 'Service',
              location: location || '',
              department: department || '',
              includeAdminFee,
              adminFeeQty,
              adminFeeRate,
              includeFuelSurcharge,
              fuelSurchargePercent,
              lines: lines.filter(l => !l.isMobileCapturedExtra).map(l => {
                const shouldUpdateRate = shouldUpdateLineRateMovingForward(l.id);
                const companyStoredRate = l.itemType === 'service' ? getCompanyServiceRate(l.itemCode || l.itemName) : null;
                const templateRate = shouldUpdateRate || l.itemType === 'extra'
                  ? (l.rate || 0)
                  : (companyStoredRate !== null ? companyStoredRate : 0);
                const templateAmount = Number(((l.qty || 0) * templateRate).toFixed(2));
                return {
                  id: l.id,
                  itemId: String(l.itemId || '').trim(),
                  itemName: String(l.itemName || '').trim(),
                  itemCode: String(l.itemCode || '').trim(),
                  displayName: l.displayName || l.itemName || '',
                  itemType: l.itemType,
                  isFixedRate: l.isFixedRate,
                  frequency: l.frequency || '',
                  rateType: l.rateType || 'per_service',
                  qty: l.qty || 0,
                  rate: templateRate,
                  amount: templateAmount,
                  itemDetails: l.itemDetails || '',
                  isAutoCalculated: l.isAutoCalculated,
                  billingTarget: l.billingTarget,
                  gstApplicable: l.gstApplicable ?? 'Yes'
                };
              })
            },
            {
              uid: user?.uid,
              name: userProfile?.displayName || userProfile?.name,
              role: userProfile?.activeRole
            }
          );
          onTemplateChanged?.(true);
        } catch (tmplErr) {
          console.warn('Template auto-save warning:', tmplErr);
        }

        const invText = results.map(r => `${r.type === 'parent' ? 'Parent Invoice' : 'Linked Invoice'} #${r.invoiceId}`).join(' and ');
        toast({
          title: 'Invoice(s) Created Successfully',
          description: `Generated NetSuite ${invText}.`,
          className: 'bg-emerald-700 text-white font-medium'
        });

        if (results[0]) {
          setSubmittedInvoiceId(String(results[0].invoiceId));
          if (onInvoiceCreated) {
            onInvoiceCreated(results[0].invoiceId);
          }
          triggerAutoAdvanceIfEnabled();
        }

        if (!isStandalonePage) {
          onOpenChange(false);
        }
      } catch (err: any) {
        console.error('[Create Invoice Modal Error]:', err);
        const errorMsg = err?.message || 'Failed to generate invoice. Please review line items and try again.';
        setErrorMessage(errorMsg);
        setErrorDetails({
          message: errorMsg,
          timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })
        });
        toast({
          title: 'Invoice Creation Error',
          description: errorMsg,
          variant: 'destructive'
        });
      } finally {
        updateSubmitting(false);
      }
      return;
    }

    try {
      const payload = {
        companyId: company.id,
        customerId: targetCustomerId,
        franchiseeId: effectiveFranchiseeId,
        franchiseeName: displayFranchiseeWithPrefix,
        ...(customerPo.trim() ? { customerPo: customerPo.trim(), poNumber: customerPo.trim() } : {}),
        ...(location.trim() ? { location: location.trim() } : {}),
        ...(department.trim() ? { department: department.trim() } : {}),
        periodStartDate: startDateStr.trim(),
        periodEndDate: endDateStr.trim(),
        invoiceDate: invoiceDateStr,
        tranDate: invoiceDateStr,
        dueDate: invoiceDueDateStr,
        terms: selectedTerms,
        customerInvoiceTerms: selectedTerms,
        maapBankAcctNo: String(
          liveMaapBankAcctNo ||
          company.maapBankAcctNo ||
          (company as any)?.maap_bank_acct_no ||
          (company as any)?.maapBankAccountNo ||
          ''
        ).trim(),
        invoiceType: invoiceType,
        billingAddress: {
          name: billingName,
          companyName: billingName,
          poBox: billingPoBox,
          street: billingStreet1,
          street1: billingStreet1,
          street2: billingStreet2,
          suburb: billingSuburb,
          city: billingSuburb,
          state: billingState,
          postcode: billingPostcode,
          postalCode: billingPostcode,
          abn: billingAbn
        },
        companyAbn: billingAbn,
        lines: lines
          .filter(l => !isFuelItem(l))
          .map(l => ({
            qty: String(l.qty || 0),
            amount: Number(l.amount || 0).toFixed(2),
            itemId: String(l.itemId || '').trim(),
            itemName: String(l.itemName || '').trim(),
            itemCode: String(l.itemCode || '').trim(),
            itemType: l.itemType || 'service',
            rate: Number(l.rate || 0).toFixed(2),
            itemDetails: l.itemDetails || '',
            frequency: l.frequency || '',
            rateType: l.rateType || 'per_service',
            isHistoricalSegment: Boolean(l.isHistoricalSegment),
            updateRateMovingForward: (l.isHistoricalSegment || l.isFutureScheduled) ? false : shouldUpdateLineRateMovingForward(l.id),
            gstApplicable: l.gstApplicable ?? 'Yes'
          })),
        adminFeeRows: includeAdminFee
          ? [{ qty: String(adminFeeQty || 1), rate: Number(adminFeeRate).toFixed(2) }]
          : [],
        includeFuelSurcharge,
        fuelSurchargePercent,
        fuelSurchargeAmount,
        fuelSurchargeSource,
        fuelSurchargeSourceMonth,
        fuelSurchargeExactMatch,
        capturedExtraIds: lines.flatMap(l => l.capturedExtraIds || []),
        requestorUid: user?.uid,
        requestorName: userProfile?.displayName || userProfile?.name || [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() || user?.displayName || user?.email || userProfile?.email || 'Administrator',
        requestorRole: userProfile?.activeRole || 'Admin',
        requestorEmail: user?.email || userProfile?.email || ''
      };

      console.log('🚀 [CreateInvoice] Submitting Invoice to NetSuite API:', {
        companyId: payload.companyId,
        customerId: payload.customerId,
        franchiseeId: payload.franchiseeId,
        periodStartDate: payload.periodStartDate,
        periodEndDate: payload.periodEndDate,
        invoiceType: payload.invoiceType,
        lines: payload.lines,
        adminFeeRows: payload.adminFeeRows,
        payload
      });

      const res = await fetch('/api/invoices/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        console.error('❌ [CreateInvoice] NetSuite Creation Error:', {
          error: data.error,
          customerIdPassed: payload.customerId,
          franchiseeIdPassed: payload.franchiseeId,
          debugPayload: data.debugPayload,
          rawResponse: data.rawResponse,
          fullResponse: data
        });

        if (data?.alreadyInvoiced && data?.existingInvoiceId) {
          setDeletedInvoiceOverride(false);
          setSubmittedInvoiceId(String(data.existingInvoiceId));
        }

        const errorMsg = data.error || 'Failed to create invoice in NetSuite.';
        setErrorMessage(errorMsg);
        setErrorDetails({
          message: errorMsg,
          rawResponse: data.rawResponse,
          debugPayload: data.debugPayload || payload,
          timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })
        });

        toast({
          title: data?.alreadyInvoiced ? 'Service Invoice Already Exists' : 'Invoice Creation Failed',
          description: errorMsg,
          variant: 'destructive'
        });
        return; // Retain pop-up window open so user can troubleshoot and contact support
      }

      console.log('✅ [CreateInvoice] NetSuite Invoice Created Successfully:', data);

      setErrorDetails(null);
      setErrorMessage(null);

      // Update local company.services in memory so next time user creates an invoice, it defaults to the selected frequency & rate
      if (company) {
        const baseServices = Array.isArray(liveCompanyServices) && liveCompanyServices.length > 0
          ? [...liveCompanyServices]
          : (Array.isArray(company.services) ? [...company.services] : []);
        let updatedServices = deduplicateCompanyServices(
          baseServices,
          catalogItems
        );
        lines.forEach(l => {
          if (l.itemType === 'extra') return;
          const identity = resolveCanonicalServiceIdentity(l, catalogItems);
          const canonicalCode = identity.code || l.itemCode || l.itemName;
          const match = updatedServices.find(s => areSameServiceItem(s, l, catalogItems));
          const normFreq = normalizeFrequencyDays(l.frequency);
          const freqVal = normFreq === 'Adhoc'
            ? 'Adhoc'
            : (Array.isArray(normFreq) && normFreq.length > 0
              ? normFreq
              : (l.frequency ? (l.frequency.includes(',') ? l.frequency.split(',').map(s => s.trim()) : [l.frequency.trim()]) : []));
          const shouldUpdateRate = shouldUpdateLineRateMovingForward(l.id);
          if (match) {
            if (canonicalCode) match.name = canonicalCode as any;
            match.frequency = freqVal as any;
            if (shouldUpdateRate) match.rate = l.rate;
          } else if (canonicalCode) {
            updatedServices.push({
              name: canonicalCode as any,
              frequency: freqVal as any,
              rate: shouldUpdateRate ? l.rate : 0
            });
          }
        });
        const dedupedServices = deduplicateCompanyServices(updatedServices, catalogItems);
        (company as any).services = dedupedServices;
        setLiveCompanyServices(dedupedServices);
      }

      // Auto-save/update customer invoice template per confirmed specifications
      try {
        await saveCustomerInvoiceTemplate(
          company.id,
          {
            companyId: company.id,
            customerId: targetCustomerId || company.id,
            companyName: company.companyName || 'Valued Customer',
            invoiceType: invoiceType || 'Service',
            location: location || '',
            department: department || '',
            includeAdminFee,
            adminFeeQty,
            adminFeeRate,
            includeFuelSurcharge,
            fuelSurchargePercent,
            lines: lines.filter(l => !l.isMobileCapturedExtra).map(l => {
              const shouldUpdateRate = shouldUpdateLineRateMovingForward(l.id);
              const companyStoredRate = l.itemType === 'service' ? getCompanyServiceRate(l.itemCode || l.itemName) : null;
              const templateRate = shouldUpdateRate || l.itemType === 'extra'
                ? (l.rate || 0)
                : (companyStoredRate !== null ? companyStoredRate : 0);
              const templateAmount = Number(((l.qty || 0) * templateRate).toFixed(2));
              return {
                id: l.id,
                itemId: String(l.itemId || '').trim(),
                itemName: String(l.itemName || '').trim(),
                itemCode: String(l.itemCode || '').trim(),
                displayName: l.displayName || l.itemName || '',
                itemType: l.itemType,
                isFixedRate: l.isFixedRate,
                frequency: l.frequency || '',
                rateType: l.rateType || 'per_service',
                qty: l.qty || 0,
                rate: templateRate,
                amount: templateAmount,
                itemDetails: l.itemDetails || '',
                isAutoCalculated: l.isAutoCalculated,
                gstApplicable: l.gstApplicable ?? 'Yes'
              };
            })
          },
          {
            uid: user?.uid,
            name: userProfile?.displayName || userProfile?.name,
            role: userProfile?.activeRole
          }
        );
        console.log('✅ [CreateInvoice] Customer invoice template auto-saved successfully on submit.');
        onTemplateChanged?.(true);
      } catch (templateSaveErr) {
        console.warn('⚠️ [CreateInvoice] Non-blocking: Failed to auto-save customer template on submit:', templateSaveErr);
      }

      toast({
        title: 'Invoice Created Successfully',
        description: `NetSuite Invoice #${data.invoiceId} generated and customer template updated.`,
        className: 'bg-emerald-700 text-white font-medium'
      });

      setSubmittedInvoiceId(String(data.invoiceId));

      if (onInvoiceCreated) {
        onInvoiceCreated(data.invoiceId);
      }

      triggerAutoAdvanceIfEnabled();

      if (!isStandalonePage) {
        onOpenChange(false);
      }

    } catch (err: any) {
      console.error('[Create Invoice Modal Error]:', err);
      const errorMsg = err?.message || 'Failed to generate invoice. Please review line items and try again.';
      setErrorMessage(errorMsg);
      setErrorDetails({
        message: errorMsg,
        timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })
      });
      toast({
        title: 'Invoice Creation Error',
        description: errorMsg,
        variant: 'destructive'
      });
    } finally {
      updateSubmitting(false);
    }
  };

  // Pre-submit check: if any service line rate differs from the companies collection and hasn't been decided, prompt user
  const handleSubmitInvoice = async () => {
    if (isInvoiceLocked || submitting || submitInFlightRef.current) return;

    const lineValidation = validateInvoiceLineItemsTotal(lines, {
      mode: isEditingExistingInvoice ? 'update' : 'create',
    });
    if (!lineValidation.valid || hasZeroSecureCashSplit) {
      setIsZeroLineTotalDialogOpen(true);
      return;
    }

    if (!isEditingExistingInvoice) {
      const memoValidation = validateCogsLineItemMemos(lines);
      if (!memoValidation.valid) {
        setErrorMessage(memoValidation.error || 'Memo is required for COGS line items.');
        toast({
          title: 'Memo Required',
          description: memoValidation.error || 'Please enter a memo for all COGS (GST) and COGS (No GST) line items.',
          variant: 'destructive',
        });
        return;
      }
    }

    const undecidedLines = differingServiceLines.filter(
      ({ line }) => !rateDecisionByLineId[line.id]
    );

    if (undecidedLines.length > 0) {
      setIsRateDiffDialogOpen(true);
      return;
    }

    await executeSubmitInvoice(rateDecisionByLineId);
  };

  // Confirm rate decision from the modal for all differing service lines
  const handleConfirmRateDecision = async (decision: 'moving_forward' | 'one_off') => {
    const nextDecisions: Record<string, 'moving_forward' | 'one_off'> = {
      ...rateDecisionByLineId,
    };
    for (const { line } of differingServiceLines) {
      if (!nextDecisions[line.id]) {
        nextDecisions[line.id] = decision;
      }
    }
    setRateDecisionByLineId(nextDecisions);
    setIsRateDiffDialogOpen(false);
    await executeSubmitInvoice(nextDecisions);
  };

  // Copy formatted error report to clipboard
  const handleCopyError = () => {
    const errorText = [
      isEditingExistingInvoice
        ? `=== NETSUITE INVOICE UPDATE ERROR REPORT ===`
        : `=== NETSUITE INVOICE CREATION ERROR REPORT ===`,
      `Timestamp: ${errorDetails?.timestamp || new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}`,
      `Company Name: ${company?.companyName || 'Valued Customer'}`,
      `Company Firestore ID: ${company?.id || 'N/A'}`,
      `NetSuite Customer ID: ${customerId || company?.id || 'N/A'}`,
      `Franchisee: ${franchiseeName || 'Unassigned'} (ID: ${franchiseeId || 'N/A'})`,
      `Invoice Period: ${startDateStr || 'N/A'} to ${endDateStr || 'N/A'}`,
      `Invoice Date: ${invoiceDateStr || 'N/A'}`,
      `Invoice Type: ${invoiceType || 'Service'}`,
      `Error Message: ${errorMessage || errorDetails?.message || 'Unknown error'}`,
      errorDetails?.rawResponse ? `\n--- Raw NetSuite Response ---\n${typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : errorDetails.rawResponse}` : '',
      errorDetails?.debugPayload ? `\n--- Debug Payload Sent ---\n${typeof errorDetails.debugPayload === 'object' ? JSON.stringify(errorDetails.debugPayload, null, 2) : errorDetails.debugPayload}` : ''
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(errorText).then(() => {
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 2500);
      toast({
        title: 'Error Report Copied',
        description: 'Formatted error report copied to clipboard. You can paste it in an email.'
      });
    }).catch(err => {
      console.error('Failed to copy to clipboard:', err);
    });
  };

  // Capture screenshot of the dialog container
  const handleTakeScreenshot = async () => {
    try {
      setCapturingScreenshot(true);
      const container = document.getElementById('create-invoice-dialog-container') || document.querySelector('[role="dialog"]') || document.body;
      const canvas = await html2canvas(container as HTMLElement, {
        useCORS: true,
        scale: 2,
        backgroundColor: '#f8fafc',
        logging: false
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `netsuite-invoice-error-${company?.id || 'export'}-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast({
        title: 'Screenshot Captured',
        description: 'Error screenshot downloaded. You can attach it to your email to Ankith Ravindran.',
        className: 'bg-emerald-700 text-white'
      });
    } catch (sErr) {
      console.error('Screenshot capture failed:', sErr);
      toast({
        title: 'Screenshot Capture Failed',
        description: 'Please capture a manual screenshot (Cmd+Shift+4 on Mac / Win+Shift+S on Windows).',
        variant: 'destructive'
      });
    } finally {
      setCapturingScreenshot(false);
    }
  };

  // Direct email to Ankith Ravindran
  const handleSendEmail = () => {
    const recipient = 'ankith.ravindran@mailplus.com.au';
    const actionLabel = isEditingExistingInvoice ? 'Update' : 'Creation';
    const subject = encodeURIComponent(`NetSuite Invoice ${actionLabel} Error - ${company?.companyName || 'Customer'} (ID: ${company?.id || customerId})`);

    const bodyContent = [
      `Hi Ankith,`,
      ``,
      `I encountered an error while trying to ${isEditingExistingInvoice ? 'update' : 'create'} and sync a customer invoice in NetSuite.`,
      ``,
      `--- Company & Invoice Details ---`,
      `• Company Name: ${company?.companyName || 'Valued Customer'}`,
      `• Company ID: ${company?.id || 'N/A'}`,
      `• NetSuite Customer ID: ${customerId || company?.id || 'N/A'}`,
      `• Franchisee: ${franchiseeName || 'Unassigned'} (ID: ${franchiseeId || 'N/A'})`,
      `• Invoice Period: ${startDateStr || 'N/A'} to ${endDateStr || 'N/A'}`,
      `• Invoice Date: ${invoiceDateStr || 'N/A'}`,
      `• Invoice Type: ${invoiceType || 'Service'}`,
      `• Timestamp: ${errorDetails?.timestamp || new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}`,
      ``,
      `--- Error Message ---`,
      `${errorMessage || errorDetails?.message || 'Unknown error occurred'}`,
      ``,
      errorDetails?.rawResponse ? `--- NetSuite Diagnostics ---\n${typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : errorDetails.rawResponse}\n` : '',
      `Please assist in resolving this.`,
      ``,
      `Thanks,`,
      `${userProfile?.displayName || userProfile?.name || 'Administrator'}`
    ].filter(Boolean).join('\n');

    const mailtoUrl = `mailto:${recipient}?subject=${subject}&body=${encodeURIComponent(bodyContent)}`;
    window.location.href = mailtoUrl;
  };

  const handleResetAddress = () => {
    const addr = (company as any)?.billingAddress || company?.address || (company as any)?.customerAddress || {};
    setBillingName(company?.companyName || (company as any)?.name || 'Valued Customer');
    setBillingPoBox((company as any)?.poBox || addr?.poBox || addr?.box || '');
    setBillingStreet1(addr?.street1 || addr?.street || (company as any)?.street || (company as any)?.address1 || '');
    setBillingStreet2(addr?.street2 || (company as any)?.address2 || '');
    setBillingSuburb(addr?.suburb || addr?.city || (company as any)?.suburb || (company as any)?.city || '');
    setBillingState(addr?.state || company?.state || 'NSW');
    setBillingPostcode(addr?.postcode || addr?.postalCode || (company as any)?.postcode || (company as any)?.postalCode || '');
    setBillingAbn(company?.abn || (company as any)?.custentity_abn || '');
    setIsEditingAddress(false);
    toast({
      title: 'Address Reset',
      description: 'Billing address restored to company default.'
    });
  };

  if (!hasAccess) {
    if (isStandalonePage) {
      return (
        <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
            <p className="text-xs text-slate-600">
              Invoice creation is currently restricted to Administrators and Superadmins.
            </p>
            <Button variant="outline" onClick={handleClose} className="w-full">
              Back to Company Profile
            </Button>
          </div>
        </div>
      );
    }
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="w-5 h-5" /> Access Restricted
            </DialogTitle>
            <DialogDescription>
              Invoice creation is currently restricted to Administrators and Superadmins.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={handleClose}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const canInvoiceCompany =
    isSignedOrWonCompany(company) ||
    isEligibleCustomerForBillingMonth(
      company,
      initialBillingMonth ||
      (companyCancellationYmd ? companyCancellationYmd.slice(0, 7) : undefined)
    );

  const renderQueueSwitcher = () => {
    if (!effectiveCustomerQueue || effectiveCustomerQueue.length === 0 || !onNavigateCustomer) {
      return null;
    }
    return (
      <div className="flex items-center gap-1.5 bg-slate-100/90 border border-slate-200/90 rounded-xl p-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!prevCustomer || submitting}
          onClick={() => !submitting && prevCustomer && onNavigateCustomer(prevCustomer.id)}
          className="h-8 px-2.5 text-xs font-medium text-slate-700 hover:bg-white disabled:opacity-40"
          title={prevCustomer ? `Previous: ${prevCustomer.companyName}` : 'First customer in list'}
        >
          <ChevronLeft className="w-4 h-4 mr-0.5" />
          <span className="hidden xl:inline">Prev</span>
        </Button>

        <Popover
          open={isCustomerSwitcherOpen && !submitting}
          onOpenChange={(nextOpen) => {
            if (!submitting) setIsCustomerSwitcherOpen(nextOpen);
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              className="h-8 min-w-[200px] max-w-[290px] justify-between bg-white border-slate-200 text-xs font-semibold text-slate-800 px-3 disabled:opacity-60"
            >
              <span className="truncate flex items-center gap-1.5">
                {currentQueueIndex >= 0 && (
                  <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                    {currentQueueIndex + 1}/{effectiveCustomerQueue.length}
                  </span>
                )}
                <span className="truncate">{company.companyName}</span>
              </span>
              <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 ml-1.5 shrink-0" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[360px] p-2.5 bg-white shadow-xl border border-slate-200 z-50" align="center">
            <div className="space-y-2">
              {/* Queue Progress Header & Filter Tabs */}
              <div className="flex items-center justify-between text-[11px] text-slate-600 px-0.5">
                <span className="font-semibold text-slate-800">
                  Queue Progress: {queueStats.invoiced}/{queueStats.total} Invoiced
                  {queueStats.cancelled > 0 && (
                    <span className="text-rose-600 font-normal ml-1">
                      ({queueStats.cancelled} cancelled)
                    </span>
                  )}
                </span>
                <span className="font-mono text-[10px] text-emerald-700 font-bold">
                  {queueStats.total > 0
                    ? `${Math.round((queueStats.invoiced / queueStats.total) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-lg text-[11px]">
                <button
                  type="button"
                  onClick={() => setQueueFilterTab('all')}
                  className={`py-1 rounded-md font-semibold transition-colors ${queueFilterTab === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  All ({queueStats.total})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilterTab('pending')}
                  className={`py-1 rounded-md font-semibold transition-colors ${queueFilterTab === 'pending'
                    ? 'bg-white text-amber-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Pending ({queueStats.pending})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilterTab('invoiced')}
                  className={`py-1 rounded-md font-semibold transition-colors ${queueFilterTab === 'invoiced'
                    ? 'bg-white text-emerald-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Done ({queueStats.invoiced})
                </button>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                <Input
                  value={customerSwitcherQuery}
                  onChange={(e) => setCustomerSwitcherQuery(e.target.value)}
                  placeholder="Jump to customer name or ID..."
                  className="h-8 pl-8 text-xs bg-slate-50"
                />
              </div>
              <div className="max-h-[280px] overflow-y-auto divide-y divide-slate-100">
                {filteredQueueCustomers.slice(0, 100).map((item, idx) => {
                  const isCurrent = item.id === company.id;
                  const isDone = Boolean(item.isInvoiced || (isCurrent && isInvoiceLocked));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsCustomerSwitcherOpen(false);
                        if (!isCurrent) {
                          onNavigateCustomer(item.id);
                        }
                      }}
                      className={`w-full text-left px-2.5 py-2 text-xs flex items-center justify-between gap-2 rounded-md transition-colors ${isCurrent
                        ? 'bg-[#095c7b]/10 text-[#095c7b] font-bold'
                        : 'hover:bg-slate-50 text-slate-700'
                        }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {idx + 1}. {item.companyName}
                        </div>
                        {item.entityId && (
                          <div className="text-[10px] text-slate-400 font-mono">
                            #{item.entityId}
                          </div>
                        )}
                      </div>
                      {isDone ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] px-1.5 py-0 shrink-0">
                          ✓ Invoiced
                        </Badge>
                      ) : item.isEligible === false ? (
                        <Badge variant="outline" className="text-rose-700 border-rose-200 bg-rose-50 text-[10px] px-1.5 py-0 shrink-0 gap-1">
                          <CalendarOff className="w-2.5 h-2.5" aria-hidden="true" />
                          Cancelled
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-700 border-amber-200 bg-amber-50 text-[10px] px-1.5 py-0 shrink-0">
                          Pending
                        </Badge>
                      )}
                    </button>
                  );
                })}
                {filteredQueueCustomers.length > 100 && (
                  <div className="px-2.5 py-1.5 text-[10px] text-slate-500 text-center bg-slate-50">
                    Showing first 100 of {filteredQueueCustomers.length} — type above to search
                  </div>
                )}
              </div>
              <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[10px] text-slate-400 px-0.5">
                <span>Shortcuts: Alt+←/→ • Alt+N</span>
                <button
                  type="button"
                  onClick={handleToggleAutoAdvance}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${autoAdvanceQueue
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                >
                  <Zap className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  <span>Auto-Advance: {autoAdvanceQueue ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!nextCustomer || submitting}
          onClick={() => {
            if (submitting) return;
            cancelPendingAutoAdvance();
            if (nextCustomer) onNavigateCustomer(nextCustomer.id);
          }}
          className="h-8 px-2.5 text-xs font-medium text-slate-700 hover:bg-white disabled:opacity-40"
          title={nextCustomer ? `Next: ${nextCustomer.companyName}` : 'Last customer in list'}
        >
          <span className="hidden xl:inline">Next</span>
          <ChevronRight className="w-4 h-4 ml-0.5" />
        </Button>

        {nextUninvoicedCustomer && (
          <Button
            type="button"
            size="sm"
            disabled={submitting}
            onClick={() => {
              if (submitting) return;
              cancelPendingAutoAdvance();
              onNavigateCustomer(nextUninvoicedCustomer.id);
            }}
            className="h-8 px-3 text-xs font-semibold bg-white text-[#095c7b] hover:bg-sky-50 border border-sky-200 shadow-2xs gap-1 disabled:opacity-40"
            title={`Jump to next uninvoiced customer: ${nextUninvoicedCustomer.companyName}`}
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Next Uninvoiced</span>
          </Button>
        )}

        <button
          type="button"
          role="switch"
          aria-checked={autoAdvanceQueue}
          disabled={submitting}
          onClick={handleToggleAutoAdvance}
          title={
            autoAdvanceQueue
              ? 'Auto-Advance ON: Automatically jumps to next uninvoiced customer 1.5s after submitting'
              : 'Auto-Advance OFF: Click to automatically jump to next uninvoiced customer after submitting'
          }
          className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${autoAdvanceQueue
            ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs hover:bg-emerald-700'
            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
        >
          <Zap
            className={`w-3.5 h-3.5 shrink-0 ${autoAdvanceQueue ? 'text-[#eaf143] fill-[#eaf143]' : 'text-slate-400'
              }`}
            aria-hidden="true"
          />
          <span className="hidden xl:inline">Auto-Next</span>
          <span
            className={`text-[10px] font-mono px-1 py-0.2 rounded ${autoAdvanceQueue
              ? 'bg-emerald-800/70 text-[#eaf143]'
              : 'bg-slate-100 text-slate-500'
              }`}
          >
            {autoAdvanceQueue ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>
    );
  };

  if (company && !canInvoiceCompany) {
    const isCancelledRecord = isLostCustomerOrLead(company as Partial<Lead>) || Boolean(companyCancellationYmd);
    const displayCustomerName = company.companyName || 'Unknown Customer';
    const displayCustomerId = company.entityId || company.id || customerId;
    const rawStatusLabel = company.customerStatus || company.status || (isCancelledRecord ? 'Cancelled' : 'Ineligible');
    const cancellationDateLabel = companyCancellationYmd ? ymdToDmy(companyCancellationYmd) : null;

    if (isStandalonePage) {
      return (
        <div id="create-invoice-dialog-container" className="min-h-screen bg-[#d0dfcd] flex flex-col">
          {/* Keep Sticky Top Command Bar so queue navigation remains accessible */}
          <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-8 py-3 shadow-xs">
            <div className="max-w-[1700px] mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 sm:gap-4">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onBackToInvoicingHub || handleClose}
                  className="gap-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium h-9 text-xs"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="font-semibold text-slate-800">
                    {onBackToInvoicingHub ? 'Customer Invoicing' : displayCustomerName}
                  </span>
                </Button>
                <div className="h-5 w-px bg-slate-200 hidden sm:block" />
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                      {displayCustomerName}
                    </h1>
                    <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[11px] hidden md:inline-flex">
                      {currentBillingMonth}
                    </Badge>
                    <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 font-semibold text-[11px] gap-1">
                      <CalendarOff className="w-3 h-3" aria-hidden="true" />
                      {isCancelledRecord ? 'Cancelled' : rawStatusLabel}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                    <span>Customer ID: <strong className="text-slate-700 font-mono">{displayCustomerId}</strong></span>
                    <span>&bull;</span>
                    <span>Territory: <strong className="text-slate-700">{franchiseeName || 'Standard'}</strong></span>
                    <span>&bull;</span>
                    <span>State: <strong className="text-slate-700">{customerState}</strong></span>
                  </div>
                </div>
              </div>

              {renderQueueSwitcher()}

              <div className="flex items-center gap-2">
                {onBackToInvoicingHub && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onBackToInvoicingHub}
                    className="text-xs font-medium text-slate-700 border-slate-200 hover:bg-slate-100 h-9"
                  >
                    Invoicing Hub
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center p-6">
            <div
              role="alert"
              className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-sm space-y-5"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                  {isCancelledRecord ? (
                    <CalendarOff className="w-6 h-6" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-6 h-6" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900 leading-snug">
                      {isCancelledRecord ? 'Customer Cancelled — Cannot Be Invoiced' : 'Invoicing Restricted'}
                    </h2>
                    {currentQueueIndex >= 0 && (
                      <span className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200">
                        Queue {currentQueueIndex + 1} of {effectiveCustomerQueue.length}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">{displayCustomerName}</span>
                    <span className="text-slate-300">&bull;</span>
                    <span className="font-mono text-slate-600">ID: {displayCustomerId}</span>
                  </div>
                  <div className="pt-0.5">
                    <Badge variant="outline" className="bg-rose-50 text-rose-800 border-rose-200 text-[11px] font-semibold gap-1.5">
                      <CalendarOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {cancellationDateLabel
                        ? `Cancelled · Last Day of Service: ${cancellationDateLabel}`
                        : `Status: ${rawStatusLabel}`}
                    </Badge>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-lg p-3.5">
                {isCancelledRecord ? (
                  <>
                    <strong className="text-slate-900">{displayCustomerName}</strong> is cancelled
                    {cancellationDateLabel ? (
                      <> (last day of service <strong className="text-slate-900">{cancellationDateLabel}</strong>)</>
                    ) : null}{' '}
                    and has no billable service days in <strong className="text-slate-900">{currentBillingMonth}</strong>.
                  </>
                ) : (
                  <>
                    <strong className="text-slate-900">{displayCustomerName}</strong> currently has status{' '}
                    <strong className="text-slate-900">{rawStatusLabel}</strong>. Invoices can only be created for active Signed or Won customers, or cancelled customers within their final service month.
                  </>
                )}
              </p>

              <div className="space-y-2.5">
                {nextUninvoicedCustomer && onNavigateCustomer ? (
                  <Button
                    type="button"
                    onClick={() => {
                      cancelPendingAutoAdvance();
                      onNavigateCustomer(nextUninvoicedCustomer.id);
                    }}
                    className="w-full h-10 bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold text-xs gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <SkipForward className="w-4 h-4 text-[#eaf143] shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Skip to Next Uninvoiced: {nextUninvoicedCustomer.companyName}
                    </span>
                  </Button>
                ) : nextCustomer && onNavigateCustomer ? (
                  <Button
                    type="button"
                    onClick={() => {
                      cancelPendingAutoAdvance();
                      onNavigateCustomer(nextCustomer.id);
                    }}
                    className="w-full h-10 bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold text-xs gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <span>Move to Next Customer: {nextCustomer.companyName}</span>
                    <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Button>
                ) : null}

                {effectiveCustomerQueue && effectiveCustomerQueue.length > 0 && onNavigateCustomer && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!prevCustomer}
                      onClick={() => prevCustomer && onNavigateCustomer(prevCustomer.id)}
                      className="h-9 text-xs font-medium text-slate-700 border-slate-200 hover:bg-slate-50 gap-1.5"
                    >
                      <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {prevCustomer ? `Prev: ${prevCustomer.companyName}` : 'No Previous'}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!nextCustomer}
                      onClick={() => nextCustomer && onNavigateCustomer(nextCustomer.id)}
                      className="h-9 text-xs font-medium text-slate-700 border-slate-200 hover:bg-slate-50 gap-1.5"
                    >
                      <span className="truncate">
                        {nextCustomer ? `Next: ${nextCustomer.companyName}` : 'No Next'}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {onBackToInvoicingHub && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={onBackToInvoicingHub}
                      className="h-9 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    >
                      Back to Customer Invoicing
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleClose}
                    className={`h-9 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 ${!onBackToInvoicingHub ? 'sm:col-span-2' : ''}`}
                  >
                    View Company Profile
                  </Button>
                </div>
              </div>

              {effectiveCustomerQueue && effectiveCustomerQueue.length > 0 && onNavigateCustomer && (
                <p className="text-[11px] text-slate-400 text-center pt-1 border-t border-slate-100">
                  Keyboard shortcuts: <kbd className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-mono text-[10px]">Alt+N</kbd> Next Uninvoiced &bull;{' '}
                  <kbd className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-mono text-[10px]">Alt+←/→</kbd> Prev / Next
                </p>
              )}
            </div>
          </div>
        </div>
      );
    }
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              {isCancelledRecord ? (
                <CalendarOff className="w-5 h-5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              )}
              {isCancelledRecord ? 'Customer Cancelled — Cannot Be Invoiced' : 'Invoicing Restricted'}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2.5 pt-1 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-800">
                  <span className="font-semibold">{displayCustomerName}</span>
                  <span className="text-slate-300">&bull;</span>
                  <span className="font-mono text-slate-500">ID: {displayCustomerId}</span>
                </div>
                <div>
                  <Badge variant="outline" className="bg-rose-50 text-rose-800 border-rose-200 text-[11px] font-semibold gap-1">
                    <CalendarOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {cancellationDateLabel
                      ? `Cancelled · Last Day: ${cancellationDateLabel}`
                      : `Status: ${rawStatusLabel}`}
                  </Badge>
                </div>
                <p>
                  {isCancelledRecord
                    ? `${displayCustomerName} is cancelled and has no billable service days in ${currentBillingMonth}.`
                    : `Invoices can only be created for companies with status Signed or Won.`}
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={handleClose}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  // Filtered items for popover search
  const filteredServices = availableServices.filter(s =>
    s.itemName.toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.code || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.netsuiteItemId || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.description || '').toLowerCase().includes(pickerSearchQuery.toLowerCase())
  );

  const filteredExtras = availableExtras.filter(e =>
    e.itemName.toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.code || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.netsuiteItemId || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.description || '').toLowerCase().includes(pickerSearchQuery.toLowerCase())
  );

  // Billing address resolution for live Tax Invoice document
  const resolvedBillingAddress = useMemo(() => {
    const cityStatePostcode = [
      (billingSuburb || '').toUpperCase(),
      (billingState || 'NSW').toUpperCase(),
      billingPostcode || ''
    ].filter(Boolean).join(' ');

    return {
      companyName: billingName || company.companyName || 'Valued Customer',
      poBox: billingPoBox,
      street1: billingStreet1,
      street2: billingStreet2,
      cityStatePostcode,
      abn: billingAbn
    };
  }, [billingName, billingPoBox, billingStreet1, billingStreet2, billingSuburb, billingState, billingPostcode, billingAbn, company.companyName]);

  // Calculate payment due date based on stored dueDate (when locked) or customerInvoiceTerms -> invoiceTerms -> default 15 days
  const invoiceDueDateStr = useMemo(() => {
    if (isInvoiceLocked && validExistingMonthInvoice) {
      const storedDue = String(
        (validExistingMonthInvoice as any)?.dueDate ||
        (validExistingMonthInvoice as any)?.invoiceDueDate ||
        ''
      ).trim();
      if (storedDue) return storedDue;
    }
    const effectiveDate = invoiceDateStr || endDateStr;
    const terms = (selectedTerms || defaultTermsFromCompany || 'Net 15 Days').trim();
    let days = 15;
    const lowerTerms = terms.toLowerCase();
    if (lowerTerms.includes('receipt') || lowerTerms.includes('immediate') || lowerTerms.includes('cod')) {
      days = 0;
    } else {
      const match = terms.match(/\d+/);
      if (match) {
        days = parseInt(match[0], 10);
      }
    }

    try {
      if (effectiveDate && effectiveDate.includes('/')) {
        const parts = effectiveDate.split('/').map(Number);
        if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
          const dateObj = new Date(parts[2], parts[1] - 1, parts[0]);
          return format(addDays(dateObj, days), 'd/M/yyyy');
        }
      } else if (effectiveDate) {
        const dateObj = new Date(effectiveDate);
        if (!isNaN(dateObj.getTime())) {
          return format(addDays(dateObj, days), 'd/M/yyyy');
        }
      }
    } catch { }
    return format(addDays(new Date(), days), 'd/M/yyyy');
  }, [isInvoiceLocked, validExistingMonthInvoice, invoiceDateStr, endDateStr, selectedTerms, defaultTermsFromCompany]);

  // Billing address resolution for the Linked End-Customer account (Secure Cash)
  const resolvedLinkedBillingAddress = useMemo(() => {
    const defaultLinkedName = linkedCompany?.companyName || company.linkedSpecialAccountName || cleanSpecialCustomerName(company.companyName) || 'Linked End Customer';
    if (!linkedCompany) {
      return {
        companyName: defaultLinkedName,
        poBox: '',
        street1: billingStreet1,
        street2: '',
        cityStatePostcode: [billingSuburb, billingState, billingPostcode].filter(Boolean).join(' '),
        abn: billingAbn
      };
    }
    const addr = (linkedCompany as any)?.billingAddress || linkedCompany?.address || (linkedCompany as any)?.customerAddress || {};
    const streetParts = [addr.street1 || addr.street, addr.street2].filter(Boolean).join(' ');
    const cityStatePostcode = [
      (addr.suburb || addr.city || '').toUpperCase(),
      (addr.state || 'NSW').toUpperCase(),
      addr.postcode || addr.postalCode || ''
    ].filter(Boolean).join(' ');

    return {
      companyName: linkedCompany.companyName || defaultLinkedName,
      poBox: addr.poBox ? `PO Box ${addr.poBox}` : '',
      street1: streetParts || billingStreet1,
      street2: addr.street2 || '',
      cityStatePostcode: cityStatePostcode || [billingSuburb, billingState, billingPostcode].filter(Boolean).join(' '),
      abn: linkedCompany.abn || billingAbn
    };
  }, [linkedCompany, company, billingStreet1, billingSuburb, billingState, billingPostcode, billingAbn]);

  // MAAP Bank Account Number resolution from company document (or frozen invoice snapshot when locked)
  const resolvedMaapBankAcctNo = useMemo(() => {
    if (isInvoiceLocked && validExistingMonthInvoice) {
      const frozenMaap = String(
        (validExistingMonthInvoice as any)?.maapBankAcctNo ||
        (validExistingMonthInvoice as any)?.maap_bank_acct_no ||
        (validExistingMonthInvoice as any)?.maapBankAccountNo ||
        (validExistingMonthInvoice as any)?.accountNo ||
        ''
      ).trim();
      if (frozenMaap) return frozenMaap;
    }
    if (isSecureCashParent && previewTarget === 'linked' && linkedCompany) {
      const linkedMaap = String(
        linkedCompany.maapBankAcctNo ||
        (linkedCompany as any)?.maap_bank_acct_no ||
        (linkedCompany as any)?.maapBankAccountNo ||
        ''
      ).trim();
      if (linkedMaap) return linkedMaap;
    }
    return String(
      liveMaapBankAcctNo ||
      company.maapBankAcctNo ||
      (company as any)?.maap_bank_acct_no ||
      (company as any)?.maapBankAccountNo ||
      ''
    ).trim();
  }, [
    isInvoiceLocked,
    validExistingMonthInvoice,
    company,
    linkedCompany,
    isSecureCashParent,
    previewTarget,
    liveMaapBankAcctNo,
  ]);

  // Modern Two-Row Line Item Cards renderer for Standard, Secure Cash Parent, and Secure Cash Linked accounts
  const renderLinesTable = (
    items: InvoiceLineDraft[],
    isParentGroup: boolean,
    emptyMessage: string
  ) => {
    const availableForGroup = isParentGroup
      ? secureCashAllowedServices.filter(s =>
        s.itemName.toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
        (s.code || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
        (s.netsuiteItemId || '').toLowerCase().includes(pickerSearchQuery.toLowerCase())
      )
      : filteredServices;

    const extrasForGroup = isParentGroup ? [] : filteredExtras;

    if (items.length === 0) {
      return (
        <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50 m-3">
          <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-2 text-slate-400">
            <Layers className="w-5 h-5" />
          </div>
          <p className="font-semibold text-xs text-slate-700">No line items</p>
          <p className="text-[11px] text-slate-400 max-w-sm mx-auto mt-1">
            {emptyMessage}
          </p>
        </div>
      );
    }

    return (
      <div className="p-3 space-y-3">
        {items.map((line) => {
          const isService = line.itemType === 'service';
          const norm = normalizeFrequencyDays(line.frequency);
          const isGstApplied = isLineGstApplied(line);
          const rateDiffInfo = isService ? getLineRateDiffFromCompany(line) : { isDifferent: false, companyRate: null, invoiceRate: 0, existsOnCompany: false };
          const lineRateDecision = rateDecisionByLineId[line.id];
          const hasMemoText = Boolean(line.itemDetails && line.itemDetails.trim().length > 0);
          const isMemoRequired = !isEditingExistingInvoice && isCogsLineItem(line);
          const isMemoMissing = isMemoRequired && !hasMemoText;
          const isMemoExpanded = isMemoRequired
            ? true
            : expandedMemoRowIds[line.id] !== undefined
              ? expandedMemoRowIds[line.id]
              : hasMemoText;

          return (
            <div
              key={line.id}
              className="bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-3 space-y-2.5 transition-all shadow-xs hover:shadow-sm min-w-0"
            >
              {/* Row 1 (Header): Item Badge, Full-Width Item Selector Popover, + Memo Toggle, Delete Action */}
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Badge
                    variant="outline"
                    className={isService ? "bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[10px] px-1.5 py-0.5 shrink-0" : "bg-amber-50 text-amber-800 border-amber-300 font-semibold text-[10px] px-1.5 py-0.5 shrink-0"}
                  >
                    {isService ? 'Service' : 'Extra'}
                  </Badge>

                  {/* Searchable Item Selector Popover */}
                  <Popover
                    open={activePickerRowId === line.id}
                    onOpenChange={(isOpen) => {
                      setActivePickerRowId(isOpen ? line.id : null);
                      if (isOpen) setPickerSearchQuery('');
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="text-xs font-bold text-slate-800 hover:text-[#095c7b] flex items-center gap-1.5 min-w-0 max-w-full truncate text-left group"
                        title={line.itemName}
                      >
                        <span className="truncate">{line.itemName}</span>
                        <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-80 p-2 text-xs" align="start">
                      <div className="flex items-center border border-slate-200 rounded px-2 mb-2 bg-slate-50">
                        <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                        <Input
                          value={pickerSearchQuery}
                          onChange={(e) => setPickerSearchQuery(e.target.value)}
                          placeholder="Search items..."
                          className="h-7 border-0 bg-transparent text-xs focus-visible:ring-0 px-0 shadow-none"
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                        {availableForGroup.length > 0 && (
                          <div>
                            <div className="text-[10px] font-bold text-[#095c7b] uppercase tracking-wider px-1 py-0.5">
                              {isParentGroup ? 'Allowed Counter Banking Services' : 'Services'} ({availableForGroup.length})
                            </div>
                            <div className="space-y-0.5 mt-0.5">
                              {availableForGroup.map((srv) => {
                                const companyRate = getCompanyServiceRate(srv);
                                return (
                                  <button
                                    key={srv.itemId + (srv.code || srv.itemName)}
                                    type="button"
                                    onClick={() => handleSelectItem(line.id, srv)}
                                    className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between hover:bg-slate-100 transition-colors ${line.itemName === srv.itemName ? 'bg-[#095c7b]/10 text-[#095c7b] font-semibold' : 'text-slate-700'
                                      }`}
                                  >
                                    <div className="flex flex-col truncate mr-2">
                                      <span className="truncate font-semibold text-slate-900">{srv.netsuiteItemName || srv.itemName}</span>
                                      {srv.code && (
                                        <span className="text-[10px] text-slate-500 font-mono">
                                          {srv.code} {srv.netsuiteItemId ? `• NetSuite ID: ${srv.netsuiteItemId}` : ''}
                                        </span>
                                      )}
                                    </div>
                                    {companyRate !== null && companyRate > 0 && (
                                      <div className="flex flex-col items-end shrink-0 text-right">
                                        <span className="text-slate-700 font-medium text-[11px]">${companyRate.toFixed(2)} ex</span>
                                        <span className="text-[9px] text-slate-400 font-normal">
                                          {isLineGstApplied(srv) ? `$${(companyRate * 1.10).toFixed(2)} inc` : 'GST Free'}
                                        </span>
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {extrasForGroup.length > 0 && (
                          <div>
                            <div className="text-[10px] font-bold text-amber-700 uppercase tracking-wider px-1 py-0.5 mt-1.5">
                              Extras &amp; Ancillary ({extrasForGroup.length})
                            </div>
                            <div className="space-y-0.5 mt-0.5">
                              {extrasForGroup.map((ext) => (
                                <button
                                  key={ext.itemId + (ext.code || ext.itemName)}
                                  type="button"
                                  onClick={() => handleSelectItem(line.id, ext)}
                                  className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between hover:bg-amber-50/60 transition-colors ${line.itemName === ext.itemName ? 'bg-amber-100 text-amber-900 font-semibold' : 'text-slate-700'
                                    }`}
                                >
                                  <div className="flex flex-col truncate mr-2">
                                    <div className="flex items-center gap-1.5 truncate">
                                      {ext.isFixedRate && (
                                        <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                      )}
                                      <span className="truncate font-semibold text-slate-900">{ext.netsuiteItemName || ext.itemName}</span>
                                    </div>
                                    {ext.code && (
                                      <span className="text-[10px] text-slate-500 font-mono">
                                        {ext.code} {ext.netsuiteItemId ? `• NetSuite ID: ${ext.netsuiteItemId}` : ''}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-col items-end shrink-0 text-right">
                                    <span className="text-slate-700 font-medium text-[11px]">
                                      {ext.defaultRate > 0 ? `$${ext.defaultRate.toFixed(2)} ex` : 'Custom'}
                                    </span>
                                    {ext.defaultRate > 0 && (
                                      <span className="text-[9px] text-slate-400 font-normal">
                                        {isLineGstApplied(ext) ? `$${(ext.defaultRate * 1.10).toFixed(2)} inc` : 'GST Free'}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Top-right actions: Split-period Pill + Collapsible Memo Toggle + Delete Button */}
                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  {line.segmentStartDate && line.segmentEndDate && line.segmentTag && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-semibold px-2 py-0.5 whitespace-nowrap ${line.segmentTag === 'previous_rate' || line.segmentTag === 'cancelled'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                    >
                      {line.segmentStartDate.slice(0, 5)}–{line.segmentEndDate.slice(0, 5)} ·{' '}
                      {line.segmentTag === 'previous_rate'
                        ? 'Old Rate'
                        : line.segmentTag === 'new_rate'
                          ? 'New Rate'
                          : line.segmentTag === 'added'
                            ? 'Added'
                            : line.segmentTag === 'cancelled'
                              ? 'Ended'
                              : 'Prorated'}
                    </Badge>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isMemoRequired) return;
                      setExpandedMemoRowIds((prev) => ({
                        ...prev,
                        [line.id]: !isMemoExpanded,
                      }));
                    }}
                    title={
                      isMemoRequired
                        ? isMemoMissing
                          ? 'Memo is required for COGS line items'
                          : `Memo: ${line.itemDetails}`
                        : hasMemoText && !isMemoExpanded
                          ? `Memo: ${line.itemDetails}`
                          : isMemoExpanded
                            ? 'Hide memo field'
                            : 'Add optional line memo or description'
                    }
                    className={`h-6 px-2 rounded-md text-[10px] font-semibold inline-flex items-center gap-1 border transition-colors ${isMemoMissing
                      ? 'bg-red-50 text-red-700 border-red-300'
                      : isMemoExpanded || hasMemoText
                        ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 hover:bg-[#095c7b]/15'
                        : 'bg-slate-50 text-slate-500 border-slate-200/80 hover:text-[#095c7b] hover:border-slate-300 hover:bg-slate-100'
                      }`}
                  >
                    {isMemoExpanded || hasMemoText ? (
                      <>
                        <FileText className="w-3 h-3 shrink-0" />
                        <span>{isMemoRequired ? 'Memo *' : 'Memo'}</span>
                        {hasMemoText && !isMemoExpanded && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#095c7b]" />
                        )}
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3 shrink-0" />
                        <span>Memo</span>
                      </>
                    )}
                  </button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeLine(line.id)}
                    className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 transition-colors"
                    title="Remove line item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {/* Row 2 (Schedule & Pricing): Weekday Schedule on Left, Calculation Strip on Right */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100 min-w-0">
                {/* Schedule Controls for Services, or Adhoc Badge for Extras */}
                {isService ? (
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <div className="flex items-center gap-1">
                      {(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const).map((day, idx) => {
                        const isSelected = Array.isArray(norm) && norm.includes(day);
                        const dayInitial = ['M', 'T', 'W', 'T', 'F'][idx];
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => toggleWeekdayInFrequency(line.id, day)}
                            title={`Toggle ${day}`}
                            className={`w-6 h-6 rounded-md text-[10px] font-bold transition-all flex items-center justify-center ${isSelected
                              ? 'bg-[#095c7b] text-white shadow-xs hover:bg-[#084e68]'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border border-slate-200'
                              }`}
                          >
                            {dayInitial}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => updateLine(line.id, 'frequency', norm === 'Adhoc' ? '' : 'Adhoc')}
                        title="Toggle Adhoc frequency"
                        className={`h-6 px-2 rounded-md text-[10px] font-bold transition-all flex items-center justify-center ${norm === 'Adhoc'
                          ? 'bg-[#095c7b] text-white shadow-xs hover:bg-[#084e68]'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border border-slate-200'
                          }`}
                      >
                        Adhoc
                      </button>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-[10px] font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 gap-0.5"
                          title="Quick presets"
                        >
                          <span>Presets</span>
                          <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-48 text-xs">
                        <DropdownMenuLabel className="text-[10px] font-bold text-slate-500 uppercase">
                          Frequency Presets
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Tue,Wed,Thu,Fri')} className="gap-2">
                          <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                          <span>Daily (Mon-Fri)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Wed,Fri')} className="gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>3 Days (Mon, Wed, Fri)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Tue,Thu')} className="gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>2 Days (Tue, Thu)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Thu')} className="gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>2 Days (Mon, Thu)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Wed')} className="gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>1 Day (Wed)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            const selectedDays = Array.isArray(norm) && norm.length > 0 ? norm.join(',') : '';
                            updateLine(line.id, 'frequency', selectedDays ? `Fortnightly (${selectedDays})` : 'Fortnightly');
                          }}
                          className="gap-2"
                        >
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>Fortnightly</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Adhoc')} className="gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                          <span>Adhoc</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', '')} className="text-slate-500 gap-2">
                          <Ban className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>Clear / Blank</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    {isFortnightlyFrequency(line.frequency) && (
                      <Badge
                        variant="outline"
                        className="bg-sky-50 text-sky-800 border-sky-200 text-[10px] font-semibold px-1.5 py-0.5"
                      >
                        Fortnightly
                      </Badge>
                    )}

                    <button
                      type="button"
                      onClick={() => updateLine(line.id, 'rateType', line.rateType === 'monthly' ? 'per_service' : 'monthly')}
                      title={
                        line.rateType === 'monthly'
                          ? 'Flat monthly rate (count = 1/month regardless of pickup frequency). Click to switch to Per Service.'
                          : 'Per-service rate (count = billable days in period). Click to switch to Monthly Rate.'
                      }
                      className={`h-6 px-2 rounded-md text-[10px] font-bold transition-all flex items-center gap-1 border ${line.rateType === 'monthly'
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs hover:bg-indigo-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <span>{line.rateType === 'monthly' ? 'Monthly Rate (Qty 1)' : 'Per Service'}</span>
                    </button>

                    {line.rateType !== 'monthly' && line.calcBreakdown && line.calcBreakdown.excludedHolidays.length > 0 && (
                      <div
                        className="text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1 truncate max-w-full"
                        title={line.calcBreakdown.excludedHolidays.map(h => `${h.name} (${h.date})`).join(', ')}
                      >
                        <Zap className="w-3 h-3 text-amber-600 shrink-0" aria-hidden="true" />
                        <span>-{line.calcBreakdown.excludedHolidays.length} {customerState} holiday(s) deducted</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 text-[10px] font-normal">
                      Adhoc / Ancillary
                    </Badge>
                    {line.isMobileCapturedExtra && (
                      <Badge variant="outline" className="bg-teal-50 text-teal-700 border-teal-300 text-[10px] font-medium">
                        Mobile App
                      </Badge>
                    )}
                  </div>
                )}

                {/* Pricing Calculation Strip */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 max-w-full bg-slate-50/90 border border-slate-200 rounded-lg px-2.5 py-1.5 ml-auto">
                  {/* Days / Qty */}
                  <div className="flex flex-col items-center">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                      {isService ? (line.rateType === 'monthly' ? 'Months' : 'Days') : 'Qty'}
                    </span>
                    <LineQtyInput
                      value={line.qty}
                      isService={isService}
                      onChange={q => updateLine(line.id, 'qty', q)}
                    />
                  </div>

                  <span className="text-slate-400 font-bold text-xs pt-3 select-none">×</span>

                  {/* Rate (ex GST) */}
                  <div className="flex flex-col items-end">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                      Rate (ex)
                    </span>
                    <LineRateInput
                      value={line.rate}
                      isFixed={line.itemType === 'extra' && line.isFixedRate}
                      onChange={r => updateLine(line.id, 'rate', r)}
                    />
                    <span className="text-[9px] text-slate-400 font-medium mt-0.5 whitespace-nowrap">
                      {line.rate > 0
                        ? (isGstApplied ? `$${(line.rate * 1.10).toFixed(2)} inc` : 'GST Free')
                        : (isGstApplied ? 'Enter rate' : 'GST Free')}
                    </span>
                  </div>

                  {/* GST Status (Read-only, derived from service/extra catalog item) */}
                  <div className="flex flex-col items-center pl-1.5 border-l border-slate-200">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                      GST
                    </span>
                    <div
                      className={`h-7 px-2 rounded-md text-[10px] font-bold border select-none flex items-center gap-1 ${isGstApplied
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      title={
                        isGstApplied
                          ? 'GST applied (10%) — determined by the service/extra catalog item and cannot be changed.'
                          : 'GST Free (0%) — determined by the service/extra catalog item and cannot be changed.'
                      }
                    >
                      <span>{isGstApplied ? '10%' : 'Free'}</span>
                      <Lock className="w-2.5 h-2.5 opacity-60" aria-hidden="true" />
                    </div>
                    <span className="text-[9px] text-slate-400 font-medium mt-0.5">
                      {isGstApplied ? 'Taxable' : 'Exempt'}
                    </span>
                  </div>

                  <span className="text-slate-400 font-bold text-xs pt-3 select-none">=</span>

                  {/* Line Total */}
                  <div className="flex flex-col items-end min-w-[78px] pl-2 border-l border-slate-200">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                      Amount (ex)
                    </span>
                    <span className="text-sm font-bold text-slate-900 font-mono leading-7">
                      ${line.amount.toFixed(2)}
                    </span>
                    <span className="text-[9px] text-slate-500 font-semibold mt-0.5 whitespace-nowrap">
                      {isGstApplied ? `$${(line.amount * 1.10).toFixed(2)} inc` : '$' + line.amount.toFixed(2) + ' inc'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Rate Difference Notification Banner (when invoice rate differs from companies record) */}
              {!isInvoiceLocked && isService && rateDiffInfo.isDifferent && rateDiffInfo.companyRate !== null && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50/90 border border-amber-200 text-[11px] text-amber-900">
                  <div className="flex items-start sm:items-center gap-2 min-w-0">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                    <span className="leading-snug">
                      Invoice rate <strong className="font-bold">${Number(line.rate || 0).toFixed(2)}</strong> differs from the company record rate (<strong className="font-bold">${rateDiffInfo.companyRate.toFixed(2)}</strong>). Should this rate be updated moving forward or is it a 1-off rate for this invoice only?
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() =>
                        setRateDecisionByLineId(prev => ({
                          ...prev,
                          [line.id]: 'one_off',
                        }))
                      }
                      className={`h-6 px-2.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${lineRateDecision === 'one_off'
                        ? 'bg-amber-700 text-white border-amber-700 shadow-xs'
                        : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                        }`}
                    >
                      {lineRateDecision === 'one_off' ? '✓ 1-Off Rate (Current Invoice Only)' : '1-Off Rate (Current Invoice Only)'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRateDecisionByLineId(prev => ({
                          ...prev,
                          [line.id]: 'moving_forward',
                        }))
                      }
                      className={`h-6 px-2.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${lineRateDecision === 'moving_forward'
                        ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                        : 'bg-white text-[#095c7b] border-[#095c7b]/40 hover:bg-[#095c7b]/10'
                        }`}
                    >
                      {lineRateDecision === 'moving_forward' ? '✓ Update Moving Forward' : 'Update Moving Forward'}
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Memo Input Row (always visible for COGS items, or when toggled open / memo text exists) */}
              {isMemoExpanded && (
                <div className="pt-1">
                  <div className="relative flex items-center">
                    <FileText className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${isMemoMissing ? 'text-red-400' : 'text-slate-400'}`} />
                    <Input
                      value={line.itemDetails || ''}
                      onChange={e => updateLine(line.id, 'itemDetails', e.target.value)}
                      placeholder={isMemoRequired ? 'Memo is required for COGS line items...' : 'Optional line memo or description...'}
                      autoFocus={Boolean(expandedMemoRowIds[line.id] && !line.itemDetails)}
                      aria-required={isMemoRequired}
                      className={`h-7 pl-7 pr-7 text-xs rounded-lg focus:bg-white ${isMemoMissing
                        ? 'bg-red-50/40 border-red-300 placeholder:text-red-400 focus-visible:ring-red-400'
                        : 'bg-slate-50/70 border-slate-200 placeholder:text-slate-400'
                        }`}
                    />
                    {(!isMemoRequired || Boolean(line.itemDetails)) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (line.itemDetails) {
                            updateLine(line.id, 'itemDetails', '');
                          }
                          if (!isMemoRequired) {
                            setExpandedMemoRowIds(prev => ({ ...prev, [line.id]: false }));
                          }
                        }}
                        title={isMemoRequired ? 'Clear memo' : (line.itemDetails ? 'Clear & hide memo' : 'Hide memo')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs leading-none px-1.5 py-0.5 rounded hover:bg-slate-200/60 transition-colors"
                      >
                        ×
                      </button>
                    )}
                  </div>
                  {isMemoMissing && (
                    <p className="text-[10px] font-medium text-red-600 mt-1 pl-1">
                      Memo is required for COGS (GST) and COGS (No GST) line items.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const workbenchMainContent = (
    <>
      {errorMessage && (
        <div className="mt-3 bg-red-50/95 border-2 border-red-300 rounded-xl p-4 text-xs shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-red-100 rounded-lg text-red-700 shrink-0 mt-0.5">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-red-900">
                  {isEditingExistingInvoice ? 'NetSuite Invoice Update Failed' : 'NetSuite Invoice Creation Failed'}
                </div>
                <div className="text-xs font-semibold text-red-800 break-words leading-relaxed">
                  {errorMessage}
                </div>
                <div className="text-xs text-red-700 mt-2 flex flex-wrap items-center gap-1.5 pt-1 border-t border-red-200/70">
                  <span>Please contact <strong>Ankith Ravindran</strong> at</span>
                  <a
                    href={`mailto:ankith.ravindran@mailplus.com.au?subject=${encodeURIComponent(`NetSuite Invoice Error - ${company?.companyName || 'Customer'} (ID: ${company?.id || customerId})`)}`}
                    className="font-bold underline text-red-900 hover:text-red-950 inline-flex items-center gap-1"
                  >
                    ankith.ravindran@mailplus.com.au
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCopyError}
                className="h-8 text-xs font-semibold bg-white hover:bg-red-50 border-red-200 text-red-800 gap-1.5 shadow-xs"
                title="Copy error report to clipboard"
              >
                {copiedError ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedError ? 'Copied' : 'Copy Error'}
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleTakeScreenshot}
                disabled={capturingScreenshot}
                className="h-8 text-xs font-semibold bg-white hover:bg-red-50 border-red-200 text-red-800 gap-1.5 shadow-xs"
                title="Capture & download screenshot of error"
              >
                {capturingScreenshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                {capturingScreenshot ? 'Capturing...' : 'Screenshot'}
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={handleSendEmail}
                className="h-8 text-xs font-bold bg-red-700 hover:bg-red-800 text-white gap-1.5 shadow-xs"
                title="Send pre-filled error email directly to Ankith Ravindran"
              >
                <Mail className="w-3.5 h-3.5" />
                Send Email
              </Button>
            </div>
          </div>

          {errorDetails?.rawResponse && (
            <details className="mt-2 pt-2 border-t border-red-200/80">
              <summary className="text-[11px] font-semibold text-red-800 cursor-pointer hover:underline">
                View Technical NetSuite Diagnostic Output
              </summary>
              <pre className="mt-1.5 p-2 bg-white/90 border border-red-200 rounded text-[10px] font-mono text-red-950 overflow-x-auto max-h-36">
                {typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : String(errorDetails.rawResponse)}
              </pre>
            </details>
          )}
        </div>
      )}

      {/* Post-Submission Read-Only Lock Banner */}
      {isInvoiceLocked && (
        <div className="mt-3 rounded-xl border-2 border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-emerald-950">
                  Invoice Submitted for {currentBillingMonth}
                </h3>
                <Badge className="bg-emerald-600 text-white text-[11px] font-mono">
                  #{submittedInvoiceId}
                </Badge>
              </div>
              <p className="text-xs text-emerald-800 mt-0.5">
                Click <strong>Edit Invoice</strong> to modify line items in NetSuite, or use the navigation controls to continue invoicing your next customer.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAutoAdvancing && nextUninvoicedCustomer && (
              <div className="inline-flex items-center gap-2 bg-[#095c7b]/10 border border-[#095c7b]/30 text-[#095c7b] rounded-lg px-3 py-1.5 text-xs font-semibold animate-pulse">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate max-w-[200px]">
                  Jumping to {nextUninvoicedCustomer.companyName}...
                </span>
                <button
                  type="button"
                  onClick={cancelPendingAutoAdvance}
                  className="ml-1 px-2 py-0.5 rounded bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  Stay Here
                </button>
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleStartEditExistingInvoice}
              className="border-[#095c7b]/40 bg-white text-[#095c7b] hover:bg-[#095c7b]/10 font-bold text-xs h-9 px-3.5 gap-1.5 shadow-2xs"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Invoice
            </Button>
            {nextUninvoicedCustomer && onNavigateCustomer && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  cancelPendingAutoAdvance();
                  onNavigateCustomer(nextUninvoicedCustomer.id);
                }}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white font-bold text-xs h-9 px-3.5 gap-1.5 shadow-sm"
              >
                <SkipForward className="w-3.5 h-3.5 text-[#eaf143]" />
                Next Uninvoiced: {nextUninvoicedCustomer.companyName}
              </Button>
            )}
            {!nextUninvoicedCustomer && nextCustomer && onNavigateCustomer && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigateCustomer(nextCustomer.id)}
                className="border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100 font-semibold text-xs h-9"
              >
                Next Customer
                <ChevronRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            )}
            {onCompleteMonthlyInvoicing && (
              <Button
                type="button"
                size="sm"
                onClick={onCompleteMonthlyInvoicing}
                className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs h-9 px-3.5 gap-1.5"
              >
                <MailCheck className="w-3.5 h-3.5" />
                Complete Monthly Invoicing
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Active Edit Mode Banner for Existing Invoice */}
      {isEditingExistingInvoice && hasExistingInvoice && (
        <div className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50/90 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-amber-950">
                  Editing NetSuite Invoice #{submittedInvoiceId}
                </h3>
                <Badge className="bg-amber-600 text-white text-[11px]">
                  Edit Mode
                </Badge>
              </div>
              <p className="text-xs text-amber-900 mt-0.5">
                Adjust quantities, rates, or line items below (setting Qty to 0 or deleting a line removes it in NetSuite), then click <strong>Update Invoice</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={handleCancelEditExistingInvoice}
              className="bg-white border-amber-300 text-amber-950 hover:bg-amber-100 font-semibold text-xs h-9 px-3"
            >
              Cancel Edit
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={submitting}
              onClick={handleSubmitInvoice}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white font-bold text-xs h-9 px-4 gap-1.5 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Updating NetSuite...
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  Update Invoice (${invoiceGrandTotalIncGst.toFixed(2)} AUD)
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* 2-Column Split-View: Left Form Editor, Right Live Invoice Document */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-3">
        {/* ================= LEFT COLUMN: FORM EDITOR (7 Cols) ================= */}
        <div className={`lg:col-span-7 space-y-4 ${isInvoiceLocked || submitting ? 'pointer-events-none opacity-75 select-none' : ''}`}>
          {/* Card 1: Customer Details */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide">
                <Building2 className="w-4 h-4 text-[#095c7b]" />
                Customer Information
              </div>
              <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200">
                Auto-synced
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <div className="min-h-[20px] flex items-center">
                  <Label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                    Customer Name
                  </Label>
                </div>
                <Input
                  value={company.companyName || 'Valued Customer'}
                  readOnly
                  title={company.companyName || 'Valued Customer'}
                  className="h-8 text-xs font-semibold text-slate-900 bg-slate-50 border-slate-200 mt-1 truncate cursor-default focus-visible:ring-0"
                />
              </div>

              <div className="sm:col-span-4">
                <div className="min-h-[20px] flex items-center justify-between gap-2">
                  <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap">
                    <MapPin className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    Franchisee / Territory
                  </Label>
                  <span
                    className="text-[10px] text-slate-500 flex items-center gap-0.5 whitespace-nowrap shrink-0"
                    title="Locked to customer's assigned territory"
                  >
                    <Lock className="w-2.5 h-2.5 text-slate-400" /> Locked
                  </span>
                </div>

                <div className="relative flex items-center mt-1">
                  <Input
                    value={
                      franchiseeName
                        ? `${franchiseeName}${franchiseeId ? ` (${franchiseeId})` : ''}`
                        : franchiseeId
                          ? `Franchisee ID: ${franchiseeId}`
                          : 'Assigned Franchisee'
                    }
                    disabled
                    className="h-8 text-xs font-medium bg-slate-100 text-slate-700 cursor-not-allowed pr-7 border-slate-300"
                  />
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
                </div>
              </div>

              <div className="sm:col-span-3">
                <div className="min-h-[20px] flex items-center">
                  <Label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                    Customer PO#
                  </Label>
                </div>
                <Input
                  value={customerPo}
                  onChange={e => setCustomerPo(e.target.value)}
                  placeholder="e.g. PO-98421"
                  className="h-8 text-xs mt-1 bg-white border-slate-300"
                />
              </div>
            </div>

            {/* Billing Address Selection & Override Section */}
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                  <span>Billing Address on Invoice</span>
                  {billingState && (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-bold bg-slate-50 border-slate-200">
                      {billingState}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {isFranchiseeRole ? (
                    <span
                      className="text-[10px] text-slate-500 flex items-center gap-0.5 whitespace-nowrap"
                      title="Billing address is locked to the customer's profile"
                    >
                      <Lock className="w-2.5 h-2.5 text-slate-400" /> Locked
                    </span>
                  ) : (
                    <>
                      {/* Select Address Belonging to this Company */}
                      <Popover
                        open={isAddressPickerOpen}
                        onOpenChange={(isOpen) => {
                          setIsAddressPickerOpen(isOpen);
                          if (!isOpen) setAddressFilterQuery('');
                        }}
                      >
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-[11px] px-2 gap-1 border-slate-300 text-[#095c7b] hover:bg-slate-50 font-medium"
                          >
                            <MapPin className="w-3 h-3 text-[#095c7b]" />
                            <span>Select Company Address ({companyAddresses.length})</span>
                            <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80 sm:w-96 p-2.5 text-xs" align="end">
                          <div className="space-y-2">
                            <div className="font-semibold text-slate-800 flex items-center justify-between">
                              <span className="text-xs">Saved Company Addresses</span>
                              <span className="text-[10px] text-slate-500 font-normal truncate max-w-[150px]">
                                {company.companyName}
                              </span>
                            </div>

                            {companyAddresses.length > 3 && (
                              <div className="flex items-center border border-slate-200 rounded px-2 bg-slate-50">
                                <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                                <Input
                                  value={addressFilterQuery}
                                  onChange={(e) => setAddressFilterQuery(e.target.value)}
                                  placeholder="Filter company addresses & branches..."
                                  className="h-7 border-0 bg-transparent text-xs focus-visible:ring-0 px-0 shadow-none"
                                />
                              </div>
                            )}

                            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                              {loadingCompanyAddresses ? (
                                <div className="flex items-center justify-center py-4 text-slate-400 text-xs gap-1.5">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Loading addresses...</span>
                                </div>
                              ) : companyAddresses.filter(addr => {
                                if (!addressFilterQuery.trim()) return true;
                                const q = addressFilterQuery.trim().toLowerCase();
                                const text = `${addr.label} ${addr.companyName} ${addr.street1} ${addr.suburb} ${addr.state} ${addr.postcode} ${addr.abn}`.toLowerCase();
                                return text.includes(q);
                              }).length > 0 ? (
                                companyAddresses
                                  .filter(addr => {
                                    if (!addressFilterQuery.trim()) return true;
                                    const q = addressFilterQuery.trim().toLowerCase();
                                    const text = `${addr.label} ${addr.companyName} ${addr.street1} ${addr.suburb} ${addr.state} ${addr.postcode} ${addr.abn}`.toLowerCase();
                                    return text.includes(q);
                                  })
                                  .map((addrItem) => {
                                    const fullAddr = [addrItem.street1, addrItem.suburb, addrItem.state, addrItem.postcode]
                                      .filter(Boolean)
                                      .join(', ');
                                    return (
                                      <button
                                        key={addrItem.id}
                                        type="button"
                                        onClick={() => {
                                          setBillingName(addrItem.companyName);
                                          setBillingPoBox(addrItem.poBox || '');
                                          setBillingStreet1(addrItem.street1 || '');
                                          setBillingStreet2(addrItem.street2 || '');
                                          setBillingSuburb(addrItem.suburb || '');
                                          setBillingState(addrItem.state || 'NSW');
                                          setBillingPostcode(addrItem.postcode || '');
                                          if (addrItem.abn) setBillingAbn(addrItem.abn);
                                          setIsAddressPickerOpen(false);
                                          toast({
                                            title: 'Address Applied',
                                            description: `Applied ${addrItem.label}`
                                          });
                                        }}
                                        className="w-full text-left p-2 rounded-md hover:bg-[#095c7b]/10 border border-slate-100 hover:border-[#095c7b]/30 transition-all space-y-0.5 group"
                                      >
                                        <div className="flex items-center justify-between">
                                          <span className="font-semibold text-slate-800 group-hover:text-[#095c7b] truncate">
                                            {addrItem.label}
                                          </span>
                                          {addrItem.isDefault && (
                                            <Badge variant="outline" className="text-[9px] px-1 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                              Default
                                            </Badge>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-600 truncate">
                                          {fullAddr || 'No street address recorded'}
                                        </div>
                                        {addrItem.poBox && (
                                          <div className="text-[10px] text-slate-400 truncate">
                                            {addrItem.poBox}
                                          </div>
                                        )}
                                      </button>
                                    );
                                  })
                              ) : (
                                <div className="text-center py-3 text-slate-400 text-xs">
                                  No matching addresses found for this company.
                                </div>
                              )}
                            </div>
                          </div>
                        </PopoverContent>
                      </Popover>

                      <Button
                        type="button"
                        size="sm"
                        variant={isEditingAddress ? 'secondary' : 'outline'}
                        onClick={() => setIsEditingAddress(!isEditingAddress)}
                        className="h-6 text-[11px] px-2 gap-1 border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        <Edit3 className="w-3 h-3 text-[#095c7b]" />
                        <span>{isEditingAddress ? 'Done Editing' : 'Edit Fields'}</span>
                      </Button>

                      {isEditingAddress && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={handleResetAddress}
                          className="h-6 text-[11px] px-1.5 text-slate-400 hover:text-slate-700"
                          title="Reset to default company address"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Collapsible Address Editor Form (Admin / Finance only) */}
              {isEditingAddress && !isFranchiseeRole ? (
                <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200 space-y-2.5 mt-1 animate-in fade-in-50 duration-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">Billing Name / Attention</Label>
                      <Input
                        value={billingName}
                        onChange={e => setBillingName(e.target.value)}
                        placeholder="e.g. Taylors Wines - Accounts Payable"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">PO Box (Optional)</Label>
                      <Input
                        value={billingPoBox}
                        onChange={e => setBillingPoBox(e.target.value)}
                        placeholder="e.g. PO BOX 7418"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">Street Address Line 1</Label>
                      <Input
                        value={billingStreet1}
                        onChange={e => setBillingStreet1(e.target.value)}
                        placeholder="e.g. 10-12 Ralph St"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">Street Address Line 2 (Optional)</Label>
                      <Input
                        value={billingStreet2}
                        onChange={e => setBillingStreet2(e.target.value)}
                        placeholder="e.g. Level 2, Suite 4"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2">
                      <Label className="text-[10px] font-medium text-slate-600">Suburb / City</Label>
                      <Input
                        value={billingSuburb}
                        onChange={e => setBillingSuburb(e.target.value)}
                        placeholder="e.g. Alexandria"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">State</Label>
                      <Input
                        value={billingState}
                        onChange={e => setBillingState(e.target.value.toUpperCase())}
                        placeholder="NSW"
                        className="h-7 text-xs font-bold mt-0.5 bg-white border-slate-300 uppercase"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-medium text-slate-600">Postcode</Label>
                      <Input
                        value={billingPostcode}
                        onChange={e => setBillingPostcode(e.target.value)}
                        placeholder="2015"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="pt-1">
                    <Label className="text-[10px] font-medium text-slate-600">Customer ABN (Optional - blank if unset)</Label>
                    <Input
                      value={billingAbn}
                      onChange={e => setBillingAbn(e.target.value)}
                      placeholder="e.g. 12 345 678 901"
                      className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                    />
                  </div>
                </div>
              ) : (
                /* Compact Preview of Current Billing Address */
                <div className="bg-slate-50/60 p-2.5 rounded-lg border border-slate-200/70 text-xs flex items-center justify-between">
                  <div className="text-slate-700 truncate pr-2">
                    <strong className="text-slate-900 font-semibold">{resolvedBillingAddress.companyName}</strong>
                    {resolvedBillingAddress.poBox && <span className="text-slate-500"> &bull; {resolvedBillingAddress.poBox}</span>}
                    {resolvedBillingAddress.street1 && <span className="text-slate-500"> &bull; {resolvedBillingAddress.street1}</span>}
                    {resolvedBillingAddress.cityStatePostcode && <span className="text-slate-500"> &bull; {resolvedBillingAddress.cityStatePostcode}</span>}
                    {resolvedBillingAddress.abn && <span className="text-slate-500"> &bull; ABN: {resolvedBillingAddress.abn}</span>}
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[10px] bg-white border-slate-200 text-slate-600">
                    Live on Invoice
                  </Badge>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Billing Period & Invoice Date */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide">
                <Calendar className="w-4 h-4 text-[#095c7b]" />
                Billing Period & Invoice Date
              </div>
              {isFranchiseeRole ? (
                <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 text-[11px] gap-1 px-2.5 py-1 font-medium">
                  <Lock className="w-3 h-3 text-slate-500" />
                  Billing Range Locked
                </Badge>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'lastMonth' ? 'default' : 'outline'}
                    onClick={() => setPresetDates('lastMonth')}
                    className={`h-7 text-xs ${periodPreset === 'lastMonth' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Previous Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'thisMonth' ? 'default' : 'outline'}
                    onClick={() => setPresetDates('thisMonth')}
                    className={`h-7 text-xs ${periodPreset === 'thisMonth' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Current Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'custom' ? 'default' : 'outline'}
                    onClick={() => {
                      hasUserEditedDatesRef.current = true;
                      setPeriodPreset('custom');
                    }}
                    className={`h-7 text-xs ${periodPreset === 'custom' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Custom
                  </Button>
                </div>
              )}
            </div>

            {companyCancellationYmd && (
              <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-900 flex items-center gap-2">
                <CalendarOff className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Cancelled Customer</strong> — Last Day of Service:{' '}
                  <strong>{ymdToDmy(companyCancellationYmd)}</strong>. Service quantities are
                  prorated up to their final day of service.
                </span>
              </div>
            )}

            {territorySplitWindow?.isSplitMonth && (
              <div className={`mb-3 rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                territorySplitWindow.role === 'outgoing'
                  ? 'border-amber-200 bg-amber-50/80 text-amber-900'
                  : 'border-sky-200 bg-sky-50/80 text-sky-900'
              }`}>
                <MapPin className={`w-4 h-4 shrink-0 ${
                  territorySplitWindow.role === 'outgoing' ? 'text-amber-600' : 'text-[#095c7b]'
                }`} />
                <span>
                  {territorySplitWindow.role === 'outgoing' ? (
                    <>
                      <strong>Final Handover Invoice</strong> — Customer transferred to{' '}
                      <strong>{territorySplitWindow.counterpartyFranchiseeName || 'new territory'}</strong>.
                      Your billing window is prorated for{' '}
                      <strong>{territorySplitWindow.periodStartDmy} – {territorySplitWindow.periodEndDmy}</strong>.
                    </>
                  ) : (
                    <>
                      <strong>Mid-Month Territory Takeover</strong> — Transferred from{' '}
                      <strong>{territorySplitWindow.counterpartyFranchiseeName || 'previous territory'}</strong>.
                      Your billing window is prorated for{' '}
                      <strong>{territorySplitWindow.periodStartDmy} – {territorySplitWindow.periodEndDmy}</strong>.
                    </>
                  )}
                </span>
              </div>
            )}

            <div className={`grid grid-cols-1 sm:grid-cols-2 ${isFranchiseeRole ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3`}>
              <div>
                <Label className="text-xs font-medium text-slate-600 flex items-center justify-between">
                  <span>Start Date</span>
                  <span className="text-[10px] text-slate-400">DD/MM/YYYY</span>
                </Label>
                <Input
                  value={startDateStr}
                  disabled={isFranchiseeRole}
                  onChange={e => {
                    hasUserEditedDatesRef.current = true;
                    setStartDateStr(e.target.value);
                    setPeriodPreset('custom');
                  }}
                  placeholder="01/09/2026"
                  className="h-8 text-xs mt-1 border-slate-300 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-slate-600 flex items-center justify-between">
                  <span>End Date</span>
                  <span className="text-[10px] text-slate-400">DD/MM/YYYY</span>
                </Label>
                <Input
                  value={endDateStr}
                  disabled={isFranchiseeRole}
                  onChange={e => {
                    hasUserEditedDatesRef.current = true;
                    const newEnd = e.target.value;
                    setEndDateStr(newEnd);
                    setPeriodPreset('custom');
                    if (!invoiceDateStr || invoiceDateStr === endDateStr) {
                      setInvoiceDateStr(newEnd);
                    }
                  }}
                  placeholder="30/09/2026"
                  className="h-8 text-xs mt-1 border-slate-300 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-slate-600 flex items-center justify-between">
                  <span>Invoice Date</span>
                  <span className="text-[10px] text-slate-400">DD/MM/YYYY</span>
                </Label>
                <Input
                  value={invoiceDateStr}
                  disabled={isFranchiseeRole}
                  onChange={e => {
                    hasUserEditedDatesRef.current = true;
                    setInvoiceDateStr(e.target.value);
                  }}
                  placeholder="30/09/2026"
                  className="h-8 text-xs mt-1 border-slate-300 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
              </div>
              {!isFranchiseeRole && (
                <div>
                  <Label className="text-xs font-medium text-slate-600 flex items-center justify-between">
                    <span>Payment Terms</span>
                    <span className="text-[10px] font-semibold text-emerald-700">Due: {invoiceDueDateStr}</span>
                  </Label>
                  {canEditInvoiceTerms ? (
                    <Select value={selectedTerms} onValueChange={setSelectedTerms}>
                      <SelectTrigger className="h-8 text-xs mt-1 border-slate-300 bg-white">
                        <SelectValue placeholder="Payment Terms" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Net 15 Days">Net 15 Days (Default)</SelectItem>
                        <SelectItem value="Net 7 Days">Net 7 Days</SelectItem>
                        <SelectItem value="Net 14 Days">Net 14 Days</SelectItem>
                        <SelectItem value="Net 30 Days">Net 30 Days</SelectItem>
                        <SelectItem value="Net 45 Days">Net 45 Days</SelectItem>
                        <SelectItem value="Net 60 Days">Net 60 Days</SelectItem>
                        <SelectItem value="Due on Receipt">Due on Receipt / COD</SelectItem>
                        {selectedTerms && !['Net 15 Days', 'Net 7 Days', 'Net 14 Days', 'Net 30 Days', 'Net 45 Days', 'Net 60 Days', 'Due on Receipt'].includes(selectedTerms) && (
                          <SelectItem value={selectedTerms}>{selectedTerms}</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="h-8 px-2.5 mt-1 rounded-md border border-slate-200 bg-slate-100 flex items-center justify-between text-xs text-slate-700">
                      <span className="font-medium truncate">{selectedTerms}</span>
                      <span title="Only Admin and Finance roles can edit terms">
                        <Lock className="w-3 h-3 text-slate-400 shrink-0 ml-1" />
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {!isFranchiseeRole && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Calculated Payment Due Date:</span>
                  <strong className="text-slate-800 font-semibold font-mono">{invoiceDueDateStr}</strong>
                  <span className="text-slate-400">({selectedTerms} from Invoice Date)</span>
                </div>
                {!canEditInvoiceTerms && (
                  <span className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" /> Terms configured in Company Invoicing Rules (Admin &amp; Finance managed)
                  </span>
                )}
              </div>
            )}

            {isFranchiseeRole && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 bg-slate-50 p-2 rounded border border-slate-200">
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  Billing period and invoice date are automatically defaulted and locked to the monthly cycle.
                </span>
              </div>
            )}
          </div>

          {/* Card 2.5: Pricing Notes (Read-Only) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide">
                <FileText className="w-4 h-4 text-[#095c7b]" />
                Pricing Notes
              </div>
              <Badge
                variant="outline"
                className="text-[10px] bg-slate-50 text-slate-500 border-slate-200 gap-1 font-medium"
                title="Pricing notes are read-only while creating an invoice"
              >
                <Lock className="w-2.5 h-2.5 text-slate-400" />
                View Only
              </Badge>
            </div>
            {livePricingNotes ? (
              <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-3">
                <p className="text-xs whitespace-pre-wrap text-slate-800 leading-relaxed font-sans select-text">
                  {livePricingNotes}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic py-0.5">
                No pricing notes recorded for this customer.
              </p>
            )}
          </div>

          {/* Pending Mobile-Captured Extras Banner (when an invoice already exists for this month) */}
          {validExistingMonthInvoice && (() => {
            const includedIds = new Set(lines.flatMap(l => l.capturedExtraIds || []));
            const unadded = pendingCapturedExtras.filter(ext => !includedIds.has(ext.id));
            if (unadded.length === 0) return null;
            const totalAmt = unadded.reduce((acc, ext) => acc + (ext.amount || 0), 0);
            return (
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-teal-900">
                  <span className="font-semibold">
                    {unadded.length} pending mobile-captured extra{unadded.length === 1 ? '' : 's'}
                  </span>{' '}
                  found for {activeBillingYearMonth} (${totalAmt.toFixed(2)} ex GST).
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs bg-white border-teal-300 text-teal-800 hover:bg-teal-100"
                  onClick={() => {
                    const activeCatalog = catalogItemsRef.current.length > 0 ? catalogItemsRef.current : catalogItems;
                    setLines(prev => mergeCapturedExtrasIntoDraftLines(prev, unadded, activeCatalog));
                  }}
                >
                  Add Pending Extras to Invoice
                </Button>
              </div>
            );
          })()}

          {/* Previous-Month Service Memo Prompt */}
          {previousMemoSuggestions.length > 0 && (
            <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-1.5 bg-amber-100 text-amber-700 rounded-lg shrink-0 mt-0.5">
                    <History className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-amber-950">
                        Previous Month Service Memo{previousMemoSuggestions.length > 1 ? 's' : ''} Found
                      </span>
                      <Badge variant="outline" className="text-[10px] bg-white text-amber-800 border-amber-300 font-semibold py-0 h-4">
                        {previousMemoSuggestions.length} service{previousMemoSuggestions.length > 1 ? 's' : ''}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-amber-900/90 mt-0.5">
                      In previous invoices, the following service line item{previousMemoSuggestions.length > 1 ? 's' : ''} included a memo. Would you like to add {previousMemoSuggestions.length > 1 ? 'them' : 'it'} to this invoice?
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDismissPreviousMemos}
                  className="text-amber-600 hover:text-amber-900 p-1 rounded-md hover:bg-amber-100/70 transition-colors shrink-0"
                  title="Dismiss memo suggestion"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5 pl-8">
                {previousMemoSuggestions.map((s) => {
                  const isChecked = selectedMemoLineIds[s.lineId] !== false;
                  return (
                    <label
                      key={s.lineId}
                      className="flex items-start gap-2.5 bg-white/90 border border-amber-200/80 rounded-lg px-2.5 py-2 cursor-pointer hover:border-amber-300 transition-colors"
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={(checked) =>
                          setSelectedMemoLineIds((prev) => ({
                            ...prev,
                            [s.lineId]: Boolean(checked),
                          }))
                        }
                        className="mt-0.5 border-amber-400 data-[state=checked]:bg-amber-600 data-[state=checked]:border-amber-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-900">
                            {s.itemName}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            from {s.sourceMonthLabel}
                            {s.sourceInvoiceNumber ? ` (#${s.sourceInvoiceNumber})` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-700 mt-0.5 bg-slate-50 border border-slate-200/80 rounded px-2 py-1">
                          &ldquo;{s.memo}&rdquo;
                        </div>
                        {s.currentMemo && (
                          <div className="text-[10px] text-amber-800 mt-1">
                            Current memo on draft: &ldquo;{s.currentMemo}&rdquo; (will be replaced)
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pl-8 pt-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleDismissPreviousMemos}
                  className="h-7 text-xs text-amber-900 hover:bg-amber-100/80"
                >
                  Skip
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={selectedPreviousMemoSuggestions.length === 0 || savingTemplate || submitting}
                  onClick={() => handleApplyPreviousMemos(false)}
                  className="h-7 text-xs bg-white border-amber-300 text-amber-900 hover:bg-amber-100/60 font-semibold gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-700" />
                  Add to Invoice
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={selectedPreviousMemoSuggestions.length === 0 || savingTemplate || submitting}
                  onClick={() => handleApplyPreviousMemos(true)}
                  className="h-7 text-xs bg-teal-700 hover:bg-teal-800 text-white font-semibold gap-1.5"
                >
                  {savingTemplate ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )}
                  Add &amp; Save as Template
                </Button>
              </div>
            </div>
          )}

          {/* Post-apply follow-up prompt to save as template for future invoice creation */}
          {appliedPrevMemoOfferSaveTemplate && !hasExistingInvoice && !isEditingExistingInvoice && (
            <div className="bg-teal-50/90 border border-teal-200 rounded-xl px-3.5 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-teal-950">
                <Bookmark className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  Service memo added to this invoice. Save as a customer template for future invoice creation?
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingTemplate || submitting || lines.length === 0}
                  onClick={handleSaveTemplate}
                  className="h-7 text-xs bg-teal-700 hover:bg-teal-800 text-white font-semibold gap-1.5"
                >
                  {savingTemplate ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {template && isTemplateApplied ? 'Update Template' : 'Save as Template'}
                </Button>
                <button
                  type="button"
                  onClick={() => setAppliedPrevMemoOfferSaveTemplate(false)}
                  className="text-teal-700 hover:text-teal-950 p-1 rounded-md hover:bg-teal-100/70 transition-colors"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Card 3: Line Items Editor (High-Density Table View) */}
          <div
            id="invoice-line-items-editor"
            ref={lineItemsCardRef}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm"
          >
            {isSecureCashParent ? (
              <>
                {/* Secure Cash Dual-Account Notice Banner */}
                <div className="p-3.5 bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border-b border-teal-200/80">
                  <div className="flex items-start gap-2.5">
                    <div className="p-1.5 bg-emerald-600/10 text-emerald-700 rounded-md shrink-0 mt-0.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Secure Cash Multi-Account Billing Rule
                        </span>
                        <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold text-[10px] py-0">
                          Parent &bull; {company.companyName}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        For <strong>Secure Cash</strong> customers, only <strong>Counter Banking</strong> services can be billed to the parent company account. Any additional services (e.g. AMPO, PMPO, Satchels) or ancillary extras are automatically routed to the linked account (<strong className="text-slate-800">{linkedCompany?.companyName || company.linkedSpecialAccountName || 'Direct End Customer'}</strong>).
                      </p>
                    </div>
                  </div>
                </div>

                {/* Section A: Parent Company Account (Counter Banking Only) */}
                <div className="border-b border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <Badge className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-[10px] px-2 py-0.5">
                        Parent Account ({company.companyName})
                      </Badge>
                      <span className="text-xs font-bold text-slate-800">
                        Counter Banking Only ({parentLines.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1.5 border-emerald-300 hover:bg-emerald-50 text-emerald-800 font-semibold"
                          >
                            <Plus className="w-3.5 h-3.5 text-emerald-600" />
                            Add Counter Banking
                            <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72 max-h-80 overflow-y-auto text-xs">
                          <DropdownMenuLabel className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                            Allowed Counter Banking Services ({secureCashAllowedServices.length})
                          </DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {secureCashAllowedServices.map(srv => {
                            const companyRate = getCompanyServiceRate(srv);
                            return (
                              <DropdownMenuItem
                                key={srv.itemId + srv.itemName}
                                onClick={() => handleAddService(srv)}
                                className="cursor-pointer flex items-center justify-between py-1.5"
                              >
                                <div className="truncate mr-2">
                                  <span className="font-semibold text-slate-800 block truncate">{srv.itemName}</span>
                                  {srv.code && (
                                    <span className="text-[10px] text-slate-400 block truncate">{srv.code}</span>
                                  )}
                                </div>
                                {companyRate !== null && companyRate > 0 && (
                                  <span className="text-slate-500 shrink-0 font-medium">${companyRate.toFixed(2)}</span>
                                )}
                              </DropdownMenuItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {renderLinesTable(
                    parentLines,
                    true,
                    "No Counter Banking services added to parent invoice. Use '+ Add Counter Banking' above to add."
                  )}

                  <div className="px-3.5 py-2 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Parent Invoice Subtotal (Ex GST):</span>
                    <span className="font-bold text-slate-900">${parentGrandTotal.toFixed(2)} AUD</span>
                  </div>
                </div>

                {/* Section B: Linked End Customer Account (All Other Services & Extras) */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[10px] px-2 py-0.5">
                        Linked Account ({linkedCompany?.companyName || company.linkedSpecialAccountName || 'Direct End Customer'})
                      </Badge>
                      <span className="text-xs font-bold text-slate-800">
                        Other Services &amp; Extras ({linkedLines.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Searchable Dropdown for adding specific non-Counter Banking Services */}
                      <DropdownMenu onOpenChange={(isOpen) => { if (!isOpen) setServiceMenuSearch(''); }}>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1.5 border-slate-300 hover:bg-slate-100 text-[#095c7b] font-semibold"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#095c7b]" />
                            Add Service
                            <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72 p-0 text-xs">
                          <div className="p-2 border-b border-slate-100 bg-white sticky top-0 z-10">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <Input
                                value={serviceMenuSearch}
                                onChange={(e) => setServiceMenuSearch(e.target.value)}
                                onKeyDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                placeholder="Search services..."
                                className="h-7 pl-8 text-xs bg-slate-50 focus:bg-white border-slate-200"
                                autoFocus
                              />
                            </div>
                          </div>
                          <div className="max-h-64 overflow-y-auto p-1">
                            {(() => {
                              const q = serviceMenuSearch.trim().toLowerCase();
                              const filtered = q
                                ? linkedAvailableServices.filter(
                                  (srv) =>
                                    srv.itemName.toLowerCase().includes(q) ||
                                    (srv.description || '').toLowerCase().includes(q) ||
                                    (srv.code || '').toLowerCase().includes(q) ||
                                    String(srv.itemId || '').toLowerCase().includes(q)
                                )
                                : linkedAvailableServices;
                              return (
                                <>
                                  <DropdownMenuLabel className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                    Additional Services ({filtered.length})
                                  </DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  {filtered.length === 0 ? (
                                    <div className="py-4 text-center text-[11px] text-slate-400">
                                      No services matching &ldquo;{serviceMenuSearch}&rdquo;
                                    </div>
                                  ) : (
                                    filtered.map(srv => {
                                      const companyRate = getCompanyServiceRate(srv);
                                      return (
                                        <DropdownMenuItem
                                          key={srv.itemId + srv.itemName}
                                          onClick={() => handleAddService(srv)}
                                          className="cursor-pointer flex items-center justify-between py-1.5"
                                        >
                                          <div className="truncate mr-2">
                                            <span className="font-semibold text-slate-800 block truncate">{srv.itemName}</span>
                                            {srv.description && srv.description !== srv.itemName && (
                                              <span className="text-[10px] text-slate-400 block truncate">{srv.description}</span>
                                            )}
                                          </div>
                                          {companyRate !== null && companyRate > 0 && (
                                            <span className="text-slate-500 shrink-0 font-medium">${companyRate.toFixed(2)}</span>
                                          )}
                                        </DropdownMenuItem>
                                      );
                                    })
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </DropdownMenuContent>
                      </DropdownMenu>

                      {/* Searchable Dropdown for adding Extras */}
                      <DropdownMenu onOpenChange={(isOpen) => { if (!isOpen) setExtraMenuSearch(''); }}>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs gap-1.5 border-amber-300 hover:bg-amber-50 text-amber-800 font-semibold"
                          >
                            <Layers className="w-3.5 h-3.5 text-amber-600" />
                            Add Extra
                            <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72 p-0 text-xs">
                          <div className="p-2 border-b border-slate-100 bg-white sticky top-0 z-10">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <Input
                                value={extraMenuSearch}
                                onChange={(e) => setExtraMenuSearch(e.target.value)}
                                onKeyDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                placeholder="Search extras..."
                                className="h-7 pl-8 text-xs bg-slate-50 focus:bg-white border-slate-200"
                                autoFocus
                              />
                            </div>
                          </div>
                          <div className="max-h-64 overflow-y-auto p-1">
                            {(() => {
                              const q = extraMenuSearch.trim().toLowerCase();
                              const filtered = q
                                ? availableExtras.filter(
                                  (ext) =>
                                    ext.itemName.toLowerCase().includes(q) ||
                                    (ext.description || '').toLowerCase().includes(q) ||
                                    (ext.code || '').toLowerCase().includes(q) ||
                                    String(ext.itemId || '').toLowerCase().includes(q)
                                )
                                : availableExtras;
                              return (
                                <>
                                  <DropdownMenuLabel className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                                    Extras &amp; Ancillary ({filtered.length})
                                  </DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  {filtered.length === 0 ? (
                                    <div className="py-4 text-center text-[11px] text-slate-400">
                                      No extras matching &ldquo;{extraMenuSearch}&rdquo;
                                    </div>
                                  ) : (
                                    filtered.map(ext => (
                                      <DropdownMenuItem
                                        key={ext.itemId + ext.itemName}
                                        onClick={() => handleAddExtra(ext)}
                                        className="cursor-pointer flex items-center justify-between py-1.5"
                                      >
                                        <div className="flex items-center gap-1.5 truncate mr-2">
                                          {ext.isFixedRate && (
                                            <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                          )}
                                          <div className="truncate">
                                            <span className="font-semibold text-slate-800 block truncate">{ext.itemName}</span>
                                            {ext.description && ext.description !== ext.itemName && (
                                              <span className="text-[10px] text-slate-400 block truncate">{ext.description}</span>
                                            )}
                                          </div>
                                        </div>
                                        <span className="text-slate-600 font-medium shrink-0">
                                          {ext.defaultRate > 0 ? `$${ext.defaultRate.toFixed(2)}` : 'Custom'}
                                          {ext.isFixedRate && <span className="text-[10px] text-slate-400 ml-1">(fixed)</span>}
                                        </span>
                                      </DropdownMenuItem>
                                    ))
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {renderLinesTable(
                    linkedLines,
                    false,
                    "No additional services or extras added for the linked account. Any non-Counter Banking item added will be billed to the linked account."
                  )}

                  <div className="px-3.5 py-2 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Linked Invoice Services Subtotal (Ex GST):</span>
                    <span className="font-bold text-slate-900">${linkedLinesSubtotal.toFixed(2)} AUD</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 bg-slate-50 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Line Items ({lines.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      &bull; Interactive weekday schedule
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Searchable Dropdown for adding specific Services */}
                    <DropdownMenu onOpenChange={(isOpen) => { if (!isOpen) setServiceMenuSearch(''); }}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1.5 border-slate-300 hover:bg-slate-100 text-[#095c7b] font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#095c7b]" />
                          Add Service
                          <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-72 p-0 text-xs">
                        <div className="p-2 border-b border-slate-100 bg-white sticky top-0 z-10">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <Input
                              value={serviceMenuSearch}
                              onChange={(e) => setServiceMenuSearch(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              placeholder="Search services..."
                              className="h-7 pl-8 text-xs bg-slate-50 focus:bg-white border-slate-200"
                              autoFocus
                            />
                          </div>
                        </div>
                        <div className="max-h-64 overflow-y-auto p-1">
                          {(() => {
                            const q = serviceMenuSearch.trim().toLowerCase();
                            const filtered = q
                              ? availableServices.filter(
                                (srv) =>
                                  srv.itemName.toLowerCase().includes(q) ||
                                  (srv.description || '').toLowerCase().includes(q) ||
                                  (srv.code || '').toLowerCase().includes(q) ||
                                  String(srv.itemId || '').toLowerCase().includes(q)
                              )
                              : availableServices;
                            return (
                              <>
                                <DropdownMenuLabel className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                  Services Catalog ({filtered.length})
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {filtered.length === 0 ? (
                                  <div className="py-4 text-center text-[11px] text-slate-400">
                                    No services matching &ldquo;{serviceMenuSearch}&rdquo;
                                  </div>
                                ) : (
                                  filtered.map(srv => {
                                    const companyRate = getCompanyServiceRate(srv);
                                    return (
                                      <DropdownMenuItem
                                        key={srv.itemId + srv.itemName}
                                        onClick={() => handleAddService(srv)}
                                        className="cursor-pointer flex items-center justify-between py-1.5"
                                      >
                                        <div className="truncate mr-2">
                                          <span className="font-semibold text-slate-800 block truncate">{srv.itemName}</span>
                                          {srv.description && srv.description !== srv.itemName && (
                                            <span className="text-[10px] text-slate-400 block truncate">{srv.description}</span>
                                          )}
                                        </div>
                                        {companyRate !== null && companyRate > 0 && (
                                          <span className="text-slate-500 shrink-0 font-medium">${companyRate.toFixed(2)}</span>
                                        )}
                                      </DropdownMenuItem>
                                    );
                                  })
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    {/* Searchable Dropdown for adding Extras */}
                    <DropdownMenu onOpenChange={(isOpen) => { if (!isOpen) setExtraMenuSearch(''); }}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1.5 border-amber-300 hover:bg-amber-50 text-amber-800 font-semibold"
                        >
                          <Layers className="w-3.5 h-3.5 text-amber-600" />
                          Add Extra
                          <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-72 p-0 text-xs">
                        <div className="p-2 border-b border-slate-100 bg-white sticky top-0 z-10">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <Input
                              value={extraMenuSearch}
                              onChange={(e) => setExtraMenuSearch(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              placeholder="Search extras..."
                              className="h-7 pl-8 text-xs bg-slate-50 focus:bg-white border-slate-200"
                              autoFocus
                            />
                          </div>
                        </div>
                        <div className="max-h-64 overflow-y-auto p-1">
                          {(() => {
                            const q = extraMenuSearch.trim().toLowerCase();
                            const filtered = q
                              ? availableExtras.filter(
                                (ext) =>
                                  ext.itemName.toLowerCase().includes(q) ||
                                  (ext.description || '').toLowerCase().includes(q) ||
                                  (ext.code || '').toLowerCase().includes(q) ||
                                  String(ext.itemId || '').toLowerCase().includes(q)
                              )
                              : availableExtras;
                            return (
                              <>
                                <DropdownMenuLabel className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                                  Extras &amp; Ancillary ({filtered.length})
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {filtered.length === 0 ? (
                                  <div className="py-4 text-center text-[11px] text-slate-400">
                                    No extras matching &ldquo;{extraMenuSearch}&rdquo;
                                  </div>
                                ) : (
                                  filtered.map(ext => (
                                    <DropdownMenuItem
                                      key={ext.itemId + ext.itemName}
                                      onClick={() => handleAddExtra(ext)}
                                      className="cursor-pointer flex items-center justify-between py-1.5"
                                    >
                                      <div className="flex items-center gap-1.5 truncate mr-2">
                                        {ext.isFixedRate && (
                                          <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                        )}
                                        <div className="truncate">
                                          <span className="font-semibold text-slate-800 block truncate">{ext.itemName}</span>
                                          {ext.description && ext.description !== ext.itemName && (
                                            <span className="text-[10px] text-slate-400 block truncate">{ext.description}</span>
                                          )}
                                        </div>
                                      </div>
                                      <span className="text-slate-600 font-medium shrink-0">
                                        {ext.defaultRate > 0 ? `$${ext.defaultRate.toFixed(2)}` : 'Custom'}
                                        {ext.isFixedRate && <span className="text-[10px] text-slate-400 ml-1">(fixed)</span>}
                                      </span>
                                    </DropdownMenuItem>
                                  ))
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    {/* Save as Template Button */}
                    {(!template || !isTemplateApplied) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleSaveTemplate}
                        disabled={savingTemplate || submitting || lines.length === 0}
                        className="h-7 text-xs gap-1.5 border-teal-300 hover:bg-teal-50 text-teal-800 font-semibold"
                        title="Save current invoice lines and settings as customer template"
                      >
                        {savingTemplate ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5 text-teal-600" />
                        )}
                        Save as Template
                      </Button>
                    )}
                  </div>
                </div>

                {/* Active Template Banner */}
                {loadingTemplate ? (
                  <div className="bg-slate-50 border-b border-slate-200 p-2.5 px-3.5 flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                    <span>Checking saved customer template...</span>
                  </div>
                ) : template && isTemplateApplied ? (
                  <div className="bg-gradient-to-r from-teal-50 via-slate-50 to-blue-50 border-b border-teal-200/80 p-2.5 px-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-teal-600/10 text-teal-700 rounded-md">
                        <Bookmark className="w-4 h-4 text-teal-700" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-800">
                            Saved Customer Invoice Template Applied
                          </span>
                          {hasUnsavedChanges ? (
                            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-300 font-medium py-0 h-4">
                              Unsaved Changes
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300 font-medium py-0 h-4">
                              Saved
                            </Badge>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Last updated {template.updatedAt ? format(new Date(template.updatedAt), 'dd MMM yyyy, h:mm a') : 'recently'}{template.updatedBy?.name ? ` by ${template.updatedBy.name}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleSaveTemplate}
                        disabled={savingTemplate || submitting || lines.length === 0}
                        className="h-6 text-[11px] px-2 gap-1 border-teal-300 bg-white hover:bg-teal-50 text-teal-800 font-semibold"
                        title="Update template with current line items and rates"
                      >
                        {savingTemplate ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3 text-teal-600" />}
                        Update Template
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleResetToDefaults}
                        className="h-6 text-[11px] px-2 text-slate-600 hover:text-slate-900 font-normal"
                        title="Discard template for this invoice and restore company defaults"
                      >
                        <RotateCcw className="w-3 h-3 mr-1 opacity-70" />
                        Reset to Defaults
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsDeleteDialogOpen(true)}
                        className="h-6 text-[11px] px-2 text-red-600 hover:text-red-800 hover:bg-red-50 font-normal"
                        title="Delete saved template for this customer"
                      >
                        <Trash2 className="w-3 h-3 mr-1 text-red-500" />
                        Delete Template
                      </Button>
                    </div>
                  </div>
                ) : template && !isTemplateApplied ? (
                  <div className="bg-slate-50 border-b border-slate-200 p-2 px-3.5 flex items-center justify-between text-xs">
                    <span className="text-slate-600 text-[11px]">Company default services currently loaded.</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => applyTemplateToDialog(template, startDateStr, endDateStr)}
                      className="h-6 text-[11px] px-2 text-[#095c7b] border-slate-300 hover:bg-white"
                    >
                      <Bookmark className="w-3 h-3 mr-1 text-[#095c7b]" />
                      Re-apply Saved Template
                    </Button>
                  </div>
                ) : null}

                {renderLinesTable(
                  lines,
                  false,
                  "There are no services configured for this customer. Use '+ Add Service' or '+ Add Extra' above to add line items."
                )}
              </>
            )}

            {isZeroBillableLinesTotal && (
              <div
                role="alert"
                aria-live="polite"
                className="border-t border-amber-200 bg-amber-50/90 px-4 py-3 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold text-amber-950">
                    Line items total is $0.00 (excluding fuel surcharge &amp; admin fee)
                  </p>
                  <p className="text-amber-800 leading-relaxed">
                    An invoice cannot be submitted when service and extra line items total $0.00. Update a line item&apos;s quantity, scheduled days, or unit rate above, or add an extra line item.
                  </p>
                </div>
              </div>
            )}
          </div>


          {/* Card 4: Admin Fee */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="adminFeeCheck"
                  checked={isLockedToSubmittedSnapshot ? includeAdminFee : (isAdminFeeAllowed ? includeAdminFee : false)}
                  disabled={isInvoiceLocked || !isAdminFeeAllowed}
                  onCheckedChange={checked => {
                    if (isInvoiceLocked || !isAdminFeeAllowed) return;
                    setIncludeAdminFee(Boolean(checked));
                    setHasUnsavedChanges(true);
                  }}
                />
                <label
                  htmlFor="adminFeeCheck"
                  className={`text-xs font-semibold flex items-center gap-1.5 ${(isLockedToSubmittedSnapshot || isAdminFeeAllowed) && !isInvoiceLocked
                    ? 'text-slate-800 cursor-pointer'
                    : isLockedToSubmittedSnapshot
                      ? 'text-slate-800 cursor-not-allowed select-none'
                      : 'text-slate-400 cursor-not-allowed select-none'
                    }`}
                >
                  Include Account Administration Fee
                  {!isLockedToSubmittedSnapshot && !isAdminFeeAllowed && <Lock className="w-3 h-3 text-slate-400" />}
                </label>
                {!isLockedToSubmittedSnapshot && !isAdminFeeAllowed && (
                  <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600 border-slate-300 ml-1">
                    Blocked &bull; Not Applicable in Customer Settings
                  </Badge>
                )}
                {isSecureCashParent && (isLockedToSubmittedSnapshot || isAdminFeeAllowed) && (
                  <Badge variant="outline" className="text-[10px] bg-teal-50 text-teal-800 border-teal-300 ml-1">
                    Billed to Linked Account
                  </Badge>
                )}
              </div>

              {(isLockedToSubmittedSnapshot ? includeAdminFee : (isAdminFeeAllowed && includeAdminFee)) && (
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500">Rate: $</span>
                    <Input
                      type="text"
                      value={adminFeeRate.toFixed(2)}
                      disabled
                      readOnly
                      title="Account Administration Fee rate is fixed and cannot be edited while creating an invoice"
                      className="h-7 w-20 text-xs text-center bg-slate-100 text-slate-700 font-bold cursor-not-allowed border-slate-300 px-2"
                    />
                    <Lock className="w-3 h-3 text-slate-400 -ml-0.5" />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-bold text-slate-800">
                      = ${adminFeeTotal.toFixed(2)}
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">
                      (${(adminFeeTotal * 1.10).toFixed(2)} inc GST)
                    </span>
                  </div>
                </div>
              )}
            </div>

            {!isLockedToSubmittedSnapshot && !isAdminFeeAllowed && (
              <div className="text-[11px] text-slate-400 italic">
                Account Administration Fee Not Applicable is set to &ldquo;Yes&rdquo; on the customer page and cannot be added.
              </div>
            )}

            {isSecureCashParent && (isLockedToSubmittedSnapshot ? includeAdminFee : (isAdminFeeAllowed && includeAdminFee)) && (
              <div className="flex items-center gap-1.5 text-[11px] text-teal-800 bg-teal-50 border border-teal-200/80 rounded px-2.5 py-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                <span>
                  Per Secure Cash rules, the parent account only pays Counter Banking. The Account Admin Fee (${adminFeeTotal.toFixed(2)}) will be billed to the linked end-customer invoice ({linkedCompany?.companyName || company.linkedSpecialAccountName || 'Direct End Customer'}).
                </span>
              </div>
            )}

            {(isLockedToSubmittedSnapshot ? includeAdminFee : (isAdminFeeAllowed && includeAdminFee)) && (lines.length === 0 || isZeroBillableLinesTotal) && (
              <div className="flex items-center gap-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded px-2.5 py-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  Invoices cannot be created with only an administration fee. Please ensure at least one service or extra line item above has an amount greater than $0.00.
                </span>
              </div>
            )}
          </div>

          {/* Card 5: Fuel Surcharge */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="fuelSurchargeCheck"
                  checked={isLockedToSubmittedSnapshot ? includeFuelSurcharge : (isFuelSurchargeAllowed ? includeFuelSurcharge : false)}
                  disabled
                  title="Fuel surcharge inclusion is locked and controlled by customer settings"
                />
                <label
                  htmlFor="fuelSurchargeCheck"
                  title="Fuel surcharge inclusion is locked and controlled by customer settings"
                  className={`text-xs font-semibold flex items-center gap-1.5 cursor-not-allowed select-none ${(isLockedToSubmittedSnapshot || isFuelSurchargeAllowed)
                    ? 'text-slate-800'
                    : 'text-slate-400'
                    }`}
                >
                  Include Fuel Surcharge
                  <Lock className="w-3 h-3 text-slate-400" />
                  {!isLockedToSubmittedSnapshot && isFuelSurchargeAllowed && fuelSurchargeLoading && (
                    <Loader2 className="w-3 h-3 animate-spin text-[#095c7b]" />
                  )}
                </label>
                {!isLockedToSubmittedSnapshot && !isFuelSurchargeAllowed && (
                  <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600 border-slate-300 ml-1">
                    Blocked &bull; Exempt in Customer Settings
                  </Badge>
                )}
                {isSecureCashParent && (isLockedToSubmittedSnapshot || isFuelSurchargeAllowed) && (
                  <Badge variant="outline" className="text-[10px] bg-teal-50 text-teal-800 border-teal-300 ml-1">
                    Billed to Linked Account
                  </Badge>
                )}
              </div>

              {(isLockedToSubmittedSnapshot ? includeFuelSurcharge : (isFuelSurchargeAllowed && includeFuelSurcharge)) && (
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500">Rate:</span>
                    <Input
                      type="text"
                      value={`${fuelSurchargePercent.toFixed(2)}%`}
                      disabled
                      readOnly
                      title="Fuel surcharge rate is locked and cannot be edited while creating an invoice"
                      className="h-7 w-24 text-xs text-center bg-slate-100 text-slate-700 font-bold cursor-not-allowed border-slate-300 px-2"
                    />
                    <Lock className="w-3 h-3 text-slate-400 -ml-0.5" />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-bold text-slate-800">
                      = ${fuelSurchargeAmount.toFixed(2)}
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">
                      (${(fuelSurchargeAmount * 1.10).toFixed(2)} inc GST)
                    </span>
                  </div>
                </div>
              )}
            </div>

            {(isLockedToSubmittedSnapshot ? includeFuelSurcharge : (isFuelSurchargeAllowed && includeFuelSurcharge)) && (
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                <span>
                  Calculated on {isSecureCashParent ? 'linked account services' : 'eligible invoice subtotal'} (${(isSecureCashParent ? linkedFuelSurchargeBaseSubtotal : fuelSurchargeBaseSubtotal).toFixed(2)})
                  {hasFuelExemptLineItems && (
                    <span className="ml-1 text-amber-700 font-medium">(excludes COGS)</span>
                  )}
                </span>
                {fuelSurchargeSource === 'company' ? (
                  <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                    {(company as any)?.fixedFuelSurcharge ? 'Fixed FS Rate' : 'Company Profile Rate'} ({fuelSurchargePercent.toFixed(2)}%)
                  </Badge>
                ) : fuelSurchargeSource === 'mailplus' ? (
                  <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                    MailPlus {fuelSurchargeSourceMonth || currentBillingMonth} Rate ({fuelSurchargePercent.toFixed(2)}%)
                  </Badge>
                ) : null}
              </div>
            )}

            {!isLockedToSubmittedSnapshot && !isFuelSurchargeAllowed && (
              <div className="text-[11px] text-slate-400 italic">
                Service Fuel Surcharge is set to &ldquo;No&rdquo; on the customer page and cannot be added.
              </div>
            )}
          </div>
        </div>

        {/* ================= RIGHT COLUMN: LIVE NETSUITE TAX INVOICE PREVIEW (5 Cols) ================= */}
        <div className="lg:col-span-5">
          <div className={`space-y-3 ${isStandalonePage ? 'lg:sticky lg:top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-1' : 'sticky top-2'}`}>
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wide">
                <Eye className="w-4 h-4 text-[#095c7b]" />
                Live Tax Invoice Preview
              </div>
              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px] font-semibold">
                Live NetSuite Sync
              </Badge>
            </div>

            {/* Secure Cash Invoice Target Selector */}
            {isSecureCashParent && (
              <div className="flex items-center justify-between p-1 bg-slate-100 rounded-lg border border-slate-200 text-xs gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewTarget('parent')}
                  className={`flex-1 py-1.5 px-2 rounded-md font-bold text-center transition-all flex items-center justify-center gap-1.5 ${previewTarget === 'parent'
                    ? 'bg-white text-emerald-800 shadow-xs border border-emerald-200'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">Parent Invoice ({parentLines.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTarget('linked')}
                  className={`flex-1 py-1.5 px-2 rounded-md font-bold text-center transition-all flex items-center justify-center gap-1.5 ${previewTarget === 'linked'
                    ? 'bg-white text-[#095c7b] shadow-xs border border-teal-200'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  <Link2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                  <span className="truncate">Linked Invoice ({linkedLines.length}{includeAdminFee ? '+Fee' : ''})</span>
                </button>
              </div>
            )}

            {/* Realistic NetSuite Tax Invoice Document */}
            <div className="bg-white border border-slate-300 rounded-lg p-5 shadow-sm text-xs space-y-4 font-sans text-slate-800">
              {/* Header Logo & Tax Invoice title */}
              <div className="flex items-start justify-between border-b-2 border-[#095c7b] pb-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src={MAILPLUS_OG_LOGO_DATA_URI}
                    alt="MailPlus"
                    className="h-9 w-9 rounded-md object-cover shadow-xs shrink-0"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900 leading-tight">MailPlus Australia</div>
                    {isSecureCashParent && (
                      <div className="mt-0.5">
                        <Badge variant="outline" className={previewTarget === 'parent' ? "bg-emerald-50 text-emerald-800 border-emerald-300 text-[9px] py-0" : "bg-teal-50 text-teal-800 border-teal-300 text-[9px] py-0"}>
                          {previewTarget === 'parent' ? 'Secure Cash • Parent Bill' : 'Linked Account Bill'}
                        </Badge>
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <h2 className="text-xl font-light text-slate-800 tracking-tight">Tax Invoice</h2>
                  {isInvoiceLocked ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                      Submitted{submittedInvoiceId && submittedInvoiceId !== 'Submitted' ? ` • #${submittedInvoiceId}` : ''}
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-600 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      Draft Preview
                    </span>
                  )}
                </div>
              </div>

              {/* Bill To & Invoice Info Block */}
              {(() => {
                const activeBillingAddress = (isSecureCashParent && previewTarget === 'linked')
                  ? resolvedLinkedBillingAddress
                  : resolvedBillingAddress;

                return (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* Bill To with Realistic Formatted Address */}
                    <div className="space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Bill To
                      </div>
                      <div className="font-bold text-slate-900 text-xs leading-tight">
                        {activeBillingAddress.companyName}
                      </div>
                      {activeBillingAddress.poBox && (
                        <div className="text-[11px] text-slate-700 font-medium leading-tight">
                          {activeBillingAddress.poBox}
                        </div>
                      )}
                      {activeBillingAddress.street1 && (
                        <div className="text-[11px] text-slate-600 leading-tight">
                          {activeBillingAddress.street1}
                        </div>
                      )}
                      {activeBillingAddress.street2 && (
                        <div className="text-[11px] text-slate-600 leading-tight">
                          {activeBillingAddress.street2}
                        </div>
                      )}
                      {activeBillingAddress.cityStatePostcode && (
                        <div className="text-[11px] text-slate-600 leading-tight">
                          {activeBillingAddress.cityStatePostcode}
                        </div>
                      )}
                      {customerPo && (
                        <div className="text-[10px] text-[#095c7b] font-semibold mt-1">
                          PO#: {customerPo}
                        </div>
                      )}
                    </div>

                    {/* Invoice Details Block */}
                    <div className="text-right space-y-0.5">
                      <div className="text-xs font-bold text-slate-900">
                        Invoice #:{" "}
                        {isInvoiceLocked && submittedInvoiceId ? (
                          <span className="font-mono text-emerald-700">#{submittedInvoiceId}</span>
                        ) : (
                          <span className="font-mono text-slate-500">[Pending Submit]</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Date: <strong className="text-slate-800">{invoiceDateStr}</strong>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Due Date: <strong className="text-slate-800">{invoiceDueDateStr}</strong>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Type: <strong className="text-slate-800">{invoiceType}</strong>
                      </div>
                      {activeBillingAddress.abn ? (
                        <div className="text-[11px] text-slate-600">
                          ABN: <strong className="text-slate-800">{activeBillingAddress.abn}</strong>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })()}

              {/* Terms Strip */}
              <div className="grid grid-cols-4 bg-[#e9ecef]/80 border border-slate-200 rounded px-2.5 py-1.5 text-center text-[10px]">
                <div>
                  <span className="text-slate-500 font-semibold block">Terms</span>
                  <span className="font-bold text-slate-800">{selectedTerms}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block">Period</span>
                  <span className="font-bold text-slate-800 truncate block">
                    {startDateStr && endDateStr ? `${startDateStr.slice(0, 5)} - ${endDateStr.slice(0, 5)}` : 'Month'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block">PO #</span>
                  <span className="font-bold text-slate-800 truncate block">{customerPo || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block">State</span>
                  <span className="font-bold text-slate-800">{customerState}</span>
                </div>
              </div>

              {/* Live Items Table */}
              {(() => {
                const activeLines = isSecureCashParent
                  ? (previewTarget === 'parent' ? parentLines : linkedLines)
                  : lines;

                const showAdminFee = isSecureCashParent
                  ? (previewTarget === 'linked' && includeAdminFee)
                  : includeAdminFee;

                const showFuelSurcharge = isSecureCashParent
                  ? (previewTarget === 'linked' && includeFuelSurcharge && linkedFuelSurcharge > 0)
                  : (includeFuelSurcharge && fuelSurchargeAmount > 0);

                const activeSubtotal = isSecureCashParent
                  ? (previewTarget === 'parent' ? parentGrandTotal : linkedGrandTotal)
                  : invoiceGrandTotal;

                const activeGst = isSecureCashParent
                  ? (previewTarget === 'parent' ? parentGstTotal : linkedGstTotal)
                  : invoiceGstTotal;

                const activeTotalIncGst = isSecureCashParent
                  ? (previewTarget === 'parent' ? parentGrandTotalIncGst : linkedGrandTotalIncGst)
                  : invoiceGrandTotalIncGst;

                return (
                  <>
                    <div className="border border-slate-200 rounded overflow-hidden">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#4a4f54] text-white text-[10px] uppercase">
                          <tr>
                            <th className="py-1.5 px-2 font-semibold">Description</th>
                            <th className="py-1.5 px-1.5 text-center font-semibold w-10">Qty</th>
                            <th className="py-1.5 px-2 text-right font-semibold w-20 whitespace-nowrap">Rate</th>
                            <th className="py-1.5 px-2 text-right font-semibold w-20 whitespace-nowrap">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {activeLines.map((l) => {
                            const isGstApplied = isLineGstApplied(l);
                            return (
                              <tr key={l.id} className="hover:bg-slate-50/80">
                                <td className="py-1.5 px-2">
                                  <div className="flex items-center gap-1.5">
                                    <div className="font-bold text-slate-900 leading-tight">{l.itemName}</div>
                                    <span className={`text-[8.5px] px-1 py-0.2 rounded font-bold border ${isGstApplied
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                      }`}>
                                      {isGstApplied ? '10% GST' : 'GST Free'}
                                    </span>
                                  </div>
                                  {l.itemDetails?.trim() && (
                                    <div className="text-[10px] text-slate-500 leading-tight">{l.itemDetails.trim()}</div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 text-center font-semibold text-slate-800 align-top tabular-nums">
                                  {l.qty || 0}
                                </td>
                                <td className="py-1.5 px-2 text-right text-slate-600 align-top tabular-nums whitespace-nowrap">
                                  <div>${Number(l.rate || 0).toFixed(2)}</div>
                                  <div className="text-[9px] text-slate-400">
                                    {isGstApplied ? `$${(Number(l.rate || 0) * 1.10).toFixed(2)} inc` : 'ex GST'}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 text-right font-bold text-slate-900 align-top tabular-nums whitespace-nowrap">
                                  <div>${Number(l.amount || 0).toFixed(2)}</div>
                                  <div className="text-[9px] text-slate-400 font-normal">
                                    {isGstApplied ? `$${(Number(l.amount || 0) * 1.10).toFixed(2)} inc` : 'ex GST'}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}

                          {showAdminFee && (
                            <tr className="bg-slate-50/50">
                              <td className="py-1.5 px-2">
                                <div className="flex items-center gap-1.5">
                                  <div className="font-bold text-slate-900 leading-tight">Account Administration Fee</div>
                                  <span className="text-[8.5px] px-1 py-0.2 rounded font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                                    10% GST
                                  </span>
                                </div>
                              </td>
                              <td className="py-1.5 px-1.5 text-center font-semibold text-slate-800 align-top tabular-nums">
                                {adminFeeQty}
                              </td>
                              <td className="py-1.5 px-2 text-right text-slate-600 align-top tabular-nums whitespace-nowrap">
                                <div>${adminFeeRate.toFixed(2)}</div>
                                <div className="text-[9px] text-slate-400">${(adminFeeRate * 1.10).toFixed(2)} inc</div>
                              </td>
                              <td className="py-1.5 px-2 text-right font-bold text-slate-900 align-top tabular-nums whitespace-nowrap">
                                <div>${adminFeeTotal.toFixed(2)}</div>
                                <div className="text-[9px] text-slate-400 font-normal">${(adminFeeTotal * 1.10).toFixed(2)} inc</div>
                              </td>
                            </tr>
                          )}

                          {activeLines.length === 0 && !showAdminFee && (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-slate-400 italic text-[11px]">
                                No items on {isSecureCashParent ? (previewTarget === 'parent' ? 'parent' : 'linked') : ''} invoice
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Surcharge, Subtotal, GST & Total */}
                    <div className="flex justify-end pt-1">
                      <div className="w-60 space-y-1 text-xs">
                        {showFuelSurcharge && (
                          <div className="flex justify-between text-slate-600">
                            <span>Surcharge:</span>
                            <span className="font-semibold text-slate-800 tabular-nums">
                              ${(isSecureCashParent ? linkedFuelSurcharge : fuelSurchargeAmount).toFixed(2)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal (Ex GST):</span>
                          <span className="font-semibold text-slate-800">${activeSubtotal.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>GST:</span>
                          <span className="font-semibold text-slate-800">${activeGst.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold text-slate-900 text-sm">
                          <span>Total (Inc GST):</span>
                          <span className="text-[#095c7b] font-black">${activeTotalIncGst.toFixed(2)} AUD</span>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Franchisee & Direct Deposit Information */}
              <div className="border-t border-slate-200 pt-6 text-[11px] text-slate-800 leading-relaxed space-y-4">
                <div>
                  <div className="font-bold text-slate-900 underline mb-1">{displayFranchiseeWithPrefix}</div>
                  <div>GPO Box 586</div>
                  <div>Sydney NSW 2001</div>
                  <div>Ph: 1300 65 65 95</div>
                  <div>Fax: 1300 65 65 94</div>
                  <div>Email:</div>
                  <div>
                    <a href="mailto:remittance@mailplus.com.au" className="text-slate-800 hover:underline">
                      remittance@mailplus.com.au
                    </a>
                  </div>
                </div>

                <div>
                  <div className="font-bold text-slate-900 underline mb-1">Direct Deposit Information</div>
                  <div>Commonwealth Bank of Australia</div>
                  <div>Mail Plus Pty Ltd</div>
                  <div>067-965</div>
                  {resolvedMaapBankAcctNo ? (
                    <div>{resolvedMaapBankAcctNo}</div>
                  ) : null}
                  <div className="pt-1">
                    <div>Pay with credit card online at</div>
                    <a
                      href="https://www.bpoint.com.au/pay/mailplus"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-800 underline hover:text-[#095c7b] break-all"
                    >
                      https://www.bpoint.com.au/pay/mailplus
                    </a>
                  </div>
                </div>
              </div>

              <div className="text-right text-[10px] text-slate-400 pt-2 border-t border-slate-100">
                1 of 1
              </div>
            </div>

            {/* Secure Cash Multi-Account Summary Strip */}
            {isSecureCashParent && (
              <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-teal-200 rounded-lg p-3 space-y-1.5 text-xs shadow-xs">
                <div className="font-bold text-slate-800 flex items-center justify-between border-b border-teal-200/60 pb-1">
                  <span className="flex items-center gap-1.5 text-teal-900">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Secure Cash Invoice Summary
                  </span>
                  <span className="text-[10px] text-slate-500 font-normal">2 NetSuite Accounts</span>
                </div>
                <div className="flex justify-between text-slate-700 text-[11px]">
                  <span className="truncate mr-2">1. Parent ({company.companyName}):</span>
                  <strong className="text-slate-900 shrink-0">
                    ${parentGrandTotalIncGst.toFixed(2)} AUD ({parentLines.length} items)
                  </strong>
                </div>
                <div className="flex justify-between text-slate-700 text-[11px]">
                  <span className="truncate mr-2">2. Linked ({linkedCompany?.companyName || company.linkedSpecialAccountName || 'End Customer'}):</span>
                  <strong className="text-slate-900 shrink-0">
                    ${linkedGrandTotalIncGst.toFixed(2)} AUD ({linkedLines.length} items{includeAdminFee ? ' + Admin' : ''})
                  </strong>
                </div>
                <div className="flex justify-between text-teal-950 font-black border-t border-teal-200/80 pt-1 text-xs">
                  <span>Combined Total (Inc GST):</span>
                  <span className="text-[#095c7b]">${combinedGrandTotalIncGst.toFixed(2)} AUD</span>
                </div>
              </div>
            )}

            {/* Submit Button inside sticky card */}
            <div className="space-y-2 pt-1">
              {isInvoiceLocked ? (
                <div className="space-y-2">
                  <div className="w-full h-10 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-xs flex items-center justify-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-700" />
                    {isRawPeriodOrInvoiceLocked
                      ? `Invoice Locked (#${submittedInvoiceId})`
                      : `Invoice Submitted (#${submittedInvoiceId})`}
                  </div>
                  {!isPeriodCompletedLocked && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleStartEditExistingInvoice}
                      className="w-full h-9 border-[#095c7b]/40 bg-white text-[#095c7b] hover:bg-[#095c7b]/10 font-bold text-xs gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Invoice in NetSuite
                    </Button>
                  )}
                  {nextUninvoicedCustomer && onNavigateCustomer ? (
                    <Button
                      type="button"
                      onClick={() => onNavigateCustomer(nextUninvoicedCustomer.id)}
                      className="w-full h-9 bg-[#095c7b] hover:bg-[#07475f] text-white font-bold text-xs gap-1.5"
                    >
                      <SkipForward className="w-3.5 h-3.5 text-[#eaf143]" />
                      Continue to Next Uninvoiced Customer
                    </Button>
                  ) : onCompleteMonthlyInvoicing ? (
                    <Button
                      type="button"
                      onClick={onCompleteMonthlyInvoicing}
                      className="w-full h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs gap-1.5"
                    >
                      <MailCheck className="w-3.5 h-3.5" />
                      Complete Monthly Invoicing &amp; Notify Accounts
                    </Button>
                  ) : null}
                </div>
              ) : isEditingExistingInvoice && hasExistingInvoice ? (
                <div className="space-y-2">
                  <Button
                    type="button"
                    onClick={handleSubmitInvoice}
                    disabled={isSubmitDisabled}
                    className="w-full h-10 bg-[#095c7b] hover:bg-[#07475f] text-white font-bold gap-2 shadow-sm text-xs"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Updating Invoice in NetSuite...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        Update Invoice (#{submittedInvoiceId} • ${invoiceGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCancelEditExistingInvoice}
                    disabled={submitting}
                    className="w-full h-8 text-xs font-semibold text-slate-600"
                  >
                    Cancel Edit
                  </Button>
                </div>
              ) : isPeriodCompletedLocked ? (
                <div className="w-full h-10 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs flex items-center justify-center gap-2">
                  <Lock className="w-4 h-4 text-slate-600" />
                  {isHistoricalLocked
                    ? 'Historical Period Locked (Oct 2026 & Earlier)'
                    : 'Monthly Invoicing Completed & Locked'}
                </div>
              ) : (
                <Button
                  type="button"
                  onClick={handleSubmitInvoice}
                  disabled={isSubmitDisabled}
                  className="w-full h-10 bg-[#095c7b] hover:bg-[#07475f] text-white font-bold gap-2 shadow-sm text-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Submitting to NetSuite...
                    </>
                  ) : isSecureCashParent ? (
                    parentLines.length > 0 && linkedLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Submit 2 Invoices (${combinedGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : parentLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Submit Parent Invoice (${parentGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : linkedLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Submit Linked Invoice (${linkedGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Submit Invoices ($0.00 AUD)
                      </>
                    )
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Submit Invoice (${invoiceGrandTotalIncGst.toFixed(2)} AUD)
                    </>
                  )}
                </Button>
              )}

              {isSecureCashParent ? (
                parentLines.length === 0 && linkedLines.length === 0 ? (
                  <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 text-left leading-snug">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Please add at least one line item (Counter Banking for parent or service/extra for linked) to enable invoice creation.
                    </span>
                  </div>
                ) : null
              ) : lines.length === 0 ? (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 text-left leading-snug">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Invoices cannot be created with only an administration fee. Please add at least one service or extra line item to enable submission.
                  </span>
                </div>
              ) : null}

              {(isZeroBillableLinesTotal || hasZeroSecureCashSplit) && (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 text-left leading-snug">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Line items total is $0.00. Increase a line item amount above $0.00 to enable invoice submission.
                  </span>
                </div>
              )}

              {hasMissingCogsMemo && (
                <div className="flex items-start gap-1.5 text-[11px] text-red-800 bg-red-50 border border-red-200 rounded p-2 text-left leading-snug">
                  <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                  <span>
                    {cogsMemoValidation.error}
                  </span>
                </div>
              )}

              <div className="text-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClose}
                  disabled={submitting}
                  className="text-xs text-slate-500 hover:text-slate-800 h-7"
                >
                  {isStandalonePage ? 'Cancel & Return to Company' : 'Cancel'}
                </Button>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Delete Template Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-700">
              <Trash2 className="w-5 h-5 text-red-600" />
              Delete Customer Invoice Template?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to permanently delete the saved invoice template for{' '}
              <strong className="text-slate-900">{company.companyName || 'this customer'}</strong>?
              <br /><br />
              Future invoices will revert to the standard company services catalog. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingTemplate}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteTemplate}
              disabled={deletingTemplate}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              {deletingTemplate ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  Deleting...
                </>
              ) : (
                'Delete Template'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Service Rate Difference Confirmation Dialog */}
      <AlertDialog open={isRateDiffDialogOpen} onOpenChange={setIsRateDiffDialogOpen}>
        <AlertDialogContent className="max-w-lg bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-800">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              Service Rate Differs from Company Record
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-xs text-slate-600 leading-relaxed space-y-3 pt-1">
                <p>
                  The rate entered on this invoice differs from the rate stored on{' '}
                  <strong className="text-slate-900">{company.companyName || 'this company'}</strong>&apos;s record:
                </p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                  {differingServiceLines.map(({ line, diff }) => {
                    const currentDecision = rateDecisionByLineId[line.id];
                    return (
                      <div
                        key={line.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs bg-white border border-slate-200/80 rounded-md px-2.5 py-2"
                      >
                        <div className="font-semibold text-slate-800 truncate">
                          {line.displayName || line.itemName}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                          <span className="text-slate-500">
                            Company: <strong className="text-slate-700">${(diff.companyRate ?? 0).toFixed(2)}</strong>
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-bold">
                            Invoice: ${Number(line.rate || 0).toFixed(2)}
                          </span>
                          {currentDecision && (
                            <Badge
                              variant="outline"
                              className={
                                currentDecision === 'moving_forward'
                                  ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 text-[9px]'
                                  : 'bg-amber-50 text-amber-800 border-amber-300 text-[9px]'
                              }
                            >
                              {currentDecision === 'moving_forward' ? 'Moving Forward' : '1-Off Only'}
                            </Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-slate-700 font-medium">
                  Does this rate need to be updated moving forward on the company &amp; lead records, or is it a 1-off rate only for the current invoice?
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 sm:justify-end">
            <AlertDialogCancel disabled={submitting} className="mt-0">
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => handleConfirmRateDecision('one_off')}
              className="border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold text-xs"
            >
              1-Off Rate (Current Invoice Only)
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => handleConfirmRateDecision('moving_forward')}
              className="bg-[#095c7b] hover:bg-[#084e68] text-white font-semibold text-xs"
            >
              Update Moving Forward
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* $0.00 Billable Line Items Validation Modal */}
      <AlertDialog open={isZeroLineTotalDialogOpen} onOpenChange={setIsZeroLineTotalDialogOpen}>
        <AlertDialogContent className="max-w-md bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <span className="p-1.5 rounded-lg bg-red-100 text-red-600 shrink-0">
                <AlertCircle className="w-4 h-4" />
              </span>
              {isEditingExistingInvoice ? 'Cannot Update to $0.00 Invoice' : 'Cannot Create $0.00 Invoice'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-xs text-slate-600 leading-relaxed space-y-3 pt-1">
                <p>
                  The total amount of all service and extra line items (excluding fuel surcharge and administration fee) is{' '}
                  <strong className="text-red-700">$0.00</strong>. Line items totalling $0.00 cannot be submitted and the invoice cannot be {isEditingExistingInvoice ? 'updated' : 'created'}.
                </p>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-700 font-medium">Service &amp; Extra Line Items</span>
                    <span className="font-mono font-bold text-red-700">
                      ${billableLineItemsSummary.billableLinesTotal.toFixed(2)}
                    </span>
                  </div>
                  {includeAdminFee && (
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Account Admin Fee (excluded)</span>
                      <span className="font-mono">${adminFeeTotal.toFixed(2)}</span>
                    </div>
                  )}
                  {includeFuelSurcharge && (
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Fuel Surcharge (excluded)</span>
                      <span className="font-mono">${fuelSurchargeAmount.toFixed(2)}</span>
                    </div>
                  )}
                </div>

                {isSecureCashParent && billableLineItemsSummary.billableLinesTotal > 0 && (
                  <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2 font-medium">
                    For Secure Cash split invoicing, both the Parent account (Counter Banking) and Linked account line items must total more than $0.00 when present.
                  </p>
                )}

                <p className="text-slate-700 font-medium">
                  Update a line item&apos;s quantity, scheduled days, or unit rate, or add an extra line item with an amount greater than $0.00 to continue.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              onClick={() => {
                setIsZeroLineTotalDialogOpen(false);
                lineItemsCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold text-xs"
            >
              Review Line Items
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (isStandalonePage) {
    return (
      <div id="create-invoice-dialog-container" className="min-h-screen bg-[#d0dfcd] flex flex-col">
        {/* Sticky Top Command Bar */}
        <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-8 py-3 shadow-xs">
          <div className="max-w-[1700px] mx-auto flex flex-wrap items-center justify-between gap-3">
            {/* Left: Back button + Title + Badges */}
            <div className="flex items-center gap-3 sm:gap-4">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={onBackToInvoicingHub || handleClose}
                className="gap-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium h-9 text-xs"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="font-semibold text-slate-800">
                  {onBackToInvoicingHub ? 'Customer Invoicing' : company.companyName || 'Back'}
                </span>
              </Button>
              <div className="h-5 w-px bg-slate-200 hidden sm:block" />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                    {company.companyName || 'Create Customer Invoice'}
                  </h1>
                  <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[11px] hidden md:inline-flex">
                    {currentBillingMonth}
                  </Badge>
                  {isInvoiceLocked && (
                    <Badge className="bg-emerald-600 text-white text-[11px] gap-1">
                      <Lock className="w-3 h-3" />
                      Submitted (#{submittedInvoiceId})
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                  <span>Customer ID: <strong className="text-slate-700 font-mono">{company.entityId || company.id || customerId}</strong></span>
                  <span>&bull;</span>
                  <span>Territory: <strong className="text-slate-700">{franchiseeName || 'Standard'}</strong></span>
                  <span>&bull;</span>
                  <span>State: <strong className="text-slate-700">{customerState}</strong></span>
                </div>
              </div>
            </div>

            {/* Center: Sequential Customer-to-Customer Switcher */}
            {renderQueueSwitcher()}

            {/* Right: Quick Action Controls */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {submitting && (
                <Badge className="h-9 px-3 bg-amber-50 text-amber-900 border border-amber-300 font-semibold text-xs gap-1.5 animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
                  <span className="hidden md:inline">Submitting to NetSuite — navigation locked</span>
                  <span className="md:hidden">Submitting...</span>
                </Badge>
              )}
              {loadingServices && (
                <div className="flex items-center gap-1.5 text-xs text-slate-400 mr-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span className="hidden lg:inline">Loading services...</span>
                </div>
              )}
              {!isInvoiceLocked && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetToDefaults}
                  disabled={submitting}
                  className="text-xs font-medium text-slate-600 border-slate-200 hover:bg-slate-100 gap-1.5 h-9"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reset Defaults</span>
                  <span className="sm:hidden">Reset</span>
                </Button>
              )}
              {isInvoiceLocked ? (
                <div className="flex items-center gap-2">
                  <Badge className="h-9 px-3 bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-emerald-700" />
                    {isRawPeriodOrInvoiceLocked
                      ? `Locked (#${submittedInvoiceId})`
                      : `Submitted (#${submittedInvoiceId})`}
                  </Badge>
                  {!isPeriodCompletedLocked && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleStartEditExistingInvoice}
                      className="border-[#095c7b]/40 bg-white text-[#095c7b] hover:bg-[#095c7b]/10 font-bold text-xs h-9 px-3 gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Invoice
                    </Button>
                  )}
                  {onCompleteMonthlyInvoicing && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={onCompleteMonthlyInvoicing}
                      className="bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] font-bold text-xs h-9 px-3.5 gap-1.5 shadow-xs"
                    >
                      <MailCheck className="w-4 h-4" />
                      Complete Month
                    </Button>
                  )}
                </div>
              ) : isEditingExistingInvoice && hasExistingInvoice ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={submitting}
                    onClick={handleCancelEditExistingInvoice}
                    className="h-9 text-xs font-semibold"
                  >
                    Cancel Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSubmitInvoice}
                    disabled={submitting}
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-bold shadow-sm px-4 gap-2 h-9"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Updating...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4 text-[#eaf143]" />
                        Update Invoice (${invoiceGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    )}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSubmitInvoice}
                  disabled={isSubmitDisabled}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-bold shadow-sm px-4 gap-2 h-9"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Submitting...
                    </>
                  ) : isSecureCashParent ? (
                    parentLines.length > 0 && linkedLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4 text-[#eaf143]" />
                        Submit 2 Invoices (${combinedGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : parentLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4 text-[#eaf143]" />
                        Submit Parent Invoice (${parentGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : linkedLines.length > 0 ? (
                      <>
                        <Sparkles className="w-4 h-4 text-[#eaf143]" />
                        Submit Linked Invoice (${linkedGrandTotalIncGst.toFixed(2)} AUD)
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-[#eaf143]" />
                        Submit Invoices ($0.00 AUD)
                      </>
                    )
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-[#eaf143]" />
                      Submit Invoice (${invoiceGrandTotalIncGst.toFixed(2)} AUD)
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Workbench Content */}
        <div className="max-w-[1700px] w-full mx-auto px-4 sm:px-8 py-6 flex-1">
          {workbenchMainContent}
        </div>
      </div>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (submitting && !nextOpen) return;
        onOpenChange?.(nextOpen);
      }}
    >
      <DialogContent
        id="create-invoice-dialog-container"
        className="max-w-7xl w-[96vw] max-h-[94vh] overflow-y-auto p-4 sm:p-6 bg-[#d0dfcd]"
        onInteractOutside={(e) => {
          if (submitting) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (submitting) e.preventDefault();
        }}
      >
        {/* Header */}
        <DialogHeader className="border-b border-slate-200 pb-3.5 bg-white -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 px-4 py-4 sm:px-6 rounded-t-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[#095c7b]/10 rounded-xl text-[#095c7b]">
                <DollarSign className="w-6 h-6" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2">
                  Create Customer Invoice
                  <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[11px]">
                    Option 1: Live Invoice Split-View
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  Edit line items and frequencies on the left while live-previewing the official NetSuite Tax Invoice on the right.
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {loadingServices && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading services...</span>
                </div>
              )}
              <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 font-semibold px-2.5 py-1">
                State: {customerState}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {workbenchMainContent}
      </DialogContent>
    </Dialog>
  );
}

export function CreateInvoiceDialog(props: CreateInvoiceWorkbenchProps) {
  return <CreateInvoiceWorkbench {...props} isStandalonePage={false} />;
}
