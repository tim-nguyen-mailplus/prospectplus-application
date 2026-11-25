'use client';

import React, { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { DebtAccount, DebtAssignedUser, DebtDistributionStrategy } from '@/lib/debt-management-types';
import { Users, Shuffle, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface SplitWorkloadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unassignedAccounts: DebtAccount[];
  selectedAccounts?: DebtAccount[];
  teamMembers: DebtAssignedUser[];
  onSuccess: () => void;
  currentUser?: { name?: string; email?: string; uid?: string };
}

export function SplitWorkloadDialog({
  open,
  onOpenChange,
  unassignedAccounts,
  selectedAccounts = [],
  teamMembers,
  onSuccess,
  currentUser,
}: SplitWorkloadDialogProps) {
  const { toast } = useToast();
  const [selectedUserUids, setSelectedUserUids] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [distributionMode, setDistributionMode] = useState<'selected' | 'all_unassigned'>('all_unassigned');
  const [strategy, setStrategy] = useState<DebtDistributionStrategy>('weighted_balance');

  // Initialize selected members with all available team members on open
  React.useEffect(() => {
    if (open && teamMembers.length > 0 && selectedUserUids.length === 0) {
      setSelectedUserUids(teamMembers.map((m) => m.uid));
    }
    if (selectedAccounts.length > 0) {
      setDistributionMode('selected');
    } else {
      setDistributionMode('all_unassigned');
    }
  }, [open, teamMembers, selectedAccounts]);

  const targetAccounts = useMemo(() => {
    if (distributionMode === 'selected' && selectedAccounts.length > 0) {
      return selectedAccounts;
    }
    return unassignedAccounts;
  }, [distributionMode, selectedAccounts, unassignedAccounts]);

  const totalBalance = useMemo(() => {
    return targetAccounts.reduce((sum, acc) => sum + acc.totalOverdueBalance, 0);
  }, [targetAccounts]);

  const selectedTeamMembers = useMemo(() => {
    return teamMembers.filter((m) => selectedUserUids.includes(m.uid));
  }, [teamMembers, selectedUserUids]);

  const accountsPerCollector = useMemo(() => {
    if (!selectedTeamMembers.length || !targetAccounts.length) return 0;
    return (targetAccounts.length / selectedTeamMembers.length).toFixed(1);
  }, [targetAccounts.length, selectedTeamMembers.length]);

  const toggleUser = (uid: string) => {
    setSelectedUserUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const selectAll = () => {
    setSelectedUserUids(teamMembers.map((m) => m.uid));
  };

  const deselectAll = () => {
    setSelectedUserUids([]);
  };

  const handleDistribute = async () => {
    if (!selectedTeamMembers.length) {
      toast({
        title: 'No collectors selected',
        description: 'Please select at least one team member to distribute accounts to.',
        variant: 'destructive',
      });
      return;
    }

    if (!targetAccounts.length) {
      toast({
        title: 'No accounts to distribute',
        description: 'There are no eligible overdue accounts to distribute.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Finance Manager',
          'x-user-email': currentUser?.email || 'finance@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'assign_even_split',
          strategy,
          companyIds: targetAccounts.map((a) => a.companyId),
          teamMembers: selectedTeamMembers.map((m) => ({
            uid: m.uid,
            name: m.name,
            email: m.email,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to distribute accounts.');
      }

      toast({
        title: 'Workload Distributed Evenly',
        description: data.message || `Successfully distributed ${targetAccounts.length} accounts.`,
      });

      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Distribution Failed',
        description: err.message || 'Could not complete round-robin split.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-white border border-slate-200 shadow-xl rounded-xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <Shuffle className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold text-slate-900">
                Evenly Distribute Debt Workload
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-0.5">
                Round-robin balanced allocation across selected team members
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Workload Scope Selector */}
          {selectedAccounts.length > 0 && (
            <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg text-xs font-medium">
              <button
                type="button"
                onClick={() => setDistributionMode('selected')}
                className={`flex-1 py-1.5 px-3 rounded-md transition-all ${
                  distributionMode === 'selected'
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Selected Accounts ({selectedAccounts.length})
              </button>
              <button
                type="button"
                onClick={() => setDistributionMode('all_unassigned')}
                className={`flex-1 py-1.5 px-3 rounded-md transition-all ${
                  distributionMode === 'all_unassigned'
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Unassigned ({unassignedAccounts.length})
              </button>
            </div>
          )}

          {/* Distribution Strategy Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Balancing Strategy
            </Label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'weighted_balance', label: 'Quota ($ Balance)' },
                { id: 'weighted_invoices', label: 'Quota (Invoices)' },
                { id: 'even_count', label: 'Even Count' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStrategy(opt.id as DebtDistributionStrategy)}
                  className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-all ${
                    strategy === opt.id
                      ? 'border-[#095c7b] bg-[#095c7b] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Allocation Metric Summary Box */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex justify-between items-center">
            <div>
              <div className="text-xs text-slate-500 font-medium">Accounts to Distribute</div>
              <div className="text-2xl font-black text-slate-900 mt-0.5">
                {targetAccounts.length}
                <span className="text-xs font-semibold text-slate-500 ml-1.5">
                  (${totalBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500 font-medium">Target per Collector</div>
              <div className="text-2xl font-black text-[#095c7b] mt-0.5">
                ~{accountsPerCollector}
                <span className="text-xs font-semibold text-slate-500 ml-1">accs</span>
              </div>
            </div>
          </div>

          {/* Team Member Multi-select */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Participating Debt Collectors ({selectedTeamMembers.length}/{teamMembers.length})
              </Label>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-[#095c7b] hover:underline font-semibold"
                >
                  Select All
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={deselectAll}
                  className="text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 border border-slate-200 rounded-lg p-2 bg-white">
              {teamMembers.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">
                  No staff members available.
                </div>
              ) : (
                teamMembers.map((member) => {
                  const isChecked = selectedUserUids.includes(member.uid);
                  return (
                    <div
                      key={member.uid}
                      onClick={() => toggleUser(member.uid)}
                      className={`flex items-center justify-between p-2 rounded-md cursor-pointer transition-colors text-xs ${
                        isChecked ? 'bg-[#095c7b]/5 border border-[#095c7b]/30' : 'hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleUser(member.uid)}
                          id={`user-${member.uid}`}
                          className="data-[state=checked]:bg-[#095c7b] data-[state=checked]:border-[#095c7b]"
                        />
                        <div>
                          <div className="font-semibold text-slate-800">{member.name}</div>
                          <div className="text-[11px] text-slate-400">{member.email}</div>
                        </div>
                      </div>
                      {isChecked && (
                        <Badge variant="outline" className="text-[10px] bg-white text-[#095c7b] border-[#095c7b]/30">
                          Active Pool
                        </Badge>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleDistribute}
            disabled={isSubmitting || !selectedTeamMembers.length || !targetAccounts.length}
            className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs gap-1.5 font-bold shadow-sm"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Distributing Workload...
              </>
            ) : (
              <>
                <Shuffle className="w-3.5 h-3.5" />
                Distribute Evenly ({targetAccounts.length} Accounts)
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
