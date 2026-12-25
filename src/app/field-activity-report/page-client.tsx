'use client';
// Deployment trigger: 2026-03-20T22:01:46+11:00

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { UserBadge } from '@/components/ui/user-badge';
import { getUserColor } from '@/lib/user-colors';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { usePermissions } from '@/hooks/use-permissions';
import { AccessDenied } from '@/components/access-denied';
import type { Lead, VisitNote, Appointment, UserProfile, DiscoveryData, Upsell, Activity, LeadStatus } from '@/lib/types';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton } from '@/components/ui/apply-filters-button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell, LabelList } from 'recharts';
import { 
  Filter, 
  SlidersHorizontal, 
  X, 
  RefreshCw, 
  Calendar as CalendarIcon, 
  Star, 
  DollarSign, 
  Trophy, 
  Briefcase, 
  FileCheck, 
  FileX, 
  Percent, 
  CheckCircle2, 
  PieChart as PieChartIcon, 
  BarChart3, 
  Route, 
  ExternalLink, 
  TrendingUp, 
  Image as ImageIcon, 
  Clock, 
  CalendarCheck, 
  Download, 
  AlertTriangle, 
  ArrowRight, 
  UserPlus, 
  MapPin, 
  ClipboardCheck, 
  Link as LinkIcon,
  Moon,
  AlertCircle
} from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { format, startOfDay, endOfDay, parseISO, isValid } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { getVisitNotes, getAllLeadsForReport, getAllAppointments, getAllUsers, getCompaniesFromFirebase, getUpsells, getAllActivities, getAllFranchisees } from '@/services/firebase';
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver';
import type { Franchisee } from '@/lib/types';
import { ChartTooltipContent, ChartContainer } from '@/components/ui/chart';
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LeadStatusBadge } from '@/components/lead-status-badge';
import { StatusBreakdownBar } from '@/components/status-breakdown-bar';
import { BucketBreakdownBar } from '@/components/bucket-breakdown-bar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, isOutsideOfficeHours } from '@/lib/utils';
import { DiscoveryRadarChart } from '@/components/discovery-radar-chart';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Checkbox } from '@/components/ui/checkbox';

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d', '#ffc658', '#8dd1e1', '#a4de6c', '#d0ed57'];

const OUTCOME_COLORS: Record<string, string> = {
  'Qualified - Set Appointment': '#166534', // Dark Green (Positive - High Value)
  'Appointment Qualified': '#166534',       // Dark Green
  'Schedule Appointment': '#166534',        // Dark Green
  'Qualified - Call Back/Send Info': '#22c55e', // Standard Green (Positive)
  'Unqualified Opportunity': '#FFBB28',     // Yellow (Reserved)
  'Prospect - No Access/No Contact': '#FF8042', // Orange (Reserved)
  'Not Interested': '#ef4444',              // Standard Red (Negative)
  'Empty / Closed': '#991b1b',              // Dark Red (Negative - Dead Lead)
  'Other': '#94a3b8',                       // Neutral Grey
};



const getOutcomeColor = (type: string) => {
  return OUTCOME_COLORS[type] || '#cbd5e1';
};


const StatCard = ({ title, value, icon: Icon, description, onClick }: { title: string; value: string | number; icon: React.ElementType; description?: string; onClick?: () => void }) => (
  <Card className={cn(onClick && "cursor-pointer hover:bg-muted/50 transition-colors shadow-sm")} onClick={onClick}>
    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
      <CardTitle className="text-sm font-medium">{title}</CardTitle>
      <Icon className="h-4 w-4 text-muted-foreground" />
    </CardHeader>
    <CardContent>
      <div className="text-2xl font-bold"><AnimatedMetric value={value} /></div>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </CardContent>
  </Card>
);

