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
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { FranchiseeSelect } from '@/components/ui/franchisee-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import {
  getBillingMonthBounds,
  getPreviousYmd,
  getTodaySydneyYmd,
  ymdToDmy,
} from '@/lib/customer-territory-transfer';
import type { CustomerTerritoryTransfer, Franchisee, Lead } from '@/lib/types';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  EyeOff,
  History,
  Loader2,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

export interface TransferTerritoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company: Partial<Lead> & { id: string; companyName?: string };
  franchisees?: Franchisee[];
  initialToFranchiseeId?: string;
  onSuccess?: (result: {
    toFranchiseeId: string;
    toFranchiseeName: string;
    effectiveDate: string;
    territoryHistory: CustomerTerritoryTransfer[];
  }) => void;
}

function countWeekdaysInclusive(startYmd: string, endYmd: string): number {
  const s = new Date(`${startYmd}T00:00:00Z`);
  const e = new Date(`${endYmd}T00:00:00Z`);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || s > e) return 0;
  let count = 0;
  const cur = new Date(s);
  while (cur <= e) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

export function TransferTerritoryDialog({
  open,
  onOpenChange,
  company,
  franchisees,
  initialToFranchiseeId = '',
  onSuccess,
}: TransferTerritoryDialogProps) {
  const { toast } = useToast();
  const [toFranchiseeId, setToFranchiseeId] = useState(initialToFranchiseeId);
  const [effectiveDate, setEffectiveDate] = useState(getTodaySydneyYmd());
  const [reason, setReason] = useState<CustomerTerritoryTransfer['reason']>('Relocation');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setToFranchiseeId(initialToFranchiseeId || '');
      setEffectiveDate(getTodaySydneyYmd());
      setReason('Relocation');
      setNotes('');
    }
  }, [open, initialToFranchiseeId]);

  const fromName = company.franchisee || 'Unassigned';
  const fromId = String(
    company.franchisee_id || (company as any).franchiseeId || ''
  ).trim();

  const selectedFranchisee = useMemo(() => {
    if (!toFranchiseeId || !franchisees?.length) return null;
    return (
      franchisees.find(
        (f) =>
          String(f.internalId || f.id).trim().toLowerCase() ===
          toFranchiseeId.trim().toLowerCase()
      ) || null
    );
  }, [toFranchiseeId, franchisees]);

  const toName = selectedFranchisee?.name || (toFranchiseeId ? `Franchisee #${toFranchiseeId}` : 'New Franchisee');

  const splitPreview = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
    const billingMonth = effectiveDate.slice(0, 7);
    const bounds = getBillingMonthBounds(billingMonth);
    if (!bounds) return null;

    const isStartOfMonth = effectiveDate === bounds.startYmd;
    const oldEndYmd = getPreviousYmd(effectiveDate);
    const oldDays = isStartOfMonth ? 0 : countWeekdaysInclusive(bounds.startYmd, oldEndYmd);
    const newDays = countWeekdaysInclusive(effectiveDate, bounds.endYmd);
    const totalDays = oldDays + newDays || 1;

    return {
      billingMonth,
      isStartOfMonth,
      monthStartDmy: ymdToDmy(bounds.startYmd),
      oldEndDmy: ymdToDmy(oldEndYmd),
      newStartDmy: ymdToDmy(effectiveDate),
      monthEndDmy: ymdToDmy(bounds.endYmd),
      oldDays,
      newDays,
      oldPct: Math.round((oldDays / totalDays) * 100),
      newPct: Math.round((newDays / totalDays) * 100),
    };
  }, [effectiveDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toFranchiseeId) {
      toast({
        variant: 'destructive',
        title: 'Target Franchisee Required',
        description: 'Please select the receiving franchisee.',
      });
      return;
    }
    if (fromId && toFranchiseeId.trim().toLowerCase() === fromId.toLowerCase()) {
      toast({
        variant: 'destructive',
        title: 'Same Franchisee',
        description: 'Please choose a different franchisee than the current owner.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch(`/api/companies/${company.id}/transfer-territory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toFranchiseeId,
          toFranchiseeName: selectedFranchisee?.name,
          effectiveDate,
          reason,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to transfer territory.');
      }

      toast({
        title: 'Territory Transferred',
        description: data.netSuiteSynced
          ? `${company.companyName || 'Customer'} moved to ${data.toFranchiseeName} effective ${ymdToDmy(effectiveDate)} and synced to NetSuite.`
          : `${company.companyName || 'Customer'} moved to ${data.toFranchiseeName} effective ${ymdToDmy(effectiveDate)}.`,
      });

      onSuccess?.({
        toFranchiseeId: data.toFranchiseeId,
        toFranchiseeName: data.toFranchiseeName,
        effectiveDate: data.currentTerritoryStartDate,
        territoryHistory: data.territoryHistory || [],
      });
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Transfer Failed',
        description: err?.message || 'Unable to complete territory transfer.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-white border border-slate-200 shadow-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <MapPin className="h-5 w-5 text-[#095c7b]" />
            <span>Transfer Customer Territory</span>
          </DialogTitle>
          <DialogDescription className="text-slate-600 text-xs">
            Move <strong className="text-slate-800">{company.companyName || 'this customer'}</strong> to a new franchisee with an effective handover date. Existing account invoices stay isolated per franchisee.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Current -> Target summary strip */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <span className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Outgoing Territory
              </span>
              <span className="font-semibold text-slate-900 truncate block">{fromName}</span>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            <div className="min-w-0 text-right">
              <span className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Receiving Territory
              </span>
              <span className="font-semibold text-[#095c7b] truncate block">
                {toFranchiseeId ? toName : 'Select below'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                New Franchisee
              </Label>
              <FranchiseeSelect
                value={toFranchiseeId}
                onValueChange={setToFranchiseeId}
                franchisees={franchisees}
                placeholder="Search franchisee..."
                triggerClassName="w-full bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="transfer-effective-date" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Effective Handover Date
              </Label>
              <Input
                id="transfer-effective-date"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
                className="bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Transfer Reason</Label>
              <Select
                value={reason}
                onValueChange={(v) => setReason(v as CustomerTerritoryTransfer['reason'])}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Relocation">Customer Relocation</SelectItem>
                  <SelectItem value="Territory Realignment">Territory Realignment</SelectItem>
                  <SelectItem value="Boundary Adjustment">Boundary Adjustment</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transfer-notes" className="text-xs font-semibold text-slate-700">
                Handover Notes (optional)
              </Label>
              <Input
                id="transfer-notes"
                placeholder="e.g. Moved to new warehouse postcode"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="bg-white"
              />
            </div>
          </div>

          {/* Visual Mid-Month Split Preview */}
          {splitPreview && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  {splitPreview.isStartOfMonth
                    ? 'Full-Month Handover Preview'
                    : 'Mid-Month Split Invoicing Preview'}
                </span>
                <Badge variant="outline" className="text-[11px] font-medium bg-slate-50">
                  {splitPreview.billingMonth}
                </Badge>
              </div>

              {!splitPreview.isStartOfMonth ? (
                <>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="bg-amber-500 transition-all duration-200"
                      style={{ width: `${Math.max(splitPreview.oldPct, 12)}%` }}
                      title={`${fromName}: ${splitPreview.monthStartDmy} – ${splitPreview.oldEndDmy}`}
                    />
                    <div
                      className="bg-[#095c7b] transition-all duration-200"
                      style={{ width: `${Math.max(splitPreview.newPct, 12)}%` }}
                      title={`${toName}: ${splitPreview.newStartDmy} – ${splitPreview.monthEndDmy}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5">
                      <div className="font-semibold text-amber-900 truncate">{fromName} (Final)</div>
                      <div className="text-amber-800">
                        {splitPreview.monthStartDmy} – {splitPreview.oldEndDmy} ({splitPreview.oldDays} wkdays)
                      </div>
                    </div>
                    <div className="rounded border border-sky-200 bg-sky-50/70 px-2.5 py-1.5">
                      <div className="font-semibold text-sky-900 truncate">{toName} (Takeover)</div>
                      <div className="text-sky-800">
                        {splitPreview.newStartDmy} – {splitPreview.monthEndDmy} ({splitPreview.newDays} wkdays)
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-600">
                  Effective on the 1st of the month — <strong className="text-slate-800">{toName}</strong> will invoice the entire month ({splitPreview.newStartDmy} – {splitPreview.monthEndDmy}).
                </p>
              )}

              <div className="pt-1 border-t border-slate-100 space-y-1 text-[11px] text-slate-600">
                <div className="flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span><strong>{fromName}</strong> keeps visibility of all prior account invoices + their final handover invoice.</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <EyeOff className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                  <span><strong>{toName}</strong> sees only invoices they raise from {splitPreview.newStartDmy} onward.</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Single account preserved (no duplicate NetSuite/ProspectPlus company created).</span>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !toFranchiseeId}
              className="bg-[#095c7b] hover:bg-[#074860] text-white cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Transferring...
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Confirm Territory Transfer
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
