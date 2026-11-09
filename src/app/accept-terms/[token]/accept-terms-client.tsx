'use client';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  CheckCircle2,
  ShieldCheck,
  Building2,
  FileText,
  Clock,
  Loader2,
  Printer,
  Mail,
  MapPin,
  ExternalLink,
  Phone,
} from 'lucide-react';

interface AcceptTermsClientProps {
  token: string;
  lead: any;
  autoAccept?: boolean;
  recipientEmail?: string;
}

export default function AcceptTermsClient({
  token,
  lead,
  autoAccept = false,
  recipientEmail = '',
}: AcceptTermsClientProps) {
  const initialAcceptedAt =
    lead?.tncAcceptedAt || lead?.emailTermsAcceptedAt || lead?.termsAcceptedAt || lead?.scfAcceptedAt || null;

  const [acceptedAt, setAcceptedAt] = useState<string | null>(initialAcceptedAt);
  const [acceptedEmail, setAcceptedEmail] = useState<string | null>(
    lead?.tncAcceptedByEmail || recipientEmail || lead?.customerServiceEmail || null
  );
  const [agreed, setAgreed] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmAccept = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/leads/accept-tnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          leadId: lead?.id,
          email: recipientEmail || lead?.customerServiceEmail || '',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setAcceptedAt(data.acceptedAt || new Date().toISOString());
        if (data.acceptedByEmail) {
          setAcceptedEmail(data.acceptedByEmail);
        }
      } else {
        setErrorMsg(data.message || 'Unable to record acceptance. Please try again.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'An unexpected error occurred.');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (autoAccept && !acceptedAt) {
      handleConfirmAccept();
    }
  }, [autoAccept]);

  const formatDateTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      return d.toLocaleString('en-AU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const addr = lead?.address || {};
  const addressLine = [addr.address1, addr.street, addr.city, addr.state, addr.zip]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="min-h-screen bg-[#d0dfcd] py-8 px-4 sm:px-6 lg:px-8 print:bg-white print:p-0">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Brand Header Banner */}
        <Card className="bg-gradient-to-br from-[#052837] via-[#095c7b] to-[#042633] text-white border-none rounded-2xl shadow-lg overflow-hidden">
          <CardContent className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
                  alt="MailPlus Logo"
                  className="h-9 w-auto object-contain"
                />
                <Badge className="bg-[#eaf143] text-[#052837] hover:bg-[#eaf143] font-extrabold text-[10px] uppercase tracking-wider">
                  Legal · Terms &amp; Conditions
                </Badge>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                Terms &amp; Conditions
              </h1>
              <p className="text-xs sm:text-sm text-white/90 max-w-2xl leading-relaxed">
                These Terms &amp; Conditions form the Client Contract between you and MailPlus, covering how we deliver and lodge your items, fees and payment, liability, and the FreightSafe Warranty.
              </p>
              <p className="text-[11px] text-white/75 font-medium pt-0.5">
                Last updated 11 February 2025 &nbsp;·&nbsp; Mail Plus Pty Ltd ACN 609 801 194
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center print:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="bg-white/10 hover:bg-white/20 text-white border-white/25 rounded-xl"
              >
                <Printer className="h-4 w-4 mr-1.5" />
                Print Copy
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Acceptance Status Banner */}
        {acceptedAt ? (
          <Card className="bg-white border-2 border-emerald-500 rounded-2xl shadow-sm overflow-hidden">
            <CardContent className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-emerald-50/70">
              <div className="flex items-start gap-3.5">
                <div className="h-11 w-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-emerald-950">
                      Terms &amp; Conditions Accepted
                    </h2>
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600 text-[11px]">
                      Confirmed
                    </Badge>
                  </div>
                  <p className="text-xs sm:text-sm text-emerald-900">
                    Thank you! The MailPlus Terms &amp; Conditions for{' '}
                    <strong>{lead?.companyName || 'your account'}</strong> have been accepted and recorded.
                  </p>
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-emerald-800">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-emerald-700" />
                      Accepted on: {formatDateTime(acceptedAt)}
                    </span>
                    {acceptedEmail && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-emerald-700" />
                        {acceptedEmail}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="bg-white border border-slate-200 rounded-2xl shadow-sm">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-6 w-6 text-[#095c7b] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">
                    Confirm Terms &amp; Conditions Acceptance
                  </h2>
                  <p className="text-xs text-slate-600">
                    Please review the MailPlus Terms &amp; Conditions below and click the button to record your acceptance.
                  </p>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center space-x-2.5 pt-1">
                <Checkbox
                  id="agree-tnc-check"
                  checked={agreed}
                  onCheckedChange={(c) => setAgreed(!!c)}
                />
                <label
                  htmlFor="agree-tnc-check"
                  className="text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer"
                >
                  I have read and accept the MailPlus Terms &amp; Conditions on behalf of{' '}
                  <span className="text-[#095c7b]">{lead?.companyName || 'this business'}</span>.
                </label>
              </div>

              <Button
                type="button"
                disabled={!agreed || submitting}
                onClick={handleConfirmAccept}
                className="bg-[#095c7b] hover:bg-[#074860] text-white font-bold px-6 h-10 rounded-xl shadow-sm"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Recording Acceptance...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Accept Terms &amp; Conditions
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Customer Summary Card */}
        <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#095c7b] border-b border-slate-100 pb-3">
              <Building2 className="h-4 w-4" />
              Customer Account Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block text-[11px] font-medium">Company Name</span>
                <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                  {lead?.companyName || '-'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block text-[11px] font-medium">ABN</span>
                <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                  {lead?.abn || 'Not Provided'}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-500 block text-[11px] font-medium flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[#095c7b]" /> Primary Address
                </span>
                <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                  {addressLine || 'As per MultiSite Schedule'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Full MailPlus Terms & Conditions (from https://mailplus.com.au/terms) */}
        <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs">
          <CardContent className="p-6 sm:p-8 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                  <FileText className="h-4 w-4 text-[#095c7b]" />
                  MailPlus Terms &amp; Conditions
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Last updated 11 February 2025 &nbsp;·&nbsp; Mail Plus Pty Ltd ACN 609 801 194
                </p>
              </div>
              <a
                href="https://mailplus.com.au/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline"
              >
                mailplus.com.au/terms
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {/* In Plain English Box */}
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-3">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#095c7b]/10 text-[#095c7b] text-xs font-extrabold uppercase tracking-wider">
                In plain English
              </div>
              <div className="space-y-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                <p>
                  <strong>
                    These Terms &amp; Conditions are the Client Contract that governs the courier services MailPlus provides to your business.
                  </strong>{' '}
                  They sit alongside your Service Commencement Form and any orders you place, and you accept them by signing that form in person or electronically.
                </p>
                <p>
                  The terms set out how MailPlus collects, delivers and lodges your items, how Service Fees and invoices work, when either party can end the contract, and how liability and insurance are handled. MailPlus does not insure your items — you are responsible for arranging cover if you want it — and liability is generally limited to the Service Fee, subject to your rights under the Australian Consumer Law.
                </p>
                <p>
                  A separate section covers the <strong>FreightSafe Warranty</strong>, available only for shipping products sent via ShipMate, which provides limited cover against loss or damage to goods in transit up to $250 per consignment.
                </p>
                <p className="text-[11px] text-slate-500 italic pt-1">
                  This is a plain-language summary only. The full terms below prevail.
                </p>
              </div>
            </div>

            {/* Table of Contents */}
            <div className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                On this page
              </h2>
              <ol className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1.5 list-decimal list-inside text-xs font-semibold text-[#095c7b]">
                <li><a href="#s1" className="hover:underline">Parties</a></li>
                <li><a href="#s2" className="hover:underline">Delivery &amp; Lodgement Procedure</a></li>
                <li><a href="#s3" className="hover:underline">Service Fee Payment</a></li>
                <li><a href="#s4" className="hover:underline">Termination</a></li>
                <li><a href="#s5" className="hover:underline">Liability and Insurance</a></li>
                <li><a href="#s6" className="hover:underline">General</a></li>
                <li><a href="#s7" className="hover:underline">GST</a></li>
                <li><a href="#s8" className="hover:underline">Definitions</a></li>
                <li><a href="#freightsafe" className="hover:underline">FreightSafe Warranty</a></li>
                <li><a href="#faq" className="hover:underline">FAQs</a></li>
              </ol>
            </div>

            {/* Legal Sections 1 - 8 + FreightSafe */}
            <div className="space-y-8 text-xs sm:text-sm text-slate-700 leading-relaxed">
              {/* 1. Parties */}
              <section id="s1" className="space-y-2.5 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  1. Parties
                </h2>
                <p>
                  These terms and conditions, together with the Service Commencement Form and orders from the Client received from time to time form the Client Contract between the Client and MailPlus.
                </p>
              </section>

              {/* 2. MailPlus Delivery & Lodgement Procedure */}
              <section id="s2" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  2. MailPlus Delivery &amp; Lodgement Procedure
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <span>
                      MailPlus will provide the Services and/or Extra Services in accordance with the information set out in the Client Contract. MailPlus may supply the Product Stationery to the Client in advance to enable the Client to purchase the Extra Services from time to time on the terms set out in the Client Contract.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <span>
                      The Client agrees that MailPlus may collect any Product Stationery held by the Client if the Client Contract ends or is terminated, if the Client fails to pay an Invoice by the Invoice Date, if the Client is not using the Product Stationery, if the Client suffers an Insolvency Event or if there is another legitimate business reason why the collection of the Product Stationery is reasonable in the circumstances.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      The Client must ensure that the Delivery Address is attended by the Client or an appropriate representative at all times during the Delivery Time.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      If Delivery Address is unattended during the Delivery Time, in the absence of an Authority to Leave, or another agreed arrangement, MailPlus will hold the Mail Items for the Client and attempt to deliver the Mail Items at a later time. Holding the Mail Items is an Extra Service and incurs a Service Fee.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      MailPlus will use its reasonable endeavours to pick up, deliver or lodge Mail Items at a Delivery Address during the Delivery Time. Any failure by MailPlus to do this does not constitute a breach of this Client Contract. MailPlus gives no representation, guarantee or warranty that Services or Extra Services will be provided within the Delivery Time or overnight.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">f.</span>
                    <span>
                      The Client must ensure that a duly authorised person on behalf of the Client has signed the Service Commencement Form to accept Services and/or Extra Services.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">g.</span>
                    <span>
                      The Client acknowledges that by continuing to accept Services and/or Extra Services, the Client agrees to pay for these Services and/or Extra Services in accordance with the terms and conditions set out in this Client Contract.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">h.</span>
                    <span>
                      The Client acknowledges that by accepting and using the Product Stationery, the Client agrees to pay for the Extra Services associated with the use of the Product Stationery in accordance with the terms and conditions set out in this Client Contract.
                    </span>
                  </div>
                </div>
              </section>

              {/* 3. Service Fee Payment */}
              <section id="s3" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  3. Service Fee Payment
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <span>
                      Subject to this Client Contract, the Client will pay the Service Fee for all Services and/or Extra Services. The Service Fee for Services and/or Extra Services may be amended from time to time by MailPlus. If a supplier to MailPlus, such as TGE or Australia Post, increase the fees for goods or services used under the Client Contract, this increase may be passed directly onto the Client. The Service Fee may be increased to reflect the increased amount charged by TGE and/or Australia Post and/or a similar supplier. You must also pay: any applicable fees and/or surcharges notified to you, including as a result of any applicable regulatory, legislative or directive imposed on us as amended from time to time;
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <span>
                      MailPlus will provide a tax invoice to the Client for the Service Fee (Invoice). The Invoice will state the day on which payment is due (Invoice Date). Mail Plus will render an Invoice for Services (including some Extra Services) each month. Mail Plus will render an Invoice for Extra Services associated with the use of the Product Stationery within 7 days of the Product Stationery being used or as otherwise agreed between the parties in writing.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      MailPlus may apply an account administration fee of up to $9.90 GST inclusive on its Invoice each month.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      The Client must pay Invoices for Services (including some Extra Services) within 15 days of the Invoice Date. The Client must pay Invoices for Extra Services associated with the use of the Product Stationery within 7 days of the Invoice Date. Time is of the essence.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      MailPlus may vary the Service Fee on giving the Client 14 days prior written notice of the variation, and the revised Service Fee will apply to any Services and/or Extra Services performed or provided after the expiry of the 14 day notice period.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">f.</span>
                    <div className="space-y-1.5">
                      <span>
                        MailPlus may charge fees specified below which are in addition to the Service Fee for Services if:
                      </span>
                      <div className="pl-4 space-y-1">
                        <p>(i) Mail volumes exceed 16 kilograms ($3.85 for every additional 16 kilograms or part thereof); or</p>
                        <p>(ii) MailPlus is required to collect registered mail items ($3.30 per item), signature items ($3.30 per instance) or parcel items ($2.20 per item) on behalf of the Client; or</p>
                        <p>(iii) MailPlus is not granted prompt, free and unfettered access to the Delivery Address during the Delivery Time.</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">g.</span>
                    <span>
                      If the Client does not have all Mail Items ready for pick-up during the Delivery Time, MailPlus will wait for the Mail Items for up to 5 minutes at no charge (Wait Time). MailPlus may charge an additional $11.00 for each 5 minutes (or part thereof) in addition to the Wait Time that the Client requests MailPlus wait for the Mail Item.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">h.</span>
                    <span>
                      If the Client does not pay an Invoice in full within 30 days of the date of the Invoice Date, the Client acknowledges the right of MailPlus to charge an administration fee of $5.50 to be applied to the next Invoice (which the Client agrees is a reasonable pre-estimate of the likely cost of the default in payment by the Client). MailPlus also reserves the right to act in accordance with condition 3i of these terms and conditions.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">i.</span>
                    <span>
                      If the Client does not pay an Invoice in full within 90 days of the Invoice Date, the Client acknowledges the right of MailPlus to charge the Client a further $11.00 to be applied to the next Invoice (which the Client agrees is a reasonable pre-estimate of the likely cost of the default in payment by the Client). MailPlus also reserves the right to act in accordance with condition 3j of these terms and conditions. MailPlus reserves the right to immediately cease providing the Services and/or Extra Services if an Invoice is not paid by the Invoice Date.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">j.</span>
                    <div className="space-y-1.5">
                      <span>
                        If the Client does not pay the Invoice in full within 30 days of the Invoice Date, MailPlus may:
                      </span>
                      <div className="pl-4 space-y-1">
                        <p>(i) immediately cease to provide Services or Extra Services to the Client; and</p>
                        <p>(ii) keep the Client&rsquo;s PO Box and DX box keys until all Invoices rendered by MailPlus to the Client that are due and payable are paid in full.</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">k.</span>
                    <span>
                      MailPlus may engage the services of an agent (including a debt recovery agent) to recover any unpaid Invoices and other amounts due to MailPlus under this Client Contract, and the Client will be responsible for all reasonable mercantile recovery fees applicable.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">l.</span>
                    <span>
                      The Client indemnifies MailPlus for all expenses incurred and loss suffered because the Client breaches this Client Contract, including reasonable legal costs, debt recovery agency costs reasonable mercantile recovery fees and any other expenses, except to the extent that such expenses or losses are directly caused or contributed to by MailPlus&rsquo; wilful misconduct or fraud.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">m.</span>
                    <span>
                      The Client indemnifies MailPlus for any additional costs, expenses or charges that arise from the Client not using the correct Product Stationery or from the Client mislabelling the weight of a Mail Item. Product Stationery is not correctly used if Mail Items exceed the weight indicated by the Product Stationery (for example, if Mail Items weighing 2 kilograms are put in a satchel for 1 kilogram). In the event that incorrect Product Stationery is used, MailPlus may charge additional Service Fees or the cost of additional Product Stationery that should have been paid. The surcharge is applied in multiples of the declared product to cover the additional excess (actual weight or cubic weight). For example, if you declare a 1kg satchel and the actual weight is checked at 2.5 kgs; the excess charge will be 2 x 1kg charges.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">n.</span>
                    <span>
                      MailPlus may charge a manual handling fee to cover additional labour costs in processing and handling items of freight that cannot be sorted using our automated sortation equipment.
                    </span>
                  </div>
                </div>
              </section>

              {/* 4. Termination */}
              <section id="s4" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  4. Termination
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <div className="space-y-1.5">
                      <span>This Client Contract may be terminated:</span>
                      <div className="pl-4 space-y-1">
                        <p>(i) by either party providing 2 weeks prior written notice of termination to the other party (<strong>Notice Period</strong>); or</p>
                        <p>(ii) immediately by MailPlus if an Invoice is not paid unconditionally and in full by the Invoice Date.</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <div className="space-y-1.5">
                      <span>Subject to clause 4a(i), MailPlus will:</span>
                      <div className="pl-4 space-y-1">
                        <p>(i) continue to provide the Services and/or Extra Services to the Client in accordance with this Client Contract throughout the Notice Period; and</p>
                        <p>(ii) issue an Invoice for any Service Fees accrued during the Notice Period.</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      The Client remains liable for payment of the Service Fees during the Notice Period.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      MailPlus may require that the Services Fees for any Services and/or Extra Services to be provided in the Notice Period be paid in advance of the Services and/or Extra Service being provided.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      Upon termination or notice of termination (or sooner under this Client Contract), MailPlus may collect the Product Stationery and is authorised to enter the premises where the Product Stationery is stored for this purpose.
                    </span>
                  </div>
                </div>
              </section>

              {/* 5. Liability and Insurance */}
              <section id="s5" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  5. Liability and Insurance
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <span>
                      To the maximum extent permitted by Law, Services and/or Extra Services shall be provided on the basis that recourse for failure to provide Services and/or Extra Services, delay, loss of or damage to the Mail Items carried shall be limited to an amount not exceeding the Service Fee payable by the Client to MailPlus.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <span>
                      To the maximum extent permitted by Law, MailPlus, and any contractor engaged by MailPlus to provide the Services and/or Extra Services, shall have no liability to the Client for any loss, damage or expense the Client may incur in excess of the Service Fee (as contemplated in clause 5a), including without limitation Consequential Loss, as a result of any act or omission or delay by MailPlus, except to the extent that such loss, damage or expense is directly caused by the wilful misconduct or fraud of MailPlus.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      MailPlus does not insure the Mail Items and the Client will be solely responsible for obtaining insurance over the Mail Items at its cost if so desired.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      The Client will not consign through MailPlus any Mail Items which are or contain articles or substances which are, or may become, a risk to health, safety, property or the environment and include, articles or substances so classified, specified or listed in Laws, including the IATA Dangerous Goods Regulations, the Australian Dangerous Goods Codes for Transport and the Aviation Transport Security Act 2004 (Cth) and articles that are or will become material of an obscene, inflammable, poisonous, illegal, offensive or dangerous nature or an item or document that would be unlawful for MailPlus to deliver, carry or collect.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      Any claim by the Client that MailPlus has breached this Client Contract must be made to MailPlus in writing within 3 Business Days of the breach. Time is of the essence. MailPlus is not obliged to accept any claim if it is not lodged in accordance with this clause.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">f.</span>
                    <span>
                      MailPlus goods and Services and/or Extra Services come with guarantees that cannot be excluded under the Australian Consumer Law. For major failures with the Services and Extra Services, the Client is entitled to cancel the provision of further Services and/or Extra Services. The Client is also entitled to choose a refund or replacement for major failures with the Product Stationery. If a failure with the Product Stationery or a Service or Extra Service does not amount to a major failure, the Client is entitled to have the failure rectified in a reasonable time. If this is not done, the Client is entitled to a refund for the Product Stationery and to cancel the contract for the Service and Extra Service and obtain a refund of any unused portion.
                    </span>
                  </div>
                </div>
              </section>

              {/* 6. General */}
              <section id="s6" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  6. General
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <span>
                      Any provision in this Client Contract which binds more than one person, binds all of those persons jointly and each of them severally.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <span>
                      Each obligation imposed on a party by this Client Contract in favour of another is a separate obligation.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      Subject to any specific arrangement entered into under clause 6m, the Client Contract, which includes the Service Commencement Form and these terms and conditions, contains the entire understanding between the parties concerning the subject matter of this Client Contract and supersedes all prior communications between the parties.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      Each party acknowledges that, except as expressly stated in this Client Contract, that party has not relied on any representation, warranty or undertaking of any kind made by or on behalf of another party in relation to the subject matter of this Client Contract.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      Any provision of this Client Contract which is invalid in any jurisdiction must, in relation to that jurisdiction, be read down to the minimum extent necessary to achieve its validity, if applicable and be severed from this Client Contract in any other case without invalidating or affecting the remaining provisions of this Client Contract or the validity of that provision in any other jurisdiction.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">f.</span>
                    <span>
                      This Client Contract binds and benefits the parties and their respective successors and permitted assigns under clause 6g.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">g.</span>
                    <span>
                      A Client cannot assign or otherwise transfer the benefit of this Client Contract without the prior written consent of MailPlus (which will not be unreasonably withheld). MailPlus can assign, otherwise, transfer the benefit of, or novate, this Client Contract either without notice under clause 6o. If the assignment, transfer or novation occurs other than under clause 6o then MailPlus will give the Client written notice of that assignment, transfer or novation.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">h.</span>
                    <span>
                      MailPlus may vary these terms and conditions at any time by giving the Client reasonable notice of the variation. If the Client does not agree to the variations, it may terminate the Client Contract in accordance with clause 4.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">i.</span>
                    <span>
                      This Client Contract is governed by and must be construed in accordance with the laws in force in New South Wales and the parties submit to the non-exclusive jurisdiction of the courts of New South Wales and the Commonwealth of Australia in respect of all matters arising out of or relating to this Client Contract, its performance or subject matter.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">j.</span>
                    <span>
                      If any part of this Client Contract or any variation consists of a number of signed counterparts, each is an original and all of the counterparts together constitute the same document. A Client agrees to these terms and conditions by signing, in person or electronically, the Service Commencement Form.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">k.</span>
                    <span>
                      The Client agrees that all intellectual property used to fulfill any order or provide any Service or Extra Service is owned by or licensed to MailPlus and remains the property of MailPlus (or the licensor) despite any contribution by the Client.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">l.</span>
                    <span>
                      If MailPlus waives a Client&rsquo;s breach of these terms and conditions, that will not operate as a waiver of any other breach. Any act or omission whatsoever by MailPlus (which, but for this clause ought or might amount to a waiver of MailPlus&rsquo;s rights in respect of any such breach) does not operate as a waiver in any way of MailPlus&rsquo;s rights in respect of such breach.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">m.</span>
                    <span>
                      Any quotation given by MailPlus to the Client and any order given by the Client to MailPlus (which is accepted in writing by MailPlus) shall incorporate these terms and conditions by reference. If there is any discrepancy between such quote and/or order and these terms, the quote and/or order will prevail to such an extent as to resolve the dispute, but otherwise, these terms and conditions will continue to apply.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">n.</span>
                    <span>
                      MailPlus may review its fees and charges, including the Service Fees and the cost of each item of Product Stationery, periodically and advise in writing of any changes, subject to clause 3e.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">o.</span>
                    <span>
                      MailPlus may assign or transfer its rights or obligations under the Client Contract, without the Client&rsquo;s consent, to any third-party service provider such as a courier for the purpose of providing the Services and/or Extra Services to you. Any third-party service provider engaged by MailPlus may, in turn, subcontract part or all of its obligations to another third party.
                    </span>
                  </div>
                </div>
              </section>

              {/* 7. GST */}
              <section id="s7" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  7. GST
                </h2>
                <div className="space-y-2.5">
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">a.</span>
                    <span>
                      In this clause 7, terms or expressions which have a defined meaning in the A New Tax System (Goods and Services Tax) Act 1999 (Cth) (GST Act) have the same meaning as in the GST Act and any reference to a party includes the representative member of a GST group of which that party is a member.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">b.</span>
                    <span>
                      Unless otherwise expressly stated, all consideration to be paid or provided under the Client Contract is expressed exclusive of GST.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">c.</span>
                    <span>
                      If GST is payable on any supply made under the Client Contract, the recipient must pay to the supplier an additional amount (GST Amount) equal to the GST payable on that supply at the same time as the consideration for the supply is to be paid or provided. This clause does not apply to the extent that the consideration for the supply is stated to include GST; or GST on the supply is reverse charged and payable by the recipient.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">d.</span>
                    <span>
                      The recipient need not pay the GST Amount until it has received a tax invoice or adjustment note, as the case may be.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">e.</span>
                    <span>
                      If an adjustment event arises in relation to a supply made under the Client Contract, the GST Amount must be adjusted to reflect that adjustment event. A corresponding payment must be made by the supplier to the recipient or by the recipient to the supplier, as the case may be. If the Client Contract requires an amount to be calculated by reference to another amount (Reference Amount) that will be: received for a taxable supply; or paid for a creditable acquisition and then the Reference Amount must be reduced so as to exclude any part of the Reference Amount paid or received on account of GST, as the case may be.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">f.</span>
                    <span>
                      If the Client Contract requires a party to reimburse or indemnify another party for a cost or expense, the amount of the cost or expense must be reduced by an amount equal to any input tax credit to which the party being reimbursed or indemnified is entitled for that cost or expense.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">g.</span>
                    <span>
                      This clause 7 will survive and continue to apply following the termination or completion of the Client Contract.
                    </span>
                  </div>
                </div>
              </section>

              {/* 8. Definitions */}
              <section id="s8" className="space-y-3 scroll-mt-6">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  8. Definitions
                </h2>
                <p>In these terms and conditions:</p>
                <dl className="space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
                  <div>
                    <dt className="font-bold text-slate-900">Authority to Leave</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means that the Client authorises MailPlus to leave Mail Items at the delivery address if the Delivery Address is unattended during the Delivery Time.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Business Day</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means a day other than a Saturday or Sunday that is not a public holiday in the location where an act or payment is to be performed by a party.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Client Contract</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means these terms and conditions together with the Service Commencement Form and orders placed by the Client from time to time;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Client</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the person to whom MailPlus provides Services and/or Extra Services outlined in the Client Contract;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Consequential Loss</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means any loss of profit, anticipated loss of profit, loss of production, loss of opportunity, loss of use, or any indirect, special or consequential loss or damage;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Corporations Act</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the Corporations Act 2001 (Cth);
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Delivery Address</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the street or postal address (as the case may be) specified in the Client Contract and in orders placed by the Client from time to time;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Delivery Time</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the time between the earliest delivery time and latest delivery time outlined in the Client Contract and in orders placed by the Client from time to time.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Extra Services</dt>
                    <dd className="text-slate-600 mt-0.5">
                      includes collecting registered mail and parcels, holding Mail Items where the Client is not available to accept delivery at the Delivery Time and processing signature item(s) on behalf of a Client, the provision of Product Stationery (including pre-paid satchels and any Australia Post products, the sale of TGE products, the sale of MailPlus Express products (including DL, C5, B4, 1kg, 3kg and 5kg satchels), waiting time, weight charges and special services as requested by the Client and agreed with MailPlus from time to time;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Government Agency</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means any government or any public, statutory, governmental (including a local government), semi-governmental, local governmental or judicial body, entity, department or authority and includes any self-regulatory organisation established under statute;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Insolvency Event</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the winding up, liquidation or provisional liquidation; the appointment of an administrator under the Corporations Act 2001 (Cth); the appointment of a controller or analogous person to it or any of its property; being deregistered as a company or other body corporate or otherwise dissolved; being unable to pay any of its debts as and when due and payable or being deemed to be insolvent under any Law; seeking protection from its creditors under any Law or entering into a compromise, moratorium, assignment, composition or arrangement with, or for the benefit of, any of its members or creditors; it otherwise becomes a Chapter 5 body corporate as defined in the Corporations Act 2001 (Cth); if the party is an individual, they commit an act of bankruptcy within the meaning of section 40 Bankruptcy Act 1966 (Cth) or they are or become bankrupt within the meaning of section 5 of that Act; suspending or threatening to suspend payment of its debts as and when they become due; ceasing or threatening to cease to carry on business or taking any step or being the subject matter of any action that is preparatory to, or reasonably likely to result in, any of the above;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Law</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means principles of law or equity established by decisions of courts, statutes, regulations or by-laws of the Commonwealth, a State, a Territory or a Government Agency and requirements and approvals (including conditions) of the Commonwealth, a State, a Territory or a Government Agency that have the force of law;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Mail Items</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means any postal articles, documents, parcels, items in the Product Stationery and other items but excludes cash, bearer securities of any kind, gold and other precious metals, jewellery, gems and other valuables;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">MailPlus</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the relevant Mail Plus franchisee providing the Services and/or Extra Services to the Client and Mail Plus Pty Ltd ACN 609 801 194 (solely in its capacity as agent of the relevant franchisee);
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Product Stationery</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the range of envelopes and satchels (whether pre-printed or not) which is made available to Clients by MailPlus or for use with MailPlus Services and/or Extra Services including satchels, envelopes and/or other packaging used for Australia Post products, TGE products, and MailPlus Express products (including DL, C5, B4, 1kg, 3kg and 5kg satchels) as available and as provided to the Client from MailPlus from time to time;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Services</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the collection and delivery of: Mail Items from a post office, any articles from a document exchange, or other location as requested by the Client and agreed to by MailPlus in accordance with this Client Contract, but excludes the Extra Services;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Service Commencement Form</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the document specifying the agreed Services and/or Extra Services to be provided by MailPlus to the Client;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Service Fees</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means the amount payable by the Client to MailPlus for the performance of the Services and Extra Service rendered as outlined in the information provided to the Client (including in the case of the Services in the Service Commencement Form) before an order is placed by the Client from time to time;
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Signature Items</dt>
                    <dd className="text-slate-600 mt-0.5">
                      means any item requiring MailPlus to collect or provide signature, confirmation or authentication during each of the delivery or collection phase of any Service. Extra Services may apply for each instance of delivery or collection requiring any form of signature, confirmation or authentication.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-900">Surcharges</dt>
                    <dd className="text-slate-600 mt-0.5">
                      includes logistics, shipping and fuel levies subject to change and reviewed monthly.
                    </dd>
                  </div>
                </dl>
              </section>

              {/* MailPlus FreightSafe Warranty Terms & Conditions */}
              <section id="freightsafe" className="space-y-4 scroll-mt-6 pt-2">
                <h2 className="text-base font-extrabold text-slate-900 border-b border-slate-100 pb-2">
                  MailPlus FreightSafe Warranty Terms &amp; Conditions
                </h2>
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-bold">
                  FreightSafe service guarantee warranty is only valid for shipping products sent via ShipMate.
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">General</h3>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">1.</span>
                    <span>
                      MailPlus will provide to the Customer a warranty against loss or damage to Goods during the Carriage and while the Goods are in the possession of MailPlus or their agents, subject to the limitations and exclusions set out hereunder, hereinunder referred to as the <strong>FreightSafe Warranty</strong>.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">2.</span>
                    <span>
                      The FreightSafe Warranty applies to all goods consigned on each Customers unique account number, as well as all cash sale consignments.
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">FreightSafe Warranty Claims</h3>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">3.</span>
                    <span>
                      Any claim under the FreightSafe Warranty for damage to or loss of Goods (&ldquo;Claim&rdquo;) must be made online, using the online claim form found on the MailPlus website at{' '}
                      <a
                        href="https://www.mailplus.com.au/freightsafe"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#095c7b] underline font-semibold"
                      >
                        www.mailplus.com.au/freightsafe
                      </a>
                      .
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">4.</span>
                    <div className="space-y-1.5">
                      <span>
                        The Customer must notify MailPlus in writing of any Claim within the following time limits:
                      </span>
                      <div className="pl-4 space-y-1">
                        <p>a) where the Receiver has indicated in writing on the Proof of Delivery or has records that they have informed MailPlus that damage has occurred in respect of the Goods, within seven (7) business days from the date of delivery of the Goods to the Delivery Address;</p>
                        <p>b) where the Receiver has acknowledged that the Goods have been delivered and received in good order and condition, within 48 hours from the date of delivery of the Goods to the Delivery Address;</p>
                        <p>c) In respect of Claims for non-delivery, within thirty (30) business days after dispatch of that item/consignment note.</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">5.</span>
                    <span>The Customer may only make one (1) Claim per consignment.</span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">6.</span>
                    <span>
                      The Customer must provide to MailPlus with any Claim, documentary evidence acceptable to MailPlus (for example copy of the suppliers invoice or evidence of actual cost of manufactured goods) as proof of value of the Goods.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">7.</span>
                    <span>
                      Where the customer makes a valid Claim, MailPlus reserves the right to pay the Claim directly to the Customer by credit note to the Customer&rsquo;s account.
                    </span>
                  </div>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">8.</span>
                    <span>
                      Claims will only be paid by MailPlus in respect of any Claim after the Customer has paid all outstanding amounts owed by the Customer to MailPlus on their account, so that the account is within agreed trading terms.
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">FreightSafe Warranty Limitations</h3>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">9.</span>
                    <div className="space-y-1.5">
                      <span>The FreightSafe Warranty is subject to the following limitations:</span>
                      <div className="pl-4 space-y-1">
                        <p>a) Claims are limited to loss of or damage to the Goods only. For the avoidance of doubt, the FreightSafe Warranty does not cover any consequential loss or damage suffered by the Customer as a result of loss or damage to the Goods.</p>
                        <p>b) The maximum amount that may be claimed from MailPlus under the FreightSafe Warranty is the lesser of: a) the FreightSafe Warranty Limitation Amount of $250 or; b) the cost price of the Goods, as supported by documentary evidence acceptable to MailPlus (for example copy of the suppliers invoice or evidence of actual cost of manufactured goods).</p>
                        <p>c) GST and freight charges relating to the consignment covered by the FreightSafe Warranty shall not be included in the calculation of any amount payable under the FreightSafe Warranty in respect of the Goods and any payment by MailPlus arising out of any Claim made by the Customer will be exclusive of GST.</p>
                        <p>d) Where a claim has been paid in full for goods damaged, MailPlus reserves the right to take possession of the goods as salvage and to dispose of such goods as it sees fit.</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">FreightSafe Warranty Exclusions</h3>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">10.</span>
                    <div className="space-y-1.5">
                      <span>
                        MailPlus will not be liable for any Claims made by Customers in any of the following circumstances:
                      </span>
                      <div className="pl-4 space-y-1">
                        <p>a) Where the Customer has not paid the FreightSafe Warranty charge;</p>
                        <p>b) Where the Customer is not the account holder (unless the consignment is on a cash sale basis);</p>
                        <p>c) Where the Customer fails to submit the Claim to MailPlus within the relevant time limits set out above;</p>
                        <p>d) Where MailPlus is in possession of an unendorsed proof of delivery form for the consignment;</p>
                        <p>e) Where the Goods consigned are Excluded Goods, where Excluded Goods means each of the following items:- i. currency; jewellery; precious metals; precious stones; antiques; works of art; drugs; weapons; living animals or plants; perishable goods; cigarettes, tobacco and tobacco related products; valuable documents; glass or glass related products; liquids; hazardous or dangerous goods including flammable, radioactive, magnetised, aerosol or poison goods or materials, sharp objects.</p>
                        <p>f) In the event of damage to second hand or used goods in transit. i. In the event of loss of second hand or used goods in transit, claims will be paid at the current depreciated market value of the goods, as determined by FreightSafe, to a maximum of the Warranty Limitation Amount of $250 and subject to the Terms &amp; Conditions of the FreightSafe Warranty.</p>
                        <p>g) Where the Goods have not been packed in the original manufacturer&rsquo;s packaging or the equivalent, and/or MailPlus in its reasonable opinion considers the Packaging of the Goods to be inadequate for road, rail, sea or air transportation;</p>
                        <p>h) Where the Goods were not adequately labelled or no label exists on the consignment;</p>
                        <p>i) Where the Goods are determined by MailPlus to have been defective prior to the Carriage;</p>
                        <p>j) Where damage, mechanical failure or other operational defect in the Goods could not, in the reasonable opinion of MailPlus, have been caused by the Carriage;</p>
                        <p>k) Where MailPlus fails, delays or is unable to carry out its obligations under this contract due to strikes and / or lockouts (whether of MailPlus own employees or those of others and whether or not MailPlus could have avoided the same by acceding to the demands of the employees responsible for such action), acts of God, war, terrorism, fire, flood, embargo, litigation, acts of government or any agency instrumentality or any political subdivision thereof or any other cause beyond the control MailPlus;</p>
                        <p>l) Where the goods have been lost or damaged as a result of derailments, collisions, overturning;</p>
                        <p>m) Where the Delivery Address is a post office box, a roadside drop or postal mail box.</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    Amendments to Terms and Conditions of Contract
                  </h3>
                  <div className="flex gap-2.5">
                    <span className="font-bold text-slate-900 shrink-0 w-5">11.</span>
                    <span>
                      MailPlus reserves the right to amend these terms and conditions of the contract from time to time, without prior notice to the Customer.
                    </span>
                  </div>
                </div>
              </section>

              {/* FAQs */}
              <section id="faq" className="space-y-4 scroll-mt-6 pt-4 border-t border-slate-200">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#095c7b]">
                    Frequently asked questions
                  </span>
                  <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                    Terms &amp; Conditions, answered
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Quick answers to the questions clients ask most. The full terms above always prevail.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                      What is the Client Contract with MailPlus?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      The Client Contract is made up of these Terms &amp; Conditions, the Service Commencement Form, and any orders the Client places from time to time. A Client agrees to the terms by signing the Service Commencement Form in person or electronically. Together these documents govern the services MailPlus provides.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                      When are MailPlus invoices due for payment?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Invoices for Services must be paid within 15 days of the Invoice Date, and invoices for Extra Services linked to Product Stationery within 7 days. Time is of the essence. Late payment can trigger administration fees and MailPlus may cease providing services until the account is brought up to date.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                      Does MailPlus insure my parcels?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      No. MailPlus does not insure Mail Items, and the Client is solely responsible for arranging insurance at their own cost if desired. Liability for loss, damage or delay is limited to the Service Fee paid, except where caused by MailPlus&rsquo;s wilful misconduct or fraud, and subject to the Australian Consumer Law.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                      How do I cancel my MailPlus service?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Either party may terminate the Client Contract by giving two weeks&rsquo; prior written notice. MailPlus continues providing services and invoicing fees through the notice period, and the Client remains liable for those fees. MailPlus may also terminate immediately if an invoice is not paid in full by the Invoice Date.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <h3 className="font-bold text-slate-900 text-xs sm:text-sm">
                      What does the FreightSafe Warranty cover?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      FreightSafe is a service-guarantee warranty covering shipping products sent via ShipMate against loss of or damage to goods in transit. Claims are capped at the lesser of $250 or the documented cost price of the goods, exclude consequential loss, and must be lodged online within the stated time limits.
                    </p>
                  </div>
                </div>
              </section>

              {/* Support CTA Band */}
              <div className="p-5 rounded-xl bg-[#052837] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">
                    Questions about your account or these terms?
                  </h3>
                  <p className="text-xs text-white/80">
                    Our local support team is here to help — no long hold times, no bots. Call us Monday to Friday, 9am–5pm.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <a
                    href="tel:1300656595"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#eaf143] text-[#052837] text-xs font-extrabold hover:bg-[#eaf143]/90 transition-colors"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Call 1300 65 65 95
                  </a>
                  <a
                    href="https://customer.mailplus.com.au/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold transition-colors"
                  >
                    Customer login
                  </a>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
