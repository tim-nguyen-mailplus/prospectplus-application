"use client";
import { authFetch } from '@/lib/auth-fetch';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { useAuth } from '@/hooks/use-auth';
import { collection, getDocs, updateDoc, doc, getDoc, query, where } from 'firebase/firestore';
import { firestore, storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { LossReasonPicker } from '@/components/loss-reason-picker';
import { getMergedCancellationHierarchy, CANCELLATION_TYPE_OPTIONS } from '@/lib/cancellation-reasons-mapper';
import { deactivateLocalMileAccessForLead } from '@/services/localmile-deactivation';
import { deactivateMailPlusCustomerForLead } from '@/services/mailplus-customer-deactivation';
import { Lead, CSRequest, ServiceSelection, RETENTION_STRATEGIES, RetentionStrategy } from '@/lib/types';
import { formatMultiCustomerLabel } from '@/lib/accounts-enquiry-helper';
import { batchResolveFranchisees } from '@/lib/customer-franchisee-resolver';
import { filterValidCSRequests } from '@/lib/customer-success/filter-valid-cs-requests';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { CompanyUnpaidInvoiceSummary } from '@/app/api/cs-requests/unpaid-invoices/route';
import type { InvoiceMrrSummary } from '@/lib/cancellation-invoice-calc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useExistingServices } from '@/hooks/use-existing-services';
import { Textarea } from '@/components/ui/textarea';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { logActivity } from '@/services/firebase';
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony';
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';
import { ServiceSelectionDialog } from '@/components/service-selection-dialog';
import { ManageCancellationDialog } from '@/components/customer-success/manage-cancellation-dialog';
import { CLEAR_CANCELLATION_FIELDS } from '@/lib/scheduled-cancellation-helper';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { uploadAndAcceptManualScfAction } from '@/app/scf/[scfId]/actions';
import {
  ListTodo,
  Wrench,
  UserMinus,
  CheckCircle2,
  AlertCircle,
  Clock,
  Copy,
  Phone,
  ExternalLink,
  Sparkles,
  Search,
  RefreshCw,
  Trash2,
  DollarSign,
  Calendar,
  Filter,
  Plus,
  Paperclip,
  TrendingUp,
  Mail,
  Network,
  ArrowUpRight,
  ArrowDownRight,
  Equal,
  Info,
  Zap,
  UploadCloud,
  FileCheck,
  Check,
  Award,
  Ban,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Download,
  RotateCcw,
  Building2,
  ShieldAlert,
  Smile,
  FileText,
  User,
  Receipt,
  X
} from 'lucide-react';

const REASONS = ['Price too high', 'Competitor offer', 'Service Quality issues', 'No longer needed', 'Business closed', 'Other'];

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
      className={`px-4 py-3.5 font-bold text-[#095c7b] text-[11px] uppercase tracking-wider cursor-pointer select-none transition-colors hover:bg-slate-100/90 group whitespace-nowrap ${className}`}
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

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type DayOfWeek = typeof DAYS_OF_WEEK[number];

export const parseFrequencyDays = (freq: any): DayOfWeek[] => {
  if (Array.isArray(freq)) {
    return freq.filter((d): d is DayOfWeek => DAYS_OF_WEEK.includes(d as any));
  }
  if (typeof freq === 'string') {
    if (freq === 'Adhoc') return [];
    if (freq.includes('5') || freq.toLowerCase() === 'daily') return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    if (freq.includes('3')) return ['Mon', 'Wed', 'Fri'];
    if (freq.includes('2')) return ['Tue', 'Thu'];
    if (freq.includes('1')) return ['Mon'];
    if (freq.includes('4')) return ['Mon', 'Tue', 'Wed', 'Thu'];
    if (freq.includes(',')) {
      const parts = freq.split(',').map(s => s.trim());
      return parts.filter((d): d is DayOfWeek => DAYS_OF_WEEK.includes(d as any));
    }
    if (DAYS_OF_WEEK.includes(freq as any)) return [freq as DayOfWeek];
  }
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
};

export const calculateServiceMonthlyCost = (rate: number, frequency: any): number => {
  if (!rate || isNaN(rate)) return 0;
  if (frequency === 'Adhoc') return Math.round(rate * 1 * 100) / 100;
  const days = parseFrequencyDays(frequency);
  if (days.length === 0) return Math.round(rate * 1 * 100) / 100;
  return Math.round(rate * days.length * 4.33 * 100) / 100;
};

export const calculateTotalMRR = (services: ServiceSelection[]): number => {
  if (!services || !Array.isArray(services)) return 0;
  const total = services.reduce((sum, srv) => {
    const rate = typeof srv.rate === 'number' ? srv.rate : parseFloat(String(srv.rate || 0)) || 0;
    return sum + calculateServiceMonthlyCost(rate, srv.frequency);
  }, 0);
  return Math.round(total * 100) / 100;
};

export const normalizeInitialServices = (services: ServiceSelection[]): ServiceSelection[] => {
  if (!services || !Array.isArray(services)) return [];
  return services.map(s => {
    const rateNum = typeof s.rate === 'number' ? s.rate : parseFloat(String(s.rate || 0)) || 0;
    if (s.frequency === 'Adhoc') {
      return { ...s, frequency: 'Adhoc', rate: rateNum };
    }
    const days = parseFrequencyDays(s.frequency);
    return {
      ...s,
      frequency: days.length > 0 ? days : 'Adhoc',
      rate: rateNum
    };
  });
};

export default function CSRequestsDashboard() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('account_management_customer_success', 'Customer Success Requests');
  const [requests, setRequests] = useState<CSRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [unpaidInvoicesMap, setUnpaidInvoicesMap] = useState<Record<string, CompanyUnpaidInvoiceSummary>>({});
  const [loadingUnpaidInvoices, setLoadingUnpaidInvoices] = useState(false);
  const [invoiceMrrMap, setInvoiceMrrMap] = useState<Record<string, InvoiceMrrSummary>>({});
  const [loadingInvoiceMrr, setLoadingInvoiceMrr] = useState(false);

  const getRequestCompanyKey = (req: CSRequest): string =>
    String(req.leadId || req.prospectPlusId || req.netsuiteId || req.companyName || req.id);

  const getRequestMRRWithSource = (
    req: CSRequest
  ): { amount: number; source: 'invoice_net' | 'service_estimate'; summary?: InvoiceMrrSummary } => {
    const summary = invoiceMrrMap[getRequestCompanyKey(req)];
    if (summary && summary.source === 'invoice_net') {
      return { amount: summary.avgMonthlyInvoice, source: 'invoice_net', summary };
    }
    const activeServicesList = req.updatedServices?.length
      ? req.updatedServices
      : (req.requestedServices?.length ? req.requestedServices : req.originalServices || []);
    const serviceEst = calculateTotalMRR(activeServicesList);
    if (serviceEst > 0) {
      return { amount: serviceEst, source: 'service_estimate' };
    }
    if (typeof req.originalMRR === 'number' && req.originalMRR > 0) {
      return { amount: req.originalMRR, source: 'service_estimate' };
    }
    return { amount: 0, source: 'service_estimate' };
  };

  // Filtering
  const [activeTab, setActiveTab] = useState<'all' | 'change_of_service' | 'cancellation'>('all');
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters: hasStagedActiveFilters,
  } = useStagedFilters({
    statusFilter: 'Pending',
    typeFilter: 'all',
    commissionOnly: false,
    searchQuery: '',
  });

  // Selected Request & Processing Modal
  const [selectedRequest, setSelectedRequest] = useState<CSRequest | null>(null);
  const [processModalOpen, setProcessModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Helper to sync legacy cancellations collection
  const syncMirroredCancellation = async (req: CSRequest, updates: any) => {
    try {
      if (req.id) {
        await updateDoc(doc(firestore, 'cancellations', req.id), updates).catch(() => { });
      }
      if (req.leadId) {
        const cancelSnap = await getDocs(query(collection(firestore, 'cancellations'), where('leadId', '==', req.leadId)));
        await Promise.all(cancelSnap.docs.map(d => updateDoc(d.ref, updates).catch(() => { })));
      }
    } catch (e) {
      console.warn('[CS Requests] Mirror sync warning:', e);
    }
  };

  // Processing States for Service Change
  const [editServices, setEditServices] = useState<ServiceSelection[]>([]);
  const [serviceChangeNotes, setServiceChangeNotes] = useState('');
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState<string>('');
  const [customServiceName, setCustomServiceName] = useState<string>('');
  const [isAddingCustomService, setIsAddingCustomService] = useState<boolean>(false);

  // Custom Day Toggle for Service Frequency
  const handleToggleServiceDay = (index: number, day: DayOfWeek) => {
    const updated = [...editServices];
    const target = { ...updated[index] };
    const currentDays = parseFrequencyDays(target.frequency);
    let nextDays: DayOfWeek[];
    if (target.frequency === 'Adhoc') {
      nextDays = [day];
    } else if (currentDays.includes(day)) {
      nextDays = currentDays.filter(d => d !== day);
    } else {
      nextDays = DAYS_OF_WEEK.filter(d => currentDays.includes(d) || d === day);
    }
    target.frequency = nextDays.length === 0 ? 'Adhoc' : nextDays;
    updated[index] = target;
    setEditServices(updated);
  };

  const handleSetAllDays = (index: number) => {
    const updated = [...editServices];
    updated[index] = { ...updated[index], frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] };
    setEditServices(updated);
  };

  const handleSetAdhoc = (index: number) => {
    const updated = [...editServices];
    updated[index] = { ...updated[index], frequency: 'Adhoc' };
    setEditServices(updated);
  };

  const { services: existingServices } = useExistingServices();

  const handleAddService = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const matched = existingServices.find(
      (s) => s.name.toLowerCase() === trimmed.toLowerCase()
    );
    const parsedFreq = matched?.defaultFrequency ? parseFrequencyDays(matched.defaultFrequency) : [];
    const frequency: any =
      matched?.defaultFrequency?.toLowerCase() === 'adhoc'
        ? 'Adhoc'
        : parsedFreq.length > 0
          ? parsedFreq
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    setEditServices(prev => [
      ...prev,
      {
        name: trimmed,
        frequency,
        rate: matched?.defaultRate ?? 14.50,
      }
    ]);
    setSelectedServiceToAdd('');
    setCustomServiceName('');
    setIsAddingCustomService(false);
  };

  const availableServiceAddOptions = useMemo(() => {
    const filtered = existingServices.filter(
      (cs) => !editServices.some((es) => es.name.toLowerCase() === cs.name.toLowerCase())
    );
    return [
      ...filtered.map((s) => ({
        value: s.name,
        label: s.name,
        sublabel: s.description,
      })),
      {
        value: '__custom__',
        label: '+ Custom Service Name...',
        sublabel: 'Enter a custom name',
      },
    ];
  }, [existingServices, editServices]);

  // Live MRR Computations
  const baselineMRR = useMemo(() => {
    if (!selectedRequest) return 0;
    const invoiceSummary = invoiceMrrMap[getRequestCompanyKey(selectedRequest)];
    if (invoiceSummary && invoiceSummary.source === 'invoice_net') {
      return invoiceSummary.avgMonthlyInvoice;
    }
    if (typeof selectedRequest.originalMRR === 'number' && selectedRequest.originalMRR > 0) {
      return selectedRequest.originalMRR;
    }
    const orig = selectedRequest.originalServices && selectedRequest.originalServices.length > 0
      ? selectedRequest.originalServices
      : selectedRequest.requestedServices || [];
    return calculateTotalMRR(orig);
  }, [selectedRequest, invoiceMrrMap]);

  const newMRR = useMemo(() => {
    return calculateTotalMRR(editServices);
  }, [editServices]);

  const mrrDelta = useMemo(() => {
    return Math.round((newMRR - baselineMRR) * 100) / 100;
  }, [newMRR, baselineMRR]);

  const changeAnalysis = useMemo(() => {
    if (!selectedRequest) return { rateChanged: false, freqChanged: false, added: false, deleted: false };
    const orig = selectedRequest.originalServices || [];
    const origNames = orig.map(s => s.name.trim().toLowerCase());
    const newNames = editServices.map(s => s.name.trim().toLowerCase());

    const added = newNames.some(name => !origNames.includes(name));
    const deleted = origNames.some(name => !newNames.includes(name));

    let rateChanged = false;
    let freqChanged = false;

    for (const ns of editServices) {
      const match = orig.find(os => os.name.trim().toLowerCase() === ns.name.trim().toLowerCase());
      if (match) {
        if (Number(match.rate || 0) !== Number(ns.rate || 0)) {
          rateChanged = true;
        }
        const oDays = parseFrequencyDays(match.frequency).sort().join(',');
        const nDays = parseFrequencyDays(ns.frequency).sort().join(',');
        const oAdhoc = match.frequency === 'Adhoc';
        const nAdhoc = ns.frequency === 'Adhoc';
        if (oDays !== nDays || oAdhoc !== nAdhoc) {
          freqChanged = true;
        }
      }
    }

    return { rateChanged, freqChanged, added, deleted };
  }, [selectedRequest, editServices]);

  // Processing States for Service Change
  const [serviceEffectiveDate, setServiceEffectiveDate] = useState<string>('');

  // Cancellation Type (Required for both service change & cancellation, default: 'Customer')
  const [selectedCancellationType, setSelectedCancellationType] = useState<string>('Customer');

  // Staff Commission Switch (Service change default: false; Cancellation Save default: true)
  const [processCommission, setProcessCommission] = useState<boolean>(false);

  // Transition from Service Change to Cancellation flow
  const [isCancellingFromServiceChange, setIsCancellingFromServiceChange] = useState<boolean>(false);

  // Processing States for Cancellation
  const [cancelSaveStrategy, setCancelSaveStrategy] = useState<RetentionStrategy>('Keep Existing Services & Pricing');
  const [cancelSavedDate, setCancelSavedDate] = useState<string>('');
  const [cancelReason, setCancelReason] = useState('Other');
  const [trueCancellationDate, setTrueCancellationDate] = useState('');
  const [processMode, setProcessMode] = useState<'save' | 'cancel'>('save');
  const [cancelNotes, setCancelNotes] = useState('');
  const [newFuelSurchargeRate, setNewFuelSurchargeRate] = useState<string>('');
  const [currentFuelSurchargeLabel, setCurrentFuelSurchargeLabel] = useState<string | null>(null);

  const parseOptionalFuelSurchargeRate = (): { valid: boolean; rate?: number } => {
    const trimmed = newFuelSurchargeRate.trim();
    if (trimmed === '') return { valid: true, rate: undefined };
    const numericRate = Number(trimmed);
    if (Number.isNaN(numericRate) || numericRate < 0 || numericRate > 100) {
      toast({
        variant: 'destructive',
        title: 'Invalid Fuel Surcharge Rate',
        description: 'Please enter a valid percentage between 0 and 100 for the new fuel surcharge rate.',
      });
      return { valid: false };
    }
    return { valid: true, rate: numericRate };
  };

  const applyFuelSurchargeAndNotifyIt = async (params: {
    req: CSRequest;
    rate: number;
    effectiveDate: string;
    requestType: 'cancellation' | 'change_of_service';
    saveStrategy?: string;
    notes?: string;
    userDisplayName: string;
  }) => {
    const { req, rate, effectiveDate, requestType, saveStrategy, notes, userDisplayName } = params;
    try {
      const idToken = user ? await user.getIdToken() : '';
      const applyRes = await fetch('/api/cs-requests/apply-fuel-surcharge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          leadId: req.leadId,
          csRequestId: req.id,
          requestType,
          newFuelSurchargeRate: rate,
          effectiveDate,
          reason: notes || saveStrategy,
          actorName: userDisplayName,
          actorEmail: userProfile?.email || '',
        }),
      });
      const applyData = await applyRes.json().catch(() => null);
      if (!applyRes.ok || !applyData?.success) {
        console.warn('[CS Requests] Failed to apply fuel surcharge update:', applyData?.error);
        toast({
          title: 'Fuel Surcharge Sync Warning',
          description: `Request processed, but updating the fuel surcharge on the company profile failed: ${applyData?.error || 'Unknown error'}`,
          variant: 'destructive',
        });
      }
    } catch (applyErr) {
      console.error('[CS Requests] Error applying fuel surcharge update:', applyErr);
    }

    authFetch('/api/notifications/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'cs_fuel_surcharge_update_it',
        payload: {
          leadId: req.leadId,
          companyName: req.companyName,
          newFuelSurchargeRate: rate,
          effectiveDate,
          requestType,
          saveStrategy,
          confirmedByName: userDisplayName,
          confirmedByEmail: userProfile?.email || '',
          notes,
        },
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data && !data.success) {
          console.warn('[CS Requests] IT Fuel Surcharge email failed:', data.reason || data.error);
          toast({
            title: 'IT Notification Warning',
            description: `Request processed, but IT fuel surcharge email failed: ${data.reason || 'Unknown error'}`,
            variant: 'destructive',
          });
        }
      })
      .catch((itEmailErr) => console.error('[CS Requests] Error sending IT fuel surcharge email:', itEmailErr));
  };

  // Offline Acceptance & SCF Upload States for Retention (when electronic SCF is not sent)
  const [retentionAcceptanceMode, setRetentionAcceptanceMode] = useState<'offline_upload' | 'electronic_scf'>('offline_upload');
  const [retentionAcceptanceType, setRetentionAcceptanceType] = useState<'email_acceptance' | 'manual_scf'>('email_acceptance');
  const [acceptanceFile, setAcceptanceFile] = useState<File | null>(null);
  const [retentionSignerName, setRetentionSignerName] = useState('');
  const [retentionSignerEmail, setRetentionSignerEmail] = useState('');
  const [retentionAcceptedDate, setRetentionAcceptedDate] = useState('');
  const [retentionEffectiveDate, setRetentionEffectiveDate] = useState('');
  const [retentionExcerptNotes, setRetentionExcerptNotes] = useState('');
  const [complianceAffirmed, setComplianceAffirmed] = useState(false);
  const [showServiceEditorInRetention, setShowServiceEditorInRetention] = useState(false);

  const handleAcceptanceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validExtensions = /\.(pdf|jpe?g|png|webp|eml|msg)$/i;
    if (!validExtensions.test(file.name)) {
      toast({
        variant: 'destructive',
        title: 'Unsupported File Type',
        description: 'Please upload a PDF document, image (JPEG, PNG), or email file (.eml, .msg).',
      });
      return;
    }

    if (file.size > 30 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'File Too Large',
        description: 'The maximum allowed file size is 30MB.',
      });
      return;
    }

    setAcceptanceFile(file);
    toast({
      title: 'Document Attached',
      description: `${file.name} ready for retention verification.`,
    });
  };

  // Email Notification States for Processing CS Requests
  const [sendNotificationEmail, setSendNotificationEmail] = useState(true);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au');
  const [recipientSuggestions, setRecipientSuggestions] = useState<{
    franchiseeEmail?: string;
    franchiseeName?: string;
    contactEmail?: string;
    contactName?: string;
  }>({});
  const [loadingRecipients, setLoadingRecipients] = useState(false);

  // Resell workflow states for Customer Retention
  const [fullLeadForResell, setFullLeadForResell] = useState<Lead | null>(null);
  const [isResellDialogOpen, setIsResellDialogOpen] = useState(false);
  const [loadingResellLead, setLoadingResellLead] = useState(false);

  const handleOpenResellDialog = async () => {
    if (!selectedRequest) return;
    setLoadingResellLead(true);
    try {
      const compSnap = await getDoc(doc(firestore, 'companies', selectedRequest.leadId));
      const leadSnap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', selectedRequest.leadId));
      if (leadSnap.exists()) {
        setFullLeadForResell({ id: leadSnap.id, ...leadSnap.data() } as Lead);
        setIsResellDialogOpen(true);
      } else {
        toast({
          title: 'Customer Not Found',
          description: 'Could not locate customer details for sending resell quote.',
          variant: 'destructive',
        });
      }
    } catch (e) {
      console.error("Failed to load lead for resell:", e);
      toast({
        title: 'Error',
        description: 'Failed to load lead details for resell.',
        variant: 'destructive',
      });
    } finally {
      setLoadingResellLead(false);
    }
  };

  const handleResellSuccess = async () => {
    if (!selectedRequest) return;
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const processedAt = new Date().toISOString();
      const targetLeadId = String(selectedRequest.leadId || '');
      const targetNsId = String(selectedRequest.netsuiteId || '');
      const parsedFuel = parseOptionalFuelSurchargeRate();
      const parsedFuelSurchargeRate = parsedFuel.valid ? parsedFuel.rate : undefined;
      const resellNotes = [
        cancelNotes ? `Resell / Quote issued. Strategy: ${cancelSaveStrategy}. Notes: ${cancelNotes}` : 'Resell / Quote issued to customer',
        parsedFuelSurchargeRate !== undefined ? `[Agreed Fuel Surcharge Rate]: ${parsedFuelSurchargeRate}%` : '',
      ].filter(Boolean).join('\n');

      // Update selected and any duplicate matching cs_requests documents
      try {
        const allCsSnap = await getDocs(collection(firestore, 'cs_requests'));
        const matchingCs = allCsSnap.docs.filter(d => {
          if (d.id === selectedRequest.id) return true;
          const dData = d.data();
          if (dData.status !== 'Pending') return false;
          const dLeadId = String(dData.leadId || '');
          const dNsId = String(dData.netsuiteId || '');
          const dPpId = String(dData.prospectPlusId || '');
          return (targetLeadId && (dLeadId === targetLeadId || dNsId === targetLeadId || dPpId === targetLeadId)) ||
            (targetNsId && (dLeadId === targetNsId || dNsId === targetNsId || dPpId === targetNsId));
        });

        for (const csDoc of matchingCs) {
          await updateDoc(csDoc.ref, {
            status: 'Saved',
            saveStrategy: cancelSaveStrategy,
            ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
            notes: resellNotes,
            attachments: proofAttachments,
            processedBy: userDisplayName,
            processedAt,
            updatedAt: processedAt
          }).catch(() => { });
        }
      } catch (e) {
        console.warn('Error updating cs_requests docs in handleResellSuccess:', e);
      }

      await syncMirroredCancellation(selectedRequest, {
        status: 'Saved',
        saveStrategy: cancelSaveStrategy,
        ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
        notes: resellNotes,
        attachments: proofAttachments,
        processedBy: userDisplayName,
        processedAt
      });

      if (parsedFuelSurchargeRate !== undefined) {
        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: selectedRequest.leadId,
            csRequestDocId: selectedRequest.id,
            outcome: 'saved',
            actor: userDisplayName,
            notes: resellNotes || undefined,
            finalSurchargeRate: parsedFuelSurchargeRate,
          }),
        }).catch(() => {});

        await applyFuelSurchargeAndNotifyIt({
          req: selectedRequest,
          rate: parsedFuelSurchargeRate,
          effectiveDate: retentionEffectiveDate || cancelSavedDate || processedAt.substring(0, 10),
          requestType: 'cancellation',
          saveStrategy: cancelSaveStrategy,
          notes: cancelNotes || undefined,
          userDisplayName,
        });
      }

      const saveCompRef = doc(firestore, 'companies', selectedRequest.leadId);
      const saveLeadRef = doc(firestore, 'leads', selectedRequest.leadId);
      const [saveCompSnap, saveLeadSnap] = await Promise.all([
        getDoc(saveCompRef),
        getDoc(saveLeadRef)
      ]);

      const saveUpdates = {
        cancellationRequested: false,
        customerStatus: 'Won'
      };

      if (saveCompSnap.exists()) {
        await updateDoc(saveCompRef, saveUpdates);
        await logActivity(selectedRequest.leadId, {
          type: 'Update',
          date: processedAt,
          notes: `Customer Saved from Cancellation via Resell / Quote Update. Strategy: ${cancelSaveStrategy}`,
          author: userDisplayName,
        }, 'companies');
      }

      if (saveLeadSnap.exists()) {
        await updateDoc(saveLeadRef, saveUpdates);
        await logActivity(selectedRequest.leadId, {
          type: 'Update',
          date: processedAt,
          notes: `Customer Saved from Cancellation via Resell / Quote Update. Strategy: ${cancelSaveStrategy}`,
          author: userDisplayName,
        }, 'leads');
      }

      toast({
        title: 'Resell Quote Sent',
        description: `${selectedRequest.companyName} retention quote sent & customer marked as Saved!`,
      });

      setIsResellDialogOpen(false);
      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error("Error finalizing resell save for CS request:", e);
      toast({
        title: 'Error',
        description: 'Failed to update request status after sending quote.',
        variant: 'destructive',
      });
    }
  };

  // Cancellation Hierarchy & Proof Attachments
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [manageCancelTarget, setManageCancelTarget] = useState<CSRequest | null>(null);
  const [selectedThemeId, setSelectedThemeId] = useState('');
  const [selectedWhyId, setSelectedWhyId] = useState('');
  const [selectedReasonId, setSelectedReasonId] = useState('');
  const [proofAttachments, setProofAttachments] = useState<Array<{ name: string; url: string; size?: number; type?: string; uploadedAt?: string }>>([]);
  const [uploadingProofFile, setUploadingProofFile] = useState(false);
  const [uploadingRequestAttachments, setUploadingRequestAttachments] = useState(false);

  useEffect(() => {
    fetchRequests();
    const fetchHierarchy = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'cancellation_hierarchy'));
        setCancellationThemes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.error('Error fetching cancellation hierarchy:', e);
      }
    };
    fetchHierarchy();
  }, []);

  const fetchUnpaidInvoicesForRequests = async (reqs: CSRequest[]) => {
    if (!reqs || reqs.length === 0) {
      setUnpaidInvoicesMap({});
      return;
    }
    setLoadingUnpaidInvoices(true);
    try {
      const companiesPayload = reqs.map((req) => ({
        key: getRequestCompanyKey(req),
        leadId: req.leadId,
        prospectPlusId: req.prospectPlusId,
        netsuiteId: req.netsuiteId,
        companyName: req.companyName,
      }));
      const res = await fetch('/api/cs-requests/unpaid-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companies: companiesPayload }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.unpaidByKey) {
          setUnpaidInvoicesMap(data.unpaidByKey);
        }
      }
    } catch (e) {
      console.warn('[CS Requests Dashboard] Error checking unpaid invoices:', e);
    } finally {
      setLoadingUnpaidInvoices(false);
    }
  };

  const fetchInvoiceMrrForRequests = async (reqs: CSRequest[]) => {
    if (!reqs || reqs.length === 0) {
      setInvoiceMrrMap({});
      return;
    }
    setLoadingInvoiceMrr(true);
    try {
      // Prioritize Pending requests first so visible rows populate immediately
      const prioritized = [...reqs].sort((a, b) => {
        if (a.status === 'Pending' && b.status !== 'Pending') return -1;
        if (a.status !== 'Pending' && b.status === 'Pending') return 1;
        return 0;
      });

      const byCustomer = new Map<string, {
        customerKey: string;
        companyId?: string;
        leadId?: string;
        netsuiteId?: string;
        prospectPlusId?: string;
        referenceDate?: string;
      }>();

      for (const req of prioritized) {
        const key = getRequestCompanyKey(req);
        if (!byCustomer.has(key)) {
          byCustomer.set(key, {
            customerKey: key,
            companyId: req.leadId || undefined,
            leadId: req.leadId || undefined,
            netsuiteId: req.netsuiteId || undefined,
            prospectPlusId: req.prospectPlusId || undefined,
            referenceDate: req.cancellationDate || req.effectiveDate || req.requestedDate || undefined,
          });
        }
      }

      const items = Array.from(byCustomer.values());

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
            setInvoiceMrrMap((prev) => ({ ...prev, ...data.results }));
          }
        }
      }
    } catch (e) {
      console.warn('[CS Requests Dashboard] Error fetching invoice MRR:', e);
    } finally {
      setLoadingInvoiceMrr(false);
    }
  };

  const fetchRequests = async () => {
    setLoading(true);
    try {
      // Helper to identify public portal, company profile, franchisee invoicing, or accounts enquiries requests
      const isPublicOrProfileRequest = (item: any) => {
        if (!item) return false;
        if (item.source === 'public_portal' || item.source === 'company_profile' || item.source === 'franchisee_invoicing' || item.source === 'accounts_enquiries') return true;
        if (item.origin === 'franchisee_invoicing') return true;
        if (item.cancellationTheme === 'Customer Portal Request' || item.cancellationTheme === 'Company Profile Request' || item.cancellationTheme === 'Franchisee Invoicing Reconciliation') return true;
        if (item.processedBy === 'Customer Online Portal') return true;
        // If it's a service change request from cs_requests, keep it
        if (item.requestType === 'change_of_service') return true;
        return false;
      };

      // 1. Fetch from cs_requests (public portal & company profile CS requests)
      const csSnap = await getDocs(collection(firestore, 'cs_requests'));
      const csList = csSnap.docs
        .map(d => {
          const data = d.data();
          return {
            id: d.id,
            ...data,
            franchisee: data.franchisee || data.franchiseeName || 'Unassigned',
          } as CSRequest;
        })
        .filter(isPublicOrProfileRequest);

      // 2. Fetch items from cancellations collection, filtering ONLY for public portal & company profile requests
      const cancelSnap = await getDocs(collection(firestore, 'cancellations'));
      const legacyList = cancelSnap.docs
        .map(d => {
          const data = d.data();
          return {
            id: d.id,
            source: data.source,
            requestType: 'cancellation' as const,
            leadId: data.leadId,
            netsuiteId: data.netsuiteId || '',
            companyName: data.companyName || 'Unknown Company',
            contactName: data.contactName,
            contactEmail: data.contactEmail,
            contactPhone: data.contactPhone,
            requestedDate: data.requestedDate || new Date().toISOString(),
            cancellationDate: data.cancellationDate,
            cancellationReason: data.cancellationReason,
            cancellationTheme: data.cancellationTheme,
            cancellationWhy: data.cancellationWhy,
            status: data.status || 'Pending',
            notes: data.cancellationNotes || data.notes || '',
            originalServices: data.originalServices || [],
            processedBy: data.processedBy,
            createdAt: data.createdAt,
            franchisee: data.franchisee || data.franchiseeName || 'Unassigned',
          } as CSRequest;
        })
        .filter(isPublicOrProfileRequest);

      // Deduplicate by leadId + requestType + requestedDate (or doc ID)
      const existingKeys = new Set(
        csList.map(item => {
          const dateStr = item.requestedDate ? item.requestedDate.substring(0, 10) : '';
          return `${item.leadId}_${item.requestType}_${dateStr}`;
        })
      );
      const existingIds = new Set(csList.map(item => item.id));

      const merged = [...csList];

      for (const leg of legacyList) {
        const dateStr = leg.requestedDate ? leg.requestedDate.substring(0, 10) : '';
        const key = `${leg.leadId}_${leg.requestType}_${dateStr}`;
        if (!existingIds.has(leg.id) && !existingKeys.has(key)) {
          merged.push(leg);
          existingKeys.add(key);
        }
      }

      // Filter out requests for deleted or non-existent leads/companies
      const validRequests = await filterValidCSRequests(firestore, merged);

      // Enrich multi-customer flags for any requests (cancellation or service change)
      const lookupIds = Array.from(
        new Set(
          validRequests
            .map((r) => String(r.leadId || r.prospectPlusId || '').trim())
            .filter(Boolean)
        )
      );
      if (lookupIds.length > 0) {
        try {
          const mcRes = await fetch('/api/cs-requests/multi-customer-lookup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ leadIds: lookupIds }),
          });
          if (mcRes.ok) {
            const mcData = await mcRes.json();
            const mcMap = mcData?.results || {};
            validRequests.forEach((r) => {
              const key = String(r.leadId || r.prospectPlusId || '').trim();
              const info = key ? mcMap[key] : undefined;
              if (info) {
                r.isMultiCustomer = Boolean(info.isMultiCustomer);
                if (info.isMultiCustomer) {
                  r.multiCustomerRole = info.role;
                  r.parentCompanyId = info.parentCompanyId;
                  r.parentCompanyName = info.parentCompanyName;
                } else {
                  r.multiCustomerRole = undefined;
                  r.parentCompanyId = undefined;
                  r.parentCompanyName = undefined;
                }
              } else {
                r.isMultiCustomer = false;
              }
            });
          }
        } catch {
          // Non-fatal: continue without blocking dashboard load
        }
      }

      // Sort: Pending first, then by requestedDate desc
      validRequests.sort((a, b) => {
        if (a.status === 'Pending' && b.status !== 'Pending') return -1;
        if (a.status !== 'Pending' && b.status === 'Pending') return 1;
        return new Date(b.requestedDate || 0).getTime() - new Date(a.requestedDate || 0).getTime();
      });

      // Reliably resolve linked franchisee for any unassigned requests
      await batchResolveFranchisees(firestore, validRequests);

      setRequests(validRequests);
      fetchUnpaidInvoicesForRequests(validRequests);
      fetchInvoiceMrrForRequests(validRequests);
    } catch (e) {
      console.error('[CS Requests Dashboard] Error fetching requests:', e);
      toast({
        title: 'Error loading requests',
        description: 'Failed to retrieve CS requests.',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  // Filtered requests computed property
  const filteredRequests = useMemo(() => {
    return requests.filter(req => {
      // 1. Tab filter
      if (activeTab === 'change_of_service' && req.requestType !== 'change_of_service') return false;
      if (activeTab === 'cancellation' && req.requestType !== 'cancellation') return false;

      // 2. Status filter
      if (appliedFilters.statusFilter !== 'all') {
        if (appliedFilters.statusFilter === 'Pending' && req.status !== 'Pending') return false;
        if (appliedFilters.statusFilter === 'Completed' && req.status !== 'Completed' && req.status !== 'Service Change Processed' && req.status !== 'Saved') return false;
        if (appliedFilters.statusFilter === 'Service Change Processed' && req.status !== 'Completed' && req.status !== 'Service Change Processed') return false;
        if (appliedFilters.statusFilter === 'Saved' && req.status !== 'Saved') return false;
        if (appliedFilters.statusFilter === 'Cancelled' && req.status !== 'Cancelled') return false;
      }

      // 3. Cancellation / Classification Type filter
      if (appliedFilters.typeFilter !== 'all') {
        const effectiveType = req.cancellationType || 'Customer';
        if (effectiveType !== appliedFilters.typeFilter) return false;
      }

      // 4. Commission Tracked filter
      if (appliedFilters.commissionOnly) {
        const hasComm = Boolean(req.processCommission || req.isEligibleForCommission || req.isReductionTurnedCancellation);
        if (!hasComm) return false;
      }

      // 5. Search query
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase();
        const comp = (req.companyName || '').toLowerCase();
        const ns = (req.netsuiteId || '').toLowerCase();
        const ppId = String(req.prospectPlusId || req.leadId || '').toLowerCase();
        const contact = (req.contactName || '').toLowerCase();
        const email = (req.contactEmail || '').toLowerCase();
        const reason = (req.cancellationReason || req.cancellationTheme || req.notes || '').toLowerCase();
        return comp.includes(q) || ns.includes(q) || ppId.includes(q) || contact.includes(q) || email.includes(q) || reason.includes(q);
      }

      return true;
    });
  }, [requests, activeTab, appliedFilters]);

  const hasActiveFilters = Boolean(
    activeTab !== 'all' || hasStagedActiveFilters
  );

  const handleResetFilters = () => {
    setActiveTab('all');
    resetFilters();
  };

  const handleExportCSV = async () => {
    if (sortedRequests.length === 0) return;
    const grant = exportAccess.getApprovedGrant('CS Requests CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('CS Requests CSV', `${sortedRequests.length} requests`);
      return;
    }

    // Safety pass: ensure any remaining unassigned requests in the export have their franchisee resolved
    const unassignedInExport = sortedRequests.filter(r => !r.franchisee || r.franchisee === 'Unassigned');
    if (unassignedInExport.length > 0) {
      await batchResolveFranchisees(firestore, unassignedInExport);
      setRequests(prev => [...prev]);
    }

    const headers = [
      'Franchisee',
      'Requested Date',
      'Processed Date',
      'Effective / Stop Date',
      'Company Name',
      'Prospect+ ID',
      'NetSuite ID',
      'Request Type',
      'Classification Type',
      'Commission Tracked',
      'Status',
      'Account Manager',
      'Avg Invoice (3M)',
      'Last Invoice Date',
      'Last Invoice Value',
      'Contact Name',
      'Contact Email',
      'Contact Phone',
      'Reason / Theme / Details',
      'Processed By'
    ];
    const rows = sortedRequests.map(req => {
      const isServiceChange = req.requestType === 'change_of_service';
      const reqDate = req.requestedDate ? new Date(req.requestedDate).toLocaleDateString('en-AU') : '';
      const procDate = req.processedAt ? new Date(req.processedAt).toLocaleDateString('en-AU') : '';
      const effDate = isServiceChange ? (req.effectiveDate || '') : (req.cancellationDate || '');
      const details = isServiceChange
        ? (req.serviceChangeCategories?.join('; ') || req.notes || '')
        : (req.cancellationReason || req.cancellationTheme || req.notes || '');
      const hasComm = Boolean(req.processCommission || req.isEligibleForCommission || req.isReductionTurnedCancellation);
      const franName = req.franchisee && req.franchisee !== 'Unassigned' ? req.franchisee : 'Unassigned';
      const invSummary = invoiceMrrMap[getRequestCompanyKey(req)];
      const accountManagerStr = invSummary?.signedUpBy || invSummary?.linkedAccountManager || 'Unassigned';
      const avg3mStr = invSummary?.source === 'invoice_net' ? invSummary.avgMonthlyInvoice.toFixed(2) : '';
      const lastInvDateStr = invSummary?.lastInvoiceDate || '';
      const lastInvValStr = typeof invSummary?.lastInvoiceValue === 'number' ? invSummary.lastInvoiceValue.toFixed(2) : '';
      return [
        `"${franName.replace(/"/g, '""')}"`,
        `"${reqDate}"`,
        `"${procDate}"`,
        `"${effDate}"`,
        `"${(req.companyName || '').replace(/"/g, '""')}"`,
        `"${req.prospectPlusId || req.leadId || ''}"`,
        `"${req.netsuiteId || ''}"`,
        `"${isServiceChange ? 'Change of Service' : 'Cancellation'}"`,
        `"${req.cancellationType || 'Customer'}"`,
        `"${hasComm ? 'Yes' : 'No'}"`,
        `"${req.status || 'Pending'}"`,
        `"${accountManagerStr.replace(/"/g, '""')}"`,
        `"${avg3mStr}"`,
        `"${lastInvDateStr}"`,
        `"${lastInvValStr}"`,
        `"${(req.contactName || '').replace(/"/g, '""')}"`,
        `"${(req.contactEmail || '').replace(/"/g, '""')}"`,
        `"${(req.contactPhone || '').replace(/"/g, '""')}"`,
        `"${details.replace(/"/g, '""').replace(/\n/g, ' ')}"`,
        `"${(req.processedBy || '').replace(/"/g, '""')}"`
      ].join(',');
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CS_Requests_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Sorting state for Requests Table
  const [sortField, setSortField] = useState<string>('requestedDate');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection(field === 'requestedDate' ? 'desc' : 'asc');
    }
  };

  const sortedRequests = useMemo(() => {
    return [...filteredRequests].sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';

      switch (sortField) {
        case 'requestedDate':
          aVal = new Date(a.requestedDate || a.createdAt || 0).getTime();
          bVal = new Date(b.requestedDate || b.createdAt || 0).getTime();
          break;
        case 'processedAt':
          aVal = new Date(a.processedAt || 0).getTime();
          bVal = new Date(b.processedAt || 0).getTime();
          break;
        case 'companyName':
          aVal = (a.companyName || '').toLowerCase();
          bVal = (b.companyName || '').toLowerCase();
          break;
        case 'requestType':
          aVal = (a.requestType || '').toLowerCase();
          bVal = (b.requestType || '').toLowerCase();
          break;
        case 'details':
          aVal = (a.requestType === 'change_of_service' ? (a.notes || '') : (a.cancellationReason || a.cancellationTheme || a.notes || '')).toLowerCase();
          bVal = (b.requestType === 'change_of_service' ? (b.notes || '') : (b.cancellationReason || b.cancellationTheme || b.notes || '')).toLowerCase();
          break;
        case 'contactPerson':
          aVal = (a.contactName || a.contactEmail || '').toLowerCase();
          bVal = (b.contactName || b.contactEmail || '').toLowerCase();
          break;
        case 'status':
          aVal = (a.status || '').toLowerCase();
          bVal = (b.status || '').toLowerCase();
          break;
        case 'unpaidBalance':
          aVal = unpaidInvoicesMap[getRequestCompanyKey(a)]?.totalUnpaidBalance ?? 0;
          bVal = unpaidInvoicesMap[getRequestCompanyKey(b)]?.totalUnpaidBalance ?? 0;
          break;
        case 'estMRR': {
          aVal = getRequestMRRWithSource(a).amount;
          bVal = getRequestMRRWithSource(b).amount;
          break;
        }
        case 'avgInvoice3m': {
          const aSum = invoiceMrrMap[getRequestCompanyKey(a)];
          const bSum = invoiceMrrMap[getRequestCompanyKey(b)];
          aVal = aSum?.source === 'invoice_net' ? aSum.avgMonthlyInvoice : -1;
          bVal = bSum?.source === 'invoice_net' ? bSum.avgMonthlyInvoice : -1;
          break;
        }
        case 'accountManager': {
          const aSum = invoiceMrrMap[getRequestCompanyKey(a)];
          const bSum = invoiceMrrMap[getRequestCompanyKey(b)];
          aVal = (aSum?.signedUpBy || aSum?.linkedAccountManager || '').toLowerCase();
          bVal = (bSum?.signedUpBy || bSum?.linkedAccountManager || '').toLowerCase();
          break;
        }
        default:
          aVal = (a.companyName || '').toLowerCase();
          bVal = (b.companyName || '').toLowerCase();
          break;
      }

      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
      }
      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredRequests, sortField, sortDirection, unpaidInvoicesMap, invoiceMrrMap]);

  // Statistics
  const stats = useMemo(() => {
    const total = requests.length;
    const serviceChanges = requests.filter(r => r.requestType === 'change_of_service').length;
    const cancellations = requests.filter(r => r.requestType === 'cancellation').length;
    const pending = requests.filter(r => r.status === 'Pending').length;
    const saved = requests.filter(r => r.status === 'Saved').length;
    const serviceChangesProcessed = requests.filter(r => r.status === 'Completed' || r.status === 'Service Change Processed').length;
    const resolved = requests.filter(r => r.status !== 'Pending').length;
    const resolutionRate = total > 0 ? Math.round((resolved / total) * 100) : 0;

    return { total, serviceChanges, cancellations, pending, saved, serviceChangesProcessed, resolved, resolutionRate };
  }, [requests]);

  const handleAddEmail = (target: 'to' | 'cc', emailToAdd?: string) => {
    if (!emailToAdd) return;
    const clean = emailToAdd.trim();
    if (!clean) return;

    if (target === 'to') {
      const currentList = emailTo.split(',').map(e => e.trim()).filter(Boolean);
      if (!currentList.includes(clean)) {
        setEmailTo([...currentList, clean].join(', '));
      }
    } else {
      const currentList = emailCc.split(',').map(e => e.trim()).filter(Boolean);
      if (!currentList.includes(clean)) {
        setEmailCc([...currentList, clean].join(', '));
      }
    }
  };

  const handleOpenProcess = (req: CSRequest) => {
    setSelectedRequest(req);
    setEditServices(normalizeInitialServices(req.requestedServices || req.originalServices || []));
    setServiceChangeNotes(req.notes || '');
    setSelectedServiceToAdd('');
    setCustomServiceName('');
    setIsAddingCustomService(false);
    const initialEffDate = req.effectiveDate || req.requestedDate?.substring(0, 10) || new Date().toISOString().substring(0, 10);
    setServiceEffectiveDate(initialEffDate);

    setIsCancellingFromServiceChange(false);
    setSelectedCancellationType(req.cancellationType || 'Customer');

    if (req.requestType === 'change_of_service') {
      setProcessCommission(Boolean(req.processCommission ?? req.isEligibleForCommission ?? false));
    } else {
      // For cancellation requests when saving the customer, default to checked/true
      setProcessCommission(req.processCommission ?? req.isEligibleForCommission ?? req.isReductionTurnedCancellation ?? true);
    }

    setCancelSaveStrategy('Keep Existing Services & Pricing');
    setCancelSavedDate(new Date().toISOString().substring(0, 10));
    setCancelReason(req.cancellationReason || 'Other');
    setTrueCancellationDate(req.trueServiceCancellationDate?.substring(0, 10) || req.cancellationDate?.substring(0, 10) || new Date().toISOString().substring(0, 10));
    setCancelNotes(req.notes || '');
    setNewFuelSurchargeRate('');
    setCurrentFuelSurchargeLabel(null);
    setProcessMode('save');

    // Offline Acceptance & SCF defaults
    setRetentionAcceptanceMode('offline_upload');
    setRetentionAcceptanceType('email_acceptance');
    setAcceptanceFile(null);
    const todayStr = new Date().toISOString().substring(0, 10);
    setRetentionAcceptedDate(todayStr);
    setRetentionEffectiveDate(todayStr);
    setRetentionSignerName(req.contactName || '');
    setRetentionSignerEmail(req.contactEmail || '');
    setRetentionExcerptNotes('');
    setComplianceAffirmed(false);
    setShowServiceEditorInRetention(false);

    // Email notification defaults
    setSendNotificationEmail(true);
    const initialTo = req.contactEmail || '';
    setEmailTo(initialTo);
    setEmailCc('mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au');
    setRecipientSuggestions({
      contactEmail: req.contactEmail || '',
      contactName: req.contactName || '',
    });

    if (req.leadId) {
      // Fetch current company profile for services (if empty) & current fuel surcharge rate
      getDoc(doc(firestore, 'companies', req.leadId))
        .then(async (compSnap) => {
          const snap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', req.leadId));
          if (snap.exists()) {
            const data = snap.data();
            if (
              (!req.requestedServices || req.requestedServices.length === 0) &&
              (!req.originalServices || req.originalServices.length === 0) &&
              data.services &&
              data.services.length > 0
            ) {
              setEditServices(normalizeInitialServices(data.services));
            }
            const rawVal = data.serviceFuelSurchargeValue;
            const flag = data.serviceFuelSurcharge;
            if (flag === 'No' || rawVal === 0 || rawVal === '0') {
              setCurrentFuelSurchargeLabel('0% (Exempt)');
            } else if (rawVal !== undefined && rawVal !== null && rawVal !== '' && !Number.isNaN(Number(rawVal))) {
              setCurrentFuelSurchargeLabel(`${Number(rawVal)}%`);
            } else if (flag === 'Yes') {
              setCurrentFuelSurchargeLabel('Standard');
            }
          }
        })
        .catch(() => { });

      setLoadingRecipients(true);
      fetch(`/api/cs-requests?action=recipients&leadId=${req.leadId}`)
        .then(res => res.json())
        .then(data => {
          if (data?.success) {
            setRecipientSuggestions({
              franchiseeEmail: data.franchiseeEmail,
              franchiseeName: data.franchiseeName,
              contactEmail: data.contactEmail || req.contactEmail,
              contactName: data.contactName || req.contactName,
            });
            if (data.contactName && !req.contactName) {
              setRetentionSignerName(data.contactName);
            }
            if (data.contactEmail && !req.contactEmail) {
              setRetentionSignerEmail(data.contactEmail);
            }
            // If franchisee email exists, default TO to franchisee email
            if (data.franchiseeEmail) {
              setEmailTo(data.franchiseeEmail);
            } else if (data.contactEmail && !initialTo) {
              setEmailTo(data.contactEmail);
            }
            if (data.defaultCc) {
              setEmailCc(data.defaultCc);
            }
          }
        })
        .catch(err => console.warn('[CS Requests] Error loading recipient details:', err))
        .finally(() => setLoadingRecipients(false));
    }

    // Pre-populate cancellation hierarchy IDs
    const activeThemes = getMergedCancellationHierarchy(cancellationThemes);
    let initThemeId = req.cancellationThemeId || '';
    let initWhyId = req.cancellationWhyId || '';
    let initReasonId = req.cancellationReasonId || '';

    if (!initReasonId && req.cancellationReason) {
      for (const t of activeThemes) {
        for (const w of (t.whys || [])) {
          for (const r of (w.reasons || [])) {
            if (
              r.name.toLowerCase() === req.cancellationReason.toLowerCase() ||
              r.id === req.cancellationReasonId
            ) {
              initThemeId = String(t.id);
              initWhyId = String(w.id);
              initReasonId = String(r.id);
              break;
            }
          }
        }
      }
    }
    setSelectedThemeId(initThemeId);
    setSelectedWhyId(initWhyId);
    setSelectedReasonId(initReasonId);
    setProofAttachments(req.attachments || []);

    setProcessModalOpen(true);
  };

  const handleProofFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingProofFile(true);
    try {
      const uploadedList = [...proofAttachments];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        let fileUrl = '';

        try {
          const storageRef = ref(storage, `cancellations/proofs/${selectedRequest?.leadId || 'general'}/${Date.now()}_${file.name}`);
          await uploadBytes(storageRef, file);
          fileUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          console.warn('[Proof Upload] Firebase Storage fallback to Base64:', storageErr);
          fileUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }

        uploadedList.push({
          name: file.name,
          url: fileUrl,
          size: file.size,
          type: file.type,
          uploadedAt: new Date().toISOString(),
        });
      }
      setProofAttachments(uploadedList);
      toast({
        title: 'Document Attached',
        description: `${files.length} proof document(s) attached.`,
      });
    } catch (err: any) {
      console.error('Error attaching proof file:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err.message || 'Failed to attach proof document.',
      });
    } finally {
      setUploadingProofFile(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveProofAttachment = (index: number) => {
    setProofAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const persistRequestAttachments = async (
    req: CSRequest,
    updatedAttachments: Array<{ name: string; url: string; size?: number; type?: string; uploadedAt?: string }>
  ) => {
    await updateDoc(doc(firestore, 'cs_requests', req.id), {
      attachments: updatedAttachments,
      updatedAt: new Date().toISOString(),
    }).catch(() => { });

    if (req.requestType === 'cancellation') {
      await syncMirroredCancellation(req, { attachments: updatedAttachments });
    }

    if (req.leadId) {
      for (const colName of ['companies', 'leads'] as const) {
        const refDoc = doc(firestore, colName, req.leadId);
        const snap = await getDoc(refDoc).catch(() => null);
        if (snap?.exists()) {
          await updateDoc(refDoc, { attachments: updatedAttachments }).catch(() => { });
        }
      }
    }

    setSelectedRequest(prev => (prev && prev.id === req.id ? { ...prev, attachments: updatedAttachments } : prev));
    setRequests(prev => prev.map(r => (r.id === req.id ? { ...r, attachments: updatedAttachments } : r)));
    setProofAttachments(updatedAttachments);
  };

  const handleRequestAttachmentsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedRequest) return;

    setUploadingRequestAttachments(true);
    try {
      const existing = Array.isArray(selectedRequest.attachments) ? selectedRequest.attachments : [];
      const uploadedList = [...existing];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        let fileUrl = '';

        try {
          const storageRef = ref(storage, `cs_requests/${selectedRequest.leadId || selectedRequest.id || 'general'}/${Date.now()}_${file.name}`);
          await uploadBytes(storageRef, file);
          fileUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          console.warn('[Request Attachment Upload] Firebase Storage fallback to Base64:', storageErr);
          fileUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }

        uploadedList.push({
          name: file.name,
          url: fileUrl,
          size: file.size,
          type: file.type,
          uploadedAt: new Date().toISOString(),
        });
      }

      await persistRequestAttachments(selectedRequest, uploadedList);
      toast({
        title: 'Attachments Uploaded',
        description: `${files.length} file(s) added to this request.`,
      });
    } catch (err: any) {
      console.error('Error uploading request attachments:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err.message || 'Failed to upload attachments.',
      });
    } finally {
      setUploadingRequestAttachments(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveRequestAttachment = async (index: number) => {
    if (!selectedRequest) return;
    const existing = Array.isArray(selectedRequest.attachments) ? selectedRequest.attachments : [];
    const updatedList = existing.filter((_, i) => i !== index);
    try {
      await persistRequestAttachments(selectedRequest, updatedList);
      toast({
        title: 'Attachment Removed',
        description: 'The attachment has been removed from this request.',
      });
    } catch (err: any) {
      console.error('Error removing request attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err.message || 'Failed to remove attachment.',
      });
    }
  };

  const handleCopyPublicLink = (companyId: string, companyName: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://prospectplus.com.au';
    const publicUrl = `${origin}/customer-request/${companyId}`;
    navigator.clipboard.writeText(publicUrl);

    toast({
      title: 'Public Request Link Copied',
      description: `Link for ${companyName} copied to clipboard!`,
    });
  };

  const handleInitiateCall = async (req: CSRequest, phoneNumber: string) => {
    if (!phoneNumber) return;
    initiateOutboundCall(
      phoneNumber,
      userProfile,
      undefined,
      req.contactName
        ? {
            contactName: req.contactName,
            contactType: 'contact',
            description: req.companyName || 'CS Request',
          }
        : undefined
    );
    try {
      const currentCalls = (req as any).callsCount || 0;
      const newCallsCount = currentCalls + 1;

      setRequests(prev =>
        prev.map(r => (r.id === req.id ? ({ ...r, callsCount: newCallsCount } as CSRequest) : r))
      );

      if (req.id) {
        updateDoc(doc(firestore, 'cs_requests', req.id), {
          callsCount: newCallsCount,
        }).catch(err => console.warn('Could not update callsCount on cs_requests:', err));
      }

      if (req.leadId) {
        const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
        await logActivity(
          req.leadId,
          buildInitiatedCallActivity(phoneNumber, userProfile, {
            author: userDisplayName,
            email: userProfile?.email || undefined,
            sourceLabel: `${req.requestType || 'CS Request'} - Total calls: ${newCallsCount}`,
          }),
          'companies'
        );
      }
    } catch (e) {
      console.error('Error logging CS request call activity:', e);
    }
  };

  const logMobileCallInitiated = async (req: CSRequest, phoneNumber: string) => {
    if (!phoneNumber) return;
    try {
      const currentCalls = (req as any).callsCount || 0;
      const newCallsCount = currentCalls + 1;

      setRequests(prev =>
        prev.map(r => (r.id === req.id ? ({ ...r, callsCount: newCallsCount } as CSRequest) : r))
      );

      if (req.id) {
        updateDoc(doc(firestore, 'cs_requests', req.id), {
          callsCount: newCallsCount,
        }).catch(err => console.warn('Could not update callsCount on cs_requests:', err));
      }

      if (req.leadId) {
        const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
        await logActivity(
          req.leadId,
          buildInitiatedCallActivity(phoneNumber, userProfile, {
            author: userDisplayName,
            email: userProfile?.email || undefined,
            sourceLabel: `${req.requestType || 'CS Request'} (Mobile QR) - Total calls: ${newCallsCount}`,
          }),
          'companies'
        );
      }
    } catch (e) {
      console.error('Error logging CS request mobile QR call activity:', e);
    }
  };

  // Process Change of Service (Applies new services & completes request)
  const handleProcessServiceChange = async (newStatus: 'Completed' | 'Service Change Processed' | 'Cancelled') => {
    if (!selectedRequest) return;
    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const processedAt = new Date().toISOString();

      const todayStr = processedAt.substring(0, 10);
      const targetEffectiveDate = (serviceEffectiveDate || selectedRequest.effectiveDate || todayStr).trim();
      const isFutureDated = targetEffectiveDate > todayStr;

      if (newStatus === 'Completed' || newStatus === 'Service Change Processed') {
        const parsedFuel = parseOptionalFuelSurchargeRate();
        if (!parsedFuel.valid) {
          setSubmitting(false);
          return;
        }
        const parsedFuelSurchargeRate = parsedFuel.rate;
        const fuelNoteSuffix = parsedFuelSurchargeRate !== undefined
          ? `\n[Agreed Fuel Surcharge Rate]: ${parsedFuelSurchargeRate}% (Applied to P+ & NetSuite; IT notified)`
          : '';

        const compRef = doc(firestore, 'companies', selectedRequest.leadId);
        const leadRef = doc(firestore, 'leads', selectedRequest.leadId);
        const [compSnap, leadSnap] = await Promise.all([
          getDoc(compRef),
          getDoc(leadRef)
        ]);

        const existingData = compSnap.exists() ? compSnap.data() : (leadSnap.exists() ? leadSnap.data() : null);
        const originalServices: ServiceSelection[] = selectedRequest.originalServices || existingData?.services || [];
        const existingMonthlyValue = typeof existingData?.monthlyValue === 'number' && existingData.monthlyValue > 0
          ? existingData.monthlyValue
          : (typeof existingData?.mrr === 'number' && existingData.mrr > 0 ? existingData.mrr : 0);

        const invoiceSummary = invoiceMrrMap[getRequestCompanyKey(selectedRequest)];
        const effectiveBaselineMRR =
          invoiceSummary && invoiceSummary.source === 'invoice_net'
            ? invoiceSummary.avgMonthlyInvoice
            : (selectedRequest.originalMRR ?? (
              existingMonthlyValue > 0 ? existingMonthlyValue : calculateTotalMRR(originalServices)
            ));
        const calculatedNewMRR = calculateTotalMRR(editServices);
        const calculatedDelta = Math.round((calculatedNewMRR - effectiveBaselineMRR) * 100) / 100;
        const deltaFormatted = calculatedDelta >= 0 ? `+$${calculatedDelta.toFixed(2)}` : `-$${Math.abs(calculatedDelta).toFixed(2)}`;

        if (isFutureDated) {
          // Future-dated: Stage under scheduledServiceChange.
          // Current live services, rates, and MRR remain untouched today.
          // The daily transition cron (/api/cron/process-scheduled-service-changes) will promote them on targetEffectiveDate.
          const scheduledPayload = {
            services: editServices,
            monthlyValue: calculatedNewMRR,
            mrr: calculatedNewMRR,
            effectiveDate: targetEffectiveDate,
            requestedAt: processedAt,
            processedBy: userDisplayName,
            notes: serviceChangeNotes,
            mrrDelta: calculatedDelta,
            originalMRR: effectiveBaselineMRR,
          };

          const updates: any = {
            scheduledServiceChange: scheduledPayload,
            serviceChangeRequested: false,
            customerStatus: 'Won',
            updatedAt: processedAt,
          };

          if (compSnap.exists()) {
            await updateDoc(compRef, updates);
          }
          if (leadSnap.exists()) {
            await updateDoc(leadRef, updates);
          }

          // Update cs_requests document
          await updateDoc(doc(firestore, 'cs_requests', selectedRequest.id), {
            status: 'Service Change Processed',
            cancellationType: selectedCancellationType,
            processCommission,
            isEligibleForCommission: processCommission,
            updatedServices: editServices,
            originalMRR: effectiveBaselineMRR,
            newMRR: calculatedNewMRR,
            savedMRR: calculatedNewMRR,
            mrrDelta: calculatedDelta,
            effectiveDate: targetEffectiveDate,
            isScheduledFuture: true,
            serviceRateChanged: changeAnalysis.rateChanged,
            serviceFrequencyChanged: changeAnalysis.freqChanged,
            serviceAdded: changeAnalysis.added,
            serviceDeleted: changeAnalysis.deleted,
            ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
            notes: `${serviceChangeNotes ? `${selectedRequest.notes || ''}\n[Scheduled for ${targetEffectiveDate}]: ${serviceChangeNotes}` : (selectedRequest.notes || '')}${fuelNoteSuffix}`.trim(),
            processedBy: userDisplayName,
            processedAt,
          });

          authFetch('/api/accounts-enquiries/sync-cs-outcome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              leadId: selectedRequest.leadId,
              csRequestDocId: selectedRequest.id,
              outcome: 'service_change',
              actor: userDisplayName,
              previousMrr: effectiveBaselineMRR,
              newMrr: calculatedNewMRR,
              serviceChangeSummary: `Scheduled for ${targetEffectiveDate}: MRR $${effectiveBaselineMRR.toFixed(2)} -> $${calculatedNewMRR.toFixed(2)}`,
              notes: serviceChangeNotes || undefined,
              ...(parsedFuelSurchargeRate !== undefined
                ? { finalSurchargeRate: parsedFuelSurchargeRate }
                : {}),
            }),
          }).catch(() => {});

          if (parsedFuelSurchargeRate !== undefined) {
            await applyFuelSurchargeAndNotifyIt({
              req: selectedRequest,
              rate: parsedFuelSurchargeRate,
              effectiveDate: targetEffectiveDate,
              requestType: 'change_of_service',
              notes: serviceChangeNotes || undefined,
              userDisplayName,
            });
          }

          // Log activity
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: `Change of Service Request processed by ${userDisplayName}.\nType: ${selectedCancellationType}${processCommission ? ' | Commission: Yes (Tracked)' : ''}\nEffective Date: ${targetEffectiveDate} (Future Scheduled Transition).\nCurrent services and MRR ($${effectiveBaselineMRR.toFixed(2)}/mo) remain active today.\nRates will automatically transition on ${targetEffectiveDate} to new MRR: $${calculatedNewMRR.toFixed(2)} (${deltaFormatted}/mo).${parsedFuelSurchargeRate !== undefined ? `\nNew Fuel Surcharge Rate: ${parsedFuelSurchargeRate}% (Applied to P+ & NetSuite; IT notified).` : ''}`,
            author: userDisplayName,
          }, compSnap.exists() ? 'companies' : 'leads');

          const sanitizedTo = emailTo.split(',').map(e => e.trim()).filter(Boolean).join(', ');
          const sanitizedCc = emailCc.split(',').map(e => e.trim()).filter(Boolean).join(', ');

          toast({
            title: 'Service Change Scheduled for Future',
            description: `Rates and MRR ($${calculatedNewMRR.toFixed(2)}/mo) will take effect automatically on ${targetEffectiveDate}. Current MRR ($${effectiveBaselineMRR.toFixed(2)}/mo) remains active until then.${sendNotificationEmail && sanitizedTo ? ` Notification sent to ${sanitizedTo}.` : ''}${parsedFuelSurchargeRate !== undefined ? ` Fuel surcharge updated to ${parsedFuelSurchargeRate}%.` : ''}`,
          });

          if (sendNotificationEmail && sanitizedTo) {
            authFetch('/api/notifications/email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'service_change_outcome',
                payload: {
                  outcome: 'Service Change',
                  leadId: selectedRequest.leadId,
                  companyName: selectedRequest.companyName,
                  services: editServices,
                  originalMRR: effectiveBaselineMRR,
                  newMRR: calculatedNewMRR,
                  mrrDelta: calculatedDelta,
                  serviceChangeNotes,
                  effectiveDate: targetEffectiveDate,
                  isFutureDated: true,
                  processedBy: userDisplayName,
                  processedByEmail: userProfile?.email || '',
                  customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                  customTo: sanitizedTo,
                  customCc: sanitizedCc,
                }
              })
            })
              .then(res => res.json())
              .then(data => {
                if (data && !data.success) {
                  console.warn('[CS Requests] Future-dated service change email notification failed:', data.reason || data.error);
                  toast({
                    title: 'Email Delivery Warning',
                    description: `Scheduled service change saved, but notification email failed: ${data.reason || 'Unknown error'}`,
                    variant: 'destructive',
                  });
                }
              })
              .catch(err => {
                console.warn('[CS Requests] Future-dated service change email fetch error:', err);
              });
          }
        } else {
          // Immediate or Back-Dated: Update live services, rates, and MRR immediately.
          const previousHistory = existingData?.serviceHistory || [];
          const historyRecord = {
            services: originalServices,
            replacedAt: processedAt,
            replacedBy: userDisplayName,
            reason: serviceChangeNotes ? `Service Change: ${serviceChangeNotes}` : 'Change of Service completed in CS Requests',
            source: 'Direct Staff Adjustment (No SF Sent)',
            previousMRR: effectiveBaselineMRR,
            newMRR: calculatedNewMRR,
            mrrDelta: calculatedDelta,
            effectiveDate: targetEffectiveDate,
          };

          const updates: any = {
            services: editServices,
            monthlyValue: calculatedNewMRR,
            mrr: calculatedNewMRR,
            estimatedMrr: calculatedNewMRR,
            serviceChangeRequested: false,
            scheduledServiceChange: null,
            lastServiceChangeDate: processedAt,
            customerStatus: 'Won',
            serviceHistory: [historyRecord, ...previousHistory],
            updatedAt: processedAt,
          };

          if (compSnap.exists()) {
            await updateDoc(compRef, updates);
          }
          if (leadSnap.exists()) {
            await updateDoc(leadRef, updates);
          }

          // Update cs_requests document
          await updateDoc(doc(firestore, 'cs_requests', selectedRequest.id), {
            status: 'Service Change Processed',
            cancellationType: selectedCancellationType,
            processCommission,
            isEligibleForCommission: processCommission,
            updatedServices: editServices,
            originalMRR: effectiveBaselineMRR,
            newMRR: calculatedNewMRR,
            savedMRR: calculatedNewMRR,
            mrrDelta: calculatedDelta,
            effectiveDate: targetEffectiveDate,
            isScheduledFuture: false,
            serviceRateChanged: changeAnalysis.rateChanged,
            serviceFrequencyChanged: changeAnalysis.freqChanged,
            serviceAdded: changeAnalysis.added,
            serviceDeleted: changeAnalysis.deleted,
            ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
            notes: `${serviceChangeNotes ? `${selectedRequest.notes || ''}\n[Resolution]: ${serviceChangeNotes}` : (selectedRequest.notes || '')}${fuelNoteSuffix}`.trim(),
            processedBy: userDisplayName,
            processedAt,
          });

          authFetch('/api/accounts-enquiries/sync-cs-outcome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              leadId: selectedRequest.leadId,
              csRequestDocId: selectedRequest.id,
              outcome: 'service_change',
              actor: userDisplayName,
              previousMrr: effectiveBaselineMRR,
              newMrr: calculatedNewMRR,
              serviceChangeSummary: `Effective ${targetEffectiveDate}: MRR $${effectiveBaselineMRR.toFixed(2)} -> $${calculatedNewMRR.toFixed(2)}`,
              notes: serviceChangeNotes || undefined,
              ...(parsedFuelSurchargeRate !== undefined
                ? { finalSurchargeRate: parsedFuelSurchargeRate }
                : {}),
            }),
          }).catch(() => {});

          if (parsedFuelSurchargeRate !== undefined) {
            await applyFuelSurchargeAndNotifyIt({
              req: selectedRequest,
              rate: parsedFuelSurchargeRate,
              effectiveDate: targetEffectiveDate,
              requestType: 'change_of_service',
              notes: serviceChangeNotes || undefined,
              userDisplayName,
            });
          }

          // Log activity
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: `Change of Service Request completed by ${userDisplayName}.\nType: ${selectedCancellationType}${processCommission ? ' | Commission: Yes (Tracked)' : ''}\nEffective Date: ${targetEffectiveDate} (${targetEffectiveDate < todayStr ? 'Back-Dated' : 'Today'} - Applied Immediately).\nMRR updated: $${effectiveBaselineMRR.toFixed(2)} → $${calculatedNewMRR.toFixed(2)} (${deltaFormatted}/mo).\nActive services count: ${editServices.length}${parsedFuelSurchargeRate !== undefined ? `\nNew Fuel Surcharge Rate: ${parsedFuelSurchargeRate}% (Applied to P+ & NetSuite; IT notified).` : ''}`,
            author: userDisplayName,
          }, compSnap.exists() ? 'companies' : 'leads');

          const sanitizedTo = emailTo.split(',').map(e => e.trim()).filter(Boolean).join(', ');
          const sanitizedCc = emailCc.split(',').map(e => e.trim()).filter(Boolean).join(', ');

          toast({
            title: 'Service Change Processed',
            description: `Services and MRR ($${calculatedNewMRR.toFixed(2)}/mo) updated immediately (Effective: ${targetEffectiveDate}).${sendNotificationEmail && sanitizedTo ? ` Notification sent to ${sanitizedTo}.` : ''}${parsedFuelSurchargeRate !== undefined ? ` Fuel surcharge updated to ${parsedFuelSurchargeRate}%.` : ''}`,
          });

          // Trigger automated Service Change Email Notification if enabled
          if (sendNotificationEmail && sanitizedTo) {
            authFetch('/api/notifications/email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'service_change_outcome',
                payload: {
                  outcome: 'Service Change',
                  leadId: selectedRequest.leadId,
                  companyName: selectedRequest.companyName,
                  services: editServices,
                  originalMRR: effectiveBaselineMRR,
                  newMRR: calculatedNewMRR,
                  mrrDelta: calculatedDelta,
                  serviceChangeNotes,
                  effectiveDate: targetEffectiveDate,
                  isFutureDated,
                  processedBy: userDisplayName,
                  processedByEmail: userProfile?.email || '',
                  customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                  customTo: sanitizedTo,
                  customCc: sanitizedCc,
                }
              })
            })
              .then(res => res.json())
              .then(data => {
                if (data && !data.success) {
                  console.warn('[CS Requests] Email notification failed:', data.reason || data.error);
                  toast({
                    title: 'Email Delivery Warning',
                    description: `Service change applied, but notification email failed: ${data.reason || 'Unknown error'}`,
                    variant: 'destructive',
                  });
                }
              })
              .catch(emailErr => console.error("[CS Requests] Error sending service change email:", emailErr));
          }
        }
      } else {
        // Dismiss / Cancel request
        await updateDoc(doc(firestore, 'cs_requests', selectedRequest.id), {
          status: 'Cancelled',
          cancellationType: selectedCancellationType,
          notes: serviceChangeNotes ? `${selectedRequest.notes || ''}\n[Dismissed]: ${serviceChangeNotes}` : (selectedRequest.notes || ''),
          processedBy: userDisplayName,
          processedAt,
        });

        const compRef = doc(firestore, 'companies', selectedRequest.leadId);
        const leadRef = doc(firestore, 'leads', selectedRequest.leadId);
        const [compSnap, leadSnap] = await Promise.all([
          getDoc(compRef),
          getDoc(leadRef)
        ]);

        if (compSnap.exists()) {
          const compData = compSnap.data();
          const compUpdates: any = { serviceChangeRequested: false };
          if (compData?.customerStatus === 'Service Change Requested') {
            compUpdates.customerStatus = 'Signed';
          }
          if (compData?.status === 'Service Change Requested') {
            compUpdates.status = 'Signed';
          }
          await updateDoc(compRef, compUpdates);
        }
        if (leadSnap.exists()) {
          const leadData = leadSnap.data();
          const leadUpdates: any = { serviceChangeRequested: false };
          if (leadData?.customerStatus === 'Service Change Requested') {
            leadUpdates.customerStatus = 'Signed';
          }
          if (leadData?.status === 'Service Change Requested') {
            leadUpdates.status = 'Signed';
          }
          await updateDoc(leadRef, leadUpdates);
        }

        toast({
          title: 'Request Dismissed',
          description: `Service change request marked as cancelled.`,
        });
      }

      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error('[CS Requests Dashboard] Error processing service change:', e);
      toast({
        title: 'Error',
        description: 'Failed to update request.',
        variant: 'destructive'
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Process Cancellation (Save or True Cancel)
  const handleProcessCancellation = async () => {
    if (!selectedRequest) return;

    if (processMode === 'cancel') {
      if (!selectedThemeId || !selectedWhyId || !selectedReasonId) {
        toast({
          variant: 'destructive',
          title: 'Theme, Why & Reason Required',
          description: 'You must select a Theme, Why (Category), and Reason to process the cancellation.',
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const effectiveSavedDate = cancelSavedDate || new Date().toISOString().substring(0, 10);
      const processedAt = cancelSavedDate ? new Date(`${cancelSavedDate}T12:00:00`).toISOString() : new Date().toISOString();

      if (processMode === 'save') {
        const parsedFuel = parseOptionalFuelSurchargeRate();
        if (!parsedFuel.valid) {
          setSubmitting(false);
          return;
        }
        const parsedFuelSurchargeRate = parsedFuel.rate;

        if (['Change Frequency & Update Price', 'Keep Frequency & Update Price', 'Remove Specific Service Item'].includes(cancelSaveStrategy)) {
          if (retentionAcceptanceMode === 'electronic_scf') {
            // If strategy involves service/rate changes and electronic SCF is requested, route user to Resell quote process
            setSubmitting(false);
            await handleOpenResellDialog();
            return;
          }
        }

        let updatedProofAttachments = [...proofAttachments];
        let uploadedDocUrl = '';

        if (retentionAcceptanceMode === 'offline_upload') {
          if (!acceptanceFile) {
            toast({
              variant: 'destructive',
              title: 'Acceptance Document Required',
              description: 'Please upload the customer\'s email acceptance or signed manual SCF document.',
            });
            setSubmitting(false);
            return;
          }

          if (!retentionSignerName.trim()) {
            toast({
              variant: 'destructive',
              title: 'Confirmed By Name Required',
              description: 'Please enter the name of the customer contact who confirmed the agreement.',
            });
            setSubmitting(false);
            return;
          }

          if (!complianceAffirmed) {
            toast({
              variant: 'destructive',
              title: 'Authorization Affirmation Required',
              description: 'Please check the box confirming customer authorization.',
            });
            setSubmitting(false);
            return;
          }

          try {
            // Upload to Firebase Storage
            const cleanFileName = acceptanceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            const storagePath = `scf_documents/${selectedRequest.leadId}_retention_${Date.now()}_${cleanFileName}`;
            const storageRef = ref(storage, storagePath);
            await uploadBytes(storageRef, acceptanceFile);
            uploadedDocUrl = await getDownloadURL(storageRef);
          } catch (storageErr) {
            console.warn('[Retention Upload] Storage upload fallback to base64:', storageErr);
            uploadedDocUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(acceptanceFile);
            });
          }

          updatedProofAttachments.push({
            name: acceptanceFile.name,
            url: uploadedDocUrl,
            size: acceptanceFile.size,
            type: retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF',
            uploadedAt: processedAt
          });

          // Call Server Action to register manual SCF and accept terms
          try {
            await uploadAndAcceptManualScfAction({
              leadId: selectedRequest.leadId,
              pdfUrl: uploadedDocUrl,
              pdfName: acceptanceFile.name,
              acceptedAt: retentionAcceptedDate ? new Date(`${retentionAcceptedDate}T12:00:00`).toISOString() : processedAt,
              signerName: retentionSignerName.trim(),
              signerEmail: retentionSignerEmail.trim(),
              uploaderName: userDisplayName,
              uploaderEmail: userProfile?.email || '',
              uploaderUid: userProfile?.uid || '',
              notes: retentionExcerptNotes ? `[Acceptance Excerpt]: ${retentionExcerptNotes}` : cancelNotes,
              acceptanceType: retentionAcceptanceType,
              services: editServices,
              effectiveDate: retentionEffectiveDate || effectiveSavedDate,
              retentionStrategy: cancelSaveStrategy,
              isRetention: true
            });
          } catch (scfActionErr) {
            console.warn('[CS Requests] Error in uploadAndAcceptManualScfAction:', scfActionErr);
          }
        }

        const combinedNotes = [
          cancelNotes ? `Notes: ${cancelNotes}` : '',
          parsedFuelSurchargeRate !== undefined ? `[Agreed Fuel Surcharge Rate]: ${parsedFuelSurchargeRate}% (IT notified to update P+ profile)` : '',
          retentionExcerptNotes ? `[Customer Acceptance Excerpt]: ${retentionExcerptNotes}` : '',
          retentionAcceptanceMode === 'offline_upload'
            ? `[Verification]: Verified via ${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF'} from ${retentionSignerName}${retentionSignerEmail ? ` (${retentionSignerEmail})` : ''} on ${retentionAcceptedDate || effectiveSavedDate}.`
            : ''
        ].filter(Boolean).join('\n');

        // Mark as Saved (cs_requests document)
        await updateDoc(doc(firestore, 'cs_requests', selectedRequest.id), {
          status: 'Saved',
          cancellationType: selectedCancellationType,
          processCommission,
          isEligibleForCommission: processCommission,
          isReductionTurnedCancellation: processCommission,
          saveStrategy: cancelSaveStrategy,
          savedDate: effectiveSavedDate,
          effectiveDate: retentionEffectiveDate || effectiveSavedDate,
          acceptanceMethod: retentionAcceptanceMode === 'offline_upload' ? retentionAcceptanceType : 'electronic_scf',
          updatedServices: editServices,
          ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
          notes: combinedNotes,
          attachments: updatedProofAttachments,
          processedBy: userDisplayName,
          processedAt
        });

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: selectedRequest.leadId,
            csRequestDocId: selectedRequest.id,
            outcome: 'saved',
            actor: userDisplayName,
            notes: combinedNotes || undefined,
            ...(parsedFuelSurchargeRate !== undefined
              ? { finalSurchargeRate: parsedFuelSurchargeRate }
              : {}),
          }),
        }).catch(() => {});

        // Update cancellations collection if exists
        await syncMirroredCancellation(selectedRequest, {
          status: 'Saved',
          cancellationType: selectedCancellationType,
          processCommission,
          isEligibleForCommission: processCommission,
          isReductionTurnedCancellation: processCommission,
          saveStrategy: cancelSaveStrategy,
          savedDate: effectiveSavedDate,
          effectiveDate: retentionEffectiveDate || effectiveSavedDate,
          acceptanceMethod: retentionAcceptanceMode === 'offline_upload' ? retentionAcceptanceType : 'electronic_scf',
          updatedServices: editServices,
          ...(parsedFuelSurchargeRate !== undefined ? { newFuelSurchargeRate: parsedFuelSurchargeRate } : {}),
          notes: combinedNotes,
          attachments: updatedProofAttachments,
          processedBy: userDisplayName,
          processedAt
        });

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: selectedRequest.leadId,
            csRequestDocId: selectedRequest.id,
            outcome: 'saved',
            actor: userDisplayName,
            notes: combinedNotes || undefined,
            ...(parsedFuelSurchargeRate !== undefined
              ? { finalSurchargeRate: parsedFuelSurchargeRate }
              : {}),
          }),
        }).catch(() => {});

        // Update lead/company services & status in both collections if present
        const saveCompRef = doc(firestore, 'companies', selectedRequest.leadId);
        const saveLeadRef = doc(firestore, 'leads', selectedRequest.leadId);
        const [saveCompSnap, saveLeadSnap] = await Promise.all([
          getDoc(saveCompRef),
          getDoc(saveLeadRef)
        ]);

        const saveUpdates: any = {
          ...CLEAR_CANCELLATION_FIELDS,
          services: editServices,
          serviceChangeRequested: false,
          customerStatus: 'Won',
          bucket: 'customer_success',
        };

        if (retentionAcceptanceMode === 'offline_upload' && uploadedDocUrl) {
          saveUpdates.scfAcceptedAt = processedAt;
          saveUpdates.scfStatus = 'Accepted';
          saveUpdates.manualScfUploaded = true;
          saveUpdates.manualScfUrl = uploadedDocUrl;
          saveUpdates.manualScfName = acceptanceFile?.name || 'Customer_Acceptance.pdf';
          saveUpdates.manualScfAcceptedDate = retentionAcceptedDate ? new Date(`${retentionAcceptedDate}T12:00:00`).toISOString() : processedAt;
          saveUpdates.termsAccepted = true;
          saveUpdates.termsAcceptedAt = processedAt;
        }

        const activityNote = `Customer Saved from Cancellation (Strategy: ${cancelSaveStrategy}). Type: ${selectedCancellationType}${processCommission ? ' | Commission: Yes (Tracked)' : ''}.${parsedFuelSurchargeRate !== undefined ? ` New Fuel Surcharge Rate: ${parsedFuelSurchargeRate}% (MailPlus IT notified).` : ''
          }${retentionAcceptanceMode === 'offline_upload'
            ? ` Acceptance verified via ${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF'} from ${retentionSignerName}${retentionSignerEmail ? ` (${retentionSignerEmail})` : ''} on ${retentionAcceptedDate || effectiveSavedDate}.${acceptanceFile ? ` Document: ${acceptanceFile.name}.` : ''}`
            : ''
          }${retentionExcerptNotes ? ` Excerpt: "${retentionExcerptNotes}".` : ''}${cancelNotes ? ` Notes: ${cancelNotes}` : ''}`;

        if (saveCompSnap.exists()) {
          await updateDoc(saveCompRef, saveUpdates);
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: activityNote,
            author: userDisplayName,
          }, 'companies');
        }

        if (saveLeadSnap.exists()) {
          await updateDoc(saveLeadRef, saveUpdates);
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: activityNote,
            author: userDisplayName,
          }, 'leads');
        }

        // Trigger automated Franchisee Email Notification (Saved)
        const sanitizedTo = emailTo.split(',').map(e => e.trim()).filter(Boolean).join(', ');
        const sanitizedCc = emailCc.split(',').map(e => e.trim()).filter(Boolean).join(', ');

        if (sendNotificationEmail && sanitizedTo) {
          const emailNotes = `${cancelNotes ? cancelNotes + '\n' : ''}${retentionAcceptanceMode === 'offline_upload'
              ? `[Customer Acceptance On File]: Verified via ${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF'} from ${retentionSignerName} on ${retentionAcceptedDate || effectiveSavedDate}.`
              : ''
            }`;

          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'franchisee_cancellation_outcome',
              payload: {
                outcome: 'Saved',
                leadId: selectedRequest.leadId,
                companyName: selectedRequest.companyName,
                saveStrategy: cancelSaveStrategy,
                savedDate: effectiveSavedDate,
                services: editServices,
                saveNotes: emailNotes,
                processedBy: userDisplayName,
                processedByEmail: userProfile?.email || '',
                customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                customTo: sanitizedTo,
                customCc: sanitizedCc,
              }
            })
          })
            .then(res => res.json())
            .then(data => {
              if (data && !data.success) {
                console.warn('[CS Requests] Email notification failed:', data.reason || data.error);
                toast({
                  title: 'Email Delivery Warning',
                  description: `Customer marked as Saved, but notification email failed: ${data.reason || 'Unknown error'}`,
                  variant: 'destructive',
                });
              }
            })
            .catch(emailErr => console.error("[CS Requests] Error sending franchisee save email:", emailErr));
        }

        // Apply fuel surcharge rate to ProspectPlus & NetSuite and notify MailPlus IT
        if (parsedFuelSurchargeRate !== undefined) {
          await applyFuelSurchargeAndNotifyIt({
            req: selectedRequest,
            rate: parsedFuelSurchargeRate,
            effectiveDate: retentionEffectiveDate || effectiveSavedDate,
            requestType: 'cancellation',
            saveStrategy: cancelSaveStrategy,
            notes: cancelNotes || retentionExcerptNotes || undefined,
            userDisplayName,
          });
        }

        toast({
          title: 'Customer Saved',
          description: `${selectedRequest.companyName} marked as Saved!${sendNotificationEmail && sanitizedTo ? ` Notification sent to ${sanitizedTo}.` : ''}${parsedFuelSurchargeRate !== undefined ? ` IT notified of ${parsedFuelSurchargeRate}% fuel surcharge.` : ''}`,
        });
      } else {
        // Resolve Theme, Why, and Reason details
        const activeThemes = getMergedCancellationHierarchy(cancellationThemes);
        const selectedThemeObj = activeThemes.find(t => String(t.id) === String(selectedThemeId));
        const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => String(w.id) === String(selectedWhyId));
        const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => String(r.id) === String(selectedReasonId));

        const themeName = selectedThemeObj?.name || selectedRequest.cancellationTheme || '';
        const whyName = selectedWhyObj?.name || (selectedRequest as any).cancellationWhy || (selectedRequest as any).cancellationCategory || '';
        const reasonName = selectedReasonObj?.name || selectedRequest.cancellationReason || 'Other';

        // Customer Service Cancellation
        await updateDoc(doc(firestore, 'cs_requests', selectedRequest.id), {
          status: 'Cancelled',
          cancellationType: selectedCancellationType,
          cancelledByFranchisee: selectedCancellationType === 'Franchisee',
          isFranchiseeCancelled: selectedCancellationType === 'Franchisee',
          trueServiceCancellationDate: trueCancellationDate,
          cancellationTheme: themeName,
          cancellationThemeId: selectedThemeId,
          cancellationWhy: whyName,
          cancellationWhyId: selectedWhyId,
          cancellationReason: reasonName,
          cancellationReasonId: selectedReasonId,
          notes: cancelNotes,
          attachments: proofAttachments,
          processedBy: userDisplayName,
          processedAt
        });

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: selectedRequest.leadId,
            csRequestDocId: selectedRequest.id,
            outcome: 'cancelled',
            actor: userDisplayName,
            notes: cancelNotes || undefined,
          }),
        }).catch(() => {});

        await syncMirroredCancellation(selectedRequest, {
          status: 'Cancelled',
          cancellationType: selectedCancellationType,
          cancelledByFranchisee: selectedCancellationType === 'Franchisee',
          isFranchiseeCancelled: selectedCancellationType === 'Franchisee',
          trueServiceCancellationDate: trueCancellationDate,
          cancellationTheme: themeName,
          cancellationThemeId: selectedThemeId,
          cancellationWhy: whyName,
          cancellationWhyId: selectedWhyId,
          cancellationReason: reasonName,
          cancellationReasonId: selectedReasonId,
          notes: cancelNotes,
          attachments: proofAttachments,
          processedBy: userDisplayName,
          processedAt
        });

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: selectedRequest.leadId,
            csRequestDocId: selectedRequest.id,
            outcome: 'cancelled',
            actor: userDisplayName,
            notes: cancelNotes || undefined,
          }),
        }).catch(() => {});

        // Update lead/company doc in both collections if present
        const cancelCompRef = doc(firestore, 'companies', selectedRequest.leadId);
        const cancelLeadRef = doc(firestore, 'leads', selectedRequest.leadId);
        const [cancelCompSnap, cancelLeadSnap] = await Promise.all([
          getDoc(cancelCompRef),
          getDoc(cancelLeadRef)
        ]);

        const leadData = (cancelCompSnap.exists() ? cancelCompSnap.data() : cancelLeadSnap.data()) || {};
        const todayStr = new Date().toISOString().substring(0, 10);
        const normalizedCancelDate = String(trueCancellationDate || selectedRequest.cancellationDate || todayStr).trim().substring(0, 10);
        const isFutureCancellation = Boolean(normalizedCancelDate && normalizedCancelDate > todayStr);
        const resolvedNsId = String(
          selectedRequest.netsuiteId ||
          leadData?.netsuiteId ||
          leadData?.internalid ||
          leadData?.internalId ||
          (/^\d+$/.test(String(selectedRequest.leadId).trim()) ? String(selectedRequest.leadId).trim() : '')
        ).trim();

        const cancelUpdates: Record<string, any> = {
          ...(isFutureCancellation
            ? {
              scheduledCancellation: {
                cancellationDate: normalizedCancelDate,
                netsuiteId: resolvedNsId,
                companyName: selectedRequest.companyName,
                linkedSalesRep: leadData?.salesRepAssigned || leadData?.accountManagerAssigned || 'Unassigned',
                cancellationType: selectedCancellationType,
                cancelledByFranchisee: selectedCancellationType === 'Franchisee',
                isFranchiseeCancelled: selectedCancellationType === 'Franchisee',
                cancellationTheme: themeName,
                cancellationThemeId: selectedThemeId,
                cancellationCategory: whyName,
                cancellationWhyId: selectedWhyId,
                cancellationReason: reasonName,
                cancellationReasonId: selectedReasonId,
                notes: cancelNotes,
                processedBy: userDisplayName,
                processedAt,
              },
            }
            : {
              customerStatus: 'Lost Customer',
              netsuiteLeadStatus: 'Customer - Lost',
              status: 'Lost Customer',
              scheduledCancellation: null,
            }),
          cancellationRequested: false,
          serviceChangeRequested: false,
          cancellationdate: trueCancellationDate,
          cancellationDate: trueCancellationDate,
          cancellationProcessedAt: processedAt,
          cancellationProcessedBy: userDisplayName,
          serviceCancelledOnDate: processedAt,
          serviceCancelledBy: userDisplayName,
          cancellationType: selectedCancellationType,
          cancelledByFranchisee: selectedCancellationType === 'Franchisee',
          isFranchiseeCancelled: selectedCancellationType === 'Franchisee',
          cancellationTheme: themeName,
          cancellationThemeId: selectedThemeId,
          cancellationCategory: whyName,
          cancellationWhyId: selectedWhyId,
          cancellationReason: reasonName,
          cancellationReasonId: selectedReasonId,
        };

        const activityNotes = isFutureCancellation
          ? `Customer Cancellation processed & scheduled for ${trueCancellationDate} (customer will be marked as Lost Customer and deactivated in MailPlus on ${trueCancellationDate}). Type: ${selectedCancellationType} | Stop Date: ${trueCancellationDate}.\nTheme: ${themeName} | Why: ${whyName} | Reason: ${reasonName}.${proofAttachments.length > 0 ? `\nProof Attachments: ${proofAttachments.length} document(s).` : ''}${cancelNotes ? `\nNotes: ${cancelNotes}` : ''}`
          : `Customer Cancellation processed. Type: ${selectedCancellationType} | Stop Date: ${trueCancellationDate}.\nTheme: ${themeName} | Why: ${whyName} | Reason: ${reasonName}.${proofAttachments.length > 0 ? `\nProof Attachments: ${proofAttachments.length} document(s).` : ''}${cancelNotes ? `\nNotes: ${cancelNotes}` : ''}`;

        if (cancelCompSnap.exists()) {
          await updateDoc(cancelCompRef, cancelUpdates);
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: activityNotes,
            author: userDisplayName,
          }, 'companies');
        }

        if (cancelLeadSnap.exists()) {
          await updateDoc(cancelLeadRef, cancelUpdates);
          await logActivity(selectedRequest.leadId, {
            type: 'Update',
            date: processedAt,
            notes: activityNotes,
            author: userDisplayName,
          }, 'leads');
        }

        if (!isFutureCancellation) {
          // Deactivate customer in MailPlus (PUT /api/v1/general/customers/deactivate_customer?ns_id=)
          await deactivateMailPlusCustomerForLead(
            selectedRequest.leadId,
            resolvedNsId || undefined,
            userDisplayName
          );

          // Deactivate LocalMile access if applicable
          await deactivateLocalMileAccessForLead(selectedRequest.leadId, undefined, cancelCompSnap.exists() ? 'companies' : 'leads');

          // Call NetSuite outcome sync with Customer - Lost outcome (Script 2514)
          try {
            const nsRes = await sendFieldSalesOutcomeToNetSuite({
              leadId: selectedRequest.leadId,
              outcome: "Customer - Lost",
              linkedSalesRep: leadData?.salesRepAssigned || leadData?.accountManagerAssigned || 'Unassigned',
              processedBy: userDisplayName,
              cancellationTheme: themeName,
              cancellationThemeId: selectedThemeId,
              cancellationWhy: whyName,
              cancellationWhyId: selectedWhyId,
              cancellationReason: reasonName,
              cancellationReasonId: selectedReasonId,
              cancellationDate: trueCancellationDate,
              cancellationNotes: cancelNotes,
            });

            if (nsRes.success) {
              const syncUpdates = {
                netsuiteLeadStatus: 'Customer - Lost',
                syncedWithNetSuite: true,
                lastSyncedWithNetSuite: new Date().toISOString()
              };
              if (cancelCompSnap.exists()) await updateDoc(cancelCompRef, syncUpdates);
              if (cancelLeadSnap.exists()) await updateDoc(cancelLeadRef, syncUpdates);
            }
          } catch (nsErr) {
            console.error("[CS Requests] NetSuite outcome sync failed during true cancellation:", nsErr);
          }

          // Trigger LPO cancellation cascade (child cancellation & LPO.Plus access disabling)
          try {
            await fetch('/api/companies/cancel-cascade', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                leadId: selectedRequest.leadId,
                companyName: selectedRequest.companyName,
                cancellationReason: reasonName,
                cancelledBy: userDisplayName
              })
            });
          } catch (cascadeErr) {
            console.error("[CS Requests] Error triggering LPO cancellation cascade:", cascadeErr);
          }
        }

        // Trigger automated Franchisee Email Notification (Cancelled)
        const sanitizedTo = emailTo.split(',').map(e => e.trim()).filter(Boolean).join(', ');
        const sanitizedCc = emailCc.split(',').map(e => e.trim()).filter(Boolean).join(', ');

        if (sendNotificationEmail && sanitizedTo) {
          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'franchisee_cancellation_outcome',
              payload: {
                outcome: 'Cancelled',
                leadId: selectedRequest.leadId,
                companyName: selectedRequest.companyName,
                cancellationTheme: themeName,
                cancellationWhy: whyName,
                cancellationReason: reasonName,
                cancellationDate: trueCancellationDate,
                trueServiceCancellationDate: trueCancellationDate,
                cancellationNotes: cancelNotes,
                processedBy: userDisplayName,
                processedByEmail: userProfile?.email || '',
                customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                customTo: sanitizedTo,
                customCc: sanitizedCc,
              }
            })
          })
            .then(res => res.json())
            .then(data => {
              if (data && !data.success) {
                console.warn('[CS Requests] Email notification failed:', data.reason || data.error);
                toast({
                  title: 'Email Delivery Warning',
                  description: `Cancellation recorded, but notification email failed: ${data.reason || 'Unknown error'}`,
                  variant: 'destructive',
                });
              }
            })
            .catch(emailErr => console.error("[CS Requests] Error sending franchisee cancel email:", emailErr));
        }

        toast({
          title: 'Cancellation Finalized',
          description: `Service cancellation recorded for ${selectedRequest.companyName}.${sendNotificationEmail && sanitizedTo ? ` Notification sent to ${sanitizedTo}.` : ''}`,
        });
      }

      setIsCancellingFromServiceChange(false);
      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error('[CS Requests Dashboard] Error processing cancellation:', e);
      toast({
        title: 'Error',
        description: 'Failed to update request.',
        variant: 'destructive'
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <FullScreenLoader message="Loading Customer Success requests..." />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 space-y-6">
      <div className="max-w-[1600px] mx-auto space-y-6">

        {/* Brand Executive Header */}
        <PageHeader
          eyebrow={
            stats.pending > 0 ? (
              <Badge className="bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs px-2.5 py-0.5 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />
                {stats.pending} Pending Action
              </Badge>
            ) : (
              <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs px-2.5 py-0.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                Queue Clear
              </Badge>
            )
          }
          title="Customer Success Requests"
          description="Triage, retain, and process incoming Service Change and Cancellation requests across client portals and account profiles."
          actions={
            <>
              <Button
                onClick={fetchRequests}
                variant="outline"
                size="sm"
                disabled={loading}
                className="h-9 bg-white border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold gap-1.5 text-xs cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#095c7b] ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh Queue
              </Button>

              <Button
                onClick={handleExportCSV}
                disabled={sortedRequests.length === 0}
                size="sm"
                className="h-9 bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold gap-1.5 text-xs shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export CSV ({sortedRequests.length})
              </Button>
            </>
          }
        />

        {/* Interactive KPI Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* Card 1: Total Requests */}
          <Card
            onClick={() => {
              setActiveTab('all');
              applyFilters((prev) => ({ ...prev, statusFilter: 'all' }));
            }}
            className={`cursor-pointer transition-all duration-200 border-l-4 border-l-slate-700 hover:shadow-md ${activeTab === 'all' && appliedFilters.statusFilter === 'all'
                ? 'bg-white ring-2 ring-[#095c7b] border-slate-300 shadow-sm'
                : 'bg-white/95 border-slate-200/90 shadow-2xs'
              }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Requests</span>
                <div className="p-2 bg-slate-100 rounded-lg text-slate-700">
                  <ListTodo className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-slate-900 tabular-nums">{stats.total}</h3>
                <span className="text-xs font-medium text-slate-500">All time</span>
              </div>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-slate-700 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: 'scaleX(1)' }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Pending Action */}
          <Card
            onClick={() => {
              applyFilters((prev) => ({
                ...prev,
                statusFilter: prev.statusFilter === 'Pending' ? 'all' : 'Pending',
              }));
            }}
            className={`cursor-pointer transition-all duration-200 border-l-4 border-l-amber-500 hover:shadow-md ${appliedFilters.statusFilter === 'Pending'
                ? 'bg-amber-50/40 ring-2 ring-amber-500 border-amber-300 shadow-sm'
                : 'bg-white/95 border-slate-200/90 shadow-2xs'
              }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Pending Action</span>
                <div className="p-2 bg-amber-100 text-amber-700 rounded-lg">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-amber-900 tabular-nums">{stats.pending}</h3>
                <span className="text-xs font-medium text-amber-700">Awaiting review</span>
              </div>
              <div className="w-full bg-amber-100/80 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-amber-500 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: `scaleX(${stats.total > 0 ? Math.min(100, Math.round((stats.pending / stats.total) * 100)) / 100 : 0})` }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 3: Change of Service */}
          <Card
            onClick={() => {
              setActiveTab(activeTab === 'change_of_service' ? 'all' : 'change_of_service');
            }}
            className={`cursor-pointer transition-all duration-200 border-l-4 border-l-[#095c7b] hover:shadow-md ${activeTab === 'change_of_service'
                ? 'bg-sky-50/50 ring-2 ring-[#095c7b] border-sky-300 shadow-sm'
                : 'bg-white/95 border-slate-200/90 shadow-2xs'
              }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#095c7b]">Service Changes</span>
                <div className="p-2 bg-sky-100 text-[#095c7b] rounded-lg">
                  <Wrench className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-[#095c7b] tabular-nums">{stats.serviceChanges}</h3>
                <span className="text-xs font-medium text-slate-500">{stats.serviceChangesProcessed} processed</span>
              </div>
              <div className="w-full bg-sky-100 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-[#095c7b] w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: `scaleX(${stats.total > 0 ? Math.min(100, Math.round((stats.serviceChanges / stats.total) * 100)) / 100 : 0})` }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 4: Cancellations */}
          <Card
            onClick={() => {
              setActiveTab(activeTab === 'cancellation' ? 'all' : 'cancellation');
            }}
            className={`cursor-pointer transition-all duration-200 border-l-4 border-l-rose-600 hover:shadow-md ${activeTab === 'cancellation'
                ? 'bg-rose-50/50 ring-2 ring-rose-600 border-rose-300 shadow-sm'
                : 'bg-white/95 border-slate-200/90 shadow-2xs'
              }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Cancellations</span>
                <div className="p-2 bg-rose-100 text-rose-600 rounded-lg">
                  <UserMinus className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-rose-800 tabular-nums">{stats.cancellations}</h3>
                <span className="text-xs font-medium text-slate-500">{stats.saved} retained</span>
              </div>
              <div className="w-full bg-rose-100 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-rose-600 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: `scaleX(${stats.total > 0 ? Math.min(100, Math.round((stats.cancellations / stats.total) * 100)) / 100 : 0})` }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 5: Resolution & Saves */}
          <Card
            onClick={() => {
              applyFilters((prev) => ({
                ...prev,
                statusFilter: prev.statusFilter === 'Completed' ? 'Pending' : 'Completed',
              }));
            }}
            className={`cursor-pointer transition-all duration-200 border-l-4 border-l-emerald-600 hover:shadow-md ${appliedFilters.statusFilter === 'Completed' || appliedFilters.statusFilter === 'Saved'
                ? 'bg-emerald-50/50 ring-2 ring-emerald-600 border-emerald-300 shadow-sm'
                : 'bg-white/95 border-slate-200/90 shadow-2xs'
              }`}
          >
            <CardContent className="p-4 flex flex-col justify-between h-full space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Resolved &amp; Saved</span>
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-2xl font-extrabold text-emerald-700 tabular-nums">{stats.resolved}</h3>
                <span className="text-xs font-semibold text-emerald-700">{stats.resolutionRate}% resolved</span>
              </div>
              <div className="w-full bg-emerald-100 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-600 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: `scaleX(${Math.min(100, Math.max(0, stats.resolutionRate)) / 100})` }}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Dedicated Filter Region Card */}
        <Card className="border-slate-200/90 bg-white/95 backdrop-blur-sm shadow-sm rounded-2xl">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Filter className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                Request Filters &amp; Scope
              </div>
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                onReset={handleResetFilters}
                isLoading={loading}
                showPendingHint
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
              {/* Search */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Search Requests
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <Input
                    placeholder="Company, ID, contact, reason..."
                    value={draftFilters.searchQuery}
                    onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="pl-8 pr-7 text-xs h-9 bg-white border-slate-200"
                    aria-label="Search CS requests"
                  />
                  {draftFilters.searchQuery && (
                    <button
                      type="button"
                      onClick={() => updateDraftFilter('searchQuery', '')}
                      aria-label="Clear search query"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              {/* Status Filter */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Request Status
                </label>
                <SearchableSelect
                  value={draftFilters.statusFilter}
                  onValueChange={(val) => updateDraftFilter('statusFilter', val)}
                  placeholder="All Statuses"
                  searchPlaceholder="Search statuses..."
                  options={[
                    { value: "all", label: "All Statuses" },
                    { value: "Pending", label: `Pending Action (${stats.pending})` },
                    { value: "Completed", label: `All Resolved (${stats.resolved})` },
                    { value: "Service Change Processed", label: "Service Change Processed" },
                    { value: "Saved", label: "Saved (Retained)" },
                    { value: "Cancelled", label: "Cancelled / Lost" },
                  ]}
                  triggerClassName="w-full text-xs h-9 bg-white border-slate-200 font-medium"
                />
              </div>

              {/* Classification Type Filter */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Classification Type
                </label>
                <SearchableSelect
                  value={draftFilters.typeFilter}
                  onValueChange={(val) => updateDraftFilter('typeFilter', val)}
                  placeholder="All Classifications"
                  searchPlaceholder="Search types..."
                  options={[
                    { value: "all", label: "All Classifications" },
                    { value: "Customer", label: "Customer" },
                    { value: "Franchisee", label: "Franchisee" },
                    { value: "Change of Entity", label: "Change of Entity" },
                    { value: "Relocation", label: "Relocation" },
                    { value: "Data Wash", label: "Data Wash" },
                  ]}
                  triggerClassName="w-full text-xs h-9 bg-white border-slate-200 font-medium"
                />
              </div>

              {/* Commission Impact Toggle */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  Commission Impact
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => updateDraftFilter('commissionOnly', !draftFilters.commissionOnly)}
                  className={`w-full h-9 text-xs font-medium justify-start gap-2 cursor-pointer ${draftFilters.commissionOnly
                      ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                >
                  <Award className={`w-3.5 h-3.5 ${draftFilters.commissionOnly ? 'text-amber-600' : 'text-slate-400'}`} aria-hidden="true" />
                  <span>{draftFilters.commissionOnly ? 'Commission Tracked Only' : 'All Commission Modes'}</span>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Requests Table Card */}
        <Card className="border-slate-200/90 bg-white/95 backdrop-blur-sm shadow-sm rounded-2xl overflow-hidden">
          <CardHeader className="p-4 sm:p-5 bg-slate-50/70 border-b border-slate-100 space-y-3">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
              {/* Navigation Sub-Tabs */}
              <Tabs
                value={activeTab}
                onValueChange={(val) => setActiveTab(val as any)}
                className="w-full lg:w-auto"
              >
                <TabsList className="bg-slate-200/75 p-1 rounded-xl h-auto inline-flex flex-wrap sm:flex-nowrap gap-1">
                  <TabsTrigger
                    value="all"
                    className="text-xs font-semibold px-3.5 py-1.5 rounded-lg whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white cursor-pointer"
                  >
                    All Requests ({stats.total})
                  </TabsTrigger>
                  <TabsTrigger
                    value="change_of_service"
                    className="text-xs font-semibold px-3.5 py-1.5 rounded-lg whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white cursor-pointer flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                    Service Changes ({stats.serviceChanges})
                  </TabsTrigger>
                  <TabsTrigger
                    value="cancellation"
                    className="text-xs font-semibold px-3.5 py-1.5 rounded-lg whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white cursor-pointer flex items-center gap-1.5"
                  >
                    <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                    Cancellations ({stats.cancellations})
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <span className="text-[11px] text-slate-400">
                Click any column header to sort • Click &quot;Process&quot; to action a request
              </span>
            </div>

            {/* Active Filter Summary Bar */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/60 text-xs text-slate-500">
              <span>
                Showing <strong className="text-slate-900 tabular-nums">{sortedRequests.length}</strong> of{' '}
                <strong className="text-slate-900 tabular-nums">{stats.total}</strong> requests
              </span>
              {appliedFilters.statusFilter !== 'all' && (
                <Badge variant="outline" className="bg-white text-slate-700 border-slate-300 text-[11px] font-semibold">
                  Status: {appliedFilters.statusFilter}
                </Badge>
              )}
              {appliedFilters.typeFilter !== 'all' && (
                <Badge variant="outline" className="bg-white text-slate-700 border-slate-300 text-[11px] font-semibold">
                  Type: {appliedFilters.typeFilter}
                </Badge>
              )}
              {appliedFilters.commissionOnly && (
                <Badge variant="outline" className="bg-amber-50 text-amber-900 border-amber-300 text-[11px] font-semibold">
                  Commission Tracked Only
                </Badge>
              )}
            </div>
          </CardHeader>

          {/* Requests Table */}
          <CardContent className="p-0">
            {loading ? (
              <div className="py-16 flex flex-col justify-center items-center gap-3">
                <Loader />
                <p className="text-xs font-medium text-slate-500">Loading Customer Success requests...</p>
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="py-16 text-center space-y-3 px-4">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <ListTodo className="w-6 h-6" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">No Matching CS Requests</h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    No requests match the current filter combination ({appliedFilters.statusFilter !== 'all' ? `Status: ${appliedFilters.statusFilter}` : 'All Statuses'}).
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {appliedFilters.statusFilter === 'Pending' && stats.total > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => applyFilters((prev) => ({ ...prev, statusFilter: 'all' }))}
                      className="text-xs font-semibold border-slate-300 cursor-pointer"
                    >
                      View All {stats.total} Requests
                    </Button>
                  )}
                  {hasActiveFilters && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleResetFilters}
                      className="text-xs font-semibold text-[#095c7b] hover:bg-sky-50 cursor-pointer"
                    >
                      Reset Filters
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table className="w-full">
                  <TableHeader className="bg-slate-50/95 border-b border-slate-200">
                    <TableRow className="hover:bg-transparent">
                      <SortableHeader field="requestedDate" currentField={sortField} direction={sortDirection} onSort={handleSort} className="pl-5">Requested</SortableHeader>
                      <SortableHeader field="companyName" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[240px]">Company &amp; Account</SortableHeader>
                      <SortableHeader field="unpaidBalance" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[155px]">Unpaid Invoices</SortableHeader>
                      <SortableHeader field="requestType" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[165px]">Request &amp; Class</SortableHeader>
                      <SortableHeader field="details" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[230px]">Reason &amp; Schedule</SortableHeader>
                      <SortableHeader field="estMRR" currentField={sortField} direction={sortDirection} onSort={handleSort} className="text-right min-w-[110px]">Est. MRR</SortableHeader>
                      <SortableHeader field="avgInvoice3m" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[190px]">3M Avg &amp; Last Inv</SortableHeader>
                      <SortableHeader field="accountManager" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[165px]">Account Manager</SortableHeader>
                      <SortableHeader field="contactPerson" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[200px]">Contact</SortableHeader>
                      <SortableHeader field="status" currentField={sortField} direction={sortDirection} onSort={handleSort} className="min-w-[120px]">Status</SortableHeader>
                      <TableHead className="px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-[#095c7b] text-right pr-5">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-slate-100/90">
                    {sortedRequests.map((req) => {
                      const isServiceChange = req.requestType === 'change_of_service';
                      const isPending = req.status === 'Pending';
                      const formattedDate = req.requestedDate
                        ? new Date(req.requestedDate).toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' })
                        : 'N/A';
                      const mrrInfo = getRequestMRRWithSource(req);
                      const estMRR = mrrInfo.amount;
                      const unpaidSummary = unpaidInvoicesMap[getRequestCompanyKey(req)];
                      const hasUnpaid = Boolean(unpaidSummary && unpaidSummary.unpaidCount > 0);
                      const hasOverdue = Boolean(unpaidSummary && unpaidSummary.overdueCount > 0);

                      return (
                        <TableRow
                          key={req.id}
                          className={`transition-colors ${isPending ? 'bg-amber-50/20 hover:bg-amber-50/40' : 'hover:bg-slate-50/80'
                            }`}
                        >

                          {/* Requested Date */}
                          <TableCell className="px-4 pl-5 py-4 align-top whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              {isPending && (
                                <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" title="Pending Action" aria-hidden="true" />
                              )}
                              <span className="text-xs font-semibold text-slate-800 tabular-nums">{formattedDate}</span>
                            </div>
                            {req.processedAt && (
                              <div className="text-[11px] font-normal text-slate-400 mt-1 tabular-nums">
                                Proc: {new Date(req.processedAt).toLocaleDateString('en-AU', { day: '2-digit', month: 'short' })}
                              </div>
                            )}
                          </TableCell>

                          {/* Company Name, Franchisee & Account IDs */}
                          <TableCell className="px-4 py-4 align-top">
                            <div className="flex flex-col gap-1.5 max-w-[280px]">
                              <Link
                                href={`/leads/${req.leadId}`}
                                className="font-bold text-slate-900 text-sm leading-snug hover:text-[#095c7b] hover:underline inline-flex items-start gap-1.5 w-fit"
                              >
                                <span>{req.companyName}</span>
                                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                              </Link>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {req.isMultiCustomer && (
                                  <span
                                    title={formatMultiCustomerLabel(req)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 text-[10.5px] font-semibold"
                                  >
                                    <Network className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    Multi-Customer
                                  </span>
                                )}
                                {req.franchisee && req.franchisee !== 'Unassigned' && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-50 text-[#095c7b] border border-sky-200/80 text-[10.5px] font-semibold">
                                    {req.franchisee}
                                  </span>
                                )}
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10.5px] font-medium tabular-nums">
                                  P+ #{req.prospectPlusId || req.leadId}
                                </span>
                                {req.netsuiteId && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-medium tabular-nums">
                                    NS #{req.netsuiteId}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* Unpaid Invoices */}
                          <TableCell className="px-4 py-4 align-top whitespace-nowrap">
                            {loadingUnpaidInvoices && !unpaidSummary ? (
                              <div className="space-y-1.5">
                                <div className="h-5 w-24 rounded-md bg-slate-100 animate-pulse" />
                                <div className="h-3 w-16 rounded bg-slate-100 animate-pulse" />
                              </div>
                            ) : hasUnpaid ? (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    className={`group text-left rounded-lg border px-2.5 py-1.5 transition-colors cursor-pointer ${hasOverdue
                                        ? 'bg-rose-50/90 border-rose-200 hover:bg-rose-100/80 text-rose-900'
                                        : 'bg-amber-50/90 border-amber-200 hover:bg-amber-100/80 text-amber-900'
                                      }`}
                                    title="Click to inspect unpaid invoices"
                                  >
                                    <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums">
                                      <Receipt className={`w-3.5 h-3.5 shrink-0 ${hasOverdue ? 'text-rose-600' : 'text-amber-600'}`} aria-hidden="true" />
                                      <span>${unpaidSummary.totalUnpaidBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div className={`text-[10.5px] font-medium mt-0.5 ${hasOverdue ? 'text-rose-700' : 'text-amber-700'}`}>
                                      {unpaidSummary.unpaidCount} unpaid
                                      {unpaidSummary.overdueCount > 0 ? ` · ${unpaidSummary.overdueCount} overdue` : ''}
                                    </div>
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent align="start" className="w-80 p-3.5 shadow-lg border-slate-200">
                                  <div className="space-y-2.5">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                      <div>
                                        <p className="text-xs font-bold text-slate-900">Unpaid Invoices</p>
                                        <p className="text-[11px] text-slate-500 truncate max-w-[190px]">{req.companyName}</p>
                                      </div>
                                      <span className="text-xs font-extrabold text-rose-700 tabular-nums">
                                        ${unpaidSummary.totalUnpaidBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                    <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                                      {unpaidSummary.invoices.map((inv) => (
                                        <div
                                          key={inv.id}
                                          className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[11px]"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-semibold text-slate-800 truncate">{inv.invoiceNumber}</div>
                                            <div className="text-[10px] text-slate-500">
                                              {inv.dueDate ? `Due ${inv.dueDate}` : 'No due date'}
                                              {inv.isOverdue && (
                                                <span className="ml-1.5 font-bold text-rose-600">
                                                  ({inv.daysOverdue}d overdue)
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                          <div className="text-right shrink-0 font-bold text-slate-900 tabular-nums">
                                            ${inv.balance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                    <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                      <Link
                                        href={`/companies/${unpaidSummary.companyDocId || req.leadId}/invoices`}
                                        className="font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1"
                                      >
                                        View Company Invoices <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                      </Link>
                                      <Link
                                        href="/admin/debt-management"
                                        className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                                      >
                                        Debt Mgmt
                                      </Link>
                                    </div>
                                  </div>
                                </PopoverContent>
                              </Popover>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700/80">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600/80" aria-hidden="true" />
                                None
                              </span>
                            )}
                          </TableCell>

                          {/* Request Type & Classification */}
                          <TableCell className="px-4 py-4 align-top">
                            <div className="flex flex-col gap-1.5 items-start">
                              {isServiceChange ? (
                                <Badge className="bg-sky-100/90 text-[#095c7b] border border-sky-200 hover:bg-sky-100 text-[11px] font-bold gap-1 px-2 py-0.5 whitespace-nowrap">
                                  <Wrench className="w-3 h-3" aria-hidden="true" /> Service Change
                                </Badge>
                              ) : (
                                <Badge variant="destructive" className="bg-rose-100/90 text-rose-800 border border-rose-200 hover:bg-rose-100 text-[11px] font-bold gap-1 px-2 py-0.5 whitespace-nowrap">
                                  <UserMinus className="w-3 h-3" aria-hidden="true" /> Cancellation
                                </Badge>
                              )}
                              <div className="flex flex-wrap gap-1 items-center">
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-semibold border ${req.cancellationType === 'Franchisee'
                                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                                    : req.cancellationType && req.cancellationType !== 'Customer'
                                      ? 'bg-slate-100 text-slate-700 border-slate-300'
                                      : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${req.cancellationType === 'Franchisee'
                                      ? 'bg-amber-500'
                                      : req.cancellationType && req.cancellationType !== 'Customer'
                                        ? 'bg-slate-500'
                                        : 'bg-rose-500'
                                    }`} aria-hidden="true" />
                                  {req.cancellationType || 'Customer'}
                                </span>
                                {(req.processCommission || req.isEligibleForCommission || req.isReductionTurnedCancellation) && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300" title="Commission Processed / Tracked">
                                    <Award className="w-2.5 h-2.5 text-amber-700" aria-hidden="true" /> Comm.
                                  </span>
                                )}
                                {req.attachments && req.attachments.length > 0 && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700" title={`${req.attachments.length} attachment(s)`}>
                                    <Paperclip className="w-2.5 h-2.5 text-[#095c7b]" aria-hidden="true" /> {req.attachments.length}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* Reason & Schedule */}
                          <TableCell className="px-4 py-4 align-top max-w-[300px]">
                            <div className="space-y-1.5">
                              <div className="text-xs font-medium text-slate-800 leading-relaxed line-clamp-2" title={req.notes || req.cancellationReason || ''}>
                                {isServiceChange ? (
                                  req.serviceChangeCategories && req.serviceChangeCategories.length > 0
                                    ? req.serviceChangeCategories.map(c => c.replace(/_/g, ' ')).join(', ')
                                    : req.notes || 'Service updates requested'
                                ) : (
                                  req.cancellationReason || req.cancellationTheme || 'Cancellation requested'
                                )}
                              </div>
                              {(req.effectiveDate || (req.cancellationDate && !isServiceChange) || ((req as any).isScheduledFuture && (req.status === 'Completed' || req.status === 'Service Change Processed'))) && (
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
                                  {req.effectiveDate && (
                                    <span className="text-slate-500 font-medium">
                                      Eff: {req.effectiveDate}
                                    </span>
                                  )}
                                  {req.cancellationDate && !isServiceChange && (
                                    <span className="text-rose-600 font-semibold">
                                      Stop: {req.cancellationDate}
                                    </span>
                                  )}
                                  {(req as any).isScheduledFuture && (req.status === 'Completed' || req.status === 'Service Change Processed') && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                      Future Scheduled
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </TableCell>

                          {/* Est. MRR */}
                          <TableCell className="px-4 py-4 align-top text-right whitespace-nowrap">
                            {loadingInvoiceMrr && !invoiceMrrMap[getRequestCompanyKey(req)] ? (
                              <div className="inline-flex flex-col items-end space-y-1.5">
                                <div className="h-4 w-20 rounded-md bg-slate-100 animate-pulse" />
                                <div className="h-2.5 w-14 rounded bg-slate-100 animate-pulse" />
                              </div>
                            ) : estMRR > 0 ? (
                              <div
                                className="inline-flex flex-col items-end"
                                title={
                                  mrrInfo.source === 'invoice_net' && mrrInfo.summary?.monthsUsed?.length
                                    ? `Net invoice avg (${mrrInfo.summary.monthsUsed.join(', ')})`
                                    : 'Estimated from configured services'
                                }
                              >
                                <span className="text-xs font-bold text-slate-900 tabular-nums">
                                  ${estMRR.toFixed(2)}<span className="text-[10.5px] font-medium text-slate-400">/mo</span>
                                </span>
                                <span className="text-[10px] font-medium text-slate-400">
                                  {mrrInfo.source === 'invoice_net' ? 'Invoice avg' : 'Service est.'}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </TableCell>

                          {/* 3-Month Avg Invoice & Last Invoice */}
                          <TableCell className="px-4 py-4 align-top whitespace-nowrap">
                            {(() => {
                              const invSummary = invoiceMrrMap[getRequestCompanyKey(req)];
                              if (loadingInvoiceMrr && !invSummary) {
                                return (
                                  <div className="space-y-1.5" aria-busy="true" aria-label="Loading invoice history">
                                    <div className="h-4 w-24 rounded-md bg-slate-100 animate-pulse" />
                                    <div className="h-3 w-32 rounded bg-slate-100 animate-pulse" />
                                  </div>
                                );
                              }

                              const hasInvoiceHistory = Boolean(
                                invSummary && (invSummary.source === 'invoice_net' || invSummary.lastInvoiceDate)
                              );

                              if (!hasInvoiceHistory || !invSummary) {
                                return (
                                  <span className="text-xs text-slate-400">No invoices</span>
                                );
                              }

                              const formatIsoShort = (iso?: string | null, includeFullYear = false) => {
                                if (!iso) return 'N/A';
                                const parsed = new Date(`${iso}T00:00:00`);
                                if (isNaN(parsed.getTime())) return iso;
                                return parsed.toLocaleDateString('en-AU', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: includeFullYear ? 'numeric' : '2-digit',
                                });
                              };

                              const lastDateShort = formatIsoShort(invSummary.lastInvoiceDate, false);
                              const lastDateFull = formatIsoShort(invSummary.lastInvoiceDate, true);
                              const lastVal =
                                typeof invSummary.lastInvoiceValue === 'number'
                                  ? invSummary.lastInvoiceValue
                                  : null;
                              const lastNetVal =
                                typeof invSummary.lastInvoiceNetValue === 'number'
                                  ? invSummary.lastInvoiceNetValue
                                  : null;
                              const hasLastCredit =
                                lastVal !== null && lastNetVal !== null && lastNetVal < lastVal;

                              return (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      className="group text-left rounded-lg border border-slate-200/90 bg-slate-50/60 hover:bg-sky-50/70 hover:border-sky-200 px-2.5 py-1.5 transition-colors cursor-pointer w-full max-w-[210px]"
                                      aria-label={`View 3-month average and last invoice details for ${req.companyName}`}
                                      title="Click to view 3-month invoice breakdown"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                                          ${invSummary.avgMonthlyInvoice.toLocaleString('en-AU', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}
                                        </span>
                                        <span className="text-[10px] font-semibold text-[#095c7b] bg-sky-100/80 border border-sky-200/80 px-1.5 py-0.2 rounded">
                                          {invSummary.monthsFound > 0 ? `${invSummary.monthsFound}m avg` : '3m avg'}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums truncate">
                                        {invSummary.lastInvoiceDate ? (
                                          <>
                                            <span className="text-slate-400 font-medium">Last:</span>{' '}
                                            <span className="font-medium text-slate-700">{lastDateShort}</span>
                                            {lastVal !== null && (
                                              <>
                                                <span className="mx-1 text-slate-300">·</span>
                                                <span className="font-semibold text-slate-800">
                                                  ${lastVal.toLocaleString('en-AU', {
                                                    minimumFractionDigits: 2,
                                                    maximumFractionDigits: 2,
                                                  })}
                                                </span>
                                              </>
                                            )}
                                          </>
                                        ) : (
                                          <span className="text-slate-400">No recent invoice date</span>
                                        )}
                                      </div>
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent align="start" className="w-80 p-3.5 shadow-lg border-slate-200">
                                    <div className="space-y-3">
                                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                                        <div className="min-w-0">
                                          <p className="text-xs font-bold text-slate-900">Invoice History (Last 3M)</p>
                                          <p className="text-[11px] text-slate-500 truncate">{req.companyName}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                          <div className="text-xs font-extrabold text-[#095c7b] tabular-nums">
                                            ${invSummary.avgMonthlyInvoice.toLocaleString('en-AU', {
                                              minimumFractionDigits: 2,
                                              maximumFractionDigits: 2,
                                            })}
                                            <span className="text-[10px] font-medium text-slate-400">/mo</span>
                                          </div>
                                          <div className="text-[10px] text-slate-400">Net avg (Inc GST)</div>
                                        </div>
                                      </div>

                                      {invSummary.lastInvoiceDate && (
                                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-2 space-y-1">
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="font-semibold text-slate-600">Last Invoice</span>
                                            <span className="font-semibold text-slate-800 tabular-nums">{lastDateFull}</span>
                                          </div>
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="text-slate-500 truncate max-w-[150px]">
                                              {invSummary.lastInvoiceNumber || 'Latest invoice'}
                                            </span>
                                            <span className="font-bold text-slate-900 tabular-nums">
                                              {lastVal !== null
                                                ? `$${lastVal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                                : '—'}
                                            </span>
                                          </div>
                                          {hasLastCredit && lastNetVal !== null && (
                                            <div className="flex items-center justify-between text-[10.5px] text-amber-700 pt-0.5 border-t border-slate-200/60">
                                              <span>Net after credit</span>
                                              <span className="font-semibold tabular-nums">
                                                ${lastNetVal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                              </span>
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {invSummary.monthlyBreakdown && invSummary.monthlyBreakdown.length > 0 && (
                                        <div className="space-y-1">
                                          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                                            Months Averaged ({invSummary.monthsFound})
                                          </p>
                                          <div className="space-y-1">
                                            {invSummary.monthlyBreakdown.map((m) => (
                                              <div
                                                key={m.month}
                                                className="flex items-center justify-between rounded-md border border-slate-100 bg-white px-2.5 py-1 text-[11px]"
                                              >
                                                <div className="flex items-center gap-1.5">
                                                  <span className="font-semibold text-slate-700 tabular-nums">{m.month}</span>
                                                  <span className="text-[10px] text-slate-400">
                                                    ({m.invoicesCount} inv{m.creditMemosCount > 0 ? `, ${m.creditMemosCount} cr` : ''})
                                                  </span>
                                                </div>
                                                <span className="font-bold text-slate-900 tabular-nums">
                                                  ${m.netIncGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                        <Link
                                          href={`/companies/${unpaidInvoicesMap[getRequestCompanyKey(req)]?.companyDocId || req.leadId}/invoices`}
                                          className="font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1"
                                        >
                                          View Company Invoices <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                        </Link>
                                        <span className="text-[10px] text-slate-400 tabular-nums">
                                          {invSummary.invoicesCount} total inv
                                        </span>
                                      </div>
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              );
                            })()}
                          </TableCell>

                          {/* Account Manager (Signed up / Linked) */}
                          <TableCell className="px-4 py-4 align-top whitespace-nowrap">
                            {(() => {
                              const invSummary = invoiceMrrMap[getRequestCompanyKey(req)];
                              if (loadingInvoiceMrr && !invSummary) {
                                return (
                                  <div className="space-y-1.5" aria-busy="true" aria-label="Loading account manager">
                                    <div className="h-4 w-24 rounded-md bg-slate-100 animate-pulse" />
                                    <div className="h-3 w-16 rounded bg-slate-100 animate-pulse" />
                                  </div>
                                );
                              }

                              const signedUpBy = invSummary?.signedUpBy || null;
                              const linkedAM = invSummary?.linkedAccountManager || null;
                              const primaryManager = signedUpBy || linkedAM;

                              if (!primaryManager) {
                                return <span className="text-xs text-slate-400">Unassigned</span>;
                              }

                              return (
                                <div className="flex flex-col items-start gap-1 max-w-[175px]">
                                  <span className="text-xs font-semibold text-slate-800 truncate w-full" title={primaryManager}>
                                    {primaryManager}
                                  </span>
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      signedUpBy
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                        : 'bg-sky-50 text-[#095c7b] border-sky-200/80'
                                    }`}
                                  >
                                    {signedUpBy ? 'Signed up' : 'Linked AM'}
                                  </span>
                                  {signedUpBy && linkedAM && linkedAM.toLowerCase() !== signedUpBy.toLowerCase() && (
                                    <span className="text-[10.5px] text-slate-500 truncate w-full" title={`Linked AM: ${linkedAM}`}>
                                      Linked: {linkedAM}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </TableCell>

                          {/* Contact Person */}
                          <TableCell className="px-4 py-4 align-top">
                            <div className="flex flex-col text-xs space-y-1">
                              <span className="font-semibold text-slate-800">{req.contactName || 'Primary Contact'}</span>
                              {req.contactEmail && (
                                <span className="text-slate-500 text-[11px] truncate max-w-[200px]" title={req.contactEmail}>
                                  {req.contactEmail}
                                </span>
                              )}
                              {req.contactPhone ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleInitiateCall(req, req.contactPhone!)}
                                    className="inline-flex items-center gap-1 text-[11px] text-[#095c7b] hover:underline font-medium w-fit cursor-pointer"
                                    title={`Call ${req.contactPhone}`}
                                  >
                                    <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span className="tabular-nums">{req.contactPhone}</span>
                                  </button>
                                  <MobileCallQrButton
                                    phoneNumber={req.contactPhone}
                                    recipientName={req.contactName || req.companyName}
                                    userProfile={userProfile}
                                    onInitiateMobileCall={() => logMobileCallInitiated(req, req.contactPhone!)}
                                  />
                                </div>
                              ) : !req.contactEmail ? (
                                <span className="text-slate-400 text-[11px]">N/A</span>
                              ) : null}
                              {(req.capturedBy || req.processedBy) && (
                                <span className="text-[10.5px] text-slate-400">
                                  By: {req.processedBy || req.capturedBy}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          {/* Status Badge */}
                          <TableCell className="px-4 py-4 align-top whitespace-nowrap">
                            <Badge
                              variant={
                                req.status === 'Pending' ? 'outline' :
                                  req.status === 'Completed' || req.status === 'Service Change Processed' || req.status === 'Saved' ? 'default' : 'secondary'
                              }
                              className={`text-[11px] font-bold px-2.5 py-0.5 inline-flex items-center gap-1.5 ${req.status === 'Pending' ? 'border-amber-400 text-amber-900 bg-amber-50' :
                                  req.status === 'Saved' ? 'bg-emerald-600 text-white' :
                                    req.status === 'Completed' || req.status === 'Service Change Processed' ? 'bg-sky-700 text-white' :
                                      req.status === 'Cancelled' ? 'bg-rose-600 text-white' :
                                        'bg-slate-200 text-slate-700'
                                }`}
                            >
                              {req.status === 'Pending' && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />}
                              {req.status === 'Completed' || req.status === 'Service Change Processed' ? 'Service Change Processed' : req.status}
                            </Badge>
                          </TableCell>

                          {/* Action Buttons */}
                          <TableCell className="px-4 py-4 align-top text-right whitespace-nowrap pr-5">
                            <div className="flex items-center justify-end gap-1.5">

                              {/* Copy Public Link */}
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Copy Public Request URL"
                                aria-label={`Copy public request URL for ${req.companyName}`}
                                onClick={() => handleCopyPublicLink(req.leadId, req.companyName)}
                                className="h-8 w-8 p-0 text-slate-500 hover:text-[#095c7b] hover:bg-sky-50 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              </Button>

                              {/* Call Contact */}
                              {req.contactPhone && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    title={`Call ${req.contactName || req.companyName} via AirCall`}
                                    aria-label={`Call ${req.contactName || req.companyName}`}
                                    onClick={() => handleInitiateCall(req, req.contactPhone!)}
                                    className="h-8 w-8 p-0 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                                  >
                                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                  </Button>
                                  <MobileCallQrButton
                                    phoneNumber={req.contactPhone}
                                    recipientName={req.contactName || req.companyName}
                                    userProfile={userProfile}
                                    onInitiateMobileCall={() => logMobileCallInitiated(req, req.contactPhone!)}
                                    className="h-8 w-8"
                                    iconClassName="h-3.5 w-3.5"
                                  />
                                </>
                              )}

                              {/* Process / Manage Request Button */}
                              {req.requestType === 'cancellation' && (req.status === 'Cancelled' || req.status === 'Saved') ? (
                                <Button
                                  size="sm"
                                  onClick={() => setManageCancelTarget(req)}
                                  className="h-8 px-3.5 text-xs font-bold text-white shadow-2xs cursor-pointer bg-slate-700 hover:bg-slate-800"
                                >
                                  Manage
                                </Button>
                              ) : (
                                <Button
                                  asChild
                                  size="sm"
                                  className={`h-8 px-3.5 text-xs font-bold text-white shadow-2xs cursor-pointer ${req.status === 'Pending'
                                      ? 'bg-[#095c7b] hover:bg-[#07475f]'
                                      : 'bg-slate-700 hover:bg-slate-800'
                                    }`}
                                >
                                  <Link href={`/customer-success/requests/${encodeURIComponent(req.id)}`}>
                                    {req.status === 'Pending' ? 'Process' : 'Review'}
                                  </Link>
                                </Button>
                              )}

                            </div>
                          </TableCell>

                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ---------------- PROCESS REQUEST MODAL ---------------- */}
      {selectedRequest && (
        <Dialog open={processModalOpen} onOpenChange={(open) => {
          setProcessModalOpen(open);
          if (!open) {
            setIsCancellingFromServiceChange(false);
          }
        }}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-[#095c7b] flex items-center gap-2">
                {selectedRequest.requestType === 'change_of_service' ? (
                  isCancellingFromServiceChange ? (
                    <>
                      <UserMinus className="w-5 h-5 text-rose-600" />
                      Finalize Customer Cancellation: {selectedRequest.companyName}
                      <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-800 border-rose-200 font-semibold ml-2">
                        From Service Change
                      </Badge>
                    </>
                  ) : (
                    <>
                      <Wrench className="w-5 h-5 text-sky-500" />
                      Process Service Change: {selectedRequest.companyName}
                    </>
                  )
                ) : (
                  <>
                    <UserMinus className="w-5 h-5 text-rose-500" />
                    Process Cancellation: {selectedRequest.companyName}
                  </>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                {isCancellingFromServiceChange
                  ? 'Finalize customer cancellation, select loss reason, attach proof, and notify the franchisee.'
                  : 'Review request details, update active services, and mark status.'}
              </DialogDescription>
            </DialogHeader>

            {/* Modal Body */}
            <div className="space-y-6 py-2">

              {/* Unpaid Invoices Alert Banner (if any) */}
              {(() => {
                const modalUnpaid = unpaidInvoicesMap[getRequestCompanyKey(selectedRequest)];
                if (!modalUnpaid || modalUnpaid.unpaidCount === 0) return null;
                const hasOverdue = modalUnpaid.overdueCount > 0;
                return (
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${hasOverdue
                        ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                        : 'bg-amber-50/90 border-amber-200 text-amber-950'
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold">
                        <Receipt className={`w-4 h-4 shrink-0 ${hasOverdue ? 'text-rose-600' : 'text-amber-600'}`} aria-hidden="true" />
                        <span>
                          {modalUnpaid.unpaidCount} Unpaid {modalUnpaid.unpaidCount === 1 ? 'Invoice' : 'Invoices'} Linked to Company
                          {modalUnpaid.overdueCount > 0 ? ` (${modalUnpaid.overdueCount} Overdue)` : ''}
                        </span>
                      </div>
                      <span className="font-extrabold tabular-nums text-sm">
                        ${modalUnpaid.totalUnpaidBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {modalUnpaid.invoices.slice(0, 4).map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white/90 border border-slate-200/80 px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 truncate block">{inv.invoiceNumber}</span>
                            <span className="text-[10.5px] text-slate-500">
                              {inv.dueDate ? `Due ${inv.dueDate}` : 'No due date'}
                              {inv.isOverdue && (
                                <span className="ml-1 font-bold text-rose-600">({inv.daysOverdue}d overdue)</span>
                              )}
                            </span>
                          </div>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                            ${inv.balance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between pt-0.5 text-[11px]">
                      {modalUnpaid.invoices.length > 4 && (
                        <span className="text-slate-600 font-medium">
                          +{modalUnpaid.invoices.length - 4} more unpaid invoice(s)
                        </span>
                      )}
                      <Link
                        href={`/companies/${modalUnpaid.companyDocId || selectedRequest.leadId}/invoices`}
                        className="font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1 ml-auto"
                      >
                        Open Company Invoices <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                );
              })()}

              {/* Request Overview Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-50 to-sky-50/40 border border-slate-200/90 text-xs space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-800 font-bold tabular-nums">
                      Prospect+ #{selectedRequest.prospectPlusId || selectedRequest.leadId}
                    </span>
                    {selectedRequest.netsuiteId && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-100/80 border border-sky-200 text-[#095c7b] font-bold tabular-nums">
                        NetSuite #{selectedRequest.netsuiteId}
                      </span>
                    )}
                    <Badge
                      variant="outline"
                      className={`text-[10.5px] font-bold ${selectedRequest.status === 'Pending'
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : selectedRequest.status === 'Saved'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                    >
                      {selectedRequest.status}
                    </Badge>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                    Requested: <strong className="text-slate-800">{selectedRequest.requestedDate ? new Date(selectedRequest.requestedDate).toLocaleDateString('en-AU') : 'N/A'}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-white/90 border border-slate-200/70 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">External Customer Contact</span>
                    <div className="font-bold text-slate-900">{selectedRequest.requestedBy || selectedRequest.contactName || 'N/A'}</div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                      {selectedRequest.contactEmail && (
                        <a href={`mailto:${selectedRequest.contactEmail}`} className="text-[#095c7b] hover:underline truncate">
                          {selectedRequest.contactEmail}
                        </a>
                      )}
                      {selectedRequest.contactPhone && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleInitiateCall(selectedRequest, selectedRequest.contactPhone!)}
                            className="inline-flex items-center gap-1 text-[#095c7b] hover:underline tabular-nums font-medium cursor-pointer"
                            title={`Call ${selectedRequest.contactPhone}`}
                          >
                            <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{selectedRequest.contactPhone}</span>
                          </button>
                          <MobileCallQrButton
                            phoneNumber={selectedRequest.contactPhone}
                            recipientName={selectedRequest.contactName || selectedRequest.companyName}
                            userProfile={userProfile}
                            onInitiateMobileCall={() => logMobileCallInitiated(selectedRequest, selectedRequest.contactPhone!)}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white/90 border border-slate-200/70 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Internal Capture &amp; Origin</span>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                      {selectedRequest.capturedBy || selectedRequest.processedBy || 'Customer Online Portal'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Source: <span className="font-medium text-slate-700">{(selectedRequest as any).source?.replace(/_/g, ' ') || 'Portal / Profile'}</span>
                    </div>
                  </div>
                </div>

                {selectedRequest.notes && (
                  <div className="pt-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Customer Request Notes</span>
                    <p className="bg-white p-2.5 rounded-lg border border-slate-200 text-slate-700 italic leading-relaxed">
                      &ldquo;{selectedRequest.notes}&rdquo;
                    </p>
                  </div>
                )}

                <div className="pt-1">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Uploaded Attachments ({selectedRequest.attachments?.length || 0})
                    </span>
                    <label className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#095c7b] text-white hover:bg-[#07475f] text-[11px] font-semibold transition-colors shadow-2xs ${uploadingRequestAttachments || submitting ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                      {uploadingRequestAttachments ? (
                        <Loader className="w-3 h-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{uploadingRequestAttachments ? 'Uploading...' : 'Upload Attachments'}</span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={handleRequestAttachmentsUpload}
                        disabled={uploadingRequestAttachments || submitting}
                      />
                    </label>
                  </div>
                  {selectedRequest.attachments && selectedRequest.attachments.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {selectedRequest.attachments.map((att, i) => (
                        <div
                          key={i}
                          className="inline-flex items-center rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden"
                        >
                          <a
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[#095c7b] hover:bg-sky-50 font-semibold text-xs transition-colors"
                          >
                            <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[180px]">{att.name}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleRemoveRequestAttachment(i)}
                            disabled={uploadingRequestAttachments || submitting}
                            title={`Remove ${att.name}`}
                            aria-label={`Remove ${att.name}`}
                            className="px-2 py-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-l border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic">No attachments uploaded yet. You can upload one or multiple files.</p>
                  )}
                </div>
              </div>

              {/* ---------------- CHANGE OF SERVICE MODAL BODY ---------------- */}
              {selectedRequest.requestType === 'change_of_service' && !isCancellingFromServiceChange && (
                <div className="space-y-4">

                  {/* Cancellation Type & Commission Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center p-3.5 rounded-xl border border-slate-200 bg-slate-50/80">
                    <div>
                      <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 mb-1">
                        <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                        Cancellation Type <span className="text-slate-400 font-normal">(Default: Customer)</span>
                      </Label>
                      <Select value={selectedCancellationType} onValueChange={setSelectedCancellationType}>
                        <SelectTrigger className="h-9 text-xs bg-white border-slate-300">
                          <SelectValue placeholder="Select Type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Customer">Customer (Customer Cancellation)</SelectItem>
                          <SelectItem value="Franchisee">Franchisee</SelectItem>
                          <SelectItem value="Change of Entity">Change of Entity</SelectItem>
                          <SelectItem value="Relocation">Relocation</SelectItem>
                          <SelectItem value="Data Wash">Data Wash</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center justify-between p-2.5 rounded-lg border border-amber-200 bg-amber-50/70 mt-1 sm:mt-0">
                      <div className="space-y-0.5 pr-2">
                        <Label htmlFor="sc-commission" className="text-xs font-bold text-amber-900 cursor-pointer flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          Process for Commission
                        </Label>
                        <p className="text-[10.5px] text-amber-700 leading-snug">
                          Mark if this service change is commissionable for processor.
                        </p>
                      </div>
                      <Switch
                        id="sc-commission"
                        checked={processCommission}
                        onCheckedChange={setProcessCommission}
                      />
                    </div>
                  </div>

                  {/* Switch to Full Cancellation Banner */}
                  <div className="p-3 rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50/90 to-amber-50/40 flex items-center justify-between gap-3 shadow-2xs">
                    <div className="flex items-center gap-2 text-rose-950 text-xs">
                      <UserMinus className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Customer decided to <strong>cancel services completely</strong> instead of modifying them?</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setIsCancellingFromServiceChange(true);
                        setProcessMode('cancel');
                      }}
                      className="h-7 text-xs border-rose-300 text-rose-700 hover:bg-rose-100 hover:text-rose-900 font-bold shrink-0 shadow-2xs"
                    >
                      <Ban className="w-3.5 h-3.5 mr-1 text-rose-600" />
                      Follow Cancellation Process
                    </Button>
                  </div>

                  {/* Live MRR Impact & Variance Card */}
                  <div className="p-3.5 rounded-xl border border-sky-100 bg-gradient-to-r from-sky-50/70 via-white to-emerald-50/50 shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <DollarSign className="w-4 h-4 text-[#095c7b]" />
                        <span className="text-xs font-bold text-slate-800">Monthly Recurring Revenue (MRR) Impact</span>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-bold px-2 py-0.5 border ${mrrDelta > 0
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : mrrDelta < 0
                              ? 'bg-rose-50 text-rose-700 border-rose-300'
                              : 'bg-slate-50 text-slate-700 border-slate-300'
                          }`}
                      >
                        {mrrDelta > 0 ? (
                          <span className="flex items-center gap-0.5"><ArrowUpRight className="w-3.5 h-3.5" /> +${mrrDelta.toFixed(2)}/mo Expansion</span>
                        ) : mrrDelta < 0 ? (
                          <span className="flex items-center gap-0.5"><ArrowDownRight className="w-3.5 h-3.5" /> -${Math.abs(mrrDelta).toFixed(2)}/mo Contraction</span>
                        ) : (
                          <span className="flex items-center gap-0.5"><Equal className="w-3.5 h-3.5" /> No MRR Change</span>
                        )}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100 text-center">
                      <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
                        <span className="text-[10px] text-slate-500 block font-medium">Previous / Baseline</span>
                        <span className="text-sm font-bold text-slate-700">${baselineMRR.toFixed(2)}<span className="text-[10px] font-normal text-slate-400">/mo</span></span>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 border border-slate-200">
                        <span className="text-[10px] text-slate-500 block font-medium">Updated Rate & Schedule</span>
                        <span className="text-sm font-bold text-[#095c7b]">${newMRR.toFixed(2)}<span className="text-[10px] font-normal text-slate-400">/mo</span></span>
                      </div>
                      <div className={`p-2 rounded-lg border ${mrrDelta > 0
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : mrrDelta < 0
                            ? 'bg-rose-50/50 border-rose-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}>
                        <span className="text-[10px] text-slate-500 block font-medium">Net Variance</span>
                        <span className={`text-sm font-bold ${mrrDelta > 0 ? 'text-emerald-700' : mrrDelta < 0 ? 'text-rose-700' : 'text-slate-700'
                          }`}>
                          {mrrDelta >= 0 ? `+$${mrrDelta.toFixed(2)}` : `-$${Math.abs(mrrDelta).toFixed(2)}`}
                        </span>
                      </div>
                    </div>

                    {/* Change Indicator Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] text-slate-400 font-medium">Detected Changes:</span>
                      {changeAnalysis.rateChanged && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                          Rate Adjustment
                        </span>
                      )}
                      {changeAnalysis.freqChanged && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-100 text-sky-800">
                          Schedule / Days Changed
                        </span>
                      )}
                      {changeAnalysis.added && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          New Service Added
                        </span>
                      )}
                      {changeAnalysis.deleted && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-800">
                          Service Removed
                        </span>
                      )}
                      {!changeAnalysis.rateChanged && !changeAnalysis.freqChanged && !changeAnalysis.added && !changeAnalysis.deleted && (
                        <span className="text-[10px] text-slate-400 italic">No modifications detected yet</span>
                      )}
                    </div>
                  </div>

                  {/* Direct Update (No SF Sent) Notice */}
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 flex items-start gap-2 text-xs">
                    <Info className="w-4 h-4 text-[#095c7b] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-800">Direct CRM Update (No SF Required): </span>
                      Applying changes here directly recalculates and commits the updated MRR and active service schedules to the company and lead profile without waiting for a re-signed Service Confirmation Form.
                    </div>
                  </div>

                  {/* Header & Services List */}
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-sm font-bold text-slate-900 block">
                        Update Company Active Services ({editServices.length})
                      </Label>
                      <span className="text-[11px] text-slate-500">
                        Select specific days of the week for each service or toggle Adhoc
                      </span>
                    </div>

                    {/* Add Service Trigger */}
                    {!isAddingCustomService && (
                      <div className="flex items-center gap-1.5">
                        <SearchableSelect
                          value={selectedServiceToAdd}
                          onValueChange={(val) => {
                            if (!val) return;
                            if (val === '__custom__') {
                              setIsAddingCustomService(true);
                            } else {
                              handleAddService(val);
                            }
                          }}
                          options={availableServiceAddOptions}
                          sortAlphabetically={false}
                          placeholder="+ Add Service"
                          searchPlaceholder="Search services..."
                          emptyMessage="No matching services"
                          triggerClassName="h-7 w-48 text-xs bg-white border-dashed border-[#095c7b] text-[#095c7b] hover:bg-sky-50 px-2.5 font-semibold"
                          contentClassName="w-72"
                        />
                      </div>
                    )}
                  </div>

                  {/* Custom Service Name Input Box */}
                  {isAddingCustomService && (
                    <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/60 flex items-center gap-2">
                      <Input
                        type="text"
                        placeholder="Enter service name (e.g. Daily Document Collection)"
                        value={customServiceName}
                        onChange={(e) => setCustomServiceName(e.target.value)}
                        className="h-8 text-xs bg-white flex-1"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddService(customServiceName);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleAddService(customServiceName)}
                        disabled={!customServiceName.trim()}
                        className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white px-3 font-semibold"
                      >
                        Add
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsAddingCustomService(false);
                          setCustomServiceName('');
                        }}
                        className="h-8 text-xs text-slate-500 hover:text-slate-800"
                      >
                        Cancel
                      </Button>
                    </div>
                  )}

                  {/* Service Cards */}
                  <div className="space-y-3">
                    {editServices.length === 0 ? (
                      <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-slate-400 text-xs">
                        No active services remaining. Click &quot;Add Service&quot; above to add one.
                      </div>
                    ) : (
                      editServices.map((srv, idx) => {
                        const currentDays = parseFrequencyDays(srv.frequency);
                        const isAdhoc = srv.frequency === 'Adhoc';
                        const serviceMonthlyCost = calculateServiceMonthlyCost(srv.rate || 0, srv.frequency);

                        return (
                          <div key={srv.id || idx} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-3 hover:border-slate-300 transition-all shadow-sm">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                                  {srv.name}
                                </span>
                                <span className="text-[11px] font-semibold text-[#095c7b]">
                                  Est. ${serviceMonthlyCost.toFixed(2)}/mo
                                </span>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditServices(editServices.filter((_, i) => i !== idx))}
                                className="text-rose-600 hover:bg-rose-50 h-7 px-2 text-[11px]"
                              >
                                <Trash2 className="w-3.5 h-3.5 mr-1" />
                                Remove
                              </Button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                              {/* Custom Days of Week Selector */}
                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <Label className="text-[11px] font-semibold text-slate-600">
                                    Schedule / Active Days
                                  </Label>
                                  <span className="text-[10px] font-medium text-slate-500">
                                    {isAdhoc ? 'Adhoc / On Demand' : `${currentDays.length} day${currentDays.length === 1 ? '' : 's'}/wk`}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {DAYS_OF_WEEK.map((day) => {
                                    const isSelected = !isAdhoc && currentDays.includes(day);
                                    return (
                                      <button
                                        key={day}
                                        type="button"
                                        onClick={() => handleToggleServiceDay(idx, day)}
                                        className={`h-7 px-2.5 text-xs font-bold rounded-md transition-all ${isSelected
                                            ? 'bg-[#095c7b] text-white shadow-sm ring-1 ring-[#095c7b]'
                                            : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200'
                                          }`}
                                        title={`Toggle ${day}day`}
                                      >
                                        {day}
                                      </button>
                                    );
                                  })}

                                  {/* Quick Select All Mon-Fri */}
                                  <button
                                    type="button"
                                    onClick={() => handleSetAllDays(idx)}
                                    className={`h-7 px-2 text-[10px] font-semibold rounded-md border transition-all ${!isAdhoc && currentDays.length === 5
                                        ? 'bg-sky-100 text-[#095c7b] border-sky-300 font-bold'
                                        : 'bg-white text-slate-500 hover:bg-slate-100 border-slate-200'
                                      }`}
                                    title="Set all 5 days (Mon-Fri)"
                                  >
                                    All (M-F)
                                  </button>

                                  {/* Adhoc Mode Toggle */}
                                  <button
                                    type="button"
                                    onClick={() => handleSetAdhoc(idx)}
                                    className={`h-7 px-2 text-[10px] font-semibold rounded-md border transition-all ${isAdhoc
                                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm font-bold'
                                        : 'bg-white text-slate-500 hover:bg-purple-50 hover:text-purple-700 border-slate-200'
                                      }`}
                                    title="Set as Adhoc / On Demand"
                                  >
                                    Adhoc
                                  </button>
                                </div>
                              </div>

                              {/* Rate Input */}
                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <Label className="text-[11px] font-semibold text-slate-600">
                                    Rate ($ per service / visit)
                                  </Label>
                                  <span className="text-[10px] text-slate-400">
                                    {isAdhoc ? '$Rate × 1' : '$Rate × Days × 4.33'}
                                  </span>
                                </div>

                                <div className="relative">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">$</span>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={srv.rate ?? 0}
                                    onChange={(e) => {
                                      const updated = [...editServices];
                                      updated[idx].rate = parseFloat(e.target.value) || 0;
                                      setEditServices(updated);
                                    }}
                                    className="h-8 pl-6 text-xs font-semibold bg-white"
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Effective Date & Update Timing Card */}
                  <div className="p-3.5 rounded-xl border bg-slate-50/80 border-slate-200 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 mb-1">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b]" />
                          Effective Date * (Rate Start Date)
                        </Label>
                        <Input
                          type="date"
                          value={serviceEffectiveDate}
                          onChange={(e) => setServiceEffectiveDate(e.target.value)}
                          className="h-9 text-xs bg-white border-slate-300 font-medium"
                        />
                      </div>
                      <div className="text-xs flex flex-col justify-center">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">Execution Schedule</span>
                        {serviceEffectiveDate > new Date().toISOString().substring(0, 10) ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100/90 text-amber-900 border border-amber-300 font-semibold text-[11.5px]">
                            <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            <span>Future Scheduled ({serviceEffectiveDate})</span>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-100/90 text-emerald-900 border border-emerald-300 font-semibold text-[11.5px]">
                            <Zap className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>{serviceEffectiveDate < new Date().toISOString().substring(0, 10) ? 'Back-Dated (Immediate Update)' : 'Effective Today (Immediate Update)'}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Explanatory timing alert */}
                    {serviceEffectiveDate > new Date().toISOString().substring(0, 10) ? (
                      <div className="text-[11px] text-amber-800 bg-amber-50/90 p-2.5 rounded-lg border border-amber-200/80 leading-relaxed flex items-start gap-2">
                        <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Scheduled for Future:</strong> The company's current active services and MRR will remain in place today. These new rates will be staged under scheduled service changes and promoted automatically on <strong>{serviceEffectiveDate}</strong> by the nightly transition engine.
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-800 bg-emerald-50/90 p-2.5 rounded-lg border border-emerald-200/80 leading-relaxed flex items-start gap-2">
                        <Zap className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Immediate Live Update:</strong> Because this effective date is {serviceEffectiveDate < new Date().toISOString().substring(0, 10) ? 'back-dated' : 'today'}, the new service rates, frequencies, and MRR (${newMRR.toFixed(2)}/mo) will take effect immediately in active CRM records and operational run sheets.
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Agreed New Fuel Surcharge Rate (%) */}
                  <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60 space-y-1.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Label htmlFor="service-change-fuel-surcharge-rate" className="text-xs font-bold text-slate-800 block">
                            New Fuel Surcharge Rate (%) <span className="text-slate-500 font-normal">(Optional)</span>
                          </Label>
                          {currentFuelSurchargeLabel && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-sky-200 text-sky-900">
                              Current: {currentFuelSurchargeLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 leading-snug">
                          If a new service fuel surcharge rate was agreed upon, enter it here. Processing will update the rate in ProspectPlus &amp; NetSuite, record history, and email <span className="font-semibold text-[#095c7b]">mailplusit@mailplus.com.au</span>.
                        </p>
                      </div>
                      <div className="relative w-full sm:w-36 shrink-0">
                        <Input
                          id="service-change-fuel-surcharge-rate"
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          placeholder="e.g. 12.5"
                          value={newFuelSurchargeRate}
                          onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                          className="h-9 pr-7 text-xs font-semibold bg-white text-right"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                          %
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">Resolution Notes</Label>
                    <Textarea
                      placeholder="Add resolution details or actions taken..."
                      value={serviceChangeNotes}
                      onChange={(e) => setServiceChangeNotes(e.target.value)}
                      rows={2}
                      className="text-xs"
                    />
                  </div>

                </div>
              )}

              {/* ---------------- CANCELLATION MODAL BODY ---------------- */}
              {(selectedRequest.requestType === 'cancellation' || isCancellingFromServiceChange) && (
                <div className="space-y-4">

                  {isCancellingFromServiceChange && (
                    <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/90 text-rose-950 text-xs flex items-center justify-between shadow-2xs">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>
                          Finalizing customer cancellation from service change request. Complete the cancellation details below.
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsCancellingFromServiceChange(false)}
                        className="h-7 text-xs text-rose-700 hover:bg-rose-100 font-bold"
                      >
                        Cancel &amp; Return
                      </Button>
                    </div>
                  )}

                  {/* Action Mode Toggle */}
                  {!isCancellingFromServiceChange && (
                    <div className="flex rounded-lg bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setProcessMode('save')}
                        className={`flex-1 py-2 text-xs font-bold rounded-md transition-all ${processMode === 'save'
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        Save Customer (Retention)
                      </button>
                      <button
                        type="button"
                        onClick={() => setProcessMode('cancel')}
                        className={`flex-1 py-2 text-xs font-bold rounded-md transition-all ${processMode === 'cancel'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        Finalize Cancellation
                      </button>
                    </div>
                  )}

                  {processMode === 'save' ? (
                    <div className="space-y-4 p-4 rounded-xl bg-emerald-50/50 border border-emerald-200">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                            Cancellation Type <span className="text-slate-400 font-normal">(Default: Customer)</span>
                          </Label>
                          <Select
                            value={selectedCancellationType}
                            onValueChange={setSelectedCancellationType}
                          >
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue placeholder="Select Type" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Customer">Customer (Customer Cancellation)</SelectItem>
                              <SelectItem value="Franchisee">Franchisee</SelectItem>
                              <SelectItem value="Change of Entity">Change of Entity</SelectItem>
                              <SelectItem value="Relocation">Relocation</SelectItem>
                              <SelectItem value="Data Wash">Data Wash</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Retention Strategy</Label>
                          <Select
                            value={cancelSaveStrategy}
                            onValueChange={(val: any) => setCancelSaveStrategy(val)}
                          >
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {RETENTION_STRATEGIES.map((strat) => (
                                <SelectItem key={strat} value={strat}>
                                  {strat}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Saved / Effective Date</Label>
                          <Input
                            type="date"
                            value={cancelSavedDate}
                            onChange={(e) => {
                              setCancelSavedDate(e.target.value);
                              if (!retentionAcceptedDate) setRetentionAcceptedDate(e.target.value);
                              if (!retentionEffectiveDate) setRetentionEffectiveDate(e.target.value);
                            }}
                            className="h-9 text-xs bg-white"
                          />
                        </div>
                        <div className="flex items-center justify-between p-2.5 rounded-lg border border-amber-200 bg-amber-50/80 mt-1 md:mt-0">
                          <div className="space-y-0.5 pr-2">
                            <Label htmlFor="cancel-commission" className="text-xs font-bold text-amber-900 cursor-pointer flex items-center gap-1.5">
                              <Award className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              Process for Commission
                            </Label>
                            <p className="text-[10.5px] text-amber-700 leading-snug">
                              Process retention commission for processor (default: ON).
                            </p>
                          </div>
                          <Switch
                            id="cancel-commission"
                            checked={processCommission}
                            onCheckedChange={setProcessCommission}
                          />
                        </div>
                      </div>

                      {/* Agreed New Fuel Surcharge Rate (%) */}
                      <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60 space-y-1.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Label htmlFor="new-fuel-surcharge-rate" className="text-xs font-bold text-slate-800 block">
                                New Fuel Surcharge Rate (%) <span className="text-slate-500 font-normal">(Optional)</span>
                              </Label>
                              {currentFuelSurchargeLabel && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-sky-200 text-sky-900">
                                  Current: {currentFuelSurchargeLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-600 leading-snug">
                              If saved with a new service fuel surcharge rate, enter it here. Saving will update the rate in ProspectPlus &amp; NetSuite, record history, and email <span className="font-semibold text-[#095c7b]">mailplusit@mailplus.com.au</span> (CC&apos;ing you).
                            </p>
                          </div>
                          <div className="relative w-full sm:w-36 shrink-0">
                            <Input
                              id="new-fuel-surcharge-rate"
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              placeholder="e.g. 12.5"
                              value={newFuelSurchargeRate}
                              onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                              className="h-9 pr-7 text-xs font-semibold bg-white text-right"
                            />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                              %
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Customer Acceptance Route Selector */}
                      <div className="pt-2 border-t border-emerald-200/80">
                        <Label className="text-xs font-bold text-slate-800 mb-1.5 block">
                          Customer Acceptance Method
                        </Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setRetentionAcceptanceMode('offline_upload')}
                            className={`p-3 rounded-xl border text-left transition-all ${retentionAcceptanceMode === 'offline_upload'
                                ? 'bg-white border-[#095c7b] ring-2 ring-[#095c7b]/20 shadow-xs'
                                : 'bg-white/60 border-slate-200 hover:bg-white text-slate-600'
                              }`}
                          >
                            <div className="flex items-center gap-2">
                              <UploadCloud className={`w-4 h-4 ${retentionAcceptanceMode === 'offline_upload' ? 'text-[#095c7b]' : 'text-slate-400'}`} />
                              <span className="text-xs font-bold text-slate-800">Customer Already Accepted (Offline)</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              Upload customer email approval or signed manual SCF. No signing link sent.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setRetentionAcceptanceMode('electronic_scf')}
                            className={`p-3 rounded-xl border text-left transition-all ${retentionAcceptanceMode === 'electronic_scf'
                                ? 'bg-white border-[#095c7b] ring-2 ring-[#095c7b]/20 shadow-xs'
                                : 'bg-white/60 border-slate-200 hover:bg-white text-slate-600'
                              }`}
                          >
                            <div className="flex items-center gap-2">
                              <Mail className={`w-4 h-4 ${retentionAcceptanceMode === 'electronic_scf' ? 'text-[#095c7b]' : 'text-slate-400'}`} />
                              <span className="text-xs font-bold text-slate-800">Send Electronic Resell Quote</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              Issue digital quote &amp; SCF agreement for customer to sign online.
                            </p>
                          </button>
                        </div>
                      </div>

                      {/* Mode A: Electronic Resell Quote */}
                      {retentionAcceptanceMode === 'electronic_scf' && (
                        <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2.5">
                          <div className="flex items-start gap-2">
                            <Sparkles className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                            <div>
                              <h5 className="text-xs font-bold text-sky-900">Resell Quote Flow</h5>
                              <p className="text-[11.5px] text-sky-800 leading-snug mt-0.5">
                                Launch the Resell workflow to configure services, generate an electronic quote, and email the SCF link to the client for digital signing.
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            onClick={handleOpenResellDialog}
                            disabled={loadingResellLead}
                            className="w-full h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white font-bold flex items-center justify-center gap-1.5 rounded-lg shadow-2xs"
                          >
                            {loadingResellLead ? <Loader className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />}
                            Configure Services &amp; Send Resell Quote
                          </Button>
                        </div>
                      )}

                      {/* Mode B: Offline Acceptance Upload */}
                      {retentionAcceptanceMode === 'offline_upload' && (
                        <div className="space-y-3.5 p-3.5 rounded-xl bg-white border border-emerald-300 shadow-2xs">
                          {/* Acceptance Document Type */}
                          <div>
                            <Label className="text-xs font-semibold text-slate-700 mb-2 block">
                              Acceptance Document Type
                            </Label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <button
                                type="button"
                                onClick={() => setRetentionAcceptanceType('email_acceptance')}
                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${retentionAcceptanceType === 'email_acceptance'
                                    ? 'bg-[#095c7b]/5 border-[#095c7b] ring-2 ring-[#095c7b]/15 shadow-2xs'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                                  }`}
                              >
                                <div className={`p-2 rounded-lg shrink-0 transition-colors ${retentionAcceptanceType === 'email_acceptance'
                                    ? 'bg-[#095c7b] text-white shadow-2xs'
                                    : 'bg-slate-100 text-slate-500'
                                  }`}>
                                  <Mail className="w-4 h-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className={`text-xs font-bold ${retentionAcceptanceType === 'email_acceptance' ? 'text-[#095c7b]' : 'text-slate-800'
                                      }`}>
                                      Email Acceptance
                                    </span>
                                    {retentionAcceptanceType === 'email_acceptance' && (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                                    PDF, screenshot, .eml, or .msg
                                  </p>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => setRetentionAcceptanceType('manual_scf')}
                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${retentionAcceptanceType === 'manual_scf'
                                    ? 'bg-[#095c7b]/5 border-[#095c7b] ring-2 ring-[#095c7b]/15 shadow-2xs'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                                  }`}
                              >
                                <div className={`p-2 rounded-lg shrink-0 transition-colors ${retentionAcceptanceType === 'manual_scf'
                                    ? 'bg-[#095c7b] text-white shadow-2xs'
                                    : 'bg-slate-100 text-slate-500'
                                  }`}>
                                  <FileCheck className="w-4 h-4" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className={`text-xs font-bold ${retentionAcceptanceType === 'manual_scf' ? 'text-[#095c7b]' : 'text-slate-800'
                                      }`}>
                                      Signed Manual SCF
                                    </span>
                                    {retentionAcceptanceType === 'manual_scf' && (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                                    Physical signed form or scan
                                  </p>
                                </div>
                              </button>
                            </div>
                          </div>

                          {/* File Upload Dropzone */}
                          <div>
                            <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                              Upload Proof Document <span className="text-rose-500">*</span>
                            </Label>
                            {acceptanceFile ? (
                              <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs">
                                <div className="flex items-center gap-2 truncate max-w-[80%]">
                                  <Paperclip className="w-4 h-4 text-emerald-700 shrink-0" />
                                  <div className="truncate">
                                    <p className="font-semibold text-emerald-950 truncate">{acceptanceFile.name}</p>
                                    <p className="text-[10.5px] text-emerald-700">{(acceptanceFile.size / 1024).toFixed(1)} KB • {retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed SCF'}</p>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setAcceptanceFile(null)}
                                  className="h-7 px-2 text-rose-600 hover:bg-rose-50 text-xs"
                                >
                                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                                  Change
                                </Button>
                              </div>
                            ) : (
                              <label className="flex flex-col items-center justify-center border-2 border-dashed border-emerald-300 hover:border-emerald-500 rounded-xl p-4 bg-emerald-50/30 cursor-pointer transition-all">
                                <UploadCloud className="w-6 h-6 text-emerald-600 mb-1" />
                                <span className="text-xs font-semibold text-slate-800">
                                  {retentionAcceptanceType === 'email_acceptance' ? 'Click or drag email proof (.pdf, .eml, .msg, .png, .jpg)' : 'Click or drag signed manual SCF (.pdf, .png, .jpg)'}
                                </span>
                                <span className="text-[11px] text-slate-500 mt-0.5">Maximum file size: 30MB</span>
                                <input
                                  type="file"
                                  accept=".pdf,.png,.jpg,.jpeg,.webp,.eml,.msg"
                                  onChange={handleAcceptanceFileChange}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </div>

                          {/* Confirmer Details */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                                Confirmed By (Contact Name) <span className="text-rose-500">*</span>
                              </Label>
                              <Input
                                value={retentionSignerName}
                                onChange={(e) => setRetentionSignerName(e.target.value)}
                                placeholder="e.g. Jane Smith"
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                            <div>
                              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                                Confirmed By (Email)
                              </Label>
                              <Input
                                type="email"
                                value={retentionSignerEmail}
                                onChange={(e) => setRetentionSignerEmail(e.target.value)}
                                placeholder="e.g. jane@client.com.au"
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                          </div>

                          {/* Acceptance Date & Effective Date */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                                Acceptance Date <span className="text-rose-500">*</span>
                              </Label>
                              <Input
                                type="date"
                                value={retentionAcceptedDate}
                                onChange={(e) => setRetentionAcceptedDate(e.target.value)}
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                            <div>
                              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                                Effective Date Services Apply
                              </Label>
                              <Input
                                type="date"
                                value={retentionEffectiveDate}
                                onChange={(e) => setRetentionEffectiveDate(e.target.value)}
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                          </div>

                          {/* Email Excerpt / Agreement Summary */}
                          <div>
                            <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                              Email Excerpt / Acceptance Note
                            </Label>
                            <Textarea
                              value={retentionExcerptNotes}
                              onChange={(e) => setRetentionExcerptNotes(e.target.value)}
                              placeholder="Paste confirmation text or summary (e.g. 'Customer confirmed via email 26/10 agreeing to revised $14/day rate across 5 days')..."
                              rows={2}
                              className="text-xs bg-white"
                            />
                          </div>

                          {/* Toggle to Review / Adjust Agreed Services */}
                          <div className="pt-2 border-t border-slate-200">
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-xs font-bold text-slate-800 block">Agreed Services Schedule</span>
                                <span className="text-[11px] text-slate-500">
                                  {editServices.length} service(s) configured • Total Est. ${calculateTotalMRR(editServices).toFixed(2)}/mo
                                </span>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setShowServiceEditorInRetention(!showServiceEditorInRetention)}
                                className="h-7 text-xs border-slate-300 font-semibold"
                              >
                                {showServiceEditorInRetention ? 'Hide Service Editor' : 'Review / Adjust Services'}
                              </Button>
                            </div>

                            {/* Collapsible Service Editor */}
                            {showServiceEditorInRetention && (
                              <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-[#095c7b]">Adjust Rates &amp; Days of Week</span>
                                  {!isAddingCustomService && (
                                    <SearchableSelect
                                      value={selectedServiceToAdd}
                                      onValueChange={(val) => {
                                        if (!val) return;
                                        if (val === '__custom__') {
                                          setIsAddingCustomService(true);
                                        } else {
                                          handleAddService(val);
                                        }
                                      }}
                                      options={availableServiceAddOptions}
                                      sortAlphabetically={false}
                                      placeholder="+ Add Service"
                                      searchPlaceholder="Search services..."
                                      emptyMessage="No matching services"
                                      triggerClassName="h-7 w-[170px] text-xs bg-white border-dashed border-[#095c7b] text-[#095c7b] px-2.5 font-semibold"
                                      contentClassName="w-72"
                                    />
                                  )}
                                </div>

                                {/* Custom Service Name Input Box */}
                                {isAddingCustomService && (
                                  <div className="p-2.5 rounded-lg border border-sky-200 bg-sky-50 flex items-center gap-2">
                                    <Input
                                      type="text"
                                      placeholder="Enter custom service name"
                                      value={customServiceName}
                                      onChange={(e) => setCustomServiceName(e.target.value)}
                                      className="h-7 text-xs bg-white flex-1"
                                      autoFocus
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => handleAddService(customServiceName)}
                                      className="h-7 text-xs bg-[#095c7b] text-white"
                                    >
                                      Add
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setIsAddingCustomService(false)}
                                      className="h-7 text-xs text-slate-500"
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                )}

                                {/* Service Items */}
                                <div className="space-y-2">
                                  {editServices.map((srv, idx) => {
                                    const currentDays = parseFrequencyDays(srv.frequency);
                                    const isAdhoc = srv.frequency === 'Adhoc';
                                    const serviceMonthlyCost = calculateServiceMonthlyCost(srv.rate || 0, srv.frequency);
                                    return (
                                      <div key={srv.id || idx} className="p-2.5 rounded-md bg-white border border-slate-200 space-y-2">
                                        <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-2">
                                            <span className="font-bold text-xs text-slate-900 bg-slate-100 px-2 py-0.5 rounded">{srv.name}</span>
                                            <span className="text-[11px] font-semibold text-[#095c7b]">Est. ${serviceMonthlyCost.toFixed(2)}/mo</span>
                                          </div>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => setEditServices(editServices.filter((_, i) => i !== idx))}
                                            className="h-6 px-1.5 text-rose-600 hover:bg-rose-50 text-[11px]"
                                          >
                                            <Trash2 className="w-3 h-3 mr-1" /> Remove
                                          </Button>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 items-center">
                                          <div>
                                            <div className="flex flex-wrap items-center gap-1">
                                              {DAYS_OF_WEEK.map((day) => {
                                                const isSelected = !isAdhoc && currentDays.includes(day);
                                                return (
                                                  <button
                                                    key={day}
                                                    type="button"
                                                    onClick={() => handleToggleServiceDay(idx, day)}
                                                    className={`h-6 px-2 text-[11px] font-bold rounded transition-all ${isSelected ? 'bg-[#095c7b] text-white shadow-2xs' : 'bg-slate-50 text-slate-600 border border-slate-200'
                                                      }`}
                                                  >
                                                    {day}
                                                  </button>
                                                );
                                              })}
                                              <button
                                                type="button"
                                                onClick={() => handleSetAllDays(idx)}
                                                className="h-6 px-1.5 text-[10px] rounded border bg-white text-slate-600 hover:bg-slate-100"
                                              >
                                                All (M-F)
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleSetAdhoc(idx)}
                                                className={`h-6 px-1.5 text-[10px] rounded border transition-all ${isAdhoc ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold' : 'bg-white text-slate-600'
                                                  }`}
                                              >
                                                Adhoc
                                              </button>
                                            </div>
                                          </div>

                                          <div className="flex items-center justify-end gap-2">
                                            <Label className="text-[11px] text-slate-600">Rate ($):</Label>
                                            <Input
                                              type="number"
                                              step="0.01"
                                              value={srv.rate ?? 0}
                                              onChange={(e) => {
                                                const val = parseFloat(e.target.value) || 0;
                                                const updated = [...editServices];
                                                updated[idx] = { ...updated[idx], rate: val };
                                                setEditServices(updated);
                                              }}
                                              className="h-7 w-24 text-xs text-right bg-white"
                                            />
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Compliance / Authorization Affirmation */}
                          <div className="pt-2 border-t border-slate-200">
                            <label className="flex items-start gap-2 cursor-pointer select-none">
                              <Checkbox
                                checked={complianceAffirmed}
                                onCheckedChange={(checked) => setComplianceAffirmed(Boolean(checked))}
                                className="mt-0.5"
                              />
                              <span className="text-[11.5px] text-slate-700 leading-snug">
                                I confirm that the customer has formally authorized this service schedule and pricing via the attached proof document (Terms &amp; Conditions accepted).
                              </span>
                            </label>
                          </div>
                        </div>
                      )}

                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">General Retention Notes</Label>
                        <Textarea
                          placeholder="Log conversation details or agreement notes with client..."
                          value={cancelNotes}
                          onChange={(e) => setCancelNotes(e.target.value)}
                          rows={2}
                          className="text-xs bg-white"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 p-4 rounded-xl bg-rose-50/50 border border-rose-200">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                            Cancellation Type <span className="text-slate-400 font-normal">(Default: Customer)</span>
                          </Label>
                          <Select
                            value={selectedCancellationType}
                            onValueChange={setSelectedCancellationType}
                          >
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue placeholder="Select Type" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Customer">Customer (Customer Cancellation)</SelectItem>
                              <SelectItem value="Franchisee">Franchisee</SelectItem>
                              <SelectItem value="Change of Entity">Change of Entity</SelectItem>
                              <SelectItem value="Relocation">Relocation</SelectItem>
                              <SelectItem value="Data Wash">Data Wash</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Cancellation Stop Date *</Label>
                          <Input
                            type="date"
                            value={trueCancellationDate}
                            onChange={(e) => setTrueCancellationDate(e.target.value)}
                            className="h-9 text-xs bg-white"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Label className="text-xs font-bold text-slate-800">
                            Cancellation Theme, Why & Reason <span className="text-rose-600 font-bold">* Mandatory</span>
                          </Label>
                        </div>
                        <LossReasonPicker
                          cancellationThemes={cancellationThemes}
                          selectedThemeId={selectedThemeId}
                          selectedWhyId={selectedWhyId}
                          selectedReasonId={selectedReasonId}
                          onSelect={(tId, wId, rId) => {
                            setSelectedThemeId(tId);
                            setSelectedWhyId(wId);
                            setSelectedReasonId(rId);
                          }}
                          disabled={submitting}
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">Cancellation Notes</Label>
                        <Textarea
                          placeholder="Final exit notes..."
                          value={cancelNotes}
                          onChange={(e) => setCancelNotes(e.target.value)}
                          rows={2}
                          className="text-xs bg-white"
                        />
                      </div>

                      {/* Proof Document Attachments Section */}
                      <div className="pt-3 border-t border-rose-200/80 space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <Paperclip className="w-3.5 h-3.5 text-[#095c7b]" />
                            Attach Proof Documents / Evidence
                          </Label>
                          <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#095c7b] text-white hover:bg-[#07475f] text-xs font-semibold transition-colors">
                            {uploadingProofFile ? (
                              <Loader className="w-3 h-3 animate-spin" />
                            ) : (
                              <Plus className="w-3.5 h-3.5" />
                            )}
                            Attach Document
                            <input
                              type="file"
                              multiple
                              className="hidden"
                              onChange={handleProofFileUpload}
                              disabled={uploadingProofFile || submitting}
                            />
                          </label>
                        </div>

                        {proofAttachments.length > 0 ? (
                          <div className="space-y-1.5 mt-2">
                            {proofAttachments.map((att, idx) => (
                              <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 text-xs">
                                <a
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-[#095c7b] font-medium hover:underline truncate max-w-[80%]"
                                >
                                  <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                  <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                                </a>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveProofAttachment(idx)}
                                  className="h-6 px-1.5 text-rose-600 hover:bg-rose-50 text-[11px]"
                                  disabled={submitting}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400 italic">No proof documents attached yet.</p>
                        )}
                      </div>
                    </div>
                  )}

                </div>
              )}

              {/* ---------------- EMAIL NOTIFICATION RECIPIENTS SECTION ---------------- */}
              <div className="p-4 rounded-xl border border-sky-200/80 bg-gradient-to-b from-sky-50/70 to-slate-50 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#095c7b]" />
                    <span className="text-xs font-bold text-slate-800">Email Notification Recipients</span>
                    {loadingRecipients && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-sky-600 font-normal">
                        <Loader className="w-3 h-3 animate-spin" /> Resolving franchisee...
                      </span>
                    )}
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 select-none">
                    <input
                      type="checkbox"
                      checked={sendNotificationEmail}
                      onChange={(e) => setSendNotificationEmail(e.target.checked)}
                      className="rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b] h-3.5 w-3.5"
                    />
                    Send Email on Process
                  </label>
                </div>

                {sendNotificationEmail && (
                  <div className="space-y-3 pt-2.5 border-t border-sky-100">
                    {/* TO Recipients */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-[11px] font-bold text-slate-700">
                          TO Address <span className="text-slate-400 font-normal">(Primary Recipient / Franchisee)</span>
                        </Label>
                      </div>
                      <Input
                        type="text"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        placeholder="e.g. franchisee@mailplus.com.au, customer@example.com"
                        className="h-8 text-xs bg-white border-slate-200"
                      />
                      {/* Quick Add suggestions for TO */}
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {recipientSuggestions.franchiseeEmail && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', recipientSuggestions.franchiseeEmail)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors shadow-2xs"
                            title="Add franchisee email"
                          >
                            + Franchisee: {recipientSuggestions.franchiseeEmail}
                          </button>
                        )}
                        {recipientSuggestions.contactEmail && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', recipientSuggestions.contactEmail)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors shadow-2xs"
                            title="Add customer contact email"
                          >
                            + Contact: {recipientSuggestions.contactEmail}
                          </button>
                        )}
                        {userProfile?.email && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', userProfile.email!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors shadow-2xs"
                            title="Add my email"
                          >
                            + Myself: {userProfile.email}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* CC Recipients */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-[11px] font-bold text-slate-700">
                          CC Address <span className="text-slate-400 font-normal">(Internal & Tracking)</span>
                        </Label>
                      </div>
                      <Input
                        type="text"
                        value={emailCc}
                        onChange={(e) => setEmailCc(e.target.value)}
                        placeholder="e.g. mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au"
                        className="h-8 text-xs bg-white border-slate-200"
                      />
                      {/* Quick Add suggestions for CC */}
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleAddEmail('cc', 'mailplusit@mailplus.com.au')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors shadow-2xs"
                        >
                          + mailplusit@mailplus.com.au
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddEmail('cc', 'sarah.hart@mailplus.com.au')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors shadow-2xs"
                        >
                          + sarah.hart@mailplus.com.au
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddEmail('cc', 'alexandra.bathman@mailplus.com.au')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors shadow-2xs"
                        >
                          + alexandra.bathman@mailplus.com.au
                        </button>
                        {userProfile?.email && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('cc', userProfile.email!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors shadow-2xs"
                          >
                            + Myself: {userProfile.email}
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[10.5px] text-slate-500 italic">Separate multiple email addresses with commas. Notification contains the full service and outcome breakdown.</p>
                  </div>
                )}
              </div>

            </div>

            {/* Modal Footer */}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setProcessModalOpen(false);
                  setIsCancellingFromServiceChange(false);
                }}
                disabled={submitting}
              >
                Close
              </Button>

              {selectedRequest.requestType === 'change_of_service' && !isCancellingFromServiceChange ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIsCancellingFromServiceChange(true);
                      setProcessMode('cancel');
                    }}
                    disabled={submitting}
                    className="text-rose-700 border-rose-300 hover:bg-rose-50 font-bold"
                  >
                    <UserMinus className="w-3.5 h-3.5 mr-1 text-rose-600" />
                    Cancel Customer
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleProcessServiceChange('Cancelled')}
                    disabled={submitting}
                    className="text-slate-600 border-slate-200 hover:bg-slate-100"
                  >
                    Dismiss Request
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleProcessServiceChange('Service Change Processed')}
                    disabled={submitting}
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white font-bold"
                  >
                    {submitting ? <Loader /> : 'Apply Service Changes'}
                  </Button>
                </div>
              ) : selectedRequest.requestType === 'change_of_service' && isCancellingFromServiceChange ? (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsCancellingFromServiceChange(false)}
                    disabled={submitting}
                  >
                    Back to Service Change
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleProcessCancellation}
                    disabled={submitting}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
                  >
                    {submitting ? <Loader /> : 'Confirm Cancellation'}
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  onClick={
                    processMode === 'save' &&
                      ['Change Frequency & Update Price', 'Keep Frequency & Update Price', 'Remove Specific Service Item'].includes(cancelSaveStrategy) &&
                      retentionAcceptanceMode === 'electronic_scf'
                      ? handleOpenResellDialog
                      : handleProcessCancellation
                  }
                  disabled={submitting}
                  className={`font-bold text-white ${processMode === 'save' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                >
                  {submitting ? (
                    <Loader />
                  ) : processMode === 'save' ? (
                    (['Change Frequency & Update Price', 'Keep Frequency & Update Price', 'Remove Specific Service Item'].includes(cancelSaveStrategy) && retentionAcceptanceMode === 'electronic_scf')
                      ? 'Launch Resell Quote'
                      : retentionAcceptanceMode === 'offline_upload'
                        ? 'Save Customer & Verify Acceptance'
                        : 'Save Customer'
                  ) : (
                    'Confirm Cancellation'
                  )}
                </Button>
              )}
            </DialogFooter>

          </DialogContent>
        </Dialog>
      )}

      {/* Service Selection / Resell Dialog for Customer Retention */}
      {isResellDialogOpen && fullLeadForResell && (
        <ServiceSelectionDialog
          isOpen={isResellDialogOpen}
          onOpenChange={setIsResellDialogOpen}
          lead={fullLeadForResell}
          mode="Resell"
          onSuccess={handleResellSuccess}
        />
      )}
      {/* Manage Processed Cancellation / Saved Outcome Dialog */}
      {manageCancelTarget && (
        <ManageCancellationDialog
          open={Boolean(manageCancelTarget)}
          onOpenChange={(open) => {
            if (!open) setManageCancelTarget(null);
          }}
          leadId={manageCancelTarget.leadId}
          companyName={manageCancelTarget.companyName || 'Customer'}
          requestId={manageCancelTarget.id}
          currentStatus={manageCancelTarget.status === 'Saved' ? 'Saved' : 'Cancelled'}
          initialCancellationDate={
            manageCancelTarget.trueServiceCancellationDate ||
            manageCancelTarget.cancellationDate ||
            undefined
          }
          initialThemeId={(manageCancelTarget as any).cancellationThemeId || undefined}
          initialWhyId={(manageCancelTarget as any).cancellationWhyId || undefined}
          initialReasonId={(manageCancelTarget as any).cancellationReasonId || undefined}
          initialCancellationType={manageCancelTarget.cancellationType || undefined}
          initialNotes={manageCancelTarget.notes || undefined}
          initialSaveStrategy={(manageCancelTarget as any).saveStrategy || undefined}
          initialProcessCommission={Boolean(
            manageCancelTarget.processCommission ?? manageCancelTarget.isEligibleForCommission
          )}
          cancellationThemes={cancellationThemes}
          onSuccess={() => {
            setManageCancelTarget(null);
            fetchRequests();
          }}
        />
      )}

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
