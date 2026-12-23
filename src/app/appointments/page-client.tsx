"use client"

import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Appointment, Lead, LeadStatus, AppointmentStatus, DiscoveryData, VisitNote } from '@/lib/types'
import { useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/use-auth'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Button } from '@/components/ui/button'
import { Calendar, Clock, Filter, SlidersHorizontal, User, X, Briefcase, Download, ArrowUpDown, Route, ClipboardCheck, MoreHorizontal, BarChart3, CalendarCheck } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { SUPER_ADMIN_UIDS } from '@/lib/constants'
import { getAllAppointments, getLeadsFromFirebase, getVisitNotes, logActivity } from '@/services/firebase'
import { firestore } from '@/lib/firebase'
import { doc, setDoc, updateDoc } from 'firebase/firestore'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Calendar as CalendarIcon } from 'lucide-react'
import { Calendar as CalendarPicker } from '@/components/ui/calendar'
import { format, subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subMonths, startOfDay, endOfDay, parseISO } from 'date-fns'
import type { DateRange } from 'react-day-picker'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import { LeadStatusBadge } from '@/components/lead-status-badge'
import { AppointmentStatusBadge } from '@/components/appointment-status-badge'
import { ScoreIndicator } from '@/components/score-indicator'
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select'
import { formatInTimezone, getQuickDateRange } from '@/lib/utils'


type AppointmentWithLead = Appointment & { 
  leadId: string; 
  leadName: string; 
  dialerAssigned?: string; 
  leadStatus: LeadStatus; 
  discoveryData?: DiscoveryData;
  visitNoteID?: string;
  visitNoteCapturedBy?: string;
  visitNoteCreatedAt?: string;
  accountManagerAssigned?: string;
};

type SortableAppointmentKeys = 'leadName' | 'leadStatus' | 'appointmentStatus' | 'appointmentDate' | 'dialerAssigned' | 'assignedTo' | 'duedate' | 'starttime' | 'discoveryScore' | 'visitNoteCreatedAt';


