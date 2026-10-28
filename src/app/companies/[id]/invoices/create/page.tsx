'use client';

import React, { useEffect, useState } from 'react';
import { notFound, useParams, useRouter } from 'next/navigation';
import { getCompanyFromFirebase, getLeadFromFirebase } from '@/services/firebase';
import { AccessDenied } from '@/components/access-denied';
import { canFranchiseeAccessLead } from '@/lib/lead-permissions';
import type { Lead } from '@/lib/types';
import { Loader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { CreateInvoiceWorkbench } from '@/components/create-invoice-dialog';
import { useToast } from '@/hooks/use-toast';

export default function CreateCompanyInvoicePage() {
  const params = useParams();
  const router = useRouter();
  const { toast } = useToast();
  const { userProfile, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();
  const [company, setCompany] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const hasAccess =
    canView('signedCustomers') ||
    (userProfile?.activeRole &&
      [
        'admin',
        'Marketing Manager',
        'Field Sales',
        'Field Sales Admin',
        'Lead Gen Admin',
        'Lead Gen',
        'user',
        'Dashback',
        'Operations',
        'operations',
        'Operations Manager',
        'operations manager',
      ].includes(userProfile.activeRole));

  useEffect(() => {
    const { id } = params;
    if (!id || typeof id !== 'string') {
      setError(true);
      setLoading(false);
      return;
    }
    if (authLoading || loadingPermissions || !userProfile) return;

    if (!hasAccess) {
      setLoading(false);
      return;
    }

    const fetchCompany = async () => {
      try {
        setLoading(true);
        let companyData = await getCompanyFromFirebase(id, true);
        if (!companyData) {
          companyData = await getLeadFromFirebase(id, true);
        }
        if (!companyData) {
          setError(true);
        } else {
          setCompany(companyData);
        }
      } catch (e) {
        console.error(e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchCompany();
  }, [params, userProfile, authLoading, loadingPermissions, hasAccess]);

  if (authLoading || loadingPermissions || loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <Loader />
      </div>
    );
  }

  if (!hasAccess) {
    return <AccessDenied customPageName="Customer Invoicing" />;
  }

  if (error || !company) {
    notFound();
    return null;
  }

  if (userProfile && !canFranchiseeAccessLead(company, userProfile)) {
    return <AccessDenied customPageName={`Company: ${company.companyName || company.id}`} />;
  }

  const returnPath = `/${company.isCompany ? 'companies' : 'leads'}/${company.id}?tab=invoices`;

  return (
    <CreateInvoiceWorkbench
      company={company}
      isStandalonePage={true}
      onCancel={() => {
        router.push(returnPath);
      }}
      onInvoiceCreated={(invoiceId) => {
        toast({
          title: 'Invoice Created Successfully',
          description: `NetSuite invoice #${invoiceId} generated for ${company.companyName || 'customer'}.`,
        });
        router.push(returnPath);
      }}
    />
  );
}
