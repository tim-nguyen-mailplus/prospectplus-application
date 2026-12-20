

"use client"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { useExportAccess } from '@/hooks/use-export-access'
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Activity, LeadStatus, Transcript, Review, ReviewCategory, UserProfile, Franchisee } from '@/lib/types'
import { useEffect, useState, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/use-auth'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Button } from '@/components/ui/button'
import { Phone, Calendar, Clock, Filter, SlidersHorizontal, User, Hash, X, Voicemail, Download, FileText, MessageSquare, Edit, Users, ArrowUpDown, ChevronUp, ChevronDown, MoreVertical, Layers, Loader2, Building2, ArrowRightLeft, Search, RotateCcw, CheckCircle2 } from 'lucide-react'
import { ReassignCallDialog } from '@/components/reassign-call-dialog'
import { CallRecordingActions } from '@/components/call-recording-actions'
import { canManageCallLink, resolveActivityCallProvider } from '@/lib/telephony'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { buildTranscriptsCsv, buildTranscriptsTxt, triggerFileDownload, type ExportableTranscriptItem } from '@/lib/transcript-export'
import { getAllCallActivities, getAllTranscripts, addCallReview, getAllUsers, getAllFranchisees } from '@/services/firebase'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { invokeAiFlow } from '@/lib/ai-client';
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Calendar as CalendarIcon } from 'lucide-react'
import { Calendar as CalendarPicker } from '@/components/ui/calendar'
import { format, subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subMonths, startOfDay, endOfDay } from 'date-fns'
import type { DateRange } from 'react-day-picker'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { LeadStatusBadge } from '@/components/lead-status-badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getQuickDateRange } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { TranscriptViewer } from '@/components/transcript-viewer'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import { ScrollArea } from './ui/scroll-area'
import { Checkbox } from './ui/checkbox'
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip as ChartTooltip, Legend as ChartLegend, ResponsiveContainer, BarChart } from 'recharts'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'


type CallActivity = Activity & {
  leadId: string;
  entityType?: 'lead' | 'company' | 'franchisee';
  isCompany?: boolean;
  isFranchiseeCall?: boolean;
  leadName: string;
  leadStatus: LeadStatus | 'Franchisee';
  dialerAssigned?: string;
  accountManagerAssigned?: string;
  leadBucket?: string;
  movedFromBucket?: string;
  movedToBucket?: string;
  movedFromStatus?: LeadStatus;
  movedToStatus?: LeadStatus;
};
const CALLS_CARD_CLASS =
  'bg-white rounded-2xl border border-[#1A3D33]/10 shadow-[0_1px_2px_rgba(26,61,51,0.04),0_10px_28px_-14px_rgba(26,61,51,0.14)]';

const reviewStatusOptions = [
  { value: 'all', label: 'All Review Statuses' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'not_reviewed', label: 'Not Reviewed' },
];

const durationOptions = [
  { value: 'all', label: 'All Durations' },
  { value: 'under30s', label: 'Under 30s' },
  { value: '30s-2min', label: '30s - 2min' },
  { value: 'over2min', label: 'Over 2min' },
  { value: 'none', label: 'No Duration' },
];

const quickDateOptions = [
  { value: 'Today', label: 'Today' },
  { value: 'Yesterday', label: 'Yesterday' },
  { value: 'todayandyesterday', label: 'Today & Yesterday' },
  { value: 'This Week', label: 'This Week' },
  { value: 'Last Week', label: 'Last Week' },
  { value: 'This Month', label: 'This Month' },
  { value: 'Last Month', label: 'Last Month' },
];

const reviewCategories: ReviewCategory[] = ['Good Example', 'Coaching Opportunity', 'Needs Improvement'];

type SortableCallKeys = 'leadName' | 'dialerAssigned' | 'accountManagerAssigned' | 'leadStatus' | 'leadBucket' | 'date' | 'duration';

const CALLS_PER_PAGE = 50;
const leadStatuses: LeadStatus[] = ['New', 'Contacted', 'In Progress', 'Connected', 'High Touch', 'LPO Review', 'Qualified', 'Pre Qualified', 'Unqualified', 'Won', 'Lost', 'Trialing ShipMate', 'Reschedule'];

const bucketNames: Record<string, string> = {
  outbound: 'Outbound',
  field_sales: 'Field Sales',
  inbound: 'Inbound',
  account_manager: 'Account Manager',
  customer_success: 'Customer Success',
  nurture: 'Nurture',
  marketing: 'Marketing',
  franchisee: 'Franchisee',
};

function cleanCallNotes(notes: string): string {
  if (!notes) return '';
  let cleaned = notes.replace(/Recording:\s*https?:\/\/\S+/gi, '');
  cleaned = cleaned.replace(/https?:\/\/production-pdx-[^?\s]+\S*/gi, '');
  cleaned = cleaned.replace(/Aircall call:\s*/gi, '');
  return cleaned.trim().replace(/\n\s*\n/g, '\n');
}

