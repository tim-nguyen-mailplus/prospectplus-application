'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PhoneCall, ExternalLink, Smartphone, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { getMobileDialerUri } from '@/lib/telephony';

function MobileCallBridgeContent() {
  const searchParams = useSearchParams();
  const { user, userProfile, loading } = useAuth();

  const phoneNumber = (searchParams.get('to') || '').trim();
  const recipientName = (searchParams.get('name') || '').trim();
  const entityCollection = (searchParams.get('entityCollection') || '').trim();
  const entityId = (searchParams.get('entityId') || '').trim();
  const contactType = (searchParams.get('contactType') || '').trim();

  const [status, setStatus] = useState<'idle' | 'calling' | 'ringing' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const pulseUri = getMobileDialerUri(phoneNumber, userProfile || 'telcode');
  const cleanDigits = phoneNumber.replace(/[^\d+]/g, '');
  const telUri = cleanDigits ? `tel:${cleanDigits}` : '';
  const extension = String(userProfile?.telcodeUserId || '').trim();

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

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
          <Smartphone className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-slate-900 truncate">
            {recipientName || 'Call via Pulse'}
          </h1>
          <p className="font-mono text-sm font-semibold text-[#095c7b]">{phoneNumber}</p>
        </div>
      </div>

      {entityCollection && entityId && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Call activity will be logged to{' '}
          <span className="font-semibold text-slate-800 capitalize">
            {entityCollection.replace(/s$/, '')}
          </span>{' '}
          record.
        </div>
      )}

      {status === 'ringing' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          <div>
            <p className="font-semibold">Ringing your Pulse app now</p>
            <p className="mt-0.5 text-emerald-800">
              Answer the incoming call in Pulse to connect to {recipientName || phoneNumber}.
            </p>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <p className="font-semibold">Could not ring Pulse automatically</p>
            <p className="mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {!loading && user && extension ? (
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
              Sign in to ProspectPlus on your phone to trigger one-tap Pulse click-to-dial and
              automatic call logging.
            </p>
            <Button asChild size="sm" variant="outline" className="w-full bg-white">
              <Link href="/signin">Sign In to ProspectPlus</Link>
            </Button>
          </div>
        ) : !loading && user && !extension ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Your user profile does not have a Pulse / Telcode extension (<code>telcodeUserId</code>)
            configured yet.
          </div>
        ) : null}

        {pulseUri && (
          <Button asChild variant="outline" className="w-full h-10 text-xs font-semibold">
            <a href={pulseUri}>
              <ExternalLink className="mr-2 h-3.5 w-3.5" />
              Open Pulse App Directly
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
