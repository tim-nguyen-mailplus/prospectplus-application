"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { usePerformance } from '@/hooks/use-performance';
import type { Lead, Activity, LeadStatus, Appointment, VisitNote, LeadBucket } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import { calculatePrevMonthRealizationCohort, type ExtendedInvoice } from '@/lib/mrr-realization';
import { PrevMonthCohortWidget } from './prev-month-cohort-widget';
import { LeadCampaign, getLeadCampaigns } from '@/services/lead-campaigns';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { 
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid, LineChart, Line, AreaChart, Area, LabelList
} from 'recharts';
import { 
  Phone, Percent, Filter, SlidersHorizontal, X, Star, Calendar as CalendarIcon, Goal, TrendingUp, BarChart3, RefreshCw, 
  Flame, AlertCircle, ExternalLink, Layers, Send, User, Download, FileSpreadsheet, ClipboardCheck, CalendarCheck, Clock, ArrowRight, Info, Briefcase, DollarSign, BookOpen
} from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { 
  format, startOfDay, endOfDay, isValid, parseISO,
  startOfMonth, endOfMonth, subDays, startOfWeek, endOfWeek,
  subMonths, subWeeks, isWeekend
} from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from './ui/badge';
import { ScrollArea } from './ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MultiSelectCombobox, type Option } from './ui/multi-select-combobox';
import { collection, query, getDocs, where, limit, documentId, collectionGroup } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { getAllFranchisees } from '@/services/firebase';
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver';
import type { Franchisee } from '@/lib/types';
import { LeadStatusBadge } from './lead-status-badge';
import { BucketBreakdownBar } from './bucket-breakdown-bar';
import { StatusOutcomeBanner, StatusOutcomeGuideModal } from './status-outcome-guide';
import { cn, getQuickDateRange, isManualActivity, parseDateString, getLeadDisplayDateValue, getLeadDisplayDateLabel } from '@/lib/utils';
import Link from 'next/link';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { AnimatedNumber } from '@/components/ui/animated-number';
import * as XLSX from 'xlsx';

const COLORS = ['#095c7b', '#38bdf8', '#fbbf24', '#f87171', '#a78bfa', '#f472b6', '#34d399', '#2dd4bf'];

const leadStatuses: LeadStatus[] = [
    'New', 'Priority Lead', 'Priority Field Lead', 'Contacted', 'Qualified', 'Appointment Booked', 'Unqualified', 
    'Lost', 'Lost Customer', 'Won', 'LPO Review', 'In Progress', 'Connected', 'High Touch', 
    'Pre Qualified', 'Trialing ShipMate', 'Reschedule', 'LocalMile Pending', 'LocalMile Opportunity', 
    'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'In Qualification', 'Quote Sent', 'Out of Territory', 'Future Follow-up', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'
];

const SectionHelp = ({ content }: { content: React.ReactNode }) => (
  <Popover>
    <PopoverTrigger asChild>
      <button 
        type="button" 
        className="inline-flex items-center justify-center rounded-full w-4 h-4 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus:outline-none shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <Info className="h-3 w-3" />
      </button>
    </PopoverTrigger>
    <PopoverContent className="w-80 p-4 text-xs space-y-2 shadow-lg border bg-popover text-popover-foreground z-50 leading-relaxed font-normal" onClick={(e) => e.stopPropagation()}>
      {content}
    </PopoverContent>
  </Popover>
);

const getStageHelpContent = (stageName: string, count: number, totalLeads: number, percentage: number) => {
  switch (stageName) {
    case 'New / Prospecting':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-slate-900 border-b pb-1">New / Prospecting Stage</p>
          <p><strong className="text-sky-700">{count} Stage Count:</strong> Leads sitting in initial <strong>New</strong> or <strong>Unqualified</strong> status ({percentage}% of pipeline).</p>
          <p><strong className="text-[#095c7b]">{totalLeads} Total Sourced:</strong> Combined volume of leads created in the selected date range across <em>all 7 pipeline stages</em>.</p>
        </div>
      );
    case 'Priority & Hot Leads':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-amber-900 border-b pb-1">Priority &amp; Hot Leads Stage</p>
          <p><strong className="text-amber-800">{count} Stage Count:</strong> High-priority leads requiring urgent sales focus ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Priority Lead, Priority Field Lead, Hot Lead</em>.</p>
        </div>
      );
    case 'Active Engagement':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-indigo-900 border-b pb-1">Active Engagement Stage</p>
          <p><strong className="text-indigo-800">{count} Stage Count:</strong> Leads actively in outreach or qualification dialogues ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Contacted, Connected, In Progress, Reschedule, In Qualification, Pre Qualified, Appointment Booked</em>.</p>
        </div>
      );
    case 'High-Intent / Opportunity':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-purple-900 border-b pb-1">High-Intent / Opportunity Stage</p>
          <p><strong className="text-purple-800">{count} Stage Count:</strong> Advanced leads with active quotes, accepted SCFs, or ongoing free trials ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Qualified, Quote Sent, SCF Accepted, Free Trial, Trialing ShipMate, LocalMile Pending, LPO Review</em>.</p>
        </div>
      );
    case 'Converted':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-emerald-900 border-b pb-1">Converted Stage (Won)</p>
          <p><strong className="text-emerald-800">{count} Stage Count:</strong> Successfully closed and signed paying customer accounts ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Won, Signed, Customer</em>.</p>
        </div>
      );
    case 'Closed / Lost':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-rose-900 border-b pb-1">Closed / Lost Stage</p>
          <p><strong className="text-rose-800">{count} Stage Count:</strong> Leads marked as lost, lost customer, or out of service territory ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Lost, Lost Customer, Out of Territory</em>.</p>
        </div>
      );
    case 'Inactive / Future Follow Up':
      return (
        <div className="space-y-1.5">
          <p className="font-bold text-amber-900 border-b pb-1">Inactive / Future Follow Up Stage</p>
          <p><strong className="text-amber-800">{count} Stage Count:</strong> Leads on brush-off or future follow-up for potential later re-engagement ({percentage}% of pipeline).</p>
          <p className="text-slate-600">Includes statuses: <em>Email Brush Off, Future Follow-up</em>.</p>
        </div>
      );
    default:
      return <div>Stage metric details for {stageName}.</div>;
  }
};

// Helper to check if status is Signed/Won/Customer
const isSignedStatus = (status: string): boolean => {
    const s = status || '';
    return ['Won', 'Signed', 'Customer'].includes(s);
};

// Helper to verify if a signed lead signed up within the active date filter range
const isRecentlySignedUp = (
  lead: Lead,
  leadActivities: Activity[],
  dateRange?: DateRange,
  dateFilterType?: string
): boolean => {
  const status = lead.customerStatus || lead.status;
  const isWonStatus = status === 'Won' || status === 'Signed' || !!lead.signedUpAt;
  if (!isWonStatus) return false;

  // If no date range filter is set, match any Won/Signed lead
  if (!dateRange?.from) return true;

  const fromDate = startOfDay(dateRange.from);
  const toDate = dateRange.to ? endOfDay(dateRange.to) : endOfDay(dateRange.from);

  // Check 1: Explicit signedUpAt date field
  if (lead.signedUpAt) {
    const parsedSignedUp = parseDateString(lead.signedUpAt);
    if (parsedSignedUp) {
      return parsedSignedUp >= fromDate && parsedSignedUp <= toDate;
    }
  }

  // Check 2: Status transition activity to 'Won' or 'Signed'
  const signedActivity = leadActivities.find(
    act => act.notes && /Status changed to (Won|Signed)/i.test(act.notes)
  );
  if (signedActivity) {
    const parsedActDate = parseDateString(signedActivity.date);
    if (parsedActDate) {
      return parsedActDate >= fromDate && parsedActDate <= toDate;
    }
  }

  // Check 3: If dateFilterType is 'signedUpAt', dateMatch in filteredLeads already verified range
  if (dateFilterType === 'signedUpAt') return true;

  // Check 4: Fallback for leads created during the period if signedUpAt is missing
  if (lead.dateLeadEntered) {
    const parsedEntered = parseDateString(lead.dateLeadEntered);
    if (parsedEntered) {
      return parsedEntered >= fromDate && parsedEntered <= toDate;
    }
  }

  return false;
};

