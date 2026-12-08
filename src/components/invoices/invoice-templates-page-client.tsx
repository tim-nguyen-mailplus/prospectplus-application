'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  ApplyFiltersButton,
  onFilterKeyDown,
} from '@/components/ui/apply-filters-button';
import { PageHeader } from '@/components/ui/page-header';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  InvoiceTemplateEditorDialog,
  type TemplateCompanyOption,
} from '@/components/invoices/invoice-template-editor-dialog';
import type { EnrichedInvoiceTemplate } from '@/app/api/invoices/templates/route';
import type { CustomerInvoiceTemplate, Lead } from '@/lib/types';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Bookmark,
  Plus,
  Upload,
  Search,
  Building2,
  FileText,
  DollarSign,
  Edit,
  Trash2,
  Loader2,
  RefreshCw,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

const ImportInvoiceTemplatesDialog = dynamic(
  () =>
    import('@/components/admin/bulk-import-invoice-templates').then(
      (m) => m.ImportInvoiceTemplatesDialog
    ),
  { ssr: false }
);

interface TemplateFilters {
  search: string;
  franchisee: string;
  invoiceType: string;
  adminFee: string;
}

const INITIAL_FILTERS: TemplateFilters = {
  search: '',
  franchisee: 'all',
  invoiceType: 'all',
  adminFee: 'all',
};

function formatFrequencyCompact(freq?: string): string {
  if (!freq || freq === 'Adhoc') return 'Adhoc';
  const normalized = freq.replace(/\s+/g, '');
  if (normalized === 'Mon,Tue,Wed,Thu,Fri') return 'Mon–Fri';
  return freq;
}

