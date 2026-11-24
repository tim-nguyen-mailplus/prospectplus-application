'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { 
  Plus, 
  Search, 
  Edit3, 
  RefreshCw, 
  Percent, 
  Check, 
  X, 
  Layers, 
  Tag, 
  Users, 
  Download, 
  Upload, 
  Info, 
  Lock, 
  SlidersHorizontal,
  Sparkles,
  Filter,
  Package,
  CheckCircle2,
  ShieldCheck,
  Briefcase,
  ArrowUpRight,
  RotateCcw,
  DollarSign,
  FileText,
  Database,
  Store,
  BarChart3,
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
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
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
  ServiceLineItemDoc, 
  CommissionModelType, 
  COMMISSION_MODEL_OPTIONS, 
  SERVICE_CATEGORIES, 
  FREQUENCY_PRESETS,
  FranchiseeServiceCommissionOverride,
  calculateServiceCommissionEstimate
} from '@/lib/services-types';
import { BulkImportServices } from '@/components/admin/bulk-import-services';

interface FranchiseeInfo {
  id: string;
  internalId: string;
  name: string;
  territory?: string;
  state?: string;
  commissionRate?: number; // Franchisee's default standard commission % (e.g. 0.70)
}

export function ServiceLineItemsManager() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Services Catalog');
  const canEdit = canManageInvoicingCatalog(userProfile, isSuperAdmin, user?.uid);

  // State for services & franchisees
  const [services, setServices] = useState<ServiceLineItemDoc[]>([]);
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
    typeFilter: 'all' | 'service' | 'extra';
    categoryFilter: string;
    commissionModelFilter: string;
    statusFilter: 'active' | 'inactive' | 'all';
  }>({
    searchQuery: '',
    typeFilter: 'all',
    categoryFilter: 'all',
    commissionModelFilter: 'all',
    statusFilter: 'active',
  });

  // Modal State for Create / Edit Service
  const [isServiceModalOpen, setIsServiceModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [selectedService, setSelectedService] = useState<Partial<ServiceLineItemDoc>>({
    code: '',
    netsuiteItemName: '',
    netsuiteItemId: '',
    itemType: 'service',
    category: 'Postal',
    basePrice: 0,
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    gstApplicable: 'Yes',
    partnerCommissionAccount: 'Franchise Commissions',
    partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
    partnerCommissionRate: '',
    description: '',
    isActive: true,
    franchiseeCommissions: {},
  });
  const [activeModalTab, setActiveModalTab] = useState<string>('general');
  const [savingService, setSavingService] = useState<boolean>(false);

  // Modal State for Franchisee Commissions Matrix
  const [isFranchiseeMatrixOpen, setIsFranchiseeMatrixOpen] = useState<boolean>(false);
  const [matrixTargetService, setMatrixTargetService] = useState<ServiceLineItemDoc | null>(null);
  const [matrixOverrides, setMatrixOverrides] = useState<Record<string, FranchiseeServiceCommissionOverride>>({});
  const [matrixSearchQuery, setMatrixSearchQuery] = useState<string>('');
  const [matrixStateFilter, setMatrixStateFilter] = useState<string>('all');
  const [savingMatrix, setSavingMatrix] = useState<boolean>(false);

  // Bulk Import Modal
  const [isBulkImportOpen, setIsBulkImportOpen] = useState<boolean>(false);

  // Fetch Services & Franchisees
  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      // 1. Fetch Services
      const res = await fetch('/api/admin/services?includeInactive=true');
      if (res.ok) {
        const data = await res.json();
        if (data.services) {
          setServices(data.services);
        }
      } else {
        // Fallback to direct Firestore
        const snap = await getDocs(collection(firestore, 'services'));
        const list: ServiceLineItemDoc[] = snap.docs.map(d => {
          const docData = d.data();
          const rawCat = String(docData.category || '').trim();
          const isExtra = docData.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
          const basePrice = docData.basePrice != null && !isNaN(Number(docData.basePrice))
            ? Number(docData.basePrice)
            : (docData.defaultRate != null && !isNaN(Number(docData.defaultRate)) ? Number(docData.defaultRate) : 0);

          return {
            id: d.id,
            code: docData.code || d.id,
            netsuiteItemName: docData.netsuiteItemName || docData.name || docData.code || d.id,
            netsuiteItemId: docData.netsuiteItemId ? String(docData.netsuiteItemId) : undefined,
            itemType: (docData.itemType || (isExtra ? 'extra' : 'service')) as 'service' | 'extra',
            category: docData.category || (isExtra ? 'Extras' : 'Services'),
            basePrice,
            defaultRate: basePrice,
            isFixedRate: docData.isFixedRate === true,
            defaultFrequency: docData.defaultFrequency || (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri'),
            gstApplicable: docData.gstApplicable ?? 'Yes',
            partnerCommissionAccount: docData.partnerCommissionAccount || 'Franchise Commissions',
            partnerCommissionModel: (docData.partnerCommissionModel || 'Percentage of Sales - Franchisee Defined') as CommissionModelType,
            partnerCommissionRate: docData.partnerCommissionRate ?? '',
            description: docData.description || '',
            isActive: docData.isActive !== false,
            isLegacy: Boolean(docData.isLegacy),
            franchiseeCommissions: docData.franchiseeCommissions || {},
          };
        });
        list.sort((a, b) => a.code.localeCompare(b.code));
        setServices(list);
      }

      // 2. Fetch Franchisees
      const franSnap = await getDocs(collection(firestore, 'franchisees'));
      const franList: FranchiseeInfo[] = franSnap.docs.map(d => {
        const fd = d.data();
        let commRate = 0.70; // 70% default
        if (fd.commissionRate != null) {
          const num = Number(fd.commissionRate);
          if (!isNaN(num)) {
            commRate = num > 1 ? num / 100 : num;
          }
        }
        return {
          id: d.id,
          internalId: String(fd.internalId || d.id),
          name: fd.name || `Franchisee ${d.id}`,
          territory: fd.territoryRaw || fd.territory || '',
          state: fd.state || (fd.territoryRaw?.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/i)?.[0] || ''),
          commissionRate: commRate,
        };
      });

      franList.sort((a, b) => a.name.localeCompare(b.name));
      setFranchisees(franList);

    } catch (err: any) {
      console.error('Failed to load services or franchisees:', err);
      toast({
        variant: 'destructive',
        title: 'Failed to load data',
        description: err.message || 'Could not fetch services catalog.'
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filtered Services List
  const filteredServices = useMemo(() => {
    return services.filter(service => {
      // Status Filter
      if (appliedFilters.statusFilter === 'active' && !service.isActive) return false;
      if (appliedFilters.statusFilter === 'inactive' && service.isActive) return false;

      // Type Filter
      if (appliedFilters.typeFilter !== 'all' && service.itemType !== appliedFilters.typeFilter) return false;

      // Category Filter
      if (appliedFilters.categoryFilter !== 'all' && service.category?.toLowerCase() !== appliedFilters.categoryFilter.toLowerCase()) return false;

      // Commission Model Filter
      if (appliedFilters.commissionModelFilter !== 'all' && service.partnerCommissionModel !== appliedFilters.commissionModelFilter) return false;

      // Search Query
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchesCode = service.code?.toLowerCase().includes(q);
        const matchesName = service.netsuiteItemName?.toLowerCase().includes(q);
        const matchesId = service.netsuiteItemId?.toLowerCase().includes(q) || service.id?.toLowerCase().includes(q);
        const matchesCat = service.category?.toLowerCase().includes(q);
        const matchesDesc = service.description?.toLowerCase().includes(q);
        if (!matchesCode && !matchesName && !matchesId && !matchesCat && !matchesDesc) {
          return false;
        }
      }

      return true;
    });
  }, [services, appliedFilters]);

  // Summary Metrics
  const metrics = useMemo(() => {
    const active = services.filter(s => s.isActive);
    const servicesCount = active.filter(s => s.itemType === 'service').length;
    const extrasCount = active.filter(s => s.itemType === 'extra').length;
    const fixedRateCount = active.filter(s => s.isFixedRate).length;
    const inactiveCount = services.filter(s => !s.isActive).length;

    const franDefinedCount = active.filter(s => s.partnerCommissionModel === 'Percentage of Sales - Franchisee Defined').length;
    const itemDefinedCount = active.filter(s => s.partnerCommissionModel === 'Percentage of Sales - Item Defined' || s.partnerCommissionModel === 'Unit Rate - Item Defined').length;
    const hundredPercentCount = active.filter(s => s.partnerCommissionModel === '100% Franchisee Commission').length;
    const noCommCount = active.filter(s => s.partnerCommissionModel === 'No Franchisee Commission').length;

    return {
      totalActive: active.length,
      servicesCount,
      extrasCount,
      fixedRateCount,
      inactiveCount,
      franDefinedCount,
      itemDefinedCount,
      hundredPercentCount,
      noCommCount,
    };
  }, [services]);

  const handleResetFilters = () => {
    resetFilters();
  };

  // Open modal to Create New Service
  const handleOpenCreateModal = () => {
    setSelectedService({
      id: '',
      code: '',
      netsuiteItemName: '',
      netsuiteItemId: '',
      itemType: 'service',
      category: 'Postal',
      basePrice: 0,
      isFixedRate: false,
      defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
      gstApplicable: 'Yes',
      partnerCommissionAccount: 'Franchise Commissions',
      partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
      partnerCommissionRate: '',
      description: '',
      isActive: true,
      franchiseeCommissions: {},
    });
    setModalMode('create');
    setActiveModalTab('general');
    setIsServiceModalOpen(true);
  };

  // Open modal to Edit Service
  const handleOpenEditModal = (service: ServiceLineItemDoc) => {
    setSelectedService({
      ...service,
      franchiseeCommissions: service.franchiseeCommissions || {}
    });
    setModalMode('edit');
    setActiveModalTab('general');
    setIsServiceModalOpen(true);
  };

  // Save Service (Create or Update)
  const handleSaveService = async () => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can create or edit service line items.'
      });
      return;
    }
    if (!selectedService.code?.trim()) {
      toast({ variant: 'destructive', title: 'Code is required', description: 'Please provide a short code for the service.' });
      return;
    }
    if (!selectedService.netsuiteItemName?.trim()) {
      toast({ variant: 'destructive', title: 'Name is required', description: 'Please provide a NetSuite item name.' });
      return;
    }

    setSavingService(true);
    try {
      if (modalMode === 'create') {
        const res = await fetch('/api/admin/services', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestorUid: user?.uid,
            service: selectedService
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to create service.');
        }
        toast({ title: 'Service Created', description: `Successfully created ${selectedService.code}.` });
      } else {
        const serviceId = selectedService.id || selectedService.code;
        const res = await fetch(`/api/admin/services/${serviceId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestorUid: user?.uid,
            updates: selectedService
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to update service.');
        }
        toast({ title: 'Service Updated', description: `Successfully updated ${selectedService.code}.` });
      }

      setIsServiceModalOpen(false);
      loadData(true);
    } catch (err: any) {
      console.error('Error saving service:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Failed to save service line item.'
      });
    } finally {
      setSavingService(false);
    }
  };

  // Toggle Active / Inactive Status
  const handleToggleActive = async (service: ServiceLineItemDoc) => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can toggle service status.'
      });
      return;
    }
    try {
      const res = await fetch(`/api/admin/services/${service.id}?requestorUid=${user?.uid}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to toggle status.');
      }
      toast({
        title: data.isActive ? 'Service Activated' : 'Service Inactivated',
        description: `${service.code} is now ${data.isActive ? 'Active' : 'Inactive'}.`
      });

      // Update local state immediately
      setServices(prev => prev.map(s => s.id === service.id ? { ...s, isActive: data.isActive } : s));
    } catch (err: any) {
      console.error('Error toggling active status:', err);
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: err.message || 'Failed to update service status.'
      });
    }
  };

  // Open Franchisee Commission Matrix for a specific service
  const handleOpenFranchiseeMatrix = (service: ServiceLineItemDoc) => {
    setMatrixTargetService(service);
    setMatrixOverrides(service.franchiseeCommissions ? JSON.parse(JSON.stringify(service.franchiseeCommissions)) : {});
    setMatrixSearchQuery('');
    setMatrixStateFilter('all');
    setIsFranchiseeMatrixOpen(true);
  };

  // Update a single Franchisee's override in matrix
  const handleUpdateFranchiseeOverride = (
    franId: string, 
    franName: string, 
    field: keyof FranchiseeServiceCommissionOverride, 
    value: any
  ) => {
    setMatrixOverrides(prev => {
      const current = prev[franId] || {
        franchiseeId: franId,
        franchiseeName: franName,
        commissionModel: undefined,
        commissionRate: undefined,
        customBaseRate: undefined,
      };

      const updated = {
        ...current,
        [field]: value,
        updatedAt: new Date().toISOString(),
        updatedBy: userProfile?.displayName || user?.email || 'admin'
      };

      return {
        ...prev,
        [franId]: updated
      };
    });
  };

  // Reset a single Franchisee's override back to default
  const handleResetFranchiseeOverride = (franId: string) => {
    setMatrixOverrides(prev => {
      const copy = { ...prev };
      delete copy[franId];
      return copy;
    });
  };

  // Matrix Filtered Franchisees
  const filteredMatrixFranchisees = useMemo(() => {
    return franchisees.filter(f => {
      if (matrixStateFilter !== 'all') {
        if (!f.state || !f.state.toUpperCase().includes(matrixStateFilter.toUpperCase())) {
          return false;
        }
      }
      if (matrixSearchQuery.trim()) {
        const q = matrixSearchQuery.toLowerCase().trim();
        const matchesName = f.name?.toLowerCase().includes(q);
        const matchesId = f.internalId?.toLowerCase().includes(q);
        const matchesTerr = f.territory?.toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesTerr) return false;
      }
      return true;
    });
  }, [franchisees, matrixStateFilter, matrixSearchQuery]);

  // Bulk Apply Model to Filtered Franchisees
  const handleBulkApplyModel = (model: CommissionModelType, rate?: number) => {
    const updated: Record<string, FranchiseeServiceCommissionOverride> = { ...matrixOverrides };
    filteredMatrixFranchisees.forEach(f => {
      updated[f.internalId] = {
        franchiseeId: f.internalId,
        franchiseeName: f.name,
        commissionModel: model,
        commissionRate: rate !== undefined ? rate : undefined,
        updatedAt: new Date().toISOString(),
        updatedBy: userProfile?.displayName || 'admin'
      };
    });
    setMatrixOverrides(updated);
    toast({
      title: 'Bulk Structure Applied',
      description: `Applied '${model}' to ${filteredMatrixFranchisees.length} franchisees.`
    });
  };

  // Save Franchisee Commissions Matrix
  const handleSaveFranchiseeMatrix = async () => {
    if (!canEdit) {
      toast({
        variant: 'destructive',
        title: 'Action Restricted',
        description: 'Only Admins and Finance Managers can update franchisee commission matrix rules.'
      });
      return;
    }
    if (!matrixTargetService) return;

    setSavingMatrix(true);
    try {
      const res = await fetch(`/api/admin/services/${matrixTargetService.id}`, {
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
        throw new Error(data.message || 'Failed to update franchisee commissions.');
      }

      toast({
        title: 'Franchisee Commissions Saved',
        description: `Saved custom commission rules for '${matrixTargetService.code}'.`
      });

      // Update local state
      setServices(prev => prev.map(s => s.id === matrixTargetService.id ? { ...s, franchiseeCommissions: matrixOverrides } : s));
      setIsFranchiseeMatrixOpen(false);
    } catch (err: any) {
      console.error('Failed to save matrix:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Could not save franchisee commission overrides.'
      });
    } finally {
      setSavingMatrix(false);
    }
  };

  // Export Services to CSV
  const handleExportCSV = () => {
    const grant = exportAccess.getApprovedGrant('Services Catalog CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Services Catalog CSV', `${services.length} services`);
      return;
    }
    const headers = [
      'Internal ID',
      'Code',
      'NetSuite Item Name',
      'NetSuite Item ID',
      'Item Type',
      'Category',
      'Base Price / Rate ($)',
      'Is Fixed Rate',
      'Default Frequency',
      'GST Applicable',
      'Partner Commission Account',
      'Partner Commission Model',
      'Partner Commission Rate',
      'Custom Franchisee Overrides Count',
      'Status',
      'Description'
    ];

    const rows = services.map(s => {
      const overrideCount = s.franchiseeCommissions ? Object.keys(s.franchiseeCommissions).length : 0;
      return [
        `"${s.id}"`,
        `"${s.code.replace(/"/g, '""')}"`,
        `"${s.netsuiteItemName.replace(/"/g, '""')}"`,
        `"${s.netsuiteItemId || ''}"`,
        `"${s.itemType}"`,
        `"${s.category || ''}"`,
        `"${s.basePrice.toFixed(2)}"`,
        `"${s.isFixedRate ? 'Yes' : 'No'}"`,
        `"${s.defaultFrequency || ''}"`,
        `"${s.gstApplicable ?? 'Yes'}"`,
        `"${s.partnerCommissionAccount || ''}"`,
        `"${s.partnerCommissionModel || ''}"`,
        `"${s.partnerCommissionRate ?? ''}"`,
        `"${overrideCount}"`,
        `"${s.isActive ? 'Active' : 'Inactive'}"`,
        `"${(s.description || '').replace(/"/g, '""')}"`
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `mailplus_services_catalog_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper Badge for Commission Model
  const renderCommissionModelBadge = (model?: string, rate?: any) => {
    switch (model) {
      case '100% Franchisee Commission':
        return (
          <Badge className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-xs font-semibold px-2.5 py-0.5 shadow-none">
            100% Franchisee Commission
          </Badge>
        );
      case 'No Franchisee Commission':
        return (
          <Badge variant="secondary" className="bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200 text-xs font-semibold px-2.5 py-0.5 shadow-none">
            No Commission (0%)
          </Badge>
        );
      case 'Unit Rate - Item Defined':
        return (
          <Badge className="bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-xs font-semibold px-2.5 py-0.5 shadow-none">
            Unit Rate {rate ? `($${Number(rate).toFixed(2)} / unit)` : ''}
          </Badge>
        );
      case 'Percentage of Sales - Item Defined':
        return (
          <Badge className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold px-2.5 py-0.5 shadow-none">
            Item Defined {rate ? `(${rate}%)` : ''}
          </Badge>
        );
      case 'Percentage of Sales - Franchisee Defined':
      default:
        return (
          <Badge className="bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/15 border border-[#095c7b]/25 text-xs font-semibold px-2.5 py-0.5 shadow-none">
            Franchisee Defined (%)
          </Badge>
        );
    }
  };

  // Helper Badge for Category
  const renderCategoryBadge = (category?: string) => {
    const cat = category || 'General';
    const lower = cat.toLowerCase();
    if (lower.includes('postal')) {
      return <Badge variant="outline" className="bg-sky-50/70 text-sky-700 border-sky-200 text-xs font-medium">{cat}</Badge>;
    }
    if (lower.includes('parcel')) {
      return <Badge variant="outline" className="bg-purple-50/70 text-purple-700 border-purple-200 text-xs font-medium">{cat}</Badge>;
    }
    if (lower.includes('bank')) {
      return <Badge variant="outline" className="bg-teal-50/70 text-teal-700 border-teal-200 text-xs font-medium">{cat}</Badge>;
    }
    if (lower.includes('hand') || lower.includes('delivery')) {
      return <Badge variant="outline" className="bg-blue-50/70 text-blue-700 border-blue-200 text-xs font-medium">{cat}</Badge>;
    }
    if (lower.includes('extra') || lower.includes('ancillary')) {
      return <Badge variant="outline" className="bg-amber-50/70 text-amber-700 border-amber-200 text-xs font-medium">{cat}</Badge>;
    }
    return <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs font-medium">{cat}</Badge>;
  };

  if (loading) {
    return <FullScreenLoader message="Loading service catalog & commission rules..." />;
  }

  return (
    <div className="flex flex-col gap-6 w-full max-w-7xl mx-auto pb-16">
      {/* Top Hero Banner Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-4">
        {/* Clean 2-Page Module Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="inline-flex items-center rounded-xl bg-slate-100/90 p-1 gap-1">
            <Link
              href="/admin/chart-of-accounts"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-white/60 transition-all"
            >
              <DollarSign className="h-3.5 w-3.5 text-[#095c7b]" />
              Accounting &amp; Bills
            </Link>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-[#095c7b] shadow-xs">
              <Package className="h-3.5 w-3.5" />
              Invoicing Services
            </span>
          </div>
          <Link
            href="/admin/customer-invoicing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline"
          >
            Go to Customer Invoicing
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <PageHeader
          className="border-b-0 pb-0"
          eyebrow={
            <Badge variant="outline" className="bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/20 text-xs font-semibold">
              {metrics.totalActive} Active Invoicing Services
            </Badge>
          }
          title="Customer Invoicing Services"
          description={
            <>
              Master catalog of billable services, ancillary extras, and line items used for customer invoicing and franchisee commissions.
              {!canEdit && (
                <span className="inline-flex items-center gap-2 px-3 py-1 mt-2 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-medium">
                  <Lock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span>Read-Only View: Creating and editing service items is restricted to Admins and Finance Managers.</span>
                </span>
              )}
            </>
          }
          actions={
            <>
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
                  Create New Item
                </Button>
              )}
            </>
          }
        />
      </div>

      {/* Summary KPI Cards (Interactive Quick Filters) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card 
          onClick={() => applyFilters((prev) => ({ ...prev, typeFilter: prev.typeFilter === 'service' ? 'all' : 'service', statusFilter: 'active' }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.typeFilter === 'service' ? 'ring-2 ring-[#095c7b] border-[#095c7b]' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Core Services
              </span>
              <div className="text-3xl font-bold text-[#095c7b]">
                {metrics.servicesCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                Standard pickup & delivery items
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
              <Briefcase className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => applyFilters((prev) => ({ ...prev, typeFilter: prev.typeFilter === 'extra' ? 'all' : 'extra', statusFilter: 'active' }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.typeFilter === 'extra' ? 'ring-2 ring-amber-500 border-amber-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Extras & Ancillary
              </span>
              <div className="text-3xl font-bold text-amber-600">
                {metrics.extrasCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                Adhoc bags, satchels & admin fees
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
              <Tag className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => applyFilters((prev) => ({
            ...prev,
            commissionModelFilter:
              prev.commissionModelFilter === 'Percentage of Sales - Franchisee Defined'
                ? 'all'
                : 'Percentage of Sales - Franchisee Defined',
            statusFilter: 'active',
          }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.commissionModelFilter === 'Percentage of Sales - Franchisee Defined' ? 'ring-2 ring-indigo-600 border-indigo-600' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Franchisee % Defined
              </span>
              <div className="text-3xl font-bold text-indigo-600">
                {metrics.franDefinedCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                Inherits standard franchisee rate split
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <Percent className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => applyFilters((prev) => ({
            ...prev,
            commissionModelFilter:
              prev.commissionModelFilter === '100% Franchisee Commission'
                ? 'all'
                : '100% Franchisee Commission',
            statusFilter: 'active',
          }))}
          className={`cursor-pointer transition-all rounded-xl border bg-white shadow-sm hover:shadow-md ${
            appliedFilters.commissionModelFilter === '100% Franchisee Commission' ? 'ring-2 ring-emerald-600 border-emerald-600' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-start justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Custom & 100% Items
              </span>
              <div className="text-3xl font-bold text-emerald-600">
                {metrics.hundredPercentCount + metrics.itemDefinedCount}
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                {metrics.hundredPercentCount} at 100% payout • {metrics.itemDefinedCount} item-fixed
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Filter & Table Card */}
      <Card className="border-slate-200/80 shadow-sm bg-white rounded-2xl overflow-hidden">
        <CardHeader className="p-4 sm:p-5 border-b border-slate-100 bg-white space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Segmented Type Filter Pills */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/80 border border-slate-200/60 w-fit">
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, typeFilter: 'all' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  appliedFilters.typeFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Items ({services.filter(s => appliedFilters.statusFilter === 'all' ? true : appliedFilters.statusFilter === 'active' ? s.isActive : !s.isActive).length})
              </button>
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, typeFilter: 'service' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  appliedFilters.typeFilter === 'service'
                    ? 'bg-[#095c7b] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Services ({metrics.servicesCount})
              </button>
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, typeFilter: 'extra' }))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  appliedFilters.typeFilter === 'extra'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Extras ({metrics.extrasCount})
              </button>
            </div>

            {/* Search & Secondary Filter Controls */}
            <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
              {/* Search Input */}
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search by code, item name, category, NetSuite ID..."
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

              {/* Commission Model Filter */}
              <Select value={draftFilters.commissionModelFilter} onValueChange={(val) => updateDraftFilter('commissionModelFilter', val)}>
                <SelectTrigger className="h-9 w-[185px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="Commission Model" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Commission Models</SelectItem>
                  <SelectItem value="Percentage of Sales - Franchisee Defined">Franchisee Defined (%)</SelectItem>
                  <SelectItem value="Percentage of Sales - Item Defined">Item Defined (%)</SelectItem>
                  <SelectItem value="Unit Rate - Item Defined">Unit Rate ($)</SelectItem>
                  <SelectItem value="100% Franchisee Commission">100% Franchisee</SelectItem>
                  <SelectItem value="No Franchisee Commission">No Commission (0%)</SelectItem>
                </SelectContent>
              </Select>

              {/* Category Filter */}
              <Select value={draftFilters.categoryFilter} onValueChange={(val) => updateDraftFilter('categoryFilter', val)}>
                <SelectTrigger className="h-9 w-[145px] text-xs bg-white border-slate-200">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {SERVICE_CATEGORIES.map(cat => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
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
                  <TableHead className="w-[100px] pl-6 font-semibold text-xs uppercase tracking-wider text-slate-500">Status</TableHead>
                  <TableHead className="w-[110px] font-semibold text-xs uppercase tracking-wider text-slate-500">Type</TableHead>
                  <TableHead className="min-w-[260px] font-semibold text-xs uppercase tracking-wider text-slate-500">Item Code & NetSuite Description</TableHead>
                  <TableHead className="min-w-[140px] font-semibold text-xs uppercase tracking-wider text-slate-500">Category</TableHead>
                  <TableHead className="min-w-[240px] font-semibold text-xs uppercase tracking-wider text-slate-500">Commission Structure</TableHead>
                  <TableHead className="min-w-[170px] font-semibold text-xs uppercase tracking-wider text-slate-500">Franchisee Rules</TableHead>
                  <TableHead className="text-right pr-6 font-semibold text-xs uppercase tracking-wider text-slate-500 w-[130px]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredServices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-48 text-center text-muted-foreground">
                      <div className="flex flex-col items-center justify-center gap-2.5 max-w-sm mx-auto py-8">
                        <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                          <Package className="h-6 w-6" />
                        </div>
                        <span className="font-semibold text-sm text-slate-700">No service line items match your filters</span>
                        <p className="text-xs text-slate-500">
                          Try adjusting your search query or resetting the active category and commission model filters.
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
                  filteredServices.map(service => {
                    const overrideCount = service.franchiseeCommissions ? Object.keys(service.franchiseeCommissions).length : 0;
                    const isExtraWithRate = service.itemType === 'extra' && Number(service.basePrice || 0) > 0;

                    return (
                      <TableRow 
                        key={service.id}
                        className={`group hover:bg-slate-50/70 transition-colors border-b border-slate-100 last:border-0 ${
                          !service.isActive ? 'opacity-60 bg-slate-50/40' : ''
                        }`}
                      >
                        {/* Status Toggle */}
                        <TableCell className="pl-6 py-3.5">
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={service.isActive}
                              disabled={!canEdit}
                              onCheckedChange={() => handleToggleActive(service)}
                              className="data-[state=checked]:bg-emerald-600 disabled:opacity-50"
                              title={
                                !canEdit
                                  ? "Editing status requires Admin or Finance Manager permissions"
                                  : service.isActive
                                  ? "Active (Click to inactivate)"
                                  : "Inactive (Click to activate)"
                              }
                            />
                            <span className={`text-[11px] font-semibold ${service.isActive ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {service.isActive ? 'Active' : 'Off'}
                            </span>
                          </div>
                        </TableCell>

                        {/* Item Type */}
                        <TableCell className="py-3.5">
                          {service.itemType === 'service' ? (
                            <Badge variant="outline" className="border-[#095c7b]/25 bg-[#095c7b]/5 text-[#095c7b] text-[11px] font-semibold px-2 py-0.5">
                              Service
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold px-2 py-0.5">
                              Extra
                            </Badge>
                          )}
                        </TableCell>

                        {/* Code & NetSuite Item Name */}
                        <TableCell className="py-3.5">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900 tracking-tight font-mono">
                                {service.code}
                              </span>
                              {service.netsuiteItemId && (
                                <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 border border-slate-200/70 px-1.5 py-0.5 rounded">
                                  NS #{service.netsuiteItemId}
                                </span>
                              )}
                              {service.isLegacy && (
                                <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-amber-50/80 text-amber-700 border-amber-200">
                                  Legacy
                                </Badge>
                              )}
                              {service.gstApplicable === 'No' && (
                                <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-slate-200 text-slate-500">
                                  GST Free
                                </Badge>
                              )}
                              {isExtraWithRate && (
                                <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-amber-50 text-amber-800 border border-amber-200/80 font-mono gap-1">
                                  ${Number(service.basePrice).toFixed(2)}
                                  {service.isFixedRate && <Lock className="h-2.5 w-2.5 inline" />}
                                </Badge>
                              )}
                            </div>
                            <span className="text-xs text-slate-600 line-clamp-1 font-medium" title={service.netsuiteItemName}>
                              {service.netsuiteItemName}
                            </span>
                            {service.description && (
                              <span className="text-[11px] text-slate-400 line-clamp-1">
                                {service.description}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Category */}
                        <TableCell className="py-3.5">
                          {renderCategoryBadge(service.category)}
                        </TableCell>

                        {/* Commission Structure */}
                        <TableCell className="py-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            {renderCommissionModelBadge(service.partnerCommissionModel, service.partnerCommissionRate)}
                            {service.partnerCommissionAccount && (
                              <span className="text-[11px] text-slate-400 pl-0.5">
                                Account: <span className="text-slate-500 font-medium">{service.partnerCommissionAccount}</span>
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Franchisee Overrides Matrix Button */}
                        <TableCell className="py-3.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenFranchiseeMatrix(service)}
                            className={`h-8 px-3 text-xs gap-1.5 rounded-lg transition-all ${
                              overrideCount > 0 
                                ? 'border-amber-300 bg-amber-50/80 text-amber-900 hover:bg-amber-100 font-semibold shadow-2xs' 
                                : 'border-slate-200 bg-white text-slate-600 hover:text-[#095c7b] hover:border-[#095c7b]/30 hover:bg-[#095c7b]/5'
                            }`}
                          >
                            <Users className="h-3.5 w-3.5" />
                            {overrideCount > 0 ? (
                              <span>{overrideCount} Custom {overrideCount === 1 ? 'Rule' : 'Rules'}</span>
                            ) : (
                              <span>Standard Rules</span>
                            )}
                          </Button>
                        </TableCell>

                        {/* Action Buttons */}
                        <TableCell className="text-right pr-6 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleOpenEditModal(service)}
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
                                  {canEdit
                                    ? "Edit Line Item & Commission Structure"
                                    : "View Line Item & Commission Structure (Read-Only)"}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>

                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleOpenFranchiseeMatrix(service)}
                                    className="h-8 w-8 text-[#095c7b] hover:text-[#074760] hover:bg-[#095c7b]/10"
                                    aria-label="Configure Franchisee Commission Matrix"
                                  >
                                    <Percent className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {canEdit ? "Franchisee Commission Matrix" : "View Franchisee Commission Matrix (Read-Only)"}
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
              Showing <span className="font-semibold text-slate-800">{filteredServices.length}</span> of{' '}
              <span className="font-semibold text-slate-800">{services.length}</span> catalog line items
            </div>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#095c7b]" />
                {metrics.servicesCount} Core Services
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {metrics.extrasCount} Ancillary Extras
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ========================================================================= */}
      {/* CREATE & EDIT SERVICE LINE ITEM DIALOG                                     */}
      {/* ========================================================================= */}
      <Dialog open={isServiceModalOpen} onOpenChange={setIsServiceModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0 bg-white rounded-2xl border-slate-200">
          <DialogHeader className="p-6 pb-4 border-b border-slate-100 bg-slate-50/60">
            <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
                <Package className="h-5 w-5" />
              </div>
              {modalMode === 'create'
                ? 'Create New Catalog Line Item'
                : canEdit
                ? `Edit Line Item: ${selectedService.code}`
                : `View Line Item: ${selectedService.code}`}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 pt-1">
              {!canEdit
                ? 'Viewing service line item specifications and partner commission structure (Read-Only).'
                : 'Configure NetSuite item identifiers, category classification, GST applicability, and partner commission structures.'}
            </DialogDescription>
          </DialogHeader>

          <fieldset disabled={!canEdit} className="contents">
            <Tabs value={activeModalTab} onValueChange={setActiveModalTab} className="p-6 pt-4 space-y-5">
            <TabsList className="grid grid-cols-2 w-full bg-slate-100 p-1 rounded-xl">
              <TabsTrigger value="general" className="text-xs font-semibold rounded-lg">General Details</TabsTrigger>
              <TabsTrigger value="commission" className="text-xs font-semibold rounded-lg">Commission Structure</TabsTrigger>
            </TabsList>

            {/* TAB 1: General Details */}
            <TabsContent value="general" className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Item Type */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Line Item Type <span className="text-red-500">*</span></Label>
                  <Select
                    value={selectedService.itemType || 'service'}
                    onValueChange={(val: 'service' | 'extra') => {
                      setSelectedService(prev => ({
                        ...prev,
                        itemType: val,
                        defaultFrequency: val === 'extra' ? 'Adhoc' : (prev.defaultFrequency || 'Mon,Tue,Wed,Thu,Fri'),
                        category: val === 'extra' && prev.category === 'Postal' ? 'Extras' : prev.category
                      }));
                    }}
                  >
                    <SelectTrigger className="text-xs h-9 bg-white">
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="service">Core Service (Pickup / Delivery / Courier)</SelectItem>
                      <SelectItem value="extra">Extra / Ancillary (Adhoc bags, satchels, fees)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Item Code */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Item Code <span className="text-red-500">*</span></Label>
                  <Input
                    placeholder="e.g. AMPO, PMPO, 10910, H2H"
                    value={selectedService.code || ''}
                    onChange={(e) => setSelectedService(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
                    className="text-xs font-mono font-bold h-9 bg-white"
                  />
                </div>

                {/* NetSuite Item Name */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700">NetSuite Item Description / Display Name <span className="text-red-500">*</span></Label>
                  <Input
                    placeholder="e.g. AM Mail Pickup from Post Office"
                    value={selectedService.netsuiteItemName || ''}
                    onChange={(e) => setSelectedService(prev => ({ ...prev, netsuiteItemName: e.target.value }))}
                    className="text-xs h-9 bg-white"
                  />
                </div>

                {/* NetSuite Item ID */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">NetSuite Internal Item ID</Label>
                  <Input
                    placeholder="e.g. 24, 501, 10911"
                    value={selectedService.netsuiteItemId || ''}
                    onChange={(e) => setSelectedService(prev => ({ ...prev, netsuiteItemId: e.target.value }))}
                    className="text-xs font-mono h-9 bg-white"
                  />
                </div>

                {/* Category */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Service Category</Label>
                  <Select
                    value={selectedService.category || 'Postal'}
                    onValueChange={(val) => setSelectedService(prev => ({ ...prev, category: val }))}
                  >
                    <SelectTrigger className="text-xs h-9 bg-white">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {SERVICE_CATEGORIES.map(cat => (
                        <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* GST Applicable */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">GST Applicable</Label>
                  <Select
                    value={selectedService.gstApplicable === 'No' ? 'No' : 'Yes'}
                    onValueChange={(val) => setSelectedService(prev => ({ ...prev, gstApplicable: val as any }))}
                  >
                    <SelectTrigger className="text-xs h-9 bg-white">
                      <SelectValue placeholder="GST Applicable" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Yes">Yes (10% GST Applied)</SelectItem>
                      <SelectItem value="No">No (GST Free / Zero-Rated)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Optional Default Rate (Primarily for Extras / Ancillary items) */}
                {selectedService.itemType === 'extra' && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">Optional Default Rate ($ AUD)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-semibold">$</span>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00 (Optional)"
                        value={selectedService.basePrice ?? ''}
                        onChange={(e) => setSelectedService(prev => ({ ...prev, basePrice: parseFloat(e.target.value) || 0 }))}
                        className="pl-7 text-xs font-bold h-9 bg-white"
                      />
                    </div>
                  </div>
                )}

                {selectedService.itemType === 'extra' && (
                  <div className="flex items-center space-x-2.5 sm:col-span-2 p-3 bg-amber-50/50 rounded-xl border border-amber-200/70">
                    <Checkbox
                      id="modalIsFixedRate"
                      checked={selectedService.isFixedRate || false}
                      onCheckedChange={(checked) => setSelectedService(prev => ({ ...prev, isFixedRate: Boolean(checked) }))}
                    />
                    <div className="space-y-0.5">
                      <Label htmlFor="modalIsFixedRate" className="text-xs font-semibold text-amber-950 cursor-pointer flex items-center gap-1.5">
                        <Lock className="h-3 w-3 text-amber-700" />
                        Lock Extra Rate (Fixed Price Item)
                      </Label>
                      <p className="text-[11px] text-amber-800/80">
                        Enable if this extra has a fixed standard fee that should not be altered during quote generation.
                      </p>
                    </div>
                  </div>
                )}

                {/* Description / Details */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                    <span>Description / Details</span>
                    <span className="text-[11px] font-normal text-slate-400">Optional</span>
                  </Label>
                  <Textarea
                    placeholder="Optional description of service workflows, operational details, or notes..."
                    value={selectedService.description || (selectedService as any).details || ''}
                    onChange={(e) => setSelectedService(prev => ({
                      ...prev,
                      description: e.target.value,
                      details: e.target.value
                    } as any))}
                    className="text-xs resize-none h-20 bg-white"
                  />
                </div>
              </div>
            </TabsContent>

            {/* TAB 2: Commission Structure */}
            <TabsContent value="commission" className="space-y-4 pt-1">
              <div className="p-4 bg-[#095c7b]/5 border border-[#095c7b]/20 rounded-xl space-y-1 text-xs">
                <div className="font-semibold text-[#095c7b] flex items-center gap-1.5">
                  <Info className="h-4 w-4" />
                  Service-Level Commission Model
                </div>
                <p className="text-slate-600">
                  Select the default commission structure applied to franchisees for this item. Individual franchisee overrides can be configured in the Franchisee Commission Matrix.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Partner Commission Account */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700">Partner Commission Account Name</Label>
                  <Input
                    placeholder="e.g. Franchise Commissions"
                    value={selectedService.partnerCommissionAccount || 'Franchise Commissions'}
                    onChange={(e) => setSelectedService(prev => ({ ...prev, partnerCommissionAccount: e.target.value }))}
                    className="text-xs h-9 bg-white"
                  />
                </div>

                {/* Accounting GL Numbers */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Revenue GL Account Number</Label>
                  <Select
                    value={selectedService.revenueAccountCode || '4100'}
                    onValueChange={(val) => setSelectedService(prev => ({ ...prev, revenueAccountCode: val }))}
                  >
                    <SelectTrigger className="text-xs h-9 bg-white font-mono">
                      <SelectValue placeholder="Revenue GL Code" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="4100" className="text-xs font-mono">4100 - Postal Services Revenue</SelectItem>
                      <SelectItem value="4200" className="text-xs font-mono">4200 - Banking Services Revenue</SelectItem>
                      <SelectItem value="4300" className="text-xs font-mono">4300 - Parcels &amp; Delivery Revenue</SelectItem>
                      <SelectItem value="4400" className="text-xs font-mono">4400 - Account Administration Fee Revenue</SelectItem>
                      <SelectItem value="4500" className="text-xs font-mono">4500 - Fuel Surcharge Revenue</SelectItem>
                      <SelectItem value="4900" className="text-xs font-mono">4900 - Ancillary &amp; Extra Services Revenue</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Commission Expense GL Account Number</Label>
                  <Select
                    value={selectedService.commissionAccountCode || '5100'}
                    onValueChange={(val) => setSelectedService(prev => ({ ...prev, commissionAccountCode: val }))}
                  >
                    <SelectTrigger className="text-xs h-9 bg-white font-mono">
                      <SelectValue placeholder="Commission GL Code" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="5100" className="text-xs font-mono">5100 - Franchisee Service Commissions</SelectItem>
                      <SelectItem value="5110" className="text-xs font-mono">5110 - Franchisee Fuel Surcharge Share</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Commission Model Dropdown */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700">Partner Commission Model <span className="text-red-500">*</span></Label>
                  <Select
                    value={selectedService.partnerCommissionModel || 'Percentage of Sales - Franchisee Defined'}
                    onValueChange={(val: CommissionModelType) => setSelectedService(prev => ({ ...prev, partnerCommissionModel: val }))}
                  >
                    <SelectTrigger className="text-xs font-semibold h-10 bg-white">
                      <SelectValue placeholder="Select Commission Model" />
                    </SelectTrigger>
                    <SelectContent>
                      {COMMISSION_MODEL_OPTIONS.map(opt => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs py-2">
                          <div className="flex flex-col">
                            <span className="font-medium">{opt.label}</span>
                            <span className="text-[10px] text-muted-foreground">{opt.description}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Partner Commission Rate (Conditional on model) */}
                {(selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined' || 
                  selectedService.partnerCommissionModel === 'Unit Rate - Item Defined') && (
                  <div className="space-y-1.5 sm:col-span-2 p-4 bg-amber-50/70 border border-amber-200 rounded-xl">
                    <Label className="text-xs font-semibold text-amber-950">
                      {selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined' 
                        ? 'Item Commission Percentage (%)' 
                        : 'Fixed Unit Rate ($ AUD per unit)'
                      }
                    </Label>
                    <div className="relative max-w-xs mt-1">
                      <span className="absolute left-3 top-2 text-xs font-bold text-amber-800">
                        {selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined' ? '%' : '$'}
                      </span>
                      <Input
                        type="number"
                        step={selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined' ? '1' : '0.01'}
                        min="0"
                        placeholder={selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined' ? 'e.g. 70' : 'e.g. 5.00'}
                        value={selectedService.partnerCommissionRate ?? ''}
                        onChange={(e) => setSelectedService(prev => ({ ...prev, partnerCommissionRate: e.target.value }))}
                        className="pl-7 h-9 text-xs font-bold border-amber-300 bg-white"
                      />
                    </div>
                    <p className="text-[11px] text-amber-800 mt-1">
                      {selectedService.partnerCommissionModel === 'Percentage of Sales - Item Defined'
                        ? 'Every franchisee will receive this exact percentage of the invoice line amount.'
                        : 'Franchisee is paid this flat dollar amount for every unit or stop performed.'
                      }
                    </p>
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
          </fieldset>

          <DialogFooter className="p-4 px-6 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsServiceModalOpen(false)}
              disabled={savingService}
            >
              {canEdit ? 'Cancel' : 'Close'}
            </Button>
            {canEdit && (
              <Button
                size="sm"
                onClick={handleSaveService}
                disabled={savingService}
                className="bg-[#095c7b] hover:bg-[#074760] text-white px-4 font-semibold"
              >
                {savingService ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin mr-1.5" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-1.5" />
                    {modalMode === 'create' ? 'Create Line Item' : 'Save Changes'}
                  </>
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* FRANCHISEE COMMISSIONS MATRIX DIALOG                                      */}
      {/* ========================================================================= */}
      <Dialog open={isFranchiseeMatrixOpen} onOpenChange={setIsFranchiseeMatrixOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 bg-white rounded-2xl border-slate-200">
          <DialogHeader className="p-6 pb-4 border-b border-slate-100 bg-slate-50/60">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2">
                  <Users className="h-5 w-5 text-[#095c7b]" />
                  Franchisee Commission Rules: {matrixTargetService?.code}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-1">
                  {matrixTargetService?.netsuiteItemName} • Default Structure:{' '}
                  <strong className="text-[#095c7b]">{matrixTargetService?.partnerCommissionModel}</strong>
                </DialogDescription>
              </div>

              {/* Bulk Quick Model Application */}
              {canEdit && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 bg-white border-slate-200">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[#095c7b]" />
                      Bulk Apply Structure
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 p-3 space-y-2.5" align="end">
                    <div className="space-y-0.5">
                      <h5 className="text-xs font-bold text-slate-900">Bulk Apply to {filteredMatrixFranchisees.length} Filtered Franchisees</h5>
                      <p className="text-[11px] text-muted-foreground">Quickly assign a specific commission model to all visible franchisees.</p>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 pt-1">
                      <Button 
                        variant="outline" 
                        size="sm" 
                        className="justify-start text-xs h-8 text-emerald-700" 
                        onClick={() => handleBulkApplyModel('100% Franchisee Commission')}
                      >
                        Set to 100% Franchisee Commission
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        className="justify-start text-xs h-8 text-[#095c7b]" 
                        onClick={() => handleBulkApplyModel('Percentage of Sales - Franchisee Defined')}
                      >
                        Set to Franchisee Defined (%)
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        className="justify-start text-xs h-8 text-slate-700" 
                        onClick={() => handleBulkApplyModel('No Franchisee Commission')}
                      >
                        Set to No Commission (0%)
                      </Button>
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        className="justify-start text-xs h-8 text-red-600 hover:text-red-700" 
                        onClick={() => {
                          setMatrixOverrides({});
                          toast({ title: 'Reset Overrides', description: 'All franchisees reset to item default.' });
                        }}
                      >
                        Reset All to Item Default
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              )}
            </div>
          </DialogHeader>

          {/* Matrix Search & State Filters */}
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

              <Badge variant="secondary" className="text-xs font-semibold bg-slate-100 text-slate-700 ml-1">
                {filteredMatrixFranchisees.length} Franchisees
              </Badge>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="flex-1 overflow-y-auto min-h-[320px]">
            <Table>
              <TableHeader className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                <TableRow>
                  <TableHead className="w-[220px] pl-6 font-semibold text-xs text-slate-600">Franchisee & Territory</TableHead>
                  <TableHead className="w-[120px] font-semibold text-xs text-slate-600">Standard Split</TableHead>
                  <TableHead className="min-w-[240px] font-semibold text-xs text-slate-600">Service Commission Structure</TableHead>
                  <TableHead className="w-[140px] font-semibold text-xs text-slate-600">Custom Rate</TableHead>
                  <TableHead className="w-[80px] pr-6 text-right font-semibold text-xs text-slate-600">Reset</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMatrixFranchisees.map(f => {
                  const override = matrixOverrides[f.internalId];
                  const isOverridden = Boolean(override && override.commissionModel);
                  const effectiveModel = override?.commissionModel || matrixTargetService?.partnerCommissionModel || 'Percentage of Sales - Franchisee Defined';

                  return (
                    <TableRow 
                      key={f.internalId} 
                      className={`hover:bg-slate-50/80 transition-colors ${isOverridden ? 'bg-amber-50/30' : ''}`}
                    >
                      {/* Franchisee Name & Territory */}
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
                          <span className="text-[11px] text-slate-500 line-clamp-1">
                            ID: {f.internalId} {f.state ? `• ${f.state}` : ''} {f.territory ? `(${f.territory})` : ''}
                          </span>
                        </div>
                      </TableCell>

                      {/* Default Standard Commission Rate */}
                      <TableCell>
                        <Badge variant="secondary" className="text-[11px] font-mono bg-slate-100 text-slate-700">
                          {Math.round((f.commissionRate || 0.70) * 100)}%
                        </Badge>
                      </TableCell>

                      {/* Structure Override Select */}
                      <TableCell>
                        <Select
                          disabled={!canEdit}
                          value={override?.commissionModel || 'DEFAULT'}
                          onValueChange={(val) => {
                            if (val === 'DEFAULT') {
                              handleResetFranchiseeOverride(f.internalId);
                            } else {
                              handleUpdateFranchiseeOverride(f.internalId, f.name, 'commissionModel', val as CommissionModelType);
                            }
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs bg-white disabled:opacity-60">
                            <SelectValue placeholder="Use Item Default" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="DEFAULT" className="text-xs font-semibold text-slate-500">
                              Use Item Default ({matrixTargetService?.partnerCommissionModel})
                            </SelectItem>
                            {COMMISSION_MODEL_OPTIONS.map(opt => (
                              <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>

                      {/* Custom Rate Input (% or $) */}
                      <TableCell>
                        {effectiveModel === 'Percentage of Sales - Item Defined' || effectiveModel === 'Unit Rate - Item Defined' ? (
                          <div className="relative">
                            <span className="absolute left-2.5 top-2 text-[10px] text-slate-400 font-bold">
                              {effectiveModel === 'Percentage of Sales - Item Defined' ? '%' : '$'}
                            </span>
                            <Input
                              type="number"
                              step="0.01"
                              disabled={!canEdit}
                              placeholder={effectiveModel === 'Percentage of Sales - Item Defined' ? 'e.g. 75' : 'e.g. 6.00'}
                              value={override?.commissionRate ?? ''}
                              onChange={(e) => handleUpdateFranchiseeOverride(f.internalId, f.name, 'commissionRate', parseFloat(e.target.value) || undefined)}
                              className="h-8 pl-6 text-xs font-bold bg-white disabled:opacity-60"
                            />
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Standard</span>
                        )}
                      </TableCell>

                      {/* Reset override button */}
                      <TableCell className="text-right pr-6">
                        {isOverridden && canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleResetFranchiseeOverride(f.internalId)}
                            className="h-7 w-7 text-slate-400 hover:text-red-600"
                            title="Reset to default structure"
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
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsFranchiseeMatrixOpen(false)}
                disabled={savingMatrix}
              >
                {canEdit ? 'Cancel' : 'Close'}
              </Button>
              {canEdit && (
                <Button
                  size="sm"
                  onClick={handleSaveFranchiseeMatrix}
                  disabled={savingMatrix}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
                >
                  {savingMatrix ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin mr-1.5" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 mr-1.5" />
                      Save Franchisee Rules
                    </>
                  )}
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* BULK IMPORT SERVICES CSV MODAL                                             */}
      {/* ========================================================================= */}
      <Dialog open={isBulkImportOpen} onOpenChange={setIsBulkImportOpen}>
        <DialogContent className="max-w-2xl bg-white rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Upload className="h-5 w-5 text-[#095c7b]" />
              Bulk Import Services & Line Items CSV
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Upload a CSV file of services with NetSuite internal IDs, commission models, and categories.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            <BulkImportServices />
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
