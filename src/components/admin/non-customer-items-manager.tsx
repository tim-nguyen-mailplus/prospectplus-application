'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { NonCustomerItemDoc } from '@/lib/non-customer-items-types';
import { DEFAULT_CHART_OF_ACCOUNTS } from '@/lib/accounting-types';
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
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  Ban,
} from 'lucide-react';

export function NonCustomerItemsManager() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<NonCustomerItemDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  // Add / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<NonCustomerItemDoc | null>(null);

  const [formName, setFormName] = useState('');
  const [formNsAccountCode, setFormNsAccountCode] = useState('');
  const [formNsAccountName, setFormNsAccountName] = useState('');
  const [formGlCode, setFormGlCode] = useState('5200');
  const [formExcludeFinMgmt, setFormExcludeFinMgmt] = useState(true);
  const [formDescription, setFormDescription] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);

  const userRole = String(userProfile?.activeRole || userProfile?.role || '').toLowerCase();
  const canEdit =
    (userProfile as any)?.isSuperAdmin === true ||
    ['admin', 'super_admin', 'super admin', 'superadmin', 'super user', 'finance manager', 'finanace manager'].includes(userRole);

  const fetchItems = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/admin/non-customer-items?includeInactive=true');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load non-customer items');
      setItems(data.items || []);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading items',
        description: err.message || 'Could not load non-customer items.',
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
        it.netsuiteAccountCode.toLowerCase().includes(q) ||
        it.netsuiteAccountName.toLowerCase().includes(q) ||
        it.glAccountCode.toLowerCase().includes(q) ||
        it.glAccountName.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, showInactive]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName('');
    setFormNsAccountCode('');
    setFormNsAccountName('');
    setFormGlCode('5200');
    setFormExcludeFinMgmt(true);
    setFormDescription('');
    setFormIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (item: NonCustomerItemDoc) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormNsAccountCode(item.netsuiteAccountCode || '');
    setFormNsAccountName(item.netsuiteAccountName || '');
    setFormGlCode(item.glAccountCode || '5200');
    setFormExcludeFinMgmt(item.excludeFromFinancialManagement !== false);
    setFormDescription(item.description || '');
    setFormIsActive(item.isActive !== false);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!formName.trim()) {
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Item name is required.' });
      return;
    }
    if (!formGlCode.trim()) {
      toast({ variant: 'destructive', title: 'Validation Error', description: 'GL Account Code is required.' });
      return;
    }

    const selectedCoa = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === formGlCode);
    setSaving(true);
    try {
      const payload = {
        requestorUid: user?.uid,
        name: formName.trim(),
        netsuiteItemName: formName.trim(),
        netsuiteAccountCode: formNsAccountCode.trim(),
        netsuiteAccountName: formNsAccountName.trim(),
        glAccountCode: formGlCode.trim(),
        glAccountName: selectedCoa?.name || '',
        glAccountType: selectedCoa?.type || 'Revenue',
        excludeFromFinancialManagement: formExcludeFinMgmt,
        description: formDescription.trim(),
        isActive: formIsActive,
      };

      const url = editingItem
        ? `/api/admin/non-customer-items/${editingItem.id}`
        : '/api/admin/non-customer-items';
      const method = editingItem ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save item');

      toast({
        title: editingItem ? 'Item Updated' : 'Item Created',
        description: `${formName.trim()} mapped to GL ${formGlCode} with 0% commission.`,
      });
      setModalOpen(false);
      await fetchItems();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Could not save non-customer item.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: NonCustomerItemDoc) => {
    try {
      const res = await fetch(`/api/admin/non-customer-items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestorUid: user?.uid,
          isActive: !item.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to toggle status');
      await fetchItems();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err.message || 'Failed to update status.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-white border-slate-200/80 shadow-sm">
        <CardHeader className="border-b border-slate-100 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-[#095c7b]" />
                <CardTitle className="text-xl font-bold text-slate-900">
                  Non-Customer &amp; Internal GL Line Items
                </CardTitle>
              </div>
              <CardDescription className="text-slate-600">
                Internal, COGS, and territory on-charge line items synced from NetSuite. These items map to dedicated GL codes, carry <strong>0% franchisee commission</strong>, and are <strong>excluded from Financial Management</strong>.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={fetchItems} disabled={loading}>
                <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              {canEdit && (
                <Button size="sm" className="bg-[#095c7b] hover:bg-[#074861] text-white" onClick={openCreateModal}>
                  <Plus className="h-4 w-4 mr-1.5" />
                  Add Non-Customer Item
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search by item name, NetSuite account, or GL code..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 bg-white"
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="show-inactive-nci"
                checked={showInactive}
                onCheckedChange={setShowInactive}
              />
              <Label htmlFor="show-inactive-nci" className="text-sm text-slate-600 cursor-pointer">
                Show inactive
              </Label>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Loading non-customer items...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center py-12 text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No non-customer items match your search.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/80">
                  <TableRow>
                    <TableHead>Line Item Name</TableHead>
                    <TableHead>NetSuite Account</TableHead>
                    <TableHead>ProspectPlus GL Code</TableHead>
                    <TableHead>Franchisee Commission</TableHead>
                    <TableHead>Financial Management</TableHead>
                    <TableHead>Status</TableHead>
                    {canEdit && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        {item.description && (
                          <div className="text-xs text-slate-500 max-w-sm mt-0.5 line-clamp-2">
                            {item.description}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium text-slate-800">
                          {item.netsuiteAccountName || item.netsuiteAccountCode || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono bg-slate-50 text-slate-800 border-slate-200">
                          {item.glAccountCode} • {item.glAccountName}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-700">
                          0% (No Commission)
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {item.excludeFromFinancialManagement !== false ? (
                          <Badge className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-50">
                            <Ban className="h-3 w-3 mr-1" />
                            Excluded
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-50">
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            Included
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.isActive ? 'default' : 'secondary'}
                          className={
                            item.isActive
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600'
                          }
                        >
                          {item.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      {canEdit && (
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditModal(item)}
                              title="Edit GL Mapping"
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                            <Switch
                              checked={item.isActive}
                              onCheckedChange={() => handleToggleActive(item)}
                              aria-label={`Toggle ${item.name} active`}
                            />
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
        <DialogContent className="bg-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingItem ? 'Edit Non-Customer Item' : 'Add Non-Customer Item'}
            </DialogTitle>
            <DialogDescription>
              Configure GL account mapping. Non-customer items always carry 0% franchisee commission.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="nci-name">Line Item Name</Label>
              <Input
                id="nci-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Approved Credits for Customer Goods"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nci-ns-code">NetSuite Account Code</Label>
                <Input
                  id="nci-ns-code"
                  value={formNsAccountCode}
                  onChange={(e) => setFormNsAccountCode(e.target.value)}
                  placeholder="e.g. 31133"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nci-ns-name">NetSuite Account Name</Label>
                <Input
                  id="nci-ns-name"
                  value={formNsAccountName}
                  onChange={(e) => setFormNsAccountName(e.target.value)}
                  placeholder="e.g. 31133 COGs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>ProspectPlus GL Account</Label>
              <Select value={formGlCode} onValueChange={setFormGlCode}>
                <SelectTrigger>
                  <SelectValue placeholder="Select GL Account" />
                </SelectTrigger>
                <SelectContent>
                  {DEFAULT_CHART_OF_ACCOUNTS.map((acc) => (
                    <SelectItem key={acc.code} value={acc.code}>
                      {acc.code} — {acc.name} ({acc.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3 bg-slate-50/70">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Exclude from Financial Management
                </div>
                <div className="text-xs text-slate-500">
                  Removes this item from customer revenue, credit memos, and Executive Dashboard.
                </div>
              </div>
              <Switch checked={formExcludeFinMgmt} onCheckedChange={setFormExcludeFinMgmt} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="nci-desc">Notes / Description</Label>
              <Textarea
                id="nci-desc"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={2}
                placeholder="Optional accounting notes..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
              onClick={handleSave}
              disabled={saving}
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
