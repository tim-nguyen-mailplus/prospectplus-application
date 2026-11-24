'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  Plus,
  Search,
  Edit3,
  RefreshCw,
  Check,
  X,
  Download,
  Upload,
  Package,
  Truck,
  Zap,
  Award,
  DollarSign,
  RotateCcw,
  Users,
  SlidersHorizontal,
  Box,
  Sparkles,
  Scale,
  BadgeDollarSign,
  Lock,
  Eye
} from 'lucide-react';
import { canManageInvoicingCatalog } from '@/lib/lead-permissions';
import { Button } from '@/components/ui/button';
import { FullScreenLoader } from '@/components/ui/loader';
import { Input } from '@/components/ui/input';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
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
import {
  Card,
  CardContent,
  CardHeader,
} from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import {
  ProductDoc,
  FranchiseeProductCommissionOverride,
  PRODUCT_DELIVERY_SPEEDS,
  PRODUCT_PRICE_PLANS,
  PRODUCT_CARRIERS,
  PRODUCT_TYPES
} from '@/lib/products-types';
import { BulkImportProducts } from '@/components/admin/bulk-import-products';

interface FranchiseeInfo {
  id: string;
  internalId: string;
  name: string;
  territory?: string;
  state?: string;
}

export function ProductsCatalogManager() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Products Catalog');
  const canEdit = canManageInvoicingCatalog(userProfile, isSuperAdmin, user?.uid);

  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [franchisees, setFranchisees] = useState<FranchiseeInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Filters & Search (staged)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    speedFilter: string;
    pricePlanFilter: string;
    carrierFilter: string;
    productTypeFilter: string;
    statusFilter: 'active' | 'inactive' | 'all';
  }>({
    searchQuery: '',
    speedFilter: 'all',
    pricePlanFilter: 'all',
    carrierFilter: 'all',
    productTypeFilter: 'all',
    statusFilter: 'active',
  });

  // Create / Edit Product Modal
  const [isProductModalOpen, setIsProductModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [selectedProduct, setSelectedProduct] = useState<Partial<ProductDoc>>({
    id: '',
    internalId: '',
    name: '',
    displayName: '',
    deliverySpeed: 'Express',
    pricePlan: 'Express Business',
    carrier: 'MP',
    productWeight: '1kg',
    productType: 'Satchel',
    salesPriceIncGst: 0,
    salesPriceExcGst: 0,
    purchasePriceExcGst: 0,
    partnerCommissionRate: 0,
    isActive: true,
    franchiseeCommissions: {},
  });
  const [savingProduct, setSavingProduct] = useState<boolean>(false);

  // Franchisee Custom Commission Overrides Modal
  const [isFranchiseeMatrixOpen, setIsFranchiseeMatrixOpen] = useState<boolean>(false);
  const [matrixTargetProduct, setMatrixTargetProduct] = useState<ProductDoc | null>(null);
  const [matrixOverrides, setMatrixOverrides] = useState<Record<string, FranchiseeProductCommissionOverride>>({});
  const [matrixSearchQuery, setMatrixSearchQuery] = useState<string>('');
  const [matrixStateFilter, setMatrixStateFilter] = useState<string>('all');
  const [savingMatrix, setSavingMatrix] = useState<boolean>(false);

  // Bulk Import Modal
  const [isBulkImportOpen, setIsBulkImportOpen] = useState<boolean>(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      // 1. Fetch Products from API (auto-seeds from CSV if empty)
      const res = await fetch('/api/admin/products?includeInactive=true');
      if (res.ok) {
        const data = await res.json();
        if (data.products) {
          setProducts(data.products);
        }
      } else {
        const snap = await getDocs(collection(firestore, 'products'));
        const list: ProductDoc[] = snap.docs.map(d => {
          const docData = d.data();
          const salesPriceExcGst = Number(docData.salesPriceExcGst || 0);
          const salesPriceIncGst = docData.salesPriceIncGst != null
            ? Number(docData.salesPriceIncGst)
            : Number((salesPriceExcGst * 1.1).toFixed(2));
          return {
            id: d.id,
            internalId: String(docData.internalId || d.id),
            name: docData.name || docData.displayName || d.id,
            displayName: docData.displayName || docData.name || d.id,
            deliverySpeed: docData.deliverySpeed || 'Express',
            pricePlan: docData.pricePlan || '',
            carrier: docData.carrier || '',
            productWeight: docData.productWeight || '',
            productType: docData.productType || 'Satchel',
            salesPriceIncGst,
            salesPriceExcGst,
            purchasePriceExcGst: Number(docData.purchasePriceExcGst || 0),
            partnerCommissionRate: Number(docData.partnerCommissionRate || 0),
            isActive: docData.isActive !== false,
            franchiseeCommissions: docData.franchiseeCommissions || {},
          };
        });
        list.sort((a, b) => a.name.localeCompare(b.name));
        setProducts(list);
      }

      // 2. Fetch Franchisees
      const franSnap = await getDocs(collection(firestore, 'franchisees'));
      const franList: FranchiseeInfo[] = franSnap.docs.map(d => {
        const fd = d.data();
        return {
          id: d.id,
          internalId: String(fd.internalId || d.id),
          name: fd.name || `Franchisee ${d.id}`,
          territory: fd.territoryRaw || fd.territory || '',
          state: fd.state || (fd.territoryRaw?.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/i)?.[0] || ''),
        };
      });
      franList.sort((a, b) => a.name.localeCompare(b.name));
      setFranchisees(franList);
    } catch (err: any) {
      console.error('Failed to load products catalog:', err);
      toast({
        variant: 'destructive',
        title: 'Failed to load products',
        description: err.message || 'Could not load product catalog.'
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Dynamic Filter Options derived from loaded products
  const availablePricePlans = useMemo(() => {
    const set = new Set<string>(PRODUCT_PRICE_PLANS);
    products.forEach(p => { if (p.pricePlan) set.add(p.pricePlan); });
    return Array.from(set);
  }, [products]);

  const availableCarriers = useMemo(() => {
    const set = new Set<string>(PRODUCT_CARRIERS);
    products.forEach(p => { if (p.carrier) set.add(p.carrier); });
    return Array.from(set);
  }, [products]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>(PRODUCT_TYPES);
    products.forEach(p => { if (p.productType) set.add(p.productType); });
    return Array.from(set);
  }, [products]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      if (appliedFilters.statusFilter === 'active' && !p.isActive) return false;
      if (appliedFilters.statusFilter === 'inactive' && p.isActive) return false;

      if (appliedFilters.speedFilter !== 'all' && p.deliverySpeed?.toLowerCase() !== appliedFilters.speedFilter.toLowerCase()) return false;
      if (appliedFilters.pricePlanFilter !== 'all' && p.pricePlan?.toLowerCase() !== appliedFilters.pricePlanFilter.toLowerCase()) return false;
      if (appliedFilters.carrierFilter !== 'all' && p.carrier?.toLowerCase() !== appliedFilters.carrierFilter.toLowerCase()) return false;
      if (appliedFilters.productTypeFilter !== 'all' && p.productType?.toLowerCase() !== appliedFilters.productTypeFilter.toLowerCase()) return false;

      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchId = p.id?.toLowerCase().includes(q) || p.internalId?.toLowerCase().includes(q);
        const matchName = p.name?.toLowerCase().includes(q) || p.displayName?.toLowerCase().includes(q);
        const matchPlan = p.pricePlan?.toLowerCase().includes(q);
        const matchCarrier = p.carrier?.toLowerCase().includes(q);
        const matchWeight = p.productWeight?.toLowerCase().includes(q);
        if (!matchId && !matchName && !matchPlan && !matchCarrier && !matchWeight) return false;
      }

      return true;
    });
  }, [products, appliedFilters]);

  // Summary Metrics
  const metrics = useMemo(() => {
    const active = products.filter(p => p.isActive);
    const expressCount = active.filter(p => p.deliverySpeed?.toLowerCase() === 'express').length;
    const premiumCount = active.filter(p => p.deliverySpeed?.toLowerCase() === 'premium').length;
    const mpCarrierCount = active.filter(p => p.carrier?.toUpperCase() === 'MP').length;
    const partnerCarrierCount = active.filter(p => p.carrier?.toUpperCase() !== 'MP').length;
    const inactiveCount = products.filter(p => !p.isActive).length;

    const avgCommission = active.length > 0
      ? active.reduce((sum, p) => sum + Number(p.partnerCommissionRate || 0), 0) / active.length
      : 0;

    return {
      totalActive: active.length,
      expressCount,
      premiumCount,
      mpCarrierCount,
      partnerCarrierCount,
      inactiveCount,
      avgCommission,
    };
  }, [products]);

  const handleResetFilters = () => {
    resetFilters();
  };

  // Create / Edit Handlers
  const handleOpenCreateModal = () => {
    setSelectedProduct({
      id: '',
      internalId: '',
      name: '',
      displayName: '',
      deliverySpeed: 'Express',
      pricePlan: 'Express Business',
      carrier: 'MP',
      productWeight: '1kg',
      productType: 'Satchel',
      salesPriceIncGst: 0,
      salesPriceExcGst: 0,
      purchasePriceExcGst: 0,
      partnerCommissionRate: 0,
      isActive: true,
      franchiseeCommissions: {},
    });
    setModalMode('create');
    setIsProductModalOpen(true);
  };

  const handleOpenEditModal = (product: ProductDoc) => {
    setSelectedProduct({
      ...product,
      franchiseeCommissions: product.franchiseeCommissions || {},
    });
    setModalMode('edit');
    setIsProductModalOpen(true);
  };

  const handleSaveProduct = async () => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can create or edit products.'
      });
      return;
    }
    const idVal = (selectedProduct.internalId || selectedProduct.id || '').trim();
    if (!idVal) {
      toast({ variant: 'destructive', title: 'Internal ID is required', description: 'Please provide the NetSuite Internal ID.' });
      return;
    }
    if (!selectedProduct.name?.trim()) {
      toast({ variant: 'destructive', title: 'Product Name is required', description: 'Please provide a product name.' });
      return;
    }

    setSavingProduct(true);
    try {
      const payload = {
        ...selectedProduct,
        id: idVal,
        internalId: idVal,
        displayName: selectedProduct.displayName?.trim() || selectedProduct.name?.trim(),
      };

      if (modalMode === 'create') {
        const res = await fetch('/api/admin/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestorUid: user?.uid,
            product: payload
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to create product.');
        }
        toast({ title: 'Product Created', description: `Created ${payload.name} (ID: ${idVal}).` });
      } else {
        const targetId = selectedProduct.id || idVal;
        const res = await fetch(`/api/admin/products/${targetId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestorUid: user?.uid,
            updates: payload
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to update product.');
        }
        toast({ title: 'Product Updated', description: `Updated ${payload.name}.` });
      }

      setIsProductModalOpen(false);
      loadData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Failed to save product.'
      });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleActive = async (product: ProductDoc) => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can toggle product status.'
      });
      return;
    }
    try {
      const res = await fetch(`/api/admin/products/${product.id}?requestorUid=${user?.uid}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to toggle status.');
      }
      toast({
        title: data.isActive ? 'Product Activated' : 'Product Inactivated',
        description: `${product.name} is now ${data.isActive ? 'Active' : 'Inactive'}.`
      });
      setProducts(prev => prev.map(p => p.id === product.id ? { ...p, isActive: data.isActive } : p));
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: err.message || 'Could not update product status.'
      });
    }
  };

  // Franchisee Custom Commission Matrix Handlers
  const handleOpenFranchiseeMatrix = (product: ProductDoc) => {
    setMatrixTargetProduct(product);
    setMatrixOverrides(product.franchiseeCommissions ? JSON.parse(JSON.stringify(product.franchiseeCommissions)) : {});
    setMatrixSearchQuery('');
    setMatrixStateFilter('all');
    setIsFranchiseeMatrixOpen(true);
  };

  const handleUpdateFranchiseeOverride = (franId: string, franName: string, rateVal: number | undefined) => {
    setMatrixOverrides(prev => {
      if (rateVal === undefined || isNaN(rateVal)) {
        const copy = { ...prev };
        delete copy[franId];
        return copy;
      }
      return {
        ...prev,
        [franId]: {
          franchiseeId: franId,
          franchiseeName: franName,
          commissionRate: rateVal,
          updatedAt: new Date().toISOString(),
          updatedBy: userProfile?.displayName || user?.email || 'admin'
        }
      };
    });
  };

  const handleSaveFranchiseeMatrix = async () => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can update franchisee product commission rules.'
      });
      return;
    }
    if (!matrixTargetProduct) return;
    setSavingMatrix(true);
    try {
      const res = await fetch(`/api/admin/products/${matrixTargetProduct.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestorUid: user?.uid,
          updates: {
            franchiseeCommissions: matrixOverrides
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save franchisee commissions.');
      }
      toast({
        title: 'Franchisee Commissions Saved',
        description: `Saved custom commission rates for '${matrixTargetProduct.name}'.`
      });
      setProducts(prev => prev.map(p => p.id === matrixTargetProduct.id ? { ...p, franchiseeCommissions: matrixOverrides } : p));
      setIsFranchiseeMatrixOpen(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Could not save franchisee overrides.'
      });
    } finally {
      setSavingMatrix(false);
    }
  };

  const filteredMatrixFranchisees = useMemo(() => {
    return franchisees.filter(f => {
      if (matrixStateFilter !== 'all') {
        if (!f.state || !f.state.toUpperCase().includes(matrixStateFilter.toUpperCase())) return false;
      }
      if (matrixSearchQuery.trim()) {
        const q = matrixSearchQuery.toLowerCase().trim();
        const matchName = f.name?.toLowerCase().includes(q);
        const matchId = f.internalId?.toLowerCase().includes(q);
        const matchTerr = f.territory?.toLowerCase().includes(q);
        if (!matchName && !matchId && !matchTerr) return false;
      }
      return true;
    });
  }, [franchisees, matrixStateFilter, matrixSearchQuery]);

  // Export CSV matching exact NetSuite Price Plans format
  const handleExportCSV = () => {
    const grant = exportAccess.getApprovedGrant('Products Catalog CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Products Catalog CSV', `${products.length} products`);
      return;
    }
    const headers = [
      'Internal ID',
      'Name',
      'Delivery Speeds',
      'Price Plans',
      'Carrier',
      'Product Weight',
      'Product Type',
      'Display Name',
      'Sales Price (inc GST)',
      'Sales Price (exc GST)',
      'Purchase Price (exc GST)',
      'Partner Commission Rate',
      'Status'
    ];

    const rows = products.map(p => [
      `"${p.internalId || p.id}"`,
      `"${(p.name || '').replace(/"/g, '""')}"`,
      `"${p.deliverySpeed || ''}"`,
      `"${p.pricePlan || ''}"`,
      `"${p.carrier || ''}"`,
      `"${p.productWeight || ''}"`,
      `"${p.productType || ''}"`,
      `"${(p.displayName || p.name || '').replace(/"/g, '""')}"`,
      `"${Number(p.salesPriceIncGst || 0).toFixed(2)}"`,
      `"${Number(p.salesPriceExcGst || 0).toFixed(2)}"`,
      `"${Number(p.purchasePriceExcGst || 0).toFixed(2)}"`,
      `"${Number(p.partnerCommissionRate || 0).toFixed(2)}"`,
      `"${p.isActive ? 'Active' : 'Inactive'}"`
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `mailplus_products_price_plans_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderCarrierBadge = (carrier?: string) => {
    const c = (carrier || '').toUpperCase();
    if (c === 'MP') {
      return <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 text-xs font-semibold">MP</Badge>;
    }
    if (c === 'TOLL') {
      return <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-xs font-semibold">TOLL</Badge>;
    }
    if (c === 'STARTRACK') {
      return <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200 text-xs font-semibold">StarTrack</Badge>;
    }
    return <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs font-semibold">{carrier || 'N/A'}</Badge>;
  };

  if (loading) {
    return <FullScreenLoader message="Loading products & price plans catalog..." />;
  }

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Top Hero Banner Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center shrink-0 mt-0.5">
              <Box className="h-6 w-6 text-[#095c7b]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Customer Invoicing Products
                </h2>
                <Badge variant="outline" className="bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/20 text-xs font-semibold">
                  {metrics.totalActive} Active Invoicing Products
                </Badge>
              </div>
              <p className="text-sm text-slate-600 mt-1 max-w-3xl">
                Master catalog of billable parcel products, price plans, and carrier rates used for customer invoicing and franchisee commissions.
              </p>
              {!canEdit && (
                <div className="inline-flex items-center gap-2 px-3 py-1 mt-2.5 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-medium">
                  <Lock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span>Read-Only View: Creating and editing products is restricted to Admins and Finance Managers.</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="h-9 gap-1.5 bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-[#095c7b]' : 'text-slate-500'}`} />
              Refresh
            </Button>

            {canEdit && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBulkImportOpen(true)}
                className="h-9 gap-1.5 bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4 text-[#095c7b]" />
                Bulk Import CSV
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCSV}
              className="h-9 gap-1.5 bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Export Catalog
            </Button>

            {canEdit && (
              <Button
                size="sm"
                onClick={handleOpenCreateModal}
                className="h-9 gap-1.5 bg-[#095c7b] hover:bg-[#074760] text-white shadow-sm font-semibold px-4"
              >
                <Plus className="h-4 w-4" />
                Create New Product
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Summary KPI Cards (Interactive Quick Filters) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, speedFilter: prev.speedFilter === 'Express' ? 'all' : 'Express', statusFilter: 'active' }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.speedFilter === 'Express' ? 'ring-2 ring-[#095c7b] border-[#095c7b]' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Express Products
              </span>
              <div className="text-3xl font-bold text-[#095c7b]">
                {metrics.expressCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                Express Business & Merchant plans
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
              <Zap className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, speedFilter: prev.speedFilter === 'Premium' ? 'all' : 'Premium', statusFilter: 'active' }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.speedFilter === 'Premium' ? 'ring-2 ring-indigo-600 border-indigo-600' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Premium Products
              </span>
              <div className="text-3xl font-bold text-indigo-600">
                {metrics.premiumCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                StarTrack Business & Merchant plans
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <Award className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, carrierFilter: prev.carrierFilter === 'MP' ? 'all' : 'MP', statusFilter: 'active' }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.carrierFilter === 'MP' ? 'ring-2 ring-amber-500 border-amber-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Carrier Breakdown
              </span>
              <div className="text-3xl font-bold text-amber-600">
                {metrics.mpCarrierCount} <span className="text-sm font-medium text-slate-400">MP / {metrics.partnerCarrierCount} Partner</span>
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                MP vs TOLL & StarTrack carriers
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
              <Truck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-slate-200/80 bg-white shadow-sm">
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Avg. Franchisee Payout
              </span>
              <div className="text-3xl font-bold text-emerald-600">
                ${metrics.avgCommission.toFixed(2)}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                Partner commission rate per item
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <BadgeDollarSign className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Filter & Table Card */}
      <Card className="border-slate-200/80 shadow-sm bg-white rounded-2xl overflow-hidden">
        <CardHeader className="p-4 sm:p-5 border-b border-slate-100 bg-white space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Segmented Delivery Speed Filter Pills */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/80 border border-slate-200/60 w-fit">
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, speedFilter: 'all' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  appliedFilters.speedFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Products ({products.filter(p => appliedFilters.statusFilter === 'all' ? true : appliedFilters.statusFilter === 'active' ? p.isActive : !p.isActive).length})
              </button>
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, speedFilter: 'Express' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  appliedFilters.speedFilter === 'Express'
                    ? 'bg-[#095c7b] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Express ({metrics.expressCount})
              </button>
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, speedFilter: 'Premium' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  appliedFilters.speedFilter === 'Premium'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Premium ({metrics.premiumCount})
              </button>
            </div>

            {/* Search & Secondary Dropdown Filters */}
            <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
              {/* Search Input */}
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search by Internal ID, product name, weight, carrier..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="pl-9 pr-8 h-9 text-xs sm:text-sm bg-slate-50/60 border-slate-200 focus:bg-white transition-colors"
                />
                {draftFilters.searchQuery && (
                  <button
                    onClick={() => updateDraftFilter('searchQuery', '')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Price Plan Filter */}
              <Select value={draftFilters.pricePlanFilter} onValueChange={(val) => updateDraftFilter('pricePlanFilter', val)}>
                <SelectTrigger className="h-9 w-[165px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="All Price Plans" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Price Plans</SelectItem>
                  {availablePricePlans.map(plan => (
                    <SelectItem key={plan} value={plan}>{plan}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Carrier Filter */}
              <Select value={draftFilters.carrierFilter} onValueChange={(val) => updateDraftFilter('carrierFilter', val)}>
                <SelectTrigger className="h-9 w-[130px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="All Carriers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Carriers</SelectItem>
                  {availableCarriers.map(carrier => (
                    <SelectItem key={carrier} value={carrier}>{carrier}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Product Type Filter */}
              <Select value={draftFilters.productTypeFilter} onValueChange={(val) => updateDraftFilter('productTypeFilter', val)}>
                <SelectTrigger className="h-9 w-[130px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Packaging</SelectItem>
                  {availableTypes.map(t => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Status Filter */}
              <Select value={draftFilters.statusFilter} onValueChange={(val: any) => updateDraftFilter('statusFilter', val)}>
                <SelectTrigger className="h-9 w-[125px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active Only</SelectItem>
                  <SelectItem value="inactive">Inactive ({metrics.inactiveCount})</SelectItem>
                  <SelectItem value="all">All Status</SelectItem>
                </SelectContent>
              </Select>

              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                onReset={handleResetFilters}
                resetLabel="Reset"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/80 border-b border-slate-200">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[95px] pl-6 font-semibold text-xs uppercase tracking-wider text-slate-500">Status</TableHead>
                  <TableHead className="min-w-[260px] font-semibold text-xs uppercase tracking-wider text-slate-500">Product & Internal ID</TableHead>
                  <TableHead className="min-w-[155px] font-semibold text-xs uppercase tracking-wider text-slate-500">Speed & Price Plan</TableHead>
                  <TableHead className="min-w-[140px] font-semibold text-xs uppercase tracking-wider text-slate-500">Carrier & Spec</TableHead>
                  <TableHead className="min-w-[140px] text-right font-semibold text-xs uppercase tracking-wider text-slate-500">Sales Price</TableHead>
                  <TableHead className="min-w-[130px] text-right font-semibold text-xs uppercase tracking-wider text-slate-500">Purchase (Exc)</TableHead>
                  <TableHead className="min-w-[180px] text-right font-semibold text-xs uppercase tracking-wider text-slate-500">
                    Franchisee Commission
                  </TableHead>
                  <TableHead className="text-right pr-6 font-semibold text-xs uppercase tracking-wider text-slate-500 w-[135px]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProducts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-48 text-center text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2.5 max-w-sm mx-auto py-8">
                        <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                          <Box className="h-6 w-6" />
                        </div>
                        <span className="font-semibold text-sm text-slate-700">No products match your filters</span>
                        <p className="text-xs text-slate-500">
                          Try adjusting your search query, selecting a different Price Plan, or importing the NetSuite Price Plans CSV.
                        </p>
                        {hasActiveFilters && (
                          <Button variant="outline" size="sm" onClick={handleResetFilters} className="mt-1 h-8 text-xs">
                            Reset All Filters
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredProducts.map(product => {
                    const overrideCount = product.franchiseeCommissions ? Object.keys(product.franchiseeCommissions).length : 0;
                    const commRate = Number(product.partnerCommissionRate || 0);
                    const salesExc = Number(product.salesPriceExcGst || 0);
                    const salesInc = Number(product.salesPriceIncGst || 0);
                    const purchaseExc = Number(product.purchasePriceExcGst || 0);

                    return (
                      <TableRow
                        key={product.id}
                        className={`group hover:bg-slate-50/70 transition-colors border-b border-slate-100 last:border-0 ${
                          !product.isActive ? 'opacity-60 bg-slate-50/40' : ''
                        }`}
                      >
                        {/* Status */}
                        <TableCell className="pl-6 py-3.5">
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={product.isActive}
                              disabled={!canEdit}
                              onCheckedChange={() => handleToggleActive(product)}
                              className="data-[state=checked]:bg-emerald-600 disabled:opacity-50"
                              title={
                                !canEdit
                                  ? "Editing status requires Admin or Finance Manager permissions"
                                  : product.isActive
                                  ? "Active (Click to inactivate)"
                                  : "Inactive (Click to activate)"
                              }
                            />
                            <span className={`text-[11px] font-semibold ${product.isActive ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {product.isActive ? 'Active' : 'Off'}
                            </span>
                          </div>
                        </TableCell>

                        {/* Product Name & Internal ID */}
                        <TableCell className="py-3.5">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">
                                {product.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono text-[11px] font-medium bg-slate-100 border border-slate-200/70 px-1.5 py-0.5 rounded text-slate-600">
                                ID #{product.internalId || product.id}
                              </span>
                              {product.displayName && product.displayName !== product.name && (
                                <span className="line-clamp-1 text-slate-400" title={product.displayName}>
                                  {product.displayName}
                                </span>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* Speed & Price Plan */}
                        <TableCell className="py-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-1.5">
                              {product.deliverySpeed?.toLowerCase() === 'premium' ? (
                                <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[11px] font-semibold px-2 py-0">
                                  Premium
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 text-[11px] font-semibold px-2 py-0">
                                  {product.deliverySpeed || 'Express'}
                                </Badge>
                              )}
                            </div>
                            <span className="text-xs font-medium text-slate-600">
                              {product.pricePlan || 'Standard Plan'}
                            </span>
                          </div>
                        </TableCell>

                        {/* Carrier, Weight & Type */}
                        <TableCell className="py-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-1.5">
                              {renderCarrierBadge(product.carrier)}
                              {product.productWeight && (
                                <Badge variant="secondary" className="bg-slate-100 text-slate-700 font-mono text-[11px] px-1.5 py-0">
                                  {product.productWeight}
                                </Badge>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-500">
                              {product.productType || 'Satchel'}
                            </span>
                          </div>
                        </TableCell>

                        {/* Sales Price (Inc & Exc GST) */}
                        <TableCell className="py-3.5 text-right">
                          <div className="flex flex-col items-end">
                            <span className="text-sm font-bold text-slate-900 font-mono">
                              ${salesInc.toFixed(2)} <span className="text-[10px] font-normal text-slate-400">inc</span>
                            </span>
                            <span className="text-xs text-slate-500 font-mono">
                              ${salesExc.toFixed(2)} exc GST
                            </span>
                          </div>
                        </TableCell>

                        {/* Purchase Price (Exc GST) */}
                        <TableCell className="py-3.5 text-right">
                          {purchaseExc > 0 ? (
                            <span className="text-xs font-semibold text-slate-700 font-mono">
                              ${purchaseExc.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono">$0.00</span>
                          )}
                        </TableCell>

                        {/* Partner Commission Rate (Franchisee Commission) */}
                        <TableCell className="py-3.5 text-right">
                          <div className="flex flex-col items-end gap-1">
                            <Badge className="bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 font-mono text-xs font-bold px-2.5 py-0.5 shadow-none">
                              ${commRate.toFixed(2)} / unit
                            </Badge>
                            {overrideCount > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleOpenFranchiseeMatrix(product)}
                                className="text-[11px] font-semibold text-amber-700 hover:underline flex items-center gap-1"
                              >
                                <Users className="h-3 w-3" />
                                {overrideCount} Custom {overrideCount === 1 ? 'Override' : 'Overrides'}
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                Franchisee Payout
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Actions */}
                        <TableCell className="text-right pr-6 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleOpenEditModal(product)}
                                    className="h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 gap-1"
                                  >
                                    {canEdit ? (
                                      <>
                                        <Edit3 className="h-3.5 w-3.5" />
                                        Edit
                                      </>
                                    ) : (
                                      <>
                                        <Eye className="h-3.5 w-3.5" />
                                        View
                                      </>
                                    )}
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {canEdit ? 'Edit Product Pricing & Commission' : 'View Product Pricing & Commission (Read-Only)'}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>

                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleOpenFranchiseeMatrix(product)}
                                    className="h-8 w-8 text-[#095c7b] hover:text-[#074760] hover:bg-[#095c7b]/10"
                                    aria-label="Configure Franchisee Product Commission Overrides"
                                  >
                                    <Users className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {canEdit ? 'Franchisee Commission Overrides' : 'View Franchisee Commission Overrides (Read-Only)'}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Table Footer Summary */}
          <div className="px-6 py-3.5 bg-slate-50/60 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
            <div>
              Showing <span className="font-semibold text-slate-800">{filteredProducts.length}</span> of{' '}
              <span className="font-semibold text-slate-800">{products.length}</span> products
            </div>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#095c7b]" />
                {metrics.expressCount} Express Items
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-indigo-600" />
                {metrics.premiumCount} Premium Items
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ========================================================================= */}
      {/* CREATE & EDIT PRODUCT DIALOG                                               */}
      {/* ========================================================================= */}
      <Dialog open={isProductModalOpen} onOpenChange={setIsProductModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0 bg-white rounded-2xl border-slate-200">
          <DialogHeader className="p-6 pb-4 border-b border-slate-100 bg-slate-50/60">
            <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
                <Box className="h-5 w-5" />
              </div>
              {modalMode === 'create'
                ? 'Create New Product Item'
                : canEdit
                ? `Edit Product: ${selectedProduct.name}`
                : `View Product: ${selectedProduct.name}`}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 pt-1">
              {!canEdit
                ? 'Viewing product specifications, pricing, and partner commission rates (Read-Only).'
                : 'Configure NetSuite non-inventory product specifications, price plan assignment, GST pricing, and franchisee partner commission rate.'}
            </DialogDescription>
          </DialogHeader>

          <fieldset disabled={!canEdit} className="contents">
            <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Internal ID */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">NetSuite Internal ID <span className="text-red-500">*</span></Label>
                <Input
                  placeholder="e.g. 10190, 10806"
                  value={selectedProduct.internalId || selectedProduct.id || ''}
                  onChange={(e) => setSelectedProduct(prev => ({ ...prev, internalId: e.target.value, id: e.target.value }))}
                  disabled={modalMode === 'edit'}
                  className="text-xs font-mono font-bold h-9 bg-white"
                />
              </div>

              {/* Delivery Speed */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Delivery Speed <span className="text-red-500">*</span></Label>
                <Select
                  value={selectedProduct.deliverySpeed || 'Express'}
                  onValueChange={(val) => setSelectedProduct(prev => ({ ...prev, deliverySpeed: val }))}
                >
                  <SelectTrigger className="text-xs h-9 bg-white">
                    <SelectValue placeholder="Select speed" />
                  </SelectTrigger>
                  <SelectContent>
                    {PRODUCT_DELIVERY_SPEEDS.map(s => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Product Name */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold text-slate-700">Product Name <span className="text-red-500">*</span></Label>
                <Input
                  placeholder="e.g. MailPlus Express - 1kg Business (MP)"
                  value={selectedProduct.name || ''}
                  onChange={(e) => setSelectedProduct(prev => ({ ...prev, name: e.target.value, displayName: prev.displayName || e.target.value }))}
                  className="text-xs h-9 bg-white"
                />
              </div>

              {/* Display Name */}
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold text-slate-700">Display Name</Label>
                <Input
                  placeholder="e.g. MailPlus Express - 1kg Business (MP)"
                  value={selectedProduct.displayName || ''}
                  onChange={(e) => setSelectedProduct(prev => ({ ...prev, displayName: e.target.value }))}
                  className="text-xs h-9 bg-white"
                />
              </div>

              {/* Price Plan */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Price Plan</Label>
                <Select
                  value={selectedProduct.pricePlan || 'Express Business'}
                  onValueChange={(val) => setSelectedProduct(prev => ({ ...prev, pricePlan: val }))}
                >
                  <SelectTrigger className="text-xs h-9 bg-white">
                    <SelectValue placeholder="Select price plan" />
                  </SelectTrigger>
                  <SelectContent>
                    {availablePricePlans.map(plan => (
                      <SelectItem key={plan} value={plan}>{plan}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Carrier */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Carrier</Label>
                <Select
                  value={selectedProduct.carrier || 'MP'}
                  onValueChange={(val) => setSelectedProduct(prev => ({ ...prev, carrier: val }))}
                >
                  <SelectTrigger className="text-xs h-9 bg-white">
                    <SelectValue placeholder="Select carrier" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableCarriers.map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Product Weight */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Product Weight / Size</Label>
                <Input
                  placeholder="e.g. 500g, 1kg, 3kg, 5kg, 10kg, 20kg, B4, C5, DL"
                  value={selectedProduct.productWeight || ''}
                  onChange={(e) => setSelectedProduct(prev => ({ ...prev, productWeight: e.target.value }))}
                  className="text-xs font-mono h-9 bg-white"
                />
              </div>

              {/* Product Type */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Packaging Type</Label>
                <Select
                  value={selectedProduct.productType || 'Satchel'}
                  onValueChange={(val) => setSelectedProduct(prev => ({ ...prev, productType: val }))}
                >
                  <SelectTrigger className="text-xs h-9 bg-white">
                    <SelectValue placeholder="Select packaging" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableTypes.map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Pricing & Partner Commission Section */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Pricing & Franchisee Commission ($ AUD)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Sales Price Exc GST */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Sales Price (exc GST)</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-semibold">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={selectedProduct.salesPriceExcGst ?? ''}
                      onChange={(e) => {
                        const exc = parseFloat(e.target.value) || 0;
                        setSelectedProduct(prev => ({
                          ...prev,
                          salesPriceExcGst: exc,
                          salesPriceIncGst: Number((exc * 1.1).toFixed(2)),
                        }));
                      }}
                      className="pl-7 text-xs font-mono font-bold h-9 bg-white"
                    />
                  </div>
                </div>

                {/* Sales Price Inc GST */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Sales Price (inc GST)</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-semibold">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={selectedProduct.salesPriceIncGst ?? ''}
                      onChange={(e) => setSelectedProduct(prev => ({ ...prev, salesPriceIncGst: parseFloat(e.target.value) || 0 }))}
                      className="pl-7 text-xs font-mono font-bold h-9 bg-white"
                    />
                  </div>
                </div>

                {/* Purchase Price Exc GST */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Purchase Price (exc GST)</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-semibold">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={selectedProduct.purchasePriceExcGst ?? ''}
                      onChange={(e) => setSelectedProduct(prev => ({ ...prev, purchasePriceExcGst: parseFloat(e.target.value) || 0 }))}
                      className="pl-7 text-xs font-mono h-9 bg-white"
                    />
                  </div>
                </div>

                {/* Partner Commission Rate */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-emerald-800">
                    Partner Commission Rate (Franchisee Payout $) <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-emerald-700 font-bold">$</span>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={selectedProduct.partnerCommissionRate ?? ''}
                      onChange={(e) => setSelectedProduct(prev => ({ ...prev, partnerCommissionRate: parseFloat(e.target.value) || 0 }))}
                      className="pl-7 text-xs font-mono font-bold h-9 bg-emerald-50/40 border-emerald-300 text-emerald-900"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
          </fieldset>

          <DialogFooter className="p-4 px-6 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsProductModalOpen(false)}
              disabled={savingProduct}
            >
              {canEdit ? 'Cancel' : 'Close'}
            </Button>
            {canEdit && (
              <Button
                size="sm"
                onClick={handleSaveProduct}
                disabled={savingProduct}
                className="bg-[#095c7b] hover:bg-[#074760] text-white px-4 font-semibold"
              >
                {savingProduct ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin mr-1.5" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-1.5" />
                    {modalMode === 'create' ? 'Create Product' : 'Save Changes'}
                  </>
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* FRANCHISEE PRODUCT COMMISSION OVERRIDES DIALOG                            */}
      {/* ========================================================================= */}
      <Dialog open={isFranchiseeMatrixOpen} onOpenChange={setIsFranchiseeMatrixOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 bg-white rounded-2xl border-slate-200">
          <DialogHeader className="p-6 pb-4 border-b border-slate-100 bg-slate-50/60">
            <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-5 w-5 text-[#095c7b]" />
              Franchisee Commission Overrides: {matrixTargetProduct?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 mt-1">
              {!canEdit ? (
                <span>Viewing franchisee commission overrides (Read-Only).</span>
              ) : (
                <>
                  Default Partner Commission Rate:{' '}
                  <strong className="text-emerald-700 font-mono">
                    ${Number(matrixTargetProduct?.partnerCommissionRate || 0).toFixed(2)} / unit
                  </strong>{' '}
                  • Sales Price (exc GST): <strong className="font-mono">${Number(matrixTargetProduct?.salesPriceExcGst || 0).toFixed(2)}</strong>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 px-6 border-b border-slate-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search franchisee by name, ID, or territory..."
                value={matrixSearchQuery}
                onChange={(e) => setMatrixSearchQuery(e.target.value)}
                className="pl-8 h-8 text-xs bg-slate-50/60"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs text-slate-500 whitespace-nowrap">State:</span>
              <Select value={matrixStateFilter} onValueChange={setMatrixStateFilter}>
                <SelectTrigger className="h-8 w-24 text-xs bg-white">
                  <SelectValue placeholder="All States" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="NSW">NSW</SelectItem>
                  <SelectItem value="VIC">VIC</SelectItem>
                  <SelectItem value="QLD">QLD</SelectItem>
                  <SelectItem value="WA">WA</SelectItem>
                  <SelectItem value="SA">SA</SelectItem>
                  <SelectItem value="TAS">TAS</SelectItem>
                  <SelectItem value="ACT">ACT</SelectItem>
                </SelectContent>
              </Select>
              <Badge variant="secondary" className="text-xs font-semibold bg-slate-100 text-slate-700">
                {filteredMatrixFranchisees.length} Franchisees
              </Badge>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-[300px]">
            <Table>
              <TableHeader className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                <TableRow>
                  <TableHead className="pl-6 font-semibold text-xs text-slate-600">Franchisee & Territory</TableHead>
                  <TableHead className="w-[150px] font-semibold text-xs text-slate-600">Default Rate</TableHead>
                  <TableHead className="w-[180px] font-semibold text-xs text-slate-600">Custom Commission ($)</TableHead>
                  <TableHead className="w-[80px] pr-6 text-right font-semibold text-xs text-slate-600">Reset</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMatrixFranchisees.map(f => {
                  const override = matrixOverrides[f.internalId];
                  const isOverridden = override?.commissionRate !== undefined;

                  return (
                    <TableRow key={f.internalId} className={`hover:bg-slate-50/80 ${isOverridden ? 'bg-amber-50/30' : ''}`}>
                      <TableCell className="pl-6">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            {f.name}
                            {isOverridden && (
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-amber-300 bg-amber-50 text-amber-800 font-semibold">
                                Custom
                              </Badge>
                            )}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            ID: {f.internalId} {f.state ? `• ${f.state}` : ''} {f.territory ? `(${f.territory})` : ''}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs font-mono text-slate-600">
                          ${Number(matrixTargetProduct?.partnerCommissionRate || 0).toFixed(2)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="relative max-w-[140px]">
                          <span className="absolute left-2.5 top-2 text-xs text-slate-400 font-bold">$</span>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canEdit}
                            placeholder={Number(matrixTargetProduct?.partnerCommissionRate || 0).toFixed(2)}
                            value={override?.commissionRate ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? undefined : parseFloat(e.target.value);
                              handleUpdateFranchiseeOverride(f.internalId, f.name, val);
                            }}
                            className="h-8 pl-6 text-xs font-mono font-bold bg-white disabled:opacity-60"
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        {isOverridden && canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleUpdateFranchiseeOverride(f.internalId, f.name, undefined)}
                            className="h-7 w-7 text-slate-400 hover:text-red-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <DialogFooter className="p-4 px-6 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div className="text-xs text-slate-500">
              <strong className="text-slate-800">{Object.keys(matrixOverrides).length}</strong> custom franchisee overrides configured.
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setIsFranchiseeMatrixOpen(false)} disabled={savingMatrix}>
                {canEdit ? 'Cancel' : 'Close'}
              </Button>
              {canEdit && (
                <Button
                  size="sm"
                  onClick={handleSaveFranchiseeMatrix}
                  disabled={savingMatrix}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
                >
                  {savingMatrix ? 'Saving...' : 'Save Commission Overrides'}
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* BULK IMPORT PRODUCTS CSV MODAL                                             */}
      {/* ========================================================================= */}
      <Dialog open={isBulkImportOpen} onOpenChange={setIsBulkImportOpen}>
        <DialogContent className="max-w-2xl bg-white rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Upload className="h-5 w-5 text-[#095c7b]" />
              Bulk Import Products & Price Plans CSV
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Upload a NetSuite Price Plans CSV file or sync the default 48-product catalog directly to Firestore.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            <BulkImportProducts onSuccess={() => { setIsBulkImportOpen(false); loadData(true); }} />
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => { setIsBulkImportOpen(false); loadData(true); }}>
              Close & Refresh
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}

