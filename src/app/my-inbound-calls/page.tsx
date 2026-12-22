"use client";

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { FullScreenLoader } from '@/components/ui/loader';

export default function MyInboundCallsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/calls?direction=inbound');
  }, [router]);

  return <FullScreenLoader />;
}
