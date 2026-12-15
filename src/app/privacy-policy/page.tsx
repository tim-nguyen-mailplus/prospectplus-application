'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  ShieldCheck,
  Lock,
  Database,
  Users,
  PhoneCall,
  MapPin,
  Sparkles,
  FileText,
  Mail,
  ArrowLeft,
  Printer,
  Scale,
  CheckCircle2,
  Building2,
} from 'lucide-react';

const SECTIONS = [
  { id: 'overview', label: '1. Overview & Scope' },
  { id: 'collection', label: '2. Information We Collect' },
  { id: 'methods', label: '3. How Information is Collected' },
  { id: 'purpose', label: '4. Purpose of Collection & Use' },
  { id: 'ai-telephony', label: '5. Call Recording & AI Processing' },
  { id: 'sharing', label: '6. Sharing: Head Office, Franchisees & Providers' },
  { id: 'security', label: '7. Data Security, Storage & Retention' },
  { id: 'rights', label: '8. Access, Correction & Complaints (APPs)' },
  { id: 'contact', label: '9. Contact Us' },
];

export default function PrivacyPolicyPage() {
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
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#095c7b] text-white shadow-2xs transition-colors"
              >
                Privacy Policy
              </Link>
              <Link
                href="/terms"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-[#095c7b] transition-colors"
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
                    Privacy Act 1988 (Cth) &amp; APPs
                  </Badge>
                </div>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-white">
                  Privacy Policy &amp; Collection Notice
                </h1>
                <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
                  How MailPlus Pty. Ltd. collects, uses, secures, and discloses personal information across the
                  ProspectPlus CRM platform, Franchisee Portal, Field Sales tools, and external customer forms.
                </p>
              </div>

              <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-xl p-4 text-xs space-y-2 shrink-0">
                <div className="flex items-center gap-2 text-[#eaf143] font-bold uppercase tracking-wider text-[10px]">
                  <ShieldCheck className="h-4 w-4" />
                  Document Metadata
                </div>
                <div className="text-white/90">
                  <span className="text-white/60 block text-[11px]">Entity:</span>
                  <strong>MailPlus Pty. Ltd.</strong>
                </div>
                <div className="text-white/90">
                  <span className="text-white/60 block text-[11px]">Privacy Enquiries:</span>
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
              <nav aria-label="Privacy Policy Sections" className="space-y-1">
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
                  Looking for platform usage rules, confidentiality obligations, and acceptable use terms?
                </p>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="w-full justify-start text-xs font-semibold text-[#095c7b] border-[#095c7b]/25 hover:bg-[#095c7b]/5 rounded-xl"
                >
                  <Link href="/terms">
                    <Scale className="h-3.5 w-3.5 mr-2" />
                    View Terms &amp; Conditions
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Policy Document Body */}
          <Card className="lg:col-span-8 bg-white border-slate-200/80 rounded-2xl shadow-xs">
            <CardContent className="p-6 sm:p-8 lg:p-10 space-y-8 text-slate-700 text-sm leading-relaxed">
              {/* Section 1 */}
              <section id="overview" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">1. Overview &amp; Scope</h2>
                </div>
                <p>
                  <strong>MailPlus Pty. Ltd.</strong> (&ldquo;MailPlus&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or
                  &ldquo;our&rdquo;) is committed to protecting the privacy of personal information in accordance with
                  the <em>Privacy Act 1988 (Cth)</em> and the <strong>Australian Privacy Principles (APPs)</strong>.
                </p>
                <p>
                  This Privacy Policy applies to the <strong>ProspectPlus</strong> application and all associated
                  portals, mobile field tools, and digital forms operated by MailPlus. Because ProspectPlus connects
                  internal operations, independent franchise territories, and customer workflows, this policy covers:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                    <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Franchisees &amp; Territory Operators
                    </div>
                    <p className="text-xs text-slate-600">
                      Current and prospective MailPlus franchisees, drivers, and territory representatives accessing the
                      Franchisee Portal or submitting onboarding/variation documentation.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                    <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5" /> Head Office Staff &amp; Contractors
                    </div>
                    <p className="text-xs text-slate-600">
                      Authorised MailPlus sales, customer success, operations, marketing, and administrative personnel
                      using ProspectPlus for work duties.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                    <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5" /> Customers &amp; Business Prospects
                    </div>
                    <p className="text-xs text-slate-600">
                      Businesses, sole traders, and contact persons whose enquiries, service requests, bookings, or
                      account details are managed in ProspectPlus.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                    <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" /> LPO &amp; Commercial Partners
                    </div>
                    <p className="text-xs text-slate-600">
                      Licensed Post Office (LPO) licensees, hotel partners, and LocalMile participants interacting with
                      MailPlus partner programs.
                    </p>
                  </div>
                </div>
              </section>

              <hr className="border-slate-100" />

              {/* Section 2 */}
              <section id="collection" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Database className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">2. Information We Collect</h2>
                </div>
                <p>
                  Depending on your relationship with MailPlus and how you interact with ProspectPlus, we collect and
                  process the following categories of personal and business information:
                </p>
                <ul className="space-y-2.5 text-xs sm:text-sm">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Platform User &amp; Franchisee Account Data:</strong> Full name, work/franchise email
                      address, assigned role(s), linked franchisee territory, and mobile phone number (used for
                      mandatory SMS Two-Factor Authentication or TOTP authenticator setup).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Security &amp; Session Audit Logs:</strong> Login timestamps, active session identifiers,
                      2FA verification timestamps, client timezone, and browser/device user-agent strings logged to
                      protect account integrity and monitor platform usage.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Field Sales &amp; Geolocation Data:</strong> GPS coordinates, suburb/area deployment logs,
                      route plans, and timestamped location check-ins when field representatives or franchisees log
                      in-person customer visits or capture field activity.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Franchisee Onboarding &amp; Legal Documentation:</strong> Information submitted through
                      Expressions of Interest (EOI), Confidentiality Deeds, Deeds of Variation, Fact Sheets, and
                      franchisee contact/banking detail updates (including ABN/ACN, entity details, residential/business
                      addresses, and electronic signatures).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#095c7b] shrink-0 mt-1" />
                    <span>
                      <strong>Customer, Lead &amp; Partner Records:</strong> Contact names, job titles, business names,
                      ABNs, physical and billing addresses, phone numbers, email addresses, parcel/mail volume
                      estimates, scan events, invoicing records, and service selections submitted via Service Offer
                      Forms (SOF), Service Change Forms (SCF), Customer Request forms, or appointment bookings.
                    </span>
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 3 */}
              <section id="methods" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <FileText className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">3. How Information is Collected</h2>
                </div>
                <p>We collect personal information through the following channels:</p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    <strong>Direct Submissions in ProspectPlus:</strong> When you sign in, verify your identity via 2FA,
                    update your franchisee profile, log field visits, or complete public forms (such as appointment
                    bookings, SCF/SOF agreements, customer service requests, or franchisee deeds).
                  </li>
                  <li>
                    <strong>ERP &amp; CRM Synchronisation (NetSuite):</strong> Two-way synchronisation of customer,
                    lead, franchisee, and billing records with MailPlus&apos;s NetSuite environment.
                  </li>
                  <li>
                    <strong>Inbound &amp; Field Lead Channels:</strong> Website enquiries, marketing campaigns, Post
                    Office (LPO) referrals, and door-to-door field prospecting conducted by authorised MailPlus
                    representatives and franchisees.
                  </li>
                  <li>
                    <strong>Telephony &amp; Email Integrations:</strong> Calls placed or received via Telcode or Dialpad and
                    business emails synchronised via Google Workspace or Microsoft 365 integrations.
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 4 */}
              <section id="purpose" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">4. Purpose of Collection &amp; Use</h2>
                </div>
                <p>MailPlus collects, holds, and uses personal information in ProspectPlus to:</p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    Authenticate platform users, enforce role-based access controls, and verify identity via SMS or
                    authenticator Two-Factor Authentication (2FA).
                  </li>
                  <li>
                    Allocate leads, service requests, and customer accounts to the appropriate MailPlus Franchisee
                    territory and Account Manager.
                  </li>
                  <li>
                    Process customer onboarding, Service Offer Forms (SOF), Service Change Forms (SCF), digital
                    signatures, and customer invoicing workflows.
                  </li>
                  <li>
                    Manage franchisee expressions of interest, deeds, territory performance reporting, and operational
                    communications.
                  </li>
                  <li>
                    Plan field sales routes, verify territory check-ins, and coordinate pickups, scans, and service
                    delivery.
                  </li>
                  <li>
                    Monitor platform security, audit system access, train staff, and improve service quality.
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 5 */}
              <section id="ai-telephony" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">5. Call Recording &amp; AI Processing</h2>
                </div>
                <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/60 space-y-2 text-xs sm:text-sm">
                  <div className="font-bold text-[#095c7b] flex items-center gap-1.5">
                    <PhoneCall className="h-4 w-4" /> Telephony &amp; Call Transcripts (Telcode / Dialpad)
                  </div>
                  <p className="text-slate-700">
                    Outbound and inbound calls conducted through MailPlus&apos;s integrated telephony system may
                    be recorded and transcribed for quality assurance, coaching, dispute resolution, and accurate CRM
                    record-keeping in compliance with applicable Australian telecommunications and state listening
                    devices legislation.
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 text-xs sm:text-sm">
                  <div className="font-bold text-[#095c7b] flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4" /> AI-Assisted CRM Features (Google Gemini / Genkit)
                  </div>
                  <p className="text-slate-700">
                    ProspectPlus uses enterprise AI services (powered by Google Cloud / Gemini via Genkit) to assist
                    authorised staff and franchisees with lead scoring, call transcript summarisation, suggested talking
                    points, and internal data queries. Data processed by these tools is restricted to MailPlus&apos;s
                    cloud environment and is not used to train public third-party AI models.
                  </p>
                </div>
              </section>

              <hr className="border-slate-100" />

              {/* Section 6 */}
              <section id="sharing" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Users className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    6. Sharing Between Head Office, Franchisees &amp; Service Providers
                  </h2>
                </div>
                <p>
                  To operate a national franchise logistics network, MailPlus shares relevant information across the
                  following authorised parties:
                </p>
                <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm">
                  <li>
                    <strong>Between MailPlus Head Office &amp; Franchisees:</strong> Lead profiles, customer service
                    requests, scan events, and territory activity are shared between MailPlus Head Office teams and the
                    designated Territory Franchisee responsible for servicing that customer or postcode area.
                  </li>
                  <li>
                    <strong>Technology &amp; Cloud Sub-processors:</strong> We utilise trusted enterprise infrastructure
                    providers to host and operate ProspectPlus, including:
                    <ul className="list-circle pl-5 mt-1 space-y-1 text-xs text-slate-600">
                      <li>
                        <strong>Google Cloud Platform &amp; Firebase:</strong> Application hosting, authentication,
                        Firestore database storage, Google Maps APIs, and Gemini AI services.
                      </li>
                      <li>
                        <strong>Oracle NetSuite:</strong> Core ERP, billing, and customer account synchronisation.
                      </li>
                      <li>
                        <strong>Telcode &amp; Dialpad:</strong> Business telephony, call logging, and call recording/transcription.
                      </li>
                      <li>
                        <strong>Microsoft Azure / Graph &amp; SMS Gateways:</strong> Transactional email dispatch,
                        calendar integration, and SMS Two-Factor Authentication delivery.
                      </li>
                    </ul>
                  </li>
                  <li>
                    <strong>Legal &amp; Regulatory Authorities:</strong> Where required or authorised by Australian law,
                    court order, or regulatory investigation.
                  </li>
                </ul>
                <p className="text-xs text-slate-500">
                  MailPlus does not sell personal information or customer lead lists to third parties. Where cloud
                  infrastructure providers process data across Australian and international regions (such as Google
                  Cloud or our telephony providers), we ensure appropriate contractual and security safeguards are maintained in
                  accordance with APP 8.
                </p>
              </section>

              <hr className="border-slate-100" />

              {/* Section 7 */}
              <section id="security" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Lock className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">7. Data Security, Storage &amp; Retention</h2>
                </div>
                <p>
                  We take reasonable technical and organisational measures under <strong>APP 11</strong> to protect
                  personal information from misuse, interference, loss, and unauthorised access, modification, or
                  disclosure:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    <strong>Encryption:</strong> All data transmitted between your browser/device and ProspectPlus is
                    encrypted via TLS/HTTPS, and data at rest is encrypted within Google Cloud / Firestore and NetSuite.
                  </li>
                  <li>
                    <strong>Mandatory Multi-Factor Authentication (2FA):</strong> Franchisee and staff accounts are
                    protected by SMS OTP or TOTP Authenticator verification, automatic inactivity session timeouts, and
                    email verification.
                  </li>
                  <li>
                    <strong>Role-Based &amp; Territory Access Controls:</strong> Franchisees are restricted to viewing
                    records associated with their linked franchise territory, while administrative functions are
                    restricted to authorised Head Office roles.
                  </li>
                  <li>
                    <strong>Retention:</strong> We retain CRM, financial, and franchisee legal records for as long as
                    necessary to fulfil operational services and comply with Australian taxation, corporate, and
                    franchising record-keeping laws (generally 7 years for commercial and financial deeds/records).
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 8 */}
              <section id="rights" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Scale className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    8. Access, Correction &amp; Privacy Complaints (APPs 12 &amp; 13)
                  </h2>
                </div>
                <p>
                  Under the Australian Privacy Principles, you have the right to request access to the personal
                  information we hold about you and to request its correction if it is inaccurate, out of date, or
                  incomplete:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>
                    <strong>Franchisees &amp; Platform Users:</strong> You can view and update your contact details and
                    2FA mobile number directly within the <em>My Franchise</em> / <em>Update Details</em> section of
                    ProspectPlus, or by contacting MailPlus Operations.
                  </li>
                  <li>
                    <strong>Customers &amp; External Enquirers:</strong> You may request access to or correction of your
                    contact details, or opt out of marketing communications at any time, using the unsubscribe link in
                    our emails or by contacting us below.
                  </li>
                  <li>
                    <strong>Privacy Complaints:</strong> If you believe MailPlus has breached the Australian Privacy
                    Principles, please submit a written complaint to{' '}
                    <a
                      href="mailto:operations@mailplus.com.au"
                      className="text-[#095c7b] font-semibold underline hover:text-[#07465e]"
                    >
                      operations@mailplus.com.au
                    </a>
                    . We will acknowledge your complaint promptly and aim to resolve it within 30 days. If you are
                    dissatisfied with our response, you may contact the{' '}
                    <strong>Office of the Australian Information Commissioner (OAIC)</strong> at{' '}
                    <a
                      href="https://www.oaic.gov.au"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#095c7b] underline"
                    >
                      www.oaic.gov.au
                    </a>
                    .
                  </li>
                </ul>
              </section>

              <hr className="border-slate-100" />

              {/* Section 9 */}
              <section id="contact" className="scroll-mt-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                    <Mail className="h-4 w-4" />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">9. Contact Us</h2>
                </div>
                <p>
                  For any questions regarding this Privacy Policy, your personal information in ProspectPlus, or data
                  access and correction requests, please contact:
                </p>
                <div className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 text-xs sm:text-sm">
                    <div className="font-bold text-slate-900">MailPlus Pty. Ltd. — Operations &amp; Privacy Team</div>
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
                    <a href="mailto:operations@mailplus.com.au?subject=ProspectPlus%20Privacy%20Enquiry">
                      <Mail className="h-4 w-4 mr-2" />
                      Email Operations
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
            <Link href="/privacy-policy" className="font-semibold text-[#095c7b] underline">
              Privacy Policy
            </Link>
            <span>&middot;</span>
            <Link href="/terms" className="font-semibold text-[#095c7b] hover:underline">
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

