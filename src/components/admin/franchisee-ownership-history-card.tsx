'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { getAuth } from 'firebase/auth';
import { History, Plus, Save, Trash2, Loader2 } from 'lucide-react';
import type { Franchisee, UserProfile } from '@/lib/types';
import { normalizeToYmd } from '@/lib/invoice-visibility';

interface OwnershipEntryDraft {
  userId: string;
  ownerName: string;
  personalEmail: string;
  sharedEmail: string;
  startDate: string;
  endDate: string;
}

interface Props {
  franchisee: Franchisee;
  allUsers: UserProfile[];
  canEdit: boolean;
  onUpdated: (
    updatedHistory: NonNullable<Franchisee['ownershipHistory']>,
    currentOwnerStartDate?: string
  ) => void;
}

function toInputDate(val?: string): string {
  return normalizeToYmd(val) || '';
}

export function FranchiseeOwnershipHistoryCard({
  franchisee,
  allUsers,
  canEdit,
  onUpdated,
}: Props) {
  const { toast } = useToast();
  const [entries, setEntries] = useState<OwnershipEntryDraft[]>([]);
  const [currentOwnerStartDate, setCurrentOwnerStartDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const raw = Array.isArray(franchisee.ownershipHistory) ? franchisee.ownershipHistory : [];
    setEntries(
      raw.map((e) => ({
        userId: String(e.userId || ''),
        ownerName: String(e.ownerName || ''),
        personalEmail: String(e.personalEmail || ''),
        sharedEmail: String(e.sharedEmail || ''),
        startDate: toInputDate(e.startDate),
        endDate: toInputDate(e.endDate),
      }))
    );
    setCurrentOwnerStartDate(toInputDate((franchisee as any).currentOwnerStartDate));
  }, [franchisee]);

  const handleAddEntry = () => {
    setEntries((prev) => [
      ...prev,
      {
        userId: '',
        ownerName: '',
        personalEmail: '',
        sharedEmail: franchisee.linkedUserEmail || '',
        startDate: '',
        endDate: '',
      },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const token = await getAuth().currentUser?.getIdToken();
      const payloadHistory = entries.map((e) => ({
        userId: e.userId.trim() || 'unknown',
        ownerName: e.ownerName.trim() || undefined,
        personalEmail: e.personalEmail.trim().toLowerCase() || undefined,
        sharedEmail: e.sharedEmail.trim().toLowerCase() || undefined,
        startDate: e.startDate || undefined,
        endDate: e.endDate || undefined,
      }));

      const res = await fetch(
        `/api/franchisees/${encodeURIComponent(String(franchisee.internalId))}/ownership-history`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            ownershipHistory: payloadHistory,
            currentOwnerStartDate: currentOwnerStartDate || undefined,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update ownership history');
      }

      onUpdated(data.ownershipHistory || [], data.currentOwnerStartDate || undefined);
      toast({
        title: 'Ownership History Saved',
        description: `Invoice visibility cutoff dates updated for ${franchisee.name}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save ownership history.',
      });
    } finally {
      setSaving(false);
    }
  };

  const franchiseeUsers = allUsers.filter(
    (u) =>
      u.activeRole === 'Franchisee' ||
      u.role === 'Franchisee' ||
      (Array.isArray(u.assignedRoles) && u.assignedRoles.includes('Franchisee'))
  );

  return (
    <div className="p-4 border border-slate-200 rounded-xl bg-slate-50/70 space-y-3 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div>
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <History className="w-4 h-4 text-[#095c7b]" />
            Ownership History &amp; Invoice Cutoff
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Controls which invoice dates current and former owners can view. Head Office / Admin / Finance always see all invoices.
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs bg-white"
              onClick={handleAddEntry}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add Period
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs bg-[#095c7b] hover:bg-[#095c7b]/90 text-white"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 mr-1" />
              )}
              Save Cutoff
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200">
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-700">
            Current Owner Takeover Start Date
          </Label>
          <Input
            type="date"
            value={currentOwnerStartDate}
            disabled={!canEdit}
            onChange={(e) => setCurrentOwnerStartDate(e.target.value)}
            className="h-8 text-xs"
          />
          <p className="text-[11px] text-slate-500">
            Current owner ({franchisee.mainContact || franchisee.currentOwnerUserId || 'N/A'}) only sees invoices on or after this date.
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-xs text-slate-500 italic px-1">
          No ownership handover periods recorded. All linked franchisee users see all historical invoices until a period is added.
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((entry, idx) => (
            <div
              key={idx}
              className="p-3 rounded-lg bg-white border border-slate-200 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">User Account</Label>
                  <select
                    aria-label="Ownership period user"
                    disabled={!canEdit}
                    value={entry.userId}
                    onChange={(e) => {
                      const selectedUid = e.target.value;
                      const matched = franchiseeUsers.find((u) => u.uid === selectedUid);
                      setEntries((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                userId: selectedUid,
                                ownerName:
                                  matched?.displayName ||
                                  `${matched?.firstName || ''} ${matched?.lastName || ''}`.trim() ||
                                  item.ownerName,
                                personalEmail: matched?.email || item.personalEmail,
                              }
                            : item
                        )
                      );
                    }}
                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">-- Select User or Enter UID --</option>
                    {franchiseeUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName || u.email} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Owner Name</Label>
                  <Input
                    value={entry.ownerName}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, ownerName: e.target.value } : item
                        )
                      )
                    }
                    placeholder="e.g. Tanvi"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Personal / Login Email</Label>
                  <Input
                    type="email"
                    value={entry.personalEmail}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, personalEmail: e.target.value } : item
                        )
                      )
                    }
                    placeholder="e.g. tanvi@..."
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">Start Date (Inclusive)</Label>
                  <Input
                    type="date"
                    value={entry.startDate}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, startDate: e.target.value } : item
                        )
                      )
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">
                    End Date (Blank = Current Owner)
                  </Label>
                  <Input
                    type="date"
                    value={entry.endDate}
                    disabled={!canEdit}
                    onChange={(e) =>
                      setEntries((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, endDate: e.target.value } : item
                        )
                      )
                    }
                    className="h-8 text-xs"
                  />
                </div>
                {canEdit && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => setEntries((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
