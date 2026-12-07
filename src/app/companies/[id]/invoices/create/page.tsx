'use client';

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { notFound, useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  getCompanyFromFirebase,
  getLeadFromFirebase,
  getInvoiceForCompanyByMonth,
  getCompaniesFromFirebase,
  getInvoicesForCompaniesByMonth,
  resolveInvoicesForMonthFromGrouped,
} from '@/services/firebase';
import { AccessDenied } from '@/components/access-denied';
import {
  canFranchiseeAccessLead,
  canAccessCustomerInvoicing,
  isSignedOrWonCompany,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { canCreateCustomerInvoice } from '@/lib/invoice-services-catalog';
import { isEligibleCustomerForBillingMonth, buildCustomerQueueItem } from '@/lib/service-period-proration';
import {
  resolveSpecialCustomerInfo,
  isEligibleForCustomerInvoicingList,
  isNpPrefixedCustomer,
  isDashbackCustomer,
} from '@/lib/special-customer-utils';
import type { Lead, Invoice } from '@/lib/types';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import {
  CreateInvoiceWorkbench,
  CustomerQueueItem,
} from '@/components/create-invoice-dialog';
import {
  INVOICING_QUEUE_STORAGE_KEY,
  readPersistedInvoicingState,
  savePersistedInvoicingState,
  buildCustomerInvoicingQueryString,
} from '@/components/admin/customer-invoicing-client';
import { resolveDefaultInvoiceBillingMonth } from '@/lib/customer-invoicing-utils';
import { useToast } from '@/hooks/use-toast';
import { toast as sonnerToast } from 'sonner';

export default function CreateCompanyInvoicePage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  const [company, setCompany] = useState<Lead | null>(null);
  const [existingMonthInvoice, setExistingMonthInvoice] = useState<Invoice | null>(null);
  const [isMonthLocked, setIsMonthLocked] = useState(false);
  const [customerQueue, setCustomerQueue] = useState<CustomerQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const loadedContextKeyRef = useRef<string | null>(null);

  const paramMonth = searchParams?.get('month');
  const hasExplicitMonthParam = Boolean(paramMonth && /^\d{4}-\d{2}$/.test(paramMonth));
  const [resolvedDefaultMonth, setResolvedDefaultMonth] = useState<string | null>(() =>
    hasExplicitMonthParam ? null : null
  );

  useEffect(() => {
    if (hasExplicitMonthParam) return;
    let cancelled = false;
    fetch('/api/invoices/period-lock', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const resolved = resolveDefaultInvoiceBillingMonth({
          lockedUpToMonth: data?.success ? data?.policy?.lockedUpToMonth : null,
          unlockedOverrides: data?.success ? data?.policy?.unlockedOverrides : null,
        });
        setResolvedDefaultMonth(resolved.yearMonth);
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedDefaultMonth(resolveDefaultInvoiceBillingMonth().yearMonth);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasExplicitMonthParam]);

  const activeMonth = useMemo(() => {
    if (hasExplicitMonthParam && paramMonth) {
      return paramMonth;
    }
    return resolvedDefaultMonth || resolveDefaultInvoiceBillingMonth().yearMonth;
  }, [hasExplicitMonthParam, paramMonth, resolvedDefaultMonth]);

  const requestedInvoiceId = useMemo(() => {
    const raw = searchParams?.get('invoiceId');
    return raw ? raw.trim() : '';
  }, [searchParams]);

  const initialEditMode = useMemo(() => {
    const raw = searchParams?.get('edit');
    return raw === '1' || raw === 'true';
  }, [searchParams]);

  const safeReturnTo = useMemo(() => {
    const raw = searchParams?.get('returnTo');
    if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
      return raw;
    }
    return null;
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
    if (!hasExplicitMonthParam && !resolvedDefaultMonth) return;

    if (!hasAccess) {
      setLoading(false);
      return;
    }

    const contextKey = `${id}::${activeMonth}::${requestedInvoiceId}`;
    if (loadedContextKeyRef.current === contextKey && company?.id === id) {
      return;
    }

    let isMounted = true;

    const fetchCompanyAndContext = async () => {
      try {
        setLoading(true);
        let companyData: Lead | null = null;
        let monthInv: Invoice | null = null;

        // Primary: fetch company + monthly invoice via server-side API to avoid client WebChannel stalls
        try {
          const companyApiParams = new URLSearchParams({
            companyId: id,
            billingMonth: activeMonth,
          });
          if (userProfile?.uid) {
            companyApiParams.set('uid', userProfile.uid);
          }
          const apiRes = await fetch(
            `/api/invoices/customer-invoicing?${companyApiParams.toString()}`,
            { cache: 'no-store' }
          );
          if (apiRes.ok) {
            const payload = await apiRes.json();
            if (payload?.success && payload.company) {
              companyData = payload.company;
              monthInv = payload.monthInvoice || null;
            }
          }
        } catch (apiErr) {
          console.warn('Server API company fetch fallback:', apiErr);
        }

        if (!companyData) {
          companyData = await getCompanyFromFirebase(id, true);
          if (!companyData) {
            companyData = await getLeadFromFirebase(id, true);
          }
          if (!companyData) {
            if (isMounted) setError(true);
            return;
          }
          const invRes = await getInvoiceForCompanyByMonth(id, activeMonth);
          monthInv = invRes.monthInvoice;
        }

        if (requestedInvoiceId && userProfile?.uid) {
          const cleanTarget = requestedInvoiceId.replace(/^#/, '');
          const matchesRequested =
            monthInv &&
            [
              monthInv.id,
              monthInv.documentId,
              monthInv.invoiceDocumentID,
              (monthInv as any).invoiceInternalId,
              monthInv.invoiceInternalID,
            ].some((cand) => String(cand || '').trim().replace(/^#/, '') === cleanTarget);

          if (!matchesRequested) {
            try {
              const invApiRes = await fetch(
                `/api/companies/${encodeURIComponent(id)}/invoices/${encodeURIComponent(
                  requestedInvoiceId
                )}?requestorUid=${encodeURIComponent(userProfile.uid)}`,
                { cache: 'no-store' }
              );
              if (invApiRes.ok) {
                const invPayload = await invApiRes.json();
                if (invPayload?.success && invPayload.invoice) {
                  monthInv = invPayload.invoice;
                }
              }
            } catch (invErr) {
              console.warn('Requested invoice fetch fallback failed:', invErr);
            }
          }
        }

        if (!isMounted) return;
        loadedContextKeyRef.current = contextKey;
        setCompany(companyData);
        setExistingMonthInvoice(monthInv);

        let locked = Boolean((monthInv as any)?.isLocked);
        if (!locked && companyData.franchisee) {
          try {
            const compRes = await fetch(
              `/api/invoices/complete-month?franchisee=${encodeURIComponent(
                companyData.franchisee
              )}&billingMonth=${encodeURIComponent(activeMonth)}`,
              { cache: 'no-store' }
            );
            if (compRes.ok) {
              const compData = await compRes.json();
              if (compData?.completed) locked = true;
            }
          } catch {}
        }
        if (isMounted) setIsMonthLocked(locked);

        // Load or construct sequential customer queue
        const isFranUser = Boolean(userProfile && isFranchiseeRole(userProfile) && !isSuperAdmin);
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
              const freshItem = buildCustomerQueueItem(companyData, Boolean(monthInv), activeMonth);
              loadedQueue = parsed.customers
                .map((c: any) => (c.id === id ? { ...c, ...freshItem } : c))
                .filter((c: any) => {
                  if (c.isNpCustomer || /^np\s*-/i.test(c.companyName || '')) return false;
                  if (isFranUser && (c.isDashback || /^\[?dashback\]?\s*[-:–—]/i.test(c.companyName || ''))) {
                    return false;
                  }
                  return true;
                });
              try {
                sessionStorage.setItem(
                  INVOICING_QUEUE_STORAGE_KEY,
                  JSON.stringify({
                    ...parsed,
                    customers: loadedQueue,
                    updatedAt: Date.now(),
                  })
                );
              } catch {}
            }
          }
        } catch (storageErr) {
          console.warn('Could not read invoicing queue from sessionStorage:', storageErr);
        }

        if (loadedQueue.length > 0) {
          setCustomerQueue(loadedQueue);
        } else {
          // Build queue from franchisee's eligible companies for activeMonth
          const targetFranchisee =
            companyData.franchisee ||
            (isFranchiseeRole(userProfile) ? userProfile.franchisee : undefined);

          if (targetFranchisee) {
            (async () => {
              try {
                const qParams = new URLSearchParams();
                if (userProfile?.uid) qParams.set('uid', userProfile.uid);
                if (userProfile?.email) qParams.set('email', userProfile.email);
                qParams.set('franchisee', targetFranchisee);
                qParams.set('billingMonth', activeMonth);
                qParams.set(
                  'isFranchisee',
                  isFranchiseeRole(userProfile) && !isSuperAdmin ? 'true' : 'false'
                );

                let signed: Lead[] = [];
                let monthInvoicesMap: Record<string, Invoice | null> = {};

                const qRes = await fetch(
                  `/api/invoices/customer-invoicing?${qParams.toString()}`,
                  { cache: 'no-store' }
                ).catch(() => null);

                if (qRes && qRes.ok) {
                  const qData = await qRes.json();
                  if (qData?.success && Array.isArray(qData.companies)) {
                    const prelimSigned = qData.companies
                      .filter(
                        (c: Lead) =>
                          isEligibleCustomerForBillingMonth(c, activeMonth) &&
                          isEligibleForCustomerInvoicingList(c) &&
                          !isNpPrefixedCustomer(c)
                      )
                      .sort((a: Lead, b: Lead) =>
                        (a.companyName || '').localeCompare(b.companyName || '')
                      );
                    const resolved = resolveInvoicesForMonthFromGrouped(
                      qData.groupedInvoices || {},
                      prelimSigned.map((c: Lead) => c.id),
                      activeMonth
                    );
                    monthInvoicesMap = resolved.monthInvoicesMap;
                    signed = isFranUser
                      ? prelimSigned.filter(
                          (c: Lead) => !isDashbackCustomer(c, monthInvoicesMap[c.id])
                        )
                      : prelimSigned;
                  }
                }

                if (signed.length === 0) {
                  const allComps = await getCompaniesFromFirebase({
                    skipCoordinateCheck: true,
                    franchisee: targetFranchisee,
                  });
                  if (!isMounted) return;
                  signed = allComps.filter((c) =>
                    isEligibleCustomerForBillingMonth(c, activeMonth)
                  );
                  if (isFranchiseeRole(userProfile) && !isSuperAdmin) {
                    signed = signed.filter((c) => canFranchiseeAccessLead(c, userProfile));
                  }
                  signed = signed.filter(
                    (c) => isEligibleForCustomerInvoicingList(c) && !isNpPrefixedCustomer(c)
                  );
                  signed.sort((a, b) =>
                    (a.companyName || '').localeCompare(b.companyName || '')
                  );
                  const invMaps = await getInvoicesForCompaniesByMonth(
                    signed.map((c) => c.id),
                    activeMonth
                  );
                  monthInvoicesMap = invMaps.monthInvoicesMap;
                  if (isFranUser) {
                    signed = signed.filter(
                      (c) => !isDashbackCustomer(c, monthInvoicesMap[c.id])
                    );
                  }
                }

                if (!isMounted) return;
                const builtQueue: CustomerQueueItem[] = signed.map((c) =>
                  buildCustomerQueueItem(c, Boolean(monthInvoicesMap[c.id]), activeMonth)
                );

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
              } catch (err) {
                console.warn('Could not build fallback customer queue:', err);
              }
            })();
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
  }, [
    params,
    userProfile,
    isSuperAdmin,
    authLoading,
    loadingPermissions,
    hasAccess,
    activeMonth,
    requestedInvoiceId,
  ]);

  const handleNavigateCustomer = useCallback(
    (targetCompanyId: string) => {
      router.push(
        `/companies/${targetCompanyId}/invoices/create?month=${encodeURIComponent(activeMonth)}`
      );
    },
    [router, activeMonth]
  );

  const handleBackToInvoicingHub = useCallback(() => {
    const isFran = isFranchiseeRole(userProfile) && !isSuperAdmin;
    const persisted = readPersistedInvoicingState(null, activeMonth, isFran);
    const nextState = {
      ...persisted,
      selectedMonth: activeMonth,
    };
    savePersistedInvoicingState(nextState);
    const qs = buildCustomerInvoicingQueryString(nextState);
    router.push(qs ? `/admin/customer-invoicing?${qs}` : '/admin/customer-invoicing');
  }, [router, activeMonth, userProfile, isSuperAdmin]);

  const handleCompleteMonthlyInvoicing = useCallback(() => {
    const isFran = isFranchiseeRole(userProfile) && !isSuperAdmin;
    const persisted = readPersistedInvoicingState(null, activeMonth, isFran);
    const nextState = {
      ...persisted,
      selectedMonth: activeMonth,
    };
    savePersistedInvoicingState(nextState);
    const qs = buildCustomerInvoicingQueryString({ ...nextState, complete: true });
    router.push(`/admin/customer-invoicing?${qs}`);
  }, [router, activeMonth, userProfile, isSuperAdmin]);

  const handleInvoiceCreated = useCallback(
    (invoiceId: string) => {
      if (!company) return;

      if (safeReturnTo) {
        router.push(safeReturnTo);
        return;
      }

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

        const remainingUninvoiced = updated.filter((item) => !item.isInvoiced).length;
        if (updated.length > 0 && remainingUninvoiced === 0) {
          sonnerToast.success('All Queue Customers Invoiced!', {
            description:
              'Opening the mandatory Monthly Invoicing Completion step so you can notify Accounts...',
            duration: 6000,
            action: {
              label: 'Complete Month Now',
              onClick: () => handleCompleteMonthlyInvoicing(),
            },
          });
          setTimeout(() => {
            handleCompleteMonthlyInvoicing();
          }, 1600);
        }

        return updated;
      });

      toast({
        title: 'Invoice Submitted & Locked',
        description: `Invoice #${invoiceId} has been created for ${
          company.companyName || 'customer'
        }. You can now move to the next customer or click Complete Invoicing when finished.`,
      });
    },
    [company, activeMonth, toast, handleCompleteMonthlyInvoicing, safeReturnTo, router]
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
    return <FullScreenLoader />;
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

  const isFranchiseeUser = Boolean(userProfile && isFranchiseeRole(userProfile) && !isSuperAdmin);
  const isNpCustomer = isNpPrefixedCustomer(company);
  const isDashbackAccount = isDashbackCustomer(company, existingMonthInvoice);
  if (isFranchiseeUser && isNpCustomer && !existingMonthInvoice) {
    return <AccessDenied customPageName="NP - Customer Invoicing (Admin Only)" />;
  }
  if (isFranchiseeUser && isDashbackAccount && !existingMonthInvoice) {
    return <AccessDenied customPageName="Dashback Invoicing (NetSuite Auto-Generated)" />;
  }

  const returnPath = `/${company.isCompany ? 'companies' : 'leads'}/${company.id}?tab=invoices`;

  return (
    <CreateInvoiceWorkbench
      company={company}
      isStandalonePage={true}
      initialBillingMonth={activeMonth}
      existingMonthInvoice={existingMonthInvoice}
      isMonthLocked={isMonthLocked || (isFranchiseeUser && (isNpCustomer || isDashbackAccount))}
      initialEditMode={initialEditMode}
      customerQueue={customerQueue}
      onNavigateCustomer={handleNavigateCustomer}
      onBackToInvoicingHub={handleBackToInvoicingHub}
      onCompleteMonthlyInvoicing={handleCompleteMonthlyInvoicing}
      onCancel={() => {
        router.push(safeReturnTo || returnPath);
      }}
      onInvoiceCreated={handleInvoiceCreated}
      onInvoiceDeleted={handleInvoiceDeleted}
    />
  );
}
