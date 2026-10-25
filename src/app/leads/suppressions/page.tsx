"use client";

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader } from '@/components/ui/loader';

export default function LeadsSuppressionsPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/marketing/suppressions');
  }, [router]);

  return (
    <div className="flex h-full items-center justify-center min-h-[60vh]">
      <Loader />
    </div>
  );
}
