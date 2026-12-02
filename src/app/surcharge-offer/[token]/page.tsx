'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowRight, CheckCircle2, Loader2, ShieldCheck, XCircle } from 'lucide-react';

interface OfferInfo {
  companyName: string;
  contactName?: string;
  currentFuelSurchargeRate: number;
  offeredFuelSurchargeRate: number;
  offerDecision: 'accepted' | 'declined' | null;
  offerRespondedAt: string | null;
}

export default function SurchargeOfferResponsePage() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const token = params?.token || '';
  const initialDecision = searchParams.get('decision') as 'accept' | 'decline' | null;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [offer, setOffer] = useState<OfferInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoSubmittedRef = useRef(false);

  const submitDecision = useCallback(
    async (decision: 'accept' | 'decline') => {
      if (!token) return;
      setSubmitting(true);
      try {
        const res = await fetch(`/api/public/surcharge-offer/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to record response');
        }
        setOffer((prev) =>
          prev
            ? {
                ...prev,
                offerDecision: data.decision,
                offerRespondedAt: data.respondedAt,
              }
            : prev
        );
      } catch (err: any) {
        setError(err?.message || 'Failed to submit response.');
      } finally {
        setSubmitting(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    fetch(`/api/public/surcharge-offer/${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then(async (d) => {
        if (cancelled) return;
        if (!d.success) {
          setError(d.error || 'Invalid or expired offer link.');
          setLoading(false);
          return;
        }
        setOffer(d.offer);
        setLoading(false);

        if (
          initialDecision === 'accept' &&
          !d.offer?.offerDecision &&
          !autoSubmittedRef.current
        ) {
          autoSubmittedRef.current = true;
          await submitDecision('accept');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load offer details.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, initialDecision, submitDecision]);

  const isAutoConfirming =
    loading || (submitting && initialDecision === 'accept' && !offer?.offerDecision);

  return (
    <div className="min-h-screen bg-[#d0dfcd] flex flex-col items-center justify-center p-4 sm:p-6">
      <Card className="w-full max-w-md bg-white shadow-xl border border-slate-200/80 rounded-2xl overflow-hidden">
        {/* MailPlus Brand Banner */}
        <div className="bg-[#095c7b] px-6 py-5 text-center">
          <img
            src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
            alt="MailPlus"
            className="h-8 w-auto mx-auto mb-2 object-contain"
          />
          <p className="text-xs font-medium tracking-wide uppercase text-white/80">
            Fuel Surcharge Rate Offer
          </p>
        </div>

        <CardContent className="p-6 sm:p-8" aria-live="polite">
          {isAutoConfirming ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" />
              <p className="text-sm font-medium text-slate-700">
                {submitting
                  ? 'Confirming your reduced surcharge...'
                  : 'Loading your offer details...'}
              </p>
            </div>
          ) : error ? (
            <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-4 text-center">
              {error}
            </div>
          ) : offer?.offerDecision === 'accepted' ? (
            <div className="space-y-5 text-center py-2">
              <div className="h-14 w-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              </div>

              <div className="space-y-2">
                <h1 className="text-xl font-bold text-slate-900 leading-snug">
                  Thank you, your reduced surcharge is confirmed.
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Your rate of{' '}
                  <span className="font-semibold text-slate-900">
                    {offer.offeredFuelSurchargeRate}%
                  </span>{' '}
                  will apply from your next invoice. We&apos;ll send you a confirmation email
                  shortly.
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-4 flex items-center justify-between text-left">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Account
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {offer.companyName}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-slate-400 line-through">
                    {offer.currentFuelSurchargeRate}%
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-bold text-white">
                    {offer.offeredFuelSurchargeRate}%
                  </span>
                </div>
              </div>

              {offer.offerRespondedAt && (
                <p className="text-xs text-slate-400">
                  Confirmed on {new Date(offer.offerRespondedAt).toLocaleString('en-AU')}
                </p>
              )}
            </div>
          ) : offer?.offerDecision === 'declined' ? (
            <div className="space-y-4 text-center py-2">
              <div className="h-14 w-14 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
                <XCircle className="h-8 w-8 text-rose-600" />
              </div>
              <div className="space-y-2">
                <h1 className="text-xl font-bold text-slate-900">Offer Declined</h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  We have recorded your response for{' '}
                  <span className="font-semibold text-slate-900">{offer.companyName}</span> and a
                  Customer Success specialist will be in touch shortly.
                </p>
              </div>
              {offer.offerRespondedAt && (
                <p className="text-xs text-slate-400">
                  Recorded on {new Date(offer.offerRespondedAt).toLocaleString('en-AU')}
                </p>
              )}
            </div>
          ) : offer ? (
            <div className="space-y-5">
              <p className="text-sm text-slate-700 leading-relaxed">
                Hi <strong className="text-slate-900">{offer.contactName || 'there'}</strong>,
                please confirm your response for{' '}
                <strong className="text-slate-900">{offer.companyName}</strong>:
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between">
                <div>
                  <div className="text-slate-500 text-xs">Current Rate</div>
                  <div className="font-semibold text-slate-800 text-base mt-0.5">
                    {offer.currentFuelSurchargeRate}%
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400" />
                <div className="text-right">
                  <div className="text-emerald-700 text-xs font-semibold">Proposed Rate</div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">
                    {offer.offeredFuelSurchargeRate}%
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <Button
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white h-11 font-semibold"
                  disabled={submitting}
                  onClick={() => submitDecision('accept')}
                >
                  {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  Accept {offer.offeredFuelSurchargeRate}% Rate
                </Button>
                <Button
                  className="flex-1 h-11 font-semibold"
                  variant={initialDecision === 'decline' ? 'destructive' : 'outline'}
                  disabled={submitting}
                  onClick={() => submitDecision('decline')}
                >
                  {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  Decline Offer
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>

        <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-3 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-[#095c7b]" />
          <span>MailPlus Australia &bull; Secure Customer Confirmation</span>
        </div>
      </Card>
    </div>
  );
}
