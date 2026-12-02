'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';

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

  useEffect(() => {
    if (!token) return;
    fetch(`/api/public/surcharge-offer/${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) {
          setError(d.error || 'Invalid or expired offer link.');
        } else {
          setOffer(d.offer);
        }
      })
      .catch(() => setError('Unable to load offer details.'))
      .finally(() => setLoading(false));
  }, [token]);

  const submitDecision = async (decision: 'accept' | 'decline') => {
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
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-4">
      <Card className="w-full max-w-lg bg-white shadow-lg border">
        <CardHeader className="bg-[#095c7b] text-white rounded-t-xl">
          <CardTitle className="text-lg">MailPlus Fuel Surcharge Offer</CardTitle>
        </CardHeader>
        <CardContent className="p-6 space-y-5">
          {loading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : error ? (
            <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-4">
              {error}
            </div>
          ) : offer?.offerDecision ? (
            <div className="space-y-3 text-center py-4">
              {offer.offerDecision === 'accepted' ? (
                <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
              ) : (
                <XCircle className="h-12 w-12 text-rose-600 mx-auto" />
              )}
              <h2 className="text-xl font-bold text-slate-900">
                {offer.offerDecision === 'accepted'
                  ? 'Thank you, your reduced surcharge is confirmed.'
                  : 'Offer Declined'}
              </h2>
              <p className="text-sm text-slate-600">
                {offer.offerDecision === 'accepted'
                  ? `Your rate of ${offer.offeredFuelSurchargeRate}% will apply from your next invoice. We'll send you a confirmation email shortly.`
                  : `We have recorded your response for ${offer.companyName} and a Customer Success specialist will be in touch shortly.`}
              </p>
              {offer.offerRespondedAt && (
                <p className="text-xs text-slate-400">
                  Recorded on {new Date(offer.offerRespondedAt).toLocaleString('en-AU')}
                </p>
              )}
            </div>
          ) : offer ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-700">
                Hi <strong>{offer.contactName || 'there'}</strong>, please confirm your response
                for <strong>{offer.companyName}</strong>:
              </p>
              <div className="rounded-lg border bg-slate-50 p-4 flex items-center justify-between text-sm">
                <div>
                  <div className="text-slate-500 text-xs">Current Rate</div>
                  <div className="font-semibold text-slate-800">
                    {offer.currentFuelSurchargeRate}%
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-emerald-700 text-xs font-semibold">Proposed Rate</div>
                  <div className="text-xl font-bold text-emerald-700">
                    {offer.offeredFuelSurchargeRate}%
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <Button
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={submitting}
                  variant={initialDecision === 'decline' ? 'outline' : 'default'}
                  onClick={() => submitDecision('accept')}
                >
                  {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  Accept {offer.offeredFuelSurchargeRate}% Rate
                </Button>
                <Button
                  className="flex-1"
                  variant="destructive"
                  disabled={submitting}
                  onClick={() => submitDecision('decline')}
                >
                  Decline Offer
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
