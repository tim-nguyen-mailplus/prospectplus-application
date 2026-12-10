"use client"

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePerformance } from '@/hooks/use-performance';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { collection, query, where, getDocs, collectionGroup } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Lead, UserProfile, Activity, Appointment, LeadStatus, Franchisee } from '@/lib/types';
import { buildFranchiseeLookup, buildFranchiseeFilterOptions, resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';
import { isPartnerProgramAccount } from '@/lib/special-customer-utils';
import { calculateMonthlyValue as calculateMonthlyValueUtil } from '@/lib/mrr';
import { isMarketingSpecialistRole } from '@/lib/lead-permissions';
type ExtendedAppointment = Appointment & {
    lead?: Lead;
    leadName?: string;
    leadStatus?: string;
    dialerAssigned?: string;
    discoveryData?: any;
    prospectPlusId?: string;
    duetime?: string;
};
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Phone, Mail, FileText, Calendar as CalendarIconLucide, DollarSign, Activity as ActivityIcon, Users, Building, TrendingUp, ChevronRight, ChevronDown, Filter, X, Download, ExternalLink, Search, Info, CheckCircle, AlertTriangle, MapPin, Store, Network } from 'lucide-react';
import { MultiSelectCombobox, type Option } from '../ui/multi-select-combobox';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import type { DateRange } from 'react-day-picker';
import { cn, parseDateString, isManualActivity, getLeadDisplayDateValue, getLeadDisplayDateLabel, safeFormatDate, isTestLeadOrCompany, isParentSuffixLeadOrCompany } from '@/lib/utils';
import { getAllAppointments, getAllActivities, getAllFranchisees } from '@/services/firebase';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { LeadStatusBadge } from '../lead-status-badge';
import { StatusBreakdownBar } from '@/components/status-breakdown-bar';
import { BucketBreakdownBar } from '@/components/bucket-breakdown-bar';
import { StatusOutcomeBanner } from '@/components/status-outcome-guide';
import { getLeadCampaigns, LeadCampaign } from '@/services/lead-campaigns';
import { calculatePrevMonthRealizationCohort, type ExtendedInvoice } from '@/lib/mrr-realization';
import { PrevMonthCohortWidget } from '@/components/prev-month-cohort-widget';
import { getLeadInitialBucket, calculateAmStageMetrics, calculateLeadStageDurations, normalizeStatusLabel, type AmStageMetrics } from '@/lib/lead-stage-analytics';

import { AnimatedNumber } from '@/components/ui/animated-number';

export function isSecureCashLead(lead: Lead | any): boolean {
    if (!lead) return false;
    const aType = String(lead.accountType || '').toLowerCase().trim();
    if (aType === 'secure cash' || aType === 'securecash' || aType === 'sc') return true;

    const sources = [
        lead.source,
        lead.leadSource,
        lead.customerSource,
        lead.utmSource,
        lead.campaign,
        lead.customerCampaign
    ];
    for (const s of sources) {
        if (!s) continue;
        const str = String(s).toLowerCase().trim();
        if (str === 'secure cash' || str === 'securecash' || str === 'sc' || str.includes('secure cash') || str.includes('securecash')) {
            return true;
        }
    }

    const name = String(lead.companyName || '').trim();
    if (/^\[?(?:sc|secure\s*cash)\]?\s*[-:–—\s]/i.test(name) || /^sc\b/i.test(name)) {
        return true;
    }

    return false;
}

export function isNeoPostLead(lead: Lead | any): boolean {
    if (!lead) return false;
    const aType = String(lead.accountType || '').toLowerCase().trim();
    if (aType === 'neopost' || aType === 'neo post' || aType === 'np') return true;

    const sources = [
        lead.source,
        lead.leadSource,
        lead.customerSource,
        lead.utmSource,
        lead.campaign,
        lead.customerCampaign
    ];
    for (const s of sources) {
        if (!s) continue;
        const str = String(s).toLowerCase().trim();
        if (str === 'neopost' || str === 'neo post' || str === '207048' || str === 'np' || str.includes('neopost')) {
            return true;
        }
    }

    const name = String(lead.companyName || '').trim();
    if (/^\[?(?:neopost|neo\s*post|np)\]?\s*[-:–—\s]/i.test(name)) {
        return true;
    }

    return false;
}

export function getLeadAccountType(lead: Lead): 'Secure Cash' | 'NeoPost' | 'Corporate / Multisite' | 'J2' | 'BAU' {
    if (isSecureCashLead(lead)) {
        return 'Secure Cash';
    }
    if (isNeoPostLead(lead)) {
        return 'NeoPost';
    }
    if (
        lead.accountType === 'Corporate / Multisite' ||
        lead.accountType === 'Corporate' ||
        lead.accountType === 'Multisite' ||
        lead.selectedServiceOption === 'corporate' ||
        lead.bucket === 'multisite' ||
        lead.isParentLead ||
        lead.isChildLead ||
        !!lead.parentLeadId
    ) {
        return 'Corporate / Multisite';
    }
    if (lead.accountType === 'J2') {
        return 'J2';
    }
    if (lead.accountType === 'BAU' || lead.accountType === 'Standard') {
        return 'BAU';
    }

    const isOutbound =
        lead.wasOutbound === true ||
        lead.originalBucket?.toLowerCase() === 'outbound' ||
        lead.bucket?.toLowerCase() === 'outbound' ||
        !!lead.dialerAssigned ||
        getLeadInitialBucket(lead) === 'Outbound';

    if (isOutbound) {
        return 'J2';
    }

    return 'BAU';
}

const SectionHelp = ({ content }: { content: React.ReactNode }) => (
    <Popover>
        <PopoverTrigger asChild>
            <button
                type="button"
                className="inline-flex items-center justify-center rounded-full w-4.5 h-4.5 text-muted-foreground hover:text-[#095c7b] hover:bg-[#095c7b]/10 transition-colors focus:outline-none shrink-0"
            >
                <Info className="w-3.5 h-3.5" />
            </button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-3 text-xs bg-popover text-popover-foreground border border-border shadow-md rounded-lg z-50">
            {content}
        </PopoverContent>
    </Popover>
);

const StatCard = ({ title, value, icon: Icon, description, onClick, helpContent, className }: { title: string; value: string | number | React.ReactNode; icon: React.ElementType; description?: React.ReactNode; onClick?: () => void; helpContent?: React.ReactNode; className?: string }) => (
    <Card className={cn("group relative overflow-hidden rounded-2xl border border-slate-200/80 shadow-sm transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-0.5 hover:shadow-md bg-white dark:from-slate-900 dark:to-slate-900/80", onClick && "cursor-pointer hover:border-[#095c7b]/40 active:scale-[0.99]", className)} onClick={onClick}>
        <div className="absolute top-0 left-0 right-0 h-1.5 origin-top scale-y-[0.67] group-hover:scale-y-100 bg-gradient-to-r from-[#095c7b] via-sky-500 to-[#103d39] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] opacity-90 group-hover:opacity-100" />
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 pt-4">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <span>{title}</span>
                {helpContent && <SectionHelp content={helpContent} />}
            </CardTitle>
            <div className="p-2 bg-[#095c7b]/10 rounded-xl transition-all duration-300 group-hover:scale-105 group-hover:bg-[#095c7b] group-hover:text-white text-[#095c7b]">
                <Icon className="h-4 w-4" />
            </div>
        </CardHeader>
        <CardContent className="pb-4">
            <div className="text-2xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-sky-400">
                {typeof value === 'number' ? (
                    <AnimatedNumber value={value} />
                ) : typeof value === 'string' && !isNaN(Number(value)) ? (
                    <AnimatedNumber value={Number(value)} />
                ) : (
                    value
                )}
            </div>
            {description && <p className="text-[11px] text-slate-500 mt-1 font-medium">{description}</p>}
        </CardContent>
    </Card>
);

import { format, parseISO, startOfMonth, endOfMonth, subMonths, isWithinInterval, startOfDay, endOfDay, isWeekend } from 'date-fns';
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid, Cell, ScatterChart, Scatter, ZAxis, ComposedChart, Line, LineChart, LabelList } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

interface FlatActivity {
    id: string;
    leadId: string;
    leadName: string;
    type: string;
    date: string;
    notes: string;
    author: string;
    durationMinutes: number;
    callId?: string;
}

interface SummaryGroup {
    key: string;
    totalLeads: number;
    totalValue: number;
    totalActivities: number;
    totalDurationMinutes: number;
    leads: { id: string; name: string; value: number; status: string; leadType: string; activityCount: number; durationMinutes: number; lastContacted: string | null }[];
}

interface AmResponsivenessDetail {
    leadId: string;
    companyName: string;
    assignmentDate: Date | null;
    firstActivityDate: Date | null;
    timeToInteractHours: number | null;
    hasActivity: boolean;
}

interface AmResponsivenessMetric {
    amName: string;
    totalLeads: number;
    leadsWithActivity: number;
    leadsWithoutActivity: number;
    avgTimeToInteractHours: number | null;
    leadsDetails: AmResponsivenessDetail[];
}

const parseDurationToMinutes = (durationStr?: string): number => {
    if (!durationStr) return 0;
    let minutes = 0;
    const mMatch = durationStr.match(/(\d+)\s*m/i);
    if (mMatch) minutes += parseInt(mMatch[1], 10);
    const sMatch = durationStr.match(/(\d+)\s*s/i);
    if (sMatch) minutes += parseInt(sMatch[1], 10) / 60;

    if (durationStr.includes(':')) {
        const parts = durationStr.split(':').map(Number);
        if (parts.length === 3) {
            minutes += parts[0] * 60 + parts[1] + (parts[2] || 0) / 60;
        } else if (parts.length === 2) {
            minutes += parts[0] + (parts[1] || 0) / 60;
        }
    }
    return minutes;
};

