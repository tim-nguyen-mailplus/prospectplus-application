'use client';

import { authFetch } from '@/lib/auth-fetch';

import { useState, useEffect, useCallback, useMemo } from 'react';
import type { UserProfile, AdminApprovalRequest, Franchisee, UserRole } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { Badge } from '../ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Loader } from '../ui/loader';
import { getAllUsers, updateUser, getAllFranchisees, deleteUserCompletely, unlinkUserFromFranchiseeCompletely } from '@/services/firebase';
import { Lock, Mail, MailCheck, UserX, UserCheck, Edit, Search, ArrowUpDown, ArrowUp, ArrowDown, LogOut, LogIn, CheckSquare, X, BellRing, Clock, ShieldAlert, ShieldCheck, CheckCircle2, AlertTriangle, Trash2, Unlink, Key, RefreshCw, Plus, Building2, Store, Smartphone, Filter, User, RotateCcw, ChevronsUpDown, Check, Phone, Copy, ExternalLink, Send, Eye, EyeOff, Receipt, MoreHorizontal, Globe, Sparkles, Ban, ChevronLeft, ChevronRight, SlidersHorizontal, Download } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { SUPER_ADMIN_UIDS, isFranchiseeImpersonationAllowedUid } from '@/lib/constants';
import { hasFranchiseeCustomerInvoicingAccess } from '@/lib/lead-permissions';
import { CreateUserDialog } from './create-user-dialog';
import { SendNotificationDialog } from './send-notification-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '../ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../ui/select';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface LinkedFranchiseeStateItem {
  franchiseeId: string;
  franchiseeName: string;
  relationship: 'owner' | 'investor';
  isDefault?: boolean;
}

export interface UserManagementQuickFilter {
  roles?: string[];
  franchisee2FAFilter?: 'all' | 'confirmed' | 'unconfirmed' | 'pending' | 'missing';
  twoFactorFilter?: 'all' | 'enabled' | 'disabled' | 'totp' | 'sms' | 'email';
  emailVerifiedFilter?: 'all' | 'verified' | 'unverified';
  invoicingFilter?: 'all' | 'enabled' | 'disabled';
  timestamp: number;
}

interface UserManagementTableProps {
  refreshTrigger?: number;
  quickFilter?: UserManagementQuickFilter | null;
  franchisee2FAEnabled?: boolean;
}

import {
  getAllAdminApprovalRequests,
  createAdminApprovalRequest,
  approveAdminAccessRequest,
  rejectAdminAccessRequest,
  ORIGINAL_ADMIN_UID,
  SUPER_ADMIN_REQUIRING_APPROVAL_UID
} from '@/services/admin-approval';
import {
  canManageUserInSettings,
  isMarketingSpecialistRole,
  isTargetAdminOrManager,
} from '@/lib/lead-permissions';

