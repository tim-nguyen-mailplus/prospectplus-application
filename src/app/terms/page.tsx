'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Scale,
  ShieldCheck,
  Lock,
  FileSignature,
  PhoneCall,
  Sparkles,
  FileText,
  Mail,
  ArrowLeft,
  Printer,
  AlertTriangle,
  CheckCircle2,
  Building2,
} from 'lucide-react';

const SECTIONS = [
  { id: 'acceptance', label: '1. Acceptance & Scope' },
  { id: 'access', label: '2. Authorised Access & 2FA Security' },
  { id: 'confidentiality', label: '3. Data Ownership & Confidentiality' },
  { id: 'acceptable-use', label: '4. Acceptable Use & Communications' },
  { id: 'electronic-signatures', label: '5. Electronic Signatures & Public Forms' },
  { id: 'ai-integrations', label: '6. AI Features & Third-Party Integrations' },
  { id: 'liability', label: '7. Availability, Liability & Suspension' },
  { id: 'governing-law', label: '8. Governing Law & Contact' },
];

export default function TermsAndConditionsPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[#d0dfcd] py-6 sm:py-10 px-4 sm:px-6 lg:px-8 print:bg-white print:p-0">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Utility Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="bg-white hover:bg-white/90 text-[#095c7b] border-white/80 font-semibold rounded-xl shadow-xs"
          >
            <Link href={user ? '/' : '/signin'}>
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              {user ? 'Back to Dashboard' : 'Back to Sign In'}
            </Link>
          </Button>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-white p-1 shadow-xs border border-slate-200/80">
              <Link
                href="/privacy-policy"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-[#095c7b] transition-colors"
              >
                Privacy Policy
              </Link>
              <Link
                href="/terms"
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#095c7b] text-white shadow-2xs transition-colors"
              >
                Terms &amp; Conditions
              </Link>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="bg-white hover:bg-white/90 text-slate-700 border-white/80 rounded-xl shadow-xs hidden sm:inline-flex"
            >
              <Printer className="h-4 w-4 mr-1.5 text-[#095c7b]" />
              Print
            </Button>
          </div>
        </div>

        {/* Hero Banner Card */}
        <Card className="bg-gradient-to-br from-[#052837] via-[#095c7b] to-[#042633] text-white border-none rounded-2xl shadow-lg overflow-hidden">
          <CardContent className="p-6 sm:p-10">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="logo-text text-xl font-bold text-white tracking-tight">
                    prospect<span className="logo-plus">.plus</span>
                  </span>
                  <Badge className="bg-[#eaf143] text-[#052837] hover:bg-[#eaf143] font-extrabold text-[10px] uppercase tracking-wider">
                    Platform Terms of Use
                  </Badge>
                </div>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-white">
                  Terms &amp; Conditions of Use
                </h1>
                <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
                  Governing access to and use of the MailPlus ProspectPlus CRM platform, Franchisee Portal, Field Sales
                  tools, and digital customer/partner forms.
                </p>
              </div>

              <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-xl p-4 text-xs space-y-2 shrink-0">
                <div className="flex items-center gap-2 text-[#eaf143] font-bold uppercase tracking-wider text-[10px]">
                  <Scale className="h-4 w-4" />
                  Document Metadata
                </div>
                <div className="text-white/90">
                  <span className="text-white/60 block text-[11px]">Operator:</span>
                  <strong>MailPlus Pty. Ltd.</strong>
                </div>
                <div className="text-white/90">
                  <span className="text-white/60 block text-[11px]">Enquiries:</span>
                  <a href="mailto:operations@mailplus.com.au" className="underline text-[#eaf143] font-semibold">
                    operations@mailplus.com.au
                  </a>
                </div>
                <div className="text-white/75 text-[11px] pt-1 border-t border-white/10">
                  Last Updated: October 2026
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Quick Jump Sidebar */}
          <Card className="lg:col-span-4 bg-white border-slate-200/80 rounded-2xl shadow-xs lg:sticky lg:top-6 print:hidden">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#095c7b] border-b border-slate-100 pb-2.5">
                <FileText className="h-4 w-4" />
                On This Page
              </div>
              <nav aria-label="Terms & Conditions Sections" className="space-y-1">
                {SECTIONS.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-[#095c7b] hover:bg-slate-50 transition-colors"
                  >
                    {sec.label}
                  </a>
                ))}
              </nav>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Review how MailPlus collects, handles, and protects personal information under the Australian Privacy
                  Principles.
                </p>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="w-full justify-start text-xs font-semibold text-[#095c7b] border-[#095c7b]/25 hover:bg-[#095c7b]/5 rounded-xl"
                >
                  <Link href="/privacy-policy">
                    <ShieldCheck className="h-3.5 w-3.5 mr-2" />
                    View Privacy Policy
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Terms Document Body */}
          <Card className="lg:col-span-8 bg-white border-slate-200/80 rounded-2xl shadow-xs">
            <CardContent className="p-6 sm:p-8 lg:p-10 space-y-8 text-slate-700 text-sm leading-relaxed">
              {/* Section 1 */}
              <section id="acceptance" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">1. Acceptance &amp; Scope</h2>
                </div>
                <p>
                  These Platform Terms &amp; Conditions (&ldquo;Terms&rdquo;) govern your access to and use of the{' '}
                  <strong>ProspectPlus</strong> application, portals, APIs, and digital forms owned and operated by{' '}
                  <strong>MailPlus Pty. Ltd.</strong> (&ldquo;MailPlus&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or
                  &ldquo;our&rdquo;).
                </p>
                <p>
                  By signing in to ProspectPlus, accessing the Franchisee Portal, or submitting information through any
                  ProspectPlus digital form, you agree to be bound by these Terms and our{' '}
                  <Link href="/privacy-policy" className="text-[#095c7b] font-semibold underline">
                    Privacy Policy
                  </Link>
                  . These Terms operate alongside (and do not replace) any applicable MailPlus Franchise Agreement,
                  Employment Contract, Confidentiality Deed, or Customer Service Terms.
                </p>
              </section>

              <hr className="border-slate-100" />

              {/* Section 2 */}
              <section id="access" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Lock className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">2. Authorised Access &amp; 2FA Security</h2>
                </div>
                <p>
                  Access to the authenticated areas of ProspectPlus is strictly restricted to authorised MailPlus Head
                  Office personnel and active MailPlus Franchisees. As a condition of access, you must:
                </p>
                <ul className="space-y-2 text-xs sm:text-sm">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Maintain Individual Credentials:</strong> Keep your login password, registered SMS mobile
                      number, and TOTP authenticator secrets strictly confidential. Sharing login credentials or 2FA
                      verification codes with any other person (including unauthorized contractors or third parties) is
                      strictly prohibited.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Comply with Two-Factor Authentication (2FA):</strong> Maintain an active, accurate mobile
                      number or TOTP authenticator device on file to complete mandatory security challenges.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Report Unauthorised Access Immediately:</strong> Notify MailPlus Operations immediately at{' '}
                      <a href="mailto:operations@mailplus.com.au" className="text-[#095c7b] font-semibold underline">
                        operations@mailplus.com.au
                      </a>{' '}
                      if you suspect your account, device, or 2FA method has been compromised.
                    </span>
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 3 */}
              <section id="confidentiality" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">3. Data Ownership &amp; Confidentiality</h2>
                </div>
                <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2 text-xs sm:text-sm">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-700" /> Strict Commercial Confidentiality
                  </div>
                  <p className="text-amber-900/90">
                    All leads, prospect databases, customer records, scan reports, pricing schedules, LPO opportunities,
                    territory maps, call recordings, transcripts, and analytics accessible within ProspectPlus are the
                    exclusive, confidential property of <strong>MailPlus Pty. Ltd.</strong>
                  </p>
                </div>
                <p>Users (including Franchisees and staff) must not:</p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    Export, copy, scrape, download, or transfer any customer or lead information from ProspectPlus for
                    any purpose other than performing authorised MailPlus services.
                  </li>
                  <li>
                    Disclose or provide access to ProspectPlus data to any competitor, unauthorized third party, or
                    external marketing list.
                  </li>
                  <li>
                    Retain or use any customer or lead lists obtained through ProspectPlus following the cessation of
                    employment or the transfer/termination of a MailPlus Franchise Agreement.
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 4 */}
              <section id="acceptable-use" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <PhoneCall className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">4. Acceptable Use &amp; Communications</h2>
                </div>
                <p>When using ProspectPlus tools to contact leads, customers, or partners, you agree to:</p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    Record accurate, truthful, and professional notes, call outcomes, lead verifications, and field
                    visit check-ins.
                  </li>
                  <li>
                    Comply with the <em>Spam Act 2003 (Cth)</em>, the <em>Do Not Call Register Act 2006 (Cth)</em>, and
                    the <em>Privacy Act 1988 (Cth)</em>, including immediately honouring any customer request to opt out
                    or be placed on a suppression list.
                  </li>
                  <li>
                    Not use the platform&apos;s email, SMS, or telephony integrations to transmit unlawful, defamatory,
                    misleading, or unsolicited bulk communications.
                  </li>
                  <li>
                    Not attempt to bypass role-based permissions, territory filters, security rules, or API rate limits.
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 5 */}
              <section id="electronic-signatures" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <FileSignature className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">5. Electronic Signatures &amp; Public Forms</h2>
                </div>
                <p>
                  ProspectPlus provides digital workflows for executing commercial and operational documents, including
                  Service Offer Forms (SOF), Service Change Forms (SCF), Customer Requests, Expressions of Interest
                  (EOI), Confidentiality Deeds, and Deeds of Variation.
                </p>
                <p>
                  By typing your name, drawing a digital signature, or clicking &ldquo;Submit&rdquo; / &ldquo;Sign&rdquo;
                  on any ProspectPlus form, you acknowledge and agree that your electronic submission constitutes a
                  valid and binding electronic signature under the <em>Electronic Transactions Act 1999 (Cth)</em> and
                  applicable State and Territory legislation, and that you have full authority to bind the business or
                  entity named in the form.
                </p>
              </section>

              <hr className="border-slate-100" />

              {/* Section 6 */}
              <section id="ai-integrations" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    6. AI Features &amp; Third-Party Integrations
                  </h2>
                </div>
                <p>
                  ProspectPlus integrates with third-party platforms (including NetSuite, Telcode, Dialpad, Google Maps, and
                  Google Gemini / Genkit AI) to provide lead scoring, call transcript summaries, suggested talking
                  points, route planning, and data insights.
                </p>
                <p>
                  AI-generated summaries, scores, and recommendations are provided strictly as operational decision
                  support. Users remain responsible for verifying customer details, pricing, service terms, and account
                  records before finalising commercial commitments.
                </p>
              </section>

              <hr className="border-slate-100" />

              {/* Section 7 */}
              <section id="liability" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Scale className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    7. Platform Availability, Liability &amp; Suspension
                  </h2>
                </div>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    <strong>Account Suspension or Revocation:</strong> MailPlus reserves the right to suspend, restrict,
                    or revoke any user&apos;s access to ProspectPlus at any time without notice if a security breach is
                    suspected, if these Terms are violated, or when a user&apos;s role or franchise relationship ends.
                  </li>
                  <li>
                    <strong>Service Availability:</strong> While MailPlus endeavours to maintain continuous platform
                    availability and real-time NetSuite synchronisation, ProspectPlus is provided on an &ldquo;as
                    is&rdquo; and &ldquo;as available&rdquo; basis. To the maximum extent permitted by Australian law,
                    MailPlus is not liable for temporary outages, third-party API delays, or indirect loss arising from
                    platform use.
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 8 */}
              <section id="governing-law" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Mail className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">8. Governing Law &amp; Contact Us</h2>
                </div>
                <p>
                  These Terms are governed by the laws of New South Wales and the Commonwealth of Australia. Any
                  questions regarding platform access, acceptable use, or these Terms should be directed to:
                </p>
                <div className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 text-xs sm:text-sm">
                    <div className="font-bold text-slate-900">MailPlus Pty. Ltd. — Operations Team</div>
                    <div className="text-slate-600">
                      Email:{' '}
                      <a
                        href="mailto:operations@mailplus.com.au"
                        className="text-[#095c7b] font-semibold underline hover:text-[#07465e]"
                      >
                        operations@mailplus.com.au
                      </a>
                    </div>
                    <div className="text-slate-500 text-xs">
                      Website:{' '}
                      <a
                        href="https://www.mailplus.com.au"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#095c7b] underline"
                      >
                        www.mailplus.com.au
                      </a>
                    </div>
                  </div>
                  <Button
                    asChild
                    className="bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold rounded-xl shrink-0"
                  >
                    <a href="mailto:operations@mailplus.com.au?subject=ProspectPlus%20Terms%20Enquiry">
                      <Mail className="h-4 w-4 mr-2" />
                      Contact Operations
                    </a>
                  </Button>
                </div>
              </section>
            </CardContent>
          </Card>
        </div>

        {/* Bottom Footer */}
        <div className="text-center text-xs text-slate-600 py-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>&copy; {new Date().getFullYear()} MailPlus Pty. Ltd. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy-policy" className="font-semibold text-[#095c7b] hover:underline">
              Privacy Policy
            </Link>
            <span>&middot;</span>
            <Link href="/terms" className="font-semibold text-[#095c7b] underline">
              Terms &amp; Conditions
            </Link>
            <span>&middot;</span>
            <Link href={user ? '/' : '/signin'} className="font-semibold text-[#095c7b] hover:underline">
              {user ? 'Dashboard' : 'Sign In'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

