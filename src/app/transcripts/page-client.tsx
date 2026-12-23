

"use client"

import { PageHeader } from '@/components/ui/page-header';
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
import type { Transcript, Lead } from '@/lib/types'
import { useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/use-auth'
import { useExportAccess } from '@/hooks/use-export-access'
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog'
import { usePermissions } from '@/hooks/use-permissions'
import { SUPER_ADMIN_UIDS } from '@/lib/constants'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Button } from '@/components/ui/button'
import { Phone, Calendar, Clock, FileText, DownloadCloud, Hash, X, Filter, SlidersHorizontal, User, Voicemail, Download } from 'lucide-react'
import { invokeAiFlow } from '@/lib/ai-client';
import { useToast } from '@/hooks/use-toast'
import { getAllTranscripts, getLeadsFromFirebase } from '@/services/firebase'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Calendar as CalendarIcon } from 'lucide-react'
import { Calendar as CalendarPicker } from '@/components/ui/calendar'
import { format, subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subMonths } from 'date-fns'
import type { DateRange } from 'react-day-picker'
import { TranscriptViewer } from '@/components/transcript-viewer'
import { getQuickDateRange } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import { useStagedFilters } from '@/hooks/use-staged-filters'
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { buildTranscriptsCsv, buildTranscriptsTxt, triggerFileDownload, type ExportableTranscriptItem } from '@/lib/transcript-export'

