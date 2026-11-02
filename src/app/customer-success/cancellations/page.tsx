"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader, FullScreenLoader } from '@/components/ui/loader';

export default function CSCancellationsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/customer-success/cs-requests');
  }, [router]);

  return <FullScreenLoader />;
}
