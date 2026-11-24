'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import {
  canExportForDomain,
  EXPORT_DOMAIN_LABELS,
  type ExportDomain,
} from '@/lib/lead-permissions';
import type { ExportRequest } from '@/lib/types';

export function useExportAccess(domain: ExportDomain, pageName: string) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const pathname = usePathname();

  const canExport = useMemo(
    () => canExportForDomain(domain, userProfile, isSuperAdmin, user?.uid),
    [domain, userProfile, isSuperAdmin, user?.uid]
  );

  const [approvedGrants, setApprovedGrants] = useState<ExportRequest[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [requestedExportType, setRequestedExportType] = useState('CSV Export');
  const [requestedFiltersSummary, setRequestedFiltersSummary] = useState('');

  const refreshGrants = useCallback(async () => {
    if (!user?.uid || canExport) {
      setApprovedGrants([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/export-requests?uid=${encodeURIComponent(user.uid)}&mode=mine&domain=${encodeURIComponent(domain)}`
      );
      const json = await res.json();
      if (json?.success && Array.isArray(json.requests)) {
        const active = (json.requests as ExportRequest[]).filter(
          (r) =>
            r.status === 'approved' &&
            !r.usedAt &&
            (!r.expiresAt || new Date(r.expiresAt).getTime() > Date.now())
        );
        setApprovedGrants(active);
      }
    } catch (err) {
      console.error('Failed to check approved export grants:', err);
    }
  }, [user?.uid, canExport, domain]);

  useEffect(() => {
    refreshGrants();
  }, [refreshGrants]);

  const getApprovedGrant = useCallback(
    (exportType?: string): ExportRequest | undefined => {
      if (canExport || approvedGrants.length === 0) return undefined;
      if (!exportType) return approvedGrants[0];
      const target = exportType.toLowerCase().trim();
      return (
        approvedGrants.find((g) => g.exportType.toLowerCase().trim() === target) ||
        approvedGrants[0]
      );
    },
    [canExport, approvedGrants]
  );

  const consumeGrant = useCallback(
    async (requestId: string) => {
      if (!user?.uid || !requestId) return;
      try {
        await fetch('/api/export-requests/consume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId, requesterUid: user.uid }),
        });
      } catch (err) {
        console.error('Failed to consume export grant:', err);
      } finally {
        await refreshGrants();
      }
    },
    [user?.uid, refreshGrants]
  );

  const openExportRequest = useCallback(
    (exportType: string, filtersSummary: string = '') => {
      setRequestedExportType(exportType);
      setRequestedFiltersSummary(filtersSummary);
      setDialogOpen(true);
    },
    []
  );

  const runProtectedExport = useCallback(
    async (
      exportType: string,
      filtersSummary: string,
      onExecute: (approvedRequestId?: string) => void | Promise<void>,
      options?: { serverConsumesGrant?: boolean }
    ) => {
      if (canExport) {
        await onExecute();
        return;
      }

      const grant = getApprovedGrant(exportType);
      if (grant) {
        await onExecute(grant.id);
        if (!options?.serverConsumesGrant) {
          await consumeGrant(grant.id);
        } else {
          setTimeout(() => {
            refreshGrants();
          }, 1000);
        }
        return;
      }

      openExportRequest(exportType, filtersSummary);
    },
    [canExport, getApprovedGrant, consumeGrant, openExportRequest, refreshGrants]
  );

  return {
    canExport,
    approvedGrants,
    getApprovedGrant,
    consumeGrant,
    openExportRequest,
    runProtectedExport,
    allowedRolesLabel: EXPORT_DOMAIN_LABELS[domain],
    managerId: userProfile?.managerId || null,
    managerName: userProfile?.managerName || null,
    hasManager: Boolean(userProfile?.managerId),
    bannerProps: {
      canExport,
      allowedRolesLabel: EXPORT_DOMAIN_LABELS[domain],
      managerName: userProfile?.managerName || null,
      hasManager: Boolean(userProfile?.managerId),
      approvedGrants,
    },
    dialogProps: {
      open: dialogOpen,
      onOpenChange: setDialogOpen,
      domain,
      pageName,
      pagePath: pathname || '/',
      exportType: requestedExportType,
      filtersSummary: requestedFiltersSummary,
      userProfile,
      requesterUid: user?.uid || null,
      onSubmitted: refreshGrants,
    },
  };
}
