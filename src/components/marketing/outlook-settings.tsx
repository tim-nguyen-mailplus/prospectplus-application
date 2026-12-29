'use client';
import { authFetch } from '@/lib/auth-fetch';

import { useState, useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { cn } from '@/lib/utils';
import { FullScreenLoader } from '@/components/ui/loader';
import {
  Loader2,
  ShieldCheck,
  Mail,
  ShieldAlert,
  Key,
  Globe,
  HelpCircle,
  HardDrive,
  Image as ImageIcon,
  Inbox,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Clock,
  Sparkles,
  ExternalLink,
} from 'lucide-react';

interface IntegrationConfig {
  type: 'graph' | 'smtp';
  senderEmail: string;
  // Graph settings
  clientId?: string;
  tenantId?: string;
  clientSecret?: string;
  // SMTP settings
  host?: string;
  port?: string;
  secure?: 'ssl' | 'tls' | 'none';
  username?: string;
  password?: string;
}

export function OutlookSettings() {
  const [type, setType] = useState<'graph' | 'smtp'>('graph');
  const [senderEmail, setSenderEmail] = useState('campaigns@mailplus.com.au');
  
  // Graph States
  const [clientId, setClientId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  // SMTP States
  const [host, setHost] = useState('smtp.office365.com');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState<'ssl' | 'tls' | 'none'>('tls');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Brand Settings
  const [logoUrl, setLogoUrl] = useState('');

  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Inbound Subscription Diagnostics
  const [subDiag, setSubDiag] = useState<any>(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subActionLoading, setSubActionLoading] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const { toast } = useToast();

  useEffect(() => {
    fetchActiveConfig();
    fetchSubscriptionDiagnostics();
  }, []);

  const fetchSubscriptionDiagnostics = async () => {
    setLoadingSub(true);
    try {
      const res = await fetch('/api/integrations/microsoft/subscriptions');
      const data = await res.json();
      if (data.success) {
        setSubDiag(data.diagnostics);
      }
    } catch (err) {
      console.error('Error fetching subscription diagnostics:', err);
    } finally {
      setLoadingSub(false);
    }
  };

  const handleCreateOrRenewSubscription = async (action: 'create' | 'renew') => {
    setSubActionLoading(true);
    try {
      const res = await fetch('/api/integrations/microsoft/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (data.success) {
        toast({
          title: action === 'create' ? 'Inbound Sync Enabled' : 'Subscription Renewed',
          description: data.message,
        });
        await fetchSubscriptionDiagnostics();
      } else {
        toast({
          variant: 'destructive',
          title: 'Action Failed',
          description: data.error || 'Failed to update subscription.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err.message || 'Network error updating subscription.',
      });
    } finally {
      setSubActionLoading(false);
    }
  };

  const fetchActiveConfig = async () => {
    setLoading(true);
    try {
      const docSnap = await getDoc(doc(firestore, 'outlook_integrations', 'active_config'));
      if (docSnap.exists()) {
        const data = docSnap.data() as IntegrationConfig;
        setType(data.type);
        setSenderEmail(data.senderEmail || '');
        if (data.type === 'graph') {
          setClientId(data.clientId || '');
          setTenantId(data.tenantId || '');
          setClientSecret(data.clientSecret || '');
        } else {
          setHost(data.host || '');
          setPort(data.port || '');
          setSecure(data.secure || 'tls');
          setUsername(data.username || '');
          setPassword(data.password || '');
        }
      }

      const brandSnap = await getDoc(doc(firestore, 'brandProfiles', 'default_company'));
      if (brandSnap.exists()) {
        const brandData = brandSnap.data();
        setLogoUrl(brandData?.designTokens?.logoUrl || '');
      }
    } catch (error) {
      console.error('Error fetching Outlook config:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const payload: any = { type, senderEmail };
      if (type === 'graph') {
        payload.clientId = clientId;
        payload.tenantId = tenantId;
        payload.clientSecret = clientSecret;
      } else {
        payload.host = host;
        payload.port = port;
        payload.secure = secure;
        payload.username = username;
        payload.password = password;
      }

      const res = await authFetch('/api/campaigns/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      setTestResult({
        success: data.success,
        message: data.message
      });

      if (data.success) {
        toast({
          title: 'Connection Successful',
          description: data.message
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Connection Failure',
          description: 'Security or authentication block encountered.'
        });
      }

    } catch (error: any) {
      setTestResult({
        success: false,
        message: error.message || 'System was unable to establish connection with routing server.'
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const data: IntegrationConfig = {
        type,
        senderEmail
      };

      if (type === 'graph') {
        data.clientId = clientId;
        data.tenantId = tenantId;
        data.clientSecret = clientSecret;
      } else {
        data.host = host;
        data.port = port;
        data.secure = secure;
        data.username = username;
        data.password = password;
      }

      await setDoc(doc(firestore, 'outlook_integrations', 'active_config'), data);
      
      // Save Brand Settings
      await setDoc(doc(firestore, 'brandProfiles', 'default_company'), {
        designTokens: { logoUrl }
      }, { merge: true });

      toast({
        title: 'Configuration Saved',
        description: 'Outlook transmission settings updated successfully.'
      });
      await fetchSubscriptionDiagnostics();
    } catch (error) {
      console.error('Save settings failed:', error);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Failed to write config settings to Firestore.'
      });
    } finally {
      setSaving(false);
    }
  };

  const webhookUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://prospectplus.com.au'}/api/integrations/microsoft/webhook`;

  const copyWebhookUrl = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
    toast({ title: 'Copied', description: 'Webhook URL copied to clipboard.' });
  };

  if (loading) {
    return <FullScreenLoader mode="fullscreen" message="Loading integration & brand settings..." />;
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Settings Form Left */}
      <Card className="lg:col-span-2 bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-6 py-4 bg-white">
          <CardTitle className="text-base font-semibold text-slate-900">Integration &amp; Brand Settings</CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Authenticate the MailPlus domain and manage global brand assets used in emails.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 space-y-6">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div id="step-domain-integration" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Sender Domain Address</label>
                  <Input
                    placeholder="e.g. campaigns@mailplus.com.au"
                    value={senderEmail}
                    onChange={(e) => setSenderEmail(e.target.value)}
                    className={!senderEmail.endsWith('@mailplus.com.au') ? 'border-destructive text-destructive' : ''}
                  />
                  {!senderEmail.endsWith('@mailplus.com.au') && (
                    <span className="text-[10px] text-destructive font-semibold">Strict Domain Check: Must end with @mailplus.com.au</span>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Authentication Protocol</label>
                  <Select value={type} onValueChange={(val: any) => setType(val)}>
                    <SelectTrigger className="bg-slate-50">
                      <SelectValue placeholder="Protocol..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="graph">Microsoft Graph API (Modern Auth / OAuth 2.0)</SelectItem>
                      <SelectItem value="smtp">Office 365 Authenticated SMTP Server</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {type === 'graph' ? (
                <div className="space-y-4 border-t pt-4 animate-in fade-in duration-200">
                  <span className="text-xs font-bold text-slate-800 uppercase block flex items-center gap-1.5">
                    <Key className="h-4 w-4 text-[#095c7b]" /> Microsoft Entra / Azure AD App Details
                  </span>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">Application (Client) ID</label>
                    <Input
                      placeholder="e.g. 00000000-0000-0000-0000-000000000000"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">Directory (Tenant) ID</label>
                    <Input
                      placeholder="e.g. 00000000-0000-0000-0000-000000000000"
                      value={tenantId}
                      onChange={(e) => setTenantId(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">Client Secret Value</label>
                    <Input
                      type="password"
                      placeholder="Input Azure client secret value..."
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4 border-t pt-4 animate-in fade-in duration-200">
                  <span className="text-xs font-bold text-slate-800 uppercase block flex items-center gap-1.5">
                    <HardDrive className="h-4 w-4 text-[#095c7b]" /> SMTP Mail Server Credentials
                  </span>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2 space-y-1">
                      <label className="text-xs font-medium text-slate-600">SMTP Host</label>
                      <Input
                        placeholder="smtp.office365.com"
                        value={host}
                        onChange={(e) => setHost(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600">SMTP Port</label>
                      <Input
                        placeholder="587"
                        value={port}
                        onChange={(e) => setPort(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2 space-y-1">
                      <label className="text-xs font-medium text-slate-600">SMTP Username</label>
                      <Input
                        placeholder="user@mailplus.com.au"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-600">Transport Security</label>
                      <Select value={secure} onValueChange={(val: any) => setSecure(val)}>
                        <SelectTrigger className="bg-white">
                          <SelectValue placeholder="Protocol..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tls">STARTTLS</SelectItem>
                          <SelectItem value="ssl">SSL / TLS</SelectItem>
                          <SelectItem value="none">None (Plaintext)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">SMTP Password</label>
                    <Input
                      type="password"
                      placeholder="Input SMTP password..."
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-4 border-t pt-4 animate-in fade-in duration-200">
                <span className="text-xs font-bold text-slate-800 uppercase block flex items-center gap-1.5">
                  <ImageIcon className="h-4 w-4 text-[#095c7b]" /> Global Brand Assets
                </span>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600">MailPlus Logo Image URL</label>
                  <Input
                    placeholder="https://example.com/logo.png"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">This logo is automatically injected into all templates and service quotes.</p>
                </div>
              </div>
            </>
          )}
        </CardContent>
        <CardFooter className="border-t border-slate-100 px-6 py-4 flex justify-between bg-slate-50/50">
          <Button
            type="button"
            variant="outline"
            onClick={handleTestConnection}
            disabled={testing || loading || !senderEmail.endsWith('@mailplus.com.au')}
            className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 h-9 text-xs font-semibold cursor-pointer"
          >
            {testing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> Testing Connection...
              </>
            ) : (
              'Test Connection'
            )}
          </Button>

          <Button
            type="button"
            onClick={handleSaveConfig}
            disabled={saving || loading || !senderEmail.endsWith('@mailplus.com.au')}
            className="bg-[#095c7b] hover:bg-[#074b64] text-white h-9 text-xs font-semibold cursor-pointer"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save Integration'}
          </Button>
        </CardFooter>
      </Card>

      {/* Diagnostics Panel Right */}
      <Card className="lg:col-span-1 bg-white rounded-xl border border-slate-200/80 shadow-sm flex flex-col justify-between overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-6 py-4 bg-white">
          <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#095c7b]" aria-hidden="true" /> Integration Diagnostics
          </CardTitle>
          <CardDescription className="text-xs text-slate-500">Connection status &amp; permission escalations</CardDescription>
        </CardHeader>
        <CardContent className="p-6 flex-1 flex flex-col justify-center items-center">
          {testResult ? (
            <div className="w-full text-center space-y-4 animate-in zoom-in-95 duration-200">
              {testResult.success ? (
                <>
                  <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
                    <ShieldCheck className="h-6 w-6 text-emerald-600" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-emerald-800">Connection Verified</h4>
                    <p className="text-xs text-emerald-700 leading-normal mt-1">{testResult.message}</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-full bg-destructive/10 border border-destructive/20 flex items-center justify-center mx-auto">
                    <ShieldAlert className="h-6 w-6 text-destructive" />
                  </div>
                  <div className="space-y-3">
                    <h4 className="text-sm font-bold text-destructive">Integration Rejected / Blocked</h4>
                    
                    <div className="bg-slate-50 border rounded-lg p-3 text-left">
                      <p className="text-[11px] text-slate-700 leading-relaxed">{testResult.message}</p>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-left mt-2">
                      <span className="text-[10px] font-bold uppercase text-amber-700 block mb-1">Administrative Support:</span>
                      <p className="text-[10px] text-amber-800 leading-relaxed font-medium">
                        If you encounter permission issues or require Azure credentials, please contact **Ankith Ravindran** for administrative support, system access, and tenant-wide application approval.
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="text-center text-muted-foreground p-4 max-w-[240px]">
              <Mail className="h-10 w-10 opacity-30 mx-auto mb-3 text-slate-400" />
              <p className="text-xs">No active connection tests run. Click 'Test Connection' to verify Outlook credential mapping.</p>
            </div>
          )}
        </CardContent>
        <CardFooter className="border-t px-6 py-4 bg-slate-50 text-[10px] text-muted-foreground justify-center">
          MailPlus Domain Authority System &copy; 2026
        </CardFooter>
      </Card>
    </div>

    {/* Inbound Email Sync & Subscriptions Card */}
    <Card className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
      <CardHeader className="border-b border-slate-100 px-6 py-4 flex flex-row items-center justify-between bg-white">
        <div>
          <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Inbox className="h-4 w-4 text-[#095c7b]" aria-hidden="true" /> Inbound Email Sync &amp; Webhook Subscriptions (Microsoft Graph)
          </CardTitle>
          <CardDescription className="text-xs text-slate-500 mt-1">
            Automatically captures customer replies to your outbound emails or quotes, attaches them to the Lead record under the Emails tab, and triggers AI intent analysis.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchSubscriptionDiagnostics}
          disabled={loadingSub}
          className="h-8 px-3 text-xs text-slate-700 gap-1.5 cursor-pointer"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loadingSub && 'animate-spin')} aria-hidden="true" />
          Refresh Status
        </Button>
      </CardHeader>
      <CardContent className="p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left: Entra ID Permissions Check */}
          <div className="space-y-4 border rounded-lg p-4 bg-slate-50/50">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Key className="h-3.5 w-3.5 text-blue-600" /> Azure Entra ID Application Permissions
            </h4>
            <p className="text-xs text-muted-foreground">
              Inbound sync requires Application permissions in Microsoft Entra ID with tenant admin consent.
            </p>

            <div className="space-y-2.5">
              {/* Mail.Send Check */}
              <div className="flex items-center justify-between p-2.5 bg-white border rounded-md">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-slate-800 block">Mail.Send</span>
                  <span className="text-[11px] text-muted-foreground block">Outbound Quotes & Campaigns Dispatch</span>
                </div>
                {subDiag?.hasMailSend ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-xs font-semibold gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Granted
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 text-xs font-semibold gap-1">
                    <AlertTriangle className="h-3 w-3" /> Missing
                  </Badge>
                )}
              </div>

              {/* Mail.Read Check */}
              <div className="flex items-center justify-between p-2.5 bg-white border rounded-md">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-slate-800 block">Mail.Read</span>
                  <span className="text-[11px] text-muted-foreground block">Inbound Lead Reply Processing & Webhooks</span>
                </div>
                {subDiag?.hasMailRead ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-xs font-semibold gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Granted
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 text-xs font-semibold gap-1">
                    <AlertTriangle className="h-3 w-3" /> Required for Inbound
                  </Badge>
                )}
              </div>
            </div>

            {!subDiag?.hasMailRead && (
              <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-900 space-y-1.5 animate-in fade-in">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                  Action Required in Azure Portal:
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed text-amber-800">
                  <li>Go to <span className="font-mono font-medium">portal.azure.com</span> &rarr; <strong>Microsoft Entra ID</strong> &rarr; <strong>App Registrations</strong>.</li>
                  <li>Select App ID: <span className="font-mono bg-amber-100/70 px-1 py-0.5 rounded">{clientId || subDiag?.clientId || 'Configured App ID'}</span></li>
                  <li>Open <strong>API permissions</strong> &rarr; <strong>Add a permission</strong> &rarr; <strong>Microsoft Graph</strong>.</li>
                  <li>Select <strong>Application permissions</strong> &rarr; check <strong>Mail.Read</strong> &rarr; <strong>Add permissions</strong>.</li>
                  <li>Click <strong>&quot;Grant admin consent for MailPlus&quot;</strong>.</li>
                </ol>
              </div>
            )}
          </div>

          {/* Right: Webhook Subscription Status */}
          <div className="space-y-4 border rounded-lg p-4 bg-slate-50/50 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#095c7b]" /> Webhook Subscription Status
                </h4>
                {subDiag?.activeSubscription?.status === 'active' ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-xs font-semibold gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Active
                  </Badge>
                ) : subDiag?.activeSubscription?.status === 'expired' ? (
                  <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 text-xs font-semibold gap-1">
                    <AlertTriangle className="h-3 w-3" /> Expired
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 text-xs font-semibold">
                    Not Configured
                  </Badge>
                )}
              </div>

              <div className="space-y-2 text-xs bg-white border rounded-md p-3">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Monitored Mailbox:</span>
                  <span className="font-medium text-slate-800">{senderEmail || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Monitored Resource:</span>
                  <span className="font-mono text-[11px] text-slate-700">Inbox / Messages</span>
                </div>
                {subDiag?.activeSubscription?.expirationDateTime && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subscription Expires:</span>
                    <span className="font-medium text-slate-800">
                      {new Date(subDiag.activeSubscription.expirationDateTime).toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}
                      {subDiag.activeSubscription.minutesRemaining !== undefined && (
                        <span className="text-[11px] text-muted-foreground ml-1">
                          ({Math.round(subDiag.activeSubscription.minutesRemaining / 60)}h remaining)
                        </span>
                      )}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600">Inbound Webhook Endpoint</label>
                <div className="flex gap-2">
                  <Input readOnly value={webhookUrl} className="font-mono text-[11px] bg-slate-50 h-8" />
                  <Button variant="outline" size="sm" onClick={copyWebhookUrl} className="h-8 px-2.5">
                    {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex gap-3">
              {subDiag?.activeSubscription?.status === 'active' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleCreateOrRenewSubscription('renew')}
                  disabled={subActionLoading || loadingSub || !subDiag?.hasMailRead}
                  className="w-full text-xs font-semibold border-primary text-primary hover:bg-primary/5"
                >
                  {subActionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
                  Renew Webhook Subscription
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => handleCreateOrRenewSubscription('create')}
                  disabled={subActionLoading || loadingSub || !subDiag?.hasMailRead}
                  className="w-full text-xs font-semibold bg-[#095c7b] hover:bg-[#074c65] text-white"
                >
                  {subActionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Inbox className="h-3.5 w-3.5 mr-1.5" />}
                  Enable Inbound Webhook Subscription
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
);
}
