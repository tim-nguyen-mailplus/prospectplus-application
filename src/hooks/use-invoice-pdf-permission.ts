'use client';

import { useCallback, useEffect, useState } from 'react';
import { canDownloadInvoicePdfWithoutApproval } from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export interface InvoicePdfPermissionState {
  allowed: boolean;
  checking: boolean;
  grantType: 'role' | 'always' | 'one_off' | 'none';
  pendingRequest: any | null;
  latestRequest: any | null;
  requesting: boolean;
  requestPermission: (reason?: string) => Promise<{ success: boolean; message?: string }>;
  refresh: () => Promise<void>;
}

export function useInvoicePdfPermission({
  userUid,
  userProfile,
  isSuperAdmin,
  companyId,
  companyName,
  invoiceId,
  invoiceNumber,
}: {
  userUid?: string | null;
  userProfile?: UserProfile | Partial<UserProfile> | null;
  isSuperAdmin?: boolean;
  companyId?: string | null;
  companyName?: string | null;
  invoiceId?: string | null;
  invoiceNumber?: string | null;
}): InvoicePdfPermissionState {
  const exemptByRoleOrAlways = canDownloadInvoicePdfWithoutApproval(userProfile, Boolean(isSuperAdmin));

  const [allowed, setAllowed] = useState<boolean>(exemptByRoleOrAlways);
  const [checking, setChecking] = useState<boolean>(!exemptByRoleOrAlways);
  const [grantType, setGrantType] = useState<'role' | 'always' | 'one_off' | 'none'>(
    exemptByRoleOrAlways
      ? (userProfile as any)?.invoicePdfDownloadAlwaysAllowed
        ? 'always'
        : 'role'
      : 'none'
  );
  const [pendingRequest, setPendingRequest] = useState<any | null>(null);
  const [latestRequest, setLatestRequest] = useState<any | null>(null);
  const [requesting, setRequesting] = useState<boolean>(false);

  const refresh = useCallback(async () => {
    if (exemptByRoleOrAlways) {
      setAllowed(true);
      setGrantType((userProfile as any)?.invoicePdfDownloadAlwaysAllowed ? 'always' : 'role');
      setPendingRequest(null);
      setChecking(false);
      return;
    }

    if (!userUid || !companyId || !invoiceId) {
      setAllowed(false);
      setGrantType('none');
      setChecking(false);
      return;
    }

    setChecking(true);
    try {
      const params = new URLSearchParams({
        mode: 'check',
        requestorUid: userUid,
        companyId,
        invoiceId,
      });
      const res = await fetch(`/api/invoices/pdf-permission?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setAllowed(Boolean(data.allowed));
        setGrantType(data.grantType || 'none');
        setPendingRequest(data.pendingRequest || null);
        setLatestRequest(data.latestRequest || null);
      } else {
        setAllowed(false);
        setGrantType('none');
      }
    } catch {
      setAllowed(false);
      setGrantType('none');
    } finally {
      setChecking(false);
    }
  }, [exemptByRoleOrAlways, userProfile, userUid, companyId, invoiceId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const requestPermission = useCallback(
    async (reason?: string) => {
      if (!userUid || !companyId || !invoiceId) {
        return { success: false, message: 'Missing user or invoice information.' };
      }
      setRequesting(true);
      try {
        const res = await fetch('/api/invoices/pdf-permission', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestorUid: userUid,
            companyId,
            companyName: companyName || companyId,
            invoiceId,
            invoiceNumber: invoiceNumber || invoiceId,
            reason: reason || '',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          return {
            success: false,
            message: data?.message || 'Failed to submit permission request.',
          };
        }
        await refresh();
        return { success: true };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Failed to submit permission request.',
        };
      } finally {
        setRequesting(false);
      }
    },
    [userUid, companyId, companyName, invoiceId, invoiceNumber, refresh]
  );

  return {
    allowed,
    checking,
    grantType,
    pendingRequest,
    latestRequest,
    requesting,
    requestPermission,
    refresh,
  };
}
