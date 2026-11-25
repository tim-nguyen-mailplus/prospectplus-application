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
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CollectorAvailabilityStatus,
  DebtCollectorTargetConfig,
} from '@/lib/debt-management-types';
import { CollectorWorkloadSummary } from '@/lib/debt-management/allocation-engine';
import { Loader2, Sliders, Sparkles } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface CollectorTargetsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collectors: CollectorWorkloadSummary[];
  currentUser?: { uid?: string; name?: string; email?: string };
  onSuccess: () => void;
}

export function CollectorTargetsDialog({
  open,
  onOpenChange,
  collectors,
  currentUser,
  onSuccess,
}: CollectorTargetsDialogProps) {
  const { toast } = useToast();
  const [drafts, setDrafts] = useState<DebtCollectorTargetConfig[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDrafts(
        collectors.map((c) => ({
          uid: c.uid,
          name: c.name,
          email: c.email,
          status: c.status,
          targetSharePct: c.targetSharePct,
          maxAccounts: c.maxAccounts ?? null,
          maxBalance: c.maxBalance ?? null,
        }))
      );
    }
  }, [open, collectors]);

  const totalActiveShare = useMemo(() => {
    return drafts
      .filter((d) => d.status === 'active')
      .reduce((s, d) => s + Number(d.targetSharePct || 0), 0);
  }, [drafts]);

  const updateRow = (uid: string, patch: Partial<DebtCollectorTargetConfig>) => {
    setDrafts((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if (patch.status && patch.status !== 'active') {
          next.targetSharePct = 0;
        }
        return next;
      })
    );
  };

  const handleEqualize = () => {
    const activeCount = drafts.filter((d) => d.status === 'active').length;
    if (!activeCount) return;
    const base = Math.floor((100 / activeCount) * 10) / 10;
    const remainder = Number((100 - base * activeCount).toFixed(1));
    let appliedFirst = false;

    setDrafts((prev) =>
      prev.map((d) => {
        if (d.status !== 'active') return { ...d, targetSharePct: 0 };
        if (!appliedFirst) {
          appliedFirst = true;
          return { ...d, targetSharePct: Number((base + remainder).toFixed(1)) };
        }
        return { ...d, targetSharePct: base };
      })
    );
  };

  const handleSave = async () => {
    setSaving(true);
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
          action: 'save_targets',
          userUid: currentUser?.uid,
          targets: drafts,
          reason: 'Updated collector quotas & availability',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save targets.');
      }
      toast({
        title: 'Quotas & Availability Saved',
        description: 'Collector target shares and availability statuses have been updated.',
      });
      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Save Failed',
        description: err.message || 'Could not update collector targets.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[720px] bg-white max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg text-[#1A3D33]">
            <Sliders className="w-5 h-5 text-[#095c7b]" />
            Collector Quotas & Availability
          </DialogTitle>
          <DialogDescription>
            Set how much of the overdue workload each team member should receive, cap their max accounts, or mark them <strong>On Leave</strong> / <strong>Offboarded</strong> to exclude them from auto-distribution.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">Active Quota Total:</span>
            <Badge
              variant="outline"
              className={
                Math.abs(totalActiveShare - 100) <= 0.5
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold'
                  : 'bg-amber-50 text-amber-800 border-amber-200 font-bold'
              }
            >
              {totalActiveShare.toFixed(1)}%
            </Badge>
            {Math.abs(totalActiveShare - 100) > 0.5 && (
              <span className="text-amber-700">
                (Weights will auto-normalize proportionally during distribution)
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleEqualize}
            className="h-7 text-xs gap-1.5 bg-white"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#095c7b]" />
            Equalize Active to 100%
          </Button>
        </div>

        <div className="overflow-y-auto flex-1 border border-slate-200 rounded-lg divide-y divide-slate-100">
          <div className="grid grid-cols-12 gap-2 px-3.5 py-2 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 sticky top-0">
            <div className="col-span-4">Team Member</div>
            <div className="col-span-3">Status</div>
            <div className="col-span-2">Target %</div>
            <div className="col-span-3">Max Accounts (Cap)</div>
          </div>

          {drafts.map((row) => (
            <div key={row.uid} className="grid grid-cols-12 gap-2 px-3.5 py-2.5 items-center text-xs">
              <div className="col-span-4 min-w-0">
                <div className="font-semibold text-slate-900 truncate">{row.name}</div>
                <div className="text-[11px] text-slate-500 truncate">{row.email}</div>
              </div>

              <div className="col-span-3">
                <Select
                  value={row.status}
                  onValueChange={(val) =>
                    updateRow(row.uid, { status: val as CollectorAvailabilityStatus })
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="on_leave">On Leave</SelectItem>
                    <SelectItem value="offboarded">Offboarded</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="col-span-2">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  disabled={row.status !== 'active'}
                  value={row.status === 'active' ? row.targetSharePct : 0}
                  onChange={(e) =>
                    updateRow(row.uid, { targetSharePct: Number(e.target.value || 0) })
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="col-span-3">
                <Input
                  type="number"
                  min={0}
                  placeholder="No limit"
                  disabled={row.status !== 'active'}
                  value={row.maxAccounts ?? ''}
                  onChange={(e) =>
                    updateRow(row.uid, {
                      maxAccounts: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>
          ))}
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
          >
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Save Targets & Status
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
