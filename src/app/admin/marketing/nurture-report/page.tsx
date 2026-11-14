'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { BarChart3, Users, Play, CheckCircle2, AlertTriangle, ArrowLeft, MousePointerClick, Calendar, Loader2, Trash2, ChevronRight, ChevronDown, Search, X, Folder, RefreshCw, ExternalLink } from 'lucide-react';
import { firestore } from '@/lib/firebase';
import { doc, updateDoc, arrayRemove, collection, getDocs } from 'firebase/firestore';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';

export default function NurtureReportPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [reportData, setReportData] = useState<any[]>([]);
  const [fetching, setFetching] = useState(true);
  const [selectedJourney, setSelectedJourney] = useState<any | null>(null);
  const [removingLeadId, setRemovingLeadId] = useState<string | null>(null);
  const [triggeringLeadId, setTriggeringLeadId] = useState<string | null>(null);
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    searchQuery: '',
    selectedCampaignId: 'all',
  });
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const handleTriggerStep = async (e: React.MouseEvent, leadId: string, journeyId: string) => {
    e.stopPropagation();
    setTriggeringLeadId(leadId);
    try {
      const res = await fetch('/api/nurture/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, journeyId, forceExecute: true })
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: 'Step Triggered', description: 'Nurture campaign step executed successfully.' });
        // Refresh reporting data
        const refreshRes = await fetch('/api/nurture/report');
        const refreshData = await refreshRes.json();
        if (refreshData.success) {
          setReportData(refreshData.report);
          const updatedJ = refreshData.report.find((j: any) => j.id === journeyId);
          if (updatedJ) {
            setSelectedJourney(updatedJ);
          }
        }
      } else {
        toast({ variant: 'destructive', title: 'Execution Failed', description: data.message || 'Failed to trigger step.' });
      }
    } catch (error) {
      console.error(error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to manually trigger step.' });
    } finally {
      setTriggeringLeadId(null);
    }
  };

  const handleRemoveLead = async (e: React.MouseEvent, leadId: string, journeyId: string) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to remove this lead from the nurture campaign?')) return;
    setRemovingLeadId(leadId);
    try {
      const stateRef = doc(firestore, 'leads', leadId, 'journey_states', journeyId);
      const leadRef = doc(firestore, 'leads', leadId);
      const nowStr = new Date().toISOString();

      await updateDoc(stateRef, {
        status: 'stopped',
        lastExecutionTime: nowStr
      });

      await updateDoc(leadRef, {
        activeJourneys: arrayRemove(journeyId)
      });

      toast({ title: 'Lead Removed', description: 'Successfully removed lead from the nurture campaign.' });
      
      const res = await fetch('/api/nurture/report');
      const data = await res.json();
      if (data.success) {
        setReportData(data.report);
        const updatedJ = data.report.find((j: any) => j.id === journeyId);
        if (updatedJ) {
          setSelectedJourney(updatedJ);
        }
      }
    } catch (error) {
      console.error(error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to remove lead from campaign.' });
    } finally {
      setRemovingLeadId(null);
    }
  };

  const isAllowed = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  useEffect(() => {
    if (isAllowed) {
      fetchReport();
      fetchCampaigns();
    }
  }, [isAllowed]);

  const fetchCampaigns = async () => {
    try {
      const campaignsSnap = await getDocs(collection(firestore, 'marketing_campaigns'));
      const cList = campaignsSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setCampaigns(cList);
    } catch (error) {
      console.error('Failed to fetch campaigns:', error);
    }
  };

  const fetchReport = async () => {
    setFetching(true);
    try {
      const res = await fetch('/api/nurture/report');
      const data = await res.json();
      if (data.success) {
        setReportData(data.report);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to load reporting data.' });
      }
    } catch (error) {
      console.error('Failed to load nurture report:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'System error fetching analytics.' });
    } finally {
      setFetching(false);
    }
  };

  if (loading || fetching || !isAllowed) {
    return <FullScreenLoader message="Calculating sequence telemetry & enrollment metrics..." />;
  }

  // Filter report data based on search query and campaign selection
  const filteredReportData = reportData.filter(journey => {
    if (appliedFilters.searchQuery.trim() && !journey.name?.toLowerCase().includes(appliedFilters.searchQuery.toLowerCase())) {
      return false;
    }
    if (appliedFilters.selectedCampaignId && appliedFilters.selectedCampaignId !== 'all') {
      const camp = campaigns.find(c => c.id === appliedFilters.selectedCampaignId);
      if (camp) {
        const isLinked = camp.nurtureJourneyIds?.includes(journey.id);
        if (!isLinked) return false;
      } else {
        return false;
      }
    }
    return true;
  });

  // Calculate global aggregate statistics
  const totalEnrolled = filteredReportData.reduce((acc, curr) => acc + (curr.metrics?.totalEnrolled || 0), 0);
  const totalActive = filteredReportData.reduce((acc, curr) => acc + (curr.metrics?.active || 0), 0);
  const totalCompleted = filteredReportData.reduce((acc, curr) => acc + (curr.metrics?.completed || 0), 0);
  const totalInteractions = filteredReportData.reduce((acc, curr) => acc + (curr.metrics?.interactions || 0), 0);
  const globalCompletionRate = totalEnrolled > 0 ? ((totalCompleted / totalEnrolled) * 100).toFixed(1) : '0.0';
  const globalClickRate = totalEnrolled > 0 ? ((totalInteractions / totalEnrolled) * 100).toFixed(1) : '0.0';

  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <div className="flex flex-col gap-5 p-4 sm:p-6 max-w-[1600px] mx-auto">
        {/* Header and Back navigation */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-xl border border-slate-200/80 px-6 py-5 shadow-sm shrink-0">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20">
                <BarChart3 className="h-3 w-3" aria-hidden="true" />
                Sequence Performance &amp; Attribution
              </span>
              {selectedJourney && (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  selectedJourney.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}>
                  {selectedJourney.status === 'active' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  )}
                  {selectedJourney.status}
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1.5">
              {selectedJourney ? selectedJourney.name : 'Nurture Campaign Reporting'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {selectedJourney 
                ? 'Detailed sequence progression, active stage tracking, and CTA button attribution for enrolled leads'
                : 'Real-time performance audit of automated lead sequences, stage progression, and CTA click interactions'
              }
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {selectedJourney && (
              <Button
                variant="outline"
                onClick={() => setSelectedJourney(null)}
                className="h-9 text-xs font-semibold gap-1.5 bg-white border-slate-200 text-slate-700 hover:text-[#095c7b] hover:border-[#095c7b]/40 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Overview
              </Button>
            )}
            <Button
              onClick={fetchReport}
              disabled={fetching}
              size="sm"
              variant="outline"
              className="h-9 text-xs font-semibold gap-1.5 bg-white border-slate-200 text-slate-700 hover:text-[#095c7b] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetching ? 'animate-spin text-[#095c7b]' : ''}`} aria-hidden="true" />
              Refresh Data
            </Button>
          </div>
        </div>

        {fetching && !selectedJourney ? (
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm flex h-[40vh] items-center justify-center">
            <div className="flex flex-col items-center gap-2.5">
              <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" aria-hidden="true" />
              <span className="text-xs text-slate-500 font-medium">Calculating sequence telemetry &amp; enrollment metrics...</span>
            </div>
          </div>
        ) : selectedJourney ? (
          /* Detailed Campaign View */
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] uppercase font-bold tracking-wider text-slate-400 block">Total Enrolled</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{selectedJourney.metrics.totalEnrolled}</span>
                  <span className="text-[11px] text-slate-500 mt-0.5 block">Cumulative leads entered</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] uppercase font-bold tracking-wider text-blue-600 block">Active Drips</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{selectedJourney.metrics.active}</span>
                  <span className="text-[11px] text-slate-500 mt-0.5 block">Currently in sequence</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-blue-50 text-blue-600 border border-blue-200/60 flex items-center justify-center shrink-0">
                  <Play className="h-5 w-5 fill-blue-600/20" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] uppercase font-bold tracking-wider text-emerald-600 block">Completions</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{selectedJourney.metrics.completed}</span>
                  <span className="text-[11px] text-emerald-600 font-semibold mt-0.5 block">
                    {selectedJourney.metrics.totalEnrolled > 0
                      ? `${Math.round((selectedJourney.metrics.completed / selectedJourney.metrics.totalEnrolled) * 100)}% completion rate`
                      : '0% completion rate'}
                  </span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] uppercase font-bold tracking-wider text-rose-600 block">Action Button Clicks</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{selectedJourney.metrics.interactions}</span>
                  <span className="text-[11px] text-rose-600 font-semibold mt-0.5 block">
                    {selectedJourney.metrics.totalEnrolled > 0
                      ? `${Math.round((selectedJourney.metrics.interactions / selectedJourney.metrics.totalEnrolled) * 100)}% CTA engagement`
                      : '0% CTA engagement'}
                  </span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-rose-50 text-rose-600 border border-rose-200/60 flex items-center justify-center shrink-0">
                  <MousePointerClick className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </div>

            <Card className="bg-white border border-slate-200/80 rounded-xl shadow-sm overflow-hidden">
              <CardHeader className="bg-slate-50/70 border-b border-slate-200/80 px-5 py-4 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-slate-900">Enrolled Leads Progression</CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    All leads currently or historically enrolled in this nurture sequence ({selectedJourney.leads.length} total)
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {selectedJourney.leads.length === 0 ? (
                  <div className="text-center py-12 px-4 text-xs text-slate-500">
                    No leads have been enrolled in this journey yet.
                  </div>
                ) : (
                  <Table>
                    <TableHeader className="bg-slate-50/90">
                      <TableRow className="border-slate-200/80">
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Company</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lead Status</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Current Stage</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Sequence Status</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">CTA Attribution</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Enrolled Date</TableHead>
                        <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-500 text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedJourney.leads.map((lead: any, idx: number) => (
                        <TableRow
                          key={idx}
                          className="cursor-pointer hover:bg-slate-50/80 transition-colors border-slate-100"
                          onClick={() => router.push(`/leads/${lead.leadId}`)}
                        >
                          <TableCell className="font-semibold text-slate-900 text-xs">
                            <span className="inline-flex items-center gap-1.5 group">
                              {lead.companyName}
                              <ExternalLink className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-slate-700 font-medium">{lead.leadStatus}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="bg-slate-100/80 text-slate-700 border-slate-200 text-[10px] font-semibold">
                              {lead.currentNodeLabel}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                              lead.status === 'active' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                              lead.status === 'completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                              lead.status === 'paused' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                              'bg-slate-100 text-slate-600 border-slate-200'
                            }`}>
                              {lead.status}
                            </span>
                          </TableCell>
                          <TableCell>
                            {lead.clickedActionButton ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 gap-1 text-[10px] font-semibold">
                                <MousePointerClick className="h-3 w-3 text-emerald-600" aria-hidden="true" /> Clicked CTA
                              </Badge>
                            ) : (
                              <span className="text-xs text-slate-400">No click recorded</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-500 font-mono tabular-nums">
                            {lead.entryTime ? new Date(lead.entryTime).toLocaleDateString() : '-'}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                              {lead.status === 'active' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(e) => handleTriggerStep(e, lead.leadId, selectedJourney.id)}
                                  className="h-7 px-2.5 text-xs font-semibold gap-1 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 cursor-pointer"
                                  disabled={triggeringLeadId === lead.leadId}
                                >
                                  <Play className="h-3 w-3 text-blue-600 fill-blue-600" aria-hidden="true" /> Run Step
                                </Button>
                              )}
                              {lead.status !== 'stopped' && lead.status !== 'completed' ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(e) => handleRemoveLead(e, lead.leadId, selectedJourney.id)}
                                  className="h-7 px-2.5 text-xs font-semibold gap-1 bg-white text-rose-600 border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 cursor-pointer"
                                  disabled={removingLeadId === lead.leadId}
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" /> Remove
                                </Button>
                              ) : (
                                <span className="text-[11px] text-slate-400 font-medium px-2">Ended</span>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          /* Overview Dashboard View */
          <div className="space-y-5">
            {/* Global Aggregates */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Leads Enrolled</span>
                  <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1 block">{totalEnrolled}</span>
                  <span className="text-[11px] text-slate-500 mt-0.5 block">Across {filteredReportData.length} sequences</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 block">Active Sequences</span>
                  <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1 block">{totalActive}</span>
                  <span className="text-[11px] text-slate-500 mt-0.5 block">Leads currently progressing</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-blue-50 text-blue-600 border border-blue-200/60 flex items-center justify-center shrink-0">
                  <Play className="h-5 w-5 fill-blue-600/20" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 block">Total Completions</span>
                  <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1 block">{totalCompleted}</span>
                  <span className="text-[11px] text-emerald-600 font-semibold mt-0.5 block">{globalCompletionRate}% completion rate</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600 block">Link Interactions</span>
                  <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1 block">{totalInteractions}</span>
                  <span className="text-[11px] text-rose-600 font-semibold mt-0.5 block">{globalClickRate}% CTA conversion</span>
                </div>
                <div className="h-10 w-10 rounded-lg bg-rose-50 text-rose-600 border border-rose-200/60 flex items-center justify-center shrink-0">
                  <MousePointerClick className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </div>

            {/* Search & Filter controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200/80 shadow-sm shrink-0">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <Input 
                  placeholder="Search nurture journeys by name..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="w-full h-9 pl-9 pr-8 text-xs bg-slate-50/70 border-slate-200 focus:bg-white"
                />
                {draftFilters.searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search query"
                    onClick={() => updateDraftFilter('searchQuery', '')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-64">
                  <Select value={draftFilters.selectedCampaignId} onValueChange={(v) => updateDraftFilter('selectedCampaignId', v)}>
                    <SelectTrigger className="w-full h-9 text-xs bg-slate-50/70 border-slate-200 cursor-pointer">
                      <SelectValue placeholder="Filter by Campaign..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Campaigns</SelectItem>
                      {campaigns.map(c => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  onReset={() => resetFilters()}
                  showReset
                  size="sm"
                />
              </div>
            </div>

            {/* List of Journeys */}
            {filteredReportData.length === 0 ? (
              <Card className="p-10 text-center bg-white border border-dashed border-slate-300 rounded-xl shadow-sm">
                <div className="h-12 w-12 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-3">
                  <AlertTriangle className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="font-bold text-slate-800 text-sm">No matching reporting data found</h3>
                <p className="text-xs text-slate-500 mt-1">Try adjusting your search query or campaign filter criteria.</p>
              </Card>
            ) : (() => {
              const groupedData: { campaignId: string; campaignName: string; journeys: any[] }[] = [];
              
              campaigns.forEach(camp => {
                const campaignJourneys = filteredReportData.filter(j => camp.nurtureJourneyIds?.includes(j.id));
                if (campaignJourneys.length > 0) {
                  groupedData.push({
                    campaignId: camp.id,
                    campaignName: camp.name || 'Unnamed Campaign',
                    journeys: campaignJourneys
                  });
                }
              });
              
              const linkedJourneyIds = new Set(campaigns.flatMap(c => c.nurtureJourneyIds || []));
              const unlinkedJourneys = filteredReportData.filter(j => !linkedJourneyIds.has(j.id));
              if (unlinkedJourneys.length > 0) {
                groupedData.push({
                  campaignId: 'unlinked',
                  campaignName: 'Unlinked Journeys',
                  journeys: unlinkedJourneys
                });
              }

              const toggleGroup = (groupId: string) => {
                setCollapsedGroups(prev => ({
                  ...prev,
                  [groupId]: prev[groupId] === false ? true : false
                }));
              };

              return (
                <div className="space-y-4">
                  {groupedData.map(group => {
                    const isCollapsed = collapsedGroups[group.campaignId] !== false;
                    const groupEnrolled = group.journeys.reduce((acc, j) => acc + (j.metrics?.totalEnrolled || 0), 0);
                    return (
                      <div key={group.campaignId} className="space-y-3">
                        <div 
                          role="button"
                          tabIndex={0}
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleGroup(group.campaignId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleGroup(group.campaignId);
                            }
                          }}
                          className="flex items-center justify-between px-4 py-3.5 bg-white border border-slate-200/80 rounded-xl shadow-xs cursor-pointer hover:border-[#095c7b]/40 transition-all select-none"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                              {isCollapsed ? (
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                              )}
                            </div>
                            <Folder className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                            <span className="font-bold text-sm text-slate-800">{group.campaignName}</span>
                            <span className="text-[11px] bg-slate-100 text-slate-700 border border-slate-200/80 px-2.5 py-0.5 rounded-full font-bold tabular-nums">
                              {group.journeys.length} {group.journeys.length === 1 ? 'Journey' : 'Journeys'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200/80 px-2.5 py-0.5 rounded-full tabular-nums">
                              {groupEnrolled} Enrolled
                            </span>
                            <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                              {isCollapsed ? 'Click to expand' : 'Click to collapse'}
                            </span>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-2 sm:pl-4">
                            {group.journeys.map(journey => {
                              const completionPct = journey.metrics.totalEnrolled > 0
                                ? Math.round((journey.metrics.completed / journey.metrics.totalEnrolled) * 100)
                                : 0;
                              return (
                                <Card 
                                  key={journey.id} 
                                  onClick={() => setSelectedJourney(journey)}
                                  className="group bg-white border border-slate-200/80 rounded-xl shadow-sm hover:shadow-md transition-all cursor-pointer hover:border-[#095c7b]/50 flex flex-col justify-between overflow-hidden"
                                >
                                  <CardHeader className="bg-slate-50/60 border-b border-slate-200/80 px-5 py-3.5 flex flex-row items-center justify-between">
                                    <div className="min-w-0 pr-2">
                                      <CardTitle className="text-base font-bold text-slate-900 group-hover:text-[#095c7b] transition-colors truncate">
                                        {journey.name}
                                      </CardTitle>
                                      <div className="flex items-center gap-2 mt-1">
                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                          journey.status === 'active'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-slate-100 text-slate-600 border-slate-200'
                                        }`}>
                                          {journey.status === 'active' && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                                          )}
                                          {journey.status}
                                        </span>
                                        <span className="text-[11px] text-slate-400 font-medium">Click to inspect leads &rarr;</span>
                                      </div>
                                    </div>
                                    <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0 group-hover:bg-[#095c7b] group-hover:text-white transition-colors">
                                      <BarChart3 className="h-4 w-4" aria-hidden="true" />
                                    </div>
                                  </CardHeader>
                                  <CardContent className="p-5 space-y-4">
                                    <div className="grid grid-cols-4 gap-2.5 text-center text-xs">
                                      <div className="bg-slate-50/80 border border-slate-200/70 p-2.5 rounded-lg">
                                        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">Enrolled</span>
                                        <span className="font-bold text-slate-900 text-base tabular-nums mt-0.5 block">{journey.metrics.totalEnrolled}</span>
                                      </div>
                                      <div className="bg-blue-50/50 border border-blue-200/60 p-2.5 rounded-lg">
                                        <span className="text-[10px] uppercase font-bold tracking-wider text-blue-600 block">Active</span>
                                        <span className="font-bold text-blue-700 text-base tabular-nums mt-0.5 block">{journey.metrics.active}</span>
                                      </div>
                                      <div className="bg-emerald-50/60 border border-emerald-200/60 p-2.5 rounded-lg">
                                        <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-600 block">Done</span>
                                        <span className="font-bold text-emerald-700 text-base tabular-nums mt-0.5 block">{journey.metrics.completed}</span>
                                      </div>
                                      <div className="bg-rose-50/60 border border-rose-200/60 p-2.5 rounded-lg">
                                        <span className="text-[10px] uppercase font-bold tracking-wider text-rose-600 block">Clicks</span>
                                        <span className="font-bold text-rose-700 text-base tabular-nums mt-0.5 block">{journey.metrics.interactions}</span>
                                      </div>
                                    </div>

                                    {/* Visual Completion Progress Bar */}
                                    <div className="space-y-1.5 pt-1">
                                      <div className="flex justify-between text-[11px] text-slate-600 font-semibold">
                                        <span>Sequence Completion Rate</span>
                                        <span className="tabular-nums text-emerald-700">{completionPct}%</span>
                                      </div>
                                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                                        <div 
                                          className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                                          style={{ width: `${completionPct}%` }}
                                        />
                                      </div>
                                    </div>
                                  </CardContent>
                                </Card>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
