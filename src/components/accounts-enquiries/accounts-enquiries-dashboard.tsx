'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { AccountsEnquiry } from '@/lib/accounts-enquiry-types';
import {
  ENQUIRY_TYPE_LABELS,
  getStatusMetadata,
  STATUS_METADATA_MAP,
} from '@/lib/accounts-enquiry-helper';
import { LogEnquiryDialog } from './log-enquiry-dialog';
import { EnquiryDetailDrawer } from './enquiry-detail-drawer';
import { WeeklyReportPanel } from './weekly-report-panel';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';

export function AccountsEnquiriesDashboard() {
  const { toast } = useToast();
  const [enquiries, setEnquiries] = useState<AccountsEnquiry[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [franchiseeFilter, setFranchiseeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [colorFilter, setColorFilter] = useState('all');

  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [selectedEnquiry, setSelectedEnquiry] = useState<AccountsEnquiry | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const loadEnquiries = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts-enquiries');
      const data = await res.json();
      if (data.success) {
        setEnquiries(data.enquiries || []);
      }
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to load accounts enquiries',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEnquiries();
  }, []);

  const franchiseeOptions = useMemo(() => {
    const set = new Set<string>();
    enquiries.forEach((e) => {
      if (e.franchisee) set.add(e.franchisee);
    });
    const sorted = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({ value: f, label: f })),
    ];
  }, [enquiries]);

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: 'All Statuses' },
      ...Object.entries(STATUS_METADATA_MAP).map(([value, meta]) => ({
        value,
        label: meta.label,
      })),
    ],
    []
  );

  const ownerOptions = useMemo(
    () => [
      { value: 'all', label: 'All Owners' },
      { value: 'Accounts', label: 'Accounts' },
      { value: 'Sarah', label: 'Sarah' },
      { value: 'Franchisee', label: 'Franchisee' },
    ],
    []
  );

  const colorOptions = useMemo(
    () => [
      { value: 'all', label: 'All Colours' },
      { value: 'green', label: 'Green (Resolved)' },
      { value: 'red', label: 'Red (Cancellation Risk)' },
      { value: 'amber', label: 'Amber (In Progress)' },
    ],
    []
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enquiries.filter((item) => {
      if (franchiseeFilter !== 'all' && item.franchisee !== franchiseeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (ownerFilter !== 'all' && item.owner !== ownerFilter) return false;
      if (colorFilter !== 'all' && item.colorCode !== colorFilter) return false;
      if (q) {
        const hay = `${item.companyName} ${item.franchisee} ${item.netsuiteId || ''} ${item.summary} ${item.contactName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enquiries, searchTerm, franchiseeFilter, statusFilter, ownerFilter, colorFilter]);

  const kpis = useMemo(() => {
    const openAccounts = enquiries.filter(
      (e) => e.owner === 'Accounts' && e.colorCode === 'amber'
    ).length;
    const greenResolved = enquiries.filter((e) => e.colorCode === 'green').length;
    const sarahOrFranchiseeFollowUp = enquiries.filter(
      (e) => e.status === 'sarah_followup' || e.status === 'franchisee_followup'
    ).length;
    const redRiskItems = enquiries.filter((e) => e.colorCode === 'red');
    const redRiskMrr = redRiskItems.reduce(
      (sum, e) => sum + Number(e.monthlySpend || 0),
      0
    );
    return {
      openAccounts,
      greenResolved,
      sarahOrFranchiseeFollowUp,
      redRiskCount: redRiskItems.length,
      redRiskMrr,
    };
  }, [enquiries]);

  const handleUpdated = (updated: AccountsEnquiry) => {
    setEnquiries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setSelectedEnquiry(updated);
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border p-4 shadow-sm">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900">
            Accounts Enquiries &amp; Fuel Surcharge Dashboard
          </h1>
          <p className="text-xs md:text-sm text-slate-600 mt-0.5">
            Accounts makes one offer, then Sarah owns every exception.{' '}
            <span className="text-emerald-700 font-medium">Green = resolved</span>,{' '}
            <span className="text-rose-700 font-medium">Red = cancellation risk</span>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadEnquiries} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setLogDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-1.5" />
            Log Enquiry
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              Open (Accounts)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{kpis.openAccounts}</div>
            <p className="text-xs text-slate-500">Explaining or awaiting &ldquo;Yes&rdquo;</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-emerald-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-emerald-700 uppercase flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Resolved (Green)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{kpis.greenResolved}</div>
            <p className="text-xs text-slate-500">Full rate, 22.8% applied, or saved</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-amber-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-amber-700 uppercase">
              Sarah / Franchisee Follow-up
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              {kpis.sarahOrFranchiseeFollowUp}
            </div>
            <p className="text-xs text-slate-500">3 attempts or next-service ask</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-rose-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-rose-700 uppercase flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
              Cancellation Risk (Red)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-700">{kpis.redRiskCount}</div>
            <p className="text-xs text-slate-500">
              ${kpis.redRiskMrr.toFixed(2)}/mo at risk
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="enquiries" className="space-y-4">
        <TabsList className="bg-white border">
          <TabsTrigger value="enquiries">Enquiries Log ({filtered.length})</TabsTrigger>
          <TabsTrigger value="weekly-report">Weekly Report</TabsTrigger>
        </TabsList>

        <TabsContent value="enquiries" className="space-y-4">
          {/* Filter Bar */}
          <Card className="bg-white">
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search customer, NS ID, notes..."
                    className="pl-9"
                  />
                </div>
                <SearchableSelect
                  value={franchiseeFilter}
                  onValueChange={setFranchiseeFilter}
                  options={franchiseeOptions}
                  placeholder="Franchisee"
                />
                <SearchableSelect
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={statusOptions}
                  placeholder="Status"
                />
                <SearchableSelect
                  value={ownerFilter}
                  onValueChange={setOwnerFilter}
                  options={ownerOptions}
                  placeholder="Owner"
                />
                <SearchableSelect
                  value={colorFilter}
                  onValueChange={setColorFilter}
                  options={colorOptions}
                  placeholder="Colour Code"
                />
              </div>
            </CardContent>
          </Card>

          {/* Enquiries Table */}
          <Card className="bg-white overflow-hidden">
            <CardContent className="p-0">
              {loading ? (
                <div className="py-16 flex justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500">
                  No enquiries match the current filters.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">Customer</th>
                        <th className="px-4 py-3 text-left">Franchisee</th>
                        <th className="px-4 py-3 text-left">Channel / Type</th>
                        <th className="px-4 py-3 text-left">Monthly Spend</th>
                        <th className="px-4 py-3 text-left">Owner</th>
                        <th className="px-4 py-3 text-left">Status (Colour)</th>
                        <th className="px-4 py-3 text-left">Logged</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {filtered.map((item) => {
                        const meta = getStatusMetadata(
                          item.status,
                          item.sarahFollowUpAttempts?.length || 0
                        );
                        return (
                          <tr
                            key={item.id}
                            onClick={() => {
                              setSelectedEnquiry(item);
                              setDrawerOpen(true);
                            }}
                            className={`cursor-pointer hover:bg-slate-100/70 transition-colors ${meta.rowClass}`}
                          >
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">
                                {item.companyName}
                              </div>
                              <div className="text-xs text-slate-500 truncate max-w-[220px]">
                                {item.summary}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-700">{item.franchisee}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                                {item.channel === 'phone' ? (
                                  <Phone className="h-3.5 w-3.5 text-slate-500" />
                                ) : (
                                  <Mail className="h-3.5 w-3.5 text-slate-500" />
                                )}
                                {ENQUIRY_TYPE_LABELS[item.enquiryType]}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="font-medium">
                                ${Number(item.monthlySpend || 0).toFixed(0)}/mo
                              </span>
                              {item.isHighValue500Plus && (
                                <Badge variant="destructive" className="ml-1.5 text-[10px]">
                                  $500+
                                </Badge>
                              )}
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-800">
                              {meta.owner}
                            </td>
                            <td className="px-4 py-3">
                              <Badge className={meta.badgeClass}>{meta.label}</Badge>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500">
                              {new Date(item.createdAt).toLocaleDateString('en-AU')}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEnquiry(item);
                                  setDrawerOpen(true);
                                }}
                              >
                                Manage
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="weekly-report">
          <WeeklyReportPanel />
        </TabsContent>
      </Tabs>

      <LogEnquiryDialog
        open={logDialogOpen}
        onOpenChange={setLogDialogOpen}
        onCreated={(created) => {
          setEnquiries((prev) => [created, ...prev]);
          setSelectedEnquiry(created);
          setDrawerOpen(true);
        }}
      />

      <EnquiryDetailDrawer
        enquiry={selectedEnquiry}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onUpdated={handleUpdated}
      />
    </div>
  );
}