export default function AllAppointmentsPage() {
  const exportAccess = useExportAccess('sales_leads_reporting', 'Appointments');
  const [allAppointments, setAllAppointments] = useState<AppointmentWithLead[]>([]);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortConfig, setSortConfig] = useState<{ key: SortableAppointmentKeys; direction: 'ascending' | 'descending' } | null>({ key: 'duedate', direction: 'descending' });
  const [filters, setFilters] = useState({
    user: [] as string[],
    leadAssignedTo: [] as string[],
    date: undefined as DateRange | undefined,
    createdDate: undefined as DateRange | undefined,
    leadName: '',
    status: [] as string[],
    appointmentStatus: [] as string[],
    hasVisitNote: 'all' as 'all' | 'yes' | 'no',
    visitNoteCapturedBy: [] as string[],
    visitNoteDate: undefined as DateRange | undefined,
  });

  const router = useRouter();
  const { user, userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const allowedReportingRoles = [
    'admin',
    'superadmin',
    'superadmins',
    'super user',
    'sales manager',
    'sales_manager',
    'outbound admin',
    'outbound admins',
    'outbound_admin'
  ];
  const userRoleLower = (userProfile?.activeRole || userProfile?.role || '').toLowerCase().trim();
  const assignedRolesLower = (userProfile?.assignedRoles || []).map((r: any) => String(r).toLowerCase().trim());
  const canViewAppointmentReporting = Boolean(
    isSuperAdmin ||
    (userProfile as any)?.isSuperAdmin ||
    (userProfile as any)?.superAdmin ||
    (user?.uid && SUPER_ADMIN_UIDS.includes(user.uid)) ||
    (userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) ||
    allowedReportingRoles.includes(userRoleLower) ||
    assignedRolesLower.some(r => allowedReportingRoles.includes(r))
  );

  const hasAccess = userProfile?.activeRole && ['admin', 'Marketing Manager', 'Field Sales', 'Field Sales Admin', 'user', 'Dashback', 'Sales Manager', 'Account Manager', 'Account Managers', 'account managers', 'Outbound Admin'].includes(userProfile.activeRole);


  const fetchAppointments = async () => {
    try {
      setLoading(true);
      const [fetchedAppointments, fetchedLeads, fetchedVisitNotes] = await Promise.all([
        getAllAppointments(),
        getLeadsFromFirebase({ summary: true }),
        getVisitNotes()
      ]);

      const visitNotesMap = new Map(fetchedVisitNotes.map(n => [n.id, n]));
      const leadsMap = new Map(fetchedLeads.map(l => [l.id, l]));

      const enrichedAppointments = fetchedAppointments.map(appt => {
        const lead = leadsMap.get(appt.leadId);
        const visitNote = lead?.visitNoteID ? visitNotesMap.get(lead.visitNoteID) : null;

        return {
          ...appt,
          visitNoteID: lead?.visitNoteID,
          visitNoteCapturedBy: visitNote?.capturedBy,
          visitNoteCreatedAt: visitNote?.createdAt,
          accountManagerAssigned: lead?.accountManagerAssigned,
        } as AppointmentWithLead;
      });

      setAllAppointments(enrichedAppointments);
      setAllLeads(fetchedLeads);
    } catch (error) {
      console.error("Failed to fetch appointments:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch appointments.' });
    } finally {
      setLoading(false);
    }
  }

  const handleStatusChange = async (appointment: AppointmentWithLead, newStatus: AppointmentStatus) => {
    const notes = window.prompt(`Add optional notes for marking as ${newStatus}:`);
    if (notes === null) return;
    try {
      const updates = { appointmentStatus: newStatus, ...(notes ? { notes } : {}) };
      const docRef = doc(firestore, 'leads', appointment.leadId, 'appointments', appointment.id);
      await setDoc(docRef, updates, { merge: true });

      const targetLead = allLeads.find(l => l.id === appointment.leadId);
      if (targetLead?.appointments) {
        const newAppointments = targetLead.appointments.map((a: any) => a.id === appointment.id ? { ...a, ...updates } : a);
        await updateDoc(doc(firestore, 'leads', appointment.leadId), { appointments: newAppointments });
      }

      logActivity(appointment.leadId, {
        type: 'Update',
        notes: `Updated appointment status to ${newStatus}${notes ? `: ${notes}` : ''}`,
        author: userProfile?.displayName || user?.displayName || 'Unknown'
      });

      setAllAppointments(prev => prev.map(a => a.id === appointment.id ? { ...a, ...updates } : a));
      toast({ title: `Appointment marked as ${newStatus}` });
    } catch (e: any) {
      toast({ variant: 'destructive', title: "Failed to update appointment status: " + e.message });
    }
  };

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
      return;
    }
    if (authLoading) return;
    
    fetchAppointments();

  }, [user, authLoading, router]);

  const handleFilterChange = (filterName: keyof typeof filters, value: any) => {
    setFilters(prev => ({ ...prev, [filterName]: value }));
  };
  
  const clearFilters = () => {
    setFilters({ 
      user: [], 
      leadAssignedTo: [], 
      date: undefined, 
      createdDate: undefined, 
      leadName: '', 
      status: [], 
      appointmentStatus: [],
      hasVisitNote: 'all',
      visitNoteCapturedBy: [],
      visitNoteDate: undefined,
    });
  };
  
  const parseDateString = (dateStr: string | undefined): Date | null => {
    if (!dateStr) return null;
    
    const dateTimeParts = dateStr.split(' ');
    const datePart = dateTimeParts[0];
    const dateParts = datePart.split('/');
    
    if (dateParts.length === 3) {
      const [day, month, year] = dateParts.map(Number);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        const fullYear = year < 100 ? 2000 + year : year;
        return new Date(fullYear, month - 1, day);
      }
    }
    
    const date = new Date(dateStr);
    return isNaN(date.getTime()) ? null : date;
  };


  const filteredAppointments = useMemo(() => {
    let appointmentsToFilter = allAppointments.filter(appointment => {
        return appointment.leadName !== 'Unknown Lead';
    });

    const isAm = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';
    if (isAm) {
        appointmentsToFilter = appointmentsToFilter.filter(appt => 
            appt.assignedTo === userProfile?.displayName || 
            appt.accountManagerAssigned === userProfile?.displayName
        );
    }
    if (userProfile?.activeRole === 'Field Sales' || userProfile?.activeRole === 'Field Sales Admin') {
        const fieldSalesLeadIds = new Set(allLeads.filter(l => l.fieldSales).map(l => l.id));
        appointmentsToFilter = appointmentsToFilter.filter(appt => fieldSalesLeadIds.has(appt.leadId));
    }
    if (userProfile?.activeRole === 'user' || userProfile?.activeRole === 'Field Sales') {
        appointmentsToFilter = appointmentsToFilter.filter(c => c.dialerAssigned === userProfile.displayName);
    }
    
    const uniqueAppointmentsMap = new Map<string, AppointmentWithLead>();
    appointmentsToFilter.forEach(appointment => {
        const key = `${appointment.leadName}-${appointment.duedate}-${appointment.starttime}`;
        if (!uniqueAppointmentsMap.has(key)) {
            uniqueAppointmentsMap.set(key, appointment);
        }
    });

    const uniqueAppointments = Array.from(uniqueAppointmentsMap.values());


    return uniqueAppointments.filter(appointment => {
        const appointmentUserMatch = filters.user.length === 0 || filters.user.includes(appointment.assignedTo);
        const leadUserMatch = filters.leadAssignedTo.length === 0 || (appointment.dialerAssigned && filters.leadAssignedTo.includes(appointment.dialerAssigned));
        
        let dateMatch = true;
        if (filters.date?.from) {
            const appointmentDate = new Date(appointment.duedate);
            const fromDate = startOfDay(filters.date.from);
            const toDate = filters.date.to ? endOfDay(filters.date.to) : endOfDay(filters.date.from);
            dateMatch = appointmentDate >= fromDate && appointmentDate <= toDate;
        }

        let createdDateMatch = true;
        if (filters.createdDate?.from) {
            const createdDate = parseDateString(appointment.appointmentDate);
            if(createdDate) {
              const fromDate = startOfDay(filters.createdDate.from);
              const toDate = filters.createdDate.to ? endOfDay(filters.createdDate.to) : endOfDay(filters.createdDate.from);
              createdDateMatch = createdDate >= fromDate && createdDate <= toDate;
            } else {
              createdDateMatch = false;
            }
        }
        
        const leadNameMatch = filters.leadName ? appointment.leadName.toLowerCase().includes(filters.leadName.toLowerCase()) : true;
        
        const finalAppointmentUserMatch = (userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Field Sales Admin' || userProfile?.activeRole === 'Outbound Admin') ? appointmentUserMatch : true;
        const finalLeadUserMatch = (userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Field Sales Admin' || userProfile?.activeRole === 'Outbound Admin') ? leadUserMatch : true;

        const statusMatch = filters.status.length === 0 || filters.status.includes(appointment.leadStatus);
        
        const appointmentStatusMatch = filters.appointmentStatus.length === 0 || filters.appointmentStatus.includes(appointment.appointmentStatus || 'Pending');

        // Visit Note Filters
        const hasNoteMatch = filters.hasVisitNote === 'all' || 
                            (filters.hasVisitNote === 'yes' && !!appointment.visitNoteID) ||
                            (filters.hasVisitNote === 'no' && !appointment.visitNoteID);
        
        const noteAuthorMatch = filters.visitNoteCapturedBy.length === 0 || (appointment.visitNoteCapturedBy && filters.visitNoteCapturedBy.includes(appointment.visitNoteCapturedBy));

        let noteDateMatch = true;
        if (filters.visitNoteDate?.from && appointment.visitNoteCreatedAt) {
            const noteDate = new Date(appointment.visitNoteCreatedAt);
            const fromDate = startOfDay(filters.visitNoteDate.from);
            const toDate = filters.visitNoteDate.to ? endOfDay(filters.visitNoteDate.to) : endOfDay(filters.visitNoteDate.from);
            noteDateMatch = noteDate >= fromDate && noteDate <= toDate;
        } else if (filters.visitNoteDate?.from) {
            noteDateMatch = false;
        }

        return finalAppointmentUserMatch && finalLeadUserMatch && dateMatch && createdDateMatch && leadNameMatch && statusMatch && appointmentStatusMatch && hasNoteMatch && noteAuthorMatch && noteDateMatch;
    });
  }, [allAppointments, filters, userProfile, allLeads]);
  
  const sortedAppointments = useMemo(() => {
    let sortableItems = [...filteredAppointments];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue: any, bValue: any;
        
        if (sortConfig.key === 'appointmentDate') {
            aValue = parseDateString(a.appointmentDate)?.getTime() || 0;
            bValue = parseDateString(b.appointmentDate)?.getTime() || 0;
        } else if (sortConfig.key === 'duedate' || sortConfig.key === 'starttime' || sortConfig.key === 'visitNoteCreatedAt') {
            const dateA = a[sortConfig.key] ? new Date(a[sortConfig.key] as string) : null;
            const dateB = b[sortConfig.key] ? new Date(b[sortConfig.key] as string) : null;
            aValue = dateA && !isNaN(dateA.getTime()) ? dateA.getTime() : 0;
            bValue = dateB && !isNaN(dateB.getTime()) ? dateB.getTime() : 0;
        } else if (sortConfig.key === 'appointmentStatus') {
            aValue = a.appointmentStatus || 'Pending';
            bValue = b.appointmentStatus || 'Pending';
        } else if (sortConfig.key === 'discoveryScore') {
          aValue = a.discoveryData?.score ?? -1;
          bValue = b.discoveryData?.score ?? -1;
        } else {
            aValue = a[sortConfig.key as keyof AppointmentWithLead] || '';
            bValue = b[sortConfig.key as keyof AppointmentWithLead] || '';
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
  }, [filteredAppointments, sortConfig]);

  const requestSort = (key: SortableAppointmentKeys) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };
  
  const getSortIndicator = (key: SortableAppointmentKeys) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-2 h-4 w-4 opacity-0 group-hover:opacity-50" />;
    }
    return sortConfig.direction === 'ascending' ? '▲' : '▼';
  };
  
  const allUsers = useMemo(() => {
      const users = new Set(allAppointments.map(c => c.assignedTo).filter((x): x is string => !!x));
      return Array.from(users).map(u => ({ value: u, label: u }));
  }, [allAppointments]);
  
  const allLeadUsers = useMemo(() => {
      const users = new Set(allAppointments.map(c => c.dialerAssigned).filter((x): x is string => !!x));
      return Array.from(users).map(u => ({ value: u, label: u }));
  }, [allAppointments]);

  const allNoteAuthors = useMemo(() => {
      const authors = new Set(allAppointments.map(c => c.visitNoteCapturedBy).filter((x): x is string => !!x));
      return Array.from(authors).map(a => ({ value: a, label: a }));
  }, [allAppointments]);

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
    const grant = exportAccess.getApprovedGrant('Appointments CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Appointments CSV', `${sortedAppointments.length} appointments`);
      return;
    }
    const headers = ['Lead Name', 'Lead Status', 'Appointment Status', 'Date Created', 'Assigned To (Lead)', 'Assigned To (Appointment)', 'Date', 'Time', 'Sourced from Field', 'Captured By', 'Captured Date'];
    const rows = sortedAppointments.map(appt => {
        const createdDate = parseDateString(appt.appointmentDate);
        return [
            escapeCsvCell(appt.leadName),
            escapeCsvCell(appt.leadStatus),
            escapeCsvCell(appt.appointmentStatus || 'Pending'),
            escapeCsvCell(createdDate ? createdDate.toLocaleDateString() : 'N/A'),
            escapeCsvCell(appt.dialerAssigned || 'Unassigned'),
            escapeCsvCell(appt.assignedTo || 'Unassigned'),
            escapeCsvCell(formatInTimezone(appt.duedate, appt.timezone || 'Australia/Sydney', 'yyyy-MM-dd')),
            escapeCsvCell(formatInTimezone(appt.starttime, appt.timezone || 'Australia/Sydney', 'HH:mm')),
            escapeCsvCell(!!appt.visitNoteID ? 'Yes' : 'No'),
            escapeCsvCell(appt.visitNoteCapturedBy || 'N/A'),
            escapeCsvCell(appt.visitNoteCreatedAt ? new Date(appt.visitNoteCreatedAt).toLocaleDateString() : 'N/A'),
        ]
    });

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute('download', `appointments_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  if (loading || authLoading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view this page. Please contact Ankith Ravindran if you need access.</p>
      </div>
    );
  }

  const hasActiveFilters = Object.values(filters).some(val => (Array.isArray(val) && val.length > 0) || (typeof val === 'string' && val !== 'all' && val !== '') || (typeof val === 'object' && val !== undefined));
  
  const leadStatusOptions: Option[] = (['New', 'Contacted', 'In Progress', 'Connected', 'High Touch', 'LPO Review', 'Qualified', 'Pre Qualified', 'Unqualified', 'Won', 'Lost', 'Demo'] as LeadStatus[]).map(s => ({ value: s, label: s }));
  const appointmentStatusOptions: Option[] = (['Pending', 'Completed', 'Cancelled', 'No Show', 'Rescheduled'] as (AppointmentStatus | 'Pending')[]).map(s => ({ value: s, label: s }));


  return (
    <>
    <div className="flex flex-col gap-6">
      <PageHeader
        title="All Appointments"
        description="Review all scheduled appointments."
        actions={
          canViewAppointmentReporting ? (
            <Button asChild className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs gap-2 shadow-sm">
              <Link href="/appointment-reporting">
                <BarChart3 className="h-4 w-4" />
                <span>Open Appointment Reporting</span>
              </Link>
            </Button>
          ) : undefined
        }
      />
       <Collapsible>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Filter className="h-5 w-5" />
                <span>Filters</span>
              </CardTitle>
               <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm">
                      <SlidersHorizontal className="h-4 w-4" />
                      <span className="ml-2">Toggle Filters</span>
                  </Button>
              </CollapsibleTrigger>
            </CardHeader>
            <CollapsibleContent>
                <CardContent className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 items-end">
                    <div className="space-y-2">
                        <Label htmlFor="leadName">Lead Name</Label>
                        <Input id="leadName" value={filters.leadName} onChange={(e) => handleFilterChange('leadName', e.target.value)} />
                    </div>
                    {(userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Field Sales Admin' || userProfile?.activeRole === 'Outbound Admin') && (
                       <>
                        <div className="space-y-2">
                            <Label htmlFor="leadAssignedTo">Assigned To (Lead)</Label>
                            <MultiSelectCombobox
                                options={allLeadUsers}
                                selected={filters.leadAssignedTo}
                                onSelectedChange={(selected) => handleFilterChange('leadAssignedTo', selected)}
                                placeholder="Select users..."
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="user">Assigned To (Appointment)</Label>
                            <MultiSelectCombobox
                                options={allUsers}
                                selected={filters.user}
                                onSelectedChange={(selected) => handleFilterChange('user', selected)}
                                placeholder="Select users..."
                            />
                        </div>
                       </>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="status">Lead Status</Label>
                        <MultiSelectCombobox
                            options={leadStatusOptions}
                            selected={filters.status}
                            onSelectedChange={(selected) => handleFilterChange('status', selected)}
                            placeholder="Select statuses..."
                        />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="appointmentStatus">Appointment Status</Label>
                        <MultiSelectCombobox
                            options={appointmentStatusOptions}
                            selected={filters.appointmentStatus}
                            onSelectedChange={(selected) => handleFilterChange('appointmentStatus', selected)}
                            placeholder="Select statuses..."
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="date">Appointment Date</Label>
                        <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                id="date"
                                variant={"outline"}
                                className="w-full justify-start text-left font-normal"
                              >
                                <CalendarIcon className="mr-2 h-4 w-4" />
                                {filters.date?.from ? (
                                  filters.date.to ? (
                                    <>
                                      {format(filters.date.from, "LLL d, y")} -{" "}
                                      {format(filters.date.to, "LLL d, y")}
                                    </>
                                  ) : (
                                    format(filters.date.from, "LLL d, y")
                                  )
                                ) : (
                                  <span>Pick a date</span>
                                )}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 flex" align="start">
                                <div className="flex flex-col space-y-2 border-r p-2">
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('Today'))}>Today</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('Yesterday'))}>Yesterday</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('This Week'))}>This Week</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('Last Week'))}>Last Week</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('This Month'))}>This Month</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('date', getQuickDateRange('Last Month'))}>Last Month</Button>
                                </div>
                                <CalendarPicker
                                  mode="range"
                                  selected={filters.date}
                                  onSelect={(date) => handleFilterChange('date', date)}
                                  initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="createdDate">Date Created</Label>
                        <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                id="createdDate"
                                variant={"outline"}
                                className="w-full justify-start text-left font-normal"
                              >
                                <CalendarIcon className="mr-2 h-4 w-4" />
                                {filters.createdDate?.from ? (
                                  filters.createdDate.to ? (
                                    <>
                                      {format(filters.createdDate.from, "LLL d, y")} -{" "}
                                      {format(filters.createdDate.to, "LLL d, y")}
                                    </>
                                  ) : (
                                    format(filters.createdDate.from, "LLL d, y")
                                  )
                                ) : (
                                  <span>Pick a date</span>
                                )}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 flex" align="start">
                                <div className="flex flex-col space-y-2 border-r p-2">
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('Today'))}>Today</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('Yesterday'))}>Yesterday</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('This Week'))}>This Week</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('Last Week'))}>Last Week</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('This Month'))}>This Month</Button>
                                  <Button variant="ghost" className="justify-start" onClick={() => handleFilterChange('createdDate', getQuickDateRange('Last Month'))}>Last Month</Button>
                                </div>
                                <CalendarPicker
                                  mode="range"
                                  selected={filters.createdDate}
                                  onSelect={(date) => handleFilterChange('createdDate', date)}
                                  initialFocus
                                />
                            </PopoverContent>
                        </Popover>
                    </div>

                    {/* Visit Note Filtering UI */}
                    <div className="space-y-2">
                        <Label htmlFor="has-visit-note">Sourced from Field?</Label>
                        <SearchableSelect
                            id="has-visit-note"
                            value={filters.hasVisitNote}
                            onValueChange={(value) => handleFilterChange('hasVisitNote', value)}
                            placeholder="All"
                            searchPlaceholder="Search option..."
                            sortAlphabetically={false}
                            triggerClassName="w-full bg-white"
                        >
                            <SearchableSelectItem value="all">All</SearchableSelectItem>
                            <SearchableSelectItem value="yes">Yes (Linked Visit Note)</SearchableSelectItem>
                            <SearchableSelectItem value="no">No (Outbound Only)</SearchableSelectItem>
                        </SearchableSelect>
                    </div>
                    {(filters.hasVisitNote === 'all' || filters.hasVisitNote === 'yes') && (
                        <>
                            <div className="space-y-2">
                                <Label htmlFor="visitNoteCapturedBy">Captured By (Visit)</Label>
                                <MultiSelectCombobox
                                    options={allNoteAuthors}
                                    selected={filters.visitNoteCapturedBy}
                                    onSelectedChange={(selected) => handleFilterChange('visitNoteCapturedBy', selected)}
                                    placeholder="Select field reps..."
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="visitNoteDate">Visit Capture Date</Label>
                                <Popover>
                                    <PopoverTrigger asChild>
                                    <Button
                                        id="visitNoteDate"
                                        variant={"outline"}
                                        className="w-full justify-start text-left font-normal"
                                    >
                                        <CalendarIcon className="mr-2 h-4 w-4" />
                                        {filters.visitNoteDate?.from ? (
                                        filters.visitNoteDate.to ? (
                                            <>
                                            {format(filters.visitNoteDate.from, "LLL dd, y")} -{" "}
                                            {format(filters.visitNoteDate.to, "LLL dd, y")}
                                            </>
                                        ) : (
                                            format(filters.visitNoteDate.from, "LLL dd, y")
                                        )
                                        ) : (
                                        <span>Pick a date range</span>
                                        )}
                                    </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <CalendarPicker
                                            mode="range"
                                            selected={filters.visitNoteDate}
                                            onSelect={(date) => handleFilterChange('visitNoteDate', date)}
                                            initialFocus
                                        />
                                    </PopoverContent>
                                </Popover>
                            </div>
                        </>
                    )}

                     {hasActiveFilters && (
                        <div className="space-y-2 col-start-1">
                            <Button variant="ghost" onClick={clearFilters}>
                                <X className="mr-2 h-4 w-4" /> Clear Filters
                            </Button>
                        </div>
                    )}
                </CardContent>
            </CollapsibleContent>
          </Card>
      </Collapsible>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-4">
                <CardTitle>Appointment Schedule</CardTitle>
                <Badge variant="secondary">{sortedAppointments.length} appointment(s)</Badge>
            </div>
             {(userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Outbound Admin') && (
                <Button onClick={handleExport} variant="outline" size="sm" disabled={sortedAppointments.length === 0}>
                    <Download className="mr-2 h-4 w-4" />
                    Export
                </Button>
            )}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('leadName')} className="group -ml-4">Lead{getSortIndicator('leadName')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('leadStatus')} className="group -ml-4">Lead Status{getSortIndicator('leadStatus')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('appointmentStatus')} className="group -ml-4">Appointment Status{getSortIndicator('appointmentStatus')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('discoveryScore')} className="group -ml-4">Discovery Score{getSortIndicator('discoveryScore')}</Button></TableHead>
                  <TableHead>Routing Tag</TableHead>
                  <TableHead>Sourced</TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('appointmentDate')} className="group -ml-4">Date Created{getSortIndicator('appointmentDate')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('dialerAssigned')} className="group -ml-4">Assigned To (Lead){getSortIndicator('dialerAssigned')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('assignedTo')} className="group -ml-4">Assigned To (Appointment){getSortIndicator('assignedTo')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('duedate')} className="group -ml-4">Date{getSortIndicator('duedate')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('starttime')} className="group -ml-4">Time{getSortIndicator('starttime')}</Button></TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={12} className="text-center"><Loader /></TableCell>
                  </TableRow>
                ) : sortedAppointments.length > 0 ? (
                  sortedAppointments.map((appointment) => {
                    const createdDate = parseDateString(appointment.appointmentDate);
                    return (
                    <TableRow key={appointment.id}>
                      <TableCell>
                         <Button variant="link" className="p-0 h-auto flex items-center gap-2" onClick={() => window.open(`/leads/${appointment.leadId}`, '_blank')}>
                            <Briefcase className="h-4 w-4" />
                            {appointment.leadName}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <LeadStatusBadge status={appointment.leadStatus} />
                      </TableCell>
                      <TableCell>
                        <AppointmentStatusBadge status={appointment.appointmentStatus || 'Pending'} />
                      </TableCell>
                      <TableCell>
                        {typeof appointment.discoveryData?.score === 'number' ? (
                          <ScoreIndicator score={appointment.discoveryData.score} />
                        ) : 'N/A'}
                      </TableCell>
                      <TableCell>
                        {appointment.discoveryData?.routingTag ? (
                          <Badge variant="outline" className="flex items-center gap-1">
                            <Route className="h-3 w-3" />
                            {appointment.discoveryData.routingTag}
                          </Badge>
                        ) : 'N/A'}
                      </TableCell>
                      <TableCell>
                        {appointment.visitNoteID ? (
                            <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">
                                <ClipboardCheck className="h-3 w-3 mr-1" />
                                Field
                            </Badge>
                        ) : (
                            <Badge variant="outline" className="text-muted-foreground">Outbound</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {createdDate ? (
                          <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4 text-muted-foreground" />
                            <span>{createdDate.toLocaleDateString()}</span>
                          </div>
                        ) : (
                          'N/A'
                        )}
                       </TableCell>
                       <TableCell>
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          {appointment.dialerAssigned || 'Unassigned'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          {appointment.assignedTo || 'Unassigned'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4 text-muted-foreground" />
                            <span>{formatInTimezone(appointment.duedate, appointment.timezone || 'Australia/Sydney', 'PP')}</span>
                        </div>
                      </TableCell>
                       <TableCell>
                          <div className="flex items-center gap-2 font-medium">
                            <Clock className="h-4 w-4 text-muted-foreground" />
                            <span>{formatInTimezone(appointment.starttime, appointment.timezone || 'Australia/Sydney', 'HH:mm')}</span>
                          </div>
                       </TableCell>
                       <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleStatusChange(appointment, 'Completed')}>
                                Mark Completed
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleStatusChange(appointment, 'Cancelled')}>
                                Mark Cancelled
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleStatusChange(appointment, 'No Show')}>
                                Mark No Show
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => window.open(`/leads/${appointment.leadId}`, '_blank')}>
                                View Lead
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                       </TableCell>
                    </TableRow>
                  )})
                ) : (
                  <TableRow>
                      <TableCell colSpan={12} className="py-10 text-center text-muted-foreground">
                          No appointments found.
                      </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
    <ExportRequestDialog {...exportAccess.dialogProps} />
    </>
  )
}
