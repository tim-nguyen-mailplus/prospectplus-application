'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { canManageInvoiceTemplates } from '@/lib/lead-permissions';
import type { CustomerInvoiceTemplate, Lead } from '@/lib/types';
import {
  InvoiceTemplateEditorDialog,
  type TemplateCompanyOption,
} from '@/components/invoices/invoice-template-editor-dialog';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
  Edit,
  Trash2,
  Plus,
  Loader2,
  ShieldCheck,
  FileText,
} from 'lucide-react';

export interface CustomerInvoiceTemplateSectionProps {
  company: Lead;
}

export function CustomerInvoiceTemplateSection({
  company,
}: CustomerInvoiceTemplateSectionProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const canViewAndManage = canManageInvoiceTemplates(
    userProfile,
    isSuperAdmin,
    user?.uid
  );

  const [template, setTemplate] = useState<CustomerInvoiceTemplate | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  const fetchTemplate = useCallback(async () => {
    if (!company?.id || !canViewAndManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/invoice-template`
      );
      const data = await res.json();
      if (res.ok && data.success) {
        setTemplate(data.template || null);
      } else {
        setTemplate(null);
      }
    } catch (err) {
      console.warn('[CustomerInvoiceTemplateSection] Failed to load template:', err);
      setTemplate(null);
    } finally {
      setLoading(false);
    }
  }, [company?.id, canViewAndManage]);

  useEffect(() => {
    fetchTemplate();
  }, [fetchTemplate]);

  if (!canViewAndManage) {
    return null;
  }

  const fixedCompanyOption: TemplateCompanyOption = {
    id: company.id,
    companyName: company.companyName || (company as any).customerName || 'Customer',
    entityId: company.entityId,
    prospectPlusId: company.prospectPlusId,
    internalId: company.internalId,
    customerId: (company as any).customerId,
    franchisee: company.franchisee,
    status: company.status,
    services: Array.isArray(company.services) ? company.services : [],
    accountAdminFee: company.accountAdminFee,
    accountAdminFeeNotApplicable: company.accountAdminFeeNotApplicable,
    serviceFuelSurcharge: company.serviceFuelSurcharge,
    hasInvoiceTemplate: Boolean(template),
  };

  const handleConfirmDelete = async () => {
    if (!company?.id) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/invoice-template`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete invoice template.');
      }
      setTemplate(null);
      setDeleteDialogOpen(false);
      toast({
        title: 'Invoice Template Deleted',
        description: `Removed the saved invoice template for ${fixedCompanyOption.companyName}.`,
      });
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

  const formattedUpdatedAt = template?.updatedAt
    ? new Date(template.updatedAt).toLocaleString('en-AU', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <>
      <Card className="w-full border-slate-200/80 bg-white shadow-xs">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 rounded-md bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20">
              <Bookmark className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <CardTitle className="text-base font-bold text-slate-900">
                  Customer Invoice Template
                </CardTitle>
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold bg-slate-50 text-slate-600 border-slate-200 gap-1"
                >
                  <ShieldCheck className="w-3 h-3 text-[#095c7b]" />
                  Finance &amp; Admin Only
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pre-configured line items, descriptions, and fee rules that auto-load when creating an invoice for this customer.
              </p>
            </div>
          </div>

          {!loading && (
            <div className="flex items-center gap-2">
              {template ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditorMode('edit');
                      setEditorOpen(true);
                    }}
                    className="h-8 text-xs gap-1.5 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    Edit Template
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDeleteDialogOpen(true)}
                    className="h-8 text-xs gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditorMode('create');
                    setEditorOpen(true);
                  }}
                  className="h-8 text-xs gap-1.5 bg-[#095c7b] hover:bg-[#07475f] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Template
                </Button>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="pt-4">
          {loading ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
              Loading invoice template...
            </div>
          ) : !template ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center space-y-2">
              <FileText className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700">
                No custom invoice template configured for this customer yet.
              </p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                When creating an invoice, lines will fall back to the customer&apos;s standard services until a template is created or imported.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Template Metadata Summary */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline" className="bg-sky-50 text-[#095c7b] border-sky-200">
                  Type: {template.invoiceType || 'Service'}
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    template.includeAdminFee
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }
                >
                  Admin Fee: {template.includeAdminFee ? '$9.00 Included' : 'Excluded'}
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    template.includeFuelSurcharge !== false
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }
                >
                  Fuel Surcharge:{' '}
                  {template.includeFuelSurcharge !== false ? 'Included' : 'Excluded'}
                </Badge>
                {template.location && (
                  <Badge variant="outline" className="bg-white text-slate-700 border-slate-200">
                    Location: {template.location}
                  </Badge>
                )}
                {template.department && (
                  <Badge variant="outline" className="bg-white text-slate-700 border-slate-200">
                    Dept: {template.department}
                  </Badge>
                )}
                {formattedUpdatedAt && (
                  <span className="text-[11px] text-slate-500 ml-auto">
                    Updated {formattedUpdatedAt}
                    {template.updatedBy?.name ? ` by ${template.updatedBy.name}` : ''}
                  </span>
                )}
              </div>

              {/* Template Lines Table */}
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                        Service / Item
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                        Description
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                        Frequency
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600 text-right">
                        Rate
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600 text-right">
                        Qty
                      </TableHead>
                      <TableHead className="text-[11px] font-bold uppercase text-slate-600 text-center">
                        GST
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(template.lines || []).map((line, idx) => (
                      <TableRow key={line.id || idx} className="text-xs">
                        <TableCell className="py-2.5">
                          <div className="font-semibold text-slate-900">
                            {line.itemCode || line.itemName}
                          </div>
                          {line.itemName && line.itemCode && line.itemName !== line.itemCode && (
                            <div className="text-[11px] text-slate-500">{line.itemName}</div>
                          )}
                        </TableCell>
                        <TableCell className="py-2.5 text-slate-600 max-w-[260px]">
                          {line.itemDetails ? (
                            <span className="text-xs text-slate-700">{line.itemDetails}</span>
                          ) : (
                            <span className="text-slate-400 italic">—</span>
                          )}
                        </TableCell>
                        <TableCell className="py-2.5">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-medium bg-slate-50 text-slate-700 border-slate-200"
                          >
                            {line.frequency || 'Adhoc'}
                            {line.rateType === 'monthly' ? ' (Monthly)' : ''}
                          </Badge>
                        </TableCell>
                        <TableCell className="py-2.5 text-right tabular-nums font-medium text-slate-800">
                          ${Number(line.rate || 0).toFixed(2)}
                        </TableCell>
                        <TableCell className="py-2.5 text-right tabular-nums text-slate-700">
                          {line.qty ?? 0}
                        </TableCell>
                        <TableCell className="py-2.5 text-center">
                          <Badge
                            variant="outline"
                            className={
                              line.gstApplicable === 'No' || line.gstApplicable === false
                                ? 'text-[10px] bg-amber-50 text-amber-800 border-amber-200'
                                : 'text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200'
                            }
                          >
                            {line.gstApplicable === 'No' || line.gstApplicable === false
                              ? 'No'
                              : 'Yes'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <InvoiceTemplateEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        mode={editorMode}
        initialTemplate={template}
        fixedCompany={fixedCompanyOption}
        onSaved={(saved) => setTemplate(saved)}
      />

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Customer Invoice Template?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the saved invoice template for{' '}
              <strong>{fixedCompanyOption.companyName}</strong>. Future invoices will fall back to the customer&apos;s standard services.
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
    </>
  );
}
