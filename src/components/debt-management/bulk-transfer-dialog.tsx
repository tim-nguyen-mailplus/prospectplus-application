'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  CollectorAvailabilityStatus,
  DebtAccount,
  DebtDistributionStrategy,
  formatCurrencyRounded,
} from '@/lib/debt-management-types';
import {
  CollectorWorkloadSummary,
  filterAccountsForTransfer,
  TransferPortfolioScope,
} from '@/lib/debt-management/allocation-engine';
import { ArrowRightLeft, Loader2, Plane, UserX } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface BulkTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceCollector: CollectorWorkloadSummary | null;
  collectors: CollectorWorkloadSummary[];
  accounts: DebtAccount[];
  currentUser?: { uid?: string; name?: string; email?: string };
  onSuccess: () => void;
}

export function BulkTransferDialog({
  open,
  onOpenChange,
  sourceCollector,
  collectors,
  accounts,
  currentUser,
  onSuccess,
}: BulkTransferDialogProps) {
  const { toast } = useToast();
  const [scenario, setScenario] = useState<'annual_leave' | 'offboarding' | 'rebalance'>(
    'annual_leave'
  );
  const [scope, setScope] = useState<TransferPortfolioScope>('all');
  const [destinationType, setDestinationType] = useState<'split_by_quota' | 'single' | 'unassigned'>(
    'split_by_quota'
  );
  const [toUid, setToUid] = useState<string>('');
  const [strategy, setStrategy] = useState<DebtDistributionStrategy>('weighted_balance');
  const [tagAsCover, setTagAsCover] = useState<boolean>(true);
  const [markStatus, setMarkStatus] = useState<boolean>(true);
  const [reason, setReason] = useState<string>('Annual Leave Cover');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && sourceCollector) {
      setScenario('annual_leave');
      setScope('all');
      setDestinationType('split_by_quota');
      setToUid('');
      setStrategy('weighted_balance');
      setTagAsCover(true);
      setMarkStatus(true);
      setReason('Annual Leave Cover');
    }
  }, [open, sourceCollector]);

  const handleScenarioChange = (next: 'annual_leave' | 'offboarding' | 'rebalance') => {
    setScenario(next);
    if (next === 'annual_leave') {
      setTagAsCover(true);
      setMarkStatus(true);
      setReason('Annual Leave Cover');
    } else if (next === 'offboarding') {
      setTagAsCover(false);
      setMarkStatus(true);
      setScope('all');
      setReason('Staff Offboarding');
    } else {
      setTagAsCover(false);
      setMarkStatus(false);
      setReason('Workload Rebalance');
    }
  };

  const matchingAccounts = useMemo(() => {
    if (!sourceCollector) return [];
    return filterAccountsForTransfer(accounts, sourceCollector.uid, scope);
  }, [accounts, sourceCollector, scope]);

  const matchingInvoices = useMemo(
    () => matchingAccounts.reduce((s, a) => s + (a.overdueInvoicesCount || 0), 0),
    [matchingAccounts]
  );
  const matchingBalance = useMemo(
    () => matchingAccounts.reduce((s, a) => s + (a.totalOverdueBalance || 0), 0),
    [matchingAccounts]
  );

  const activeOtherCollectors = useMemo(() => {
    if (!sourceCollector) return [];
    return collectors.filter(
      (c) => c.uid !== sourceCollector.uid && c.status === 'active'
    );
  }, [collectors, sourceCollector]);

  const handleSubmit = async () => {
    if (!sourceCollector) return;
    if (destinationType === 'single' && !toUid) {
      toast({
        title: 'Select Destination Collector',
        description: 'Please choose which team member should receive these accounts.',
        variant: 'destructive',
      });
      return;
    }

    const toMember = collectors.find((c) => c.uid === toUid);
    const markAsStatus: CollectorAvailabilityStatus | null = markStatus
      ? scenario === 'offboarding'
        ? 'offboarded'
        : scenario === 'annual_leave'
          ? 'on_leave'
          : null
      : null;

    setSubmitting(true);
    try {
      const res = await fetch('/api/debt-management/allocations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': currentUser?.uid || '',
          'x-user-name': currentUser?.name || '',
          'x-user-email': currentUser?.email || '',
        },
        body: JSON.stringify({
          action: 'transfer_portfolio',
          userUid: currentUser?.uid,
          fromUid: sourceCollector.uid,
          fromName: sourceCollector.name,
          scope,
          destinationType,
          toUser:
            destinationType === 'single' && toMember
              ? { uid: toMember.uid, name: toMember.name, email: toMember.email }
              : null,
          strategy,
          markAsStatus,
          tagAsCover: scenario === 'annual_leave' && tagAsCover,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Transfer failed.');
      }
      toast({
        title: 'Portfolio Transferred',
        description: data.message,
      });
      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Transfer Failed',
        description: err.message || 'Could not transfer accounts.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!sourceCollector) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] bg-white max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg text-[#1A3D33]">
            <ArrowRightLeft className="w-5 h-5 text-[#095c7b]" />
            Transfer Portfolio — {sourceCollector.name}
          </DialogTitle>
          <DialogDescription>
            Move customers and their overdue invoices for leave cover, staff offboarding, or workload rebalancing.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-xs">
          {/* Scenario Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Scenario</Label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleScenarioChange('annual_leave')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  scenario === 'annual_leave'
                    ? 'border-[#095c7b] bg-[#095c7b]/5 text-[#095c7b]'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <Plane className="w-3.5 h-3.5" />
                  Annual Leave
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Temporary cover & restore</div>
              </button>

              <button
                type="button"
                onClick={() => handleScenarioChange('offboarding')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  scenario === 'offboarding'
                    ? 'border-rose-600 bg-rose-50 text-rose-800'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <UserX className="w-3.5 h-3.5" />
                  Staff Quit / Offboard
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Permanent handover</div>
              </button>

              <button
                type="button"
                onClick={() => handleScenarioChange('rebalance')}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  scenario === 'rebalance'
                    ? 'border-[#095c7b] bg-[#095c7b]/5 text-[#095c7b]'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Rebalance Load
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Keep collector active</div>
              </button>
            </div>
          </div>

          {/* Scope */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Accounts to Transfer</Label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'all', label: 'All Accounts' },
                { id: 'urgent_60_plus', label: '60+ Days Critical' },
                { id: 'callbacks_and_promises', label: 'Callbacks & Promises' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id as TransferPortfolioScope)}
                  className={`px-3 py-2 rounded-md border text-xs font-semibold transition-all ${
                    scope === opt.id
                      ? 'border-[#095c7b] bg-[#095c7b] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Impact Preview */}
          <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
            <div>
              <div className="text-[11px] text-slate-500 font-medium">Customers Moving</div>
              <div className="text-lg font-bold text-slate-900">{matchingAccounts.length}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 font-medium">Invoices Included</div>
              <div className="text-lg font-bold text-[#095c7b]">{matchingInvoices}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 font-medium">Overdue Value</div>
              <div className="text-lg font-bold text-slate-900">
                {formatCurrencyRounded(matchingBalance)}
              </div>
            </div>
          </div>

          {/* Destination */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Transfer Destination</Label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setDestinationType('split_by_quota')}
                className={`px-3 py-2 rounded-md border text-xs font-semibold ${
                  destinationType === 'split_by_quota'
                    ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                Split by Quota ({activeOtherCollectors.length})
              </button>
              <button
                type="button"
                onClick={() => setDestinationType('single')}
                className={`px-3 py-2 rounded-md border text-xs font-semibold ${
                  destinationType === 'single'
                    ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                Single Replacement
              </button>
              <button
                type="button"
                onClick={() => setDestinationType('unassigned')}
                className={`px-3 py-2 rounded-md border text-xs font-semibold ${
                  destinationType === 'unassigned'
                    ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                Move to Unassigned
              </button>
            </div>

            {destinationType === 'single' && (
              <SearchableSelect
                value={toUid}
                onValueChange={setToUid}
                placeholder="Select destination collector..."
                searchPlaceholder="Search collector..."
                options={activeOtherCollectors.map((c) => ({
                  value: c.uid,
                  label: c.name,
                  sublabel: `${c.customerCount} customers · ${c.invoiceCount} invoices`,
                }))}
              />
            )}

            {destinationType === 'split_by_quota' && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                {[
                  { id: 'weighted_balance', label: 'Balance by $ Quota' },
                  { id: 'weighted_invoices', label: 'Balance by Invoices' },
                  { id: 'even_count', label: 'Even Customer Count' },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStrategy(s.id as DebtDistributionStrategy)}
                    className={`px-2.5 py-1.5 rounded border text-[11px] font-medium ${
                      strategy === s.id
                        ? 'border-[#095c7b] bg-[#095c7b] text-white'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Options */}
          <div className="space-y-2 pt-1">
            {scenario !== 'rebalance' && (
              <label className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={markStatus}
                  onCheckedChange={(v) => setMarkStatus(Boolean(v))}
                />
                <span className="text-xs text-slate-700">
                  Mark <strong>{sourceCollector.name}</strong> as{' '}
                  <strong>{scenario === 'offboarding' ? 'Offboarded' : 'On Leave'}</strong>{' '}
                  (excludes from future auto-splits)
                </span>
              </label>
            )}

            {scenario === 'annual_leave' && destinationType !== 'unassigned' && (
              <label className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={tagAsCover}
                  onCheckedChange={(v) => setTagAsCover(Boolean(v))}
                />
                <span className="text-xs text-slate-700">
                  Tag as <strong>Temporary Cover</strong> (enables 1-click Restore when they return)
                </span>
              </label>
            )}

            <div className="space-y-1 pt-1">
              <Label className="text-xs font-semibold text-slate-700">Audit Log Reason</Label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Annual leave Nov 26 - Dec 5"
                className="h-8 text-xs"
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
          >
            {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Transfer {matchingAccounts.length} Customer(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