export default function CallsClientPage() {
  const exportAccess = useExportAccess('sales_leads_reporting', 'Calls');
  const [allCalls, setAllCalls] = useState<CallActivity[]>([]);
  const [allTranscripts, setAllTranscripts] = useState<Transcript[]>([]);
  const [allAircallUsers, setAllAircallUsers] = useState<UserProfile[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTranscript, setSelectedTranscript] = useState<Transcript | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [fetchingTranscriptId, setFetchingTranscriptId] = useState<string | null>(null);
  const [selectedCallIds, setSelectedCallIds] = useState<Set<string>>(new Set());
  const [bulkFetchProgress, setBulkFetchProgress] = useState<{ current: number; total: number; isRunning: boolean; found: number } | null>(null);
  const bulkFetchCancelRef = useRef(false);
  const [reviewingCall, setReviewingCall] = useState<CallActivity | null>(null);
  const [reassigningCall, setReassigningCall] = useState<CallActivity | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewCategory, setReviewCategory] = useState<ReviewCategory | "">("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [viewingReview, setViewingReview] = useState<Review | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortConfig, setSortConfig] = useState<{ key: SortableCallKeys; direction: 'ascending' | 'descending' } | null>({ key: 'date', direction: 'descending' });
  const [activeCallTab, setActiveCallTab] = useState<'callId' | 'initiated'>('callId');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);

  const [pendingFilters, setPendingFilters] = useState({
    user: [] as string[],
    date: getQuickDateRange('todayandyesterday') as DateRange | undefined,
    duration: 'all',
    leadName: '',
    status: [] as string[],
    reviewed: 'all' as 'all' | 'reviewed' | 'not_reviewed',
    reviewedBy: [] as string[],
    reviewCategory: [] as string[],
    bucket: [] as string[],
    callTarget: 'all' as 'all' | 'customer' | 'franchisee_all' | 'franchisee_customer' | 'franchisee_only',
    franchisee: [] as string[],
  });

  const [appliedFilters, setAppliedFilters] = useState(pendingFilters);

  const router = useRouter();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const fetchInitialData = async () => {
    try {
      const [fetchedTranscripts, fetchedUsers, fetchedFranchisees] = await Promise.all([
        getAllTranscripts(),
        getAllUsers(),
        getAllFranchisees().catch(() => [] as Franchisee[]),
      ]);
      setAllTranscripts(fetchedTranscripts);
      setAllFranchisees(fetchedFranchisees);
      const aircallUsers = fetchedUsers
        .filter(u => !u.disabled && Boolean((u.telcodePhoneNumber && String(u.telcodePhoneNumber).trim()) || (u.dialpadPhoneNumber && String(u.dialpadPhoneNumber).trim())))
        .map(u => ({
          ...u,
          displayName: u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
        }));
      setAllAircallUsers(aircallUsers);
    } catch (error) {
      console.error("Failed to fetch initial data:", error);
    }
  }

  const fetchCallsData = async () => {
    setLoading(true);
    try {
      const fromStr = appliedFilters.date?.from ? appliedFilters.date.from.toISOString() : undefined;
      const toStr = appliedFilters.date?.to ? appliedFilters.date.to.toISOString() : undefined;
      const fetchedCalls = await getAllCallActivities(fromStr, toStr);
      setAllCalls(fetchedCalls);
    } catch (error) {
      console.error("Failed to fetch calls:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch calls.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
      return;
    }

    if (user) {
      fetchInitialData();
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    if (user) {
      fetchCallsData();
    }
  }, [user, appliedFilters.date]);

  const handlePendingFilterChange = (filterName: keyof typeof pendingFilters, value: any) => {
    setPendingFilters(prev => ({ ...prev, [filterName]: value }));
  };

  const applyFilters = () => {
    setAppliedFilters(pendingFilters);
    setCurrentPage(1);
  };

  const clearFilters = () => {
    const cleared = {
      user: [],
      date: undefined,
      duration: 'all',
      leadName: '',
      status: [],
      reviewed: 'all' as 'all' | 'reviewed' | 'not_reviewed',
      reviewedBy: [],
      reviewCategory: [],
      bucket: [],
      callTarget: 'all' as 'all' | 'customer' | 'franchisee_all' | 'franchisee_customer' | 'franchisee_only',
      franchisee: [],
    };
    setPendingFilters(cleared);
    setAppliedFilters(cleared);
    setCurrentPage(1);
  };

  const parseDuration = (durationStr?: string): number => {
    if (!durationStr) return 0;
    const minutesMatch = durationStr.match(/(\d+)m/);
    const secondsMatch = durationStr.match(/(\d+)s/);
    const minutes = minutesMatch ? parseInt(minutesMatch[1], 10) : 0;
    const seconds = secondsMatch ? parseInt(secondsMatch[1], 10) : 0;
    return minutes * 60 + seconds;
  };

  const filteredCalls = useMemo(() => {
    let callsToFilter = allCalls || [];

    // Deduplicate calls by callId if callId is present
    const seenCallIds = new Set<string>();
    callsToFilter = callsToFilter.filter(c => {
      if (c.callId) {
        if (seenCallIds.has(c.callId)) {
          return false;
        }
        seenCallIds.add(c.callId);
      }
      return true;
    });

    const isAm = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';
    const isAdminRole = ['admin', 'Outbound Admin', 'Marketing Manager'].includes(userProfile?.activeRole || '');
    if (isAm && userProfile?.displayName) {
      callsToFilter = callsToFilter.filter(c =>
        c.author === userProfile.displayName ||
        c.accountManagerAssigned === userProfile.displayName
      );
    } else if (!isAdminRole && userProfile?.displayName) {
      callsToFilter = callsToFilter.filter(c =>
        c.author === userProfile.displayName ||
        c.dialerAssigned === userProfile.displayName
      );
    }

    return callsToFilter.filter(call => {
      const callUser = call.author || call.dialerAssigned;
      const userMatch = appliedFilters.user.length === 0 || (callUser && appliedFilters.user.includes(callUser));

      let dateMatch = true;
      if (appliedFilters.date?.from) {
        const callDate = new Date(call.date);
        const fromDate = startOfDay(appliedFilters.date.from);
        const toDate = appliedFilters.date.to ? endOfDay(appliedFilters.date.to) : endOfDay(appliedFilters.date.from);
        dateMatch = callDate >= fromDate && callDate <= toDate;
      }

      const durationInSeconds = parseDuration(call.duration);
      const durationMatch = () => {
        switch (appliedFilters.duration) {
          case 'under30s': return durationInSeconds < 30;
          case '30s-2min': return durationInSeconds >= 30 && durationInSeconds < 120;
          case 'over2min': return durationInSeconds >= 120;
          case 'none': return durationInSeconds === 0;
          default: return true;
        }
      };

      const leadNameMatch = appliedFilters.leadName ? call.leadName.toLowerCase().includes(appliedFilters.leadName.toLowerCase()) : true;
      const statusMatch =
        appliedFilters.status.length === 0 ||
        appliedFilters.status.includes(call.leadStatus) ||
        ((appliedFilters.status.includes('Won') || appliedFilters.status.includes('Signed')) &&
          (call.leadStatus === 'Won' || (call.leadStatus as string) === 'Signed'));
      const bucketMatch = appliedFilters.bucket.length === 0 || (call.leadBucket && appliedFilters.bucket.includes(call.leadBucket));

      const reviewedMatch = appliedFilters.reviewed === 'all' ||
        (appliedFilters.reviewed === 'reviewed' && !!call.review) ||
        (appliedFilters.reviewed === 'not_reviewed' && !call.review);

      const reviewedByMatch = appliedFilters.reviewedBy.length === 0 || (call.review?.reviewer && appliedFilters.reviewedBy.includes(call.review.reviewer));
      const reviewCategoryMatch = appliedFilters.reviewCategory.length === 0 || (call.review?.category && appliedFilters.reviewCategory.includes(call.review.category));

      const isFranchiseeOnly = call.entityType === 'franchisee' || Boolean(call.isFranchiseeCall);
      const isFranchiseeTarget = call.callTargetType === 'franchisee' || isFranchiseeOnly;
      const callTargetMatch = (() => {
        switch (appliedFilters.callTarget) {
          case 'customer': return !isFranchiseeTarget;
          case 'franchisee_all': return isFranchiseeTarget;
          case 'franchisee_customer': return isFranchiseeTarget && !isFranchiseeOnly;
          case 'franchisee_only': return isFranchiseeOnly;
          default: return true;
        }
      })();

      const franchiseeMatch =
        appliedFilters.franchisee.length === 0 ||
        (call.franchiseeId && appliedFilters.franchisee.includes(call.franchiseeId)) ||
        (call.franchiseeName && appliedFilters.franchisee.includes(call.franchiseeName));

      const finalUserMatch = isAdminRole ? userMatch : true;

      return finalUserMatch && dateMatch && durationMatch() && leadNameMatch && statusMatch && bucketMatch && reviewedMatch && reviewedByMatch && reviewCategoryMatch && callTargetMatch && franchiseeMatch;
    });
  }, [allCalls, appliedFilters, userProfile]);

  const sortedCalls = useMemo(() => {
    let sortableItems = [...filteredCalls];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue, bValue;

        if (sortConfig.key === 'date') {
          aValue = new Date(a.date).getTime();
          bValue = new Date(b.date).getTime();
        } else if (sortConfig.key === 'duration') {
          aValue = parseDuration(a.duration);
          bValue = parseDuration(b.duration);
        } else {
          aValue = a[sortConfig.key] || '';
          bValue = b[sortConfig.key] || '';
        }

        if (aValue < bValue) {
          return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableItems;
  }, [filteredCalls, sortConfig]);

  const requestSort = (key: SortableCallKeys) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };

  const getSortIndicator = (key: SortableCallKeys) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-1.5 h-3.5 w-3.5 opacity-0 group-hover:opacity-60 transition-opacity" />;
    }
    return sortConfig.direction === 'ascending' ? (
      <ChevronUp className="ml-1.5 h-3.5 w-3.5 text-[#095c7b]" />
    ) : (
      <ChevronDown className="ml-1.5 h-3.5 w-3.5 text-[#095c7b]" />
    );
  };

  const tabCounts = useMemo(() => {
    let callId = 0;
    let initiated = 0;
    sortedCalls.forEach((c) => {
      if (c.callId) callId++;
      else initiated++;
    });
    return { callId, initiated };
  }, [sortedCalls]);

  const tabFilteredCalls = useMemo(() => {
    if (activeCallTab === 'callId') {
      return sortedCalls.filter(c => !!c.callId);
    } else {
      return sortedCalls.filter(c => !c.callId);
    }
  }, [sortedCalls, activeCallTab]);

  const reviewedCallsCount = useMemo(
    () => tabFilteredCalls.filter((c) => Boolean(c.review)).length,
    [tabFilteredCalls]
  );

  const uniqueLeadsCount = useMemo(() => {
    return new Set(tabFilteredCalls.map(c => c.leadId)).size;
  }, [tabFilteredCalls]);

  const agentStats = useMemo(() => {
    const counts: Record<string, number> = {};
    tabFilteredCalls.forEach(c => {
      const agent = c.author || c.dialerAssigned || 'Unassigned';
      counts[agent] = (counts[agent] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([agent, count]) => ({ agent, count }))
      .sort((a, b) => b.count - a.count);
  }, [tabFilteredCalls]);

  const activeUsers = useMemo(() => {
    const users = new Set<string>();
    tabFilteredCalls.forEach(call => {
      const user = call.author || call.dialerAssigned || 'Unassigned';
      users.add(user);
    });
    return Array.from(users);
  }, [tabFilteredCalls]);

  const activeBuckets = useMemo(() => {
    const buckets = new Set<string>();
    tabFilteredCalls.forEach(call => {
      const b = call.movedFromBucket || call.leadBucket || 'outbound';
      buckets.add(b);
    });
    return Array.from(buckets);
  }, [tabFilteredCalls]);

  const activeUserBucketCombos = useMemo(() => {
    const combos = new Set<string>();
    tabFilteredCalls.forEach(call => {
      const user = call.author || call.dialerAssigned || 'Unassigned';
      const bucket = call.movedFromBucket || call.leadBucket || 'outbound';
      combos.add(`${user}__${bucket}`);
    });
    return Array.from(combos).map(str => {
      const [user, bucket] = str.split('__');
      return {
        key: `user_bucket_${user}_${bucket}`,
        user,
        bucket,
        label: `${user} (${bucketNames[bucket] || bucket})`
      };
    }).sort((a, b) => a.label.localeCompare(b.label));
  }, [tabFilteredCalls]);

  const totalCallsByBucket = useMemo(() => {
    const counts: Record<string, number> = {};
    tabFilteredCalls.forEach(call => {
      const b = call.movedFromBucket || call.leadBucket || 'outbound';
      counts[b] = (counts[b] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([bucket, count]) => ({
        bucket,
        label: bucketNames[bucket] || bucket,
        count
      }))
      .sort((a, b) => b.count - a.count);
  }, [tabFilteredCalls]);

  const chartData = useMemo(() => {
    const dailyData: Record<string, {
      date: string;
      totalCalls: number;
      uniqueLeads: Set<string>;
      users: Record<string, number>;
      buckets: Record<string, number>;
      userBuckets: Record<string, number>;
    }> = {};

    tabFilteredCalls.forEach(call => {
      if (!call.date) return;
      const d = new Date(call.date);
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dateDisplay = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const user = call.author || call.dialerAssigned || 'Unassigned';
      const callBucket = call.movedFromBucket || call.leadBucket || 'outbound';
      const comboKey = `user_bucket_${user}_${callBucket}`;

      if (!dailyData[dateKey]) {
        dailyData[dateKey] = {
          date: dateDisplay,
          totalCalls: 0,
          uniqueLeads: new Set<string>(),
          users: {},
          buckets: {},
          userBuckets: {}
        };
      }

      dailyData[dateKey].totalCalls += 1;
      dailyData[dateKey].uniqueLeads.add(call.leadId);
      dailyData[dateKey].users[user] = (dailyData[dateKey].users[user] || 0) + 1;
      dailyData[dateKey].buckets[callBucket] = (dailyData[dateKey].buckets[callBucket] || 0) + 1;
      dailyData[dateKey].userBuckets[comboKey] = (dailyData[dateKey].userBuckets[comboKey] || 0) + 1;
    });

    const sortedDates = Object.entries(dailyData)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(entry => entry[1]);

    return sortedDates.map(day => ({
      date: day.date,
      'Unique Customers': day.uniqueLeads.size,
      'Total Calls': day.totalCalls,
      ...Object.fromEntries(Object.entries(day.users).map(([u, c]) => [`user_${u}`, c])),
      ...Object.fromEntries(Object.entries(day.buckets).map(([b, c]) => [`bucket_${b}`, c])),
      ...day.userBuckets
    }));
  }, [tabFilteredCalls]);

  const userBucketChartData = useMemo(() => {
    const userMap: Record<string, Record<string, number>> = {};

    activeUsers.forEach(u => {
      userMap[u] = {};
      activeBuckets.forEach(b => {
        userMap[u][`bucket_${b}`] = 0;
      });
    });

    tabFilteredCalls.forEach(call => {
      const user = call.author || call.dialerAssigned || 'Unassigned';
      const bucket = call.movedFromBucket || call.leadBucket || 'outbound';
      if (userMap[user]) {
        userMap[user][`bucket_${bucket}`] = (userMap[user][`bucket_${bucket}`] || 0) + 1;
      }
    });

    return Object.entries(userMap).map(([user, bucketsData]) => ({
      user,
      ...bucketsData
    })).sort((a, b) => {
      const totalA = Object.values(a).reduce((sum: number, val) => typeof val === 'number' ? sum + val : sum, 0);
      const totalB = Object.values(b).reduce((sum: number, val) => typeof val === 'number' ? sum + val : sum, 0);
      return totalB - totalA;
    });
  }, [tabFilteredCalls, activeUsers, activeBuckets]);

  const chartColors = [
    '#095c7b',
    '#0d8ca3',
    '#ff9f43',
    '#10ac84',
    '#ee5253',
    '#5f27cd',
    '#341f97',
    '#f368e0',
  ];

  const bucketColors: Record<string, string> = {
    'outbound': '#095c7b',
    'inbound': '#0d8ca3',
    'nurture': '#ff9f43',
    'field_sales': '#10ac84',
    'unassigned': '#ee5253',
    'n/a': '#94a3b8',
  };

  const paginatedCalls = useMemo(() => {
    const startIndex = (currentPage - 1) * CALLS_PER_PAGE;
    return tabFilteredCalls.slice(startIndex, startIndex + CALLS_PER_PAGE);
  }, [tabFilteredCalls, currentPage]);

  const totalPages = Math.ceil(tabFilteredCalls.length / CALLS_PER_PAGE);

  const allUsersOptions: Option[] = useMemo(() => {
    const users = new Set<string>();
    (allCalls || []).forEach(c => {
      const callUser = c.author || c.dialerAssigned;
      if (callUser) users.add(callUser);
    });
    allAircallUsers.forEach(u => {
      if (u.displayName) users.add(u.displayName);
    });
    return Array.from(users).map(u => ({ value: u, label: u })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allCalls, allAircallUsers]);

  const allReviewersOptions: Option[] = useMemo(() => {
    const reviewers = new Set((allCalls || []).map(c => c.review?.reviewer).filter((x): x is string => !!x));
    return Array.from(reviewers).map(r => ({ value: r, label: r })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allCalls]);

  const leadStatusOptions: Option[] = leadStatuses.map(s => ({ value: s, label: s === 'Won' ? 'Signed' : s })).sort((a, b) => a.label.localeCompare(b.label));
  const reviewCategoryOptions: Option[] = reviewCategories.map(c => ({ value: c, label: c })).sort((a, b) => a.label.localeCompare(b.label));
  const bucketOptions: Option[] = Object.entries(bucketNames).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  const franchiseeOptions: Option[] = useMemo(() => {
    const map = new Map<string, string>();
    allFranchisees.forEach((f) => {
      const id = String(f.id || f.internalId || '').trim();
      const label = f.name || f.mainContact || id;
      if (id && label) map.set(id, label);
    });
    (allCalls || []).forEach((c) => {
      if (c.franchiseeId && c.franchiseeName && !map.has(c.franchiseeId)) {
        map.set(c.franchiseeId, c.franchiseeName);
      }
    });
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [allFranchisees, allCalls]);
  const callTargetOptions = [
    { value: 'all', label: 'All Call Targets' },
    { value: 'customer', label: 'Customer / Lead Calls' },
    { value: 'franchisee_all', label: 'All Franchisee Calls' },
    { value: 'franchisee_customer', label: 'Customer-Related Franchisee Calls' },
    { value: 'franchisee_only', label: 'Franchisee-Only Calls' },
  ];

  const transcriptsByCallId = useMemo(() => {
    return allTranscripts.reduce((acc, transcript) => {
      if (transcript.callId) {
        acc[transcript.callId] = transcript;
      }
      return acc;
    }, {} as Record<string, Transcript>);
  }, [allTranscripts]);

  const aircallUserMap = useMemo(() => {
    const map = new Map<string, string>();
    allAircallUsers.forEach((u) => {
      if (u.aircallUserId && u.displayName) {
        map.set(String(u.aircallUserId), u.displayName);
      }
    });
    return map;
  }, [allAircallUsers]);

  const selectedCallsList = useMemo(
    () => tabFilteredCalls.filter((c) => selectedCallIds.has(c.id)),
    [tabFilteredCalls, selectedCallIds]
  );

  const toggleSelectCall = (callId: string, checked: boolean) => {
    setSelectedCallIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(callId);
      else next.delete(callId);
      return next;
    });
  };

  const toggleSelectAllOnPage = (checked: boolean) => {
    setSelectedCallIds((prev) => {
      const next = new Set(prev);
      paginatedCalls.forEach((c) => {
        if (checked) next.add(c.id);
        else next.delete(c.id);
      });
      return next;
    });
  };

  const handleBulkDownloadTranscripts = (
    targetCalls: CallActivity[],
    formatType: 'csv' | 'txt',
    transcriptMapOverride?: Record<string, Transcript>
  ) => {
    const mapToUse = transcriptMapOverride || transcriptsByCallId;
    const exportItems: ExportableTranscriptItem[] = [];
    let skipped = 0;

    for (const call of targetCalls) {
      const t = call.callId ? mapToUse[call.callId] : undefined;
      if (!t) {
        skipped++;
        continue;
      }
      exportItems.push({
        leadName: call.leadName,
        callId: call.callId,
        phoneNumber: t.phoneNumber,
        user: call.author || call.dialerAssigned || 'Unassigned',
        accountManager: call.accountManagerAssigned || '',
        date: call.date || t.date,
        duration: call.duration || '',
        content: t.content,
        summary: t.analysis?.summary,
        author: t.author,
      });
    }

    if (exportItems.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Transcripts Available',
        description: 'None of the selected/filtered calls have fetched transcripts yet. Click "Fetch Transcripts" first.',
      });
      return;
    }

    const dateStamp = new Date().toISOString().split('T')[0];
    if (formatType === 'csv') {
      const csv = buildTranscriptsCsv(exportItems, aircallUserMap);
      triggerFileDownload(csv, `transcripts_export_${dateStamp}.csv`, 'text/csv;charset=utf-8;');
    } else {
      const txt = buildTranscriptsTxt(exportItems, aircallUserMap);
      triggerFileDownload(txt, `transcripts_export_${dateStamp}.txt`, 'text/plain;charset=utf-8;');
    }

    toast({
      title: 'Transcripts Downloaded',
      description:
        skipped > 0
          ? `Downloaded ${exportItems.length} transcript(s) as ${formatType.toUpperCase()} (${skipped} call(s) had no transcript).`
          : `Downloaded ${exportItems.length} transcript(s) as ${formatType.toUpperCase()}.`,
    });
  };

  const handleBulkFetchTranscripts = async (targetCalls: CallActivity[]) => {
    if (!user) return;
    const callsMissingTranscript = targetCalls.filter(
      (c) => c.callId && !transcriptsByCallId[c.callId]
    );
    if (callsMissingTranscript.length === 0) {
      toast({
        title: 'All Transcripts Already Fetched',
        description: 'Every eligible call in your selection already has a transcript.',
      });
      return;
    }

    const authorName =
      user.displayName ||
      (userProfile ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : 'System');

    bulkFetchCancelRef.current = false;
    setBulkFetchProgress({
      current: 0,
      total: callsMissingTranscript.length,
      isRunning: true,
      found: 0,
    });

    let completed = 0;
    let found = 0;
    let fatalError: string | null = null;
    const CONCURRENCY = 3;

    const queue = [...callsMissingTranscript];
    const worker = async () => {
      while (queue.length > 0 && !bulkFetchCancelRef.current && !fatalError) {
        const call = queue.shift();
        if (!call || !call.callId) continue;

        try {
          const result = await invokeAiFlow('getCallTranscriptByCallId', {
            callId: String(call.callId),
            leadId: call.leadId,
            leadAuthor: authorName,
            skipRetry: true,
          });

          if (result?.transcriptFound) {
            found++;
          } else if (result?.statusCode === 401 || result?.statusCode === 403) {
            fatalError = result.error || 'Telephony authentication or plan permission error.';
          } else if (result?.statusCode === 429) {
            // Brief backoff on rate limit and re-queue once
            await new Promise((r) => setTimeout(r, 2000));
          }
        } catch (err) {
          console.error('Bulk fetch error for call', call.callId, err);
        } finally {
          completed++;
          setBulkFetchProgress({
            current: completed,
            total: callsMissingTranscript.length,
            isRunning: true,
            found,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, callsMissingTranscript.length) }, () => worker()));

    const updatedTranscripts = await getAllTranscripts();
    setAllTranscripts(updatedTranscripts);
    const updatedMap = updatedTranscripts.reduce((acc, t) => {
      if (t.callId) acc[t.callId] = t;
      return acc;
    }, {} as Record<string, Transcript>);

    setBulkFetchProgress(null);

    if (fatalError) {
      toast({
        variant: 'destructive',
        title: 'Bulk Fetch Stopped',
        description: fatalError,
      });
      return;
    }

    if (found > 0) {
      toast({
        title: 'Bulk Fetch Complete',
        description: `Fetched ${found} new transcript(s) out of ${completed} checked.`,
        action: (
          <ToastAction
            altText="Download fetched transcripts"
            onClick={() => handleBulkDownloadTranscripts(targetCalls, 'txt', updatedMap)}
          >
            Download (.txt)
          </ToastAction>
        ),
      });
    } else {
      toast({
        title: 'No New Transcripts Found',
        description: `Checked ${completed} call(s); no transcripts were available.`,
      });
    }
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

  const handleExport = () => {
    const grant = exportAccess.getApprovedGrant('Calls CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Calls CSV', `${sortedCalls.length} calls`);
      return;
    }
    const headers = ['Lead Name', 'Prospect+ ID', 'User', 'Picked Up By', 'Transferred To', 'Account Manager', 'Status', 'Bucket', 'Call ID', 'Date', 'Time', 'Duration', 'Notes', 'Reviewed By', 'Review Notes', 'Review Category'];
    const rows = sortedCalls.map(call => [
      escapeCsvCell(call.leadName),
      escapeCsvCell((call as any).prospectPlusId || call.leadId || ''),
      escapeCsvCell(call.author || call.dialerAssigned || 'Unassigned'),
      escapeCsvCell((call as any).answeredByName || ''),
      escapeCsvCell((call as any).transferredToName || ''),
      escapeCsvCell(call.accountManagerAssigned || 'Unassigned'),
      escapeCsvCell(call.leadStatus),
      escapeCsvCell(bucketNames[call.leadBucket || ''] || call.leadBucket || 'N/A'),
      escapeCsvCell(call.callId),
      escapeCsvCell(new Date(call.date).toLocaleDateString()),
      escapeCsvCell(new Date(call.date).toLocaleTimeString()),
      escapeCsvCell(call.duration || 'N/A'),
      escapeCsvCell(call.notes),
      escapeCsvCell(call.review?.reviewer || ''),
      escapeCsvCell(call.review?.notes || ''),
      escapeCsvCell(call.review?.category || ''),
    ]);

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute('download', `calls_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleGetTranscriptForCall = async (call: CallActivity) => {
    if (!call.callId || !user) return;
    const authorName = user.displayName || (userProfile ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : 'System');
    setFetchingTranscriptId(call.callId);
    try {
      const result = await invokeAiFlow('getCallTranscriptByCallId', {
        callId: String(call.callId),
        leadId: call.leadId,
        leadAuthor: authorName
      });

      if (result?.transcriptFound) {
        fetchCallsData();
        const updatedTranscripts = await getAllTranscripts();
        setAllTranscripts(updatedTranscripts);
        const fetched = updatedTranscripts.find((t) => t.callId === call.callId);
        toast({
          title: 'Transcript Fetched',
          description: `Transcript retrieved for ${call.leadName}.`,
          action: fetched ? (
            <ToastAction
              altText="Download transcript"
              onClick={() => handleBulkDownloadTranscripts([call], 'txt', { [call.callId!]: fetched })}
            >
              Download (.txt)
            </ToastAction>
          ) : undefined,
        });
      } else {
        toast({ variant: "destructive", title: "Failed", description: result?.error || "Could not retrieve transcript." });
      }
    } catch (error: any) {
      console.error("Error fetching transcript:", error);
      toast({ variant: "destructive", title: "Error", description: error?.message || "An unexpected error occurred." });
    } finally {
      setFetchingTranscriptId(null);
    }
  }

  const handleSubmitReview = async () => {
    if (!reviewingCall || !reviewNotes || !reviewCategory || !user?.displayName) return;
    setIsSubmittingReview(true);
    try {
      await addCallReview(reviewingCall.leadId, reviewingCall.id, {
        reviewer: user.displayName,
        notes: reviewNotes,
        category: reviewCategory
      });
      toast({ title: "Success", description: "Review submitted successfully." });
      // Optimistically update UI
      setAllCalls(prev => prev.map(c =>
        c.id === reviewingCall.id
          ? { ...c, isReviewed: true, review: { id: '', date: new Date().toISOString(), reviewer: user.displayName!, notes: reviewNotes, category: reviewCategory } }
          : c
      ));
      setReviewingCall(null);
      setReviewNotes("");
      setReviewCategory("");
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to submit review." });
    } finally {
      setIsSubmittingReview(false);
    }
  };


  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.user.length > 0) count++;
    if (appliedFilters.date?.from) count++;
    if (appliedFilters.duration !== 'all') count++;
    if (appliedFilters.leadName.trim()) count++;
    if (appliedFilters.status.length > 0) count++;
    if (appliedFilters.reviewed !== 'all') count++;
    if (appliedFilters.reviewedBy.length > 0) count++;
    if (appliedFilters.reviewCategory.length > 0) count++;
    if (appliedFilters.bucket.length > 0) count++;
    if (appliedFilters.callTarget !== 'all') count++;
    if (appliedFilters.franchisee.length > 0) count++;
    return count;
  }, [appliedFilters]);

  const hasActiveFilters = activeFilterCount > 0;
  const hasPendingChanges = useMemo(
    () => JSON.stringify(pendingFilters) !== JSON.stringify(appliedFilters),
    [pendingFilters, appliedFilters]
  );

  const activeDateLabel = useMemo(() => {
    if (!appliedFilters.date?.from) return 'All Dates';
    if (appliedFilters.date.to) {
      return `${format(appliedFilters.date.from, 'MMM d')} – ${format(appliedFilters.date.to, 'MMM d, yyyy')}`;
    }
    return format(appliedFilters.date.from, 'MMM d, yyyy');
  }, [appliedFilters.date]);

  if (loading || authLoading) {
    return <FullScreenLoader />;
  }

  const ReviewCategoryBadge = ({ category }: { category?: ReviewCategory }) => {
    if (!category) return <span className="text-muted-foreground">N/A</span>;
    const colorClass = {
      'Good Example': "bg-green-100 text-green-800 border-green-200",
      'Coaching Opportunity': "bg-yellow-100 text-yellow-800 border-yellow-200",
      'Needs Improvement': "bg-red-100 text-red-800 border-red-200",
    }[category];
    return <Badge variant="outline" className={colorClass}>{category}</Badge>;
  };

  const renderCallRow = (call: CallActivity) => {
    const transcript = call.callId ? transcriptsByCallId[call.callId] : null;
    const isSelected = selectedCallIds.has(call.id);
    const callerName = call.author || call.dialerAssigned;
    const amName = call.accountManagerAssigned;
    return (
      <TableRow
        key={call.id}
        data-state={isSelected ? 'selected' : undefined}
        className="border-b border-[#1A3D33]/8 transition-colors hover:bg-[#d0dfcd]/25 data-[state=selected]:bg-[#095c7b]/[0.06]"
      >
        <TableCell className="w-[40px] pl-4">
          <Checkbox
            checked={isSelected}
            onCheckedChange={(checked) => toggleSelectCall(call.id, Boolean(checked))}
            aria-label={`Select call with ${call.leadName}`}
          />
        </TableCell>
        <TableCell className="text-left w-[64px]">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-8 w-8 p-0 text-[#2A4E43] hover:text-[#1A3D33] hover:bg-[#1A3D33]/5">
                <span className="sr-only">Open menu</span>
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              {((call as any).recordingUrl || (call as any).recordingAssetUrl) && (
                <DropdownMenuItem onClick={() => window.open((call as any).recordingUrl || (call as any).recordingAssetUrl, '_blank')} className="cursor-pointer flex items-center gap-2">
                  <Voicemail className="h-4 w-4 text-[#095c7b]" />
                  <span>Recording</span>
                </DropdownMenuItem>
              )}
              {call.callId && transcript && (
                <DropdownMenuItem onClick={() => { setSelectedTranscript(transcript); setIsViewerOpen(true); }} className="cursor-pointer flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#10b981]" />
                  <span>View Transcript</span>
                </DropdownMenuItem>
              )}
              {call.callId && !transcript && (
                <DropdownMenuItem
                  onClick={() => handleGetTranscriptForCall(call)}
                  disabled={fetchingTranscriptId === call.callId}
                  className="cursor-pointer flex items-center gap-2 text-violet-600 font-medium"
                >
                  {fetchingTranscriptId === call.callId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  <span>Fetch Transcript</span>
                </DropdownMenuItem>
              )}
              {call.review && (
                <DropdownMenuItem onClick={() => setViewingReview(call.review!)} className="cursor-pointer flex items-center gap-2">
                  <MessageSquare className="h-4 w-4" />
                  <span>View Review</span>
                </DropdownMenuItem>
              )}
              {['admin', 'Outbound Admin'].includes(userProfile?.activeRole || '') && activeCallTab !== 'initiated' && (
                <DropdownMenuItem
                  onClick={() => {
                    setReviewingCall(call);
                    setReviewNotes(call.review?.notes || "");
                    setReviewCategory(call.review?.category || "");
                  }}
                  className="cursor-pointer flex items-center gap-2"
                >
                  <Edit className="h-4 w-4" />
                  <span>{call.isReviewed ? 'Edit Review' : 'Add Review'}</span>
                </DropdownMenuItem>
              )}
              {canManageCallLink(userProfile, call, {
                isSuperAdmin,
                authEmail: user?.email,
                authUid: user?.uid,
              }) && (
                  <DropdownMenuItem
                    onClick={() => setReassigningCall(call)}
                    className="cursor-pointer flex items-center gap-2 text-[#095c7b]"
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    <span>Unlink / Reassign</span>
                  </DropdownMenuItem>
                )}
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
        <TableCell className="max-w-[15rem] whitespace-normal break-words">
          <div className="flex flex-col gap-1">
            <Button
              variant="link"
              className="p-0 h-auto whitespace-normal text-left break-words justify-start font-medium text-[#095c7b] hover:text-[#07475f]"
              onClick={() => {
                if (call.entityType === 'franchisee' || call.isFranchiseeCall) {
                  window.open(`/admin/franchisees/directory`, '_blank');
                  return;
                }
                const isCompRoute =
                  call.isCompany ||
                  call.leadStatus === 'Won' ||
                  (call.leadStatus as string) === 'Signed' ||
                  call.leadStatus === 'Lost Customer';
                window.open(isCompRoute ? `/companies/${call.leadId}` : `/leads/${call.leadId}`, '_blank');
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                {(call.entityType === 'franchisee' || call.isFranchiseeCall) && (
                  <Building2 className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                )}
                <span>{call.leadName}</span>
              </span>
            </Button>
            {call.callTargetType === 'franchisee' && !(call.entityType === 'franchisee' || call.isFranchiseeCall) && (
              <Badge variant="outline" className="w-fit text-[10px] bg-amber-50 text-amber-800 border-amber-200 font-medium">
                → Franchisee: {call.franchiseeName || call.franchiseeId || 'Mobile'}
              </Badge>
            )}
          </div>
        </TableCell>
        <TableCell className="text-sm">
          <div className="flex flex-col gap-1">
            {callerName ? (
              <span className="font-medium text-[#1A3D33]">{callerName}</span>
            ) : (
              <span className="text-[#2A4E43]/45 italic">Unassigned</span>
            )}
            {(call as any).answeredByName && (call as any).answeredByName !== callerName && (
              <Badge variant="outline" className="w-fit text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200 font-medium">
                Picked up: {(call as any).answeredByName}
              </Badge>
            )}
            {(call as any).transferredToName && (
              <Badge variant="outline" className="w-fit text-[10px] bg-sky-50 text-[#095c7b] border-sky-200 font-medium">
                Transferred → {(call as any).transferredToName}
              </Badge>
            )}
          </div>
        </TableCell>
        <TableCell className="text-sm">
          {amName ? (
            <span className="text-[#1A3D33]">{amName}</span>
          ) : (
            <span className="text-[#2A4E43]/45 italic">Unassigned</span>
          )}
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-1">
            <div className="w-fit">
              {call.leadStatus === 'Franchisee' ? (
                <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20">
                  Franchisee
                </Badge>
              ) : (
                <LeadStatusBadge status={call.leadStatus} />
              )}
            </div>
            {call.movedFromStatus && call.movedToStatus && (
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground whitespace-nowrap bg-indigo-50/70 border border-indigo-100 rounded px-1.5 py-0.5 w-fit">
                <span className="font-semibold text-indigo-700">Moved:</span>
                <span>{call.movedFromStatus === 'Won' || (call.movedFromStatus as string) === 'Cancellation Requested' ? 'Signed' : call.movedFromStatus}</span>
                <span>→</span>
                <span>{call.movedToStatus === 'Won' || (call.movedToStatus as string) === 'Cancellation Requested' ? 'Signed' : call.movedToStatus}</span>
              </div>
            )}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-1">
            <Badge variant="outline" className="capitalize whitespace-nowrap w-fit border-[#1A3D33]/15 text-[#1A3D33] bg-[#f8faf8]">
              {bucketNames[call.leadBucket || ''] || call.leadBucket || 'N/A'}
            </Badge>
            {call.movedFromBucket && call.movedToBucket && (
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground whitespace-nowrap bg-amber-50/70 border border-amber-100 rounded px-1.5 py-0.5 w-fit">
                <span className="font-semibold text-amber-700">Moved:</span>
                <span>{bucketNames[call.movedFromBucket] || call.movedFromBucket}</span>
                <span>→</span>
                <span>{bucketNames[call.movedToBucket] || call.movedToBucket}</span>
              </div>
            )}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs tabular-nums text-[#1A3D33] font-medium">
              {call.callId ? `#${call.callId}` : <span className="text-[#2A4E43]/45 font-sans italic">N/A</span>}
            </span>
            {transcript && (
              <button
                type="button"
                onClick={() => { setSelectedTranscript(transcript); setIsViewerOpen(true); }}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-[#10b981] hover:text-[#059669] w-fit cursor-pointer"
              >
                <FileText className="h-3 w-3" />
                <span>Transcript</span>
              </button>
            )}
            {((call as any).recordingUrl || (call as any).recordingAssetUrl || (call as any).eightByEightRecordingObjectId) && (
              <CallRecordingActions
                compact
                callId={call.callId}
                recordingUrl={(call as any).recordingUrl || (call as any).recordingAssetUrl}
                objectId={(call as any).eightByEightRecordingObjectId}
                region={(call as any).eightByEightStorageRegion}
                recordId={call.leadId}
                collectionType={call.entityType === 'company' ? 'companies' : call.entityType === 'lead' ? 'leads' : undefined}
                author={call.author}
                callDate={call.date}
                existingTranscript={transcript?.content}
                existingAnalysis={transcript?.analysis}
              />
            )}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex flex-col tabular-nums">
            <span className="text-sm font-medium text-[#1A3D33]">
              {new Date(call.date).toLocaleDateString()}
            </span>
            <span className="text-xs text-[#2A4E43]/70">
              {new Date(call.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        </TableCell>
        <TableCell>
          <span className={call.duration ? 'text-sm font-medium tabular-nums text-[#1A3D33]' : 'text-sm text-[#2A4E43]/45 italic'}>
            {call.duration || 'N/A'}
          </span>
        </TableCell>

        <TableCell className="text-sm">
          {call.review?.reviewer ? (
            <span className="font-medium text-[#1A3D33]">{call.review.reviewer}</span>
          ) : (
            <span className="text-[#2A4E43]/45 italic">N/A</span>
          )}
        </TableCell>
        <TableCell className="pr-4">
          <ReviewCategoryBadge category={call.review?.category} />
        </TableCell>
      </TableRow>
    );
  };

  return (
    <>
      <div className="max-w-7xl mx-auto w-full py-6 px-4 sm:px-6 lg:px-8 space-y-6 font-sans">
        <PageHeader
          title="All Calls"
          description="Review call activities, recordings, transcripts, and QA coaching across your team."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#1A3D33]/10 shadow-xs text-xs text-[#1A3D33] font-medium">
                <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                {activeDateLabel}
              </span>
              {['admin', 'Outbound Admin', 'Marketing Manager'].includes(userProfile?.activeRole || '') && (
                <Button
                  onClick={handleExport}
                  variant="outline"
                  size="sm"
                  disabled={tabFilteredCalls.length === 0}
                  className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-[#f6faf6] shadow-xs"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                  Export CSV
                </Button>
              )}
            </div>
          }
        />

        {/* Filter Toolbar & Collapsible Advanced Filters */}
        <Collapsible open={isFiltersOpen} onOpenChange={setIsFiltersOpen}>
          <Card className={CALLS_CARD_CLASS}>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                {/* Quick Lead / Company Search */}
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#2A4E43]/60" />
                  <Input
                    id="leadName"
                    value={pendingFilters.leadName}
                    onChange={(e) => handlePendingFilterChange('leadName', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyFilters();
                    }}
                    placeholder="Search lead or company name..."
                    className="pl-9 pr-8 h-9 bg-[#f8faf8] border-[#1A3D33]/15 text-[#1A3D33] placeholder:text-[#2A4E43]/50 focus-visible:ring-[#095c7b]"
                  />
                  {pendingFilters.leadName && (
                    <button
                      type="button"
                      onClick={() => handlePendingFilterChange('leadName', '')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#2A4E43]/60 hover:text-[#1A3D33]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Quick Date Range */}
                <div className="w-full sm:w-52 shrink-0">
                  <SearchableSelect
                    options={quickDateOptions}
                    onValueChange={(value) => {
                      if (value) {
                        const range = getQuickDateRange(value);
                        setPendingFilters((prev) => ({ ...prev, date: range }));
                        setAppliedFilters((prev) => ({ ...prev, date: range }));
                        setCurrentPage(1);
                      }
                    }}
                    placeholder="Quick date range..."
                    searchPlaceholder="Search date preset..."
                    sortAlphabetically={false}
                    triggerClassName="h-9 bg-[#f8faf8] border-[#1A3D33]/15 text-xs text-[#1A3D33]"
                  />
                </div>

                {/* Filter Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <CollapsibleTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 border-[#1A3D33]/15 bg-white text-[#1A3D33] hover:bg-[#f6faf6]"
                    >
                      <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                      <span>Filters</span>
                      {activeFilterCount > 0 && (
                        <Badge className="ml-1.5 h-5 min-w-5 px-1.5 rounded-full bg-[#095c7b] text-white text-[10px] font-semibold">
                          {activeFilterCount}
                        </Badge>
                      )}
                    </Button>
                  </CollapsibleTrigger>

                  {hasActiveFilters && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearFilters}
                      className="h-9 text-[#2A4E43] hover:text-[#1A3D33] hover:bg-[#1A3D33]/5"
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Reset
                    </Button>
                  )}

                  <Button
                    size="sm"
                    onClick={applyFilters}
                    className={
                      hasPendingChanges
                        ? 'h-9 bg-[#095c7b] hover:bg-[#07475f] text-white shadow-xs'
                        : 'h-9 bg-[#095c7b]/90 hover:bg-[#095c7b] text-white'
                    }
                  >
                    <Filter className="mr-1.5 h-3.5 w-3.5" />
                    Apply
                  </Button>
                </div>
              </div>

              <CollapsibleContent className="pt-3 border-t border-[#1A3D33]/10">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
                  {['admin', 'Outbound Admin', 'Marketing Manager'].includes(userProfile?.activeRole || '') && (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="user" className="text-xs font-semibold text-[#2A4E43]">User</Label>
                        <MultiSelectCombobox
                          options={allUsersOptions}
                          selected={pendingFilters.user}
                          onSelectedChange={(selected) => handlePendingFilterChange('user', selected)}
                          placeholder="Select users..."
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reviewedBy" className="text-xs font-semibold text-[#2A4E43]">Reviewed By</Label>
                        <MultiSelectCombobox
                          options={allReviewersOptions}
                          selected={pendingFilters.reviewedBy}
                          onSelectedChange={(selected) => handlePendingFilterChange('reviewedBy', selected)}
                          placeholder="Select reviewers..."
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="status" className="text-xs font-semibold text-[#2A4E43]">Lead Status</Label>
                    <MultiSelectCombobox
                      options={leadStatusOptions}
                      selected={pendingFilters.status}
                      onSelectedChange={(selected) => handlePendingFilterChange('status', selected)}
                      placeholder="Select statuses..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bucket" className="text-xs font-semibold text-[#2A4E43]">Bucket</Label>
                    <MultiSelectCombobox
                      options={bucketOptions}
                      selected={pendingFilters.bucket}
                      onSelectedChange={(selected) => handlePendingFilterChange('bucket', selected)}
                      placeholder="Select buckets..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reviewed" className="text-xs font-semibold text-[#2A4E43]">Review Status</Label>
                    <SearchableSelect
                      id="reviewed"
                      options={reviewStatusOptions}
                      value={pendingFilters.reviewed}
                      onValueChange={(value) => handlePendingFilterChange('reviewed', value || 'all')}
                      placeholder="All Review Statuses"
                      searchPlaceholder="Search review status..."
                      sortAlphabetically={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reviewCategory" className="text-xs font-semibold text-[#2A4E43]">Review Category</Label>
                    <MultiSelectCombobox
                      options={reviewCategoryOptions}
                      selected={pendingFilters.reviewCategory}
                      onSelectedChange={(selected) => handlePendingFilterChange('reviewCategory', selected)}
                      placeholder="Select categories..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="date" className="text-xs font-semibold text-[#2A4E43]">Custom Date Range</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          id="date"
                          variant="outline"
                          className="w-full justify-start text-left font-normal border-[#1A3D33]/15 bg-white text-[#1A3D33]"
                        >
                          <CalendarIcon className="mr-2 h-4 w-4 text-[#095c7b]" />
                          {pendingFilters.date?.from ? (
                            pendingFilters.date.to ? (
                              <span className="truncate">
                                {format(pendingFilters.date.from, "LLL d, y")} -{" "}
                                {format(pendingFilters.date.to, "LLL d, y")}
                              </span>
                            ) : (
                              format(pendingFilters.date.from, "LLL d, y")
                            )
                          ) : (
                            <span className="text-muted-foreground">Pick a date</span>
                          )}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 flex" align="start">
                        <div className="flex flex-col space-y-1 border-r p-2">
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('Today'))}>Today</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('Yesterday'))}>Yesterday</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('todayandyesterday'))}>Today & Yesterday</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('This Week'))}>This Week</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('Last Week'))}>Last Week</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('This Month'))}>This Month</Button>
                          <Button variant="ghost" size="sm" className="justify-start" onClick={() => handlePendingFilterChange('date', getQuickDateRange('Last Month'))}>Last Month</Button>
                        </div>
                        <CalendarPicker
                          mode="range"
                          selected={pendingFilters.date}
                          onSelect={(date) => handlePendingFilterChange('date', date)}
                          initialFocus
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="duration" className="text-xs font-semibold text-[#2A4E43]">Duration</Label>
                    <SearchableSelect
                      id="duration"
                      options={durationOptions}
                      value={pendingFilters.duration}
                      onValueChange={(value) => handlePendingFilterChange('duration', value || 'all')}
                      placeholder="All Durations"
                      searchPlaceholder="Search duration..."
                      sortAlphabetically={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-[#2A4E43]">Call Target</Label>
                    <SearchableSelect
                      options={callTargetOptions}
                      value={pendingFilters.callTarget}
                      onValueChange={(value) => handlePendingFilterChange('callTarget', (value || 'all') as any)}
                      placeholder="All Call Targets"
                      searchPlaceholder="Search call target..."
                      sortAlphabetically={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-[#2A4E43]">Franchisee</Label>
                    <MultiSelectCombobox
                      options={franchiseeOptions}
                      selected={pendingFilters.franchisee}
                      onSelectedChange={(selected) => handlePendingFilterChange('franchisee', selected)}
                      placeholder="All Franchisees"
                      searchPlaceholder="Search franchisees..."
                    />
                  </div>
                </div>
              </CollapsibleContent>
            </CardContent>
          </Card>
        </Collapsible>

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className={CALLS_CARD_CLASS}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between pb-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#2A4E43]">Total Calls</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                  <Phone className="h-4 w-4" />
                </span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#1A3D33]">
                {tabFilteredCalls.length.toLocaleString()}
              </div>
              <p className="text-xs text-[#2A4E43]/80 mt-1.5 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10b981]" />
                <span className="tabular-nums">{reviewedCallsCount}</span> reviewed in view
              </p>
            </CardContent>
          </Card>

          <Card className={CALLS_CARD_CLASS}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between pb-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#2A4E43]">Unique Accounts</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#10b981]/10 text-[#10b981]">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#1A3D33]">
                {uniqueLeadsCount.toLocaleString()}
              </div>
              <p className="text-xs text-[#2A4E43]/80 mt-1.5 tabular-nums">
                {uniqueLeadsCount > 0
                  ? `${(tabFilteredCalls.length / uniqueLeadsCount).toFixed(1)} avg calls per account`
                  : 'Distinct leads & companies'}
              </p>
            </CardContent>
          </Card>

          <Card className={CALLS_CARD_CLASS}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between pb-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#2A4E43]">Calls by Bucket</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                  <Layers className="h-4 w-4" />
                </span>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1.5 pr-1">
                {totalCallsByBucket.length > 0 ? (
                  totalCallsByBucket.map(({ bucket, label, count }) => (
                    <div key={bucket} className="flex justify-between items-center text-xs">
                      <span className="font-medium truncate max-w-[150px] capitalize text-[#1A3D33]">{label}</span>
                      <Badge variant="secondary" className="px-2 py-0 bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/15 rounded-full font-semibold tabular-nums">
                        {count}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-[#2A4E43]/60 py-2">No bucket data available</div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className={CALLS_CARD_CLASS}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between pb-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#2A4E43]">Agent Breakdown</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
                  <User className="h-4 w-4" />
                </span>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1.5 pr-1">
                {agentStats.length > 0 ? (
                  agentStats.map(({ agent, count }) => (
                    <div key={agent} className="flex justify-between items-center text-xs">
                      <span className="font-medium truncate max-w-[150px] text-[#1A3D33]">{agent}</span>
                      <Badge variant="secondary" className="px-2 py-0 bg-[#1A3D33]/8 text-[#1A3D33] rounded-full font-semibold tabular-nums">
                        {count}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-[#2A4E43]/60 py-2">No call data available</div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Analytics Graphs (Two Side-by-Side on large screens) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
          {/* Left Chart: Call Analytics Over Time */}
          <Card className={CALLS_CARD_CLASS}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold text-[#1A3D33]">Call Analytics Over Time</CardTitle>
              <CardDescription className="text-xs text-[#2A4E43]">
                Daily call volume compared with unique accounts contacted
              </CardDescription>
            </CardHeader>
            <CardContent className="h-[320px] pt-2">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 12, right: 16, bottom: 8, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1A3D33" strokeOpacity={0.08} vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#2A4E43' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#2A4E43' }} axisLine={false} tickLine={false} />
                    <ChartTooltip
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.96)',
                        borderColor: 'rgba(26,61,51,0.12)',
                        borderRadius: '12px',
                        boxShadow: '0 10px 25px -10px rgba(26,61,51,0.2)',
                        fontSize: '12px',
                      }}
                      formatter={(value, name) => [value, name]}
                    />
                    <ChartLegend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    <Bar
                      dataKey="Total Calls"
                      fill="#095c7b"
                      name="Total Calls"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                    <Line
                      type="monotone"
                      dataKey="Unique Customers"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#10b981', strokeWidth: 0 }}
                      activeDot={{ r: 6, fill: '#10b981' }}
                      name="Unique Customers"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-[#2A4E43]/60 text-sm">
                  No data available for the selected filters.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right Chart: Calls by Bucket by User */}
          <Card className={CALLS_CARD_CLASS}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold text-[#1A3D33]">Calls by Bucket by User</CardTitle>
              <CardDescription className="text-xs text-[#2A4E43]">
                Call distribution across pipeline buckets per agent
              </CardDescription>
            </CardHeader>
            <CardContent className="h-[320px] pt-2">
              {userBucketChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={userBucketChartData} margin={{ top: 12, right: 16, bottom: 8, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1A3D33" strokeOpacity={0.08} vertical={false} />
                    <XAxis dataKey="user" tick={{ fontSize: 11, fill: '#2A4E43' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#2A4E43' }} axisLine={false} tickLine={false} />
                    <ChartTooltip
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.96)',
                        borderColor: 'rgba(26,61,51,0.12)',
                        borderRadius: '12px',
                        boxShadow: '0 10px 25px -10px rgba(26,61,51,0.2)',
                        fontSize: '12px',
                      }}
                      formatter={(value, name) => [value, bucketNames[String(name).replace('bucket_', '')] || String(name).replace('bucket_', '')]}
                    />
                    <ChartLegend
                      wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                      formatter={(value) => bucketNames[String(value).replace('bucket_', '')] || String(value).replace('bucket_', '')}
                    />
                    {activeBuckets.map((bucket, idx) => (
                      <Bar
                        key={bucket}
                        dataKey={`bucket_${bucket}`}
                        stackId="a"
                        fill={bucketColors[bucket.toLowerCase()] || chartColors[idx % chartColors.length]}
                        name={`bucket_${bucket}`}
                        maxBarSize={44}
                        radius={idx === activeBuckets.length - 1 ? [6, 6, 0, 0] : [0, 0, 0, 0]}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-[#2A4E43]/60 text-sm">
                  No data available for the selected filters.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Call History Tabs & Table */}
        <div className="space-y-3">
          <Tabs value={activeCallTab} onValueChange={(val) => { setActiveCallTab(val as any); setCurrentPage(1); }} className="w-full">
            <TabsList className="inline-grid w-full max-w-[420px] grid-cols-2 bg-white/80 border border-[#1A3D33]/10 p-1 rounded-xl shadow-xs h-10">
              <TabsTrigger
                value="callId"
                className="font-semibold text-xs rounded-lg text-[#2A4E43] data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs"
              >
                <span>Calls with Call ID</span>
                <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-black/10 tabular-nums">
                  {tabCounts.callId}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="initiated"
                className="font-semibold text-xs rounded-lg text-[#2A4E43] data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs"
              >
                <span>Initiated Calls</span>
                <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-black/10 tabular-nums">
                  {tabCounts.initiated}
                </span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Card className={`${CALLS_CARD_CLASS} w-full max-w-full overflow-hidden`}>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#1A3D33]/8 bg-white px-5 py-4">
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle className="text-base font-semibold text-[#1A3D33]">Call History</CardTitle>
                <Badge variant="secondary" className="bg-[#d0dfcd]/60 text-[#1A3D33] font-semibold tabular-nums">
                  {tabFilteredCalls.length} call(s)
                </Badge>
                {selectedCallsList.length > 0 && (
                  <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-semibold tabular-nums">
                    {selectedCallsList.length} selected
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {bulkFetchProgress?.isRunning && (
                  <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-700">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="tabular-nums">
                      Fetching {bulkFetchProgress.current}/{bulkFetchProgress.total} ({bulkFetchProgress.found} found)
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 px-1.5 text-xs text-violet-700 hover:bg-violet-100"
                      onClick={() => {
                        bulkFetchCancelRef.current = true;
                      }}
                    >
                      Stop
                    </Button>
                  </div>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={tabFilteredCalls.length === 0 || Boolean(bulkFetchProgress?.isRunning)}
                      className="border-[#1A3D33]/15 text-[#1A3D33] hover:bg-[#f6faf6]"
                    >
                      <FileText className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                      Bulk Transcripts
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem
                      onClick={() =>
                        handleBulkFetchTranscripts(
                          selectedCallsList.length > 0 ? selectedCallsList : tabFilteredCalls
                        )
                      }
                      className="cursor-pointer flex items-center gap-2 text-violet-600 font-medium"
                    >
                      <Download className="h-4 w-4" />
                      <span>
                        {selectedCallsList.length > 0
                          ? `Fetch Selected (${selectedCallsList.length})`
                          : `Fetch All Missing (${tabFilteredCalls.filter((c) => c.callId && !transcriptsByCallId[c.callId]).length})`}
                      </span>
                    </DropdownMenuItem>
                    {selectedCallsList.length > 0 && (
                      <>
                        <DropdownMenuItem
                          onClick={() => handleBulkDownloadTranscripts(selectedCallsList, 'txt')}
                          className="cursor-pointer flex items-center gap-2"
                        >
                          <Download className="h-4 w-4" />
                          <span>Download Selected (.txt)</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleBulkDownloadTranscripts(selectedCallsList, 'csv')}
                          className="cursor-pointer flex items-center gap-2"
                        >
                          <Download className="h-4 w-4" />
                          <span>Download Selected (.csv)</span>
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuItem
                      onClick={() => handleBulkDownloadTranscripts(tabFilteredCalls, 'txt')}
                      className="cursor-pointer flex items-center gap-2"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download All Filtered (.txt)</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => handleBulkDownloadTranscripts(tabFilteredCalls, 'csv')}
                      className="cursor-pointer flex items-center gap-2"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download All Filtered (.csv)</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto w-full">
                <Table className="w-full">
                  <TableHeader>
                    <TableRow className="bg-[#f6faf6] border-b border-[#1A3D33]/10 hover:bg-[#f6faf6]">
                      <TableHead className="w-[40px] pl-4">
                        <Checkbox
                          checked={
                            paginatedCalls.length > 0 &&
                            paginatedCalls.every((c) => selectedCallIds.has(c.id))
                          }
                          onCheckedChange={(checked) => toggleSelectAllOnPage(Boolean(checked))}
                          aria-label="Select all calls on page"
                        />
                      </TableHead>
                      <TableHead className="text-left w-[64px] text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">Actions</TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('leadName')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Lead{getSortIndicator('leadName')}
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('dialerAssigned')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          User{getSortIndicator('dialerAssigned')}
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('accountManagerAssigned')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Account Manager{getSortIndicator('accountManagerAssigned')}
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('leadStatus')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Status{getSortIndicator('leadStatus')}
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('leadBucket')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Bucket{getSortIndicator('leadBucket')}
                        </Button>
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">Call ID</TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('date')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Date & Time{getSortIndicator('date')}
                        </Button>
                      </TableHead>
                      <TableHead>
                        <Button variant="ghost" onClick={() => requestSort('duration')} className="group -ml-3 h-8 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43] hover:text-[#1A3D33]">
                          Duration{getSortIndicator('duration')}
                        </Button>
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">Reviewed By</TableHead>
                      <TableHead className="pr-4 text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">Review Category</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={12} className="text-center py-12"><Loader /></TableCell>
                      </TableRow>
                    ) : paginatedCalls.length > 0 ? (
                      paginatedCalls.map(renderCallRow)
                    ) : (
                      <TableRow>
                        <TableCell colSpan={12} className="py-14 text-center">
                          <div className="flex flex-col items-center justify-center gap-2.5 max-w-sm mx-auto">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#095c7b]/10 text-[#095c7b]">
                              <Phone className="h-5 w-5" />
                            </span>
                            <p className="text-sm font-semibold text-[#1A3D33]">No calls found</p>
                            <p className="text-xs text-[#2A4E43]/75">
                              {hasActiveFilters
                                ? 'No call records match your current filter selection. Try adjusting your date range or clearing filters.'
                                : 'No call records were found for this tab.'}
                            </p>
                            {hasActiveFilters && (
                              <Button variant="outline" size="sm" onClick={clearFilters} className="mt-1 border-[#1A3D33]/15 text-[#1A3D33]">
                                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                Reset Filters
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              {totalPages > 1 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[#1A3D33]/10 px-5 py-3.5 bg-[#f8faf8]/60">
                  <span className="text-xs text-[#2A4E43] tabular-nums">
                    Showing <strong className="font-semibold text-[#1A3D33]">{(currentPage - 1) * CALLS_PER_PAGE + 1}</strong>–
                    <strong className="font-semibold text-[#1A3D33]">{Math.min(currentPage * CALLS_PER_PAGE, tabFilteredCalls.length)}</strong> of{' '}
                    <strong className="font-semibold text-[#1A3D33]">{tabFilteredCalls.length}</strong> calls
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(prev => prev - 1)}
                      disabled={currentPage === 1}
                      className="h-8 border-[#1A3D33]/15 bg-white text-[#1A3D33]"
                    >
                      Previous
                    </Button>
                    <span className="text-xs font-medium text-[#2A4E43] px-2 tabular-nums">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(prev => prev + 1)}
                      disabled={currentPage === totalPages}
                      className="h-8 border-[#1A3D33]/15 bg-white text-[#1A3D33]"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={isViewerOpen} onOpenChange={setIsViewerOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Call Transcript</DialogTitle>
          </DialogHeader>
          {selectedTranscript && (
            <TranscriptViewer
              transcript={selectedTranscript}
              leadId={allCalls.find(c => c.callId === selectedTranscript.callId)?.leadId || ''}
              leadName={allCalls.find(c => c.callId === selectedTranscript.callId)?.leadName || 'Unknown'}
              onAnalysisComplete={(analysis) => {
                // Optimistically update the UI
                const updatedTranscripts = allTranscripts.map(t =>
                  t.id === selectedTranscript.id ? { ...t, analysis } : t
                );
                setAllTranscripts(updatedTranscripts);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!reviewingCall} onOpenChange={(open) => { if (!open) setReviewingCall(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review Call</DialogTitle>
            <DialogDescription>Add feedback for the call with {reviewingCall?.leadName}.</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div>
              <Label htmlFor="review-category">Category</Label>
              <Select value={reviewCategory} onValueChange={(value) => setReviewCategory(value as ReviewCategory)}>
                <SelectTrigger id="review-category">
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  {reviewCategories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="review-notes">Review Notes</Label>
              <Textarea
                id="review-notes"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Enter your feedback here..."
                rows={5}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewingCall(null)}>Cancel</Button>
            <Button onClick={handleSubmitReview} disabled={isSubmittingReview || !reviewNotes || !reviewCategory}>
              {isSubmittingReview ? <Loader /> : 'Submit Review'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewingReview} onOpenChange={(open) => { if (!open) setViewingReview(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Call Review</DialogTitle>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div>
              <p className="text-sm font-semibold">Reviewer</p>
              <p className="text-sm text-muted-foreground">{viewingReview?.reviewer}</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Date</p>
              <p className="text-sm text-muted-foreground">{viewingReview ? new Date(viewingReview.date).toLocaleString() : ''}</p>
            </div>
            <div>
              <p className="text-sm font-semibold">Category</p>
              <ReviewCategoryBadge category={viewingReview?.category} />
            </div>
            <div>
              <p className="text-sm font-semibold">Notes</p>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">{viewingReview?.notes}</p>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setViewingReview(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReassignCallDialog
        open={!!reassigningCall}
        onOpenChange={(open) => !open && setReassigningCall(null)}
        target={
          reassigningCall
            ? {
              activityId: reassigningCall.id,
              callId: reassigningCall.callId,
              sourceCollection:
                reassigningCall.entityType === 'franchisee' || reassigningCall.isFranchiseeCall
                  ? 'franchisees'
                  : reassigningCall.isCompany || reassigningCall.entityType === 'company'
                    ? 'companies'
                    : 'leads',
              sourceId: reassigningCall.leadId,
              currentName: reassigningCall.leadName,
              duration: reassigningCall.duration,
              date: reassigningCall.date,
              notes: reassigningCall.notes,
            }
            : null
        }
        onCompleted={(result) => {
          if (!reassigningCall) return;
          const callIdToUpdate = reassigningCall.id;
          if (result.action === 'unlink') {
            setAllCalls((prev) => prev.filter((c) => c.id !== callIdToUpdate));
          } else if (result.action === 'reassign' && result.targetId && result.targetCollection) {
            setAllCalls((prev) =>
              prev.map((c) =>
                c.id === callIdToUpdate
                  ? {
                    ...c,
                    leadId: result.targetId!,
                    leadName: result.targetName || c.leadName,
                    isCompany: result.targetCollection === 'companies',
                    entityType: result.targetCollection === 'companies' ? 'company' : 'lead',
                    isFranchiseeCall: false,
                  }
                  : c
              )
            );
          }
          setReassigningCall(null);
        }}
      />
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </>
  )
}


