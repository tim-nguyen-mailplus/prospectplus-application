"use client"

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { firestore } from '@/lib/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { 
  Clock, 
  Search, 
  Calendar, 
  Download, 
  RefreshCw, 
  UserCheck, 
  Globe, 
  Monitor, 
  X,
  FileText,
  ChevronDown,
  ChevronRight,
  Shield,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Filter,
  Activity
} from 'lucide-react';

interface LoginRecord {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  userRole: string;
  dateStr: string;
  timestamp: any; // Firestore Timestamp (session start)
  lastActiveTimestamp?: any; // Firestore Timestamp (last activity in session)
  lastActivePage?: string;
  pagesVisited?: string[];
  pageViewCount?: number;
  isFirstLoginOfDay?: boolean;
  clientTimezone: string;
  userAgent: string;
}

export type SortOption = 
  | 'lastActive_desc' 
  | 'lastActive_asc' 
  | 'firstLogin_desc' 
  | 'firstLogin_asc' 
  | 'userName_asc' 
  | 'userName_desc' 
  | 'role_asc'
  | 'role_desc'
  | 'sessions_desc';

const getSydneyTodayStr = () => {
  const options = { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' } as const;
  const formatter = new Intl.DateTimeFormat('en-CA', options); // YYYY-MM-DD
  return formatter.format(new Date());
};

const getRoleBadgeStyle = (role: string) => {
  const r = (role || '').toLowerCase();
  if (r.includes('super admin')) {
    return 'bg-purple-100 text-purple-900 border-purple-200';
  }
  if (r.includes('franchisee')) {
    return 'bg-teal-100 text-teal-900 border-teal-200';
  }
  if (r.includes('admin')) {
    return 'bg-blue-100 text-blue-900 border-blue-200';
  }
  if (r.includes('field sales')) {
    return 'bg-amber-100 text-amber-900 border-amber-200';
  }
  if (r.includes('lead gen') || r.includes('dialer') || r.includes('bdr')) {
    return 'bg-emerald-100 text-emerald-900 border-emerald-200';
  }
  if (r.includes('account manager')) {
    return 'bg-indigo-100 text-indigo-900 border-indigo-200';
  }
  if (r.includes('customer success') || r.includes('customer service')) {
    return 'bg-sky-100 text-sky-900 border-sky-200';
  }
  return 'bg-slate-100 text-slate-800 border-slate-200';
};

export default function LoginActivityReport() {
  const { toast } = useToast();
  const exportAccess = useExportAccess('admin_users_login_report', 'Login Activity Report');
  
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    selectedDate: getSydneyTodayStr(),
    searchQuery: '',
    selectedRole: 'ALL',
    sortOption: 'lastActive_desc' as SortOption,
  });
  const [loginRecords, setLoginRecords] = useState<LoginRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [showAllRoutes, setShowAllRoutes] = useState(false);

  const fetchLogins = useCallback(async () => {
    setIsLoading(true);
    try {
      // Load user roles map from Firestore users collection for accurate role fallback
      const usersMap: Record<string, { role: string; email?: string; name?: string }> = {};
      try {
        const usersSnap = await getDocs(collection(firestore, 'users'));
        usersSnap.forEach((uDoc) => {
          const uData = uDoc.data();
          const role = uData.activeRole || uData.defaultRole || uData.role || (uData.assignedRoles && uData.assignedRoles[0]) || 'User';
          usersMap[uDoc.id] = {
            role,
            email: uData.email,
            name: `${uData.firstName || ''} ${uData.lastName || ''}`.trim(),
          };
        });
      } catch (uErr) {
        console.warn("Could not load users for role mapping:", uErr);
      }

      const loginsRef = collection(firestore, 'logins');
      const q = query(loginsRef, where('dateStr', '==', appliedFilters.selectedDate));
      const querySnapshot = await getDocs(q);
      
      const records: LoginRecord[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const userId = data.userId || '';
        const fallbackUser = usersMap[userId];
        const role = data.userRole || fallbackUser?.role || 'User';

        records.push({
          id: docSnap.id,
          userId: userId,
          userEmail: data.userEmail || fallbackUser?.email || '',
          userDisplayName: data.userDisplayName || fallbackUser?.name || 'Unknown User',
          userRole: role,
          dateStr: data.dateStr || '',
          timestamp: data.timestamp,
          lastActiveTimestamp: data.lastActiveTimestamp || data.timestamp,
          lastActivePage: data.lastActivePage || undefined,
          pagesVisited: Array.isArray(data.pagesVisited) ? data.pagesVisited : [],
          pageViewCount: typeof data.pageViewCount === 'number' ? data.pageViewCount : undefined,
          isFirstLoginOfDay: !!data.isFirstLoginOfDay,
          clientTimezone: data.clientTimezone || 'unknown',
          userAgent: data.userAgent || 'unknown',
        });
      });

      // Sort client-side by timestamp descending (newest session first)
      records.sort((a, b) => {
        const timeA = a.timestamp?.seconds || 0;
        const timeB = b.timestamp?.seconds || 0;
        return timeB - timeA;
      });

      setLoginRecords(records);
    } catch (error: any) {
      console.error("Error fetching login records:", error);
      toast({
        variant: 'destructive',
        title: 'Error loading logins',
        description: error.message || 'Could not fetch login activity logs.'
      });
    } finally {
      setIsLoading(false);
    }
  }, [appliedFilters.selectedDate, toast]);

  useEffect(() => {
    fetchLogins();
  }, [fetchLogins]);

  // Extract unique roles present in current records
  const availableRoles = useMemo(() => {
    const rolesSet = new Set<string>();
    loginRecords.forEach(rec => {
      if (rec.userRole) rolesSet.add(rec.userRole);
    });
    return Array.from(rolesSet).sort();
  }, [loginRecords]);

  // Filtering based on applied search query and selected role
  const filteredRecords = useMemo(() => {
    return loginRecords.filter(record => {
      // Role dropdown filter
      if (appliedFilters.selectedRole !== 'ALL' && record.userRole !== appliedFilters.selectedRole) {
        return false;
      }
      
      // Text search query filter (name, email, role, timezone, visited pages)
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchName = (record.userDisplayName || '').toLowerCase().includes(q);
        const matchEmail = (record.userEmail || '').toLowerCase().includes(q);
        const matchRole = (record.userRole || '').toLowerCase().includes(q);
        const matchTz = (record.clientTimezone || '').toLowerCase().includes(q);
        const matchLastPage = (record.lastActivePage || '').toLowerCase().includes(q);
        const matchPages = (record.pagesVisited || []).some((p) => p.toLowerCase().includes(q));
        if (!matchName && !matchEmail && !matchRole && !matchTz && !matchLastPage && !matchPages) {
          return false;
        }
      }
      return true;
    });
  }, [loginRecords, appliedFilters.searchQuery, appliedFilters.selectedRole]);

  // Total Unique Active Users count
  const totalUniqueUsersCount = useMemo(() => {
    const uniqueIds = new Set(loginRecords.map(rec => rec.userId || rec.userEmail || rec.userDisplayName));
    return uniqueIds.size;
  }, [loginRecords]);

  // Filtered Unique Users count
  const filteredUniqueUsersCount = useMemo(() => {
    const uniqueIds = new Set(filteredRecords.map(rec => rec.userId || rec.userEmail || rec.userDisplayName));
    return uniqueIds.size;
  }, [filteredRecords]);

  // Grouped by User and sorted by activity time / user preferences
  const groupedRecords = useMemo(() => {
    const groups: Record<string, LoginRecord[]> = {};
    filteredRecords.forEach(record => {
      const key = record.userId || record.userEmail || record.userDisplayName || 'Unknown User';
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(record);
    });

    const list = Object.entries(groups).map(([groupKey, records]) => {
      records.sort((a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0));

      const latestRecord = records[0];
      const earliestRecord = records[records.length - 1];
      const explicitFirstLogin = records.find(r => r.isFirstLoginOfDay);
      const firstLoginTimestamp = explicitFirstLogin ? explicitFirstLogin.timestamp : earliestRecord.timestamp;
      const lastActiveTimestamp = latestRecord.lastActiveTimestamp || latestRecord.timestamp;
      const uniquePages = Array.from(
        new Set(
          records.flatMap((r) => [
            ...(r.pagesVisited || []),
            ...(r.lastActivePage ? [r.lastActivePage] : []),
          ])
        )
      );

      return {
        groupKey,
        userName: latestRecord.userDisplayName || 'Unknown User',
        userEmail: latestRecord.userEmail || '',
        userRole: latestRecord.userRole || 'User',
        userId: latestRecord.userId,
        firstLogin: firstLoginTimestamp,
        lastActive: lastActiveTimestamp,
        lastActivePage: latestRecord.lastActivePage,
        uniquePages,
        records
      };
    });

    // Apply sorting based on sortOption
    return list.sort((a, b) => {
      const timeLastA = a.lastActive?.seconds || 0;
      const timeLastB = b.lastActive?.seconds || 0;
      const timeFirstA = a.firstLogin?.seconds || 0;
      const timeFirstB = b.firstLogin?.seconds || 0;

      switch (appliedFilters.sortOption) {
        case 'lastActive_desc':
          return timeLastB - timeLastA;
        case 'lastActive_asc':
          return timeLastA - timeLastB;
        case 'firstLogin_desc':
          return timeFirstB - timeFirstA;
        case 'firstLogin_asc':
          return timeFirstA - timeFirstB;
        case 'userName_asc':
          return a.userName.localeCompare(b.userName);
        case 'userName_desc':
          return b.userName.localeCompare(a.userName);
        case 'role_asc':
          return a.userRole.localeCompare(b.userRole);
        case 'role_desc':
          return b.userRole.localeCompare(a.userRole);
        case 'sessions_desc':
          return b.records.length - a.records.length;
        default:
          return timeLastB - timeLastA;
      }
    });
  }, [filteredRecords, appliedFilters.sortOption]);

  // Comprehensive page & role analytics across filtered records
  const pageAnalytics = useMemo(() => {
    const routeStats: Record<
      string,
      { users: Set<string>; sessions: number; lastSeenSec: number }
    > = {};
    const roleStats: Record<
      string,
      { users: Set<string>; sessions: number; pages: Set<string>; views: number }
    > = {};

    let totalPageViews = 0;
    let trackedSessions = 0;

    filteredRecords.forEach((rec) => {
      const userKey = rec.userId || rec.userEmail || rec.userDisplayName || 'unknown';
      const roleKey = rec.userRole || 'User';
      const uniqueSessionPages = Array.from(
        new Set([
          ...(rec.pagesVisited || []),
          ...(rec.lastActivePage ? [rec.lastActivePage] : []),
        ])
      );
      const sessionViews =
        typeof rec.pageViewCount === 'number'
          ? rec.pageViewCount
          : uniqueSessionPages.length;

      if (uniqueSessionPages.length > 0) {
        trackedSessions += 1;
      }
      totalPageViews += sessionViews;

      if (!roleStats[roleKey]) {
        roleStats[roleKey] = { users: new Set(), sessions: 0, pages: new Set(), views: 0 };
      }
      roleStats[roleKey].users.add(userKey);
      roleStats[roleKey].sessions += 1;
      roleStats[roleKey].views += sessionViews;
      uniqueSessionPages.forEach((p) => roleStats[roleKey].pages.add(p));

      const lastSeenSec =
        rec.lastActiveTimestamp?.seconds || rec.timestamp?.seconds || 0;

      uniqueSessionPages.forEach((page) => {
        if (!routeStats[page]) {
          routeStats[page] = { users: new Set(), sessions: 0, lastSeenSec: 0 };
        }
        routeStats[page].users.add(userKey);
        routeStats[page].sessions += 1;
        if (lastSeenSec > routeStats[page].lastSeenSec) {
          routeStats[page].lastSeenSec = lastSeenSec;
        }
      });
    });

    const routes = Object.entries(routeStats)
      .map(([page, stat]) => ({
        page,
        userCount: stat.users.size,
        sessionCount: stat.sessions,
        lastSeenSec: stat.lastSeenSec,
      }))
      .sort(
        (a, b) =>
          b.userCount - a.userCount ||
          b.sessionCount - a.sessionCount ||
          b.lastSeenSec - a.lastSeenSec ||
          a.page.localeCompare(b.page)
      );

    const roles = Object.entries(roleStats)
      .map(([role, stat]) => ({
        role,
        userCount: stat.users.size,
        sessionCount: stat.sessions,
        uniquePagesCount: stat.pages.size,
        views: stat.views,
      }))
      .sort((a, b) => b.userCount - a.userCount || b.sessionCount - a.sessionCount);

    const maxRouteUsers = routes.reduce((m, r) => Math.max(m, r.userCount), 1);

    return {
      routes,
      roles,
      maxRouteUsers,
      totalSessions: filteredRecords.length,
      trackedSessions,
      totalPageViews,
      uniqueRoutesCount: routes.length,
    };
  }, [filteredRecords]);

  const toggleGroup = (userName: string) => {
    setExpandedGroups(prev => ({
      ...prev,
      [userName]: !prev[userName]
    }));
  };

  const expandAll = () => {
    const newExpanded: Record<string, boolean> = {};
    groupedRecords.forEach(g => {
      newExpanded[g.userName] = true;
    });
    setExpandedGroups(newExpanded);
  };

  const collapseAll = () => {
    setExpandedGroups({});
  };

  const clearFilters = () => {
    resetFilters();
  };

  const formatSydneyTime = (timestamp: any) => {
    if (!timestamp) return 'N/A';
    const date = new Date(timestamp.seconds * 1000);
    const options = {
      timeZone: 'Australia/Sydney',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZoneName: 'short'
    } as const;
    return new Intl.DateTimeFormat('en-AU', options).format(date);
  };

  const exportToCsv = () => {
    if (filteredRecords.length === 0) {
      toast({ title: 'No Data', description: 'The logins list is empty.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Login Report CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Login Report CSV', `${filteredRecords.length} records`);
      return;
    }
    const headers = [
      'User Name', 
      'Role', 
      'Email', 
      'Login Date (Sydney)', 
      'Session Start Time (Sydney)', 
      'Last Activity Time (Sydney)', 
      'Last Active Page',
      'Pages Visited',
      'First Login of Day?', 
      'Client Timezone', 
      'User Agent'
    ];
    const rows = filteredRecords.map(rec => [
      rec.userDisplayName,
      rec.userRole,
      rec.userEmail,
      rec.dateStr,
      formatSydneyTime(rec.timestamp),
      formatSydneyTime(rec.lastActiveTimestamp || rec.timestamp),
      rec.lastActivePage || '',
      (rec.pagesVisited || []).join(' | '),
      rec.isFirstLoginOfDay ? 'Yes' : 'No',
      rec.clientTimezone,
      rec.userAgent
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `logins_${appliedFilters.selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isFilterActive = appliedFilters.searchQuery !== '' || appliedFilters.selectedRole !== 'ALL' || appliedFilters.sortOption !== 'lastActive_desc';

  if (isLoading) {
    return <FullScreenLoader message="Loading Daily Login Activity Report..." />;
  }

  return (
    <div className="flex flex-col gap-6 p-6 bg-[#d0dfcd] min-h-screen">
      <PageHeader
        title="Daily Login Activity Report"
        description="Track daily user interactions, access times, user roles, and client device properties."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={fetchLogins} className="bg-white border-[#095c7b]/20">
              <RefreshCw className="h-4 w-4 mr-2" /> Refresh
            </Button>
            <Button onClick={exportToCsv} className="bg-[#095c7b] text-white hover:bg-[#053647]">
              <Download className="h-4 w-4 mr-2" /> Export CSV
            </Button>
          </>
        }
      />

      {/* KPI Stats & Control Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Date Selection */}
        <Card className="bg-white border-[#095c7b]/10 shadow-sm flex flex-col justify-between">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs text-slate-500 font-medium uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-[#095c7b]" />
              Date (Sydney Time)
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4 px-4">
            <Input 
              type="date" 
              value={draftFilters.selectedDate}
              onChange={(e) => updateDraftFilter('selectedDate', e.target.value)}
              className="bg-slate-50 border-[#095c7b]/20 focus:border-[#095c7b] text-sm"
            />
          </CardContent>
        </Card>

        {/* Active Users KPI */}
        <Card className="bg-white border-[#095c7b]/10 shadow-sm flex flex-col justify-between">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs text-slate-500 font-medium uppercase tracking-wider flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-[#095c7b]" />
              Active Users Today
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4 px-4 flex items-center justify-between">
            <div className="text-2xl font-extrabold text-[#095c7b]">
              <AnimatedMetric value={filteredUniqueUsersCount} />
              {filteredUniqueUsersCount !== totalUniqueUsersCount && (
                <span className="text-xs font-normal text-slate-500 ml-1.5">
                  of {totalUniqueUsersCount} total
                </span>
              )}
            </div>
            {isFilterActive && (
              <Badge variant="secondary" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
                Filtered
              </Badge>
            )}
          </CardContent>
        </Card>

        {/* Filter Controls: Name/Email/Role Search & Dropdown */}
        <Card className="bg-white border-[#095c7b]/10 shadow-sm flex flex-col justify-between col-span-1 md:col-span-2 lg:col-span-1">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs text-slate-500 font-medium uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Filter className="h-4 w-4 text-[#095c7b]" />
                Filter by Role & Text
              </span>
              {isFilterActive && (
                <button 
                  onClick={clearFilters}
                  className="text-[11px] text-[#095c7b] hover:underline font-normal capitalize"
                >
                  Clear all
                </button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4 px-4 flex flex-col gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input 
                placeholder="Search name, email, role, or page..."
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="pl-8 bg-slate-50 border-[#095c7b]/20 focus:border-[#095c7b] text-xs h-9"
              />
              {draftFilters.searchQuery && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => updateDraftFilter('searchQuery', '')}
                  className="absolute right-1 top-1 h-7 w-7 p-0 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <Select value={draftFilters.selectedRole} onValueChange={(val) => updateDraftFilter('selectedRole', val)}>
              <SelectTrigger className="bg-slate-50 border-[#095c7b]/20 text-xs h-8">
                <SelectValue placeholder="All Roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Roles ({loginRecords.length})</SelectItem>
                {availableRoles.map(role => (
                  <SelectItem key={role} value={role}>
                    {role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {/* Sort Controls: Daily Activity Times & Name */}
        <Card className="bg-white border-[#095c7b]/10 shadow-sm flex flex-col justify-between col-span-1 md:col-span-2 lg:col-span-1">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs text-slate-500 font-medium uppercase tracking-wider flex items-center gap-1.5">
              <ArrowUpDown className="h-4 w-4 text-[#095c7b]" />
              Sort Activity Times
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4 px-4 flex flex-col gap-2">
            <Select value={draftFilters.sortOption} onValueChange={(val) => updateDraftFilter('sortOption', val as SortOption)}>
              <SelectTrigger className="bg-slate-50 border-[#095c7b]/20 text-xs h-9">
                <SelectValue placeholder="Sort order..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lastActive_desc">Last Active (Newest First)</SelectItem>
                <SelectItem value="lastActive_asc">Last Active (Oldest First)</SelectItem>
                <SelectItem value="firstLogin_desc">First Login (Latest First)</SelectItem>
                <SelectItem value="firstLogin_asc">First Login (Earliest First)</SelectItem>
                <SelectItem value="userName_asc">User Name (A - Z)</SelectItem>
                <SelectItem value="userName_desc">User Name (Z - A)</SelectItem>
                <SelectItem value="role_asc">Role (A - Z)</SelectItem>
                <SelectItem value="sessions_desc">Total Sessions (Most Active)</SelectItem>
              </SelectContent>
            </Select>
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={isLoading}
              className="w-full justify-end"
            />
          </CardContent>
        </Card>
      </div>

      {/* Page & Role Usage Analytics */}
      <Card className="border-[#095c7b]/10 bg-white shadow-sm overflow-hidden">
        <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <CardTitle className="text-base font-bold text-[#095c7b] flex items-center gap-2">
              <Activity className="h-4 w-4 shrink-0" />
              Page &amp; Role Usage Analytics ({appliedFilters.selectedDate})
            </CardTitle>
            <CardDescription className="text-xs text-slate-600 mt-0.5">
              Select a route or role to filter the session log below.
              {pageAnalytics.trackedSessions < pageAnalytics.totalSessions && (
                <span className="ml-1 text-slate-500">
                  ({pageAnalytics.trackedSessions} of {pageAnalytics.totalSessions} sessions have route telemetry; earlier sessions before page tracking was enabled only record login timestamps.)
                </span>
              )}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div className="px-3 py-1.5 rounded-md bg-white border border-slate-200">
              <span className="text-slate-500 mr-1.5">Sessions</span>
              <span className="font-bold text-slate-900">{pageAnalytics.totalSessions}</span>
            </div>
            <div className="px-3 py-1.5 rounded-md bg-white border border-slate-200">
              <span className="text-slate-500 mr-1.5">Page Views</span>
              <span className="font-bold text-slate-900">{pageAnalytics.totalPageViews}</span>
            </div>
            <div className="px-3 py-1.5 rounded-md bg-white border border-slate-200">
              <span className="text-slate-500 mr-1.5">Unique Routes</span>
              <span className="font-bold text-[#095c7b]">{pageAnalytics.uniqueRoutesCount}</span>
            </div>
          </div>
        </CardHeader>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
          {/* Route Breakdown */}
          <div className="lg:col-span-8 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Visited Routes
              </h3>
              {pageAnalytics.routes.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllRoutes((prev) => !prev)}
                  className="text-xs font-medium text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded px-1"
                >
                  {showAllRoutes ? 'Show top 8' : `Show all ${pageAnalytics.routes.length} routes`}
                </button>
              )}
            </div>

            {pageAnalytics.routes.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <div className="col-span-6">Route</div>
                  <div className="col-span-2 text-right">Users</div>
                  <div className="col-span-2 text-right">Sessions</div>
                  <div className="col-span-2 text-right">Last Hit</div>
                </div>
                {(showAllRoutes ? pageAnalytics.routes : pageAnalytics.routes.slice(0, 8)).map(
                  ({ page, userCount, sessionCount, lastSeenSec }) => {
                    const isSelected = appliedFilters.searchQuery.trim() === page;
                    const barPct = Math.max(
                      6,
                      Math.round((userCount / pageAnalytics.maxRouteUsers) * 100)
                    );
                    const lastHitTime = lastSeenSec
                      ? new Intl.DateTimeFormat('en-AU', {
                          timeZone: 'Australia/Sydney',
                          hour: 'numeric',
                          minute: '2-digit',
                          hour12: true,
                        }).format(new Date(lastSeenSec * 1000))
                      : '—';

                    return (
                      <button
                        key={page}
                        type="button"
                        onClick={() =>
                          applyFilters((prev) => ({
                            ...prev,
                            searchQuery: prev.searchQuery.trim() === page ? '' : page,
                          }))
                        }
                        className={`relative w-full grid grid-cols-12 gap-2 items-center px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b] ${
                          isSelected
                            ? 'bg-[#095c7b]/10 text-[#095c7b] font-semibold'
                            : 'bg-white hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-[#095c7b]/[0.05] pointer-events-none transition-all duration-200"
                          style={{ width: `${barPct}%` }}
                          aria-hidden="true"
                        />
                        <div className="col-span-6 relative font-mono truncate" title={page}>
                          {page}
                        </div>
                        <div className="col-span-2 relative text-right tabular-nums font-semibold text-[#095c7b]">
                          {userCount}
                        </div>
                        <div className="col-span-2 relative text-right tabular-nums text-slate-600">
                          {sessionCount}
                        </div>
                        <div className="col-span-2 relative text-right tabular-nums text-slate-500">
                          {lastHitTime}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            ) : (
              <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                <p className="text-xs font-medium text-slate-700">
                  No route activity recorded for {appliedFilters.selectedDate} yet.
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Routes appear here automatically as users navigate the application.
                </p>
              </div>
            )}
          </div>

          {/* Role Breakdown */}
          <div className="lg:col-span-4 p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-3">
              Activity by Role
            </h3>
            {pageAnalytics.roles.length > 0 ? (
              <div className="space-y-2">
                {pageAnalytics.roles.map(({ role, userCount, sessionCount, uniquePagesCount }) => {
                  const isRoleSelected = appliedFilters.selectedRole === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() =>
                        applyFilters((prev) => ({
                          ...prev,
                          selectedRole: prev.selectedRole === role ? 'ALL' : role,
                        }))
                      }
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        isRoleSelected
                          ? 'border-[#095c7b] bg-[#095c7b]/5'
                          : 'border-slate-200/80 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <Badge
                        variant="outline"
                        className={`font-semibold px-2 py-0.5 text-[11px] ${getRoleBadgeStyle(role)}`}
                      >
                        {role}
                      </Badge>
                      <div className="flex items-center gap-3 text-xs tabular-nums text-slate-600">
                        <span>
                          <strong className="text-slate-900">{userCount}</strong>{' '}
                          {userCount === 1 ? 'user' : 'users'}
                        </span>
                        <span>
                          <strong className="text-slate-900">{sessionCount}</strong>{' '}
                          {sessionCount === 1 ? 'sess' : 'sess'}
                        </span>
                        <span>
                          <strong className="text-[#095c7b]">{uniquePagesCount}</strong>{' '}
                          {uniquePagesCount === 1 ? 'pg' : 'pgs'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No active roles for the current filters.</p>
            )}
          </div>
        </div>
      </Card>

      {/* Login Log Table */}
      <Card className="border-[#095c7b]/10 bg-white shadow-sm overflow-hidden flex-1">
        <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <CardTitle className="text-lg font-bold text-[#095c7b] flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Login Session Log
            </CardTitle>
            <CardDescription>
              Showing active logins grouped by user for Sydney Calendar Day: <span className="font-semibold text-slate-800">{appliedFilters.selectedDate}</span>.
            </CardDescription>
          </div>
          {groupedRecords.length > 0 && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={expandAll} className="h-8 text-xs border-[#095c7b]/20 text-[#095c7b] hover:bg-[#095c7b]/5">
                Expand All
              </Button>
              <Button variant="outline" size="sm" onClick={collapseAll} className="h-8 text-xs border-[#095c7b]/20 text-[#095c7b] hover:bg-[#095c7b]/5">
                Collapse All
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-12 flex justify-center items-center"><Loader /></div>
          ) : groupedRecords.length > 0 ? (
            <Table>
              <TableHeader className="bg-slate-50/70">
                <TableRow>
                  <TableHead 
                    className="font-semibold cursor-pointer select-none hover:text-[#095c7b]"
                    onClick={() => applyFilters((prev) => ({ ...prev, sortOption: prev.sortOption === 'userName_asc' ? 'userName_desc' : 'userName_asc' }))}
                  >
                    <div className="flex items-center gap-1">
                      <span>User Name</span>
                      {appliedFilters.sortOption === 'userName_asc' && <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption === 'userName_desc' && <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption !== 'userName_asc' && appliedFilters.sortOption !== 'userName_desc' && <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-60" />}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="font-semibold cursor-pointer select-none hover:text-[#095c7b]"
                    onClick={() => applyFilters((prev) => ({ ...prev, sortOption: prev.sortOption === 'role_asc' ? 'role_desc' : 'role_asc' }))}
                  >
                    <div className="flex items-center gap-1">
                      <span>Role</span>
                      {appliedFilters.sortOption === 'role_asc' && <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption === 'role_desc' && <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption !== 'role_asc' && appliedFilters.sortOption !== 'role_desc' && <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-60" />}
                    </div>
                  </TableHead>
                  <TableHead className="font-semibold">Email</TableHead>
                  <TableHead 
                    className="font-semibold cursor-pointer select-none hover:text-[#095c7b]"
                    onClick={() => applyFilters((prev) => ({ ...prev, sortOption: prev.sortOption === 'lastActive_desc' ? 'firstLogin_desc' : prev.sortOption === 'firstLogin_desc' ? 'lastActive_asc' : 'lastActive_desc' }))}
                  >
                    <div className="flex items-center gap-1">
                      <span>Daily Activity Times (Sydney)</span>
                      {appliedFilters.sortOption === 'lastActive_desc' && <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption === 'lastActive_asc' && <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" />}
                      {appliedFilters.sortOption === 'firstLogin_desc' && <ArrowDown className="h-3.5 w-3.5 text-emerald-600" />}
                      {appliedFilters.sortOption === 'firstLogin_asc' && <ArrowUp className="h-3.5 w-3.5 text-emerald-600" />}
                      {!['lastActive_desc', 'lastActive_asc', 'firstLogin_desc', 'firstLogin_asc'].includes(appliedFilters.sortOption) && <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-60" />}
                    </div>
                  </TableHead>
                  <TableHead className="font-semibold">Client Timezone</TableHead>
                  <TableHead className="font-semibold">User Agent / Device info</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedRecords.map((group) => {
                  const isExpanded = !!expandedGroups[group.userName];
                  return (
                    <React.Fragment key={group.groupKey}>
                      <TableRow 
                        className="bg-slate-50/80 hover:bg-slate-100/80 cursor-pointer transition-colors border-b font-medium"
                        onClick={() => toggleGroup(group.userName)}
                      >
                        <TableCell className="font-bold text-[#095c7b] py-3">
                          <div className="flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-[#095c7b] shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-[#095c7b] shrink-0" />
                            )}
                            <span>{group.userName}</span>
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <Badge variant="outline" className={`font-semibold px-2 py-0.5 text-[11px] ${getRoleBadgeStyle(group.userRole)}`}>
                            <Shield className="h-3 w-3 mr-1 inline-block shrink-0" />
                            {group.userRole}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-slate-700 text-xs py-3">{group.userEmail || '-'}</TableCell>
                        <TableCell className="text-slate-600 text-xs py-3" colSpan={3}>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded text-[11px]">
                              First login: {formatSydneyTime(group.firstLogin)}
                            </span>
                            <span className="font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[11px]">
                              Last active: {formatSydneyTime(group.lastActive)}
                            </span>
                            {group.lastActivePage && (
                              <span className="font-mono text-[#095c7b] bg-[#095c7b]/5 border border-[#095c7b]/20 px-2 py-0.5 rounded text-[11px]">
                                Last page: {group.lastActivePage}
                              </span>
                            )}
                            {group.uniquePages.length > 0 && (
                              <Badge variant="outline" className="text-[10px] font-semibold border-slate-200 text-slate-700">
                                {group.uniquePages.length} page{group.uniquePages.length > 1 ? 's' : ''} visited
                              </Badge>
                            )}
                            <Badge className="bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/20 border-none px-2 py-0.5 text-[10px] font-bold">
                              {group.records.length} session{group.records.length > 1 ? 's' : ''}
                            </Badge>
                          </div>
                        </TableCell>
                      </TableRow>
                      
                      {isExpanded && group.records.map((record) => {
                        const startTimeStr = formatSydneyTime(record.timestamp);
                        const lastActiveStr = record.lastActiveTimestamp && record.lastActiveTimestamp.seconds !== record.timestamp?.seconds
                          ? formatSydneyTime(record.lastActiveTimestamp)
                          : null;

                        return (
                          <TableRow key={record.id} className="bg-slate-50/20 hover:bg-slate-100/30 transition-colors border-b">
                            <TableCell className="pl-8 text-slate-500 text-xs font-medium" colSpan={2}>
                              <div className="flex items-center gap-1.5">
                                <span>Session Detail</span>
                                {record.isFirstLoginOfDay && (
                                  <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] px-1.5 py-0 font-bold">
                                    First Daily Login
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-slate-400 text-xs">
                              {record.userEmail}
                            </TableCell>
                            <TableCell className="text-slate-700 text-xs font-mono">
                              <div>
                                <span className="font-semibold text-slate-800">{startTimeStr}</span>
                                {lastActiveStr && (
                                  <span className="text-[11px] text-slate-500 block font-sans mt-0.5">
                                    Last activity: {lastActiveStr}
                                  </span>
                                )}
                                {record.lastActivePage && (
                                  <span className="text-[11px] text-[#095c7b] block font-mono mt-0.5">
                                    Last page: {record.lastActivePage}
                                  </span>
                                )}
                                {record.pagesVisited && record.pagesVisited.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1.5 font-sans">
                                    {record.pagesVisited.map((page) => (
                                      <span
                                        key={page}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700"
                                      >
                                        {page}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-slate-600 text-xs">
                              <div className="flex items-center gap-1.5">
                                <Globe className="h-3.5 w-3.5 text-slate-400" />
                                {record.clientTimezone}
                              </div>
                            </TableCell>
                            <TableCell className="text-slate-500 text-xs max-w-md truncate" title={record.userAgent}>
                              <div className="flex items-center gap-1.5">
                                <Monitor className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                {record.userAgent}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="p-16 text-center text-slate-500 italic">No login records match the selected date or filters.</div>
          )}
        </CardContent>
      </Card>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
