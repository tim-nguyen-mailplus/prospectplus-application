'use client';

import { useState, useEffect } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { TemplateBuilder } from '@/components/marketing/template-builder';
import { OutlookSettings } from '@/components/marketing/outlook-settings';
import { SnippetBuilder } from '@/components/marketing/snippet-builder';
import { AssetLibrary } from '@/components/marketing/asset-library';
import { SmsTemplateBuilder } from '@/components/marketing/sms-template-builder';
import { FileText, Settings, AlignLeft, Image as ImageIcon, MessageSquare, Sparkles, Layers } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';

export default function MarketingCampaignsPage() {
  const [activeTab, setActiveTab] = useState('templates');
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isSettingsAllowed = user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isFullMarketingAdmin = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const isAmOrSalesManager = (userProfile?.activeRole && ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'].includes(userProfile.activeRole));
  const isCsOrSuccess = activeRoleNorm === 'customer service' || activeRoleNorm === 'customer success';
  const isAllowed = isFullMarketingAdmin || isAmOrSalesManager || isCsOrSuccess;

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  // Handle redirect if legacy query params are passed
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      if (tab === 'analytics') {
        router.replace('/admin/marketing/analytics');
      } else if (tab === 'suppressions') {
        router.replace('/admin/marketing/suppressions');
      }
    }
  }, [router]);

  if (loading || !isAllowed) {
    return <FullScreenLoader />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <div className="flex flex-col gap-5 p-4 sm:p-6 max-w-7xl mx-auto">
        {/* Header Card */}
        <div className="bg-white rounded-xl border border-slate-200/80 px-6 py-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
                <Layers className="h-3 w-3" aria-hidden="true" />
                Outbound Marketing Studio
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                <Sparkles className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                Brand Bot Ready
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 mt-1.5">
              Templates &amp; Library Manager
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Design, preview, and manage HTML email templates, SMS copy, reusable banners &amp; footers, and Microsoft Outlook brand settings.
            </p>
          </div>
        </div>

        {/* Tabs Layout */}
        <Tabs value={activeTab} onValueChange={setActiveTab} defaultValue="templates" className="flex-1 flex flex-col gap-5">
          <div className="bg-white rounded-xl border border-slate-200/80 p-1.5 shadow-sm w-full md:w-auto self-start shrink-0">
            <TabsList className="bg-slate-100/80 p-1 rounded-lg w-full md:w-auto flex flex-wrap gap-1 h-auto">
              <TabsTrigger
                value="templates"
                className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-md cursor-pointer transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Email Templates
              </TabsTrigger>
              <TabsTrigger
                value="sms-templates"
                className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-md cursor-pointer transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> SMS Templates
              </TabsTrigger>
              {isFullMarketingAdmin && (
                <>
                  <TabsTrigger
                    value="snippets"
                    className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-md cursor-pointer transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900"
                  >
                    <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" /> Banners &amp; Footers
                  </TabsTrigger>
                  <TabsTrigger
                    value="assets"
                    className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-md cursor-pointer transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900"
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" /> Asset Library
                  </TabsTrigger>
                </>
              )}
              {isSettingsAllowed && (
                <TabsTrigger
                  value="settings"
                  className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-md cursor-pointer transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" /> Settings &amp; Branding
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <div className="flex-1 min-h-0">
            <TabsContent value="templates" className="m-0 focus-visible:ring-0 focus-visible:outline-none">
              <TemplateBuilder />
            </TabsContent>

            <TabsContent value="sms-templates" className="m-0 focus-visible:ring-0 focus-visible:outline-none">
              <SmsTemplateBuilder />
            </TabsContent>

            {isFullMarketingAdmin && (
              <>
                <TabsContent value="snippets" className="m-0 focus-visible:ring-0 focus-visible:outline-none">
                  <SnippetBuilder />
                </TabsContent>

                <TabsContent value="assets" className="m-0 focus-visible:ring-0 focus-visible:outline-none">
                  <AssetLibrary />
                </TabsContent>
              </>
            )}

            {isSettingsAllowed && (
              <TabsContent value="settings" className="m-0 focus-visible:ring-0 focus-visible:outline-none">
                <OutlookSettings />
              </TabsContent>
            )}
          </div>
        </Tabs>
      </div>
    </div>
  );
}
