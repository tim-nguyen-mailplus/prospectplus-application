'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Lock, LockOpen, ShieldAlert } from 'lucide-react';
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
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { isHistoricalLockedBillingMonth } from '@/lib/customer-invoicing-utils';

export interface PeriodLockPolicyState {
  lockedUpToMonth: string;
  unlockedOverrides: string[];
  cutoffDayOfMonth: number;
  autoLockEnabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

interface InvoicePeriodLockBarProps {
  selectedMonth: string;
  selectedMonthLabel: string;
  onPolicyChange?: (policy: PeriodLockPolicyState) => void;
}

const MANAGER_ROLES = new Set([
  'superadmin',
  'super admin',
  'super user',
  'admin',
  'finance',
  'finance manager',
  'finanace manager',
]);

export function InvoicePeriodLockBar({
  selectedMonth,
  selectedMonthLabel,
  onPolicyChange,
}: InvoicePeriodLockBarProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [policy, setPolicy] = useState<PeriodLockPolicyState | null>(null);
  const [nextAutoLockDate, setNextAutoLockDate] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);

  const roleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();
  const canManage = isSuperAdmin || MANAGER_ROLES.has(roleLower);

  const loadPolicy = useCallback(async () => {
    try {
      const res = await fetch('/api/invoices/period-lock');
      const data = await res.json();
      if (res.ok && data?.success && data.policy) {
        setPolicy(data.policy);
        setNextAutoLockDate(data.nextAutoLockDate || '');
        onPolicyChange?.(data.policy);
      }
    } catch {
      // Non-fatal
    }
  }, [onPolicyChange]);

  useEffect(() => {
    loadPolicy();
  }, [loadPolicy]);

  const isSelectedLocked = isHistoricalLockedBillingMonth(
    selectedMonth,
    policy?.lockedUpToMonth,
    policy?.unlockedOverrides
  );

  const handleLockMonth = async () => {
    if (!user?.uid || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices/period-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'lock_month',
          targetMonth: selectedMonth,
          requestorUid: user.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data?.message || 'Failed to lock period.');
      setPolicy(data.policy);
      onPolicyChange?.(data.policy);
      setLockConfirmOpen(false);
      toast({
        title: `Period ${selectedMonthLabel} Locked`,
        description: data.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Period Lock Failed',
        description: err?.message || 'Could not lock billing period.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockMonth = async () => {
    if (!user?.uid || busy) return;
    if (unlockReason.trim().length < 5) {
      toast({
        variant: 'destructive',
        title: 'Reason Required',
        description: 'Please enter at least 5 characters explaining why this period is being unlocked.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/invoices/period-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unlock_month',
          targetMonth: selectedMonth,
          reason: unlockReason.trim(),
          requestorUid: user.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data?.message || 'Failed to unlock period.');
      setPolicy(data.policy);
      onPolicyChange?.(data.policy);
      setUnlockDialogOpen(false);
      setUnlockReason('');
      toast({
        title: `Period ${selectedMonthLabel} Unlocked`,
        description: data.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Unlock Failed',
        description: err?.message || 'Could not unlock billing period.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCutoffChange = async (newDay: number) => {
    if (!user?.uid || busy || !policy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/invoices/period-lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_policy',
          cutoffDayOfMonth: newDay,
          autoLockEnabled: policy.autoLockEnabled,
          requestorUid: user.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data?.message || 'Failed to update cutoff.');
      setPolicy(data.policy);
      onPolicyChange?.(data.policy);
      toast({ title: 'Auto-Lock Cutoff Updated', description: data.message });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err?.message || 'Could not update cutoff day.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!policy && !isSelectedLocked) return null;

  return (
    <>
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {isSelectedLocked ? (
            <Badge
              variant="outline"
              className="bg-rose-50 text-rose-800 border-rose-200 font-semibold gap-1.5 px-2.5 py-1"
            >
              <Lock className="h-3.5 w-3.5" />
              {selectedMonthLabel} Closed &amp; Hard-Locked
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold gap-1.5 px-2.5 py-1"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {selectedMonthLabel} Open for Invoicing
            </Badge>
          )}

          <span className="text-slate-600">
            {isSelectedLocked
              ? 'No edits or new invoices are permitted for this closed period. Use Credit Memos for adjustments.'
              : `Auto-locks on day ${policy?.cutoffDayOfMonth || 10} of the following month${
                  nextAutoLockDate ? ` (next cutoff: ${nextAutoLockDate})` : ''
                }.`}
          </span>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span>Auto-lock day:</span>
              <select
                aria-label="Monthly auto-lock cutoff day"
                value={policy?.cutoffDayOfMonth || 10}
                disabled={busy}
                onChange={(e) => handleCutoffChange(Number(e.target.value))}
                className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-800 tabular-nums"
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>

            {!isSelectedLocked ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setLockConfirmOpen(true)}
                className="h-7 text-xs font-semibold border-rose-200 text-rose-700 hover:bg-rose-50 gap-1.5"
              >
                <Lock className="h-3 w-3" />
                Lock {selectedMonthLabel} Now
              </Button>
            ) : (
              isSuperAdmin && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setUnlockDialogOpen(true)}
                  className="h-7 text-xs font-semibold border-amber-300 text-amber-800 hover:bg-amber-50 gap-1.5"
                >
                  <LockOpen className="h-3 w-3" />
                  Emergency Unlock
                </Button>
              )
            )}
          </div>
        )}
      </div>

      {/* Confirm Lock Dialog */}
      <Dialog open={lockConfirmOpen} onOpenChange={setLockConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lock {selectedMonthLabel} Invoices?</DialogTitle>
            <DialogDescription>
              Closing {selectedMonthLabel} will hard-lock all existing invoices for that month and
              block creating any new invoices for {selectedMonthLabel}. Only a Superadmin can
              emergency-unlock a closed period.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLockConfirmOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              onClick={handleLockMonth}
              disabled={busy}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {busy ? 'Locking...' : `Lock ${selectedMonthLabel}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Superadmin Emergency Unlock Dialog */}
      <Dialog open={unlockDialogOpen} onOpenChange={setUnlockDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              Emergency Unlock: {selectedMonthLabel}
            </DialogTitle>
            <DialogDescription>
              Reopening a closed billing period is audited. Provide a clear reason for the finance
              audit log.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={unlockReason}
            onChange={(e) => setUnlockReason(e.target.value)}
            placeholder="Reason for reopening period (e.g. Late customer PO adjustment)"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setUnlockDialogOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              onClick={handleUnlockMonth}
              disabled={busy || unlockReason.trim().length < 5}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              {busy ? 'Unlocking...' : 'Confirm Emergency Unlock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
