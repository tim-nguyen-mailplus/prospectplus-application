'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { notFound, useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  getCompanyFromFirebase,
  getLeadFromFirebase,
  getInvoiceForCompanyByMonth,
  getCompaniesFromFirebase,
  getInvoicesForCompaniesByMonth,
} from '@/services/firebase';
import { AccessDenied } from '@/components/access-denied';
import {
  canFranchiseeAccessLead,
  canAccessCustomerInvoicing,
  isSignedOrWonCompany,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { canCreateCustomerInvoice } from '@/lib/invoice-services-catalog';
import { resolveSpecialCustomerInfo } from '@/lib/special-customer-utils';
import type { Lead, Invoice } from '@/lib/types';
import { Loader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import {
  CreateInvoiceWorkbench,
  CustomerQueueItem,
} from '@/components/create-invoice-dialog';
import {
  getDefaultBillingMonth,
  INVOICING_QUEUE_STORAGE_KEY,
} from '@/components/admin/customer-invoicing-client';
import { useToast } from '@/hooks/use-toast';

export default function CreateCompanyInvoicePage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  const [company, setCompany] = useState<Lead | null>(null);
  const [existingMonthInvoice, setExistingMonthInvoice] = useState<Invoice | null>(null);
  const [customerQueue, setCustomerQueue] = useState<CustomerQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const activeMonth = useMemo(() => {
    const paramMonth = searchParams?.get('month');
    if (paramMonth && /^\d{4}-\d{2}$/.test(paramMonth)) {
      return paramMonth;
    }
    return getDefaultBillingMonth().yearMonth;
  }, [searchParams]);

  const hasAccess =
    canCreateCustomerInvoice(userProfile, isSuperAdmin) ||
    canAccessCustomerInvoicing(userProfile, isSuperAdmin);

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

    let isMounted = true;

    const fetchCompanyAndContext = async () => {
      try {
        setLoading(true);
        let companyData = await getCompanyFromFirebase(id, true);
        if (!companyData) {
          companyData = await getLeadFromFirebase(id, true);
        }
        if (!companyData) {
          if (isMounted) setError(true);
          return;
        }

        const { monthInvoice: monthInv } = await getInvoiceForCompanyByMonth(id, activeMonth);

        if (!isMounted) return;
        setCompany(companyData);
        setExistingMonthInvoice(monthInv);

        // Load or construct sequential customer queue
        let loadedQueue: CustomerQueueItem[] = [];
        try {
          const rawStored = sessionStorage.getItem(INVOICING_QUEUE_STORAGE_KEY);
          if (rawStored) {
            const parsed = JSON.parse(rawStored);
            if (
              parsed &&
              parsed.billingMonth === activeMonth &&
              Array.isArray(parsed.customers) &&
              parsed.customers.some((c: any) => c.id === id)
            ) {
              loadedQueue = parsed.customers.map((c: any) =>
                c.id === id && monthInv ? { ...c, isInvoiced: true } : c
              );
            }
          }
        } catch (storageErr) {
          console.warn('Could not read invoicing queue from sessionStorage:', storageErr);
        }

        if (loadedQueue.length > 0) {
          setCustomerQueue(loadedQueue);
        } else {
          // Build queue from franchisee's signed companies
          const targetFranchisee =
            companyData.franchisee ||
            (isFranchiseeRole(userProfile) ? userProfile.franchisee : undefined);

          if (targetFranchisee) {
            getCompaniesFromFirebase({
              skipCoordinateCheck: true,
              franchisee: targetFranchisee,
            })
              .then(async (allComps) => {
                if (!isMounted) return;
                let signed = allComps.filter((c) => isSignedOrWonCompany(c));
                if (isFranchiseeRole(userProfile) && !isSuperAdmin) {
                  signed = signed.filter((c) => canFranchiseeAccessLead(c, userProfile));
                }
                signed = signed.filter((c) => {
                  const specInfo = resolveSpecialCustomerInfo(c);
                  if (specInfo.isSpecial && specInfo.type === 'Secure Cash') {
                    return (
                      c.specialBillingRole === 'Parent Company' ||
                      specInfo.role === 'Parent Company'
                    );
                  }
                  return true;
                });
                signed.sort((a, b) =>
                  (a.companyName || '').localeCompare(b.companyName || '')
                );

                const { monthInvoicesMap } = await getInvoicesForCompaniesByMonth(
                  signed.map((c) => c.id),
                  activeMonth
                );
                if (!isMounted) return;

                const builtQueue: CustomerQueueItem[] = signed.map((c) => ({
                  id: c.id,
                  companyName: c.companyName || 'Unknown Customer',
                  entityId: String(
                    c.entityId || c.prospectPlusId || c.internalId || c.internalid || c.id
                  ),
                  isInvoiced: Boolean(monthInvoicesMap[c.id]),
                }));

                setCustomerQueue(builtQueue);
                try {
                  sessionStorage.setItem(
                    INVOICING_QUEUE_STORAGE_KEY,
                    JSON.stringify({
                      billingMonth: activeMonth,
                      franchisee: targetFranchisee,
                      customers: builtQueue,
                      updatedAt: Date.now(),
                    })
                  );
                } catch {}
              })
              .catch((err) => {
                console.warn('Could not build fallback customer queue:', err);
              });
          }
        }
      } catch (e) {
        console.error(e);
        if (isMounted) setError(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchCompanyAndContext();

    return () => {
      isMounted = false;
    };
  }, [params, userProfile, isSuperAdmin, authLoading, loadingPermissions, hasAccess, activeMonth]);

  const handleNavigateCustomer = useCallback(
    (targetCompanyId: string) => {
      router.push(
        `/companies/${targetCompanyId}/invoices/create?month=${encodeURIComponent(activeMonth)}`
      );
    },
    [router, activeMonth]
  );

  const handleBackToInvoicingHub = useCallback(() => {
    router.push(`/admin/customer-invoicing?month=${encodeURIComponent(activeMonth)}`);
  }, [router, activeMonth]);

  const handleCompleteMonthlyInvoicing = useCallback(() => {
    router.push(
      `/admin/customer-invoicing?month=${encodeURIComponent(activeMonth)}&complete=true`
    );
  }, [router, activeMonth]);

  const handleInvoiceCreated = useCallback(
    (invoiceId: string) => {
      if (!company) return;

      // Mark current customer as invoiced in local state and sessionStorage queue
      setCustomerQueue((prev) => {
        const updated = prev.map((item) =>
          item.id === company.id ? { ...item, isInvoiced: true } : item
        );
        try {
          const rawStored = sessionStorage.getItem(INVOICING_QUEUE_STORAGE_KEY);
          const parsed = rawStored ? JSON.parse(rawStored) : {};
          sessionStorage.setItem(
            INVOICING_QUEUE_STORAGE_KEY,
            JSON.stringify({
              ...parsed,
              billingMonth: activeMonth,
              customers: updated,
              updatedAt: Date.now(),
            })
          );
        } catch {}
        return updated;
      });

      toast({
        title: 'Invoice Submitted & Locked',
        description: `Invoice #${invoiceId} has been created for ${
          company.companyName || 'customer'
        }. You can now move to the next customer.`,
      });
    },
    [company, activeMonth, toast]
  );

  const handleInvoiceDeleted = useCallback(() => {
    if (!company) return;
    setExistingMonthInvoice(null);
    setCustomerQueue((prev) => {
      const updated = prev.map((item) =>
        item.id === company.id ? { ...item, isInvoiced: false } : item
      );
      try {
        const rawStored = sessionStorage.getItem(INVOICING_QUEUE_STORAGE_KEY);
        const parsed = rawStored ? JSON.parse(rawStored) : {};
        sessionStorage.setItem(
          INVOICING_QUEUE_STORAGE_KEY,
          JSON.stringify({
            ...parsed,
            billingMonth: activeMonth,
            customers: updated,
            updatedAt: Date.now(),
          })
        );
      } catch {}
      return updated;
    });
  }, [company, activeMonth]);

  if (authLoading || loadingPermissions || loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#d0dfcd]">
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
      initialBillingMonth={activeMonth}
      existingMonthInvoice={existingMonthInvoice}
      customerQueue={customerQueue}
      onNavigateCustomer={handleNavigateCustomer}
      onBackToInvoicingHub={handleBackToInvoicingHub}
      onCompleteMonthlyInvoicing={handleCompleteMonthlyInvoicing}
      onCancel={() => {
        router.push(returnPath);
      }}
      onInvoiceCreated={handleInvoiceCreated}
      onInvoiceDeleted={handleInvoiceDeleted}
    />
  );
}
