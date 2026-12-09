
"use client"

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { usePerformance } from '@/hooks/use-performance';
import type { Lead, Activity, LeadStatus, UserProfile, Appointment, DiscoveryData, ReviewCategory, VisitNote } from '@/lib/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { Loader } from '@/components/ui/loader';
import { PercentageLoader } from '@/components/ui/percentage-loader';
import { PieChart, Pie, Cell, Tooltip, Legend, BarChart, Bar, LineChart, Line, AreaChart, Area, ResponsiveContainer, XAxis, YAxis, CartesianGrid, LabelList } from 'recharts';
import { getStatusColor } from '@/lib/status-colors';
import {
    Phone,
    Percent,
    Filter,
    SlidersHorizontal,
    X,
    Star,
    Calendar as CalendarIconLucide,
    Goal,
    TrendingUp,
    BarChart3,
    RefreshCw,
    Flame,
    AlertCircle,
    ExternalLink,
    Layers,
    Send,
    User,
    UserMinus,
    Download,
    Hash,
    ClipboardCheck,
    CalendarCheck,
    Clock,
    ArrowRight,
    ChevronRight,
    Info,
    Workflow,
    Zap,
    Trophy,
    Target,
    AlertTriangle,
    CheckCircle2,
    FileText,
    PlusCircle,
    Quote
} from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import {
    format, startOfDay, endOfDay, isValid, parseISO,
    startOfMonth, endOfMonth, subDays, startOfWeek, endOfWeek,
    subWeeks, subMonths, startOfQuarter, endOfQuarter, startOfYear, endOfYear,
    subYears, isWeekend, isSameDay
} from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from './ui/badge';
import { ScrollArea } from './ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from '@/components/ui/table';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { ChartTooltipContent, ChartContainer } from './ui/chart';
import { MultiSelectCombobox, type Option } from './ui/multi-select-combobox';
import { collection, query, getDocs, collectionGroup, orderBy, documentId, where, limit } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { getAllFranchisees } from '@/services/firebase';
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver';
import type { Franchisee } from '@/lib/types';
import { LeadStatusBadge } from './lead-status-badge';
import { CallAttemptBadge } from './call-attempt-badge';
import { StatusOutcomeInfo, StatusChartTooltipContent } from './status-outcome-info';
import { StatusOutcomeBanner } from './status-outcome-guide';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { StatusBreakdownBar } from './status-breakdown-bar';
import { BucketBreakdownBar } from './bucket-breakdown-bar';
import { cn, getQuickDateRange, isManualActivity, getLeadDisplayDateValue, getLeadDisplayDateLabel, safeFormatDate, isParentSuffixLeadOrCompany } from '@/lib/utils';
import Link from 'next/link';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { getLeadCampaigns, LeadCampaign } from '@/services/lead-campaigns';
import { getLeadInitialBucket, getLeadAmHandoverTrigger, formatAmHandoverTriggerLabel, type AmHandoverTrigger } from '@/lib/lead-stage-analytics';

const isLostLead = (l: Lead) => {
    const status = l.status || '';
    const customerStatus = l.customerStatus || '';
    const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
    return (
        lostStatuses.includes(customerStatus) ||
        lostStatuses.includes(status)
    );
};

const isSignedLead = (l: Lead) => {
    if (isParentSuffixLeadOrCompany(l)) return false;
    const status = (l.status as string) || '';
    const customerStatus = l.customerStatus || '';
    return customerStatus === 'Won' || customerStatus === 'Signed' || status === 'Won' || status === 'Signed';
};

const isActivePipelineLead = (l: Lead, actionedSet?: Set<string>, requireActioned: boolean = true) => {
    if (isSignedLead(l)) return false;
    if (!actionedSet) return true;
    const hasAction = actionedSet.has(l.id);
    if (!hasAction) {
        return !requireActioned;
    }
    if (isLostLead(l)) return false;
    return requireActioned;
};

const isActiveLocalMileLead = (l: Lead) => {
    if (isLostLead(l)) return false;
    const activeStatuses = ['LocalMile Opportunity', 'LocalMile Pending', 'Trialing LocalMile'];
    if (l.customerStatus && !activeStatuses.includes(l.customerStatus)) {
        return false;
    }
    const status = l.customerStatus || l.status || '';
    return activeStatuses.includes(status);
};

const isManualEmail = (email: { campaignId?: string; sender?: string }): boolean => {
    if (!email) return false;
    if (email.campaignId) return false;

    if (email.sender) {
        const senderLower = email.sender.toLowerCase();
        const isSystemSender =
            senderLower.includes('system') ||
            senderLower.includes('engine') ||
            senderLower.includes('webhook') ||
            senderLower.includes('api') ||
            senderLower.includes('assistant') ||
            senderLower.includes('operator') ||
            senderLower.includes('nudge') ||
            senderLower.includes('no-reply') ||
            senderLower.includes('noreply');
        if (isSystemSender) return false;
    }

    return true;
};

const calculateBusinessHoursSydney = (start: Date, end: Date): number => {
    if (!start || !end || start >= end || !isValid(start) || !isValid(end)) return 0;

    const getSydneyLocal = (d: Date): Date => {
        const formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Australia/Sydney',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const partObj: Record<string, string> = {};
        for (const part of parts) {
            partObj[part.type] = part.value;
        }
        const hour = parseInt(partObj.hour, 10);
        return new Date(
            parseInt(partObj.year, 10),
            parseInt(partObj.month, 10) - 1,
            parseInt(partObj.day, 10),
            hour === 24 ? 0 : hour,
            parseInt(partObj.minute, 10),
            parseInt(partObj.second, 10)
        );
    };

    const startSyd = getSydneyLocal(start);
    const endSyd = getSydneyLocal(end);

    const startDay = new Date(startSyd.getFullYear(), startSyd.getMonth(), startSyd.getDate());
    const endDay = new Date(endSyd.getFullYear(), endSyd.getMonth(), endSyd.getDate());

    const msPerDay = 24 * 60 * 60 * 1000;

    if (startDay.getTime() === endDay.getTime()) {
        const dayOfWeek = startSyd.getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) return 0;

        const businessStart = new Date(startDay);
        businessStart.setHours(9, 0, 0, 0);
        const businessEnd = new Date(startDay);
        businessEnd.setHours(17, 0, 0, 0);

        const clampedStart = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), startSyd.getTime())));
        const clampedEnd = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), endSyd.getTime())));

        return Math.max(0, clampedEnd.getTime() - clampedStart.getTime()) / (1000 * 60 * 60);
    }

    let totalMs = 0;

    const startDayOfWeek = startSyd.getDay();
    if (startDayOfWeek !== 0 && startDayOfWeek !== 6) {
        const businessStart = new Date(startDay);
        businessStart.setHours(9, 0, 0, 0);
        const businessEnd = new Date(startDay);
        businessEnd.setHours(17, 0, 0, 0);

        const clampedStart = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), startSyd.getTime())));
        totalMs += Math.max(0, businessEnd.getTime() - clampedStart.getTime());
    }

    let currentDay = new Date(startDay.getTime() + msPerDay);
    while (currentDay.getTime() < endDay.getTime()) {
        const dayOfWeek = currentDay.getDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
            totalMs += 8 * 60 * 60 * 1000;
        }
        currentDay.setTime(currentDay.getTime() + msPerDay);
    }

    const endDayOfWeek = endSyd.getDay();
    if (endDayOfWeek !== 0 && endDayOfWeek !== 6) {
        const businessStart = new Date(endDay);
        businessStart.setHours(9, 0, 0, 0);
        const businessEnd = new Date(endDay);
        businessEnd.setHours(17, 0, 0, 0);

        const clampedEnd = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), endSyd.getTime())));
        totalMs += Math.max(0, clampedEnd.getTime() - businessStart.getTime());
    }

    return totalMs / (1000 * 60 * 60);
};

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d', '#ffc658', '#8dd1e1', '#a4de6c', '#d0ed57'];

const SectionHelp = ({ content }: { content: React.ReactNode }) => (
    <Popover>
        <PopoverTrigger asChild>
            <button
                type="button"
                className="inline-flex items-center justify-center rounded-full w-4.5 h-4.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus:outline-none shrink-0"
                onClick={(e) => e.stopPropagation()}
            >
                <Info className="h-3.5 w-3.5" />
            </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-4 text-xs space-y-2 shadow-lg border bg-popover text-popover-foreground z-50 leading-relaxed font-normal" onClick={(e) => e.stopPropagation()}>
            {content}
        </PopoverContent>
    </Popover>
);

const StatCard = ({ title, value, icon: Icon, description, onClick, helpContent }: { title: string; value: string | number | React.ReactNode; icon: React.ElementType; description?: React.ReactNode; onClick?: () => void; helpContent?: React.ReactNode }) => (
    <Card className={cn("group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-0.5 hover:shadow-md", onClick && "cursor-pointer hover:border-[#095c7b]/40 active:scale-[0.99]")} onClick={onClick}>
        <div className="absolute top-0 left-0 right-0 h-1.5 origin-top scale-y-[0.67] group-hover:scale-y-100 bg-gradient-to-r from-[#095c7b] via-sky-500 to-[#103d39] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] opacity-90 group-hover:opacity-100" />
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 pt-4">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <span>{title}</span>
                {helpContent && <SectionHelp content={helpContent} />}
            </CardTitle>
            <div className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b] transition-all duration-300 group-hover:scale-105 group-hover:bg-[#095c7b] group-hover:text-white shrink-0">
                <Icon className="h-4 w-4" />
            </div>
        </CardHeader>
        <CardContent className="pb-4">
            <div className="text-2xl font-extrabold tabular-nums tracking-tight text-slate-900">
                {typeof value === 'string' || typeof value === 'number' ? <AnimatedMetric value={value} /> : value}
            </div>
            {description && <p className="text-[11px] text-slate-500 mt-1 font-medium">{description}</p>}
        </CardContent>
    </Card>
);

