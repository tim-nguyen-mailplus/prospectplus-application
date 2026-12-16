'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  Phone,
  PhoneCall,
  CheckCircle2,
  AlertCircle,
  Copy,
  ChevronLeft,
  RefreshCw,
  Zap,
  Globe,
  Radio,
  Users,
  ExternalLink
} from 'lucide-react';
import type { TelephonyProviderType, TelephonySettings, UserProfile } from '@/lib/types';
import { getAllUsers } from '@/services/firebase';

export default function TelephonySettingsPage() {
  const { userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const router = useRouter();

  const [settings, setSettings] = useState<TelephonySettings | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [switchingProvider, setSwitchingProvider] = useState(false);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);

  // Testing states
  // const [testingAirCall, setTestingAirCall] = useState(false); // AirCall suspended
  const [testingDialpad, setTestingDialpad] = useState(false);
  const [testingTelcode, setTestingTelcode] = useState(false);
  const [testingEightByEight, setTestingEightByEight] = useState(false);
  const [provisioningWebhook, setProvisioningWebhook] = useState(false);

  const fetchSettings = async () => {
    try {
      setLoadingSettings(true);
      const res = await authFetch('/api/admin/telephony/settings');
      const data = await res.json();
      if (data.success) {
        setSettings(data.settings);
      } else {
        toast.error('Failed to load telephony settings');
      }
    } catch (err: any) {
      toast.error('Network error loading telephony settings');
    } finally {
      setLoadingSettings(false);
    }
  };

  const fetchUsers = async () => {
    try {
      setLoadingUsers(true);
      const userList = await getAllUsers();
      setUsers(userList || []);
    } catch (err: any) {
      console.error('Failed to load users for telephony summary:', err);
    } finally {
      setLoadingUsers(false);
    }
  };

  const refreshAll = () => {
    fetchSettings();
    fetchUsers();
  };

  useEffect(() => {
    if (!authLoading && !isSuperAdmin) {
      router.replace('/leads');
      return;
    }
    if (isSuperAdmin) {
      fetchSettings();
      fetchUsers();
    }
  }, [authLoading, isSuperAdmin, router]);

  const handleSwitchProvider = async (newProvider: TelephonyProviderType) => {
    if (!settings || settings.activeProvider === newProvider) return;
    try {
      setSwitchingProvider(true);
      const res = await authFetch('/api/admin/telephony/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeProvider: newProvider,
          updatedBy: userProfile?.displayName || userProfile?.email || 'superadmin',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSettings(data.settings);
        const label =
          newProvider === '8x8' ? '8x8 Work' : newProvider === 'telcode' ? 'Telcode' : 'Dialpad';
        toast.success(`Active telephony provider switched to ${label}`);
      } else {
        toast.error(data.error || 'Failed to switch provider');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error updating settings');
    } finally {
      setSwitchingProvider(false);
    }
  };

  const handleTestConnection = async (provider: TelephonyProviderType) => {
    if (provider === 'telcode') setTestingTelcode(true);
    else if (provider === 'dialpad') setTestingDialpad(true);
    else if (provider === '8x8') setTestingEightByEight(true);
    // else setTestingAirCall(true);

    try {
      const res = await authFetch('/api/admin/telephony/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
      } else {
        toast.error(data.message || 'Connection test failed');
      }
    } catch (err: any) {
      toast.error('Connection test failed due to network error');
    } finally {
      if (provider === 'telcode') setTestingTelcode(false);
      else if (provider === 'dialpad') setTestingDialpad(false);
      else if (provider === '8x8') setTestingEightByEight(false);
      // else setTestingAirCall(false);
    }
  };

  const handleProvisionDialpadWebhook = async () => {
    try {
      setProvisioningWebhook(true);
      const res = await authFetch('/api/admin/telephony/provision-dialpad-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updatedBy: userProfile?.displayName || userProfile?.email,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        fetchSettings();
      } else {
        toast.error(data.message || 'Failed to provision webhook on Dialpad');
      }
    } catch (err: any) {
      toast.error('Network error during webhook provisioning');
    } finally {
      setProvisioningWebhook(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard!`);
  };

  if (authLoading || !isSuperAdmin) {
    return <FullScreenLoader />;
  }

  const activeProvider = settings?.activeProvider && settings.activeProvider !== 'aircall' ? settings.activeProvider : 'telcode';
  const telcodeWebhookUrl = `https://prospectplus.com.au/api/telcode/webhook?token=${process.env.NEXT_PUBLIC_WEBHOOK_SECRET || 'a5882b1fcfcd41a085b624fae1cd2948'}`;
  const dialpadWebhookUrl = `https://prospectplus.com.au/api/dialpad/webhook/${process.env.NEXT_PUBLIC_WEBHOOK_SECRET || 'a5882b1fcfcd41a085b624fae1cd2948'}`;
  const eightByEightCallerLookupUrl = `https://prospectplus.com.au/api/eight-by-eight/caller-lookup?phone=%%CallerNumber%%&token=<EIGHT_BY_EIGHT_WEBHOOK_SECRET>&redirect=1`;
  const eightByEightCronUrl = `https://prospectplus.com.au/api/cron/poll-8x8-cdrs`;

  const telcodeUsers = users.filter(u => u.preferredTelephonyProvider === 'telcode');
  const dialpadUsers = users.filter(u => u.preferredTelephonyProvider === 'dialpad');
  const eightByEightUsers = users.filter(u => u.preferredTelephonyProvider === '8x8');
  // const aircallUsers = users.filter(u => u.preferredTelephonyProvider === 'aircall');
  const defaultUsers = users.filter(u => !u.preferredTelephonyProvider || u.preferredTelephonyProvider === 'default' || u.preferredTelephonyProvider === 'aircall');

  return (
    <div className="flex flex-col gap-6 max-w-6xl mx-auto py-4 px-2">
      {/* Header */}
      <PageHeader
        eyebrow={
          <Button variant="ghost" size="sm" onClick={() => router.push('/admin/settings')} className="gap-1 pl-1 h-7 text-[#095c7b]">
            <ChevronLeft className="h-4 w-4" /> Admin Settings
          </Button>
        }
        title="Telephony & Phone System Switch"
        description="Control which telephony provider is active throughout ProspectPlus (Dialer, Webhooks, Reports & Transcripts)."
        actions={
          <Button variant="outline" size="sm" onClick={refreshAll} disabled={loadingSettings || loadingUsers} className="gap-2 bg-white">
            <RefreshCw className={`h-4 w-4 ${loadingSettings || loadingUsers ? 'animate-spin' : ''}`} /> Refresh Status
          </Button>
        }
      />

      {/* Per-User Routing Status Banner / Card */}
      <Card className="border border-purple-200 dark:border-purple-900/50 bg-gradient-to-r from-purple-50/50 via-background to-teal-50/30 dark:from-purple-950/20 dark:via-background dark:to-teal-950/20 shadow-sm">
        <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-sm sm:text-base text-foreground">
              <Users className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              <span>User Telephony Routing & Pilot Groups</span>
              <Badge variant="outline" className="text-xs font-normal border-purple-300 dark:border-purple-800">
                {users.length} Total Users
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
              You can pilot Dialpad with specific team members while keeping the rest of the company on Telcode. Individual user overrides take precedence over the global switch.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse"></span>
                <strong>{telcodeUsers.length}</strong> {telcodeUsers.length === 1 ? 'user' : 'users'} routed to Telcode
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-900">
                <span className="w-1.5 h-1.5 rounded-full bg-purple-600"></span>
                <strong>{dialpadUsers.length}</strong> {dialpadUsers.length === 1 ? 'user' : 'users'} routed to Dialpad
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                <strong>{eightByEightUsers.length}</strong> {eightByEightUsers.length === 1 ? 'user' : 'users'} routed to 8x8 Work
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-muted text-muted-foreground border">
                <strong>{defaultUsers.length}</strong> {defaultUsers.length === 1 ? 'user' : 'users'} on Global Default ({activeProvider === '8x8' ? '8x8 Work' : activeProvider === 'telcode' ? 'Telcode' : 'Dialpad'})
              </span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push('/admin/settings')}
            className="shrink-0 gap-1.5 border-purple-300 dark:border-purple-800 hover:bg-purple-50 dark:hover:bg-purple-950/40"
          >
            Configure Users <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        </CardContent>
      </Card>

      {/* Active System Switch Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Telcode Card */}
        <Card className={`relative transition-all duration-200 border-2 ${activeProvider === 'telcode' ? 'border-[#095c7b] dark:border-[#38bdf8] bg-blue-50/20 dark:bg-blue-950/10 shadow-md' : 'border-border/60 hover:border-border'}`}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center font-bold text-blue-700 dark:text-blue-300">
                  TC
                </div>
                <div>
                  <CardTitle className="text-xl">Telcode</CardTitle>
                  <CardDescription>Target Cloud Telephony</CardDescription>
                </div>
              </div>
              {activeProvider === 'telcode' ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white px-3 py-1 text-xs gap-1 shadow-sm">
                  <CheckCircle2 className="h-3.5 w-3.5" /> ACTIVE SYSTEM
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-xs">
                  Ready to Pilot
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div className="p-3 bg-muted/40 rounded-lg space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">API Credentials:</span>
                <span className="font-mono">{settings?.telcode?.apiKey ? 'Configured' : 'Awaiting Env Vars'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Outbound Mode:</span>
                <span className="font-mono">{settings?.telcode?.outboundMode === 'api' ? 'REST API' : 'URI Scheme'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Dialer URI:</span>
                <span className="font-mono text-[11px] bg-background px-2 py-0.5 rounded">{settings?.telcode?.dialerScheme || 'telcode'}:&#123;phone&#125;</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleTestConnection('telcode')}
                disabled={testingTelcode}
                className="gap-1.5"
              >
                {testingTelcode ? <Loader /> : <Zap className="h-3.5 w-3.5 text-amber-500" />}
                Test Connection
              </Button>
            </div>
          </CardContent>

          <CardFooter className="border-t pt-4 bg-muted/10 flex justify-between">
            {activeProvider === 'telcode' ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 animate-pulse" /> Routing all calls &amp; reports via Telcode
              </p>
            ) : (
              <Button
                size="sm"
                onClick={() => handleSwitchProvider('telcode')}
                disabled={switchingProvider}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                {switchingProvider ? <Loader /> : 'Switch to Telcode'}
              </Button>
            )}
          </CardFooter>
        </Card>

        {/* AirCall Card hidden — licenses suspended */}

        {/* Dialpad Card */}
        <Card className={`relative transition-all duration-200 border-2 ${activeProvider === 'dialpad' ? 'border-[#095c7b] dark:border-[#38bdf8] bg-blue-50/20 dark:bg-blue-950/10 shadow-md' : 'border-border/60 hover:border-border'}`}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-900/40 flex items-center justify-center font-bold text-purple-700 dark:text-purple-300">
                  DP
                </div>
                <div>
                  <CardTitle className="text-xl">Dialpad</CardTitle>
                  <CardDescription>Backup Cloud Telephony & Ai</CardDescription>
                </div>
              </div>
              {activeProvider === 'dialpad' ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white px-3 py-1 text-xs gap-1 shadow-sm">
                  <CheckCircle2 className="h-3.5 w-3.5" /> ACTIVE SYSTEM
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-xs">
                  Standby
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div className="p-3 bg-muted/40 rounded-lg space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">API Status:</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-medium">Ready (API v2)</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Webhook Subscription:</span>
                <span className="font-mono">
                  {settings?.dialpad?.webhookId ? `ID: ${settings.dialpad.webhookId}` : 'Not auto-provisioned yet'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Dialer URI:</span>
                <span className="font-mono text-[11px] bg-background px-2 py-0.5 rounded">dialpad:&#123;phone&#125;</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleTestConnection('dialpad')}
                disabled={testingDialpad}
                className="gap-1.5"
              >
                {testingDialpad ? <Loader /> : <Zap className="h-3.5 w-3.5 text-amber-500" />}
                Test Connection
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleProvisionDialpadWebhook}
                disabled={provisioningWebhook}
                className="gap-1.5"
              >
                {provisioningWebhook ? <Loader /> : <Globe className="h-3.5 w-3.5" />}
                Auto-Register Webhooks
              </Button>
            </div>
          </CardContent>

          <CardFooter className="border-t pt-4 bg-muted/10 flex justify-between">
            {activeProvider === 'dialpad' ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 animate-pulse" /> Routing all calls & reports via Dialpad
              </p>
            ) : (
              <Button
                size="sm"
                onClick={() => handleSwitchProvider('dialpad')}
                disabled={switchingProvider}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                {switchingProvider ? <Loader /> : 'Switch to Dialpad'}
              </Button>
            )}
          </CardFooter>
        </Card>

        {/* 8x8 Work Card */}
        <Card className={`relative transition-all duration-200 border-2 ${activeProvider === '8x8' ? 'border-[#095c7b] dark:border-[#38bdf8] bg-emerald-50/20 dark:bg-emerald-950/10 shadow-md' : 'border-border/60 hover:border-border'}`}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center font-bold text-emerald-700 dark:text-emerald-300">
                  8x8
                </div>
                <div>
                  <CardTitle className="text-xl">8x8 Work</CardTitle>
                  <CardDescription>Desktop App &amp; Analytics v2</CardDescription>
                </div>
              </div>
              {activeProvider === '8x8' ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white px-3 py-1 text-xs gap-1 shadow-sm">
                  <CheckCircle2 className="h-3.5 w-3.5" /> ACTIVE SYSTEM
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-xs">
                  Ready to Pilot
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div className="p-3 bg-muted/40 rounded-lg space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">API Credentials:</span>
                <span className="font-mono">{settings?.eightByEight?.apiKey ? 'Secret Manager' : 'Awaiting Secrets'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">PBX ID:</span>
                <span className="font-mono">{settings?.eightByEight?.pbxId || 'arrowvoiceanddata791'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Dialer URI:</span>
                <span className="font-mono text-[11px] bg-background px-2 py-0.5 rounded">callto://&#123;e164&#125;</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleTestConnection('8x8')}
                disabled={testingEightByEight}
                className="gap-1.5"
              >
                {testingEightByEight ? <Loader /> : <Zap className="h-3.5 w-3.5 text-amber-500" />}
                Test Connection
              </Button>
            </div>
          </CardContent>

          <CardFooter className="border-t pt-4 bg-muted/10 flex justify-between">
            {activeProvider === '8x8' ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 animate-pulse" /> Routing all calls &amp; CDR sync via 8x8 Work
              </p>
            ) : (
              <Button
                size="sm"
                onClick={() => handleSwitchProvider('8x8')}
                disabled={switchingProvider}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                {switchingProvider ? <Loader /> : 'Switch to 8x8 Work'}
              </Button>
            )}
          </CardFooter>
        </Card>
      </div>

      {/* Webhook Configuration Reference Card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Globe className="h-5 w-5 text-primary" /> Webhook Endpoints & Setup Information
          </CardTitle>
          <CardDescription>
            These endpoints ingest call hangup, missed call alerts, audio recordings, and voice transcripts into ProspectPlus.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Telcode Webhook Row */}
          <div className="p-4 rounded-xl border bg-card space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <span className="w-2 h-2 rounded-full bg-blue-600"></span> Telcode Webhook Endpoint (Inbound &amp; Outbound)
              </div>
              <Badge variant="outline" className="text-xs font-mono">POST</Badge>
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={telcodeWebhookUrl}
                className="flex-1 text-xs font-mono bg-muted px-3 py-2 rounded-md border text-muted-foreground select-all"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => copyToClipboard(telcodeWebhookUrl, 'Telcode Webhook URL')}
                className="gap-1.5 shrink-0"
              >
                <Copy className="h-3.5 w-3.5" /> Copy URL
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Configure this URL in Telcode Connector Studio to push inbound/outbound call events, recordings, and transcripts into ProspectPlus.
            </p>
          </div>

          {/* 8x8 Caller Lookup Webhook Row */}
          <div className="p-4 rounded-xl border bg-card space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-600"></span> 8x8 Work Desktop App Caller-Lookup Webhook
              </div>
              <Badge variant="outline" className="text-xs font-mono">GET / POST</Badge>
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={eightByEightCallerLookupUrl}
                className="flex-1 text-xs font-mono bg-muted px-3 py-2 rounded-md border text-muted-foreground select-all"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => copyToClipboard(eightByEightCallerLookupUrl, '8x8 Caller-Lookup Webhook URL')}
                className="gap-1.5 shrink-0"
              >
                <Copy className="h-3.5 w-3.5" /> Copy URL
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Configure in 8x8 Work Desktop App Screen-Pop / CRM integration with <code className="bg-muted px-1 rounded">x-webhook-token</code> or <code className="bg-muted px-1 rounded">Authorization: Bearer &lt;EIGHT_BY_EIGHT_WEBHOOK_SECRET&gt;</code>. CDR Polling Cron: <code className="bg-muted px-1 rounded">{eightByEightCronUrl}</code>.
            </p>
          </div>

          {/* Dialpad Webhook Row */}
          <div className="p-4 rounded-xl border bg-card space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <span className="w-2 h-2 rounded-full bg-purple-600"></span> Dialpad Webhook Endpoint
              </div>
              <Badge variant="outline" className="text-xs font-mono">POST</Badge>
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={dialpadWebhookUrl}
                className="flex-1 text-xs font-mono bg-muted px-3 py-2 rounded-md border text-muted-foreground select-all"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => copyToClipboard(dialpadWebhookUrl, 'Dialpad Webhook URL')}
                className="gap-1.5 shrink-0"
              >
                <Copy className="h-3.5 w-3.5" /> Copy URL
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Tip: Clicking <strong>&quot;Auto-Register Webhooks&quot;</strong> above automatically creates this webhook and subscribes to call outcomes on Dialpad via API.
            </p>
          </div>

          {/* AirCall Webhook Row hidden — licenses suspended */}
        </CardContent>
      </Card>
    </div>
  );
}
