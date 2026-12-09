'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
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
  Smartphone, 
  AlertTriangle,
  Mail,
  ChevronRight,
  Users,
  Calendar,
  CalendarOff,
  ListTree,
  Clock,
  Settings,
  CheckCircle2,
  RotateCcw,
  ArrowUpRight
} from 'lucide-react';
import { UserManagementTable, type UserManagementQuickFilter } from '@/components/admin/user-management-table';
import { CreateUserDialog } from '@/components/admin/create-user-dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { canAccessLoginActivity } from '@/lib/constants';
import {
  canAccessMenuAndPageAccess,
  canAccessAmCalendars,
  canAccessAmLeaveSettings,
  isMarketingSpecialistRole,
} from '@/lib/lead-permissions';

export default function AdminSettingsPage() {
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [userRefreshTrigger, setUserRefreshTrigger] = useState(0);
  const [quickFilter, setQuickFilter] = useState<UserManagementQuickFilter | null>(null);
  const [activeKpiFilterKey, setActiveKpiFilterKey] = useState<string | null>(null);
  const userDirectoryRef = useRef<HTMLDivElement>(null);

  const { user, userProfile, loading: authLoading, isSuperAdmin, isRealAdmin, isImpersonating } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const canAccessAdminSettings = isSuperAdmin || isRealAdmin || isMarketingSpecialistRole(userProfile);

  // Security 2FA Settings State
  const [franchisee2FAEnabled, setFranchisee2FAEnabled] = useState(false);
  const [loading2FASettings, setLoading2FASettings] = useState(true);
  const [saving2FASettings, setSaving2FASettings] = useState(false);
  const [stats, setStats] = useState<{
    totalFranchisees: number;
    withMobile: number;
    missingMobile: number;
    confirmed?: number;
    pendingConfirmation?: number;
    missingInfo?: number;
  }>({
    totalFranchisees: 0,
    withMobile: 0,
    missingMobile: 0,
    confirmed: 0,
    pendingConfirmation: 0,
    missingInfo: 0,
  });
  const [auditInfo, setAuditInfo] = useState<{ updatedAt?: string; updatedBy?: string } | null>(null);

  useEffect(() => {
    if (!authLoading && !canAccessAdminSettings) {
      const isFran = userProfile?.activeRole?.toLowerCase() === 'franchisee';
      router.replace(isImpersonating ? (isFran ? '/franchisee-home' : '/') : '/leads');
    }
  }, [userProfile, authLoading, router, canAccessAdminSettings, isImpersonating]);

  const fetchSecuritySettings = useCallback(async () => {
    if (!user) {
      setLoading2FASettings(false);
      return;
    }
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/settings/security', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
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
  }, [user]);

  useEffect(() => {
    if (canAccessAdminSettings) {
      fetchSecuritySettings();
    }
  }, [canAccessAdminSettings, fetchSecuritySettings]);

  const handledApprovalRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const approvalRequestId = params.get('approvalRequestId');
    const approvalAction = params.get('approvalAction');
    const token = params.get('token');
    const approvalError = params.get('approvalError');

    if (approvalError) {
      toast({
        variant: 'destructive',
        title: 'Admin Approval Notice',
        description: approvalError,
      });
      router.replace('/admin/settings');
      return;
    }

    if (!approvalRequestId || !approvalAction || !token) return;
    const dedupeKey = `${approvalRequestId}:${approvalAction}:${token}`;
    if (handledApprovalRef.current === dedupeKey) return;
    handledApprovalRef.current = dedupeKey;

    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/admin/admin-approval', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            requestId: approvalRequestId,
            action: approvalAction,
            token,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to process admin approval request.');
        }
        toast({
          title: approvalAction === 'approve' ? 'Admin Access Granted' : 'Admin Request Rejected',
          description: data.message,
        });
        setUserRefreshTrigger((prev) => prev + 1);
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: 'Admin Approval Failed',
          description: err?.message || 'Could not process admin approval request.',
        });
      } finally {
        router.replace('/admin/settings');
      }
    })();
  }, [authLoading, user, toast, router]);

  const handleToggleFranchisee2FA = async (checked: boolean) => {
    if (!user) return;
    setSaving2FASettings(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/settings/security', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          franchisee2FAEnabled: checked,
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

  const handleUserCreated = useCallback(() => {
    fetchSecuritySettings();
    setUserRefreshTrigger((prev) => prev + 1);
  }, [fetchSecuritySettings]);

  const handleApplyKpiFilter = (
    key: string,
    filterPreset: Omit<UserManagementQuickFilter, 'timestamp'>
  ) => {
    if (activeKpiFilterKey === key) {
      setActiveKpiFilterKey(null);
      setQuickFilter({
        roles: [],
        franchisee2FAFilter: 'all',
        timestamp: Date.now(),
      });
      return;
    }
    setActiveKpiFilterKey(key);
    setQuickFilter({
      ...filterPreset,
      timestamp: Date.now(),
    });
    userDirectoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (authLoading || !canAccessAdminSettings) {
    return <FullScreenLoader />;
  }

  const confirmedCount = stats.confirmed || 0;
  const pendingCount = stats.pendingConfirmation || 0;
  const missingCount = stats.missingInfo || 0;
  const totalFranCount = stats.totalFranchisees || 0;
  const confirmedPct = totalFranCount > 0 ? Math.round((confirmedCount / totalFranCount) * 100) : 0;

  const canViewLoginReport = canAccessLoginActivity(userProfile?.uid || user?.uid, isSuperAdmin);
  const canViewRolePermissions = canAccessMenuAndPageAccess(userProfile, isSuperAdmin, user?.uid);
  const canViewAmCalendars = canAccessAmCalendars(userProfile, isSuperAdmin, user?.uid);
  const canViewAmLeaveSettings = canAccessAmLeaveSettings(userProfile, isSuperAdmin, user?.uid);

  const adminConfigModules = [
    ...(canViewRolePermissions ? [{
      title: 'Role Permissions',
      description: 'Configure page & feature access matrix across roles',
      href: '/admin/settings/roles',
      icon: ShieldAlert,
      accent: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300',
    }] : []),
    {
      title: 'Telephony Switch',
      description: 'Global Dialpad & AirCall routing and provider rules',
      href: '/admin/settings/telephony',
      icon: Phone,
      accent: 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 dark:bg-[#38bdf8]/15 dark:text-[#38bdf8]',
    },
    ...(canViewAmCalendars ? [{
      title: 'AM Calendars',
      description: 'Account Manager booking links & availability slots',
      href: '/admin/settings/am-calendar',
      icon: Calendar,
      accent: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300',
    }] : []),
    ...(canViewAmLeaveSettings ? [{
      title: 'AM Leave Settings',
      description: 'Manage Account Manager leave dates & routing blocks',
      href: '/admin/settings/am-leave',
      icon: CalendarOff,
      accent: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300',
    }] : []),
    {
      title: 'Cancellation Reasons',
      description: 'Maintain CS cancellation hierarchy & subcategories',
      href: '/admin/settings/cancellation-reasons',
      icon: ListTree,
      accent: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300',
    },
    ...(canViewLoginReport ? [{
      title: 'Login Activity',
      description: 'Audit platform sign-in events and active sessions',
      href: '/admin/login-report',
      icon: Clock,
      accent: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300',
    }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <CreateUserDialog
        isOpen={isCreateUserOpen}
        onOpenChange={setIsCreateUserOpen}
        onUserCreated={handleUserCreated}
      />

      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white border border-[#1A3D33]/10 text-[#095c7b]">
            <Settings className="h-3 w-3" aria-hidden="true" />
            System Administration
          </span>
        }
        title="Admin Settings & User Access"
        description="Manage platform user accounts, multi-role permissions, franchisee 2FA security enforcement, and global system configurations."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => router.push('/admin/settings/telephony')}
              className="h-10 rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[#095c7b] dark:text-[#38bdf8] font-semibold text-xs sm:text-sm shadow-2xs"
            >
              <Phone className="mr-2 h-4 w-4" aria-hidden="true" />
              Telephony Switch
            </Button>
            {canViewRolePermissions && (
              <Button
                variant="outline"
                onClick={() => router.push('/admin/settings/roles')}
                className="h-10 rounded-xl border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm shadow-2xs"
              >
                <ShieldAlert className="mr-2 h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                Role Permissions
              </Button>
            )}
            <Button
              onClick={() => setIsCreateUserOpen(true)}
              className="h-10 rounded-xl bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold text-xs sm:text-sm shadow-xs px-4"
            >
              <UserPlus className="mr-2 h-4 w-4 text-[#eaf143]" aria-hidden="true" />
              Create User
            </Button>
          </>
        }
      />

      {/* SYSTEM CONFIGURATION MODULES STRIP */}
      <div className="rounded-2xl bg-white dark:bg-slate-950 border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="bg-slate-50/60 dark:bg-slate-900/40 px-5 sm:px-6 py-4">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Platform Configuration Modules
            </span>
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              Quick navigation to specialized admin tools
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {adminConfigModules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.href}
                  type="button"
                  onClick={() => router.push(mod.href)}
                  className="group text-left p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 hover:border-[#095c7b]/40 hover:shadow-sm transition-all flex flex-col justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className={cn("h-8 w-8 rounded-lg border flex items-center justify-center shrink-0", mod.accent)}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-[#095c7b] dark:group-hover:text-[#38bdf8] transition-colors">
                      {mod.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5 leading-snug">
                      {mod.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* FRANCHISEE 2FA MASTER ENFORCEMENT CARD */}
      <Card className="bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-800 shadow-xs rounded-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-slate-50 via-white to-sky-50/40 dark:from-slate-900 dark:to-slate-800/40 p-5 sm:p-6 border-b border-slate-200/80 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className={cn(
              "p-3 rounded-xl border shrink-0 transition-colors",
              franchisee2FAEnabled
                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800"
                : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
            )}>
              {franchisee2FAEnabled ? <ShieldCheck className="h-6 w-6" aria-hidden="true" /> : <ShieldX className="h-6 w-6" aria-hidden="true" />}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base sm:text-lg font-bold text-foreground">
                  Franchisee Two-Factor Authentication (2FA)
                </h2>
                {loading2FASettings ? (
                  <Loader className="h-4 w-4" />
                ) : franchisee2FAEnabled ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-semibold text-[11px] px-2.5 py-0.5">
                    ACTIVE / ENFORCED
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800 text-[11px] font-semibold px-2.5 py-0.5">
                    INACTIVE (DIRECT LOGIN)
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
                When activated, all users with the <strong>Franchisee</strong> role are prompted to authenticate via SMS passcode or Google Authenticator upon login. Click any metric card below to filter the user directory.
              </p>
            </div>
          </div>

          {/* Master Toggle */}
          <div className="flex items-center gap-3 shrink-0 bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
            <div className="flex flex-col text-right">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {franchisee2FAEnabled ? '2FA Enforced' : '2FA Disabled'}
              </span>
              <span className="text-[10px] text-muted-foreground">
                Master Switch
              </span>
            </div>
            <Switch
              checked={franchisee2FAEnabled}
              disabled={loading2FASettings || saving2FASettings}
              onCheckedChange={handleToggleFranchisee2FA}
              className="data-[state=checked]:bg-emerald-600"
              aria-label="Toggle Franchisee 2FA enforcement"
            />
          </div>
        </div>

        <CardContent className="p-5 sm:p-6 space-y-4">
          {/* Interactive KPI Filter Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* KPI Metric 1: Total Franchisee Accounts */}
            <button
              type="button"
              onClick={() =>
                handleApplyKpiFilter('all-franchisees', {
                  roles: ['Franchisee'],
                  franchisee2FAFilter: 'all',
                })
              }
              className={cn(
                "text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 dark:bg-slate-900 border transition-all cursor-pointer",
                activeKpiFilterKey === 'all-franchisees'
                  ? "border-[#095c7b] ring-2 ring-[#095c7b]/20 bg-[#095c7b]/5"
                  : "border-slate-200/80 dark:border-slate-800"
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#38bdf8]/15 dark:text-[#38bdf8] flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Active Franchisees
                  </p>
                  <p className="text-xl font-bold text-foreground">
                    {totalFranCount} <span className="text-xs font-normal text-muted-foreground">users</span>
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            </button>

            {/* KPI Metric 2: 2FA Details Confirmed */}
            <button
              type="button"
              onClick={() =>
                handleApplyKpiFilter('confirmed', {
                  roles: ['Franchisee'],
                  franchisee2FAFilter: 'confirmed',
                })
              }
              className={cn(
                "text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50/60 hover:bg-emerald-50 dark:bg-emerald-950/20 border transition-all cursor-pointer",
                activeKpiFilterKey === 'confirmed'
                  ? "border-emerald-600 ring-2 ring-emerald-600/20"
                  : "border-emerald-200 dark:border-emerald-800"
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    2FA Details Confirmed
                  </p>
                  <p className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
                    {confirmedCount} <span className="text-xs font-normal opacity-80">({confirmedPct}%)</span>
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-emerald-600/60 shrink-0" aria-hidden="true" />
            </button>

            {/* KPI Metric 3: Pending Confirmation */}
            <button
              type="button"
              onClick={() =>
                handleApplyKpiFilter('pending', {
                  roles: ['Franchisee'],
                  franchisee2FAFilter: 'pending',
                })
              }
              className={cn(
                "text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50/60 hover:bg-amber-50 dark:bg-amber-950/20 border transition-all cursor-pointer",
                activeKpiFilterKey === 'pending'
                  ? "border-amber-600 ring-2 ring-amber-600/20"
                  : "border-amber-200 dark:border-amber-800"
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Pending Confirmation
                  </p>
                  <p className="text-xl font-bold text-amber-700 dark:text-amber-300">
                    {pendingCount} <span className="text-xs font-normal opacity-80">accounts</span>
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-amber-600/60 shrink-0" aria-hidden="true" />
            </button>

            {/* KPI Metric 4: Missing Mobile or Backup Email */}
            <button
              type="button"
              onClick={() =>
                handleApplyKpiFilter('missing', {
                  roles: ['Franchisee'],
                  franchisee2FAFilter: 'missing',
                })
              }
              className={cn(
                "text-left flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all cursor-pointer",
                missingCount > 0
                  ? "bg-rose-50/60 hover:bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800"
                  : "bg-slate-50/80 hover:bg-slate-100/80 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800",
                activeKpiFilterKey === 'missing' && "border-rose-600 ring-2 ring-rose-600/20"
              )}
            >
              <div className="flex items-center gap-3">
                <div className={cn(
                  "h-10 w-10 rounded-lg flex items-center justify-center shrink-0",
                  missingCount > 0 ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400" : "bg-slate-200/70 text-slate-500"
                )}>
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Missing Mobile/Email
                  </p>
                  <p className={cn(
                    "text-xl font-bold",
                    missingCount > 0 ? "text-rose-700 dark:text-rose-400" : "text-foreground"
                  )}>
                    {missingCount} <span className="text-xs font-normal opacity-80">accounts</span>
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* 2FA Readiness Progress Bar */}
          {totalFranCount > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Franchisee 2FA Readiness
                </span>
                <span className="font-semibold text-foreground">
                  {confirmedCount} of {totalFranCount} confirmed ({confirmedPct}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, (confirmedCount / totalFranCount) * 100)}%` }}
                  title={`Confirmed: ${confirmedCount}`}
                />
                <div
                  className="bg-amber-400 transition-all duration-300"
                  style={{ width: `${Math.min(100, (pendingCount / totalFranCount) * 100)}%` }}
                  title={`Pending Confirmation: ${pendingCount}`}
                />
                <div
                  className="bg-rose-400 transition-all duration-300"
                  style={{ width: `${Math.min(100, (missingCount / totalFranCount) * 100)}%` }}
                  title={`Missing Info: ${missingCount}`}
                />
              </div>
            </div>
          )}

          {/* Action Row */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-muted-foreground flex items-center gap-2">
              {auditInfo?.updatedAt ? (
                <span>
                  Last updated {new Date(auditInfo.updatedAt).toLocaleString('en-AU')} by{' '}
                  <strong className="text-foreground">{auditInfo.updatedBy}</strong>
                </span>
              ) : (
                <span>Status reflects live platform security configuration.</span>
              )}
              {activeKpiFilterKey && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveKpiFilterKey(null);
                    setQuickFilter({ roles: [], franchisee2FAFilter: 'all', timestamp: Date.now() });
                  }}
                  className="inline-flex items-center gap-1 text-[#095c7b] dark:text-[#38bdf8] font-semibold hover:underline ml-2 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Clear KPI filter
                </button>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => router.push('/admin/marketing')}
              className="bg-white dark:bg-slate-950 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10 font-semibold flex items-center gap-1.5 shadow-2xs rounded-xl"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Franchisee Email Templates &amp; Broadcasts
              <ChevronRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* USER MANAGEMENT DIRECTORY CARD */}
      <div ref={userDirectoryRef} className="scroll-mt-20">
        <Card className="bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-800 shadow-xs rounded-2xl overflow-hidden">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 pb-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#38bdf8]/15 dark:text-[#38bdf8] flex items-center justify-center shrink-0 mt-0.5">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="text-lg sm:text-xl font-bold tracking-tight">
                  User Directory &amp; Role Management
                </CardTitle>
                <CardDescription className="text-xs sm:text-sm mt-0.5">
                  Create, edit, verify, impersonate, and manage access for all internal staff and franchisee accounts.
                </CardDescription>
              </div>
            </div>
            <Button
              onClick={() => setIsCreateUserOpen(true)}
              className="bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold rounded-xl shadow-xs shrink-0"
            >
              <UserPlus className="mr-2 h-4 w-4 text-[#eaf143]" aria-hidden="true" />
              Create User
            </Button>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            <UserManagementTable
              refreshTrigger={userRefreshTrigger}
              quickFilter={quickFilter}
              franchisee2FAEnabled={franchisee2FAEnabled}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