export function UserManagementTable({
  refreshTrigger = 0,
  quickFilter = null,
  franchisee2FAEnabled: propFranchisee2FAEnabled,
}: UserManagementTableProps = {}) {
  const exportAccess = useExportAccess('admin_users_login_report', 'User Management');
  const [internalFranchisee2FAEnabled, setInternalFranchisee2FAEnabled] = useState<boolean>(false);
  const effectiveFranchisee2FAEnabled = typeof propFranchisee2FAEnabled === 'boolean'
    ? propFranchisee2FAEnabled
    : internalFranchisee2FAEnabled;

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<AdminApprovalRequest[]>([]);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [userToToggle, setUserToToggle] = useState<UserProfile | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState<string | null>(null);
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);

  // Direct Password Reset & Credentials Email State
  const [userToResetPassword, setUserToResetPassword] = useState<UserProfile | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [isDirectResetting, setIsDirectResetting] = useState(false);
  const [showPasswordText, setShowPasswordText] = useState(true);
  const [selectedEmailType, setSelectedEmailType] = useState<'welcome' | 'password_reset' | 'none'>('password_reset');

  const [userToEdit, setUserToEdit] = useState<UserProfile | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newLoginEmail, setNewLoginEmail] = useState('');
  const [newHistoricalFranchiseeIds, setNewHistoricalFranchiseeIds] = useState<string[]>([]);
  const [newLegacyFranchiseeIdInput, setNewLegacyFranchiseeIdInput] = useState('');
  const [newAssignedRoles, setNewAssignedRoles] = useState<UserRole[]>([]);
  const [newDefaultRole, setNewDefaultRole] = useState<UserRole | ''>('');
  const [newLinkedSalesRep, setNewLinkedSalesRep] = useState('');
  const [newLinkedBDR, setNewLinkedBDR] = useState('');
  const [newManagerId, setNewManagerId] = useState('');
  const [newFranchisee, setNewFranchisee] = useState('');
  const [newFranchiseeId, setNewFranchiseeId] = useState('');
  const [newFranchiseeRole, setNewFranchiseeRole] = useState<'owner' | 'investor'>('owner');
  const [newLinkedFranchisees, setNewLinkedFranchisees] = useState<LinkedFranchiseeStateItem[]>([]);
  const [newPersonalEmail, setNewPersonalEmail] = useState('');
  const [newAbn, setNewAbn] = useState('');
  const [newStreet, setNewStreet] = useState('');
  const [newSuburb, setNewSuburb] = useState('');
  const [newState, setNewState] = useState('');
  const [newPostcode, setNewPostcode] = useState('');
  const [newBsb, setNewBsb] = useState('');
  const [newAccountNumber, setNewAccountNumber] = useState('');
  const [newAccountName, setNewAccountName] = useState('');
  const [newPhoneNumber, setNewPhoneNumber] = useState('');
  const [newMobileNumber, setNewMobileNumber] = useState('');
  const [newTwoFactorOption, setNewTwoFactorOption] = useState<'disabled' | 'flexible' | 'sms' | 'totp' | 'email'>('disabled');
  const [isResetting2FA, setIsResetting2FA] = useState<string | null>(null);
  const [newAircallPhoneNumber, setNewAircallPhoneNumber] = useState('');
  const [newDialpadPhoneNumber, setNewDialpadPhoneNumber] = useState('');
  const [newDialpadUserId, setNewDialpadUserId] = useState('');
  const [newTelcodePhoneNumber, setNewTelcodePhoneNumber] = useState('');
  const [newTelcodeUserId, setNewTelcodeUserId] = useState('');
  const [newEightByEightExtension, setNewEightByEightExtension] = useState('');
  const [newEightByEightPhoneNumber, setNewEightByEightPhoneNumber] = useState('');
  const [newPreferredTelephonyProvider, setNewPreferredTelephonyProvider] = useState<'default' | 'aircall' | 'dialpad' | 'telcode' | '8x8'>('default');
  const [isBulkSettingTelephony, setIsBulkSettingTelephony] = useState(false);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);

  // Email Verification State
  const [verificationMap, setVerificationMap] = useState<Record<string, { emailVerified: boolean }>>({});
  const [isResendingVerification, setIsResendingVerification] = useState<string | null>(null);
  const [isManualVerifying, setIsManualVerifying] = useState<string | null>(null);
  const [isBulkVerifying, setIsBulkVerifying] = useState(false);
  const [isBulkResending, setIsBulkResending] = useState(false);

  // Bulk Selection State
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [isBulkLoggingOut, setIsBulkLoggingOut] = useState(false);
  const [showBulkLogoutConfirm, setShowBulkLogoutConfirm] = useState(false);

  // Notification State
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [notificationTargetUsers, setNotificationTargetUsers] = useState<{ uid: string; displayName: string }[]>([]);

  // Deletion & Unlinking State
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [showUnlinkConfirm, setShowUnlinkConfirm] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);

  // Search, Tab and Sort State
  const [activeTab, setActiveTab] = useState<'active' | 'disabled' | 'all'>('active');
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    selectedRoles: string[];
    nameFilter: string;
    emailFilter: string;
    emailVerifiedFilter: 'all' | 'verified' | 'unverified';
    twoFactorFilter: 'all' | 'enabled' | 'disabled' | 'totp' | 'sms' | 'email';
    franchisee2FAFilter: 'all' | 'confirmed' | 'unconfirmed' | 'pending' | 'missing';
    invoicingFilter: 'all' | 'enabled' | 'disabled';
    searchTerm: string;
  }>({
    selectedRoles: [],
    nameFilter: '',
    emailFilter: '',
    emailVerifiedFilter: 'all',
    twoFactorFilter: 'all',
    franchisee2FAFilter: 'all',
    invoicingFilter: 'all',
    searchTerm: '',
  });
  const [roleSearchTerm, setRoleSearchTerm] = useState('');
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);
  const [isGenerating2FALink, setIsGenerating2FALink] = useState<string | null>(null);
  const [isSending2FALink, setIsSending2FALink] = useState<string | null>(null);
  const [isBulkSending2FALinks, setIsBulkSending2FALinks] = useState(false);
  const [newContactDetailsConfirmed, setNewContactDetailsConfirmed] = useState(false);
  const [newCustomerInvoicingAccess, setNewCustomerInvoicingAccess] = useState(false);
  const [togglingInvoicingUid, setTogglingInvoicingUid] = useState<string | null>(null);
  const [impersonatingUid, setImpersonatingUid] = useState<string | null>(null);
  const [sortConfig, setSortConfig] = useState<{ key: keyof UserProfile; direction: 'ascending' | 'descending' } | null>({ key: 'displayName', direction: 'ascending' });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [showFiltersPanel, setShowFiltersPanel] = useState(true);

  const { toast } = useToast();
  const { sendPasswordReset, userProfile, isSuperAdmin, isRealAdmin, impersonateFranchisee, impersonateUser, user } = useAuth();
  const canImpersonateFranchisees = isSuperAdmin || isRealAdmin || isFranchiseeImpersonationAllowedUid(userProfile?.uid);

  useEffect(() => {
    if (typeof propFranchisee2FAEnabled !== 'boolean' && user) {
      let cancelled = false;
      user.getIdToken().then((idToken) =>
        fetch('/api/admin/settings/security', {
          headers: { Authorization: `Bearer ${idToken}` },
        })
      )
        .then(res => res.json())
        .then(data => {
          if (!cancelled && data.success && typeof data.franchisee2FAEnabled === 'boolean') {
            setInternalFranchisee2FAEnabled(data.franchisee2FAEnabled);
          }
        })
        .catch(() => { });
      return () => { cancelled = true; };
    }
  }, [propFranchisee2FAEnabled, user]);

  const getUserInitials = (name?: string | null, email?: string | null) => {
    const source = (name || email || 'U').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  };

  const getRoleBadgeClasses = (role?: string) => {
    const r = (role || 'user').toLowerCase();
    if (r === 'admin' || r === 'super user') {
      return 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 dark:bg-[#38bdf8]/15 dark:text-[#38bdf8] dark:border-[#38bdf8]/30 font-semibold';
    }
    if (r === 'franchisee') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 font-semibold';
    }
    if (r.includes('manager') || r.includes('admin')) {
      return 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 font-medium';
    }
    if (r.includes('field sales')) {
      return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 font-medium';
    }
    if (r.includes('finance') || r.includes('debt management')) {
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 font-medium';
    }
    return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 font-medium';
  };

  const handleLoginAsFranchisee = useCallback(async (targetUser: UserProfile) => {
    setImpersonatingUid(targetUser.uid);
    try {
      await impersonateFranchisee(targetUser.uid);
      toast({
        title: 'Logged in as Franchisee',
        description: `Now viewing and acting as ${targetUser.displayName || targetUser.email}${targetUser.franchisee ? ` (${targetUser.franchisee})` : ''}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Impersonation Failed',
        description: err?.message || 'Could not log in as franchisee.',
      });
    } finally {
      setImpersonatingUid(null);
    }
  }, [impersonateFranchisee, toast]);

  const handleLoginAsUser = useCallback(async (targetUser: UserProfile) => {
    setImpersonatingUid(targetUser.uid);
    try {
      await impersonateUser(targetUser.uid);
      toast({
        title: 'Logged in as User',
        description: `Now viewing as ${targetUser.displayName || targetUser.email} (${targetUser.activeRole || targetUser.role || 'User'}).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Impersonation Failed',
        description: err?.message || 'Could not log in as user.',
      });
    } finally {
      setImpersonatingUid(null);
    }
  }, [impersonateUser, toast]);

  const isOriginalAdmin = userProfile?.uid === ORIGINAL_ADMIN_UID;
  const isSuperAdminRequiringApproval = userProfile?.uid === SUPER_ADMIN_REQUIRING_APPROVAL_UID;

  const getAuthHeaders = useCallback(async () => {
    const token = user ? await user.getIdToken() : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    };
  }, [user]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const token = user ? await user.getIdToken() : null;
      const authHeader: Record<string, string> = token ? { 'Authorization': `Bearer ${token}` } : {};
      const [fetchedUsers, fetchedRequests, fetchedFranchisees, verifyRes] = await Promise.all([
        getAllUsers(),
        getAllAdminApprovalRequests(),
        getAllFranchisees(),
        fetch('/api/admin/users/email-verification', { headers: authHeader }).then(r => r.json()).catch(() => ({ success: false })),
      ]);
      setUsers(fetchedUsers);
      setApprovalRequests(fetchedRequests);
      setAllFranchisees(fetchedFranchisees);
      if (verifyRes && verifyRes.success && verifyRes.verificationMap) {
        setVerificationMap(verifyRes.verificationMap);
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch users.' });
    } finally {
      setLoading(false);
    }
  }, [toast, user]);

  useEffect(() => {
    fetchUsers();

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const approvalSuccess = urlParams.get('approvalSuccess');
      const approvalMessage = urlParams.get('approvalMessage');
      const approvalError = urlParams.get('approvalError');

      if (approvalSuccess) {
        toast({ title: 'Approval Successful', description: approvalSuccess });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (approvalMessage) {
        toast({ title: 'Request Processed', description: approvalMessage });
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (approvalError) {
        toast({ variant: 'destructive', title: 'Approval Error', description: approvalError });
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [fetchUsers, toast]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      fetchUsers();
    }
  }, [refreshTrigger, fetchUsers]);

  useEffect(() => {
    if (quickFilter) {
      setActiveTab('active');
      applyFilters({
        selectedRoles: quickFilter.roles || [],
        franchisee2FAFilter: quickFilter.franchisee2FAFilter || 'all',
        twoFactorFilter: quickFilter.twoFactorFilter || 'all',
        emailVerifiedFilter: quickFilter.emailVerifiedFilter || 'all',
        invoicingFilter: quickFilter.invoicingFilter || 'all',
        nameFilter: '',
        emailFilter: '',
        searchTerm: '',
      });
      setSelectedUserIds([]);
      setCurrentPage(1);
      setShowFiltersPanel(true);
    }
  }, [quickFilter]);

  useEffect(() => {
    if (userToEdit) {
      const rawAssigned = userToEdit.assignedRoles || (userToEdit.role ? [userToEdit.role] : []);
      const normalizeRole = (r: UserRole): UserRole =>
        (r as string) === 'Finanace Manager' ? 'Finance Manager' : r;
      const assigned = Array.from(new Set(rawAssigned.map(normalizeRole)));
      const isFranchiseeUser = assigned.includes('Franchisee') || userToEdit.role === 'Franchisee' || userToEdit.defaultRole === 'Franchisee';

      if (isFranchiseeUser) {
        setNewAssignedRoles(['Franchisee']);
        setNewDefaultRole('Franchisee');
      } else {
        setNewAssignedRoles(assigned);
        const initialDefault = normalizeRole(userToEdit.defaultRole || userToEdit.role || 'user');
        setNewDefaultRole(
          assigned.length > 0 && !assigned.includes(initialDefault)
            ? assigned[0]
            : initialDefault
        );
      }

      const linkedFran = userToEdit.linkedFranchisees?.[0];

      let initialLinkedFrans: LinkedFranchiseeStateItem[] = [];
      if (userToEdit.linkedFranchisees && userToEdit.linkedFranchisees.length > 0) {
        initialLinkedFrans = userToEdit.linkedFranchisees.map((f: any, idx: number) => ({
          franchiseeId: String(f.franchiseeId || ''),
          franchiseeName: f.franchiseeName || f.franchiseeId || '',
          relationship: f.relationship || 'owner',
          isDefault: f.isDefault !== undefined ? f.isDefault : idx === 0,
        })).filter((f: any) => f.franchiseeId);
      } else if (userToEdit.franchiseeId || userToEdit.franchiseeInternalId || userToEdit.franchisee) {
        const fId = String(userToEdit.franchiseeId || userToEdit.franchiseeInternalId || 'default');
        initialLinkedFrans = [{
          franchiseeId: fId,
          franchiseeName: userToEdit.franchisee || fId,
          relationship: userToEdit.franchiseeRole || 'owner',
          isDefault: true,
        }];
      }
      setNewLinkedFranchisees(initialLinkedFrans);

      const displayNameParts = (userToEdit.displayName || userToEdit.name || '').trim().split(' ');
      setNewFirstName(userToEdit.firstName || displayNameParts[0] || '');
      setNewLastName(userToEdit.lastName || (displayNameParts.length > 1 ? displayNameParts.slice(1).join(' ') : ''));

      setNewLinkedSalesRep(userToEdit.linkedSalesRep || '');
      setNewLinkedBDR(userToEdit.linkedBDR || '');
      setNewManagerId(isFranchiseeUser ? '' : (userToEdit.managerId || ''));
      setNewFranchisee(userToEdit.franchisee || linkedFran?.franchiseeName || '');
      setNewFranchiseeId(userToEdit.franchiseeId || userToEdit.franchiseeInternalId || linkedFran?.franchiseeId || '');
      setNewPhoneNumber(userToEdit.phoneNumber || '');
      setNewMobileNumber(userToEdit.mobileNumber || userToEdit.phoneNumber || '');
      const isTargetFranchisee = Boolean(isFranchiseeUser);
      const isTarget2FAActive = Boolean(userToEdit.requires2FA) || (isTargetFranchisee && effectiveFranchisee2FAEnabled);
      if (!isTarget2FAActive) {
        setNewTwoFactorOption('disabled');
      } else if (isTargetFranchisee) {
        if (userToEdit.twoFactorMethod === 'email') {
          setNewTwoFactorOption('email');
        } else if (userToEdit.twoFactorMethod === 'totp' && userToEdit.totpConfirmed && !userToEdit.mobileNumber) {
          setNewTwoFactorOption('totp');
        } else {
          setNewTwoFactorOption('flexible');
        }
      } else {
        setNewTwoFactorOption(userToEdit.twoFactorMethod === 'totp' ? 'totp' : 'sms');
      }
      setNewAircallPhoneNumber(userToEdit.aircallPhoneNumber || '');
      setNewDialpadPhoneNumber(userToEdit.dialpadPhoneNumber || '');
      setNewDialpadUserId(userToEdit.dialpadUserId || '');
      setNewTelcodePhoneNumber(userToEdit.telcodePhoneNumber || '');
      setNewTelcodeUserId(userToEdit.telcodeUserId || '');
      setNewEightByEightExtension(userToEdit.eightByEightExtension || '');
      setNewEightByEightPhoneNumber(userToEdit.eightByEightPhoneNumber || '');
      setNewPreferredTelephonyProvider(userToEdit.preferredTelephonyProvider || 'default');
      setNewFranchiseeRole(userToEdit.franchiseeRole || linkedFran?.relationship || 'owner');
      setNewLoginEmail(userToEdit.email || '');
      setNewHistoricalFranchiseeIds(
        Array.isArray((userToEdit as any).historicalFranchiseeIds)
          ? (userToEdit as any).historicalFranchiseeIds.map(String)
          : []
      );
      setNewLegacyFranchiseeIdInput('');
      setNewPersonalEmail(userToEdit.personalEmail || '');
      setNewAbn(userToEdit.abn || '');
      setNewStreet(userToEdit.addressDetails?.street || '');
      setNewSuburb(userToEdit.addressDetails?.suburb || '');
      setNewState(userToEdit.addressDetails?.state || '');
      setNewPostcode(userToEdit.addressDetails?.postcode || '');
      setNewBsb(userToEdit.bankDetails?.bsb || '');
      setNewAccountNumber(userToEdit.bankDetails?.accountNumber || '');
      setNewAccountName(userToEdit.bankDetails?.accountName || '');
      setNewContactDetailsConfirmed(Boolean(userToEdit.contactDetailsConfirmed || userToEdit.mobileVerified));
      setNewCustomerInvoicingAccess(hasFranchiseeCustomerInvoicingAccess(userToEdit));
    }
  }, [userToEdit, effectiveFranchisee2FAEnabled]);

  const handleReset2FA = async (targetUser: UserProfile, disable = false) => {
    if (!userProfile?.uid) return;
    setIsResetting2FA(targetUser.uid);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/users/reset-2fa', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uid: targetUser.uid,
          disable2FA: disable,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      toast({
        title: '2FA Reset Successful',
        description: data.message || `2FA state has been reset for ${targetUser.displayName || targetUser.email}.`,
      });
      setUsers(prev => prev.map(u => u.uid === targetUser.uid ? { ...u, requires2FA: disable ? false : u.requires2FA, twoFactorMethod: undefined, totpConfirmed: false, totpSecret: undefined, twoFactorVerifiedAt: null } : u));
      if (userToEdit && userToEdit.uid === targetUser.uid) {
        if (disable) setNewTwoFactorOption('disabled');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Reset Failed',
        description: err.message || 'Failed to reset 2FA state.',
      });
    } finally {
      setIsResetting2FA(null);
    }
  };

  const handleResendVerificationEmail = async (targetUser: UserProfile) => {
    if (!targetUser.email) return;
    setIsResendingVerification(targetUser.uid);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/users/email-verification', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'resend', email: targetUser.email }),
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: 'Verification Email Sent', description: `Dispatched branded verification email to ${targetUser.email}.` });
      } else {
        toast({ variant: 'destructive', title: 'Failed to Send', description: data.message || 'Could not send verification email.' });
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message || 'An error occurred.' });
    } finally {
      setIsResendingVerification(null);
    }
  };

  const handleManualVerifyUser = async (targetUser: UserProfile) => {
    setIsManualVerifying(targetUser.uid);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/users/email-verification', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'manual-verify', uid: targetUser.uid }),
      });
      const data = await res.json();
      if (data.success) {
        setVerificationMap(prev => ({ ...prev, [targetUser.uid]: { emailVerified: true } }));
        toast({ title: 'Email Verified', description: `${targetUser.displayName || targetUser.email} has been manually marked as verified.` });
      } else {
        toast({ variant: 'destructive', title: 'Failed to Verify', description: data.message || 'Could not update verification status.' });
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message || 'An error occurred.' });
    } finally {
      setIsManualVerifying(null);
    }
  };

  const handleBulkResendVerification = async () => {
    if (!selectedUserIds.length) return;
    setIsBulkResending(true);
    try {
      const targetEmails = users.filter(u => selectedUserIds.includes(u.uid) && u.email).map(u => u.email as string);
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/users/email-verification', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'bulk-resend', emails: targetEmails }),
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: 'Bulk Verification Sent', description: data.message });
      } else {
        toast({ variant: 'destructive', title: 'Failed', description: data.message });
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message });
    } finally {
      setIsBulkResending(false);
    }
  };

  const handleBulkManualVerify = async () => {
    if (!selectedUserIds.length) return;
    setIsBulkVerifying(true);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/users/email-verification', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'bulk-verify', uids: selectedUserIds }),
      });
      const data = await res.json();
      if (data.success) {
        setVerificationMap(prev => {
          const next = { ...prev };
          selectedUserIds.forEach(id => { next[id] = { emailVerified: true }; });
          return next;
        });
        toast({ title: 'Bulk Verification Complete', description: data.message });
      } else {
        toast({ variant: 'destructive', title: 'Failed', description: data.message });
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message });
    } finally {
      setIsBulkVerifying(false);
    }
  };

  const handleBulkSetTelephonyProvider = async (provider: 'default' | 'aircall' | 'dialpad' | 'telcode' | '8x8') => {
    if (!selectedUserIds.length) return;
    setIsBulkSettingTelephony(true);
    try {
      await Promise.all(
        selectedUserIds.map(uid => updateUser(uid, { preferredTelephonyProvider: provider }))
      );
      setUsers(prev => prev.map(u => selectedUserIds.includes(u.uid) ? { ...u, preferredTelephonyProvider: provider } : u));
      toast({
        title: 'Phone System Updated',
        description: `Successfully updated ${selectedUserIds.length} user(s) to ${provider === '8x8' ? '8x8 Work' : provider === 'telcode' ? 'Telcode' : provider === 'dialpad' ? 'Dialpad' : provider === 'aircall' ? 'AirCall' : 'System Default'}.`,
      });
      setSelectedUserIds([]);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Update Failed', description: err.message || 'Could not update phone system.' });
    } finally {
      setIsBulkSettingTelephony(false);
    }
  };

  const isFranchiseeUser = useCallback((u: UserProfile) => {
    const roleStr = (u.defaultRole || u.role || u.activeRole || '').toString().toLowerCase();
    const assigned = Array.isArray(u.assignedRoles)
      ? u.assignedRoles.map(r => String(r).toLowerCase())
      : [];
    return roleStr === 'franchisee' || assigned.includes('franchisee');
  }, []);

  const isUser2FAActive = useCallback((u: UserProfile | null | undefined): boolean => {
    if (!u) return false;
    if (u.requires2FA) return true;
    if (isFranchiseeUser(u) && effectiveFranchisee2FAEnabled) return true;
    return false;
  }, [effectiveFranchisee2FAEnabled, isFranchiseeUser]);

  const handleToggleCustomerInvoicingAccess = async (targetUser: UserProfile, enabled: boolean) => {
    setTogglingInvoicingUid(targetUser.uid);
    try {
      await updateUser(targetUser.uid, { customerInvoicingAccess: enabled });
      setUsers(prev =>
        prev.map(u => (u.uid === targetUser.uid ? { ...u, customerInvoicingAccess: enabled } : u))
      );
      if (userToEdit && userToEdit.uid === targetUser.uid) {
        setNewCustomerInvoicingAccess(enabled);
      }
      toast({
        title: enabled ? 'Customer Invoicing Access Granted' : 'Customer Invoicing Access Revoked',
        description: `${targetUser.displayName || targetUser.franchisee || targetUser.email} ${enabled ? 'can now access' : 'no longer has access to'
          } the Customer Invoicing and Create Invoice pages.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err.message || 'Could not update Customer Invoicing access.',
      });
    } finally {
      setTogglingInvoicingUid(null);
    }
  };

  const handleCopy2FALink = async (targetUser: UserProfile) => {
    setIsGenerating2FALink(targetUser.uid);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/franchisees/generate-link', {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid: targetUser.uid }),
      });
      const data = await res.json();
      if (data.success && data.link) {
        await navigator.clipboard.writeText(data.link);
        toast({
          title: '2FA Confirmation Link Copied',
          description: `Direct update link for ${targetUser.displayName || targetUser.email} copied to clipboard.`,
        });
      } else {
        throw new Error(data.message || 'Failed to generate link.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error Generating Link',
        description: err.message || 'Could not copy link.',
      });
    } finally {
      setIsGenerating2FALink(null);
    }
  };

  const handleSend2FALink = async (targetUser: UserProfile) => {
    setIsSending2FALink(targetUser.uid);
    try {
      const headers = await getAuthHeaders();
      const res = await authFetch('/api/admin/franchisees/send-contact-update-links', {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetUid: targetUser.uid }),
      });
      const data = await res.json();
      if (data.success) {
        toast({
          title: '2FA Update Email Sent',
          description: `Dispatched confirmation link email to ${targetUser.email}.`,
        });
      } else {
        throw new Error(data.message || 'Failed to send update link.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Send Failed',
        description: err.message || 'Could not send 2FA update link.',
      });
    } finally {
      setIsSending2FALink(null);
    }
  };

  const handleBulkSend2FALinks = async () => {
    const selectedFrans = users.filter(u => selectedUserIds.includes(u.uid) && isFranchiseeUser(u));
    if (selectedFrans.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Franchisees Selected',
        description: 'Please select at least one user with the Franchisee role.',
      });
      return;
    }
    setIsBulkSending2FALinks(true);
    try {
      const headers = await getAuthHeaders();
      let sentCount = 0;
      for (const f of selectedFrans) {
        const res = await authFetch('/api/admin/franchisees/send-contact-update-links', {
          method: 'POST',
          headers,
          body: JSON.stringify({ targetUid: f.uid }),
        });
        const data = await res.json();
        if (data.success) sentCount++;
      }
      toast({
        title: 'Bulk 2FA Links Dispatched',
        description: `Successfully emailed 2FA confirmation links to ${sentCount} franchisee(s).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Bulk Send Failed',
        description: err.message || 'Could not dispatch all update links.',
      });
    } finally {
      setIsBulkSending2FALinks(false);
    }
  };

  const handleToggleActivation = async () => {
    if (!userToToggle) return;
    setIsToggling(true);
    try {
      await updateUser(userToToggle.uid, { disabled: !userToToggle.disabled });

      setUsers(prev => prev.map(u => u.uid === userToToggle.uid ? { ...u, disabled: !u.disabled } : u));
      toast({ title: 'Success', description: `User has been ${userToToggle.disabled ? 'enabled' : 'disabled'}.` });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Update Failed', description: error.message, duration: 10000 });
    } finally {
      setIsToggling(false);
      setUserToToggle(null);
    }
  };

  const handleDeleteUser = async () => {
    if (!userToDelete || !userProfile?.uid) return;

    if (SUPER_ADMIN_UIDS.includes(userToDelete.uid)) {
      toast({
        variant: 'destructive',
        title: 'Action Forbidden',
        description: 'Super Admin accounts cannot be deleted.',
      });
      setUserToDelete(null);
      return;
    }

    if (userToDelete.uid === userProfile.uid) {
      toast({
        variant: 'destructive',
        title: 'Action Not Allowed',
        description: 'You cannot delete your own account.',
      });
      setUserToDelete(null);
      return;
    }

    setIsDeletingUser(true);
    try {
      await deleteUserCompletely(userToDelete.uid, userProfile.uid);
      setUsers(prev => prev.filter(u => u.uid !== userToDelete.uid));
      setSelectedUserIds(prev => prev.filter(id => id !== userToDelete.uid));
      toast({
        title: 'User Deleted Permanently',
        description: `User ${userToDelete.displayName || userToDelete.email} was completely deleted from Authentication and Firestore.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: error.message || 'Could not delete user.',
      });
    } finally {
      setIsDeletingUser(false);
      setUserToDelete(null);
    }
  };

  const handleUnlinkFranchisee = async () => {
    if (!userToEdit || !userProfile?.uid) return;

    setIsUnlinking(true);
    try {
      await unlinkUserFromFranchiseeCompletely(userToEdit.uid, undefined, userProfile.uid);
      toast({
        title: 'User Unlinked Completely',
        description: `User ${userToEdit.displayName || userToEdit.email} has been completely unlinked from all franchisee records.`,
      });
      setNewFranchiseeId('');
      setNewFranchisee('');
      setShowUnlinkConfirm(false);
      setUserToEdit(null);
      await fetchUsers();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unlink Failed',
        description: error.message || 'Could not unlink user from franchisee.',
      });
    } finally {
      setIsUnlinking(false);
    }
  };

  const handleSendResetEmail = async (email: string) => {
    setIsSendingReset(email);
    try {
      const headers = await getAuthHeaders();
      const response = await authFetch('/api/admin/users/send-password-reset', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to send reset email.');
      }
      toast({
        title: 'Reset Email Sent',
        description: `Branded password reset email sent to ${email} from mailplusit@mailplus.com.au.`
      });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message || `Could not send reset email.` });
    } finally {
      setIsSendingReset(null);
    }
  };

  const generateRandomPassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
    let pass = "";
    for (let i = 0; i < 12; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return pass;
  };

  const handleDirectPasswordReset = async () => {
    if (!userToResetPassword || !resetPasswordInput.trim()) return;
    if (resetPasswordInput.trim().length < 6) {
      toast({
        variant: 'destructive',
        title: 'Invalid Password',
        description: 'Password must be at least 6 characters long.',
      });
      return;
    }
    setIsDirectResetting(true);
    try {
      const headers = await getAuthHeaders();
      const response = await authFetch('/api/admin/users/reset-password-direct', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: userToResetPassword.email,
          newPassword: resetPasswordInput.trim(),
          emailType: selectedEmailType,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to reset password.');
      }
      toast({
        title: 'Password Reset Successful',
        description: data.message || `Password for ${userToResetPassword.email} updated successfully.`,
      });
      setUserToResetPassword(null);
      setResetPasswordInput('');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Password Reset Failed',
        description: error.message || 'Could not reset user password.',
      });
    } finally {
      setIsDirectResetting(false);
    }
  };

  const handleUpdateUser = async () => {
    if (!userToEdit || !newDefaultRole || newAssignedRoles.length === 0) return;

    if (!canManageUserInSettings(userProfile, userToEdit, user?.uid)) {
      toast({
        variant: "destructive",
        title: "Action Not Permitted",
        description: "You cannot modify your own account or any Admin / Manager account.",
      });
      return;
    }

    const isScopedManagerRestriction =
      isMarketingSpecialistRole(userProfile) ||
      userProfile?.uid === SUPER_ADMIN_REQUIRING_APPROVAL_UID;
    if (
      isScopedManagerRestriction &&
      (isTargetAdminOrManager({ activeRole: newDefaultRole }) ||
        newAssignedRoles.some((r) => isTargetAdminOrManager({ activeRole: r })))
    ) {
      toast({
        variant: "destructive",
        title: "Role Not Permitted",
        description: "You cannot assign Admin or Manager roles.",
      });
      return;
    }

    if (newTwoFactorOption === 'sms' && !newMobileNumber?.trim()) {
      toast({
        variant: "destructive",
        title: "Mobile Number Required",
        description: "Cannot enable SMS 2FA: Please enter a mobile number for this user before enabling SMS codes.",
      });
      return;
    }

    setIsUpdating(true);
    try {
      const userCurrentlyHasAdmin = (userToEdit.assignedRoles || []).includes('admin') || userToEdit.defaultRole === 'admin' || userToEdit.role === 'admin';
      const isTryingToGrantAdmin = newAssignedRoles.includes('admin') || newDefaultRole === 'admin';

      let effectiveAssignedRoles = [...newAssignedRoles];
      let effectiveDefaultRole = newDefaultRole;
      let approvalRequested = false;

      // Enforce: Franchisee role users cannot be assigned any other roles
      if (effectiveAssignedRoles.includes('Franchisee')) {
        effectiveAssignedRoles = ['Franchisee'];
        effectiveDefaultRole = 'Franchisee';
      }

      if (isSuperAdminRequiringApproval && isTryingToGrantAdmin && !userCurrentlyHasAdmin) {
        // Strip 'admin' from immediate update
        effectiveAssignedRoles = effectiveAssignedRoles.filter(r => r !== 'admin');
        if (effectiveDefaultRole === 'admin') {
          effectiveDefaultRole = (effectiveAssignedRoles[0] || 'user') as UserRole;
        }

        // Trigger admin approval request
        await createAdminApprovalRequest({
          targetUserId: userToEdit.uid,
          targetUserEmail: userToEdit.email,
          targetUserName: userToEdit.displayName || `${userToEdit.firstName || ''} ${userToEdit.lastName || ''}`.trim() || userToEdit.email,
          requestedByUid: userProfile?.uid || SUPER_ADMIN_REQUIRING_APPROVAL_UID,
          requestedByName: userProfile?.displayName || userProfile?.email || 'Admin',
        });
        approvalRequested = true;
      }

      if (effectiveAssignedRoles.length > 0 && !effectiveAssignedRoles.includes(effectiveDefaultRole as UserRole)) {
        effectiveDefaultRole = effectiveAssignedRoles[0];
      }

      const computedFirstName = newFirstName.trim();
      const computedLastName = newLastName.trim();
      const computedDisplayName = `${computedFirstName} ${computedLastName}`.trim() || userToEdit.email;

      const resolvedActiveRole =
        userToEdit.activeRole && effectiveAssignedRoles.includes(userToEdit.activeRole)
          ? userToEdit.activeRole
          : (effectiveDefaultRole as UserRole);

      const updateData: Partial<UserProfile> = {
        firstName: computedFirstName,
        lastName: computedLastName,
        displayName: computedDisplayName,
        name: computedDisplayName,
        assignedRoles: effectiveAssignedRoles,
        defaultRole: effectiveDefaultRole as UserRole,
        role: effectiveDefaultRole as UserRole,
        activeRole: resolvedActiveRole,
        phoneNumber: newMobileNumber,
        mobileNumber: newMobileNumber,
        requires2FA: newTwoFactorOption !== 'disabled',
        ...(newTwoFactorOption === 'email'
          ? { twoFactorMethod: 'email' as const }
          : newTwoFactorOption === 'totp'
            ? { twoFactorMethod: 'totp' as const }
            : newTwoFactorOption === 'sms'
              ? { twoFactorMethod: 'sms' as const }
              : newTwoFactorOption === 'flexible' && userToEdit.twoFactorMethod === 'email'
                ? { twoFactorMethod: null as any }
                : userToEdit.twoFactorMethod
                  ? { twoFactorMethod: userToEdit.twoFactorMethod }
                  : {}),
        aircallPhoneNumber: effectiveAssignedRoles.includes('Franchisee') ? '' : newAircallPhoneNumber,
        dialpadPhoneNumber: effectiveAssignedRoles.includes('Franchisee') ? '' : newDialpadPhoneNumber,
        dialpadUserId: effectiveAssignedRoles.includes('Franchisee') ? '' : newDialpadUserId,
        telcodePhoneNumber: effectiveAssignedRoles.includes('Franchisee') ? '' : newTelcodePhoneNumber,
        telcodeUserId: effectiveAssignedRoles.includes('Franchisee') ? '' : newTelcodeUserId,
        eightByEightExtension: effectiveAssignedRoles.includes('Franchisee') ? '' : newEightByEightExtension,
        eightByEightPhoneNumber: effectiveAssignedRoles.includes('Franchisee') ? '' : newEightByEightPhoneNumber,
        preferredTelephonyProvider: effectiveAssignedRoles.includes('Franchisee') ? 'default' : newPreferredTelephonyProvider,
        ...(() => {
          if (effectiveAssignedRoles.includes('Franchisee')) {
            return { managerId: '', managerName: '' };
          }
          const selectedManager = newManagerId ? users.find((u) => u.uid === newManagerId) : undefined;
          return {
            managerId: selectedManager ? selectedManager.uid : '',
            managerName: selectedManager ? (selectedManager.displayName || selectedManager.email || '') : '',
          };
        })(),
      };
      const isUnlinkingFranchisee = newFranchiseeId === 'none' ||
        (!effectiveAssignedRoles.includes('Franchisee') && !!(userToEdit.franchiseeId || userToEdit.franchisee || userToEdit.linkedFranchiseeIds?.length));

      if (isUnlinkingFranchisee) {
        await unlinkUserFromFranchiseeCompletely(userToEdit.uid, undefined, userProfile?.uid);
      }

      if (effectiveAssignedRoles.includes('Field Sales')) {
        updateData.linkedSalesRep = newLinkedSalesRep;
        updateData.linkedBDR = newLinkedBDR;
        updateData.franchisee = '';
      } else if (effectiveAssignedRoles.includes('Franchisee') && !isUnlinkingFranchisee) {
        updateData.personalEmail = newPersonalEmail;
        updateData.customerInvoicingAccess = newCustomerInvoicingAccess;
        updateData.contactDetailsConfirmed = newContactDetailsConfirmed;
        if (newContactDetailsConfirmed && !userToEdit.contactDetailsConfirmed) {
          updateData.contactDetailsConfirmedAt = new Date().toISOString();
        } else if (!newContactDetailsConfirmed) {
          updateData.contactDetailsConfirmed = false;
        }
        updateData.abn = newAbn;
        updateData.addressDetails = {
          street: newStreet,
          suburb: newSuburb,
          state: newState,
          postcode: newPostcode,
          fullAddress: [newStreet, newSuburb, newState, newPostcode].filter(Boolean).join(', '),
        };
        updateData.bankDetails = {
          bsb: newBsb,
          accountNumber: newAccountNumber,
          accountName: newAccountName,
        };

        const validLinkedFrans = newLinkedFranchisees.filter(f => f.franchiseeId && f.franchiseeId !== 'none');
        if (validLinkedFrans.length > 0) {
          const hasDefault = validLinkedFrans.some(f => f.isDefault);
          if (!hasDefault) {
            validLinkedFrans[0].isDefault = true;
          }
          const defaultFran = validLinkedFrans.find(f => f.isDefault) || validLinkedFrans[0];

          updateData.linkedFranchisees = validLinkedFrans;
          updateData.linkedFranchiseeIds = validLinkedFrans.map(f => String(f.franchiseeId));
          updateData.activeFranchiseeId = defaultFran.franchiseeId;
          updateData.franchiseeId = defaultFran.franchiseeId;
          updateData.franchiseeInternalId = defaultFran.franchiseeId;
          updateData.franchisee = defaultFran.franchiseeName;
          updateData.franchiseeRole = defaultFran.relationship;
        } else if (newFranchiseeId && newFranchiseeId !== 'none') {
          updateData.linkedFranchisees = [{
            franchiseeId: newFranchiseeId,
            franchiseeName: newFranchisee,
            relationship: newFranchiseeRole,
            isDefault: true,
          }];
          updateData.linkedFranchiseeIds = [newFranchiseeId];
          updateData.activeFranchiseeId = newFranchiseeId;
          updateData.franchiseeId = newFranchiseeId;
          updateData.franchiseeInternalId = newFranchiseeId;
          updateData.franchisee = newFranchisee;
          updateData.franchiseeRole = newFranchiseeRole;
        }

        updateData.linkedSalesRep = '';
        updateData.linkedBDR = '';
      } else {
        updateData.linkedSalesRep = '';
        updateData.linkedBDR = '';
        updateData.franchisee = '';
      }

      if (newAssignedRoles.includes('Franchisee') || newHistoricalFranchiseeIds.length > 0) {
        updateData.historicalFranchiseeIds = newHistoricalFranchiseeIds;
      }

      const trimmedNewLoginEmail = newLoginEmail.trim().toLowerCase();
      const currentLoginEmail = (userToEdit.email || '').trim().toLowerCase();
      if (trimmedNewLoginEmail && trimmedNewLoginEmail !== currentLoginEmail) {
        const headers = await getAuthHeaders();
        const emailRes = await authFetch('/api/admin/users/update-email', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            uid: userToEdit.uid,
            newEmail: trimmedNewLoginEmail,
          }),
        });
        const emailData = await emailRes.json();
        if (!emailRes.ok || !emailData.success) {
          throw new Error(emailData.message || 'Failed to update login email');
        }
        updateData.email = trimmedNewLoginEmail;
      }

      await updateUser(userToEdit.uid, updateData);

      if (approvalRequested) {
        toast({
          title: 'Role Request Submitted',
          description: `User details updated. A request to grant Admin access to ${userToEdit.email} has been sent to Original Admin for approval.`,
          duration: 10000,
        });
      } else {
        toast({ title: 'Success', description: `User details have been updated.` });
      }

      setUserToEdit(null);
      await fetchUsers();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Update Failed', description: error.message });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleApproveRequest = async (request: AdminApprovalRequest) => {
    if (!userProfile?.uid) return;
    setProcessingRequestId(request.id);
    try {
      await approveAdminAccessRequest({
        requestId: request.id,
        actionedByUid: userProfile.uid,
        actionedByName: userProfile.displayName || userProfile.email || 'Original Admin',
      });
      toast({ title: 'Admin Granted', description: `Admin access granted to ${request.userEmail}.` });
      await fetchUsers();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Action Failed', description: error.message });
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleRejectRequest = async (request: AdminApprovalRequest) => {
    if (!userProfile?.uid) return;
    setProcessingRequestId(request.id);
    try {
      await rejectAdminAccessRequest({
        requestId: request.id,
        actionedByUid: userProfile.uid,
        actionedByName: userProfile.displayName || userProfile.email || 'Original Admin',
      });
      toast({ title: 'Request Rejected', description: `Admin access request rejected for ${request.userEmail}.` });
      await fetchUsers();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Action Failed', description: error.message });
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleBulkLogout = async () => {
    if (selectedUserIds.length === 0) return;
    setIsBulkLoggingOut(true);
    try {
      const timestamp = new Date().toISOString();
      await Promise.all(selectedUserIds.map(uid =>
        updateUser(uid, { forceLogoutAt: timestamp } as any)
      ));
      toast({ title: 'Success', description: `Logout signal sent to ${selectedUserIds.length} users.` });
      setSelectedUserIds([]);
      setShowBulkLogoutConfirm(false);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Action Failed', description: error.message });
    } finally {
      setIsBulkLoggingOut(false);
    }
  };

  const handleNotifySelected = () => {
    const targets = users.filter(u => selectedUserIds.includes(u.uid)).map(u => ({ uid: u.uid, displayName: u.displayName || u.email }));
    setNotificationTargetUsers(targets);
    setIsNotificationOpen(true);
  };

  const handleNotifySingle = (user: UserProfile) => {
    setNotificationTargetUsers([{ uid: user.uid, displayName: user.displayName || user.email }]);
    setIsNotificationOpen(true);
  };

  const handleSelectUser = (uid: string, checked: boolean) => {
    setSelectedUserIds(prev =>
      checked ? [...prev, uid] : prev.filter(id => id !== uid)
    );
  };

  const handleSelectAll = (checked: boolean) => {
    setSelectedUserIds(checked ? processedUsers.map(u => u.uid) : []);
  };

  const userCounts = useMemo(() => {
    const active = users.filter(u => !u.disabled).length;
    const disabled = users.filter(u => !!u.disabled).length;
    const all = users.length;
    return { active, disabled, all };
  }, [users]);

  // Filter users by active status tab
  const statusFilteredUsers = useMemo(() => {
    if (activeTab === 'active') {
      return users.filter(u => !u.disabled);
    } else if (activeTab === 'disabled') {
      return users.filter(u => !!u.disabled);
    }
    return users;
  }, [users, activeTab]);

  // Extract all available roles for the current status filter
  const availableRoles = useMemo(() => {
    const roleMap = new Map<string, number>();
    statusFilteredUsers.forEach(u => {
      const primaryRole = u.defaultRole || u.role || 'user';
      roleMap.set(primaryRole, (roleMap.get(primaryRole) || 0) + 1);

      if (Array.isArray(u.assignedRoles)) {
        u.assignedRoles.forEach(r => {
          if (r && r !== primaryRole) {
            roleMap.set(r, (roleMap.get(r) || 0) + 1);
          }
        });
      }
    });

    const standardRoleOrder = [
      'Franchisee',
      'user',
      'Field Sales',
      'Field Sales Admin',
      'Lead Gen',
      'Lead Gen Admin',
      'Outbound Admin',
      'admin',
      'Sales Manager',
      'Customer Success',
      'Customer Service',
      'Account Managers',
      'Account Manager',
      'Marketing Manager',
      'Marketing Specialist',
      'Operations',
      'Finance',
      'Debt Management',
      'Finance Manager',
      'Dashback',
      'Data Admin',
      'super user',
    ];

    const roles = Array.from(roleMap.keys()).filter(r => (roleMap.get(r) || 0) > 0 || appliedFilters.selectedRoles.includes(r));

    return roles.sort((a, b) => {
      const idxA = standardRoleOrder.indexOf(a);
      const idxB = standardRoleOrder.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [statusFilteredUsers, appliedFilters.selectedRoles]);

  // Filtered available roles based on inside-popover search
  const filteredAvailableRoles = useMemo(() => {
    if (!roleSearchTerm.trim()) return availableRoles;
    const term = roleSearchTerm.toLowerCase();
    return availableRoles.filter(r => r.toLowerCase().includes(term));
  }, [availableRoles, roleSearchTerm]);

  // Role counts under current status filter
  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    availableRoles.forEach(role => {
      counts[role] = statusFilteredUsers.filter(u => {
        const primaryRole = u.defaultRole || u.role || 'user';
        return primaryRole === role || (Array.isArray(u.assignedRoles) && u.assignedRoles.includes(role as UserRole));
      }).length;
    });
    return counts;
  }, [availableRoles, statusFilteredUsers]);

  // Process users for display (Status, Role, Name, Email, Email Verified, 2FA, Search and Sort)
  const processedUsers = useMemo(() => {
    let result = [...statusFilteredUsers];

    // Multi-Select Role Filter
    if (appliedFilters.selectedRoles.length > 0) {
      result = result.filter(u => {
        const primaryRole = u.defaultRole || u.role || 'user';
        const hasPrimary = appliedFilters.selectedRoles.includes(primaryRole);
        const hasAssigned = Array.isArray(u.assignedRoles) && u.assignedRoles.some(r => appliedFilters.selectedRoles.includes(r));
        return hasPrimary || hasAssigned;
      });
    }

    if (appliedFilters.nameFilter.trim()) {
      const lowerName = appliedFilters.nameFilter.trim().toLowerCase();
      result = result.filter(u => {
        const fullName = `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase();
        const dispName = (u.displayName || u.name || '').toLowerCase();
        return dispName.includes(lowerName) || fullName.includes(lowerName);
      });
    }

    if (appliedFilters.emailFilter.trim()) {
      const lowerEmail = appliedFilters.emailFilter.trim().toLowerCase();
      result = result.filter(u =>
        (u.email || '').toLowerCase().includes(lowerEmail) ||
        (u.personalEmail || '').toLowerCase().includes(lowerEmail)
      );
    }

    if (appliedFilters.emailVerifiedFilter !== 'all') {
      result = result.filter(u => {
        const isVerified = Boolean(verificationMap[u.uid]?.emailVerified || u.emailVerified);
        return appliedFilters.emailVerifiedFilter === 'verified' ? isVerified : !isVerified;
      });
    }

    if (appliedFilters.twoFactorFilter !== 'all') {
      result = result.filter(u => {
        const has2FA = isUser2FAActive(u);
        if (appliedFilters.twoFactorFilter === 'enabled') return has2FA;
        if (appliedFilters.twoFactorFilter === 'disabled') return !has2FA;
        if (appliedFilters.twoFactorFilter === 'totp') return has2FA && u.twoFactorMethod === 'totp';
        if (appliedFilters.twoFactorFilter === 'email') return has2FA && u.twoFactorMethod === 'email';
        if (appliedFilters.twoFactorFilter === 'sms') return has2FA && u.twoFactorMethod !== 'totp' && u.twoFactorMethod !== 'email';
        return true;
      });
    }

    if (appliedFilters.franchisee2FAFilter !== 'all') {
      result = result.filter(u => {
        const isFran = isFranchiseeUser(u);
        if (!isFran) return false;
        const hasMobile = Boolean((u.mobileNumber || u.phoneNumber || '').toString().trim());
        const hasPersonalEmail = Boolean((u.personalEmail || '').toString().trim());
        const isConfirmed = Boolean(u.contactDetailsConfirmed || u.mobileVerified);

        if (appliedFilters.franchisee2FAFilter === 'confirmed') return isConfirmed;
        if (appliedFilters.franchisee2FAFilter === 'unconfirmed') return !isConfirmed;
        if (appliedFilters.franchisee2FAFilter === 'pending') return !isConfirmed && hasMobile && hasPersonalEmail;
        if (appliedFilters.franchisee2FAFilter === 'missing') return !isConfirmed && (!hasMobile || !hasPersonalEmail);
        return true;
      });
    }

    if (appliedFilters.invoicingFilter !== 'all') {
      result = result.filter(u => {
        if (!isFranchiseeUser(u)) return false;
        const hasInvoicing = hasFranchiseeCustomerInvoicingAccess(u);
        return appliedFilters.invoicingFilter === 'enabled' ? hasInvoicing : !hasInvoicing;
      });
    }

    if (appliedFilters.searchTerm) {
      const lowerSearch = appliedFilters.searchTerm.toLowerCase();
      result = result.filter(u =>
        (u.displayName || '').toLowerCase().includes(lowerSearch) ||
        (u.email || '').toLowerCase().includes(lowerSearch) ||
        (u.role || '').toLowerCase().includes(lowerSearch) ||
        (u.defaultRole || '').toLowerCase().includes(lowerSearch) ||
        (u.franchisee || '').toLowerCase().includes(lowerSearch)
      );
    }

    if (sortConfig) {
      result.sort((a, b) => {
        if (sortConfig.key === 'contactDetailsConfirmed') {
          const aVal = Boolean(a.contactDetailsConfirmed || a.mobileVerified) ? 1 : 0;
          const bVal = Boolean(b.contactDetailsConfirmed || b.mobileVerified) ? 1 : 0;
          return sortConfig.direction === 'ascending' ? aVal - bVal : bVal - aVal;
        }
        const aValue = (a[sortConfig.key] || '').toString().toLowerCase();
        const bValue = (b[sortConfig.key] || '').toString().toLowerCase();
        if (aValue < bValue) return sortConfig.direction === 'ascending' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'ascending' ? 1 : -1;
        return 0;
      });
    }

    return result;
  }, [statusFilteredUsers, appliedFilters, sortConfig, verificationMap, isFranchiseeUser, isUser2FAActive]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, appliedFilters, pageSize]);

  const totalPages = useMemo(() => {
    if (pageSize <= 0) return 1;
    return Math.max(1, Math.ceil(processedUsers.length / pageSize));
  }, [processedUsers.length, pageSize]);

  const paginatedUsers = useMemo(() => {
    if (pageSize <= 0) return processedUsers;
    const start = (currentPage - 1) * pageSize;
    return processedUsers.slice(start, start + pageSize);
  }, [processedUsers, currentPage, pageSize]);

  const isAnyFilterActive = useMemo(() => {
    return (
      Boolean(appliedFilters.nameFilter.trim()) ||
      Boolean(appliedFilters.emailFilter.trim()) ||
      appliedFilters.selectedRoles.length > 0 ||
      appliedFilters.emailVerifiedFilter !== 'all' ||
      appliedFilters.twoFactorFilter !== 'all' ||
      appliedFilters.franchisee2FAFilter !== 'all' ||
      appliedFilters.invoicingFilter !== 'all' ||
      Boolean(appliedFilters.searchTerm.trim())
    );
  }, [appliedFilters]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.nameFilter.trim()) count++;
    if (appliedFilters.emailFilter.trim()) count++;
    if (appliedFilters.selectedRoles.length > 0) count++;
    if (appliedFilters.emailVerifiedFilter !== 'all') count++;
    if (appliedFilters.twoFactorFilter !== 'all') count++;
    if (appliedFilters.franchisee2FAFilter !== 'all') count++;
    if (appliedFilters.invoicingFilter !== 'all') count++;
    if (appliedFilters.searchTerm.trim()) count++;
    return count;
  }, [appliedFilters]);

  const handleToggleRole = (role: string) => {
    applyFilters((prev) => ({
      ...prev,
      selectedRoles: prev.selectedRoles.includes(role)
        ? prev.selectedRoles.filter(r => r !== role)
        : [...prev.selectedRoles, role],
    }));
    setSelectedUserIds([]);
  };

  const handleToggleDraftRole = (role: string) => {
    updateDraftFilter(
      'selectedRoles',
      draftFilters.selectedRoles.includes(role)
        ? draftFilters.selectedRoles.filter(r => r !== role)
        : [...draftFilters.selectedRoles, role]
    );
  };

  const handleResetFilters = () => {
    resetFilters();
    setSelectedUserIds([]);
    setCurrentPage(1);
  };

  const handleExportUsers = useCallback((usersToExport: UserProfile[], scopeLabel: 'filtered' | 'selected' = 'filtered') => {
    if (usersToExport.length === 0) {
      toast({
        title: 'No users to export',
        description: 'Adjust your filters or status tab to include at least one user.',
      });
      return;
    }
    const exportType = `User Management CSV (${scopeLabel})`;
    const grant = exportAccess.getApprovedGrant(exportType);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(exportType, `${usersToExport.length} users`);
      return;
    }

    const escapeCsvCell = (value: unknown): string => {
      const str = String(value ?? '');
      const safeStr = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safeStr.replace(/"/g, '""')}"`;
    };

    const headers = [
      'UID',
      'Display Name',
      'First Name',
      'Last Name',
      'Email',
      'Personal Email',
      'Mobile Number',
      'Phone Number',
      'Status',
      'Primary Role',
      'Assigned Roles',
      'Franchisee',
      'Franchisee ID',
      'Franchisee State',
      'Email Verified',
      '2FA Status',
      'Franchisee 2FA Readiness',
      'Customer Invoicing Access',
      'Telephony Provider',
      'Dialpad Phone',
      'AirCall Phone',
      'Linked Sales Rep',
      'Linked BDR',
      'Manager',
    ];

    const rows = usersToExport.map((u) => {
      const displayName = u.displayName || u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim();
      const primaryRole = u.defaultRole || u.role || '';
      const assignedRoles = Array.isArray(u.assignedRoles) && u.assignedRoles.length > 0
        ? u.assignedRoles.join('; ')
        : primaryRole;
      const franchiseeLabel = Array.isArray(u.linkedFranchisees) && u.linkedFranchisees.length > 0
        ? u.linkedFranchisees.map((f) => `${f.franchiseeName} (${f.relationship})`).join('; ')
        : (u.franchisee || '');
      const isEmailVerified = Boolean(verificationMap[u.uid]?.emailVerified || u.emailVerified);
      const has2FA = isUser2FAActive(u);
      const twoFactorLabel = !has2FA
        ? 'Off'
        : u.twoFactorMethod === 'totp'
          ? 'Google Auth (TOTP)'
          : u.twoFactorMethod === 'sms'
            ? 'SMS 2FA'
            : 'Auth / SMS';

      let franchisee2FAReadiness = '';
      if (isFranchiseeUser(u)) {
        const hasMobile = Boolean((u.mobileNumber || u.phoneNumber || '').toString().trim());
        const hasPersonalEmail = Boolean((u.personalEmail || '').toString().trim());
        const isConfirmed = Boolean(u.contactDetailsConfirmed || u.mobileVerified);
        if (isConfirmed) {
          franchisee2FAReadiness = 'Confirmed';
        } else if (hasMobile && hasPersonalEmail) {
          franchisee2FAReadiness = 'Pending Confirmation';
        } else {
          franchisee2FAReadiness = 'Missing Mobile/Email';
        }
      }

      const invoicingLabel = isFranchiseeUser(u)
        ? (hasFranchiseeCustomerInvoicingAccess(u) ? 'Allowed' : 'Off')
        : '';

      return [
        u.uid,
        displayName,
        u.firstName || '',
        u.lastName || '',
        u.email || '',
        u.personalEmail || '',
        u.mobileNumber || '',
        u.phoneNumber || '',
        u.disabled ? 'Disabled' : 'Active',
        primaryRole,
        assignedRoles,
        franchiseeLabel,
        u.franchiseeId || '',
        u.franchiseeState || u.state || '',
        isEmailVerified ? 'Verified' : 'Unverified',
        twoFactorLabel,
        franchisee2FAReadiness,
        invoicingLabel,
        u.preferredTelephonyProvider || 'default',
        u.dialpadPhoneNumber || '',
        u.aircallPhoneNumber || '',
        u.linkedSalesRep || '',
        u.linkedBDR || '',
        u.managerName || '',
      ].map(escapeCsvCell).join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().split('T')[0];
    const fileSuffix = scopeLabel === 'selected' ? 'selected' : activeTab;
    const filename = `users_export_${fileSuffix}_${dateStamp}.csv`;

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Export Complete',
      description: `Exported ${usersToExport.length} ${scopeLabel === 'selected' ? 'selected' : 'filtered'} user${usersToExport.length === 1 ? '' : 's'} to ${filename}.`,
    });
  }, [activeTab, isFranchiseeUser, isUser2FAActive, toast, verificationMap]);

  const activeBDRs = useMemo(() => {
    return users.filter(u => u.assignedRoles?.includes('user') && !u.disabled);
  }, [users]);

  const availableManagers = useMemo(() => {
    return users
      .filter((u) => !u.disabled && !isFranchiseeUser(u) && u.uid !== userToEdit?.uid)
      .sort((a, b) =>
        (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '', undefined, {
          sensitivity: 'base',
          numeric: true,
        })
      );
  }, [users, isFranchiseeUser, userToEdit?.uid]);

  const requestSort = (key: keyof UserProfile) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };

  const getSortIndicator = (key: keyof UserProfile) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-1.5 h-3.5 w-3.5 opacity-0 group-hover:opacity-60 transition-opacity" aria-hidden="true" />;
    }
    return sortConfig.direction === 'ascending' ? (
      <ArrowUp className="ml-1.5 h-3.5 w-3.5 text-[#095c7b] dark:text-[#38bdf8]" aria-hidden="true" />
    ) : (
      <ArrowDown className="ml-1.5 h-3.5 w-3.5 text-[#095c7b] dark:text-[#38bdf8]" aria-hidden="true" />
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
        <Loader />
        <span className="text-xs font-medium">Loading user directory...</span>
      </div>
    );
  }

  return (
    <>
      <CreateUserDialog isOpen={isCreateUserOpen} onOpenChange={setIsCreateUserOpen} onUserCreated={fetchUsers} />
      <SendNotificationDialog
        isOpen={isNotificationOpen}
        onOpenChange={setIsNotificationOpen}
        users={notificationTargetUsers}
        onSuccess={() => setSelectedUserIds([])}
      />

      <div className="space-y-4">
        {/* Pending Admin Approval Requests Banner */}
        {approvalRequests.filter(r => r.status === 'pending').length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:bg-amber-950/20 dark:border-amber-800">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5" />
              <div className="flex-1">
                <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Pending Admin Access Approvals ({approvalRequests.filter(r => r.status === 'pending').length})
                </h4>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Super Admin requested Admin access for the following user(s). Requests require approval from Original Admin.
                </p>
                <div className="mt-3 space-y-2">
                  {approvalRequests.filter((r: AdminApprovalRequest) => r.status === 'pending').map((req: AdminApprovalRequest) => (
                    <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-md border border-amber-200 dark:border-amber-900 text-xs">
                      <div>
                        <span className="font-semibold">{req.userName}</span> ({req.userEmail})
                        <span className="text-muted-foreground ml-2">Requested by {req.requestedByName}</span>
                      </div>
                      {isOriginalAdmin ? (
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            className="h-7 bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs px-3"
                            disabled={processingRequestId === req.id}
                            onClick={() => handleApproveRequest(req)}
                          >
                            {processingRequestId === req.id ? <Loader /> : 'Approve Admin Access'}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 text-xs px-3"
                            disabled={processingRequestId === req.id}
                            onClick={() => handleRejectRequest(req)}
                          >
                            {processingRequestId === req.id ? <Loader /> : 'Reject'}
                          </Button>
                        </div>
                      ) : (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900 dark:text-amber-200">
                          <Clock className="mr-1 h-3 w-3" /> Awaiting Original Admin Approval
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Top Control Bar: Status Tabs, Search, Filter Toggle & Refresh */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <Tabs
            value={activeTab}
            onValueChange={(val) => {
              setActiveTab(val as 'active' | 'disabled' | 'all');
              setSelectedUserIds([]);
            }}
          >
            <TabsList className="bg-slate-100/90 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800 h-10">
              <TabsTrigger value="active" className="gap-2 text-xs sm:text-sm rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs font-semibold px-3">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                Active Users
                <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[11px] font-semibold bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {userCounts.active}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="disabled" className="gap-2 text-xs sm:text-sm rounded-lg data-[state=active]:bg-white data-[state=active]:text-rose-700 data-[state=active]:shadow-xs font-semibold px-3">
                Disabled
                <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {userCounts.disabled}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="all" className="gap-2 text-xs sm:text-sm rounded-lg data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-xs font-semibold px-3">
                All Users
                <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[11px] font-semibold">
                  {userCounts.all}
                </Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
              <Input
                placeholder="Quick search name, email, role, or franchise..."
                className="pl-9 pr-8 h-9 text-xs sm:text-sm bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs"
                value={draftFilters.searchTerm}
                onChange={(e) => updateDraftFilter('searchTerm', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setSelectedUserIds([]); })}
              />
              {draftFilters.searchTerm && (
                <button
                  type="button"
                  onClick={() => updateDraftFilter('searchTerm', '')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <Button
              type="button"
              variant={showFiltersPanel || activeFilterCount > 0 ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setShowFiltersPanel((prev) => !prev)}
              className={cn(
                "h-9 rounded-xl text-xs font-semibold gap-1.5 px-3 border",
                activeFilterCount > 0
                  ? "bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/15 dark:bg-[#38bdf8]/15 dark:text-[#38bdf8]"
                  : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800"
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <Badge className="ml-0.5 h-4 px-1.5 text-[10px] bg-[#095c7b] text-white border-0">
                  {activeFilterCount}
                </Badge>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleExportUsers(processedUsers, 'filtered')}
              disabled={loading || processedUsers.length === 0}
              className="h-9 rounded-xl bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-xs font-semibold gap-1.5 px-3 text-[#095c7b] hover:bg-[#095c7b]/10 dark:text-[#38bdf8]"
              title={`Export ${processedUsers.length} filtered user(s) to CSV`}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV ({processedUsers.length})</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchUsers}
              className="h-9 rounded-xl bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-xs font-medium px-2.5"
              title="Refresh user directory"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only sm:ml-1.5">Refresh</span>
            </Button>
          </div>
        </div>

        {/* High-Contrast Bulk Actions Toolbar when rows are selected */}
        {selectedUserIds.length > 0 && (
          <div className="rounded-xl bg-[#095c7b] text-white p-3 shadow-md border border-[#095c7b] flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center h-6 px-2.5 rounded-lg bg-[#eaf143] text-[#095c7b] font-bold text-xs shadow-2xs">
                {selectedUserIds.length} selected
              </span>
              <span className="text-xs text-white/85 hidden sm:inline">
                Apply bulk actions to selected accounts:
              </span>
              <button
                type="button"
                onClick={() => setSelectedUserIds([])}
                className="text-xs text-white/75 hover:text-white underline ml-1 font-medium cursor-pointer"
              >
                Clear selection
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleNotifySelected}
                className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
              >
                <BellRing className="mr-1.5 h-3.5 w-3.5 text-[#eaf143]" aria-hidden="true" />
                Send Alert
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleBulkResendVerification}
                disabled={isBulkResending}
                className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
              >
                {isBulkResending ? <Loader className="mr-1.5 h-3.5 w-3.5" /> : <Mail className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                Send Verification
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleBulkManualVerify}
                disabled={isBulkVerifying}
                className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
              >
                {isBulkVerifying ? <Loader className="mr-1.5 h-3.5 w-3.5" /> : <ShieldCheck className="mr-1.5 h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />}
                Mark Verified
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleBulkSend2FALinks}
                disabled={isBulkSending2FALinks}
                className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
                title="Dispatch 2FA confirmation links to selected franchisees"
              >
                {isBulkSending2FALinks ? <Loader className="mr-1.5 h-3.5 w-3.5" /> : <Smartphone className="mr-1.5 h-3.5 w-3.5 text-[#eaf143]" aria-hidden="true" />}
                Send 2FA Links
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBulkSettingTelephony}
                    className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
                  >
                    {isBulkSettingTelephony ? <Loader className="mr-1.5 h-3.5 w-3.5" /> : <Phone className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                    Phone System
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Set Telephony Provider</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => handleBulkSetTelephonyProvider('8x8')} className="cursor-pointer text-xs">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 mr-2" aria-hidden="true"></span>
                    Route to 8x8 Work
                  </DropdownMenuItem>
                  {/* Telcode disabled for now
                  <DropdownMenuItem onClick={() => handleBulkSetTelephonyProvider('telcode')} className="cursor-pointer text-xs">
                    <span className="w-2 h-2 rounded-full bg-blue-600 mr-2" aria-hidden="true"></span>
                    Route to Telcode
                  </DropdownMenuItem>
                  */}
                  <DropdownMenuItem onClick={() => handleBulkSetTelephonyProvider('dialpad')} className="cursor-pointer text-xs">
                    <span className="w-2 h-2 rounded-full bg-purple-600 mr-2" aria-hidden="true"></span>
                    Route to Dialpad
                  </DropdownMenuItem>
                  {/* AirCall licenses suspended
                  <DropdownMenuItem onClick={() => handleBulkSetTelephonyProvider('aircall')} className="cursor-pointer text-xs">
                    <span className="w-2 h-2 rounded-full bg-teal-600 mr-2" aria-hidden="true"></span>
                    Route to AirCall
                  </DropdownMenuItem>
                  */}
                  <DropdownMenuItem onClick={() => handleBulkSetTelephonyProvider('default')} className="cursor-pointer text-xs">
                    <span className="w-2 h-2 rounded-full bg-slate-400 mr-2" aria-hidden="true"></span>
                    Reset to System Default
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleExportUsers(processedUsers.filter(u => selectedUserIds.includes(u.uid)), 'selected')}
                className="h-8 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20"
                title="Export selected users to CSV"
              >
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Export Selected
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowBulkLogoutConfirm(true)}
                className="h-8 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white border-0"
              >
                <LogOut className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Force Log Out
              </Button>
            </div>
          </div>
        )}

        {/* Dedicated Filters Section: Name, Email, Role, Email Verified, 2FA */}
        {showFiltersPanel && (
          <div className="bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Filter className="h-3.5 w-3.5 text-[#095c7b] dark:text-[#38bdf8]" aria-hidden="true" />
                <span>Directory Filters</span>
                {activeFilterCount > 0 && (
                  <Badge variant="secondary" className="h-5 px-1.5 text-[11px] bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#38bdf8]/10 dark:text-[#38bdf8] font-semibold border-0">
                    {activeFilterCount} active
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  Matching <strong className="text-foreground font-semibold">{processedUsers.length}</strong> of {statusFilteredUsers.length} users
                </span>
                {isAnyFilterActive && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleResetFilters}
                    className="h-7 text-xs text-[#095c7b] hover:text-[#07465e] hover:bg-[#095c7b]/10 px-2 gap-1 font-semibold"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Reset All
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
              {/* User Name Filter */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground font-medium">User Name</Label>
                <div className="relative">
                  <User className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <Input
                    placeholder="Filter by name..."
                    className="pl-8 pr-7 h-9 text-xs sm:text-sm bg-white dark:bg-slate-950"
                    value={draftFilters.nameFilter}
                    onChange={(e) => updateDraftFilter('nameFilter', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setSelectedUserIds([]); })}
                  />
                  {draftFilters.nameFilter && (
                    <button
                      type="button"
                      onClick={() => updateDraftFilter('nameFilter', '')}
                      className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
                      title="Clear name filter"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Email Filter */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground font-medium">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <Input
                    placeholder="Filter by email..."
                    className="pl-8 pr-7 h-9 text-xs sm:text-sm bg-white dark:bg-slate-950"
                    value={draftFilters.emailFilter}
                    onChange={(e) => updateDraftFilter('emailFilter', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setSelectedUserIds([]); })}
                  />
                  {draftFilters.emailFilter && (
                    <button
                      type="button"
                      onClick={() => updateDraftFilter('emailFilter', '')}
                      className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
                      title="Clear email filter"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Select Role Filter */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground font-medium">Roles</Label>
                  {draftFilters.selectedRoles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateDraftFilter('selectedRoles', [])}
                      className="text-[10px] text-muted-foreground hover:text-foreground hover:underline"
                    >
                      Clear ({draftFilters.selectedRoles.length})
                    </button>
                  )}
                </div>
                <Popover open={roleDropdownOpen} onOpenChange={setRoleDropdownOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={roleDropdownOpen}
                      className="w-full justify-between h-9 px-2.5 text-xs sm:text-sm font-normal bg-white dark:bg-slate-950 hover:bg-muted/40 border-input"
                    >
                      <span className="truncate text-left flex-1">
                        {draftFilters.selectedRoles.length === 0
                          ? `All Roles (${statusFilteredUsers.length})`
                          : draftFilters.selectedRoles.length === 1
                            ? draftFilters.selectedRoles[0]
                            : `${draftFilters.selectedRoles.length} roles selected`}
                      </span>
                      <ChevronsUpDown className="ml-1.5 h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-64 p-2 z-[60]" align="start">
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        <Input
                          placeholder="Search roles..."
                          value={roleSearchTerm}
                          onChange={(e) => setRoleSearchTerm(e.target.value)}
                          className="pl-7 pr-2 h-7 text-xs bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] px-1 text-muted-foreground border-b border-border/40 pb-1.5">
                        <button
                          type="button"
                          onClick={() => updateDraftFilter('selectedRoles', availableRoles)}
                          className="text-[#095c7b] dark:text-[#38bdf8] hover:underline font-medium"
                        >
                          Select All ({availableRoles.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => updateDraftFilter('selectedRoles', [])}
                          className="hover:underline hover:text-foreground"
                        >
                          Clear
                        </button>
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-0.5 pt-0.5">
                        {filteredAvailableRoles.length > 0 ? (
                          filteredAvailableRoles.map((role) => {
                            const isChecked = draftFilters.selectedRoles.includes(role);
                            const count = roleCounts[role] || 0;
                            return (
                              <div
                                key={role}
                                onClick={() => handleToggleDraftRole(role)}
                                className="flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-muted/80 cursor-pointer text-xs transition-colors select-none"
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <Checkbox
                                    checked={isChecked}
                                    onCheckedChange={() => handleToggleDraftRole(role)}
                                    className="h-3.5 w-3.5 pointer-events-none"
                                  />
                                  <span className={cn("truncate", isChecked && "font-medium text-foreground")}>
                                    {role}
                                  </span>
                                </div>
                                <Badge variant="secondary" className="ml-1.5 text-[10px] px-1 py-0 h-4 font-normal">
                                  {count}
                                </Badge>
                              </div>
                            );
                          })
                        ) : (
                          <div className="py-3 text-center text-xs text-muted-foreground">
                            No roles found
                          </div>
                        )}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* Email Verified Filter */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground font-medium">Email Verified</Label>
                <Select
                  value={draftFilters.emailVerifiedFilter}
                  onValueChange={(val: 'all' | 'verified' | 'unverified') => updateDraftFilter('emailVerifiedFilter', val)}
                >
                  <SelectTrigger className="h-9 text-xs sm:text-sm bg-white dark:bg-slate-950">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="verified">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Verified
                      </span>
                    </SelectItem>
                    <SelectItem value="unverified">
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                        Unverified / Pending
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* 2FA Status Filter */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground font-medium">2FA Status</Label>
                <Select
                  value={draftFilters.twoFactorFilter}
                  onValueChange={(val: 'all' | 'enabled' | 'disabled' | 'totp' | 'sms' | 'email') => updateDraftFilter('twoFactorFilter', val)}
                >
                  <SelectTrigger className="h-9 text-xs sm:text-sm bg-white dark:bg-slate-950">
                    <SelectValue placeholder="All 2FA" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All 2FA Statuses</SelectItem>
                    <SelectItem value="enabled">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        2FA Enabled (All)
                      </span>
                    </SelectItem>
                    <SelectItem value="totp">
                      <span className="flex items-center gap-1.5">
                        <Key className="h-3.5 w-3.5 text-purple-600" aria-hidden="true" />
                        Google Auth (TOTP)
                      </span>
                    </SelectItem>
                    <SelectItem value="sms">
                      <span className="flex items-center gap-1.5">
                        <Smartphone className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                        SMS 2FA
                      </span>
                    </SelectItem>
                    <SelectItem value="email">
                      <span className="flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                        Email 2FA
                      </span>
                    </SelectItem>
                    <SelectItem value="disabled">
                      <span className="flex items-center gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        2FA Disabled (Off)
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Franchisee 2FA Confirmation Filter */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground font-medium">Franchisee 2FA Status</Label>
                <Select
                  value={draftFilters.franchisee2FAFilter}
                  onValueChange={(val: 'all' | 'confirmed' | 'unconfirmed' | 'pending' | 'missing') => updateDraftFilter('franchisee2FAFilter', val)}
                >
                  <SelectTrigger className="h-9 text-xs sm:text-sm bg-white dark:bg-slate-950">
                    <SelectValue placeholder="All Franchisees" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Franchisees</SelectItem>
                    <SelectItem value="confirmed">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Confirmed Only
                      </span>
                    </SelectItem>
                    <SelectItem value="unconfirmed">
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                        All Unconfirmed
                      </span>
                    </SelectItem>
                    <SelectItem value="pending">
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                        Pending Confirmation
                      </span>
                    </SelectItem>
                    <SelectItem value="missing">
                      <span className="flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                        Missing Mobile/Email
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Customer Invoicing Filter */}
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Receipt className="h-3.5 w-3.5 text-[#095c7b] dark:text-[#38bdf8]" aria-hidden="true" />
                  Customer Invoicing
                </Label>
                <SearchableSelect
                  value={draftFilters.invoicingFilter}
                  onValueChange={(val) => updateDraftFilter('invoicingFilter', (val || 'all') as 'all' | 'enabled' | 'disabled')}
                  placeholder="All Invoicing"
                  searchPlaceholder="Search invoicing status..."
                  sortAlphabetically={false}
                  triggerClassName="h-9 text-xs sm:text-sm bg-white dark:bg-slate-950"
                  options={[
                    { value: 'all', label: 'All Invoicing' },
                    { value: 'enabled', label: 'Turned On (Allowed)' },
                    { value: 'disabled', label: 'Turned Off' },
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <ApplyFiltersButton
                onApply={() => {
                  applyFilters();
                  setSelectedUserIds([]);
                }}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                onReset={handleResetFilters}
                resetLabel="Reset Filters"
              />
            </div>

            {/* Active Filter Chips */}
            {isAnyFilterActive && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] font-medium text-muted-foreground mr-1">Active filters:</span>
                {appliedFilters.nameFilter && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Name: <span className="font-semibold text-foreground">{appliedFilters.nameFilter}</span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, nameFilter: '' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.emailFilter && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Email: <span className="font-semibold text-foreground">{appliedFilters.emailFilter}</span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, emailFilter: '' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.selectedRoles.map((role) => (
                  <Badge key={role} variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Role: <span className="font-semibold text-foreground">{role}</span>
                    <button type="button" onClick={() => handleToggleRole(role)} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                ))}
                {appliedFilters.emailVerifiedFilter !== 'all' && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Email: <span className="font-semibold text-foreground">{appliedFilters.emailVerifiedFilter === 'verified' ? 'Verified' : 'Unverified'}</span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, emailVerifiedFilter: 'all' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.twoFactorFilter !== 'all' && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    2FA: <span className="font-semibold text-foreground">
                      {appliedFilters.twoFactorFilter === 'enabled' ? 'Enabled' : appliedFilters.twoFactorFilter === 'totp' ? 'Google Auth' : appliedFilters.twoFactorFilter === 'sms' ? 'SMS' : appliedFilters.twoFactorFilter === 'email' ? 'Email' : 'Disabled'}
                    </span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, twoFactorFilter: 'all' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.franchisee2FAFilter !== 'all' && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Franchisee 2FA: <span className="font-semibold text-foreground">
                      {appliedFilters.franchisee2FAFilter === 'confirmed' ? 'Confirmed' : appliedFilters.franchisee2FAFilter === 'unconfirmed' ? 'Unconfirmed' : appliedFilters.franchisee2FAFilter === 'pending' ? 'Pending' : 'Missing Info'}
                    </span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, franchisee2FAFilter: 'all' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.invoicingFilter !== 'all' && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Invoicing: <span className="font-semibold text-foreground">
                      {appliedFilters.invoicingFilter === 'enabled' ? 'Turned On' : 'Turned Off'}
                    </span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, invoicingFilter: 'all' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.searchTerm && (
                  <Badge variant="outline" className="gap-1 text-[11px] font-normal py-0.5 pl-2 pr-1 bg-white dark:bg-slate-950">
                    Search: <span className="font-semibold text-foreground">{appliedFilters.searchTerm}</span>
                    <button type="button" onClick={() => { applyFilters((prev) => ({ ...prev, searchTerm: '' })); setSelectedUserIds([]); }} className="hover:text-destructive">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </Badge>
                )}
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-[11px] text-[#095c7b] dark:text-[#38bdf8] hover:underline ml-1 font-semibold"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>
        )}

        {/* Role Sub-Pills (Multi-Select Supported) */}
        <div className="w-full overflow-x-auto pb-1">
          <div className="inline-flex h-auto flex-wrap items-center justify-start gap-1 p-1 bg-slate-100/80 dark:bg-slate-900 rounded-xl border border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                applyFilters((prev) => ({ ...prev, selectedRoles: [] }));
                setSelectedUserIds([]);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 text-xs py-1.5 px-2.5 rounded-lg font-medium transition-all select-none cursor-pointer",
                appliedFilters.selectedRoles.length === 0
                  ? "bg-white dark:bg-slate-950 text-[#095c7b] dark:text-[#38bdf8] shadow-2xs font-bold border border-slate-200/80 dark:border-slate-700"
                  : "text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-800/60"
              )}
            >
              All Roles
              <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] font-semibold">
                {statusFilteredUsers.length}
              </Badge>
            </button>
            {availableRoles.map((role) => {
              const count = roleCounts[role] || 0;
              const isSelected = appliedFilters.selectedRoles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleToggleRole(role)}
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs py-1.5 px-2.5 rounded-lg font-medium transition-all select-none border border-transparent cursor-pointer",
                    isSelected
                      ? "bg-white dark:bg-slate-950 text-[#095c7b] dark:text-[#38bdf8] shadow-2xs font-bold border-[#095c7b]/30 dark:border-[#38bdf8]/30"
                      : "text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-800/60"
                  )}
                >
                  {isSelected && <Check className="h-3 w-3 text-[#095c7b] dark:text-[#38bdf8]" aria-hidden="true" />}
                  {role}
                  <Badge
                    variant={isSelected ? "default" : "secondary"}
                    className={cn(
                      "ml-0.5 px-1.5 py-0 text-[10px] font-semibold",
                      isSelected && "bg-[#095c7b] text-white dark:bg-[#38bdf8] dark:text-slate-900"
                    )}
                  >
                    {count}
                  </Badge>
                </button>
              );
            })}
          </div>
        </div>

        {/* User Directory Data Table */}
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden shadow-2xs">
          <Table>
            <TableHeader className="bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 pl-3.5">
                  <Checkbox
                    checked={processedUsers.length > 0 && selectedUserIds.length === processedUsers.length}
                    onCheckedChange={handleSelectAll}
                    aria-label="Select all users"
                  />
                </TableHead>
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('displayName')} className="group -ml-3 h-8 px-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-slate-900">
                    User{getSortIndicator('displayName')}
                  </Button>
                </TableHead>
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('email')} className="group -ml-3 h-8 px-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-slate-900">
                    Email &amp; Verification{getSortIndicator('email')}
                  </Button>
                </TableHead>
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('role')} className="group -ml-3 h-8 px-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-slate-900">
                    Role &amp; Access{getSortIndicator('role')}
                  </Button>
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Franchise</TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 whitespace-nowrap">Invoicing</TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 whitespace-nowrap">Telephony</TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">2FA Method</TableHead>
                <TableHead>
                  <Button variant="ghost" onClick={() => requestSort('contactDetailsConfirmed')} className="group -ml-3 h-8 px-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-slate-900 whitespace-nowrap">
                    2FA Readiness{getSortIndicator('contactDetailsConfirmed')}
                  </Button>
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Status</TableHead>
                <TableHead className="text-right pr-4 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedUsers.length > 0 ? (
                paginatedUsers.map((user) => {
                  const pendingReq = approvalRequests.find((r: AdminApprovalRequest) => r.userId === user.uid && r.status === 'pending');
                  const isPending = user.adminApprovalStatus === 'pending' || !!pendingReq;
                  const isApproved = user.adminApprovalStatus === 'approved';
                  const isRejected = user.adminApprovalStatus === 'rejected';
                  const isVerified = Boolean(verificationMap[user.uid]?.emailVerified || user.emailVerified);
                  const extraRolesCount = Array.isArray(user.assignedRoles) && user.assignedRoles.length > 1 ? user.assignedRoles.length - 1 : 0;

                  return (
                    <TableRow
                      key={user.uid}
                      data-state={selectedUserIds.includes(user.uid) && "selected"}
                      className={cn(
                        "transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-900/40",
                        user.disabled && "opacity-65 bg-slate-50/40 dark:bg-slate-900/20"
                      )}
                    >
                      <TableCell className="pl-3.5">
                        <Checkbox
                          checked={selectedUserIds.includes(user.uid)}
                          onCheckedChange={(checked) => handleSelectUser(user.uid, !!checked)}
                          aria-label={`Select ${user.displayName || user.email}`}
                        />
                      </TableCell>

                      {/* User Identity Cell */}
                      <TableCell className="py-3">
                        <div className="flex items-center gap-2.5 min-w-[160px]">
                          <div className={cn(
                            "h-8 w-8 rounded-full font-bold text-xs flex items-center justify-center shrink-0 border",
                            user.disabled
                              ? "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400"
                              : isFranchiseeUser(user)
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : "bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20 dark:bg-[#38bdf8]/15 dark:text-[#38bdf8]"
                          )}>
                            {getUserInitials(user.displayName, user.email)}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-sm text-foreground truncate max-w-[190px]">
                              {user.displayName || 'Unnamed User'}
                            </span>
                            {(user.mobileNumber || user.phoneNumber) && (
                              <span className="text-[11px] text-muted-foreground font-mono truncate">
                                {user.mobileNumber || user.phoneNumber}
                              </span>
                            )}
                            {!isFranchiseeUser(user) && user.managerName && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[190px]" title={`Manager: ${user.managerName}`}>
                                Mgr: {user.managerName}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Email & Verification Status Cell */}
                      <TableCell className="py-3">
                        <div className="flex flex-col gap-1 min-w-[190px]">
                          <span className="text-xs font-medium text-foreground truncate max-w-[230px]" title={user.email}>
                            {user.email}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isVerified ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/60 px-1.5 py-0.5 rounded">
                                <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                Email Verified
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 px-1.5 py-0.5 rounded">
                                  <Clock className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                  Unverified
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleResendVerificationEmail(user)}
                                  disabled={isResendingVerification === user.uid}
                                  className="text-[10px] font-semibold text-[#095c7b] dark:text-[#38bdf8] hover:underline cursor-pointer"
                                  title="Resend Branded Verification Email"
                                >
                                  {isResendingVerification === user.uid ? 'Sending...' : 'Resend'}
                                </button>
                                <span className="text-[9px] text-slate-300" aria-hidden="true">&bull;</span>
                                <button
                                  type="button"
                                  onClick={() => handleManualVerifyUser(user)}
                                  disabled={isManualVerifying === user.uid}
                                  className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                  title="Manually Mark Email Verified"
                                >
                                  {isManualVerifying === user.uid ? '...' : 'Verify'}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Role & Admin Approval Cell */}
                      <TableCell className="py-3">
                        <div className="flex flex-col gap-1 items-start">
                          <div className="flex items-center gap-1 flex-wrap">
                            <Badge variant="outline" className={cn("text-[11px] px-2 py-0.5", getRoleBadgeClasses(user.defaultRole || user.role))}>
                              {user.defaultRole || user.role || 'user'}
                            </Badge>
                            {extraRolesCount > 0 && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] px-1.5 py-0 h-5 font-medium"
                                title={`Assigned roles: ${user.assignedRoles?.join(', ')}`}
                              >
                                +{extraRolesCount}
                              </Badge>
                            )}
                          </div>
                          {isPending && (
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <Badge className="bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 whitespace-nowrap text-[10px] px-1.5 py-0">
                                <Clock className="mr-1 h-2.5 w-2.5" aria-hidden="true" /> Pending Approval
                              </Badge>
                              {isOriginalAdmin && pendingReq && (
                                <Button
                                  size="sm"
                                  className="h-5 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white"
                                  disabled={processingRequestId === pendingReq.id}
                                  onClick={() => handleApproveRequest(pendingReq)}
                                >
                                  Approve
                                </Button>
                              )}
                            </div>
                          )}
                          {isApproved && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" /> Admin Approved
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-600">
                              Rejected
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Franchise Cell */}
                      <TableCell className="py-3">
                        {user.linkedFranchisees && user.linkedFranchisees.length > 1 ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-xs text-foreground">{user.franchisee || user.linkedFranchisees[0].franchiseeName}</span>
                            <span className="text-[10px] font-semibold bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#38bdf8]/15 dark:text-[#38bdf8] px-1.5 py-0.5 rounded w-fit" title={user.linkedFranchisees.map((f: any) => f.franchiseeName).join(', ')}>
                              +{user.linkedFranchisees.length - 1} more linked
                            </span>
                          </div>
                        ) : user.franchisee ? (
                          <span className="text-xs font-medium text-foreground">{user.franchisee}</span>
                        ) : (
                          <span className="text-muted-foreground text-xs">-</span>
                        )}
                      </TableCell>

                      {/* Customer Invoicing Cell */}
                      <TableCell className="py-3">
                        {isFranchiseeUser(user) ? (
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={hasFranchiseeCustomerInvoicingAccess(user)}
                              disabled={togglingInvoicingUid === user.uid}
                              onCheckedChange={(checked) => handleToggleCustomerInvoicingAccess(user, checked)}
                              className="data-[state=checked]:bg-[#095c7b]"
                              aria-label={`Toggle Customer Invoicing access for ${user.displayName || user.email}`}
                            />
                            {hasFranchiseeCustomerInvoicingAccess(user) ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap text-[10px] font-semibold px-1.5">
                                <Receipt className="mr-1 h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                Allowed
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground text-[11px]">Off</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">-</span>
                        )}
                      </TableCell>

                      {/* Telephony Provider Cell */}
                      <TableCell className="py-3">
                        {user.preferredTelephonyProvider === '8x8' ? (
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap text-[11px] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mr-1.5 inline-block" aria-hidden="true"></span> 8x8 Work{user.eightByEightExtension ? ` (${user.eightByEightExtension})` : ''}
                          </Badge>
                        ) : user.preferredTelephonyProvider === 'telcode' ? (
                          <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 whitespace-nowrap text-[11px] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 mr-1.5 inline-block" aria-hidden="true"></span> Telcode
                          </Badge>
                        ) : user.preferredTelephonyProvider === 'dialpad' ? (
                          <Badge className="bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 whitespace-nowrap text-[11px] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-600 mr-1.5 inline-block" aria-hidden="true"></span> Dialpad
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs font-normal">Default</span>
                        )}
                      </TableCell>

                      {/* 2FA Method Cell */}
                      <TableCell className="py-3">
                        {!isUser2FAActive(user) ? (
                          <span className="text-muted-foreground text-xs font-normal">Off</span>
                        ) : isFranchiseeUser(user) ? (
                          user.twoFactorMethod === 'email' ? (
                            <Badge className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 whitespace-nowrap text-[11px] font-medium">
                              <Mail className="mr-1 h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" /> Email 2FA
                            </Badge>
                          ) : user.twoFactorMethod === 'totp' ? (
                            <Badge className="bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 whitespace-nowrap text-[11px] font-medium">
                              <Key className="mr-1 h-3 w-3 text-purple-600 dark:text-purple-400" aria-hidden="true" /> Google Auth
                            </Badge>
                          ) : user.twoFactorMethod === 'sms' ? (
                            <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 whitespace-nowrap text-[11px] font-medium">
                              <Smartphone className="mr-1 h-3 w-3 text-blue-600 dark:text-blue-400" aria-hidden="true" /> SMS 2FA
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap text-[11px] font-medium">
                              <ShieldCheck className="mr-1 h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> Auth / SMS
                            </Badge>
                          )
                        ) : user.twoFactorMethod === 'totp' ? (
                          <Badge className="bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 whitespace-nowrap text-[11px] font-medium">
                            <Key className="mr-1 h-3 w-3 text-purple-600 dark:text-purple-400" aria-hidden="true" /> Google Auth
                          </Badge>
                        ) : (
                          <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 whitespace-nowrap text-[11px] font-medium">
                            <Smartphone className="mr-1 h-3 w-3 text-blue-600 dark:text-blue-400" aria-hidden="true" /> SMS 2FA
                          </Badge>
                        )}
                      </TableCell>

                      {/* 2FA Contact Readiness Cell */}
                      <TableCell className="py-3">
                        {(() => {
                          if (!isFranchiseeUser(user)) {
                            return <span className="text-muted-foreground text-xs">-</span>;
                          }

                          const hasMobile = Boolean((user.mobileNumber || user.phoneNumber || '').toString().trim());
                          const hasPersonalEmail = Boolean((user.personalEmail || '').toString().trim());
                          const isConfirmed = Boolean(user.contactDetailsConfirmed || user.mobileVerified);

                          if (isConfirmed) {
                            return (
                              <div className="flex flex-col gap-0.5">
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap text-[11px] font-medium w-fit flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                  Confirmed
                                </Badge>
                                <span className="text-[10px] text-muted-foreground">
                                  {user.contactDetailsConfirmedAt
                                    ? new Date(user.contactDetailsConfirmedAt).toLocaleDateString('en-AU')
                                    : 'Verified'}
                                </span>
                              </div>
                            );
                          }

                          if (hasMobile && hasPersonalEmail) {
                            return (
                              <div className="flex flex-col gap-1">
                                <Badge className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 whitespace-nowrap text-[11px] font-medium w-fit flex items-center gap-1">
                                  <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                  Pending Confirmation
                                </Badge>
                                <div className="flex items-center gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy2FALink(user)}
                                    disabled={isGenerating2FALink === user.uid}
                                    className="text-[10px] text-[#095c7b] dark:text-[#38bdf8] hover:underline font-semibold flex items-center gap-0.5 cursor-pointer"
                                    title="Copy direct verification link"
                                  >
                                    {isGenerating2FALink === user.uid ? <Loader className="h-2.5 w-2.5" /> : 'Copy Link'}
                                  </button>
                                  <span className="text-[9px] text-muted-foreground" aria-hidden="true">&bull;</span>
                                  <button
                                    type="button"
                                    onClick={() => handleSend2FALink(user)}
                                    disabled={isSending2FALink === user.uid}
                                    className="text-[10px] text-slate-600 dark:text-slate-400 hover:underline font-medium flex items-center gap-0.5 cursor-pointer"
                                    title="Send verification email to work address"
                                  >
                                    {isSending2FALink === user.uid ? <Loader className="h-2.5 w-2.5" /> : 'Email Link'}
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="flex flex-col gap-1">
                              {!hasMobile && !hasPersonalEmail ? (
                                <Badge className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300 whitespace-nowrap text-[11px] font-medium w-fit flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                                  Missing Mobile &amp; Email
                                </Badge>
                              ) : !hasMobile ? (
                                <Badge className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300 whitespace-nowrap text-[11px] font-medium w-fit flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                                  Missing Mobile
                                </Badge>
                              ) : (
                                <Badge className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 whitespace-nowrap text-[11px] font-medium w-fit flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                  Missing Backup Email
                                </Badge>
                              )}
                              <div className="flex items-center gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleCopy2FALink(user)}
                                  disabled={isGenerating2FALink === user.uid}
                                  className="text-[10px] text-[#095c7b] dark:text-[#38bdf8] hover:underline font-semibold flex items-center gap-0.5 cursor-pointer"
                                  title="Copy direct verification link"
                                >
                                  {isGenerating2FALink === user.uid ? <Loader className="h-2.5 w-2.5" /> : 'Copy Link'}
                                </button>
                                <span className="text-[9px] text-muted-foreground" aria-hidden="true">&bull;</span>
                                <button
                                  type="button"
                                  onClick={() => handleSend2FALink(user)}
                                  disabled={isSending2FALink === user.uid}
                                  className="text-[10px] text-slate-600 dark:text-slate-400 hover:underline font-medium flex items-center gap-0.5 cursor-pointer"
                                  title="Send verification email to work address"
                                >
                                  {isSending2FALink === user.uid ? <Loader className="h-2.5 w-2.5" /> : 'Email Link'}
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </TableCell>

                      {/* Account Status Cell */}
                      <TableCell className="py-3">
                        {user.disabled ? (
                          <Badge variant="destructive" className="text-[11px] font-medium px-2 py-0.5">
                            Disabled
                          </Badge>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 px-2 py-0.5 rounded-full">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                            Active
                          </span>
                        )}
                      </TableCell>

                      {/* Consolidated & Accessible Actions Cell */}
                      <TableCell className="text-right whitespace-nowrap pr-3.5 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {isFranchiseeUser(user) && canImpersonateFranchisees && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs font-semibold text-[#095c7b] border-[#095c7b]/30 bg-[#095c7b]/5 hover:bg-[#095c7b] hover:text-white transition-colors gap-1.5 rounded-lg"
                              onClick={() => handleLoginAsFranchisee(user)}
                              disabled={impersonatingUid === user.uid}
                              title={`Login as ${user.displayName || user.email} (Franchisee View & Debug)`}
                            >
                              {impersonatingUid === user.uid ? (
                                <Loader className="h-3.5 w-3.5" />
                              ) : (
                                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span className="hidden xl:inline">Login as Franchisee</span>
                            </Button>
                          )}

                          {!isFranchiseeUser(user) && isOriginalAdmin && user.uid !== userProfile?.uid && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs font-semibold text-[#095c7b] border-[#095c7b]/30 bg-[#095c7b]/5 hover:bg-[#095c7b] hover:text-white transition-colors gap-1.5 rounded-lg"
                              onClick={() => handleLoginAsUser(user)}
                              disabled={impersonatingUid === user.uid}
                              title={`Login as ${user.displayName || user.email} (Preview Side Menu & Page Access)`}
                            >
                              {impersonatingUid === user.uid ? (
                                <Loader className="h-3.5 w-3.5" />
                              ) : (
                                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span className="hidden xl:inline">Login as User</span>
                            </Button>
                          )}

                          {canManageUserInSettings(userProfile, user, userProfile?.uid) ? (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 text-xs font-medium rounded-lg gap-1 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                                onClick={() => setUserToEdit(user)}
                                title="Edit User Details"
                              >
                                <Edit className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                                <span className="hidden sm:inline">Edit</span>
                              </Button>

                              <Button
                                variant="outline"
                                size="icon"
                                className="h-8 w-8 rounded-lg text-amber-600 border-slate-200 dark:border-slate-800 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                                onClick={() => {
                                  setUserToResetPassword(user);
                                  const defaultPass = generateRandomPassword();
                                  setResetPasswordInput(defaultPass);
                                  setShowPasswordText(true);
                                  setSelectedEmailType('password_reset');
                                }}
                                title="Reset Password & Send Branded Credentials Email"
                              >
                                <Key className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200 bg-slate-50">
                              Protected
                            </Badge>
                          )}

                          {/* More Actions Dropdown Menu with clear labels for all actions */}
                          {canManageUserInSettings(userProfile, user, userProfile?.uid) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg border-slate-200 dark:border-slate-800"
                                  aria-label={`More actions for ${user.displayName || user.email}`}
                                >
                                  <MoreHorizontal className="h-4 w-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-56 rounded-xl p-1.5 shadow-lg">
                                <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                                  {user.displayName || user.email}
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />

                                <DropdownMenuItem onClick={() => setUserToEdit(user)} className="cursor-pointer text-xs rounded-lg py-2">
                                  <Edit className="mr-2 h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                                  Edit User Profile &amp; Roles
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => {
                                    setUserToResetPassword(user);
                                    const defaultPass = generateRandomPassword();
                                    setResetPasswordInput(defaultPass);
                                    setShowPasswordText(true);
                                    setSelectedEmailType('password_reset');
                                  }}
                                  className="cursor-pointer text-xs rounded-lg py-2"
                                >
                                  <Key className="mr-2 h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                                  Set Password &amp; Send Credentials
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => handleSendResetEmail(user.email)}
                                  disabled={isSendingReset === user.email}
                                  className="cursor-pointer text-xs rounded-lg py-2"
                                >
                                  <Mail className="mr-2 h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                  Send Password Reset Link
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => handleNotifySingle(user)}
                                  className="cursor-pointer text-xs rounded-lg py-2"
                                >
                                  <BellRing className="mr-2 h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                  Send In-App Alert
                                </DropdownMenuItem>

                                {!isFranchiseeUser(user) && isOriginalAdmin && user.uid !== userProfile?.uid && (
                                  <DropdownMenuItem
                                    onClick={() => handleLoginAsUser(user)}
                                    disabled={impersonatingUid === user.uid}
                                    className="cursor-pointer text-xs rounded-lg py-2 font-semibold text-[#095c7b]"
                                  >
                                    <LogIn className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                                    Login as User
                                  </DropdownMenuItem>
                                )}

                                {isFranchiseeUser(user) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuLabel className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                                      Franchisee Actions
                                    </DropdownMenuLabel>
                                    {canImpersonateFranchisees && (
                                      <DropdownMenuItem
                                        onClick={() => handleLoginAsFranchisee(user)}
                                        disabled={impersonatingUid === user.uid}
                                        className="cursor-pointer text-xs rounded-lg py-2 font-semibold text-[#095c7b]"
                                      >
                                        <LogIn className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                                        Login as Franchisee
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem
                                      onClick={() => handleCopy2FALink(user)}
                                      disabled={isGenerating2FALink === user.uid}
                                      className="cursor-pointer text-xs rounded-lg py-2"
                                    >
                                      <Copy className="mr-2 h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                      Copy 2FA Confirmation Link
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handleSend2FALink(user)}
                                      disabled={isSending2FALink === user.uid}
                                      className="cursor-pointer text-xs rounded-lg py-2"
                                    >
                                      <Send className="mr-2 h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                                      Email 2FA Confirmation Link
                                    </DropdownMenuItem>
                                  </>
                                )}

                                {!isVerified && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onClick={() => handleResendVerificationEmail(user)}
                                      disabled={isResendingVerification === user.uid}
                                      className="cursor-pointer text-xs rounded-lg py-2"
                                    >
                                      <MailCheck className="mr-2 h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                      Resend Verification Email
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handleManualVerifyUser(user)}
                                      disabled={isManualVerifying === user.uid}
                                      className="cursor-pointer text-xs rounded-lg py-2 text-emerald-700"
                                    >
                                      <ShieldCheck className="mr-2 h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                      Mark Email Verified
                                    </DropdownMenuItem>
                                  </>
                                )}

                                <DropdownMenuSeparator />

                                <DropdownMenuItem
                                  onClick={() => setUserToToggle(user)}
                                  className="cursor-pointer text-xs rounded-lg py-2"
                                >
                                  {user.disabled ? (
                                    <>
                                      <UserCheck className="mr-2 h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                      <span className="text-emerald-700 font-medium">Enable User Account</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserX className="mr-2 h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                                      <span className="text-amber-700 font-medium">Disable User Account</span>
                                    </>
                                  )}
                                </DropdownMenuItem>

                                {isSuperAdmin && (
                                  <DropdownMenuItem
                                    onClick={() => setUserToDelete(user)}
                                    disabled={SUPER_ADMIN_UIDS.includes(user.uid) || user.uid === userProfile?.uid}
                                    className="cursor-pointer text-xs rounded-lg py-2 text-rose-600 focus:text-rose-700 focus:bg-rose-50"
                                  >
                                    <Trash2 className="mr-2 h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                                    Delete User Permanently
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={11} className="h-36 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2 py-8">
                      <div className="h-10 w-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                        <User className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="font-semibold text-sm text-foreground">No matching users found</p>
                      <p className="text-xs text-muted-foreground max-w-md">
                        {isAnyFilterActive
                          ? 'No users match your active filters (name, email, role, email verification, or 2FA).'
                          : activeTab === 'disabled'
                            ? 'No disabled users in the system.'
                            : activeTab === 'active'
                              ? 'No active users in the system.'
                              : 'No users found in the system.'}
                      </p>
                      {isAnyFilterActive && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleResetFilters}
                          className="mt-1.5 h-8 text-xs gap-1.5 rounded-lg"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Clear all filters
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          {/* Table Pagination & Row Count Footer */}
          {processedUsers.length > 0 && (
            <div className="border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 px-4 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 text-muted-foreground">
                <span>
                  Showing{' '}
                  <strong className="text-foreground">
                    {pageSize <= 0 ? 1 : (currentPage - 1) * pageSize + 1}
                  </strong>
                  {' '}&ndash;{' '}
                  <strong className="text-foreground">
                    {pageSize <= 0 ? processedUsers.length : Math.min(currentPage * pageSize, processedUsers.length)}
                  </strong>{' '}
                  of <strong className="text-foreground">{processedUsers.length}</strong> users
                </span>

                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground hidden sm:inline">Rows:</span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(val) => {
                      setPageSize(Number(val));
                      setCurrentPage(1);
                    }}
                  >
                    <SelectTrigger className="h-7 w-[76px] text-xs bg-white dark:bg-slate-950 rounded-lg px-2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                      <SelectItem value="0">All</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {pageSize > 0 && totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                    className="h-7 px-2.5 text-xs bg-white dark:bg-slate-950 rounded-lg"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Prev
                  </Button>
                  <span className="text-xs font-medium px-2 text-foreground">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                    className="h-7 px-2.5 text-xs bg-white dark:bg-slate-950 rounded-lg"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5 ml-1" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={!!userToDelete} onOpenChange={(open) => !open && setUserToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="h-5 w-5" aria-hidden="true" /> Delete User Account Permanently?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <span>
                Are you sure you want to completely delete the user account for{' '}
                <strong className="text-foreground">{userToDelete?.displayName || userToDelete?.email}</strong> ({userToDelete?.email})?
              </span>
              <span className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/80 dark:border-rose-900 dark:bg-rose-950/40 p-2.5 text-xs text-rose-700 dark:text-rose-300 font-medium mt-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
                <span>
                  Warning: This action CANNOT be undone. The user will be permanently removed from both <strong>Firebase Authentication</strong> and the <strong>Firestore Database</strong>.
                </span>
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingUser}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUser}
              disabled={isDeletingUser}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold"
            >
              {isDeletingUser ? <Loader /> : 'Delete User Permanently'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showUnlinkConfirm} onOpenChange={setShowUnlinkConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <Unlink className="h-5 w-5" /> Unlink User from Franchisee?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span>
                Are you sure you want to completely remove the franchisee link for{' '}
                <strong className="text-foreground">{userToEdit?.displayName || userToEdit?.email}</strong>?
              </span>
              <span className="block text-xs text-muted-foreground pt-1">
                This will remove all franchisee association fields from the user document, update the franchisee records, and archive the link history.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUnlinking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleUnlinkFranchisee}
              disabled={isUnlinking}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              {isUnlinking ? <Loader /> : 'Unlink User'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!userToToggle} onOpenChange={(open) => !open && setUserToToggle(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will {userToToggle?.disabled ? 'enable' : 'disable'} the user account for{' '}
              <span className="font-bold">{userToToggle?.displayName}</span>.
              {userToToggle?.disabled ? ' They will be able to log in again.' : ' They will no longer be able to log in.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isToggling}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleToggleActivation} disabled={isToggling} className={userToToggle?.disabled ? '' : 'bg-destructive hover:bg-destructive/90'}>
              {isToggling ? <Loader /> : (userToToggle?.disabled ? 'Enable' : 'Disable')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBulkLogoutConfirm} onOpenChange={setShowBulkLogoutConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Force Log Out {selectedUserIds.length} Users?</AlertDialogTitle>
            <AlertDialogDescription>
              This will invalidate the current sessions for all selected users. They will be immediately redirected to the sign-in page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkLoggingOut}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkLogout} disabled={isBulkLoggingOut}>
              {isBulkLoggingOut ? <Loader /> : 'Force Log Out'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!userToEdit} onOpenChange={(open) => !open && setUserToEdit(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[650px]">
          <DialogHeader>
            <DialogTitle>Edit User: {userToEdit?.displayName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-3 pb-2 border-b">
              <div className="space-y-1.5">
                <Label htmlFor="edit-first-name">First Name</Label>
                <Input
                  id="edit-first-name"
                  value={newFirstName}
                  onChange={(e) => setNewFirstName(e.target.value)}
                  placeholder="e.g. John"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-last-name">Last Name</Label>
                <Input
                  id="edit-last-name"
                  value={newLastName}
                  onChange={(e) => setNewLastName(e.target.value)}
                  placeholder="e.g. Smith"
                />
              </div>
            </div>

            <div className="space-y-1.5 pb-2 border-b">
              <Label htmlFor="edit-login-email">Login Email Address</Label>
              <Input
                id="edit-login-email"
                type="email"
                value={newLoginEmail}
                onChange={(e) => setNewLoginEmail(e.target.value)}
                placeholder="e.g. user@mailplus.com.au"
              />
              <p className="text-[11px] text-muted-foreground">
                Updates both Firebase Authentication login email and user profile email.
              </p>
            </div>

            {newAssignedRoles.includes('Franchisee') ? (
              <div className="space-y-1 pb-1">
                <Label>User Role</Label>
                <div>
                  <Badge variant="secondary" className="font-semibold text-xs px-2.5 py-1 bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950 dark:text-amber-200">
                    Franchisee
                  </Badge>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Assigned Roles
                    </Label>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {newAssignedRoles.length} {newAssignedRoles.length === 1 ? 'role' : 'roles'} selected
                    </span>
                  </div>
                  <MultiSelectCombobox
                    options={[
                      'user', 'Outbound Admin', 'admin', 'Field Sales', 'Field Sales Admin', 'Lead Gen', 'Lead Gen Admin',
                      'Franchisee', 'Dashback', 'Sales Manager', 'Account Managers', 'Account Manager', 'Marketing Manager', 'Marketing Specialist',
                      'Customer Success', 'Customer Service', 'Operations', 'Finance', 'Debt Management', 'Finance Manager', 'Data Admin',
                    ]
                      .filter((role) => {
                        const isScopedActor =
                          isMarketingSpecialistRole(userProfile) ||
                          userProfile?.uid === SUPER_ADMIN_REQUIRING_APPROVAL_UID;
                        if (isScopedActor && isTargetAdminOrManager({ activeRole: role as UserRole })) {
                          return false;
                        }
                        return true;
                      })
                      .map((role) => ({ value: role, label: role }))}
                    selected={newAssignedRoles as string[]}
                    onSelectedChange={(nextSelected) => {
                      const hadFranchisee = newAssignedRoles.includes('Franchisee');
                      const hasFranchisee = nextSelected.includes('Franchisee');
                      let resolvedRoles: UserRole[];
                      if (!hadFranchisee && hasFranchisee) {
                        resolvedRoles = ['Franchisee'];
                      } else if (hadFranchisee && nextSelected.length > 1) {
                        resolvedRoles = nextSelected.filter((r) => r !== 'Franchisee') as UserRole[];
                      } else {
                        resolvedRoles = nextSelected as UserRole[];
                      }
                      setNewAssignedRoles(resolvedRoles);
                      if (resolvedRoles.length > 0 && !resolvedRoles.includes(newDefaultRole as UserRole)) {
                        setNewDefaultRole(resolvedRoles[0]);
                      }
                    }}
                    placeholder="Select roles..."
                    searchPlaceholder="Search roles..."
                    emptyMessage="No matching roles"
                    sortAlphabetically={true}
                    className="w-full"
                  />
                  <p className="text-[11px] text-slate-500">
                    Select one or more roles. Assigning Franchisee is exclusive and replaces internal roles.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="default-role-select" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Default Role
                  </Label>
                  <Select value={newDefaultRole} onValueChange={(value) => setNewDefaultRole(value as UserRole)}>
                    <SelectTrigger id="default-role-select">
                      <SelectValue placeholder="Select default role" />
                    </SelectTrigger>
                    <SelectContent>
                      {newAssignedRoles.map((role) => (
                        <SelectItem key={role} value={role}>{role}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="linked-manager-select" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Manager
                  </Label>
                  <SearchableSelect
                    id="linked-manager-select"
                    value={newManagerId}
                    onValueChange={(val) => setNewManagerId(val)}
                    options={availableManagers.map((m) => ({
                      value: m.uid,
                      label: m.displayName || m.email,
                      sublabel: m.defaultRole || m.role || m.email,
                    }))}
                    placeholder="Select a Manager (optional)..."
                    searchPlaceholder="Search users by name or role..."
                    emptyMessage="No matching users found"
                    clearable={true}
                    sortAlphabetically={true}
                    className="w-full"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Link a manager to this user. Applies to all non-franchisee users.
                  </p>
                </div>
              </>
            )}
            {userToEdit && (userToEdit.franchiseeId || userToEdit.franchisee || (userToEdit.linkedFranchiseeIds && userToEdit.linkedFranchiseeIds.length > 0)) && (
              <div className="flex items-center justify-between p-3 rounded-md bg-amber-50 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900 text-xs">
                <div>
                  <span className="font-semibold text-amber-900 dark:text-amber-200">Currently Linked Franchise: </span>
                  <span className="text-amber-800 dark:text-amber-300 font-medium">{userToEdit.franchisee || userToEdit.franchiseeId || 'Linked'}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs border-amber-300 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200"
                  onClick={() => setShowUnlinkConfirm(true)}
                >
                  <Unlink className="mr-1.5 h-3.5 w-3.5 text-amber-600" />
                  Unlink User Completely
                </Button>
              </div>
            )}
            {newAssignedRoles.includes('Franchisee') && (
              <div className="space-y-4 border p-3.5 rounded-md bg-muted/30 text-sm">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-[#095c7b]" />
                      Linked Franchise Entities ({newLinkedFranchisees.length})
                    </Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                      onClick={() => {
                        setNewLinkedFranchisees(prev => [
                          ...prev,
                          { franchiseeId: '', franchiseeName: '', relationship: 'owner', isDefault: prev.length === 0 }
                        ]);
                      }}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add Franchise
                    </Button>
                  </div>

                  {newLinkedFranchisees.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic py-2">No franchises currently linked. Click &quot;Add Franchise&quot; above to link this user account to a franchise.</p>
                  ) : (
                    <div className="space-y-2">
                      {newLinkedFranchisees.map((item, index) => (
                        <div key={index} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-md bg-white border border-border dark:bg-slate-900 shadow-xs">
                          <div className="flex-1">
                            <Select
                              value={item.franchiseeId || 'none'}
                              onValueChange={(val) => {
                                const selectedFr = allFranchisees.find(f => String(f.internalId) === val);
                                const name = selectedFr ? selectedFr.name : val;
                                setNewLinkedFranchisees(prev => prev.map((f, i) => i === index ? {
                                  ...f,
                                  franchiseeId: val === 'none' ? '' : val,
                                  franchiseeName: name
                                } : f));
                              }}
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Select franchise..." />
                              </SelectTrigger>
                              <SelectContent className="max-h-60">
                                <SelectItem value="none">
                                  <span className="text-muted-foreground italic">(Select Franchise)</span>
                                </SelectItem>
                                {allFranchisees.map((fr) => (
                                  <SelectItem key={fr.internalId} value={String(fr.internalId)}>
                                    {fr.name || 'Unnamed'} ({fr.internalId})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="w-full sm:w-28">
                            <Select
                              value={item.relationship}
                              onValueChange={(val: 'owner' | 'investor') => {
                                setNewLinkedFranchisees(prev => prev.map((f, i) => i === index ? { ...f, relationship: val } : f));
                              }}
                            >
                              <SelectTrigger className="h-8 text-xs capitalize">
                                <SelectValue placeholder="Role" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="owner">Owner</SelectItem>
                                <SelectItem value="investor">Investor</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant={item.isDefault ? 'default' : 'outline'}
                              size="sm"
                              className={`h-8 px-2 text-[11px] font-medium ${item.isDefault ? 'bg-[#095c7b] text-white hover:bg-[#074760]' : 'text-muted-foreground hover:text-foreground'}`}
                              onClick={() => {
                                setNewLinkedFranchisees(prev => prev.map((f, i) => ({ ...f, isDefault: i === index })));
                              }}
                              title={item.isDefault ? 'Primary / Default Franchise' : 'Set as Default Franchise'}
                            >
                              {item.isDefault ? 'Primary' : 'Set Primary'}
                            </Button>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
                              onClick={() => {
                                setNewLinkedFranchisees(prev => {
                                  const filtered = prev.filter((_, i) => i !== index);
                                  if (item.isDefault && filtered.length > 0) {
                                    filtered[0].isDefault = true;
                                  }
                                  return filtered;
                                });
                              }}
                              title="Remove link"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">Link one or multiple franchise entities to this single user account. The user will be able to switch between them from the header bar after logging in.</p>
                </div>

                <div className="space-y-2 pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Historical Franchisee Access (Former Owner)</Label>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {newHistoricalFranchiseeIds.length} selected
                    </span>
                  </div>
                  <MultiSelectCombobox
                    options={Array.from(
                      new Map<string, { value: string; label: string }>([
                        ...allFranchisees.map((fr): [string, { value: string; label: string }] => [
                          String(fr.internalId),
                          {
                            value: String(fr.internalId),
                            label: `${fr.name || 'Unnamed'} (${fr.internalId})`,
                          },
                        ]),
                        ...newHistoricalFranchiseeIds
                          .filter((id) => !allFranchisees.some((fr) => String(fr.internalId) === id))
                          .map((id): [string, { value: string; label: string }] => [
                            id,
                            { value: id, label: `Legacy Franchisee (${id})` },
                          ]),
                      ]).values()
                    )}
                    selected={newHistoricalFranchiseeIds}
                    onSelectedChange={setNewHistoricalFranchiseeIds}
                    placeholder="Select historical franchisees..."
                    searchPlaceholder="Search franchisee name or ID..."
                    emptyMessage="No matching franchisees"
                    sortAlphabetically={true}
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      value={newLegacyFranchiseeIdInput}
                      onChange={(e) => setNewLegacyFranchiseeIdInput(e.target.value)}
                      placeholder="Add deleted NetSuite Franchisee ID (e.g. 1818654)"
                      className="h-8 text-xs flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs shrink-0"
                      onClick={() => {
                        const clean = newLegacyFranchiseeIdInput.trim();
                        if (!clean) return;
                        setNewHistoricalFranchiseeIds((prev) =>
                          Array.from(new Set([...prev, clean]))
                        );
                        setNewLegacyFranchiseeIdInput('');
                      }}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      Add Legacy ID
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Grants a former owner read access to their historical leads and pre-takeover invoices (up to their endDate in ownership history).
                  </p>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Personal Backup Email Address</Label>
                  <Input
                    type="email"
                    value={newPersonalEmail}
                    onChange={(e) => setNewPersonalEmail(e.target.value)}
                    placeholder="e.g. personal.email@gmail.com"
                  />
                  <p className="text-[11px] text-muted-foreground">External emergency contact used for 2FA recovery.</p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Receipt className="h-3.5 w-3.5 text-[#095c7b]" />
                        Customer Invoicing Page Access
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Allow this franchisee user to access the Customer Invoicing hub and Create Invoice pages.
                      </p>
                    </div>
                    <Switch
                      checked={newCustomerInvoicingAccess}
                      onCheckedChange={setNewCustomerInvoicingAccess}
                      className="data-[state=checked]:bg-[#095c7b]"
                    />
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        2FA Contact Details Confirmed
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Franchisee mobile verified via SMS passcode and personal backup email confirmed.
                      </p>
                    </div>
                    <Switch
                      checked={newContactDetailsConfirmed}
                      onCheckedChange={setNewContactDetailsConfirmed}
                      className="data-[state=checked]:bg-emerald-600"
                    />
                  </div>
                  {userToEdit?.contactDetailsConfirmedAt && (
                    <p className="text-[10px] text-slate-500 font-mono">
                      Confirmed on: {new Date(userToEdit.contactDetailsConfirmedAt).toLocaleString('en-AU')}
                    </p>
                  )}
                </div>
                <div className="pt-2 border-t space-y-3">
                  <Label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">BUSINESS & BANK DETAILS</Label>
                  <div className="space-y-2">
                    <Label className="text-xs">ABN (Australian Business Number)</Label>
                    <Input
                      value={newAbn}
                      onChange={(e) => setNewAbn(e.target.value)}
                      placeholder="e.g. 12 345 678 901"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">BSB</Label>
                      <Input
                        value={newBsb}
                        onChange={(e) => setNewBsb(e.target.value)}
                        placeholder="000-000"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label className="text-xs">Bank Account Number</Label>
                      <Input
                        value={newAccountNumber}
                        onChange={(e) => setNewAccountNumber(e.target.value)}
                        placeholder="12345678"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Bank Account Name</Label>
                    <Input
                      value={newAccountName}
                      onChange={(e) => setNewAccountName(e.target.value)}
                      placeholder="e.g. Smith Logistics Pty Ltd"
                    />
                  </div>
                </div>
                <div className="pt-2 border-t space-y-3">
                  <Label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">ADDRESS DETAILS</Label>
                  <div className="space-y-2">
                    <Label className="text-xs">Street Address</Label>
                    <Input
                      value={newStreet}
                      onChange={(e) => setNewStreet(e.target.value)}
                      placeholder="123 High Street"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Suburb</Label>
                      <Input
                        value={newSuburb}
                        onChange={(e) => setNewSuburb(e.target.value)}
                        placeholder="Sydney"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">State</Label>
                      <Input
                        value={newState}
                        onChange={(e) => setNewState(e.target.value)}
                        placeholder="NSW"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Postcode</Label>
                      <Input
                        value={newPostcode}
                        onChange={(e) => setNewPostcode(e.target.value)}
                        placeholder="2000"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
            {newAssignedRoles.includes('Field Sales') && (
              <>
                <div className="space-y-2">
                  <Label>Account Manager</Label>
                  <Select value={newLinkedSalesRep} onValueChange={setNewLinkedSalesRep}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select an Account Manager" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Kerina Helliwell">Kerina Helliwell</SelectItem>
                      <SelectItem value="Lee Russell">Lee Russell</SelectItem>
                      <SelectItem value="Luke Forbes">Luke Forbes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>BDR</Label>
                  <Select value={newLinkedBDR} onValueChange={setNewLinkedBDR}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a BDR" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeBDRs.map((bdr) => (
                        <SelectItem key={bdr.uid} value={bdr.displayName || bdr.email}>
                          {bdr.displayName || bdr.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="mobile-number">Mobile Number</Label>
              <Input id="mobile-number" value={newMobileNumber} onChange={(e) => setNewMobileNumber(e.target.value)} placeholder="e.g. 0412345678" />
            </div>

            {/* 2FA Security Section */}
            <div className="rounded-lg border p-4 bg-slate-50/50 dark:bg-slate-900/50 space-y-3">
              {(() => {
                const isTargetFranchisee = (userToEdit ? isFranchiseeUser(userToEdit) : false) || newAssignedRoles.includes('Franchisee') || newDefaultRole === 'Franchisee';
                return (
                  <>
                    <div className="space-y-1">
                      <Label className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                        <ShieldCheck className="h-4 w-4 text-[#095c7b]" />
                        Two-Factor Authentication (2FA)
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {isTargetFranchisee
                          ? "Configure 2FA for this franchisee account. On login, they can choose between Google Authenticator or SMS."
                          : "Choose the required 2FA verification method for this user on login."}
                      </p>
                    </div>

                    <Select
                      value={newTwoFactorOption}
                      onValueChange={(val: 'disabled' | 'flexible' | 'sms' | 'totp' | 'email') => {
                        if (val === 'sms' && !newMobileNumber?.trim()) {
                          toast({
                            variant: 'destructive',
                            title: 'Mobile Number Required',
                            description: 'A mobile number must be entered for this user before enabling SMS 2FA.',
                          });
                          return;
                        }
                        setNewTwoFactorOption(val);
                      }}
                      disabled={!(isSuperAdmin || (isRealAdmin && isTargetFranchisee))}
                    >
                      <SelectTrigger className="bg-background">
                        <SelectValue placeholder="Select 2FA Method" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="disabled">Disabled (No 2FA Required)</SelectItem>
                        {isTargetFranchisee ? (
                          <>
                            <SelectItem value="flexible">
                              Enabled (User Selects Google Authenticator or SMS on Login)
                            </SelectItem>
                            <SelectItem value="totp">Google Authenticator Only (TOTP App Code)</SelectItem>
                            <SelectItem value="sms" disabled={!newMobileNumber?.trim()}>
                              SMS Verification Only {!newMobileNumber?.trim() ? '(Requires Mobile Number)' : '(MailPlus SMS Gateway)'}
                            </SelectItem>
                            <SelectItem value="email">
                              Email Verification Only (Assigned by Admin)
                            </SelectItem>
                          </>
                        ) : (
                          <>
                            <SelectItem value="sms" disabled={!newMobileNumber?.trim()}>
                              SMS Verification {!newMobileNumber?.trim() ? '(Requires Mobile Number)' : '(MailPlus SMS Gateway)'}
                            </SelectItem>
                            <SelectItem value="totp">Google Authenticator (TOTP App Code)</SelectItem>
                          </>
                        )}
                      </SelectContent>
                    </Select>

                    {!(isSuperAdmin || (isRealAdmin && isTargetFranchisee)) && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        * Only Super Administrators can configure 2FA requirements for staff accounts.
                      </p>
                    )}

                    {newTwoFactorOption === 'email' && (
                      <div className="text-xs space-y-1 bg-amber-50/70 dark:bg-amber-950/40 p-2.5 rounded border border-amber-200/70 dark:border-amber-800/40">
                        <div className="font-medium text-amber-900 dark:text-amber-300 flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5 text-amber-600" />
                          Admin-Assigned Email 2FA
                        </div>
                        <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                          A 6-digit verification code will be sent to this franchisee&apos;s login email address on sign-in. Franchisees cannot choose or override this method.
                        </p>
                      </div>
                    )}

                    {newTwoFactorOption === 'flexible' && (
                      <div className="text-xs space-y-1 bg-emerald-50/70 dark:bg-emerald-950/40 p-2.5 rounded border border-emerald-200/70 dark:border-emerald-800/40">
                        <div className="font-medium text-emerald-900 dark:text-emerald-300 flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          Dual-Method 2FA Enabled
                        </div>
                        <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                          This franchisee will be required to authenticate with 2FA when logging in. They will be able to select between <strong>Google Authenticator</strong> and <strong>SMS Text Message</strong>.
                        </p>
                      </div>
                    )}

                    {newTwoFactorOption === 'sms' && !newMobileNumber && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5" /> A valid Mobile Number above is required for SMS code delivery.
                      </p>
                    )}

                    {newTwoFactorOption === 'totp' && (
                      <div className="text-xs space-y-1 bg-purple-50/60 dark:bg-purple-950/40 p-2.5 rounded border border-purple-200/60 dark:border-purple-800/40">
                        <div className="font-medium text-purple-900 dark:text-purple-300 flex items-center gap-1">
                          <Key className="h-3.5 w-3.5 text-purple-600" />
                          {userToEdit?.totpConfirmed ? 'Google Authenticator Configured' : 'Setup Required on Next Login'}
                        </div>
                        <p className="text-[11px] text-purple-800/80 dark:text-purple-300/80">
                          {userToEdit?.totpConfirmed
                            ? 'User verifies rotating 6-digit codes generated in their Google Authenticator app.'
                            : 'User will be prompted with a QR code on their next login to connect their app.'}
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}

              {userToEdit && (userToEdit.requires2FA || isUser2FAActive(userToEdit)) && isSuperAdmin && (
                <div className="pt-2 border-t flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Having login or verification issues?</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs text-amber-600 border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                    disabled={isResetting2FA === userToEdit.uid}
                    onClick={() => handleReset2FA(userToEdit)}
                  >
                    {isResetting2FA === userToEdit.uid ? <Loader className="h-3 w-3 mr-1" /> : <RefreshCw className="h-3 w-3 mr-1" />}
                    Reset 2FA State
                  </Button>
                </div>
              )}
            </div>
            {!newAssignedRoles.includes('Franchisee') && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-900/40 space-y-3.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Phone className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                  <span>Telephony &amp; Dialer Routing</span>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="telephony-provider" className="text-xs font-semibold">Phone System Provider</Label>
                  <Select
                    value={newPreferredTelephonyProvider}
                    onValueChange={(val: any) => setNewPreferredTelephonyProvider(val)}
                  >
                    <SelectTrigger id="telephony-provider" className="bg-white dark:bg-slate-950">
                      <SelectValue placeholder="Select Phone System" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">
                        <span className="inline-flex items-center gap-2">
                          <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          <span>System Default (Follows Global Switch)</span>
                        </span>
                      </SelectItem>
                      {/* Telcode hidden — integration disabled
                      <SelectItem value="telcode">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />
                          <span>Telcode (User Override)</span>
                        </span>
                      </SelectItem>
                      */}
                      <SelectItem value="dialpad">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-purple-600" aria-hidden="true" />
                          <span>Dialpad (User Override)</span>
                        </span>
                      </SelectItem>
                      <SelectItem value="8x8">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                          <span>8x8 Work (User Override)</span>
                        </span>
                      </SelectItem>
                      {/* AirCall licenses suspended
                      <SelectItem value="aircall">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-teal-600" aria-hidden="true" />
                          <span>AirCall (User Override)</span>
                        </span>
                      </SelectItem>
                      */}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Controls whether this user inherits the global switch (8x8 Work) or is directly routed to Dialpad or 8x8 Work.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* AirCall number hidden — licenses suspended
                  <div className="space-y-1.5">
                    <Label htmlFor="aircall-number" className="text-xs">AirCall Number</Label>
                    <Input id="aircall-number" className="bg-white dark:bg-slate-950" value={newAircallPhoneNumber} onChange={(e) => setNewAircallPhoneNumber(e.target.value)} placeholder="e.g. +61298765432" />
                  </div>
                  */}
                  <div className="space-y-1.5">
                    <Label htmlFor="dialpad-number" className="text-xs">Dialpad Number</Label>
                    <Input id="dialpad-number" className="bg-white dark:bg-slate-950" value={newDialpadPhoneNumber} onChange={(e) => setNewDialpadPhoneNumber(e.target.value)} placeholder="e.g. +61298765432" />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="dialpad-user-id" className="text-xs">Dialpad User ID / Email</Label>
                    <Input id="dialpad-user-id" className="bg-white dark:bg-slate-950" value={newDialpadUserId} onChange={(e) => setNewDialpadUserId(e.target.value)} placeholder="e.g. rep@mailplus.com.au or Dialpad ID" />
                  </div>
                  {/* Telcode fields hidden — integration disabled
                  <div className="space-y-1.5">
                    <Label htmlFor="telcode-number" className="text-xs">Telcode Number</Label>
                    <Input id="telcode-number" className="bg-white dark:bg-slate-950" value={newTelcodePhoneNumber} onChange={(e) => setNewTelcodePhoneNumber(e.target.value)} placeholder="e.g. +61298765432" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="telcode-user-id" className="text-xs">Telcode User ID / Extension</Label>
                    <Input id="telcode-user-id" className="bg-white dark:bg-slate-950" value={newTelcodeUserId} onChange={(e) => setNewTelcodeUserId(e.target.value)} placeholder="e.g. ext 101 or Telcode ID" />
                  </div>
                  */}
                  <div className="space-y-1.5">
                    <Label htmlFor="eight-by-eight-extension" className="text-xs">8x8 Extension</Label>
                    <Input id="eight-by-eight-extension" className="bg-white dark:bg-slate-950" value={newEightByEightExtension} onChange={(e) => setNewEightByEightExtension(e.target.value)} placeholder="e.g. 301" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="eight-by-eight-number" className="text-xs">8x8 Phone Number</Label>
                    <Input id="eight-by-eight-number" className="bg-white dark:bg-slate-950" value={newEightByEightPhoneNumber} onChange={(e) => setNewEightByEightPhoneNumber(e.target.value)} placeholder="e.g. +61298765432" />
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUserToEdit(null)}>Cancel</Button>
            <Button onClick={handleUpdateUser} disabled={isUpdating || !newDefaultRole || newAssignedRoles.length === 0}>
              {isUpdating ? <Loader /> : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Direct Password Reset & Branded Credentials Email Dialog */}
      <Dialog open={!!userToResetPassword} onOpenChange={(open) => !open && setUserToResetPassword(null)}>
        <DialogContent className="max-w-md bg-white dark:bg-slate-950">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <Key className="h-5 w-5 text-amber-600" aria-hidden="true" /> Reset Password &amp; Send Credentials
            </DialogTitle>
            <DialogDescription>
              Directly reset the Firebase Auth password for{' '}
              <strong className="text-foreground">{userToResetPassword?.displayName || userToResetPassword?.email}</strong> ({userToResetPassword?.email}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="new-password-input">New Password</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="new-password-input"
                    type={showPasswordText ? "text" : "password"}
                    placeholder="Enter new password (min 6 chars)"
                    value={resetPasswordInput}
                    onChange={(e) => setResetPasswordInput(e.target.value)}
                    className="pr-10 font-mono"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-muted-foreground"
                    onClick={() => setShowPasswordText(!showPasswordText)}
                    aria-label={showPasswordText ? 'Hide password' : 'Show password'}
                  >
                    {showPasswordText ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const generated = generateRandomPassword();
                    setResetPasswordInput(generated);
                    setShowPasswordText(true);
                  }}
                  title="Generate Random Password"
                >
                  <RefreshCw className="h-4 w-4 mr-1" aria-hidden="true" /> Generate
                </Button>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <Label>Notification Email Type</Label>
              <Select value={selectedEmailType} onValueChange={(val: 'welcome' | 'password_reset' | 'none') => setSelectedEmailType(val)}>
                <SelectTrigger>
                  <SelectValue placeholder="Select notification email type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="password_reset">
                    <span className="inline-flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                      <span>Password Reset Notice Email (Recommended)</span>
                    </span>
                  </SelectItem>
                  <SelectItem value="welcome">
                    <span className="inline-flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Welcome to Prospect+ Email</span>
                    </span>
                  </SelectItem>
                  <SelectItem value="none">
                    <span className="inline-flex items-center gap-2">
                      <Ban className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Do Not Send Email</span>
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground pt-1">
                {selectedEmailType === 'password_reset' && 'Sends the branded "Password Reset Notice" email informing the user that their password was updated with their new login details.'}
                {selectedEmailType === 'welcome' && 'Sends the standard "Welcome to Prospect+" account creation email with login credentials.'}
                {selectedEmailType === 'none' && 'Resets password in Firebase Auth without sending an email notification.'}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setUserToResetPassword(null)} disabled={isDirectResetting}>
              Cancel
            </Button>
            <Button
              onClick={handleDirectPasswordReset}
              disabled={isDirectResetting || !resetPasswordInput.trim()}
              className="bg-primary hover:bg-primary/90"
            >
              {isDirectResetting ? <Loader className="h-4 w-4 mr-2" /> : <Key className="h-4 w-4 mr-2" />}
              Reset Password &amp; Send Email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </>
  );
}
