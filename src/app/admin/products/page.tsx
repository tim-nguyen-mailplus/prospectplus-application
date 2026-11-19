'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { ServiceLineItemsManager } from '@/components/admin/service-line-items-manager';
import { ProductsCatalogManager } from '@/components/admin/products-catalog-manager';
import { Package, Box, ShieldAlert, Percent } from 'lucide-react';
import { isExcludedAccountingUser } from '@/lib/lead-permissions';

function AdminProductsContent() {
  const { user, userProfile, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'services' ? 'services' : 'products';
  const [activeCatalog, setActiveCatalog] = useState<'services' | 'products'>(initialTab);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'services' || tabParam === 'products') {
      setActiveCatalog(tabParam);
    }
  }, [searchParams]);

  const hasAdminAccess = !isExcludedAccountingUser(userProfile, user?.uid) && canView('accountingAndFinance');

  useEffect(() => {
    if (!authLoading && !loadingPermissions && !hasAdminAccess) {
      router.replace('/leads');
    }
  }, [userProfile, authLoading, loadingPermissions, router, hasAdminAccess]);

  if (authLoading || loadingPermissions || !hasAdminAccess) {
    return <FullScreenLoader />;
  }

  return (
    <div className="flex-1 min-h-screen bg-[#d0dfcd] space-y-6 p-4 sm:p-8 pt-6">
      <div className="w-full max-w-7xl mx-auto flex flex-col gap-6">
        {/* Top-level Segmented Switcher: Invoicing Services vs Invoicing Products */}
        <div className="bg-white/95 backdrop-blur-xs rounded-2xl border border-slate-200/80 shadow-sm p-2 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 border border-slate-200/60">
            <button
              type="button"
              onClick={() => {
                setActiveCatalog('services');
                router.replace('/admin/services');
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                activeCatalog === 'services'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="h-4 w-4" />
              Invoicing Services
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCatalog('products');
                router.replace('/admin/products');
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                activeCatalog === 'products'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Box className="h-4 w-4" />
              Invoicing Products
            </button>
            <button
              type="button"
              onClick={() => router.replace('/admin/surcharges-fees')}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all text-slate-600 hover:text-slate-900"
            >
              <Percent className="h-4 w-4" />
              Surcharges &amp; Fees
            </button>
            <button
              type="button"
              onClick={() => router.replace('/admin/non-customer-items')}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all text-slate-600 hover:text-slate-900"
            >
              <ShieldAlert className="h-4 w-4" />
              Non-Customer Items
            </button>
          </div>

          <span className="text-xs text-slate-500 px-3 hidden md:inline">
            {activeCatalog === 'products'
              ? 'Customer Invoicing Products • Collection: products'
              : 'Customer Invoicing Services • Collection: services'}
          </span>
        </div>

        {activeCatalog === 'products' ? (
          <ProductsCatalogManager />
        ) : (
          <ServiceLineItemsManager />
        )}
      </div>
    </div>
  );
}

export default function AdminProductsPage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <AdminProductsContent />
    </Suspense>
  );
}
