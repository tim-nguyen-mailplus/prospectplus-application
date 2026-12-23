"use client";

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';

export default function LeadsSuppressionsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/marketing/suppressions');
  }, [router]);

  return <FullScreenLoader />;
}