// Group Statuses into 7 Logical Phases
const getPipelinePhase = (status: string): string => {
  let s = (status || 'New').trim();
  if (s === 'SUSPECT-Unqualified' || s === 'SUSPECT - Unqualified' || s.toUpperCase() === 'SUSPECT-UNQUALIFIED' || s.toUpperCase().startsWith('SUSPECT')) {
    s = 'New';
  }
  if (['Priority Lead', 'Priority Field Lead', 'Hot Lead'].includes(s)) {
    return 'Priority & Hot Leads';
  }
  if (['New', 'Unqualified', 'Address Check', 'Address Confirmed'].includes(s)) {
    return 'New / Prospecting';
  }
  if (['Contacted', 'Connected', 'In Progress', 'Reschedule', 'In Qualification', 'Pre Qualified', 'Appointment Booked', 'No Answer'].includes(s)) {
    return 'Active Engagement';
  }
  if (['Qualified', 'Prospect Opportunity', 'Customer Opportunity', 'LocalMile Opportunity', 'Quote Sent', 'Quote Accepted', 'Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'LocalMile Pending', 'LPO Review', 'LPO Opportunity', 'High Touch'].includes(s)) {
    return 'High-Intent / Opportunity';
  }
  if (['Won', 'Signed', 'Customer'].includes(s)) {
    return 'Converted';
  }
  if (['Lost', 'Lost Customer', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'].includes(s)) {
    return 'Closed / Lost';
  }
  if (['Email Brush Off', 'Future Follow-up'].includes(s)) {
    return 'Inactive / Future Follow Up';
  }
  return 'New / Prospecting';
};

const BUCKET_DISPLAY_NAMES: Record<string, string> = {
  outbound: 'Outbound (Dialer)',
  field_sales: 'Field Sales',
  inbound: 'Inbound',
  account_manager: 'Account Manager',
  customer_success: 'Customer Success',
  nurture: 'Nurture',
  marketing: 'Marketing',
  lpo_plus: 'LPO Plus',
  multisite: 'Multisite',
  unassigned: 'Unassigned'
};

const getLeadBucketLabel = (lead: Lead): string => {
  const b = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
  return BUCKET_DISPLAY_NAMES[b] || b.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
};

const isFranchiseeGeneratedLead = (lead: Lead, userProfile?: any): boolean => {
  if (lead.isZeeCreated || lead.franchiseeReviewPending) return true;
  if (lead.customerSource === 'Franchisee Generated' || lead.leadSource === 'Franchisee Generated' || lead.campaign === 'Franchisee Generated' || lead.leadSource === '-4') return true;
  if (lead.createdByRole && (lead.createdByRole === 'Franchisee' || lead.createdByRole.toLowerCase() === 'franchisee')) return true;
  if (userProfile && lead.createdByUid && lead.createdByUid === userProfile.uid) return true;
  return false;
};

const STAGE_COLOR_STYLES: Record<string, {
  cardBg: string;
  cardBorder: string;
  titleColor: string;
  countColor: string;
  barBg: string;
  badgeBg: string;
  topAccent: string;
}> = {
  'New / Prospecting': {
    cardBg: 'bg-white hover:bg-sky-50/40',
    cardBorder: 'border-slate-200/80 hover:border-sky-300',
    titleColor: 'text-sky-700',
    countColor: 'text-sky-950',
    barBg: 'bg-sky-500',
    badgeBg: 'bg-sky-50/80 border-sky-200/80',
    topAccent: 'from-sky-400 to-sky-600'
  },
  'Priority & Hot Leads': {
    cardBg: 'bg-white hover:bg-amber-50/40',
    cardBorder: 'border-slate-200/80 hover:border-amber-300',
    titleColor: 'text-amber-700',
    countColor: 'text-amber-950',
    barBg: 'bg-amber-500',
    badgeBg: 'bg-amber-50/80 border-amber-200/80',
    topAccent: 'from-amber-400 to-orange-500'
  },
  'Active Engagement': {
    cardBg: 'bg-white hover:bg-indigo-50/40',
    cardBorder: 'border-slate-200/80 hover:border-indigo-300',
    titleColor: 'text-indigo-700',
    countColor: 'text-indigo-950',
    barBg: 'bg-indigo-500',
    badgeBg: 'bg-indigo-50/80 border-indigo-200/80',
    topAccent: 'from-indigo-400 to-indigo-600'
  },
  'High-Intent / Opportunity': {
    cardBg: 'bg-white hover:bg-purple-50/40',
    cardBorder: 'border-slate-200/80 hover:border-purple-300',
    titleColor: 'text-purple-700',
    countColor: 'text-purple-950',
    barBg: 'bg-purple-500',
    badgeBg: 'bg-purple-50/80 border-purple-200/80',
    topAccent: 'from-purple-500 to-violet-600'
  },
  'Converted': {
    cardBg: 'bg-white hover:bg-emerald-50/40',
    cardBorder: 'border-emerald-200 hover:border-emerald-400',
    titleColor: 'text-emerald-700',
    countColor: 'text-emerald-950',
    barBg: 'bg-emerald-600',
    badgeBg: 'bg-emerald-50 border-emerald-200',
    topAccent: 'from-emerald-500 to-teal-500'
  },
  'Closed / Lost': {
    cardBg: 'bg-white hover:bg-rose-50/40',
    cardBorder: 'border-slate-200/80 hover:border-rose-300',
    titleColor: 'text-rose-700',
    countColor: 'text-rose-950',
    barBg: 'bg-rose-500',
    badgeBg: 'bg-rose-50/80 border-rose-200/80',
    topAccent: 'from-rose-500 to-red-600'
  },
  'Inactive / Future Follow Up': {
    cardBg: 'bg-white hover:bg-amber-50/30',
    cardBorder: 'border-slate-200/80 hover:border-amber-300',
    titleColor: 'text-amber-800',
    countColor: 'text-amber-950',
    barBg: 'bg-amber-500',
    badgeBg: 'bg-amber-50/60 border-amber-200/70',
    topAccent: 'from-amber-400 to-yellow-500'
  }
};

const getUserInCharge = (lead: Lead): string => {
  const b = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
  
  if (b === 'outbound' || b === 'inbound') {
    return lead.dialerAssigned || lead.salesRepAssigned || lead.accountManagerAssigned || 'Unassigned';
  }
  if (b === 'field_sales') {
    return lead.fieldRepAssigned || lead.salesRepAssigned || lead.dialerAssigned || 'Unassigned';
  }
  if (b === 'account_manager') {
    return lead.accountManagerAssigned || lead.salesRepAssigned || lead.dialerAssigned || 'Unassigned';
  }
  if (b === 'customer_success') {
    return lead.customerSuccessAssigned || lead.accountManagerAssigned || lead.salesRepAssigned || 'Unassigned';
  }
  return lead.dialerAssigned || lead.accountManagerAssigned || lead.salesRepAssigned || lead.fieldRepAssigned || lead.customerSuccessAssigned || 'Unassigned';
};

let amUsersCache: Set<string> | null = null;
let amUsersCacheTime = 0;
const USER_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export default function SalesSnapshotClient() {
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [activities, setActivities] = useState<(Activity & { leadId: string })[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [invoices, setInvoices] = useState<ExtendedInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const { setLoadTime, setPageName, setIsCustom } = usePerformance();
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    getAllFranchisees().then(frans => setAllFranchisees(frans || [])).catch(() => {});
  }, []);

  useEffect(() => {
    setIsCustom(true);
    setPageName("Sales Snapshot");
  }, [setIsCustom, setPageName]);
  const [progressMsg, setProgressMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  
  // Drilldown & Franchisee states
  const [drilldownType, setDrilldownType] = useState<'mrr' | 'appointments' | 'quotes' | 'scfs' | 'trials' | 'signed' | 'signed_mrr' | 'stage' | null>(null);
  const [selectedStage, setSelectedStage] = useState<string | null>(null);
  const [drilldownSearch, setDrilldownSearch] = useState('');
  const [drilldownStatusFilter, setDrilldownStatusFilter] = useState<string | null>(null);
  const [drilldownBucketFilter, setDrilldownBucketFilter] = useState<string | null>(null);
  const [franchiseeLeadSearch, setFranchiseeLeadSearch] = useState('');
  const [pipelineValueGroupBy, setPipelineValueGroupBy] = useState<'leadType' | 'bucket'>('bucket');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  
  const cacheRef = useRef<{ [key: string]: { leads: Lead[], activities: (Activity & { leadId: string })[], appointments: Appointment[], invoices?: ExtendedInvoice[] } }>({});
  const { userProfile } = useAuth();
  const { toast } = useToast();

  const isFranchisee = Boolean(
    (userProfile?.franchisee && userProfile.franchisee !== 'all') ||
    userProfile?.activeRole === 'Franchisee' ||
    userProfile?.role === 'Franchisee' ||
    userProfile?.role?.toLowerCase().includes('franchisee') ||
    userProfile?.role?.toLowerCase().includes('owner') ||
    userProfile?.activeRole?.toLowerCase().includes('owner') ||
    (Array.isArray(userProfile?.assignedRoles) && userProfile.assignedRoles.some((r: string) => r.toLowerCase().includes('franchisee') || r.toLowerCase().includes('owner')))
  ) && !['Admin', 'Super Admin', 'System Admin', 'Head Office', 'National Manager'].includes(userProfile?.activeRole || userProfile?.role || '');

  const [availableCampaigns, setAvailableCampaigns] = useState<LeadCampaign[]>([]);

  useEffect(() => {
    getLeadCampaigns().then((camps: LeadCampaign[]) => setAvailableCampaigns(camps.filter((c: LeadCampaign) => c.isActive))).catch(console.error);
  }, []);

  const [filters, setFilters] = useState({
    dateFilterType: 'activityDate' as 'activityDate' | 'dateLeadEntered' | 'quoteSentAt' | 'signedUpAt' | 'scfAcceptedAt' | 'trialStartedAt',
    dateRange: { from: startOfMonth(new Date()), to: endOfMonth(new Date()) } as DateRange | undefined,
    cohortMonthsCount: 1,
    franchisee: [] as string[],
    status: [] as string[],
    bucket: [] as string[],
    accountManager: [] as string[],
    dialer: [] as string[],
    campaign: 'all',
  });

  const [appliedFilters, setAppliedFilters] = useState({
    dateFilterType: 'activityDate' as 'activityDate' | 'dateLeadEntered' | 'quoteSentAt' | 'signedUpAt' | 'scfAcceptedAt' | 'trialStartedAt',
    dateRange: { from: startOfMonth(new Date()), to: endOfMonth(new Date()) } as DateRange | undefined,
    cohortMonthsCount: 1,
    franchisee: [] as string[],
    status: [] as string[],
    bucket: [] as string[],
    accountManager: [] as string[],
    dialer: [] as string[],
    campaign: 'all',
  });

  const hasUnappliedFilters = useMemo(() => {
    return filters.dateFilterType !== appliedFilters.dateFilterType ||
           filters.dateRange?.from?.getTime() !== appliedFilters.dateRange?.from?.getTime() ||
           filters.dateRange?.to?.getTime() !== appliedFilters.dateRange?.to?.getTime() ||
           filters.cohortMonthsCount !== appliedFilters.cohortMonthsCount ||
           filters.campaign !== appliedFilters.campaign ||
           JSON.stringify(filters.franchisee) !== JSON.stringify(appliedFilters.franchisee) ||
           JSON.stringify(filters.status) !== JSON.stringify(appliedFilters.status) ||
           JSON.stringify(filters.bucket) !== JSON.stringify(appliedFilters.bucket) ||
           JSON.stringify(filters.accountManager) !== JSON.stringify(appliedFilters.accountManager) ||
           JSON.stringify(filters.dialer) !== JSON.stringify(appliedFilters.dialer);
  }, [filters, appliedFilters]);

  const applyFilters = () => {
    setAppliedFilters(filters);
  };

  const clearFilters = () => {
    const defaultFilters = {
      dateFilterType: 'activityDate' as const,
      dateRange: { from: startOfMonth(new Date()), to: endOfMonth(new Date()) },
      cohortMonthsCount: 1,
      franchisee: [],
      status: [],
      bucket: [],
      accountManager: [],
      dialer: [],
      campaign: 'all',
    };
    setFilters(defaultFilters);
    setAppliedFilters(defaultFilters);
  };

  const fetchData = useCallback(async () => {
    if (!userProfile) return;
    setLoading(true);
    setError(null);
    console.time("Sales Snapshot - Load Time");
    const startTimePerf = performance.now();
    setProgressMsg("Connecting to Firestore...");

    try {
        let startISO = '';
        if (appliedFilters.dateRange?.from) {
            startISO = startOfDay(appliedFilters.dateRange.from).toISOString();
        } else {
            // Optimized default rolling window: Default fallback to past 30 days for maximum speed
            startISO = subDays(new Date(), 30).toISOString();
        }
        const endISO = appliedFilters.dateRange?.to 
            ? endOfDay(appliedFilters.dateRange.to).toISOString() 
            : endOfDay(new Date()).toISOString();

        const dateFilterType = appliedFilters.dateFilterType;
        const cacheKey = `${dateFilterType}_${startISO}_${endISO}_${appliedFilters.franchisee.join(',')}_${userProfile?.franchisee || ''}`;

        if (cacheRef.current[cacheKey]) {
            setProgressMsg("Loading from local cache...");
            const cached = cacheRef.current[cacheKey];
            setAllLeads(cached.leads);
            setActivities(cached.activities);
            setAppointments(cached.appointments);
            setInvoices(cached.invoices || []);
            setLoading(false);
            return;
        }

        // 1. Primary Strategy: Server-side reporting API (direct gRPC, lean projection, server memory cached)
        try {
            setProgressMsg("Fetching snapshot metrics from server...");
            const queryParams = new URLSearchParams();
            if (startISO) queryParams.set('startDate', startISO);
            if (endISO) queryParams.set('endDate', endISO);
            if (dateFilterType) queryParams.set('dateFilterType', dateFilterType);
            if (isFranchisee && userProfile?.franchisee) {
                queryParams.set('franchisee', userProfile.franchisee);
            } else if (appliedFilters.franchisee && appliedFilters.franchisee.length > 0) {
                queryParams.set('franchisee', appliedFilters.franchisee.join(','));
            }
            if (isRefreshing) {
                queryParams.set('refresh', 'true');
            }
            if (appliedFilters.cohortMonthsCount) {
                queryParams.set('cohortMonthsCount', String(appliedFilters.cohortMonthsCount));
            }

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 90000);
            const apiRes = await fetch(`/api/reporting/sales-snapshot?${queryParams.toString()}`, {
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            if (apiRes.ok) {
                const json = await apiRes.json();
                if (json && json.success && json.data) {
                    const { leads = [], activities = [], appointments = [], invoices = [] } = json.data;
                    cacheRef.current[cacheKey] = { leads, activities, appointments, invoices };
                    setAllLeads(leads);
                    setActivities(activities);
                    setAppointments(appointments);
                    setInvoices(invoices);
                    setLoading(false);
                    setIsRefreshing(false);
                    console.timeEnd("Sales Snapshot - Load Time");
                    setLoadTime(Math.round(performance.now() - startTimePerf));
                    return;
                }
            } else {
                console.warn(`Sales Snapshot API returned status ${apiRes.status}, falling back to client queries`);
            }
        } catch (apiErr: any) {
            console.warn("Sales Snapshot API fetch failed or timed out, executing optimized client fallback:", apiErr);
        }

        // 2. Fallback: Optimized client queries with safe bounds and limits
        const targetFranchisees = (isFranchisee && userProfile?.franchisee)
            ? [userProfile.franchisee]
            : (appliedFilters.franchisee && appliedFilters.franchisee.length > 0 ? appliedFilters.franchisee : []);

        if (targetFranchisees.length > 0) {
            setProgressMsg("Retrieving franchisee leads & activities...");
            const leadQuery = targetFranchisees.length === 1
                ? query(collection(firestore, 'leads'), where('franchisee', '==', targetFranchisees[0]))
                : query(collection(firestore, 'leads'), where('franchisee', 'in', targetFranchisees.slice(0, 30)));

            const compQuery = targetFranchisees.length === 1
                ? query(collection(firestore, 'companies'), where('franchisee', '==', targetFranchisees[0]))
                : query(collection(firestore, 'companies'), where('franchisee', 'in', targetFranchisees.slice(0, 30)));

            const [fLeadsSnap, fCompSnap] = await Promise.all([
                getDocs(leadQuery),
                getDocs(compQuery)
            ]);
            const zeeLeads: Lead[] = [];
            const zeeLeadItems: { id: string; coll: string }[] = [];
            fLeadsSnap.docs.forEach(doc => {
                zeeLeads.push({ id: doc.id, isFromCompaniesCollection: false, ...doc.data() } as unknown as Lead);
                zeeLeadItems.push({ id: doc.id, coll: 'leads' });
            });
            fCompSnap.docs.forEach(doc => {
                zeeLeads.push({ id: doc.id, isFromCompaniesCollection: true, ...doc.data() } as unknown as Lead);
                zeeLeadItems.push({ id: doc.id, coll: 'companies' });
            });

            // Fetch subcollections in parallel chunks for franchisee leads
            const actList: (Activity & { leadId: string })[] = [];
            const apptList: Appointment[] = [];
            const chunkSize = 25;
            for (let i = 0; i < zeeLeadItems.length; i += chunkSize) {
                const chunk = zeeLeadItems.slice(i, i + chunkSize);
                const chunkRes = await Promise.all(chunk.map(async item => {
                    const [actSnap, apptSnap] = await Promise.all([
                        getDocs(collection(firestore, item.coll, item.id, 'activity')).catch(() => ({ docs: [] })),
                        getDocs(collection(firestore, item.coll, item.id, 'appointments')).catch(() => ({ docs: [] })),
                    ]);
                    const acts = actSnap.docs
                        .map(doc => ({ id: doc.id, leadId: item.id, ...doc.data() } as unknown as (Activity & { leadId: string })))
                        .filter(act => {
                            if (!act.date || act.date < startISO || act.date > endISO) return false;
                            return isManualActivity(act);
                        });
                    const appts = apptSnap.docs
                        .map(doc => ({ id: doc.id, leadId: item.id, ...doc.data() } as unknown as Appointment))
                        .filter(appt => {
                            const dStr = appt.duedate || (appt as any).starttime || (appt as any).date || '';
                            return dStr && dStr >= startISO && dStr <= endISO;
                        });
                    return { acts, appts };
                }));
                chunkRes.forEach(r => {
                    actList.push(...r.acts);
                    apptList.push(...r.appts);
                });
            }

            cacheRef.current[cacheKey] = { leads: zeeLeads, activities: actList, appointments: apptList, invoices: [] };
            setAllLeads(zeeLeads);
            setActivities(actList);
            setAppointments(apptList);
            setInvoices([]);
            setLoading(false);
            setIsRefreshing(false);
            console.timeEnd("Sales Snapshot - Load Time");
            setLoadTime(Math.round(performance.now() - startTimePerf));
            return;
        }

        setProgressMsg("Retrieving activities...");
        
        // Retrieve activities and appointments matching window
        const activityQuery = query(
            collectionGroup(firestore, 'activity'),
            where('date', '>=', startISO),
            where('date', '<=', endISO),
            limit(2500)
        );
        const apptQuery = query(
            collectionGroup(firestore, 'appointments'),
            where('duedate', '>=', startISO),
            where('duedate', '<=', endISO),
            limit(1500)
        );

        // Safe bounded query for invoices with safe limits and NO unbounded fallback
        const invoiceDateMin = startISO.slice(0, 10);
        const boundedInvoiceQuery = query(
            collectionGroup(firestore, 'invoices'),
            where('invoiceDate', '>=', invoiceDateMin),
            limit(300)
        );

        // Retrieve users with module-level caching (15 min TTL)
        const fetchAMUsersPromise = (async () => {
            const now = Date.now();
            if (amUsersCache && (now - amUsersCacheTime < USER_CACHE_TTL_MS)) {
                return amUsersCache;
            }
            const usersSnap = await getDocs(collection(firestore, 'users')).catch(() => ({ docs: [] }));
            const set = new Set<string>();
            usersSnap.docs.forEach(doc => {
                const u = doc.data() || {};
                if (!u.disabled) {
                    if (u.email) set.add(u.email.toLowerCase().trim());
                    const firstName = u.firstName || '';
                    const lastName = u.lastName || '';
                    const fullName = `${firstName} ${lastName}`.trim().toLowerCase();
                    if (fullName) set.add(fullName);
                    if (u.displayName) set.add(u.displayName.toLowerCase().trim());
                }
            });
            amUsersCache = set;
            amUsersCacheTime = now;
            return set;
        })();

        const [activitiesSnap, apptsSnap, amUserIdentifiers, invoicesSnap] = await Promise.all([
            getDocs(activityQuery).catch(() => ({ docs: [] })),
            getDocs(apptQuery).catch(() => ({ docs: [] })),
            fetchAMUsersPromise,
            getDocs(boundedInvoiceQuery).catch(() => ({ docs: [] }))
        ]);

        const actList = activitiesSnap.docs.map(doc => {
            const leadId = doc.ref.parent?.parent?.id || '';
            return { id: doc.id, leadId, ...doc.data() } as unknown as (Activity & { leadId: string });
        }).filter(act => {
            if (!isManualActivity(act)) return false;
            const author = (act.author || '').trim().toLowerCase();
            if (!author || author === 'system' || author === 'api' || author === 'prospectplus' || author.includes('automated')) {
                return false;
            }
            return amUserIdentifiers.size === 0 || amUserIdentifiers.has(author) || (!author.includes('system') && !author.includes('bot') && !author.includes('cron'));
        });

        const apptList = apptsSnap.docs.map(doc => {
            const leadId = doc.ref.parent?.parent?.id || '';
            return { id: doc.id, leadId, ...doc.data() } as unknown as Appointment;
        });

        const invoiceList: ExtendedInvoice[] = invoicesSnap.docs.map(doc => ({
            id: doc.id,
            parentId: doc.ref.parent?.parent?.id,
            ...doc.data()
        } as unknown as ExtendedInvoice));
        setInvoices(invoiceList);

        const activeLeadIds = new Set<string>();
        actList.forEach(act => { if (act.leadId) activeLeadIds.add(act.leadId); });
        apptList.forEach(appt => { if (appt.leadId) activeLeadIds.add(appt.leadId); });

        let leadsList: Lead[] = [];
        const leadMap = new Map<string, Lead>();

        if (dateFilterType === 'activityDate') {
            const leadIdArray = Array.from(activeLeadIds);
            if (leadIdArray.length > 0) {
                setProgressMsg(`Fetching ${leadIdArray.length} active leads...`);
                const chunks: string[][] = [];
                for (let i = 0; i < leadIdArray.length; i += 30) {
                    chunks.push(leadIdArray.slice(i, i + 30));
                }

                // Throttle chunk queries in batches of 6 to avoid WebChannel socket saturation
                const concurrencyLimit = 6;
                for (let i = 0; i < chunks.length; i += concurrencyLimit) {
                    const chunkBatch = chunks.slice(i, i + concurrencyLimit);
                    const leadQueries = chunkBatch.map(chunk => 
                        getDocs(query(collection(firestore, 'leads'), where(documentId(), 'in', chunk)))
                    );
                    const companyQueries = chunkBatch.map(chunk => 
                        getDocs(query(collection(firestore, 'companies'), where(documentId(), 'in', chunk)))
                    );

                    const querySnaps = await Promise.all([...leadQueries, ...companyQueries]);

                    querySnaps.forEach((snap, idx) => {
                        const isCompany = idx >= chunkBatch.length;
                        snap.docs.forEach(doc => {
                            leadMap.set(doc.id, {
                                id: doc.id,
                                isFromCompaniesCollection: isCompany,
                                ...doc.data()
                            } as unknown as Lead);
                        });
                    });
                }
            }

            // Also fetch leads created/entered within the selected date range
            setProgressMsg("Retrieving newly entered leads...");
            const [leadsCreatedSnap, companiesCreatedSnap] = await Promise.all([
                getDocs(query(
                    collection(firestore, 'leads'), 
                    where('dateLeadEntered', '>=', startISO),
                    where('dateLeadEntered', '<=', endISO),
                    limit(1500)
                )).catch(() => ({ docs: [] })),
                getDocs(query(
                    collection(firestore, 'companies'), 
                    where('dateLeadEntered', '>=', startISO),
                    where('dateLeadEntered', '<=', endISO),
                    limit(1500)
                )).catch(() => ({ docs: [] }))
            ]);
            leadsCreatedSnap.docs.forEach(doc => {
                if (!leadMap.has(doc.id)) {
                    leadMap.set(doc.id, { id: doc.id, isFromCompaniesCollection: false, ...doc.data() } as unknown as Lead);
                }
            });
            companiesCreatedSnap.docs.forEach(doc => {
                if (!leadMap.has(doc.id)) {
                    leadMap.set(doc.id, { id: doc.id, isFromCompaniesCollection: true, ...doc.data() } as unknown as Lead);
                }
            });

            // If logged in user is a Franchisee, also retrieve all leads for their franchisee directly
            if (userProfile?.franchisee) {
                const [fLeadsSnap, fCompSnap] = await Promise.all([
                    getDocs(query(collection(firestore, 'leads'), where('franchisee', '==', userProfile.franchisee))),
                    getDocs(query(collection(firestore, 'companies'), where('franchisee', '==', userProfile.franchisee)))
                ]);
                fLeadsSnap.docs.forEach(doc => {
                    if (!leadMap.has(doc.id)) {
                        leadMap.set(doc.id, { id: doc.id, isFromCompaniesCollection: false, ...doc.data() } as unknown as Lead);
                    }
                });
                fCompSnap.docs.forEach(doc => {
                    if (!leadMap.has(doc.id)) {
                        leadMap.set(doc.id, { id: doc.id, isFromCompaniesCollection: true, ...doc.data() } as unknown as Lead);
                    }
                });
            }

            leadsList = Array.from(leadMap.values());
        } else {
            setProgressMsg("Retrieving leads by status date...");
            const leadsQuery = query(
                collection(firestore, 'leads'),
                where(dateFilterType, '>=', startISO),
                where(dateFilterType, '<=', endISO),
                limit(2000)
            );
            const companiesQuery = query(
                collection(firestore, 'companies'),
                where(dateFilterType, '>=', startISO),
                where(dateFilterType, '<=', endISO),
                limit(2000)
            );

            const [leadsSnap, companiesSnap] = await Promise.all([
                getDocs(leadsQuery).catch(() => ({ docs: [] })),
                getDocs(companiesQuery).catch(() => ({ docs: [] }))
            ]);

            const mapDocs = (snap: any, isCompany: boolean) => {
                return snap.docs.map((doc: any) => ({
                    id: doc.id,
                    isFromCompaniesCollection: isCompany,
                    ...doc.data()
                } as unknown as Lead));
            };

            const rawLeads = mapDocs(leadsSnap, false);
            const rawCompanies = mapDocs(companiesSnap, true);

            for (const item of [...rawLeads, ...rawCompanies]) {
                leadMap.set(item.id, item);
            }
        }

        leadsList = Array.from(leadMap.values());

        // Cache the result
        cacheRef.current[cacheKey] = { leads: leadsList, activities: actList, appointments: apptList, invoices: invoiceList };
        setAllLeads(leadsList);
        setActivities(actList);
        setAppointments(apptList);
        setInvoices(invoiceList);
    } catch (e: any) {
        console.error("Sales snapshot load error:", e);
        setError(e.message || "Failed to retrieve reporting data.");
        toast({ variant: 'destructive', title: 'Loading Error', description: 'Could not retrieve sales process data.' });
    } finally {
        setLoading(false);
        setIsRefreshing(false);
        console.timeEnd("Sales Snapshot - Load Time");
        setLoadTime(Math.round(performance.now() - startTimePerf));
    }
  }, [userProfile, appliedFilters, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const franchiseeLookup = useMemo(() => {
    return buildFranchiseeLookup(allFranchisees, allLeads);
  }, [allFranchisees, allLeads]);

  // Client Side Filtering & Aggregation
  const filteredLeads = useMemo(() => {
    return allLeads.filter(lead => {
        if (lead.isDuplicate && !lead.parentLeadId && lead.bucket !== 'multisite') return false;

        // Franchisee role override
        if ((userProfile?.activeRole === 'Franchisee' || userProfile?.role?.toLowerCase() === 'franchisee') && userProfile.franchisee) {
            if (lead.franchisee !== userProfile.franchisee) return false;
        }

        // Status filter
        const statusMatch = appliedFilters.status.length === 0 || 
                            appliedFilters.status.includes(lead.customerStatus || lead.status);

        // Franchisee filter
        const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);

        // Bucket filter
        const resolvedBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
        const bucketMatch = appliedFilters.bucket.length === 0 || appliedFilters.bucket.includes(resolvedBucket);

        // Account Manager filter
        const amMatch = appliedFilters.accountManager.length === 0 ||
                        (lead.accountManagerAssigned && appliedFilters.accountManager.includes(lead.accountManagerAssigned));

        // Dialer filter
        const dialerMatch = appliedFilters.dialer.length === 0 ||
                            (lead.dialerAssigned && appliedFilters.dialer.includes(lead.dialerAssigned));

        // Date Range match
        let dateMatch = true;
        if (appliedFilters.dateRange?.from) {
            const fromDateVal = appliedFilters.dateRange.from;
            const toDateVal = appliedFilters.dateRange.to || appliedFilters.dateRange.from;
            const fromDate = startOfDay(fromDateVal);
            const toDate = endOfDay(toDateVal);

            if (appliedFilters.dateFilterType === 'activityDate') {
                const leadActivities = activities.filter(act => act.leadId === lead.id);
                const hasActivityInWindow = leadActivities.some(act => {
                    const date = new Date(act.date);
                    return date >= fromDate && date <= toDate;
                });
                const parsedEntered = parseDateString(lead.dateLeadEntered);
                const isEnteredInWindow = parsedEntered ? (parsedEntered >= fromDate && parsedEntered <= toDate) : false;

                dateMatch = hasActivityInWindow || isEnteredInWindow;
            } else {
                const dateVal = lead[appliedFilters.dateFilterType];
                const parsedDate = parseDateString(dateVal);
                if (!parsedDate) return false;
                
                dateMatch = parsedDate >= fromDate && parsedDate <= toDate;
            }
        }

        const campaignMatch = !appliedFilters.campaign || appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

        return statusMatch && franchiseeMatch && bucketMatch && amMatch && dialerMatch && dateMatch && campaignMatch;
    });
  }, [allLeads, appliedFilters, userProfile]);

  const filteredLeadIds = useMemo(() => new Set(filteredLeads.map(l => l.id)), [filteredLeads]);

  // Filter activities and appointments based on filtered leads and selected date window
  const filteredActivities = useMemo(() => {
    return activities.filter(act => {
        if (!isManualActivity(act)) return false;
        if (!filteredLeadIds.has(act.leadId)) return false;
        if (appliedFilters.dateRange?.from) {
            const date = new Date(act.date);
            const fromDate = startOfDay(appliedFilters.dateRange.from);
            const toDate = appliedFilters.dateRange.to ? endOfDay(appliedFilters.dateRange.to) : endOfDay(appliedFilters.dateRange.from);
            return date >= fromDate && date <= toDate;
        }
        return true;
    });
  }, [activities, filteredLeadIds, appliedFilters]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter(appt => {
        if (!filteredLeadIds.has(appt.leadId)) return false;
        if (appliedFilters.dateRange?.from) {
            const date = new Date(appt.duedate);
            const fromDate = startOfDay(appliedFilters.dateRange.from);
            const toDate = appliedFilters.dateRange.to ? endOfDay(appliedFilters.dateRange.to) : endOfDay(appliedFilters.dateRange.from);
            return date >= fromDate && date <= toDate;
        }
        return true;
    });
  }, [appointments, filteredLeadIds, appliedFilters]);

  // Comprehensive Metrics Calculations
  const metrics = useMemo(() => {
    const totalLeads = filteredLeads.length;
    
    let quotesCount = 0;
    let scfsCount = 0;
    let trialsCount = 0;
    let wonCount = 0;
    let lostCount = 0;

    // 1. Source distribution
    const sourceMap: Record<string, { total: number; won: number }> = {};
    
    // 2. Bucket and User assignment breakdown
    // Structure: bucket -> user -> count
    const assignmentMap: Record<string, Record<string, number>> = {
      inbound: {},
      outbound: {},
      field_sales: {},
      account_manager: {},
      customer_success: {},
      nurture: {},
      marketing: {},
      multisite: {},
    };

    // 3. Leads Volume Over Time
    const volumeMap: Record<string, number> = {};

    // 4. Average Days in Status
    const statusDurations: Record<string, { totalDays: number; count: number }> = {};

    // 5. Pipeline Value by Lead Type & Bucket
    const typeValueMap: Record<string, number> = {};
    const bucketValueMap: Record<string, number> = {};

    // 6. Pipeline MRR & Signed MRR
    let totalPipelineMRR = 0;
    let totalSignedMRR = 0;
    const mrrStatusMap: Record<string, number> = {};
    // 7. Leads with MRR lists
    const mrrLeadsList: Lead[] = [];
    const signedMrrLeadsList: Lead[] = [];

    // 8. Weekly MRR Pipeline Map
    const weeklyMrrMap: Record<string, { weekKey: string; weekLabel: string; sortDate: string; pipelineMRR: number; signedMRR: number }> = {};

    // 9. Appointments
    const leadApptCounts: Record<string, number> = {};

    filteredLeads.forEach(lead => {
        const status = lead.customerStatus || lead.status;
        const leadActivities = filteredActivities.filter(act => act.leadId === lead.id);
        const isSignedUp = isRecentlySignedUp(lead, leadActivities, appliedFilters.dateRange, appliedFilters.dateFilterType);
        const isSigned = isSignedStatus(status);

        if (status === 'Quote Sent') quotesCount++;
        if ((lead.scfAcceptedAt || (lead.scfLinks && lead.scfLinks.some(s => s.status === 'Accepted'))) && !isSigned) scfsCount++;
        if (lead.trialStartedAt || ['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'LocalMile Opportunity'].includes(status)) trialsCount++;
        if (isSignedUp) wonCount++;
        if (status === 'Lost') lostCount++;

        // Lead source
        const src = lead.customerSource || lead.inboundDetails?.utmSource || 'Other / Direct';
        if (!sourceMap[src]) sourceMap[src] = { total: 0, won: 0 };
        sourceMap[src].total++;
        if (isSignedUp) sourceMap[src].won++;

        // Bucket & User Assignment
        const b = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
        const assignedUser = b === 'customer_success' 
          ? (lead.customerSuccessAssigned || 'Unassigned') 
          : (lead.dialerAssigned || lead.salesRepAssigned || lead.accountManagerAssigned || 'Unassigned');
        if (assignmentMap[b]) {
          assignmentMap[b][assignedUser] = (assignmentMap[b][assignedUser] || 0) + 1;
        }

        // Volume over time (based on Date Lead Created/Entered)
        const createdDateVal = lead.dateLeadEntered || (lead as any).createdAt || (lead as any).created_at || (lead as any).dateCreated;
        const parsedCreated = parseDateString(createdDateVal);
        if (parsedCreated) {
          const dateStr = format(parsedCreated, 'yyyy-MM-dd');
          volumeMap[dateStr] = (volumeMap[dateStr] || 0) + 1;
        }

        // Average Days in Status calculations (timeline trace from activities + explicit fields)
        const enteredDate = parseDateString(lead.dateLeadEntered);
        if (enteredDate) {
          const leadActivities = filteredActivities.filter(act => act.leadId === lead.id);
          
          // Find all status changes in activities
          const statusChanges = leadActivities
            .map(act => {
              if (!act.notes) return null;
              const match = act.notes.match(/Status changed to ([^(]+)/i);
              const dateVal = parseDateString(act.date);
              if (!match || !match[1] || !dateVal) return null;
              const cleanStage = match[1].replace(/\s+via\s+.*$/i, '').trim();
              return { stage: cleanStage, date: dateVal };
            })
            .filter((x): x is { stage: string; date: Date } => x !== null);

          // Seed the timeline with explicit fields if they are set
          const explicitTransitions = [
            { stage: 'New', date: enteredDate },
            { stage: 'Quote Sent', date: parseDateString(lead.quoteSentAt) },
            { stage: 'SCF Accepted', date: parseDateString(lead.scfAcceptedAt) },
            { stage: 'Trial Started', date: parseDateString(lead.trialStartedAt) },
            { stage: 'Won', date: parseDateString(lead.signedUpAt) }
          ].filter(t => t.date !== null) as { stage: string; date: Date }[];

          // Combine both and sort chronologically
          const timelineMap = new Map<string, Date>();
          [...explicitTransitions, ...statusChanges].forEach(t => {
            const existing = timelineMap.get(t.stage);
            if (!existing || t.date < existing) {
              timelineMap.set(t.stage, t.date);
            }
          });

          const timeline = Array.from(timelineMap.entries())
            .map(([stage, date]) => ({ stage, date }))
            .sort((a, b) => a.date.getTime() - b.date.getTime());

          for (let i = 0; i < timeline.length; i++) {
            const start = timeline[i];
            const end = timeline[i + 1] ? timeline[i + 1] : { date: new Date() };
            const diffMs = end.date.getTime() - start.date.getTime();
            const diffDays = Math.max(0, diffMs / (1000 * 3600 * 24));
            
            if (!statusDurations[start.stage]) {
              statusDurations[start.stage] = { totalDays: 0, count: 0 };
            }
            statusDurations[start.stage].totalDays += diffDays;
            statusDurations[start.stage].count++;
          }
        }

        // Pipeline MRR & Signed MRR
        const mrr = calculateMonthlyValue(lead);
        if (mrr > 0) {
          if (isSigned) {
            totalSignedMRR += mrr;
            signedMrrLeadsList.push(lead);
          } else {
            totalPipelineMRR += mrr;
            mrrStatusMap[status] = (mrrStatusMap[status] || 0) + mrr;
            mrrLeadsList.push(lead);
          }

          const bucketLabel = getLeadBucketLabel(lead);
          const leadType = lead.leadType || 'Standard';
          bucketValueMap[bucketLabel] = (bucketValueMap[bucketLabel] || 0) + mrr;
          typeValueMap[leadType] = (typeValueMap[leadType] || 0) + mrr;

          // Weekly MRR Pipeline Breakdown
          const targetDateVal = isSigned 
            ? (lead.signedUpAt || lead.dateLeadEntered || (lead as any).createdAt) 
            : (lead.quoteSentAt || lead.scfAcceptedAt || lead.trialStartedAt || lead.dateLeadEntered || (lead as any).createdAt);
          
          const parsedDate = parseDateString(targetDateVal);
          if (parsedDate) {
            const weekMon = startOfWeek(parsedDate, { weekStartsOn: 1 });
            const sortDate = format(weekMon, 'yyyy-MM-dd');
            const weekLabel = `w/c ${format(weekMon, 'dd MMM')}`;

            if (!weeklyMrrMap[sortDate]) {
              weeklyMrrMap[sortDate] = {
                weekKey: sortDate,
                weekLabel,
                sortDate,
                pipelineMRR: 0,
                signedMRR: 0
              };
            }

            if (isSigned) {
              weeklyMrrMap[sortDate].signedMRR += mrr;
            } else {
              weeklyMrrMap[sortDate].pipelineMRR += mrr;
            }
          }
        }
    });

    const quoteRate = totalLeads > 0 ? (quotesCount / totalLeads) * 100 : 0;
    const winRate = totalLeads > 0 ? (wonCount / totalLeads) * 100 : 0;
    const sourceData = Object.entries(sourceMap).map(([name, data]) => ({
      name,
      Leads: data.total,
      Wins: data.won,
      ConversionRate: parseFloat(((data.won / data.total) * 100).toFixed(1))
    })).sort((a, b) => b.Leads - a.Leads);

    // Format Volume Over Time Chart data
    const volumeData = Object.entries(volumeMap).map(([date, count]) => ({
      date,
      formattedDate: isValid(parseISO(date)) ? format(parseISO(date), 'dd MMM') : date,
      count
    })).sort((a, b) => a.date.localeCompare(b.date));

    // Format Average Days in Status data
    const avgDaysData = Object.entries(statusDurations)
      .map(([name, data]) => ({
        name,
        value: parseFloat((data.totalDays / data.count).toFixed(1))
      }))
      .filter(item => {
        const normalized = item.name.toLowerCase();
        const isLost = normalized.includes('lost') || normalized.includes('unqualified') || normalized.includes('brush off') || normalized.includes('out of territory');
        const isWonSigned = normalized.includes('won') || normalized.includes('signed');
        return !isLost && !isWonSigned;
      })
      .sort((a, b) => b.value - a.value);

    // Format Pipeline Value by Lead Type data
    const typeValueData = Object.entries(typeValueMap).map(([name, value]) => ({
      name,
      value
    })).sort((a, b) => b.value - a.value);

    // Format Pipeline Value by Bucket data
    const bucketValueData = Object.entries(bucketValueMap).map(([name, value]) => ({
      name,
      value
    })).sort((a, b) => b.value - a.value);

    // Format Pipeline MRR status distribution
    const mrrStatusData = Object.entries(mrrStatusMap).map(([name, value]) => ({
      name,
      value
    })).sort((a, b) => b.value - a.value);

    // Activity Leaderboard calculation (Excluding Automated Activities & System Logs)
    const actLeaderboardMap: Record<string, { name: string; Calls: number; Emails: number; Meetings: number; Updates: number; Total: number }> = {};
    filteredActivities.forEach(act => {
      if (!isManualActivity(act)) return; // Only count actions manually performed by the user

      const author = act.author || 'Unknown Rep';

      if (!actLeaderboardMap[author]) {
        actLeaderboardMap[author] = { name: author, Calls: 0, Emails: 0, Meetings: 0, Updates: 0, Total: 0 };
      }
      if (act.type === 'Call') actLeaderboardMap[author].Calls++;
      else if (act.type === 'Email') actLeaderboardMap[author].Emails++;
      else if (act.type === 'Meeting') actLeaderboardMap[author].Meetings++;
      else actLeaderboardMap[author].Updates++;
      actLeaderboardMap[author].Total++;
    });
    const activityLeaderboard = Object.values(actLeaderboardMap).sort((a, b) => b.Total - a.Total);

    // Appointment count per lead
    filteredAppointments.forEach(appt => {
      leadApptCounts[appt.leadId] = (leadApptCounts[appt.leadId] || 0) + 1;
    });

    const uniqueLeadsWithAppointments = Object.keys(leadApptCounts).length;
    const totalAppointments = filteredAppointments.length;

    // Appointment Conversion Efficiency
    // Ratios of unique leads with appointments converting to Won, Quote, Trial, or Lost
    let apptWon = 0;
    let apptTrial = 0;
    let apptQuote = 0;
    let apptLost = 0;
    filteredLeads.forEach(lead => {
      if (leadApptCounts[lead.id]) {
        const status = lead.customerStatus || lead.status;
        const leadActivities = filteredActivities.filter(act => act.leadId === lead.id);
        const isSignedUp = isRecentlySignedUp(lead, leadActivities, appliedFilters.dateRange, appliedFilters.dateFilterType);
        if (isSignedUp) apptWon++;
        else if (['Trialing ShipMate', 'Free Trial'].includes(status)) apptTrial++;
        else if (status === 'Quote Sent') apptQuote++;
        else if (status === 'Lost') apptLost++;
      }
    });

    const appointmentEfficiency = {
      won: uniqueLeadsWithAppointments > 0 ? (apptWon / uniqueLeadsWithAppointments) * 100 : 0,
      trial: uniqueLeadsWithAppointments > 0 ? (apptTrial / uniqueLeadsWithAppointments) * 100 : 0,
      quote: uniqueLeadsWithAppointments > 0 ? (apptQuote / uniqueLeadsWithAppointments) * 100 : 0,
      lost: uniqueLeadsWithAppointments > 0 ? (apptLost / uniqueLeadsWithAppointments) * 100 : 0,
    };

    // Pipeline Stages (7 groups)
    const pipelinePhasesMap: Record<string, number> = {
      'New / Prospecting': 0,
      'Priority & Hot Leads': 0,
      'Active Engagement': 0,
      'High-Intent / Opportunity': 0,
      'Converted': 0,
      'Closed / Lost': 0,
      'Inactive / Future Follow Up': 0
    };
    filteredLeads.forEach(lead => {
      const phase = getPipelinePhase(lead.customerStatus || lead.status);
      pipelinePhasesMap[phase]++;
    });

    const pipelineStagesData = Object.entries(pipelinePhasesMap).map(([name, count]) => ({
      name,
      count,
      percentage: totalLeads > 0 ? parseFloat(((count / totalLeads) * 100).toFixed(1)) : 0
    }));

    // Franchisee performance table data
    const franchiseePerf = filteredLeads.reduce((acc, lead) => {
        const f = franchiseeLookup.resolveName(lead.franchisee, lead) || 'Unassigned';
        if (!acc[f]) {
            acc[f] = { name: f, total: 0, quotes: 0, trials: 0, wins: 0 };
        }
        acc[f].total++;
        const status = lead.customerStatus || lead.status;
        const leadActivities = filteredActivities.filter(act => act.leadId === lead.id);
        const isSignedUp = isRecentlySignedUp(lead, leadActivities, appliedFilters.dateRange, appliedFilters.dateFilterType);

        if (status === 'Quote Sent') acc[f].quotes++;
        if (lead.trialStartedAt || ['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'LocalMile Opportunity'].includes(status)) acc[f].trials++;
        if (isSignedUp) acc[f].wins++;
        return acc;
    }, {} as Record<string, { name: string; total: number; quotes: number; trials: number; wins: number }>);

    const franchiseeData = Object.values(franchiseePerf).sort((a, b) => b.total - a.total);

    // Format Weekly MRR Data
    const weeklyMrrData = Object.values(weeklyMrrMap).sort((a, b) => a.sortDate.localeCompare(b.sortDate));

    return {
        totalLeads,
        quotesCount,
        scfsCount,
        trialsCount,
        wonCount,
        quoteRate,
        winRate,
        sourceData,
        assignmentMap,
        volumeData,
        avgDaysData,
        typeValueData,
        bucketValueData,
        weeklyMrrData,
        totalPipelineMRR,
        totalSignedMRR,
        mrrStatusData,
        mrrLeadsList,
        signedMrrLeadsList,
        activityLeaderboard,
        uniqueLeadsWithAppointments,
        totalAppointments,
        leadApptCounts,
        appointmentEfficiency,
        pipelineStagesData,
        franchiseeData
    };
  }, [filteredLeads, filteredActivities, filteredAppointments, appliedFilters.dateFilterType, appliedFilters.dateRange]);

  const cohortFilteredLeads = useMemo(() => {
    return allLeads.filter(lead => {
        if (lead.isDuplicate && !lead.parentLeadId && lead.bucket !== 'multisite') return false;

        // Franchisee role override
        if ((userProfile?.activeRole === 'Franchisee' || userProfile?.role?.toLowerCase() === 'franchisee') && userProfile.franchisee) {
            if (lead.franchisee !== userProfile.franchisee) return false;
        }

        // Status filter
        const statusMatch = appliedFilters.status.length === 0 || 
                            appliedFilters.status.includes(lead.customerStatus || lead.status);

        // Franchisee filter
        const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);

        // Bucket filter
        const resolvedBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
        const bucketMatch = appliedFilters.bucket.length === 0 || appliedFilters.bucket.includes(resolvedBucket);

        // Account Manager filter
        const amMatch = appliedFilters.accountManager.length === 0 ||
                        (lead.accountManagerAssigned && appliedFilters.accountManager.includes(lead.accountManagerAssigned));

        // Dialer filter
        const dialerMatch = appliedFilters.dialer.length === 0 ||
                            (lead.dialerAssigned && appliedFilters.dialer.includes(lead.dialerAssigned));

        const campaignMatch = !appliedFilters.campaign || appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

        return statusMatch && franchiseeMatch && bucketMatch && amMatch && dialerMatch && campaignMatch;
    });
  }, [allLeads, appliedFilters, userProfile]);

  const prevMonthSummary = useMemo(() => {
    return calculatePrevMonthRealizationCohort(
      cohortFilteredLeads, 
      invoices, 
      appliedFilters.dateRange, 
      appliedFilters.cohortMonthsCount || 1
    );
  }, [cohortFilteredLeads, invoices, appliedFilters.dateRange, appliedFilters.cohortMonthsCount]);

  const activeDrilldownLeads = useMemo(() => {
    if (!drilldownType) return [];
    return filteredLeads.filter(l => {
      const status = l.customerStatus || l.status;
      const isSigned = isSignedStatus(status);

      if (drilldownType === 'mrr') return !isSigned && calculateMonthlyValue(l) > 0;
      if (drilldownType === 'signed_mrr') return isSigned && calculateMonthlyValue(l) > 0;
      if (drilldownType === 'appointments') return (metrics.leadApptCounts[l.id] || 0) > 0;
      if (drilldownType === 'quotes') return status === 'Quote Sent';
      if (drilldownType === 'scfs') {
        return !isSigned && (!!l.scfAcceptedAt || status === 'Quote Accepted' || (l.scfLinks && l.scfLinks.some(s => s.status === 'Accepted')));
      }
      if (drilldownType === 'trials') {
        return !!l.trialStartedAt || ['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'LocalMile Opportunity'].includes(status);
      }
      if (drilldownType === 'signed') {
        const leadActs = activities.filter(a => a.leadId === l.id);
        return isRecentlySignedUp(l, leadActs, appliedFilters.dateRange, appliedFilters.dateFilterType);
      }
      if (drilldownType === 'stage' && selectedStage) {
        return getPipelinePhase(l.customerStatus || l.status) === selectedStage;
      }
      return false;
    });
  }, [drilldownType, selectedStage, filteredLeads, activities, metrics.leadApptCounts, appliedFilters.dateRange, appliedFilters.dateFilterType]);

  const statusBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    activeDrilldownLeads.forEach(lead => {
      const s = lead.customerStatus || lead.status || 'New';
      counts[s] = (counts[s] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);
  }, [activeDrilldownLeads]);

  const franchiseeLeadsList = useMemo(() => {
    if (!isFranchisee) return [];
    const zeeGeneratedLeads = filteredLeads.filter(l => isFranchiseeGeneratedLead(l, userProfile));
    if (!franchiseeLeadSearch.trim()) return zeeGeneratedLeads;
    const q = franchiseeLeadSearch.toLowerCase();
    return zeeGeneratedLeads.filter(l => 
      (l.companyName || '').toLowerCase().includes(q) ||
      (l.status || '').toLowerCase().includes(q) ||
      (l.customerStatus || '').toLowerCase().includes(q) ||
      (getUserInCharge(l) || '').toLowerCase().includes(q)
    );
  }, [filteredLeads, isFranchisee, franchiseeLeadSearch, userProfile]);

  // Options lists
  const franchiseeOptions = useMemo(() => {
    return buildFranchiseeFilterOptions(allFranchisees, allLeads);
  }, [allFranchisees, allLeads]);

  const amOptions = useMemo(() => {
    const ams = new Set(allLeads.map(l => l.accountManagerAssigned).filter(Boolean));
    return Array.from(ams).map(a => ({ value: a!, label: a! }));
  }, [allLeads]);

  const dialerOptions = useMemo(() => {
    const dialers = new Set(allLeads.map(l => l.dialerAssigned).filter(Boolean));
    return Array.from(dialers).map(d => ({ value: d!, label: d! }));
  }, [allLeads]);

  const statusOptions = useMemo(() => {
    return leadStatuses.map(s => ({ value: s, label: s === 'Won' ? 'Signed' : s }));
  }, []);

  const bucketOptions = [
    { value: 'inbound', label: 'Inbound' },
    { value: 'outbound', label: 'Outbound' },
    { value: 'field_sales', label: 'Field Sales' },
    { value: 'account_manager', label: 'Account Manager' },
    { value: 'multisite', label: 'Multisite' }
  ];

  // Export drilldown table to CSV helper
  const handleExportDrilldown = (data: Lead[], filename: string) => {
    if (data.length === 0) {
      toast({ title: 'No Data', description: 'List is empty.' });
      return;
    }
    const headers = ['Company Name', 'Prospect+ ID', 'Status', 'Bucket', 'User in Charge', 'Lead Type', 'MRR Value', 'Dialer Assigned', 'AM Assigned', 'Franchisee'];
    const csvContent = [
      headers.join(','),
      ...data.map(lead => [
        `"${lead.companyName.replace(/"/g, '""')}"`,
        `"${(lead.prospectPlusId || lead.id || '').replace(/"/g, '""')}"`,
        `"${lead.customerStatus || lead.status}"`,
        `"${getLeadBucketLabel(lead)}"`,
        `"${getUserInCharge(lead)}"`,
        `"${lead.leadType || ''}"`,
        `"${calculateMonthlyValue(lead)}"`,
        `"${lead.dialerAssigned || ''}"`,
        `"${lead.accountManagerAssigned || ''}"`,
        `"${(franchiseeLookup.resolveName(lead.franchisee, lead) || '').replace(/"/g, '""')}"`
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `${filename}_export_${format(new Date(), 'yyyyMMdd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper to format dates cleanly for Excel
  const formatExcelDate = (val: any): string => {
    if (!val) return '';
    const d = parseDateString(val);
    return d && isValid(d) ? format(d, 'yyyy-MM-dd') : '';
  };

  // Helper to trigger browser download of XLSX workbook
  const triggerExcelDownload = (wb: XLSX.WorkBook, filename: string) => {
    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([excelBuffer], { 
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' 
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${filename}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Comprehensive Excel export for Pipeline Stage Breakdown & Lead Details
  const handleExportPipelineExcel = async () => {
    if (filteredLeads.length === 0) {
      toast({ title: 'No Data', description: 'No leads available to export with current filters.' });
      return;
    }

    try {
      setIsExportingExcel(true);
      const wb = XLSX.utils.book_new();

      // Pre-compute activity counts and appointment counts for each lead
      const leadActCounts: Record<string, number> = {};
      activities.forEach(act => {
        if (act.leadId) {
          leadActCounts[act.leadId] = (leadActCounts[act.leadId] || 0) + 1;
        }
      });
      const leadAppts = metrics.leadApptCounts || {};

      // -------------------------------------------------------------
      // Sheet 1: Pipeline Summary & Operational Milestones
      // -------------------------------------------------------------
      const nowStr = format(new Date(), 'dd MMM yyyy, HH:mm');
      const dateRangeStr = appliedFilters.dateRange?.from && appliedFilters.dateRange?.to
        ? `${format(appliedFilters.dateRange.from, 'dd MMM yyyy')} - ${format(appliedFilters.dateRange.to, 'dd MMM yyyy')}`
        : 'All Time';
      const franchiseeFilterStr = appliedFilters.franchisee.length > 0 
        ? appliedFilters.franchisee.join(', ') 
        : (isFranchisee && userProfile?.franchisee ? userProfile.franchisee : 'All Franchisees');
      const amFilterStr = appliedFilters.accountManager.length > 0 ? appliedFilters.accountManager.join(', ') : 'All Account Managers';
      const dialerFilterStr = appliedFilters.dialer.length > 0 ? appliedFilters.dialer.join(', ') : 'All Dialers';

      const summaryAoa: any[][] = [
        ['PROSPECTPLUS - SALES SNAPSHOT PIPELINE STAGE BREAKDOWN'],
        ['Report Generated:', nowStr],
        ['Date Range Filter:', dateRangeStr],
        ['Date Filter Mode:', appliedFilters.dateFilterType === 'activityDate' ? 'Activity Date' : 'Date Lead Entered'],
        ['Franchisee Filter:', franchiseeFilterStr],
        ['Account Manager Filter:', amFilterStr],
        ['Dialer Filter:', dialerFilterStr],
        ['Total Leads Sourced in Period:', metrics.totalLeads],
        ['Total Pipeline MRR ($):', Number(metrics.totalPipelineMRR.toFixed(2))],
        ['Total Signed MRR ($):', Number(metrics.totalSignedMRR.toFixed(2))],
        ['Overall Signed Win Rate:', `${metrics.winRate.toFixed(1)}%`],
        ['Quotes Quoting Rate:', `${metrics.quoteRate.toFixed(1)}% (${metrics.quotesCount} quotes sent)`],
        ['Quotes Accepted (SCFs):', metrics.scfsCount],
        ['Free Trials Active:', metrics.trialsCount],
        ['Unique Leads with Appointments:', metrics.uniqueLeadsWithAppointments],
        [],
      ];

      // Service Commencement Realization Cohort Block (if available)
      if (prevMonthSummary) {
        summaryAoa.push(
          [`SERVICE COMMENCEMENT REALIZATION COHORT (${prevMonthSummary.prevMonthName || 'Last Month'})`],
          ['Commenced Accounts Count:', prevMonthSummary.signedCount || 0],
          ['Contracted MRR Value ($):', Number((prevMonthSummary.contractedMrr || 0).toFixed(2))],
          ['Actual Billed Invoiced Value ($):', Number((prevMonthSummary.actualInvoicedTotal || 0).toFixed(2))],
          ['MRR Realization Yield Rate:', `${(prevMonthSummary.realizationYield || 0).toFixed(1)}%`],
          []
        );
      }

      // Pipeline Stage Breakdown Table
      summaryAoa.push(
        ['MANAGEMENT & FRANCHISEE PIPELINE STAGE BREAKDOWN'],
        ['Pipeline Stage', 'Lead Count', '% of Total Pipeline', 'Key Milestones & Metrics', 'Associated MRR ($)', 'Included Statuses', 'Operational Focus']
      );

      const stageDescriptions: Record<string, { metrics: string; mrr: number; statuses: string; focus: string }> = {
        'New / Prospecting': {
          metrics: `Total Sourced: ${metrics.totalLeads}`,
          mrr: 0,
          statuses: 'New, Unqualified, Address Check, Address Confirmed',
          focus: 'Initial discovery and intake across inbound/outbound channels'
        },
        'Priority & Hot Leads': {
          metrics: 'Priority & Field Lead focus',
          mrr: 0,
          statuses: 'Priority Lead, Priority Field Lead, Hot Lead',
          focus: 'Immediate callback and urgent sales qualification'
        },
        'Active Engagement': {
          metrics: `Unique Leads with Appointments: ${metrics.uniqueLeadsWithAppointments}`,
          mrr: 0,
          statuses: 'Contacted, Connected, In Progress, Reschedule, In Qualification, Pre Qualified, Appointment Booked, No Answer',
          focus: 'Active phone calling cadence, follow-ups, and scheduled meetings'
        },
        'High-Intent / Opportunity': {
          metrics: `Quotes Sent: ${metrics.quotesCount} (${metrics.quoteRate.toFixed(1)}%) | Accepted: ${metrics.scfsCount} | Free Trials: ${metrics.trialsCount}`,
          mrr: Number(metrics.totalPipelineMRR.toFixed(2)),
          statuses: 'Qualified, Prospect Opportunity, Customer Opportunity, LocalMile Opportunity, Quote Sent, Quote Accepted, Trialing ShipMate, Trialing LocalMile, Free Trial, LocalMile Pending, LPO Review, LPO Opportunity, High Touch',
          focus: 'Proposal delivery, trialing products, and contract acceptance'
        },
        'Converted': {
          metrics: `Signed Win Rate: ${metrics.winRate.toFixed(1)}% | Total Won: ${metrics.wonCount}`,
          mrr: Number(metrics.totalSignedMRR.toFixed(2)),
          statuses: 'Won, Signed, Customer',
          focus: 'Customer service onboarding, commencement, and billing activation'
        },
        'Closed / Lost': {
          metrics: 'Hard lost & unserviceable leads',
          mrr: 0,
          statuses: 'Lost, Lost Customer, Out of Territory, LocalMile Trial Stopped, ShipMate Trial Stopped',
          focus: 'Competitor chosen, unserviceable location, or commercial loss'
        },
        'Inactive / Future Follow Up': {
          metrics: 'Soft brush-off & future nurture',
          mrr: 0,
          statuses: 'Email Brush Off, Future Follow-up',
          focus: 'Long-term automated nurture & future scheduled re-engagement'
        }
      };

      const stageOrder = [
        'New / Prospecting',
        'Priority & Hot Leads',
        'Active Engagement',
        'High-Intent / Opportunity',
        'Converted',
        'Closed / Lost',
        'Inactive / Future Follow Up'
      ];

      stageOrder.forEach(stageName => {
        const stageData = metrics.pipelineStagesData.find(s => s.name === stageName);
        const count = stageData ? stageData.count : 0;
        const pct = stageData ? `${stageData.percentage}%` : '0.0%';
        const meta = stageDescriptions[stageName] || { metrics: '', mrr: 0, statuses: '', focus: '' };

        summaryAoa.push([
          stageName,
          count,
          pct,
          meta.metrics,
          meta.mrr,
          meta.statuses,
          meta.focus
        ]);
      });

      // Total row
      summaryAoa.push([
        'TOTAL PIPELINE',
        metrics.totalLeads,
        '100.0%',
        `Quotes: ${metrics.quotesCount} | SCFs: ${metrics.scfsCount} | Trials: ${metrics.trialsCount}`,
        Number((metrics.totalPipelineMRR + metrics.totalSignedMRR).toFixed(2)),
        'All statuses included',
        'Full operational pipeline'
      ]);

      const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
      wsSummary['!cols'] = [
        { wch: 30 },
        { wch: 14 },
        { wch: 20 },
        { wch: 45 },
        { wch: 22 },
        { wch: 45 },
        { wch: 40 }
      ];
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Pipeline Summary');

      // -------------------------------------------------------------
      // Standard Lead Row Mapper
      // -------------------------------------------------------------
      const leadHeaders = [
        'Pipeline Stage',
        'Company Name',
        'Prospect+ ID',
        'Status',
        'Customer Status',
        'Franchisee',
        'Bucket',
        'User in Charge',
        'Sales Rep Assigned',
        'Account Manager',
        'Dialer Assigned',
        'Field Rep Assigned',
        'Customer Success Assigned',
        'Lead Type',
        'Estimated MRR ($)',
        'Monthly Value ($)',
        'Date Lead Entered',
        'Date Created',
        'Quote Sent Date',
        'Signed Up Date',
        'Trial Started Date',
        'Appointments Count',
        'Activities Count',
        'Campaign / Source',
        'ABN',
        'City',
        'State',
        'Postcode'
      ];

      const leadColWidths = [
        { wch: 26 }, // Pipeline Stage
        { wch: 32 }, // Company Name
        { wch: 18 }, // Prospect+ ID
        { wch: 20 }, // Status
        { wch: 20 }, // Customer Status
        { wch: 22 }, // Franchisee
        { wch: 22 }, // Bucket
        { wch: 22 }, // User in Charge
        { wch: 20 }, // Sales Rep Assigned
        { wch: 20 }, // Account Manager
        { wch: 20 }, // Dialer Assigned
        { wch: 20 }, // Field Rep Assigned
        { wch: 22 }, // Customer Success Assigned
        { wch: 16 }, // Lead Type
        { wch: 18 }, // Estimated MRR ($)
        { wch: 18 }, // Monthly Value ($)
        { wch: 18 }, // Date Lead Entered
        { wch: 18 }, // Date Created
        { wch: 18 }, // Quote Sent Date
        { wch: 18 }, // Signed Up Date
        { wch: 18 }, // Trial Started Date
        { wch: 20 }, // Appointments Count
        { wch: 18 }, // Activities Count
        { wch: 24 }, // Campaign / Source
        { wch: 18 }, // ABN
        { wch: 18 }, // City
        { wch: 12 }, // State
        { wch: 12 }, // Postcode
      ];

      const mapLeadToRow = (l: Lead) => {
        const stage = getPipelinePhase(l.customerStatus || l.status);
        const mrr = calculateMonthlyValue(l);
        return [
          stage,
          l.companyName || 'Unknown Company',
          l.prospectPlusId || l.id || '',
          l.status || '',
          l.customerStatus || '',
          l.franchisee || '',
          getLeadBucketLabel(l),
          getUserInCharge(l),
          l.salesRepAssigned || '',
          l.accountManagerAssigned || '',
          l.dialerAssigned || '',
          l.fieldRepAssigned || '',
          l.customerSuccessAssigned || '',
          l.leadType || '',
          Number(((l as any).estimatedMrr || 0).toFixed(2)),
          Number(mrr.toFixed(2)),
          formatExcelDate(l.dateLeadEntered),
          formatExcelDate((l as any).createdAt),
          formatExcelDate(l.quoteSentAt),
          formatExcelDate(l.signedUpAt),
          formatExcelDate(l.trialStartedAt),
          leadAppts[l.id] || 0,
          leadActCounts[l.id] || 0,
          l.campaign || l.customerSource || l.leadSource || l.source || '',
          l.abn || '',
          l.city || l.address?.city || '',
          l.state || l.address?.state || '',
          l.zip || l.address?.zip || ''
        ];
      };

      // -------------------------------------------------------------
      // Sheet 2: All Leads Details (Complete Master List)
      // -------------------------------------------------------------
      const allLeadsRows = filteredLeads.map(mapLeadToRow);
      const wsAllLeads = XLSX.utils.aoa_to_sheet([leadHeaders, ...allLeadsRows]);
      wsAllLeads['!cols'] = leadColWidths;
      XLSX.utils.book_append_sheet(wb, wsAllLeads, 'All Leads Details');

      // -------------------------------------------------------------
      // Sheets 3 to 9: Dedicated Sheets for each Pipeline Stage
      // -------------------------------------------------------------
      const stageSheetConfig: { stage: string; sheetName: string }[] = [
        { stage: 'Converted', sheetName: 'Converted' },
        { stage: 'High-Intent / Opportunity', sheetName: 'High-Intent Opportunity' },
        { stage: 'Active Engagement', sheetName: 'Active Engagement' },
        { stage: 'Priority & Hot Leads', sheetName: 'Priority & Hot Leads' },
        { stage: 'New / Prospecting', sheetName: 'New - Prospecting' },
        { stage: 'Closed / Lost', sheetName: 'Closed - Lost' },
        { stage: 'Inactive / Future Follow Up', sheetName: 'Inactive - Follow Up' }
      ];

      stageSheetConfig.forEach(({ stage, sheetName }) => {
        const stageLeads = filteredLeads.filter(l => getPipelinePhase(l.customerStatus || l.status) === stage);
        const stageRows = stageLeads.map(mapLeadToRow);
        const wsStage = XLSX.utils.aoa_to_sheet([leadHeaders, ...stageRows]);
        wsStage['!cols'] = leadColWidths;
        XLSX.utils.book_append_sheet(wb, wsStage, sheetName);
      });

      // -------------------------------------------------------------
      // Trigger File Download
      // -------------------------------------------------------------
      const fileDate = format(new Date(), 'yyyyMMdd');
      const franchiseeSuffix = appliedFilters.franchisee.length === 1 
        ? `_${appliedFilters.franchisee[0].toLowerCase().replace(/[^a-z0-9]+/g, '_')}` 
        : '';
      const filename = `pipeline_stage_breakdown_${fileDate}${franchiseeSuffix}`;

      triggerExcelDownload(wb, filename);

      toast({
        title: "Excel Export Complete",
        description: `Exported Pipeline Stage Breakdown and ${filteredLeads.length} leads across 9 workbook sheets.`
      });
    } catch (err: any) {
      console.error("Failed to export pipeline Excel:", err);
      toast({
        title: "Export Failed",
        description: err?.message || "An error occurred while generating the Excel spreadsheet.",
        variant: "destructive"
      });
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Helper to export drilldown table to Excel
  const handleExportDrilldownExcel = (data: Lead[], filename: string) => {
    if (data.length === 0) {
      toast({ title: 'No Data', description: 'List is empty.' });
      return;
    }

    try {
      const wb = XLSX.utils.book_new();
      const leadAppts = metrics.leadApptCounts || {};
      const leadActCounts: Record<string, number> = {};
      activities.forEach(act => {
        if (act.leadId) leadActCounts[act.leadId] = (leadActCounts[act.leadId] || 0) + 1;
      });

      const headers = [
        'Pipeline Stage',
        'Company Name',
        'Prospect+ ID',
        'Status',
        'Customer Status',
        'Franchisee',
        'Bucket',
        'User in Charge',
        'Sales Rep Assigned',
        'Account Manager',
        'Dialer Assigned',
        'Field Rep Assigned',
        'Lead Type',
        'Estimated MRR ($)',
        'Monthly Value ($)',
        'Date Lead Entered',
        'Date Created',
        'Quote Sent Date',
        'Signed Up Date',
        'Trial Started Date',
        'Appointments Count',
        'Activities Count',
        'Campaign / Source'
      ];

      const rows = data.map(l => [
        getPipelinePhase(l.customerStatus || l.status),
        l.companyName || 'Unknown Company',
        l.prospectPlusId || l.id || '',
        l.status || '',
        l.customerStatus || '',
        l.franchisee || '',
        getLeadBucketLabel(l),
        getUserInCharge(l),
        l.salesRepAssigned || '',
        l.accountManagerAssigned || '',
        l.dialerAssigned || '',
        l.fieldRepAssigned || '',
        l.leadType || '',
        Number(((l as any).estimatedMrr || 0).toFixed(2)),
        Number(calculateMonthlyValue(l).toFixed(2)),
        formatExcelDate(l.dateLeadEntered),
        formatExcelDate((l as any).createdAt),
        formatExcelDate(l.quoteSentAt),
        formatExcelDate(l.signedUpAt),
        formatExcelDate(l.trialStartedAt),
        leadAppts[l.id] || 0,
        leadActCounts[l.id] || 0,
        l.campaign || l.customerSource || l.leadSource || l.source || ''
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws['!cols'] = [
        { wch: 26 }, { wch: 32 }, { wch: 18 }, { wch: 20 }, { wch: 20 },
        { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 20 },
        { wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 18 }, { wch: 18 },
        { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
        { wch: 20 }, { wch: 18 }, { wch: 24 }
      ];
      XLSX.utils.book_append_sheet(wb, ws, 'Leads Export');

      triggerExcelDownload(wb, `${filename}_export_${format(new Date(), 'yyyyMMdd')}`);

      toast({
        title: "Excel Export Complete",
        description: `Exported ${data.length} leads to Excel.`
      });
    } catch (err: any) {
      console.error("Failed to export drilldown Excel:", err);
      toast({
        title: "Export Failed",
        description: err?.message || "An error occurred generating Excel file.",
        variant: "destructive"
      });
    }
  };

  // PDF Export Trigger
  const triggerPdfExport = () => {
    window.print();
  };

  if (loading) {
    return <FullScreenLoader message="Loading Sales Process Snapshot & Pipeline Data..." />;
  }

  return (
    <div className="flex flex-col gap-6 p-1 relative print:bg-white print:p-0">
      {/* Styles for Presentation Printing */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #print-area, #print-area * {
            visibility: visible;
          }
          #print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background-color: white !important;
          }
          .no-print {
            display: none !important;
          }
          .card {
            border: 1px solid #ddd !important;
            box-shadow: none !important;
            page-break-inside: avoid;
            margin-bottom: 20px;
          }
        }
      `}</style>

      <div id="print-area" className="space-y-6 max-w-full overflow-x-hidden">
        {/* Executive Hero Header Banner */}
        <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-[#095c7b] to-slate-900 text-white p-5 sm:p-6 rounded-2xl shadow-xl border border-white/10 no-print">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="p-3 bg-white/10 rounded-xl backdrop-blur-md border border-white/15 shadow-inner shrink-0">
              <Layers className="h-6 w-6 text-sky-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Sales Process Snapshot</h1>
                {isFranchisee && userProfile?.franchisee ? (
                  <Badge className="bg-teal-400/20 text-teal-200 border border-teal-400/30 font-semibold text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full">
                    {userProfile.franchisee} Franchise
                  </Badge>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-sky-400/20 text-sky-200 border border-sky-400/30">
                    Unified Pipeline Intelligence
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-sky-100/80 mt-1">
                {isFranchisee && userProfile?.franchisee
                  ? `Unified conversion metrics and pipeline analysis for ${userProfile.franchisee}.`
                  : 'Unified conversion metrics across Inbound, Outbound, Field Sales, and Account Management.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap w-full sm:w-auto justify-end">
            <Button onClick={triggerPdfExport} variant="outline" size="sm" className="bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-sm text-xs font-semibold h-9 rounded-xl transition-all cursor-pointer">
              <Download className="mr-1.5 h-3.5 w-3.5 text-sky-300" /> Download Report
            </Button>
            <Button onClick={fetchData} variant="outline" size="sm" disabled={loading || isRefreshing} className="bg-white/10 hover:bg-white/20 text-white border-white/20 backdrop-blur-sm text-xs font-semibold h-9 rounded-xl transition-all cursor-pointer">
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5 text-sky-200", (loading || isRefreshing) && "animate-spin")} />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </header>

        {/* Combined Sales Snapshot & Lead Status Trigger Guide Banner */}
        <div className="p-4 sm:px-5 rounded-2xl border border-slate-200/80 bg-white shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 no-print">
          <div className="flex items-start gap-3.5 flex-1">
            <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 shrink-0 mt-0.5">
              <Info className="h-5 w-5" />
            </div>
            <div className="space-y-1 text-xs text-slate-600 leading-relaxed">
              <div className="font-bold text-sm text-slate-900 flex items-center gap-2 flex-wrap">
                Sales Snapshot &amp; Trigger Guide
                <Badge variant="outline" className="text-[10px] px-2 py-0.5 bg-sky-50 text-[#095c7b] border-sky-200 font-semibold rounded-md">
                  Current Month Default
                </Badge>
              </div>
              <p>
                By default, this page displays and calculates metrics based on <strong className="text-slate-800">current month activity</strong>. Existing and historical leads are continuously actioned by both our <strong className="text-slate-800">Outbound Team</strong> and assigned <strong className="text-slate-800">Account Managers</strong>.
              </p>
              <p className="text-slate-500">
                To view details of a specific lead, inspect entry dates, or filter by milestones (such as <em>Date Lead Entered</em>, <em>Date Quote Sent</em>, or <em>Date Signed Up</em>), expand <strong className="text-slate-700">Report Filters</strong> below.
              </p>
            </div>
          </div>

          <div className="w-full md:w-auto pt-3 md:pt-0 border-t md:border-t-0 border-slate-100 flex flex-col items-stretch md:items-end gap-1.5 shrink-0">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold hidden md:block">Automated Rules Guide</div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStatusModalOpen(true)}
              className="text-xs border-slate-200 hover:border-[#095c7b]/40 hover:bg-[#095c7b]/5 text-[#095c7b] font-semibold shadow-2xs bg-white rounded-xl h-9 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
              View Status-Outcome Map
            </Button>
          </div>
        </div>

        <StatusOutcomeGuideModal isOpen={statusModalOpen} onClose={() => setStatusModalOpen(false)} />

        <Collapsible defaultOpen={false} className="no-print">
          <Card className="border-slate-200/80 bg-white shadow-sm rounded-2xl overflow-hidden card">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3.5 px-5 bg-slate-50/60 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                  <Filter className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold text-slate-800 leading-none">Report Filters &amp; Cohort Window</CardTitle>
                  <p className="text-[11px] text-slate-500 mt-0.5">Filter snapshot metrics by date base, campaign, territory, or rep assignment</p>
                </div>
              </div>
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer">
                  <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" /> Adjust Filters
                </Button>
              </CollapsibleTrigger>
            </CardHeader>
            <CollapsibleContent>
              <CardContent className="p-5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
                <div className="space-y-2">
                  <Label>Date Field Filter Base</Label>
                  <SearchableSelect
                    value={filters.dateFilterType}
                    onValueChange={(val: any) => setFilters(prev => ({ ...prev, dateFilterType: val }))}
                    placeholder="Select date field..."
                    searchPlaceholder="Search field..."
                    sortAlphabetically={false}
                    triggerClassName="w-full bg-white"
                  >
                    <SearchableSelectItem value="activityDate">Activity Date</SearchableSelectItem>
                    <SearchableSelectItem value="dateLeadEntered">Date Lead Entered</SearchableSelectItem>
                    <SearchableSelectItem value="quoteSentAt">Date Quote Sent</SearchableSelectItem>
                    <SearchableSelectItem value="signedUpAt">Date Signed Up</SearchableSelectItem>
                    <SearchableSelectItem value="scfAcceptedAt">Date SCF Accepted</SearchableSelectItem>
                    <SearchableSelectItem value="trialStartedAt">Date Trial Started</SearchableSelectItem>
                  </SearchableSelect>
                </div>

                {!isFranchisee && (
                  <div className="space-y-2">
                    <Label>Campaign</Label>
                    <SearchableSelect
                      value={filters.campaign}
                      onValueChange={(val) => setFilters(prev => ({ ...prev, campaign: val }))}
                      placeholder="All Campaigns"
                      searchPlaceholder="Search campaign..."
                      sortAlphabetically={true}
                      triggerClassName="w-full bg-white"
                    >
                      <SearchableSelectItem value="all">All Campaigns</SearchableSelectItem>
                      {availableCampaigns.map((c) => (
                        <SearchableSelectItem key={c.id} value={c.name}>
                          {c.name}
                        </SearchableSelectItem>
                      ))}
                    </SearchableSelect>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Quick Date Range Preset</Label>
                  <SearchableSelect
                    onValueChange={(val) => setFilters(prev => ({ ...prev, dateRange: getQuickDateRange(val) }))}
                    placeholder="Select range..."
                    searchPlaceholder="Search preset..."
                    sortAlphabetically={false}
                    triggerClassName="w-full bg-white"
                  >
                    <SearchableSelectItem value="this-month">This Month</SearchableSelectItem>
                    <SearchableSelectItem value="last-month">Last Month</SearchableSelectItem>
                    <SearchableSelectItem value="this-quarter">This Quarter</SearchableSelectItem>
                    <SearchableSelectItem value="this-year">This Year</SearchableSelectItem>
                    <SearchableSelectItem value="all-time">All Time (Past 365 days)</SearchableSelectItem>
                  </SearchableSelect>
                </div>

                <div className="space-y-2">
                  <Label>Date Window</Label>
                  <DateRangePicker
                    value={filters.dateRange}
                    onChange={(range) => setFilters(prev => ({ ...prev, dateRange: range }))}
                    placeholder="Pick a date range"
                  />
                </div>

                {!isFranchisee && (
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1 font-semibold text-[#095c7b]">
                      <span>Commencement Cohort</span>
                      <SectionHelp content="Selects the calendar months window for evaluating the Service Commencement Realization Cohort widget based on service commencement dates." />
                    </Label>
                    <SearchableSelect 
                      value={String(filters.cohortMonthsCount)} 
                      onValueChange={(val) => setFilters(prev => ({ ...prev, cohortMonthsCount: parseInt(val, 10) }))}
                      placeholder="Last Month (Default)"
                      searchPlaceholder="Search cohort..."
                      sortAlphabetically={false}
                      triggerClassName="border-[#095c7b]/30 w-full bg-white"
                    >
                      <SearchableSelectItem value="1">Last Month (Default)</SearchableSelectItem>
                      <SearchableSelectItem value="3">Prior 3 Months</SearchableSelectItem>
                      <SearchableSelectItem value="6">Prior 6 Months</SearchableSelectItem>
                      <SearchableSelectItem value="12">Prior 12 Months</SearchableSelectItem>
                    </SearchableSelect>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Bucket</Label>
                  <MultiSelectCombobox options={bucketOptions} selected={filters.bucket} onSelectedChange={(val) => setFilters(prev => ({ ...prev, bucket: val }))} placeholder="All Buckets" />
                </div>

                {!isFranchisee && (
                  <div className="space-y-2">
                    <Label>Franchisee</Label>
                    <MultiSelectCombobox options={franchiseeOptions} selected={filters.franchisee} onSelectedChange={(val) => setFilters(prev => ({ ...prev, franchisee: val }))} placeholder="All Franchisees" />
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Account Manager</Label>
                  <MultiSelectCombobox options={amOptions} selected={filters.accountManager} onSelectedChange={(val) => setFilters(prev => ({ ...prev, accountManager: val }))} placeholder="All AMs" />
                </div>

                <div className="space-y-2">
                  <Label>User (Dialer)</Label>
                  <MultiSelectCombobox options={dialerOptions} selected={filters.dialer} onSelectedChange={(val) => setFilters(prev => ({ ...prev, dialer: val }))} placeholder="All Dialers" />
                </div>

                <div className="space-y-2">
                  <Label>Status</Label>
                  <MultiSelectCombobox options={statusOptions} selected={filters.status} onSelectedChange={(val) => setFilters(prev => ({ ...prev, status: val }))} placeholder="All Statuses" />
                </div>

                <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2 col-span-full pt-2">
                  <Button variant="ghost" onClick={clearFilters} className="text-xs text-muted-foreground justify-start sm:justify-center"><X className="mr-2 h-3.5 w-3.5" /> Reset Filters</Button>
                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    {hasUnappliedFilters && <span className="text-xs text-amber-600 font-medium">Pending changes...</span>}
                    <Button onClick={applyFilters} className={cn("bg-[#095c7b] hover:bg-[#095c7b]/90 text-white font-semibold text-xs w-full sm:w-auto", hasUnappliedFilters && "scale-105 shadow-md bg-amber-500 hover:bg-amber-600")}>
                      Apply Filter Range
                    </Button>
                  </div>
                </div>
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Main Content Area */}
        {loading ? (
          <Card className="flex flex-col items-center justify-center py-16 border-dashed card">
            <Loader />
            <p className="text-xs text-muted-foreground mt-4 animate-pulse">{progressMsg}</p>
          </Card>
        ) : error ? (
          <Card className="border-red-200 bg-red-50 p-6 flex flex-row items-center gap-3 card">
            <AlertCircle className="h-6 w-6 text-red-600" />
            <div>
              <CardTitle className="text-red-800 text-sm">Failed to Load Report</CardTitle>
              <CardDescription className="text-red-600 mt-1">{error}</CardDescription>
            </div>
          </Card>
        ) : (
          <div className="space-y-6">
            
            {/* Previous Month Realization Cohort Hero Widget (Hidden for Franchisees) */}
            {!isFranchisee && <PrevMonthCohortWidget summary={prevMonthSummary} />}

            {/* Unified Management & Franchisee Pipeline Stage Breakdown with Embedded Milestones */}
            <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex-wrap gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-base font-bold text-slate-900 truncate">Management &amp; Franchisee Pipeline Stage Breakdown</CardTitle>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">Interactive stage funnels with embedded conversion milestones and MRR drilldowns</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs font-semibold border-emerald-600/30 text-emerald-800 bg-emerald-50/80 hover:bg-emerald-100 hover:text-emerald-900 flex items-center gap-1.5 shadow-2xs rounded-xl transition-all cursor-pointer"
                    onClick={handleExportPipelineExcel}
                    disabled={isExportingExcel || filteredLeads.length === 0}
                    title="Export complete pipeline stage breakdown and lead details to Excel (.xlsx)"
                  >
                    {isExportingExcel ? (
                      <Loader className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    <span>{isExportingExcel ? "Generating Excel..." : "Export Pipeline Excel"}</span>
                  </Button>
                  <SectionHelp content="High-level stages grouping all lead statuses with embedded milestone counts, quoting rates, and MRR financial values." />
                </div>
              </CardHeader>
              <CardContent className="stagger-grid p-5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3.5 min-w-0 max-w-full overflow-hidden">
                {metrics.pipelineStagesData.map((stage, idx) => {
                  const style = STAGE_COLOR_STYLES[stage.name] || {
                    cardBg: 'bg-white hover:bg-slate-50/80',
                    cardBorder: 'border-slate-200/80 hover:border-[#095c7b]',
                    titleColor: 'text-slate-600',
                    countColor: 'text-slate-900',
                    barBg: 'bg-[#095c7b]',
                    badgeBg: 'bg-slate-50 border-slate-200',
                    topAccent: 'from-[#095c7b] to-sky-500'
                  };

                  return (
                    <div 
                      key={idx} 
                      className={cn("relative p-3.5 pt-4 border rounded-xl flex flex-col justify-between min-h-[235px] min-w-0 max-w-full overflow-hidden cursor-pointer transition-all duration-200 group shadow-xs hover:shadow-md hover:-translate-y-0.5", style.cardBg, style.cardBorder)}
                      onClick={() => {
                        setDrilldownType('stage');
                        setSelectedStage(stage.name);
                      }}
                    >
                      <div className={cn("absolute top-0 left-0 right-0 h-1 bg-gradient-to-r", style.topAccent)} />
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className={cn("text-[10px] font-bold uppercase tracking-wider block leading-tight truncate", style.titleColor)}>{stage.name}</span>
                            <SectionHelp content={getStageHelpContent(stage.name, stage.count, metrics.totalLeads, stage.percentage)} />
                          </div>
                          <ExternalLink className={cn("h-3 w-3 opacity-50 group-hover:opacity-100 transition-opacity shrink-0", style.titleColor)} />
                        </div>
                        <span className={cn("text-2xl font-extrabold tabular-nums tracking-tight block", style.countColor)}>
                          <AnimatedNumber value={stage.count} />
                        </span>

                        {/* Stage Specific Embedded Milestones & Financials */}
                        <div className="mt-2 space-y-1">
                          {stage.name === 'New / Prospecting' && (
                            <div className="text-[10px] font-medium text-sky-900 bg-sky-100/70 p-1.5 rounded border border-sky-200/60 flex items-center justify-between">
                              <span><span className="font-semibold">Total Sourced:</span> <AnimatedNumber value={metrics.totalLeads} /></span>
                              <SectionHelp content={
                                <div className="space-y-1.5">
                                  <p className="font-bold text-slate-900 border-b pb-1">Total Sourced vs. Stage Count</p>
                                  <p><strong className="text-[#095c7b]">{metrics.totalLeads} Total Sourced:</strong> Total volume of leads created in the selected date range across <em>all 7 pipeline stages</em> combined.</p>
                                  <p><strong className="text-sky-700">{stage.count} Stage Count:</strong> Leads currently sitting in the <strong>New / Prospecting</strong> stage (Status: New, Unqualified). This accounts for {stage.percentage}% of the total pipeline.</p>
                                </div>
                              } />
                            </div>
                          )}

                          {stage.name === 'Priority & Hot Leads' && (
                            <div className="text-[10px] font-medium text-amber-900 bg-amber-100/70 p-1.5 rounded border border-amber-200/60">
                              Priority &amp; Field Lead focus
                            </div>
                          )}

                          {stage.name === 'Active Engagement' && !isFranchisee && (
                            <div 
                              className="text-[10px] font-semibold text-indigo-900 bg-indigo-100/70 p-1.5 rounded border border-indigo-200/60 hover:bg-indigo-200/80 flex items-center justify-between transition-colors cursor-pointer"
                              onClick={(e) => { e.stopPropagation(); setDrilldownType('appointments'); }}
                            >
                              <span>Appointments:</span>
                              <span className="font-extrabold flex items-center gap-0.5"><AnimatedNumber value={metrics.uniqueLeadsWithAppointments} /> <ExternalLink className="h-2.5 w-2.5" /></span>
                            </div>
                          )}

                          {stage.name === 'High-Intent / Opportunity' && (
                            <div className="space-y-1 text-[10px]">
                              <div 
                                className="bg-purple-100/80 text-purple-900 p-1.5 rounded border border-purple-200/70 hover:bg-purple-200 flex items-center justify-between font-semibold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('quotes'); }}
                              >
                                <span>Quotes Sent:</span>
                                <span className="font-extrabold flex items-center gap-0.5"><AnimatedNumber value={metrics.quotesCount} /> (<AnimatedNumber value={metrics.quoteRate} decimals={1} suffix="%" />) <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                              <div 
                                className="bg-purple-100/80 text-purple-900 p-1.5 rounded border border-purple-200/70 hover:bg-purple-200 flex items-center justify-between font-semibold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('scfs'); }}
                              >
                                <span>Quotes Accepted:</span>
                                <span className="font-extrabold flex items-center gap-0.5"><AnimatedNumber value={metrics.scfsCount} /> <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                              <div 
                                className="bg-purple-100/80 text-purple-900 p-1.5 rounded border border-purple-200/70 hover:bg-purple-200 flex items-center justify-between font-semibold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('trials'); }}
                              >
                                <span>Free Trials:</span>
                                <span className="font-extrabold flex items-center gap-0.5"><AnimatedNumber value={metrics.trialsCount} /> <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                              <div 
                                className="bg-purple-200/90 text-purple-950 p-1.5 rounded border border-purple-300 hover:bg-purple-300 flex items-center justify-between font-bold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('mrr'); }}
                              >
                                <span>Pipeline MRR:</span>
                                <span className="text-purple-900 flex items-center gap-0.5"><AnimatedNumber value={metrics.totalPipelineMRR} prefix="$" decimals={0} /> <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                            </div>
                          )}

                          {stage.name === 'Converted' && (
                            <div className="space-y-1 text-[10px]">
                              <div 
                                className="bg-emerald-100/80 text-emerald-900 p-1.5 rounded border border-emerald-200/80 hover:bg-emerald-200 flex items-center justify-between font-semibold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('signed'); }}
                              >
                                <span>Signed Win Rate:</span>
                                <span className="font-extrabold flex items-center gap-0.5"><AnimatedNumber value={metrics.winRate} decimals={1} suffix="%" /> <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                              <div 
                                className="bg-emerald-200/90 text-emerald-950 p-1.5 rounded border border-emerald-300 hover:bg-emerald-300 flex items-center justify-between font-bold transition-colors cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); setDrilldownType('signed_mrr'); }}
                              >
                                <span>Signed MRR:</span>
                                <span className="text-emerald-900 flex items-center gap-0.5"><AnimatedNumber value={metrics.totalSignedMRR} prefix="$" decimals={0} /> <ExternalLink className="h-2.5 w-2.5" /></span>
                              </div>
                            </div>
                          )}

                          {stage.name === 'Closed / Lost' && (
                            <div className="text-[10px] font-medium text-rose-800 bg-rose-100/70 p-1.5 rounded border border-rose-200/60">
                              Hard lost &amp; unserviceable leads
                            </div>
                          )}

                          {stage.name === 'Inactive / Future Follow Up' && (
                            <div className="text-[10px] font-medium text-amber-900 bg-amber-100/70 p-1.5 rounded border border-amber-200/60">
                              Soft brush-off &amp; future nurture
                            </div>
                          )}
                        </div>

                        <span className={cn("text-[9px] text-muted-foreground block leading-tight mt-2 p-1.5 rounded border transition-colors", style.badgeBg)}>
                          <strong>Includes:</strong> <br/>
                          {stage.name === 'New / Prospecting' && 'New, Unqualified'}
                          {stage.name === 'Priority & Hot Leads' && 'Priority Lead, Priority Field Lead, Hot Lead'}
                          {stage.name === 'Active Engagement' && 'Contacted, Connected, In Progress, Reschedule...'}
                          {stage.name === 'High-Intent / Opportunity' && 'Qualified, Quote Sent, SCF Accepted, Free Trial...'}
                          {stage.name === 'Converted' && 'Won, Signed, Customer'}
                          {stage.name === 'Closed / Lost' && 'Lost, Lost Customer, Out of Territory'}
                          {stage.name === 'Inactive / Future Follow Up' && 'Email Brush Off, Future Follow-up'}
                        </span>
                      </div>
                      <div className="mt-3 pt-2 border-t border-slate-200/60">
                        <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                          <div className={cn("h-full transition-all", style.barBg)} style={{ width: `${stage.percentage}%` }}></div>
                        </div>
                        <span className={cn("text-[10px] font-medium mt-1 block", style.titleColor)}>{stage.percentage}% of pipeline</span>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Franchisee Leads & Progress Table (Displayed when user is a Franchisee) */}
            {isFranchisee && (
              <Card className="shadow-sm card border-slate-200/80 bg-white rounded-2xl overflow-hidden">
                <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100 gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                      <Briefcase className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                        Franchisee Leads &amp; Progress
                        <SectionHelp content="Live list of active leads sourced by your franchisee territory, showing real-time status transitions, assigned sales rep, and MRR value." />
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500 mt-0.5">
                        Overview of leads generated by {userProfile?.franchisee || 'your franchise'} and their current pipeline progress.
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <Input
                      placeholder="Search company, status, rep..."
                      value={franchiseeLeadSearch}
                      onChange={(e) => setFranchiseeLeadSearch(e.target.value)}
                      className="h-8 text-xs w-full sm:w-64 bg-white rounded-lg"
                    />
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="h-8 text-xs shrink-0 rounded-lg bg-white"
                      onClick={() => handleExportDrilldown(franchiseeLeadsList, `${userProfile?.franchisee || 'Franchisee'}_Leads_Progress`)}
                    >
                      <Download className="h-3.5 w-3.5 mr-1" /> Export CSV
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-5">
                  <ScrollArea className="h-[380px] rounded-xl border border-slate-200/80">
                    <div className="w-full overflow-x-auto">
                      <Table className="w-full min-w-[600px]">
                      <TableHeader className="bg-slate-50 sticky top-0 z-10">
                        <TableRow>
                          <TableHead className="font-semibold text-xs">Company / Business</TableHead>
                          <TableHead className="font-semibold text-xs">Status &amp; Progress</TableHead>
                          <TableHead className="font-semibold text-xs">Pipeline Stage</TableHead>
                          <TableHead className="font-semibold text-xs">Date Entered</TableHead>
                          <TableHead className="font-semibold text-xs">User / Rep in Charge</TableHead>
                          <TableHead className="text-right font-semibold text-xs">MRR Value</TableHead>
                          <TableHead className="text-right font-semibold text-xs">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {franchiseeLeadsList.length > 0 ? (
                          franchiseeLeadsList.map((lead) => {
                            const currentStatus = (lead.customerStatus || lead.status || 'New') as LeadStatus;
                            const phase = getPipelinePhase(currentStatus);
                            const mrr = calculateMonthlyValue(lead);
                            const dateVal = getLeadDisplayDateValue(lead);
                            const parsedDate = dateVal ? parseDateString(dateVal) : null;
                            const formattedDate = parsedDate ? format(parsedDate, 'dd MMM yyyy') : (dateVal || '-');
                            const repInCharge = getUserInCharge(lead);

                            return (
                              <TableRow key={lead.id} className="hover:bg-muted/50">
                                <TableCell className="font-medium text-xs py-3">
                                  <div className="flex flex-col">
                                    <span className="font-bold text-slate-800">{lead.companyName}</span>
                                    {(lead.city || lead.address?.city) && <span className="text-[10px] text-muted-foreground">{lead.city || lead.address?.city}{lead.state ? `, ${lead.state}` : ''}</span>}
                                  </div>
                                </TableCell>
                                <TableCell className="py-3">
                                  <LeadStatusBadge status={currentStatus} />
                                </TableCell>
                                <TableCell className="text-xs text-muted-foreground py-3">
                                  <Badge variant="outline" className="text-[10px] font-normal bg-slate-50">
                                    {phase}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-xs text-muted-foreground py-3">
                                  {formattedDate}
                                </TableCell>
                                <TableCell className="text-xs text-slate-700 py-3">
                                  {repInCharge}
                                </TableCell>
                                <TableCell className="text-right text-xs font-semibold tabular-nums text-emerald-700 py-3">
                                  {mrr > 0 ? `$${mrr.toLocaleString(undefined, { maximumFractionDigits: 0 })}/mo` : '-'}
                                </TableCell>
                                <TableCell className="text-right py-3">
                                  <Link href={`/leads?search=${encodeURIComponent(lead.companyName)}`} passHref>
                                    <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px] text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10">
                                      View Lead <ArrowRight className="h-3 w-3 ml-1" />
                                    </Button>
                                  </Link>
                                </TableCell>
                              </TableRow>
                            );
                          })
                        ) : (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">
                              {franchiseeLeadSearch ? 'No leads matching search terms.' : 'No leads entered for this franchisee in the selected date range.'}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </ScrollArea>
                </CardContent>
              </Card>
            )}

            {/* Visualisations Grid 1, Grid 2 & Weekly MRR Pipeline (Hidden for Franchisees) */}
            {!isFranchisee && (
              <>
                {/* Visualisations Grid 1 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0 max-w-full overflow-hidden">
                  
                  {/* Leads Volume Over Time */}
                  <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                      <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                          <TrendingUp className="h-4 w-4" />
                        </div>
                        Leads Volume Over Time
                      </CardTitle>
                      <SectionHelp content="Visual representation of daily lead creation counts based on lead entry date. Tracks top-of-funnel acquisition trends across your selected date window." />
                    </CardHeader>
                    <CardContent className="h-[260px] pt-4">
                      {metrics.volumeData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={metrics.volumeData}>
                            <defs>
                              <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#095c7b" stopOpacity={0.6}/>
                                <stop offset="95%" stopColor="#095c7b" stopOpacity={0}/>
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis dataKey="formattedDate" tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <Tooltip labelFormatter={(label, items) => {
                              const item = items && items[0] ? items[0].payload : null;
                              return item ? `${item.formattedDate} (${item.date})` : label;
                            }} />
                            <Area type="monotone" dataKey="count" stroke="#095c7b" strokeWidth={2} fillOpacity={1} fill="url(#colorCount)" name="Leads Sourced" />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="flex items-center justify-center h-full text-xs text-muted-foreground italic">No historical data in this range.</div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Lead Source Breakdown */}
                  <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                      <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                          <Briefcase className="h-4 w-4" />
                        </div>
                        Lead Source Breakdown
                      </CardTitle>
                      <SectionHelp content="Volume distribution and won customer conversion counts mapped directly by lead origin source (Inbound, Cold Call, Referral, Marketing, etc.)." />
                    </CardHeader>
                    <CardContent className="h-[260px] pt-4">
                      {metrics.sourceData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={metrics.sourceData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis dataKey="name" tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <Tooltip />
                            <Bar dataKey="Leads" fill="#095c7b" radius={[4, 4, 0, 0]} maxBarSize={40} />
                            <Bar dataKey="Wins" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="flex items-center justify-center h-full text-xs text-muted-foreground italic">No source data available.</div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Visualisations Grid 2 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0 max-w-full overflow-hidden">
                  
                  {/* Average Days in Status */}
                  <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                      <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                          <Clock className="h-4 w-4" />
                        </div>
                        Average Days in Status
                      </CardTitle>
                      <SectionHelp content="Calculates average days spent by leads in each status stage before progressing. Identifies deal stalls and sales cycle velocity." />
                    </CardHeader>
                    <CardContent className="h-[260px] pt-4">
                      {metrics.avgDaysData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={metrics.avgDaysData} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                            <XAxis type="number" axisLine={false} tickLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <YAxis dataKey="name" type="category" width={85} axisLine={false} tickLine={false} style={{ fontSize: '10px', fill: '#475569' }} />
                            <Tooltip />
                            <Bar dataKey="value" fill="#f59e0b" radius={[0, 4, 4, 0]} name="Average Days" maxBarSize={30} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="flex items-center justify-center h-full text-xs text-muted-foreground italic">No duration data available.</div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Pipeline Value by Bucket & Lead Type */}
                  <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                          <DollarSign className="h-4 w-4" />
                        </div>
                        <CardTitle className="text-sm font-bold text-slate-800">
                          Pipeline Value {pipelineValueGroupBy === 'bucket' ? 'by Bucket' : 'by Lead Type'}
                        </CardTitle>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
                          <button
                            type="button"
                            onClick={() => setPipelineValueGroupBy('bucket')}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer",
                              pipelineValueGroupBy === 'bucket' ? "bg-white text-[#095c7b] shadow-2xs font-semibold" : "text-slate-600 hover:text-slate-900"
                            )}
                          >
                            Bucket
                          </button>
                          <button
                            type="button"
                            onClick={() => setPipelineValueGroupBy('leadType')}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer",
                              pipelineValueGroupBy === 'leadType' ? "bg-white text-[#095c7b] shadow-2xs font-semibold" : "text-slate-600 hover:text-slate-900"
                            )}
                          >
                            Lead Type
                          </button>
                        </div>
                        <SectionHelp content="Sum of estimated monthly recurring revenue (MRR) pipeline value split across lead buckets (Outbound, Inbound, Field Sales) or lead types." />
                      </div>
                    </CardHeader>
                    <CardContent className="h-[260px] pt-4">
                      {((pipelineValueGroupBy === 'bucket' ? metrics.bucketValueData : metrics.typeValueData) || []).length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart 
                            data={pipelineValueGroupBy === 'bucket' ? metrics.bucketValueData : metrics.typeValueData}
                            margin={{ top: 22, right: 10, left: 10, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                            <XAxis dataKey="name" tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                            <Tooltip formatter={(value) => [`$${Number(value).toLocaleString()}`, 'Pipeline Value']} />
                            <Bar dataKey="value" fill="#0ea5e9" radius={[4, 4, 0, 0]} maxBarSize={45}>
                              <LabelList 
                                dataKey="value" 
                                position="top" 
                                formatter={(val: any) => val ? `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 2 })}` : ''} 
                                fill="#095c7b" 
                                fontSize={10} 
                                fontWeight={700} 
                              />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="flex items-center justify-center h-full text-xs text-muted-foreground italic">No value data available.</div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Weekly MRR Pipeline: In-Pipeline vs Signed MRR */}
                <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                  <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                        <TrendingUp className="h-4 w-4" />
                      </div>
                      <CardTitle className="text-sm font-bold text-slate-800">
                        Weekly MRR Pipeline: In-Pipeline (Quotes &amp; Trials) vs Signed (Won)
                      </CardTitle>
                    </div>
                    <SectionHelp content="Weekly breakdown comparing potential In-Pipeline MRR (Quotes, Opportunities, Trials) versus Converted Signed (Won) MRR week-by-week." />
                  </CardHeader>
                  <CardContent className="h-[280px] pt-4">
                    {metrics.weeklyMrrData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={metrics.weeklyMrrData} margin={{ top: 24, right: 15, left: 15, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis dataKey="weekLabel" tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                          <YAxis tickLine={false} axisLine={false} style={{ fontSize: '10px', fill: '#64748b' }} />
                          <Tooltip formatter={(value, name) => [`$${Number(value).toLocaleString()}`, name === 'pipelineMRR' ? 'In-Pipeline MRR' : 'Signed MRR']} />
                          <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                          <Bar dataKey="pipelineMRR" name="In-Pipeline MRR (Quotes &amp; Trials)" fill="#38bdf8" radius={[4, 4, 0, 0]} maxBarSize={40}>
                            <LabelList 
                              dataKey="pipelineMRR" 
                              position="top" 
                              formatter={(val: any) => val ? `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : ''} 
                              fill="#0284c7" 
                              fontSize={9} 
                              fontWeight={700} 
                            />
                          </Bar>
                          <Bar dataKey="signedMRR" name="Signed (Won) MRR" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40}>
                            <LabelList 
                              dataKey="signedMRR" 
                              position="top" 
                              formatter={(val: any) => val ? `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 0 })}` : ''} 
                              fill="#047857" 
                              fontSize={9} 
                              fontWeight={700} 
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex items-center justify-center h-full text-xs text-muted-foreground italic">No weekly MRR records available in this range.</div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}

            {/* Visualisations Grid 3 (Hidden for Franchisees) */}
            {!isFranchisee && (
              <div className="grid grid-cols-1 gap-6">


                {/* Appointment Conversion Efficiency */}
                <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                  <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                    <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                        <Percent className="h-4 w-4" />
                      </div>
                      Appointment Conversion Efficiency
                    </CardTitle>
                    <SectionHelp content="Measures rates of leads with scheduled appointments converting to Won status, Quote status, Trial status, or Lost status." />
                  </CardHeader>
                  <CardContent className="flex flex-col justify-center p-5">
                    <div className="w-full overflow-x-auto rounded-xl border border-slate-200/80">
                      <Table className="w-full min-w-[280px]">
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Transition Stage</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Efficiency Rate (%)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        <TableRow>
                          <TableCell className="text-xs py-3 font-medium">Appointment to Win (Signed)</TableCell>
                          <TableCell className="text-right text-xs py-3 font-bold tabular-nums text-emerald-600">{metrics.appointmentEfficiency.won.toFixed(1)}%</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="text-xs py-3 font-medium">Appointment to Free Trial</TableCell>
                          <TableCell className="text-right text-xs py-3 font-bold tabular-nums text-[#095c7b]">{metrics.appointmentEfficiency.trial.toFixed(1)}%</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="text-xs py-3 font-medium">Appointment to Quote Sent</TableCell>
                          <TableCell className="text-right text-xs py-3 font-bold tabular-nums text-amber-600">{metrics.appointmentEfficiency.quote.toFixed(1)}%</TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="text-xs py-3 font-medium">Appointment to Lost</TableCell>
                          <TableCell className="text-right text-xs py-3 font-bold tabular-nums text-rose-600">{metrics.appointmentEfficiency.lost.toFixed(1)}%</TableCell>
                        </TableRow>
                      </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Bucket & User Assignment Breakdown Table (Hidden for Franchisees) */}
            {!isFranchisee && (
              <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                  <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                      <User className="h-4 w-4" />
                    </div>
                    Bucket &amp; Rep Assignment Breakdown
                  </CardTitle>
                  <SectionHelp content="Shows the total volume of leads assigned to each user/rep segmented by their originating source bucket." />
                </CardHeader>
                <CardContent className="p-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-4 min-w-0 max-w-full overflow-hidden">
                    {Object.entries(metrics.assignmentMap).map(([bucket, users]) => {
                      const displayName = bucket === 'outbound' ? 'Outbound' :
                                          bucket === 'inbound' ? 'Inbound' :
                                          bucket === 'field_sales' ? 'Field Sales' :
                                          bucket === 'account_manager' ? 'Account Manager' :
                                          bucket === 'customer_success' ? 'Customer Success' :
                                          bucket === 'nurture' ? 'Nurture' :
                                          bucket === 'multisite' ? 'Multisite' :
                                          bucket === 'marketing' ? 'Marketing' :
                                          (BUCKET_DISPLAY_NAMES[bucket] || bucket.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
                      return (
                        <div key={bucket} className="relative border border-slate-200/80 rounded-xl p-3.5 pt-4 bg-slate-50/40 hover:bg-white transition-all flex flex-col justify-between min-h-[180px] min-w-0 max-w-full overflow-hidden shadow-2xs">
                          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#095c7b] to-sky-500" />
                          <div>
                            <h3 className="text-[11px] font-bold text-[#095c7b] border-b border-slate-200/70 pb-1.5 mb-2.5 uppercase tracking-wider">{displayName}</h3>
                            <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                              {Object.entries(users).length > 0 ? (
                                Object.entries(users).sort((a,b)=>b[1]-a[1]).map(([user, count]) => (
                                  <div key={user} className="flex justify-between items-center text-[11px]">
                                    <span className="text-slate-600 font-medium truncate max-w-[100px]">{user}</span>
                                    <Badge variant="secondary" className="font-bold tabular-nums text-[10px] px-1.5 py-0 bg-white border border-slate-200 text-slate-700">{count}</Badge>
                                  </div>
                                ))
                              ) : (
                                <span className="text-[10px] text-muted-foreground italic block text-center py-4">No leads</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Franchisee Process Breakdown (Hidden for Franchisees) */}
            {!isFranchisee && (
              <Card className="shadow-sm border-slate-200/80 bg-white rounded-2xl card min-w-0 max-w-full overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                  <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                      <Layers className="h-4 w-4" />
                    </div>
                    Franchisee Process Breakdown
                  </CardTitle>
                  <SectionHelp content="Breakdown of individual franchisee performance metrics across lead sourcing, quoting, trials, and signed accounts." />
                </CardHeader>
                <CardContent className="p-5">
                  <ScrollArea className="h-[300px] rounded-xl border border-slate-200/80">
                    <div className="w-full overflow-x-auto">
                      <Table className="w-full min-w-[500px]">
                      <TableHeader className="bg-slate-50 sticky top-0 z-10">
                        <TableRow>
                          <TableHead className="font-semibold text-xs">Franchisee</TableHead>
                          <TableHead className="text-right font-semibold text-xs">Total Sourced</TableHead>
                          <TableHead className="text-right font-semibold text-xs">Quotes Dispatched</TableHead>
                          <TableHead className="text-right font-semibold text-xs">Trials Initiated</TableHead>
                          <TableHead className="text-right font-semibold text-xs text-emerald-700">Signed (Won)</TableHead>
                          <TableHead className="text-right font-semibold text-xs">Conv. %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.franchiseeData.length > 0 ? (
                          metrics.franchiseeData.map((f) => {
                            const rate = f.total > 0 ? (f.wins / f.total) * 100 : 0;
                            return (
                              <TableRow key={f.name} className="hover:bg-slate-50/80">
                                <TableCell className="font-semibold text-slate-800 text-xs py-2.5">{f.name}</TableCell>
                                <TableCell className="text-right text-xs tabular-nums py-2.5">{f.total}</TableCell>
                                <TableCell className="text-right text-xs tabular-nums py-2.5">{f.quotes}</TableCell>
                                <TableCell className="text-right text-xs tabular-nums py-2.5">{f.trials}</TableCell>
                                <TableCell className="text-right text-xs tabular-nums py-2.5 font-bold text-emerald-600">{f.wins}</TableCell>
                                <TableCell className="text-right text-xs tabular-nums py-2.5 font-semibold text-slate-700">{rate.toFixed(1)}%</TableCell>
                              </TableRow>
                            );
                          })
                        ) : (
                          <TableRow>
                            <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">No franchisee records found matching filter criteria</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </ScrollArea>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Drilldown Dialog Modal */}
      <Dialog 
        open={drilldownType !== null} 
        onOpenChange={(open) => { 
          if (!open) { 
            setDrilldownType(null); 
            setSelectedStage(null); 
            setDrilldownStatusFilter(null);
          } 
          setDrilldownSearch(''); 
        }}
      >
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-5xl max-h-[85vh] flex flex-col p-4 sm:p-6 overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-lg font-bold text-[#095c7b]">
              {drilldownType === 'mrr' && `Leads Contributing to Pipeline MRR ($${metrics.totalPipelineMRR.toLocaleString(undefined, { maximumFractionDigits: 0 })})`}
              {drilldownType === 'signed_mrr' && `Leads/Companies with Status as Signed MRR ($${metrics.totalSignedMRR.toLocaleString(undefined, { maximumFractionDigits: 0 })})`}
              {drilldownType === 'appointments' && 'Leads with scheduled Appointments'}
              {drilldownType === 'quotes' && 'Leads with Quotes Sent'}
              {drilldownType === 'scfs' && 'Leads with Quotes Accepted'}
              {drilldownType === 'trials' && 'Leads with Free Trials started'}
              {drilldownType === 'signed' && 'Leads Recently Signed (Won)'}
              {drilldownType === 'stage' && selectedStage && `Leads in Stage: ${selectedStage}`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Filter and search the detail list below. Use the download button to export to CSV format.
            </DialogDescription>
          </DialogHeader>

          {drilldownType === 'mrr' && (
            <div className="bg-sky-50/80 border border-sky-200 text-sky-900 rounded-md p-3 my-1 flex items-center justify-between text-xs font-semibold shrink-0">
              <span>Total Pipeline MRR: <span className="text-sky-700 font-extrabold text-sm">${metrics.totalPipelineMRR.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
              <span className="text-sky-800 font-normal">{metrics.mrrLeadsList.length} lead(s) with configured MRR</span>
            </div>
          )}

          {drilldownType === 'signed_mrr' && (
            <div className="bg-emerald-50/80 border border-emerald-200 text-emerald-900 rounded-md p-3 my-1 flex items-center justify-between text-xs font-semibold shrink-0">
              <span>Total Signed MRR: <span className="text-emerald-700 font-extrabold text-sm">${metrics.totalSignedMRR.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
              <span className="text-emerald-800 font-normal">{metrics.signedMrrLeadsList.length} signed lead(s)/company(ies)</span>
            </div>
          )}

          {drilldownType === 'stage' && selectedStage && (
            <div className="text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-md px-3 py-1.5 shrink-0 flex items-center justify-between">
              <span>Filter Stage: <strong className="text-[#095c7b]">{selectedStage}</strong></span>
              <span className="font-normal">{activeDrilldownLeads.length} lead(s) in this stage</span>
            </div>
          )}

          {/* Lead Status & Bucket Breakdown Summary Section */}
          <div className="space-y-1">
            {statusBreakdown.length > 0 && (
              <div className="bg-slate-50/90 border border-slate-200 rounded-lg p-3 my-1 shrink-0 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-[#095c7b]" />
                    Status Breakdown ({activeDrilldownLeads.length} Lead{activeDrilldownLeads.length === 1 ? '' : 's'})
                  </span>
                  {drilldownStatusFilter && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDrilldownStatusFilter(null)}
                      className="h-5 px-1.5 text-[10px] text-slate-500 hover:text-slate-800 hover:bg-slate-200/50"
                    >
                      Clear status filter
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {statusBreakdown.map(({ status, count }) => {
                    const isSelected = drilldownStatusFilter === status;
                    const percentage = activeDrilldownLeads.length > 0 ? Math.round((count / activeDrilldownLeads.length) * 100) : 0;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setDrilldownStatusFilter(isSelected ? null : status)}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-2.5 py-1 text-xs border transition-all cursor-pointer shadow-2xs",
                          isSelected 
                            ? "bg-[#095c7b]/10 border-[#095c7b] ring-1 ring-[#095c7b]" 
                            : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-100/70"
                        )}
                        title={`Click to filter list by status: ${status}`}
                      >
                        <LeadStatusBadge status={status as LeadStatus} />
                        <span className="font-bold text-slate-800 text-xs">{count} lead{count === 1 ? '' : 's'}</span>
                        <span className="text-[10px] text-slate-500 font-medium">({percentage}%)</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeDrilldownLeads.length > 0 && (
              <BucketBreakdownBar
                items={activeDrilldownLeads}
                selectedBucket={drilldownBucketFilter}
                onSelectBucket={setDrilldownBucketFilter}
                getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-4 my-2 shrink-0">
            <Input 
              placeholder="Search by Company, Status, Bucket, or User..." 
              value={drilldownSearch}
              onChange={(e) => setDrilldownSearch(e.target.value)}
              className="max-w-sm text-xs"
            />
            <Button 
              size="sm" 
              variant="outline" 
              className="bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 font-semibold"
              onClick={() => {
                let listToExport: Lead[] = activeDrilldownLeads;
                if (drilldownStatusFilter) {
                  listToExport = listToExport.filter(l => (l.customerStatus || l.status) === drilldownStatusFilter);
                }
                if (drilldownBucketFilter) {
                  listToExport = listToExport.filter(l => (l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')) === drilldownBucketFilter);
                }
                if (drilldownSearch.trim()) {
                  const q = drilldownSearch.toLowerCase();
                  listToExport = listToExport.filter(l => 
                    l.companyName.toLowerCase().includes(q) ||
                    (l.customerStatus || l.status || '').toLowerCase().includes(q) ||
                    getLeadBucketLabel(l).toLowerCase().includes(q) ||
                    getUserInCharge(l).toLowerCase().includes(q)
                  );
                }
                if (drilldownType === 'mrr' || drilldownType === 'signed_mrr') {
                  listToExport = [...listToExport].sort((a, b) => calculateMonthlyValue(b) - calculateMonthlyValue(a));
                }
                const filename = drilldownType === 'stage' && selectedStage 
                  ? `pipeline_stage_${selectedStage.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_report` 
                  : `${drilldownType}_report`;
                handleExportDrilldown(listToExport, filename);
              }}
            >
              <Download className="mr-2 h-4 w-4" /> Export CSV List
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-emerald-600/40 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 hover:text-emerald-900"
              onClick={() => {
                let listToExport = activeDrilldownLeads;
                if (drilldownStatusFilter) {
                  listToExport = listToExport.filter(l => (l.customerStatus || l.status) === drilldownStatusFilter);
                }
                if (drilldownBucketFilter) {
                  listToExport = listToExport.filter(l => (l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')) === drilldownBucketFilter);
                }
                if (drilldownSearch.trim()) {
                  const q = drilldownSearch.toLowerCase();
                  listToExport = listToExport.filter(l => 
                    l.companyName.toLowerCase().includes(q) ||
                    (l.customerStatus || l.status || '').toLowerCase().includes(q) ||
                    getLeadBucketLabel(l).toLowerCase().includes(q) ||
                    getUserInCharge(l).toLowerCase().includes(q)
                  );
                }
                if (drilldownType === 'mrr' || drilldownType === 'signed_mrr') {
                  listToExport = [...listToExport].sort((a, b) => calculateMonthlyValue(b) - calculateMonthlyValue(a));
                }
                const filename = drilldownType === 'stage' && selectedStage 
                  ? `pipeline_stage_${selectedStage.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_report` 
                  : `${drilldownType}_report`;
                handleExportDrilldownExcel(listToExport, filename);
              }}
            >
              <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" /> Export Excel
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto max-h-[50vh] sm:max-h-[55vh] border rounded-md relative">
            <Table className="w-full min-w-[650px]">
              <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-xs">
                <TableRow>
                  <TableHead className="text-xs font-semibold bg-slate-50">Company Name</TableHead>
                  <TableHead className="text-xs font-semibold bg-slate-50">Status</TableHead>
                  <TableHead className="text-xs font-semibold bg-slate-50">Bucket</TableHead>
                  <TableHead className="text-xs font-semibold bg-slate-50">User in Charge</TableHead>
                  <TableHead className="text-xs font-semibold bg-slate-50">Lead Type</TableHead>
                  <TableHead className="text-right text-xs font-semibold bg-slate-50">MRR Value ($)</TableHead>
                  <TableHead className="text-xs font-semibold bg-slate-50">Franchisee</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(() => {
                  let filteredList = activeDrilldownLeads;

                  if (drilldownStatusFilter) {
                    filteredList = filteredList.filter(l => (l.customerStatus || l.status) === drilldownStatusFilter);
                  }

                  if (drilldownBucketFilter) {
                    filteredList = filteredList.filter(l => (l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')) === drilldownBucketFilter);
                  }

                  if (drilldownType === 'mrr' || drilldownType === 'signed_mrr') {
                    filteredList = [...filteredList].sort((a, b) => calculateMonthlyValue(b) - calculateMonthlyValue(a));
                  }

                  if (drilldownSearch.trim()) {
                    const q = drilldownSearch.toLowerCase();
                    filteredList = filteredList.filter(l => 
                      l.companyName.toLowerCase().includes(q) ||
                      (l.customerStatus || l.status || '').toLowerCase().includes(q) ||
                      getLeadBucketLabel(l).toLowerCase().includes(q) ||
                      getUserInCharge(l).toLowerCase().includes(q)
                    );
                  }

                  if (filteredList.length > 0) {
                    return filteredList.map(lead => (
                      <TableRow key={lead.id} className="hover:bg-slate-50">
                        <TableCell className="text-xs py-2 font-medium">
                          <Link 
                            href={(lead as any).isCompany || isSignedStatus(lead.customerStatus || lead.status) ? `/companies/${lead.id}` : `/leads/${lead.id}`} 
                            target="_blank" 
                            className="hover:underline text-primary font-medium"
                          >
                            {lead.companyName}
                          </Link>
                        </TableCell>
                        <TableCell className="text-xs py-2"><LeadStatusBadge status={(lead.customerStatus || lead.status) as LeadStatus} /></TableCell>
                        <TableCell className="text-xs py-2">
                          <Badge variant="outline" className="text-[10px] whitespace-nowrap bg-slate-50 font-normal">
                            {getLeadBucketLabel(lead)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs py-2 font-medium text-slate-800">{getUserInCharge(lead)}</TableCell>
                        <TableCell className="text-xs py-2">{lead.leadType || 'Standard'}</TableCell>
                        <TableCell className="text-right text-xs py-2 font-bold">${calculateMonthlyValue(lead).toFixed(0)}</TableCell>
                        <TableCell className="text-xs py-2">{franchiseeLookup.resolveName(lead.franchisee, lead) || '-'}</TableCell>
                      </TableRow>
                    ));
                  } else {
                    return (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground italic">No matching records found.</TableCell>
                      </TableRow>
                    );
                  }
                })()}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
