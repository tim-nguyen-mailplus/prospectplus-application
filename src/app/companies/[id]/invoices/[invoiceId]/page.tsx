'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, FileWarning } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { Button } from '@/components/ui/button';
import {
  canAccessAccountingAndFinance,
  canAccessCustomerInvoicing,
  canFranchiseeAccessLead,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { canCreateCustomerInvoice } from '@/lib/invoice-services-catalog';
import {
  InvoiceRecordClient,
  type InvoiceCompanyContext,
} from '@/components/invoices/invoice-record-client';
import type { InvoiceActivityEntry } from '@/components/invoices/invoice-activity-panel';
import type { Invoice } from '@/lib/types';

export default function CompanyInvoiceRecordPage() {
  const params = useParams();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();

  const companyId = typeof params?.id === 'string' ? decodeURIComponent(params.id) : '';
  const invoiceId =
    typeof params?.invoiceId === 'string' ? decodeURIComponent(params.invoiceId) : '';

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [company, setCompany] = useState<InvoiceCompanyContext | null>(null);
  const [activities, setActivities] = useState<InvoiceActivityEntry[]>([]);
  const [creditMemos, setCreditMemos] = useState<any[]>([]);

  const fetchInvoiceRecord = useCallback(async () => {
    if (!companyId || !invoiceId || !user?.uid) return;
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/invoices/${encodeURIComponent(
          invoiceId
        )}?requestorUid=${encodeURIComponent(user.uid)}`
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data?.message || 'Invoice could not be loaded.');
        setLoading(false);
        return;
      }

      // Enforce territory restriction for franchisees
      if (isFranchiseeRole(userProfile) && !isSuperAdmin) {
        const allowed = canFranchiseeAccessLead(data.company, userProfile);
        if (!allowed) {
          setForbidden(true);
          setLoading(false);
          return;
        }
      }

      setInvoice(data.invoice);
      setCompany(data.company);
      setActivities(Array.isArray(data.activity) ? data.activity : []);
      setCreditMemos(Array.isArray(data.creditMemos) ? data.creditMemos : []);
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load invoice record.');
    } finally {
      setLoading(false);
    }
  }, [companyId, invoiceId, user?.uid, userProfile, isSuperAdmin]);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.uid) {
      setLoading(false);
      return;
    }
    fetchInvoiceRecord();
  }, [authLoading, user?.uid, fetchInvoiceRecord]);

  if (authLoading || loading) {
    return <FullScreenLoader />;
  }

  const hasBaseAccess =
    isSuperAdmin ||
    canAccessCustomerInvoicing(userProfile, isSuperAdmin) ||
    canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid) ||
    canCreateCustomerInvoice(userProfile, isSuperAdmin) ||
    isFranchiseeRole(userProfile);

  if (!hasBaseAccess || forbidden) {
    return <AccessDenied customPageName="Invoice Record" />;
  }

  if (errorMsg || !invoice || !company) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm max-w-md w-full p-6 text-center space-y-4">
          <FileWarning className="h-10 w-10 text-amber-500 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-slate-900">Invoice Not Found</h1>
            <p className="text-xs text-slate-600">
              {errorMsg || 'This invoice record could not be located.'}
            </p>
          </div>
          <Button asChild size="sm" className="bg-[#095c7b] hover:bg-[#07475f] text-white">
            <Link href={companyId ? `/companies/${companyId}` : '/companies'}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
              Back to Customer
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <InvoiceRecordClient
      companyId={company.id}
      invoiceId={invoice.id || invoiceId}
      initialInvoice={invoice}
      company={company}
      initialActivities={activities}
      initialCreditMemos={creditMemos}
      onRefresh={fetchInvoiceRecord}
    />
  );
}
