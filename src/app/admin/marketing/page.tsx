'use client';

import { useState, useEffect } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { TemplateBuilder } from '@/components/marketing/template-builder';
import { OutlookSettings } from '@/components/marketing/outlook-settings';
import { SnippetBuilder } from '@/components/marketing/snippet-builder';
import { AssetLibrary } from '@/components/marketing/asset-library';
import { SmsTemplateBuilder } from '@/components/marketing/sms-template-builder';
import { FileText, Settings, AlignLeft, Image as ImageIcon, MessageSquare } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Loader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';

export default function MarketingCampaignsPage() {
  const [activeTab, setActiveTab] = useState('templates');
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isSettingsAllowed = user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const isFullMarketingAdmin = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const isAmOrSalesManager = (userProfile?.activeRole && ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'].includes(userProfile.activeRole));
  const isCustomerService = userProfile?.activeRole === 'Customer Service';
  const isAllowed = isFullMarketingAdmin || isAmOrSalesManager || isCustomerService;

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
    return (
      <div className="flex h-[60vh] w-full items-center justify-center">
        <Loader />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto min-h-screen">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 shrink-0">
        <div>
          <h1 className="text-3xl font-normal tracking-tight text-slate-800 flex items-center gap-2">
            Templates & Library Manager
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Design, schedule, and manage native templates, snippets, and brand settings for MailPlus
          </p>
        </div>
      </div>

      {/* Tabs Layout */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col gap-6">
        <TabsList className="bg-slate-100 p-1 border rounded-lg w-full md:w-auto self-start shrink-0 flex flex-wrap gap-1">
          <TabsTrigger value="templates" className="flex items-center gap-2 text-xs font-semibold data-[state=active]:bg-white">
            <FileText className="h-4 w-4" /> Email Templates
          </TabsTrigger>
          <TabsTrigger value="sms-templates" className="flex items-center gap-2 text-xs font-semibold data-[state=active]:bg-white">
            <MessageSquare className="h-4 w-4" /> SMS Templates
          </TabsTrigger>
          {isFullMarketingAdmin && (
            <>
              <TabsTrigger value="snippets" className="flex items-center gap-2 text-xs font-semibold data-[state=active]:bg-white">
                <AlignLeft className="h-4 w-4" /> Banners & Footers
              </TabsTrigger>
              <TabsTrigger value="assets" className="flex items-center gap-2 text-xs font-semibold data-[state=active]:bg-white">
                <ImageIcon className="h-4 w-4" /> Asset Library
              </TabsTrigger>
            </>
          )}
          {isSettingsAllowed && (
            <TabsTrigger value="settings" className="flex items-center gap-2 text-xs font-semibold data-[state=active]:bg-white animate-in fade-in zoom-in-95">
              <Settings className="h-4 w-4" /> Settings & Branding
            </TabsTrigger>
          )}
        </TabsList>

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
  );
}
