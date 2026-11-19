'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { SurchargeFeeItemDoc, SurchargeCalculationType } from '@/lib/surcharges-fees-types';
import { COMMISSION_MODEL_OPTIONS, CommissionModelType } from '@/lib/services-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Search,
  Plus,
  Edit2,
  Loader2,
  Percent,
  RefreshCw,
  CheckCircle2,
  Ban,
} from 'lucide-react';

export function SurchargesFeesManager() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<SurchargeFeeItemDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  // Add / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<SurchargeFeeItemDoc | null>(null);

  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formNsItemName, setFormNsItemName] = useState('');
  const [formNsItemId, setFormNsItemId] = useState('');
  const [formCalcType, setFormCalcType] = useState<SurchargeCalculationType>('auto');
  const [formDefaultRate, setFormDefaultRate] = useState('');
  const [formGstApplicable, setFormGstApplicable] = useState<'Yes' | 'No'>('Yes');
  const [formCommissionModel, setFormCommissionModel] = useState<CommissionModelType>('No Franchisee Commission');
  const [formCommissionRate, setFormCommissionRate] = useState('');
  const [formRevenueGl, setFormRevenueGl] = useState('4400');
  const [formCommissionGl, setFormCommissionGl] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);

  const userRole = String(userProfile?.activeRole || userProfile?.role || '').toLowerCase();
  const canEdit =
    (userProfile as any)?.isSuperAdmin === true ||
    ['admin', 'super_admin', 'super admin', 'superadmin', 'super user', 'finance manager', 'finanace manager'].includes(userRole);

  const fetchItems = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/surcharges-fees?includeInactive=true');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load surcharges & fees');
      setItems(data.items || []);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading items',
        description: err.message || 'Could not load surcharges & fees.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (!showInactive && !it.isActive) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.code || '').toLowerCase().includes(q) ||
        it.netsuiteItemName.toLowerCase().includes(q) ||
        (it.netsuiteItemId || '').toLowerCase().includes(q) ||
        it.revenueAccountCode.toLowerCase().includes(q) ||
        (it.description || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, showInactive]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName('');
    setFormCode('');
    setFormNsItemName('');
    setFormNsItemId('');
    setFormCalcType('auto');
    setFormDefaultRate('');
    setFormGstApplicable('Yes');
    setFormCommissionModel('No Franchisee Commission');
    setFormCommissionRate('');
    setFormRevenueGl('4400');
    setFormCommissionGl('');
    setFormDescription('');
    setFormIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (item: SurchargeFeeItemDoc) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormCode(item.code || item.name);
    setFormNsItemName(item.netsuiteItemName);
    setFormNsItemId(item.netsuiteItemId || '');
    setFormCalcType(item.calculationType || 'auto');
    setFormDefaultRate(item.defaultRate != null ? String(item.defaultRate) : '');
    setFormGstApplicable(item.gstApplicable === 'No' || item.gstApplicable === false ? 'No' : 'Yes');
    setFormCommissionModel(item.partnerCommissionModel || 'No Franchisee Commission');
    setFormCommissionRate(item.partnerCommissionRate != null ? String(item.partnerCommissionRate) : '');
    setFormRevenueGl(item.revenueAccountCode || '4400');
    setFormCommissionGl(item.commissionAccountCode || '');
    setFormDescription(item.description || '');
    setFormIsActive(item.isActive !== false);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!formName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Name required',
        description: 'Please enter a surcharge or fee item name.',
      });
      return;
    }

    try {
      setSaving(true);
      const url = editingItem
        ? `/api/admin/surcharges-fees/${editingItem.id}`
        : '/api/admin/surcharges-fees';
      const method = editingItem ? 'PATCH' : 'POST';

      const itemPayload = {
        name: formName.trim(),
        code: (formCode || formName).trim(),
        netsuiteItemName: (formNsItemName || formName).trim(),
        netsuiteItemId: formNsItemId.trim() || undefined,
        calculationType: formCalcType,
        defaultRate: formDefaultRate.trim() !== '' ? Number(formDefaultRate) : null,
        gstApplicable: formGstApplicable,
        partnerCommissionModel: formCommissionModel,
        partnerCommissionRate: formCommissionRate.trim() !== '' ? formCommissionRate.trim() : null,
        revenueAccountCode: formRevenueGl.trim() || '4400',
        commissionAccountCode: formCommissionGl.trim() || undefined,
        description: formDescription.trim(),
        isActive: formIsActive,
      };

      const payload = editingItem
        ? { requestorUid: user?.uid, ...itemPayload }
        : { requestorUid: user?.uid, item: itemPayload };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save surcharge / fee item');

      toast({
        title: editingItem ? 'Item updated' : 'Item created',
        description: `${formName.trim()} saved to surcharges & fees.`,
      });
      setModalOpen(false);
      await fetchItems();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save failed',
        description: err.message || 'Could not save surcharge / fee item.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: SurchargeFeeItemDoc) => {
    try {
      const res = await fetch(`/api/admin/surcharges-fees/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestorUid: user?.uid,
          isActive: !item.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status');
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, isActive: !item.isActive } : it))
      );
      toast({
        title: !item.isActive ? 'Item activated' : 'Item deactivated',
        description: `${item.name} is now ${!item.isActive ? 'Active' : 'Inactive'}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err.message || 'Could not update item status.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <Card className="border-slate-200/80 shadow-sm bg-white">
        <CardHeader className="border-b border-slate-100 pb-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-50 text-[#095c7b] border border-sky-200/80">
                  <Percent className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-xl font-bold text-slate-900">
                    Surcharges &amp; Fees
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Auto-calculated invoice surcharges and fees used for billing &amp; reconciliation. Hidden from quote, signup, and invoice line-item dropdowns.
                  </CardDescription>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={fetchItems}
                disabled={loading}
                className="h-9"
              >
                <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              {canEdit && (
                <Button
                  size="sm"
                  onClick={openCreateModal}
                  className="h-9 bg-[#095c7b] hover:bg-[#074861] text-white"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Add Surcharge / Fee
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, NetSuite ID, GL code..."
                className="pl-9 h-9 bg-slate-50/70 border-slate-200"
              />
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Switch
                id="show-inactive-surcharges"
                checked={showInactive}
                onCheckedChange={setShowInactive}
              />
              <Label htmlFor="show-inactive-surcharges" className="cursor-pointer">
                Show Inactive ({items.filter((i) => !i.isActive).length})
              </Label>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-500 gap-2">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-sm">Loading surcharges &amp; fees...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-sm">
              No surcharges or fees found.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <Table>
                <TableHeader className="bg-slate-50/80">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-600">Item Name / Code</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Calculation</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Revenue GL</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Commission Model</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Status</TableHead>
                    {canEdit && (
                      <TableHead className="text-xs font-semibold text-slate-600 text-right">Actions</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => (
                    <TableRow key={item.id} className={!item.isActive ? 'opacity-60 bg-slate-50/40' : ''}>
                      <TableCell className="py-3">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-slate-900">{item.name}</span>
                            {item.netsuiteItemId && (
                              <span className="text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                                NS #{item.netsuiteItemId}
                              </span>
                            )}
                            <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-sky-50 text-sky-700 border-sky-200">
                              Auto-Calculated
                            </Badge>
                          </div>
                          {item.description && (
                            <span className="text-xs text-slate-500 line-clamp-1">{item.description}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-3 text-xs text-slate-700">
                        <div className="flex flex-col">
                          <span className="capitalize font-medium">{item.calculationType}</span>
                          {item.defaultRate != null && (
                            <span className="text-slate-500 font-mono">
                              {item.calculationType === 'percentage'
                                ? `${item.defaultRate}%`
                                : `$${Number(item.defaultRate).toFixed(2)}`}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-3">
                        <div className="flex flex-col gap-0.5 text-xs font-mono">
                          <span className="text-slate-800">{item.revenueAccountCode}</span>
                          {item.commissionAccountCode && (
                            <span className="text-slate-500">Comm: {item.commissionAccountCode}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-3 text-xs text-slate-700">
                        {item.partnerCommissionModel}
                      </TableCell>
                      <TableCell className="py-3">
                        {item.isActive ? (
                          <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-none text-xs gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Active
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="bg-slate-100 text-slate-600 border border-slate-200 shadow-none text-xs gap-1">
                            <Ban className="h-3 w-3" /> Inactive
                          </Badge>
                        )}
                      </TableCell>
                      {canEdit && (
                        <TableCell className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditModal(item)}
                              className="h-8 px-2.5 text-xs"
                            >
                              <Edit2 className="h-3.5 w-3.5 mr-1" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleActive(item)}
                              className="h-8 px-2.5 text-xs"
                            >
                              {item.isActive ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit Surcharge / Fee' : 'Add Surcharge / Fee'}</DialogTitle>
            <DialogDescription>
              Items stored here are automatically calculated on invoices and excluded from user-selectable dropdowns.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Item Name *</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Fuel Surcharge"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Item Code</Label>
                <Input
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="e.g. Fuel Surcharge"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">NetSuite Item Name</Label>
                <Input
                  value={formNsItemName}
                  onChange={(e) => setFormNsItemName(e.target.value)}
                  placeholder="Defaults to Item Name"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">NetSuite Item ID</Label>
                <Input
                  value={formNsItemId}
                  onChange={(e) => setFormNsItemId(e.target.value)}
                  placeholder="e.g. 10909"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Calculation Type</Label>
                <Select value={formCalcType} onValueChange={(v) => setFormCalcType(v as SurchargeCalculationType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percentage">Percentage (%)</SelectItem>
                    <SelectItem value="fixed">Fixed ($)</SelectItem>
                    <SelectItem value="auto">Auto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Default Rate</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={formDefaultRate}
                  onChange={(e) => setFormDefaultRate(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">GST Applicable</Label>
                <Select value={formGstApplicable} onValueChange={(v) => setFormGstApplicable(v as 'Yes' | 'No')}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Yes">Yes</SelectItem>
                    <SelectItem value="No">No</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Revenue GL Account</Label>
                <Input
                  value={formRevenueGl}
                  onChange={(e) => setFormRevenueGl(e.target.value)}
                  placeholder="e.g. 4500 or 4400"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Commission GL Account</Label>
                <Input
                  value={formCommissionGl}
                  onChange={(e) => setFormCommissionGl(e.target.value)}
                  placeholder="e.g. 5110 (optional)"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Commission Model</Label>
                <Select
                  value={formCommissionModel}
                  onValueChange={(v) => setFormCommissionModel(v as CommissionModelType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMISSION_MODEL_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Commission Rate</Label>
                <Input
                  value={formCommissionRate}
                  onChange={(e) => setFormCommissionRate(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Textarea
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={2}
                placeholder="Notes on how this surcharge or fee is calculated and reconciled..."
              />
            </div>

            <div className="flex items-center gap-2">
              <Switch
                id="surcharge-active-switch"
                checked={formIsActive}
                onCheckedChange={setFormIsActive}
              />
              <Label htmlFor="surcharge-active-switch" className="text-xs cursor-pointer">
                Active
              </Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
            >
              {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {editingItem ? 'Save Changes' : 'Create Item'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
