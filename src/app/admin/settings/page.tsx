'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Loader } from '@/components/ui/loader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { 
  UserPlus, 
  ShieldAlert, 
  Phone, 
  ShieldCheck, 
  ShieldX, 
  Send, 
  Smartphone, 
  AlertTriangle,
  RefreshCw,
  Users
} from 'lucide-react';
import { UserManagementTable } from '@/components/admin/user-management-table';
import { CreateUserDialog } from '@/components/admin/create-user-dialog';
import { useToast } from '@/hooks/use-toast';

export default function AdminSettingsPage() {
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const { user, userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  // Security 2FA Settings State
  const [franchisee2FAEnabled, setFranchisee2FAEnabled] = useState(false);
  const [loading2FASettings, setLoading2FASettings] = useState(true);
  const [saving2FASettings, setSaving2FASettings] = useState(false);
  const [sendingBroadcastEmail, setSendingBroadcastEmail] = useState(false);
  const [stats, setStats] = useState<{ totalFranchisees: number; withMobile: number; missingMobile: number }>({
    totalFranchisees: 0,
    withMobile: 0,
    missingMobile: 0,
  });
  const [auditInfo, setAuditInfo] = useState<{ updatedAt?: string; updatedBy?: string } | null>(null);

  useEffect(() => {
    if (!authLoading && !isSuperAdmin) {
      router.replace('/leads');
    }
  }, [userProfile, authLoading, router, isSuperAdmin]);

  const fetchSecuritySettings = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/settings/security');
      const data = await res.json();
      if (data.success) {
        setFranchisee2FAEnabled(Boolean(data.franchisee2FAEnabled));
        if (data.stats) setStats(data.stats);
        setAuditInfo({ updatedAt: data.updatedAt, updatedBy: data.updatedBy });
      }
    } catch (err) {
      console.error('Failed to fetch security settings:', err);
    } finally {
      setLoading2FASettings(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin) {
      fetchSecuritySettings();
    }
  }, [isSuperAdmin, fetchSecuritySettings]);

  const handleToggleFranchisee2FA = async (checked: boolean) => {
    setSaving2FASettings(true);
    try {
      const res = await fetch('/api/admin/settings/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          franchisee2FAEnabled: checked,
          updatedBy: userProfile?.displayName || user?.displayName || 'Super Admin',
          updatedByEmail: user?.email || 'admin@mailplus.com.au',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setFranchisee2FAEnabled(checked);
        setAuditInfo({
          updatedAt: new Date().toISOString(),
          updatedBy: userProfile?.displayName || user?.displayName || 'Super Admin',
        });
        toast({
          title: checked ? 'Franchisee 2FA Activated' : 'Franchisee 2FA Deactivated',
          description: checked
            ? 'All franchisee users must now complete 2FA (SMS or Google Authenticator) on login.'
            : 'Franchisee users will now bypass 2FA and sign in directly.',
        });
      } else {
        throw new Error(data.message || 'Failed to update 2FA setting.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err.message || 'Could not update Franchisee 2FA enforcement.',
      });
    } finally {
      setSaving2FASettings(false);
    }
  };

  const handleSendBroadcastUpdateEmails = async () => {
    const confirmed = window.confirm(
      `Send contact & 2FA review email links to all ${stats.totalFranchisees} active franchisee users?\n\nEach franchisee will receive a personalized, secure link with their details prefilled.`
    );
    if (!confirmed) return;

    setSendingBroadcastEmail(true);
    try {
      const res = await fetch('/api/admin/franchisees/send-contact-update-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      const data = await res.json();
      if (data.success) {
        toast({
          title: 'Update Emails Dispatched',
          description: data.message,
        });
      } else {
        throw new Error(data.message || 'Failed to send update links.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Dispatch Failed',
        description: err.message || 'Could not send contact update emails.',
      });
    } finally {
      setSendingBroadcastEmail(false);
    }
  };

  const handleUserCreated = useCallback(() => {
    fetchSecuritySettings();
  }, [fetchSecuritySettings]);

  if (authLoading || !isSuperAdmin) {
    return <div className="flex h-full items-center justify-center"><Loader /></div>;
  }

  return (
    <div className="flex flex-col gap-6">
      <CreateUserDialog isOpen={isCreateUserOpen} onOpenChange={setIsCreateUserOpen} onUserCreated={handleUserCreated} />
      
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Admin Settings</h1>
          <p className="text-muted-foreground">Manage users, security enforcement, and system configurations.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={() => router.push('/admin/settings/telephony')} className="border-blue-300 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20 text-[#095c7b] dark:text-[#38bdf8] font-medium">
            <Phone className="mr-2 h-4 w-4" />
            Telephony Switch
          </Button>
          <Button variant="outline" onClick={() => router.push('/admin/settings/roles')}>
            <ShieldAlert className="mr-2 h-4 w-4" />
            Role Permissions
          </Button>
        </div>
      </header>

      {/* FRANCHISEE 2FA MASTER ENFORCEMENT CARD */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-slate-50 to-blue-50/30 dark:from-slate-900 dark:to-slate-800/40 p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className={`p-2.5 rounded-xl ${franchisee2FAEnabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
              {franchisee2FAEnabled ? <ShieldCheck className="h-6 w-6" /> : <ShieldX className="h-6 w-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-bold text-foreground">Franchisee Two-Factor Authentication (2FA)</h2>
                {loading2FASettings ? (
                  <Loader className="h-4 w-4" />
                ) : franchisee2FAEnabled ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-semibold text-xs">
                    ACTIVE / ENFORCED
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800 text-xs font-semibold">
                    INACTIVE (DIRECT LOGIN)
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl leading-relaxed">
                When activated, all users with the <strong>Franchisee</strong> role will be prompted to select their 2FA method (SMS with mobile confirmation or Google Authenticator) upon login. When deactivated, franchisees log in directly with their email & password.
              </p>
            </div>
          </div>

          {/* Master Toggle */}
          <div className="flex items-center gap-3 shrink-0 bg-white dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-sm">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {franchisee2FAEnabled ? 'Enforce 2FA' : '2FA Disabled'}
            </span>
            <Switch
              checked={franchisee2FAEnabled}
              disabled={loading2FASettings || saving2FASettings}
              onCheckedChange={handleToggleFranchisee2FA}
              className="data-[state=checked]:bg-emerald-600"
            />
          </div>
        </div>

        <CardContent className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* KPI Metric 1: Total Franchisee Accounts */}
            <div className="flex items-center gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <Users className="h-5 w-5 text-[#095c7b] shrink-0" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Active Franchisees</p>
                <p className="text-lg font-bold text-foreground">{stats.totalFranchisees} users</p>
              </div>
            </div>

            {/* KPI Metric 2: Ready for SMS 2FA */}
            <div className="flex items-center gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <Smartphone className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Mobile Registered</p>
                <p className="text-lg font-bold text-emerald-600">{stats.withMobile} accounts</p>
              </div>
            </div>

            {/* KPI Metric 3: Missing Mobile */}
            <div className={`flex items-center gap-3 p-3.5 rounded-lg border ${stats.missingMobile > 0 ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800' : 'bg-slate-50 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'}`}>
              <AlertTriangle className={`h-5 w-5 shrink-0 ${stats.missingMobile > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Missing Mobile Number</p>
                <p className={`text-lg font-bold ${stats.missingMobile > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>
                  {stats.missingMobile} accounts
                </p>
              </div>
            </div>
          </div>

          {/* Action Row */}
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-muted-foreground">
              {auditInfo?.updatedAt ? (
                <span>Last updated {new Date(auditInfo.updatedAt).toLocaleString('en-AU')} by <strong>{auditInfo.updatedBy}</strong></span>
              ) : (
                <span>Status reflects live platform configuration.</span>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sendingBroadcastEmail || stats.totalFranchisees === 0}
              onClick={handleSendBroadcastUpdateEmails}
              className="bg-white dark:bg-slate-950 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10 font-semibold flex items-center gap-1.5 shadow-sm"
            >
              {sendingBroadcastEmail ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Dispatching Emails...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send Contact & 2FA Update Links via Email
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* USER MANAGEMENT TABLE */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>User Management</CardTitle>
            <CardDescription>Create, deactivate, and manage system users.</CardDescription>
          </div>
          <Button onClick={() => setIsCreateUserOpen(true)}>
            <UserPlus className="mr-2 h-4 w-4" />
            Create User
          </Button>
        </CardHeader>
        <CardContent>
          <UserManagementTable />
        </CardContent>
      </Card>
    </div>
  );
}