export default function AMReportsDashboard() {
    const { userProfile, loading } = useAuth();
    const exportAccess = useExportAccess('account_management_customer_success', 'Account Manager Reports');
    const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';

    const [leads, setLeads] = useState<Lead[]>([]);
    const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
    const [invoices, setInvoices] = useState<ExtendedInvoice[]>([]);
    const [isLoadingData, setIsLoadingData] = useState(true);
    const [accountManagers, setAccountManagers] = useState<UserProfile[]>([]);
    const [selectedAm, setSelectedAm] = useState<string[]>([]);
    const [selectedCompanyName, setSelectedCompanyName] = useState<string>('');
    const [allAppointments, setAllAppointments] = useState<ExtendedAppointment[]>([]);

    useEffect(() => {
        getAllFranchisees().then(setFranchisees).catch(console.error);
    }, []);

    const franchiseeLookup = useMemo(() => buildFranchiseeLookup(franchisees, leads), [franchisees, leads]);

    const { toast } = useToast();
    const [drillDownData, setDrillDownData] = useState<{ title: string; leads: Lead[] } | null>(null);
    const [drillDownStatusFilter, setDrillDownStatusFilter] = useState<string>("all");
    const [drillDownBucketFilter, setDrillDownBucketFilter] = useState<string>("all");
    const [drillDownSearchQuery, setDrillDownSearchQuery] = useState<string>("");

    const [drillDownAppointments, setDrillDownAppointments] = useState<{
        title: string;
        appointments: ExtendedAppointment[];
    } | null>(null);
    const [drillDownAppSearchQuery, setDrillDownAppSearchQuery] = useState<string>("");
    const [drillDownAppStatusFilter, setDrillDownAppStatusFilter] = useState<string>("all");
    const [drillDownAppBucketFilter, setDrillDownAppBucketFilter] = useState<string>("all");

    const handleExportAppointments = (appsToExport: ExtendedAppointment[], filename: string) => {
        if (appsToExport.length === 0) {
            toast({ title: 'No Data', description: 'The dataset is empty.' });
            return;
        }
        const grant = exportAccess.getApprovedGrant(filename);
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest(filename, `${appsToExport.length} appointments`);
            return;
        }
        const exportData = appsToExport.map(app => {
            const primaryContact = app.lead?.contacts?.find(c => c.isPrimary) || app.lead?.contacts?.[0];
            return {
                'Company Name': app.leadName || app.lead?.companyName || '',
                'Contact Name': primaryContact?.name || '',
                'Lead Status': app.lead?.customerStatus || app.lead?.status || app.leadStatus || '',
                'Appointment Status': app.appointmentStatus || '',
                'Scheduled Date': app.duedate || '',
                'Scheduled Time': app.starttime || app.duetime || '',
                'Assigned AM': app.assignedTo || ''
            };
        });
        const headers = Object.keys(exportData[0]);
        const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const csvRows = exportData.map(item => headers.map(h => escapeCsv(item[h as keyof typeof item])).join(','));
        const csvContent = [headers.join(','), ...csvRows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const filteredDrillDownAppointments = useMemo(() => {
        if (!drillDownAppointments) return [];
        let list = drillDownAppointments.appointments;
        if (drillDownAppStatusFilter !== "all") {
            list = list.filter(app => (app.lead?.customerStatus || app.lead?.status || app.leadStatus || 'New') === drillDownAppStatusFilter);
        }
        if (drillDownAppBucketFilter !== "all") {
            list = list.filter(app => {
                const b = app.lead?.bucket || (app as any).bucket || 'account_manager';
                return b === drillDownAppBucketFilter;
            });
        }
        if (drillDownAppSearchQuery.trim() !== "") {
            const queryVal = drillDownAppSearchQuery.toLowerCase();
            list = list.filter(app => {
                const leadName = app.leadName || app.lead?.companyName || '';
                const primaryContact = app.lead?.contacts?.find(c => c.isPrimary) || app.lead?.contacts?.[0];
                const contactName = primaryContact?.name || '';
                return leadName.toLowerCase().includes(queryVal) || contactName.toLowerCase().includes(queryVal);
            });
        }
        return list;
    }, [drillDownAppointments, drillDownAppSearchQuery, drillDownAppStatusFilter, drillDownAppBucketFilter]);

    const handleExportData = (leadsToExport: Lead[], filename: string) => {
        if (leadsToExport.length === 0) {
            toast({ title: 'No Data', description: 'The dataset is empty.' });
            return;
        }
        const grant = exportAccess.getApprovedGrant(filename);
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest(filename, `${leadsToExport.length} leads`);
            return;
        }
        const exportData = leadsToExport.map(l => {
            const primaryContact = l.contacts?.find(c => c.isPrimary) || l.contacts?.[0];
            return {
                'Company Name': l.companyName || '',
                'Prospect+ ID': l.prospectPlusId || l.id || '',
                'Status': l.customerStatus || l.status || '',
                'Account Manager': l.accountManagerAssigned || '',
                'Account Type': getLeadAccountType(l),
                'Franchisee': resolveFranchiseeDisplayName(l.franchisee, l, franchisees) || '',
                'Lead Type': l.leadType || '',
                'Bucket': l.bucket || '',
                [getLeadDisplayDateLabel(l)]: getLeadDisplayDateValue(l) || '',
                'Contact Name': primaryContact?.name || '',
                'Email': primaryContact?.email || '',
                'Phone': primaryContact?.phone || l.customerPhone || ''
            };
        });
        const headers = Object.keys(exportData[0]);
        const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const csvRows = exportData.map(item => headers.map(h => escapeCsv(item[h as keyof typeof item])).join(','));
        const csvContent = [headers.join(','), ...csvRows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const filteredDrillDownLeads = useMemo(() => {
        if (!drillDownData) return [];
        let list = drillDownData.leads;
        if (drillDownStatusFilter !== "all") {
            list = list.filter(l => (l.customerStatus || l.status) === drillDownStatusFilter);
        }
        if (drillDownBucketFilter !== "all") {
            list = list.filter(l => {
                const b = l.bucket || (l.fieldSales ? 'field_sales' : 'account_manager');
                return b === drillDownBucketFilter;
            });
        }
        if (drillDownSearchQuery.trim() !== "") {
            const queryVal = drillDownSearchQuery.toLowerCase();
            list = list.filter(l => {
                const primaryContact = l.contacts?.find(c => c.isPrimary) || l.contacts?.[0];
                return (
                    (l.companyName || '').toLowerCase().includes(queryVal) ||
                    (primaryContact?.name || '').toLowerCase().includes(queryVal) ||
                    (l.prospectPlusId || '').toLowerCase().includes(queryVal)
                );
            });
        }
        return list;
    }, [drillDownData, drillDownStatusFilter, drillDownBucketFilter, drillDownSearchQuery]);

    const drillDownAvailableStatuses = useMemo(() => {
        if (!drillDownData) return [];
        const statuses = new Set(drillDownData.leads.map(l => l.customerStatus || l.status).filter(Boolean));
        return Array.from(statuses) as string[];
    }, [drillDownData]);

    useEffect(() => {
        if (!drillDownData) {
            setDrillDownStatusFilter("all");
            setDrillDownSearchQuery("");
        }
    }, [drillDownData]);


    // New Filters (Pending/Draft States bound to UI controls)
    const [selectedFranchisee, setSelectedFranchisee] = useState<string[]>([]);
    const [selectedBucket, setSelectedBucket] = useState<string[]>([]);
    const [selectedLeadType, setSelectedLeadType] = useState<string[]>([]);
    const [selectedAccountType, setSelectedAccountType] = useState<string[]>([]);
    const [selectedStatus, setSelectedStatus] = useState<string[]>([]);
    const [selectedCampaign, setSelectedCampaign] = useState<string>('all');
    const [availableCampaigns, setAvailableCampaigns] = useState<LeadCampaign[]>([]);

    useEffect(() => {
        getLeadCampaigns().then(camps => setAvailableCampaigns(camps.filter(c => c.isActive))).catch(console.error);
    }, []);

    const [activityDateRange, setActivityDateRange] = useState<DateRange | undefined>({
        from: startOfMonth(new Date()),
        to: endOfMonth(new Date())
    });
    const [leadEnteredDateRange, setLeadEnteredDateRange] = useState<DateRange | undefined>(undefined);

    // Applied Filters (Used for calculations and queries)
    const [appliedAm, setAppliedAm] = useState<string[]>([]);
    const [appliedCompanyName, setAppliedCompanyName] = useState<string>('');
    const [appliedFranchisee, setAppliedFranchisee] = useState<string[]>([]);
    const [appliedBucket, setAppliedBucket] = useState<string[]>([]);
    const [appliedLeadType, setAppliedLeadType] = useState<string[]>([]);
    const [appliedAccountType, setAppliedAccountType] = useState<string[]>([]);
    const [appliedStatus, setAppliedStatus] = useState<string[]>([]);
    const [appliedCampaign, setAppliedCampaign] = useState<string>('all');
    const [includePartnerPrograms, setIncludePartnerPrograms] = useState<boolean>(false);
    const [appliedIncludePartnerPrograms, setAppliedIncludePartnerPrograms] = useState<boolean>(false);
    const [appliedActivityDateRange, setAppliedActivityDateRange] = useState<DateRange | undefined>({
        from: startOfMonth(new Date()),
        to: endOfMonth(new Date())
    });
    const [appliedLeadEnteredDateRange, setAppliedLeadEnteredDateRange] = useState<DateRange | undefined>(undefined);

    const hasUnappliedFilters = useMemo(() => {
        return selectedCompanyName !== appliedCompanyName ||
            JSON.stringify(selectedAm) !== JSON.stringify(appliedAm) ||
            JSON.stringify(selectedFranchisee) !== JSON.stringify(appliedFranchisee) ||
            JSON.stringify(selectedBucket) !== JSON.stringify(appliedBucket) ||
            JSON.stringify(selectedLeadType) !== JSON.stringify(appliedLeadType) ||
            JSON.stringify(selectedAccountType) !== JSON.stringify(appliedAccountType) ||
            JSON.stringify(selectedStatus) !== JSON.stringify(appliedStatus) ||
            selectedCampaign !== appliedCampaign ||
            includePartnerPrograms !== appliedIncludePartnerPrograms ||
            activityDateRange?.from?.getTime() !== appliedActivityDateRange?.from?.getTime() ||
            activityDateRange?.to?.getTime() !== appliedActivityDateRange?.to?.getTime() ||
            leadEnteredDateRange?.from?.getTime() !== appliedLeadEnteredDateRange?.from?.getTime() ||
            leadEnteredDateRange?.to?.getTime() !== appliedLeadEnteredDateRange?.to?.getTime();
    }, [
        selectedCompanyName, appliedCompanyName,
        selectedAm, appliedAm,
        selectedFranchisee, appliedFranchisee,
        selectedBucket, appliedBucket,
        selectedLeadType, appliedLeadType,
        selectedAccountType, appliedAccountType,
        selectedStatus, appliedStatus,
        selectedCampaign, appliedCampaign,
        includePartnerPrograms, appliedIncludePartnerPrograms,
        activityDateRange, appliedActivityDateRange,
        leadEnteredDateRange, appliedLeadEnteredDateRange
    ]);

    const applyFilters = () => {
        setAppliedCompanyName(selectedCompanyName);
        setAppliedAm(selectedAm);
        setAppliedFranchisee(selectedFranchisee);
        setAppliedBucket(selectedBucket);
        setAppliedLeadType(selectedLeadType);
        setAppliedAccountType(selectedAccountType);
        setAppliedStatus(selectedStatus);
        setAppliedCampaign(selectedCampaign);
        setAppliedIncludePartnerPrograms(includePartnerPrograms);
        setAppliedActivityDateRange(activityDateRange);
        setAppliedLeadEnteredDateRange(leadEnteredDateRange);
    };

    // UI State for Summary Tabs and Expandable Rows
    const [summaryTab, setSummaryTab] = useState<'am' | 'status' | 'franchisee'>('am');
    const { setLoadTime, setPageName, setIsCustom } = usePerformance();

    useEffect(() => {
        setIsCustom(true);
        setPageName("AM Reporting");
    }, [setIsCustom, setPageName]);

    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [expandedAuthors, setExpandedAuthors] = useState<Record<string, boolean>>({});
    const [expandedLeads, setExpandedLeads] = useState<Record<string, boolean>>({});
    const [expandedAmResponsiveness, setExpandedAmResponsiveness] = useState<Record<string, boolean>>({});

    const toggleAuthor = (author: string) => {
        setExpandedAuthors(prev => ({ ...prev, [author]: !prev[author] }));
    };

    const toggleLead = (leadKey: string) => {
        setExpandedLeads(prev => ({ ...prev, [leadKey]: !prev[leadKey] }));
    };

    const toggleAmResponsiveness = (amName: string) => {
        setExpandedAmResponsiveness(prev => ({ ...prev, [amName]: !prev[amName] }));
    };

    const isAdmin = userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Sales Manager' || isMarketingSpecialistRole(userProfile);
    const isAm = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';

    const getAmName = (am: UserProfile) => {
        return am.displayName || [am.firstName, am.lastName].filter(Boolean).join(' ') || am.email || am.uid;
    };

    const loggedInAmName = userProfile ? getAmName(userProfile as UserProfile) : '';

    // Fetch Account Managers for dropdown (for admin and AM)
    useEffect(() => {
        async function fetchAMs() {
            if (!isAdmin && !isAm) return;
            try {
                const usersRef = collection(firestore, 'users');
                const q1 = query(usersRef, where('assignedRoles', 'array-contains', 'Account Managers'));
                const q2 = query(usersRef, where('assignedRoles', 'array-contains', 'Account Manager'));
                const q3 = query(usersRef, where('assignedRoles', 'array-contains', 'account managers'));

                const [snap1, snap2, snap3] = await Promise.all([
                    getDocs(q1),
                    getDocs(q2),
                    getDocs(q3)
                ]);

                const amMap = new Map<string, UserProfile>();
                [snap1, snap2, snap3].forEach(snap => {
                    snap.docs.forEach(doc => {
                        amMap.set(doc.id, { uid: doc.id, ...doc.data() } as UserProfile);
                    });
                });

                setAccountManagers(Array.from(amMap.values()));
            } catch (error) {
                console.error("Failed to fetch account managers", error);
            }
        }
        if (isAdmin || isAm) fetchAMs();
    }, [isAdmin, isAm]);

    useEffect(() => {
        if (loading || accountManagers.length === 0) return;
        if (!isAdmin && !isAm) {
            setIsLoadingData(false);
            return;
        }

        async function fetchPipeline() {
            setIsLoadingData(true);
            console.time("AM Reporting - Load Time");
            const startTimePerf = performance.now();
            try {
                const leadsRef = collection(firestore, 'leads');
                const companiesRef = collection(firestore, 'companies');
                const buckets = ['account_manager', 'inbound', 'customer_success', 'marketing', 'nurture', 'multisite', 'secure_cash', 'neopost', 'iron_mountain', 'dashback'];

                const qLeads = query(leadsRef, where('bucket', 'in', buckets));
                const qCompanies = query(companiesRef);

                // Build a date-filtered query for the activity collection group
                let activitiesQuery;
                if (appliedActivityDateRange?.from) {
                    const fromDateStr = startOfDay(appliedActivityDateRange.from).toISOString();
                    if (appliedActivityDateRange.to) {
                        const toDateStr = endOfDay(appliedActivityDateRange.to).toISOString();
                        activitiesQuery = query(
                            collectionGroup(firestore, 'activity'),
                            where('date', '>=', fromDateStr),
                            where('date', '<=', toDateStr)
                        );
                    } else {
                        activitiesQuery = query(
                            collectionGroup(firestore, 'activity'),
                            where('date', '>=', fromDateStr)
                        );
                    }
                } else {
                    const threeMonthsAgo = new Date();
                    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
                    activitiesQuery = query(
                        collectionGroup(firestore, 'activity'),
                        where('date', '>=', threeMonthsAgo.toISOString())
                    );
                }

                const fromDateStr = appliedActivityDateRange?.from ? startOfDay(appliedActivityDateRange.from).toISOString() : undefined;
                const toDateStr = appliedActivityDateRange?.to ? endOfDay(appliedActivityDateRange.to).toISOString() : undefined;

                const [snapLeads, snapCompanies, activitiesSnap, fetchedAppointments, invoicesSnap, scfsSnap] = await Promise.all([
                    getDocs(qLeads),
                    getDocs(qCompanies),
                    getDocs(activitiesQuery),
                    getAllAppointments(fromDateStr, toDateStr),
                    getDocs(collectionGroup(firestore, 'invoices')).catch(err => {
                        console.warn("Failed to fetch invoices for cohort realization:", err);
                        return { docs: [] };
                    }),
                    getDocs(collectionGroup(firestore, 'scfs')).catch(err => {
                        console.warn("Failed to fetch scfs for cohort realization:", err);
                        return { docs: [] };
                    })
                ]);

                const fetchedInvoices: ExtendedInvoice[] = invoicesSnap.docs.map(doc => ({
                    id: doc.id,
                    parentId: doc.ref.parent?.parent?.id,
                    ...doc.data()
                } as ExtendedInvoice));
                setInvoices(fetchedInvoices);

                const rawCompanies = snapCompanies.docs
                    .map(doc => {
                        const data = doc.data();
                        return {
                            id: doc.id,
                            ...data,
                            isCompany: true,
                            customerStatus: data.customerStatus || data.status || 'Signed',
                            status: data.status || data.customerStatus || 'Signed'
                        } as unknown as Lead;
                    })
                    .filter(c => !isTestLeadOrCompany(c) && !isParentSuffixLeadOrCompany(c));

                const companyIds = new Set(rawCompanies.map(c => c.id));

                const rawLeads = snapLeads.docs
                    .filter(doc => !companyIds.has(doc.id))
                    .map(doc => ({ id: doc.id, ...doc.data() } as Lead))
                    .filter(l => !isTestLeadOrCompany(l) && !isParentSuffixLeadOrCompany(l));

                const fetchedLeads = [...rawLeads, ...rawCompanies];

                // Attach scfs subcollection documents to fetchedLeads
                if (scfsSnap && scfsSnap.docs && scfsSnap.docs.length > 0) {
                    const scfsByParentMap = new Map<string, any[]>();
                    scfsSnap.docs.forEach(doc => {
                        const parentId = doc.ref.parent?.parent?.id;
                        if (parentId) {
                            const existing = scfsByParentMap.get(parentId) || [];
                            existing.push({ id: doc.id, ...doc.data() });
                            scfsByParentMap.set(parentId, existing);
                        }
                    });

                    fetchedLeads.forEach(lead => {
                        const parentScfs = scfsByParentMap.get(lead.id);
                        if (parentScfs && parentScfs.length > 0) {
                            (lead as any).scfs = parentScfs;
                        }
                    });
                }

                // Extract and map activities (excluding automated, CSV uploads, and Data Management status changes)
                const activities = activitiesSnap.docs.map(doc => {
                    const data = doc.data() as Activity;
                    return {
                        ...data,
                        id: doc.id,
                        leadId: doc.ref.parent.parent!.id
                    };
                }).filter(act => isManualActivity(act));

                // Map activities to their respective leads
                const activitiesMap: Record<string, Activity[]> = {};
                activities.forEach(act => {
                    if (!activitiesMap[act.leadId]) {
                        activitiesMap[act.leadId] = [];
                    }
                    const { leadId, ...activityData } = act;
                    activitiesMap[act.leadId].push(activityData as Activity);
                });

                const leadsWithActivities = fetchedLeads.map(l => ({
                    ...l,
                    activity: activitiesMap[l.id] || []
                }));

                const amNames = accountManagers.map(am => getAmName(am));

                const filteredLeads = leadsWithActivities.filter(l => {
                    if (isTestLeadOrCompany(l)) return false;
                    if (isParentSuffixLeadOrCompany(l)) return false;
                    const isDirectlyAm = l.bucket === 'account_manager' || l.bucket === 'inbound' || l.bucket === 'multisite';
                    const wasInAm = l.bucketHistory?.some(bh => bh.oldBucket === 'account_manager' || bh.oldBucket === 'inbound' || bh.oldBucket === 'multisite');
                    const hasAnyAmActivity = l.activity?.some(act => amNames.includes(act.author || ''));

                    const qualifiesForAmReport = isDirectlyAm || wasInAm || hasAnyAmActivity || isPartnerProgramAccount(l);
                    return qualifiesForAmReport;
                });

                setLeads(filteredLeads);
                setAllAppointments(fetchedAppointments);
            } catch (error) {
                console.error("Error fetching pipeline leads", error);
            } finally {
                setIsLoadingData(false);
                console.timeEnd("AM Reporting - Load Time");
                setLoadTime(Math.round(performance.now() - startTimePerf));
            }
        }

        fetchPipeline();
    }, [loading, isAm, isAdmin, accountManagers, appliedActivityDateRange]);

    const isSignedStatus = (status?: string): boolean => {
        if (!status) return false;
        const s = status.trim().toLowerCase();
        return s === 'signed' || s === 'won' || s === 'customer' || s === 'signed customer';
    };

    const isSignedLead = (lead: Lead): boolean => {
        if ((lead as any).isCompany) return true;
        if (lead.signedUpAt || (lead as any).signedDate || (lead as any).signedAt) return true;
        const status = lead.customerStatus || lead.status;
        return isSignedStatus(status);
    };

    const isSignedUpInDateRange = (
        lead: Lead,
        dateRange?: DateRange
    ): boolean => {
        if (!dateRange?.from) return true;

        const fromDate = startOfDay(dateRange.from);
        const toDate = dateRange.to ? endOfDay(dateRange.to) : endOfDay(dateRange.from);

        // 1. Check explicit signedUpAt / signedDate / signedAt / scfAcceptedAt / acceptedAt
        const rawSignedDate = lead.signedUpAt || (lead as any).signedDate || (lead as any).signedAt || (lead as any).scfAcceptedAt || (lead as any).acceptedAt;
        if (rawSignedDate) {
            const parsedSigned = parseDateString(rawSignedDate);
            if (parsedSigned && !isNaN(parsedSigned.getTime())) {
                return parsedSigned >= fromDate && parsedSigned <= toDate;
            }
        }

        // 2. Check for an explicit sign-up activity (notes matching status change to Won/Signed or SCF Signed) within dateRange
        if (lead.activity && lead.activity.length > 0) {
            const signedActivity = lead.activity.find(act => {
                const notes = act.notes || '';
                const isSignNote = /Status changed to (Won|Signed)/i.test(notes) ||
                    /Signed customer|Converted to Signed|Contract Signed|SCF Signed|SCF Accepted/i.test(notes);
                if (!isSignNote) return false;
                const parsedActDate = parseDateString(act.date);
                return parsedActDate && !isNaN(parsedActDate.getTime()) && parsedActDate >= fromDate && parsedActDate <= toDate;
            });
            if (signedActivity) return true;
        }

        // 3. Fallback check: ONLY if NO explicit signedUpAt timestamp exists on the document AND NO sign-up activity exists on the lead,
        // check if dateLeadEntered / createdAt falls in range.
        if (!rawSignedDate) {
            const rawCreatedDate = lead.dateLeadEntered || (lead as any).createdAt || (lead as any).created;
            if (rawCreatedDate) {
                const parsedCreated = parseDateString(rawCreatedDate);
                if (parsedCreated && !isNaN(parsedCreated.getTime())) {
                    return parsedCreated >= fromDate && parsedCreated <= toDate;
                }
            }
        }

        return false;
    };

    const calculateRawLeadValue = (lead: Lead): number => {
        return calculateMonthlyValueUtil(lead, true);
    };

    // Value Calculation Logic (Pipeline MRR excludes Signed leads)
    const calculateMonthlyValue = (lead: Lead) => {
        if (isSignedLead(lead)) {
            return 0; // Exclude Signed from active Pipeline MRR
        }
        const applicableStatuses = ['Quote Sent', 'LocalMile Opportunity', 'LocalMile Pending', 'Trialing LocalMile', 'Free Trial', 'Trialing ShipMate'];
        const currentStatus = lead.customerStatus || lead.status;

        if (!applicableStatuses.includes(currentStatus || '')) {
            return 0;
        }

        return calculateRawLeadValue(lead);
    };

    // Filter activities by date range
    const isActivityDateInRange = (dateStr: string) => {
        if (!appliedActivityDateRange?.from) return true;
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return false;
        const fromDate = startOfDay(appliedActivityDateRange.from);
        const toDate = appliedActivityDateRange.to ? endOfDay(appliedActivityDateRange.to) : endOfDay(appliedActivityDateRange.from);
        return date >= fromDate && date <= toDate;
    };

    const uniqueFranchisees = useMemo(() => Array.from(new Set(leads.map(l => l.franchisee).filter(Boolean))), [leads]);
    const STANDARD_AM_BUCKETS = appliedIncludePartnerPrograms
        ? ['account_manager', 'inbound', 'multisite', 'customer_success', 'marketing', 'nurture', 'secure_cash', 'neopost', 'iron_mountain', 'dashback']
        : ['account_manager', 'inbound', 'multisite', 'customer_success', 'marketing', 'nurture'];
    const uniqueBuckets = useMemo(() => Array.from(new Set([...STANDARD_AM_BUCKETS, ...leads.map(l => l.bucket).filter(Boolean)])), [leads]);
    const uniqueLeadTypes = useMemo(() => Array.from(new Set(leads.map(l => l.leadType || 'Unknown'))), [leads]);
    const uniqueStatuses = useMemo(() => Array.from(new Set(leads.map(l => l.customerStatus || l.status).filter(Boolean))), [leads]);

    const displayedLeads = useMemo(() => {
        const query = appliedCompanyName.trim().toLowerCase();
        return leads.filter(lead => {
            if (isTestLeadOrCompany(lead)) return false;
            if (isParentSuffixLeadOrCompany(lead)) return false;
            if (!appliedIncludePartnerPrograms && isPartnerProgramAccount(lead)) return false;

            if (query) {
                const compName = (lead.companyName || '').toLowerCase();
                const pId = (lead.prospectPlusId || '').toLowerCase();
                const leadId = (lead.id || '').toLowerCase();
                if (!compName.includes(query) && !pId.includes(query) && !leadId.includes(query)) {
                    return false;
                }
            }

            if (appliedAm.length > 0) {
                const rep = (lead as any).assignedUser || lead.accountManagerAssigned || (lead as any).amAssigned || (lead as any).userInCharge || lead.dialerAssigned || '';
                const matchRep = appliedAm.some(target => target.toLowerCase() === rep.toLowerCase());
                const matchAct = lead.activity?.some(act => appliedAm.some(target => target.toLowerCase() === (act.author || '').toLowerCase()));
                if (!matchRep && !matchAct) return false;
            }

            if (appliedFranchisee.length > 0 && !franchiseeLookup.matchesFilter(lead, appliedFranchisee)) return false;
            if (appliedBucket.length > 0 && lead.bucket && !appliedBucket.includes(lead.bucket)) return false;
            if (appliedLeadType.length > 0 && (lead.leadType || 'Unknown') && !appliedLeadType.includes(lead.leadType || 'Unknown')) return false;
            if (appliedAccountType.length > 0 && !appliedAccountType.includes(getLeadAccountType(lead))) return false;

            if (appliedCampaign !== 'all' && (lead.campaign || (lead as any).customerCampaign) !== appliedCampaign) return false;

            const status = isSignedLead(lead) ? 'Signed' : (lead.customerStatus || lead.status);
            if (appliedStatus.length > 0 && status && !appliedStatus.includes(status)) return false;

            if (appliedLeadEnteredDateRange?.from) {
                const enteredDate = parseDateString(lead.dateLeadEntered);

                if (!enteredDate || isNaN(enteredDate.getTime())) return false;

                const fromDate = startOfDay(appliedLeadEnteredDateRange.from);
                const toDate = appliedLeadEnteredDateRange.to ? endOfDay(appliedLeadEnteredDateRange.to) : endOfDay(appliedLeadEnteredDateRange.from);
                if (enteredDate < fromDate || enteredDate > toDate) return false;
            }

            if (appliedActivityDateRange?.from) {
                const amNames = accountManagers.map(am => getAmName(am));
                const hasActivityInRange = lead.activity?.some(act => {
                    const author = act.author || '';
                    if (!amNames.includes(author)) return false;
                    if (appliedAm.length > 0 && !appliedAm.some(target => target.toLowerCase() === author.toLowerCase())) return false;
                    return isActivityDateInRange(act.date);
                });
                if (!hasActivityInRange) return false;
            }

            return true;
        });
    }, [leads, appliedCompanyName, appliedAm, appliedFranchisee, franchiseeLookup, appliedBucket, appliedLeadType, appliedAccountType, appliedStatus, appliedLeadEnteredDateRange, appliedActivityDateRange, accountManagers, appliedIncludePartnerPrograms]);

    const amStageAnalytics = useMemo(() => {
        const amFilter = appliedAm.length === 1 ? appliedAm[0] : 'all';
        return calculateAmStageMetrics(displayedLeads, accountManagers, amFilter);
    }, [displayedLeads, accountManagers, appliedAm]);

    const amFilteredLeads = useMemo(() => {
        const query = appliedCompanyName.trim().toLowerCase();
        return leads.filter(lead => {
            if (!appliedIncludePartnerPrograms && isPartnerProgramAccount(lead)) return false;
            if (query) {
                const compName = (lead.companyName || '').toLowerCase();
                const pId = (lead.prospectPlusId || '').toLowerCase();
                const leadId = (lead.id || '').toLowerCase();
                if (!compName.includes(query) && !pId.includes(query) && !leadId.includes(query)) {
                    return false;
                }
            }

            if (appliedFranchisee.length > 0 && !franchiseeLookup.matchesFilter(lead, appliedFranchisee)) return false;
            if (appliedBucket.length > 0 && lead.bucket && !appliedBucket.includes(lead.bucket)) return false;
            if (appliedLeadType.length > 0 && (lead.leadType || 'Unknown') && !appliedLeadType.includes(lead.leadType || 'Unknown')) return false;
            if (appliedAccountType.length > 0 && !appliedAccountType.includes(getLeadAccountType(lead))) return false;
            if (appliedCampaign !== 'all' && (lead.campaign || (lead as any).customerCampaign) !== appliedCampaign) return false;

            const status = isSignedLead(lead) ? 'Signed' : (lead.customerStatus || lead.status);
            if (appliedStatus.length > 0 && status && !appliedStatus.includes(status)) return false;

            if (appliedAm.length > 0) {
                const rep = (lead as any).assignedUser || lead.accountManagerAssigned || (lead as any).amAssigned || (lead as any).userInCharge || lead.dialerAssigned || '';
                const matchRep = appliedAm.some(target => target.toLowerCase() === rep.toLowerCase());
                const matchAct = lead.activity?.some(act => appliedAm.some(target => target.toLowerCase() === (act.author || '').toLowerCase()));
                if (!matchRep && !matchAct) return false;
            }

            return true;
        });
    }, [leads, appliedCompanyName, appliedFranchisee, franchiseeLookup, appliedBucket, appliedLeadType, appliedAccountType, appliedCampaign, appliedStatus, appliedAm, appliedIncludePartnerPrograms]);

    const prevMonthSummary = useMemo(() => {
        return calculatePrevMonthRealizationCohort(amFilteredLeads, invoices, appliedActivityDateRange || appliedLeadEnteredDateRange);
    }, [amFilteredLeads, invoices, appliedActivityDateRange, appliedLeadEnteredDateRange]);

    const appointmentMetrics = useMemo(() => {
        const query = appliedCompanyName.trim().toLowerCase();
        const baseFilteredLeadIds = new Set(
            leads.filter(lead => {
                if (!appliedIncludePartnerPrograms && isPartnerProgramAccount(lead)) return false;
                if (query) {
                    const compName = (lead.companyName || '').toLowerCase();
                    const pId = (lead.prospectPlusId || '').toLowerCase();
                    const leadId = (lead.id || '').toLowerCase();
                    if (!compName.includes(query) && !pId.includes(query) && !leadId.includes(query)) {
                        return false;
                    }
                }
                if (appliedFranchisee.length > 0 && !franchiseeLookup.matchesFilter(lead, appliedFranchisee)) return false;
                if (appliedBucket.length > 0 && lead.bucket && !appliedBucket.includes(lead.bucket)) return false;
                if (appliedLeadType.length > 0 && (lead.leadType || 'Unknown') && !appliedLeadType.includes(lead.leadType || 'Unknown')) return false;
                if (appliedAccountType.length > 0 && !appliedAccountType.includes(getLeadAccountType(lead))) return false;

                const status = isSignedLead(lead) ? 'Signed' : (lead.customerStatus || lead.status);
                if (appliedStatus.length > 0 && status && !appliedStatus.includes(status)) return false;

                if (appliedLeadEnteredDateRange?.from) {
                    const enteredDate = parseDateString(lead.dateLeadEntered);
                    if (!enteredDate || isNaN(enteredDate.getTime())) return false;
                    const fromDate = startOfDay(appliedLeadEnteredDateRange.from);
                    const toDate = appliedLeadEnteredDateRange.to ? endOfDay(appliedLeadEnteredDateRange.to) : endOfDay(appliedLeadEnteredDateRange.from);
                    if (enteredDate < fromDate || enteredDate > toDate) return false;
                }
                return true;
            }).map(l => l.id)
        );

        const relevantAppointments = allAppointments.filter(app => {
            if (!baseFilteredLeadIds.has(app.leadId)) return false;

            if (appliedAm.length > 0) {
                const appAm = app.assignedTo || app.dialerAssigned || app.amName;
                const lead = leads.find(l => l.id === app.leadId);
                const leadAm = lead?.accountManagerAssigned;
                const matchesAppAm = appAm && appliedAm.some(target => target.toLowerCase() === appAm.toLowerCase());
                const matchesLeadAm = leadAm && appliedAm.some(target => target.toLowerCase() === leadAm.toLowerCase());
                if (!matchesAppAm && !matchesLeadAm) {
                    return false;
                }
            }

            if (appliedActivityDateRange?.from) {
                const appDateStr = app.date || app.duedate || app.appointmentDate;
                if (!appDateStr) return false;
                const appDate = new Date(appDateStr);
                if (isNaN(appDate.getTime())) return false;
                const fromDate = startOfDay(appliedActivityDateRange.from);
                const toDate = appliedActivityDateRange.to ? endOfDay(appliedActivityDateRange.to) : endOfDay(appliedActivityDateRange.from);
                return appDate >= fromDate && appDate <= toDate;
            }

            return true;
        });

        let scheduled = 0;
        let cancelled = 0;
        let rescheduled = 0;
        let completed = 0;
        let noShow = 0;
        const perAm: Record<string, number> = {};
        const perLead: Record<string, number> = {};
        const byWeekCreated: Record<string, number> = {};
        const byDateScheduled: Record<string, number> = {};
        const byDateCreated: Record<string, number> = {};

        relevantAppointments.forEach(app => {
            const status = app.appointmentStatus || 'Pending';
            if (status === 'Pending') scheduled++;
            else if (status === 'Cancelled') cancelled++;
            else if (status === 'Rescheduled') rescheduled++;
            else if (status === 'Completed') completed++;
            else if (status === 'No Show') noShow++;

            const am = app.assignedTo || app.dialerAssigned || app.amName || 'Unknown AM';
            perAm[am] = (perAm[am] || 0) + 1;

            const leadName = leads.find(l => l.id === app.leadId)?.companyName || 'Unknown Lead';
            perLead[leadName] = (perLead[leadName] || 0) + 1;

            const rawDateScheduled = app.date || app.duedate || app.appointmentDate;
            const dateScheduled = rawDateScheduled ? rawDateScheduled.split('T')[0] : null;
            if (dateScheduled) {
                byDateScheduled[dateScheduled] = (byDateScheduled[dateScheduled] || 0) + 1;
            }

            if (app.createdAt) {
                const dateCreated = app.createdAt.split('T')[0];
                byDateCreated[dateCreated] = (byDateCreated[dateCreated] || 0) + 1;

                const weekDate = new Date(dateCreated);
                if (!isNaN(weekDate.getTime())) {
                    weekDate.setUTCDate(weekDate.getUTCDate() - weekDate.getUTCDay());
                    const weekStr = weekDate.toISOString().split('T')[0];
                    byWeekCreated[weekStr] = (byWeekCreated[weekStr] || 0) + 1;
                }
            } else {
                const fallbackDate = app.date || app.duedate || app.appointmentDate;
                if (fallbackDate) {
                    const weekDate = new Date(fallbackDate);
                    if (!isNaN(weekDate.getTime())) {
                        weekDate.setUTCDate(weekDate.getUTCDate() - weekDate.getUTCDay());
                        const weekStr = weekDate.toISOString().split('T')[0];
                        byWeekCreated[weekStr] = (byWeekCreated[weekStr] || 0) + 1;
                        byDateCreated[fallbackDate.split('T')[0]] = (byDateCreated[fallbackDate.split('T')[0]] || 0) + 1;
                    }
                }
            }
        });

        const todayStart = startOfDay(new Date());
        const overduePending = relevantAppointments.filter(app => {
            const status = app.appointmentStatus || 'Pending';
            if (status !== 'Pending') return false;
            const appDateStr = app.date || app.duedate || app.appointmentDate || app.starttime;
            if (!appDateStr) return false;
            const appDate = parseDateString(appDateStr);
            return appDate ? appDate < todayStart : false;
        });

        return {
            scheduled, cancelled, rescheduled, completed, noShow, overduePending,
            relevantAppointments,
            perAm: Object.entries(perAm).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
            perLead: Object.entries(perLead).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
            byWeekCreated: Object.entries(byWeekCreated).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
            byDateScheduled: Object.entries(byDateScheduled).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
            byDateCreated: Object.entries(byDateCreated).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
        };
    }, [allAppointments, leads, appliedCompanyName, appliedFranchisee, franchiseeLookup, appliedBucket, appliedLeadType, appliedStatus, appliedLeadEnteredDateRange, appliedActivityDateRange, appliedAm, accountManagers, appliedIncludePartnerPrograms]);

    const normalizeAuthorName = (authorName: string, amNames: string[]) => {
        if (!authorName) return 'System';
        let name = authorName.trim();
        if (name.toLowerCase() === 'leeroy russell') {
            name = 'Lee Russell';
        }
        if (amNames.includes(name)) return name;
        // Fallback match on first and last name if present
        const matched = amNames.find(am => am.toLowerCase() === name.toLowerCase());
        return matched || name;
    };

    // Process Activities
    const allActivities = useMemo(() => {
        const activities: FlatActivity[] = [];
        const amNames = accountManagers.map(am => getAmName(am));

        displayedLeads.forEach(lead => {
            if (lead.activity) {
                lead.activity.forEach(act => {
                    const rawAuthor = act.author || 'System';
                    const author = normalizeAuthorName(rawAuthor, amNames);

                    // Ensure the activity is authored by an AM
                    if (!amNames.includes(author)) return;

                    // If AM filter is applied, only include their activities
                    if (appliedAm.length > 0 && !appliedAm.some(target => target.toLowerCase() === author.toLowerCase())) return;

                    if (isActivityDateInRange(act.date)) {
                        activities.push({
                            id: act.id,
                            leadId: lead.id,
                            leadName: lead.companyName,
                            type: act.type,
                            date: act.date,
                            notes: act.notes,
                            author: author,
                            durationMinutes: parseDurationToMinutes(act.duration),
                            callId: act.callId
                        });
                    }
                });
            }
        });
        return activities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }, [displayedLeads, appliedActivityDateRange, appliedAm, accountManagers]);

    const groupedActivities = useMemo(() => {
        const authorGroups: Record<string, Record<string, { leadId: string; leadName: string; activities: FlatActivity[] }>> = {};

        allActivities.forEach(act => {
            const author = act.author || 'Unknown Author';
            const leadId = act.leadId;
            const leadName = act.leadName || 'Unknown Lead';

            if (!authorGroups[author]) {
                authorGroups[author] = {};
            }
            if (!authorGroups[author][leadId]) {
                authorGroups[author][leadId] = {
                    leadId,
                    leadName,
                    activities: []
                };
            }
            authorGroups[author][leadId].activities.push(act);
        });

        return Object.entries(authorGroups).map(([authorName, leadsMap]) => {
            const leads = Object.values(leadsMap).map(leadItem => {
                const sortedActs = [...leadItem.activities].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                return {
                    ...leadItem,
                    activities: sortedActs,
                    latestActivityDate: sortedActs[0]?.date || ''
                };
            }).sort((a, b) => new Date(b.latestActivityDate).getTime() - new Date(a.latestActivityDate).getTime());

            const totalCount = leads.reduce((sum, l) => sum + l.activities.length, 0);
            const latestDate = leads[0]?.latestActivityDate || '';

            return {
                authorName,
                leads,
                totalCount,
                latestDate
            };
        }).sort((a, b) => b.totalCount - a.totalCount);
    }, [allActivities]);

    const activityTrendData = useMemo(() => {
        const dailyCounts: Record<string, { date: string; Calls: number; Emails: number; Meetings: number; Updates: number; Total: number }> = {};

        allActivities.forEach(act => {
            const dateStr = act.date.split('T')[0];
            if (!dailyCounts[dateStr]) {
                dailyCounts[dateStr] = { date: dateStr, Calls: 0, Emails: 0, Meetings: 0, Updates: 0, Total: 0 };
            }
            if (act.type === 'Call') dailyCounts[dateStr].Calls++;
            else if (act.type === 'Email') dailyCounts[dateStr].Emails++;
            else if (act.type === 'Meeting') dailyCounts[dateStr].Meetings++;
            else dailyCounts[dateStr].Updates++;

            dailyCounts[dateStr].Total++;
        });

        return Object.values(dailyCounts).sort((a, b) => a.date.localeCompare(b.date));
    }, [allActivities]);

    const activityLeaderboardData = useMemo(() => {
        const counts: Record<string, { name: string; Calls: number; Emails: number; Meetings: number; Updates: number; Total: number }> = {};

        allActivities.forEach(act => {
            if (!isManualActivity(act)) return;

            const author = act.author || 'Unknown';
            if (!counts[author]) {
                counts[author] = { name: author, Calls: 0, Emails: 0, Meetings: 0, Updates: 0, Total: 0 };
            }
            if (act.type === 'Call') counts[author].Calls++;
            else if (act.type === 'Email') counts[author].Emails++;
            else if (act.type === 'Meeting') counts[author].Meetings++;
            else counts[author].Updates++;

            counts[author].Total++;
        });

        return Object.values(counts).sort((a, b) => b.Total - a.Total);
    }, [allActivities]);

    // Metrics Calculations
    const metrics = useMemo(() => {
        let totalCalls = 0;
        let totalEmails = 0;
        let totalMeetings = 0;
        let totalUpdates = 0;

        const amCallStats: Record<string, { callCount: number; totalDurationMinutes: number }> = {};
        allActivities.forEach(act => {
            if (act.type === 'Call') totalCalls++;
            else if (act.type === 'Email') totalEmails++;
            else if (act.type === 'Meeting') totalMeetings++;
            else totalUpdates++;

            if (act.type === 'Call') {
                const am = act.author || 'Unknown';
                if (!amCallStats[am]) {
                    amCallStats[am] = { callCount: 0, totalDurationMinutes: 0 };
                }
                amCallStats[am].callCount += 1;
                amCallStats[am].totalDurationMinutes += act.durationMinutes || 0;
            }
        });

        const isLostLead = (l: Lead) => {
            const st = l.customerStatus || l.status || '';
            const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
            return lostStatuses.includes(st) || st.toLowerCase().includes('lost');
        };

        let totalPipelineValue = 0; // Excludes Signed and Lost leads!
        let activeLeadsWithMrrCount = 0; // Count of active pipeline leads (excl. Signed & Lost) with MRR > 0
        let totalSignedMrr = 0;
        let totalSignedLeadsCount = 0;
        let totalDurationMinutes = 0;
        const valueByStatus: Record<string, { value: number; leadCount: number }> = {};
        const valueByLeadType: Record<string, { value: number; leadCount: number }> = {};
        const valueByBucket: Record<string, { value: number; leadCount: number }> = {};
        const valueByAM: Record<string, { value: number; leadCount: number }> = {};
        const valueByLead: { id: string; name: string; am: string; value: number; status: string; leadType: string; activityCount: number; durationMinutes: number; lastContacted: string | null }[] = [];

        const dateRangeFilter = appliedActivityDateRange || appliedLeadEnteredDateRange;

        displayedLeads.forEach(lead => {
            const isLost = isLostLead(lead);
            const isSigned = !isLost && isSignedLead(lead);
            const signedInPeriod = isSigned && isSignedUpInDateRange(lead, dateRangeFilter);
            const rawVal = calculateRawLeadValue(lead);
            const leadType = lead.leadType || 'Unknown';
            const status = isLost ? (lead.customerStatus || lead.status || 'Lost') : (isSigned ? 'Signed' : (lead.customerStatus || lead.status || 'New'));

            if (isLost) {
                // Lost leads are excluded from both pipeline MRR & signed MRR
            } else if (isSigned) {
                if (signedInPeriod) {
                    totalSignedLeadsCount += 1;
                    if (rawVal > 0) {
                        totalSignedMrr += rawVal;
                    }
                }
            } else {
                const val = calculateMonthlyValue(lead);
                if (val > 0) {
                    totalPipelineValue += val;
                    activeLeadsWithMrrCount += 1;

                    if (!valueByStatus[status]) valueByStatus[status] = { value: 0, leadCount: 0 };
                    valueByStatus[status].value += val;
                    valueByStatus[status].leadCount += 1;

                    if (!valueByLeadType[leadType]) valueByLeadType[leadType] = { value: 0, leadCount: 0 };
                    valueByLeadType[leadType].value += val;
                    valueByLeadType[leadType].leadCount += 1;

                    const bucketRaw = lead.bucket || 'Unassigned';
                    const bucket = String(bucketRaw).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                    if (!valueByBucket[bucket]) valueByBucket[bucket] = { value: 0, leadCount: 0 };
                    valueByBucket[bucket].value += val;
                    valueByBucket[bucket].leadCount += 1;

                    const am = lead.accountManagerAssigned || 'Unassigned';
                    if (!valueByAM[am]) valueByAM[am] = { value: 0, leadCount: 0 };
                    valueByAM[am].value += val;
                    valueByAM[am].leadCount += 1;
                }
            }

            // For Activity vs Value Matrix
            const leadActivities = allActivities.filter(a => a.leadId === lead.id);
            const leadDuration = leadActivities.reduce((sum, act) => sum + act.durationMinutes, 0);
            totalDurationMinutes += leadDuration;

            if (!isLost && (rawVal > 0 || leadActivities.length > 0)) {
                const lastContactedAct = leadActivities.length > 0 ? leadActivities[0].date : null;
                valueByLead.push({
                    id: lead.id,
                    name: lead.companyName,
                    am: lead.accountManagerAssigned || 'Unassigned',
                    value: rawVal,
                    status: status,
                    leadType: leadType,
                    activityCount: leadActivities.length,
                    durationMinutes: leadDuration,
                    lastContacted: lastContactedAct
                });
            }
        });

        // Sort leads by value desc for matrix
        valueByLead.sort((a, b) => b.value - a.value);

        const groupedByAM: Record<string, SummaryGroup> = {};
        const groupedByStatus: Record<string, SummaryGroup> = {};
        const groupedByFranchisee: Record<string, SummaryGroup> = {};

        const getGroup = (record: Record<string, SummaryGroup>, key: string): SummaryGroup => {
            if (!record[key]) {
                record[key] = { key, totalLeads: 0, totalValue: 0, totalActivities: 0, totalDurationMinutes: 0, leads: [] };
            }
            return record[key];
        };

        // Populate Performance Summary tables using all displayedLeads so counts match header totals
        displayedLeads.forEach(lead => {
            const isLost = isLostLead(lead);
            const isSigned = !isLost && isSignedLead(lead);
            const rawVal = calculateRawLeadValue(lead);
            const status = isLost ? (lead.customerStatus || lead.status || 'Lost') : (isSigned ? 'Signed' : (lead.customerStatus || lead.status || 'New'));
            const franchisee = resolveFranchiseeDisplayName(lead.franchisee, lead, franchisees) || 'Unassigned';
            const amAssigned = lead.accountManagerAssigned || 'Unassigned';

            const leadActivities = allActivities.filter(a => a.leadId === lead.id);
            const leadDuration = leadActivities.reduce((sum, act) => sum + act.durationMinutes, 0);

            const summaryLeadItem = {
                id: lead.id,
                name: lead.companyName,
                value: rawVal,
                status: status,
                leadType: lead.leadType || 'Unknown',
                activityCount: leadActivities.length,
                durationMinutes: leadDuration,
                lastContacted: leadActivities.length > 0 ? leadActivities[0].date : null
            };

            // Group By Status
            const stGroup = getGroup(groupedByStatus, status || 'Unknown');
            stGroup.totalLeads += 1;
            stGroup.totalValue += rawVal;
            stGroup.totalActivities += leadActivities.length;
            stGroup.totalDurationMinutes += leadDuration;
            stGroup.leads.push(summaryLeadItem);

            // Group By Franchisee
            const frGroup = getGroup(groupedByFranchisee, franchisee);
            frGroup.totalLeads += 1;
            frGroup.totalValue += rawVal;
            frGroup.totalActivities += leadActivities.length;
            frGroup.totalDurationMinutes += leadDuration;
            frGroup.leads.push(summaryLeadItem);

            // Group By AM (Leads count & value attributed to assigned AM)
            const amGroup = getGroup(groupedByAM, amAssigned);
            amGroup.totalLeads += 1;
            amGroup.totalValue += rawVal;
            amGroup.leads.push(summaryLeadItem);
        });

        // Attribute activities and activity duration to activity author for AM breakdown
        allActivities.forEach(act => {
            const author = act.author || 'Unassigned';
            const amGroup = getGroup(groupedByAM, author);
            amGroup.totalActivities += 1;
            amGroup.totalDurationMinutes += act.durationMinutes || 0;

            const leadObj = displayedLeads.find(l => l.id === act.leadId);
            if (leadObj && !amGroup.leads.some(l => l.id === act.leadId)) {
                amGroup.leads.push({
                    id: leadObj.id,
                    name: leadObj.companyName,
                    value: calculateRawLeadValue(leadObj),
                    status: isLostLead(leadObj) ? (leadObj.customerStatus || leadObj.status || 'Lost') : (isSignedLead(leadObj) ? 'Signed' : (leadObj.customerStatus || leadObj.status || 'New')),
                    leadType: leadObj.leadType || 'Unknown',
                    activityCount: 1,
                    durationMinutes: act.durationMinutes || 0,
                    lastContacted: act.date
                });
            }
        });

        const summaryByAM = Object.values(groupedByAM).sort((a, b) => b.totalValue !== a.totalValue ? b.totalValue - a.totalValue : b.totalActivities - a.totalActivities);
        const summaryByStatus = Object.values(groupedByStatus).sort((a, b) => b.totalValue !== a.totalValue ? b.totalValue - a.totalValue : b.totalLeads - a.totalLeads);
        const summaryByFranchisee = Object.values(groupedByFranchisee).sort((a, b) => b.totalValue !== a.totalValue ? b.totalValue - a.totalValue : b.totalLeads - a.totalLeads);

        return {
            totalCalls,
            totalEmails,
            totalMeetings,
            totalUpdates,
            totalActivities: allActivities.length,
            totalPipelineValue,
            activeLeadsWithMrrCount,
            totalSignedMrr,
            totalSignedLeadsCount,
            totalDurationMinutes,
            valueByStatus,
            valueByLeadType,
            valueByBucket,
            valueByAM,
            valueByLead,
            summaryByAM,
            summaryByStatus,
            summaryByFranchisee,
            amCallStats
        };
    }, [allActivities, displayedLeads, appliedActivityDateRange, appliedLeadEnteredDateRange]);

    const formatHours = (hours: number | null): string => {
        if (hours === null) return 'No interaction';
        if (hours < 1) {
            const mins = Math.round(hours * 60);
            return `${mins}m`;
        }
        if (hours < 24) {
            return `${hours.toFixed(1)}h`;
        }
        const days = hours / 24;
        return `${days.toFixed(1)}d`;
    };

    const amResponsivenessMetrics = useMemo(() => {
        const amNames = accountManagers.map(am => getAmName(am));
        const metricsMap: Record<string, AmResponsivenessMetric> = {};

        amNames.forEach(name => {
            metricsMap[name] = {
                amName: name,
                totalLeads: 0,
                leadsWithActivity: 0,
                leadsWithoutActivity: 0,
                avgTimeToInteractHours: null,
                leadsDetails: []
            };
        });

        displayedLeads.forEach(lead => {
            const assignedAM = lead.accountManagerAssigned;
            if (!assignedAM) return;

            if (!metricsMap[assignedAM]) return;

            const amMetric = metricsMap[assignedAM];

            let assignmentDate: Date | null = null;
            if (lead.bucketHistory && lead.bucketHistory.length > 0) {
                const amHistory = [...lead.bucketHistory]
                    .filter(h => h.newBucket === 'account_manager')
                    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
                if (amHistory.length > 0) {
                    assignmentDate = new Date(amHistory[0].date);
                }
            }
            if (!assignmentDate && lead.dateLeadEntered) {
                const parsed = parseDateString(lead.dateLeadEntered);
                if (parsed && !isNaN(parsed.getTime())) {
                    assignmentDate = parsed;
                }
            }

            // Filter by assignment date if appliedActivityDateRange is set
            if (appliedActivityDateRange?.from && assignmentDate) {
                const fromDate = startOfDay(appliedActivityDateRange.from);
                const toDate = appliedActivityDateRange.to ? endOfDay(appliedActivityDateRange.to) : endOfDay(appliedActivityDateRange.from);
                if (assignmentDate < fromDate || assignmentDate > toDate) {
                    return; // Skip this lead since it wasn't assigned in the selected period
                }
            }

            const amActivities = (lead.activity || [])
                .filter(act => act.author === assignedAM && isActivityDateInRange(act.date))
                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            const firstActivity = amActivities[0];
            const firstActivityDate = firstActivity ? new Date(firstActivity.date) : null;
            const hasActivity = amActivities.length > 0;

            let timeToInteractHours: number | null = null;
            if (assignmentDate && firstActivityDate) {
                const diffMs = firstActivityDate.getTime() - assignmentDate.getTime();
                timeToInteractHours = Math.max(0, diffMs / (1000 * 60 * 60));
            }

            amMetric.totalLeads++;
            if (hasActivity) {
                amMetric.leadsWithActivity++;
            } else {
                amMetric.leadsWithoutActivity++;
            }

            amMetric.leadsDetails.push({
                leadId: lead.id,
                companyName: lead.companyName,
                assignmentDate,
                firstActivityDate,
                timeToInteractHours,
                hasActivity
            });
        });

        Object.values(metricsMap).forEach(metric => {
            const interactedLeads = metric.leadsDetails.filter(d => d.timeToInteractHours !== null);
            if (interactedLeads.length > 0) {
                const sumHours = interactedLeads.reduce((sum, d) => sum + d.timeToInteractHours!, 0);
                metric.avgTimeToInteractHours = sumHours / interactedLeads.length;
            }
            metric.leadsDetails.sort((a, b) => {
                if (!a.assignmentDate) return 1;
                if (!b.assignmentDate) return -1;
                return b.assignmentDate.getTime() - a.assignmentDate.getTime();
            });
        });

        const list = Object.values(metricsMap).sort((a, b) => b.totalLeads - a.totalLeads);
        if (appliedAm.length > 0) {
            return list.filter(m => appliedAm.some(target => target.toLowerCase() === m.amName.toLowerCase()));
        }
        return list;
    }, [displayedLeads, accountManagers, appliedAm, appliedActivityDateRange]);

    // Chart Data
    const statusChartData = useMemo(() => {
        return Object.entries(metrics.valueByStatus).map(([status, item]) => ({
            status,
            value: item.value,
            leadCount: item.leadCount,
            fill: status === 'Won' || status === 'Signed' ? 'hsl(var(--chart-2))' :
                status === 'Quote Sent' ? 'hsl(var(--chart-1))' :
                    status.includes('LocalMile') ? 'hsl(var(--chart-3))' : 'hsl(var(--chart-4))'
        })).sort((a, b) => b.value - a.value);
    }, [metrics.valueByStatus]);

    const leadTypeChartData = useMemo(() => {
        return Object.entries(metrics.valueByLeadType).map(([type, item]) => ({
            type,
            value: item.value,
            leadCount: item.leadCount,
            fill: type === 'B2B' ? 'hsl(var(--chart-1))' :
                type === 'B2C' ? 'hsl(var(--chart-2))' : 'hsl(var(--chart-5))'
        })).sort((a, b) => b.value - a.value);
    }, [metrics.valueByLeadType]);

    const bucketChartData = useMemo(() => {
        return Object.entries(metrics.valueByBucket).map(([bucket, item], idx) => ({
            bucket,
            value: item.value,
            leadCount: item.leadCount,
            fill: `hsl(var(--chart-${(idx % 5) + 1}))`
        })).sort((a, b) => b.value - a.value);
    }, [metrics.valueByBucket]);

    const amChartData = useMemo(() => {
        return Object.entries(metrics.valueByAM).map(([am, item], idx) => ({
            am,
            value: item.value,
            leadCount: item.leadCount,
            fill: `hsl(var(--chart-${(idx % 5) + 1}))`
        })).sort((a, b) => b.value - a.value);
    }, [metrics.valueByAM]);

    // Signed Revenue & Customers Analysis Calculation
    const signedLeadsData = useMemo(() => {
        const isLostLead = (l: Lead) => {
            const st = l.customerStatus || l.status || '';
            const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
            return lostStatuses.includes(st) || st.toLowerCase().includes('lost');
        };

        const dateRangeFilter = appliedActivityDateRange || appliedLeadEnteredDateRange;

        const signedList: {
            id: string;
            companyName: string;
            accountManager: string;
            bucket: string;
            leadType: string;
            status: string;
            signedMrr: number;
            dateEntered: string;
            lead: Lead;
        }[] = [];

        displayedLeads.forEach(l => {
            if (!isLostLead(l) && isSignedLead(l) && isSignedUpInDateRange(l, dateRangeFilter)) {
                const signedMrr = calculateRawLeadValue(l);
                const bucketRaw = l.bucket || 'Unassigned';
                const bucket = String(bucketRaw).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                const leadType = l.leadType || 'Unknown';
                const am = l.accountManagerAssigned || 'Unassigned';
                const status = 'Signed';

                signedList.push({
                    id: l.id,
                    companyName: l.companyName || 'Unnamed Lead',
                    accountManager: am,
                    bucket,
                    leadType,
                    status,
                    signedMrr,
                    dateEntered: l.dateLeadEntered || '',
                    lead: l
                });
            }
        });

        let totalSignedMrr = 0;
        const byBucketMap: Record<string, { bucket: string; count: number; signedMrr: number; leads: Lead[] }> = {};
        const byLeadTypeMap: Record<string, { type: string; count: number; signedMrr: number; leads: Lead[] }> = {};
        const byAmMap: Record<string, { am: string; count: number; signedMrr: number; leads: Lead[] }> = {};

        signedList.forEach(item => {
            totalSignedMrr += item.signedMrr;

            // Bucket
            if (!byBucketMap[item.bucket]) {
                byBucketMap[item.bucket] = { bucket: item.bucket, count: 0, signedMrr: 0, leads: [] };
            }
            byBucketMap[item.bucket].count += 1;
            byBucketMap[item.bucket].signedMrr += item.signedMrr;
            byBucketMap[item.bucket].leads.push(item.lead);

            // Lead Type
            if (!byLeadTypeMap[item.leadType]) {
                byLeadTypeMap[item.leadType] = { type: item.leadType, count: 0, signedMrr: 0, leads: [] };
            }
            byLeadTypeMap[item.leadType].count += 1;
            byLeadTypeMap[item.leadType].signedMrr += item.signedMrr;
            byLeadTypeMap[item.leadType].leads.push(item.lead);

            // AM
            if (!byAmMap[item.accountManager]) {
                byAmMap[item.accountManager] = { am: item.accountManager, count: 0, signedMrr: 0, leads: [] };
            }
            byAmMap[item.accountManager].count += 1;
            byAmMap[item.accountManager].signedMrr += item.signedMrr;
            byAmMap[item.accountManager].leads.push(item.lead);
        });

        const byBucket = Object.values(byBucketMap).map((b, idx) => ({ ...b, fill: `hsl(var(--chart-${(idx % 5) + 1}))` })).sort((a, b) => b.signedMrr - a.signedMrr);
        const byLeadType = Object.values(byLeadTypeMap).map((t, idx) => ({ ...t, fill: `hsl(var(--chart-${((idx + 1) % 5) + 1}))` })).sort((a, b) => b.signedMrr - a.signedMrr);
        const byAm = Object.values(byAmMap).map((a, idx) => ({ ...a, fill: `hsl(var(--chart-${((idx + 2) % 5) + 1}))` })).sort((a, b) => b.signedMrr - a.signedMrr);

        return {
            signedList: signedList.sort((a, b) => b.signedMrr - a.signedMrr),
            totalSignedCount: signedList.length,
            totalSignedMrr,
            byBucket,
            byLeadType,
            byAm
        };
    }, [displayedLeads]);

    // Lost Leads & Lost MRR Analysis Calculation
    const lostLeadsData = useMemo(() => {
        const isLostLead = (l: Lead) => {
            const st = l.customerStatus || l.status || '';
            const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
            return lostStatuses.includes(st) || st.toLowerCase().includes('lost');
        };

        const lostList: {
            id: string;
            companyName: string;
            accountManager: string;
            bucket: string;
            leadType: string;
            status: string;
            lostMrr: number;
            dateEntered: string;
            lead: Lead;
        }[] = [];

        displayedLeads.forEach(l => {
            if (isLostLead(l)) {
                const lostMrr = calculateRawLeadValue(l);
                // EXPLICIT FILTER: Only include lost leads that have a non-zero MRR value!
                if (lostMrr > 0) {
                    const bucketRaw = l.bucket || 'Unassigned';
                    const bucket = String(bucketRaw).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                    const leadType = l.leadType || 'Unknown';
                    const am = l.accountManagerAssigned || 'Unassigned';
                    const status = l.customerStatus || l.status || 'Lost';

                    lostList.push({
                        id: l.id,
                        companyName: l.companyName || 'Unnamed Lead',
                        accountManager: am,
                        bucket,
                        leadType,
                        status,
                        lostMrr,
                        dateEntered: l.dateLeadEntered || '',
                        lead: l
                    });
                }
            }
        });

        let totalLostMrr = 0;
        const byBucketMap: Record<string, { bucket: string; count: number; lostMrr: number; leads: Lead[] }> = {};
        const byLeadTypeMap: Record<string, { type: string; count: number; lostMrr: number; leads: Lead[] }> = {};
        const byAmMap: Record<string, { am: string; count: number; lostMrr: number; leads: Lead[] }> = {};

        lostList.forEach(item => {
            totalLostMrr += item.lostMrr;

            // Bucket
            if (!byBucketMap[item.bucket]) {
                byBucketMap[item.bucket] = { bucket: item.bucket, count: 0, lostMrr: 0, leads: [] };
            }
            byBucketMap[item.bucket].count += 1;
            byBucketMap[item.bucket].lostMrr += item.lostMrr;
            byBucketMap[item.bucket].leads.push(item.lead);

            // Lead Type
            if (!byLeadTypeMap[item.leadType]) {
                byLeadTypeMap[item.leadType] = { type: item.leadType, count: 0, lostMrr: 0, leads: [] };
            }
            byLeadTypeMap[item.leadType].count += 1;
            byLeadTypeMap[item.leadType].lostMrr += item.lostMrr;
            byLeadTypeMap[item.leadType].leads.push(item.lead);

            // AM
            if (!byAmMap[item.accountManager]) {
                byAmMap[item.accountManager] = { am: item.accountManager, count: 0, lostMrr: 0, leads: [] };
            }
            byAmMap[item.accountManager].count += 1;
            byAmMap[item.accountManager].lostMrr += item.lostMrr;
            byAmMap[item.accountManager].leads.push(item.lead);
        });

        const byBucket = Object.values(byBucketMap).map((b, idx) => ({ ...b, fill: `hsl(var(--chart-${(idx % 5) + 1}))` })).sort((a, b) => b.lostMrr - a.lostMrr);
        const byLeadType = Object.values(byLeadTypeMap).map((t, idx) => ({ ...t, fill: `hsl(var(--chart-${((idx + 1) % 5) + 1}))` })).sort((a, b) => b.lostMrr - a.lostMrr);
        const byAm = Object.values(byAmMap).map((a, idx) => ({ ...a, fill: `hsl(var(--chart-${((idx + 2) % 5) + 1}))` })).sort((a, b) => b.lostMrr - a.lostMrr);

        return {
            lostList: lostList.sort((a, b) => b.lostMrr - a.lostMrr),
            totalLostCount: lostList.length,
            totalLostMrr,
            byBucket,
            byLeadType,
            byAm
        };
    }, [displayedLeads]);

    const isDirectOutOfTerritory = (l: Lead): boolean => {
        const status = (l.status || '').toLowerCase();
        const customerStatus = (l.customerStatus || '').toLowerCase();
        return status === 'out of territory' || customerStatus === 'out of territory';
    };

    const isLostOutOfTerritory = (l: Lead): boolean => {
        if (isDirectOutOfTerritory(l)) return false;
        const status = (l.status || '').toLowerCase();
        const customerStatus = (l.customerStatus || '').toLowerCase();
        const nsStatus = (l.netsuiteLeadStatus || '').toLowerCase();
        const isLost =
            status.includes('lost') ||
            status.includes('unqualified') ||
            customerStatus.includes('lost') ||
            customerStatus.includes('unqualified') ||
            nsStatus.includes('lost') ||
            nsStatus.includes('unqualified');

        if (!isLost) return false;
        const reason = (l.statusReason || (l as any).reason || (l as any).cancellationReason || (l as any).statusReasonDetails || '').toLowerCase();
        return reason.includes('out of territory');
    };

    const isAnyOutOfTerritory = (l: Lead): boolean => {
        const reason = (l.statusReason || (l as any).reason || (l as any).cancellationReason || (l as any).statusReasonDetails || '').toLowerCase();
        return isDirectOutOfTerritory(l) || isLostOutOfTerritory(l) || reason.includes('out of territory');
    };

    const outOfTerritoryMetrics = useMemo(() => {
        const directLeads = displayedLeads.filter(isDirectOutOfTerritory);
        const lostLeads = displayedLeads.filter(isLostOutOfTerritory);
        const totalLeads = displayedLeads.filter(isAnyOutOfTerritory);

        const byAmMap: Record<string, { am: string; direct: number; lost: number; total: number; leads: Lead[] }> = {};

        displayedLeads.forEach(l => {
            if (isAnyOutOfTerritory(l)) {
                const am = l.accountManagerAssigned || 'Unassigned';
                if (!byAmMap[am]) {
                    byAmMap[am] = { am, direct: 0, lost: 0, total: 0, leads: [] };
                }
                byAmMap[am].total += 1;
                byAmMap[am].leads.push(l);
                if (isDirectOutOfTerritory(l)) {
                    byAmMap[am].direct += 1;
                } else {
                    byAmMap[am].lost += 1;
                }
            }
        });

        const byAm = Object.values(byAmMap).sort((a, b) => b.total - a.total);

        return {
            directLeads,
            lostLeads,
            totalLeads,
            byAm
        };
    }, [displayedLeads]);

    const summaryChartData = useMemo(() => {
        const data = summaryTab === 'am' ? metrics.summaryByAM :
            summaryTab === 'status' ? metrics.summaryByStatus :
                metrics.summaryByFranchisee;
        return data.map((d, idx) => ({
            name: d.key,
            value: d.totalValue,
            fill: `hsl(var(--chart-${(idx % 5) + 1}))`,
            leads: d.leads
        }));
    }, [metrics, summaryTab]);

    const activityBreakdownData = useMemo(() => {
        const topLeads = [...metrics.valueByLead].sort((a, b) => b.activityCount - a.activityCount).slice(0, 20);
        return topLeads.map(lead => {
            const leadActivities = allActivities.filter(a => a.leadId === lead.id);
            let calls = 0, emails = 0, meetings = 0, updates = 0;
            leadActivities.forEach(a => {
                if (a.type === 'Call') calls++;
                else if (a.type === 'Email') emails++;
                else if (a.type === 'Meeting') meetings++;
                else updates++;
            });
            return {
                name: lead.name,
                Calls: calls,
                Emails: emails,
                Meetings: meetings,
                Updates: updates,
                durationMinutes: lead.durationMinutes
            };
        });
    }, [metrics.valueByLead, allActivities]);

    const scatterData = useMemo(() => {
        return metrics.valueByLead.filter(l => l.activityCount > 0 || l.value > 0).map(l => ({
            name: l.name,
            activities: l.activityCount,
            duration: Math.round(l.durationMinutes),
            value: l.value,
            status: l.status || 'Unknown'
        }));
    }, [metrics.valueByLead]);

    const outcomeChartData = useMemo(() => {
        const statusData: Record<string, { status: string, activities: number, duration: number, value: number }> = {};
        metrics.valueByLead.forEach(l => {
            const stat = l.status || 'Unknown';
            if (!statusData[stat]) statusData[stat] = { status: stat, activities: 0, duration: 0, value: 0 };
            statusData[stat].activities += l.activityCount;
            statusData[stat].duration += l.durationMinutes;
            statusData[stat].value += l.value;
        });
        return Object.values(statusData).sort((a, b) => b.activities - a.activities);
    }, [metrics.valueByLead]);


    const amOptions: Option[] = useMemo(() => {
        const names = new Set<string>();
        accountManagers.forEach(am => {
            const n = getAmName(am);
            if (n) names.add(n);
        });
        leads.forEach(l => {
            if (l.accountManagerAssigned) names.add(l.accountManagerAssigned);
            if ((l as any).assignedUser) names.add((l as any).assignedUser);
        });
        return Array.from(names).filter(Boolean).sort().map(name => ({ value: name, label: name }));
    }, [accountManagers, leads]);

    const franchiseeOptions: Option[] = useMemo(() => buildFranchiseeFilterOptions(franchisees, leads), [franchisees, leads]);
    const bucketOptions: Option[] = useMemo(() => uniqueBuckets.map(b => ({
        value: b as string,
        label: b === 'multisite' ? 'Multisite' : String(b).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
    })), [uniqueBuckets]);
    const leadTypeOptions: Option[] = useMemo(() => uniqueLeadTypes.map(t => ({ value: t as string, label: t as string })), [uniqueLeadTypes]);
    const accountTypeOptions: Option[] = useMemo(() => [
        { value: 'BAU', label: 'BAU' },
        { value: 'J2', label: 'J2' },
        { value: 'Corporate / Multisite', label: 'Corporate / Multisite' },
        { value: 'Secure Cash', label: 'Secure Cash' },
        { value: 'NeoPost', label: 'NeoPost' },
    ], []);
    const statusOptions: Option[] = useMemo(() => uniqueStatuses.map(s => ({ value: s as string, label: s as string })), [uniqueStatuses]);
    const clearFilters = () => {
        setSelectedCompanyName('');
        setSelectedAm([]);
        setSelectedFranchisee([]);
        setSelectedBucket([]);
        setSelectedLeadType([]);
        setSelectedAccountType([]);
        setSelectedStatus([]);
        setSelectedCampaign('all');
        setActivityDateRange(undefined);
        setLeadEnteredDateRange(undefined);

        setAppliedCompanyName('');
        setAppliedAm([]);
        setAppliedFranchisee([]);
        setAppliedBucket([]);
        setAppliedLeadType([]);
        setAppliedAccountType([]);
        setAppliedStatus([]);
        setAppliedCampaign('all');
        setIncludePartnerPrograms(false);
        setAppliedIncludePartnerPrograms(false);
        setAppliedActivityDateRange(undefined);
        setAppliedLeadEnteredDateRange(undefined);
    };

    const handleExportAllSectionsCSV = () => {
        const grant = exportAccess.getApprovedGrant('AM Reports Full CSV');
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest('AM Reports Full CSV', 'All Sections');
            return;
        }
        const csvParts: string[] = [];
        const dateStr = new Date().toISOString().split('T')[0];
        const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;

        const addSection = (title: string, headers: string[], rows: any[][]) => {
            csvParts.push(`=== ${title.toUpperCase()} ===`);
            csvParts.push(headers.map(h => escapeCsv(h)).join(','));
            rows.forEach(row => {
                csvParts.push(row.map(cell => escapeCsv(cell)).join(','));
            });
            csvParts.push('');
        };

        // 1. Pipeline Leads Overview
        const leadHeaders = [
            'Company Name', 'Prospect+ ID', 'Status', 'Account Manager', 'Account Type',
            'Franchisee', 'Lead Type', 'Bucket', 'Date Entered/Accepted',
            'Contact Name', 'Email', 'Phone', 'Monthly Value ($)'
        ];
        const leadRows = displayedLeads.map(l => {
            const primaryContact = l.contacts?.find(c => c.isPrimary) || l.contacts?.[0];
            return [
                l.companyName || '',
                l.prospectPlusId || l.id || '',
                l.customerStatus || l.status || '',
                l.accountManagerAssigned || '',
                getLeadAccountType(l),
                resolveFranchiseeDisplayName(l.franchisee, l, franchisees) || '',
                l.leadType || '',
                l.bucket || '',
                getLeadDisplayDateValue(l) || '',
                primaryContact?.name || '',
                primaryContact?.email || '',
                primaryContact?.phone || l.customerPhone || '',
                calculateMonthlyValueUtil(l) || 0
            ];
        });
        addSection('1. PIPELINE LEADS OVERVIEW', leadHeaders, leadRows);

        // 2. AM Performance Summary (By AM)
        const amSummaryHeaders = ['Account Manager', 'Total Leads', 'Total MRR Value ($)', 'Total Activities', 'Total Duration (Mins)'];
        const amSummaryRows = metrics.summaryByAM.map(g => [
            g.key,
            g.totalLeads,
            g.totalValue.toFixed(2),
            g.totalActivities,
            g.totalDurationMinutes.toFixed(1)
        ]);
        addSection('2. AM PERFORMANCE SUMMARY (BY AM)', amSummaryHeaders, amSummaryRows);

        // 3. Performance Summary (By Status)
        const statusSummaryHeaders = ['Status', 'Total Leads', 'Total MRR Value ($)', 'Total Activities', 'Total Duration (Mins)'];
        const statusSummaryRows = metrics.summaryByStatus.map(g => [
            g.key,
            g.totalLeads,
            g.totalValue.toFixed(2),
            g.totalActivities,
            g.totalDurationMinutes.toFixed(1)
        ]);
        addSection('3. PERFORMANCE SUMMARY (BY STATUS)', statusSummaryHeaders, statusSummaryRows);

        // 4. Performance Summary (By Franchisee)
        const franSummaryHeaders = ['Franchisee', 'Total Leads', 'Total MRR Value ($)', 'Total Activities', 'Total Duration (Mins)'];
        const franSummaryRows = metrics.summaryByFranchisee.map(g => [
            g.key,
            g.totalLeads,
            g.totalValue.toFixed(2),
            g.totalActivities,
            g.totalDurationMinutes.toFixed(1)
        ]);
        addSection('4. PERFORMANCE SUMMARY (BY FRANCHISEE)', franSummaryHeaders, franSummaryRows);

        // 5. AM Responsiveness & Interaction Timeline
        const respHeaders = ['AM Name', 'Total Assigned Leads', 'Leads With Activity', 'Leads Without Activity', 'Avg Time to Interact (Hours)'];
        const respRows = amResponsivenessMetrics.map(m => [
            m.amName,
            m.totalLeads,
            m.leadsWithActivity,
            m.leadsWithoutActivity,
            m.avgTimeToInteractHours !== null ? m.avgTimeToInteractHours.toFixed(1) : 'N/A'
        ]);
        addSection('5. AM RESPONSIVENESS METRICS', respHeaders, respRows);

        // 6. Appointments Metrics Summary
        const appHeaders = ['Company Name', 'Contact Name', 'Lead Status', 'Appointment Status', 'Scheduled Date', 'Scheduled Time', 'Assigned AM'];
        const appRows = appointmentMetrics.relevantAppointments.map(app => {
            const primaryContact = app.lead?.contacts?.find(c => c.isPrimary) || app.lead?.contacts?.[0];
            return [
                app.leadName || app.lead?.companyName || '',
                primaryContact?.name || '',
                app.lead?.customerStatus || app.lead?.status || app.leadStatus || '',
                app.appointmentStatus || '',
                app.duedate || '',
                app.starttime || app.duetime || '',
                app.assignedTo || app.amName || ''
            ];
        });
        addSection('6. APPOINTMENT METRICS', appHeaders, appRows);

        // 7. Lead Stage Durations & Funnel Analytics
        const stageHeaders = ['AM Name', 'Status / Stage', 'Leads Count', 'Avg Days in Status'];
        const stageRows: any[][] = [];
        if (amStageAnalytics?.byAm) {
            Object.entries(amStageAnalytics.byAm).forEach(([amName, m]: [string, any]) => {
                if (m?.avgDaysByStatus) {
                    Object.entries(m.avgDaysByStatus).forEach(([status, avgDays]: [string, any]) => {
                        const count = m.statusLeadCounts?.[status] || 0;
                        stageRows.push([amName, status, count, (avgDays || 0).toFixed(1)]);
                    });
                }
            });
        }
        addSection('7. LEAD STAGE DURATIONS & FUNNEL ANALYTICS', stageHeaders, stageRows);

        // 8. Out of Territory Summary
        const ootHeaders = ['Account Manager', 'Total Out of Territory Leads', 'Direct Status Count', 'Lost Status Count'];
        const ootRows = (outOfTerritoryMetrics?.byAm || []).map(r => [
            r.am,
            r.total,
            r.direct,
            r.lost
        ]);
        addSection('8. OUT OF TERRITORY SUMMARY', ootHeaders, ootRows);

        // 9. Pipeline Revenue Analysis (By Status)
        const revStatusHeaders = ['Status', 'Lead Count', 'Potential MRR ($)'];
        const revStatusRows = statusChartData.map(d => [d.status, d.leadCount, d.value.toFixed(2)]);
        addSection('9. PIPELINE REVENUE BY STATUS', revStatusHeaders, revStatusRows);

        // 10. Pipeline Revenue Analysis (By Lead Type)
        const revTypeHeaders = ['Lead Type', 'Lead Count', 'Potential MRR ($)'];
        const revTypeRows = leadTypeChartData.map(d => [d.type, d.leadCount, d.value.toFixed(2)]);
        addSection('10. PIPELINE REVENUE BY LEAD TYPE', revTypeHeaders, revTypeRows);

        // 11. Pipeline Revenue Analysis (By Bucket)
        const revBucketHeaders = ['Bucket', 'Lead Count', 'Potential MRR ($)'];
        const revBucketRows = bucketChartData.map(d => [d.bucket, d.leadCount, d.value.toFixed(2)]);
        addSection('11. PIPELINE REVENUE BY BUCKET', revBucketHeaders, revBucketRows);

        // 12. Pipeline Revenue Analysis (By Account Manager)
        const revAmHeaders = ['Account Manager', 'Lead Count', 'Potential MRR ($)'];
        const revAmRows = amChartData.map(d => [d.am, d.leadCount, d.value.toFixed(2)]);
        addSection('12. PIPELINE REVENUE BY ACCOUNT MANAGER', revAmHeaders, revAmRows);

        // Generate download
        const csvContent = csvParts.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `am_reporting_all_sections_${dateStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        toast({
            title: 'Export Complete',
            description: 'All AM reporting sections exported to CSV successfully.'
        });
    };

    const handleExportRevenueAnalysisCSV = () => {
        const grant = exportAccess.getApprovedGrant('AM Revenue Analysis CSV');
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest('AM Revenue Analysis CSV', 'Pipeline Revenue');
            return;
        }
        const csvParts: string[] = [];
        const dateStr = new Date().toISOString().split('T')[0];
        const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;

        const addSection = (title: string, headers: string[], rows: any[][]) => {
            csvParts.push(`=== ${title.toUpperCase()} ===`);
            csvParts.push(headers.map(h => escapeCsv(h)).join(','));
            rows.forEach(row => {
                csvParts.push(row.map(cell => escapeCsv(cell)).join(','));
            });
            csvParts.push('');
        };

        addSection('PIPELINE REVENUE BY STATUS', ['Status', 'Lead Count', 'Potential MRR ($)'], statusChartData.map(d => [d.status, d.leadCount, d.value.toFixed(2)]));
        addSection('PIPELINE REVENUE BY LEAD TYPE', ['Lead Type', 'Lead Count', 'Potential MRR ($)'], leadTypeChartData.map(d => [d.type, d.leadCount, d.value.toFixed(2)]));
        addSection('PIPELINE REVENUE BY BUCKET', ['Bucket', 'Lead Count', 'Potential MRR ($)'], bucketChartData.map(d => [d.bucket, d.leadCount, d.value.toFixed(2)]));
        addSection('PIPELINE REVENUE BY ACCOUNT MANAGER', ['Account Manager', 'Lead Count', 'Potential MRR ($)'], amChartData.map(d => [d.am, d.leadCount, d.value.toFixed(2)]));

        const csvContent = csvParts.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `revenue_analysis_${dateStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        toast({
            title: 'Export Complete',
            description: 'Revenue Analysis data exported to CSV successfully.'
        });
    };

    const exportCustomDataToCsv = (data: Record<string, any>[], filename: string) => {
        if (!data || data.length === 0) {
            toast({ title: 'No Data', description: 'The dataset is empty.' });
            return;
        }
        const grant = exportAccess.getApprovedGrant(filename);
        if (!exportAccess.canExport && !grant) {
            exportAccess.openExportRequest(filename, `${data.length} rows`);
            return;
        }
        const headers = Object.keys(data[0]);
        const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
        const csvRows = data.map(item => headers.map(h => escapeCsv(item[h])).join(','));
        const csvContent = [headers.join(','), ...csvRows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast({ title: 'Export Complete', description: `${filename}.csv exported successfully.` });
    };

    const handleExportOriginBreakdownCSV = () => {
        const rows = Object.values(amStageAnalytics.byAm)
            .filter(a => a.totalLeads > 0 && a.amName !== 'All Account Managers')
            .map(am => {
                const ob = am.originBreakdown;
                const outboundCount = ob['Outbound']?.total || 0;
                const inboundCount = ob['Inbound']?.total || 0;
                const fieldSalesCount = ob['Field Sales']?.total || 0;
                const marketingCount = (ob['Marketing']?.total || 0) + (ob['Nurture']?.total || 0);
                const lpoCount = (ob['LPO']?.total || 0) + (ob['Customer Success']?.total || 0);
                return {
                    'Account Manager': am.amName,
                    'Total Booked': am.totalLeads,
                    'Outbound': outboundCount,
                    'Inbound': inboundCount,
                    'Field Sales': fieldSalesCount,
                    'Marketing / Nurture': marketingCount,
                    'LPO / Other': lpoCount,
                    'Overall Origin Win Rate (%)': am.overallConversionRate
                };
            });
        exportCustomDataToCsv(rows, 'am_appointment_initial_bucket_origin_breakdown');
    };

    const handleExportOutOfTerritoryCSV = () => {
        const rows = outOfTerritoryMetrics.byAm.map(row => ({
            'Account Manager': row.am,
            'Direct Out of Territory Count': row.direct,
            'Lost (Out of Territory Reason) Count': row.lost,
            'Total Out of Territory Leads': row.total
        }));
        exportCustomDataToCsv(rows, 'out_of_territory_summary');
    };

    const handleExportActivityLeaderboardCSV = () => {
        const rows = activityLeaderboardData.map(item => ({
            'Account Manager': item.name,
            'Calls': item.Calls,
            'Emails': item.Emails,
            'Meetings': item.Meetings,
            'Updates': item.Updates,
            'Total Activities': item.Total
        }));
        exportCustomDataToCsv(rows, 'am_activity_leaderboard');
    };

    const handleExportActivityTrendCSV = () => {
        const rows = activityTrendData.map(item => ({
            'Date': item.date,
            'Total Activities': item.Total,
            'Calls': item.Calls,
            'Emails': item.Emails,
            'Meetings': item.Meetings
        }));
        exportCustomDataToCsv(rows, 'activity_trend_over_time');
    };

    const handleExportAircallPerformanceCSV = () => {
        const rows = Object.entries(metrics.amCallStats).map(([amName, stats]) => {
            const avgMins = stats.callCount > 0 ? stats.totalDurationMinutes / stats.callCount : 0;
            return {
                'Account Manager': amName,
                'Completed Calls': stats.callCount,
                'Total Duration (Mins)': stats.totalDurationMinutes.toFixed(1),
                'Avg Call Duration (Mins)': avgMins.toFixed(1)
            };
        });
        exportCustomDataToCsv(rows, 'aircall_call_performance');
    };

    const handleExportGroupedActivitiesCSV = () => {
        const rows: Record<string, any>[] = [];
        groupedActivities.forEach(group => {
            group.leads.forEach(leadItem => {
                leadItem.activities.forEach(act => {
                    rows.push({
                        'Account Manager': group.authorName,
                        'Lead Company': leadItem.leadName,
                        'Date': act.date,
                        'Activity Type': act.type,
                        'Duration (Mins)': act.durationMinutes || 0,
                        'Notes': (act.notes || '').replace(/<[^>]*>?/gm, '')
                    });
                });
            });
        });
        exportCustomDataToCsv(rows, 'grouped_activity_logs');
    };

    const handleExportResponsivenessCSV = () => {
        const rows = amResponsivenessMetrics.map(m => {
            const coveragePct = m.totalLeads > 0
                ? Math.round((m.leadsWithActivity / m.totalLeads) * 100)
                : 0;
            return {
                'Account Manager': m.amName,
                'Leads Assigned': m.totalLeads,
                'Leads with Activity': m.leadsWithActivity,
                'Leads without Activity': m.leadsWithoutActivity,
                'Coverage (%)': `${coveragePct}%`,
                'Avg Time to Interact (Hours)': m.avgTimeToInteractHours !== null ? m.avgTimeToInteractHours.toFixed(1) : 'N/A'
            };
        });
        exportCustomDataToCsv(rows, 'am_responsiveness_summary');
    };

    const handleExportSignedRevenueCSV = () => {
        const rows = signedLeadsData.signedList.map(item => ({
            'Company Name': item.companyName,
            'Account Manager': item.accountManager,
            'Bucket': item.bucket,
            'Lead Type': item.leadType,
            'Status': item.status,
            'Signed MRR ($)': item.signedMrr.toFixed(2),
            'Date Entered': item.dateEntered
        }));
        exportCustomDataToCsv(rows, 'signed_revenue_and_customers');
    };

    const handleExportLostRevenueCSV = () => {
        const rows = lostLeadsData.lostList.map(item => ({
            'Company Name': item.companyName,
            'Account Manager': item.accountManager,
            'Bucket': item.bucket,
            'Lead Type': item.leadType,
            'Status': item.status,
            'Lost MRR ($)': item.lostMrr.toFixed(2),
            'Date Entered': item.dateEntered
        }));
        exportCustomDataToCsv(rows, 'lost_revenue_and_churned_leads');
    };

    const handleExportEffortMatrixCSV = () => {
        const rows = scatterData.map(d => ({
            'Lead Name': d.name,
            'Status': d.status,
            'Total Activities': d.activities,
            'Duration (Mins)': d.duration,
            'Pipeline MRR ($)': d.value.toFixed(2)
        }));
        exportCustomDataToCsv(rows, 'effort_vs_outcome_matrix');
    };

    const handleExportActivityBreakdownCSV = () => {
        const rows = activityBreakdownData.map(d => {
            const total = d.Calls + d.Emails + d.Meetings + d.Updates;
            return {
                'Lead Name': d.name,
                'Calls': d.Calls,
                'Emails': d.Emails,
                'Meetings': d.Meetings,
                'Updates': d.Updates,
                'Total Activities': total,
                'Duration (Mins)': Math.round(d.durationMinutes)
            };
        });
        exportCustomDataToCsv(rows, 'activity_breakdown_per_lead');
    };

    const handleExportOutcomesCSV = () => {
        const rows = outcomeChartData.map(d => ({
            'Lead Status': d.status,
            'Total Activities': d.activities,
            'Total Duration (Mins)': Math.round(d.duration),
            'Pipeline MRR ($)': d.value.toFixed(2)
        }));
        exportCustomDataToCsv(rows, 'activity_outcomes');
    };

    const handleExportStageDurationsComparisonCSV = () => {
        const activeAmList = Object.values(amStageAnalytics.byAm)
            .filter(a => a.totalLeads > 0 && a.amName !== 'All Account Managers');
        const rows = activeAmList.map(a => {
            const row: Record<string, any> = { 'Account Manager': a.amName, 'Active Leads': a.activeLeads };
            Object.entries(a.avgDaysByStatus || {}).forEach(([st, days]) => {
                row[`Avg ${st} (Days)`] = days !== undefined ? days : '-';
            });
            row['Stale Leads (>14d)'] = a.staleLeads.length;
            return row;
        });
        exportCustomDataToCsv(rows, 'stage_durations_comparison');
    };

    const handleExportStaleLeadsCSV = () => {
        const rows = amStageAnalytics.summary.staleLeads.map(item => ({
            'Company Name': item.lead.companyName || '',
            'Prospect+ ID': item.lead.prospectPlusId || item.lead.id || '',
            'Account Manager': item.lead.accountManagerAssigned || 'Unassigned',
            'Status': item.status,
            'Days Waiting': item.daysInStatus,
            'Bucket': item.lead.bucket || '',
            'Lead Type': item.lead.leadType || ''
        }));
        exportCustomDataToCsv(rows, 'stale_leads_exceeding_14_days');
    };

    const handleExportAppointmentsPerAmCSV = () => {
        const rows = appointmentMetrics.perAm.map(item => ({
            'Account Manager': item.name,
            'Appointments Count': item.count
        }));
        exportCustomDataToCsv(rows, 'appointments_per_am');
    };

    const handleExportAppointmentsByWeekCSV = () => {
        const rows = appointmentMetrics.byWeekCreated.map(item => ({
            'Week / Date': item.date,
            'Appointments Created': item.count
        }));
        exportCustomDataToCsv(rows, 'appointments_created_by_week');
    };

    const handleExportAppointmentsByDateScheduledCSV = () => {
        const rows = appointmentMetrics.byDateScheduled.map(item => ({
            'Scheduled Date': item.date,
            'Appointments Count': item.count
        }));
        exportCustomDataToCsv(rows, 'appointments_by_date_scheduled');
    };

    const handleExportAppointmentsPerLeadCSV = () => {
        const rows = appointmentMetrics.perLead.map(item => ({
            'Lead Company': item.name,
            'Appointments Count': item.count
        }));
        exportCustomDataToCsv(rows, 'appointments_per_lead');
    };

    const handleExportPipelineValueByStatusCSV = () => {
        const rows = statusChartData.map(item => ({
            'Status': item.status,
            'Total MRR ($)': item.value.toFixed(2),
            'Lead Count': item.leadCount
        }));
        exportCustomDataToCsv(rows, 'pipeline_value_by_status');
    };

    const handleExportPipelineValueByLeadTypeCSV = () => {
        const rows = leadTypeChartData.map(item => ({
            'Lead Type': item.type,
            'Total MRR ($)': item.value.toFixed(2),
            'Lead Count': item.leadCount
        }));
        exportCustomDataToCsv(rows, 'pipeline_value_by_lead_type');
    };

    const handleExportPipelineValueByBucketCSV = () => {
        const rows = bucketChartData.map(item => ({
            'Bucket': item.bucket,
            'Total MRR ($)': item.value.toFixed(2),
            'Lead Count': item.leadCount
        }));
        exportCustomDataToCsv(rows, 'pipeline_value_by_bucket');
    };

    const handleExportPipelineValueByAmCSV = () => {
        const rows = amChartData.map(item => ({
            'Account Manager': item.am,
            'Total MRR ($)': item.value.toFixed(2),
            'Lead Count': item.leadCount
        }));
        exportCustomDataToCsv(rows, 'pipeline_value_by_am');
    };

    const handleExportHighValueLeadsCSV = () => {
        const rows = metrics.valueByLead.filter(l => l.value > 0).map((lead, idx) => ({
            'Rank': idx + 1,
            'Company Name': lead.name,
            'Account Manager': lead.am,
            'Status': lead.status,
            'Activities Count': lead.activityCount,
            'Pipeline MRR ($)': lead.value.toFixed(2)
        }));
        exportCustomDataToCsv(rows, 'high_value_opportunities');
    };

    if (loading || isLoadingData) {
        return <FullScreenLoader />;
    }

    if (!isAdmin && !isAm) {
        return <div className="p-6">You do not have permission to view this page.</div>;
    }


    return (
        <div className="p-4 sm:p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen overflow-y-auto">
            {/* Executive Hero Header Banner */}
            <PageHeader
                className="mb-6"
                eyebrow={
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-white text-[#095c7b] border border-[#095c7b]/20">
                        Activity &amp; Pipeline Intelligence
                    </span>
                }
                title="Account Manager Reports"
                description="See Account Manager touchpoints, pipeline value, and response times."
                actions={
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 font-semibold shadow-xs text-xs h-9 rounded-xl cursor-pointer">
                                <Download className="mr-2 h-3.5 w-3.5 text-[#095c7b]" /> Export CSV Reports <ChevronDown className="ml-1.5 h-3.5 w-3.5 text-slate-500" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64 bg-white border border-slate-200 shadow-lg rounded-xl">
                            <DropdownMenuItem onClick={handleExportAllSectionsCSV} className="font-semibold text-[#095c7b] cursor-pointer">
                                <Download className="mr-2 h-4 w-4 text-[#095c7b]" /> Export All Sections (Combined CSV)
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => handleExportData(displayedLeads, 'pipeline_leads')} className="cursor-pointer">
                                Export Pipeline Leads (CSV)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                                const data = summaryTab === 'am' ? metrics.summaryByAM : (summaryTab === 'status' ? metrics.summaryByStatus : metrics.summaryByFranchisee);
                                const exportRows = data.map(g => ({
                                    [summaryTab === 'am' ? 'Account Manager' : summaryTab === 'status' ? 'Status' : 'Franchisee']: g.key,
                                    'Total Leads': g.totalLeads,
                                    'Total MRR Value ($)': g.totalValue.toFixed(2),
                                    'Total Activities': g.totalActivities,
                                    'Duration (Mins)': g.totalDurationMinutes.toFixed(1)
                                }));
                                const headers = Object.keys(exportRows[0]);
                                const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
                                const csvRows = exportRows.map(item => headers.map(h => escapeCsv(item[h as keyof typeof item])).join(','));
                                const csvContent = [headers.join(','), ...csvRows].join('\n');
                                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                                const link = document.createElement('a');
                                link.href = URL.createObjectURL(blob);
                                link.setAttribute('download', `am_performance_summary_${new Date().toISOString().split('T')[0]}.csv`);
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                            }} className="cursor-pointer">
                                Export AM Performance Summary (CSV)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                                const exportData = amResponsivenessMetrics.map(m => ({
                                    'AM Name': m.amName,
                                    'Total Assigned Leads': m.totalLeads,
                                    'Leads With Activity': m.leadsWithActivity,
                                    'Leads Without Activity': m.leadsWithoutActivity,
                                    'Avg Time to Interact (Hours)': m.avgTimeToInteractHours !== null ? m.avgTimeToInteractHours.toFixed(1) : 'N/A'
                                }));
                                if (exportData.length === 0) return;
                                const headers = Object.keys(exportData[0]);
                                const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
                                const csvRows = exportData.map(item => headers.map(h => escapeCsv(item[h as keyof typeof item])).join(','));
                                const csvContent = [headers.join(','), ...csvRows].join('\n');
                                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                                const link = document.createElement('a');
                                link.href = URL.createObjectURL(blob);
                                link.setAttribute('download', `am_responsiveness_${new Date().toISOString().split('T')[0]}.csv`);
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                            }} className="cursor-pointer">
                                Export AM Responsiveness Data (CSV)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleExportRevenueAnalysisCSV} className="cursor-pointer">
                                Export Revenue Analysis (CSV)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleExportAppointments(appointmentMetrics.relevantAppointments, 'appointment_metrics')} className="cursor-pointer">
                                Export Appointment Metrics (CSV)
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
            />

            <StatusOutcomeBanner className="mb-6" />

            <Card id="step-am-filters" className="mb-6 border-slate-200/80 shadow-sm bg-white rounded-2xl overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between py-3.5 px-5 bg-slate-50/60 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 text-[#095c7b]">
                        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                            <Filter className="h-4 w-4" />
                        </div>
                        <div>
                            <CardTitle className="text-sm font-bold text-slate-800 leading-none">Report Filters</CardTitle>
                            <p className="text-[11px] text-slate-500 mt-0.5">Filter Account Manager activity, territory, pipeline status, and date ranges</p>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 items-end">
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Company Name</Label>
                            <div className="relative">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                <Input
                                    placeholder="Search company or ID..."
                                    value={selectedCompanyName}
                                    onChange={(e) => setSelectedCompanyName(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            applyFilters();
                                        }
                                    }}
                                    className="h-9 pl-8 pr-8 text-xs bg-white"
                                />
                                {selectedCompanyName && (
                                    <button
                                        type="button"
                                        onClick={() => setSelectedCompanyName('')}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-slate-100"
                                        title="Clear company name"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">AM User</Label>
                            <MultiSelectCombobox
                                options={amOptions}
                                selected={selectedAm}
                                onSelectedChange={setSelectedAm}
                                placeholder="All Account Managers..."
                            />
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Activity Date</Label>
                            <div className="relative w-full">
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <Button variant="outline" className="w-full justify-start text-left font-normal text-xs bg-white h-9 pl-3 pr-8 py-2 overflow-hidden whitespace-nowrap text-ellipsis">
                                            <CalendarIconLucide className="mr-2 h-3 w-3 shrink-0" />
                                            <span className="truncate">
                                                {activityDateRange?.from ? (
                                                    activityDateRange.to ? (
                                                        <>{format(activityDateRange.from, "LLL dd, y")} - {format(activityDateRange.to, "LLL dd, y")}</>
                                                    ) : format(activityDateRange.from, "LLL dd, y")
                                                ) : (
                                                    "All Time"
                                                )}
                                            </span>
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0 flex" align="start">
                                        <Calendar mode="range" selected={activityDateRange} onSelect={setActivityDateRange} initialFocus />
                                    </PopoverContent>
                                </Popover>
                                {activityDateRange && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setActivityDateRange(undefined);
                                        }}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground rounded-full hover:bg-slate-100 p-1"
                                        title="Clear activity date filter"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Lead Entered Date</Label>
                            <div className="relative w-full">
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <Button variant="outline" className="w-full justify-start text-left font-normal text-xs bg-white h-9 pl-3 pr-8 py-2 overflow-hidden whitespace-nowrap text-ellipsis">
                                            <CalendarIconLucide className="mr-2 h-3 w-3 shrink-0" />
                                            <span className="truncate">
                                                {leadEnteredDateRange?.from ? (
                                                    leadEnteredDateRange.to ? (
                                                        <>{format(leadEnteredDateRange.from, "LLL dd, y")} - {format(leadEnteredDateRange.to, "LLL dd, y")}</>
                                                    ) : format(leadEnteredDateRange.from, "LLL dd, y")
                                                ) : (
                                                    "All Time"
                                                )}
                                            </span>
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0 flex" align="start">
                                        <Calendar mode="range" selected={leadEnteredDateRange} onSelect={setLeadEnteredDateRange} initialFocus />
                                    </PopoverContent>
                                </Popover>
                                {leadEnteredDateRange && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setLeadEnteredDateRange(undefined);
                                        }}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground rounded-full hover:bg-slate-100 p-1"
                                        title="Clear lead entered date filter"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                )}
                            </div>
                        </div>
                        {!isFranchiseeRole && (
                            <div className="space-y-2">
                                <Label className="text-xs text-slate-500">Franchisee</Label>
                                <MultiSelectCombobox
                                    options={franchiseeOptions}
                                    selected={selectedFranchisee}
                                    onSelectedChange={setSelectedFranchisee}
                                    placeholder="All Franchisees..."
                                />
                            </div>
                        )}
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Bucket</Label>
                            <MultiSelectCombobox
                                options={bucketOptions}
                                selected={selectedBucket}
                                onSelectedChange={setSelectedBucket}
                                placeholder="All Buckets..."
                            />
                        </div>
                        <div className="space-y-2 flex flex-col justify-end">
                            <label className="flex items-center gap-2 h-9 px-3 rounded-md border border-slate-200 bg-white cursor-pointer select-none hover:bg-slate-50">
                                <input
                                    type="checkbox"
                                    checked={includePartnerPrograms}
                                    onChange={(e) => setIncludePartnerPrograms(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b]"
                                />
                                <span className="text-xs font-medium text-slate-700">Include Partner Programs</span>
                            </label>
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Status</Label>
                            <MultiSelectCombobox
                                options={statusOptions}
                                selected={selectedStatus}
                                onSelectedChange={setSelectedStatus}
                                placeholder="All Statuses..."
                            />
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs text-slate-500">Account Type</Label>
                            <MultiSelectCombobox
                                options={accountTypeOptions}
                                selected={selectedAccountType}
                                onSelectedChange={setSelectedAccountType}
                                placeholder="All Account Types..."
                            />
                        </div>
                        {!isFranchiseeRole && (
                            <div className="space-y-2">
                                <Label className="text-xs text-slate-500">Campaign</Label>
                                <Select value={selectedCampaign} onValueChange={setSelectedCampaign}>
                                    <SelectTrigger className="h-9 bg-white text-xs">
                                        <SelectValue placeholder="All Campaigns" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">All Campaigns</SelectItem>
                                        {availableCampaigns.map((c) => (
                                            <SelectItem key={c.id} value={c.name}>
                                                {c.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                    <div className="flex justify-between items-center pt-2">
                        <Button variant="ghost" onClick={clearFilters} className="h-9 text-xs"><X className="mr-2 h-3 w-3" /> Clear Filters</Button>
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
            </Card>


            {/* Previous Month Realization Cohort Hero Widget */}
            <PrevMonthCohortWidget summary={prevMonthSummary} className="mb-6" />

            {/* Top KPI Cards */}
            <div id="step-am-metrics" className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
                <StatCard
                    title="Filtered Leads"
                    value={displayedLeads.length}
                    icon={Users}
                    description="Matching all selected filters"
                    onClick={() => {
                        setDrillDownData({ title: "Filtered Leads", leads: displayedLeads });
                    }}
                    helpContent="Total number of leads assigned to Account Managers that match the selected filtering criteria."
                />
                <StatCard
                    title="Total Activities"
                    value={metrics.totalActivities}
                    icon={ActivityIcon}
                    description={metrics.totalActivities > 0 ? `${metrics.totalCalls} Calls · ${metrics.totalEmails} Emails · ${metrics.totalMeetings} Meets` : 'No activities found'}
                    onClick={() => {
                        const activeLeadIds = new Set(allActivities.map(a => a.leadId));
                        const activeLeads = displayedLeads.filter(l => activeLeadIds.has(l.id));
                        setDrillDownData({ title: "Leads with Activities", leads: activeLeads });
                    }}
                    helpContent="Total number of touchpoint activities logged, including Calls, Emails, and Meetings during the selected period."
                />
                <StatCard
                    title="Leads with MRR"
                    value={metrics.activeLeadsWithMrrCount}
                    icon={TrendingUp}
                    description="Active leads quoting MRR"
                    onClick={() => {
                        const mrrLeads = displayedLeads.filter(l => calculateMonthlyValue(l) > 0);
                        setDrillDownData({ title: "Leads with Active Pipeline MRR", leads: mrrLeads });
                    }}
                    helpContent="Count of active assigned leads in pipeline (excluding Signed and Lost) that have a quoted MRR value."
                />
                <StatCard
                    title="Pipeline MRR"
                    value={`$${metrics.totalPipelineValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    icon={DollarSign}
                    description="Active Pipeline (Excl. Signed/Lost)"
                    onClick={() => {
                        const mrrLeads = displayedLeads.filter(l => calculateMonthlyValue(l) > 0);
                        setDrillDownData({ title: "Leads with Active Pipeline MRR", leads: mrrLeads });
                    }}
                    helpContent="Active Monthly Recurring Revenue in pipeline based on quotes sent or active opportunities (excluding Signed and Lost leads)."
                />
                <StatCard
                    title="Signed Leads"
                    value={metrics.totalSignedLeadsCount}
                    icon={CheckCircle}
                    description="Converted & Won Customers"
                    onClick={() => {
                        const isLostLead = (l: Lead) => {
                            const st = l.customerStatus || l.status || '';
                            const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
                            return lostStatuses.includes(st) || st.toLowerCase().includes('lost');
                        };
                        const dateRangeFilter = appliedActivityDateRange || appliedLeadEnteredDateRange;
                        const signedLeads = displayedLeads.filter(l => !isLostLead(l) && isSignedLead(l) && isSignedUpInDateRange(l, dateRangeFilter));
                        setDrillDownData({ title: "Signed Leads & Companies", leads: signedLeads });
                    }}
                    helpContent="Total count of active leads and companies that have been marked as Signed / Won (excluding Lost)."
                />
                <StatCard
                    title="Signed MRR"
                    value={`$${metrics.totalSignedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    icon={DollarSign}
                    description="Won / Closed Customer Revenue"
                    onClick={() => {
                        const isLostLead = (l: Lead) => {
                            const st = l.customerStatus || l.status || '';
                            const lostStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
                            return lostStatuses.includes(st) || st.toLowerCase().includes('lost');
                        };
                        const dateRangeFilter = appliedActivityDateRange || appliedLeadEnteredDateRange;
                        const signedLeads = displayedLeads.filter(l => !isLostLead(l) && isSignedLead(l) && isSignedUpInDateRange(l, dateRangeFilter));
                        setDrillDownData({ title: "Signed Leads & Companies", leads: signedLeads });
                    }}
                    helpContent="Total Monthly Recurring Revenue generated by active Signed customers and won leads (excluding Lost)."
                />
            </div>

            <Tabs defaultValue="overview" className="flex-1 flex flex-col">
                <TabsList id="step-am-tabs" className="bg-white border border-slate-200/80 shadow-xs rounded-xl mb-5 inline-flex self-start flex-wrap h-auto p-1.5 gap-1">
                    <TabsTrigger value="overview" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Summary View</TabsTrigger>
                    <TabsTrigger value="activities" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Activity Log</TabsTrigger>
                    <TabsTrigger value="revenue" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Revenue Analysis</TabsTrigger>
                    <TabsTrigger value="effort" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Effort vs Outcome</TabsTrigger>
                    <TabsTrigger value="breakdown" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Activity Breakdown</TabsTrigger>
                    <TabsTrigger value="outcomes" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Status Outcomes</TabsTrigger>
                    <TabsTrigger value="stage_durations" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Stage Durations &amp; Velocity</TabsTrigger>
                    <TabsTrigger value="appointments" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs rounded-lg h-8 px-3 text-xs font-semibold text-slate-600 cursor-pointer transition-all">Appointments</TabsTrigger>
                </TabsList>

                <TabsContent value="overview" className="flex-1 mt-0">
                    <Card className="border-slate-200/80 bg-white rounded-2xl overflow-hidden shadow-sm h-full flex flex-col">
                        <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                                <div>
                                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                                        <span>Performance Summary</span>
                                        <SectionHelp content="A consolidated table showing the total leads, value of leads, logged activities, total effort time, and last contacted date grouped by Account Manager, Status, or Franchisee." />
                                    </CardTitle>
                                    <CardDescription className="text-xs text-slate-500 mt-0.5">Aggregate view of leads, monthly recurring revenue, and touchpoint activities.</CardDescription>
                                </div>
                                <div className="flex items-center gap-3 flex-wrap">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 text-xs font-semibold border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                        onClick={() => {
                                            const data = summaryTab === 'am' ? metrics.summaryByAM : (summaryTab === 'status' ? metrics.summaryByStatus : metrics.summaryByFranchisee);
                                            const exportRows = data.map(g => ({
                                                [summaryTab === 'am' ? 'Account Manager' : summaryTab === 'status' ? 'Status' : 'Franchisee']: g.key,
                                                'Total Leads': g.totalLeads,
                                                'Total MRR Value ($)': g.totalValue.toFixed(2),
                                                'Total Activities': g.totalActivities,
                                                'Duration (Mins)': g.totalDurationMinutes.toFixed(1)
                                            }));
                                            if (exportRows.length === 0) return;
                                            const headers = Object.keys(exportRows[0]);
                                            const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
                                            const csvRows = exportRows.map(item => headers.map(h => escapeCsv(item[h as keyof typeof item])).join(','));
                                            const csvContent = [headers.join(','), ...csvRows].join('\n');
                                            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                                            const link = document.createElement('a');
                                            link.href = URL.createObjectURL(blob);
                                            link.setAttribute('download', `performance_summary_by_${summaryTab}_${new Date().toISOString().split('T')[0]}.csv`);
                                            document.body.appendChild(link);
                                            link.click();
                                            document.body.removeChild(link);
                                        }}
                                    >
                                        <Download className="mr-1.5 h-3.5 w-3.5" /> Export Section CSV
                                    </Button>
                                    <Tabs value={summaryTab} onValueChange={(val: any) => setSummaryTab(val)} className="w-auto">
                                        <TabsList className="grid w-full grid-cols-3 bg-slate-100 p-1 rounded-xl">
                                            <TabsTrigger value="am" className="text-xs rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-2xs">By AM</TabsTrigger>
                                            <TabsTrigger value="status" className="text-xs rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-2xs">By Status</TabsTrigger>
                                            <TabsTrigger value="franchisee" className="text-xs rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-2xs">By Franchisee</TabsTrigger>
                                        </TabsList>
                                    </Tabs>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="p-0 flex-1 overflow-hidden flex flex-col">
                            {summaryChartData.length > 0 && summaryChartData.some(d => d.value > 0) && (
                                <div className="h-[250px] p-6 border-b border-[#095c7b]/10 shrink-0">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={summaryChartData} margin={{ top: 10, right: 30, left: 20, bottom: 30 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} angle={-15} textAnchor="end" />
                                            <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        return (
                                                            <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                                <p className="font-medium text-slate-700">{payload[0].payload.name}</p>
                                                                <p className="text-emerald-600 font-bold mt-1">
                                                                    ${(payload[0].value as number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </p>
                                                                <p className="text-[10px] text-muted-foreground mt-1">Click bar to view leads</p>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const matchedLeads = displayedLeads.filter(l => data.leads.some((gl: any) => gl.id === l.id));
                                                        setDrillDownData({ title: `${summaryTab === 'am' ? 'AM' : summaryTab === 'status' ? 'Status' : 'Franchisee'}: ${data.name}`, leads: matchedLeads });
                                                    }
                                                }}
                                            >
                                                {summaryChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            )}
                            <div className="flex-1 overflow-y-auto bg-slate-50/50">
                                <Table>
                                    <TableHeader className="bg-white sticky top-0 z-10 shadow-sm">
                                        <TableRow>
                                            <TableHead className="w-[300px]">
                                                {summaryTab === 'am' ? 'Account Manager' : summaryTab === 'status' ? 'Status' : 'Franchisee'}
                                            </TableHead>
                                            <TableHead className="text-right">Total Leads</TableHead>
                                            <TableHead className="text-right">Monthly Value (MRR)</TableHead>
                                            <TableHead className="text-right">Activities</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {(() => {
                                            const data = summaryTab === 'am' ? metrics.summaryByAM :
                                                summaryTab === 'status' ? metrics.summaryByStatus :
                                                    metrics.summaryByFranchisee;

                                            if (data.length === 0) {
                                                return (
                                                    <TableRow>
                                                        <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">No data found.</TableCell>
                                                    </TableRow>
                                                );
                                            }

                                            return data.map((group) => {
                                                const groupKey = `${summaryTab}-${group.key}`;

                                                return (
                                                    <TableRow
                                                        key={groupKey}
                                                        className="cursor-pointer transition-colors bg-white hover:bg-[#095c7b]/5"
                                                        onClick={() => {
                                                            const matchedLeads = displayedLeads.filter(l => group.leads.some(gl => gl.id === l.id));
                                                            setDrillDownData({ title: `${summaryTab === 'am' ? 'AM' : summaryTab === 'status' ? 'Status' : 'Franchisee'}: ${group.key}`, leads: matchedLeads });
                                                        }}
                                                    >
                                                        <TableCell className="font-semibold text-[#095c7b]">
                                                            {group.key}
                                                        </TableCell>
                                                        <TableCell className="text-right font-medium">
                                                            {group.totalLeads}
                                                        </TableCell>
                                                        <TableCell className="text-right font-bold text-emerald-600">
                                                            {group.totalValue > 0 ? `$${group.totalValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <div className="flex flex-col items-end gap-1">
                                                                <Badge variant="secondary" className={group.totalActivities > 0 ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"}>
                                                                    {group.totalActivities} Acts
                                                                </Badge>
                                                                {group.totalDurationMinutes > 0 && (
                                                                    <span className="text-[10px] text-slate-500">{Math.round(group.totalDurationMinutes)} min</span>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            });
                                        })()}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Out of Territory Leads Summary Card */}
                    <Card className="border-slate-200/80 bg-white rounded-2xl overflow-hidden shadow-sm mt-6">
                        <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100">
                            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                                <div>
                                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                                        <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                                            <MapPin className="h-4 w-4" />
                                        </div>
                                        <span>Out of Territory &amp; Lost (Out of Territory) Leads</span>
                                        <SectionHelp content="Overview of leads assigned to AMs that are designated as Out of Territory by status or lost reason." />
                                    </CardTitle>
                                    <CardDescription className="text-xs text-slate-500 mt-0.5">Breakdown of Out of Territory status leads and leads marked Lost with reason Out of Territory.</CardDescription>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Badge variant="secondary" className="text-xs font-bold tabular-nums bg-amber-50 text-amber-800 border border-amber-200">
                                        Total: {outOfTerritoryMetrics.totalLeads.length}
                                    </Badge>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                        onClick={handleExportOutOfTerritoryCSV}
                                    >
                                        <Download className="mr-1.5 h-3.5 w-3.5" /> Export Section CSV
                                    </Button>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="p-6 space-y-6">
                            {/* Stat tiles */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div
                                    className="p-4 rounded-xl border bg-amber-50/50 border-amber-200 cursor-pointer hover:bg-amber-100/50 transition-colors"
                                    onClick={() => setDrillDownData({ title: "Total Out of Territory Leads", leads: outOfTerritoryMetrics.totalLeads })}
                                >
                                    <div className="text-xs font-semibold text-amber-700 uppercase tracking-wider">Total Out of Territory</div>
                                    <div className="text-2xl font-bold text-amber-900 mt-1">{outOfTerritoryMetrics.totalLeads.length}</div>
                                    <p className="text-xs text-amber-600 mt-1">Direct Status + Marked Lost</p>
                                </div>
                                <div
                                    className="p-4 rounded-xl border bg-blue-50/50 border-blue-200 cursor-pointer hover:bg-blue-100/50 transition-colors"
                                    onClick={() => setDrillDownData({ title: "Direct Out of Territory Status Leads", leads: outOfTerritoryMetrics.directLeads })}
                                >
                                    <div className="text-xs font-semibold text-blue-700 uppercase tracking-wider">Out of Territory (Status)</div>
                                    <div className="text-2xl font-bold text-blue-900 mt-1">{outOfTerritoryMetrics.directLeads.length}</div>
                                    <p className="text-xs text-blue-600 mt-1">Status set to Out of Territory</p>
                                </div>
                                <div
                                    className="p-4 rounded-xl border bg-rose-50/50 border-rose-200 cursor-pointer hover:bg-rose-100/50 transition-colors"
                                    onClick={() => setDrillDownData({ title: "Lost - Out of Territory Leads", leads: outOfTerritoryMetrics.lostLeads })}
                                >
                                    <div className="text-xs font-semibold text-rose-700 uppercase tracking-wider">Lost (Reason: Out of Territory)</div>
                                    <div className="text-2xl font-bold text-rose-900 mt-1">{outOfTerritoryMetrics.lostLeads.length}</div>
                                    <p className="text-xs text-rose-600 mt-1">Status is Lost with Out of Territory reason</p>
                                </div>
                            </div>

                            {/* Table by AM */}
                            {outOfTerritoryMetrics.byAm.length > 0 ? (
                                <div className="border rounded-lg overflow-hidden">
                                    <Table>
                                        <TableHeader className="bg-slate-50">
                                            <TableRow>
                                                <TableHead>Account Manager</TableHead>
                                                <TableHead className="text-right">Direct Out of Territory</TableHead>
                                                <TableHead className="text-right">Lost (Out of Territory Reason)</TableHead>
                                                <TableHead className="text-right font-bold">Total Out of Territory</TableHead>
                                                <TableHead className="text-right">Action</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {outOfTerritoryMetrics.byAm.map((row) => (
                                                <TableRow key={row.am} className="hover:bg-slate-50/80">
                                                    <TableCell className="font-semibold text-[#095c7b]">{row.am}</TableCell>
                                                    <TableCell
                                                        className="text-right font-medium text-blue-600 cursor-pointer hover:underline"
                                                        onClick={() => setDrillDownData({ title: `${row.am} - Direct Out of Territory Status Leads`, leads: row.leads.filter(isDirectOutOfTerritory) })}
                                                    >
                                                        {row.direct}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-medium text-rose-600 cursor-pointer hover:underline"
                                                        onClick={() => setDrillDownData({ title: `${row.am} - Lost (Out of Territory Reason) Leads`, leads: row.leads.filter(isLostOutOfTerritory) })}
                                                    >
                                                        {row.lost}
                                                    </TableCell>
                                                    <TableCell
                                                        className="text-right font-bold text-slate-900 cursor-pointer hover:underline"
                                                        onClick={() => setDrillDownData({ title: `${row.am} - Total Out of Territory Leads`, leads: row.leads })}
                                                    >
                                                        {row.total}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 text-xs font-semibold text-[#095c7b]"
                                                            onClick={() => setDrillDownData({ title: `${row.am} - Out of Territory Leads`, leads: row.leads })}
                                                        >
                                                            View Leads
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            ) : (
                                <div className="py-6 text-center text-muted-foreground italic bg-slate-50/50 rounded-lg border">
                                    No Out of Territory leads found for the selected filter criteria.
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="activities" className="flex-1 mt-0">
                    {/* Management Charts */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                        <Card className="border-slate-200/80 shadow-sm bg-white rounded-2xl overflow-hidden">
                            <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                                        <span>AM Activity Leaderboard</span>
                                        <SectionHelp content="Ranks Account Managers by their total activity volume (calls, emails, meetings, updates) logged during the period." />
                                    </CardTitle>
                                    <CardDescription className="text-xs text-slate-500 mt-0.5">Total activities logged by each Account Manager in this period</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                    onClick={handleExportActivityLeaderboardCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[250px]">
                                {activityLeaderboardData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={activityLeaderboardData} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                                            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                                            <Tooltip cursor={{ fill: 'rgba(9, 92, 123, 0.03)' }} />
                                            <Legend wrapperStyle={{ fontSize: 11 }} />
                                            <Bar
                                                dataKey="Calls"
                                                stackId="a"
                                                fill="#3b82f6"
                                                name="Calls"
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const amName = data.name;
                                                        const activeLeads = displayedLeads.filter(l => l.activity && l.activity.some(act => act.author === amName && act.type === 'Call' && isActivityDateInRange(act.date)));
                                                        setDrillDownData({ title: `Calls by ${amName}`, leads: activeLeads });
                                                    }
                                                }}
                                            />
                                            <Bar
                                                dataKey="Emails"
                                                stackId="a"
                                                fill="#10b981"
                                                name="Emails"
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const amName = data.name;
                                                        const activeLeads = displayedLeads.filter(l => l.activity && l.activity.some(act => act.author === amName && act.type === 'Email' && isActivityDateInRange(act.date)));
                                                        setDrillDownData({ title: `Emails by ${amName}`, leads: activeLeads });
                                                    }
                                                }}
                                            />
                                            <Bar
                                                dataKey="Meetings"
                                                stackId="a"
                                                fill="#f59e0b"
                                                name="Meetings"
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const amName = data.name;
                                                        const activeLeads = displayedLeads.filter(l => l.activity && l.activity.some(act => act.author === amName && act.type === 'Meeting' && isActivityDateInRange(act.date)));
                                                        setDrillDownData({ title: `Meetings by ${amName}`, leads: activeLeads });
                                                    }
                                                }}
                                            />
                                            <Bar
                                                dataKey="Updates"
                                                stackId="a"
                                                fill="#8b5cf6"
                                                name="Updates"
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const amName = data.name;
                                                        const activeLeads = displayedLeads.filter(l => l.activity && l.activity.some(act => act.author === amName && !['Call', 'Email', 'Meeting'].includes(act.type) && isActivityDateInRange(act.date)));
                                                        setDrillDownData({ title: `Updates by ${amName}`, leads: activeLeads });
                                                    }
                                                }}
                                            />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground text-xs">No activity data available</div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-slate-200/80 shadow-sm bg-white rounded-2xl overflow-hidden">
                            <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                                        <span>Activity Trend Over Time</span>
                                        <SectionHelp content="Daily volume of logged activities (calls, emails, meetings, and updates) to show AM engagement trends over the period." />
                                    </CardTitle>
                                    <CardDescription className="text-xs text-slate-500 mt-0.5">Daily volume of interactions logged by AMs</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                    onClick={handleExportActivityTrendCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[250px]">
                                {activityTrendData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={activityTrendData} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="date" tickFormatter={(str) => {
                                                try {
                                                    return format(new Date(str), 'MMM d');
                                                } catch (e) {
                                                    return str;
                                                }
                                            }} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                                            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                                            <Tooltip />
                                            <Legend wrapperStyle={{ fontSize: 11 }} />
                                            <Line type="monotone" dataKey="Total" stroke="#095c7b" strokeWidth={2.5} name="Total Activity" activeDot={{ r: 6 }} />
                                            <Line type="monotone" dataKey="Calls" stroke="#3b82f6" strokeWidth={1.5} name="Calls" dot={false} />
                                            <Line type="monotone" dataKey="Emails" stroke="#10b981" strokeWidth={1.5} name="Emails" dot={false} />
                                            <Line type="monotone" dataKey="Meetings" stroke="#f59e0b" strokeWidth={1.5} name="Meetings" dot={false} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground text-xs">No activity trend available</div>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    <Card className="border-slate-200/80 shadow-sm flex flex-col bg-white rounded-2xl overflow-hidden mb-6">
                        <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <Phone className="h-4 w-4 text-sky-600" />
                                    <span>AM Aircall Call Performance</span>
                                </CardTitle>
                                <CardDescription className="text-xs text-slate-500 mt-0.5">
                                    Analysis of completed calls (synced via Aircall with a valid Call ID) and their average duration.
                                </CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                onClick={handleExportAircallPerformanceCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="p-4 flex-1">
                            {Object.keys(metrics.amCallStats).length === 0 ? (
                                <div className="text-center py-6 text-muted-foreground text-sm">
                                    No completed calls with valid Call IDs found in this period.
                                </div>
                            ) : (
                                <div className="border rounded-lg overflow-hidden">
                                    <Table>
                                        <TableHeader className="bg-slate-50/50">
                                            <TableRow>
                                                <TableHead>Account Manager</TableHead>
                                                <TableHead className="text-right">Completed Calls</TableHead>
                                                <TableHead className="text-right">Total Duration</TableHead>
                                                <TableHead className="text-right">Avg Call Duration</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {Object.entries(metrics.amCallStats)
                                                .sort((a, b) => b[1].callCount - a[1].callCount)
                                                .map(([amName, stats]) => {
                                                    const avgMins = stats.callCount > 0 ? stats.totalDurationMinutes / stats.callCount : 0;
                                                    const totalMinutesInt = Math.floor(stats.totalDurationMinutes);
                                                    const totalSecondsInt = Math.round((stats.totalDurationMinutes - totalMinutesInt) * 60);
                                                    const avgMinutesInt = Math.floor(avgMins);
                                                    const avgSecondsInt = Math.round((avgMins - avgMinutesInt) * 60);

                                                    return (
                                                        <TableRow key={amName} className="hover:bg-slate-50/50">
                                                            <TableCell className="font-semibold text-slate-800">{amName}</TableCell>
                                                            <TableCell className="text-right font-medium text-blue-600">{stats.callCount}</TableCell>
                                                            <TableCell className="text-right text-slate-600">
                                                                {totalMinutesInt > 0 ? `${totalMinutesInt}m ` : ''}{totalSecondsInt}s
                                                            </TableCell>
                                                            <TableCell className="text-right font-semibold text-emerald-600">
                                                                {avgMinutesInt > 0 ? `${avgMinutesInt}m ` : ''}{avgSecondsInt}s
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

                    <Card className="border-slate-200/80 shadow-sm flex flex-col bg-white rounded-2xl overflow-hidden">
                        <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-base font-bold text-slate-900">Grouped Activity Logs</CardTitle>
                                <CardDescription className="text-xs text-slate-500 mt-0.5">Activities grouped by Account Manager and Lead for accountability tracking.</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                onClick={handleExportGroupedActivitiesCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="p-4 flex-1">
                            {groupedActivities.length === 0 ? (
                                <div className="text-center py-12 text-muted-foreground text-sm">
                                    No activities logged in this period.
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    {groupedActivities.map(group => {
                                        const isAuthorExpanded = !!expandedAuthors[group.authorName];
                                        return (
                                            <Card key={group.authorName} className="border border-slate-200 overflow-hidden shadow-none">
                                                {/* Author Level Header */}
                                                <div
                                                    onClick={() => toggleAuthor(group.authorName)}
                                                    className="bg-slate-50/80 px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-100/80 transition-colors border-b border-slate-200/60"
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <div className="p-1.5 bg-[#095c7b]/10 rounded-full text-[#095c7b]">
                                                            <Users className="h-4 w-4" />
                                                        </div>
                                                        <div>
                                                            <h3 className="font-semibold text-slate-800 text-sm">{group.authorName}</h3>
                                                            <p className="text-xs text-slate-500">{group.leads.length} leads contacted · {group.totalCount} activities recorded</p>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        {group.latestDate && (
                                                            <span className="text-[10px] bg-slate-200/60 text-slate-600 px-2 py-0.5 rounded-full font-medium">
                                                                Active: {format(new Date(group.latestDate), 'MMM d, h:mm a')}
                                                            </span>
                                                        )}
                                                        {isAuthorExpanded ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                                                    </div>
                                                </div>

                                                {/* Leads Grouped under this Author */}
                                                {isAuthorExpanded && (
                                                    <div className="divide-y divide-slate-100 p-2 bg-slate-50/20">
                                                        {group.leads.map(leadItem => {
                                                            const leadKey = `${group.authorName}-${leadItem.leadId}`;
                                                            const isLeadExpanded = !!expandedLeads[leadKey];
                                                            return (
                                                                <div key={leadItem.leadId} className="p-1">
                                                                    <div
                                                                        onClick={() => toggleLead(leadKey)}
                                                                        className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-slate-100/50 rounded transition-colors"
                                                                    >
                                                                        <div className="flex items-center gap-2">
                                                                            <Building className="h-3.5 w-3.5 text-slate-400" />
                                                                            <span className="text-xs font-semibold text-slate-700">{leadItem.leadName}</span>
                                                                            <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4">
                                                                                {leadItem.activities.length} acts
                                                                            </Badge>
                                                                        </div>
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="text-[10px] text-slate-400">
                                                                                Last activity: {format(new Date(leadItem.latestActivityDate), 'MMM d')}
                                                                            </span>
                                                                            {isLeadExpanded ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                                                                        </div>
                                                                    </div>

                                                                    {/* Activities under this Lead */}
                                                                    {isLeadExpanded && (
                                                                        <div className="mt-1 ml-6 mr-2 border border-slate-100 rounded-md overflow-hidden bg-white shadow-sm">
                                                                            <Table>
                                                                                <TableHeader className="bg-slate-50/50">
                                                                                    <TableRow>
                                                                                        <TableHead className="w-[120px] py-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Date</TableHead>
                                                                                        <TableHead className="w-[80px] py-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Type</TableHead>
                                                                                        <TableHead className="py-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Notes</TableHead>
                                                                                    </TableRow>
                                                                                </TableHeader>
                                                                                <TableBody>
                                                                                    {leadItem.activities.map(act => (
                                                                                        <TableRow key={act.id} className="hover:bg-slate-50/20">
                                                                                            <TableCell className="text-[11px] text-slate-500 py-2 whitespace-nowrap">
                                                                                                {format(new Date(act.date), 'MMM d, yyyy h:mm a')}
                                                                                            </TableCell>
                                                                                            <TableCell className="py-2">
                                                                                                <Badge variant="outline" className={`text-[9px] px-1 py-0.5 ${act.type === 'Call' ? 'bg-indigo-50 text-indigo-700 border-indigo-200/50' :
                                                                                                        act.type === 'Email' ? 'bg-blue-50 text-blue-700 border-blue-200/50' :
                                                                                                            act.type === 'Meeting' ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50' :
                                                                                                                'bg-slate-50 text-slate-700 border-slate-200/50'
                                                                                                    }`}>
                                                                                                    {act.type}
                                                                                                </Badge>
                                                                                            </TableCell>
                                                                                            <TableCell className="text-[11px] text-slate-600 py-2">
                                                                                                <div className="line-clamp-2" dangerouslySetInnerHTML={{ __html: act.notes }} />
                                                                                            </TableCell>
                                                                                        </TableRow>
                                                                                    ))}
                                                                                </TableBody>
                                                                            </Table>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </Card>
                                        );
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card className="border-slate-200/80 shadow-sm flex flex-col bg-white rounded-2xl overflow-hidden mt-6">
                        <CardHeader className="py-4 px-5 bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                                    <span>AM Responsiveness &amp; Coverage Summary</span>
                                    <SectionHelp content="Measures how quickly an Account Manager makes their first contact (activity) on a lead after the lead is assigned to them, and counts leads that haven't been contacted." />
                                </CardTitle>
                                <CardDescription className="text-xs text-slate-500 mt-0.5">Number of leads assigned, activity coverage, and average time taken to start interacting.</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-[#095c7b]/5 rounded-xl bg-white cursor-pointer"
                                onClick={handleExportResponsivenessCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="p-4 flex-1">
                            {amResponsivenessMetrics.length === 0 ? (
                                <div className="text-center py-12 text-muted-foreground text-sm">
                                    No assigned AM leads found.
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <Table>
                                        <TableHeader className="bg-slate-50/50">
                                            <TableRow>
                                                <TableHead>Account Manager</TableHead>
                                                <TableHead className="text-right">Leads Assigned</TableHead>
                                                <TableHead className="text-right">Leads with Activity</TableHead>
                                                <TableHead className="text-right">Leads without Activity</TableHead>
                                                <TableHead className="text-right">Avg. Response Time</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {amResponsivenessMetrics.map(amMetric => {
                                                const coveragePct = amMetric.totalLeads > 0
                                                    ? Math.round((amMetric.leadsWithActivity / amMetric.totalLeads) * 100)
                                                    : 0;

                                                return (
                                                    <TableRow
                                                        key={amMetric.amName}
                                                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                                                        onClick={() => {
                                                            const matchedLeads = displayedLeads.filter(l => amMetric.leadsDetails.some(ld => ld.leadId === l.id));
                                                            setDrillDownData({ title: `Responsiveness Details: ${amMetric.amName}`, leads: matchedLeads });
                                                        }}
                                                    >
                                                        <TableCell className="font-semibold text-[#095c7b]">
                                                            {amMetric.amName}
                                                        </TableCell>
                                                        <TableCell className="text-right font-medium">{amMetric.totalLeads}</TableCell>
                                                        <TableCell className="text-right text-emerald-600 font-medium">
                                                            {amMetric.leadsWithActivity} ({coveragePct}%)
                                                        </TableCell>
                                                        <TableCell className="text-right text-amber-600 font-medium">
                                                            {amMetric.leadsWithoutActivity} ({100 - coveragePct}%)
                                                        </TableCell>
                                                        <TableCell className="text-right font-semibold text-indigo-600">
                                                            {formatHours(amMetric.avgTimeToInteractHours)}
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
                </TabsContent>

                <TabsContent value="revenue" className="flex-1 mt-0 space-y-4">
                    <div className="flex justify-between items-center bg-white/80 p-3 rounded-lg border border-[#095c7b]/10 backdrop-blur-sm">
                        <div>
                            <h2 className="text-base font-bold text-[#095c7b]">Revenue &amp; Pipeline MRR Breakdown</h2>
                            <p className="text-xs text-slate-500">Overview of active pipeline revenue distributions across statuses, lead types, buckets, and account managers.</p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs font-semibold border-[#095c7b]/20 text-[#095c7b] hover:bg-[#095c7b]/10"
                            onClick={handleExportRevenueAnalysisCSV}
                        >
                            <Download className="mr-1.5 h-3.5 w-3.5" /> Export Revenue CSV
                        </Button>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-full">
                        <Card className="border-[#095c7b]/10 shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg text-[#095c7b] flex items-center gap-1.5">
                                        <span>Pipeline Value by Status</span>
                                        <SectionHelp content="Sum of potential monthly recurring revenue (MRR) grouped by their current lifecycle status." />
                                    </CardTitle>
                                    <CardDescription>Distribution of potential MRR across lead statuses.</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportPipelineValueByStatusCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[400px]">
                                {statusChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={statusChartData} margin={{ top: 25, right: 30, left: 20, bottom: 60 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="status" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} angle={-45} textAnchor="end" />
                                            <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        const item = payload[0].payload;
                                                        return (
                                                            <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                                <p className="font-medium text-slate-700">{item.status}</p>
                                                                <p className="text-emerald-600 font-bold mt-1">
                                                                    ${(item.value as number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </p>
                                                                <p className="text-xs text-slate-500 mt-1 font-medium">
                                                                    {item.leadCount} lead{item.leadCount === 1 ? '' : 's'}
                                                                </p>
                                                            </div>
                                                        );
                                                    }
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.status) {
                                                        const matches = displayedLeads.filter(l => (l.customerStatus || l.status) === data.status);
                                                        setDrillDownData({ title: `Leads - Status: ${data.status}`, leads: matches });
                                                    }
                                                }}
                                            >
                                                <LabelList dataKey="leadCount" position="top" style={{ fontSize: '11px', fontWeight: 600, fill: '#475569' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                {statusChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">
                                        No value data available.
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg text-[#095c7b]">Pipeline Value by Lead Type</CardTitle>
                                    <CardDescription>Distribution of potential MRR across lead types (e.g., B2B, B2C).</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportPipelineValueByLeadTypeCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[400px]">
                                {leadTypeChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={leadTypeChartData} margin={{ top: 25, right: 30, left: 20, bottom: 60 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="type" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} angle={-45} textAnchor="end" />
                                            <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        const item = payload[0].payload;
                                                        return (
                                                            <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                                <p className="font-medium text-slate-700">{item.type}</p>
                                                                <p className="text-emerald-600 font-bold mt-1">
                                                                    ${(item.value as number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </p>
                                                                <p className="text-xs text-slate-500 mt-1 font-medium">
                                                                    {item.leadCount} lead{item.leadCount === 1 ? '' : 's'}
                                                                </p>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.type) {
                                                        const matches = displayedLeads.filter(l => (l.leadType || 'Unknown') === data.type);
                                                        setDrillDownData({ title: `Leads - Type: ${data.type}`, leads: matches });
                                                    }
                                                }}
                                            >
                                                <LabelList dataKey="leadCount" position="top" style={{ fontSize: '11px', fontWeight: 600, fill: '#475569' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                {leadTypeChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">
                                        No value data available.
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg text-[#095c7b]">Pipeline Value by Lead Bucket</CardTitle>
                                    <CardDescription>Distribution of potential MRR across lead buckets.</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportPipelineValueByBucketCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[400px]">
                                {bucketChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={bucketChartData} margin={{ top: 25, right: 30, left: 20, bottom: 60 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="bucket" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} angle={-45} textAnchor="end" />
                                            <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        const item = payload[0].payload;
                                                        return (
                                                            <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                                <p className="font-medium text-slate-700">{item.bucket}</p>
                                                                <p className="text-emerald-600 font-bold mt-1">
                                                                    ${(item.value as number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </p>
                                                                <p className="text-xs text-slate-500 mt-1 font-medium">
                                                                    {item.leadCount} lead{item.leadCount === 1 ? '' : 's'}
                                                                </p>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.bucket) {
                                                        const matches = displayedLeads.filter(l => {
                                                            const bucketRaw = l.bucket || 'Unassigned';
                                                            const bucketName = String(bucketRaw).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                                                            return bucketName === data.bucket;
                                                        });
                                                        setDrillDownData({ title: `Leads - Bucket: ${data.bucket}`, leads: matches });
                                                    }
                                                }}
                                            >
                                                <LabelList dataKey="leadCount" position="top" style={{ fontSize: '11px', fontWeight: 600, fill: '#475569' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                {bucketChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">
                                        No value data available.
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg text-[#095c7b]">Pipeline Value by Account Manager</CardTitle>
                                    <CardDescription>Distribution of potential MRR across assigned Account Managers.</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportPipelineValueByAmCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="h-[400px]">
                                {amChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={amChartData} margin={{ top: 25, right: 30, left: 20, bottom: 60 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                            <XAxis dataKey="am" tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} angle={-45} textAnchor="end" />
                                            <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 12 }} axisLine={false} tickLine={false} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        const item = payload[0].payload;
                                                        return (
                                                            <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                                <p className="font-medium text-slate-700">{item.am}</p>
                                                                <p className="text-emerald-600 font-bold mt-1">
                                                                    ${(item.value as number).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </p>
                                                                <p className="text-xs text-slate-500 mt-1 font-medium">
                                                                    {item.leadCount} lead{item.leadCount === 1 ? '' : 's'}
                                                                </p>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.am) {
                                                        const matches = displayedLeads.filter(l => (l.accountManagerAssigned || 'Unassigned') === data.am);
                                                        setDrillDownData({ title: `Leads - AM: ${data.am}`, leads: matches });
                                                    }
                                                }}
                                            >
                                                <LabelList dataKey="leadCount" position="top" style={{ fontSize: '11px', fontWeight: 600, fill: '#475569' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                {amChartData.map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">
                                        No value data available.
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm lg:col-span-2">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg text-[#095c7b]">High Value Opportunities</CardTitle>
                                    <CardDescription>Top leads by Monthly Recurring Revenue.</CardDescription>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportHighValueLeadsCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="p-0">
                                <div className="max-h-[400px] overflow-y-auto px-6 pb-6">
                                    <div className="space-y-4 mt-2">
                                        {metrics.valueByLead.filter(l => l.value > 0).slice(0, 10).map((lead, idx) => (
                                            <div key={lead.id} className="flex items-center justify-between p-3 bg-white border border-slate-100 rounded-lg shadow-sm hover:shadow-md transition-shadow cursor-pointer" onClick={() => window.open(`/leads/${lead.id}`, '_blank')}>
                                                <div className="flex items-center gap-3">
                                                    <div className="h-8 w-8 rounded-full bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b] font-bold text-xs">
                                                        #{idx + 1}
                                                    </div>
                                                    <div>
                                                        <h4 className="font-semibold text-sm text-[#095c7b]">{lead.name}</h4>
                                                        <p className="text-xs text-slate-500 mt-0.5">{lead.status}</p>
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="font-bold text-emerald-600">
                                                        ${lead.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                    </div>
                                                    <p className="text-[10px] text-slate-400 mt-0.5">{lead.activityCount} Activities</p>
                                                </div>
                                            </div>
                                        ))}
                                        {metrics.valueByLead.filter(l => l.value > 0).length === 0 && (
                                            <div className="text-center py-8 text-muted-foreground">No leads with calculated value.</div>
                                        )}
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Signed Revenue & Customers Analysis Section */}
                        <Card className="border border-emerald-200/60 shadow-sm lg:col-span-2 bg-gradient-to-b from-white to-emerald-50/20">
                            <CardHeader className="border-b border-emerald-100 pb-4">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                    <div>
                                        <CardTitle className="text-lg text-emerald-950 flex items-center gap-2 font-bold">
                                            <CheckCircle className="h-5 w-5 text-emerald-600" />
                                            <span>Signed Revenue &amp; Customers Analysis</span>
                                        </CardTitle>
                                        <CardDescription className="text-slate-600 mt-0.5">
                                            Breakdown of won leads &amp; signed customers and closed MRR, categorized by Bucket, Lead Type, and Account Manager.
                                        </CardDescription>
                                    </div>
                                    <div className="flex items-center gap-3 shrink-0">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs text-emerald-800 border-emerald-300 hover:bg-emerald-100/50"
                                            onClick={handleExportSignedRevenueCSV}
                                        >
                                            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                        </Button>
                                        <div className="bg-emerald-100/80 px-3 py-1.5 rounded-lg border border-emerald-200 text-right">
                                            <div className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Signed Customers</div>
                                            <div className="text-base font-extrabold text-emerald-950">{signedLeadsData.totalSignedCount}</div>
                                        </div>
                                        <div className="bg-emerald-100/80 px-3 py-1.5 rounded-lg border border-emerald-200 text-right">
                                            <div className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Total Signed MRR</div>
                                            <div className="text-base font-extrabold text-emerald-700">
                                                ${signedLeadsData.totalSignedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="p-4 space-y-6">
                                {/* 3 Breakdown Graphs */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {/* By Bucket */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Signed MRR by Bucket</h4>
                                        <div className="h-[220px]">
                                            {signedLeadsData.byBucket.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={signedLeadsData.byBucket} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="bucket" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.bucket}</p>
                                                                            <p className="text-emerald-600 font-semibold mt-1">Signed MRR: ${item.signedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Signed Customer{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="signedMrr"
                                                            fill="#059669"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.bucket) {
                                                                    const item = signedLeadsData.byBucket.find(b => b.bucket === data.bucket);
                                                                    if (item) setDrillDownData({ title: `Signed Customers - Bucket: ${data.bucket}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No signed customers data</div>
                                            )}
                                        </div>
                                    </div>

                                    {/* By Lead Type */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Signed MRR by Lead Type</h4>
                                        <div className="h-[220px]">
                                            {signedLeadsData.byLeadType.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={signedLeadsData.byLeadType} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="type" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.type}</p>
                                                                            <p className="text-emerald-600 font-semibold mt-1">Signed MRR: ${item.signedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Signed Customer{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="signedMrr"
                                                            fill="#10b981"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.type) {
                                                                    const item = signedLeadsData.byLeadType.find(t => t.type === data.type);
                                                                    if (item) setDrillDownData({ title: `Signed Customers - Type: ${data.type}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No signed customers data</div>
                                            )}
                                        </div>
                                    </div>

                                    {/* By Account Manager */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Signed MRR by Account Manager</h4>
                                        <div className="h-[220px]">
                                            {signedLeadsData.byAm.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={signedLeadsData.byAm} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="am" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.am}</p>
                                                                            <p className="text-emerald-600 font-semibold mt-1">Signed MRR: ${item.signedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Signed Customer{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="signedMrr"
                                                            fill="#047857"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.am) {
                                                                    const item = signedLeadsData.byAm.find(a => a.am === data.am);
                                                                    if (item) setDrillDownData({ title: `Signed Customers - AM: ${data.am}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No signed customers data</div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Table of Signed Leads */}
                                <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
                                    <div className="px-4 py-3 bg-emerald-50/40 border-b border-slate-200 flex items-center justify-between">
                                        <h4 className="text-xs font-bold text-emerald-950 uppercase tracking-wide">List of Signed Leads &amp; Customers</h4>
                                        <span className="text-xs text-slate-500 font-medium">{signedLeadsData.signedList.length} leads</span>
                                    </div>
                                    <div className="max-h-[350px] overflow-y-auto">
                                        {signedLeadsData.signedList.length === 0 ? (
                                            <div className="text-center py-8 text-muted-foreground text-xs">No signed leads found in this period.</div>
                                        ) : (
                                            <Table>
                                                <TableHeader className="bg-slate-50 sticky top-0">
                                                    <TableRow>
                                                        <TableHead className="text-xs font-bold text-slate-600">Company Name</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Account Manager</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Bucket</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Lead Type</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Status</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600 text-right">Signed MRR</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600 text-center">Action</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {signedLeadsData.signedList.map((item) => (
                                                        <TableRow key={item.id} className="hover:bg-emerald-50/20 text-xs">
                                                            <TableCell className="font-semibold text-slate-800">{item.companyName}</TableCell>
                                                            <TableCell className="text-slate-600">{item.accountManager}</TableCell>
                                                            <TableCell><Badge variant="outline" className="text-[10px] font-normal">{item.bucket}</Badge></TableCell>
                                                            <TableCell className="text-slate-600">{item.leadType}</TableCell>
                                                            <TableCell><Badge variant="secondary" className="bg-emerald-100 text-emerald-700 text-[10px]">{item.status}</Badge></TableCell>
                                                            <TableCell className="text-right font-bold text-emerald-600">
                                                                ${item.signedMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </TableCell>
                                                            <TableCell className="text-center">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="h-6 px-2 text-xs text-[#095c7b] hover:bg-[#095c7b]/10"
                                                                    onClick={() => window.open((item.lead as any).isCompany ? `/companies/${item.id}` : `/leads/${item.id}`, '_blank')}
                                                                >
                                                                    View <ExternalLink className="h-3 w-3 ml-1" />
                                                                </Button>
                                                            </TableCell>
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        )}
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Lost Revenue & Churned Leads Analysis Section */}
                        <Card className="border border-rose-200/60 shadow-sm lg:col-span-2 bg-gradient-to-b from-white to-rose-50/20">
                            <CardHeader className="border-b border-rose-100 pb-4">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                    <div>
                                        <CardTitle className="text-lg text-rose-950 flex items-center gap-2 font-bold">
                                            <TrendingUp className="h-5 w-5 text-rose-600 rotate-180" />
                                            <span>Lost Revenue &amp; Churned Leads Analysis</span>
                                        </CardTitle>
                                        <CardDescription className="text-slate-600 mt-0.5">
                                            Breakdown of leads marked Lost and lost MRR, categorized by Bucket, Lead Type, and Account Manager.
                                        </CardDescription>
                                    </div>
                                    <div className="flex items-center gap-3 shrink-0">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs text-rose-800 border-rose-300 hover:bg-rose-100/50"
                                            onClick={handleExportLostRevenueCSV}
                                        >
                                            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                        </Button>
                                        <div className="bg-rose-100/80 px-3 py-1.5 rounded-lg border border-rose-200 text-right">
                                            <div className="text-[10px] uppercase font-bold text-rose-800 tracking-wider">Total Lost Leads</div>
                                            <div className="text-base font-extrabold text-rose-950">{lostLeadsData.totalLostCount}</div>
                                        </div>
                                        <div className="bg-rose-100/80 px-3 py-1.5 rounded-lg border border-rose-200 text-right">
                                            <div className="text-[10px] uppercase font-bold text-rose-800 tracking-wider">Total Lost MRR</div>
                                            <div className="text-base font-extrabold text-rose-700">
                                                ${lostLeadsData.totalLostMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent className="p-4 space-y-6">
                                {/* 3 Breakdown Graphs */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {/* By Bucket */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Lost MRR by Bucket</h4>
                                        <div className="h-[220px]">
                                            {lostLeadsData.byBucket.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={lostLeadsData.byBucket} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="bucket" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(244, 63, 94, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.bucket}</p>
                                                                            <p className="text-rose-600 font-semibold mt-1">Lost MRR: ${item.lostMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Lost Lead{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="lostMrr"
                                                            fill="#e11d48"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.bucket) {
                                                                    const item = lostLeadsData.byBucket.find(b => b.bucket === data.bucket);
                                                                    if (item) setDrillDownData({ title: `Lost Leads - Bucket: ${data.bucket}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No lost leads data</div>
                                            )}
                                        </div>
                                    </div>

                                    {/* By Lead Type */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Lost MRR by Lead Type</h4>
                                        <div className="h-[220px]">
                                            {lostLeadsData.byLeadType.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={lostLeadsData.byLeadType} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="type" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(244, 63, 94, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.type}</p>
                                                                            <p className="text-rose-600 font-semibold mt-1">Lost MRR: ${item.lostMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Lost Lead{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="lostMrr"
                                                            fill="#f43f5e"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.type) {
                                                                    const item = lostLeadsData.byLeadType.find(t => t.type === data.type);
                                                                    if (item) setDrillDownData({ title: `Lost Leads - Type: ${data.type}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No lost leads data</div>
                                            )}
                                        </div>
                                    </div>

                                    {/* By Account Manager */}
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                                        <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase tracking-wide">Lost MRR by Account Manager</h4>
                                        <div className="h-[220px]">
                                            {lostLeadsData.byAm.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={lostLeadsData.byAm} margin={{ top: 25, right: 10, left: -10, bottom: 40 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                                        <XAxis dataKey="am" tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} angle={-35} textAnchor="end" />
                                                        <YAxis tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                                        <Tooltip
                                                            cursor={{ fill: 'rgba(244, 63, 94, 0.05)' }}
                                                            content={({ active, payload }) => {
                                                                if (active && payload && payload.length) {
                                                                    const item = payload[0].payload;
                                                                    return (
                                                                        <div className="bg-white border border-slate-200 p-2.5 rounded shadow-md text-xs">
                                                                            <p className="font-bold text-slate-800">{item.am}</p>
                                                                            <p className="text-rose-600 font-semibold mt-1">Lost MRR: ${item.lostMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                                                                            <p className="text-slate-500">{item.count} Lost Lead{item.count === 1 ? '' : 's'}</p>
                                                                        </div>
                                                                    );
                                                                }
                                                                return null;
                                                            }}
                                                        />
                                                        <Bar
                                                            dataKey="lostMrr"
                                                            fill="#be123c"
                                                            radius={[4, 4, 0, 0]}
                                                            className="cursor-pointer"
                                                            onClick={(data) => {
                                                                if (data && data.am) {
                                                                    const item = lostLeadsData.byAm.find(a => a.am === data.am);
                                                                    if (item) setDrillDownData({ title: `Lost Leads - AM: ${data.am}`, leads: item.leads });
                                                                }
                                                            }}
                                                        >
                                                            <LabelList dataKey="count" position="top" style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }} formatter={(val: any) => `${val} lead${val === 1 ? '' : 's'}`} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No lost leads data</div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Table of Lost Leads */}
                                <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
                                    <div className="px-4 py-3 bg-rose-50/40 border-b border-slate-200 flex items-center justify-between">
                                        <h4 className="text-xs font-bold text-rose-950 uppercase tracking-wide">List of Lost Leads &amp; Lost MRR</h4>
                                        <span className="text-xs text-slate-500 font-medium">{lostLeadsData.lostList.length} leads</span>
                                    </div>
                                    <div className="max-h-[350px] overflow-y-auto">
                                        {lostLeadsData.lostList.length === 0 ? (
                                            <div className="text-center py-8 text-muted-foreground text-xs">No lost leads found in this period.</div>
                                        ) : (
                                            <Table>
                                                <TableHeader className="bg-slate-50 sticky top-0">
                                                    <TableRow>
                                                        <TableHead className="text-xs font-bold text-slate-600">Company Name</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Account Manager</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Bucket</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Lead Type</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600">Status</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600 text-right">Lost MRR</TableHead>
                                                        <TableHead className="text-xs font-bold text-slate-600 text-center">Action</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {lostLeadsData.lostList.map((item) => (
                                                        <TableRow key={item.id} className="hover:bg-rose-50/20 text-xs">
                                                            <TableCell className="font-semibold text-slate-800">{item.companyName}</TableCell>
                                                            <TableCell className="text-slate-600">{item.accountManager}</TableCell>
                                                            <TableCell><Badge variant="outline" className="text-[10px] font-normal">{item.bucket}</Badge></TableCell>
                                                            <TableCell className="text-slate-600">{item.leadType}</TableCell>
                                                            <TableCell><Badge variant="secondary" className="bg-rose-100 text-rose-700 text-[10px]">{item.status}</Badge></TableCell>
                                                            <TableCell className="text-right font-bold text-rose-600">
                                                                ${item.lostMrr.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </TableCell>
                                                            <TableCell className="text-center">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="h-6 px-2 text-xs text-[#095c7b] hover:bg-[#095c7b]/10"
                                                                    onClick={() => window.open(`/leads/${item.id}`, '_blank')}
                                                                >
                                                                    View <ExternalLink className="h-3 w-3 ml-1" />
                                                                </Button>
                                                            </TableCell>
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        )}
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                <TabsContent value="effort" className="flex-1 mt-0">
                    <Card className="border-[#095c7b]/10 shadow-sm h-[600px] flex flex-col">
                        <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-lg text-[#095c7b] flex items-center gap-1.5">
                                    <span>Effort vs Outcome Matrix</span>
                                    <SectionHelp content="Scatter chart plotting AM effort (total duration of activities in minutes) on the X-axis against outcomes (total lead value) on the Y-axis." />
                                </CardTitle>
                                <CardDescription>Correlation between AM effort (activities) and resulting Deal Value (MRR).</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={handleExportEffortMatrixCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="flex-1 p-6">
                            {scatterData.length > 0 ? (
                                <ResponsiveContainer width="100%" height="100%">
                                    <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                                        <CartesianGrid strokeDasharray="3 3" />
                                        <XAxis type="number" dataKey="activities" name="Activities" tick={{ fill: '#64748b' }} label={{ value: 'Total Activities', offset: -10, position: 'insideBottom', fill: '#64748b', fontSize: 12 }} />
                                        <YAxis type="number" dataKey="value" name="Pipeline MRR" tickFormatter={(val) => `$${val}`} tick={{ fill: '#64748b' }} label={{ value: 'Pipeline MRR ($)', angle: -90, position: 'insideLeft', fill: '#64748b', fontSize: 12 }} />
                                        <ZAxis type="number" dataKey="duration" range={[50, 400]} name="Duration (Mins)" />
                                        <Tooltip
                                            cursor={{ strokeDasharray: '3 3' }}
                                            content={({ active, payload }) => {
                                                if (active && payload && payload.length) {
                                                    const data = payload[0].payload;
                                                    return (
                                                        <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                            <p className="font-bold text-[#095c7b]">{data.name}</p>
                                                            <p className="text-sm text-slate-600 mt-1">Status: {data.status}</p>
                                                            <p className="text-sm text-slate-600">Activities: {data.activities}</p>
                                                            <p className="text-sm text-slate-600">Duration: {data.duration} mins</p>
                                                            <p className="text-emerald-600 font-bold mt-1">MRR: ${data.value.toLocaleString()}</p>
                                                        </div>
                                                    );
                                                }
                                                return null;
                                            }}
                                        />
                                        <Scatter name="Leads" data={scatterData} fill="#095c7b" opacity={0.6} />
                                    </ScatterChart>
                                </ResponsiveContainer>
                            ) : (
                                <div className="h-full flex items-center justify-center text-muted-foreground">No effort vs outcome data available.</div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="breakdown" className="flex-1 mt-0">
                    <Card className="border-[#095c7b]/10 shadow-sm h-[600px] flex flex-col">
                        <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-lg text-[#095c7b]">Activity Breakdown per Lead</CardTitle>
                                <CardDescription>Top 20 Leads by Activity Volume broken down by interaction type.</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={handleExportActivityBreakdownCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="flex-1 p-6">
                            {activityBreakdownData.length > 0 ? (
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={activityBreakdownData} margin={{ top: 20, right: 30, left: 20, bottom: 80 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                        <XAxis dataKey="name" angle={-45} textAnchor="end" tick={{ fill: '#64748b', fontSize: 11 }} interval={0} />
                                        <YAxis />
                                        <Tooltip
                                            content={({ active, payload, label }) => {
                                                if (active && payload && payload.length) {
                                                    const total = payload.reduce((sum, entry) => sum + (entry.value as number), 0);
                                                    const duration = payload[0]?.payload?.durationMinutes || 0;
                                                    return (
                                                        <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg min-w-[150px]">
                                                            <p className="font-bold text-[#095c7b] mb-2">{label}</p>
                                                            {payload.map((entry: any, index: number) => (
                                                                <div key={index} className="flex justify-between text-sm mb-1">
                                                                    <span style={{ color: entry.color }}>{entry.name}:</span>
                                                                    <span className="font-medium">{entry.value}</span>
                                                                </div>
                                                            ))}
                                                            <div className="border-t mt-2 pt-2 flex justify-between text-sm font-bold">
                                                                <span>Total:</span>
                                                                <span>{total}</span>
                                                            </div>
                                                            <div className="flex justify-between text-xs text-slate-500 mt-1">
                                                                <span>Time spent:</span>
                                                                <span>{Math.round(duration)} mins</span>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                return null;
                                            }}
                                        />
                                        <Bar
                                            dataKey="Calls"
                                            stackId="a"
                                            fill="hsl(var(--chart-1))"
                                            className="cursor-pointer"
                                            onClick={(data) => {
                                                if (data && data.name) {
                                                    const matched = displayedLeads.filter(l => l.companyName === data.name);
                                                    setDrillDownData({ title: `Lead Details: ${data.name}`, leads: matched });
                                                }
                                            }}
                                        />
                                        <Bar
                                            dataKey="Emails"
                                            stackId="a"
                                            fill="hsl(var(--chart-2))"
                                            className="cursor-pointer"
                                            onClick={(data) => {
                                                if (data && data.name) {
                                                    const matched = displayedLeads.filter(l => l.companyName === data.name);
                                                    setDrillDownData({ title: `Lead Details: ${data.name}`, leads: matched });
                                                }
                                            }}
                                        />
                                        <Bar
                                            dataKey="Meetings"
                                            stackId="a"
                                            fill="hsl(var(--chart-3))"
                                            className="cursor-pointer"
                                            onClick={(data) => {
                                                if (data && data.name) {
                                                    const matched = displayedLeads.filter(l => l.companyName === data.name);
                                                    setDrillDownData({ title: `Lead Details: ${data.name}`, leads: matched });
                                                }
                                            }}
                                        />
                                        <Bar
                                            dataKey="Updates"
                                            stackId="a"
                                            fill="hsl(var(--chart-4))"
                                            className="cursor-pointer"
                                            onClick={(data) => {
                                                if (data && data.name) {
                                                    const matched = displayedLeads.filter(l => l.companyName === data.name);
                                                    setDrillDownData({ title: `Lead Details: ${data.name}`, leads: matched });
                                                }
                                            }}
                                        />
                                    </BarChart>
                                </ResponsiveContainer>
                            ) : (
                                <div className="h-full flex items-center justify-center text-muted-foreground">No breakdown data available.</div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="outcomes" className="flex-1 mt-0">
                    <Card className="border-[#095c7b]/10 shadow-sm h-[600px] flex flex-col">
                        <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-lg text-[#095c7b]">Activity Outcomes (Customer Status)</CardTitle>
                                <CardDescription>How much effort (activities & duration) is spent in each lead status bucket.</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={handleExportOutcomesCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="flex-1 p-6">
                            {outcomeChartData.length > 0 ? (
                                <ResponsiveContainer width="100%" height="100%">
                                    <ComposedChart data={outcomeChartData} margin={{ top: 20, right: 20, bottom: 60, left: 20 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                        <XAxis dataKey="status" angle={-45} textAnchor="end" tick={{ fill: '#64748b', fontSize: 11 }} interval={0} />
                                        <YAxis yAxisId="left" name="Activities" tick={{ fill: '#64748b' }} />
                                        <YAxis yAxisId="right" orientation="right" name="Duration (Mins)" tick={{ fill: '#64748b' }} />
                                        <Tooltip
                                            content={({ active, payload, label }) => {
                                                if (active && payload && payload.length) {
                                                    const acts = payload.find((p: any) => p.dataKey === 'activities')?.value || 0;
                                                    const mins = payload.find((p: any) => p.dataKey === 'duration')?.value || 0;
                                                    const val = payload[0].payload.value || 0;
                                                    return (
                                                        <div className="bg-white border border-slate-200 p-3 rounded-lg shadow-lg">
                                                            <p className="font-bold text-[#095c7b] mb-2">{label}</p>
                                                            <p className="text-sm">Activities: <span className="font-medium text-blue-600">{acts}</span></p>
                                                            <p className="text-sm">Time Spent: <span className="font-medium text-orange-500">{Math.round(mins as number)} mins</span></p>
                                                            <p className="text-sm mt-2 pt-2 border-t text-emerald-600">MRR: <strong>${(val as number).toLocaleString()}</strong></p>
                                                        </div>
                                                    );
                                                }
                                                return null;
                                            }}
                                        />
                                        <Legend verticalAlign="top" height={36} />
                                        <Bar yAxisId="left" dataKey="activities" name="Total Activities" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                                        <Line yAxisId="right" type="monotone" dataKey="duration" name="Total Duration (Mins)" stroke="#f97316" strokeWidth={3} dot={{ r: 4 }} />
                                    </ComposedChart>
                                </ResponsiveContainer>
                            ) : (
                                <div className="h-full flex items-center justify-center text-muted-foreground">No outcome data available.</div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="stage_durations" className="flex-1 mt-0 space-y-6">
                    {/* Top KPI Cards focused strictly on stage durations */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard
                            title="Avg Appt Booked Duration"
                            value={amStageAnalytics.summary.avgDaysInAppointmentBooked !== null ? `${amStageAnalytics.summary.avgDaysInAppointmentBooked} days` : 'N/A'}
                            icon={CalendarIconLucide}
                            description="Average days before Quote Sent"
                            helpContent="Average days a lead sits in Appointment Booked status before moving to Quote Sent."
                        />
                        <StatCard
                            title="Avg Quote Sent Duration"
                            value={amStageAnalytics.summary.avgDaysInQuoteSent !== null ? `${amStageAnalytics.summary.avgDaysInQuoteSent} days` : 'N/A'}
                            icon={FileText}
                            description="Average days before Signed / Accepted"
                            helpContent="Average days a lead sits in Quote Sent status before customer signs."
                        />
                        <StatCard
                            title="Active Pipeline Leads"
                            value={amStageAnalytics.summary.activeLeads}
                            icon={Users}
                            description="Leads currently in active status"
                            helpContent="Total count of leads currently active in the Account Manager pipeline (excluding Won and Lost)."
                        />
                        <StatCard
                            title="Stale Leads (>14 Days)"
                            value={amStageAnalytics.summary.staleLeads.length}
                            icon={AlertTriangle}
                            description="Leads waiting >14 days in current status"
                            helpContent="Active leads that have remained in their current status for longer than 14 days."
                        />
                    </div>

                    {/* AM Comparison Table for Days in Stage / Status */}
                    {(() => {
                        const activeAmList = Object.values(amStageAnalytics.byAm)
                            .filter(a => a.totalLeads > 0 && a.amName !== 'All Account Managers');

                        const allActiveStatusesSet = new Set<string>();
                        activeAmList.forEach(a => {
                            Object.keys(a.avgDaysByStatus || {}).forEach(st => allActiveStatusesSet.add(st));
                        });

                        const activeStatuses = Array.from(allActiveStatusesSet);

                        return (
                            <Card className="border-[#095c7b]/10 shadow-sm">
                                <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                                    <div>
                                        <CardTitle className="text-lg text-[#095c7b] flex items-center gap-2">
                                            <span>Account Manager Stage Durations (Days in Status)</span>
                                            <SectionHelp content="Average number of days active leads stay in each stage/status per Account Manager (excluding Won and Lost)." />
                                        </CardTitle>
                                        <CardDescription>Number of days leads stay at each active status by Account Manager (excluding Lost and Won/Signed)</CardDescription>
                                    </div>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                        onClick={handleExportStageDurationsComparisonCSV}
                                    >
                                        <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                    </Button>
                                </CardHeader>
                                <CardContent className="p-0 overflow-x-auto">
                                    <Table>
                                        <TableHeader className="bg-slate-50">
                                            <TableRow>
                                                <TableHead className="font-bold text-[#095c7b]">Account Manager</TableHead>
                                                <TableHead className="font-bold text-[#095c7b] text-center">Active Leads</TableHead>
                                                {activeStatuses.map(st => (
                                                    <TableHead key={st} className="font-bold text-[#095c7b] text-center">
                                                        Avg {st} (Days)
                                                    </TableHead>
                                                ))}
                                                <TableHead className="font-bold text-[#095c7b] text-center">Stale Leads (&gt;14d)</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {activeAmList.map(am => (
                                                <TableRow
                                                    key={am.amName}
                                                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                                                    onClick={() => {
                                                        const amLeads = displayedLeads.filter(l => (l.accountManagerAssigned || 'Unassigned AM') === am.amName);
                                                        setDrillDownData({
                                                            title: `Stage Durations for ${am.amName}`,
                                                            leads: amLeads
                                                        });
                                                    }}
                                                >
                                                    <TableCell className="font-bold text-[#095c7b]">{am.amName}</TableCell>
                                                    <TableCell className="text-center font-medium">{am.activeLeads}</TableCell>
                                                    {activeStatuses.map(st => {
                                                        const avgDays = am.avgDaysByStatus[st];
                                                        return (
                                                            <TableCell key={st} className="text-center font-semibold text-slate-700">
                                                                {avgDays !== undefined ? `${avgDays} d` : '-'}
                                                            </TableCell>
                                                        );
                                                    })}
                                                    <TableCell className="text-center">
                                                        {am.staleLeads.length > 0 ? (
                                                            <Badge variant="destructive" className="font-bold">
                                                                {am.staleLeads.length} leads
                                                            </Badge>
                                                        ) : (
                                                            <span className="text-slate-400 text-xs">0</span>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </CardContent>
                            </Card>
                        );
                    })()}

                    {/* Chart & Stale Leads Section */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Grouped Bar Chart across ALL Active Statuses */}
                        {(() => {
                            const activeAmList = Object.values(amStageAnalytics.byAm)
                                .filter(a => a.totalLeads > 0 && a.amName !== 'All Account Managers');

                            const allActiveStatusesSet = new Set<string>();
                            activeAmList.forEach(a => {
                                Object.keys(a.avgDaysByStatus || {}).forEach(st => allActiveStatusesSet.add(st));
                            });

                            const activeStatusKeys = Array.from(allActiveStatusesSet);

                            const STATUS_BAR_COLORS: Record<string, string> = {
                                'Hot Leads': '#f43f5e',
                                'Hot Lead': '#f43f5e',
                                'Priority Lead': '#f43f5e',
                                'Appointment Booked': '#095c7b',
                                'Quote Sent': '#f97316',
                                'Follow Up': '#3b82f6',
                                'In Progress': '#8b5cf6',
                                'Work in Progress': '#8b5cf6',
                                'Nurture': '#10b981',
                                'Email Brush Off': '#ec4899',
                                'Contacted': '#06b6d4',
                                'Qualified': '#14b8a6',
                                'Trialing': '#f59e0b',
                                'LocalMile Opportunity': '#6366f1',
                            };
                            const PALETTE = ['#095c7b', '#f97316', '#3b82f6', '#8b5cf6', '#10b981', '#ec4899', '#06b6d4', '#f59e0b', '#6366f1'];

                            const chartData = activeAmList.map(a => {
                                const item: Record<string, any> = {
                                    name: a.amName.split(' ')[0],
                                    fullName: a.amName,
                                };
                                activeStatusKeys.forEach(st => {
                                    item[st] = a.avgDaysByStatus[st] ?? 0;
                                });
                                return item;
                            });

                            return (
                                <Card className="border-[#095c7b]/10 shadow-sm">
                                    <CardHeader className="pb-2 flex flex-row items-center justify-between">
                                        <div>
                                            <CardTitle className="text-base text-[#095c7b]">Stage Duration Comparison (Days)</CardTitle>
                                            <CardDescription>Average days spent in ALL active pipeline statuses per AM (excluding Won & Lost)</CardDescription>
                                        </div>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                            onClick={handleExportStageDurationsComparisonCSV}
                                        >
                                            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                        </Button>
                                    </CardHeader>
                                    <CardContent className="h-[300px] pt-4">
                                        {activeStatusKeys.length > 0 && chartData.length > 0 ? (
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart
                                                    data={chartData}
                                                    margin={{ top: 10, right: 30, left: 10, bottom: 30 }}
                                                >
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                                    <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} label={{ value: 'Avg Days', angle: -90, position: 'insideLeft' }} />
                                                    <Tooltip
                                                        formatter={(value: any, name: any) => [`${value} days`, `${name}`]}
                                                        cursor={{ fill: 'rgba(9, 92, 123, 0.05)' }}
                                                    />
                                                    <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: '11px' }} />
                                                    {activeStatusKeys.map((st, idx) => (
                                                        <Bar
                                                            key={st}
                                                            dataKey={st}
                                                            name={st}
                                                            fill={STATUS_BAR_COLORS[st] || PALETTE[idx % PALETTE.length]}
                                                            radius={[4, 4, 0, 0]}
                                                        />
                                                    ))}
                                                </BarChart>
                                            </ResponsiveContainer>
                                        ) : (
                                            <div className="h-full flex items-center justify-center text-xs text-slate-500">
                                                No active status duration metrics available for the selected view.
                                            </div>
                                        )}
                                    </CardContent>
                                </Card>
                            );
                        })()}

                        {/* Stale Leads Alert Table */}
                        <Card className="border-[#095c7b]/10 shadow-sm flex flex-col">
                            <CardHeader className="pb-2 flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle className="text-base text-[#095c7b] flex items-center gap-2">
                                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                                        Stale Leads (&gt;14 Days in Status)
                                    </CardTitle>
                                    <CardDescription>Leads waiting in their current status longer than expected</CardDescription>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300 font-bold">
                                        {amStageAnalytics.summary.staleLeads.length} Total Stale
                                    </Badge>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                        onClick={handleExportStaleLeadsCSV}
                                    >
                                        <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                    </Button>
                                </div>
                            </CardHeader>
                            <CardContent className="p-0 flex-1 overflow-y-auto max-h-[300px]">
                                {amStageAnalytics.summary.staleLeads.length > 0 ? (
                                    <Table>
                                        <TableHeader className="bg-slate-50">
                                            <TableRow>
                                                <TableHead className="text-xs font-bold text-[#095c7b]">Lead Company</TableHead>
                                                <TableHead className="text-xs font-bold text-[#095c7b]">AM</TableHead>
                                                <TableHead className="text-xs font-bold text-[#095c7b]">Status</TableHead>
                                                <TableHead className="text-xs font-bold text-[#095c7b] text-right">Days Waiting</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {amStageAnalytics.summary.staleLeads.slice(0, 15).map(({ lead, daysInStatus, status }) => (
                                                <TableRow key={lead.id} className="hover:bg-slate-50">
                                                    <TableCell className="font-bold text-[#095c7b] text-xs">
                                                        {lead.companyName}
                                                    </TableCell>
                                                    <TableCell className="text-xs text-slate-600">
                                                        {lead.accountManagerAssigned || 'Unassigned'}
                                                    </TableCell>
                                                    <TableCell className="text-xs">
                                                        <Badge variant="outline" className="text-[10px] bg-slate-100">
                                                            {status}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="text-xs font-bold text-rose-600 text-right">
                                                        {daysInStatus} days
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                ) : (
                                    <div className="h-full flex items-center justify-center p-8 text-xs text-slate-500">
                                        No stale leads exceeding 14 days in status!
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                <TabsContent value="appointments" className="flex-1 mt-0">
                    {/* Overdue Pending Appointments Alert Box */}
                    {appointmentMetrics.overduePending.length > 0 && (
                        <div className="mb-6 p-4 rounded-xl border border-rose-300 bg-rose-50/90 dark:bg-rose-950/60 dark:border-rose-900 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3">
                                <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0 animate-pulse" />
                                <div>
                                    <h4 className="font-bold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                                        Past Pending Appointments Needs Status Update ({appointmentMetrics.overduePending.length})
                                        <Badge variant="destructive" className="font-bold text-[10px] uppercase">Action Required</Badge>
                                    </h4>
                                    <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">
                                        These appointments have passed their scheduled date but are still marked as &quot;Pending&quot;. Please update their status to Completed, No Show, Cancelled, or Rescheduled.
                                    </p>
                                </div>
                            </div>
                            <Button
                                variant="destructive"
                                size="sm"
                                className="font-semibold whitespace-nowrap shrink-0"
                                onClick={() => {
                                    const appsWithLeads = appointmentMetrics.overduePending.map(app => ({
                                        ...app,
                                        lead: leads.find(l => l.id === app.leadId)
                                    }));
                                    setDrillDownAppointments({
                                        title: "Overdue Pending Appointments (Passed Date)",
                                        appointments: appsWithLeads
                                    });
                                }}
                            >
                                Resolve {appointmentMetrics.overduePending.length} Overdue Appointments
                            </Button>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 mb-6">
                        <StatCard
                            title="Overdue Pending"
                            value={appointmentMetrics.overduePending.length}
                            icon={AlertTriangle}
                            description="Past date, missing outcome"
                            helpContent="Appointments that have passed their meeting date but were not updated from Pending status."
                            className="border-rose-300 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200"
                            onClick={() => {
                                const appsWithLeads = appointmentMetrics.overduePending.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "Overdue Pending Appointments (Passed Date)",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                        <StatCard
                            title="Scheduled Appointments"
                            value={appointmentMetrics.scheduled}
                            icon={CalendarIconLucide}
                            description="Appointments in Pending status"
                            helpContent="Active appointments currently in scheduled or pending status."
                            onClick={() => {
                                const list = appointmentMetrics.relevantAppointments.filter(app => (app.appointmentStatus || 'Pending') === 'Pending');
                                const appsWithLeads = list.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "Scheduled Appointments",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                        <StatCard
                            title="Cancelled Appointments"
                            value={appointmentMetrics.cancelled}
                            icon={CalendarIconLucide}
                            description="Appointments in Cancelled status"
                            helpContent="Appointments that have been explicitly cancelled by the lead or account manager."
                            onClick={() => {
                                const list = appointmentMetrics.relevantAppointments.filter(app => app.appointmentStatus === 'Cancelled');
                                const appsWithLeads = list.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "Cancelled Appointments",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                        <StatCard
                            title="No Show Appointments"
                            value={appointmentMetrics.noShow}
                            icon={CalendarIconLucide}
                            description="Appointments marked as No Show"
                            helpContent="Appointments where the prospect did not show up for the meeting."
                            onClick={() => {
                                const list = appointmentMetrics.relevantAppointments.filter(app => app.appointmentStatus === 'No Show');
                                const appsWithLeads = list.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "No Show Appointments",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                        <StatCard
                            title="Rescheduled Appointments"
                            value={appointmentMetrics.rescheduled}
                            icon={CalendarIconLucide}
                            description="Appointments in Rescheduled status"
                            helpContent="Appointments that were rescheduled to a future date."
                            onClick={() => {
                                const list = appointmentMetrics.relevantAppointments.filter(app => app.appointmentStatus === 'Rescheduled');
                                const appsWithLeads = list.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "Rescheduled Appointments",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                        <StatCard
                            title="Completed Appointments"
                            value={appointmentMetrics.completed}
                            icon={CalendarIconLucide}
                            description="Appointments in Completed status"
                            helpContent="Appointments that have been successfully completed."
                            onClick={() => {
                                const list = appointmentMetrics.relevantAppointments.filter(app => app.appointmentStatus === 'Completed');
                                const appsWithLeads = list.map(app => ({
                                    ...app,
                                    lead: leads.find(l => l.id === app.leadId)
                                }));
                                setDrillDownAppointments({
                                    title: "Completed Appointments",
                                    appointments: appsWithLeads
                                });
                            }}
                        />
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-[400px] mb-6">
                        <Card className="border-[#095c7b]/10 shadow-sm h-full flex flex-col">
                            <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                                <CardTitle className="text-lg text-[#095c7b]">Appointments per Account Manager</CardTitle>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportAppointmentsPerAmCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="flex-1 p-6">
                                {appointmentMetrics.perAm.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={appointmentMetrics.perAm} margin={{ top: 20, right: 30, left: 20, bottom: 80 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                            <XAxis dataKey="name" angle={-45} textAnchor="end" tick={{ fill: '#64748b', fontSize: 11 }} interval={0} />
                                            <YAxis />
                                            <Tooltip />
                                            <Bar
                                                dataKey="count"
                                                fill="hsl(var(--chart-1))"
                                                name="Appointments"
                                                radius={[4, 4, 0, 0]}
                                                className="cursor-pointer"
                                                onClick={(data) => {
                                                    if (data && data.name) {
                                                        const amName = data.name;
                                                        const appLeadIds = new Set(allAppointments.filter(app => (app.assignedTo || app.dialerAssigned || app.amName) === amName).map(app => app.leadId));
                                                        const matchedLeads = displayedLeads.filter(l => appLeadIds.has(l.id));
                                                        setDrillDownData({ title: `Leads with Appointments assigned to ${amName}`, leads: matchedLeads });
                                                    }
                                                }}
                                            />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">No data available.</div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm h-full flex flex-col">
                            <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                                <CardTitle className="text-lg text-[#095c7b]">Appointments Created by Week</CardTitle>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportAppointmentsByWeekCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="flex-1 p-6">
                                {appointmentMetrics.byWeekCreated.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={appointmentMetrics.byWeekCreated} margin={{ top: 20, right: 30, left: 20, bottom: 80 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                            <XAxis dataKey="date" angle={-45} textAnchor="end" tick={{ fill: '#64748b', fontSize: 11 }} interval={0} />
                                            <YAxis />
                                            <Tooltip />
                                            <Bar dataKey="count" fill="hsl(var(--chart-2))" name="Appointments" radius={[4, 4, 0, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">No data available.</div>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-[400px] mb-6">
                        <Card className="border-[#095c7b]/10 shadow-sm h-full flex flex-col">
                            <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                                <CardTitle className="text-lg text-[#095c7b]">Appointments by Date Scheduled</CardTitle>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportAppointmentsByDateScheduledCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="flex-1 p-6">
                                {appointmentMetrics.byDateScheduled.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={appointmentMetrics.byDateScheduled} margin={{ top: 20, right: 30, left: 20, bottom: 80 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                            <XAxis dataKey="date" angle={-45} textAnchor="end" tick={{ fill: '#64748b', fontSize: 11 }} interval={0} />
                                            <YAxis />
                                            <Tooltip />
                                            <Bar dataKey="count" fill="hsl(var(--chart-3))" name="Appointments" radius={[4, 4, 0, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="h-full flex items-center justify-center text-muted-foreground">No data available.</div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="border-[#095c7b]/10 shadow-sm h-full flex flex-col">
                            <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                                <CardTitle className="text-lg text-[#095c7b]">Appointments per Lead (Top 20)</CardTitle>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                    onClick={handleExportAppointmentsPerLeadCSV}
                                >
                                    <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                                </Button>
                            </CardHeader>
                            <CardContent className="p-0">
                                <div className="max-h-[300px] overflow-y-auto">
                                    <Table>
                                        <TableHeader className="bg-slate-50 sticky top-0 z-10">
                                            <TableRow>
                                                <TableHead>Lead</TableHead>
                                                <TableHead className="text-right">Appointments</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {appointmentMetrics.perLead.slice(0, 20).map(lead => (
                                                <TableRow key={lead.name}>
                                                    <TableCell className="font-medium text-sm">{lead.name}</TableCell>
                                                    <TableCell className="text-right">{lead.count}</TableCell>
                                                </TableRow>
                                            ))}
                                            {appointmentMetrics.perLead.length === 0 && (
                                                <TableRow>
                                                    <TableCell colSpan={2} className="text-center text-muted-foreground">No leads with appointments.</TableCell>
                                                </TableRow>
                                            )}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Appointment Initial Bucket Origin Breakdown Card */}
                    <Card className="border-[#095c7b]/10 shadow-sm mt-6 mb-6">
                        <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="text-lg text-[#095c7b] flex items-center gap-2">
                                    <Store className="h-5 w-5 text-[#095c7b]" />
                                    <span>Appointment Initial Bucket Origin Breakdown</span>
                                    <SectionHelp content="Shows which bucket leads originally came from before being assigned an appointment and moved to Account Manager." />
                                </CardTitle>
                                <CardDescription>Initial pre-appointment bucket breakdown per Account Manager</CardDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="text-xs text-[#095c7b] border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={handleExportOriginBreakdownCSV}
                            >
                                <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
                            </Button>
                        </CardHeader>
                        <CardContent className="p-0 overflow-x-auto">
                            <Table>
                                <TableHeader className="bg-slate-50">
                                    <TableRow>
                                        <TableHead className="font-bold text-[#095c7b]">Account Manager</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Total Booked</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Outbound</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Inbound</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Field Sales</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Marketing / Nurture</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">LPO / Other</TableHead>
                                        <TableHead className="font-bold text-[#095c7b] text-center">Overall Origin Win Rate</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {Object.values(amStageAnalytics.byAm).filter(a => a.totalLeads > 0).map(am => {
                                        const ob = am.originBreakdown;
                                        const outboundCount = ob['Outbound']?.total || 0;
                                        const inboundCount = ob['Inbound']?.total || 0;
                                        const fieldSalesCount = ob['Field Sales']?.total || 0;
                                        const marketingCount = (ob['Marketing']?.total || 0) + (ob['Nurture']?.total || 0);
                                        const lpoCount = (ob['LPO']?.total || 0) + (ob['Customer Success']?.total || 0);

                                        return (
                                            <TableRow key={am.amName} className="hover:bg-slate-50">
                                                <TableCell className="font-bold text-[#095c7b]">{am.amName}</TableCell>
                                                <TableCell
                                                    className="text-center font-bold text-[#095c7b] cursor-pointer hover:underline hover:bg-[#095c7b]/10 transition-colors"
                                                    onClick={() => setDrillDownData({ title: `${am.amName} - Total Booked Leads`, leads: am.leads || [] })}
                                                >
                                                    {am.totalLeads}
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-blue-50 text-blue-700 border-blue-200 font-semibold cursor-pointer hover:bg-blue-100 transition-colors"
                                                        onClick={() => setDrillDownData({ title: `${am.amName} - Outbound Origin Leads`, leads: ob['Outbound']?.leads || [] })}
                                                    >
                                                        {outboundCount}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold cursor-pointer hover:bg-emerald-100 transition-colors"
                                                        onClick={() => setDrillDownData({ title: `${am.amName} - Inbound Origin Leads`, leads: ob['Inbound']?.leads || [] })}
                                                    >
                                                        {inboundCount}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold cursor-pointer hover:bg-indigo-100 transition-colors"
                                                        onClick={() => setDrillDownData({ title: `${am.amName} - Field Sales Origin Leads`, leads: ob['Field Sales']?.leads || [] })}
                                                    >
                                                        {fieldSalesCount}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-purple-50 text-purple-700 border-purple-200 font-semibold cursor-pointer hover:bg-purple-100 transition-colors"
                                                        onClick={() => setDrillDownData({
                                                            title: `${am.amName} - Marketing / Nurture Origin Leads`,
                                                            leads: [...(ob['Marketing']?.leads || []), ...(ob['Nurture']?.leads || [])]
                                                        })}
                                                    >
                                                        {marketingCount}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-center">
                                                    <Badge
                                                        variant="outline"
                                                        className="bg-amber-50 text-amber-700 border-amber-200 font-semibold cursor-pointer hover:bg-amber-100 transition-colors"
                                                        onClick={() => setDrillDownData({
                                                            title: `${am.amName} - LPO / Other Origin Leads`,
                                                            leads: Object.entries(ob).filter(([k]) => !['Outbound', 'Inbound', 'Field Sales', 'Marketing', 'Nurture'].includes(k)).flatMap(([_, v]) => v.leads || [])
                                                        })}
                                                    >
                                                        {lpoCount}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell
                                                    className="text-center font-bold text-emerald-600 cursor-pointer hover:underline hover:bg-emerald-50 transition-colors"
                                                    onClick={() => {
                                                        const wonLeads = (am.leads || []).filter(l => {
                                                            const s = normalizeStatusLabel(l.customerStatus || l.status);
                                                            return s === 'Won' || s === 'Signed' || s === 'Quote Accepted' || s === 'Closed Won';
                                                        });
                                                        setDrillDownData({ title: `${am.amName} - Won / Signed Origin Leads`, leads: wonLeads });
                                                    }}
                                                >
                                                    {am.overallConversionRate}%
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <Dialog open={!!drillDownData} onOpenChange={(open) => !open && setDrillDownData(null)}>
                <DialogContent className="max-w-4xl max-h-[80vh] flex flex-col bg-white">
                    <DialogHeader>
                        <div className="flex items-center justify-between mr-8">
                            <div>
                                <DialogTitle className="text-xl font-bold text-[#095c7b]">{drillDownData?.title}</DialogTitle>
                                <DialogDescription>Showing {filteredDrillDownLeads.length} leads matching this metric.</DialogDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={() => drillDownData && handleExportData(filteredDrillDownLeads, drillDownData.title.toLowerCase().replace(/\s+/g, '_'))}
                            >
                                <Download className="h-4 w-4 mr-2" /> Export List
                            </Button>
                        </div>
                        {drillDownData && drillDownData.leads.length > 0 && (
                            <div className="space-y-1">
                                <StatusBreakdownBar
                                    items={drillDownData.leads}
                                    selectedStatus={drillDownStatusFilter === 'all' ? null : drillDownStatusFilter}
                                    onSelectStatus={(status) => setDrillDownStatusFilter(status || 'all')}
                                    getStatus={(l) => l.customerStatus || l.status || 'New'}
                                />
                                <BucketBreakdownBar
                                    items={drillDownData.leads}
                                    selectedBucket={drillDownBucketFilter === 'all' ? null : drillDownBucketFilter}
                                    onSelectBucket={(bucket) => setDrillDownBucketFilter(bucket || 'all')}
                                    getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'account_manager')}
                                />
                            </div>
                        )}
                        {drillDownData && drillDownData.leads.length > 0 && (
                            <div className="flex items-center gap-4 mt-4">
                                <div className="flex items-center gap-2 flex-1">
                                    <Search className="h-4 w-4 text-slate-400 shrink-0" />
                                    <Input
                                        placeholder="Search by company or contact..."
                                        value={drillDownSearchQuery}
                                        onChange={(e) => setDrillDownSearchQuery(e.target.value)}
                                        className="h-8 text-xs w-full max-w-[300px]"
                                    />
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-medium">Status:</span>
                                    <Select value={drillDownStatusFilter} onValueChange={setDrillDownStatusFilter}>
                                        <SelectTrigger className="w-[180px] h-8 text-sm">
                                            <SelectValue placeholder="All Statuses" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">All Statuses</SelectItem>
                                            {drillDownAvailableStatuses.map(s => (
                                                <SelectItem key={s} value={s}>{s}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        )}
                    </DialogHeader>
                    <div className="mt-4 overflow-y-auto max-h-[50vh] border rounded-md">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Company</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Account Type</TableHead>
                                    <TableHead>Account Manager</TableHead>
                                    <TableHead>Franchisee</TableHead>
                                    <TableHead>Lead Type</TableHead>
                                    <TableHead>{getLeadDisplayDateLabel((drillDownStatusFilter && drillDownStatusFilter !== 'all') ? drillDownStatusFilter : drillDownData?.title)}</TableHead>
                                    <TableHead className="text-right">MRR</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredDrillDownLeads.map((lead) => {
                                    const mrrVal = calculateRawLeadValue(lead);
                                    const isComp = (lead as any).isCompany;
                                    const aType = getLeadAccountType(lead);
                                    return (
                                        <TableRow key={lead.id}>
                                            <TableCell className="font-medium">{lead.companyName}</TableCell>
                                            <TableCell>
                                                <LeadStatusBadge status={(lead.customerStatus || lead.status) as LeadStatus} />
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                {aType === 'Corporate / Multisite' ? (
                                                    <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[10px] font-semibold flex items-center gap-1 w-fit">
                                                        <Building className="w-2.5 h-2.5" /> Corporate / Multisite
                                                    </Badge>
                                                ) : aType === 'J2' ? (
                                                    <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-semibold flex items-center gap-1 w-fit">
                                                        <Phone className="w-2.5 h-2.5" /> J2
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="text-slate-600 border-slate-200 text-[10px] flex items-center gap-1 w-fit">
                                                        <Store className="w-2.5 h-2.5" /> BAU
                                                    </Badge>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-sm">{lead.accountManagerAssigned || '-'}</TableCell>
                                            <TableCell className="text-sm">{resolveFranchiseeDisplayName(lead.franchisee, lead, franchisees) || '-'}</TableCell>
                                            <TableCell className="text-sm">
                                                {lead.leadType && lead.leadType !== 'Unknown' ? (
                                                    <Badge variant="secondary" className="bg-indigo-50 text-indigo-700 text-[10px]">{lead.leadType}</Badge>
                                                ) : '-'}
                                            </TableCell>
                                            <TableCell className="text-sm">{(() => { const dateVal = getLeadDisplayDateValue(lead); return dateVal ? safeFormatDate(dateVal, 'dd/MM/yyyy') : '-'; })()}</TableCell>
                                            <TableCell className="text-right font-semibold text-emerald-600 text-sm">
                                                {mrrVal > 0 ? `$${mrrVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button variant="ghost" size="sm" asChild>
                                                    <a href={isComp ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank" rel="noopener noreferrer">
                                                        View <ExternalLink className="ml-2 h-3 w-3" />
                                                    </a>
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                {filteredDrillDownLeads.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={9} className="text-center py-10 text-muted-foreground italic">
                                            No leads found matching your filters.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={!!drillDownAppointments} onOpenChange={(open) => !open && setDrillDownAppointments(null)}>
                <DialogContent className="max-w-4xl max-h-[80vh] flex flex-col bg-white">
                    <DialogHeader>
                        <div className="flex items-center justify-between mr-8">
                            <div>
                                <DialogTitle className="text-xl font-bold text-[#095c7b]">{drillDownAppointments?.title}</DialogTitle>
                                <DialogDescription>Showing {filteredDrillDownAppointments.length} appointments.</DialogDescription>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                className="border-[#095c7b]/20 hover:bg-[#095c7b]/5"
                                onClick={() => drillDownAppointments && handleExportAppointments(filteredDrillDownAppointments, drillDownAppointments.title.toLowerCase().replace(/\s+/g, '_'))}
                            >
                                <Download className="h-4 w-4 mr-2" /> Export List
                            </Button>
                        </div>
                        {drillDownAppointments && drillDownAppointments.appointments.length > 0 && (
                            <div className="space-y-1">
                                <StatusBreakdownBar
                                    items={drillDownAppointments.appointments}
                                    selectedStatus={drillDownAppStatusFilter === 'all' ? null : drillDownAppStatusFilter}
                                    onSelectStatus={(status) => setDrillDownAppStatusFilter(status || 'all')}
                                    getStatus={(app) => app.lead?.customerStatus || app.lead?.status || app.leadStatus || 'New'}
                                />
                                <BucketBreakdownBar
                                    items={drillDownAppointments.appointments}
                                    selectedBucket={drillDownAppBucketFilter === 'all' ? null : drillDownAppBucketFilter}
                                    onSelectBucket={(bucket) => setDrillDownAppBucketFilter(bucket || 'all')}
                                    getBucket={(app) => app.lead?.bucket || (app as any).bucket || 'account_manager'}
                                />
                            </div>
                        )}
                        {drillDownAppointments && drillDownAppointments.appointments.length > 0 && (
                            <div className="flex items-center gap-4 mt-4">
                                <div className="flex items-center gap-2 flex-1">
                                    <Search className="h-4 w-4 text-slate-400 shrink-0" />
                                    <Input
                                        placeholder="Search by company or contact name..."
                                        value={drillDownAppSearchQuery}
                                        onChange={(e) => setDrillDownAppSearchQuery(e.target.value)}
                                        className="h-8 text-xs w-full max-w-[300px]"
                                    />
                                </div>
                            </div>
                        )}
                    </DialogHeader>
                    <div className="mt-4 overflow-y-auto max-h-[50vh] border rounded-md">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Company</TableHead>
                                    <TableHead>Contact Info</TableHead>
                                    <TableHead>Lead Status</TableHead>
                                    <TableHead>Appointment Status</TableHead>
                                    <TableHead>Scheduled Date</TableHead>
                                    <TableHead>Scheduled Time</TableHead>
                                    <TableHead>Assigned AM</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredDrillDownAppointments.map((app) => {
                                    const primaryContact = app.lead?.contacts?.find(c => c.isPrimary) || app.lead?.contacts?.[0];
                                    return (
                                        <TableRow key={app.id}>
                                            <TableCell className="font-medium text-sm">{app.leadName || app.lead?.companyName || 'Unknown'}</TableCell>
                                            <TableCell className="text-sm">
                                                {primaryContact ? (
                                                    <div>
                                                        <div className="font-medium text-xs">{primaryContact.name}</div>
                                                        <div className="text-muted-foreground text-[10px]">{primaryContact.phone || primaryContact.email}</div>
                                                    </div>
                                                ) : app.lead?.customerPhone || '-'}
                                            </TableCell>
                                            <TableCell>
                                                {app.lead ? (
                                                    <LeadStatusBadge status={(app.lead.customerStatus || app.lead.status) as LeadStatus} />
                                                ) : '-'}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="secondary" className="text-[10px]">
                                                    {app.appointmentStatus || 'Pending'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">{(app.date || app.duedate || app.appointmentDate || '').split('T')[0] || '-'}</TableCell>
                                            <TableCell className="text-sm">{app.starttime || (app.date && app.date.includes('T') ? app.date.split('T')[1].substring(0, 5) : '-')}</TableCell>
                                            <TableCell className="text-sm">{app.assignedTo || app.amName || '-'}</TableCell>
                                            <TableCell className="text-right">
                                                <Button variant="ghost" size="sm" asChild>
                                                    <a href={`/leads/${app.leadId}`} target="_blank" rel="noopener noreferrer">
                                                        View <ExternalLink className="ml-2 h-3 w-3" />
                                                    </a>
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                {filteredDrillDownAppointments.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={8} className="text-center py-10 text-muted-foreground italic">
                                            No appointments found matching your filters.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </DialogContent>
            </Dialog>
            <ExportRequestDialog {...exportAccess.dialogProps} />
        </div>
    );
}
