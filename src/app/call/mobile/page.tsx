'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PhoneCall, ExternalLink, Smartphone, CheckCircle2, AlertCircle, Loader2, Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { normalizeToE164AU } from '@/lib/phone-utils';
import {
  getMobileAppLabel,
  getMobileDialerUri,
  resolveUserTelephonyProvider,
} from '@/lib/telephony';

function MobileCallBridgeContent() {
  const searchParams = useSearchParams();
  const { user, userProfile, loading } = useAuth();

  const phoneNumber = (searchParams.get('to') || '').trim();
  const recipientName = (searchParams.get('name') || '').trim();
  const entityCollection = (searchParams.get('entityCollection') || '').trim();
  const entityId = (searchParams.get('entityId') || '').trim();
  const contactType = (searchParams.get('contactType') || '').trim();
  const sourceLabel = (searchParams.get('sourceLabel') || '').trim();
  const csRequestId = (searchParams.get('csRequestId') || '').trim();
  const enquiryId = (searchParams.get('enquiryId') || '').trim();
  const ticketId = (searchParams.get('ticketId') || '').trim();
  const linkedCompanyId = (searchParams.get('linkedCompanyId') || '').trim();
  const callTargetType = (searchParams.get('callTargetType') || '').trim();
  const franchiseeId = (searchParams.get('franchiseeId') || '').trim();
  const franchiseeName = (searchParams.get('franchiseeName') || '').trim();

  const [status, setStatus] = useState<'idle' | 'calling' | 'ringing' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const provider = resolveUserTelephonyProvider(userProfile, '8x8');
  const appLabel = getMobileAppLabel(provider);
  const dialerUri = getMobileDialerUri(phoneNumber, userProfile, '8x8');
  const cleanDigits = phoneNumber.replace(/[^\d+]/g, '');
  const e164Phone = normalizeToE164AU(phoneNumber) || cleanDigits;
  // On iOS/Android, 8x8 Work Mobile does not register callto:// (desktop-only).
  // Mobile OS handoff uses tel: (which opens 8x8 Work when set as the default calling app).
  const telUri = e164Phone ? `tel:${e164Phone}` : '';
  const extension = String(userProfile?.telcodeUserId || '').trim();

  const handleCopyNumber = async () => {
    if (!e164Phone) return;
    try {
      await navigator.clipboard.writeText(e164Phone);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCallVia8x8 = async () => {
    if (!phoneNumber || !telUri) return;
    setStatus('calling');
    setErrorMessage('');
    try {
      const res = await authFetch('/api/calls/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          crmRecordId: entityId,
          entityCollection: entityCollection || 'leads',
          customerPhone: e164Phone,
          viaMobile: true,
          ...(sourceLabel ? { sourceLabel } : {}),
          ...(csRequestId ? { csRequestId } : {}),
          ...(enquiryId ? { enquiryId } : {}),
          ...(ticketId ? { ticketId } : {}),
          ...(linkedCompanyId ? { linkedCompanyId } : {}),
          ...(recipientName ? { contactName: recipientName } : {}),
          ...(contactType ? { contactType } : {}),
          ...(callTargetType ? { callTargetType } : {}),
          ...(franchiseeId ? { franchiseeId } : {}),
          ...(franchiseeName ? { franchiseeName } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus('error');
        setErrorMessage(data?.error || 'Could not log call intent before placing the call.');
        return;
      }
      setStatus('ringing');
      window.location.href = telUri;
    } catch (err: any) {
      setStatus('error');
      setErrorMessage(err?.message || 'Network error while logging call intent.');
    }
  };

  const handleRingPulse = async () => {
    if (!phoneNumber || !extension) return;
    setStatus('calling');
    setErrorMessage('');
    try {
      const res = await authFetch('/api/telcode/outbound-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          extension,
          number: cleanDigits,
          logInitiated: true,
          ...(recipientName ? { contactName: recipientName } : {}),
          ...(contactType ? { contactType } : {}),
          ...(entityCollection ? { entityCollection } : {}),
          ...(entityId ? { entityId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        setStatus('error');
        setErrorMessage(data?.message || data?.error || 'Could not ring your Pulse app.');
        return;
      }
      setStatus('ringing');
    } catch (err: any) {
      setStatus('error');
      setErrorMessage(err?.message || 'Network error while contacting Pulse.');
    }
  };

  if (!phoneNumber) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-center space-y-3">
        <AlertCircle className="mx-auto h-8 w-8 text-amber-500" />
        <h1 className="text-lg font-semibold text-slate-900">Missing Phone Number</h1>
        <p className="text-sm text-slate-600">
          No destination phone number was provided in this QR code link.
        </p>
      </div>
    );
  }

  const hasRecordContext = Boolean(
    (entityCollection && entityId) || sourceLabel || csRequestId || enquiryId || ticketId
  );

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
          <Smartphone className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-slate-900 truncate">
            {recipientName || `Call via ${appLabel}`}
          </h1>
          <p className="font-mono text-sm font-semibold text-[#095c7b]">{phoneNumber}</p>
        </div>
      </div>

      {hasRecordContext && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 space-y-0.5">
          <p>
            Call activity will be logged
            {entityCollection && entityId ? (
              <>
                {' '}to{' '}
                <span className="font-semibold text-slate-800 capitalize">
                  {entityCollection.replace(/s$/, '')}
                </span>{' '}
                record
              </>
            ) : (
              ' automatically'
            )}
            {sourceLabel ? (
              <>
                {' '}({<span className="font-medium text-slate-800">{sourceLabel}</span>})
              </>
            ) : null}
            .
          </p>
        </div>
      )}

      {status === 'ringing' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          <div>
            <p className="font-semibold">
              {provider === '8x8' ? 'Opening 8x8 Work now' : 'Ringing your Pulse app now'}
            </p>
            <p className="mt-0.5 text-emerald-800">
              {provider === '8x8'
                ? `Call intent logged. Place the call in 8x8 Work to ${recipientName || phoneNumber} and it will sync to the CRM record.`
                : `Answer the incoming call in Pulse to connect to ${recipientName || phoneNumber}.`}
            </p>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <p className="font-semibold">
              {provider === '8x8' ? 'Could not log call intent' : 'Could not ring Pulse automatically'}
            </p>
            <p className="mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {!loading && user && provider === '8x8' ? (
          <Button
            type="button"
            onClick={handleCallVia8x8}
            disabled={status === 'calling'}
            className="w-full h-11 bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
          >
            {status === 'calling' ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Logging Intent &amp; Opening 8x8 Work...
              </>
            ) : (
              <>
                <PhoneCall className="mr-2 h-4 w-4" />
                Call via 8x8 Work
              </>
            )}
          </Button>
        ) : !loading && user && provider === 'telcode' && extension ? (
          <Button
            type="button"
            onClick={handleRingPulse}
            disabled={status === 'calling'}
            className="w-full h-11 bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
          >
            {status === 'calling' ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Ringing Pulse App...
              </>
            ) : (
              <>
                <PhoneCall className="mr-2 h-4 w-4" />
                Call via Pulse App
              </>
            )}
          </Button>
        ) : !loading && !user ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
            <p>
              Sign in to ProspectPlus on your phone to place this call via{' '}
              <strong>{appLabel}</strong> with automatic CRM call history logging.
            </p>
            <Button asChild size="sm" variant="outline" className="w-full bg-white">
              <Link href="/signin">Sign In to ProspectPlus</Link>
            </Button>
          </div>
        ) : !loading && user && provider === 'telcode' && !extension ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Your user profile does not have a Pulse / Telcode extension (<code>telcodeUserId</code>)
            configured yet.
          </div>
        ) : null}

        {provider === '8x8' ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
            <strong>Tip for 8x8 Work on Mobile:</strong> Set <strong>8x8 Work</strong> as your
            phone&apos;s default Calling app (iOS: <em>Settings → Apps → Default Apps → Calling</em>;
            Android: <em>Default Phone app</em>) so tapping Call opens 8x8 Work directly. Or tap{' '}
            <strong>Copy Number</strong> and paste into 8x8 Work within 90s to sync call history.
          </div>
        ) : null}

        {provider === '8x8' ? (
          <Button
            type="button"
            variant="outline"
            onClick={handleCopyNumber}
            className="w-full h-10 text-xs font-semibold"
          >
            {copied ? (
              <>
                <Check className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                Copied {e164Phone}
              </>
            ) : (
              <>
                <Copy className="mr-2 h-3.5 w-3.5" />
                Copy Number ({e164Phone})
              </>
            )}
          </Button>
        ) : (
          <>
            {dialerUri && (
              <Button asChild variant="outline" className="w-full h-10 text-xs font-semibold">
                <a href={dialerUri}>
                  <ExternalLink className="mr-2 h-3.5 w-3.5" />
                  Open {appLabel} Directly
                </a>
              </Button>
            )}

            {telUri && (
              <Button asChild variant="ghost" className="w-full h-9 text-xs text-slate-600">
                <a href={telUri}>
                  <PhoneCall className="mr-2 h-3.5 w-3.5" />
                  Call with Phone Dialer
                </a>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function MobileCallBridgePage() {
  return (
    <main className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-4">
      <Suspense
        fallback={
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-center text-sm text-slate-500">
            Loading call details...
          </div>
        }
      >
        <MobileCallBridgeContent />
      </Suspense>
    </main>
  );
}
