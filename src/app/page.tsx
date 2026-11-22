'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';

export default function HomePage() {
  const router = useRouter();
  const { user, userProfile, loading } = useAuth();

  useEffect(() => {
    if (loading) {
      return; // Wait until authentication state is loaded
    }

    if (!user) {
      router.replace('/signin');
      return;
    }

    if (userProfile) {
      const activeRole = (userProfile.activeRole || userProfile.role || '') as string;
      const lowerRole = activeRole.toLowerCase().trim();

      if (
        activeRole === 'Operations' ||
        lowerRole === 'operations' ||
        lowerRole === 'operations manager' ||
        lowerRole.includes('operations')
      ) {
        router.replace('/account-lookup');
        return;
      }

      if (
        activeRole === 'Customer Service' ||
        lowerRole === 'customer service' ||
        lowerRole === 'customer_service' ||
        lowerRole === 'customer-service'
      ) {
        router.replace('/admin/tickets/overview');
        return;
      }

      if (
        activeRole === 'Customer Success' ||
        lowerRole === 'customer success' ||
        lowerRole === 'customer_success' ||
        lowerRole === 'customer-success' ||
        lowerRole === 'cs'
      ) {
        router.replace('/customer-success/overview');
        return;
      }

      if (
        activeRole === 'Debt Management' ||
        lowerRole === 'debt management' ||
        lowerRole === 'debt_management' ||
        lowerRole === 'debt-management'
      ) {
        router.replace('/admin/debt-management/overview');
        return;
      }

      if (
        activeRole === 'Account Manager' ||
        activeRole === 'Account Managers' ||
        lowerRole === 'account manager' ||
        lowerRole === 'account managers' ||
        lowerRole === 'account_manager' ||
        lowerRole === 'account_managers' ||
        lowerRole === 'am'
      ) {
        router.replace('/account-manager/overview');
        return;
      }

      switch (activeRole) {
        case 'Franchisee':
        case 'franchisee':
          router.replace('/franchisee-home');
          break;
        default:
          router.replace('/account-lookup');
          break;
      }
    } else {
      // If user is logged in but profile is not loaded for some reason,
      // go to a safe default. This can be a temporary state.
      router.replace('/account-lookup');
    }
  }, [user, userProfile, loading, router]);

  return <FullScreenLoader />;
}