export default function FieldActivityReportPage() {
  const exportAccess = useExportAccess('sales_leads_reporting', 'Field Activity Report');
  const [allVisitNotes, setAllVisitNotes] = useState<VisitNote[]>([]);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [allAppointments, setAllAppointments] = useState<Appointment[]>([]);
  const [allActivities, setAllActivities] = useState<(Activity & { leadId: string })[]>([]);
  const [allUpsells, setAllUpsells] = useState<Upsell[]>([]);
  const [allFieldSalesUsers, setAllFieldSalesUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  // Dialog visibility states
  const [isCommissionListOpen, setIsCommissionListOpen] = useState(false);
  const [isApptVisitsListOpen, setIsApptVisitsListOpen] = useState(false);
  const [isApptLeadsListOpen, setIsApptLeadsListOpen] = useState(false);
  const [isWithApptListOpen, setIsWithApptListOpen] = useState(false);
  const [isWithoutApptListOpen, setIsWithoutApptListOpen] = useState(false);
  const [isProcessedMiscListOpen, setIsProcessedMiscListOpen] = useState(false);
  const [isApptOutcomeListOpen, setIsApptOutcomeListOpen] = useState(false);
  const [isUpsellSuccessListOpen, setIsUpsellSuccessListOpen] = useState(false);
  const [isLinkedToExistingListOpen, setIsLinkedToExistingListOpen] = useState(false);
  const [isPendingListOpen, setIsPendingListOpen] = useState(false);
  const [isPendingApptConversionListOpen, setIsPendingApptConversionListOpen] = useState(false);
  const [isEfficiencySignedListOpen, setIsEfficiencySignedListOpen] = useState(false);
  const [isEfficiencyQualifiedListOpen, setIsEfficiencyQualifiedListOpen] = useState(false);
  const [isEfficiencyQuoteListOpen, setIsEfficiencyQuoteListOpen] = useState(false);
  const [isRejectedListOpen, setIsRejectedListOpen] = useState(false);
  const [isAfterHoursPriorityListOpen, setIsAfterHoursPriorityListOpen] = useState(false);
  
  const [selectedOutcomeFilter, setSelectedOutcomeFilter] = useState<string>('all');
  
  const { userProfile, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    date: undefined as DateRange | undefined,
    user: [] as string[],
    outcome: [] as string[],
    franchisee: [] as string[],
    dashbackOnly: false,
  });

  const { canView } = usePermissions();
  const isFranchisee = userProfile?.activeRole?.toLowerCase() === 'franchisee';
  const hasAccess = !isFranchisee && canView('fieldActivityReport');

  const fetchData = useCallback(async () => {
    if (!userProfile) return;
    setIsRefreshing(true);
    setLoading(true);
    try {
      const canSeeAll = ['admin', 'Marketing Manager', 'Lead Gen Admin', 'Field Sales Admin', 'Franchisee'].includes(userProfile.activeRole!);
      const notesPromise = canSeeAll ? getVisitNotes() : getVisitNotes(userProfile.uid);

      const [notes, leads, appointments, users, upsells, activities, fetchedFrans] = await Promise.all([
        notesPromise,
        getAllLeadsForReport(),
        getAllAppointments(),
        getAllUsers(),
        getUpsells(),
        getAllActivities(),
        getAllFranchisees().catch(() => [] as Franchisee[]),
      ]);
      setAllVisitNotes(notes);
      setAllLeads(leads);
      setAllFranchisees(fetchedFrans || []);
      setAllAppointments(appointments);
      setAllActivities(activities);
      setAllFieldSalesUsers(users.filter(u => u.assignedRoles?.includes('Field Sales') || u.assignedRoles?.includes('admin') || u.assignedRoles?.includes('Field Sales Admin')));
      setAllUpsells(upsells);
    } catch (error) {
      console.error("Failed to fetch report data:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch the latest report data.' });
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [userProfile, toast]);

  useEffect(() => {
    if (userProfile && hasAccess) {
      fetchData();
    }
  }, [userProfile, hasAccess, fetchData]);

  const handleFilterChange = (filterName: keyof typeof draftFilters, value: any) => {
    updateDraftFilter(filterName, value);
  };

  const clearFilters = () => {
    resetFilters();
  };
  
  const leadsMap = useMemo(() => new Map(allLeads.map(l => [l.id, l])), [allLeads]);

  const visibleVisitNotes = useMemo(() => {
    if (!userProfile) return [];
    if (userProfile.activeRole !== 'Franchisee') return allVisitNotes;

    return allVisitNotes.filter(note => {
        const isCapturedByMe = note.capturedByUid === userProfile.uid;
        let isLinkedToMyFranchise = false;
        if (note.leadId) {
            const linkedRecord = leadsMap.get(note.leadId);
            if (linkedRecord && linkedRecord.franchisee === userProfile.franchisee) {
                isLinkedToMyFranchise = true;
            }
        }
        return isCapturedByMe || isLinkedToMyFranchise;
    });
  }, [allVisitNotes, userProfile, leadsMap]);

  const franchiseeLookup = useMemo(() => {
    return buildFranchiseeLookup(allFranchisees, allLeads);
  }, [allFranchisees, allLeads]);

  const filteredVisitNotes = useMemo(() => {
    return visibleVisitNotes.filter(note => {
      const capturedByUserMatch = appliedFilters.user.length === 0 || appliedFilters.user.includes(note.capturedBy);
      const outcomeMatch = appliedFilters.outcome.length === 0 || (note.outcome?.type && appliedFilters.outcome.includes(note.outcome.type));
      
      const lead = note.leadId ? leadsMap.get(note.leadId) : null;
      const franchiseeMatch = !lead ? (appliedFilters.franchisee.length === 0) : franchiseeLookup.matchesFilter(lead, appliedFilters.franchisee);

      let dateMatch = true;
      if (appliedFilters.date?.from) {
        const noteDate = parseISO(note.createdAt);
        const fromDate = startOfDay(appliedFilters.date.from);
        const toDate = appliedFilters.date.to ? endOfDay(appliedFilters.date.to) : endOfDay(appliedFilters.date.from);
        dateMatch = noteDate >= fromDate && noteDate <= toDate;
      }
      
      const isDashback = !!note.discoveryData?.lostPropertyProcess;
      const dashbackMatch = !appliedFilters.dashbackOnly || isDashback;
      
      return capturedByUserMatch && outcomeMatch && franchiseeMatch && dateMatch && dashbackMatch;
    });
  }, [visibleVisitNotes, appliedFilters, leadsMap, franchiseeLookup]);

  const filteredUpsells = useMemo(() => {
      return allUpsells.filter(upsell => {
          const userMatch = appliedFilters.user.length === 0 || appliedFilters.user.includes(upsell.repName);
          let dateMatch = true;
          if (appliedFilters.date?.from) {
              const upsellDate = parseISO(upsell.date);
              const fromDate = startOfDay(appliedFilters.date.from);
              const toDate = appliedFilters.date.to ? endOfDay(appliedFilters.date.to) : endOfDay(appliedFilters.date.from);
              dateMatch = upsellDate >= fromDate && upsellDate <= toDate;
          }
          return userMatch && dateMatch;
      });
  }, [allUpsells, appliedFilters]);

  const stats = useMemo(() => {
    const totalVisitsCount = filteredVisitNotes.length;
    const convertedNotes = filteredVisitNotes.filter(n => n.status === 'Converted' && n.leadId);
    const rejectedNotes = filteredVisitNotes.filter(n => n.status === 'Rejected');
    const pendingNotes = filteredVisitNotes.filter(n => n.status === 'New' || n.status === 'In Progress');
    const totalPending = pendingNotes.length;
    
    const linkedToExistingNotes = convertedNotes.filter(n => n.leadId && false); // Removed company matching logic as companies collection is excluded
    
    const conversionRate = totalVisitsCount > 0 ? (convertedNotes.length / totalVisitsCount) * 100 : 0;

    const appointmentOutcomes = ['Qualified - Set Appointment', 'Appointment Qualified', 'Schedule Appointment'];
    const miscProcessingOutcomes = ["Qualified - Call Back/Send Info", "Unqualified Opportunity", "Prospect - No Access/No Contact", "Not Interested", "Empty / Closed"];

    const appointmentVisits = filteredVisitNotes.filter(n => 
        n.outcome?.type && appointmentOutcomes.includes(n.outcome.type)
    );

    const pendingApptConversionVisits = appointmentVisits.filter(n => n.status !== 'Converted' && n.status !== 'Rejected');
    
    const apptConvertedVisits = appointmentVisits.filter(n => n.status === 'Converted' && n.leadId);
    const apptConvertedLeads = apptConvertedVisits
        .filter(n => leadsMap.has(n.leadId!))
        .map(n => ({
            ...leadsMap.get(n.leadId!)!,
            visitDate: n.createdAt,
            capturedBy: n.capturedBy,
            visitOutcome: n.outcome?.type
        }));

    const leadsWithAnyApptIds = new Set(allAppointments.map(a => a.leadId));
    
    const leadsProcessedWithMisc = apptConvertedVisits
        .filter(n => {
            const leadActivities = allActivities.filter(a => a.leadId === n.leadId);
            return leadActivities.some(a => 
                miscProcessingOutcomes.some(misc => a.notes.includes("Outcome: " + misc))
            );
        })
        .map(n => {
            const lead = leadsMap.get(n.leadId!);
            const activity = allActivities.find(a => 
                a.leadId === n.leadId && miscProcessingOutcomes.some(misc => a.notes.includes("Outcome: " + misc))
            );
            return {
                ...lead!,
                visitDate: n.createdAt,
                capturedBy: n.capturedBy,
                visitOutcome: n.outcome?.type,
                processingOutcome: activity?.notes.match(/Outcome: ([^.]+)\./)?.[1] || 'Misc Processing'
            };
        })
        .filter(l => !!l.id);

    const miscProcessedIds = new Set(leadsProcessedWithMisc.map(l => l.id));

    const leadsConvertedWithAppt = apptConvertedVisits
        .filter(n => leadsWithAnyApptIds.has(n.leadId!))
        .map(n => {
            const lead = leadsMap.get(n.leadId!);
            const appt = allAppointments.find(a => a.leadId === n.leadId);
            return {
                ...lead!,
                visitDate: n.createdAt,
                capturedBy: n.capturedBy,
                visitOutcome: n.outcome?.type,
                apptAssignedTo: appt?.assignedTo || 'N/A',
                apptDate: appt?.duedate || null
            };
        })
        .filter(l => !!l.id);

    const leadsConvertedWithoutAppt = apptConvertedVisits
        .filter(n => !leadsWithAnyApptIds.has(n.leadId!) && !miscProcessedIds.has(n.leadId!))
        .map(n => ({
            ...leadsMap.get(n.leadId!)!,
            visitDate: n.createdAt,
            capturedBy: n.capturedBy,
            visitOutcome: n.outcome?.type
        }))
        .filter(l => !!l.id);

    const callOutcomesData = filteredVisitNotes.reduce((acc, note) => {
        const type = note.outcome?.type || 'Other';
        const existing = acc.find(item => item.name === type);
        if (existing) existing.value++;
        else acc.push({ name: type, value: 1 });
        return acc;
    }, [] as { name: string; value: number }[]).sort((a, b) => b.value - a.value);

    const visitsByUserData = allFieldSalesUsers.map(user => {
        const name = user.displayName!;
        const visits = filteredVisitNotes.filter(n => n.capturedBy === name).length;
        return { name, visits };
    }).filter(u => u.visits > 0).sort((a,b) => b.visits - a.visits);

    const repOutcomeEfficiency = allFieldSalesUsers.map(user => {
        const name = user.displayName!;
        const userNotes = filteredVisitNotes.filter(n => n.capturedBy === name);
        const totalVisits = userNotes.length;
        if (totalVisits === 0) return null;

        const outcomesCount = userNotes.reduce((acc, n) => {
            const type = n.outcome?.type || 'Other';
            acc[type] = (acc[type] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        return {
            id: user.uid,
            name,
            totalVisits,
            outcomes: Object.entries(outcomesCount).map(([type, count]) => ({
                type,
                count,
                percentage: ((count / totalVisits) * 100).toFixed(1)
            })).sort((a, b) => parseFloat(b.percentage) - parseFloat(a.percentage)),
        };
    }).filter((r): r is NonNullable<typeof r> => r !== null).sort((a, b) => b.totalVisits - a.totalVisits);

    const commissionEligibleEvents: any[] = [];
    const performanceStats = allFieldSalesUsers.map(user => {
        const name = user.displayName!;
        const userNotes = filteredVisitNotes.filter(n => n.capturedBy === name);
        const userConvertedNotes = userNotes.filter(n => n.status === 'Converted' && n.leadId);
        const userUpsells = filteredUpsells.filter(u => u.repUid === user.uid);
        
        let apptSuccessCount = 0;
        let outboundWinsCount = 0;
        let upsellCount = userUpsells.length;

        userConvertedNotes.forEach(note => {
            const lead = leadsMap.get(note.leadId!);
            if (!lead) return;

            const hasCompletedAppt = allAppointments.some(appt => 
                appt.leadId === lead.id && appt.appointmentStatus === 'Completed'
            );
            if (hasCompletedAppt) {
                apptSuccessCount++;
                commissionEligibleEvents.push({
                    ...lead,
                    visitDate: note.createdAt,
                    capturedBy: note.capturedBy,
                    milestone: 'Appointment Completed',
                    status: lead.status
                });
            }

            const isOutboundWin = lead.status === 'Won' && lead.fieldSales === false; // Removed company check as companies collection is excluded
            if (isOutboundWin) {
                outboundWinsCount++;
                commissionEligibleEvents.push({
                    ...lead,
                    visitDate: note.createdAt,
                    capturedBy: note.capturedBy,
                    milestone: 'Outbound Win',
                    status: 'Won'
                });
            }
        });

        userUpsells.forEach(upsell => {
            commissionEligibleEvents.push({
                id: upsell.companyId,
                companyName: upsell.companyName,
                visitDate: upsell.date,
                capturedBy: upsell.repName,
                milestone: 'Upsell',
                status: 'Won'
            });
        });

        return {
            id: user.uid,
            name,
            apptSuccess: apptSuccessCount,
            outboundWins: outboundWinsCount,
            upsells: upsellCount,
            commission: (apptSuccessCount + outboundWinsCount + upsellCount) * 50
        };
    }).filter(r => r.apptSuccess > 0 || r.outboundWins > 0 || r.upsells > 0);

    const totalCommissionEligible = performanceStats.reduce((sum, r) => sum + r.apptSuccess + r.outboundWins + r.upsells, 0);

    const wonLeadsList = convertedNotes
        .filter(n => leadsMap.get(n.leadId!)?.status === 'Won')
        .map(n => ({ ...leadsMap.get(n.leadId!)!, visitDate: n.createdAt, capturedBy: n.capturedBy }));
    const wonCountForRatio = wonLeadsList.length;

    const qualifiedLeadsList = convertedNotes
        .filter(n => ['Qualified', 'Pre Qualified'].includes(leadsMap.get(n.leadId!)?.status || ''))
        .map(n => ({ ...leadsMap.get(n.leadId!)!, visitDate: n.createdAt, capturedBy: n.capturedBy }));
    const qualifiedCountForRatio = qualifiedLeadsList.length;

    const quoteLeadsList = convertedNotes
        .filter(n => ['Prospect Opportunity', 'Quote Sent'].includes(leadsMap.get(n.leadId!)?.status || ''))
        .map(n => ({ ...leadsMap.get(n.leadId!)!, visitDate: n.createdAt, capturedBy: n.capturedBy }));
    const quoteCountForRatio = quoteLeadsList.length;

    const convertedLeadStatusDist = convertedNotes.reduce((acc, note) => {
        const lead = leadsMap.get(note.leadId!);
        const status = lead?.status || 'Unknown';
        const existing = acc.find(item => item.name === status);
        if (existing) existing.value++;
        else acc.push({ name: status, value: 1 });
        return acc;
    }, [] as { name: string; value: number }[]).sort((a,b) => b.value - a.value);

    const convertedLeadIds = new Set(apptConvertedLeads.map(l => l.id));
    const leadToCapturerMap = new Map(apptConvertedVisits.map(n => [n.leadId!, n.capturedBy]));
    const sourcedAppts = allAppointments
        .filter(a => convertedLeadIds.has(a.leadId))
        .map(a => {
            const lead = leadsMap.get(a.leadId);
            return {
                ...a,
                leadName: lead?.companyName || 'Unknown',
                leadStatus: (lead?.status || 'New') as LeadStatus,
                capturedBy: leadToCapturerMap.get(a.leadId) || 'Unknown'
            };
        });

    const sourcedApptOutcomeDist = sourcedAppts.reduce((acc, appt) => {
        const status = appt.appointmentStatus || 'Pending';
        const existing = acc.find(item => item.name === status);
        if (existing) existing.value++;
        else acc.push({ name: status, value: 1 });
        return acc;
    }, [] as { name: string; value: number }[]).sort((a,b) => b.value - a.value);

    const convertedLeadsByFranchiseeData = Array.from(
        convertedNotes.reduce((acc, note) => {
            const lead = leadsMap.get(note.leadId!);
            const franchisee = (lead ? franchiseeLookup.resolveName(lead.franchisee, lead) : '') || 'No Franchisee';
            acc.set(franchisee, (acc.get(franchisee) || 0) + 1);
            return acc;
        }, new Map<string, number>())
    ).map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

    // FUNNEL RATES
    const visitToApptRate = totalVisitsCount > 0 ? (sourcedAppts.length / totalVisitsCount) * 100 : 0;
    const completedSourcedAppts = sourcedAppts.filter(a => a.appointmentStatus === 'Completed').length;
    const apptSuccessRate = sourcedAppts.length > 0 ? (completedSourcedAppts / sourcedAppts.length) * 100 : 0;
    const wonSourcedAppts = sourcedAppts.filter(a => leadsMap.get(a.leadId)?.status === 'Won').length;
    const apptToWonRate = sourcedAppts.length > 0 ? (wonSourcedAppts / sourcedAppts.length) * 100 : 0;

    return {
      totalVisits: totalVisitsCount,
      totalConverted: convertedNotes.length,
      totalRejected: rejectedNotes.length,
      rejectedNotes,
      totalPending,
      pendingNotes,
      totalUpsells: filteredUpsells.length,
      totalLinkedToExisting: linkedToExistingNotes.length,
      linkedToExistingNotes,
      conversionRate: parseFloat(conversionRate.toFixed(2)),
      commissionEligibleCount: totalCommissionEligible,
      commissionEligibleEvents,
      appointmentVisits,
      pendingApptConversionVisits,
      apptConvertedLeads,
      leadsConvertedWithAppt,
      leadsConvertedWithoutAppt,
      leadsProcessedWithMisc,
      callOutcomesData,
      visitsByUserData,
      repOutcomeEfficiency,
      convertedLeadStatusDist,
      sourcedAppts,
      sourcedApptOutcomeDist,
      convertedLeadsByFranchiseeData,
      visitToApptRate,
      apptSuccessRate,
      apptToWonRate,
      completedSourcedApptsCount: completedSourcedAppts,
      wonSourcedApptsCount: wonSourcedAppts,
      conversionEfficiency: {
          total: convertedNotes.length,
          won: { percentage: convertedNotes.length > 0 ? (wonCountForRatio / convertedNotes.length) * 100 : 0, count: wonCountForRatio, list: wonLeadsList },
          qualified: { percentage: convertedNotes.length > 0 ? (qualifiedCountForRatio / convertedNotes.length) * 100 : 0, count: qualifiedCountForRatio, list: qualifiedLeadsList },
          quote: { percentage: convertedNotes.length > 0 ? (quoteCountForRatio / convertedNotes.length) * 100 : 0, count: quoteCountForRatio, list: quoteLeadsList },
      },
      performanceStats,
      afterHoursNotes: filteredVisitNotes.filter(n => isOutsideOfficeHours(new Date(n.createdAt))),
      afterHoursPriorityNotes: filteredVisitNotes.filter(n => {
          const isAfterHours = isOutsideOfficeHours(new Date(n.createdAt));
          const isPriority = ["Qualified - Set Appointment", "Qualified - Call Back/Send Info"].includes(n.outcome?.type || '');
          return isAfterHours && isPriority;
      }),
      dashbackVisits: filteredVisitNotes.filter(n => !!n.discoveryData?.lostPropertyProcess),
      dashbackOutcomes: filteredVisitNotes.filter(n => !!n.discoveryData?.lostPropertyProcess).reduce((acc, n) => {
          const type = n.outcome?.type || 'Other';
          acc[type] = (acc[type] || 0) + 1;
          return acc;
      }, {} as Record<string, number>)
    };
  }, [filteredVisitNotes, leadsMap, allAppointments, allFieldSalesUsers, filteredUpsells, allActivities]);

  const userOptions: Option[] = useMemo(() => {
    const users = new Set(visibleVisitNotes.map(n => n.capturedBy));
    return Array.from(users).map(u => ({ value: u, label: u }));
  }, [visibleVisitNotes]);

  const outcomeOptions: Option[] = useMemo(() => {
    const outcomes = new Set(visibleVisitNotes.map(n => n.outcome?.type).filter(Boolean));
    return Array.from(outcomes).map(o => ({ value: o as string, label: o as string }));
  }, [visibleVisitNotes]);
  
  const franchiseeOptions: Option[] = useMemo(() => {
    return buildFranchiseeFilterOptions(allFranchisees, allLeads);
  }, [allFranchisees, allLeads]);

  const escapeCsvCell = (cellData: any) => {
    if (cellData === null || cellData === undefined) return '';
    const stringData = String(cellData);
    if (stringData.includes('"') || stringData.includes(',') || stringData.includes('\n')) {
        return `"${stringData.replace(/"/g, '""')}"`;
    }
    return stringData;
  };

  const handleExportList = (data: any[], headers: string[], filename: string, rowMapper: (item: any) => string[]) => {
    if (data.length === 0) {
        toast({ title: 'No Data', description: 'List is empty.' });
        return;
    }
    const grant = exportAccess.getApprovedGrant(filename);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(filename, `${data.length} records`);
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
  };

  if (loading || isRefreshing || authLoading) return <FullScreenLoader />;
  if (!hasAccess) return <AccessDenied />;

  const filteredSourcedAppts = stats.sourcedAppts.filter(appt => 
    selectedOutcomeFilter === 'all' || (appt.appointmentStatus || 'Pending') === selectedOutcomeFilter
  );

  const companyIds = new Set(allLeads.filter(l => l.status === 'Won').map(l => l.id));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Field Activity Report"
        description="Performance and commission insights for field sales visits."
      />

      <Collapsible>
        <Card id="step-field-filters">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2"><Filter className="h-5 w-5" /> <CardTitle>Filters</CardTitle></div>
              <div className="flex items-center gap-2">
                <Button onClick={fetchData} variant="outline" size="sm" disabled={isRefreshing}><RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} /> Refresh</Button>
                <CollapsibleTrigger asChild><Button variant="ghost" size="sm"><SlidersHorizontal className="h-4 w-4" /><span className="ml-2">Toggle</span></Button></CollapsibleTrigger>
              </div>
            </div>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                {userProfile?.activeRole !== 'Field Sales' && !isFranchisee && (
                  <div className="space-y-2">
                      <Label>Captured By</Label>
                      <MultiSelectCombobox options={userOptions} selected={draftFilters.user} onSelectedChange={(val) => handleFilterChange('user', val)} placeholder="Select users..."/>
                  </div>
                )}
                {!isFranchisee && (
                    <div className="space-y-2">
                        <Label>Franchisee</Label>
                        <MultiSelectCombobox options={franchiseeOptions} selected={draftFilters.franchisee} onSelectedChange={(val) => handleFilterChange('franchisee', val)} placeholder="Select franchisees..."/>
                    </div>
                )}
                <div className="space-y-2">
                  <Label>Outcome</Label>
                  <MultiSelectCombobox options={outcomeOptions} selected={draftFilters.outcome} onSelectedChange={(val) => handleFilterChange('outcome', val)} placeholder="Select outcomes..."/>
                </div>
                <div className="space-y-2">
                  <Label>Date Range</Label>
                  <DateRangePicker
                    id="date"
                    value={draftFilters.date}
                    onChange={(range) => handleFilterChange('date', range)}
                    placeholder="Pick a date range"
                  />
                </div>
                <div className="flex items-center space-x-2 pb-2">
                  <Checkbox 
                    id="dashbackOnly" 
                    checked={draftFilters.dashbackOnly} 
                    onCheckedChange={(checked) => handleFilterChange('dashbackOnly', !!checked)} 
                  />
                  <Label htmlFor="dashbackOnly" className="text-sm font-medium leading-none">
                    Dashback Visit Notes Only
                  </Label>
                </div>
              </div>
              <div className="flex items-center justify-end pt-2 border-t border-slate-100">
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  onReset={clearFilters}
                  showPendingHint
                />
              </div>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      <div id="step-field-metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatCard title="Total Visits" value={stats.totalVisits} icon={Briefcase} />
        <StatCard title="Pending Processing" value={stats.totalPending} icon={Clock} description="New or In Progress" onClick={() => setIsPendingListOpen(true)} />
        <StatCard title="Converted Leads" value={stats.totalConverted} icon={FileCheck} description="Became Lead/Customer" onClick={() => router.push('/check-ins?status=Converted')} />
        <StatCard title="Rejected Notes" value={stats.totalRejected} icon={FileX} description="Visit Rejected" onClick={() => setIsRejectedListOpen(true)} />
        <StatCard title="Visit to Appt %" value={`${stats.visitToApptRate.toFixed(1)}%`} icon={Percent} description="Visit -> Appointment" />
        <StatCard title="Appt Success %" value={`${stats.apptSuccessRate.toFixed(1)}%`} icon={TrendingUp} description="Appt -> Completed" />
        <StatCard title="Linked to Existing" value={stats.totalLinkedToExisting} icon={LinkIcon} description="Matched customers" onClick={() => setIsLinkedToExistingListOpen(true)} />
        <StatCard title="Total Upsells" value={stats.totalUpsells} icon={TrendingUp} onClick={() => setIsUpsellSuccessListOpen(true)} />
        <StatCard title="Visit Conv. %" value={`${stats.conversionRate}%`} icon={Percent} />
        <StatCard 
          title="Visits to Won" 
          value={stats.conversionEfficiency.won.count} 
          icon={Trophy} 
          description="Visits -> Signed Customers"
          onClick={() => setIsEfficiencySignedListOpen(true)}
        />
        <StatCard title="Commission Eligible" value={stats.commissionEligibleCount} icon={Star} description="Total milestones met" onClick={() => setIsCommissionListOpen(true)} />
        <StatCard title="Commission Earned" value={`$${stats.commissionEligibleCount * 50}`} icon={DollarSign} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mt-2">
          <StatCard 
            title="Appointment Visits" 
            value={stats.appointmentVisits.length} 
            icon={CalendarCheck} 
            description="Appt intent from field" 
            onClick={() => setIsApptVisitsListOpen(true)}
          />
          <StatCard 
            title="Pending Conv. (Appt)" 
            value={stats.pendingApptConversionVisits.length} 
            icon={Clock} 
            description="Appt intent not yet in CRM" 
            onClick={() => setIsPendingApptConversionListOpen(true)}
          />
          <StatCard 
            title="Converted (With Appts)" 
            value={stats.leadsConvertedWithAppt.length} 
            icon={CheckCircle2} 
            description="Success: Meeting set" 
            onClick={() => setIsWithApptListOpen(true)}
          />
          <StatCard 
            title="Appts Outside Calendly" 
            value={stats.leadsConvertedWithoutAppt.length} 
            icon={AlertTriangle} 
            description="Warning: Silent failure" 
            onClick={() => setIsWithoutApptListOpen(true)}
          />
          <StatCard 
            title="Redirected Outcomes" 
            value={stats.leadsProcessedWithMisc.length} 
            icon={ArrowRight} 
            description="Processed: Non-Appt" 
            onClick={() => setIsProcessedMiscListOpen(true)}
          />
          <StatCard 
            title="Appt. Converted Leads" 
            value={stats.apptConvertedLeads.length} 
            icon={FileCheck} 
            description="Total CRM records from Appt visits" 
            onClick={() => setIsApptLeadsListOpen(true)}
          />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card id="step-field-efficiency">
              <CardHeader>
                  <CardTitle className="flex items-center gap-2"><TrendingUp className="h-5 w-5 text-blue-500" /> Sourced Lead Efficiency</CardTitle>
                  <CardDescription>Ratios of converted leads reaching key statuses.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                  <div 
                    className="flex items-center justify-between p-3 rounded-md bg-green-50 border border-green-100 cursor-pointer hover:bg-green-100 transition-colors"
                    onClick={() => setIsEfficiencySignedListOpen(true)}
                  >
                      <div><p className="text-sm font-medium text-green-800">Signed Rate</p><p className="text-xs text-green-600">Converted {"->"} Won</p><p className="text-[10px] text-green-600 font-medium mt-1">({stats.conversionEfficiency.won.count} / {stats.conversionEfficiency.total})</p></div>
                      <span className="text-2xl font-bold text-green-700">{stats.conversionEfficiency.won.percentage.toFixed(1)}%</span>
                  </div>
                  <div 
                    className="flex items-center justify-between p-3 rounded-md bg-blue-50 border border-blue-100 cursor-pointer hover:bg-blue-100 transition-colors"
                    onClick={() => setIsEfficiencyQualifiedListOpen(true)}
                  >
                      <div><p className="text-sm font-medium text-blue-800">Qualified Rate</p><p className="text-xs text-blue-600">Converted {"->"} Qualified</p><p className="text-[10px] text-blue-600 font-medium mt-1">({stats.conversionEfficiency.qualified.count} / {stats.conversionEfficiency.total})</p></div>
                      <span className="text-2xl font-bold text-blue-700">{stats.conversionEfficiency.qualified.percentage.toFixed(1)}%</span>
                  </div>
                  <div 
                    className="flex items-center justify-between p-3 rounded-md bg-amber-50 border border-amber-100 cursor-pointer hover:bg-amber-100 transition-colors"
                    onClick={() => setIsEfficiencyQuoteListOpen(true)}
                  >
                      <div><p className="text-sm font-medium text-amber-800">Quote Sent Rate</p><p className="text-xs text-amber-600">Converted {"->"} Quote Sent</p><p className="text-[10px] text-amber-600 font-medium mt-1">({stats.conversionEfficiency.quote.count} / {stats.conversionEfficiency.total})</p></div>
                      <span className="text-2xl font-bold text-amber-700">{stats.conversionEfficiency.quote.percentage.toFixed(1)}%</span>
                  </div>
              </CardContent>
          </Card>

          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2"><CalendarCheck className="h-5 w-5 text-blue-500" /> Appointment Funnel Efficiency</CardTitle>
                  <CardDescription>Performance of appointments sourced from field visits.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                  <div className="flex items-center justify-between p-3 rounded-md bg-blue-50 border border-blue-100">
                      <div>
                        <p className="text-sm font-medium text-blue-800">Visit to Appt Rate</p>
                        <p className="text-xs text-blue-600">Visits {"->"} Appointments</p>
                        <p className="text-[10px] text-blue-600 font-medium mt-1">({stats.sourcedAppts.length} / {stats.totalVisits})</p>
                      </div>
                      <span className="text-2xl font-bold text-blue-700">{stats.visitToApptRate.toFixed(1)}%</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-green-50 border border-green-100">
                      <div>
                        <p className="text-sm font-medium text-green-800">Appt Success Rate</p>
                        <p className="text-xs text-green-600">Appointments {"->"} Completed</p>
                        <p className="text-[10px] text-green-600 font-medium mt-1">({stats.completedSourcedApptsCount} / {stats.sourcedAppts.length})</p>
                      </div>
                      <span className="text-2xl font-bold text-green-700">{stats.apptSuccessRate.toFixed(1)}%</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-amber-50 border border-amber-100">
                      <div>
                        <p className="text-sm font-medium text-amber-800">Appt to Win Rate</p>
                        <p className="text-xs text-green-600">Appointments {"->"} Won</p>
                        <p className="text-[10px] text-amber-600 font-medium mt-1">({stats.wonSourcedApptsCount} / {stats.sourcedAppts.length})</p>
                      </div>
                      <span className="text-2xl font-bold text-amber-700">{stats.apptToWonRate.toFixed(1)}%</span>
                  </div>
              </CardContent>
          </Card>
      </div>

      <Card>
          <CardHeader>
              <CardTitle className="flex items-center gap-2"><Moon className="h-5 w-5 text-amber-500" /> After Hours Performance</CardTitle>
              <CardDescription>Activity captured outside of 9 AM - 5 PM AEST (Mon-Fri). Monitored for high-priority lead conversion.</CardDescription>
          </CardHeader>
          <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-lg bg-amber-50 border border-amber-100">
                      <p className="text-sm font-medium text-amber-800">Total After Hours Visits</p>
                      <p className="text-2xl font-bold text-amber-900">{stats.afterHoursNotes.length}</p>
                      <p className="text-xs text-amber-600 mt-1">Total visits captured after hours or on weekends.</p>
                  </div>
                  <div 
                    className="p-4 rounded-lg bg-red-50 border border-red-100 cursor-pointer hover:bg-red-100 transition-colors"
                    onClick={() => setIsAfterHoursPriorityListOpen(true)}
                  >
                      <p className="text-sm font-medium text-red-800">Priority After Hours Leads</p>
                      <p className="text-2xl font-bold text-red-900">{stats.afterHoursPriorityNotes.length}</p>
                      <div className="text-xs text-red-600 mt-1 flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          <span>Outcomes needing priority conversion into leads.</span>
                      </div>
                  </div>
              </div>
          </CardContent>
      </Card>

      <Card>
          <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-purple-500" /> 
                Dashback Visit Reporting
              </CardTitle>
              <CardDescription>Metrics specifically for Dashback (lost property) visit notes.</CardDescription>
          </CardHeader>
          <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                  <div className="p-4 rounded-lg bg-purple-50 border border-purple-100">
                      <p className="text-sm font-medium text-purple-800">Hotels Visited</p>
                      <p className="text-2xl font-bold text-purple-900">{stats.dashbackVisits.length}</p>
                      <p className="text-xs text-purple-600 mt-1">Total Dashback visit notes captured.</p>
                  </div>
              </div>

              <div className="space-y-4">
                  <h4 className="font-semibold text-sm">Outcome Distribution (Dashback)</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                      {Object.entries(stats.dashbackOutcomes).map(([outcome, count]) => (
                          <div key={outcome} className="flex items-center justify-between p-2 rounded border bg-muted/20">
                              <span className="text-xs truncate mr-2" title={outcome}>{outcome}</span>
                              <Badge variant="outline" className="bg-background">{count}</Badge>
                          </div>
                      ))}
                      {Object.keys(stats.dashbackOutcomes).length === 0 && (
                          <p className="text-sm text-muted-foreground italic">No Dashback outcomes captured in this period.</p>
                      )}
                  </div>
              </div>
          </CardContent>
      </Card>

      <Card id="step-field-table">
          <CardHeader>
              <CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-primary" /> Rep Outcome Efficiency Table</CardTitle>
              <CardDescription>Outcome distribution for visits captured by rep.</CardDescription>
          </CardHeader>
          <CardContent>
              <div className="overflow-x-auto">
                  <Table>
                      <TableHeader>
                        <TableRow>
                            <TableHead className="w-[200px]">Rep Name</TableHead>
                            <TableHead className="w-[100px] text-right">Total Visits</TableHead>
                            <TableHead>Outcome Distribution</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                          {stats.repOutcomeEfficiency.length > 0 ? (
                              stats.repOutcomeEfficiency.map((rep) => (
                                  <TableRow key={rep.id}>
                                      <TableCell className="font-medium">{rep.name}</TableCell>
                                      <TableCell className="text-right font-bold">{rep.totalVisits}</TableCell>
                                      <TableCell>
                                          <div className="space-y-2">
                                              <div className="flex h-2 w-full rounded-full overflow-hidden bg-muted">
                                                  {rep.outcomes.map((outcome, idx) => (
                                                      <div 
                                                          key={outcome.type} 
                                                          style={{ 
                                                              width: `${outcome.percentage}%`,
                                                              backgroundColor: getOutcomeColor(outcome.type)
                                                          }}
                                                          title={`${outcome.type}: ${outcome.count} (${outcome.percentage}%)`}
                                                      />
                                                  ))}
                                              </div>
                                              <div className="flex flex-wrap gap-x-4 gap-y-1">
                                                  {rep.outcomes.map((outcome, idx) => (
                                                      <div key={outcome.type} className="flex items-center gap-1.5">
                                                          <div className="h-2 w-2 rounded-full" style={{ backgroundColor: getOutcomeColor(outcome.type) }} />
                                                          <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                                                              {outcome.type}: {outcome.percentage}% ({outcome.count})
                                                          </span>
                                                      </div>
                                                  ))}
                                              </div>
                                          </div>
                                      </TableCell>
                                  </TableRow>
                              ))
                          ) : <TableRow><TableCell colSpan={3} className="text-center py-10 text-muted-foreground italic">No activity for filters.</TableCell></TableRow>}
                      </TableBody>
                  </Table>
              </div>
          </CardContent>
      </Card>
      
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-6">
          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                      <Trophy className="h-5 w-5 text-yellow-500" />
                      Appointment Success
                  </CardTitle>
                  <CardDescription>Visits leading to 'Completed' appointments.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.performanceStats.length > 0 ? (
                      <Table>
                          <TableHeader>
                              <TableRow>
                                  <TableHead>Field Sales Rep</TableHead>
                                  <TableHead className="text-right">Count</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                              {stats.performanceStats.filter(r => r.apptSuccess > 0).sort((a,b) => b.apptSuccess - a.apptSuccess).map((item) => (
                                  <TableRow key={item.id}>
                                      <TableCell className="font-medium">{item.name}</TableCell>
                                      <TableCell className="text-right font-bold">{item.apptSuccess}</TableCell>
                                  </TableRow>
                              ))}
                          </TableBody>
                      </Table>
                  ) : (
                      <div className="h-[200px] flex items-center justify-center text-muted-foreground italic text-sm text-center">No successful appointments found.</div>
                  )}
              </CardContent>
          </Card>

          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-blue-500" />
                      Upsell Success
                  </CardTitle>
                  <CardDescription>Recorded upsells for existing customers.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.performanceStats.some(r => r.upsells > 0) ? (
                      <Table>
                          <TableHeader>
                              <TableRow>
                                  <TableHead>Field Sales Rep</TableHead>
                                  <TableHead className="text-right">Count</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                              {stats.performanceStats.filter(r => r.upsells > 0).sort((a,b) => b.upsells - a.upsells).map((item) => (
                                  <TableRow key={item.id}>
                                      <TableCell className="font-medium">{item.name}</TableCell>
                                      <TableCell className="text-right font-bold text-blue-600">{item.upsells}</TableCell>
                                  </TableRow>
                              ))}
                          </TableBody>
                      </Table>
                  ) : (
                      <div className="h-[200px] flex items-center justify-center text-muted-foreground italic text-sm text-center">No upsell success found.</div>
                  )}
              </CardContent>
          </Card>

          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                      <Star className="h-5 w-5 text-green-500" />
                      Outbound Wins
                  </CardTitle>
                  <CardDescription>Field sourced leads signed via Outbound.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.performanceStats.some(r => r.outboundWins > 0) ? (
                      <Table>
                          <TableHeader>
                              <TableRow>
                                  <TableHead>Field Sales Rep</TableHead>
                                  <TableHead className="text-right">Wins</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                              {stats.performanceStats.filter(r => r.outboundWins > 0).sort((a,b) => b.outboundWins - a.outboundWins).map((item) => (
                                  <TableRow key={item.id}>
                                      <TableCell className="font-medium">{item.name}</TableCell>
                                      <TableCell className="text-right font-bold text-green-600">{item.outboundWins}</TableCell>
                                  </TableRow>
                              ))}
                          </TableBody>
                      </Table>
                  ) : (
                      <div className="h-[200px] flex items-center justify-center text-muted-foreground italic text-sm text-center">No outbound wins found.</div>
                  )}
              </CardContent>
          </Card>

          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                      <DollarSign className="h-5 w-5 text-amber-500" />
                      Commission Earnings
                  </CardTitle>
                  <CardDescription>Total performance commission by user.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.performanceStats.length > 0 ? (
                      <Table>
                          <TableHeader>
                              <TableRow>
                                  <TableHead>Field Sales Rep</TableHead>
                                  <TableHead className="text-right">Earnings</TableHead>
                              </TableRow>
                          </TableHeader>
                          <TableBody>
                              {stats.performanceStats.sort((a,b) => b.commission - a.commission).map((item) => (
                                  <TableRow key={item.id}>
                                      <TableCell className="font-medium">{item.name}</TableCell>
                                      <TableCell className="text-right font-bold text-amber-600">${item.commission}</TableCell>
                                  </TableRow>
                              ))}
                          </TableBody>
                      </Table>
                  ) : (
                      <div className="h-[200px] flex items-center justify-center text-muted-foreground italic text-sm text-center">No commission earned.</div>
                  )}
              </CardContent>
          </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="cursor-pointer hover:bg-muted/50 transition-colors" onClick={() => setIsApptOutcomeListOpen(true)}>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2"><CalendarIcon className="h-5 w-5 text-blue-500" /> Appointment Outcomes (Sourced Leads)</CardTitle>
                  <CardDescription>Distribution of statuses for appointments linked to converted visits. Click to view list.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.sourcedApptOutcomeDist.length > 0 ? (
                      <ChartContainer config={{}} className="h-[300px] w-full">
                          <PieChart>
                              <Pie 
                                data={stats.sourcedApptOutcomeDist} 
                                cx="50%" 
                                cy="50%" 
                                innerRadius={60} 
                                outerRadius={80} 
                                paddingAngle={5} 
                                dataKey="value"
                                label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                              >
                                  {stats.sourcedApptOutcomeDist.map((_, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                              </Pie>
                              <Tooltip />
                              <Legend />
                          </PieChart>
                      </ChartContainer>
                  ) : <div className="h-[300px] flex items-center justify-center text-muted-foreground italic">No appointments for these visits.</div>}
              </CardContent>
          </Card>

          <Card>
              <CardHeader>
                  <CardTitle className="flex items-center gap-2"><PieChartIcon className="h-5 w-5 text-green-500" /> Status of Converted Leads</CardTitle>
                  <CardDescription>Current status breakdown of leads generated from field visits.</CardDescription>
              </CardHeader>
              <CardContent>
                  {stats.convertedLeadStatusDist.length > 0 ? (
                      <ChartContainer config={{}} className="h-[300px] w-full">
                          <PieChart>
                              <Pie 
                                data={stats.convertedLeadStatusDist} 
                                cx="50%" 
                                cy="50%" 
                                labelLine={false} 
                                outerRadius={80} 
                                dataKey="value"
                                label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                              >
                                  {stats.convertedLeadStatusDist.map((_, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                              </Pie>
                              <Tooltip content={<ChartTooltipContent />} />
                              <Legend />
                          </PieChart>
                      </ChartContainer>
                  ) : <div className="h-[300px] flex items-center justify-center text-muted-foreground italic">No converted leads for these visits.</div>}
              </CardContent>
          </Card>
      </div>


      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><ImageIcon className="h-5 w-5" /> Total Visits by Rep</CardTitle></CardHeader>
              <CardContent>
                  <ChartContainer config={{}} className="h-[300px] w-full">
                      <BarChart data={stats.visitsByUserData} layout="vertical"><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" /><YAxis dataKey="name" type="category" width={100} fontSize={12} /><Tooltip /><Bar dataKey="visits" fill="hsl(var(--primary))" name="Visits"><LabelList dataKey="visits" position="right" style={{ fontSize: '12px', fontWeight: 'bold' }} />{stats.visitsByUserData.map((entry, index) => (<Cell key={`visit-user-${index}`} fill={getUserColor(entry.name).bg} />))}</Bar></BarChart>
                  </ChartContainer>
              </CardContent>
          </Card>
          <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><PieChartIcon className="h-5 w-5" /> All Visit Outcomes</CardTitle></CardHeader>
              <CardContent>
                  <ChartContainer config={{}} className="h-[300px] w-full">
                      <PieChart>
                          <Pie 
                              data={stats.callOutcomesData} 
                              cx="50%" 
                              cy="50%" 
                              labelLine={false} 
                              label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`} 
                              outerRadius={80} 
                              dataKey="value"
                          >
                              {stats.callOutcomesData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={getOutcomeColor(entry.name)} />
                              ))}
                          </Pie>
                          <Tooltip content={<ChartTooltipContent />} />
                          <Legend />
                      </PieChart>
                  </ChartContainer>
              </CardContent>
          </Card>
      </div>

      <Card>
          <CardHeader>
              <CardTitle className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5" /> Converted Leads by Franchisee
              </CardTitle>
              <CardDescription>Volume of field visits converted to records per franchise.</CardDescription>
          </CardHeader>
          <CardContent>
              <ChartContainer config={{}} className="h-[400px] w-full">
                  <BarChart data={stats.convertedLeadsByFranchiseeData} layout="vertical" margin={{ left: 20, right: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" />
                      <YAxis dataKey="name" type="category" width={120} fontSize={12} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#82ca9d" name="Converted Leads">
                          <LabelList dataKey="count" position="right" style={{ fontSize: '12px', fontWeight: 'bold' }} />
                      </Bar>
                  </BarChart>
              </ChartContainer>
          </CardContent>
      </Card>

      <Dialog open={isCommissionListOpen} onOpenChange={setIsCommissionListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Commission Eligible Milestones</DialogTitle>
                        <p className="text-sm text-muted-foreground">Total Milestones: {stats.commissionEligibleCount} (${stats.commissionEligibleCount * 50}).</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.commissionEligibleEvents,
                        ['Company', 'Rep', 'Date', 'Milestone', 'Current Status'],
                        'commission_milestones',
                        (l) => [l.companyName, l.capturedBy, l.visitDate && isValid(new Date(l.visitDate)) ? format(new Date(l.visitDate), 'PP') : 'N/A', l.milestone, l.status]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader><TableRow><TableHead>Company</TableHead> <TableHead>Rep</TableHead><TableHead>Date</TableHead><TableHead>Milestone</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {stats.commissionEligibleEvents.length > 0 ? stats.commissionEligibleEvents.map((event, idx) => (
                                <TableRow key={`${event.id}-${idx}`}><TableCell className="font-medium">{event.companyName}</TableCell><TableCell>{event.capturedBy}</TableCell><TableCell>{event.visitDate && isValid(new Date(event.visitDate)) ? format(new Date(event.visitDate), 'PP') : 'N/A'}</TableCell><TableCell><Badge variant="secondary">{event.milestone}</Badge></TableCell><TableCell><LeadStatusBadge status={event.status} /></TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" asChild><Link href={event.status === 'Won' ? `/companies/${event.id}` : `/leads/${event.id}`} target="_blank">View Profile <ExternalLink className="ml-2 h-3 w-3" /></Link></Button></TableCell></TableRow>
                            )) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No results.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isApptVisitsListOpen} onOpenChange={setIsApptVisitsListOpen}>
          <DialogContent className="max-w-5xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Appointment Visits</DialogTitle>
                        <p className="text-sm text-muted-foreground">Visits with high-intent outcome variations.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.appointmentVisits,
                        ['Company', 'Rep', 'Date', 'Outcome', 'Status', 'Linked Record'],
                        'appointment_visits',
                        (n) => [
                            n.companyName || 'N/A', 
                            n.capturedBy, 
                            isValid(new Date(n.createdAt)) ? format(new Date(n.createdAt), 'PP') : 'N/A', 
                            n.outcome?.type || 'N/A', 
                            n.status,
                            n.leadId && leadsMap.has(n.leadId) ? leadsMap.get(n.leadId)?.companyName || '' : 'Not Linked'
                        ]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Rep</TableHead>
                                <TableHead>Date</TableHead>
                                <TableHead>Outcome</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Linked Record</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.appointmentVisits.length > 0 ? stats.appointmentVisits.map((note) => {
                                const linkedRecord = note.leadId ? leadsMap.get(note.leadId) : null;
                                return (
                                <TableRow key={note.id}>
                                    <TableCell className="font-medium">{note.companyName || 'N/A'}</TableCell>
                                    <TableCell>{note.capturedBy}</TableCell>
                                    <TableCell>{isValid(new Date(note.createdAt)) ? format(new Date(note.createdAt), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><Badge variant="outline">{note.outcome?.type}</Badge></TableCell>
                                    <TableCell>
                                        <Badge variant={note.status === 'Converted' ? 'default' : 'secondary'}>{note.status}</Badge>
                                    </TableCell>
                                    <TableCell>
                                        {note.leadId && linkedRecord ? (
                                            <Button asChild variant="link" className="p-0 h-auto">
                                                <Link href={linkedRecord.status === 'Won' ? `/companies/${note.leadId}` : `/leads/${note.leadId}`} target="_blank">
                                                    {linkedRecord.companyName} <ExternalLink className="ml-1 h-3 w-3" />
                                                </Link>
                                            </Button>
                                        ) : (
                                            <span className="text-muted-foreground text-xs italic">Not Linked</span>
                                        )}
                                    </TableCell>
                                </TableRow>
                            )}) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No results found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isPendingApptConversionListOpen} onOpenChange={setIsPendingApptConversionListOpen}>
          <DialogContent className="max-w-5xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Pending Conversion (Appt Intent)</DialogTitle>
                        <p className="text-sm text-muted-foreground">High-intent visits that have not yet been converted into CRM records.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.pendingApptConversionVisits,
                        ['Company', 'Rep', 'Date', 'Outcome', 'Status'],
                        'pending_appt_conversions',
                        (n) => [
                            n.companyName || 'N/A', 
                            n.capturedBy, 
                            isValid(new Date(n.createdAt)) ? format(new Date(n.createdAt), 'PP') : 'N/A', 
                            n.outcome?.type || 'N/A', 
                            n.status
                        ]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Rep</TableHead>
                                <TableHead>Date</TableHead>
                                <TableHead>Outcome</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.pendingApptConversionVisits.length > 0 ? stats.pendingApptConversionVisits.map((note) => (
                                <TableRow key={note.id}>
                                    <TableCell className="font-medium">{note.companyName || 'N/A'}</TableCell>
                                    <TableCell>{note.capturedBy}</TableCell>
                                    <TableCell>{isValid(new Date(note.createdAt)) ? format(new Date(note.createdAt), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><Badge variant="outline">{note.outcome?.type}</Badge></TableCell>
                                    <TableCell><Badge variant="secondary">{note.status}</Badge></TableCell>
                                    <TableCell className="text-right">
                                        <Button asChild size="sm" variant="ghost">
                                            <Link href={`/visit-notes`}>Go to Queue <ArrowRight className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No pending conversions found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isApptLeadsListOpen} onOpenChange={setIsApptLeadsListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Appointment Converted Leads</DialogTitle>
                        <p className="text-sm text-muted-foreground">CRM records sourced from high-intent appointment visits.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.apptConvertedLeads,
                        ['Company', 'Field Rep', 'Visit Date', 'Current Status'],
                        'appt_converted_leads',
                        (l) => [l.companyName, (l as any).capturedBy, (l as any).visitDate && isValid(new Date((l as any).visitDate)) ? format(new Date((l as any).visitDate), 'PP') : 'N/A', l.status]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader><TableRow><TableHead>Company</TableHead><TableHead>Field Rep</TableHead><TableHead>Visit Date</TableHead><TableHead>Current Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {stats.apptConvertedLeads.length > 0 ? stats.apptConvertedLeads.map((lead) => (
                                <TableRow key={lead.id}>
                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                    <TableCell>{(lead as any).capturedBy}</TableCell>
                                    <TableCell>{(lead as any).visitDate && isValid(new Date((lead as any).visitDate)) ? format(new Date((lead as any).visitDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={lead.status === 'Won' ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View Profile <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground italic">No converted leads found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isWithApptListOpen} onOpenChange={setIsWithApptListOpen}>
          <DialogContent className="max-w-5xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Converted (With Appointments)</DialogTitle>
                        <p className="text-sm text-muted-foreground">Appt-related visits that have a scheduled appointment.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.leadsConvertedWithAppt,
                        ['Company', 'Field Rep', 'Visit Date', 'Status', 'Appt Assigned To', 'Appt Date'],
                        'converted_with_appts',
                        (l) => [
                            l.companyName, 
                            (l as any).capturedBy, 
                            (l as any).visitDate && isValid(new Date((l as any).visitDate)) ? format(new Date((l as any).visitDate), 'PP') : 'N/A', 
                            l.status,
                            (l as any).apptAssignedTo,
                            (l as any).apptDate && isValid(new Date((l as any).apptDate)) ? format(new Date((l as any).apptDate), 'PP') : 'N/A'
                        ]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Field Rep</TableHead>
                                <TableHead>Visit Date</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Appt Assigned To</TableHead>
                                <TableHead>Appt Date</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.leadsConvertedWithAppt.length > 0 ? stats.leadsConvertedWithAppt.map((lead) => (
                                <TableRow key={lead.id}>
                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                    <TableCell>{(lead as any).capturedBy}</TableCell>
                                    <TableCell>{(lead as any).visitDate && isValid(new Date((lead as any).visitDate)) ? format(new Date((lead as any).visitDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                    <TableCell>{(lead as any).apptAssignedTo}</TableCell>
                                    <TableCell>{(lead as any).apptDate && isValid(new Date((lead as any).apptDate)) ? format(new Date((lead as any).apptDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={companyIds.has(lead.id) ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground italic">No results found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isWithoutApptListOpen} onOpenChange={setIsWithoutApptListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Appts Outside Calendly - Silent Failures</DialogTitle>
                        <p className="text-sm text-muted-foreground">Appt-related visits with no appointment record and no misc outcome processing.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.leadsConvertedWithoutAppt,
                        ['Company', 'Field Rep', 'Visit Date', 'Status'],
                        'appts_outside_calendly',
                        (l) => [l.companyName, (l as any).capturedBy, (l as any).visitDate && isValid(new Date((l as any).visitDate)) ? format(new Date((l as any).visitDate), 'PP') : 'N/A', l.status]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Field Rep</TableHead>
                                <TableHead>Visit Date</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.leadsConvertedWithoutAppt.length > 0 ? stats.leadsConvertedWithoutAppt.map((lead) => (
                                <TableRow key={lead.id}>
                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                    <TableCell>{(lead as any).capturedBy}</TableCell>
                                    <TableCell>{(lead as any).visitDate && isValid(new Date((lead as any).visitDate)) ? format(new Date((lead as any).visitDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={companyIds.has(lead.id) ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground italic">No results found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isProcessedMiscListOpen} onOpenChange={setIsProcessedMiscListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Redirected Outcomes - Qualified Rejections</DialogTitle>
                        <p className="text-sm text-muted-foreground">Appt-related visits that were later processed with non-appointment outcomes.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.leadsProcessedWithMisc,
                        ['Company', 'Field Rep', 'Visit Date', 'Processing Outcome', 'Status'],
                        'redirected_outcomes',
                        (l) => [l.companyName, (l as any).capturedBy, (l as any).visitDate && isValid(new Date((l as any).visitDate)) ? format(new Date((l as any).visitDate), 'PP') : 'N/A', (l as any).processingOutcome, l.status]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Field Rep</TableHead>
                                <TableHead>Visit Date</TableHead>
                                <TableHead>Processing Outcome</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.leadsProcessedWithMisc.length > 0 ? stats.leadsProcessedWithMisc.map((lead) => (
                                <TableRow key={lead.id}>
                                    <TableCell className="font-medium">{lead.companyName}</TableCell>
                                    <TableCell>{(lead as any).capturedBy}</TableCell>
                                    <TableCell>{(lead as any).visitDate && isValid(new Date((lead as any).visitDate)) ? format(new Date((lead as any).visitDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell>
                                        <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">{(lead as any).processingOutcome}</Badge>
                                    </TableCell>
                                    <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={companyIds.has(lead.id) ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground italic">No results found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isApptOutcomeListOpen} onOpenChange={setIsApptOutcomeListOpen}>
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
                            ['Company', 'Lead Status', 'Appt Status', 'Captured By (Field)', 'Assigned Sales Rep', 'Appt Date', 'Appt Time'],
                            'appointment_outcomes_list',
                            (a) => [
                                a.leadName, 
                                a.leadStatus, 
                                a.appointmentStatus || 'Pending', 
                                (a as any).capturedBy || 'N/A', 
                                a.assignedTo || 'N/A', 
                                a.duedate && isValid(new Date(a.duedate)) ? format(new Date(a.duedate), 'PP') : 'N/A',
                                a.starttime && isValid(new Date(a.starttime)) ? format(new Date(a.starttime), 'p') : 'N/A'
                            ]
                        )}>
                            <Download className="mr-2 h-4 w-4" /> Export
                        </Button>
                    </div>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Lead Status</TableHead>
                                <TableHead>Appt Status</TableHead>
                                <TableHead>Captured By (Field)</TableHead>
                                <TableHead>Assigned Sales Rep</TableHead>
                                <TableHead>Appt Date</TableHead>
                                <TableHead>Time</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {filteredSourcedAppts.length > 0 ? filteredSourcedAppts.map((appt) => (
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
                                    <TableCell><UserBadge name={(appt as any).capturedBy} /></TableCell>
                                    <TableCell><UserBadge name={appt.assignedTo} /></TableCell>
                                    <TableCell>{appt.duedate && isValid(new Date(appt.duedate)) ? format(new Date(appt.duedate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell className="whitespace-nowrap">
                                        {appt.starttime && isValid(new Date(appt.starttime)) ? format(new Date(appt.starttime), 'p') : 'N/A'}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={appt.leadStatus === 'Won' ? `/companies/${appt.leadId}` : `/leads/${appt.leadId}`} target="_blank">
                                                View Record <ExternalLink className="ml-2 h-3 w-3" />
                                            </Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : (
                                <TableRow>
                                    <TableCell colSpan={8} className="text-center py-12 text-muted-foreground italic">
                                        No appointments found for this status in the cohort.
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isUpsellSuccessListOpen} onOpenChange={setIsUpsellSuccessListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Upsell Success Records</DialogTitle>
                        <p className="text-sm text-muted-foreground">Recorded upsells for existing signed customers.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.commissionEligibleEvents.filter(e => e.milestone === 'Upsell'),
                        ['Company', 'Rep', 'Date'],
                        'upsell_success_records',
                        (l) => [l.companyName, l.capturedBy, l.visitDate && isValid(new Date(l.visitDate)) ? format(new Date(l.visitDate), 'PP') : 'N/A']
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader><TableRow><TableHead>Company</TableHead><TableHead>Representative</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {stats.commissionEligibleEvents.filter(e => e.milestone === 'Upsell').map((event, idx) => (
                                <TableRow key={`${event.id}-${idx}`}>
                                    <TableCell className="font-medium">{event.companyName}</TableCell>
                                    <TableCell>{event.capturedBy}</TableCell>
                                    <TableCell>{event.visitDate && isValid(new Date(event.visitDate)) ? format(new Date(event.visitDate), 'PP') : 'N/A'}</TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={`/companies/${event.id}`} target="_blank">View <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isLinkedToExistingListOpen} onOpenChange={setIsLinkedToExistingListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Linked to Existing Customers</DialogTitle>
                        <p className="text-sm text-muted-foreground">Field visits that were matched and linked to signed customer records.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.linkedToExistingNotes,
                        ['Company', 'Rep', 'Visit Date', 'Outcome'],
                        'linked_to_existing_visits',
                        (n) => [n.companyName || 'N/A', n.capturedBy, isValid(new Date(n.createdAt)) ? format(new Date(n.createdAt), 'PP') : 'N/A', n.outcome?.type || 'N/A']
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Rep</TableHead>
                                <TableHead>Visit Date</TableHead>
                                <TableHead>Outcome</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.linkedToExistingNotes.length > 0 ? stats.linkedToExistingNotes.map((note) => (
                                <TableRow key={note.id}>
                                    <TableCell className="font-medium">{note.companyName || 'N/A'}</TableCell>
                                    <TableCell>{note.capturedBy}</TableCell>
                                    <TableCell>{isValid(new Date(note.createdAt)) ? format(new Date(note.createdAt), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><Badge variant="outline" className="text-[10px]">{note.outcome?.type}</Badge></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href={`/companies/${note.leadId}`} target="_blank">View Profile <ExternalLink className="ml-2 h-3 w-3" /></Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={5} className="text-center py-12 text-muted-foreground italic">No linked visits found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <Dialog open={isPendingListOpen} onOpenChange={setIsPendingListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Pending Processing Notes</DialogTitle>
                        <DialogDescription>Visit notes currently in 'New' or 'In Progress' status.</DialogDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.pendingNotes,
                        ['Company', 'Rep', 'Date', 'Outcome', 'Status'],
                        'pending_processing_notes',
                        (n) => [n.companyName || 'N/A', n.capturedBy, isValid(new Date(n.createdAt)) ? format(new Date(n.createdAt), 'PP') : 'N/A', n.outcome?.type || 'N/A', n.status]
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Rep</TableHead>
                                <TableHead>Date</TableHead>
                                <TableHead>Outcome</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.pendingNotes.length > 0 ? stats.pendingNotes.map((note) => (
                                <TableRow key={note.id}>
                                    <TableCell className="font-medium">{note.companyName || 'N/A'}</TableCell>
                                    <TableCell>{note.capturedBy}</TableCell>
                                    <TableCell>{isValid(new Date(note.createdAt)) ? format(new Date(note.createdAt), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><Badge variant="outline" className="text-[10px]">{note.outcome?.type || 'N/A'}</Badge></TableCell>
                                    <TableCell><Badge variant="secondary">{note.status}</Badge></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href="/visit-notes">
                                                Go to Queue <ExternalLink className="ml-2 h-3 w-3" />
                                            </Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground italic">No pending notes found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>

      <EfficiencyDrilldownDialog 
        isOpen={isEfficiencySignedListOpen} 
        onOpenChange={setIsEfficiencySignedListOpen} 
        title="Converted Leads: Signed (Won)" 
        leads={stats.conversionEfficiency.won.list} 
      />
      <EfficiencyDrilldownDialog 
        isOpen={isEfficiencyQualifiedListOpen} 
        onOpenChange={setIsEfficiencyQualifiedListOpen} 
        title="Converted Leads: Qualified" 
        leads={stats.conversionEfficiency.qualified.list} 
      />
      <EfficiencyDrilldownDialog 
        isOpen={isEfficiencyQuoteListOpen} 
        onOpenChange={setIsEfficiencyQuoteListOpen} 
        title="Converted Leads: Quote Sent" 
        leads={stats.conversionEfficiency.quote.list} 
      />

      <Dialog open={isRejectedListOpen} onOpenChange={setIsRejectedListOpen}>
          <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
              <DialogHeader className="flex-shrink-0">
                  <div className="flex justify-between items-center pr-8">
                    <div>
                        <DialogTitle>Rejected Visit Notes</DialogTitle>
                        <DialogDescription>Visit notes that have been marked as 'Rejected'.</DialogDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleExportList(
                        stats.rejectedNotes,
                        ['Company', 'Rep', 'Date', 'Outcome'],
                        'rejected_notes',
                        (n) => [n.companyName || 'N/A', n.capturedBy, isValid(new Date(n.createdAt)) ? format(new Date(n.createdAt), 'PP') : 'N/A', n.outcome?.type || 'N/A']
                    )}>
                        <Download className="mr-2 h-4 w-4" /> Export
                    </Button>
                  </div>
              </DialogHeader>
              <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                <ScrollArea className="h-full">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Company</TableHead>
                                <TableHead>Rep</TableHead>
                                <TableHead>Date</TableHead>
                                <TableHead>Outcome</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.rejectedNotes.length > 0 ? stats.rejectedNotes.map((note) => (
                                <TableRow key={note.id}>
                                    <TableCell className="font-medium">{note.companyName || 'N/A'}</TableCell>
                                    <TableCell>{note.capturedBy}</TableCell>
                                    <TableCell>{isValid(new Date(note.createdAt)) ? format(new Date(note.createdAt), 'PP') : 'N/A'}</TableCell>
                                    <TableCell><Badge variant="outline" className="text-[10px]">{note.outcome?.type || 'N/A'}</Badge></TableCell>
                                    <TableCell><Badge variant="destructive">{note.status}</Badge></TableCell>
                                    <TableCell className="text-right">
                                        <Button variant="ghost" size="sm" asChild>
                                            <Link href="/visit-notes">
                                                View Notes <ExternalLink className="ml-2 h-3 w-3" />
                                            </Link>
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            )) : <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground italic">No rejected notes found.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </ScrollArea>
              </div>
          </DialogContent>
      </Dialog>
      <Dialog open={isAfterHoursPriorityListOpen} onOpenChange={setIsAfterHoursPriorityListOpen}>
          <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0">
              <DialogHeader className="p-6 pb-0">
                  <DialogTitle className="flex items-center gap-2"><AlertCircle className="h-5 w-5 text-red-500" /> Priority After Hours Leads</DialogTitle>
                  <DialogDescription>Visit notes captured after hours with high-priority outcomes that need immediate conversion.</DialogDescription>
              </DialogHeader>
              <ScrollArea className="flex-1 p-6 pt-2">
                  <Table>
                      <TableHeader>
                          <TableRow>
                              <TableHead>Captured By</TableHead>
                              <TableHead>Date & Time</TableHead>
                              <TableHead>Company</TableHead>
                              <TableHead>Outcome</TableHead>
                              <TableHead className="text-right">Action</TableHead>
                          </TableRow>
                      </TableHeader>
                      <TableBody>
                          {stats.afterHoursPriorityNotes.map((note) => (
                              <TableRow key={note.id}>
                                  <TableCell className="font-medium">{note.capturedBy}</TableCell>
                                  <TableCell>
                                      <div className="flex flex-col">
                                          <span>{format(new Date(note.createdAt), 'PP')}</span>
                                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                                            <Moon className="h-2 w-2" />
                                            {new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(note.createdAt))}
                                          </span>
                                      </div>
                                  </TableCell>
                                  <TableCell>{note.companyName}</TableCell>
                                  <TableCell><Badge variant="outline">{note.outcome?.type}</Badge></TableCell>
                                  <TableCell className="text-right">
                                      <Button variant="ghost" size="sm" onClick={() => router.push(`/visit-notes?id=${note.id}`)}>
                                          View Note <ExternalLink className="ml-2 h-4 w-4" />
                                      </Button>
                                  </TableCell>
                              </TableRow>
                          ))}
                          {stats.afterHoursPriorityNotes.length === 0 && (
                            <TableRow><TableCell colSpan={5} className="text-center py-10 text-muted-foreground italic">No priority after-hours notes for the selected period.</TableCell></TableRow>
                          )}
                      </TableBody>
                  </Table>
              </ScrollArea>
              <div className="p-6 pt-0 border-t mt-auto flex justify-end">
                <Button variant="outline" onClick={() => handleExportList(stats.afterHoursPriorityNotes, ['Caputed By', 'Date', 'Time', 'Company', 'Address', 'Outcome'], 'after_hours_priority_notes', n => [n.capturedBy, format(new Date(n.createdAt), 'PP'), new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(n.createdAt)), n.companyName || 'N/A', n.address ? `${n.address.street}, ${n.address.city}` : 'N/A', n.outcome?.type || 'N/A'])}>
                  <Download className="mr-2 h-4 w-4" /> Export CSV
                </Button>
              </div>
          </DialogContent>
      </Dialog>
    </div>
  );
}

function EfficiencyDrilldownDialog({ isOpen, onOpenChange, title, leads }: { isOpen: boolean, onOpenChange: (open: boolean) => void, title: string, leads: any[] }) {
    const { toast } = useToast();
    const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
    const [selectedBucket, setSelectedBucket] = useState<string | null>(null);

    const filteredLeads = useMemo(() => {
        let res = leads;
        if (selectedStatus) {
            res = res.filter(l => (l.customerStatus || l.status || 'New') === selectedStatus);
        }
        if (selectedBucket) {
            res = res.filter(l => (l.bucket || (l.fieldSales ? 'field_sales' : 'field_sales')) === selectedBucket);
        }
        return res;
    }, [leads, selectedStatus, selectedBucket]);

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { onOpenChange(open); if (!open) { setSelectedStatus(null); setSelectedBucket(null); } }}>
            <DialogContent className="max-w-4xl h-[80vh] flex flex-col overflow-hidden">
                <DialogHeader className="flex-shrink-0">
                    <div className="flex justify-between items-center pr-8">
                        <div>
                            <DialogTitle>{title}</DialogTitle>
                            <DialogDescription>Total records: {leads.length}</DialogDescription>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => {
                            if (filteredLeads.length === 0) {
                                toast({ title: 'No Data', description: 'List is empty.' });
                                return;
                            }
                            const headers = ['Company', 'Field Rep', 'Visit Date', 'Status'];
                            const csvContent = [headers.join(','), ...filteredLeads.map(l => [l.companyName, l.capturedBy, l.visitDate ? format(new Date(l.visitDate), 'PP') : 'N/A', l.status].join(','))].join('\n');
                            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                            const link = document.createElement('a');
                            link.href = URL.createObjectURL(blob);
                            link.setAttribute('download', `${title.replace(/\s+/g, '_').toLowerCase()}.csv`);
                            document.body.appendChild(link);
                            link.click();
                            document.body.removeChild(link);
                        }}>
                            <Download className="mr-2 h-4 w-4" /> Export
                        </Button>
                    </div>
                </DialogHeader>

                {leads.length > 0 && (
                    <div className="space-y-1">
                        <StatusBreakdownBar
                            items={leads}
                            selectedStatus={selectedStatus}
                            onSelectStatus={setSelectedStatus}
                            getStatus={(l) => l.customerStatus || l.status || 'New'}
                        />
                        <BucketBreakdownBar
                            items={leads}
                            selectedBucket={selectedBucket}
                            onSelectBucket={setSelectedBucket}
                            getBucket={(l) => l.bucket || (l.fieldSales ? 'field_sales' : 'field_sales')}
                        />
                    </div>
                )}

                <div className="flex-1 min-h-0 mt-4 overflow-hidden flex flex-col">
                    <ScrollArea className="h-full">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Company</TableHead>
                                    <TableHead>Field Rep</TableHead>
                                    <TableHead>Visit Date</TableHead>
                                    <TableHead>Current Status</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredLeads.length > 0 ? filteredLeads.map((lead, idx) => (
                                    <TableRow key={`${lead.id}-${idx}`}>
                                        <TableCell className="font-medium">{lead.companyName}</TableCell>
                                        <TableCell>{lead.capturedBy || 'N/A'}</TableCell>
                                        <TableCell>{lead.visitDate ? format(new Date(lead.visitDate), 'PP') : 'N/A'}</TableCell>
                                        <TableCell><LeadStatusBadge status={lead.status} /></TableCell>
                                        <TableCell className="text-right">
                                            <Button variant="ghost" size="sm" asChild>
                                                <Link href={lead.status === 'Won' ? `/companies/${lead.id}` : `/leads/${lead.id}`} target="_blank">
                                                    View <ExternalLink className="ml-2 h-3 w-3" />
                                                </Link>
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                )) : (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center py-12 text-muted-foreground italic">
                                            No records found for this metric.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </ScrollArea>
                </div>
            </DialogContent>
        </Dialog>
    );
}