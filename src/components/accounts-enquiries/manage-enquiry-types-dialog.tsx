'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { canManageAccountsEnquiryTypes } from '@/lib/lead-permissions';
import {
  AccountsEnquiryTypeConfig,
  AccountsEnquiryTypeDefaultTrack,
} from '@/lib/accounts-enquiry-types';
import { Check, Loader2, Pencil, Plus, Tag, X } from 'lucide-react';
import { authFetch } from '@/lib/auth-fetch';

interface ManageEnquiryTypesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (types: AccountsEnquiryTypeConfig[]) => void;
}

const TRACK_OPTIONS: Array<{ value: AccountsEnquiryTypeDefaultTrack; label: string }> = [
  { value: 'accounts', label: 'Accounts (Finance handles)' },
  { value: 'franchisee_chase', label: 'Franchisee Chase (Missed service / Qty / Rate)' },
  { value: 'cs', label: 'CS / Sarah (Escalation / Retention)' },
  { value: 'dual', label: 'Parallel Dual-Track (CS + Finance Chase)' },
];

export function ManageEnquiryTypesDialog({
  open,
  onOpenChange,
  onUpdated,
}: ManageEnquiryTypesDialogProps) {
  const { toast } = useToast();
  const { userProfile, isSuperAdmin } = useAuth();
  const canManage = canManageAccountsEnquiryTypes(userProfile, isSuperAdmin);
  const [types, setTypes] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newTrack, setNewTrack] = useState<AccountsEnquiryTypeDefaultTrack>('accounts');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editTrack, setEditTrack] = useState<AccountsEnquiryTypeDefaultTrack>('accounts');

  const fetchTypes = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/accounts-enquiries/types?includeInactive=true');
      const data = await res.json();
      if (data.success && Array.isArray(data.types)) {
        setTypes(data.types);
        onUpdated?.(data.types.filter((t: AccountsEnquiryTypeConfig) => t.active !== false));
      }
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to load enquiry types',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      fetchTypes();
      setEditingId(null);
    }
  }, [open]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/accounts-enquiries/types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: newLabel.trim(),
          defaultTrack: newTrack,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to add enquiry type');
      }
      setNewLabel('');
      setNewTrack('accounts');
      toast({ title: 'Enquiry Type Added', description: data.type.label });
      await fetchTypes();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to add enquiry type',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (typeId: string) => {
    if (!editLabel.trim()) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/accounts-enquiries/types/${typeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: editLabel.trim(),
          defaultTrack: editTrack,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update enquiry type');
      }
      setEditingId(null);
      toast({ title: 'Enquiry Type Updated' });
      await fetchTypes();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to update enquiry type',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: AccountsEnquiryTypeConfig, active: boolean) => {
    try {
      const res = await authFetch(`/api/accounts-enquiries/types/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Update failed');
      await fetchTypes();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to toggle status',
        variant: 'destructive',
      });
    }
  };

  if (!canManage) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-white text-slate-900 max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Tag className="h-4 w-4 text-[#095c7b]" />
            Manage Invoice Enquiry Types
          </DialogTitle>
          <DialogDescription>
            Add custom enquiry types, rename labels, or configure whether a type defaults to
            Accounts, Franchisee Chase, Sarah / CS, or Parallel Dual-Track.
          </DialogDescription>
        </DialogHeader>

        {/* Add New Type Form */}
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
        >
          <div className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
            Add New Enquiry Type
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="new-enquiry-type-label" className="text-xs">Type Name / Label</Label>
              <Input
                id="new-enquiry-type-label"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Missed Pickup Credit, Wrong Weight Tier..."
                className="bg-white h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Default Team Routing</Label>
              <SearchableSelect
                value={newTrack}
                onValueChange={(val) => setNewTrack(val as AccountsEnquiryTypeDefaultTrack)}
                options={TRACK_OPTIONS}
                placeholder="Select routing"
              />
            </div>
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={saving || !newLabel.trim()}
            className="bg-[#095c7b] hover:bg-[#074861] text-white"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Plus className="h-3.5 w-3.5 mr-1.5" />}
            Add Enquiry Type
          </Button>
        </form>

        {/* Existing Types List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
            Configured Types ({types.length})
          </div>
          {loading && types.length === 0 ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {types.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`p-3 flex flex-wrap items-center justify-between gap-2 ${
                      item.active === false ? 'bg-slate-50 opacity-65' : 'bg-white'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <Input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          aria-label="Edit enquiry type name"
                          className="h-8 text-xs bg-white"
                        />
                        <SearchableSelect
                          value={editTrack}
                          onValueChange={(val) =>
                            setEditTrack(val as AccountsEnquiryTypeDefaultTrack)
                          }
                          options={TRACK_OPTIONS}
                          placeholder="Routing"
                        />
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900">
                            {item.label}
                          </span>
                          {item.isSystem && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                              Built-in
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Routing:{' '}
                          {TRACK_OPTIONS.find((o) => o.value === item.defaultTrack)?.label ||
                            item.defaultTrack}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {isEditing ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSaveEdit(item.id)}
                            disabled={saving || !editLabel.trim()}
                            aria-label={`Save ${editLabel || item.label}`}
                            className="h-7 px-2 text-xs text-emerald-700 border-emerald-200"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel editing"
                            className="h-7 px-2 text-xs"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditLabel(item.label);
                              setEditTrack(item.defaultTrack || 'accounts');
                            }}
                            aria-label={`Edit ${item.label}`}
                            title="Edit enquiry type"
                            className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Switch
                            checked={item.active !== false}
                            onCheckedChange={(checked) => handleToggleActive(item, checked)}
                            aria-label={`Toggle ${item.label}`}
                          />
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
