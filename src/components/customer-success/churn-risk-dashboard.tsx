'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { FullScreenLoader } from '@/components/ui/loader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import { invokeAiFlow } from '@/lib/ai-client';
import type {
  ChurnPlaybookActionType,
  ChurnSignalSnapshot,
  SavePlaybookRecommendation,
} from '@/lib/churn-risk-types';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Copy,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  UserCheck,
} from 'lucide-react';

interface FilterState {
  franchisee: string;
  riskTier: string;
  search: string;
}

const INITIAL_FILTERS: FilterState = {
  franchisee: 'all',
  riskTier: 'all',
  search: '',
};

const OFFER_LABELS: Record<string, string> = {
  rate_review: 'Rate Review',
  shipmate_trial: 'Offer ShipMate Trial',
  localmile_trial: 'Offer LocalMile Trial',
  am_escalation: 'Escalate to Account Manager',
  service_recovery_call: 'Service Recovery Call',
};

function getRiskBadgeClass(tier: string) {
  switch (tier) {
    case 'Critical':
      return 'bg-red-100 text-red-800 border-red-200';
    case 'High':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Medium':
      return 'bg-yellow-50 text-yellow-800 border-yellow-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function ChurnRiskDashboard() {
  const { loading: authLoading } = useAuth();
  const { canView } = usePermissions();
  const { toast } = useToast();

  const hasAccess = canView('churnRiskWarning') || canView('cancellationReporting');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<FilterState>(INITIAL_FILTERS);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [items, setItems] = useState<ChurnSignalSnapshot[]>([]);
  const [franchisees, setFranchisees] = useState<string[]>([]);
  const [kpis, setKpis] = useState({
    totalAtRisk: 0,
    criticalCount: 0,
    highCount: 0,
    mrrAtRisk: 0,
    actionedCount: 0,
  });
  const [diagnostics, setDiagnostics] = useState<{
    companiesLoaded: number;
    packagesScanned: number;
    ticketsLoaded: number;
    invoicesLoaded: number;
    packagesError?: string | null;
    ticketsError?: string | null;
    invoicesError?: string | null;
  } | null>(null);

  // Playbook modal state
  const [selectedAccount, setSelectedAccount] = useState<ChurnSignalSnapshot | null>(null);
  const [playbook, setPlaybook] = useState<SavePlaybookRecommendation | null>(null);
  const [generatingPlaybook, setGeneratingPlaybook] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  const fetchChurnRisk = useCallback(
    async (filters: FilterState, isInitial = false) => {
      if (isInitial) setInitialLoading(true);
      else setRefreshing(true);

      try {
        const params = new URLSearchParams();
        if (filters.franchisee !== 'all') params.set('franchisee', filters.franchisee);
        if (filters.riskTier !== 'all') params.set('riskTier', filters.riskTier);
        if (filters.search.trim()) params.set('search', filters.search.trim());

        const res = await authFetch(`/api/customer-success/churn-risk?${params.toString()}`);
        if (!res.ok) {
          throw new Error('Failed to load churn-risk signals.');
        }
        const data = await res.json();
        setItems(data.items || []);
        setKpis(
          data.kpis || {
            totalAtRisk: 0,
            criticalCount: 0,
            highCount: 0,
            mrrAtRisk: 0,
            actionedCount: 0,
          }
        );
        if (Array.isArray(data.franchisees)) {
          setFranchisees(data.franchisees);
        }
        if (data.diagnostics) {
          setDiagnostics(data.diagnostics);
        }
      } catch (err: any) {
        toast({
          title: 'Error loading churn-risk queue',
          description: err?.message || 'Unexpected error.',
          variant: 'destructive',
        });
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (!authLoading && hasAccess) {
      void fetchChurnRisk(appliedFilters, true);
    } else if (!authLoading) {
      setInitialLoading(false);
    }
  }, [authLoading, hasAccess]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleApplyFilters = () => {
    const next = applyFilters();
    void fetchChurnRisk(next, false);
  };

  const handleResetFilters = () => {
    const next = resetFilters();
    void fetchChurnRisk(next, false);
  };

  const franchiseeOptions: SearchableSelectOption[] = useMemo(() => {
    const sorted = [...franchisees].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({ value: f, label: f })),
    ];
  }, [franchisees]);

  const riskTierOptions: SearchableSelectOption[] = useMemo(
    () => [
      { value: 'all', label: 'All Risk Tiers' },
      { value: 'Critical', label: 'Critical (70+)' },
      { value: 'High', label: 'High (45–69)' },
      { value: 'Medium', label: 'Medium (25–44)' },
    ],
    []
  );

  const handleOpenPlaybook = async (account: ChurnSignalSnapshot) => {
    setSelectedAccount(account);
    setPlaybook(null);
    setGeneratingPlaybook(true);
    try {
      const res = await invokeAiFlow<{ playbook: SavePlaybookRecommendation; error?: string }>(
        'assessChurnRisk',
        {
          companyId: account.companyId,
          companyName: account.companyName,
          franchisee: account.franchisee,
          currentMrr: account.currentMrr,
          riskScore: account.riskScore,
          riskTier: account.riskTier,
          signalReasons: account.signalReasons,
          recentScanCount: account.recentScanCount,
          priorScanCount: account.priorScanCount,
          openTicketCount: account.openTicketCount,
          negativeTicketCount: account.negativeTicketCount,
          overdueInvoiceCount: account.overdueInvoiceCount,
          overdueAmount: account.overdueAmount,
          hasShipMate: account.hasShipMate,
          hasLocalMile: account.hasLocalMile,
        }
      );
      setPlaybook(res.playbook);
    } catch (err: any) {
      toast({
        title: 'Could not generate playbook',
        description: err?.message || 'AI playbook generation failed.',
        variant: 'destructive',
      });
    } finally {
      setGeneratingPlaybook(false);
    }
  };

  const handleLogPlaybookAction = async (actionType: ChurnPlaybookActionType) => {
    if (!selectedAccount) return;
    setSavingAction(true);
    try {
      const res = await authFetch('/api/customer-success/churn-risk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: selectedAccount.companyId,
          actionType,
          notes: playbook?.headline || '',
        }),
      });
      if (!res.ok) throw new Error('Failed to log action.');
      const data = await res.json();
      setItems((prev) =>
        prev.map((item) =>
          item.companyId === selectedAccount.companyId
            ? { ...item, lastPlaybookAction: data.lastPlaybookAction }
            : item
        )
      );
      toast({
        title: 'Playbook action logged',
        description: `${OFFER_LABELS[actionType] || actionType} recorded for ${selectedAccount.companyName}.`,
      });
      setSelectedAccount(null);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not log action.',
        variant: 'destructive',
      });
    } finally {
      setSavingAction(false);
    }
  };

  if (authLoading || initialLoading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6">
        <div className="max-w-3xl mx-auto bg-white rounded-xl p-8 text-center shadow-sm">
          <h2 className="text-xl font-semibold text-destructive">Access Denied</h2>
          <p className="text-sm text-muted-foreground mt-2">
            You do not have permission to view Churn-Risk Early Warning.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 py-6 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <PageHeader
          eyebrow={
            <Link href="/customer-success/overview" className="hover:underline">
              Customer Success
            </Link>
          }
          title="Churn-Risk Early Warning & Save Playbooks"
          description="Active accounts showing parcel scan drop-offs, support ticket friction, or overdue invoices before cancellation."
          actions={
            <Button
              asChild
              variant="outline"
              className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
            >
              <Link href="/customer-success/cancellation-reporting">Cancellation Report</Link>
            </Button>
          }
        />

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                At-Risk Accounts
              </div>
              <div className="text-2xl font-semibold text-[#1A3D33] mt-1">{kpis.totalAtRisk}</div>
              <div className="text-xs text-slate-500 mt-1">
                {kpis.criticalCount} Critical · {kpis.highCount} High
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                MRR at Risk
              </div>
              <div className="text-2xl font-semibold text-amber-700 mt-1">
                ${kpis.mrrAtRisk.toLocaleString('en-AU', { maximumFractionDigits: 0 })}
              </div>
              <div className="text-xs text-slate-500 mt-1">Monthly recurring revenue flagged</div>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Critical Priority
              </div>
              <div className="text-2xl font-semibold text-red-700 mt-1">{kpis.criticalCount}</div>
              <div className="text-xs text-slate-500 mt-1">Score 70+ requiring immediate outreach</div>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                Playbooks Actioned
              </div>
              <div className="text-2xl font-semibold text-emerald-700 mt-1">{kpis.actionedCount}</div>
              <div className="text-xs text-slate-500 mt-1">Outreach or escalation logged</div>
            </CardContent>
          </Card>
        </div>

        {/* Staged Filters */}
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="pt-5">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div>
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-500" />
                  Company or Franchisee
                </label>
                <Input
                  value={draftFilters.search}
                  onChange={(e) => updateDraftFilter('search', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, handleApplyFilters)}
                  placeholder="Search account name..."
                  className="bg-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-500" />
                  Franchisee
                </label>
                <SearchableSelect
                  value={draftFilters.franchisee}
                  onValueChange={(v) => updateDraftFilter('franchisee', v)}
                  options={franchiseeOptions}
                  placeholder="All Franchisees"
                  searchPlaceholder="Search franchisee..."
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                  Risk Tier
                </label>
                <SearchableSelect
                  value={draftFilters.riskTier}
                  onValueChange={(v) => updateDraftFilter('riskTier', v)}
                  options={riskTierOptions}
                  placeholder="All Risk Tiers"
                  searchPlaceholder="Search tier..."
                />
              </div>

              <div className="flex justify-start md:justify-end">
                <ApplyFiltersButton
                  onApply={handleApplyFilters}
                  onReset={handleResetFilters}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  isLoading={refreshing}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Ranked At-Risk Table */}
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold text-[#1A3D33] flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-amber-600" />
              Prioritized At-Risk Accounts ({items.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {items.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500 space-y-2">
                <div>No active accounts match the current churn-risk filters.</div>
                {diagnostics && (
                  <div className="text-xs text-slate-400">
                    Scanned {diagnostics.companiesLoaded} companies · {diagnostics.packagesScanned} recent packages · {diagnostics.ticketsLoaded} tickets · {diagnostics.invoicesLoaded} open/overdue invoices
                    {(diagnostics.packagesError || diagnostics.ticketsError || diagnostics.invoicesError) && (
                      <span className="block text-amber-600 mt-1">
                        {[diagnostics.packagesError, diagnostics.ticketsError, diagnostics.invoicesError]
                          .filter(Boolean)
                          .join(' | ')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                      <th className="py-3 pr-4">Company</th>
                      <th className="py-3 pr-4">Risk</th>
                      <th className="py-3 pr-4">MRR</th>
                      <th className="py-3 pr-4">Signals Detected</th>
                      <th className="py-3 pr-4">Last Action</th>
                      <th className="py-3 text-right">Playbook</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((account) => (
                      <tr key={account.companyId} className="hover:bg-slate-50/70">
                        <td className="py-3.5 pr-4">
                          <Link
                            href={`/companies/${account.companyId}`}
                            className="font-medium text-[#095c7b] hover:underline inline-flex items-center gap-1"
                          >
                            {account.companyName}
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                          <div className="text-xs text-slate-500">{account.franchisee}</div>
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap">
                          <Badge className={getRiskBadgeClass(account.riskTier)}>
                            {account.riskTier} ({account.riskScore})
                          </Badge>
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap font-medium text-slate-800">
                          ${account.currentMrr.toFixed(0)}/mo
                        </td>

                        <td className="py-3.5 pr-4">
                          <div className="flex flex-wrap gap-1.5">
                            {account.signalReasons.map((reason, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-slate-100 text-slate-700"
                              >
                                {reason}
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="py-3.5 pr-4 whitespace-nowrap text-xs text-slate-600">
                          {account.lastPlaybookAction ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {OFFER_LABELS[account.lastPlaybookAction.actionType] ||
                                account.lastPlaybookAction.actionType}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not actioned</span>
                          )}
                        </td>

                        <td className="py-3.5 text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            onClick={() => handleOpenPlaybook(account)}
                            className="bg-[#095c7b] hover:bg-[#074a63] text-white"
                          >
                            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                            Save Playbook
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* AI Save Playbook Dialog */}
      <Dialog
        open={Boolean(selectedAccount)}
        onOpenChange={(open) => {
          if (!open) setSelectedAccount(null);
        }}
      >
        <DialogContent className="max-w-2xl bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#1A3D33]">
              <Sparkles className="h-5 w-5 text-[#095c7b]" />
              Save Playbook — {selectedAccount?.companyName}
            </DialogTitle>
            <DialogDescription>
              Risk Score: {selectedAccount?.riskScore}/100 ({selectedAccount?.riskTier}) ·{' '}
              {selectedAccount?.franchisee}
            </DialogDescription>
          </DialogHeader>

          {generatingPlaybook ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
              <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
              Generating tailored retention offer and outreach script...
            </div>
          ) : playbook ? (
            <div className="space-y-4 text-sm">
              <div className="rounded-lg border border-[#095c7b]/20 bg-[#eef6f8] p-4">
                <div className="text-xs font-bold uppercase tracking-wider text-[#095c7b]">
                  Recommended Offer: {OFFER_LABELS[playbook.recommendedOffer] || playbook.recommendedOffer}
                </div>
                <div className="font-semibold text-slate-900 mt-1">{playbook.headline}</div>
                <p className="text-slate-700 mt-1">{playbook.rationale}</p>
              </div>

              <div>
                <h4 className="font-semibold text-slate-800 mb-1.5">Call Talking Points</h4>
                <ul className="list-disc pl-5 space-y-1 text-slate-700">
                  {playbook.talkingPoints.map((tp, idx) => (
                    <li key={idx}>{tp}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Draft Outreach Email
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        `Subject: ${playbook.draftOutreachSubject}\n\n${playbook.draftOutreachBody}`
                      );
                      toast({ title: 'Copied email draft to clipboard' });
                    }}
                  >
                    <Copy className="h-3.5 w-3.5 mr-1" />
                    Copy
                  </Button>
                </div>
                <div className="text-xs font-medium text-slate-800 mb-1">
                  Subject: {playbook.draftOutreachSubject}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700">
                  {playbook.draftOutreachBody}
                </pre>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Unable to load playbook.
            </div>
          )}

          <DialogFooter className="flex-wrap gap-2">
            {playbook && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingAction}
                  onClick={() => handleLogPlaybookAction(playbook.recommendedOffer)}
                >
                  <UserCheck className="h-4 w-4 mr-1.5" />
                  Log Recommended Action
                </Button>
                <Button
                  type="button"
                  disabled={savingAction}
                  className="bg-[#1A3D33] hover:bg-[#2A4E43] text-white"
                  onClick={() => handleLogPlaybookAction('am_escalation')}
                >
                  Escalate to AM
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