export function InvoiceTemplatesPageClient() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [templates, setTemplates] = useState<EnrichedInvoiceTemplate[]>([]);
  const [companies, setCompanies] = useState<TemplateCompanyOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Pagination
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  // Dialogs
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [editingTemplate, setEditingTemplate] = useState<EnrichedInvoiceTemplate | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedInvoiceTemplate | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<TemplateFilters>(INITIAL_FILTERS);

  const fetchTemplates = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/invoices/templates?requestorUid=${encodeURIComponent(user.uid)}`
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load customer invoice templates.');
      }
      setTemplates(Array.isArray(data.templates) ? data.templates : []);
      setCompanies(Array.isArray(data.companies) ? data.companies : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load customer invoice templates.');
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  const companyById = useMemo(() => {
    const map = new Map<string, TemplateCompanyOption>();
    for (const c of companies) {
      map.set(c.id, c);
    }
    return map;
  }, [companies]);

  const existingTemplateCompanyIds = useMemo(() => {
    return new Set(templates.map((t) => t.companyId));
  }, [templates]);

  // Alphabetically sorted franchisee filter options with "All Franchisees" pinned at top
  const franchiseeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of templates) {
      const f = String(t.franchisee || t.location || '').trim();
      if (f) set.add(f);
    }
    const sorted = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({ value: f, label: f })),
    ];
  }, [templates]);

  const invoiceTypeOptions = useMemo(() => {
    const base = ['Service', 'MP Products', 'Product', 'Adhoc', 'Consumables'];
    const set = new Set<string>(base);
    for (const t of templates) {
      if (t.invoiceType) set.add(t.invoiceType);
    }
    return [
      { value: 'all', label: 'All Invoice Types' },
      ...Array.from(set).map((t) => ({ value: t, label: t })),
    ];
  }, [templates]);

  const adminFeeOptions = [
    { value: 'all', label: 'All Admin Fee Settings' },
    { value: 'included', label: 'Admin Fee Included ($9.00)' },
    { value: 'excluded', label: 'Admin Fee Excluded' },
  ];

  const filteredTemplates = useMemo(() => {
    const q = appliedFilters.search.trim().toLowerCase();
    return templates.filter((t) => {
      if (appliedFilters.franchisee !== 'all') {
        const f = String(t.franchisee || t.location || '').trim();
        if (f !== appliedFilters.franchisee) return false;
      }
      if (appliedFilters.invoiceType !== 'all') {
        if ((t.invoiceType || 'Service') !== appliedFilters.invoiceType) return false;
      }
      if (appliedFilters.adminFee === 'included' && !t.includeAdminFee) return false;
      if (appliedFilters.adminFee === 'excluded' && t.includeAdminFee) return false;

      if (q) {
        const matchesHeader =
          String(t.companyName || '').toLowerCase().includes(q) ||
          String(t.customerId || '').toLowerCase().includes(q) ||
          String(t.companyId || '').toLowerCase().includes(q) ||
          String(t.franchisee || '').toLowerCase().includes(q);
        const matchesLines = (t.lines || []).some(
          (l) =>
            String(l.itemCode || '').toLowerCase().includes(q) ||
            String(l.itemName || '').toLowerCase().includes(q) ||
            String(l.itemDetails || '').toLowerCase().includes(q)
        );
        if (!matchesHeader && !matchesLines) return false;
      }
      return true;
    });
  }, [templates, appliedFilters]);

  // Reset to page 1 whenever filters or pageSize change
  useEffect(() => {
    setPage(1);
  }, [appliedFilters, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredTemplates.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTemplates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTemplates.slice(start, start + pageSize);
  }, [filteredTemplates, safePage, pageSize]);

  const stats = useMemo(() => {
    let totalLines = 0;
    let linesWithDescription = 0;
    let adminFeeCount = 0;
    for (const t of filteredTemplates) {
      if (t.includeAdminFee) adminFeeCount++;
      const lines = Array.isArray(t.lines) ? t.lines : [];
      totalLines += lines.length;
      for (const l of lines) {
        if (l.itemDetails && l.itemDetails.trim() !== '') {
          linesWithDescription++;
        }
      }
    }
    return {
      totalTemplates: filteredTemplates.length,
      totalLines,
      linesWithDescription,
      adminFeeCount,
    };
  }, [filteredTemplates]);

  const handleOpenCreate = () => {
    setEditingTemplate(null);
    setEditorMode('create');
    setEditorOpen(true);
  };

  const handleOpenEdit = (tmpl: EnrichedInvoiceTemplate) => {
    setEditingTemplate(tmpl);
    setEditorMode('edit');
    setEditorOpen(true);
  };

  const handleTemplateSaved = (saved: CustomerInvoiceTemplate) => {
    const comp = companyById.get(saved.companyId);
    const enriched: EnrichedInvoiceTemplate = {
      ...saved,
      franchisee: comp?.franchisee || saved.location || '',
      companyStatus: comp?.status || '',
      entityId: comp?.entityId || '',
    };

    setTemplates((prev) => {
      const exists = prev.some((t) => t.companyId === saved.companyId);
      const next = exists
        ? prev.map((t) => (t.companyId === saved.companyId ? enriched : t))
        : [...prev, enriched];
      return next.sort((a, b) =>
        String(a.companyName || '').localeCompare(String(b.companyName || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(deleteTarget.companyId)}/invoice-template`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete invoice template.');
      }
      setTemplates((prev) =>
        prev.filter((t) => t.companyId !== deleteTarget.companyId)
      );
      toast({
        title: 'Template Deleted',
        description: `Deleted invoice template for ${deleteTarget.companyName}.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.message || 'Could not delete invoice template.',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  const startIndex = filteredTemplates.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredTemplates.length);

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-5">
        <PageHeader
          title="Customer Invoice Templates"
          description="View, create, edit, delete, and bulk-import customer invoicing templates. Saved templates automatically pre-fill line items, descriptions, and fees when creating invoices."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchTemplates}
                disabled={loading}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50 h-9 text-xs gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setImportDialogOpen(true)}
                className="bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 h-9 text-xs gap-1.5 font-semibold"
              >
                <Upload className="h-3.5 w-3.5" />
                Import Templates (CSV)
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleOpenCreate}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white h-9 text-xs gap-1.5 font-semibold shadow-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Template
              </Button>
            </>
          }
        />

        {/* Unified Summary Strip + Staged Filters */}
        <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50">
            <div className="px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Customer Templates</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums">
                {stats.totalTemplates.toLocaleString()}
              </span>
            </div>
            <div className="px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Total Service Lines</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums">
                {stats.totalLines.toLocaleString()}
              </span>
            </div>
            <div className="px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Lines w/ Description</span>
              <span className="text-lg font-bold text-[#095c7b] tabular-nums">
                {stats.linesWithDescription.toLocaleString()}
              </span>
            </div>
            <div className="px-4 py-3 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Admin Fee Enabled</span>
              <span className="text-lg font-bold text-emerald-700 tabular-nums">
                {stats.adminFeeCount.toLocaleString()}
              </span>
            </div>
          </div>

          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-4 space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-500" />
                  Search Customer, Service, or Description
                </label>
                <Input
                  value={draftFilters.search}
                  onChange={(e) => updateDraftFilter('search', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  placeholder="Customer name, ID, AMPO, description..."
                  className="h-9 text-xs bg-white"
                />
              </div>

              <div className="lg:col-span-3 space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-500" />
                  Franchisee
                </label>
                <SearchableSelect
                  value={draftFilters.franchisee}
                  onValueChange={(v) => updateDraftFilter('franchisee', v)}
                  options={franchiseeOptions}
                  placeholder="All Franchisees"
                  searchPlaceholder="Search franchisee..."
                  sortAlphabetically={false}
                />
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-slate-500" />
                  Invoice Type
                </label>
                <SearchableSelect
                  value={draftFilters.invoiceType}
                  onValueChange={(v) => updateDraftFilter('invoiceType', v)}
                  options={invoiceTypeOptions}
                  placeholder="All Invoice Types"
                  searchPlaceholder="Search invoice type..."
                />
              </div>

              <div className="lg:col-span-3 space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5 text-slate-500" />
                  Admin Fee
                </label>
                <SearchableSelect
                  value={draftFilters.adminFee}
                  onValueChange={(v) => updateDraftFilter('adminFee', v)}
                  options={adminFeeOptions}
                  placeholder="All Admin Fee Settings"
                  searchPlaceholder="Filter admin fee..."
                />
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500 tabular-nums">
                Showing <strong>{startIndex.toLocaleString()}–{endIndex.toLocaleString()}</strong> of{' '}
                <strong>{filteredTemplates.length.toLocaleString()}</strong> matching templates
                {filteredTemplates.length !== templates.length
                  ? ` (${templates.length.toLocaleString()} total)`
                  : ''}
              </p>
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                showPendingHint
              />
            </div>
          </CardContent>
        </Card>

        {/* Templates Table */}
        <Card className="bg-white border-slate-200 shadow-xs overflow-hidden">
          {error ? (
            <div className="p-8 text-center text-sm text-rose-700">{error}</div>
          ) : loading ? (
            <div className="p-12 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-[#095c7b]" />
              Loading customer invoice templates...
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Bookmark className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                {templates.length === 0
                  ? 'No customer invoice templates found yet.'
                  : 'No invoice templates match your active filters.'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Create a new template or import templates via CSV to pre-configure service lines, descriptions, and fees.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50 border-b border-slate-200">
                    <TableRow>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600 w-[230px]">
                        Customer
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600 w-[140px]">
                        Franchisee
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600 w-[150px]">
                        Type &amp; Fees
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        Service Line Items &amp; Descriptions
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600 w-[140px]">
                        Last Updated
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600 text-right w-[145px]">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedTemplates.map((tmpl) => {
                      const updatedStr = tmpl.updatedAt
                        ? new Date(tmpl.updatedAt).toLocaleDateString('en-AU', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : '—';

                      return (
                        <TableRow
                          key={tmpl.companyId}
                          className="align-top hover:bg-slate-50/70 transition-colors"
                        >
                          <TableCell className="py-3.5">
                            <Link
                              href={`/companies/${tmpl.companyId}`}
                              className="font-semibold text-xs text-[#095c7b] hover:underline leading-snug inline-flex items-center gap-1"
                            >
                              <span>{tmpl.companyName}</span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                            </Link>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                              ID: {tmpl.customerId || tmpl.companyId}
                            </div>
                          </TableCell>

                          <TableCell className="py-3.5 text-xs text-slate-700">
                            {tmpl.franchisee || tmpl.location || '—'}
                          </TableCell>

                          <TableCell className="py-3.5">
                            <div className="flex flex-col gap-1.5 items-start">
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold bg-sky-50 text-[#095c7b] border-sky-200 whitespace-nowrap"
                              >
                                {tmpl.invoiceType || 'Service'}
                              </Badge>
                              <div className="flex flex-col gap-0.5 text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                                <span>
                                  Admin:{' '}
                                  <strong className={tmpl.includeAdminFee ? 'text-emerald-700' : 'text-slate-500'}>
                                    {tmpl.includeAdminFee ? '$9.00' : 'Excluded'}
                                  </strong>
                                </span>
                                <span>
                                  Fuel:{' '}
                                  <strong className={tmpl.includeFuelSurcharge !== false ? 'text-emerald-700' : 'text-slate-500'}>
                                    {tmpl.includeFuelSurcharge !== false ? 'Included' : 'Excluded'}
                                  </strong>
                                </span>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="py-3.5">
                            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/90 bg-slate-50/40 overflow-hidden">
                              {(tmpl.lines || []).map((line, idx) => (
                                <div
                                  key={line.id || idx}
                                  className="px-3 py-1.5 text-[11px] flex flex-col gap-0.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-semibold text-slate-900 truncate">
                                        {line.itemCode || line.itemName}
                                      </span>
                                      {line.itemName &&
                                        line.itemCode &&
                                        line.itemName !== line.itemCode && (
                                          <span className="text-slate-500 truncate hidden xl:inline">
                                            {line.itemName}
                                          </span>
                                        )}
                                      {(line.gstApplicable === 'No' ||
                                        line.gstApplicable === false) && (
                                        <Badge
                                          variant="outline"
                                          className="text-[10px] px-1.5 py-0 border-amber-300 text-amber-800 bg-amber-50 shrink-0"
                                        >
                                          GST Free
                                        </Badge>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 text-slate-600 tabular-nums shrink-0">
                                      <span className="font-semibold text-slate-900">
                                        ${Number(line.rate || 0).toFixed(2)}
                                      </span>
                                      <span className="text-slate-300">•</span>
                                      <span>
                                        {formatFrequencyCompact(line.frequency)}
                                        {line.rateType === 'monthly' ? ' (Monthly)' : ''}
                                      </span>
                                      <span className="text-slate-300">•</span>
                                      <span className="text-slate-500">
                                        Qty {line.qty ?? 0}
                                      </span>
                                    </div>
                                  </div>

                                  {line.itemDetails && (
                                    <p className="text-[11px] text-slate-600 italic leading-snug">
                                      {line.itemDetails}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </TableCell>

                          <TableCell className="py-3.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            <div className="font-medium text-slate-800">{updatedStr}</div>
                            {tmpl.updatedBy?.name && (
                              <div className="text-[11px] text-slate-400 truncate max-w-[130px]">
                                by {tmpl.updatedBy.name}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenEdit(tmpl)}
                                className="h-7 px-2.5 text-xs gap-1 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                              >
                                <Edit className="h-3 w-3" />
                                Edit
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setDeleteTarget(tmpl)}
                                className="h-7 px-2 text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
                                title="Delete template"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination Footer */}
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-2 tabular-nums">
                  <span>Rows per page:</span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => setPageSize(Number(v))}
                  >
                    <SelectTrigger className="h-7 w-[74px] text-xs bg-white border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25" className="text-xs">25</SelectItem>
                      <SelectItem value="50" className="text-xs">50</SelectItem>
                      <SelectItem value="100" className="text-xs">100</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-slate-400 ml-2">
                    Page <strong className="text-slate-700">{safePage}</strong> of{' '}
                    <strong className="text-slate-700">{totalPages}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="h-7 px-2.5 text-xs bg-white"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="h-7 px-2.5 text-xs bg-white"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Create / Edit Template Dialog */}
      <InvoiceTemplateEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        mode={editorMode}
        initialTemplate={editingTemplate}
        fixedCompany={
          editorMode === 'edit' && editingTemplate
            ? companyById.get(editingTemplate.companyId) || {
                id: editingTemplate.companyId,
                companyName: editingTemplate.companyName,
                entityId: editingTemplate.entityId,
                franchisee: editingTemplate.franchisee || editingTemplate.location,
              }
            : null
        }
        companies={companies}
        existingTemplateCompanyIds={existingTemplateCompanyIds}
        onSaved={handleTemplateSaved}
      />

      {/* Bulk CSV Import Dialog */}
      {importDialogOpen && (
        <ImportInvoiceTemplatesDialog
          open={importDialogOpen}
          onOpenChange={setImportDialogOpen}
          companies={companies as unknown as Lead[]}
          onImportSuccess={() => {
            fetchTemplates();
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Invoice Template?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the invoice template for{' '}
              <strong>{deleteTarget?.companyName}</strong>? Future invoices for this customer will fall back to their default company services.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? 'Deleting...' : 'Delete Template'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
