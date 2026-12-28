'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { FullScreenLoader } from '@/components/ui/loader';

export default function ImportLocationsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/data?category=import-export&tool=bulk-import-partner-locations');
  }, [router]);

  return <FullScreenLoader message="Redirecting to Data Management..." />;
}