export default function TranscriptsPage() {
  const exportAccess = useExportAccess('sales_leads_reporting', 'Transcripts');
  const [allTranscripts, setAllTranscripts] = useState<Transcript[]>([]);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTranscriptIds, setSelectedTranscriptIds] = useState<Set<string>>(new Set());
  const [isSyncing, setIsSyncing] = useState(false);
  const [selectedTranscript, setSelectedTranscript] = useState<Transcript | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const initialFilterState = useMemo(() => ({
    leadName: '',
    phoneNumber: '',
    callId: '',
    date: getQuickDateRange('This Month') as DateRange | undefined,
  }), []);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters(initialFilterState);

  const router = useRouter();
  const { user, userProfile, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const { canView } = usePermissions();
  const isSuperAdminUid = (user && SUPER_ADMIN_UIDS.includes(user.uid)) || (userProfile && SUPER_ADMIN_UIDS.includes(userProfile.uid));
  const hasAccess = isSuperAdminUid || canView('historyCallsTranscripts') || ['admin', 'Outbound Admin', 'Marketing Manager', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'Sales Manager'].includes(userProfile?.activeRole || '');

  const fetchTranscripts = async () => {
    if (!user || !hasAccess) return;
    try {
      setLoading(true);
      const fetchedTranscripts = await getAllTranscripts();
      const merged = [...fetchedTranscripts].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      setAllTranscripts(merged);
    } catch (error) {
      console.error("Failed to fetch transcripts:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch transcripts.' });
    } finally {
      setLoading(false);
    }
  }

  const fetchLeads = async () => {
      try {
          const leads = await getLeadsFromFirebase({ summary: true });
          setAllLeads(leads);
      } catch (error) {
          console.error("Failed to fetch leads:", error);
      }
  }

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
      return;
    }
    if (authLoading) return;
    
    if (!hasAccess) {
      router.replace('/');
      return;
    }
    
    fetchTranscripts();
    fetchLeads();

  }, [user, userProfile, authLoading, router, toast, hasAccess]);

  const handleFilterChange = (filterName: keyof typeof draftFilters, value: string | DateRange | undefined) => {
    updateDraftFilter(filterName, value);
  };

  const clearFilters = () => {
    resetFilters();
  };

  const getLeadByPhoneNumber = (phoneNumber: string) => {
      if (!phoneNumber) return null;
      const normTarget = phoneNumber.replace(/\D/g, '');
      return allLeads.find(lead => {
        if (!lead.customerPhone) return false;
        if (lead.customerPhone === phoneNumber) return true;
        const normLead = lead.customerPhone.replace(/\D/g, '');
        if (!normTarget || !normLead) return false;
        if (normTarget === normLead) return true;
        return normTarget.length >= 9 && normLead.length >= 9 && normTarget.slice(-9) === normLead.slice(-9);
      });
  }
  
  const getSourceMeta = (transcript: Transcript): { label: string; href: string | null; badgeClass: string } | null => {
    const col = transcript.sourceCollection;
    const recId = transcript.sourceRecordId;
    if (!col) return null;
    switch (col) {
      case 'franchisees':
        return { label: 'Franchisee', href: recId ? `/franchisees/${recId}` : '/franchisees', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'operators':
        return { label: 'Operator', href: '/operators', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'cs_requests':
        return { label: 'CS Enquiry', href: '/customer-success/cs-requests', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' };
      case 'accounts_enquiries':
        return { label: 'Accounts Enquiry', href: '/admin/accounts-enquiries', badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200' };
      case 'tickets':
        return { label: 'Ticket', href: recId ? `/admin/tickets/${recId}` : '/admin/tickets', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' };
      case 'unassigned_calls':
        return { label: 'Unassigned', href: '/unassigned-calls', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' };
      case 'companies':
        return { label: 'Company', href: recId ? `/companies/${recId}` : null, badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      case 'leads':
        return { label: 'Lead', href: recId ? `/leads/${recId}` : null, badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' };
      default:
        return null;
    }
  };

  const filteredTranscripts = useMemo(() => {
    const isAm = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';

    return allTranscripts.filter(transcript => {
        const lead = getLeadByPhoneNumber(transcript.phoneNumber || '');
        const sourceMeta = getSourceMeta(transcript);
        
        if (isAm) {
            const isAuthor = transcript.author === user?.displayName || transcript.author === userProfile?.displayName;
            const isAmLead = lead && lead.accountManagerAssigned === userProfile?.displayName;
            if (!isAuthor && !isAmLead) return false;
        }

        const phoneMatch = appliedFilters.phoneNumber ? (transcript.phoneNumber || '').includes(appliedFilters.phoneNumber) : true;
        const callIdMatch = appliedFilters.callId ? (transcript.callId || '').includes(appliedFilters.callId) : true;
        const transcriptDate = new Date(transcript.date);
        const dateMatch = appliedFilters.date?.from ? (transcriptDate >= appliedFilters.date.from && transcriptDate <= (appliedFilters.date.to || appliedFilters.date.from)) : true;
        const q = appliedFilters.leadName.trim().toLowerCase();
        const leadNameMatch = q
          ? Boolean(
              lead?.companyName?.toLowerCase().includes(q) ||
              transcript.entityName?.toLowerCase().includes(q) ||
              transcript.author?.toLowerCase().includes(q) ||
              sourceMeta?.label.toLowerCase().includes(q)
            )
          : true;

        return phoneMatch && callIdMatch && dateMatch && leadNameMatch;
    });
  }, [allTranscripts, appliedFilters, allLeads, userProfile, user]);

  const handleSyncTranscripts = async () => {
    const hasTelcode = Boolean(userProfile?.telcodeUserId);
    if (!user?.displayName || !hasTelcode) {
        toast({ variant: 'destructive', title: 'Error', description: 'Could not identify user or Telephony User ID (Telcode).' });
        return;
    }
    try {
        setIsSyncing(true);
        const result = await invokeAiFlow('getUserCallTranscripts', { 
            userDisplayName: user.displayName,
            telcodeUserId: userProfile?.telcodeUserId,
            provider: 'telcode' as const,
        });
        
        if (result.error) {
            toast({ variant: 'destructive', title: 'Sync Failed', description: result.error });
        } else if (result.newTranscriptsCount > 0) {
            toast({ title: 'Success', description: `Synced ${result.newTranscriptsCount} new transcript(s).` });
            fetchTranscripts(); // Re-fetch all to get the latest
        } else {
            toast({ title: 'No New Transcripts', description: 'No new transcripts were found to sync.' });
        }
    } catch (error: any) {
        toast({ variant: 'destructive', title: 'Error', description: error.message || 'An unknown error occurred.' });
    } finally {
        setIsSyncing(false);
    }
  }

  const selectedTranscriptsList = useMemo(
    () => filteredTranscripts.filter((t) => selectedTranscriptIds.has(t.id)),
    [filteredTranscripts, selectedTranscriptIds]
  );

  const toggleSelectTranscript = (id: string, checked: boolean) => {
    setSelectedTranscriptIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleSelectAllTranscripts = (checked: boolean) => {
    if (checked) {
      setSelectedTranscriptIds(new Set(filteredTranscripts.map((t) => t.id)));
    } else {
      setSelectedTranscriptIds(new Set());
    }
  };

  const handleBulkExport = (targetList: Transcript[], formatType: 'csv' | 'txt') => {
    const items: ExportableTranscriptItem[] = targetList.map((transcript) => {
      const lead = getLeadByPhoneNumber(transcript.phoneNumber || '');
      return {
        leadName: lead?.companyName || 'Unknown',
        callId: transcript.callId,
        phoneNumber: transcript.phoneNumber,
        user: lead?.dialerAssigned || transcript.author || 'Unassigned',
        date: transcript.date,
        content: transcript.content,
        summary: transcript.analysis?.summary,
        author: transcript.author,
      };
    });

    const dateStamp = new Date().toISOString().split('T')[0];
    const exportLabel = formatType === 'csv' ? 'Transcripts CSV' : 'Transcripts TXT';
    const grant = exportAccess.getApprovedGrant(exportLabel);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(exportLabel, `${items.length} transcripts`);
      return;
    }
    if (formatType === 'csv') {
      triggerFileDownload(
        buildTranscriptsCsv(items),
        `transcripts_export_${dateStamp}.csv`,
        'text/csv;charset=utf-8;'
      );
    } else {
      triggerFileDownload(
        buildTranscriptsTxt(items),
        `transcripts_export_${dateStamp}.txt`,
        'text/plain;charset=utf-8;'
      );
    }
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


  return (
    <>
    <div className="flex flex-col gap-6">
      <PageHeader
        title="All Transcripts"
        description={`Review call transcripts. ${(userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Marketing Manager' || userProfile?.activeRole === 'Outbound Admin') ? 'Showing all transcripts.' : (userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers') ? 'Showing transcripts for your assigned leads.' : 'Showing your transcripts.'}`}
        actions={
          <Button onClick={handleSyncTranscripts} disabled={isSyncing}>
            {isSyncing ? <Loader /> : <DownloadCloud className="mr-2 h-4 w-4" />}
            {isSyncing ? 'Syncing...' : 'Sync My Transcripts'}
          </Button>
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
                <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 items-end">
                        <div className="space-y-2">
                            <Label htmlFor="leadName">Lead Name</Label>
                            <Input
                                id="leadName"
                                value={draftFilters.leadName}
                                onChange={(e) => handleFilterChange('leadName', e.target.value)}
                                onKeyDown={(e) => onFilterKeyDown(e, applyFilters)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="phoneNumber">Phone Number</Label>
                            <Input
                                id="phoneNumber"
                                value={draftFilters.phoneNumber}
                                onChange={(e) => handleFilterChange('phoneNumber', e.target.value)}
                                onKeyDown={(e) => onFilterKeyDown(e, applyFilters)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="callId">Call ID</Label>
                            <Input
                                id="callId"
                                value={draftFilters.callId}
                                onChange={(e) => handleFilterChange('callId', e.target.value)}
                                onKeyDown={(e) => onFilterKeyDown(e, applyFilters)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="date">Date</Label>
                             <Popover>
                                <PopoverTrigger asChild>
                                  <Button
                                    id="date"
                                    variant={"outline"}
                                    className="w-full justify-start text-left font-normal"
                                  >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {draftFilters.date?.from ? (
                                      draftFilters.date.to ? (
                                        <>
                                          {format(draftFilters.date.from, "LLL dd, y")} -{" "}
                                          {format(draftFilters.date.to, "LLL dd, y")}
                                        </>
                                      ) : (
                                        format(draftFilters.date.from, "LLL dd, y")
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
                                      selected={draftFilters.date}
                                      onSelect={(date) => handleFilterChange('date', date)}
                                      initialFocus
                                    />
                                </PopoverContent>
                            </Popover>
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
      
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-4">
              <CardTitle>Call History</CardTitle>
              <Badge variant="secondary">{filteredTranscripts.length} transcript(s)</Badge>
              {selectedTranscriptsList.length > 0 && (
                <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200">
                  {selectedTranscriptsList.length} selected
                </Badge>
              )}
            </div>
            {(userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Marketing Manager' || userProfile?.activeRole === 'Outbound Admin') && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" disabled={filteredTranscripts.length === 0}>
                            <Download className="mr-2 h-4 w-4" />
                            Export
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        {selectedTranscriptsList.length > 0 && (
                            <>
                                <DropdownMenuItem onClick={() => handleBulkExport(selectedTranscriptsList, 'txt')} className="cursor-pointer">
                                    Download Selected ({selectedTranscriptsList.length}) as .txt
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleBulkExport(selectedTranscriptsList, 'csv')} className="cursor-pointer">
                                    Download Selected ({selectedTranscriptsList.length}) as .csv
                                </DropdownMenuItem>
                            </>
                        )}
                        <DropdownMenuItem onClick={() => handleBulkExport(filteredTranscripts, 'txt')} className="cursor-pointer">
                            Download All Filtered as .txt
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleBulkExport(filteredTranscripts, 'csv')} className="cursor-pointer">
                            Download All Filtered as .csv
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[40px]">
                    <Checkbox
                      checked={filteredTranscripts.length > 0 && selectedTranscriptsList.length === filteredTranscripts.length}
                      onCheckedChange={(checked) => toggleSelectAllTranscripts(Boolean(checked))}
                      aria-label="Select all transcripts"
                    />
                  </TableHead>
                  <TableHead>Lead / Phone Number</TableHead>
                  <TableHead className="hidden md:table-cell">User</TableHead>
                  <TableHead className="hidden sm:table-cell">Call ID</TableHead>
                  <TableHead className="hidden sm:table-cell">Date & Time</TableHead>
                  <TableHead>Transcript</TableHead>
                  <TableHead>Recording</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center"><Loader /></TableCell>
                  </TableRow>
                ) : filteredTranscripts.length > 0 ? (
                  filteredTranscripts.map((transcript) => {
                    const lead = getLeadByPhoneNumber(transcript.phoneNumber || '');
                    const sourceMeta = getSourceMeta(transcript);
                    const is8x8 =
                      transcript.telephonyProvider === '8x8' ||
                      Boolean(transcript.eightByEightRecordingObjectId) ||
                      String(transcript.recordingUrl || '').includes('/api/8x8/');
                    const isTelcode = transcript.telephonyProvider === 'telcode' || transcript.id.startsWith('telcode_');
                    const isDialpad = transcript.telephonyProvider === 'dialpad';
                    const isSelected = selectedTranscriptIds.has(transcript.id);
                    return (
                    <TableRow key={transcript.id} data-state={isSelected ? 'selected' : undefined}>
                      <TableCell className="w-[40px]">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelectTranscript(transcript.id, Boolean(checked))}
                          aria-label={`Select transcript ${transcript.callId || transcript.id}`}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {lead ? (
                                  <Button variant="link" className="p-0 h-auto justify-start" onClick={() => window.open(`/leads/${lead.id}`, '_blank')}>
                                      {lead.companyName}
                                  </Button>
                              ) : sourceMeta?.href ? (
                                  <Button variant="link" className="p-0 h-auto justify-start" onClick={() => window.open(sourceMeta.href!, '_blank')}>
                                      {transcript.entityName || transcript.phoneNumber || sourceMeta.label}
                                  </Button>
                              ) : (
                                  <span>{transcript.entityName || transcript.phoneNumber || 'Unknown'}</span>
                              )}
                              {sourceMeta && (
                                <Badge variant="outline" className={`text-[10px] ${sourceMeta.badgeClass}`}>
                                  {sourceMeta.label}
                                </Badge>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground">{transcript.phoneNumber || 'Unknown'}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          <span>{lead?.dialerAssigned || transcript.author || 'Unassigned'}</span>
                        </div>
                      </TableCell>
                       <TableCell className="hidden sm:table-cell">
                        <div className="flex items-center gap-2 font-medium flex-wrap">
                            <Hash className="h-4 w-4 text-muted-foreground" />
                            <span>{transcript.callId || 'N/A'}</span>
                            {is8x8 && (
                              <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200 text-[10px]">
                                8x8
                              </Badge>
                            )}
                            {isTelcode && (
                              <Badge variant="outline" className="bg-violet-50 text-violet-800 border-violet-200 text-[10px]">
                                Telcode
                              </Badge>
                            )}
                            {isDialpad && (
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]">
                                Dialpad
                              </Badge>
                            )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <div className="flex flex-col text-sm">
                            <div className="flex items-center gap-2">
                                <Calendar className="h-4 w-4 text-muted-foreground" />
                                <span>{new Date(transcript.date).toLocaleDateString()}</span>
                            </div>
                            <div className="flex items-center gap-2 text-muted-foreground">
                                <Clock className="h-4 w-4" />
                                <span>{new Date(transcript.date).toLocaleTimeString()}</span>
                            </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button variant="outline" size="sm" onClick={() => { setSelectedTranscript(transcript); setIsViewerOpen(true); }}>
                            <FileText className="mr-2 h-4 w-4" />
                            View Transcript
                        </Button>
                      </TableCell>
                       <TableCell>
                          {((transcript as any).recordingUrl || (transcript as any).recordingAssetUrl) ? (
                            <Button 
                              variant="outline" 
                              size="sm" 
                              onClick={() => {
                                const directUrl = (transcript as any).recordingUrl || (transcript as any).recordingAssetUrl;
                                if (directUrl) window.open(directUrl, '_blank');
                              }}>
                              <Voicemail className="mr-2 h-4 w-4" />
                              <span className="hidden sm:inline">Recording</span>
                            </Button>
                          ) : (
                            <span>N/A</span>
                          )}
                        </TableCell>
                    </TableRow>
                  )})
                ) : (
                  <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                          No transcripts found.
                      </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
    
    <Dialog open={isViewerOpen} onOpenChange={setIsViewerOpen}>
        <DialogContent className="max-w-2xl">
            <DialogHeader>
                <DialogTitle>Call Transcript</DialogTitle>
            </DialogHeader>
            {selectedTranscript && (
                <TranscriptViewer
                    transcript={selectedTranscript}
                    leadId={getLeadByPhoneNumber(selectedTranscript.phoneNumber || '')?.id || ''}
                    leadName={getLeadByPhoneNumber(selectedTranscript.phoneNumber || '')?.companyName || selectedTranscript.phoneNumber || 'Unknown'}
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
    <ExportRequestDialog {...exportAccess.dialogProps} />
    </>
  )
}