const CustomDailyTooltip = ({ active, payload, label, metricMode }: any) => {
    if (!active || !payload || !payload.length) return null;
    const fullDate = payload[0]?.payload?.formattedDate || label;

    return (
        <div className="bg-popover/95 backdrop-blur border rounded-lg p-3 shadow-lg text-xs leading-relaxed min-w-[200px] z-50">
            <p className="font-semibold text-foreground border-b pb-1.5 mb-2">{fullDate}</p>
            <div className="space-y-1">
                {payload.map((entry: any) => (
                    <div key={entry.name} className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 font-medium" style={{ color: entry.color }}>
                            <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ backgroundColor: entry.color }} />
                            {entry.name}
                        </span>
                        <span className="font-bold text-foreground">
                            {entry.value} {metricMode === 'unique' ? 'leads' : 'actions'}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

type CallActivity = Activity & { leadId: string; leadName: string, leadStatus: LeadStatus, dialerAssigned?: string };
type AppointmentWithLead = Appointment & { leadId: string; leadName: string; dialerAssigned?: string; leadStatus: Lead['status']; entityId?: string; discoveryData?: DiscoveryData };

const leadStatuses: LeadStatus[] = [
    'New', 'Priority Lead', 'Priority Field Lead', 'Contacted', 'Qualified', 'Appointment Booked', 'Unqualified',
    'Lost', 'Lost Customer', 'Won', 'LPO Review', 'In Progress', 'Connected', 'High Touch',
    'Pre Qualified', 'Trialing ShipMate', 'Reschedule', 'LocalMile Pending', 'LocalMile Opportunity',
    'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'In Qualification', 'Quote Sent', 'Quote Accepted', 'Out of Territory', 'Future Follow-up', 'Address Check', 'Address Confirmed', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'
];

const safeGetStatus = (status: any): LeadStatus => {
    const validStatuses: LeadStatus[] = [...leadStatuses];
    if (typeof status === 'string') {
        const trimmedStatus = status.trim();
        if (trimmedStatus === 'SUSPECT-Unqualified' || trimmedStatus === 'SUSPECT - Unqualified') return 'New';
        let cleanStatus = trimmedStatus.replace(/^(SUSPECT|Customer)\s*-\s*/i, '');
        if (cleanStatus === 'Signed') return 'Won';
        const found = validStatuses.find(s => s.toLowerCase() === cleanStatus.toLowerCase());
        if (found) return found;
    }
    return 'New';
};

const parseDateString = (dateVal: any): Date | null => {
    if (!dateVal) return null;

    // If it's already a Date object
    if (dateVal instanceof Date) {
        const d = new Date(dateVal);
        d.setHours(0, 0, 0, 0);
        return d;
    }

    // If it's a Firestore Timestamp (has toDate method or seconds/nanoseconds properties)
    if (typeof dateVal === 'object') {
        if (typeof dateVal.toDate === 'function') {
            const d = dateVal.toDate();
            d.setHours(0, 0, 0, 0);
            return d;
        }
        if ('seconds' in dateVal && 'nanoseconds' in dateVal) {
            const d = new Date(dateVal.seconds * 1000 + dateVal.nanoseconds / 1000000);
            d.setHours(0, 0, 0, 0);
            return d;
        }
    }

    let cleaned = String(dateVal).trim();
    cleaned = cleaned.replace(/\s*\([^)]*\)$/, '');
    const dateTimeParts = cleaned.split(' ');
    const datePart = dateTimeParts[0];
    const dateParts = datePart.split('/');
    if (dateParts.length === 3) {
        const [day, month, year] = dateParts.map(Number);
        if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
            const fullYear = year < 100 ? 2000 + year : year;
            return new Date(fullYear, month - 1, day, 0, 0, 0, 0);
        }
    }
    const date = new Date(cleaned);
    if (isNaN(date.getTime())) return null;
    date.setHours(0, 0, 0, 0);
    return date;
};


const safeFormat = (dateStr: string | undefined, formatStr: string = 'PP') => {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    if (!isValid(date)) return 'N/A';
    return format(date, formatStr);
};



export interface ReportsClientPageProps {
    externalDateRange?: DateRange;
    hideHeaderAndFilters?: boolean;
    visibleSections?: string[];
    defaultActivityDateRange?: DateRange;
    defaultDialers?: string[];
    isDialerPerformanceOnly?: boolean;
}

export default function ReportsClientPage({
    externalDateRange,
    hideHeaderAndFilters = false,
    visibleSections,
    defaultActivityDateRange,
    defaultDialers,
    isDialerPerformanceOnly = false,
}: ReportsClientPageProps = {}) {
    const exportAccess = useExportAccess('sales_leads_reporting', 'Reports');
    const [allCalls, setAllCalls] = useState<CallActivity[]>([]);
    const [allActivities, setAllActivities] = useState<Array<Activity & { leadId: string }>>([]);
    const [allLeads, setAllLeads] = useState<Lead[]>([]);
    const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
    const [allAppointments, setAllAppointments] = useState<AppointmentWithLead[]>([]);
    const [allVisitNotes, setAllVisitNotes] = useState<VisitNote[]>([]);
    const [allDialers, setAllDialers] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchProgress, setFetchProgress] = useState(10);
    const { setLoadTime, setPageName, setIsCustom } = usePerformance();
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        getAllFranchisees().then(frans => setAllFranchisees(frans || [])).catch(() => { });
    }, []);

    useEffect(() => {
        setIsCustom(true);
        setPageName(isDialerPerformanceOnly ? "Outbound Dialer Team Performance Details" : "Outbound Reporting");
    }, [setIsCustom, setPageName, isDialerPerformanceOnly]);
    const [isApptListOpen, setIsApptListOpen] = useState(false);
    const [isEngagementListOpen, setIsEngagementListOpen] = useState(false);
    const [isWonListOpen, setIsWonListOpen] = useState(false);
    const [isQuotesListOpen, setIsQuotesListOpen] = useState(false);
    const [isFieldSourcedListOpen, setIsFieldSourcedListOpen] = useState(false);
    const [isApptOutcomeListOpen, setIsApptOutcomeListOpen] = useState(false);
    const [selectedOutcomeFilter, setSelectedOutcomeFilter] = useState<string>('all');
    const [activeLeadTypeIndex, setActiveLeadTypeIndex] = useState<number | null>(null);
    const [activeCustomerIndex, setActiveCustomerIndex] = useState<number | null>(null);
    const [trialDrilldown, setTrialDrilldown] = useState<{ title: string; leads: Lead[] } | null>(null);
    const [incentiveDrillDown, setIncentiveDrillDown] = useState<{ title: string; appts?: Appointment[]; leads?: Lead[] } | null>(null);

    // Status breakdown filter states for drill-down dialogs
    const [trialDrilldownStatusFilter, setTrialDrilldownStatusFilter] = useState<string | null>(null);
    const [apptListStatusFilter, setApptListStatusFilter] = useState<string | null>(null);
    const [engagementStatusFilter, setEngagementStatusFilter] = useState<string | null>(null);
    const [wonStatusFilter, setWonStatusFilter] = useState<string | null>(null);
    const [quotesStatusFilter, setQuotesStatusFilter] = useState<string | null>(null);
    const [fieldSourcedStatusFilter, setFieldSourcedStatusFilter] = useState<string | null>(null);
    const [apptOutcomeStatusFilter, setApptOutcomeStatusFilter] = useState<string | null>(null);
    const [incentiveStatusFilter, setIncentiveStatusFilter] = useState<string | null>(null);

    // Bucket breakdown filter states for drill-down dialogs
    const [trialDrilldownBucketFilter, setTrialDrilldownBucketFilter] = useState<string | null>(null);
    const [trialDrilldownTriggerFilter, setTrialDrilldownTriggerFilter] = useState<'all' | 'appointment' | 'localmile' | 'manual'>('all');
    const [apptListBucketFilter, setApptListBucketFilter] = useState<string | null>(null);
    const [engagementBucketFilter, setEngagementBucketFilter] = useState<string | null>(null);
    const [wonBucketFilter, setWonBucketFilter] = useState<string | null>(null);
    const [quotesBucketFilter, setQuotesBucketFilter] = useState<string | null>(null);
    const [fieldSourcedBucketFilter, setFieldSourcedBucketFilter] = useState<string | null>(null);
    const [apptOutcomeBucketFilter, setApptOutcomeBucketFilter] = useState<string | null>(null);
    const [incentiveBucketFilter, setIncentiveBucketFilter] = useState<string | null>(null);
    const [dailyViewMode, setDailyViewMode] = useState<'chart' | 'table'>('chart');
    const [dailyMetricMode, setDailyMetricMode] = useState<'unique' | 'actions'>('unique');
    const [burnRateTimeframe, setBurnRateTimeframe] = useState<'daily' | 'weekly' | 'monthly'>('daily');
    const [teamPerformanceTimeframe, setTeamPerformanceTimeframe] = useState<'filtered' | 'yesterday' | 'today' | 'last-week' | 'this-week' | 'monthly'>(isDialerPerformanceOnly ? 'today' : 'filtered');
    const [staticData, setStaticData] = useState<{ leads: Lead[], dialers: string[], notes: VisitNote[] } | null>(null);
    const staticDataRef = useRef(staticData);
    useEffect(() => {
        staticDataRef.current = staticData;
    }, [staticData]);
    const lastFetchedStartISORef = useRef<string | null>(null);

    const router = useRouter();
    const { userProfile, user, loading: authLoading, isSuperAdmin } = useAuth();
    const isSuperAdminUser = Boolean(
        isSuperAdmin ||
        userProfile?.activeRole?.toLowerCase() === 'superadmin' ||
        userProfile?.role?.toLowerCase() === 'superadmin'
    );
    const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';
    const { toast } = useToast();

    const isUserOnlyRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user';

    const currentUserIdentifiers = useMemo(() => {
        const ids = new Set<string>();
        if (userProfile?.name) ids.add(userProfile.name);
        if (userProfile?.displayName) ids.add(userProfile.displayName);
        if (userProfile?.firstName || userProfile?.lastName) {
            ids.add(`${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim());
        }
        if (user?.displayName) ids.add(user.displayName);
        if (userProfile?.email) ids.add(userProfile.email);
        if (user?.email) ids.add(user.email);
        return Array.from(ids).filter(Boolean);
    }, [userProfile, user]);

    const isAssignedToCurrentDialer = useCallback((dialerAssignedValue?: string | null) => {
        if (!dialerAssignedValue) return false;
        const val = dialerAssignedValue.trim().toLowerCase();
        return currentUserIdentifiers.some(id => id.trim().toLowerCase() === val);
    }, [currentUserIdentifiers]);

    const isDialerNameMatch = useCallback((assigned?: string | null, dialerName?: string | null): boolean => {
        if (!assigned || !dialerName) return false;
        const normalize = (str: string) => str.trim().toLowerCase().replace(/\bleeroy\b/g, 'lee');
        const normA = normalize(assigned);
        const normB = normalize(dialerName);
        return normA === normB || normA.startsWith(normB) || normB.startsWith(normA);
    }, []);

    const [availableCampaigns, setAvailableCampaigns] = useState<LeadCampaign[]>([]);

    useEffect(() => {
        getLeadCampaigns().then(camps => setAvailableCampaigns(camps.filter(c => c.isActive))).catch(console.error);
    }, []);

    const DEFAULT_DIALERS = defaultDialers || [];

    const [filters, setFilters] = useState({
        status: [] as string[],
        activityDate: defaultActivityDateRange as DateRange | undefined,
        appointmentDate: undefined as DateRange | undefined,
        dialerAssignmentDate: { from: new Date(2026, 7, 1), to: new Date() } as DateRange | undefined,
        leadCreatedDate: undefined as DateRange | undefined,
        duration: 'all',
        dialerAssigned: DEFAULT_DIALERS,
        franchisee: [] as string[],
        appointmentAssignedTo: [] as string[],
        isFieldSourced: 'all' as 'all' | 'yes' | 'no',
        campaign: 'all',
    });
    const [appliedFilters, setAppliedFilters] = useState({
        status: [] as string[],
        activityDate: defaultActivityDateRange as DateRange | undefined,
        appointmentDate: undefined as DateRange | undefined,
        dialerAssignmentDate: { from: new Date(2026, 7, 1), to: new Date() } as DateRange | undefined,
        leadCreatedDate: undefined as DateRange | undefined,
        duration: 'all',
        dialerAssigned: DEFAULT_DIALERS,
        franchisee: [] as string[],
        appointmentAssignedTo: [] as string[],
        isFieldSourced: 'all' as 'all' | 'yes' | 'no',
        campaign: 'all',
    });

    useEffect(() => {
        if (defaultActivityDateRange !== undefined) {
            setFilters(prev => ({
                ...prev,
                activityDate: defaultActivityDateRange,
            }));
            setAppliedFilters(prev => ({
                ...prev,
                activityDate: defaultActivityDateRange,
            }));
        }
    }, [defaultActivityDateRange]);

    useEffect(() => {
        if (externalDateRange !== undefined) {
            setFilters(prev => ({
                ...prev,
                dialerAssignmentDate: externalDateRange,
                activityDate: undefined,
                leadCreatedDate: undefined,
            }));
            setAppliedFilters(prev => ({
                ...prev,
                dialerAssignmentDate: externalDateRange,
                activityDate: undefined,
                leadCreatedDate: undefined,
            }));
        }
    }, [externalDateRange]);

    const hasUnappliedFilters = useMemo(() => {
        return JSON.stringify(filters.status) !== JSON.stringify(appliedFilters.status) ||
            JSON.stringify(filters.dialerAssigned) !== JSON.stringify(appliedFilters.dialerAssigned) ||
            JSON.stringify(filters.franchisee) !== JSON.stringify(appliedFilters.franchisee) ||
            JSON.stringify(filters.appointmentAssignedTo) !== JSON.stringify(appliedFilters.appointmentAssignedTo) ||
            filters.duration !== appliedFilters.duration ||
            filters.campaign !== appliedFilters.campaign ||
            filters.isFieldSourced !== appliedFilters.isFieldSourced ||
            filters.activityDate?.from?.getTime() !== appliedFilters.activityDate?.from?.getTime() ||
            filters.activityDate?.to?.getTime() !== appliedFilters.activityDate?.to?.getTime() ||
            filters.appointmentDate?.from?.getTime() !== appliedFilters.appointmentDate?.from?.getTime() ||
            filters.appointmentDate?.to?.getTime() !== appliedFilters.appointmentDate?.to?.getTime() ||
            filters.dialerAssignmentDate?.from?.getTime() !== appliedFilters.dialerAssignmentDate?.from?.getTime() ||
            filters.dialerAssignmentDate?.to?.getTime() !== appliedFilters.dialerAssignmentDate?.to?.getTime() ||
            filters.leadCreatedDate?.from?.getTime() !== appliedFilters.leadCreatedDate?.from?.getTime() ||
            filters.leadCreatedDate?.to?.getTime() !== appliedFilters.leadCreatedDate?.to?.getTime();
    }, [filters, appliedFilters]);

    const applyFilters = () => {
        setAppliedFilters(filters);
        if (!isDialerPerformanceOnly) {
            setTeamPerformanceTimeframe('filtered');
        }
    };

    const fetchData = useCallback(async () => {
        if (!userProfile) return;
        setLoading(true);
        setFetchProgress(15);
        setError(null);
        const startTimePerf = performance.now();
        try {
            let startISO = '';
            if (appliedFilters.activityDate?.from) {
                startISO = startOfDay(appliedFilters.activityDate.from).toISOString();
            } else if (isDialerPerformanceOnly) {
                // For dialer performance, only recent timeframes (today, yesterday, this week, last week, monthly) are viewed
                const d = new Date();
                startISO = startOfMonth(subMonths(d, 1)).toISOString();
            } else if (appliedFilters.dialerAssignmentDate?.from) {
                startISO = startOfDay(appliedFilters.dialerAssignmentDate.from).toISOString();
            } else if (appliedFilters.leadCreatedDate?.from) {
                startISO = startOfDay(appliedFilters.leadCreatedDate.from).toISOString();
            } else {
                // Default lower bound: 1st July 2026
                startISO = new Date(2026, 6, 1).toISOString();
            }

            const isDateRangeChanged = lastFetchedStartISORef.current !== startISO;
            let localStaticData = staticDataRef.current;
            if (isDateRangeChanged) {
                setStaticData(null);
                localStaticData = null;
                lastFetchedStartISORef.current = startISO;
            }

            // 1. Attempt fast server API fetch (sub-second load time with server caching & field projections)
            try {
                const queryParams = new URLSearchParams({ startDate: startISO });
                if (appliedFilters.activityDate?.to) {
                    queryParams.set('endDate', endOfDay(appliedFilters.activityDate.to).toISOString());
                }
                if (appliedFilters.dialerAssigned && appliedFilters.dialerAssigned.length > 0) {
                    queryParams.set('dialers', appliedFilters.dialerAssigned.join(','));
                }
                if (isDialerPerformanceOnly) {
                    queryParams.set('isDialerPerformanceOnly', 'true');
                }
                if (isRefreshing) {
                    queryParams.set('refresh', 'true');
                }
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 35000);
                const apiRes = await authFetch(`/api/admin/outbound-reporting?${queryParams.toString()}`, {
                    signal: controller.signal
                });
                clearTimeout(timeoutId);
                if (apiRes.ok) {
                    const json = await apiRes.json();
                    if (json && json.success && json.data) {
                        setFetchProgress(80);
                        const { leads, activities, calls, appointments, dialers } = json.data;
                        setAllLeads(leads || []);
                        setAllActivities(activities || []);
                        setAllCalls(calls || []);
                        setAllAppointments(appointments || []);
                        setAllDialers(dialers || []);
                        setStaticData({ leads: leads || [], dialers: dialers || [], notes: [] });
                        setLoading(false);
                        setIsRefreshing(false);
                        setFetchProgress(100);
                        setLoadTime(Math.round(performance.now() - startTimePerf));
                        return;
                    }
                } else {
                    console.warn(`Outbound Reporting API returned status ${apiRes.status}`);
                }
            } catch (apiErr: any) {
                console.warn("Outbound Reporting API fetch failed, falling back to client queries:", apiErr);
            }

            const activityQueryConstraints: any[] = [
                where('date', '>=', startISO),
                limit(2500)
            ];
            if (appliedFilters.activityDate?.to) {
                const endISO = endOfDay(appliedFilters.activityDate.to).toISOString();
                activityQueryConstraints.push(where('date', '<=', endISO));
            }

            const activityQuery = query(
                collectionGroup(firestore, 'activity'),
                ...activityQueryConstraints
            );

            const apptQuery = query(
                collectionGroup(firestore, 'appointments'),
                limit(1500)
            );

            const fetches: Promise<any>[] = [
                getDocs(activityQuery),
                getDocs(apptQuery)
            ];

            if (!localStaticData) {
                fetches.push(getDocs(collection(firestore, 'users')));
            }

            const results = await Promise.all(fetches);
            setFetchProgress(40);
            await new Promise(resolve => setTimeout(resolve, 0));
            const activitiesSnap = results[0];
            const apptsSnap = results[1];

            if (!localStaticData && results.length > 2) {
                const usersSnap = results[2];

                const userList = usersSnap.docs.map((doc: any) => {
                    const data = doc.data();
                    const name = `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.displayName || data.email;
                    if (!name || data.disabled) return null;

                    const role = (data.role || '').toLowerCase().trim();
                    const activeRole = (data.activeRole || '').toLowerCase().trim();
                    const assignedRoles = (data.assignedRoles || []).map((r: string) => (r || '').toLowerCase().trim());

                    const isDialerRole =
                        role === 'user' ||
                        activeRole === 'user' ||
                        assignedRoles.includes('user') ||
                        role === 'dialer' ||
                        role === 'dialers' ||
                        activeRole === 'dialer' ||
                        activeRole === 'dialers' ||
                        assignedRoles.includes('dialer') ||
                        assignedRoles.includes('dialers') ||
                        role === 'lead gen' ||
                        activeRole === 'lead gen' ||
                        assignedRoles.includes('lead gen') ||
                        role === 'lead_gen' ||
                        activeRole === 'lead_gen' ||
                        assignedRoles.includes('lead_gen') ||
                        role === 'leadgen' ||
                        activeRole === 'leadgen' ||
                        assignedRoles.includes('leadgen');

                    if (!isDialerRole) return null;

                    return name;
                }).filter(Boolean) as string[];
                setAllDialers(userList);

                // Collect active lead IDs referenced by human activities and appointments
                const activeLeadIds = new Set<string>();
                activitiesSnap.docs.forEach((doc: any) => {
                    const data = doc.data();
                    const authorLower = (data.author || '').toLowerCase();
                    const notesLower = (data.notes || '').toLowerCase();
                    if (
                        authorLower.includes('system') ||
                        authorLower.includes('script') ||
                        authorLower.includes('backfill') ||
                        notesLower.includes('performed by: system') ||
                        notesLower.includes('system backfill script')
                    ) {
                        return;
                    }
                    const leadId = doc.ref.parent.parent?.id;
                    if (leadId) activeLeadIds.add(leadId);
                });
                apptsSnap.docs.forEach((doc: any) => {
                    const data = doc.data();
                    const authorLower = (data.author || data.createdBy || '').toLowerCase();
                    const notesLower = (data.notes || data.title || '').toLowerCase();
                    if (
                        authorLower.includes('system') ||
                        authorLower.includes('script') ||
                        authorLower.includes('backfill') ||
                        notesLower.includes('performed by: system') ||
                        notesLower.includes('system backfill script')
                    ) {
                        return;
                    }
                    const leadId = doc.ref.parent.parent?.id;
                    if (leadId) activeLeadIds.add(leadId);
                });

                // activeLeadIds now strictly contains leads with human activities or appointments after startISO

                let leadsDocs: any[] = [];
                let companiesDocs: any[] = [];

                const fetchInBatches = async (ids: string[], isCompanies: boolean) => {
                    const colName = isCompanies ? 'companies' : 'leads';
                    const batches: string[][] = [];
                    for (let i = 0; i < ids.length; i += 30) {
                        batches.push(ids.slice(i, i + 30));
                    }
                    const resultsSnap: any[] = [];
                    const concurrencyLimit = 5;
                    for (let i = 0; i < batches.length; i += concurrencyLimit) {
                        const chunk = batches.slice(i, i + concurrencyLimit);
                        const snaps = await Promise.all(chunk.map(batch =>
                            getDocs(query(collection(firestore, colName), where(documentId(), 'in', batch)))
                        ));
                        resultsSnap.push(...snaps.flatMap(snap => snap.docs));
                    }
                    return resultsSnap;
                };

                if (activeLeadIds.size > 0) {
                    // Safeguard client fallback to at most 600 leads to prevent browser datastore timeout
                    const idsToFetch = Array.from(activeLeadIds).slice(0, 600);
                    const [leadsBatch, companiesBatch] = await Promise.all([
                        fetchInBatches(idsToFetch, false),
                        fetchInBatches(idsToFetch, true)
                    ]);
                    leadsDocs = leadsBatch;
                    companiesDocs = companiesBatch;
                } else {
                    // Targeted fallback: fetch only outbound leads or dialer-assigned leads up to 500 records max
                    const qLeads = query(collection(firestore, 'leads'), where('bucket', '==', 'outbound'), limit(500));
                    const qCompanies = query(collection(firestore, 'companies'), where('bucket', '==', 'outbound'), limit(500));
                    const [lSnap, cSnap] = await Promise.all([
                        getDocs(qLeads),
                        getDocs(qCompanies)
                    ]);
                    leadsDocs = lSnap.docs;
                    companiesDocs = cSnap.docs;
                }
                setFetchProgress(75);
                await new Promise(resolve => setTimeout(resolve, 0));

                const processRecords = (docs: any[], isFromCompanies = false) => {
                    return docs.map((doc: any) => {
                        const data = doc.data();
                        return {
                            ...data,
                            id: doc.id,
                            prospectPlusId: data.prospectPlusId || data.id || doc.id,
                            entityId: data.entityId || data.customerEntityId || data.internalid,
                            companyName: data.companyName || 'Unknown Company',
                            dialerAssigned: data.dialerAssigned,
                            salesRepAssigned: data.salesRepAssigned,
                            status: safeGetStatus(data.customerStatus),
                            franchisee: data.franchisee,
                            fieldSales: data.fieldSales,
                            dateLeadEntered: data.dateLeadEntered,
                            discoveryData: data.discoveryData,
                            visitNoteID: data.visitNoteID,
                            isFromCompaniesCollection: isFromCompanies,
                            providedShipMateOnboarding: data.providedShipMateOnboarding,
                            firstJobCreatedAt: data.firstJobCreatedAt,
                            jobCount: data.jobCount,
                            localMileTrialsRemaining: data.localMileTrialsRemaining,
                            localMileTermsAccepted: data.localMileTermsAccepted,
                        } as unknown as Lead;
                    }).filter((l: Lead) => l.fieldSales !== true);
                };

                const rawLeads = processRecords(leadsDocs, false);
                const rawCompanies = processRecords(companiesDocs, true);

                const leadMap = new Map<string, Lead>();
                for (const lead of [...rawLeads, ...rawCompanies]) {
                    if (lead.isFromCompaniesCollection) {
                        leadMap.set(lead.id, lead);
                    } else if (!leadMap.has(lead.id)) {
                        leadMap.set(lead.id, lead);
                    }
                }
                const combinedLeads = Array.from(leadMap.values()).filter((l: any) => {
                    // Must be in Outbound bucket, have Outbound history, or be assigned to an active dialer
                    const currentBucket = (l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
                    const isCurrentlyOutbound = currentBucket === 'outbound';
                    const wasOutboundFlag = l.wasOutbound === true;
                    const wasInBucketHistory = Array.isArray(l.bucketHistory) && l.bucketHistory.some((bh: any) =>
                        (bh.oldBucket || '').toLowerCase() === 'outbound' || (bh.newBucket || '').toLowerCase() === 'outbound'
                    );

                    const isAssignedToActiveDialer = !!l.dialerAssigned && userList.some(dialerName => {
                        return isDialerNameMatch(l.dialerAssigned, dialerName);
                    });

                    return isCurrentlyOutbound || wasOutboundFlag || wasInBucketHistory || isAssignedToActiveDialer;
                });
                setAllLeads(combinedLeads);
                localStaticData = { leads: combinedLeads, dialers: userList, notes: [] };
                setStaticData(localStaticData);
            }

            const activeLeadMap = new Map<string, Lead>();
            localStaticData?.leads.forEach(l => activeLeadMap.set(l.id, l));

            const rawActivities = activitiesSnap.docs.map((activityDoc: any) => {
                const data = activityDoc.data() as Activity;
                const leadId = activityDoc.ref.parent.parent?.id;
                if (!leadId) return null;
                const lead = activeLeadMap.get(leadId);
                if (!lead) return null;
                if (!isManualActivity(data)) return null;

                if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                    if (lead.franchisee !== userProfile.franchisee) return null;
                }

                let author = data.author || '';
                if (author.trim().toLowerCase() === 'leeroy russell') {
                    author = 'Lee Russell';
                }

                // Exclude non-user system activities (e.g. system backfill scripts, automated logs)
                const authorLower = author.toLowerCase();
                const notesLower = (data.notes || '').toLowerCase();
                if (
                    authorLower.includes('system') ||
                    authorLower.includes('script') ||
                    authorLower.includes('backfill') ||
                    notesLower.includes('performed by: system') ||
                    notesLower.includes('system backfill script')
                ) {
                    return null;
                }

                return {
                    ...data,
                    author,
                    id: activityDoc.id,
                    leadId,
                };
            }).filter(Boolean) as (Activity & { leadId: string })[];

            setAllActivities(rawActivities);

            const rawCalls = rawActivities.map(activity => {
                if (activity.type !== 'Call') return null;
                const lead = activeLeadMap.get(activity.leadId)!;
                const outcomeMatch = activity.notes.match(/Outcome: ([^.]+)\./);
                const outcome = outcomeMatch ? outcomeMatch[1] : (activity.notes.includes('Initiated call to') ? 'No Answer' : 'Other');
                return {
                    ...activity,
                    leadName: lead.companyName,
                    leadStatus: lead.status,
                    dialerAssigned: lead.dialerAssigned || 'Unassigned',
                    outcome
                };
            }).filter(Boolean) as any[];

            const finalCalls: CallActivity[] = [];
            const callsByLead: Record<string, CallActivity[]> = {};
            rawCalls.forEach(c => {
                if (!callsByLead[c.leadId]) callsByLead[c.leadId] = [];
                callsByLead[c.leadId].push(c);
            });

            Object.values(callsByLead).forEach(leadCalls => {
                const outcomes = leadCalls.filter(c => c.notes.includes('Outcome: ') || c.callId);
                const attempts = leadCalls.filter(c => c.notes.includes('Initiated call to'));

                finalCalls.push(...outcomes);

                attempts.forEach(attempt => {
                    const parsedAttempt = parseDateString(attempt.date);
                    const attemptTime = parsedAttempt ? parsedAttempt.getTime() : 0;
                    const matched = outcomes.some(outcome => {
                        const parsedOutcome = parseDateString(outcome.date);
                        const outcomeTime = parsedOutcome ? parsedOutcome.getTime() : 0;
                        return attemptTime && outcomeTime && Math.abs(outcomeTime - attemptTime) < 5 * 60 * 1000;
                    });
                    if (!matched) {
                        finalCalls.push(attempt);
                    }
                });
            });

            finalCalls.sort((a, b) => {
                const dateA = parseDateString(a.date) || new Date(0);
                const dateB = parseDateString(b.date) || new Date(0);
                return dateB.getTime() - dateA.getTime();
            });
            setAllCalls(finalCalls);

            const appts = apptsSnap.docs.map((apptDoc: any) => {
                const data = apptDoc.data() as Appointment;
                const authorLower = ((data as any).author || (data as any).createdBy || '').toLowerCase();
                const notesLower = ((data as any).notes || (data as any).title || '').toLowerCase();
                if (
                    authorLower.includes('system') ||
                    authorLower.includes('script') ||
                    authorLower.includes('backfill') ||
                    notesLower.includes('performed by: system') ||
                    notesLower.includes('system backfill script')
                ) {
                    return null;
                }
                const apptDate = parseDateString(data.starttime || data.duedate || data.date || data.appointmentDate || (data as any).createdAt);
                if (apptDate && apptDate < new Date(2026, 6, 1)) {
                    return null;
                }
                const leadId = apptDoc.ref.parent.parent?.id;
                if (!leadId) return null;
                const lead = activeLeadMap.get(leadId);
                if (!lead) return null;

                if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                    if (lead.franchisee !== userProfile.franchisee) return null;
                }

                return {
                    ...data,
                    id: apptDoc.id,
                    leadId,
                    leadName: lead.companyName,
                    dialerAssigned: lead.dialerAssigned,
                    leadStatus: lead.status,
                    discoveryData: lead.discoveryData,
                    entityId: lead.entityId || (lead as any).customerEntityId || (lead as any).internalid,
                    duedate: data.duedate || data.date || '',
                    starttime: data.starttime || data.date || '',
                    appointmentDate: data.appointmentDate || data.createdAt || '',
                    assignedTo: data.assignedTo || data.amName || '',
                };
            }).filter(Boolean) as AppointmentWithLead[];

            appts.sort((a, b) => {
                const dateA = parseDateString(a.starttime) || new Date(0);
                const dateB = parseDateString(b.starttime) || new Date(0);
                return dateB.getTime() - dateA.getTime();
            });
            setAllAppointments(appts);

        } catch (error: any) {
            console.error("Failed to refresh reporting data:", error);
            setError(`Error: ${error.message || "An unexpected error occurred."}`);
            toast({ variant: 'destructive', title: 'Loading Failed', description: 'Could not load reporting data.' });
        } finally {
            setLoading(false);
            setIsRefreshing(false);
            setLoadTime(Math.round(performance.now() - startTimePerf));
        }
    }, [userProfile, toast, appliedFilters.activityDate, appliedFilters.dialerAssignmentDate, appliedFilters.leadCreatedDate]);

    useEffect(() => {
        if (userProfile) {
            fetchData();
        }
    }, [userProfile, fetchData]);

    const handleFilterChange = (filterName: keyof typeof filters, value: any) => {
        if (filterName === 'dialerAssignmentDate') {
            const defaultRange = { from: new Date(2026, 7, 1), to: new Date() };
            const validRange = (value && value.from) ? value : defaultRange;
            setFilters(prev => ({ ...prev, dialerAssignmentDate: validRange }));
            return;
        }
        setFilters(prev => ({ ...prev, [filterName]: value }));
    };

    const clearFilters = () => {
        const defaultFilters = {
            status: [],
            activityDate: undefined,
            appointmentDate: undefined,
            dialerAssignmentDate: { from: new Date(2026, 7, 1), to: new Date() } as DateRange | undefined,
            leadCreatedDate: undefined,
            duration: 'all',
            dialerAssigned: DEFAULT_DIALERS,
            franchisee: [],
            appointmentAssignedTo: [],
            isFieldSourced: 'all' as 'all' | 'yes' | 'no',
            campaign: 'all',
        };
        setFilters(defaultFilters);
        setAppliedFilters(defaultFilters);
    };

    const leadsMap = useMemo(() => {
        const map = new Map<string, Lead>();
        allLeads.forEach(l => map.set(l.id, l));
        return map;
    }, [allLeads]);

    const franchiseeLookup = useMemo(() => {
        return buildFranchiseeLookup(allFranchisees, allLeads);
    }, [allFranchisees, allLeads]);

    const apptsAssignedToMap = useMemo(() => {
        const map = new Map<string, Set<string>>();
        allAppointments.forEach(a => {
            if (a.leadId && a.assignedTo) {
                if (!map.has(a.leadId)) map.set(a.leadId, new Set());
                map.get(a.leadId)!.add(a.assignedTo);
            }
        });
        return map;
    }, [allAppointments]);

    const filteredCalls = useMemo(() => {
        return allCalls.filter(call => {
            const lead = leadsMap.get(call.leadId);
            if (!lead) return false;

            if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                if (lead.franchisee !== userProfile.franchisee) return false;
            }

            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                const isUserMatch = isAssignedToCurrentDialer(lead.dialerAssigned) || isAssignedToCurrentDialer(call.dialerAssigned);
                if (!isUserMatch) return false;
            } else if (isUserOnlyRole) {
                const isUserMatch = currentUserIdentifiers.some(id =>
                    call.dialerAssigned === id ||
                    call.author === id ||
                    lead.dialerAssigned === id ||
                    lead.salesRepAssigned === id
                );
                if (!isUserMatch) return false;
            }

            const dialerMatch = appliedFilters.dialerAssigned.length === 0 || (call.dialerAssigned && appliedFilters.dialerAssigned.includes(call.dialerAssigned));
            const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);
            const statusMatch = appliedFilters.status.length === 0 || appliedFilters.status.includes(call.leadStatus);
            const sourceMatch = appliedFilters.isFieldSourced === 'all' ||
                (appliedFilters.isFieldSourced === 'yes' && !!lead.visitNoteID) ||
                (appliedFilters.isFieldSourced === 'no' && !lead.visitNoteID);

            let activityDateMatch = true;
            if (appliedFilters.activityDate?.from) {
                const callDate = parseDateString(call.date);
                if (callDate) {
                    const fromDate = startOfDay(appliedFilters.activityDate.from);
                    const toDate = appliedFilters.activityDate.to ? endOfDay(appliedFilters.activityDate.to) : endOfDay(appliedFilters.activityDate.from);
                    activityDateMatch = callDate >= fromDate && callDate <= toDate;
                } else {
                    activityDateMatch = false;
                }
            }

            const d = call.duration || '';
            const minutesMatch = d.match(/(\d+)m/);
            const secondsMatch = d.match(/(\d+)s/);
            const minutes = minutesMatch ? parseInt(minutesMatch[1], 10) : 0;
            const seconds = secondsMatch ? parseInt(secondsMatch[1], 10) : 0;
            const durationInSeconds = minutes * 60 + seconds;

            const durationMatch = () => {
                switch (appliedFilters.duration) {
                    case 'under30s': return durationInSeconds < 30;
                    case '30s-2min': return durationInSeconds >= 30 && durationInSeconds < 120;
                    case 'over2min': return durationInSeconds >= 120;
                    case 'none': return durationInSeconds === 0;
                    default: return true;
                }
            };

            const apptAssignedSet = apptsAssignedToMap.get(call.leadId);
            const appointmentAssignedToMatch = appliedFilters.appointmentAssignedTo.length === 0 || (apptAssignedSet && appliedFilters.appointmentAssignedTo.some(id => apptAssignedSet.has(id)));

            let assignmentDateMatch = true;
            if (appliedFilters.dialerAssignmentDate?.from) {
                const assignDate = parseDateString(lead.assignedToDialerAt);
                if (!assignDate) {
                    assignmentDateMatch = false;
                } else {
                    const fromDate = startOfDay(appliedFilters.dialerAssignmentDate.from);
                    const toDate = appliedFilters.dialerAssignmentDate.to ? endOfDay(appliedFilters.dialerAssignmentDate.to) : endOfDay(appliedFilters.dialerAssignmentDate.from);
                    const leadAssignMatch = assignDate >= fromDate && assignDate <= toDate;

                    const callDate = parseDateString(call.date);
                    const callDateMatch = callDate ? (callDate >= fromDate && callDate <= toDate) : false;

                    assignmentDateMatch = leadAssignMatch && callDateMatch;
                }
            }

            let leadCreatedDateMatch = true;
            if (appliedFilters.leadCreatedDate?.from) {
                const createdDate = parseDateString((lead as any).dateCreated || lead.dateLeadEntered || (lead as any).createdAt);
                if (!createdDate) {
                    leadCreatedDateMatch = false;
                } else {
                    const fromDate = startOfDay(appliedFilters.leadCreatedDate.from);
                    const toDate = appliedFilters.leadCreatedDate.to ? endOfDay(appliedFilters.leadCreatedDate.to) : endOfDay(appliedFilters.leadCreatedDate.from);
                    leadCreatedDateMatch = createdDate >= fromDate && createdDate <= toDate;
                }
            }

            const campaignMatch = appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

            return dialerMatch && franchiseeMatch && statusMatch && sourceMatch && activityDateMatch && durationMatch() && appointmentAssignedToMatch && assignmentDateMatch && leadCreatedDateMatch && campaignMatch;
        });
    }, [allCalls, leadsMap, apptsAssignedToMap, appliedFilters, userProfile, isUserOnlyRole, currentUserIdentifiers]);

    const filteredAppointments = useMemo(() => {
        return allAppointments.filter(appointment => {
            if (appointment.leadName === 'Unknown Lead') return false;
            const lead = leadsMap.get(appointment.leadId);
            if (!lead) return false;

            const campaignMatch = appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;
            if (!campaignMatch) return false;

            if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                if (lead.franchisee !== userProfile.franchisee) return false;
            }

            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                const isUserMatch = isAssignedToCurrentDialer(lead.dialerAssigned) || isAssignedToCurrentDialer(appointment.dialerAssigned);
                if (!isUserMatch) return false;
            } else if (isUserOnlyRole) {
                const isUserMatch = currentUserIdentifiers.some(id =>
                    appointment.dialerAssigned === id ||
                    appointment.assignedTo === id ||
                    lead.dialerAssigned === id ||
                    lead.salesRepAssigned === id
                );
                if (!isUserMatch) return false;
            }

            const dialerMatch = appliedFilters.dialerAssigned.length === 0 || (appointment.dialerAssigned && appliedFilters.dialerAssigned.includes(appointment.dialerAssigned));
            const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);
            const statusMatch = appliedFilters.status.length === 0 || appliedFilters.status.includes(appointment.leadStatus);
            const sourceMatch = appliedFilters.isFieldSourced === 'all' ||
                (appliedFilters.isFieldSourced === 'yes' && !!lead.visitNoteID) ||
                (appliedFilters.isFieldSourced === 'no' && !lead.visitNoteID);
            const appointmentAssignedToMatch = appliedFilters.appointmentAssignedTo.length === 0 || (appointment.assignedTo && appliedFilters.appointmentAssignedTo.includes(appointment.assignedTo));

            let creationDateMatch = true;
            if (appliedFilters.activityDate?.from) {
                const appointmentCreatedDate = parseDateString(appointment.appointmentDate || appointment.duedate || appointment.starttime || appointment.date || (appointment as any).createdAt);
                if (!appointmentCreatedDate) return false;
                const fromDate = startOfDay(appliedFilters.activityDate.from);
                const toDate = appliedFilters.activityDate.to ? endOfDay(appliedFilters.activityDate.to) : endOfDay(appliedFilters.activityDate.from);
                creationDateMatch = appointmentCreatedDate >= fromDate && appointmentCreatedDate <= toDate;
            }

            let appointmentDateMatch = true;
            if (appliedFilters.appointmentDate?.from) {
                const apptDate = parseDateString(appointment.duedate);
                if (!apptDate) return false;
                const fromDate = startOfDay(appliedFilters.appointmentDate.from);
                const toDate = appliedFilters.appointmentDate.to ? endOfDay(appliedFilters.appointmentDate.to) : endOfDay(appliedFilters.appointmentDate.from);
                appointmentDateMatch = apptDate >= fromDate && apptDate <= toDate;
            }

            let assignmentDateMatch = true;
            if (appliedFilters.dialerAssignmentDate?.from) {
                const assignDate = parseDateString(lead.assignedToDialerAt);
                if (!assignDate) {
                    assignmentDateMatch = false;
                } else {
                    const fromDate = startOfDay(appliedFilters.dialerAssignmentDate.from);
                    const toDate = appliedFilters.dialerAssignmentDate.to ? endOfDay(appliedFilters.dialerAssignmentDate.to) : endOfDay(appliedFilters.dialerAssignmentDate.from);
                    assignmentDateMatch = assignDate >= fromDate && assignDate <= toDate;
                }
            }

            let leadCreatedDateMatch = true;
            if (appliedFilters.leadCreatedDate?.from) {
                const createdDate = parseDateString((lead as any).dateCreated || lead.dateLeadEntered || (lead as any).createdAt);
                if (!createdDate) {
                    leadCreatedDateMatch = false;
                } else {
                    const fromDate = startOfDay(appliedFilters.leadCreatedDate.from);
                    const toDate = appliedFilters.leadCreatedDate.to ? endOfDay(appliedFilters.leadCreatedDate.to) : endOfDay(appliedFilters.leadCreatedDate.from);
                    leadCreatedDateMatch = createdDate >= fromDate && createdDate <= toDate;
                }
            }

            return dialerMatch && franchiseeMatch && statusMatch && sourceMatch && creationDateMatch && appointmentDateMatch && appointmentAssignedToMatch && assignmentDateMatch && leadCreatedDateMatch;
        });
    }, [allAppointments, leadsMap, appliedFilters, userProfile, isUserOnlyRole, currentUserIdentifiers]);

    const stats = useMemo(() => {
        const activitiesByLeadIdMap = new Map<string, Array<Activity & { leadId: string }>>();
        allActivities.forEach(a => {
            if (!activitiesByLeadIdMap.has(a.leadId)) {
                activitiesByLeadIdMap.set(a.leadId, []);
            }
            activitiesByLeadIdMap.get(a.leadId)!.push(a);
        });

        const totalCalls = filteredCalls.length;
        const totalAppointments = filteredAppointments.length;

        const uniqueLeadIdsCalled = new Set(filteredCalls.map(c => c.leadId));
        const uniqueLeadIdsAppointed = new Set(filteredAppointments.map(a => a.leadId));

        const leadsWithAppts = allLeads.filter(l => uniqueLeadIdsAppointed.has(l.id));
        const leadsWithCalls = allLeads.filter(l => uniqueLeadIdsCalled.has(l.id));

        const baseFilteredLeads = allLeads.filter(l => {
            if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                if (l.franchisee !== userProfile.franchisee) return false;
            }

            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                const isUserMatch = isAssignedToCurrentDialer(l.dialerAssigned);
                if (!isUserMatch) return false;
            } else if (isUserOnlyRole) {
                const isUserMatch = currentUserIdentifiers.some(id =>
                    l.dialerAssigned === id ||
                    l.salesRepAssigned === id
                );
                if (!isUserMatch) return false;
            }

            const franchiseeMatch = franchiseeLookup.matchesFilter(l, appliedFilters.franchisee);
            const dialerMatch = appliedFilters.dialerAssigned.length === 0 ||
                appliedFilters.dialerAssigned.some(d => isDialerNameMatch(l.dialerAssigned, d));
            const sourceMatch = appliedFilters.isFieldSourced === 'all' ||
                (appliedFilters.isFieldSourced === 'yes' && !!l.visitNoteID) ||
                (appliedFilters.isFieldSourced === 'no' && !l.visitNoteID);

            let interactionMatch = true;
            if (appliedFilters.activityDate?.from) {
                const leadActs = activitiesByLeadIdMap.get(l.id) || [];
                interactionMatch = leadActs.some(a => {
                    const actDate = parseDateString(a.date);
                    if (!actDate) return false;
                    const fromDate = startOfDay(appliedFilters.activityDate!.from!);
                    const toDate = appliedFilters.activityDate!.to ? endOfDay(appliedFilters.activityDate!.to) : endOfDay(appliedFilters.activityDate!.from!);
                    return actDate >= fromDate && actDate <= toDate;
                });
            }

            let assignmentDateMatch = true;
            if (appliedFilters.dialerAssignmentDate?.from) {
                const hasAssignedDialer = !!l.dialerAssigned;
                if (hasAssignedDialer) {
                    assignmentDateMatch = true;
                } else {
                    const assignDate = parseDateString(l.assignedToDialerAt || l.dateLeadEntered || (l as any).createdAt || (l as any).dateCreated || (l as any).dateLocalmileAccepted || (l as any).localMileAcceptedAt);
                    if (!assignDate) {
                        assignmentDateMatch = true;
                    } else {
                        const fromDate = startOfDay(appliedFilters.dialerAssignmentDate.from);
                        const toDate = appliedFilters.dialerAssignmentDate.to ? endOfDay(appliedFilters.dialerAssignmentDate.to) : endOfDay(appliedFilters.dialerAssignmentDate.from);
                        assignmentDateMatch = assignDate >= fromDate && assignDate <= toDate;
                    }
                }
            }

            let leadCreatedDateMatch = true;
            if (appliedFilters.leadCreatedDate?.from) {
                const createdDate = parseDateString((l as any).dateCreated || l.dateLeadEntered || (l as any).createdAt);
                if (!createdDate) {
                    leadCreatedDateMatch = false;
                } else {
                    const fromDate = startOfDay(appliedFilters.leadCreatedDate.from);
                    const toDate = appliedFilters.leadCreatedDate.to ? endOfDay(appliedFilters.leadCreatedDate.to) : endOfDay(appliedFilters.leadCreatedDate.from);
                    leadCreatedDateMatch = createdDate >= fromDate && createdDate <= toDate;
                }
            }

            const campaignMatch = appliedFilters.campaign === 'all' || (l.campaign || (l as any).customerCampaign) === appliedFilters.campaign;

            return franchiseeMatch && dialerMatch && sourceMatch && interactionMatch && assignmentDateMatch && leadCreatedDateMatch && campaignMatch;
        });

        const wonLeadsList = leadsWithAppts.filter(l => l.status === 'Won');
        const wonCount = wonLeadsList.length;

        const quoteLeadsList = baseFilteredLeads.filter(l => l.status === 'Prospect Opportunity' || l.status === 'Quote Sent');
        const quoteCount = quoteLeadsList.length;

        const trialLeadsList = leadsWithAppts.filter(l => l.status === 'Trialing ShipMate');
        const trialCount = trialLeadsList.length;

        const lostCount = leadsWithAppts.filter(l => l.status === 'Lost').length;

        const leadsCalledCount = uniqueLeadIdsCalled.size;
        const leadsAppointedCount = uniqueLeadIdsAppointed.size;

        const queueLeads = baseFilteredLeads.filter(l => ['New', 'Priority Lead', 'Priority Field Lead'].includes(l.status));
        const inProgressLeads = baseFilteredLeads.filter(l => l.status === 'In Progress' || l.status === 'Quote Sent');
        const processedLeads = baseFilteredLeads.filter(l => !['New', 'Priority Lead', 'Priority Field Lead', 'In Progress', 'Quote Sent'].includes(l.status));

        // Calculate Stale Leads (> 56 business hours idle in open non-closed status after initial user interaction)
        const staleLeadsList: Lead[] = [];
        const now = new Date();

        const isActionByUserRole = (authorOrSender?: string): boolean => {
            if (!authorOrSender) return false;
            let clean = authorOrSender.trim();
            if (clean.toLowerCase() === 'leeroy russell') clean = 'Lee Russell';
            const cleanLower = clean.toLowerCase();

            const isSystemAuthor =
                cleanLower.includes('system') ||
                cleanLower.includes('engine') ||
                cleanLower.includes('webhook') ||
                cleanLower.includes('api') ||
                cleanLower.includes('assistant') ||
                cleanLower.includes('operator') ||
                cleanLower.includes('nudge') ||
                cleanLower.includes('script') ||
                cleanLower.includes('backfill');
            if (isSystemAuthor) return false;

            if (allDialers && allDialers.length > 0) {
                return allDialers.some(dialer => {
                    const dialerLower = dialer.toLowerCase();
                    return dialerLower === cleanLower || cleanLower.includes(dialerLower) || dialerLower.includes(cleanLower);
                });
            }
            return true;
        };

        baseFilteredLeads.forEach(lead => {
            const statusLower = ((lead.status || (lead as any).customerStatus || '') as string).toLowerCase();
            const isClosed =
                statusLower === 'won' ||
                statusLower === 'lost' ||
                statusLower === 'lost customer' ||
                statusLower === 'unqualified' ||
                statusLower.includes('won') ||
                statusLower.includes('lost') ||
                statusLower.includes('signed') ||
                statusLower.includes('dead') ||
                statusLower.includes('closed') ||
                statusLower.includes('rejected') ||
                statusLower.includes('customer') ||
                statusLower.includes('unqualified') ||
                statusLower.includes('dnc') ||
                statusLower.includes('out of territory') ||
                statusLower.includes('future follow');

            if (!isClosed) {
                let activityDates: Date[] = [];
                const leadActivities = (activitiesByLeadIdMap.get(lead.id) || []).filter(act =>
                    isManualActivity(act) &&
                    isActionByUserRole(act.author)
                );
                if (leadActivities.length > 0) {
                    activityDates = activityDates.concat(
                        leadActivities.map(a => parseDateString(a.date) || new Date(a.date)).filter((d): d is Date => !!d && isValid(d))
                    );
                }
                if ((lead as any).emails && (lead as any).emails.length > 0) {
                    const manualEmails = (lead as any).emails.filter((e: any) =>
                        isManualEmail(e) &&
                        isActionByUserRole(e.sender || e.author || e.sentBy || e.createdBy)
                    );
                    if (manualEmails.length > 0) {
                        activityDates = activityDates.concat(
                            manualEmails.map((e: any) => parseDateString(e.sentAt || e.date) || new Date(e.sentAt || e.date)).filter((d: any): d is Date => !!d && isValid(d))
                        );
                    }
                }

                // Stale leads are calculated ONLY AFTER the user with role 'user' has interacted with the lead
                if (activityDates.length > 0) {
                    activityDates.sort((a, b) => a.getTime() - b.getTime());
                    const lastAction = activityDates[activityDates.length - 1];
                    if (calculateBusinessHoursSydney(lastAction, now) > 56) {
                        staleLeadsList.push(lead);
                    }
                }
            }
        });

        const staleLeadsCount = staleLeadsList.length;

        const queueStatusDist = queueLeads.reduce((acc, l) => {
            acc[l.status] = (acc[l.status] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const inProgressStatusDist = inProgressLeads.reduce((acc, l) => {
            acc[l.status] = (acc[l.status] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const visitNotesMap = new Map(allVisitNotes.map(n => [n.id, n]));

        const fieldSourcedLeads = baseFilteredLeads
            .filter(l =>
                l.fieldSales === false &&
                !!l.visitNoteID
            )
            .map(l => ({
                ...l,
                visitNote: visitNotesMap.get(l.visitNoteID!)
            }));

        const fieldSourcedCount = fieldSourcedLeads.length;
        const fieldSourcedWon = fieldSourcedLeads.filter(l => l.status === 'Won').length;
        const fieldSourcedAppointedIds = new Set(filteredAppointments.filter(a => fieldSourcedLeads.some(l => l.id === a.leadId)).map(a => a.leadId));
        const fieldSourcedAppointedCount = fieldSourcedAppointedIds.size;

        const fieldSourcedStatusData = fieldSourcedLeads.reduce((acc, l) => {
            const existing = acc.find(item => item.name === l.status);
            if (existing) existing.value++;
            else acc.push({ name: l.status, value: 1 });
            return acc;
        }, [] as { name: string; value: number }[]).sort((a, b) => b.value - a.value);

        const fieldRepContribution = Array.from(
            fieldSourcedLeads.reduce((acc, l) => {
                const rep = l.visitNote?.capturedBy || 'Unknown Rep';
                if (!acc.has(rep)) {
                    acc.set(rep, { name: rep, total: 0, appts: 0, wins: 0, outcomes: {} as Record<string, number> });
                }
                const data = acc.get(rep)!;
                data.total++;
                if (l.status === 'Won') data.wins++;
                if (fieldSourcedAppointedIds.has(l.id)) data.appts++;

                const outcome = l.visitNote?.outcome?.type || 'No Outcome Sync';
                data.outcomes[outcome] = (data.outcomes[outcome] || 0) + 1;

                return acc;
            }, new Map<string, { name: string, total: number, appts: number, wins: number, outcomes: Record<string, number> }>())
        ).map(([_, v]) => v).sort((a, b) => b.total - a.total);

        const connectedOutcomes = [
            'Appointment Booked', 'Call Back/Follow-up', 'Email Interested',
            'Gatekeeper', 'Not Interested', 'Not a Fit', 'Qualified - Call Back/Send Info',
            'Reschedule', 'Unqualified Opportunity', 'Upsell', 'Future Follow-up',
            'DNC - Stop List', 'Empty / Closed', 'LOST - Duplicate', 'LOST - Existing Customer'
        ];

        // Free Trial Journeys
        const isDateInRange = (dateStr: any) => {
            if (!dateStr) return false;
            if (!appliedFilters.activityDate?.from) return true;
            const d = parseDateString(dateStr);
            if (!d) return false;
            const fromDate = startOfDay(appliedFilters.activityDate.from);
            const toDate = appliedFilters.activityDate.to ? endOfDay(appliedFilters.activityDate.to) : endOfDay(appliedFilters.activityDate.from);
            return d >= fromDate && d <= toDate;
        };

        const shipmateTrialLeads: Lead[] = [];
        const localmileTrialLeads: Lead[] = [];
        const anyTrialLeads: Lead[] = [];

        baseFilteredLeads.forEach(lead => {
            const leadActivities = activitiesByLeadIdMap.get(lead.id) || [];

            // ShipMate Trial Detection
            const isShipMateStatus = lead.customerStatus === 'Trialing ShipMate' || lead.status === 'Trialing ShipMate';
            const hasShipMateTrialActivity = leadActivities.some(act =>
                (act.notes?.includes("Initiated ShipMate Trial") || act.notes?.includes("Status changed to Trialing ShipMate")) &&
                isDateInRange(act.date)
            );
            const isEarlyStageLead = ['In Progress', 'Pre Qualified', 'New', 'Unassigned', 'Contacted'].includes(lead.customerStatus || lead.status || '');
            const startedShipMate = (isShipMateStatus || (hasShipMateTrialActivity && !isEarlyStageLead)) &&
                (!appliedFilters.activityDate?.from || (lead.dateLeadEntered && isDateInRange(lead.dateLeadEntered)));

            // LocalMile Trial Detection
            const isLocalMileStatus = ['Trialing LocalMile', 'LocalMile Opportunity', 'LocalMile Pending'].includes(lead.customerStatus || lead.status || '');
            const hasLocalMileJob = !!lead.firstJobCreatedAt || (lead.jobCount !== undefined && lead.jobCount > 0);
            const hasLocalMileDates = !!lead.dateRegistrationSent || !!(lead as any).registrationSentAt || !!lead.dateLocalmileAccepted || !!(lead as any).localMileAcceptedAt;
            const hasLocalMileConfirmedTrialActivity = leadActivities.some(act =>
                (act.notes?.includes("Status changed to Trialing LocalMile") ||
                    act.notes?.includes("First LocalMile Job created") ||
                    act.notes?.includes("Completed LocalMile Registration") ||
                    act.notes?.includes("Initiated LocalMile Trial") ||
                    act.notes?.includes("Status changed to LocalMile Opportunity") ||
                    act.notes?.includes("Status changed to LocalMile Pending") ||
                    act.notes?.includes("Sent LocalMile Registration")) &&
                isDateInRange(act.date)
            );

            const startedLocalMile = (isLocalMileStatus || hasLocalMileJob || hasLocalMileDates || (hasLocalMileConfirmedTrialActivity && !isEarlyStageLead)) &&
                (!appliedFilters.activityDate?.from || (lead.dateLeadEntered && isDateInRange(lead.dateLeadEntered)));

            if (startedShipMate) {
                shipmateTrialLeads.push(lead);
            }
            if (startedLocalMile) {
                localmileTrialLeads.push(lead);
            }
            if (startedShipMate || startedLocalMile || lead.status === 'Free Trial' || lead.customerStatus === 'Free Trial') {
                anyTrialLeads.push(lead);
            }
        });

        // Outbound Dialer Team Performance Details Timeframe Filtering (Filtered Range, Yesterday, Today, Last Week, This Week, Monthly)
        let perfFromDate: Date;
        let perfToDate: Date;
        if (teamPerformanceTimeframe === 'filtered') {
            if (appliedFilters.activityDate?.from) {
                perfFromDate = startOfDay(appliedFilters.activityDate.from);
                perfToDate = appliedFilters.activityDate.to ? endOfDay(appliedFilters.activityDate.to) : endOfDay(appliedFilters.activityDate.from);
            } else if (appliedFilters.dialerAssignmentDate?.from) {
                perfFromDate = startOfDay(appliedFilters.dialerAssignmentDate.from);
                perfToDate = appliedFilters.dialerAssignmentDate.to ? endOfDay(appliedFilters.dialerAssignmentDate.to) : endOfDay(appliedFilters.dialerAssignmentDate.from);
            } else if (appliedFilters.leadCreatedDate?.from) {
                perfFromDate = startOfDay(appliedFilters.leadCreatedDate.from);
                perfToDate = appliedFilters.leadCreatedDate.to ? endOfDay(appliedFilters.leadCreatedDate.to) : endOfDay(appliedFilters.leadCreatedDate.from);
            } else {
                perfFromDate = startOfDay(new Date(2026, 6, 1));
                perfToDate = endOfDay(new Date());
            }
        } else if (teamPerformanceTimeframe === 'yesterday') {
            const refDate = new Date();
            let yesterdayTarget = subDays(refDate, 1);
            if (yesterdayTarget.getDay() === 0) {
                yesterdayTarget = subDays(yesterdayTarget, 2);
            } else if (yesterdayTarget.getDay() === 6) {
                yesterdayTarget = subDays(yesterdayTarget, 1);
            }
            perfFromDate = startOfDay(yesterdayTarget);
            perfToDate = endOfDay(yesterdayTarget);
        } else if (teamPerformanceTimeframe === 'today') {
            const refDate = new Date();
            perfFromDate = startOfDay(refDate);
            perfToDate = endOfDay(refDate);
        } else if (teamPerformanceTimeframe === 'last-week') {
            const refDate = new Date();
            const lastWeekTarget = subWeeks(refDate, 1);
            perfFromDate = startOfWeek(lastWeekTarget, { weekStartsOn: 1 });
            perfToDate = endOfWeek(lastWeekTarget, { weekStartsOn: 1 });
        } else if (teamPerformanceTimeframe === 'this-week') {
            const refDate = new Date();
            perfFromDate = startOfWeek(refDate, { weekStartsOn: 1 });
            perfToDate = endOfWeek(refDate, { weekStartsOn: 1 });
        } else { // 'monthly'
            const refDate = new Date();
            perfFromDate = startOfMonth(refDate);
            perfToDate = endOfMonth(refDate);
        }

        const perfFilteredCalls = allCalls.filter(call => {
            const lead = leadsMap.get(call.leadId);
            if (!lead) return false;
            if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                if (lead.franchisee !== userProfile.franchisee) return false;
            }
            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                const isUserMatch = isAssignedToCurrentDialer(lead.dialerAssigned) || isAssignedToCurrentDialer(call.dialerAssigned) || isAssignedToCurrentDialer((call as any).author);
                if (!isUserMatch) return false;
            } else if (isUserOnlyRole) {
                const isUserMatch = currentUserIdentifiers.some(id =>
                    call.dialerAssigned === id ||
                    call.author === id ||
                    lead.dialerAssigned === id ||
                    lead.salesRepAssigned === id
                );
                if (!isUserMatch) return false;
            }
            const dialerMatch = appliedFilters.dialerAssigned.length === 0 ||
                appliedFilters.dialerAssigned.some(d => isDialerNameMatch(call.dialerAssigned, d) || isDialerNameMatch((call as any).author, d) || isDialerNameMatch(lead.dialerAssigned, d));
            const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);
            const campaignMatch = appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

            const cDate = parseDateString(call.date);
            return dialerMatch && franchiseeMatch && campaignMatch && (cDate ? (cDate >= perfFromDate && cDate <= perfToDate) : false);
        });

        const perfFilteredAppointments = allAppointments.filter(appointment => {
            if (appointment.leadName === 'Unknown Lead') return false;
            const lead = leadsMap.get(appointment.leadId);
            if (!lead) return false;
            const dialerMatch = appliedFilters.dialerAssigned.length === 0 ||
                appliedFilters.dialerAssigned.some(d => isDialerNameMatch(appointment.dialerAssigned, d) || isDialerNameMatch((appointment as any).author, d) || isDialerNameMatch((appointment as any).assignedTo, d) || isDialerNameMatch(lead.dialerAssigned, d));
            const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);
            const campaignMatch = appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

            const aDate = parseDateString(appointment.appointmentDate || appointment.duedate || appointment.starttime || appointment.date || (appointment as any).createdAt);
            return dialerMatch && franchiseeMatch && campaignMatch && (aDate ? (aDate >= perfFromDate && aDate <= perfToDate) : false);
        });

        // Build actioned leads map per dialer within timeframe
        const perfActionedLeadIdsMap = new Map<string, Set<string>>();
        allDialers.forEach(d => perfActionedLeadIdsMap.set(d, new Set<string>()));
        perfFilteredCalls.forEach(c => {
            let author = (c.author || c.dialerAssigned || '').trim();
            let matchedDialer = allDialers.find(d => isDialerNameMatch(d, author)) || c.dialerAssigned;
            if (matchedDialer && c.leadId) {
                perfActionedLeadIdsMap.get(matchedDialer)?.add(c.leadId);
            }
        });
        allActivities.forEach(act => {
            const actDate = parseDateString(act.date);
            if (actDate && actDate >= perfFromDate && actDate <= perfToDate && act.leadId) {
                let author = (act.author || (act as any).user || '').trim();
                let matchedDialer = allDialers.find(d => isDialerNameMatch(d, author));
                if (matchedDialer) {
                    perfActionedLeadIdsMap.get(matchedDialer)?.add(act.leadId);
                }
            }
        });

        // Top-Level Summary Performance Metrics (calculated strictly across baseFilteredLeads & top-level page filters)
        const topLevelQuotesLeads = baseFilteredLeads.filter(l => l.status === 'Prospect Opportunity' || l.status === 'Quote Sent' || (l as any).customerStatus === 'Quote Sent');
        const topLevelLmOppLeads = baseFilteredLeads.filter(l => l.status === 'LocalMile Opportunity' || (l as any).customerStatus === 'LocalMile Opportunity');
        const topLevelLmPendingLeads = baseFilteredLeads.filter(l => l.status === 'LocalMile Pending' || (l as any).customerStatus === 'LocalMile Pending');
        const topLevelTrialingLmLeads = baseFilteredLeads.filter(l => l.status === 'Trialing LocalMile' || (l as any).customerStatus === 'Trialing LocalMile');

        const topLevelSignedLeads = baseFilteredLeads.filter(l => isSignedLead(l));

        const topLevelMovedToAmLeads = baseFilteredLeads.filter(l => {
            const currentBucket = (l.bucket || '').toLowerCase().trim();
            const isCurrentlyAm = currentBucket === 'account_manager' || currentBucket === 'account manager';
            const initialBucket = getLeadInitialBucket(l);
            const comesFromOutbound = initialBucket === 'Outbound' || l.wasOutbound || !!l.assignedToDialerAt;

            let movedToAm = isCurrentlyAm && comesFromOutbound;
            if (!movedToAm && comesFromOutbound) {
                if (l.bucketHistory && Array.isArray(l.bucketHistory)) {
                    const bhMatch = l.bucketHistory.some((h: any) => {
                        const nb = (h.newBucket || h.toBucket || h.bucket || '').toLowerCase().trim();
                        return nb === 'account_manager' || nb === 'account manager';
                    });
                    if (bhMatch) movedToAm = true;
                }
            }
            if (!movedToAm && comesFromOutbound) {
                if (l.statusHistory && Array.isArray(l.statusHistory)) {
                    const shMatch = l.statusHistory.some((s: any) => s.newStatus === 'Appointment Booked' || s.newStatus === 'Account Manager');
                    if (shMatch) movedToAm = true;
                }
            }
            if (!movedToAm && comesFromOutbound && l.initialAppointmentBucket === 'outbound') {
                movedToAm = true;
            }
            return movedToAm;
        });

        const topLevelLmOppPendingLostLeads = baseFilteredLeads.filter(l => {
            if (!isLostLead(l)) return false;

            const statusHist = l.statusHistory || [];
            const leadActs = allActivities.filter(a => a.leadId === l.id);

            const hadLmOpp =
                !!l.dateRegistrationSent ||
                !!(l as any).registrationSentAt ||
                l.status === 'LocalMile Opportunity' ||
                (l as any).customerStatus === 'LocalMile Opportunity' ||
                statusHist.some((s: any) => s.newStatus === 'LocalMile Opportunity' || s.oldStatus === 'LocalMile Opportunity') ||
                leadActs.some(a => (a.notes || '').toLowerCase().includes('localmile opportunity'));

            const hadLmPending =
                !!l.dateLocalmileAccepted ||
                !!(l as any).localMileAcceptedAt ||
                !!(l as any).localMileTermsAcceptedAt ||
                (l as any).localMileTermsAccepted === true ||
                l.status === 'LocalMile Pending' ||
                (l as any).customerStatus === 'LocalMile Pending' ||
                statusHist.some((s: any) => s.newStatus === 'LocalMile Pending' || s.oldStatus === 'LocalMile Pending') ||
                leadActs.some(a => (a.notes || '').toLowerCase().includes('localmile pending'));

            return hadLmOpp || hadLmPending;
        });

        const topLevelApptLeads = baseFilteredLeads.filter(l => l.status === 'Appointment Booked' || (l as any).customerStatus === 'Appointment Booked');

        const perfCallDialerByLeadIdMap = new Map<string, string>();
        perfFilteredCalls.forEach(c => {
            if (c.leadId && c.author && !perfCallDialerByLeadIdMap.has(c.leadId)) {
                const matched = allDialers.find(d => isDialerNameMatch(c.author, d));
                if (matched) {
                    perfCallDialerByLeadIdMap.set(c.leadId, matched);
                }
            }
        });

        const getDialerForLead = (l: any) => {
            if (l.dialerAssigned) {
                const matched = allDialers.find(d => isDialerNameMatch(l.dialerAssigned, d));
                if (matched) return matched;
            }
            if (l.appointments && Array.isArray(l.appointments)) {
                for (const a of l.appointments) {
                    const ad = a.dialerAssigned || a.author || a.assignedTo;
                    if (ad) {
                        const matched = allDialers.find(d => isDialerNameMatch(ad, d));
                        if (matched) return matched;
                    }
                }
            }
            return perfCallDialerByLeadIdMap.get(l.id) || null;
        };

        const isDateInTimeframe = (dateVal?: any) => {
            if (!dateVal) return false;
            const d = parseDateString(dateVal);
            return d ? (d >= perfFromDate && d <= perfToDate) : false;
        };

        const isDateBeforeOrInTimeframe = (dateVal?: any) => {
            if (!dateVal) return true;
            const d = parseDateString(dateVal);
            return d ? (d <= perfToDate) : true;
        };

        const teamPerformanceData = allDialers.map(dialer => {
            const dialerCallsList = perfFilteredCalls.filter(c => isDialerNameMatch(c.author, dialer) || (isDialerNameMatch(c.dialerAssigned, dialer) && (!c.author || c.author === 'System' || c.author === 'Unknown')));
            const dialerCalls = dialerCallsList.length;
            const dialerLeadsCalled = new Set(dialerCallsList.map(c => c.leadId)).size;
            const avgAttempts = dialerLeadsCalled > 0 ? dialerCalls / dialerLeadsCalled : 0;

            const dialerConnectedCalls = dialerCallsList.filter(c => connectedOutcomes.includes((c as any).outcome)).length;
            const connectRate = dialerCalls > 0 ? (dialerConnectedCalls / dialerCalls) * 100 : 0;

            const dialerActionedLeadIds = perfActionedLeadIdsMap.get(dialer) || new Set<string>();
            const dialerBaseLeads = baseFilteredLeads.filter(l => isDialerNameMatch(l.dialerAssigned, dialer));

            const isMatch = (l: any) => getDialerForLead(l) === dialer || (!getDialerForLead(l) && isDialerNameMatch(l.dialerAssigned, dialer));

            const isEventInTimeframe = (l: any, ...dateKeys: string[]) => {
                let eventDateVal: any = null;
                for (const k of dateKeys) {
                    if ((l as any)[k]) {
                        eventDateVal = (l as any)[k];
                        break;
                    }
                }
                const fallbackDateVal = eventDateVal || l.assignedToDialerAt || l.dateLeadEntered || (l as any).createdAt || (l as any).dateCreated;
                return isDateInTimeframe(fallbackDateVal) || dialerActionedLeadIds.has(l.id);
            };

            const lmOppLeads = topLevelLmOppLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'dateRegistrationSent', 'registrationSentAt'));
            const lmOppCount = lmOppLeads.length;
            const lmOppCallRate = dialerCalls > 0 ? (lmOppCount / dialerCalls) * 100 : 0;

            const lmPendingLeads = topLevelLmPendingLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'localMileAcceptedAt', 'dateLocalmileAccepted'));
            const lmPendingCount = lmPendingLeads.length;
            const lmPendingCallRate = dialerCalls > 0 ? (lmPendingCount / dialerCalls) * 100 : 0;

            const trialingLMLeads = topLevelTrialingLmLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'localMileTermsAcceptedAt', 'localMileAcceptedAt', 'dateLocalmileAccepted'));
            const trialingLMCount = trialingLMLeads.length;
            const trialingLMCallRate = dialerCalls > 0 ? (trialingLMCount / dialerCalls) * 100 : 0;

            const dialerApptLeads = topLevelApptLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'appointmentDate', 'duedate', 'date'));
            const dialerAppointments = dialerApptLeads.length;
            const dialerQuotes = topLevelQuotesLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'dateQuoted', 'quotedAt'));
            const dialerShipmateTrialLeads = shipmateTrialLeads.filter(l => isDialerNameMatch(l.dialerAssigned, dialer) && isEventInTimeframe(l));
            const dialerShipmateTrials = dialerShipmateTrialLeads.length;

            const dialerWonLeads = topLevelSignedLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'signedUpAt', 'wonAt'));
            const dialerWon = dialerWonLeads.length;

            const dialerLostPipelineLeads = dialerBaseLeads.filter(l => !isSignedLead(l) && isLostLead(l) && (isDateInTimeframe((l as any).lostAt || (l as any).archivedAt || l.dateLeadEntered || (l as any).createdAt) || dialerActionedLeadIds.has(l.id)));
            const dialerLostPipeline = dialerLostPipelineLeads.length;

            const dialerActivePipelineLeads = dialerBaseLeads.filter(l => !isSignedLead(l) && !isLostLead(l) && dialerActionedLeadIds.has(l.id));
            const dialerActivePipeline = dialerActivePipelineLeads.length;

            const dialerUnactionedPipelineLeads = dialerBaseLeads.filter(l => !isSignedLead(l) && !isLostLead(l) && !dialerActionedLeadIds.has(l.id) && isDateBeforeOrInTimeframe(l.assignedToDialerAt || l.dateLeadEntered || (l as any).createdAt));
            const dialerUnactionedPipeline = dialerUnactionedPipelineLeads.length;

            const dialerMovedToAmLeads = topLevelMovedToAmLeads.filter(isMatch).filter(l => isEventInTimeframe(l, 'movedToAmAt'));
            const dialerMovedToAmApptLeads = dialerMovedToAmLeads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'appointment');
            const dialerMovedToAmLmLeads = dialerMovedToAmLeads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'localmile');
            const dialerMovedToAmManualLeads = dialerMovedToAmLeads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'manual');

            const dialerLeads = [...dialerUnactionedPipelineLeads, ...dialerActivePipelineLeads, ...dialerLostPipelineLeads, ...dialerWonLeads];

            return {
                name: dialer,
                'Total Engagement': dialerCalls,
                'Total Assigned Leads': dialerLeads.length,
                'Un-actioned Pipeline': dialerUnactionedPipeline,
                'Active Pipeline': dialerActivePipeline,
                'Lost Pipeline': dialerLostPipeline,
                'Outside Pipeline': dialerLostPipeline,
                'Leads Processed': dialerActivePipeline,
                'Still In Pipeline': dialerUnactionedPipeline,
                'Avg Attempts': avgAttempts,
                'Connect Rate': connectRate,
                'Appointments': dialerAppointments,
                'Quotes Sent': dialerQuotes.length,
                'LM Opportunity': lmOppCount,
                'LM Opportunity Rate': lmOppCallRate,
                'LM Pending': lmPendingCount,
                'LM Pending Rate': lmPendingCallRate,
                'Trialing LocalMile': trialingLMCount,
                'Trialing LocalMile Rate': trialingLMCallRate,
                'ShipMate Trials': dialerShipmateTrials,
                'Signed Customers': dialerWon,
                'Moved to AM': dialerMovedToAmLeads.length,
                'Moved to AM (Appt)': dialerMovedToAmApptLeads.length,
                'Moved to AM (LocalMile)': dialerMovedToAmLmLeads.length,
                'Moved to AM (Manual)': dialerMovedToAmManualLeads.length,
                perfCallsList: dialerCallsList,
                perfAppointmentsList: dialerApptLeads,
                perfActiveLeadsList: dialerActivePipelineLeads,
                perfUnactionedLeadsList: dialerUnactionedPipelineLeads,
                perfLostLeadsList: dialerLostPipelineLeads,
                perfWonLeadsList: dialerWonLeads,
                perfLeadsList: dialerLeads,
                perfQuotesLeadsList: dialerQuotes,
                perfLmOppLeadsList: lmOppLeads,
                perfLmPendingLeadsList: lmPendingLeads,
                perfTrialingLmLeadsList: trialingLMLeads,
                perfShipmateTrialLeadsList: dialerShipmateTrialLeads,
                perfMovedToAmLeadsList: dialerMovedToAmLeads,
                perfMovedToAmApptLeadsList: dialerMovedToAmApptLeads,
                perfMovedToAmLmLeadsList: dialerMovedToAmLmLeads,
                perfMovedToAmManualLeadsList: dialerMovedToAmManualLeads
            };
        }).filter(d => {
            if (appliedFilters.dialerAssigned.length > 0) {
                return appliedFilters.dialerAssigned.some(selected => isDialerNameMatch(d.name, selected));
            }
            return d['Total Engagement'] > 0 || d['Total Assigned Leads'] > 0 || d['Moved to AM'] > 0 || d.Appointments > 0 || d['Quotes Sent'] > 0 || d['Signed Customers'] > 0 || d['LM Opportunity'] > 0 || d['LM Pending'] > 0 || d['Trialing LocalMile'] > 0;
        });

        // Unassigned / System row for un-attributed leads
        const isUnassignedLead = (l: any) => !getDialerForLead(l) && !allDialers.includes(l.dialerAssigned);
        const unassignedMovedToAm = topLevelMovedToAmLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).movedToAmAt || l.assignedToDialerAt || l.dateLeadEntered || (l as any).createdAt));
        const unassignedMovedToAmAppt = unassignedMovedToAm.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'appointment');
        const unassignedMovedToAmLm = unassignedMovedToAm.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'localmile');
        const unassignedMovedToAmManual = unassignedMovedToAm.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'manual');
        const unassignedQuotes = topLevelQuotesLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).dateQuoted || (l as any).quotedAt || l.dateLeadEntered || (l as any).createdAt));
        const unassignedLmOpp = topLevelLmOppLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).dateRegistrationSent || (l as any).registrationSentAt || l.dateLeadEntered || (l as any).createdAt));
        const unassignedLmPending = topLevelLmPendingLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).localMileAcceptedAt || (l as any).dateLocalmileAccepted || l.dateLeadEntered || (l as any).createdAt));
        const unassignedTrialingLm = topLevelTrialingLmLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).localMileTermsAcceptedAt || (l as any).localMileAcceptedAt || l.dateLeadEntered || (l as any).createdAt));
        const unassignedSigned = topLevelSignedLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).signedUpAt || (l as any).wonAt || l.dateLeadEntered || (l as any).createdAt));
        const unassignedAppt = topLevelApptLeads.filter(isUnassignedLead).filter(l => isDateInTimeframe((l as any).appointmentDate || (l as any).duedate || (l as any).date || l.dateLeadEntered || (l as any).createdAt));

        if (unassignedMovedToAm.length > 0 || unassignedQuotes.length > 0 || unassignedLmOpp.length > 0 || unassignedLmPending.length > 0 || unassignedTrialingLm.length > 0 || unassignedSigned.length > 0 || unassignedAppt.length > 0) {
            teamPerformanceData.push({
                name: 'Unassigned / System',
                'Total Engagement': 0,
                'Total Assigned Leads': 0,
                'Un-actioned Pipeline': 0,
                'Active Pipeline': 0,
                'Lost Pipeline': 0,
                'Outside Pipeline': 0,
                'Leads Processed': 0,
                'Still In Pipeline': 0,
                'Avg Attempts': 0,
                'Connect Rate': 0,
                'Appointments': unassignedAppt.length,
                'Quotes Sent': unassignedQuotes.length,
                'LM Opportunity': unassignedLmOpp.length,
                'LM Opportunity Rate': 0,
                'LM Pending': unassignedLmPending.length,
                'LM Pending Rate': 0,
                'Trialing LocalMile': unassignedTrialingLm.length,
                'Trialing LocalMile Rate': 0,
                'ShipMate Trials': 0,
                'Signed Customers': unassignedSigned.length,
                'Moved to AM': unassignedMovedToAm.length,
                'Moved to AM (Appt)': unassignedMovedToAmAppt.length,
                'Moved to AM (LocalMile)': unassignedMovedToAmLm.length,
                'Moved to AM (Manual)': unassignedMovedToAmManual.length,
                perfCallsList: [],
                perfAppointmentsList: unassignedAppt,
                perfActiveLeadsList: [],
                perfUnactionedLeadsList: [],
                perfLostLeadsList: [],
                perfWonLeadsList: unassignedSigned,
                perfLeadsList: [],
                perfQuotesLeadsList: unassignedQuotes,
                perfLmOppLeadsList: unassignedLmOpp,
                perfLmPendingLeadsList: unassignedLmPending,
                perfTrialingLmLeadsList: unassignedTrialingLm,
                perfShipmateTrialLeadsList: [],
                perfMovedToAmLeadsList: unassignedMovedToAm,
                perfMovedToAmApptLeadsList: unassignedMovedToAmAppt,
                perfMovedToAmLmLeadsList: unassignedMovedToAmLm,
                perfMovedToAmManualLeadsList: unassignedMovedToAmManual
            });
        }

        const totalTeamCalls = teamPerformanceData.reduce((acc, d) => acc + d['Total Engagement'], 0);
        const totalAssignedLeads = teamPerformanceData.reduce((acc, d) => acc + d['Total Assigned Leads'], 0);
        const totalUnactionedPipeline = teamPerformanceData.reduce((acc, d) => acc + d['Un-actioned Pipeline'], 0);
        const totalActivePipeline = teamPerformanceData.reduce((acc, d) => acc + d['Active Pipeline'], 0);
        const totalLostPipeline = teamPerformanceData.reduce((acc, d) => acc + d['Lost Pipeline'], 0);
        const totalWon = teamPerformanceData.reduce((acc, d) => acc + d['Signed Customers'], 0);

        const totalLeadsProcessed = totalActivePipeline;
        const totalAvgAttempts = totalActivePipeline > 0 ? totalTeamCalls / totalActivePipeline : 0;
        const totalConnectedCalls = allDialers.reduce((acc, dialer) => {
            const dialerCallsList = perfFilteredCalls.filter(c => isDialerNameMatch(c.author, dialer) || (isDialerNameMatch(c.dialerAssigned, dialer) && (!c.author || c.author === 'System' || c.author === 'Unknown')));
            return acc + dialerCallsList.filter(c => connectedOutcomes.includes((c as any).outcome)).length;
        }, 0);
        const totalConnectRate = totalTeamCalls > 0 ? (totalConnectedCalls / totalTeamCalls) * 100 : 0;
        const totalAppts = teamPerformanceData.reduce((acc, d) => acc + d.Appointments, 0);
        const totalQuotes = teamPerformanceData.reduce((acc, d) => acc + d['Quotes Sent'], 0);
        const totalLMOpp = teamPerformanceData.reduce((acc, d) => acc + d['LM Opportunity'], 0);
        const totalLMOppRate = totalTeamCalls > 0 ? (totalLMOpp / totalTeamCalls) * 100 : 0;
        const totalLMPending = teamPerformanceData.reduce((acc, d) => acc + d['LM Pending'], 0);
        const totalLMPendingRate = totalTeamCalls > 0 ? (totalLMPending / totalTeamCalls) * 100 : 0;
        const totalTrialingLM = teamPerformanceData.reduce((acc, d) => acc + d['Trialing LocalMile'], 0);
        const totalTrialingLMRate = totalTeamCalls > 0 ? (totalTrialingLM / totalTeamCalls) * 100 : 0;
        const totalShipmateTrials = teamPerformanceData.reduce((acc, d) => acc + d['ShipMate Trials'], 0);
        const totalMovedToAm = teamPerformanceData.reduce((acc, d) => acc + d['Moved to AM'], 0);
        const totalMovedToAmAppt = teamPerformanceData.reduce((acc, d) => acc + (d['Moved to AM (Appt)'] || 0), 0);
        const totalMovedToAmLm = teamPerformanceData.reduce((acc, d) => acc + (d['Moved to AM (LocalMile)'] || 0), 0);
        const totalMovedToAmManual = teamPerformanceData.reduce((acc, d) => acc + (d['Moved to AM (Manual)'] || 0), 0);

        const teamPerformanceTotals = {
            name: 'Total',
            'Total Engagement': totalTeamCalls,
            'Total Assigned Leads': totalAssignedLeads,
            'Un-actioned Pipeline': totalUnactionedPipeline,
            'Active Pipeline': totalActivePipeline,
            'Lost Pipeline': totalLostPipeline,
            'Outside Pipeline': totalLostPipeline,
            'Leads Processed': totalActivePipeline,
            'Still In Pipeline': totalUnactionedPipeline,
            'Avg Attempts': totalAvgAttempts,
            'Connect Rate': totalConnectRate,
            Appointments: totalAppts,
            'Quotes Sent': totalQuotes,
            'LM Opportunity': totalLMOpp,
            'LM Opportunity Rate': totalLMOppRate,
            'LM Pending': totalLMPending,
            'LM Pending Rate': totalLMPendingRate,
            'Trialing LocalMile': totalTrialingLM,
            'Trialing LocalMile Rate': totalTrialingLMRate,
            'ShipMate Trials': totalShipmateTrials,
            'Signed Customers': totalWon,
            'Moved to AM': totalMovedToAm,
            'Moved to AM (Appt)': totalMovedToAmAppt,
            'Moved to AM (LocalMile)': totalMovedToAmLm,
            'Moved to AM (Manual)': totalMovedToAmManual
        };

        const callOutcomesData = filteredCalls.reduce((acc, call) => {
            let outcome = 'Other';
            const outcomeMatch = call.notes.match(/Outcome: ([^.]+)\./);
            if (outcomeMatch) {
                outcome = outcomeMatch[1];
            } else if (call.notes.includes('Initiated call to')) {
                outcome = 'Initiated (No Outcome Sync)';
            }

            const existing = acc.find(item => item.name === outcome);
            if (existing) existing.value++;
            else acc.push({ name: outcome, value: 1 });
            return acc;
        }, [] as { name: string; value: number }[]).sort((a, b) => b.value - a.value);

        const appointmentOutcomeData = filteredAppointments.reduce((acc, appt) => {
            const status = appt.appointmentStatus || 'Pending';
            const existing = acc.find(item => item.name === status);
            if (existing) existing.value++;
            else acc.push({ name: status, value: 1 });
            return acc;
        }, [] as { name: string; value: number }[]).sort((a, b) => b.value - a.value);

        const amPerformanceData = Array.from(new Set(filteredAppointments.map(a => a.assignedTo).filter(Boolean))).map(am => {
            const amAppts = filteredAppointments.filter(a => a.assignedTo === am);
            return {
                name: am,
                Total: amAppts.length,
                Completed: amAppts.filter(a => a.appointmentStatus === 'Completed').length,
                Cancelled: amAppts.filter(a => a.appointmentStatus === 'Cancelled').length,
                'No Show': amAppts.filter(a => a.appointmentStatus === 'No Show').length,
                Rescheduled: amAppts.filter(a => a.appointmentStatus === 'Rescheduled').length,
                Pending: amAppts.filter(a => !a.appointmentStatus || a.appointmentStatus === 'Pending').length
            };
        }).sort((a, b) => b.Total - a.Total);

        // Working Days in Range calculation
        let workingDaysInRange = 21.67;
        if (appliedFilters.activityDate?.from) {
            const start = startOfDay(appliedFilters.activityDate.from);
            const end = appliedFilters.activityDate.to ? endOfDay(appliedFilters.activityDate.to) : endOfDay(appliedFilters.activityDate.from);
            let count = 0;
            let cur = new Date(start);
            while (cur <= end) {
                const day = cur.getDay();
                if (day !== 0 && day !== 6) count++;
                cur.setDate(cur.getDate() + 1);
            }
            workingDaysInRange = Math.max(1, count);
        }

        const allLeadsMap = new Map(allLeads.map(l => [l.id, l]));

        // Lead Burn Rate & Capacity Leaderboard Data Timeframe Filtering
        const burnNow = appliedFilters.activityDate?.to || appliedFilters.activityDate?.from || new Date();
        let burnFromDate: Date;
        let burnToDate: Date;
        let burnWorkingDays: number;
        if (burnRateTimeframe === 'daily') {
            burnFromDate = startOfDay(burnNow);
            burnToDate = endOfDay(burnNow);
            burnWorkingDays = 1;
        } else if (burnRateTimeframe === 'weekly') {
            burnFromDate = startOfWeek(burnNow, { weekStartsOn: 1 });
            burnToDate = endOfWeek(burnNow, { weekStartsOn: 1 });
            burnWorkingDays = 5;
        } else { // monthly
            burnFromDate = startOfMonth(burnNow);
            burnToDate = endOfMonth(burnNow);
            burnWorkingDays = 21.67;
        }

        const burnFilteredCalls = allCalls.filter(call => {
            const lead = leadsMap.get(call.leadId);
            if (!lead) return false;
            if (userProfile?.activeRole === 'Franchisee' && userProfile.franchisee) {
                if (lead.franchisee !== userProfile.franchisee) return false;
            }
            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                const isUserMatch = isAssignedToCurrentDialer(lead.dialerAssigned) || isAssignedToCurrentDialer(call.dialerAssigned) || isAssignedToCurrentDialer((call as any).author);
                if (!isUserMatch) return false;
            } else if (isUserOnlyRole) {
                const isUserMatch = currentUserIdentifiers.some(id =>
                    call.dialerAssigned === id ||
                    call.author === id ||
                    lead.dialerAssigned === id ||
                    lead.salesRepAssigned === id
                );
                if (!isUserMatch) return false;
            }
            const dialerMatch = appliedFilters.dialerAssigned.length === 0 || (call.dialerAssigned && appliedFilters.dialerAssigned.includes(call.dialerAssigned));
            const franchiseeMatch = franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);
            const campaignMatch = appliedFilters.campaign === 'all' || (lead.campaign || (lead as any).customerCampaign) === appliedFilters.campaign;

            const cDate = parseDateString(call.date);
            return dialerMatch && franchiseeMatch && campaignMatch && (cDate ? (cDate >= burnFromDate && cDate <= burnToDate) : false);
        });

        const burnRateLeaderboard = allDialers.map(dialer => {
            const dialerCallsList = burnFilteredCalls.filter(c => isDialerNameMatch(c.author, dialer) || (isDialerNameMatch(c.dialerAssigned, dialer) && (!c.author || c.author === 'System' || c.author === 'Unknown')));
            const dialerCallsListLeadIds = new Set(dialerCallsList.map(c => c.leadId));
            const dialerLeads = baseFilteredLeads.filter(l => isDialerNameMatch(l.dialerAssigned, dialer));

            // Strictly count leads that have had at least one call / call initiated by this dialer in the timeframe
            const processedLeadsList = dialerLeads.filter(l => dialerCallsListLeadIds.has(l.id));
            const processedInPeriod = processedLeadsList.length;

            // Un-actioned pool: assigned leads created/assigned on or before timeframe end that have NOT been called yet by the dialer in timeframe (excluding Signed & Lost)
            const unactionedLeadsList = dialerLeads.filter(l => {
                if (isSignedLead(l) || isLostLead(l)) return false;
                if (dialerCallsListLeadIds.has(l.id)) return false;
                const leadDate = parseDateString(l.assignedToDialerAt || l.dateLeadEntered || (l as any).createdAt);
                return leadDate ? leadDate <= burnToDate : true;
            });
            const unactionedPool = unactionedLeadsList.length;

            const dailyBurnRate = burnWorkingDays > 0 ? (processedInPeriod / burnWorkingDays) : 0;
            const weeklyBurnRate = dailyBurnRate * 5;
            const monthlyBurnRate = dailyBurnRate * 21.67;

            const burnRate = burnRateTimeframe === 'weekly' ? weeklyBurnRate : burnRateTimeframe === 'monthly' ? monthlyBurnRate : dailyBurnRate;
            const runwayDays = dailyBurnRate > 0 ? Math.round((unactionedPool / dailyBurnRate) * 10) / 10 : (unactionedPool > 0 ? 999 : 0);

            let runwayStatus: 'critical' | 'warning' | 'healthy' = 'healthy';
            if (runwayDays < 2) runwayStatus = 'critical';
            else if (runwayDays <= 5) runwayStatus = 'warning';

            const targetBufferDays = 10;
            const recommendedTopUp = Math.max(0, Math.ceil((targetBufferDays * dailyBurnRate) - unactionedPool));

            return {
                name: dialer,
                totalAssigned: dialerLeads.length,
                processedInPeriod,
                processedLeadsList,
                unactionedPool,
                unactionedLeadsList,
                dailyBurnRate,
                weeklyBurnRate,
                monthlyBurnRate,
                burnRate,
                runwayDays,
                runwayStatus,
                recommendedTopUp
            };
        }).filter(d => {
            if (appliedFilters.dialerAssigned.length > 0) {
                return appliedFilters.dialerAssigned.some(selected => isDialerNameMatch(d.name, selected));
            }
            return d.totalAssigned > 0 || d.processedInPeriod > 0;
        }).sort((a, b) => a.runwayDays - b.runwayDays);

        const avgTeamBurnRate = burnRateLeaderboard.length > 0 ? (burnRateLeaderboard.reduce((acc, d) => acc + d.burnRate, 0) / burnRateLeaderboard.length) : 0;
        const criticalRepsCount = burnRateLeaderboard.filter(d => d.runwayStatus === 'critical').length;
        const avgTeamRunwayDays = burnRateLeaderboard.length > 0 ? (burnRateLeaderboard.reduce((acc, d) => acc + (d.runwayDays > 180 ? 180 : d.runwayDays), 0) / burnRateLeaderboard.length) : 0;
        const totalRecommendedTopUp = burnRateLeaderboard.reduce((acc, d) => acc + d.recommendedTopUp, 0);

        // Outbound Lead Lifecycle Progression Analytics (Based on Dialer Assignment Date)
        const outboundAllQuotedLeads = baseFilteredLeads.filter(l => {
            const st = l.customerStatus || l.status || '';
            if (['Quote Sent', 'Quote Accepted', 'Quote Out', 'Quotes Sent', 'Proposal Sent'].includes(st)) return true;
            if (l.scfLinks && l.scfLinks.length > 0) return true;
            if (l.sofDetails && (l.sofDetails.signedAt || (l.sofDetails as any).sentAt)) return true;
            const leadActs = allActivities.filter(a => a.leadId === l.id);
            return leadActs.some(a => {
                const notes = (a.notes || '').toLowerCase();
                return notes.includes('status changed to quote sent') ||
                    notes.includes('status changed to quote out') ||
                    notes.includes('status changed to proposal sent') ||
                    notes.includes('quote sent successfully') ||
                    notes.includes('sent quote');
            });
        });

        // Appointments & Downstream Conversions Leaderboard Data
        // Filter to ONLY appointments on or after the default/applied Dialer Assignment Date filter (default July 10, 2026)
        const minAssignmentDate = appliedFilters.dialerAssignmentDate?.from
            ? startOfDay(appliedFilters.dialerAssignmentDate.from)
            : startOfDay(new Date(2026, 7, 1));
        const maxAssignmentDate = appliedFilters.dialerAssignmentDate?.to
            ? endOfDay(appliedFilters.dialerAssignmentDate.to)
            : undefined;

        const incentiveAppointments = filteredAppointments.filter(a => {
            const dialerMatch = appliedFilters.dialerAssigned.length === 0 ||
                appliedFilters.dialerAssigned.some(d => isDialerNameMatch(a.dialerAssigned, d) || isDialerNameMatch(a.assignedTo, d) || isDialerNameMatch((a as any).author, d));
            if (!dialerMatch) return false;

            const dateStr = a.date || a.duedate || a.appointmentDate || a.createdAt;
            if (!dateStr) return false;
            const d = parseDateString(dateStr);
            if (!d) return false;
            if (d < minAssignmentDate) return false;
            if (maxAssignmentDate && d > maxAssignmentDate) return false;
            return true;
        });

        const incentiveLeadIds = new Set(incentiveAppointments.map(a => a.leadId));

        const appointmentIncentiveLeaderboard = allDialers.map(dialer => {
            const dialerAppts = incentiveAppointments.filter(a => isDialerNameMatch(a.dialerAssigned, dialer) || isDialerNameMatch(a.assignedTo, dialer) || isDialerNameMatch((a as any).author, dialer));
            const booked = dialerAppts.length;
            const completedAppts = dialerAppts.filter(a => a.appointmentStatus === 'Completed');
            const noShowAppts = dialerAppts.filter(a => a.appointmentStatus === 'No Show');
            const rescheduledAppts = dialerAppts.filter(a => a.appointmentStatus === 'Rescheduled');
            const cancelledAppts = dialerAppts.filter(a => a.appointmentStatus === 'Cancelled');
            const pendingAppts = dialerAppts.filter(a => !a.appointmentStatus || a.appointmentStatus === 'Pending');

            const isMatch = (l: any) => getDialerForLead(l) === dialer || (!getDialerForLead(l) && isDialerNameMatch(l.dialerAssigned, dialer));

            const dialerLmPendingLeads = topLevelLmPendingLeads.filter(isMatch);
            const dialerMovedToAmLeads = topLevelMovedToAmLeads.filter(isMatch);
            const dialerLmOppPendingLostLeads = topLevelLmOppPendingLostLeads.filter(isMatch);

            const dialerIncentivisedMap = new Map<string, Lead>();
            dialerAppts.forEach(a => {
                const l = baseFilteredLeads.find(lead => lead.id === a.leadId);
                if (l) dialerIncentivisedMap.set(l.id, l);
            });
            dialerLmPendingLeads.forEach(l => dialerIncentivisedMap.set(l.id, l));
            dialerMovedToAmLeads.forEach(l => dialerIncentivisedMap.set(l.id, l));
            dialerLmOppPendingLostLeads.forEach(l => dialerIncentivisedMap.set(l.id, l));

            const dialerIncentivisedLeads = Array.from(dialerIncentivisedMap.values());

            const signedLeads = dialerIncentivisedLeads.filter(isSignedLead);
            const lostLeads = dialerIncentivisedLeads.filter(l => !isSignedLead(l) && isLostLead(l));
            const quoteLeads = dialerIncentivisedLeads.filter(l => !isSignedLead(l) && !isLostLead(l) && outboundAllQuotedLeads.some(q => q.id === l.id));
            const trialLeads = dialerIncentivisedLeads.filter(l => !isSignedLead(l) && !isLostLead(l) && !outboundAllQuotedLeads.some(q => q.id === l.id) && anyTrialLeads.some(t => t.id === l.id));
            const inProgressLeads = dialerIncentivisedLeads.filter(l => !isSignedLead(l) && !isLostLead(l) && !outboundAllQuotedLeads.some(q => q.id === l.id) && !anyTrialLeads.some(t => t.id === l.id));

            const signed = signedLeads.length;
            const trial = trialLeads.length;
            const quote = quoteLeads.length;
            const lost = lostLeads.length;
            const inProgress = inProgressLeads.length;

            const totalConverted = signed + trial + quote;
            const conversionRate = dialerIncentivisedLeads.length > 0 ? (totalConverted / dialerIncentivisedLeads.length) * 100 : (booked > 0 ? (totalConverted / booked) * 100 : 0);

            return {
                name: dialer,
                booked,
                appts: dialerAppts,
                completedAppts,
                noShowAppts,
                rescheduledAppts,
                cancelledAppts,
                pendingAppts,
                lmPendingCount: dialerLmPendingLeads.length,
                lmPendingLeads: dialerLmPendingLeads,
                movedToAmCount: dialerMovedToAmLeads.length,
                movedToAmLeads: dialerMovedToAmLeads,
                totalIncentivisedCount: dialerIncentivisedLeads.length,
                incentivisedLeads: dialerIncentivisedLeads,
                signedLeads,
                trialLeads,
                quoteLeads,
                lostLeads,
                inProgressLeads,
                signed,
                trial,
                quote,
                lost,
                inProgress,
                totalConverted,
                conversionRate
            };
        }).filter(d => {
            if (appliedFilters.dialerAssigned.length > 0) {
                return appliedFilters.dialerAssigned.some(selected => isDialerNameMatch(d.name, selected));
            }
            return d.booked > 0 || d.lmPendingCount > 0 || d.movedToAmCount > 0 || d.totalConverted > 0 || d.signed > 0 || d.trial > 0 || d.quote > 0 || d.lost > 0;
        }).sort((a, b) => b.totalConverted - a.totalConverted || b.totalIncentivisedCount - a.totalIncentivisedCount);

        const totalCompletedAppts = incentiveAppointments.filter(a => a.appointmentStatus === 'Completed');
        const totalNoShowAppts = incentiveAppointments.filter(a => a.appointmentStatus === 'No Show');
        const totalRescheduledAppts = incentiveAppointments.filter(a => a.appointmentStatus === 'Rescheduled');
        const totalCancelledAppts = incentiveAppointments.filter(a => a.appointmentStatus === 'Cancelled');
        const totalPendingAppts = incentiveAppointments.filter(a => !a.appointmentStatus || a.appointmentStatus === 'Pending');

        const totalLmPendingIncentiveCount = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.lmPendingCount, 0);
        const totalMovedToAmIncentiveCount = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.movedToAmCount, 0);
        const totalIncentivisedCount = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.totalIncentivisedCount, 0);
        const totalApptsSigned = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.signed, 0);
        const totalApptsTrial = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.trial, 0);
        const totalApptsQuote = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.quote, 0);
        const totalApptsLost = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.lost, 0);
        const totalApptsInProgress = appointmentIncentiveLeaderboard.reduce((acc, d) => acc + d.inProgress, 0);
        const totalConvertedAppts = totalApptsSigned + totalApptsTrial + totalApptsQuote;
        const overallApptConversionRate = totalIncentivisedCount > 0 ? (totalConvertedAppts / totalIncentivisedCount) * 100 : (incentiveAppointments.length > 0 ? (totalConvertedAppts / incentiveAppointments.length) * 100 : 0);



        const getJourneyBreakdown = (leads: Lead[]) => {
            const total = leads.length;
            const signed = leads.filter(l => l.status === 'Won' || l.customerStatus === 'Won' || l.customerStatus === 'Signed').length;
            const lost = leads.filter(isLostLead).length;
            const activeTrialStatuses = ['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'LocalMile Opportunity', 'LocalMile Pending'];
            const trialing = leads.filter(l => {
                if (isLostLead(l)) return false;
                if (l.customerStatus && !activeTrialStatuses.includes(l.customerStatus) && l.customerStatus !== 'Free Trial') return false;
                const currentStatus = l.customerStatus || l.status || '';
                return activeTrialStatuses.includes(currentStatus);
            }).length;
            const other = Math.max(0, total - signed - lost - trialing);

            return {
                total,
                signed,
                lost,
                trialing,
                other,
                signedRate: total > 0 ? (signed / total) * 100 : 0,
                lostRate: total > 0 ? (lost / total) * 100 : 0,
                leads
            };
        };

        const shipmateJourney = getJourneyBreakdown(shipmateTrialLeads);
        const localmileJourney = getJourneyBreakdown(localmileTrialLeads);
        const combinedJourney = getJourneyBreakdown(anyTrialLeads);

        // Lead Journey Velocity & Drop-offs
        let totalLeadsActioned = 0;
        let sumTimeToFirstAction = 0;
        let sumTimeToConvert = 0;
        let convertedCount = 0;
        let sumTimeToDropoff = 0;
        let dropoffCount = 0;
        const dropoffStages: Record<string, number> = {};
        const dropoffStageLeads: Record<string, Lead[]> = {};

        baseFilteredLeads.forEach(lead => {
            const leadActivities = (activitiesByLeadIdMap.get(lead.id) || []).slice().sort((a, b) => {
                const dateA = parseDateString(a.date) || new Date(0);
                const dateB = parseDateString(b.date) || new Date(0);
                return dateA.getTime() - dateB.getTime();
            });
            const enteredDate = parseDateString(lead.assignedToDialerAt || lead.dateLeadEntered);

            // Time to First Action
            const firstAction = leadActivities[0];
            if (firstAction && enteredDate) {
                const parsedFirstDate = parseDateString(firstAction.date);
                if (parsedFirstDate) {
                    const timeToFirstAction = (parsedFirstDate.getTime() - enteredDate.getTime()) / (1000 * 3600 * 24);
                    if (timeToFirstAction >= 0) {
                        sumTimeToFirstAction += timeToFirstAction;
                        totalLeadsActioned++;
                    }
                }
            }

            // Conversion Velocity
            let conversionDate: Date | null = null;
            const conversionActivity = leadActivities.find(act =>
                act.notes?.includes("Status changed to Won") ||
                act.notes?.includes("Status changed to Signed") ||
                act.notes?.includes("Outcome: Won") ||
                act.notes?.includes("Outcome: Upsell")
            );
            if (conversionActivity) {
                conversionDate = parseDateString(conversionActivity.date);
            } else if (lead.status === 'Won') {
                if (lead.sofDetails?.signedAt) {
                    conversionDate = parseDateString(lead.sofDetails.signedAt);
                } else if (lead.scfLinks && lead.scfLinks.length > 0) {
                    const accepted = lead.scfLinks.filter(l => l.status === 'Accepted' && l.acceptedAt);
                    if (accepted.length > 0) {
                        accepted.sort((a, b) => {
                            const dateA = parseDateString(a.acceptedAt) || new Date(0);
                            const dateB = parseDateString(b.acceptedAt) || new Date(0);
                            return dateA.getTime() - dateB.getTime();
                        });
                        conversionDate = parseDateString(accepted[0].acceptedAt!);
                    }
                }
            }
            if (conversionDate && enteredDate) {
                const timeToConvert = (conversionDate.getTime() - enteredDate.getTime()) / (1000 * 3600 * 24);
                if (timeToConvert >= 0) {
                    sumTimeToConvert += timeToConvert;
                    convertedCount++;
                }
            }

            // Drop-off Velocity & Stage
            let lostDate: Date | null = null;
            let priorStatus: string = 'New';

            const lostActivityIndex = leadActivities.findIndex(act =>
                act.notes?.includes("Status changed to Lost") ||
                act.notes?.includes("Status changed to Unqualified") ||
                act.notes?.includes("Status changed to Lost Customer") ||
                act.notes?.includes("Outcome: Lost") ||
                act.notes?.includes("Outcome: Wrong Number") ||
                act.notes?.includes("Outcome: Not Interested") ||
                act.notes?.includes("Outcome: Not a Fit")
            );

            if (lostActivityIndex !== -1) {
                const lostActivity = leadActivities[lostActivityIndex];
                lostDate = parseDateString(lostActivity.date);

                for (let i = lostActivityIndex - 1; i >= 0; i--) {
                    const match = leadActivities[i].notes?.match(/Status changed to ([^ (]+)/);
                    if (match && match[1] && match[1] !== 'Lost' && match[1] !== 'Unqualified' && match[1] !== 'Lost Customer') {
                        priorStatus = match[1];
                        break;
                    }
                }
            } else if (['Lost', 'Lost Customer', 'Unqualified'].includes(lead.status)) {
                const lastAct = leadActivities[leadActivities.length - 1];
                lostDate = lastAct ? parseDateString(lastAct.date) : (enteredDate || null);
            }

            if (lostDate && enteredDate && ['Lost', 'Lost Customer', 'Unqualified'].includes(lead.status)) {
                const timeToDropoff = (lostDate.getTime() - enteredDate.getTime()) / (1000 * 3600 * 24);
                if (timeToDropoff >= 0) {
                    sumTimeToDropoff += timeToDropoff;
                    dropoffCount++;
                }

                const stageLabel = priorStatus === 'Won' ? 'In Progress' : priorStatus;
                dropoffStages[stageLabel] = (dropoffStages[stageLabel] || 0) + 1;
                if (!dropoffStageLeads[stageLabel]) {
                    dropoffStageLeads[stageLabel] = [];
                }
                dropoffStageLeads[stageLabel].push(lead);
            }
        });

        const unassignedLeadsCount = baseFilteredLeads.filter(l => !l.dialerAssigned || l.dialerAssigned === 'Unassigned').length;

        // Bucket Progression statistics (From Outbound Bucket to current sitting bucket)
        const BUCKET_NAME_MAP: Record<string, { label: string; description: string }> = {
            outbound: { label: 'Outbound', description: 'Currently in Outbound calling pipeline' },
            field_sales: { label: 'Field Sales', description: 'Transferred to Field Sales team' },
            customer_success: { label: 'Customer Success', description: 'Moved to Customer Success' },
            account_manager: { label: 'Account Manager', description: 'Handed over to Account Management' },
            inbound: { label: 'Inbound', description: 'Moved to Inbound processing' },
            lpo_plus: { label: 'LPO.Plus', description: 'Pushed to LPO.Plus pipeline' },
            nurture: { label: 'Nurture', description: 'Moved to long-term Nurture' },
            marketing: { label: 'Marketing', description: 'Re-routed to Marketing' },
        };

        // Only include leads that were ever in the outbound bucket (current bucket is outbound, wasOutbound flag is true, or bucketHistory includes outbound)
        const outboundProgressionLeads = baseFilteredLeads.filter(lead => {
            const currentBucket = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
            const isCurrentlyOutbound = currentBucket === 'outbound';
            const wasOutboundFlag = lead.wasOutbound === true;
            const wasInBucketHistory = Array.isArray(lead.bucketHistory) && lead.bucketHistory.some((bh: any) =>
                (bh.oldBucket || '').toLowerCase() === 'outbound' || (bh.newBucket || '').toLowerCase() === 'outbound'
            );
            return isCurrentlyOutbound || wasOutboundFlag || wasInBucketHistory;
        });

        const bucketProgressionCounts: Record<string, Lead[]> = {};

        outboundProgressionLeads.forEach(lead => {
            const currentBucket = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
            if (!bucketProgressionCounts[currentBucket]) {
                bucketProgressionCounts[currentBucket] = [];
            }
            bucketProgressionCounts[currentBucket].push(lead);
        });

        const totalOutboundCohort = outboundProgressionLeads.length;

        const bucketProgressionData = Object.entries(bucketProgressionCounts).map(([bucketKey, leads]) => {
            const info = BUCKET_NAME_MAP[bucketKey] || {
                label: bucketKey.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase()),
                description: `Sitting in ${bucketKey} bucket`
            };
            const count = leads.length;
            const percentage = totalOutboundCohort > 0 ? (count / totalOutboundCohort) * 100 : 0;

            const statusDist = leads.reduce((acc, l) => {
                const s = l.status || 'Unknown';
                acc[s] = (acc[s] || 0) + 1;
                return acc;
            }, {} as Record<string, number>);

            return {
                key: bucketKey,
                label: info.label,
                description: info.description,
                count,
                percentage,
                statusDist,
                leads
            };
        }).sort((a, b) => b.count - a.count);

        const journeyStats = {
            avgTimeToFirstAction: totalLeadsActioned > 0 ? sumTimeToFirstAction / totalLeadsActioned : 0,
            avgTimeToConvert: convertedCount > 0 ? sumTimeToConvert / convertedCount : 0,
            avgTimeToDropoff: dropoffCount > 0 ? sumTimeToDropoff / dropoffCount : 0,
            totalLeadsActioned,
            convertedCount,
            dropoffCount,
            dropoffStagesData: Object.entries(dropoffStages).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
            dropoffStageLeads
        };

        const engagementLeadsList = Array.from(uniqueLeadIdsCalled).map(leadId => {
            const lead = leadsMap.get(leadId);
            const leadCalls = filteredCalls.filter(c => c.leadId === leadId);
            const uniqueCallIds = new Set(leadCalls.map(c => c.callId || c.id));
            return {
                leadId,
                companyName: lead?.companyName || 'Unknown Company',
                prospectPlusId: lead?.prospectPlusId || lead?.id || leadId,
                dialerAssigned: lead?.dialerAssigned || 'Unassigned',
                franchisee: lead?.franchisee || 'N/A',
                status: lead?.status || 'New',
                bucket: lead?.bucket || (lead?.fieldSales ? 'field_sales' : 'outbound'),
                fieldSales: lead?.fieldSales,
                uniqueCallCount: uniqueCallIds.size,
                totalInteractions: leadCalls.length
            };
        });

        const customerStatusDist = baseFilteredLeads.reduce((acc, l) => {
            const status = l.status || 'Unknown';
            acc[status] = (acc[status] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const customerStatusData = Object.entries(customerStatusDist)
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);

        const leadTypeDist = baseFilteredLeads.reduce((acc, l) => {
            const type = (l as any).leadType || 'Unknown';
            acc[type] = (acc[type] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const leadTypeData = Object.entries(leadTypeDist)
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);

        const statusTimes: Record<string, { totalDays: number; count: number }> = {};

        baseFilteredLeads.forEach(lead => {
            const enteredDate = parseDateString(lead.assignedToDialerAt || lead.dateLeadEntered || (lead as any).createdAt) || new Date();
            const currentStatus = lead.status || 'New';

            const leadActivities = activitiesByLeadIdMap.get(lead.id) || [];
            const statusActivities = leadActivities
                .map(act => {
                    if (!act.notes) return null;
                    const match = act.notes.match(/Status changed to ([^(]+)/);
                    const actDate = parseDateString(act.date);
                    if (!match || !match[1] || !actDate) return null;
                    const cleanStatus = match[1].replace(/\s+via\s+.*$/i, '').trim();
                    return { status: cleanStatus, date: actDate };
                })
                .filter((a): a is { status: string; date: Date } => a !== null)
                .sort((a, b) => a.date.getTime() - b.date.getTime());

            const timeline: { status: string; date: Date }[] = [];

            if (statusActivities.length === 0) {
                timeline.push({ status: currentStatus, date: enteredDate });
            } else {
                timeline.push({ status: 'New', date: enteredDate });

                statusActivities.forEach(act => {
                    if (timeline[timeline.length - 1].status !== act.status) {
                        timeline.push(act);
                    }
                });

                if (timeline[timeline.length - 1].status !== currentStatus) {
                    const lastDate = timeline[timeline.length - 1].date;
                    timeline.push({ status: currentStatus, date: lastDate });
                }
            }

            timeline.sort((a, b) => a.date.getTime() - b.date.getTime());

            for (let i = 0; i < timeline.length; i++) {
                const start = timeline[i];
                const end = timeline[i + 1] ? timeline[i + 1] : { date: new Date() };

                const diffMs = end.date.getTime() - start.date.getTime();
                const diffDays = Math.max(0, diffMs / (1000 * 3600 * 24));

                if (!statusTimes[start.status]) {
                    statusTimes[start.status] = { totalDays: 0, count: 0 };
                }
                statusTimes[start.status].totalDays += diffDays;
                statusTimes[start.status].count += 1;
            }
        });

        const avgDurationByStatusData = Object.entries(statusTimes)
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

        // Daily Actioned Leads by Dialers (users with role user)
        const activeDialersList = allDialers.filter(dialer => {
            if (userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user') {
                return isAssignedToCurrentDialer(dialer);
            }
            if (isUserOnlyRole) {
                return currentUserIdentifiers.includes(dialer);
            }
            if (appliedFilters.dialerAssigned.length > 0) {
                return appliedFilters.dialerAssigned.includes(dialer);
            }
            return true;
        });

        let startDate: Date;
        let endDate: Date = new Date();
        endDate.setHours(23, 59, 59, 999);

        if (appliedFilters.activityDate?.from) {
            startDate = startOfDay(appliedFilters.activityDate.from);
            if (appliedFilters.activityDate.to) {
                endDate = endOfDay(appliedFilters.activityDate.to);
            } else {
                endDate = endOfDay(appliedFilters.activityDate.from);
            }
        } else if (appliedFilters.dialerAssignmentDate?.from) {
            startDate = startOfDay(appliedFilters.dialerAssignmentDate.from);
            if (appliedFilters.dialerAssignmentDate.to) {
                endDate = endOfDay(appliedFilters.dialerAssignmentDate.to);
            } else {
                endDate = endOfDay(appliedFilters.dialerAssignmentDate.from);
            }
        } else if (appliedFilters.leadCreatedDate?.from) {
            startDate = startOfDay(appliedFilters.leadCreatedDate.from);
            if (appliedFilters.leadCreatedDate.to) {
                endDate = endOfDay(appliedFilters.leadCreatedDate.to);
            } else {
                endDate = endOfDay(appliedFilters.leadCreatedDate.from);
            }
        } else {
            startDate = new Date(2026, 6, 1);
        }

        const dailyDates: Date[] = [];
        let currDate = new Date(startDate);
        currDate.setHours(0, 0, 0, 0);

        while (currDate <= endDate) {
            if (!isWeekend(currDate)) {
                dailyDates.push(new Date(currDate));
            }
            currDate.setDate(currDate.getDate() + 1);
        }

        const dailyMap = new Map<string, {
            totalLeadsSet: Set<string>;
            totalActionsCount: number;
            dialerLeadsMap: Map<string, Set<string>>;
            dialerActionsMap: Map<string, number>;
        }>();

        dailyDates.forEach(d => {
            const key = format(d, 'yyyy-MM-dd');
            dailyMap.set(key, {
                totalLeadsSet: new Set<string>(),
                totalActionsCount: 0,
                dialerLeadsMap: new Map(),
                dialerActionsMap: new Map(),
            });
        });

        allActivities.forEach(act => {
            if (act.type !== 'Call') return;
            if (!act.date) return;
            const actDate = parseDateString(act.date);
            if (!actDate) return;
            const dateKey = format(actDate, 'yyyy-MM-dd');
            const dayData = dailyMap.get(dateKey);
            if (!dayData) return;

            let author = act.author || '';
            if (author.trim().toLowerCase() === 'leeroy russell') {
                author = 'Lee Russell';
            }

            const matchedDialer = activeDialersList.find(d => isDialerNameMatch(author, d));
            if (!matchedDialer) return;

            dayData.totalLeadsSet.add(act.leadId);
            dayData.totalActionsCount += 1;

            if (!dayData.dialerLeadsMap.has(matchedDialer)) {
                dayData.dialerLeadsMap.set(matchedDialer, new Set());
            }
            dayData.dialerLeadsMap.get(matchedDialer)!.add(act.leadId);

            const prevActions = dayData.dialerActionsMap.get(matchedDialer) || 0;
            dayData.dialerActionsMap.set(matchedDialer, prevActions + 1);
        });

        const dailyActionedChartData = dailyDates.map(d => {
            const key = format(d, 'yyyy-MM-dd');
            const displayDate = format(d, 'MMM dd');
            const fullFormattedDate = format(d, 'EEEE, MMM d, yyyy');
            const dayData = dailyMap.get(key)!;

            const row: Record<string, any> = {
                date: displayDate,
                fullDate: key,
                formattedDate: fullFormattedDate,
                'Total Leads Actioned': dayData.totalLeadsSet.size,
                'Total Actions': dayData.totalActionsCount,
            };

            activeDialersList.forEach(dialer => {
                const leadSet = dayData.dialerLeadsMap.get(dialer) || new Set();
                row[dialer] = leadSet.size;
                row[`${dialer}_actions`] = dayData.dialerActionsMap.get(dialer) || 0;
                row[`${dialer}_leadIds`] = Array.from(leadSet);
            });
            row['total_leadIds'] = Array.from(dayData.totalLeadsSet);

            return row;
        });

        const totalActionedLeadsPeriod = new Set(allActivities.filter(a => {
            if (a.type !== 'Call') return false;
            if (!a.date) return false;
            const actDate = parseDateString(a.date);
            if (!actDate || actDate < startDate || actDate > endDate || isWeekend(actDate)) return false;
            const author = (a.author || '').trim().toLowerCase();
            return activeDialersList.some(d => d.toLowerCase() === author);
        }).map(a => a.leadId)).size;

        const totalActiveDays = dailyDates.filter(d => {
            const key = format(d, 'yyyy-MM-dd');
            return (dailyMap.get(key)?.totalLeadsSet.size || 0) > 0;
        }).length;

        const avgDailyLeadsActioned = totalActiveDays > 0 ? (totalActionedLeadsPeriod / totalActiveDays).toFixed(1) : '0.0';

        const dialerPeriodTotalsMap = new Map<string, number>();
        activeDialersList.forEach(d => dialerPeriodTotalsMap.set(d, 0));
        dailyActionedChartData.forEach(row => {
            activeDialersList.forEach(d => {
                const count = row[d] || 0;
                dialerPeriodTotalsMap.set(d, (dialerPeriodTotalsMap.get(d) || 0) + count);
            });
        });

        let topDialerName = 'N/A';
        let maxActionedCount = 0;
        dialerPeriodTotalsMap.forEach((cnt, d) => {
            if (cnt > maxActionedCount) {
                maxActionedCount = cnt;
                topDialerName = d;
            }
        });

        const activeDialersWithActivity = activeDialersList.filter(d => (dialerPeriodTotalsMap.get(d) || 0) > 0);
        const dialersListForChart = appliedFilters.dialerAssigned.length > 0
            ? activeDialersList.filter(d => appliedFilters.dialerAssigned.some(selected => isDialerNameMatch(d, selected)))
            : (activeDialersWithActivity.length > 0 ? activeDialersWithActivity : activeDialersList);

        const dailyActioned = {
            chartData: dailyActionedChartData,
            dialersList: dialersListForChart,
            totalActionedLeadsPeriod,
            avgDailyLeadsActioned,
            topDialerName,
            maxActionedCount,
            activeDialersCount: activeDialersWithActivity.length,
            dialerPeriodTotalsMap,
        };

        // Outbound Lead Lifecycle Progression Analytics (Based on Dialer Assignment Date)

        const outboundQuotedWonLeads = outboundAllQuotedLeads.filter(isSignedLead);
        const outboundQuotedLostLeads = outboundAllQuotedLeads.filter(isLostLead);
        const outboundQuotedPendingLeads = outboundAllQuotedLeads.filter(l => !isSignedLead(l) && !isLostLead(l));
        const outboundDirectLostLeads = baseFilteredLeads.filter(l => isLostLead(l) && !outboundAllQuotedLeads.some(q => q.id === l.id));
        const outboundActivePipelineLeads = baseFilteredLeads.filter(l => !isSignedLead(l) && !isLostLead(l));
        const outboundTotalAssignedCount = baseFilteredLeads.length;

        // Outbound Trial Progression Metrics
        const anyTrialLeadsList = anyTrialLeads;
        const trialWonLeads = anyTrialLeadsList.filter(isSignedLead);
        const trialQuotedLeads = anyTrialLeadsList.filter(l => !isSignedLead(l) && !isLostLead(l) && outboundAllQuotedLeads.some(q => q.id === l.id));
        const trialLostLeads = anyTrialLeadsList.filter(isLostLead);
        const activeTrialStatuses = ['Trialing LocalMile', 'LocalMile Opportunity', 'LocalMile Pending', 'Trialing ShipMate', 'Free Trial'];
        const trialActiveLeads = anyTrialLeadsList.filter(l =>
            !isSignedLead(l) &&
            !isLostLead(l) &&
            !outboundAllQuotedLeads.some(q => q.id === l.id) &&
            activeTrialStatuses.includes(l.customerStatus || l.status || '')
        );

        const outboundProgressionByDialer = allDialers.map(dialer => {
            const dialerLeads = baseFilteredLeads.filter(l => l.dialerAssigned === dialer);
            const total = dialerLeads.length;
            const quoted = dialerLeads.filter(l => outboundAllQuotedLeads.some(q => q.id === l.id));
            const quotedWon = quoted.filter(isSignedLead);
            const quotedLost = quoted.filter(isLostLead);
            const directLost = dialerLeads.filter(l => isLostLead(l) && !quoted.some(q => q.id === l.id));
            const active = dialerLeads.filter(l => !isSignedLead(l) && !isLostLead(l));

            const dialerTrialLeads = dialerLeads.filter(l => anyTrialLeads.some(t => t.id === l.id));
            const dialerTrialWonLeads = dialerTrialLeads.filter(isSignedLead);

            const convRate = quoted.length > 0 ? (quotedWon.length / quoted.length) * 100 : 0;
            const totalConvRate = total > 0 ? (quotedWon.length / total) * 100 : 0;

            return {
                dialer,
                total,
                quoted: quoted.length,
                quotedLeads: quoted,
                quotedWon: quotedWon.length,
                quotedWonLeads: quotedWon,
                quotedLost: quotedLost.length,
                quotedLostLeads: quotedLost,
                directLost: directLost.length,
                directLostLeads: directLost,
                active: active.length,
                activeLeads: active,
                trialCount: dialerTrialLeads.length,
                trialLeads: dialerTrialLeads,
                trialWonCount: dialerTrialWonLeads.length,
                trialWonLeads: dialerTrialWonLeads,
                convRate,
                totalConvRate
            };
        }).filter(d => d.total > 0).sort((a, b) => b.total - a.total);

        const topLevelPerformanceMetrics = {
            appointmentsSetCount: topLevelApptLeads.length,
            appointmentsSetLeads: topLevelApptLeads,
            quotesSentCount: topLevelQuotesLeads.length,
            quotesSentLeads: topLevelQuotesLeads,
            lmOpportunityCount: topLevelLmOppLeads.length,
            lmOpportunityLeads: topLevelLmOppLeads,
            lmPendingCount: topLevelLmPendingLeads.length,
            lmPendingLeads: topLevelLmPendingLeads,
            trialingLmCount: topLevelTrialingLmLeads.length,
            trialingLmLeads: topLevelTrialingLmLeads,
            signedCount: topLevelSignedLeads.length,
            signedLeads: topLevelSignedLeads,
            movedToAmCount: topLevelMovedToAmLeads.length,
            movedToAmLeads: topLevelMovedToAmLeads,
            lmOppPendingLostCount: topLevelLmOppPendingLostLeads.length,
            lmOppPendingLostLeads: topLevelLmOppPendingLostLeads,
        };

        return {
            topLevelPerformanceMetrics,
            dailyActioned,
            outboundAllQuotedLeads,
            outboundQuotedWonLeads,
            outboundQuotedLostLeads,
            outboundQuotedPendingLeads,
            outboundDirectLostLeads,
            outboundActivePipelineLeads,
            outboundTotalAssignedCount,
            outboundProgressionByDialer,
            anyTrialLeadsList,
            trialWonLeads,
            trialQuotedLeads,
            trialActiveLeads,
            trialLostLeads,
            unassignedLeadsCount,
            staleLeadsList,
            staleLeadsCount,
            baseFilteredLeads,
            bucketProgressionData,
            totalOutboundCohort,
            journeyStats,
            shipmateTrialLeads,
            shipmateJourney,
            localmileJourney,
            combinedJourney,
            totalCalls,
            uniqueCustomersEngagedCount: uniqueLeadIdsCalled.size,
            engagementLeadsList,
            wonCount,
            wonLeadsList,
            quoteCount,
            quoteLeadsList,
            trialCount,
            trialLeadsList,
            lostCount,
            totalAppointments,
            leadsWithAppts,
            queueCount: queueLeads.length,
            inProgressCount: inProgressLeads.length,
            processedCount: processedLeads.length,
            queueStatusDist,
            inProgressStatusDist,
            teamPerformanceData,
            teamPerformanceTotals,
            teamPerformanceDateRange: { from: perfFromDate, to: perfToDate },
            perfFilteredCalls,
            callOutcomesData,
            appointmentOutcomeData,
            amPerformanceData,

            burnRateLeaderboard,
            avgTeamBurnRate,
            criticalRepsCount,
            avgTeamRunwayDays,
            totalRecommendedTopUp,
            appointmentIncentiveLeaderboard,
            incentiveAppointments,
            anyTrialLeads,
            totalCompletedAppts,
            totalNoShowAppts,
            totalRescheduledAppts,
            totalCancelledAppts,
            totalPendingAppts,
            totalApptsSigned,
            totalApptsTrial,
            totalApptsQuote,
            totalApptsLost,
            totalApptsInProgress,
            totalLmPendingIncentiveCount,
            totalMovedToAmIncentiveCount,
            totalIncentivisedCount,
            totalConvertedAppts,
            overallApptConversionRate,

            leadTypeData,
            customerStatusData,
            avgDurationByStatusData,

            fieldSourcedCount,
            fieldSourcedWon,
            fieldSourcedAppointedCount,
            fieldSourcedLeads,
            fieldSourcedStatusData,
            fieldRepContribution,

            callRatios: {
                appointment: leadsCalledCount > 0 ? (leadsAppointedCount / leadsCalledCount) * 100 : 0,
                won: leadsCalledCount > 0 ? (leadsWithCalls.filter(l => l.status === 'Won').length / leadsCalledCount) * 100 : 0,
                quote: leadsCalledCount > 0 ? (leadsWithCalls.filter(l => l.status === 'Prospect Opportunity' || l.status === 'Quote Sent').length / leadsCalledCount) * 100 : 0,
                trial: leadsCalledCount > 0 ? (leadsWithCalls.filter(l => l.status === 'Trialing ShipMate').length / leadsCalledCount) * 100 : 0,
                lost: leadsCalledCount > 0 ? (leadsWithCalls.filter(l => l.status === 'Lost').length / leadsCalledCount) * 100 : 0,
            },
            apptRatios: {
                won: leadsAppointedCount > 0 ? (wonCount / leadsAppointedCount) * 100 : 0,
                trial: leadsAppointedCount > 0 ? (trialCount / leadsAppointedCount) * 100 : 0,
                quote: leadsAppointedCount > 0 ? (leadsWithAppts.filter(l => l.status === 'Prospect Opportunity' || l.status === 'Quote Sent').length / leadsAppointedCount) * 100 : 0,
                lost: leadsAppointedCount > 0 ? (lostCount / leadsAppointedCount) * 100 : 0,
            }
        };
    }, [filteredCalls, allLeads, filteredAppointments, allDialers, appliedFilters, userProfile, allVisitNotes, allActivities, burnRateTimeframe, teamPerformanceTimeframe]);

    const handleExportChartData = (data: any[], filename: string) => {
        if (data.length === 0) {
            toast({ title: 'No Data', description: 'The chart is empty.' });
            return;
        }
        const grant = exportAccess.getApprovedGrant(filename);
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest(filename, `${data.length} rows`);
            return;
        }
        const headers = Object.keys(data[0]);
        const csvRows = data.map(item => headers.map(h => escapeCsvCell(item[h])).join(','));
        const csvContent = [headers.join(','), ...csvRows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast({ title: 'Export Successful', description: `${filename} data exported to CSV.` });
    };

    const handleExportList = (data: any[], headers: string[], filename: string, rowMapper: (item: any) => string[]) => {
        if (data.length === 0) {
            toast({ title: 'No Data', description: 'List is empty.' });
            return;
        }
        const grant = exportAccess.getApprovedGrant(filename);
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest(filename, `${data.length} rows`);
            return;
        }
        const csvContent = [headers.join(','), ...data.map(item => rowMapper(item).map(escapeCsvCell).join(','))].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast({ title: 'Export Successful', description: `${filename} list exported to CSV. ` });
    };

    const escapeCsvCell = (cellData: any) => {
        if (cellData === null || cellData === undefined) {
            return '';
        }
        const stringData = String(cellData);
        if (stringData.includes('"') || stringData.includes(',') || stringData.includes('\n')) {
            return `"${stringData.replace(/"/g, '""')}"`;
        }
        return stringData;
    };

    const leadStatusOptions: Option[] = leadStatuses.map(s => ({ value: s, label: s === 'Won' ? 'Signed' : s }));
    const amOptions: Option[] = useMemo(() => {
        const ams = new Set(allAppointments.map(a => a.assignedTo).filter(Boolean));
        return Array.from(ams).map(am => ({ value: am as string, label: am as string }));
    }, [allAppointments]);
    const dialerOptionsUI: Option[] = useMemo(() => {
        if (isUserOnlyRole) {
            return currentUserIdentifiers.map(d => ({ value: d, label: d }));
        }
        return allDialers.map(d => ({ value: d, label: d }));
    }, [allDialers, isUserOnlyRole, currentUserIdentifiers]);
    const franchiseeOptions: Option[] = useMemo(() => {
        return buildFranchiseeFilterOptions(allFranchisees, allLeads);
    }, [allFranchisees, allLeads]);

    if (loading || authLoading || !userProfile) {
        return (
            <PercentageLoader
                value={fetchProgress}
                label="Loading Outbound Performance Data"
                sublabel="Fetching dialer lead activity & team metrics..."
                minHeight="min-h-[220px]"
            />
        );
    }

    const filteredSourcedAppts = filteredAppointments.filter(appt =>
        selectedOutcomeFilter === 'all' || (appt.appointmentStatus || 'Pending') === selectedOutcomeFilter
    );

    return (
        <div className="flex flex-col gap-6">
            {!hideHeaderAndFilters && (
                <>
                    {/* Executive Hero Header Banner */}
                    <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
                        <div>
                            <div className="mb-1.5 flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-white text-[#095c7b] border border-[#095c7b]/20">
                                    SDR &amp; Dialer Telemetry
                                </span>
                            </div>
                            <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
                                {isDialerPerformanceOnly ? "Outbound Dialer Team Performance Details" : "Outbound Reporting"}
                            </h1>
                            <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
                                {isDialerPerformanceOnly ? "See cold calling volume, daily capacity, and team conversions." : "Track outbound calls, dialer activity, and call outcomes."}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <Button onClick={fetchData} variant="outline" size="sm" disabled={isRefreshing || loading} className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 text-xs font-semibold h-9 rounded-xl transition-all cursor-pointer">
                                <RefreshCw className={`mr-2 h-3.5 w-3.5 text-[#095c7b] ${isRefreshing || loading ? 'animate-spin' : ''}`} />
                                {isRefreshing ? 'Refreshing...' : 'Refresh Data'}
                            </Button>
                        </div>
                    </header>

                    <StatusOutcomeBanner />

                    <Collapsible defaultOpen={false}>
                        <Card id="step-outbound-filters" className="border-slate-200/80 bg-white shadow-sm rounded-2xl overflow-hidden">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3.5 px-5 bg-slate-50/60 border-b border-slate-100">
                                <div className="flex items-center gap-2.5">
                                    <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                                        <Filter className="h-4 w-4" />
                                    </div>
                                    <div>
                                        <CardTitle className="text-sm font-bold text-slate-800 leading-none">Outbound Report Filters</CardTitle>
                                        <p className="text-[11px] text-slate-500 mt-0.5">Filter dialer assignments, campaigns, territories, and engagement windows</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <CollapsibleTrigger asChild>
                                        <Button variant="outline" size="sm" className="h-8 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer">
                                            <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" /> Toggle Filters
                                        </Button>
                                    </CollapsibleTrigger>
                                </div>
                            </CardHeader>
                            <CollapsibleContent>
                                <CardContent className="p-5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
                                    <div className="space-y-2"><Label>Assigned To (Dialer)</Label><MultiSelectCombobox options={dialerOptionsUI} selected={filters.dialerAssigned} onSelectedChange={(val) => handleFilterChange('dialerAssigned', val)} placeholder="Select users..." /></div>
                                    <div className="space-y-2"><Label>Account Manager</Label><MultiSelectCombobox options={amOptions} selected={filters.appointmentAssignedTo} onSelectedChange={(val) => handleFilterChange('appointmentAssignedTo', val)} placeholder="Select AMs..." /></div>
                                    {!isFranchiseeRole && (
                                        <div className="space-y-2"><Label>Franchisee</Label><MultiSelectCombobox options={franchiseeOptions} selected={filters.franchisee} onSelectedChange={(val) => handleFilterChange('franchisee', val)} placeholder="Select franchisees..." /></div>
                                    )}
                                    <div className="space-y-2">
                                        <Label>Sourced from Field?</Label>
                                        <SearchableSelect
                                            value={filters.isFieldSourced}
                                            onValueChange={(val) => handleFilterChange('isFieldSourced', val)}
                                            placeholder="All Sources"
                                            searchPlaceholder="Search source..."
                                            sortAlphabetically={false}
                                            triggerClassName="w-full bg-white"
                                        >
                                            <SearchableSelectItem value="all">All Sources</SearchableSelectItem>
                                            <SearchableSelectItem value="yes">Transitioned from Field</SearchableSelectItem>
                                            <SearchableSelectItem value="no">Outbound Original Only</SearchableSelectItem>
                                        </SearchableSelect>
                                    </div>
                                    {!isFranchiseeRole && (
                                        <div className="space-y-2">
                                            <Label>Campaign</Label>
                                            <SearchableSelect
                                                value={filters.campaign}
                                                onValueChange={(val) => handleFilterChange('campaign', val)}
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
                                    <div className="space-y-2"><Label>Status</Label><MultiSelectCombobox options={leadStatusOptions} selected={filters.status} onSelectedChange={(val) => handleFilterChange('status', val)} placeholder="Select statuses..." /></div>
                                    <div className="space-y-2">
                                        <Label>Activity Date Range Preset</Label>
                                        <SearchableSelect
                                            onValueChange={(val) => handleFilterChange('activityDate', getQuickDateRange(val))}
                                            placeholder="Select preset..."
                                            searchPlaceholder="Search date preset..."
                                            sortAlphabetically={false}
                                            triggerClassName="w-full bg-white"
                                        >
                                            <SearchableSelectItem value="yesterday">Yesterday</SearchableSelectItem>
                                            <SearchableSelectItem value="yesterdayandtoday">Yesterday & Today (Working Days)</SearchableSelectItem>
                                            <SearchableSelectItem value="this-week">This Week</SearchableSelectItem>
                                            <SearchableSelectItem value="last-week">Last Week</SearchableSelectItem>
                                            <SearchableSelectItem value="last-and-this-week">Last Week & This Week</SearchableSelectItem>
                                            <SearchableSelectItem value="this-month">This Month</SearchableSelectItem>
                                            <SearchableSelectItem value="last-month">Last Month</SearchableSelectItem>
                                            <SearchableSelectItem value="this-quarter">This Quarter</SearchableSelectItem>
                                            <SearchableSelectItem value="this-year">This Year</SearchableSelectItem>
                                            <SearchableSelectItem value="last-year">Last Year</SearchableSelectItem>
                                        </SearchableSelect>
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Activity Date (Total Engagement)</Label>
                                        <DateRangePicker
                                            value={filters.activityDate}
                                            onChange={(date) => handleFilterChange('activityDate', date)}
                                            placeholder="Pick a date range"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Appointment Date (Schedule)</Label>
                                        <DateRangePicker
                                            value={filters.appointmentDate}
                                            onChange={(date) => handleFilterChange('appointmentDate', date)}
                                            placeholder="Pick a date range"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label className="flex items-center gap-1">
                                            Dialer Assignment Date <span className="text-red-500 font-bold">*</span>
                                        </Label>
                                        <DateRangePicker
                                            value={filters.dialerAssignmentDate}
                                            onChange={(date) => handleFilterChange('dialerAssignmentDate', date)}
                                            placeholder="Pick a date range"
                                            triggerClassName="border-primary/30"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Lead Created Date (dateCreated)</Label>
                                        <DateRangePicker
                                            value={filters.leadCreatedDate}
                                            onChange={(date) => handleFilterChange('leadCreatedDate', date)}
                                            placeholder="Pick a date range"
                                        />
                                    </div>
                                    <div className="flex justify-between items-center col-span-full pt-2">
                                        <Button variant="ghost" onClick={clearFilters} className="h-9 text-xs"><X className="mr-2 h-4 w-4" /> Clear Filters</Button>
                                        <div className="flex items-center gap-3">
                                            {hasUnappliedFilters && (
                                                <span className="text-xs text-amber-600 font-medium animate-pulse">
                                                    Pending changes...
                                                </span>
                                            )}
                                            <Button
                                                onClick={applyFilters}
                                                className={cn(
                                                    "h-9 text-xs font-semibold px-4 transition-all duration-200",
                                                    hasUnappliedFilters
                                                        ? "bg-amber-500 hover:bg-amber-600 text-white shadow-md scale-105"
                                                        : "bg-[#095c7b] hover:bg-[#095c7b]/90 text-white"
                                                )}
                                            >
                                                <Filter className="mr-2 h-3 w-3" /> Apply Filters
                                            </Button>
                                        </div>
                                    </div>
                                </CardContent>
                            </CollapsibleContent>
                        </Card>
                    </Collapsible>
                </>
            )}

            {!error && (
                <div className="space-y-6">

                    {/* Daily Actioned Leads by Dialers (users with role user) */}
                    {(!visibleSections || visibleSections.includes('daily-dialer')) && (
                        <Card className="mt-6 border border-slate-200/80 bg-white rounded-2xl overflow-hidden shadow-sm">
                            <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="flex items-start gap-2.5">
                                        <div className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b] shrink-0 mt-0.5">
                                            <CalendarCheck className="h-5 w-5" />
                                        </div>
                                        <div>
                                            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                                                <span>Daily Dialer Lead Activity</span>
                                                <SectionHelp content="Daily volume of unique leads called by dialer team members. Shows daily call breakdown per agent over time." />
                                            </CardTitle>
                                            <CardDescription className="text-xs text-slate-500 mt-0.5">
                                                Track how many unique leads were called by dialers on a daily basis.
                                            </CardDescription>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 border border-slate-200">
                                            <Button
                                                variant={dailyMetricMode === 'unique' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs font-semibold px-2.5 rounded-lg", dailyMetricMode === 'unique' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setDailyMetricMode('unique')}
                                            >
                                                Unique Leads
                                            </Button>
                                            <Button
                                                variant={dailyMetricMode === 'actions' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs font-semibold px-2.5 rounded-lg", dailyMetricMode === 'actions' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setDailyMetricMode('actions')}
                                            >
                                                Total Actions
                                            </Button>
                                        </div>

                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 border border-slate-200">
                                            <Button
                                                variant={dailyViewMode === 'chart' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs font-semibold px-2.5 rounded-lg", dailyViewMode === 'chart' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setDailyViewMode('chart')}
                                            >
                                                <BarChart3 className="h-3.5 w-3.5 mr-1" /> Chart
                                            </Button>
                                            <Button
                                                variant={dailyViewMode === 'table' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs font-semibold px-2.5 rounded-lg", dailyViewMode === 'table' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setDailyViewMode('table')}
                                            >
                                                <Layers className="h-3.5 w-3.5 mr-1" /> Table
                                            </Button>
                                        </div>

                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-8 text-xs font-semibold rounded-xl border-slate-200 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 cursor-pointer"
                                            onClick={() => {
                                                const exportData = stats.dailyActioned.chartData.map(row => {
                                                    const item: Record<string, any> = {
                                                        Date: row.formattedDate || row.date,
                                                        'Total Leads Actioned': row['Total Leads Actioned'],
                                                        'Total Actions': row['Total Actions'],
                                                    };
                                                    stats.dailyActioned.dialersList.forEach(d => {
                                                        item[`${d} (Unique Leads)`] = row[d] || 0;
                                                        item[`${d} (Actions)`] = row[`${d}_actions`] || 0;
                                                    });
                                                    return item;
                                                });
                                                handleExportChartData(exportData, 'daily_dialer_lead_activity');
                                            }}
                                        >
                                            <Download className="h-3.5 w-3.5 mr-1.5" /> Export
                                        </Button>
                                    </div>
                                </div>

                                {/* Top Summary Cards */}
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5 mt-4 pt-4 border-t border-slate-200/70">
                                    <div className="relative bg-white rounded-xl p-3.5 pt-4 border border-slate-200/80 shadow-2xs overflow-hidden">
                                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#095c7b] to-sky-500" />
                                        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Total Leads Actioned</p>
                                        <p className="text-xl font-extrabold tabular-nums text-[#095c7b] mt-1">{stats.dailyActioned.totalActionedLeadsPeriod}</p>
                                        <p className="text-[10px] text-slate-400 mt-0.5">Across selected date range</p>
                                    </div>
                                    <div className="relative bg-white rounded-xl p-3.5 pt-4 border border-slate-200/80 shadow-2xs overflow-hidden">
                                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 to-violet-500" />
                                        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Avg Daily Leads / Active Day</p>
                                        <p className="text-xl font-extrabold tabular-nums text-indigo-600 mt-1">{stats.dailyActioned.avgDailyLeadsActioned}</p>
                                        <p className="text-[10px] text-slate-400 mt-0.5">Average leads per active day</p>
                                    </div>
                                    <div
                                        className="relative bg-amber-50/60 hover:bg-amber-100/60 transition-all rounded-xl p-3.5 pt-4 border border-amber-200 cursor-pointer flex flex-col justify-between shadow-2xs overflow-hidden"
                                        onClick={() => setTrialDrilldown({
                                            title: "Stale Leads (>56 Business Hours Idle)",
                                            leads: stats.staleLeadsList
                                        })}
                                    >
                                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 to-orange-500" />
                                        <div className="flex items-center justify-between">
                                            <p className="text-[10px] uppercase tracking-wider text-amber-800 font-bold flex items-center gap-1">
                                                <span>Stale Leads</span>
                                                <SectionHelp content="Leads in a non-closed status where a user with role 'user' has previously interacted, but no manual activity or email by a user with role 'user' has been logged for > 56 business hours (7 working days, 9am-5pm Mon-Fri Sydney time)." />
                                            </p>
                                            <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                        </div>
                                        <p className="text-xl font-extrabold tabular-nums text-amber-700 mt-1">{stats.staleLeadsCount}</p>
                                        <p className="text-[10px] text-amber-700 font-semibold mt-0.5 underline">Click to view idle leads →</p>
                                    </div>
                                    <div className="relative bg-white rounded-xl p-3.5 pt-4 border border-slate-200/80 shadow-2xs overflow-hidden">
                                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500" />
                                        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Top Active Dialer</p>
                                        <p className="text-xl font-extrabold text-emerald-600 mt-1 truncate">{stats.dailyActioned.topDialerName}</p>
                                        <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">{stats.dailyActioned.maxActionedCount} total actioned leads</p>
                                    </div>
                                    <div className="relative bg-white rounded-xl p-3.5 pt-4 border border-slate-200/80 shadow-2xs overflow-hidden">
                                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-500 to-fuchsia-500" />
                                        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Active Dialers</p>
                                        <p className="text-xl font-extrabold tabular-nums text-purple-600 mt-1">{stats.dailyActioned.activeDialersCount}</p>
                                        <p className="text-[10px] text-slate-400 mt-0.5">Dialers with activity</p>
                                    </div>
                                </div>
                            </CardHeader>

                            <CardContent>
                                {dailyViewMode === 'chart' ? (
                                    <div className="h-[380px] w-full pt-2">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <LineChart data={stats.dailyActioned.chartData} margin={{ top: 10, right: 30, left: 10, bottom: 25 }}>
                                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                                                <XAxis
                                                    dataKey="date"
                                                    tickLine={false}
                                                    axisLine={{ stroke: '#CBD5E1' }}
                                                    tick={{ fontSize: 11, fill: '#64748B' }}
                                                    dy={10}
                                                />
                                                <YAxis
                                                    tickLine={false}
                                                    axisLine={{ stroke: '#CBD5E1' }}
                                                    tick={{ fontSize: 11, fill: '#64748B' }}
                                                    allowDecimals={false}
                                                />
                                                <Tooltip content={<CustomDailyTooltip metricMode={dailyMetricMode} />} />
                                                <Legend wrapperStyle={{ paddingTop: '15px', fontSize: '12px' }} />

                                                <Line
                                                    type="monotone"
                                                    dataKey={dailyMetricMode === 'unique' ? 'Total Leads Actioned' : 'Total Actions'}
                                                    name="Total (All Dialers)"
                                                    stroke="#095c7b"
                                                    strokeWidth={3}
                                                    dot={{ r: 4, strokeWidth: 2, fill: '#ffffff' }}
                                                    activeDot={{ r: 6 }}
                                                />

                                                {stats.dailyActioned.dialersList.map((dialer, idx) => (
                                                    <Line
                                                        key={dialer}
                                                        type="monotone"
                                                        dataKey={dailyMetricMode === 'unique' ? dialer : `${dialer}_actions`}
                                                        name={dialer}
                                                        stroke={COLORS[idx % COLORS.length]}
                                                        strokeWidth={2}
                                                        strokeDasharray={idx % 2 === 1 ? "4 4" : undefined}
                                                        dot={{ r: 3 }}
                                                        activeDot={{ r: 5 }}
                                                    />
                                                ))}
                                            </LineChart>
                                        </ResponsiveContainer>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto border rounded-lg">
                                        <Table>
                                            <TableHeader>
                                                <TableRow className="bg-muted/60">
                                                    <TableHead className="font-semibold min-w-[120px]">Date</TableHead>
                                                    {stats.dailyActioned.dialersList.map(dialer => (
                                                        <TableHead key={dialer} className="text-right font-semibold min-w-[110px]">
                                                            {dialer}
                                                        </TableHead>
                                                    ))}
                                                    <TableHead className="text-right font-bold min-w-[130px] text-[#095c7b] bg-muted/80">
                                                        {dailyMetricMode === 'unique' ? 'Total Leads' : 'Total Actions'}
                                                    </TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {stats.dailyActioned.chartData.map((row: any) => (
                                                    <TableRow key={row.fullDate} className="hover:bg-muted/30">
                                                        <TableCell className="font-medium text-xs">
                                                            {row.formattedDate || row.date}
                                                        </TableCell>
                                                        {stats.dailyActioned.dialersList.map((dialer: string) => {
                                                            const val = dailyMetricMode === 'unique' ? row[dialer] || 0 : row[`${dialer}_actions`] || 0;
                                                            const leadIds = row[`${dialer}_leadIds`] || [];
                                                            return (
                                                                <TableCell key={dialer} className="text-right text-xs">
                                                                    {val > 0 ? (
                                                                        <button
                                                                            type="button"
                                                                            className="font-semibold text-blue-600 hover:underline hover:text-blue-800 transition-colors"
                                                                            onClick={() => {
                                                                                const matchedLeads = allLeads.filter(l => leadIds.includes(l.id));
                                                                                setTrialDrilldown({
                                                                                    title: `${dialer} - Actioned Leads on ${row.formattedDate || row.date}`,
                                                                                    leads: matchedLeads,
                                                                                });
                                                                            }}
                                                                        >
                                                                            {val}
                                                                        </button>
                                                                    ) : (
                                                                        <span className="text-muted-foreground/40">-</span>
                                                                    )}
                                                                </TableCell>
                                                            );
                                                        })}
                                                        <TableCell
                                                            className="text-right text-xs font-bold text-[#095c7b] bg-muted/20 cursor-pointer hover:underline"
                                                            onClick={() => {
                                                                const leadIds = row['total_leadIds'] || [];
                                                                const matchedLeads = allLeads.filter(l => leadIds.includes(l.id));
                                                                setTrialDrilldown({
                                                                    title: `Total Actioned Leads on ${row.formattedDate || row.date}`,
                                                                    leads: matchedLeads,
                                                                });
                                                            }}
                                                        >
                                                            {dailyMetricMode === 'unique' ? row['Total Leads Actioned'] : row['Total Actions']}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                            <TableFooter>
                                                <TableRow className="font-bold border-t-2 bg-muted/60">
                                                    <TableCell className="font-bold">Total</TableCell>
                                                    {stats.dailyActioned.dialersList.map((dialer: string) => {
                                                        const totalVal = stats.dailyActioned.dialerPeriodTotalsMap.get(dialer) || 0;
                                                        return (
                                                            <TableCell key={dialer} className="text-right font-bold">
                                                                {totalVal}
                                                            </TableCell>
                                                        );
                                                    })}
                                                    <TableCell className="text-right font-bold text-[#095c7b] bg-muted/80">
                                                        {stats.dailyActioned.totalActionedLeadsPeriod}
                                                    </TableCell>
                                                </TableRow>
                                            </TableFooter>
                                        </Table>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* Lead Burn Rate & Management Pipeline Capacity */}
                    {(!visibleSections || visibleSections.includes('burn-rate')) && (
                        <Card className="mt-6 border border-slate-200/80 bg-white rounded-2xl overflow-hidden shadow-sm">
                            <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="flex items-start gap-2.5">
                                        <div className="p-2 rounded-xl bg-orange-50 text-orange-600 shrink-0 mt-0.5">
                                            <Flame className="h-5 w-5" />
                                        </div>
                                        <div>
                                            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                                                <span>Lead Burn Rate &amp; Management Pipeline Capacity</span>
                                                <SectionHelp content={
                                                    <div className="space-y-2 text-left">
                                                        <p className="font-semibold text-foreground">Lead Burn Rate &amp; Runway</p>
                                                        <p><strong>Burn Rate:</strong> The rate at which unique leads are being called (calls made or initiated) by each user over a daily, weekly, or monthly period.</p>
                                                        <p><strong>Pipeline Runway:</strong> Calculated as <code className="bg-muted px-1 py-0.5 rounded">Un-called Lead Pool ÷ Daily Burn Rate</code>. Alerts management when a dialer is running out of leads to call.</p>
                                                        <p><strong>Top-Up Recommendation:</strong> Suggested count of new leads to inject to maintain a healthy 10-day dialing queue.</p>
                                                    </div>
                                                } />
                                            </CardTitle>
                                            <CardDescription className="text-xs text-slate-500 mt-0.5">Calculates lead dialing velocity per user (strictly based on calls made / initiated) and predicts pipeline exhaustion to guide management lead injection.</CardDescription>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 self-start sm:self-auto">
                                        <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                                            <Button
                                                variant={burnRateTimeframe === 'daily' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs px-3 font-semibold rounded-lg", burnRateTimeframe === 'daily' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setBurnRateTimeframe('daily')}
                                            >
                                                Daily
                                            </Button>
                                            <Button
                                                variant={burnRateTimeframe === 'weekly' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs px-3 font-semibold rounded-lg", burnRateTimeframe === 'weekly' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setBurnRateTimeframe('weekly')}
                                            >
                                                Weekly
                                            </Button>
                                            <Button
                                                variant={burnRateTimeframe === 'monthly' ? 'secondary' : 'ghost'}
                                                size="sm"
                                                className={cn("h-7 text-xs px-3 font-semibold rounded-lg", burnRateTimeframe === 'monthly' && "bg-white text-[#095c7b] shadow-2xs")}
                                                onClick={() => setBurnRateTimeframe('monthly')}
                                            >
                                                Monthly
                                            </Button>
                                        </div>
                                        <Button variant="outline" size="sm" className="h-8 text-xs font-semibold rounded-xl border-slate-200 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 cursor-pointer" onClick={() => handleExportChartData(stats.burnRateLeaderboard, 'lead_burn_rate_capacity')}>
                                            <Download className="h-3.5 w-3.5 mr-1.5" /> Export Table
                                        </Button>
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-6">
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                                        <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                                            <Flame className="h-4 w-4 text-orange-500" /> Avg Team Burn Rate
                                        </div>
                                        <div className="text-2xl font-bold mt-1.5">
                                            {stats.avgTeamBurnRate.toFixed(1)} <span className="text-xs font-normal text-muted-foreground">leads/{burnRateTimeframe === 'daily' ? 'day' : burnRateTimeframe === 'weekly' ? 'wk' : 'mo'}</span>
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 shadow-xs">
                                        <div className="text-xs font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                                            <AlertTriangle className="h-4 w-4 text-red-600" /> Reps Depleted (&lt; 2 Days Left)
                                        </div>
                                        <div className="text-2xl font-bold mt-1.5 text-red-700 dark:text-red-300">
                                            {stats.criticalRepsCount} <span className="text-xs font-normal text-muted-foreground">reps need leads</span>
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 shadow-xs">
                                        <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                                            <Clock className="h-4 w-4 text-amber-600" /> Avg Team Runway
                                        </div>
                                        <div className="text-2xl font-bold mt-1.5 text-amber-700 dark:text-amber-300">
                                            {stats.avgTeamRunwayDays.toFixed(1)} <span className="text-xs font-normal text-muted-foreground">days of supply</span>
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 shadow-xs">
                                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                            <PlusCircle className="h-4 w-4 text-emerald-600" /> Recommended Lead Top-Up
                                        </div>
                                        <div className="text-2xl font-bold mt-1.5 text-emerald-700 dark:text-emerald-300">
                                            +{stats.totalRecommendedTopUp} <span className="text-xs font-normal text-muted-foreground">leads across team</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="overflow-x-auto rounded-lg border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Agent / Dialer</TableHead>
                                                <TableHead className="text-right">Total Assigned Leads</TableHead>
                                                <TableHead className="text-right">Processed in Range</TableHead>
                                                <TableHead className="text-right">Un-actioned Available Pool</TableHead>
                                                <TableHead className="text-right">
                                                    Burn Rate ({burnRateTimeframe === 'daily' ? 'Daily' : burnRateTimeframe === 'weekly' ? 'Weekly' : 'Monthly'})
                                                </TableHead>
                                                <TableHead className="text-center">Pipeline Runway</TableHead>
                                                <TableHead className="text-right">Recommended Top-Up</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {stats.burnRateLeaderboard.length > 0 ? stats.burnRateLeaderboard.map(item => (
                                                <TableRow key={item.name}>
                                                    <TableCell className="font-medium">{item.name}</TableCell>
                                                    <TableCell className="text-right font-semibold">{item.totalAssigned}</TableCell>
                                                    <TableCell
                                                        className="text-right font-semibold text-blue-600 cursor-pointer hover:underline"
                                                        onClick={() => setTrialDrilldown({
                                                            title: `${item.name} - Leads Processed in Range`,
                                                            leads: item.processedLeadsList
                                                        })}
                                                    >
                                                        {item.processedInPeriod}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-semibold text-indigo-600 cursor-pointer hover:underline"
                                                        onClick={() => setTrialDrilldown({
                                                            title: `${item.name} - Remaining Un-actioned Leads (Available Pool)`,
                                                            leads: item.unactionedLeadsList
                                                        })}
                                                    >
                                                        {item.unactionedPool}
                                                    </TableCell>
                                                    <TableCell className="text-right font-bold text-orange-600">
                                                        {item.burnRate.toFixed(1)} <span className="text-[10px] text-muted-foreground font-normal">/ {burnRateTimeframe === 'daily' ? 'day' : burnRateTimeframe === 'weekly' ? 'wk' : 'mo'}</span>
                                                    </TableCell>
                                                    <TableCell className="text-center">
                                                        {item.runwayStatus === 'critical' ? (
                                                            <Badge className="bg-red-600 hover:bg-red-700 text-white font-medium gap-1">
                                                                <AlertTriangle className="h-3 w-3" /> {item.runwayDays} days (Critical)
                                                            </Badge>
                                                        ) : item.runwayStatus === 'warning' ? (
                                                            <Badge className="bg-amber-500 hover:bg-amber-600 text-white font-medium gap-1">
                                                                <Clock className="h-3 w-3" /> {item.runwayDays} days (Low)
                                                            </Badge>
                                                        ) : (
                                                            <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium gap-1">
                                                                <CheckCircle2 className="h-3 w-3" /> {item.runwayDays > 90 ? '90+ days' : `${item.runwayDays} days (Healthy)`}
                                                            </Badge>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        {item.recommendedTopUp > 0 ? (
                                                            <Badge variant="outline" className="border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/40">
                                                                +{item.recommendedTopUp} leads
                                                            </Badge>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">Sufficient</span>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            )) : (
                                                <TableRow>
                                                    <TableCell colSpan={7} className="text-center py-6 text-muted-foreground italic">No dialer burn rate data available for current filters.</TableCell>
                                                </TableRow>
                                            )}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* Outbound Dialer Performance Detailed Report */}
                    {(!visibleSections || visibleSections.includes('team-performance')) && (
                        <Card className="mt-6 border border-slate-200/80 bg-white rounded-2xl overflow-hidden shadow-sm">
                            <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                                        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                                            <User className="h-4 w-4" />
                                        </div>
                                        <span>Outbound Dialer Team Performance Details</span>
                                        <SectionHelp content="Detailed cold calling performance report. 'Un-actioned Pipeline' (leads yet to be actioned), 'Active Pipeline' (in-process actioned leads), 'Lost Pipeline' (marked as lost), and 'Signed Customers' (converted to signed) sum to 100% of assigned dialer leads." />
                                    </CardTitle>
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 flex-wrap gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('filtered')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'filtered'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                Filtered Range
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('yesterday')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'yesterday'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                Yesterday
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('today')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'today'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                Today
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('last-week')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'last-week'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                Last Week
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('this-week')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'this-week'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                This Week
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTeamPerformanceTimeframe('monthly')}
                                                className={cn(
                                                    "px-3 py-1 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer",
                                                    teamPerformanceTimeframe === 'monthly'
                                                        ? "bg-[#095c7b] text-white shadow-2xs"
                                                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                                                )}
                                            >
                                                Monthly
                                            </button>
                                        </div>                            <Button variant="outline" size="sm" className="h-8 text-xs font-semibold rounded-xl border-slate-200 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 cursor-pointer" onClick={() => {
                                            const exportableData = [...stats.teamPerformanceData, stats.teamPerformanceTotals].map(d => ({
                                                'Agent / Dialer': d.name,
                                                'Calls Made': d['Total Engagement'],
                                                'Total Assigned Leads': d['Total Assigned Leads'],
                                                'Un-actioned Pipeline': d['Un-actioned Pipeline'],
                                                'Active Pipeline': d['Active Pipeline'],
                                                'Lost Pipeline': d['Lost Pipeline'],
                                                'Signed Customers': d['Signed Customers'],
                                                'Avg Attempts / Lead': typeof d['Avg Attempts'] === 'number' ? d['Avg Attempts'].toFixed(1) : d['Avg Attempts'],
                                                'Connect Rate %': typeof d['Connect Rate'] === 'number' ? `${d['Connect Rate'].toFixed(1)}%` : d['Connect Rate'],
                                                'Appointments Set': d.Appointments,
                                                'Moved to AM (Total)': d['Moved to AM'],
                                                'Moved via Appointment': d['Moved to AM (Appt)'] || 0,
                                                'Moved via LocalMile': d['Moved to AM (LocalMile)'] || 0,
                                                'Moved via Manual': d['Moved to AM (Manual)'] || 0,
                                                'Quotes Sent': d['Quotes Sent'],
                                                'LM Opportunity': d['LM Opportunity'],
                                                'LM Opportunity Rate %': typeof d['LM Opportunity Rate'] === 'number' ? `${d['LM Opportunity Rate'].toFixed(1)}%` : d['LM Opportunity Rate'],
                                                'LM Pending': d['LM Pending'],
                                                'LM Pending Rate %': typeof d['LM Pending Rate'] === 'number' ? `${d['LM Pending Rate'].toFixed(1)}%` : d['LM Pending Rate'],
                                                'Trialing LocalMile': d['Trialing LocalMile'],
                                                'Trialing LocalMile Rate %': typeof d['Trialing LocalMile Rate'] === 'number' ? `${d['Trialing LocalMile Rate'].toFixed(1)}%` : d['Trialing LocalMile Rate'],
                                                'ShipMate Trials': d['ShipMate Trials']
                                            }));
                                            handleExportChartData(exportableData, 'dialer_performance_details');
                                        }}>
                                            <Download className="h-4 w-4 mr-2" /> Export Table
                                        </Button>
                                    </div>
                                </div>
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/60 mt-1">
                                    <CardDescription>Comprehensive metrics breakdown for BDR and Dialer cold calling activity.</CardDescription>
                                    {stats.teamPerformanceDateRange && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge variant="outline" className="bg-[#23423b]/5 dark:bg-emerald-950/20 text-[#23423b] dark:text-emerald-300 border-[#23423b]/20 dark:border-emerald-800/40 text-xs px-2.5 py-1 flex items-center gap-1.5 font-semibold shadow-xs">
                                                <CalendarIcon className="h-3.5 w-3.5 text-[#aa6c38]" />
                                                <span>
                                                    {teamPerformanceTimeframe === 'filtered' ? 'Filtered Range'
                                                        : teamPerformanceTimeframe === 'yesterday' ? 'Yesterday'
                                                            : teamPerformanceTimeframe === 'today' ? 'Today'
                                                                : teamPerformanceTimeframe === 'last-week' ? 'Last Week'
                                                                    : teamPerformanceTimeframe === 'this-week' ? 'This Week'
                                                                        : 'Monthly'}: <span className="text-[#aa6c38] font-bold">{
                                                                            isSameDay(stats.teamPerformanceDateRange.from, stats.teamPerformanceDateRange.to)
                                                                                ? format(stats.teamPerformanceDateRange.from, "EEE, dd MMM yyyy")
                                                                                : `${format(stats.teamPerformanceDateRange.from, "dd MMM yyyy")} – ${format(stats.teamPerformanceDateRange.to, "dd MMM yyyy")}`
                                                                        }</span>
                                                </span>
                                            </Badge>
                                            <Badge variant="secondary" className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 font-normal">
                                                Filtered based on: <strong className="ml-1 text-slate-800 dark:text-slate-200">Activity (Calls & Engagement)</strong>
                                            </Badge>
                                        </div>
                                    )}
                                </div>
                            </CardHeader>
                            <CardContent>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Agent / Dialer</TableHead>
                                            <TableHead className="text-right">Calls Made</TableHead>
                                            <TableHead className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Total Assigned Leads</span>
                                                    <SectionHelp content={
                                                        <div className="space-y-1.5 text-left">
                                                            <p className="font-semibold text-foreground">Total Assigned Leads</p>
                                                            <p>Total number of outbound leads assigned to the Dialer/BDR in the selected date range. Sum of Un-actioned Pipeline, Active Pipeline, Lost Pipeline, and Signed Customers.</p>
                                                        </div>
                                                    } />
                                                </div>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Un-actioned Pipeline</span>
                                                    <SectionHelp content={
                                                        <div className="space-y-1.5 text-left">
                                                            <p className="font-semibold text-foreground">Un-actioned Pipeline</p>
                                                            <p>Leads remaining in active pipeline statuses that have had no logged activities (calls, emails, meetings, updates) in the selected date range.</p>
                                                        </div>
                                                    } />
                                                </div>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Active Pipeline</span>
                                                    <SectionHelp content={
                                                        <div className="space-y-1.5 text-left">
                                                            <p className="font-semibold text-foreground">Active Pipeline</p>
                                                            <p>Active in-process leads that have been actioned (logged calls, emails, meetings, or updates) in the selected date range and are not Lost or Signed.</p>
                                                        </div>
                                                    } />
                                                </div>
                                            </TableHead>
                                            <TableHead className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Lost Pipeline</span>
                                                    <SectionHelp content={
                                                        <div className="space-y-1.5 text-left">
                                                            <p className="font-semibold text-foreground">Lost Pipeline</p>
                                                            <p>Leads that have been processed and moved to the Archived bucket as Lost, Unqualified, Out of Territory, or Email Brush Off.</p>
                                                        </div>
                                                    } />
                                                </div>
                                            </TableHead>
                                            <TableHead className="text-right">Signed Customers</TableHead>
                                            <TableHead className="text-right">Avg Attempts / Lead</TableHead>
                                            <TableHead className="text-right">Connect Rate %</TableHead>
                                            <TableHead className="text-right">Appointments Set</TableHead>
                                            <TableHead className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Moved to AM</span>
                                                    <SectionHelp content={
                                                        <div className="space-y-1.5 text-left">
                                                            <p className="font-semibold text-foreground">Moved to Account Manager</p>
                                                            <p>Total outbound leads moved to the Account Manager bucket during the timeframe, broken down by handover trigger:</p>
                                                            <div className="space-y-1 text-xs pt-1">
                                                                <div><strong className="text-blue-600 dark:text-blue-400">📅 Appt:</strong> Appointment Booked with an Account Manager</div>
                                                                <div><strong className="text-amber-600 dark:text-amber-400">⚡ LM:</strong> LocalMile Trigger (T&Cs accepted or first job created)</div>
                                                                <div><strong className="text-slate-600 dark:text-slate-400">👤 Man:</strong> Manual Reassignment / Other</div>
                                                            </div>
                                                        </div>
                                                    } />
                                                </div>
                                            </TableHead>
                                            <TableHead className="text-right">Quotes Sent</TableHead>
                                            <TableHead className="text-right">LM Opportunity (Registration Sent)</TableHead>
                                            <TableHead className="text-right">LM Pending (T&C&apos;s Accepted)</TableHead>
                                            <TableHead className="text-right">Trialing LocalMile</TableHead>
                                            <TableHead className="text-right">ShipMate Trials</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {stats.teamPerformanceData.map(dialer => (
                                            <TableRow key={dialer.name}>
                                                <TableCell className="font-medium">{dialer.name}</TableCell>
                                                <TableCell
                                                    className="text-right font-semibold text-foreground cursor-pointer hover:underline"
                                                    onClick={() => {
                                                        const dialerCallsList = dialer.perfCallsList || filteredCalls.filter(c => isDialerNameMatch(c.author, dialer.name) || (isDialerNameMatch(c.dialerAssigned, dialer.name) && (!c.author || c.author === 'System' || c.author === 'Unknown')));
                                                        const calledLeadIds = new Set(dialerCallsList.map(c => c.leadId));
                                                        setTrialDrilldown({
                                                            title: `${dialer.name} - Calls Made Leads`,
                                                            leads: allLeads.filter(l => calledLeadIds.has(l.id))
                                                        });
                                                    }}
                                                >
                                                    {dialer['Total Engagement']}
                                                </TableCell>                                     <TableCell
                                                    className="text-right font-semibold text-foreground cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Total Assigned Leads`,
                                                        leads: dialer.perfLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name)
                                                    })}
                                                >
                                                    {dialer['Total Assigned Leads']}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-semibold text-blue-500 cursor-pointer hover:underline"
                                                    onClick={() => {
                                                        const list = dialer.perfUnactionedLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && isActivePipelineLead(l, undefined, false));
                                                        setTrialDrilldown({
                                                            title: `${dialer.name} - Un-actioned Pipeline Leads (Yet to be Actioned)`,
                                                            leads: list
                                                        });
                                                    }}
                                                >
                                                    {dialer['Un-actioned Pipeline']}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-semibold text-emerald-600 cursor-pointer hover:underline"
                                                    onClick={() => {
                                                        const list = dialer.perfActiveLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && isActivePipelineLead(l, undefined, true));
                                                        setTrialDrilldown({
                                                            title: `${dialer.name} - Active Pipeline Leads (In Process & Actioned)`,
                                                            leads: list
                                                        });
                                                    }}
                                                >
                                                    {dialer['Active Pipeline']}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-semibold text-slate-500 cursor-pointer hover:underline"
                                                    onClick={() => {
                                                        const list = dialer.perfLostLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && isLostLead(l));
                                                        setTrialDrilldown({
                                                            title: `${dialer.name} - Lost Pipeline Leads (Archived Lost)`,
                                                            leads: list
                                                        });
                                                    }}
                                                >
                                                    {dialer['Lost Pipeline']}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-bold text-green-600 cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Signed Customers`,
                                                        leads: dialer.perfWonLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && isSignedLead(l))
                                                    })}
                                                >
                                                    {dialer['Signed Customers']}
                                                </TableCell>
                                                <TableCell className="text-right">{dialer['Avg Attempts'].toFixed(1)}</TableCell>
                                                <TableCell className="text-right">{dialer['Connect Rate'].toFixed(1)}%</TableCell>
                                                <TableCell
                                                    className="text-right font-bold text-blue-600 cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Appointments Set Leads (Status: Appointment Booked)`,
                                                        leads: dialer.perfAppointmentsList || []
                                                    })}
                                                >
                                                    {dialer.Appointments}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Outbound → AM Handover Leads`,
                                                        leads: dialer.perfMovedToAmLeadsList || []
                                                    })}
                                                >
                                                    <div className="flex flex-col items-end">
                                                        <span className="font-bold text-amber-700 dark:text-amber-300">
                                                            {dialer['Moved to AM']}
                                                        </span>
                                                        {dialer['Moved to AM'] > 0 && (
                                                            <span className="text-[10px] text-muted-foreground whitespace-nowrap mt-0.5">
                                                                {dialer['Moved to AM (Appt)'] > 0 && (
                                                                    <span className="text-blue-600 dark:text-blue-400 font-semibold mr-1">
                                                                        {dialer['Moved to AM (Appt)']} Appt{dialer['Moved to AM (Appt)'] > 1 ? 's' : ''}
                                                                    </span>
                                                                )}
                                                                {dialer['Moved to AM (LocalMile)'] > 0 && (
                                                                    <span className="text-amber-600 dark:text-amber-400 font-semibold mr-1">
                                                                        {dialer['Moved to AM (LocalMile)']} LM
                                                                    </span>
                                                                )}
                                                                {dialer['Moved to AM (Manual)'] > 0 && (
                                                                    <span className="text-slate-500 font-medium">
                                                                        {dialer['Moved to AM (Manual)']} Man
                                                                    </span>
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-semibold text-orange-600 cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Quotes Sent Leads`,
                                                        leads: dialer.perfQuotesLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && (l.status === 'Prospect Opportunity' || l.status === 'Quote Sent'))
                                                    })}
                                                >
                                                    {dialer['Quotes Sent']}
                                                </TableCell>
                                                <TableCell
                                                    className="text-right cursor-pointer hover:underline text-indigo-600 font-medium"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - LocalMile Opportunity Leads`,
                                                        leads: dialer.perfLmOppLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && l.status === 'LocalMile Opportunity')
                                                    })}
                                                >
                                                    {dialer['LM Opportunity']} <span className="text-xs text-muted-foreground font-normal">({dialer['LM Opportunity Rate'].toFixed(1)}%)</span>
                                                </TableCell>
                                                <TableCell
                                                    className="text-right cursor-pointer hover:underline text-amber-600 font-medium"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - LocalMile Pending Leads`,
                                                        leads: dialer.perfLmPendingLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && l.status === 'LocalMile Pending')
                                                    })}
                                                >
                                                    {dialer['LM Pending']} <span className="text-xs text-muted-foreground font-normal">({dialer['LM Pending Rate'].toFixed(1)}%)</span>
                                                </TableCell>
                                                <TableCell
                                                    className="text-right cursor-pointer hover:underline text-emerald-600 font-bold"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - Trialing LocalMile Leads`,
                                                        leads: dialer.perfTrialingLmLeadsList || stats.baseFilteredLeads.filter(l => l.dialerAssigned === dialer.name && l.status === 'Trialing LocalMile')
                                                    })}
                                                >
                                                    {dialer['Trialing LocalMile']} <span className="text-xs text-muted-foreground font-normal">({dialer['Trialing LocalMile Rate'].toFixed(1)}%)</span>
                                                </TableCell>
                                                <TableCell
                                                    className="text-right font-bold text-purple-600 cursor-pointer hover:underline"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `${dialer.name} - ShipMate Trials`,
                                                        leads: dialer.perfShipmateTrialLeadsList || stats.shipmateTrialLeads.filter(l => l.dialerAssigned === dialer.name)
                                                    })}
                                                >
                                                    {dialer['ShipMate Trials']}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                    <TableFooter>
                                        <TableRow className="font-bold border-t-2 bg-muted/50">
                                            <TableCell className="font-bold">Total</TableCell>
                                            <TableCell
                                                className="text-right font-bold text-foreground cursor-pointer hover:underline"
                                                onClick={() => {
                                                    const targetCalls = stats.perfFilteredCalls || filteredCalls;
                                                    const allCallLeadIds = new Set(targetCalls.map((c: any) => c.leadId));
                                                    setTrialDrilldown({
                                                        title: "All Calls Made Leads",
                                                        leads: allLeads.filter(l => allCallLeadIds.has(l.id))
                                                    });
                                                }}
                                            >
                                                {stats.teamPerformanceTotals['Total Engagement']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-foreground cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Total Assigned Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Total Assigned Leads']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-blue-500 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Un-actioned Pipeline Leads (Yet to be Actioned)",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfUnactionedLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Un-actioned Pipeline']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-emerald-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Active Pipeline Leads (In Process & Actioned)",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfActiveLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Active Pipeline']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-slate-500 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Lost Pipeline Leads (Archived Lost)",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfLostLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Lost Pipeline']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-green-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Signed Customers",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfWonLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Signed Customers']}
                                            </TableCell>
                                            <TableCell className="text-right font-bold">{stats.teamPerformanceTotals['Avg Attempts'].toFixed(1)}</TableCell>
                                            <TableCell className="text-right font-bold">{stats.teamPerformanceTotals['Connect Rate'].toFixed(1)}%</TableCell>
                                            <TableCell
                                                className="text-right font-bold text-blue-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Appointments Set Leads (Status: Appointment Booked)",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfAppointmentsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals.Appointments}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-amber-700 dark:text-amber-300 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Outbound → AM Handover Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfMovedToAmLeadsList || [])
                                                })}
                                            >
                                                <div className="flex flex-col items-end">
                                                    <span>{stats.teamPerformanceTotals['Moved to AM']}</span>
                                                    {stats.teamPerformanceTotals['Moved to AM'] > 0 && (
                                                        <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap mt-0.5">
                                                            {stats.teamPerformanceTotals['Moved to AM (Appt)'] > 0 && (
                                                                <span className="text-blue-600 dark:text-blue-400 font-semibold mr-1">
                                                                    {stats.teamPerformanceTotals['Moved to AM (Appt)']} Appt{stats.teamPerformanceTotals['Moved to AM (Appt)'] > 1 ? 's' : ''}
                                                                </span>
                                                            )}
                                                            {stats.teamPerformanceTotals['Moved to AM (LocalMile)'] > 0 && (
                                                                <span className="text-amber-600 dark:text-amber-400 font-semibold mr-1">
                                                                    {stats.teamPerformanceTotals['Moved to AM (LocalMile)']} LM
                                                                </span>
                                                            )}
                                                            {stats.teamPerformanceTotals['Moved to AM (Manual)'] > 0 && (
                                                                <span className="text-slate-500 font-medium">
                                                                    {stats.teamPerformanceTotals['Moved to AM (Manual)']} Man
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-orange-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Quotes Sent Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfQuotesLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Quotes Sent']}
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-indigo-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All LocalMile Opportunity Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfLmOppLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['LM Opportunity']} <span className="text-xs text-muted-foreground font-normal">({stats.teamPerformanceTotals['LM Opportunity Rate'].toFixed(1)}%)</span>
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-amber-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All LocalMile Pending Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfLmPendingLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['LM Pending']} <span className="text-xs text-muted-foreground font-normal">({stats.teamPerformanceTotals['LM Pending Rate'].toFixed(1)}%)</span>
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-emerald-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All Trialing LocalMile Leads",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfTrialingLmLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['Trialing LocalMile']} <span className="text-xs text-muted-foreground font-normal">({stats.teamPerformanceTotals['Trialing LocalMile Rate'].toFixed(1)}%)</span>
                                            </TableCell>
                                            <TableCell
                                                className="text-right font-bold text-purple-600 cursor-pointer hover:underline"
                                                onClick={() => setTrialDrilldown({
                                                    title: "All ShipMate Trials",
                                                    leads: stats.teamPerformanceData.flatMap(d => d.perfShipmateTrialLeadsList || [])
                                                })}
                                            >
                                                {stats.teamPerformanceTotals['ShipMate Trials']}
                                            </TableCell>
                                        </TableRow>
                                    </TableFooter>
                                </Table>
                            </CardContent>
                        </Card>
                    )}



                    {/* Appointments Booked & Downstream Conversions Leaderboard */}
                    {isSuperAdminUser && (!visibleSections || visibleSections.includes('appointment-incentives')) && (
                        <Card className="mt-6 border shadow-sm">
                            <CardHeader className="pb-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div>
                                        <CardTitle className="flex items-center gap-2 text-xl font-bold">
                                            <Trophy className="h-5 w-5 text-amber-500" />
                                            <span>Dialer Incentivised Milestones & Downstream Sales Tracker</span>
                                            <SectionHelp content={
                                                <div className="space-y-2 text-left">
                                                    <p className="font-semibold text-foreground">Dialer Incentive & Downstream Tracker</p>
                                                    <p>Tracks the three key milestones that dialers get incentivised for: Appointments Set, LocalMile Pending, and Moved to Account Manager.</p>
                                                    <p>Also tracks downstream sales status evolution (Signed Deals, Quotes Sent, Trials Active, and Lost Deals) to reward high-converting deal quality.</p>
                                                </div>
                                            } />
                                        </CardTitle>
                                        <CardDescription>Measures dialer incentivised triggers (Appointments Set, LM Pending, Moved to AM) and downstream sales status progression.</CardDescription>
                                    </div>
                                    <Button variant="outline" size="sm" onClick={() => handleExportChartData(stats.appointmentIncentiveLeaderboard, 'dialer_incentives_downstream_tracker')}>
                                        <Download className="h-4 w-4 mr-2" /> Export Table
                                    </Button>
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-6">
                                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                                    <div
                                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border cursor-pointer hover:bg-slate-100 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Incentive Tracker Appointments", appts: stats.incentiveAppointments })}
                                    >
                                        <div className="text-xs font-medium text-muted-foreground">Appts Set</div>
                                        <div className="text-2xl font-bold mt-1 text-slate-800 dark:text-slate-200">{stats.incentiveAppointments.length}</div>
                                        <p className="text-[11px] text-muted-foreground mt-0.5">Incentive milestone #1</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 cursor-pointer hover:bg-amber-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "LM Pending Incentivised Leads", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.lmPendingLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-amber-800 dark:text-amber-400">LM Pending</div>
                                        <div className="text-2xl font-bold mt-1 text-amber-700 dark:text-amber-300">{stats.totalLmPendingIncentiveCount}</div>
                                        <p className="text-[11px] text-amber-600 mt-0.5">Incentive milestone #2</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-yellow-50/80 dark:bg-yellow-950/30 border border-yellow-200 cursor-pointer hover:bg-yellow-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Moved to AM Incentivised Leads", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.movedToAmLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">Moved to AM</div>
                                        <div className="text-2xl font-bold mt-1 text-amber-800 dark:text-amber-200">{stats.totalMovedToAmIncentiveCount}</div>
                                        <p className="text-[11px] text-amber-700 mt-0.5">Incentive milestone #3</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 cursor-pointer hover:bg-emerald-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Converted to Signed Deals", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.signedLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                                            <Trophy className="h-3.5 w-3.5 text-emerald-600" /> Signed
                                        </div>
                                        <div className="text-2xl font-bold mt-1 text-emerald-700 dark:text-emerald-300">{stats.totalApptsSigned}</div>
                                        <p className="text-[11px] text-emerald-600 mt-0.5">Won customers</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-purple-50/80 dark:bg-purple-950/30 border border-purple-200 cursor-pointer hover:bg-purple-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Quotes Sent", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.quoteLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-purple-800 dark:text-purple-400 flex items-center gap-1">
                                            <Quote className="h-3.5 w-3.5 text-purple-600" /> Quotes Sent
                                        </div>
                                        <div className="text-2xl font-bold mt-1 text-purple-700 dark:text-purple-300">{stats.totalApptsQuote}</div>
                                        <p className="text-[11px] text-purple-600 mt-0.5">Quotes out</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-teal-50/80 dark:bg-teal-950/30 border border-teal-200 cursor-pointer hover:bg-teal-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Converted to Trial", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.trialLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-teal-800 dark:text-teal-400 flex items-center gap-1">
                                            <Zap className="h-3.5 w-3.5 text-teal-600" /> Trials Active
                                        </div>
                                        <div className="text-2xl font-bold mt-1 text-teal-700 dark:text-teal-300">{stats.totalApptsTrial}</div>
                                        <p className="text-[11px] text-teal-600 mt-0.5">Active trialing</p>
                                    </div>
                                    <div
                                        className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 cursor-pointer hover:bg-rose-100/70 transition-colors"
                                        onClick={() => setIncentiveDrillDown({ title: "Lost Incentivised Leads", leads: stats.appointmentIncentiveLeaderboard.flatMap(d => d.lostLeads || []) })}
                                    >
                                        <div className="text-xs font-semibold text-rose-800 dark:text-rose-400 flex items-center gap-1">
                                            <AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> Lost Deals
                                        </div>
                                        <div className="text-2xl font-bold mt-1 text-rose-700 dark:text-rose-300">{stats.totalApptsLost}</div>
                                        <p className="text-[11px] text-rose-600 mt-0.5">Lost sales stage</p>
                                    </div>
                                    <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200">
                                        <div className="text-xs font-semibold text-amber-800 dark:text-amber-400">Total Conv %</div>
                                        <div className="text-2xl font-bold mt-1 text-amber-700 dark:text-amber-300">{stats.overallApptConversionRate.toFixed(1)}%</div>
                                        <p className="text-[11px] text-amber-600 mt-0.5">Signed + Quote + Trial</p>
                                    </div>
                                </div>

                                <div className="overflow-x-auto rounded-lg border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead className="w-12 text-center">Rank</TableHead>
                                                <TableHead>Dialer / Agent</TableHead>
                                                <TableHead className="text-right">Appts Set</TableHead>
                                                <TableHead className="text-right">LM Pending</TableHead>
                                                <TableHead className="text-right">Moved to AM</TableHead>
                                                <TableHead className="text-right">Total Incentivised</TableHead>
                                                <TableHead className="text-right">🏆 Signed</TableHead>
                                                <TableHead className="text-right">📄 Quotes Sent</TableHead>
                                                <TableHead className="text-right">⚡ Trials Active</TableHead>
                                                <TableHead className="text-right">❌ Lost</TableHead>
                                                <TableHead className="text-right">⏳ In Progress</TableHead>
                                                <TableHead className="text-right">Conversion Success %</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {stats.appointmentIncentiveLeaderboard.length > 0 ? stats.appointmentIncentiveLeaderboard.map((item, idx) => (
                                                <TableRow key={item.name}>
                                                    <TableCell className="text-center font-bold text-base">
                                                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                                                    </TableCell>
                                                    <TableCell className="font-medium">{item.name}</TableCell>
                                                    <TableCell
                                                        className="text-right font-semibold cursor-pointer hover:underline text-blue-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Booked Appointments`, appts: item.appts })}
                                                    >
                                                        {item.booked}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-semibold cursor-pointer hover:underline text-amber-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - LocalMile Pending Leads`, leads: item.lmPendingLeads })}
                                                    >
                                                        {item.lmPendingCount}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-semibold cursor-pointer hover:underline text-amber-800 dark:text-amber-300"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Moved to AM Leads`, leads: item.movedToAmLeads })}
                                                    >
                                                        {item.movedToAmCount}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold cursor-pointer hover:underline text-slate-800 dark:text-slate-200"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - All Incentivised Leads`, leads: item.incentivisedLeads })}
                                                    >
                                                        {item.totalIncentivisedCount}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold cursor-pointer hover:underline text-emerald-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Signed Deals`, leads: item.signedLeads })}
                                                    >
                                                        {item.signed}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold cursor-pointer hover:underline text-purple-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Quotes Sent`, leads: item.quoteLeads })}
                                                    >
                                                        {item.quote}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold cursor-pointer hover:underline text-teal-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Active Trials`, leads: item.trialLeads })}
                                                    >
                                                        {item.trial}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold cursor-pointer hover:underline text-rose-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - Lost Deals`, leads: item.lostLeads })}
                                                    >
                                                        {item.lost}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-medium cursor-pointer hover:underline text-slate-600"
                                                        onClick={() => setIncentiveDrillDown({ title: `${item.name} - In Progress Leads`, leads: item.inProgressLeads })}
                                                    >
                                                        {item.inProgress}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <Badge variant="outline" className="font-bold border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
                                                            {item.conversionRate.toFixed(1)}%
                                                        </Badge>
                                                    </TableCell>
                                                </TableRow>
                                            )) : (
                                                <TableRow>
                                                    <TableCell colSpan={12} className="text-center py-6 text-muted-foreground italic">No dialer incentive data available for current filters.</TableCell>
                                                </TableRow>
                                            )}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {isSuperAdminUser && !visibleSections && (
                        <>
                            {/* Outbound Lead Bucket Progression Report */}
                            <Card id="step-report-bucket-progression" className="mt-6 border shadow-sm">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <CardTitle className="flex items-center gap-2">
                                            <Workflow className="h-5 w-5 text-indigo-500" />
                                            <span>Outbound Lead Bucket Progression</span>
                                            <SectionHelp content="Tracks where leads originating from or processed in the Outbound bucket are currently sitting across all system buckets." />
                                        </CardTitle>
                                        <Button variant="outline" size="sm" onClick={() => handleExportList(
                                            stats.bucketProgressionData.map(b => ({
                                                Bucket: b.label,
                                                'Leads Count': b.count,
                                                'Percentage': b.percentage.toFixed(1) + '%',
                                                'Status Breakdown': Object.entries(b.statusDist).map(([s, c]) => `${s}: ${c}`).join(', ')
                                            })),
                                            ['Bucket', 'Leads Count', 'Percentage', 'Status Breakdown'],
                                            'outbound_bucket_progression',
                                            (item) => [item.Bucket, String(item['Leads Count']), item.Percentage, item['Status Breakdown']]
                                        )}>
                                            <Download className="h-4 w-4 mr-2" /> Export
                                        </Button>
                                    </div>
                                    <CardDescription>
                                        Current bucket placement and progression for all {stats.totalOutboundCohort} outbound leads in the current cohort. Click a bucket to view lead details.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {stats.bucketProgressionData.length > 0 ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                                            {stats.bucketProgressionData.map(b => (
                                                <div
                                                    key={b.key}
                                                    className="p-4 rounded-xl border bg-card text-card-foreground shadow-sm flex flex-col justify-between hover:border-primary/50 hover:shadow-md transition-all cursor-pointer group"
                                                    onClick={() => setTrialDrilldown({
                                                        title: `Leads currently in ${b.label} Bucket`,
                                                        leads: b.leads
                                                    })}
                                                >
                                                    <div>
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground group-hover:text-primary transition-colors">
                                                                {b.label}
                                                            </span>
                                                            <Badge variant="secondary" className="text-xs font-medium">
                                                                {b.percentage.toFixed(1)}%
                                                            </Badge>
                                                        </div>
                                                        <h3 className="text-2xl font-bold mt-2 text-foreground">{b.count}</h3>
                                                    </div>
                                                    <div className="mt-3 space-y-2">
                                                        <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
                                                            <div
                                                                className="bg-primary w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                                                                style={{ transform: `scaleX(${Math.max(b.percentage, 2) / 100})` }}
                                                            />
                                                        </div>
                                                        <p className="text-xs text-muted-foreground line-clamp-1">{b.description}</p>

                                                        {Object.keys(b.statusDist).length > 0 && (
                                                            <div className="pt-2 border-t flex flex-wrap gap-1">
                                                                {Object.entries(b.statusDist).map(([status, sCount]) => (
                                                                    <Badge key={status} variant="outline" className="text-[10px] px-1.5 py-0 font-normal bg-muted/20 items-center gap-1">
                                                                        <span>{status}: <span className="font-semibold ml-0.5">{sCount}</span></span>
                                                                        <StatusOutcomeInfo status={status} />
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="text-center py-8 text-muted-foreground italic">No bucket progression data available for this cohort.</div>
                                    )}
                                </CardContent>
                            </Card>

                            <Card id="step-report-free-trial-journeys" className="w-full shadow-md border-primary/10">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <CardTitle className="text-xl font-bold flex items-center gap-2">
                                                <Goal className="h-5 w-5 text-amber-500" />
                                                <span>Free Trial Conversion Journeys</span>
                                                <SectionHelp content="Tracks the outcomes of outbound leads that started a free trial (ShipMate or LocalMile) and whether they eventually signed or dropped off." />
                                            </CardTitle>
                                            <CardDescription>
                                                Track leads that started a free trial (ShipMate or LocalMile) and their outcomes (Signed vs Lost).
                                            </CardDescription>
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    {/* ShipMate Cohort */}
                                    <Card className="bg-muted/30 border border-muted-foreground/10">
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-md font-semibold text-pink-600 dark:text-pink-400">
                                                ShipMate Trials
                                            </CardTitle>
                                        </CardHeader>
                                        <CardContent className="space-y-4">
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({ title: "ShipMate Trials Started", leads: stats.shipmateJourney.leads })}
                                            >
                                                <span className="text-sm font-medium">Trials Started</span>
                                                <Badge className="text-md bg-pink-500 hover:bg-pink-600">{stats.shipmateJourney.total}</Badge>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-green-50 dark:bg-green-950/20 hover:bg-green-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "ShipMate Trials Signed",
                                                    leads: stats.shipmateJourney.leads.filter(isSignedLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-green-700 dark:text-green-300">Signed (Won)</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-green-600 hover:bg-green-700">{stats.shipmateJourney.signed}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.shipmateJourney.signedRate.toFixed(1)}% Conv</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-red-50 dark:bg-red-950/20 hover:bg-red-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "ShipMate Trials Lost",
                                                    leads: stats.shipmateJourney.leads.filter(isLostLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-red-700 dark:text-red-300">Lost</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-red-500 hover:bg-red-600">{stats.shipmateJourney.lost}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.shipmateJourney.lostRate.toFixed(1)}% Lost</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "ShipMate Trials Active",
                                                    leads: stats.shipmateJourney.leads.filter(l => !isSignedLead(l) && !isLostLead(l))
                                                })}
                                            >
                                                <span className="text-sm font-medium text-muted-foreground">Still Active (Trialing)</span>
                                                <Badge variant="outline" className="text-md">{stats.shipmateJourney.trialing}</Badge>
                                            </div>
                                        </CardContent>
                                    </Card>

                                    {/* LocalMile Cohort */}
                                    <Card className="bg-muted/30 border border-muted-foreground/10">
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-md font-semibold text-emerald-600 dark:text-emerald-400">
                                                LocalMile Trials
                                            </CardTitle>
                                        </CardHeader>
                                        <CardContent className="space-y-4">
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({ title: "LocalMile Trials Started", leads: stats.localmileJourney.leads })}
                                            >
                                                <span className="text-sm font-medium">Trials Started</span>
                                                <Badge className="text-md bg-emerald-500 hover:bg-emerald-600">{stats.localmileJourney.total}</Badge>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-green-50 dark:bg-green-950/20 hover:bg-green-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "LocalMile Trials Signed",
                                                    leads: stats.localmileJourney.leads.filter(isSignedLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-green-700 dark:text-green-300">Signed (Won)</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-green-600 hover:bg-green-700">{stats.localmileJourney.signed}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.localmileJourney.signedRate.toFixed(1)}% Conv</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-red-50 dark:bg-red-950/20 hover:bg-red-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "LocalMile Trials Lost",
                                                    leads: stats.localmileJourney.leads.filter(isLostLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-red-700 dark:text-red-300">Lost</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-red-500 hover:bg-red-600">{stats.localmileJourney.lost}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.localmileJourney.lostRate.toFixed(1)}% Lost</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "LocalMile Trials Active",
                                                    leads: stats.localmileJourney.leads.filter(l => !isSignedLead(l) && !isLostLead(l))
                                                })}
                                            >
                                                <span className="text-sm font-medium text-muted-foreground">Still Active (Trialing)</span>
                                                <Badge variant="outline" className="text-md">{stats.localmileJourney.trialing}</Badge>
                                            </div>
                                        </CardContent>
                                    </Card>

                                    {/* Combined Trial Journey */}
                                    <Card className="bg-muted/30 border border-muted-foreground/10">
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-md font-semibold text-amber-600 dark:text-amber-400">
                                                Combined Funnel
                                            </CardTitle>
                                        </CardHeader>
                                        <CardContent className="space-y-4">
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({ title: "Total Free Trials Started", leads: stats.combinedJourney.leads })}
                                            >
                                                <span className="text-sm font-medium">Total Started</span>
                                                <Badge className="text-md bg-amber-500 hover:bg-amber-600">{stats.combinedJourney.total}</Badge>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-green-50 dark:bg-green-950/20 hover:bg-green-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "Total Free Trials Signed",
                                                    leads: stats.combinedJourney.leads.filter(isSignedLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-green-700 dark:text-green-300">Signed (Won)</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-green-600 hover:bg-green-700">{stats.combinedJourney.signed}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.combinedJourney.signedRate.toFixed(1)}% Conv</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-red-50 dark:bg-red-950/20 hover:bg-red-100/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "Total Free Trials Lost",
                                                    leads: stats.combinedJourney.leads.filter(isLostLead)
                                                })}
                                            >
                                                <span className="text-sm font-medium text-red-700 dark:text-red-300">Lost</span>
                                                <div className="text-right">
                                                    <Badge className="text-md bg-red-500 hover:bg-red-600">{stats.combinedJourney.lost}</Badge>
                                                    <div className="text-[10px] text-muted-foreground mt-0.5">{stats.combinedJourney.lostRate.toFixed(1)}% Lost</div>
                                                </div>
                                            </div>
                                            <div
                                                className="flex justify-between items-center p-3 rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors"
                                                onClick={() => setTrialDrilldown({
                                                    title: "Total Free Trials Active",
                                                    leads: stats.combinedJourney.leads.filter(l => !isSignedLead(l) && !isLostLead(l))
                                                })}
                                            >
                                                <span className="text-sm font-medium text-muted-foreground">Still Active (Trialing)</span>
                                                <Badge variant="outline" className="text-md">{stats.combinedJourney.trialing}</Badge>
                                            </div>
                                        </CardContent>
                                    </Card>
                                </CardContent>
                            </Card>

                            <Card id="step-report-journey-velocity" className="w-full shadow-md border-primary/10">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <CardTitle className="text-xl font-bold flex items-center gap-2">
                                                <TrendingUp className="h-5 w-5 text-indigo-500" />
                                                <span>Lead Journey Velocity &amp; Drop-offs</span>
                                                <SectionHelp content="Measures the average velocity of leads moving from creation to first action, won status, or lost status." />
                                            </CardTitle>
                                            <CardDescription>
                                                Analyze how quickly leads are actioned, how long they take to convert or drop off, and where the leak is.
                                            </CardDescription>
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent className="space-y-6">
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <Card
                                            className="bg-muted/20 border-primary/5 hover:bg-muted/40 cursor-pointer transition-colors"
                                            onClick={() => setTrialDrilldown({ title: "Leads Actioned", leads: stats.baseFilteredLeads.filter((l: Lead) => allActivities.some(a => a.leadId === l.id)) })}
                                        >
                                            <CardHeader className="pb-2">
                                                <CardTitle className="text-sm font-medium text-muted-foreground">Avg Time to First Action</CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <div className="text-2xl font-bold">
                                                    {stats.journeyStats.avgTimeToFirstAction < 1
                                                        ? `${(stats.journeyStats.avgTimeToFirstAction * 24).toFixed(1)} hours`
                                                        : `${stats.journeyStats.avgTimeToFirstAction.toFixed(1)} days`
                                                    }
                                                </div>
                                                <p className="text-xs text-muted-foreground mt-1">From entry to first call/activity ({stats.journeyStats.totalLeadsActioned} leads)</p>
                                            </CardContent>
                                        </Card>

                                        <Card
                                            className="bg-muted/20 border-primary/5 hover:bg-muted/40 cursor-pointer transition-colors"
                                            onClick={() => setTrialDrilldown({ title: "Converted Leads Cohort", leads: stats.baseFilteredLeads.filter((l: Lead) => l.status === 'Won') })}
                                        >
                                            <CardHeader className="pb-2">
                                                <CardTitle className="text-sm font-medium text-muted-foreground">Avg Time to Convert (Signed)</CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                                                    {stats.journeyStats.avgTimeToConvert.toFixed(1)} days
                                                </div>
                                                <p className="text-xs text-muted-foreground mt-1">From entry to Won/Signed ({stats.journeyStats.convertedCount} leads)</p>
                                            </CardContent>
                                        </Card>

                                        <Card
                                            className="bg-muted/20 border-primary/5 hover:bg-muted/40 cursor-pointer transition-colors"
                                            onClick={() => setTrialDrilldown({ title: "Dropped-off Leads Cohort", leads: stats.baseFilteredLeads.filter((l: Lead) => ['Lost', 'Lost Customer', 'Unqualified'].includes(l.status)) })}
                                        >
                                            <CardHeader className="pb-2">
                                                <CardTitle className="text-sm font-medium text-muted-foreground">Avg Time to Drop-off (Lost)</CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                                                    {stats.journeyStats.avgTimeToDropoff.toFixed(1)} days
                                                </div>
                                                <p className="text-xs text-muted-foreground mt-1">From entry to Lost/Unqualified ({stats.journeyStats.dropoffCount} leads)</p>
                                            </CardContent>
                                        </Card>
                                    </div>

                                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t">
                                        <div>
                                            <h4 className="text-md font-semibold mb-2">Drop-off Stages Breakdown</h4>
                                            <p className="text-xs text-muted-foreground mb-4">
                                                Shows the last active stage leads were in before dropping off to Lost/Unqualified. Click a stage to see the list.
                                            </p>
                                            <ScrollArea className="h-[250px] border rounded-lg p-2">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead>Stage Dropped Off From</TableHead>
                                                            <TableHead className="text-right">Lost Leads</TableHead>
                                                            <TableHead className="text-right">% of Lost</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {stats.journeyStats.dropoffStagesData.length > 0 ? (
                                                            stats.journeyStats.dropoffStagesData.map((stage) => {
                                                                const pct = stats.journeyStats.dropoffCount > 0
                                                                    ? (stage.value / stats.journeyStats.dropoffCount) * 100
                                                                    : 0;
                                                                return (
                                                                    <TableRow
                                                                        key={stage.name}
                                                                        className="cursor-pointer hover:bg-muted/50"
                                                                        onClick={() => setTrialDrilldown({
                                                                            title: `Dropped off from ${stage.name}`,
                                                                            leads: stats.journeyStats.dropoffStageLeads[stage.name] || []
                                                                        })}
                                                                    >
                                                                        <TableCell className="font-semibold">{stage.name === 'Won' ? 'In Progress' : stage.name}</TableCell>
                                                                        <TableCell className="text-right text-red-500 font-bold">{stage.value}</TableCell>
                                                                        <TableCell className="text-right text-muted-foreground">{pct.toFixed(1)}%</TableCell>
                                                                    </TableRow>
                                                                );
                                                            })
                                                        ) : (
                                                            <TableRow>
                                                                <TableCell colSpan={3} className="text-center py-12 text-muted-foreground italic">
                                                                    No drop-off stage logs available for this period.
                                                                </TableCell>
                                                            </TableRow>
                                                        )}
                                                    </TableBody>
                                                </Table>
                                            </ScrollArea>
                                        </div>

                                        <div>
                                            <h4 className="text-md font-semibold mb-2">Visual Drop-off Stages</h4>
                                            <p className="text-xs text-muted-foreground mb-4">Distribution of drop-off points.</p>
                                            <div className="h-[250px] w-full flex items-center justify-center border rounded-lg bg-muted/5 p-4">
                                                {stats.journeyStats.dropoffStagesData.length > 0 ? (
                                                    <ChartContainer config={{}} className="h-full w-full">
                                                        <BarChart data={stats.journeyStats.dropoffStagesData}>
                                                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                                            <XAxis dataKey="name" fontSize={11} tickLine={false} axisLine={false} />
                                                            <YAxis fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                                                            <Tooltip content={<ChartTooltipContent />} />
                                                            <Bar
                                                                dataKey="value"
                                                                fill="#ef4444"
                                                                radius={[4, 4, 0, 0]}
                                                                maxBarSize={40}
                                                                onClick={(data) => {
                                                                    if (data && data.name) {
                                                                        setTrialDrilldown({
                                                                            title: `Dropped off from ${data.name}`,
                                                                            leads: stats.journeyStats.dropoffStageLeads[data.name] || []
                                                                        });
                                                                    }
                                                                }}
                                                                className="cursor-pointer"
                                                            />
                                                        </BarChart>
                                                    </ChartContainer>
                                                ) : (
                                                    <div className="text-sm text-muted-foreground italic">No visual data available.</div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <div id="step-outbound-distribution-charts" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 mt-6">
                                <Card>
                                    <CardHeader>
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <CardTitle className="flex items-center gap-1.5">
                                                    <span>Lead Type Distribution</span>
                                                    <SectionHelp content="Breakdown of leads by their type (Product, Service, etc.) to monitor lead distribution types across all outbound leads." />
                                                </CardTitle>
                                                <CardDescription>Distribution of lead types.</CardDescription>
                                            </div>
                                            <Button variant="outline" size="sm" onClick={() => handleExportChartData(stats.leadTypeData, 'lead_type_dist')}>
                                                <Download className="h-4 w-4 mr-2" /> Export
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        {stats.leadTypeData.length > 0 ? (
                                            <ChartContainer config={{}} className="h-[350px] w-full">
                                                <PieChart>
                                                    <Pie
                                                        data={stats.leadTypeData}
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={70}
                                                        outerRadius={100}
                                                        paddingAngle={5}
                                                        dataKey="value"
                                                        onMouseEnter={(_, index) => setActiveLeadTypeIndex(index)}
                                                        onMouseLeave={() => setActiveLeadTypeIndex(null)}
                                                        label={({ percent, value }) => `${value} (${(percent * 100).toFixed(0)}%)`}
                                                    >
                                                        {stats.leadTypeData.map((entry, index) => (
                                                            <Cell
                                                                key={`cell-${index}`}
                                                                fill={COLORS[index % COLORS.length]}
                                                                style={{
                                                                    opacity: activeLeadTypeIndex === null || activeLeadTypeIndex === index ? 1 : 0.3,
                                                                    transition: 'opacity 0.2s ease'
                                                                }}
                                                            />
                                                        ))}
                                                    </Pie>
                                                    <Tooltip />
                                                    <Legend
                                                        onClick={(e: any) => {
                                                            const index = stats.leadTypeData.findIndex(d => d.name === e.value);
                                                            setActiveLeadTypeIndex(index === activeLeadTypeIndex ? null : index);
                                                        }}
                                                        formatter={(value, entry: any) => (
                                                            <span style={{ color: activeLeadTypeIndex !== null && stats.leadTypeData.findIndex(d => d.name === value) !== activeLeadTypeIndex ? '#94a3b8' : 'inherit' }}>
                                                                {value} ({entry?.payload?.value ?? 0})
                                                            </span>
                                                        )}
                                                    />
                                                </PieChart>
                                            </ChartContainer>
                                        ) : (
                                            <div className="h-[350px] flex items-center justify-center text-muted-foreground italic">No data available for the selected filters.</div>
                                        )}
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader>
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <CardTitle className="flex items-center gap-1.5">
                                                    <span>Customer Status Distribution</span>
                                                    <SectionHelp content="Breakdown of leads by their internal lifecycle status to monitor pipeline volume across all outbound leads." />
                                                </CardTitle>
                                                <CardDescription>Internal lead lifecycle management.</CardDescription>
                                            </div>
                                            <Button variant="outline" size="sm" onClick={() => handleExportChartData(stats.customerStatusData, 'customer_status_dist')}>
                                                <Download className="h-4 w-4 mr-2" /> Export
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        {stats.customerStatusData.length > 0 ? (
                                            <ChartContainer config={{}} className="h-[350px] w-full">
                                                <PieChart>
                                                    <Pie
                                                        data={stats.customerStatusData}
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={70}
                                                        outerRadius={100}
                                                        paddingAngle={5}
                                                        dataKey="value"
                                                        onMouseEnter={(_, index) => setActiveCustomerIndex(index)}
                                                        onMouseLeave={() => setActiveCustomerIndex(null)}
                                                        label={({ percent, value }) => `${value} (${(percent * 100).toFixed(0)}%)`}
                                                    >
                                                        {stats.customerStatusData.map((entry, index) => (
                                                            <Cell
                                                                key={`cell-${index}`}
                                                                fill={getStatusColor(entry.name, COLORS[index % COLORS.length])}
                                                                style={{
                                                                    opacity: activeCustomerIndex === null || activeCustomerIndex === index ? 1 : 0.3,
                                                                    transition: 'opacity 0.2s ease'
                                                                }}
                                                            />
                                                        ))}
                                                    </Pie>
                                                    <Tooltip content={<StatusChartTooltipContent unit="leads" />} />
                                                    <Legend
                                                        onClick={(e: any) => {
                                                            const index = stats.customerStatusData.findIndex(d => d.name === e.value);
                                                            setActiveCustomerIndex(index === activeCustomerIndex ? null : index);
                                                        }}
                                                        formatter={(value, entry: any) => (
                                                            <span style={{ color: activeCustomerIndex !== null && stats.customerStatusData.findIndex(d => d.name === value) !== activeCustomerIndex ? '#94a3b8' : 'inherit' }}>
                                                                {value} ({entry?.payload?.value ?? 0})
                                                            </span>
                                                        )}
                                                    />
                                                </PieChart>
                                            </ChartContainer>
                                        ) : (
                                            <div className="h-[350px] flex items-center justify-center text-muted-foreground italic">No data available for the selected filters.</div>
                                        )}
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader>
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <CardTitle className="flex items-center gap-1.5">
                                                    <span>Average Days in Status</span>
                                                    <SectionHelp content="Average days spent by leads in each pipeline status. Calculated by mapping status transition history timestamps for each lead." />
                                                </CardTitle>
                                                <CardDescription>Average time leads spend in each lifecycle status.</CardDescription>
                                            </div>
                                            <Button variant="outline" size="sm" onClick={() => handleExportChartData(stats.avgDurationByStatusData, 'avg_days_in_status')}>
                                                <Download className="h-4 w-4 mr-2" /> Export
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        {stats.avgDurationByStatusData.length > 0 ? (
                                            <ChartContainer config={{}} className="h-[350px] w-full">
                                                <BarChart data={stats.avgDurationByStatusData} layout="vertical" margin={{ left: 20 }}>
                                                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                                                    <XAxis type="number" />
                                                    <YAxis dataKey="name" type="category" width={100} fontSize={12} />
                                                    <Tooltip content={<StatusChartTooltipContent unit="days" labelFormatter={(v: any) => `${v} days avg`} />} />
                                                    <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                                                        {stats.avgDurationByStatusData.map((entry, index) => (
                                                            <Cell key={`cell-${index}`} fill={getStatusColor(entry.name, COLORS[index % COLORS.length])} />
                                                        ))}
                                                        <LabelList dataKey="value" position="right" fill="#64748b" fontSize={12} formatter={(val: number) => `${val}d`} />
                                                    </Bar>
                                                </BarChart>
                                            </ChartContainer>
                                        ) : (
                                            <div className="h-[350px] flex items-center justify-center text-muted-foreground italic">No duration data available.</div>
                                        )}
                                    </CardContent>
                                </Card>
                            </div>

                            <div id="step-outbound-charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
                                <Card className="cursor-pointer hover:bg-muted/50 transition-colors" onClick={() => setIsApptOutcomeListOpen(true)}>
                                    <CardHeader>
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <CardTitle className="flex items-center gap-1.5">
                                                    <span>Appointment Outcomes</span>
                                                    <SectionHelp content="Breakdown of appointment statuses to show the share of Completed, Cancelled, No-Show, Rescheduled, or Pending meetings." />
                                                </CardTitle>
                                                <CardDescription>Breakdown of appointment statuses. Click to view list.</CardDescription>
                                            </div>
                                            <Button variant="outline" size="sm" onClick={(e) => {
                                                e.stopPropagation();
                                                handleExportChartData(stats.appointmentOutcomeData, 'appointment_outcomes');
                                            }}>
                                                <Download className="h-4 w-4 mr-2" /> Export
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        {stats.appointmentOutcomeData.length > 0 ? (
                                            <ChartContainer config={{}} className="h-[300px] w-full">
                                                <PieChart>
                                                    <Pie
                                                        data={stats.appointmentOutcomeData}
                                                        cx="50%"
                                                        cy="50%"
                                                        innerRadius={60}
                                                        outerRadius={80}
                                                        paddingAngle={5}
                                                        dataKey="value"
                                                        label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                                                    >
                                                        {stats.appointmentOutcomeData.map((_, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                                                    </Pie>
                                                    <Tooltip />
                                                    <Legend />
                                                </PieChart>
                                            </ChartContainer>
                                        ) : (
                                            <div className="h-[300px] flex items-center justify-center text-muted-foreground italic">No appointment data available.</div>
                                        )}
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader>
                                        <div className="flex items-center justify-between">
                                            <CardTitle className="flex items-center gap-1.5">
                                                <Percent className="h-5 w-5 text-green-500" />
                                                <span>Appointment Conversion Efficiency</span>
                                                <SectionHelp content="Conversion rates of leads with scheduled appointments. Shows the progression from booked appointments to Won Customer, Quote Sent, Free Trial, or Lost status." />
                                            </CardTitle>
                                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                                [
                                                    { Metric: 'Appointment to Win', Rate: stats.apptRatios.won.toFixed(1) + '%' },
                                                    { Metric: 'Appointment to Quote', Rate: stats.apptRatios.quote.toFixed(1) + '%' },
                                                    { Metric: 'Appointment to Trial', Rate: stats.apptRatios.trial.toFixed(1) + '%' },
                                                    { Metric: 'Appointment to Lost', Rate: stats.apptRatios.lost.toFixed(1) + '%' },
                                                ],
                                                ['Metric', 'Rate'],
                                                'appointment_efficiency',
                                                (item) => [item.Metric, item.Rate]
                                            )}>
                                                <Download className="h-4 w-4 mr-2" /> Export
                                            </Button>
                                        </div>
                                        <CardDescription>Ratios based on leads with at least one appointment scheduled in the period.</CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                        <Table>
                                            <TableBody>
                                                <TableRow><TableCell className="font-medium">Appointment to Win</TableCell><TableCell className="text-right font-bold">{stats.apptRatios.won.toFixed(1)}%</TableCell></TableRow>
                                                <TableRow><TableCell className="font-medium">Appointment to Quote</TableCell><TableCell className="text-right font-bold">{stats.apptRatios.quote.toFixed(1)}%</TableCell></TableRow>
                                                <TableRow><TableCell className="font-medium">Appointment to Trial</TableCell><TableCell className="text-right font-bold">{stats.apptRatios.trial.toFixed(1)}%</TableCell></TableRow>
                                                <TableRow><TableCell className="font-medium">Appointment to Lost</TableCell><TableCell className="text-right font-bold text-destructive">{stats.apptRatios.lost.toFixed(1)}%</TableCell></TableRow>
                                            </TableBody>
                                        </Table>
                                    </CardContent>
                                </Card>
                            </div>

                            <Card className="mt-6">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <CardTitle className="flex items-center gap-1.5">
                                            <span>Account Manager Performance</span>
                                            <SectionHelp content="Breakdown of appointment outcomes (Completed, Cancelled, No Show, Rescheduled, Pending) handled by each Account Manager." />
                                        </CardTitle>
                                        <Button variant="outline" size="sm" onClick={() => handleExportChartData(stats.amPerformanceData, 'am_performance')}>
                                            <Download className="h-4 w-4 mr-2" /> Export
                                        </Button>
                                    </div>
                                    <CardDescription>Detailed outcome distribution by Account Manager.</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ScrollArea className="h-[300px]">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Account Manager</TableHead>
                                                    <TableHead className="text-right">Total</TableHead>
                                                    <TableHead className="text-right">Completed</TableHead>
                                                    <TableHead className="text-right">Cancelled</TableHead>
                                                    <TableHead className="text-right">No Show</TableHead>
                                                    <TableHead className="text-right">Rescheduled</TableHead>
                                                    <TableHead className="text-right">Pending</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {stats.amPerformanceData.map(am => (
                                                    <TableRow key={am.name}>
                                                        <TableCell className="font-medium">{am.name}</TableCell>
                                                        <TableCell className="text-right">{am.Total}</TableCell>
                                                        <TableCell className="text-right text-green-600 font-bold">{am.Completed}</TableCell>
                                                        <TableCell className="text-right">{am.Cancelled}</TableCell>
                                                        <TableCell className="text-right">{am['No Show']}</TableCell>
                                                        <TableCell className="text-right">{am.Rescheduled}</TableCell>
                                                        <TableCell className="text-right text-muted-foreground">{am.Pending}</TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </ScrollArea>
                                </CardContent>
                            </Card>
                        </>
                    )}

                </div>
            )}

            {/* Drill-down Dialogs */}
            <Dialog open={isApptListOpen} onOpenChange={(open) => { setIsApptListOpen(open); if (!open) { setApptListStatusFilter(null); setApptListBucketFilter(null); } }}>
                <DialogContent className="max-w-5xl h-[80vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div>
                                <DialogTitle>Filtered Appointments</DialogTitle>
                                <DialogDescription>Total scheduled in period: {filteredAppointments.length}</DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                filteredAppointments,
                                ['Lead Name', 'Prospect+ ID', 'Lead Status', 'Dialer', 'Account Manager', 'Date', 'Appt Status'],
                                'outbound_appointments',
                                (a) => [a.leadName, a.prospectPlusId || a.leadId || 'N/A', a.leadStatus, a.dialerAssigned || 'N/A', a.assignedTo || 'N/A', a.duedate ? safeFormat(a.duedate, 'PP') : 'N/A', a.appointmentStatus || 'Pending']
                            )}>
                                <Download className="mr-2 h-4 w-4" /> Export
                            </Button>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={filteredAppointments}
                            selectedStatus={apptListStatusFilter}
                            onSelectStatus={setApptListStatusFilter}
                            getStatus={(a) => a.leadStatus || 'New'}
                        />
                        <BucketBreakdownBar
                            items={filteredAppointments}
                            selectedBucket={apptListBucketFilter}
                            onSelectBucket={setApptListBucketFilter}
                            getBucket={(a) => (a as any).bucket || (a as any).leadBucket || (allLeads.find(l => l.id === a.leadId)?.bucket) || (allLeads.find(l => l.id === a.leadId)?.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Lead Name</TableHead>
                                        <TableHead>Lead Status</TableHead>
                                        <TableHead>Dialer</TableHead>
                                        <TableHead>Account Manager</TableHead>
                                        <TableHead>Date</TableHead>
                                        <TableHead>Appt Status</TableHead>
                                        <TableHead>Downstream Outcome</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {filteredAppointments.length > 0 ? (
                                        filteredAppointments
                                            .filter((appt) => {
                                                if (apptListStatusFilter && (appt.leadStatus || 'New') !== apptListStatusFilter) return false;
                                                if (apptListBucketFilter) {
                                                    const b = (appt as any).bucket || (appt as any).leadBucket || (allLeads.find(l => l.id === appt.leadId)?.bucket) || (allLeads.find(l => l.id === appt.leadId)?.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== apptListBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((appt) => {
                                                const leadStatus = appt.leadStatus || '';
                                                return (
                                                    <TableRow key={appt.id}>
                                                        <TableCell className="font-medium">{appt.leadName}</TableCell>
                                                        <TableCell><LeadStatusBadge status={appt.leadStatus} /></TableCell>
                                                        <TableCell>{appt.dialerAssigned || 'N/A'}</TableCell>
                                                        <TableCell>{appt.assignedTo || 'N/A'}</TableCell>
                                                        <TableCell>{safeFormat(appt.duedate, 'PP')}</TableCell>
                                                        <TableCell>
                                                            <Badge variant="outline">{appt.appointmentStatus || 'Pending'}</Badge>
                                                        </TableCell>
                                                        <TableCell>
                                                            {leadStatus === 'Won' || (leadStatus as string) === 'Signed' ? (
                                                                <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1">
                                                                    <Trophy className="h-3 w-3" /> Signed Customer
                                                                </Badge>
                                                            ) : (leadStatus === 'Trialing ShipMate' || leadStatus === 'Trialing LocalMile' || leadStatus === 'Free Trial') ? (
                                                                <Badge className="bg-blue-600 hover:bg-blue-700 text-white font-semibold gap-1">
                                                                    <Zap className="h-3 w-3" /> Trial Started
                                                                </Badge>
                                                            ) : (leadStatus === 'Quote Sent' || leadStatus === 'Quote Accepted' || leadStatus === 'Prospect Opportunity') ? (
                                                                <Badge className="bg-purple-600 hover:bg-purple-700 text-white font-semibold gap-1">
                                                                    <FileText className="h-3 w-3" /> Quote Sent
                                                                </Badge>
                                                            ) : (
                                                                <Badge variant="outline" className="text-muted-foreground font-normal">Pending</Badge>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <Button variant="ghost" size="sm" asChild>
                                                                <Link href={`/leads/${appt.leadId}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                            </Button>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                    ) : <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground italic">No appointments found.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isEngagementListOpen} onOpenChange={(open) => { setIsEngagementListOpen(open); if (!open) { setEngagementStatusFilter(null); setEngagementBucketFilter(null); } }}>
                <DialogContent className="max-w-5xl h-[80vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div>
                                <DialogTitle>Total Engagement Cohort</DialogTitle>
                                <DialogDescription>
                                    {stats.uniqueCustomersEngagedCount} Unique Customers Engaged ({stats.totalCalls} Total Calls / Connection Attempts)
                                </DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                stats.engagementLeadsList,
                                ['Company Name', 'Prospect+ ID', 'Dialer', 'Franchisee', 'Status', 'Unique Call IDs', 'Total Interactions'],
                                'total_engagement_cohort',
                                (l) => [l.companyName, l.prospectPlusId, l.dialerAssigned, l.franchisee, l.status, l.uniqueCallCount, l.totalInteractions]
                            )}>
                                <Download className="mr-2 h-4 w-4" /> Export
                            </Button>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={stats.engagementLeadsList}
                            selectedStatus={engagementStatusFilter}
                            onSelectStatus={setEngagementStatusFilter}
                            getStatus={(l) => l.status || 'New'}
                        />
                        <BucketBreakdownBar
                            items={stats.engagementLeadsList}
                            selectedBucket={engagementBucketFilter}
                            onSelectBucket={setEngagementBucketFilter}
                            getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company Name</TableHead>
                                        <TableHead>Prospect+ ID</TableHead>
                                        <TableHead>Dialer</TableHead>
                                        <TableHead>Franchisee</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead className="text-center">Attempt Progress</TableHead>
                                        <TableHead className="text-right">Unique Calls</TableHead>
                                        <TableHead className="text-right">Total Interactions</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {stats.engagementLeadsList.length > 0 ? (
                                        stats.engagementLeadsList
                                            .filter((item) => {
                                                if (engagementStatusFilter && (item.status || 'New') !== engagementStatusFilter) return false;
                                                if (engagementBucketFilter) {
                                                    const b = item.bucket || (item.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== engagementBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((item) => (
                                                <TableRow key={item.leadId}>
                                                    <TableCell className="font-medium">{item.companyName}</TableCell>
                                                    <TableCell>{item.prospectPlusId}</TableCell>
                                                    <TableCell>{item.dialerAssigned}</TableCell>
                                                    <TableCell>{item.franchisee}</TableCell>
                                                    <TableCell><LeadStatusBadge status={item.status as LeadStatus} /></TableCell>
                                                    <TableCell className="text-center"><CallAttemptBadge attempts={item.uniqueCallCount} variant="table" /></TableCell>
                                                    <TableCell className="text-right font-bold text-blue-600">{item.uniqueCallCount}</TableCell>
                                                    <TableCell className="text-right">{item.totalInteractions}</TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="sm" asChild>
                                                            <Link href={`/leads/${item.leadId}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                    ) : <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground italic">No engaged customers found in this period.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isWonListOpen} onOpenChange={(open) => { setIsWonListOpen(open); if (!open) { setWonStatusFilter(null); setWonBucketFilter(null); } }}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div>
                                <DialogTitle>Won Customers (Filtered Cohort)</DialogTitle>
                                <DialogDescription>Total signed in period: {stats.wonCount}</DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                stats.wonLeadsList,
                                ['Company Name', 'Prospect+ ID', 'Dialer', 'Franchisee'],
                                'won_customers_cohort',
                                (l) => [l.companyName, l.prospectPlusId || l.id || 'N/A', l.dialerAssigned || 'N/A', l.franchisee || 'N/A']
                            )}>
                                <Download className="mr-2 h-4 w-4" /> Export
                            </Button>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={stats.wonLeadsList}
                            selectedStatus={wonStatusFilter}
                            onSelectStatus={setWonStatusFilter}
                            getStatus={(l) => l.status || 'Won'}
                        />
                        <BucketBreakdownBar
                            items={stats.wonLeadsList}
                            selectedBucket={wonBucketFilter}
                            onSelectBucket={setWonBucketFilter}
                            getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company Name</TableHead>
                                        <TableHead>Prospect+ ID</TableHead>
                                        <TableHead>Dialer</TableHead>
                                        <TableHead>Franchisee</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {stats.wonLeadsList.length > 0 ? (
                                        stats.wonLeadsList
                                            .filter((lead) => {
                                                if (wonStatusFilter && (lead.status || 'Won') !== wonStatusFilter) return false;
                                                if (wonBucketFilter) {
                                                    const b = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== wonBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((lead) => (
                                                <TableRow key={lead.id}>
                                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                                    <TableCell>{lead.prospectPlusId || lead.id}</TableCell>
                                                    <TableCell>{lead.dialerAssigned || 'N/A'}</TableCell>
                                                    <TableCell>{lead.franchisee || 'N/A'}</TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="sm" asChild>
                                                            <Link href={lead.status === 'Won' ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                    ) : <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground italic">No won leads found in this cohort.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isQuotesListOpen} onOpenChange={(open) => { setIsQuotesListOpen(open); if (!open) { setQuotesStatusFilter(null); setQuotesBucketFilter(null); } }}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div>
                                <DialogTitle>Quotes Sent (Filtered Cohort)</DialogTitle>
                                <DialogDescription>Total quotes in period: {stats.quoteCount}</DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                stats.quoteLeadsList,
                                ['Company Name', 'Prospect+ ID', 'Dialer', 'Franchisee', 'Status'],
                                'quotes_sent_cohort',
                                (l) => [l.companyName, l.prospectPlusId || l.id || 'N/A', l.dialerAssigned || 'N/A', l.franchisee || 'N/A', l.status]
                            )}>
                                <Download className="mr-2 h-4 w-4" /> Export
                            </Button>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={stats.quoteLeadsList}
                            selectedStatus={quotesStatusFilter}
                            onSelectStatus={setQuotesStatusFilter}
                            getStatus={(l) => l.status || 'New'}
                        />
                        <BucketBreakdownBar
                            items={stats.quoteLeadsList}
                            selectedBucket={quotesBucketFilter}
                            onSelectBucket={setQuotesBucketFilter}
                            getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company Name</TableHead>
                                        <TableHead>Prospect+ ID</TableHead>
                                        <TableHead>Dialer</TableHead>
                                        <TableHead>Franchisee</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {stats.quoteLeadsList.length > 0 ? (
                                        stats.quoteLeadsList
                                            .filter((lead) => {
                                                if (quotesStatusFilter && (lead.status || 'New') !== quotesStatusFilter) return false;
                                                if (quotesBucketFilter) {
                                                    const b = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== quotesBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((lead) => (
                                                <TableRow key={lead.id}>
                                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                                    <TableCell>{lead.prospectPlusId || lead.id}</TableCell>
                                                    <TableCell>{lead.dialerAssigned || 'N/A'}</TableCell>
                                                    <TableCell>{lead.franchisee || 'N/A'}</TableCell>
                                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="sm" asChild>
                                                            <Link href={`/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                    ) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No quotes found in this cohort.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>



            <Dialog open={isFieldSourcedListOpen} onOpenChange={(open) => { setIsFieldSourcedListOpen(open); if (!open) { setFieldSourcedStatusFilter(null); setFieldSourcedBucketFilter(null); } }}>
                <DialogContent className="max-w-5xl h-[85vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div className="space-y-1">
                                <DialogTitle>Field-to-Outbound Pipeline</DialogTitle>
                                <DialogDescription>Prospects with visit notes currently in the outbound campaign ({stats.fieldSourcedCount} leads).</DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => handleExportList(
                                stats.fieldSourcedLeads,
                                ['Company', 'Prospect+ ID', 'Field Rep', 'Visit Outcome', 'Captured Date', 'Current Status', 'Outbound Dialer'],
                                'field_sourced_outbound_pipeline',
                                (l) => [
                                    l.companyName,
                                    l.prospectPlusId || l.id || 'N/A',
                                    l.visitNote?.capturedBy || 'N/A',
                                    l.visitNote?.outcome?.type || 'N/A',
                                    l.visitNote?.createdAt ? format(new Date(l.visitNote.createdAt), 'PP') : 'N/A',
                                    l.status,
                                    l.dialerAssigned || 'Unassigned'
                                ]
                            )}>
                                <Download className="mr-2 h-4 w-4" /> Export
                            </Button>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={stats.fieldSourcedLeads}
                            selectedStatus={fieldSourcedStatusFilter}
                            onSelectStatus={setFieldSourcedStatusFilter}
                            getStatus={(l) => l.status || 'New'}
                        />
                        <BucketBreakdownBar
                            items={stats.fieldSourcedLeads}
                            selectedBucket={fieldSourcedBucketFilter}
                            onSelectBucket={setFieldSourcedBucketFilter}
                            getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company</TableHead>
                                        <TableHead>Field Rep</TableHead>
                                        <TableHead>Visit Outcome</TableHead>
                                        <TableHead>Transitioned</TableHead>
                                        <TableHead>Current Status</TableHead>
                                        <TableHead>Outbound Dialer</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {stats.fieldSourcedLeads.length > 0 ? (
                                        stats.fieldSourcedLeads
                                            .filter((lead) => {
                                                if (fieldSourcedStatusFilter && (lead.status || 'New') !== fieldSourcedStatusFilter) return false;
                                                if (fieldSourcedBucketFilter) {
                                                    const b = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== fieldSourcedBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((lead) => (
                                                <TableRow key={lead.id}>
                                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center gap-2">
                                                            <User className="h-3 w-3 text-muted-foreground" />
                                                            <span>{lead.visitNote?.capturedBy || 'N/A'}</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge variant="outline" className="text-[10px]">{lead.visitNote?.outcome?.type || 'N/A'}</Badge>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-col text-xs">
                                                            <span>{lead.visitNote?.createdAt ? format(new Date(lead.visitNote.createdAt), 'PP') : 'N/A'}</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                                    <TableCell>
                                                        <div className="flex items-center gap-2">
                                                            <Phone className="h-3 w-3 text-muted-foreground" />
                                                            <span>{lead.dialerAssigned || 'Unassigned'}</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="sm" asChild>
                                                            <Link href={lead.status === 'Won' ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                    ) : (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-12 text-muted-foreground italic">
                                                No field-sourced leads found in the current outbound pipeline.
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isApptOutcomeListOpen} onOpenChange={(open) => { setIsApptOutcomeListOpen(open); if (!open) { setApptOutcomeStatusFilter(null); setApptOutcomeBucketFilter(null); } }}>
                <DialogContent className="max-w-5xl h-[85vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div className="space-y-1">
                                <DialogTitle>Filtered Appointment Outcomes</DialogTitle>
                                <DialogDescription>Lifecycle of appointments generated in the selected period.</DialogDescription>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-2 bg-muted px-3 py-1 rounded-md">
                                    <Label htmlFor="status-filter" className="text-xs font-semibold whitespace-nowrap">Status:</Label>
                                    <SearchableSelect
                                        id="status-filter"
                                        value={selectedOutcomeFilter}
                                        onValueChange={setSelectedOutcomeFilter}
                                        placeholder="All Outcomes"
                                        searchPlaceholder="Search status..."
                                        sortAlphabetically={false}
                                        triggerClassName="h-8 w-[150px] bg-white border-slate-200 text-xs"
                                    >
                                        <SearchableSelectItem value="all">All Outcomes</SearchableSelectItem>
                                        <SearchableSelectItem value="Completed">Completed</SearchableSelectItem>
                                        <SearchableSelectItem value="Pending">Pending</SearchableSelectItem>
                                        <SearchableSelectItem value="Cancelled">Cancelled</SearchableSelectItem>
                                        <SearchableSelectItem value="No Show">No Show</SearchableSelectItem>
                                        <SearchableSelectItem value="Rescheduled">Rescheduled</SearchableSelectItem>
                                    </SearchableSelect>
                                </div>
                                <Button variant="outline" size="sm" onClick={() => handleExportList(
                                    filteredSourcedAppts,
                                    ['Company', 'Prospect+ ID', 'Lead Status', 'Appt Status', 'Source (Dialer)', 'Assigned Sales Rep', 'Appt Date'],
                                    'appointment_outcomes_list',
                                    (a) => [a.leadName, a.prospectPlusId || a.leadId || 'N/A', a.leadStatus, a.appointmentStatus || 'Pending', a.dialerAssigned || 'N/A', a.assignedTo || 'N/A', a.duedate ? safeFormat(a.duedate, 'PP') : 'N/A']
                                )}>
                                    <Download className="mr-2 h-4 w-4" /> Export
                                </Button>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={filteredSourcedAppts}
                            selectedStatus={apptOutcomeStatusFilter}
                            onSelectStatus={setApptOutcomeStatusFilter}
                            getStatus={(a) => a.leadStatus || 'New'}
                        />
                        <BucketBreakdownBar
                            items={filteredSourcedAppts}
                            selectedBucket={apptOutcomeBucketFilter}
                            onSelectBucket={setApptOutcomeBucketFilter}
                            getBucket={(a) => (a as any).bucket || (a as any).leadBucket || (allLeads.find(l => l.id === a.leadId)?.bucket) || (allLeads.find(l => l.id === a.leadId)?.fieldSales ? 'field_sales' : 'outbound')}
                        />
                    </div>

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company</TableHead>
                                        <TableHead>Lead Status</TableHead>
                                        <TableHead>Appt Status</TableHead>
                                        <TableHead>Source (Dialer)</TableHead>
                                        <TableHead>Assigned Sales Rep</TableHead>
                                        <TableHead>Appt Date</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {filteredSourcedAppts.length > 0 ? (
                                        filteredSourcedAppts
                                            .filter((appt) => {
                                                if (apptOutcomeStatusFilter && (appt.leadStatus || 'New') !== apptOutcomeStatusFilter) return false;
                                                if (apptOutcomeBucketFilter) {
                                                    const b = (appt as any).bucket || (appt as any).leadBucket || (allLeads.find(l => l.id === appt.leadId)?.bucket) || (allLeads.find(l => l.id === appt.leadId)?.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== apptOutcomeBucketFilter) return false;
                                                }
                                                return true;
                                            })
                                            .map((appt) => (
                                                <TableRow key={appt.id}>
                                                    <TableCell className="font-medium">{appt.leadName}</TableCell>
                                                    <TableCell><LeadStatusBadge status={appt.leadStatus} /></TableCell>
                                                    <TableCell>
                                                        <Badge variant="outline" className={cn(
                                                            appt.appointmentStatus === 'Completed' ? 'bg-green-50 text-green-700 border-green-200' :
                                                                appt.appointmentStatus === 'Cancelled' ? 'bg-red-50 text-red-700 border-red-200' :
                                                                    appt.appointmentStatus === 'No Show' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                                                        appt.appointmentStatus === 'Rescheduled' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                                                                            'bg-blue-50 text-blue-700 border-blue-200'
                                                        )}>
                                                            {appt.appointmentStatus || 'Pending'}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell>{appt.dialerAssigned || 'N/A'}</TableCell>
                                                    <TableCell>{appt.assignedTo || 'N/A'}</TableCell>
                                                    <TableCell>{safeFormat(appt.duedate, 'PP')}</TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="sm" asChild>
                                                            <Link href={`/leads/${appt.leadId}`} target="_blank">
                                                                View Record <ExternalLink className="ml-2 h-3 w-3" />
                                                            </Link>
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))
                                    ) : (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-12 text-muted-foreground italic">
                                                No appointments found for this status.
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={!!trialDrilldown} onOpenChange={(open) => {
                if (!open) {
                    setTrialDrilldown(null);
                    setTrialDrilldownStatusFilter(null);
                    setTrialDrilldownBucketFilter(null);
                    setTrialDrilldownTriggerFilter('all');
                }
            }}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div>
                                <DialogTitle>{trialDrilldown?.title}</DialogTitle>
                                <DialogDescription>Total count: {trialDrilldown?.leads.length || 0}</DialogDescription>
                            </div>
                            {(() => {
                                const isAmHandover = trialDrilldown?.title?.toLowerCase().includes('handover') || trialDrilldown?.title?.toLowerCase().includes('moved to am');
                                return (
                                    <Button variant="outline" size="sm" onClick={() => trialDrilldown && handleExportList(
                                        trialDrilldown.leads,
                                        isAmHandover
                                            ? ['Company Name', 'Prospect+ ID', 'Status', 'Handover Trigger', 'Dialer', 'Franchisee', getLeadDisplayDateLabel(trialDrilldownStatusFilter || trialDrilldown.title)]
                                            : ['Company Name', 'Prospect+ ID', 'Status', 'Dialer', 'Franchisee', getLeadDisplayDateLabel(trialDrilldownStatusFilter || trialDrilldown.title)],
                                        trialDrilldown.title.toLowerCase().replace(/\s+/g, '_'),
                                        (l) => isAmHandover
                                            ? [l.companyName, l.prospectPlusId || l.id || 'N/A', l.status, formatAmHandoverTriggerLabel(getLeadAmHandoverTrigger(l, allActivities)), l.dialerAssigned || 'N/A', l.franchisee || 'N/A', safeFormatDate(getLeadDisplayDateValue(l))]
                                            : [l.companyName, l.prospectPlusId || l.id || 'N/A', l.status, l.dialerAssigned || 'N/A', l.franchisee || 'N/A', safeFormatDate(getLeadDisplayDateValue(l))]
                                    )}>
                                        <Download className="mr-2 h-4 w-4" /> Export
                                    </Button>
                                );
                            })()}
                        </div>
                    </DialogHeader>

                    {trialDrilldown?.leads && (
                        <div className="space-y-2 pt-1">
                            {/* Handover Trigger Filter Chips for AM Handover drilldowns */}
                            {(() => {
                                const isAmHandover = trialDrilldown?.title?.toLowerCase().includes('handover') || trialDrilldown?.title?.toLowerCase().includes('moved to am');
                                if (!isAmHandover) return null;
                                const apptCount = trialDrilldown.leads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'appointment').length;
                                const lmCount = trialDrilldown.leads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'localmile').length;
                                const manualCount = trialDrilldown.leads.filter(l => getLeadAmHandoverTrigger(l, allActivities) === 'manual').length;
                                return (
                                    <div className="flex flex-wrap items-center gap-1.5 p-2 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200/80 dark:border-slate-800 text-xs">
                                        <span className="font-semibold text-slate-700 dark:text-slate-300 mr-1">Handover Trigger:</span>
                                        <button
                                            type="button"
                                            onClick={() => setTrialDrilldownTriggerFilter('all')}
                                            className={cn(
                                                "px-2.5 py-1 rounded-full text-xs font-semibold transition-all duration-150 border",
                                                trialDrilldownTriggerFilter === 'all'
                                                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-transparent shadow-xs"
                                                    : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                                            )}
                                        >
                                            All ({trialDrilldown.leads.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTrialDrilldownTriggerFilter('appointment')}
                                            className={cn(
                                                "px-2.5 py-1 rounded-full text-xs font-semibold transition-all duration-150 border flex items-center gap-1",
                                                trialDrilldownTriggerFilter === 'appointment'
                                                    ? "bg-blue-600 text-white border-transparent shadow-xs"
                                                    : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100"
                                            )}
                                        >
                                            <span>📅 Appointment Booked</span>
                                            <span className="opacity-90">({apptCount})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTrialDrilldownTriggerFilter('localmile')}
                                            className={cn(
                                                "px-2.5 py-1 rounded-full text-xs font-semibold transition-all duration-150 border flex items-center gap-1",
                                                trialDrilldownTriggerFilter === 'localmile'
                                                    ? "bg-amber-600 text-white border-transparent shadow-xs"
                                                    : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100"
                                            )}
                                        >
                                            <span>⚡ LocalMile Trigger</span>
                                            <span className="opacity-90">({lmCount})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTrialDrilldownTriggerFilter('manual')}
                                            className={cn(
                                                "px-2.5 py-1 rounded-full text-xs font-semibold transition-all duration-150 border flex items-center gap-1",
                                                trialDrilldownTriggerFilter === 'manual'
                                                    ? "bg-slate-700 text-white border-transparent shadow-xs"
                                                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                                            )}
                                        >
                                            <span>👤 Manual Move</span>
                                            <span className="opacity-90">({manualCount})</span>
                                        </button>
                                    </div>
                                );
                            })()}

                            <StatusBreakdownBar
                                items={trialDrilldown.leads}
                                selectedStatus={trialDrilldownStatusFilter}
                                onSelectStatus={setTrialDrilldownStatusFilter}
                                getStatus={(l) => l.customerStatus || l.status || 'New'}
                            />
                            <BucketBreakdownBar
                                items={trialDrilldown.leads}
                                selectedBucket={trialDrilldownBucketFilter}
                                onSelectBucket={setTrialDrilldownBucketFilter}
                                getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                            />
                        </div>
                    )}

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Company Name</TableHead>
                                        <TableHead>Status</TableHead>
                                        {(() => {
                                            const isAmHandover = trialDrilldown?.title?.toLowerCase().includes('handover') || trialDrilldown?.title?.toLowerCase().includes('moved to am');
                                            return isAmHandover ? <TableHead>Handover Trigger</TableHead> : null;
                                        })()}
                                        <TableHead>Dialer</TableHead>
                                        <TableHead>Franchisee</TableHead>
                                        <TableHead>{getLeadDisplayDateLabel(trialDrilldownStatusFilter || trialDrilldown?.title)}</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {trialDrilldown?.leads && trialDrilldown.leads.length > 0 ? (
                                        (() => {
                                            const isAmHandover = trialDrilldown?.title?.toLowerCase().includes('handover') || trialDrilldown?.title?.toLowerCase().includes('moved to am');
                                            const filteredCohort = trialDrilldown.leads.filter((l) => {
                                                if (trialDrilldownStatusFilter && (l.customerStatus || l.status || 'New') !== trialDrilldownStatusFilter) return false;
                                                if (trialDrilldownBucketFilter) {
                                                    const b = l.bucket || (l.fieldSales ? 'field_sales' : 'outbound');
                                                    if (b !== trialDrilldownBucketFilter) return false;
                                                }
                                                if (isAmHandover && trialDrilldownTriggerFilter !== 'all') {
                                                    const trigger = getLeadAmHandoverTrigger(l, allActivities);
                                                    if (trigger !== trialDrilldownTriggerFilter) return false;
                                                }
                                                return true;
                                            });

                                            if (filteredCohort.length === 0) {
                                                return (
                                                    <TableRow>
                                                        <TableCell colSpan={isAmHandover ? 7 : 6} className="text-center py-8 text-muted-foreground italic">
                                                            No leads found in this cohort for selected filter criteria.
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            }

                                            return filteredCohort.map((lead) => {
                                                const trigger = isAmHandover ? getLeadAmHandoverTrigger(lead, allActivities) : null;
                                                return (
                                                    <TableRow key={lead.id}>
                                                        <TableCell className="font-medium">{lead.companyName}</TableCell>
                                                        <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                                        {isAmHandover && (
                                                            <TableCell>
                                                                {trigger === 'appointment' ? (
                                                                    <Badge variant="outline" className="text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/50 dark:border-blue-800 font-semibold text-[11px] whitespace-nowrap">
                                                                        📅 Appointment
                                                                    </Badge>
                                                                ) : trigger === 'localmile' ? (
                                                                    <Badge variant="outline" className="text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800 font-semibold text-[11px] whitespace-nowrap">
                                                                        ⚡ LocalMile
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge variant="outline" className="text-slate-600 bg-slate-50 border-slate-200 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-700 text-[11px] whitespace-nowrap">
                                                                        👤 Manual
                                                                    </Badge>
                                                                )}
                                                            </TableCell>
                                                        )}
                                                        <TableCell>{lead.dialerAssigned || 'N/A'}</TableCell>
                                                        <TableCell>{lead.franchisee || 'N/A'}</TableCell>
                                                        <TableCell>{safeFormatDate(getLeadDisplayDateValue(lead))}</TableCell>
                                                        <TableCell className="text-right">
                                                            <Button variant="ghost" size="sm" asChild>
                                                                <Link href={lead.status === 'Won' ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                                            </Button>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            });
                                        })()
                                    ) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No leads found in this cohort.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Incentive Tracker Pop-up Drill-down Dialog */}
            <Dialog open={!!incentiveDrillDown} onOpenChange={(open) => { if (!open) { setIncentiveDrillDown(null); setIncentiveStatusFilter(null); setIncentiveBucketFilter(null); } }}>
                <DialogContent className="max-w-5xl h-[85vh] flex flex-col overflow-hidden">
                    <DialogHeader className="flex-shrink-0">
                        <div className="flex justify-between items-center pr-8">
                            <div className="space-y-1">
                                <DialogTitle>{incentiveDrillDown?.title}</DialogTitle>
                                <DialogDescription>
                                    {incentiveDrillDown?.appts ? (
                                        <>
                                            Total records: <strong className="font-bold text-foreground">{incentiveDrillDown.appts.length}</strong> appointment bookings
                                            {` (${new Set(incentiveDrillDown.appts.map(a => a.leadId)).size} unique lead${new Set(incentiveDrillDown.appts.map(a => a.leadId)).size === 1 ? '' : 's'})`}
                                        </>
                                    ) : (
                                        <>
                                            Total records: <strong className="font-bold text-foreground">{incentiveDrillDown?.leads?.length || 0}</strong> leads
                                        </>
                                    )}
                                </DialogDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => {
                                if (incentiveDrillDown?.appts) {
                                    handleExportList(
                                        incentiveDrillDown.appts,
                                        ['Company/Lead Name', 'Prospect+ ID', 'Lead Status', 'Appt Status', 'Dialer', 'Assigned Sales Rep', 'Appt Date'],
                                        'incentive_drilldown_appts',
                                        (a) => [a.leadName, a.prospectPlusId || a.leadId || 'N/A', a.leadStatus, a.appointmentStatus || 'Pending', a.dialerAssigned || 'N/A', a.assignedTo || 'N/A', a.duedate ? safeFormat(a.duedate, 'PP') : 'N/A']
                                    );
                                } else if (incentiveDrillDown?.leads) {
                                    handleExportList(
                                        incentiveDrillDown.leads,
                                        ['Company Name', 'Prospect+ ID', 'Customer Status', 'Dialer', 'Account Manager', getLeadDisplayDateLabel(incentiveStatusFilter || incentiveDrillDown.title)],
                                        'incentive_drilldown_leads',
                                        (l) => [l.companyName || l.contactName || 'N/A', l.prospectPlusId || l.id || 'N/A', l.customerStatus || 'N/A', l.dialerAssigned || 'N/A', l.accountManagerAssigned || 'N/A', safeFormatDate(getLeadDisplayDateValue(l))]
                                    );
                                }
                            }}>
                                <Download className="mr-2 h-4 w-4" /> Export List
                            </Button>
                        </div>
                    </DialogHeader>

                    {incentiveDrillDown?.appts && (
                        <div className="space-y-1">
                            <StatusBreakdownBar
                                items={incentiveDrillDown.appts}
                                selectedStatus={incentiveStatusFilter}
                                onSelectStatus={setIncentiveStatusFilter}
                                getStatus={(a) => (a as any).leadStatus || 'New'}
                                unitLabel="appointment"
                            />
                            <BucketBreakdownBar
                                items={incentiveDrillDown.appts}
                                selectedBucket={incentiveBucketFilter}
                                onSelectBucket={setIncentiveBucketFilter}
                                getBucket={(a) => (a as any).bucket || (a as any).leadBucket || (allLeads.find(l => l.id === a.leadId)?.bucket) || (allLeads.find(l => l.id === a.leadId)?.fieldSales ? 'field_sales' : 'outbound')}
                                unitLabel="appointment"
                            />
                        </div>
                    )}
                    {incentiveDrillDown?.leads && (
                        <div className="space-y-1">
                            <StatusBreakdownBar
                                items={incentiveDrillDown.leads}
                                selectedStatus={incentiveStatusFilter}
                                onSelectStatus={setIncentiveStatusFilter}
                                getStatus={(l) => l.customerStatus || l.status || 'New'}
                            />
                            <BucketBreakdownBar
                                items={incentiveDrillDown.leads}
                                selectedBucket={incentiveBucketFilter}
                                onSelectBucket={setIncentiveBucketFilter}
                                getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'outbound')}
                            />
                        </div>
                    )}

                    <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                        <ScrollArea className="h-full">
                            {incentiveDrillDown?.appts ? (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Lead / Company Name</TableHead>
                                            <TableHead>Lead Status</TableHead>
                                            <TableHead>Appt Status</TableHead>
                                            <TableHead>Dialer</TableHead>
                                            <TableHead>Assigned Sales Rep</TableHead>
                                            <TableHead>Appt Date</TableHead>
                                            <TableHead className="text-right">Action</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {incentiveDrillDown.appts.length > 0 ? (
                                            incentiveDrillDown.appts
                                                .filter((a) => {
                                                    if (incentiveStatusFilter && ((a as any).leadStatus || 'New') !== incentiveStatusFilter) return false;
                                                    if (incentiveBucketFilter) {
                                                        const b = (a as any).bucket || (a as any).leadBucket || (allLeads.find(l => l.id === a.leadId)?.bucket) || (allLeads.find(l => l.id === a.leadId)?.fieldSales ? 'field_sales' : 'outbound');
                                                        if (b !== incentiveBucketFilter) return false;
                                                    }
                                                    return true;
                                                })
                                                .map((apptItem) => {
                                                    const appt = apptItem as any;
                                                    return (
                                                        <TableRow key={appt.id}>
                                                            <TableCell className="font-medium">{appt.leadName || 'N/A'}</TableCell>
                                                            <TableCell><LeadStatusBadge status={appt.leadStatus || 'New'} /></TableCell>
                                                            <TableCell>
                                                                <Badge variant="outline" className={cn(
                                                                    appt.appointmentStatus === 'Completed' ? 'bg-green-50 text-green-700 border-green-200' :
                                                                        appt.appointmentStatus === 'Cancelled' ? 'bg-red-50 text-red-700 border-red-200' :
                                                                            appt.appointmentStatus === 'No Show' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                                                                appt.appointmentStatus === 'Rescheduled' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                                                                                    'bg-blue-50 text-blue-700 border-blue-200'
                                                                )}>
                                                                    {appt.appointmentStatus || 'Pending'}
                                                                </Badge>
                                                            </TableCell>
                                                            <TableCell>{appt.dialerAssigned || 'N/A'}</TableCell>
                                                            <TableCell>{appt.assignedTo || 'N/A'}</TableCell>
                                                            <TableCell>{safeFormat(appt.duedate, 'PP')}</TableCell>
                                                            <TableCell className="text-right">
                                                                <Button variant="ghost" size="sm" asChild>
                                                                    <Link href={`/leads/${appt.leadId}`} target="_blank">
                                                                        View Record <ExternalLink className="ml-2 h-3 w-3" />
                                                                    </Link>
                                                                </Button>
                                                            </TableCell>
                                                        </TableRow>
                                                    );
                                                })
                                        ) : (
                                            <TableRow>
                                                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground italic">
                                                    No appointments found for this cohort.
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            ) : incentiveDrillDown?.leads ? (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Company / Lead Name</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Dialer</TableHead>
                                            <TableHead>Account Manager</TableHead>
                                            <TableHead>{getLeadDisplayDateLabel(incentiveStatusFilter || incentiveDrillDown?.title)}</TableHead>
                                            <TableHead className="text-right">Action</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {incentiveDrillDown.leads.length > 0 ? (
                                            incentiveDrillDown.leads
                                                .filter((l) => {
                                                    if (incentiveStatusFilter && (l.customerStatus || l.status || 'New') !== incentiveStatusFilter) return false;
                                                    if (incentiveBucketFilter) {
                                                        const b = l.bucket || (l.fieldSales ? 'field_sales' : 'outbound');
                                                        if (b !== incentiveBucketFilter) return false;
                                                    }
                                                    return true;
                                                })
                                                .map((leadItem) => {
                                                    const lead = leadItem as any;
                                                    return (
                                                        <TableRow key={lead.id}>
                                                            <TableCell className="font-medium">{lead.companyName || lead.contactName || 'N/A'}</TableCell>
                                                            <TableCell><LeadStatusBadge status={lead.customerStatus || lead.status || 'New'} /></TableCell>
                                                            <TableCell>{lead.dialerAssigned || 'N/A'}</TableCell>
                                                            <TableCell>{lead.accountManagerAssigned || 'N/A'}</TableCell>
                                                            <TableCell>{safeFormatDate(getLeadDisplayDateValue(lead))}</TableCell>
                                                            <TableCell className="text-right">
                                                                <Button variant="ghost" size="sm" asChild>
                                                                    <Link href={`/leads/${lead.id}`} target="_blank">
                                                                        View Record <ExternalLink className="ml-2 h-3 w-3" />
                                                                    </Link>
                                                                </Button>
                                                            </TableCell>
                                                        </TableRow>
                                                    );
                                                })
                                        ) : (
                                            <TableRow>
                                                <TableCell colSpan={6} className="text-center py-12 text-muted-foreground italic">
                                                    No leads found for this cohort.
                                                </TableCell>
                                            </TableRow>
                                        )}
                                    </TableBody>
                                </Table>
                            ) : null}
                        </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>
            <ExportRequestDialog {...exportAccess.dialogProps} />
        </div>
    );
}
