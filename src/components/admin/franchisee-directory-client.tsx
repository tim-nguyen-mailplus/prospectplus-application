'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { Franchisee, Operator, UserProfile } from '@/lib/types';
import { getAllFranchisees, getAllUsers, getOperatorsForFranchisee, updateFranchiseeCampaigns, logFranchiseeActivity, getFranchiseeCallActivities } from '@/services/firebase';
import { getOperatorFranchiseeTokens } from '@/lib/operator-franchisee-utils';
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony';
import { matchesPhoneSearch } from '@/lib/phone-utils';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Loader } from '@/components/ui/loader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  Search, MapPin, Download, RefreshCw, Tag, Upload, FileText, ExternalLink,
  Users, CreditCard, Building2, Calendar, Phone, PhoneCall, Mail, ShieldCheck, UserCheck,
  CheckCircle2, Info, UserX, AlertCircle, HeartHandshake, FileCheck, Landmark, Percent, X,
  MoreHorizontal, Eye, Pencil, History
} from 'lucide-react';
import { SmsDialog } from '@/components/sms-dialog';
import { EmailDialog } from '@/components/email-dialog';
import { useAuth } from '@/hooks/use-auth';
import { BulkImportOperators } from '@/components/admin/bulk-import-operators';
import { UploadAgreementDialog } from '@/components/admin/upload-agreement-dialog';
import { FranchiseeOwnershipHistoryCard } from '@/components/admin/franchisee-ownership-history-card';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';

export function getFranchiseeFeeBreakdown(f: Franchisee | null | undefined) {
  if (!f) {
    return {
      adminFeePercent: 0,
      marketingFeePercent: 0,
      headOfficeFeePercent: 0,
      totalFranchisorFeePercent: 0,
      franchiseeCommissionPercent: 100,
      hasFeeData: false,
    };
  }

  const rawAny = f as any;
  const feesObj =
    rawAny.franchisorFees && typeof rawAny.franchisorFees === 'object'
      ? rawAny.franchisorFees
      : {};

  const parseFeeToPercent = (val: any): number => {
    if (val == null || val === '') return 0;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      const hasPercent = trimmed.endsWith('%');
      const num = parseFloat(trimmed.replace('%', ''));
      if (isNaN(num)) return 0;
      if (!hasPercent && num > 0 && num < 1) return Number((num * 100).toFixed(2));
      return Number(num.toFixed(2));
    }
    if (typeof val === 'number') {
      if (isNaN(val)) return 0;
      if (val > 0 && val < 1) return Number((val * 100).toFixed(2));
      return Number(val.toFixed(2));
    }
    return 0;
  };

  const adminFeePercent = parseFeeToPercent(feesObj.adminFee ?? rawAny.adminFee);
  const marketingFeePercent = parseFeeToPercent(feesObj.marketingFee ?? rawAny.marketingFee);
  const headOfficeFeePercent = parseFeeToPercent(feesObj.headOfficeFee ?? rawAny.headOfficeFee);

  let totalFranchisorFeePercent = Number(
    (adminFeePercent + marketingFeePercent + headOfficeFeePercent).toFixed(2)
  );

  if (
    totalFranchisorFeePercent === 0 &&
    (typeof rawAny.franchisorFees === 'number' || typeof rawAny.franchisorFees === 'string')
  ) {
    totalFranchisorFeePercent = parseFeeToPercent(rawAny.franchisorFees);
  }

  const franchiseeCommissionPercent = Number(
    Math.max(0, 100 - totalFranchisorFeePercent).toFixed(2)
  );

  const hasFeeData =
    rawAny.franchisorFees !== undefined ||
    rawAny.adminFee !== undefined ||
    rawAny.marketingFee !== undefined ||
    rawAny.headOfficeFee !== undefined;

  return {
    adminFeePercent,
    marketingFeePercent,
    headOfficeFeePercent,
    totalFranchisorFeePercent,
    franchiseeCommissionPercent,
    hasFeeData,
  };
}


export function getLinkedUsersForFranchisee(f: Franchisee | null, allUsers: UserProfile[]) {
  if (!f) return [];
  const fIdStr = String(f.internalId || f.id || '');
  const fIdNum = Number(f.internalId || f.id);

  const matchedFromUsersCol = allUsers.filter(u => {
    if (!u) return false;
    const uFranId = String(u.franchiseeId || u.franchiseeInternalId || '');
    if (uFranId && (uFranId === fIdStr || (fIdNum && uFranId === String(fIdNum)))) {
      return true;
    }
    if (Array.isArray(u.linkedFranchiseeIds)) {
      if (u.linkedFranchiseeIds.some(id => String(id) === fIdStr || (fIdNum && String(id) === String(fIdNum)))) {
        return true;
      }
    }
    if (Array.isArray(f.linkedUserIds) && u.uid && f.linkedUserIds.includes(u.uid)) {
      return true;
    }
    if (f.linkedUserEmail && u.email && f.linkedUserEmail.toLowerCase() === u.email.toLowerCase()) {
      return true;
    }
    if (f.currentOwnerUserId && u.uid && f.currentOwnerUserId === u.uid) {
      return true;
    }
    return false;
  });

  const userMap = new Map<string, any>();

  matchedFromUsersCol.forEach(u => {
    const rawAny = u as any;
    const bankDetails = rawAny.bankAccount || rawAny.bankDetails || {
      accountName: rawAny.bankAccountName || '',
      bsb: rawAny.bsbNumber || '',
      accountNumber: rawAny.bankAccountNumber || '',
    };
    const addressDetails = rawAny.address || rawAny.addressDetails || {
      street: rawAny.address1 || rawAny.street || '',
      suburb: rawAny.suburb || '',
      state: rawAny.state || '',
      postcode: rawAny.postcode || '',
      fullAddress: rawAny.registeredAddress || rawAny.fullAddress || '',
    };

    const userKey = u.uid || u.email;
    userMap.set(userKey, {
      userId: u.uid,
      name: u.displayName || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
      email: u.email,
      personalEmail: rawAny.personalEmail || '',
      mobile: u.phoneNumber || u.mobileNumber || rawAny.mobile || '',
      role: u.activeRole || rawAny.role || 'Franchisee',
      relationship: rawAny.typeOfOwner || (u.activeRole?.toLowerCase().includes('owner') ? 'owner' : u.activeRole?.toLowerCase().includes('investor') ? 'investor' : 'owner'),
      abn: rawAny.abn || '',
      dateOfBirth: rawAny.dateOfBirth || '',
      businessStartDate: rawAny.businessStartDate || '',
      bankDetails: {
        accountName: bankDetails.accountName || bankDetails.bankAccountName || rawAny.bankAccountName || '',
        bsb: bankDetails.bsb || bankDetails.bsbNumber || rawAny.bsbNumber || '',
        accountNumber: bankDetails.accountNumber || bankDetails.bankAccountNumber || rawAny.bankAccountNumber || '',
      },
      addressDetails: {
        street: addressDetails.street || addressDetails.address1 || '',
        suburb: addressDetails.suburb || '',
        state: addressDetails.state || '',
        postcode: addressDetails.postcode || '',
        fullAddress: addressDetails.fullAddress || addressDetails.registeredAddress || [addressDetails.street || addressDetails.address1, addressDetails.suburb, addressDetails.state, addressDetails.postcode].filter(Boolean).join(', ') || '',
      },
      nextOfKin: rawAny.nextOfKin || null,
      agreements: rawAny.franchiseeAgreements || rawAny.agreements || [],
      rawUser: u,
    });
  });

  if (Array.isArray(f.linkedUsers)) {
    f.linkedUsers.forEach((lu: any) => {
      const key = lu.userId || lu.email;
      if (key && !userMap.has(key)) {
        userMap.set(key, {
          userId: lu.userId,
          name: lu.name || lu.email,
          email: lu.email,
          personalEmail: lu.personalEmail || '',
          mobile: lu.mobile || '',
          role: 'Franchisee',
          relationship: lu.relationship || 'owner',
          abn: lu.abn || '',
          bankDetails: lu.bankDetails || {},
          addressDetails: lu.addressDetails || {},
        });
      }
    });
  }

  if (Array.isArray(f.owners)) {
    f.owners.forEach((ow: any) => {
      const key = ow.userId || ow.email;
      if (key && !userMap.has(key)) {
        userMap.set(key, {
          userId: ow.userId,
          name: ow.name || ow.email,
          email: ow.email,
          personalEmail: ow.personalEmail || '',
          mobile: ow.mobile || '',
          role: 'Franchisee Owner',
          relationship: 'owner',
          abn: ow.abn || '',
          bankDetails: ow.bankDetails || {},
          addressDetails: ow.addressDetails || {},
        });
      }
    });
  }

  if (Array.isArray(f.investors)) {
    f.investors.forEach((inv: any) => {
      const key = inv.userId || inv.email;
      if (key && !userMap.has(key)) {
        userMap.set(key, {
          userId: inv.userId,
          name: inv.name || inv.email,
          email: inv.email,
          personalEmail: inv.personalEmail || '',
          mobile: inv.mobile || '',
          role: 'Franchisee Investor',
          relationship: 'investor',
          abn: inv.abn || '',
          bankDetails: inv.bankDetails || {},
          addressDetails: inv.addressDetails || {},
        });
      }
    });
  }

  return Array.from(userMap.values());
}

export default function FranchiseeDirectoryClient() {
  const exportAccess = useExportAccess('franchisee_operations_directory', 'Franchisee Directory');
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFranchisee, setSelectedFranchisee] = useState<Franchisee | null>(null);
  const [uploadDialogFranchisee, setUploadDialogFranchisee] = useState<Franchisee | null>(null);
  const [lpoNames, setLpoNames] = useState<Record<string, string>>({});
  const [nominatedLpoNames, setNominatedLpoNames] = useState<Record<string, string>>({});
  const [operators, setOperators] = useState<Operator[]>([]);
  const [loadingOperators, setLoadingOperators] = useState(false);

  // Search states (staged)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    territoryQuery: string;
    campaignQuery: string;
    ownershipFilter: 'all' | 'company' | 'franchisee';
  }>({
    searchQuery: '',
    territoryQuery: '',
    campaignQuery: '',
    ownershipFilter: 'all',
  });


  // Dialog states
  const [detailTab, setDetailTab] = useState<string>('linked-users');
  const [emailDialogTarget, setEmailDialogTarget] = useState<{ email: string, name: string } | null>(null);
  const [smsDialogTarget, setSmsDialogTarget] = useState<{ phone: string, name: string } | null>(null);
  const [callHistoryTarget, setCallHistoryTarget] = useState<Franchisee | null>(null);
  const [callHistoryItems, setCallHistoryItems] = useState<any[]>([]);
  const [loadingCallHistory, setLoadingCallHistory] = useState(false);
  const [campaignsDialogTarget, setCampaignsDialogTarget] = useState<Franchisee | null>(null);
  const [editingCampaigns, setEditingCampaigns] = useState<{ campaign: string; priority: 'High' | 'Medium' | 'Low' }[]>([]);
  const [savingCampaigns, setSavingCampaigns] = useState(false);

  // Selection & Sync states
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);

  const { user, userProfile, isSuperAdmin } = useAuth();

  const handleCallFranchisee = async (franchisee: Franchisee, phoneNumber: string) => {
    if (!phoneNumber) return;
    const franId = String(franchisee.id || franchisee.internalId || '').trim();
    const franName = franchisee.name || franchisee.mainContact || franId;
    initiateOutboundCall(phoneNumber, userProfile, undefined, {
      contactName: franName,
      contactType: 'franchisee',
      description: 'Franchisee',
      ...(franId ? { entityCollection: 'franchisees', entityId: franId } : {}),
    });
    if (!franId) return;
    try {
      await logFranchiseeActivity(
        franId,
        buildInitiatedCallActivity(phoneNumber, userProfile, {
          author: user?.displayName || userProfile?.displayName || user?.email || 'Unknown',
          email: user?.email || undefined,
          callTargetType: 'franchisee',
          franchiseeId: franId,
          franchiseeName: franchisee.name || franchisee.mainContact || franId,
          sourceLabel: 'Franchisee Directory',
        })
      );
      toast({
        title: 'Call Initiated',
        description: `Logged call to ${franchisee.name || franchisee.mainContact} (${phoneNumber}).`,
      });
    } catch (err) {
      console.error('Failed to log franchisee call activity:', err);
    }
  };

  const openFranchiseeCallHistory = async (franchisee: Franchisee) => {
    const franId = String(franchisee.id || franchisee.internalId || '').trim();
    if (!franId) return;
    setCallHistoryTarget(franchisee);
    setLoadingCallHistory(true);
    try {
      const items = await getFranchiseeCallActivities(franId);
      setCallHistoryItems(items);
    } finally {
      setLoadingCallHistory(false);
    }
  };
  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user' || userProfile?.role === 'user';
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    async function loadData() {
      try {
        const [data, usersData] = await Promise.all([
          getAllFranchisees(),
          getAllUsers().catch(err => {
            console.error("Failed to load users for directory:", err);
            return [] as UserProfile[];
          })
        ]);
        const sortedData = data.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setFranchisees(sortedData);
        setAllUsers(usersData || []);

        const uniqueNominatedLpoIds = new Set<string>();
        data.forEach(f => {
          if (f.nominatedPostOffice) {
            uniqueNominatedLpoIds.add(f.nominatedPostOffice);
          }
        });

        const nominatedNamesRecord: Record<string, string> = {};
        await Promise.allSettled(
          Array.from(uniqueNominatedLpoIds).map(async (id) => {
            try {
              const snap = await getDoc(doc(firestore, 'partner_locations', id));
              if (snap.exists()) {
                nominatedNamesRecord[id] = snap.data().name;
              }
            } catch (e) {
              console.error("Failed to fetch nominated LPO name for", id);
            }
          })
        );
        setNominatedLpoNames(nominatedNamesRecord);
      } catch (error) {
        console.error('Failed to load franchisees:', error);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  useEffect(() => {
    async function fetchLpoNamesForSelected() {
      if (!selectedFranchisee || !selectedFranchisee.ausPostSuburbsJson) return;

      const uniqueLpoIds = Array.from(
        new Set(
          selectedFranchisee.ausPostSuburbsJson
            .map((t: any) => t.parent_lpo_id)
            .filter(Boolean)
        )
      ) as string[];

      if (uniqueLpoIds.length === 0) return;

      const missingIds = uniqueLpoIds.filter(id => !lpoNames[id]);
      if (missingIds.length === 0) return;

      await Promise.allSettled(
        missingIds.map(async (id) => {
          try {
            const res = await fetch(`/api/lpo/${id}`);
            const json = await res.json();
            if (json.success && json.name) {
              setLpoNames(prev => ({
                ...prev,
                [id]: json.name
              }));
            }
          } catch (e) {
            console.error("Failed to fetch LPO name for", id);
          }
        })
      );
    }
    fetchLpoNamesForSelected();
  }, [selectedFranchisee]);

  const filteredFranchisees = useMemo(() => {
    return franchisees.filter((franchisee) => {
      const q = appliedFilters.searchQuery.toLowerCase();
      const linked = getLinkedUsersForFranchisee(franchisee, allUsers);
      const matchesLinked = linked.some(
        lu =>
          lu.name?.toLowerCase().includes(q) ||
          lu.email?.toLowerCase().includes(q) ||
          matchesPhoneSearch(lu.mobile, appliedFilters.searchQuery)
      );

      const matchesText = !q ||
        franchisee.name?.toLowerCase().includes(q) ||
        franchisee.mainContact?.toLowerCase().includes(q) ||
        franchisee.email?.toLowerCase().includes(q) ||
        franchisee.mobile?.toLowerCase().includes(q) ||
        matchesPhoneSearch(franchisee.mobile, appliedFilters.searchQuery) ||
        matchesLinked;

      const tq = appliedFilters.territoryQuery.toLowerCase();
      let matchesTerritory = !tq;

      if (tq && !matchesTerritory) {
        const inMain = franchisee.territoryJson?.some(t =>
          t.suburbs?.toLowerCase().includes(tq) ||
          t.state?.toLowerCase().includes(tq) ||
          t.post_code?.toLowerCase().includes(tq)
        );
        const inStarTrack = franchisee.mpStarTrackActivated && franchisee.starTrackSuburbsJson?.some(t =>
          t.suburbs?.toLowerCase().includes(tq) ||
          t.state?.toLowerCase().includes(tq) ||
          t.post_code?.toLowerCase().includes(tq)
        );

        const inAusPost = franchisee.ausPostSuburbsJson?.some(t =>
          t.suburbs?.toLowerCase().includes(tq) ||
          t.state?.toLowerCase().includes(tq) ||
          t.post_code?.toLowerCase().includes(tq)
        );

        matchesTerritory = !!(inMain || inStarTrack || inAusPost);
      }

      const cq = appliedFilters.campaignQuery.toLowerCase();
      const matchesCampaign = !cq ||
        franchisee.campaignPriorities?.some(cp => cp.campaign.toLowerCase().includes(cq));

      const matchesOwnership =
        appliedFilters.ownershipFilter === 'all' ||
        (appliedFilters.ownershipFilter === 'company' && !!franchisee.isCompanyOwned) ||
        (appliedFilters.ownershipFilter === 'franchisee' && !franchisee.isCompanyOwned);

      return matchesText && matchesTerritory && matchesCampaign && matchesOwnership;
    });
  }, [franchisees, allUsers, appliedFilters]);

  const sortedFranchisees = useMemo(() => {
    if (!appliedFilters.campaignQuery) return filteredFranchisees;
    const cq = appliedFilters.campaignQuery.toLowerCase();
    const priorityWeight = { 'High': 3, 'Medium': 2, 'Low': 1 };

    return [...filteredFranchisees].sort((a, b) => {
      const aPriority = a.campaignPriorities?.find(cp => cp.campaign.toLowerCase().includes(cq))?.priority;
      const bPriority = b.campaignPriorities?.find(cp => cp.campaign.toLowerCase().includes(cq))?.priority;

      const aWeight = aPriority ? priorityWeight[aPriority] : 0;
      const bWeight = bPriority ? priorityWeight[bPriority] : 0;

      return bWeight - aWeight;
    });
  }, [filteredFranchisees, appliedFilters.campaignQuery]);

  const BLOCKED_EDIT_UIDS = ['a543AEr3TcaHyj4c1Gh0fJoQ6UB2'];
  const currentUid = user?.uid || userProfile?.uid || '';
  const isBlockedFromEditing = BLOCKED_EDIT_UIDS.includes(currentUid);

  const hasAdminRole = useMemo(() => {
    if (isSuperAdmin) return true;
    if (!userProfile) return false;
    const active = (userProfile.activeRole || '').toLowerCase();
    const primary = (userProfile.role || '').toLowerCase();
    const assigned = (userProfile.assignedRoles || []).map((r: string) => (r || '').toLowerCase());
    return active === 'admin' || primary === 'admin' || assigned.includes('admin');
  }, [isSuperAdmin, userProfile]);

  const isAdminUser = !isBlockedFromEditing && hasAdminRole;
  const canViewFeeData = hasAdminRole;
  const canViewAgreements = useMemo(() => {
    if (hasAdminRole) return true;
    if (!userProfile) return false;
    const active = (userProfile.activeRole || '').toLowerCase();
    const primary = (userProfile.role || '').toLowerCase();
    const assigned = (userProfile.assignedRoles || []).map((r: string) => (r || '').toLowerCase());
    return (
      active === 'operations' ||
      active.includes('operations') ||
      primary === 'operations' ||
      primary.includes('operations') ||
      assigned.some((r: string) => r === 'operations' || r.includes('operations'))
    );
  }, [hasAdminRole, userProfile]);

  const canEditCampaigns = isAdminUser;
  const canUploadAgreement = isAdminUser;
  const canSyncFranchisees = isAdminUser;
  const isAdminOrOpsMenuUser = !isBlockedFromEditing && canViewAgreements;

  const openFranchiseeDetail = (franchisee: Franchisee, tab: string = 'linked-users') => {
    setDetailTab(tab);
    setSelectedFranchisee(franchisee);
  };

  const reloadFranchisees = async () => {
    try {
      const [data, usersData] = await Promise.all([
        getAllFranchisees(),
        getAllUsers().catch(() => [] as UserProfile[])
      ]);
      const sortedData = data.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setFranchisees(sortedData);
      setAllUsers(usersData || []);
      if (selectedFranchisee) {
        const updated = sortedData.find(f => f.internalId === selectedFranchisee.internalId);
        if (updated) setSelectedFranchisee(updated);
      }
    } catch (e) {
      console.error("Failed to reload franchisees:", e);
    }
  };

  const handleSaveCampaigns = async () => {
    if (!campaignsDialogTarget || !canEditCampaigns) return;
    setSavingCampaigns(true);
    try {
      const newCampaigns = editingCampaigns.filter(c => c.campaign.trim() !== '');
      await updateFranchiseeCampaigns(campaignsDialogTarget.internalId, newCampaigns);
      setFranchisees(prev => prev.map(f => f.internalId === campaignsDialogTarget.internalId ? { ...f, campaignPriorities: newCampaigns } : f));
      setCampaignsDialogTarget(null);
    } catch (e) {
      console.error(e);
    } finally {
      setSavingCampaigns(false);
    }
  };

  const handleSync = async (idsToSync: string[] = []) => {
    if (!canSyncFranchisees) return;
    setSyncing(true);
    const isAll = idsToSync.length === 0;
    toast({
      title: 'Syncing Franchisees',
      description: isAll
        ? 'Sending request to sync all franchisees...'
        : `Sending request to sync ${idsToSync.length} franchisee(s)...`
    });

    try {
      const response = await fetch('/api/franchisees/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(idsToSync.length > 0 ? { ids: idsToSync } : {})
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast({
          title: 'Sync Completed',
          description: data.message || `Successfully synced franchisee(s).`
        });
        if (idsToSync.length > 0) {
          setSelectedIds(prev => prev.filter(id => !idsToSync.includes(id)));
        } else {
          setSelectedIds([]);
        }
      } else {
        toast({
          variant: 'destructive',
          title: 'Sync Failed',
          description: data.message || 'An error occurred during synchronization.'
        });
      }
    } catch (error: any) {
      console.error('[Sync Franchisees] error:', error);
      toast({
        variant: 'destructive',
        title: 'Sync Error',
        description: error.message || 'Failed to connect to the sync endpoint.'
      });
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    async function fetchOperators() {
      if (selectedFranchisee) {
        setLoadingOperators(true);
        try {
          const ops = await getOperatorsForFranchisee(selectedFranchisee.internalId, {
            franchiseeName: selectedFranchisee.name,
            aliasIds: [selectedFranchisee.id],
          });
          setOperators(ops);
        } catch (e) {
          console.error("Failed to fetch operators:", e);
          setOperators([]);
        } finally {
          setLoadingOperators(false);
        }
      } else {
        setOperators([]);
      }
    }
    fetchOperators();
  }, [selectedFranchisee]);

  const downloadCSV = () => {
    const grant = exportAccess.getApprovedGrant('Franchisee Directory CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Franchisee Directory CSV', `${franchisees.length} franchisees`);
      return;
    }
    const header = [
      "Internal ID", "Name", "Ownership", "Main Contact", "Linked Users",
      ...(canViewFeeData
        ? ["Admin Fee (%)", "Marketing Fee (%)", "Head Office Fee (%)", "Total Franchisor Fees (%)", "Franchisee Service Commission (%)"]
        : []),
      "Email", "Mobile", "Sales Rep",
      "AusPost Suburb", "AusPost State", "AusPost Postcode", "LPO ID", "LPO Name", "Nominated Post Office", "Campaigns"
    ];
    const rows: string[][] = [];

    filteredFranchisees.forEach(f => {
      const nominatedLpoText = f.nominatedPostOffice ? (nominatedLpoNames[f.nominatedPostOffice] || f.nominatedPostOfficeText || f.nominatedPostOffice) : (f.nominatedPostOfficeText || "");
      const linkedUserText = getLinkedUsersForFranchisee(f, allUsers)
        .map(u => `${u.name} (${u.email})${u.relationship ? ` [${u.relationship}]` : ''}`)
        .join("; ");
      const ownershipText = f.isCompanyOwned ? "Company Owned" : "Franchisee Owned";
      const feeBreakdown = getFranchiseeFeeBreakdown(f);
      const feeCols = canViewFeeData
        ? [`${feeBreakdown.adminFeePercent}%`, `${feeBreakdown.marketingFeePercent}%`, `${feeBreakdown.headOfficeFeePercent}%`, `${feeBreakdown.totalFranchisorFeePercent}%`, `${feeBreakdown.franchiseeCommissionPercent}%`]
        : [];

      if (!f.ausPostSuburbsJson || f.ausPostSuburbsJson.length === 0) {
        rows.push([
          f.internalId || "", f.name || "", ownershipText, f.mainContact || "", linkedUserText,
          ...feeCols,
          f.email || "", f.mobile || "", f.salesRepAssigned || "",
          "", "", "", "", "", nominatedLpoText, (f.campaignPriorities || []).map(cp => `${cp.campaign}:${cp.priority}`).join(", ")
        ]);
        return;
      }

      f.ausPostSuburbsJson.forEach((t: any) => {
        const lpoId = t.parent_lpo_id || "";
        const lpoName = lpoId ? (lpoNames[lpoId] || "") : "";
        rows.push([
          f.internalId || "", f.name || "", ownershipText, f.mainContact || "", linkedUserText,
          ...feeCols,
          f.email || "", f.mobile || "", f.salesRepAssigned || "",
          t.suburbs || "", t.state || "", t.post_code || "", lpoId, lpoName, nominatedLpoText, (f.campaignPriorities || []).map(cp => `${cp.campaign}:${cp.priority}`).join(", ")
        ]);
      });
    });

    const csvContent = [
      header.join(","),
      ...rows.map(row => row.map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", "franchisee_directory_export.csv");
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const selectedLinkedUsers = useMemo(() => {
    return getLinkedUsersForFranchisee(selectedFranchisee, allUsers);
  }, [selectedFranchisee, allUsers]);

  const directoryKpiStats = useMemo(() => {
    const list = sortedFranchisees;
    const totalCount = list.length;
    let companyOwnedCount = 0;
    let franchiseeOwnedCount = 0;
    let linkedCount = 0;
    let totalFranchisorSum = 0;
    let totalAdminSum = 0;
    let totalMarketingSum = 0;
    let totalHeadOfficeSum = 0;
    let totalCommissionSum = 0;
    let starTrackActiveCount = 0;
    let ausPostActiveCount = 0;
    let agreementsCount = 0;

    list.forEach((f) => {
      if (f.isCompanyOwned) companyOwnedCount++;
      else franchiseeOwnedCount++;

      const linked = getLinkedUsersForFranchisee(f, allUsers);
      if (linked.length > 0) linkedCount++;

      const fees = getFranchiseeFeeBreakdown(f);
      totalFranchisorSum += fees.totalFranchisorFeePercent;
      totalAdminSum += fees.adminFeePercent;
      totalMarketingSum += fees.marketingFeePercent;
      totalHeadOfficeSum += fees.headOfficeFeePercent;
      totalCommissionSum += fees.franchiseeCommissionPercent;

      if (f.mpStarTrackActivated) starTrackActiveCount++;
      if (f.ausPostSuburbsJson && f.ausPostSuburbsJson.length > 0) ausPostActiveCount++;
      if (f.agreements && f.agreements.length > 0) agreementsCount++;
    });

    const divisor = totalCount || 1;
    return {
      totalCount,
      companyOwnedCount,
      franchiseeOwnedCount,
      linkedCount,
      unlinkedCount: Math.max(0, totalCount - linkedCount),
      avgFranchisorFee: Number((totalFranchisorSum / divisor).toFixed(1)),
      avgAdminFee: Number((totalAdminSum / divisor).toFixed(1)),
      avgMarketingFee: Number((totalMarketingSum / divisor).toFixed(1)),
      avgHeadOfficeFee: Number((totalHeadOfficeSum / divisor).toFixed(1)),
      avgServiceCommission: Number((totalCommissionSum / divisor).toFixed(1)),
      starTrackActiveCount,
      ausPostActiveCount,
      agreementsCount,
    };
  }, [sortedFranchisees, allUsers]);

  const handleResetFilters = () => {
    resetFilters();
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex justify-center p-12">
        <Loader />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Executive KPI Overview Strip */}
      <div className={`grid grid-cols-2 md:grid-cols-3 ${canViewFeeData ? 'xl:grid-cols-6' : 'xl:grid-cols-4'} gap-3`}>
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Territories
            </span>
            <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div>
            <div className="text-xl font-extrabold text-slate-900 tabular-nums">
              {directoryKpiStats.totalCount}
            </div>
            <p className="text-[11px] text-slate-600 font-medium mt-0.5 tabular-nums">
              {directoryKpiStats.franchiseeOwnedCount} Franchisee • {directoryKpiStats.companyOwnedCount} Corp
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Linked Accounts
            </span>
            <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div>
            <div className="text-xl font-extrabold text-slate-900 tabular-nums">
              {directoryKpiStats.linkedCount}
            </div>
            <p className="text-[11px] text-slate-600 font-medium mt-0.5 tabular-nums">
              {directoryKpiStats.unlinkedCount} unlinked record(s)
            </p>
          </div>
        </div>

        {canViewFeeData && (
          <>
            <div className="bg-white rounded-xl border border-blue-200/90 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#095c7b]">
                  Avg. Franchisor Fee
                </span>
                <div className="p-1.5 rounded-lg bg-blue-100 text-[#095c7b]">
                  <Landmark className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div>
                <div className="text-xl font-extrabold text-[#095c7b] tabular-nums">
                  {directoryKpiStats.avgFranchisorFee}%
                </div>
                <p className="text-[11px] text-slate-600 font-medium mt-0.5 tabular-nums truncate" title={`Admin: ${directoryKpiStats.avgAdminFee}% • Marketing: ${directoryKpiStats.avgMarketingFee}% • Head Office: ${directoryKpiStats.avgHeadOfficeFee}%`}>
                  A: {directoryKpiStats.avgAdminFee}% • M: {directoryKpiStats.avgMarketingFee}% • HO: {directoryKpiStats.avgHeadOfficeFee}%
                </p>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-emerald-200/90 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Avg. Service Comm.
                </span>
                <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                  <Percent className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
              <div>
                <div className="text-xl font-extrabold text-emerald-800 tabular-nums">
                  {directoryKpiStats.avgServiceCommission}%
                </div>
                <p className="text-[11px] text-emerald-700 font-medium mt-0.5">
                  Remaining franchisee share
                </p>
              </div>
            </div>
          </>
        )}

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Carrier Coverage
            </span>
            <div className="p-1.5 rounded-lg bg-purple-100 text-purple-800">
              <MapPin className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div>
            <div className="text-xl font-extrabold text-slate-900 tabular-nums">
              {directoryKpiStats.starTrackActiveCount} <span className="text-xs font-semibold text-slate-500">StarTrack</span>
            </div>
            <p className="text-[11px] text-slate-600 font-medium mt-0.5 tabular-nums">
              {directoryKpiStats.ausPostActiveCount} AusPost LPO active
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-3.5 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Agreements On File
            </span>
            <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
              <FileCheck className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div>
            <div className="text-xl font-extrabold text-slate-900 tabular-nums">
              {directoryKpiStats.agreementsCount}
            </div>
            <p className="text-[11px] text-slate-600 font-medium mt-0.5">
              AI-extracted PDF contracts
            </p>
          </div>
        </div>
      </div>

      {/* Elevated Filter & Action Workbench Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
          <div className="relative flex-1 min-w-[210px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
            <Input
              placeholder="Search franchisee, contact, email, phone, or user..."
              className="pl-9 pr-8 h-9 bg-slate-50/60 border-slate-200 focus-visible:bg-white text-xs"
              value={draftFilters.searchQuery}
              onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              aria-label="Search by franchisee, contact, email, phone, or linked user"
            />
            {draftFilters.searchQuery && (
              <button
                type="button"
                onClick={() => updateDraftFilter('searchQuery', '')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear name search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="relative flex-1 min-w-[190px]">
            <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
            <Input
              placeholder="Filter territory (suburb, state, postcode)..."
              className="pl-9 pr-8 h-9 bg-slate-50/60 border-slate-200 focus-visible:bg-white text-xs"
              value={draftFilters.territoryQuery}
              onChange={(e) => updateDraftFilter('territoryQuery', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              aria-label="Filter territory by suburb, state, or postcode"
            />
            {draftFilters.territoryQuery && (
              <button
                type="button"
                onClick={() => updateDraftFilter('territoryQuery', '')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear territory filter"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="relative flex-1 min-w-[170px]">
            <Tag className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" aria-hidden="true" />
            <Input
              placeholder="Filter campaign priority..."
              className="pl-9 pr-8 h-9 bg-slate-50/60 border-slate-200 focus-visible:bg-white text-xs"
              value={draftFilters.campaignQuery}
              onChange={(e) => updateDraftFilter('campaignQuery', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              aria-label="Filter by campaign priority"
            />
            {draftFilters.campaignQuery && (
              <button
                type="button"
                onClick={() => updateDraftFilter('campaignQuery', '')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear campaign filter"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-[190px] shrink-0">
            <SearchableSelect
              value={draftFilters.ownershipFilter}
              onValueChange={(val) => updateDraftFilter('ownershipFilter', (val as 'all' | 'company' | 'franchisee') || 'all')}
              options={[
                { value: 'all', label: 'All Ownership' },
                { value: 'company', label: 'Company Owned' },
                { value: 'franchisee', label: 'Franchisee Owned' },
              ]}
              placeholder="All Ownership"
              searchPlaceholder="Filter ownership..."
              triggerClassName="h-9 bg-slate-50/60 border-slate-200 text-xs"
              aria-label="Filter by ownership type"
            />
          </div>
          <ApplyFiltersButton
            onApply={() => applyFilters()}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            onReset={handleResetFilters}
            resetLabel="Reset Filters"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs font-semibold tabular-nums">
              Showing {sortedFranchisees.length} of {franchisees.length} Franchisees
            </Badge>
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              Click any row or <strong className="text-slate-700">{isAdminUser ? 'View / Edit' : 'View Details'}</strong> to inspect details and agreements.
            </span>
            {selectedIds.length > 0 && (
              <Badge className="bg-[#095c7b] text-white text-xs font-semibold tabular-nums">
                {selectedIds.length} Selected
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {canSyncFranchisees && (
              <Button
                variant="default"
                size="sm"
                onClick={() => handleSync(selectedIds)}
                disabled={syncing}
                className="h-8 flex items-center gap-1.5 bg-[#095c7b] text-white hover:bg-[#07465e] transition-all duration-200 shadow-sm cursor-pointer text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {selectedIds.length > 0 ? `Sync Selected (${selectedIds.length})` : 'Sync Franchisees'}
              </Button>
            )}
            {isAdminUser && <BulkImportOperators />}
            <Button
              variant="outline"
              size="sm"
              onClick={downloadCSV}
              className="h-8 flex items-center gap-1.5 border-slate-200 hover:bg-slate-50 cursor-pointer text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </Button>
          </div>
        </div>
      </div>

      {/* Main Directory Data Table Card — Consolidated Columns with Sticky Identity & Actions */}
      <div className="rounded-xl border border-slate-200/80 bg-white overflow-x-auto shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50/90 border-b border-slate-200">
              {isSuperAdmin && (
                <TableHead className="w-[44px] whitespace-nowrap sticky left-0 z-20 bg-slate-50">
                  <Checkbox
                    checked={
                      sortedFranchisees.length > 0 &&
                      sortedFranchisees.every(f => selectedIds.includes(f.internalId))
                    }
                    onCheckedChange={(checked) => {
                      if (checked) {
                        const allVisibleIds = sortedFranchisees.map(f => f.internalId);
                        setSelectedIds(prev => Array.from(new Set([...prev, ...allVisibleIds])));
                      } else {
                        const allVisibleIds = sortedFranchisees.map(f => f.internalId);
                        setSelectedIds(prev => prev.filter(id => !allVisibleIds.includes(id)));
                      }
                    }}
                    aria-label="Select all"
                  />
                </TableHead>
              )}
              <TableHead className={`whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-600 sticky ${isSuperAdmin ? 'left-[44px]' : 'left-0'} z-20 bg-slate-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]`}>
                Franchisee
              </TableHead>
              <TableHead className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Contact &amp; Rep
              </TableHead>
              <TableHead className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Linked Users
              </TableHead>
              <TableHead className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Territory &amp; Carriers
              </TableHead>
              <TableHead className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Campaigns
              </TableHead>
              <TableHead className="whitespace-nowrap text-right text-[11px] font-bold uppercase tracking-wider text-slate-600 sticky right-0 z-20 bg-slate-50 shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedFranchisees.length === 0 ? (
              <TableRow>
                <TableCell colSpan={isSuperAdmin ? 7 : 6} className="text-center text-muted-foreground py-12">
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-700">No active franchisees found matching your filters.</p>
                    {hasActiveFilters && (
                      <Button variant="outline" size="sm" onClick={handleResetFilters} className="text-xs">
                        Clear Active Filters
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              sortedFranchisees.map((franchisee) => {
                const linkedUsers = getLinkedUsersForFranchisee(franchisee, allUsers);
                const lpoLabel = franchisee.nominatedPostOffice
                  ? (nominatedLpoNames[franchisee.nominatedPostOffice] || franchisee.nominatedPostOfficeText || franchisee.nominatedPostOffice)
                  : (franchisee.nominatedPostOfficeText || '');
                return (
                  <TableRow
                    key={franchisee.internalId}
                    className="group cursor-pointer hover:bg-slate-50/90 transition-colors duration-150"
                    onClick={() => openFranchiseeDetail(franchisee, 'linked-users')}
                  >
                    {isSuperAdmin && (
                      <TableCell
                        onClick={(e) => e.stopPropagation()}
                        className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 transition-colors"
                      >
                        <Checkbox
                          checked={selectedIds.includes(franchisee.internalId)}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setSelectedIds(prev => [...prev, franchisee.internalId]);
                            } else {
                              setSelectedIds(prev => prev.filter(id => id !== franchisee.internalId));
                            }
                          }}
                          aria-label={`Select ${franchisee.name}`}
                        />
                      </TableCell>
                    )}

                    {/* Sticky Identity Column */}
                    <TableCell className={`sticky ${isSuperAdmin ? 'left-[44px]' : 'left-0'} z-10 bg-white group-hover:bg-slate-50 transition-colors shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)] min-w-[190px]`}>
                      <div className="flex flex-col gap-1 py-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 whitespace-nowrap text-sm">{franchisee.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-[11px] text-slate-600 tabular-nums">#{franchisee.internalId}</span>
                          {franchisee.isCompanyOwned ? (
                            <Badge variant="secondary" className="bg-amber-100 text-amber-900 border-amber-200 text-[11px] px-1.5 py-0 font-semibold">
                              Corp
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200 text-[11px] px-1.5 py-0 font-medium">
                              Franchisee
                            </Badge>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    {/* Consolidated Contact & Sales Rep */}
                    <TableCell className="min-w-[210px]">
                      <div className="flex flex-col gap-0.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{franchisee.mainContact || 'N/A'}</span>
                          {franchisee.salesRepAssigned && (
                            <span className="text-[11px] text-slate-500 truncate" title={`Sales Rep: ${franchisee.salesRepAssigned}`}>
                              · Rep: {franchisee.salesRepAssigned}
                            </span>
                          )}
                        </div>
                        {franchisee.email ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEmailDialogTarget({ email: franchisee.email!, name: franchisee.mainContact || franchisee.name || 'Franchisee' });
                            }}
                            className="text-[#095c7b] hover:underline text-left bg-transparent border-none p-0 cursor-pointer text-xs font-medium w-fit"
                            title="Send Email via App"
                          >
                            {franchisee.email}
                          </button>
                        ) : (
                          <span className="text-slate-500 text-xs">No email</span>
                        )}
                        {franchisee.mobile && (
                          <div className="flex items-center gap-1 pt-0.5" onClick={(e) => e.stopPropagation()}>
                            {!isUserRole ? (
                              <button
                                onClick={() => setSmsDialogTarget({ phone: franchisee.mobile!, name: franchisee.mainContact || franchisee.name || 'Franchisee' })}
                                className="text-[#095c7b] hover:underline text-left bg-transparent border-none p-0 cursor-pointer text-xs font-medium tabular-nums"
                                title="Send SMS via App"
                              >
                                {franchisee.mobile}
                              </button>
                            ) : (
                              <span className="text-xs tabular-nums text-slate-700">{franchisee.mobile}</span>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 rounded-md text-[#095c7b] hover:bg-[#095c7b]/10"
                              title={`Call ${franchisee.name || 'Franchisee'} (${franchisee.mobile})`}
                              aria-label={`Call ${franchisee.name || 'Franchisee'}`}
                              onClick={() => handleCallFranchisee(franchisee, franchisee.mobile!)}
                            >
                              <PhoneCall className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                              title="View Franchisee Call History"
                              aria-label={`Call history for ${franchisee.name || 'Franchisee'}`}
                              onClick={() => openFranchiseeCallHistory(franchisee)}
                            >
                              <History className="h-3 w-3" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </TableCell>

                    {/* Linked Users */}
                    <TableCell onClick={(e) => e.stopPropagation()} className="min-w-[160px]">
                      {linkedUsers.length === 0 ? (
                        <span className="text-slate-500 text-xs italic">Unlinked</span>
                      ) : (
                        <div className="flex flex-col gap-1 items-start max-w-[190px]">
                          {linkedUsers.slice(0, 2).map((lu: any, idx: number) => (
                            <Badge
                              key={idx}
                              variant="secondary"
                              className="text-[11px] px-1.5 py-0.5 bg-emerald-50 text-emerald-800 border-emerald-200 font-medium flex items-center gap-1 hover:bg-emerald-100 transition-colors cursor-pointer max-w-full"
                              onClick={() => setSelectedFranchisee(franchisee)}
                              title={`${lu.name} (${lu.email}) - ${lu.relationship || lu.role}`}
                            >
                              <Users className="w-3 h-3 text-emerald-700 shrink-0" />
                              <span className="truncate max-w-[100px]">{lu.name}</span>
                              <span className="text-[11px] text-emerald-700 font-semibold">({lu.relationship === 'owner' ? 'Owner' : lu.relationship === 'investor' ? 'Investor' : 'Linked'})</span>
                            </Badge>
                          ))}
                          {linkedUsers.length > 2 && (
                            <span className="text-[11px] text-slate-600 font-semibold pl-1">
                              +{linkedUsers.length - 2} more
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>

                    {/* Consolidated Territory, Carriers & LPO */}
                    <TableCell className="min-w-[200px]">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1 tabular-nums">
                          <Badge variant="outline" className="text-[11px] px-1.5 py-0 bg-slate-50 text-slate-700 border-slate-200">
                            Main: {franchisee.territoryJson?.length || 0}
                          </Badge>
                          {franchisee.mpStarTrackActivated && (
                            <Badge variant="secondary" className="bg-blue-50 text-blue-800 border-blue-200 text-[11px] px-1.5 py-0">
                              ST: {franchisee.starTrackSuburbsJson?.length || 0}
                            </Badge>
                          )}
                          {franchisee.ausPostSuburbsJson && franchisee.ausPostSuburbsJson.length > 0 && (
                            <Badge variant="secondary" className="bg-red-50 text-red-800 border-red-200 text-[11px] px-1.5 py-0">
                              AP: {franchisee.ausPostSuburbsJson.length}
                            </Badge>
                          )}
                        </div>
                        {lpoLabel ? (
                          <span className="text-[11px] text-slate-600 truncate max-w-[210px]" title={`Nominated LPO: ${lpoLabel}`}>
                            LPO: <strong className="font-semibold text-slate-800">{lpoLabel}</strong>
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">No LPO assigned</span>
                        )}
                      </div>
                    </TableCell>

                    {/* Campaigns */}
                    <TableCell onClick={(e) => e.stopPropagation()} className="min-w-[130px]">
                      <div className="flex flex-wrap gap-1 items-center">
                        {franchisee.campaignPriorities?.map((cp, i) => (
                          <Badge key={i} variant="outline" className={`text-[11px] px-1.5 py-0 ${cp.priority === 'High' ? 'bg-red-50 text-red-800 border-red-200' : cp.priority === 'Medium' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>
                            {cp.campaign} ({cp.priority})
                          </Badge>
                        ))}
                        {canEditCampaigns && (
                          <button
                            onClick={() => {
                              setCampaignsDialogTarget(franchisee);
                              setEditingCampaigns(franchisee.campaignPriorities || []);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#095c7b] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            {franchisee.campaignPriorities?.length ? 'Edit' : 'Add'}
                          </button>
                        )}
                      </div>
                    </TableCell>

                    {/* Sticky Right Actions */}
                    <TableCell
                      className="text-right sticky right-0 z-10 bg-white group-hover:bg-slate-50 transition-colors shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.06)] whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openFranchiseeDetail(franchisee, 'linked-users')}
                          className="h-7 text-xs px-2.5 gap-1 border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b] hover:text-white font-semibold transition-colors"
                        >
                          <Eye className="h-3.5 w-3.5" /> {isAdminUser ? 'View / Edit' : 'View Details'}
                        </Button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                              aria-label={`More actions for ${franchisee.name}`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuLabel className="text-xs text-slate-500 font-semibold">
                              {franchisee.name}
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {isAdminOrOpsMenuUser ? (
                              <>
                                <DropdownMenuItem onClick={() => openFranchiseeDetail(franchisee, 'linked-users')} className="text-xs gap-2 cursor-pointer">
                                  <Eye className="h-3.5 w-3.5 text-[#095c7b]" /> Inspect Full Profile
                                </DropdownMenuItem>
                                {canEditCampaigns && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setCampaignsDialogTarget(franchisee);
                                      setEditingCampaigns(franchisee.campaignPriorities || []);
                                    }}
                                    className="text-xs gap-2 cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5 text-[#095c7b]" /> Edit Campaign Priorities
                                  </DropdownMenuItem>
                                )}
                                {canUploadAgreement && (
                                  <DropdownMenuItem onClick={() => setUploadDialogFranchisee(franchisee)} className="text-xs gap-2 cursor-pointer">
                                    <Upload className="h-3.5 w-3.5 text-[#095c7b]" /> Upload Agreement PDF
                                  </DropdownMenuItem>
                                )}
                                {isAdminUser && (
                                  <DropdownMenuItem onClick={() => router.push(`/admin/franchisees/presales/${franchisee.internalId}`)} className="text-xs gap-2 cursor-pointer">
                                    <Tag className="h-3.5 w-3.5 text-[#095c7b]" /> Presale Management
                                  </DropdownMenuItem>
                                )}
                                {franchisee.mobile && (
                                  <DropdownMenuItem onClick={() => openFranchiseeCallHistory(franchisee)} className="text-xs gap-2 cursor-pointer">
                                    <History className="h-3.5 w-3.5 text-slate-600" /> Call History
                                  </DropdownMenuItem>
                                )}
                                {isSuperAdmin && canSyncFranchisees && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => handleSync([franchisee.internalId])} disabled={syncing} className="text-xs gap-2 cursor-pointer">
                                      <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync from NetSuite
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <DropdownMenuItem
                                  onClick={() => franchisee.mobile && openFranchiseeCallHistory(franchisee)}
                                  disabled={!franchisee.mobile}
                                  className="text-xs gap-2 cursor-pointer"
                                >
                                  <History className="h-3.5 w-3.5 text-slate-600" /> Call History
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => openFranchiseeDetail(franchisee, 'campaigns')}
                                  className="text-xs gap-2 cursor-pointer"
                                >
                                  <Tag className="h-3.5 w-3.5 text-[#095c7b]" /> View Campaign Priorities
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Franchisee Detail Dashboard Dialog */}
      <Dialog open={!!selectedFranchisee} onOpenChange={(open) => !open && setSelectedFranchisee(null)}>
        <DialogContent className="max-w-5xl w-[95vw] max-h-[88vh] flex flex-col p-0 overflow-hidden bg-white shadow-2xl border border-slate-200 rounded-2xl">
          {selectedFranchisee && (
            <>
              {/* Compact Authoritative Header */}
              {(() => {
                const selectedFees = getFranchiseeFeeBreakdown(selectedFranchisee);
                const totalSuburbs =
                  (selectedFranchisee.territoryJson?.length || 0) +
                  (selectedFranchisee.starTrackSuburbsJson?.length || 0) +
                  (selectedFranchisee.ausPostSuburbsJson?.length || 0);
                return (
                  <div className="px-6 py-4 pr-12 bg-white border-b border-slate-200 shrink-0 space-y-2.5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <DialogTitle className="text-xl font-bold text-slate-900 tracking-tight">
                          {selectedFranchisee.name}
                        </DialogTitle>
                        <Badge className="bg-[#095c7b] text-white font-mono text-xs tabular-nums">
                          ID: #{selectedFranchisee.internalId}
                        </Badge>
                        {selectedFranchisee.isCompanyOwned && (
                          <Badge variant="secondary" className="bg-amber-100 text-amber-900 border-amber-200 text-xs">
                            Company Owned
                          </Badge>
                        )}
                        {selectedFranchisee.mpStarTrackActivated && (
                          <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200 text-xs">
                            StarTrack Active
                          </Badge>
                        )}
                        {selectedFranchisee.ausPostSuburbsJson && selectedFranchisee.ausPostSuburbsJson.length > 0 && (
                          <Badge variant="outline" className="bg-red-50 text-red-800 border-red-200 text-xs">
                            AusPost Active
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap shrink-0">
                        {canEditCampaigns && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setCampaignsDialogTarget(selectedFranchisee);
                              setEditingCampaigns(selectedFranchisee.campaignPriorities || []);
                            }}
                            className="h-8 border-slate-200 text-slate-700 hover:bg-slate-50 text-xs gap-1.5 font-semibold"
                          >
                            <Pencil className="h-3.5 w-3.5 text-[#095c7b]" /> Edit Campaigns
                          </Button>
                        )}
                        {canUploadAgreement && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setUploadDialogFranchisee(selectedFranchisee)}
                            className="h-8 border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 text-xs gap-1.5 font-semibold"
                          >
                            <Upload className="h-3.5 w-3.5 text-[#095c7b]" /> Upload Agreement PDF
                          </Button>
                        )}
                        {isAdminUser && (
                          <Button
                            size="sm"
                            onClick={() => router.push(`/admin/franchisees/presales/${selectedFranchisee.internalId}`)}
                            className="h-8 bg-[#095c7b] hover:bg-[#07465e] text-white text-xs gap-1.5 font-semibold shadow-sm"
                          >
                            <Tag className="h-3.5 w-3.5 text-[#eaf143]" /> Presale Management
                          </Button>
                        )}
                        {isSuperAdmin && canSyncFranchisees && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleSync([selectedFranchisee.internalId])}
                            disabled={syncing}
                            className="h-8 w-8 text-slate-500 hover:text-[#095c7b] hover:bg-slate-100"
                            title="Sync Franchisee from NetSuite"
                            aria-label={`Sync ${selectedFranchisee.name} from NetSuite`}
                          >
                            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Inline Contact & Economics Strip */}
                    <DialogDescription asChild>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                        <span>
                          Contact: <strong className="text-slate-900 font-semibold">{selectedFranchisee.mainContact || 'N/A'}</strong>
                        </span>
                        <span className="text-slate-300" aria-hidden="true">•</span>
                        <span>
                          Email: <strong className="text-slate-900 font-semibold">{selectedFranchisee.email || 'N/A'}</strong>
                        </span>
                        <span className="text-slate-300" aria-hidden="true">•</span>
                        <span>
                          Sales Rep: <strong className="text-slate-900 font-semibold">{selectedFranchisee.salesRepAssigned || 'Unassigned'}</strong>
                        </span>
                        {canViewFeeData && (
                          <>
                            <span className="hidden sm:inline text-slate-300" aria-hidden="true">|</span>
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Landmark className="w-3.5 h-3.5 text-[#095c7b]" />
                              <span>
                                Franchisor <strong className="text-slate-900">{selectedFees.totalFranchisorFeePercent}%</strong>
                                <span className="text-slate-500 ml-1">
                                  (A {selectedFees.adminFeePercent}% · M {selectedFees.marketingFeePercent}% · HO {selectedFees.headOfficeFeePercent}%)
                                </span>
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold tabular-nums">
                              Comm. {selectedFees.franchiseeCommissionPercent}%
                            </span>
                          </>
                        )}
                        <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                          <MapPin className="w-3.5 h-3.5 text-slate-500" />
                          <strong className="text-slate-900">{totalSuburbs}</strong> Suburbs
                        </span>
                      </div>
                    </DialogDescription>
                  </div>
                );
              })()}

              {/* Main Content Tabs */}
              <Tabs value={detailTab} onValueChange={setDetailTab} className="w-full flex-1 flex flex-col min-h-0 overflow-hidden">
                {/* Clean Underline Tab Bar */}
                <div className="px-6 bg-slate-50/70 border-b border-slate-200 shrink-0 w-full overflow-x-auto">
                  <TabsList className="bg-transparent p-0 h-auto flex flex-nowrap gap-1 w-max min-w-full justify-start rounded-none">
                    <TabsTrigger
                      value="linked-users"
                      className="group px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent text-slate-600 hover:text-slate-900 data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-2 transition-colors"
                    >
                      <Users className="w-4 h-4 shrink-0" />
                      <span>Linked User Accounts</span>
                      <span className="px-1.5 py-0.5 text-[11px] rounded-full font-bold tabular-nums bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-[#095c7b]/10 group-data-[state=active]:text-[#095c7b]">
                        {selectedLinkedUsers.length}
                      </span>
                    </TabsTrigger>

                    {canViewAgreements && (
                      <TabsTrigger
                        value="agreements"
                        className="group px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent text-slate-600 hover:text-slate-900 data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-2 transition-colors"
                      >
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>Agreements & AI Details</span>
                        <span className="px-1.5 py-0.5 text-[11px] rounded-full font-bold tabular-nums bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-[#095c7b]/10 group-data-[state=active]:text-[#095c7b]">
                          {selectedFranchisee.agreements?.length || 0}
                        </span>
                      </TabsTrigger>
                    )}

                    <TabsTrigger
                      value="territory"
                      className="group px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent text-slate-600 hover:text-slate-900 data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-2 transition-colors"
                    >
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span>Territory Bounds & LPO</span>
                    </TabsTrigger>

                    <TabsTrigger
                      value="campaigns"
                      className="group px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent text-slate-600 hover:text-slate-900 data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-2 transition-colors"
                    >
                      <Tag className="w-4 h-4 shrink-0" />
                      <span>Campaign Priorities</span>
                    </TabsTrigger>

                    <TabsTrigger
                      value="operators"
                      className="group px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-none border-b-2 border-transparent text-slate-600 hover:text-slate-900 data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] data-[state=active]:bg-transparent data-[state=active]:shadow-none gap-2 transition-colors"
                    >
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>Operators</span>
                      <span className="px-1.5 py-0.5 text-[11px] rounded-full font-bold tabular-nums bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-[#095c7b]/10 group-data-[state=active]:text-[#095c7b]">
                        {loadingOperators ? '…' : operators.length}
                      </span>
                    </TabsTrigger>
                  </TabsList>
                </div>

                {/* TAB 1: LINKED USERS */}
                <TabsContent
                  value="linked-users"
                  className="data-[state=active]:flex data-[state=active]:flex-col flex-1 w-full min-h-0 overflow-y-auto p-5 mt-0 space-y-4 focus-visible:outline-none bg-white"
                >
                  {selectedLinkedUsers.length > 0 ? (
                    <div className="space-y-4 w-full">
                      {selectedLinkedUsers.map((usr: any, index: number) => (
                        <div key={usr.userId || index} className="w-full border border-slate-200 rounded-xl bg-white overflow-hidden">
                          {/* Card Header */}
                          <div className="px-5 py-3.5 bg-slate-50/60 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                            <div className="flex items-center gap-3.5">
                              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-base border border-emerald-200 shrink-0">
                                {(usr.name || usr.email || 'U').charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="font-bold text-base text-slate-900">{usr.name || usr.email}</h4>
                                  <Badge className={usr.relationship === 'owner' ? 'bg-emerald-600 text-white text-[11px]' : usr.relationship === 'investor' ? 'bg-purple-600 text-white text-[11px]' : 'bg-[#095c7b] text-white text-[11px]'}>
                                    {usr.relationship === 'owner' ? 'Owner' : usr.relationship === 'investor' ? 'Investor' : (usr.role || 'Linked User')}
                                  </Badge>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                                  <span className="font-medium">{usr.email}</span>
                                  {usr.personalEmail && (
                                    <span className="text-slate-500">Personal: {usr.personalEmail}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Quick Actions */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {usr.email && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setEmailDialogTarget({ email: usr.email, name: usr.name })}
                                  className="h-8 text-xs gap-1.5 text-[#095c7b] border-[#095c7b]/40 hover:bg-[#095c7b]/10 font-semibold"
                                >
                                  <Mail className="w-3.5 h-3.5" /> Send Email
                                </Button>
                              )}
                              {usr.mobile && !isUserRole && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSmsDialogTarget({ phone: usr.mobile, name: usr.name })}
                                  className="h-8 text-xs gap-1.5 text-[#095c7b] border-[#095c7b]/40 hover:bg-[#095c7b]/10 font-semibold tabular-nums"
                                >
                                  <Phone className="w-3.5 h-3.5" /> SMS ({usr.mobile})
                                </Button>
                              )}
                              {usr.mobile && selectedFranchisee && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleCallFranchisee(selectedFranchisee, usr.mobile)}
                                  className="h-8 text-xs gap-1.5 text-[#095c7b] border-[#095c7b]/40 hover:bg-[#095c7b]/10 font-semibold tabular-nums"
                                >
                                  <PhoneCall className="w-3.5 h-3.5" /> Call ({usr.mobile})
                                </Button>
                              )}
                            </div>
                          </div>

                          {/* Unified 3-Column Details Grid */}
                          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                            {/* Column 1: Legal & Tax */}
                            <div className="p-4 space-y-2.5">
                              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
                                Profile &amp; Tax
                              </span>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs tabular-nums">
                                <div>
                                  <span className="text-[11px] text-slate-500 block">ABN</span>
                                  <span className="font-semibold text-slate-900">{usr.abn || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-slate-500 block">Date of Birth</span>
                                  <span className="font-semibold text-slate-900">{usr.dateOfBirth || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-slate-500 block">Start Date</span>
                                  <span className="font-semibold text-slate-900">{usr.businessStartDate || 'N/A'}</span>
                                </div>
                                <div className="min-w-0">
                                  <span className="text-[11px] text-slate-500 block">Account ID</span>
                                  <span className="font-mono font-semibold text-slate-700 truncate block" title={usr.userId || 'N/A'}>
                                    {usr.userId || 'N/A'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Column 2: Bank Account Details */}
                            <div className="p-4 space-y-2.5">
                              <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#095c7b] uppercase tracking-wider">
                                <Landmark className="w-3.5 h-3.5" /> Bank Account
                              </span>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs tabular-nums">
                                <div className="col-span-2">
                                  <span className="text-[11px] text-slate-500 block">Account Name</span>
                                  <span className="font-semibold text-slate-900">{usr.bankDetails?.accountName || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-slate-500 block">BSB</span>
                                  <span className="font-semibold text-slate-900">{usr.bankDetails?.bsb || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-slate-500 block">Account Number</span>
                                  <span className="font-semibold text-slate-900">{usr.bankDetails?.accountNumber || 'N/A'}</span>
                                </div>
                              </div>
                            </div>

                            {/* Column 3: Address & Next of Kin */}
                            <div className="p-4 space-y-3">
                              <div className="space-y-1">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                                  <MapPin className="w-3.5 h-3.5 text-slate-500" /> Residential &amp; Registered Address
                                </span>
                                <p className="text-xs text-slate-900 font-semibold leading-relaxed">
                                  {usr.addressDetails && (usr.addressDetails.fullAddress || [usr.addressDetails.street, usr.addressDetails.suburb, usr.addressDetails.state, usr.addressDetails.postcode].filter(Boolean).join(', ')) ? (
                                    usr.addressDetails.fullAddress || [usr.addressDetails.street, usr.addressDetails.suburb, usr.addressDetails.state, usr.addressDetails.postcode].filter(Boolean).join(', ')
                                  ) : (
                                    <span className="text-slate-500 italic font-normal">No address on file</span>
                                  )}
                                </p>
                              </div>

                              {usr.nextOfKin && (usr.nextOfKin.name || usr.nextOfKin.mobile) && (
                                <div className="pt-2.5 border-t border-slate-100 space-y-1">
                                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                                    <HeartHandshake className="w-3.5 h-3.5 text-rose-500" /> Emergency Contact
                                  </span>
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-slate-900">
                                      {usr.nextOfKin.name || 'N/A'} ({usr.nextOfKin.relationship || 'Next of Kin'})
                                    </span>
                                    {usr.nextOfKin.mobile && !isUserRole && (
                                      <button
                                        onClick={() => setSmsDialogTarget({ phone: usr.nextOfKin.mobile, name: usr.nextOfKin.name || 'Next of Kin' })}
                                        className="text-xs text-[#095c7b] hover:underline font-semibold tabular-nums shrink-0"
                                      >
                                        SMS: {usr.nextOfKin.mobile}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-8 px-6 border border-dashed border-slate-200 rounded-xl text-center bg-slate-50/40 space-y-2 w-full">
                      <UserX className="w-9 h-9 text-slate-400 mx-auto" />
                      <h4 className="font-bold text-slate-800 text-sm">No User Account Linked Yet</h4>
                      <p className="text-xs text-slate-600 max-w-md mx-auto">
                        No user profiles are currently linked to franchisee ID #{selectedFranchisee.internalId}. Link users via Admin User Settings or when uploading agreements.
                      </p>
                    </div>
                  )}

                  <FranchiseeOwnershipHistoryCard
                    franchisee={selectedFranchisee}
                    allUsers={allUsers}
                    canEdit={isAdminUser}
                    onUpdated={(updatedHistory, currentOwnerStartDate) => {
                      setSelectedFranchisee((prev) =>
                        prev
                          ? ({
                              ...prev,
                              ownershipHistory: updatedHistory,
                              ...(currentOwnerStartDate ? { currentOwnerStartDate } : {}),
                            } as Franchisee)
                          : prev
                      );
                      setFranchisees((prev) =>
                        prev.map((f) =>
                          f.internalId === selectedFranchisee.internalId
                            ? ({
                                ...f,
                                ownershipHistory: updatedHistory,
                                ...(currentOwnerStartDate ? { currentOwnerStartDate } : {}),
                              } as Franchisee)
                            : f
                        )
                      );
                    }}
                  />
                </TabsContent>

                {/* TAB 2: AGREEMENTS */}
                {canViewAgreements && (
                  <TabsContent
                    value="agreements"
                    className="data-[state=active]:flex data-[state=active]:flex-col flex-1 w-full min-h-0 overflow-y-auto p-5 mt-0 space-y-4 focus-visible:outline-none bg-white"
                  >
                    {/* Franchisor Fees & Franchisee Service Commission Breakdown */}
                    {canViewFeeData && (() => {
                      const feeBreakdown = getFranchiseeFeeBreakdown(selectedFranchisee);
                      return (
                        <div className="p-5 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4 w-full shadow-sm">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                            <div>
                              <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
                                <Landmark className="w-4 h-4 text-[#095c7b]" />
                                Franchisor Fees & Franchisee Service Commission
                              </h4>
                              <p className="text-xs text-slate-500">
                                Fee deductions from <code className="text-[11px] bg-white px-1 py-0.5 rounded border">franchisorFees</code> and the remaining service commission earned by {selectedFranchisee.name}.
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="bg-blue-50 text-[#095c7b] border-blue-200 text-xs font-bold px-2.5 py-1">
                                Franchisor Fees: {feeBreakdown.totalFranchisorFeePercent}%
                              </Badge>
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-xs font-extrabold px-2.5 py-1">
                                Service Commission: {feeBreakdown.franchiseeCommissionPercent}%
                              </Badge>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                            <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-1">
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Admin Fee</span>
                              <span className="text-lg font-extrabold text-slate-900">{feeBreakdown.adminFeePercent}%</span>
                            </div>
                            <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-1">
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Marketing Fee</span>
                              <span className="text-lg font-extrabold text-slate-900">{feeBreakdown.marketingFeePercent}%</span>
                            </div>
                            <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-1">
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Head Office Fee</span>
                              <span className="text-lg font-extrabold text-slate-900">{feeBreakdown.headOfficeFeePercent}%</span>
                            </div>
                            <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg space-y-1">
                              <span className="text-[10px] font-bold text-[#095c7b] uppercase tracking-wider block">Total Franchisor Fees</span>
                              <span className="text-lg font-extrabold text-[#095c7b]">{feeBreakdown.totalFranchisorFeePercent}%</span>
                            </div>
                            <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-lg space-y-1 col-span-2 sm:col-span-1">
                              <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">Franchisee Commission</span>
                              <span className="text-lg font-extrabold text-emerald-800">{feeBreakdown.franchiseeCommissionPercent}%</span>
                              <span className="text-[10px] text-emerald-700 font-medium block">Remaining for Service</span>
                            </div>
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                              <span className="text-emerald-800">
                                Franchisee Service Commission ({feeBreakdown.franchiseeCommissionPercent}%)
                              </span>
                              <span className="text-[#095c7b]">
                                Franchisor Fees ({feeBreakdown.totalFranchisorFeePercent}%)
                              </span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-[#095c7b]/20 overflow-hidden flex border border-slate-200">
                              <div
                                className="h-full bg-emerald-600 transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(0, feeBreakdown.franchiseeCommissionPercent))}%` }}
                              />
                              <div
                                className="h-full bg-[#095c7b] transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(0, feeBreakdown.totalFranchisorFeePercent))}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="flex items-center justify-between border-b pb-3 w-full">
                      <div>
                        <h3 className="text-lg font-bold text-slate-900">Franchisee Agreements & Extracted Contract Details</h3>
                        <p className="text-xs text-slate-500">Legal PDF contracts and AI extracted terms for {selectedFranchisee.name}.</p>
                      </div>
                      {canUploadAgreement && (
                        <Button
                          size="sm"
                          onClick={() => setUploadDialogFranchisee(selectedFranchisee)}
                          className="bg-[#095c7b] text-white hover:bg-[#07465e] text-xs gap-1.5 font-semibold"
                        >
                          <Upload className="w-3.5 h-3.5" /> Upload New Agreement PDF
                        </Button>
                      )}
                    </div>

                    {selectedFranchisee.agreements && selectedFranchisee.agreements.length > 0 ? (
                      <div className="space-y-4 w-full">
                        {selectedFranchisee.agreements.map((ag: any, idx: number) => (
                          <div key={ag.id || idx} className="p-5 border rounded-xl bg-white shadow-sm space-y-4 w-full">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b pb-3">
                              <div className="flex items-center gap-3">
                                <div className="p-3 bg-blue-100 rounded-xl text-[#095c7b]">
                                  <FileText className="w-6 h-6" />
                                </div>
                                <div>
                                  <h4 className="font-bold text-slate-900 text-sm">{ag.fileName}</h4>
                                  <p className="text-xs text-slate-500">
                                    Uploaded on {new Date(ag.uploadedAt).toLocaleDateString()} {ag.uploadedByName ? `by ${ag.uploadedByName}` : ''}
                                  </p>
                                </div>
                              </div>
                              {ag.downloadUrl && (
                                <a
                                  href={ag.downloadUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 bg-white shadow-sm"
                                >
                                  <Download className="w-3.5 h-3.5" /> View / Download PDF <ExternalLink className="w-3 h-3 ml-0.5" />
                                </a>
                              )}
                            </div>

                            {ag.extractedData && !ag.extractedData.error ? (
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                <div className="p-3.5 bg-slate-50 border rounded-lg space-y-1">
                                  <span className="text-slate-400 font-bold block text-[10px] uppercase tracking-wider">Entity & Legal Info</span>
                                  <p className="font-bold text-slate-900 text-sm">{ag.extractedData.entityName || 'N/A'}</p>
                                  {ag.extractedData.acnAbn && <p className="text-slate-700 font-medium">ABN/ACN: {ag.extractedData.acnAbn}</p>}
                                  {ag.extractedData.registeredAddress && <p className="text-slate-500 text-[11px] pt-1">{ag.extractedData.registeredAddress}</p>}
                                </div>

                                <div className="p-3.5 bg-slate-50 border rounded-lg space-y-1">
                                  <span className="text-slate-400 font-bold block text-[10px] uppercase tracking-wider">Contract Term & Dates</span>
                                  <p className="font-medium text-slate-800">Commencement: <strong className="text-slate-900">{ag.extractedData.commencementDate || 'N/A'}</strong></p>
                                  <p className="font-medium text-slate-800">Expiry Date: <strong className="text-slate-900">{ag.extractedData.expiryDate || 'N/A'}</strong></p>
                                  <p className="text-slate-600 text-[11px]">Duration: {ag.extractedData.termDuration || '5 years'}</p>
                                </div>

                                <div className="p-3.5 bg-slate-50 border rounded-lg space-y-1">
                                  <span className="text-slate-400 font-bold block text-[10px] uppercase tracking-wider">Fees & Financials</span>
                                  <p className="text-slate-700">Deposit Amount: <strong>${ag.extractedData.depositAmount?.toLocaleString() || '0'}</strong></p>
                                  <p className="text-slate-700">Service Fee: <strong>{ag.extractedData.franchiseServiceFee || 'N/A'}</strong></p>
                                  <p className="text-slate-700">Marketing Levy: <strong>{ag.extractedData.marketingLevy || 'N/A'}</strong></p>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-8 px-6 border border-dashed border-slate-200 rounded-xl text-center bg-slate-50/40 space-y-2.5 w-full">
                        <FileText className="w-9 h-9 text-slate-400 mx-auto" />
                        <h4 className="font-bold text-slate-800 text-sm">No Franchisee Agreement Uploaded</h4>
                        <p className="text-xs text-slate-600 max-w-md mx-auto">
                          Upload the legal franchisee agreement PDF to extract key terms automatically with AI.
                        </p>
                        {canUploadAgreement && (
                          <Button
                            size="sm"
                            onClick={() => setUploadDialogFranchisee(selectedFranchisee)}
                            className="bg-[#095c7b] text-white hover:bg-[#07465e] text-xs font-semibold"
                          >
                            <Upload className="w-3.5 h-3.5 mr-1.5" /> Upload Agreement PDF
                          </Button>
                        )}
                      </div>
                    )}
                  </TabsContent>
                )}

                {/* TAB 3: TERRITORY & LPO */}
                <TabsContent
                  value="territory"
                  className="data-[state=active]:flex data-[state=active]:flex-col flex-1 w-full min-h-0 overflow-y-auto p-5 mt-0 space-y-4 focus-visible:outline-none bg-white"
                >
                  {/* Nominated LPO Banner */}
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between w-full">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-amber-200 text-amber-900 rounded-lg">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">Nominated Australia Post LPO</span>
                        <h4 className="font-bold text-amber-950 text-base">
                          {selectedFranchisee.nominatedPostOffice ? (nominatedLpoNames[selectedFranchisee.nominatedPostOffice] || selectedFranchisee.nominatedPostOfficeText || selectedFranchisee.nominatedPostOffice) : (selectedFranchisee.nominatedPostOfficeText || "None Specified")}
                        </h4>
                      </div>
                    </div>
                  </div>

                  {/* Main Courier Bounds */}
                  <div className="space-y-3 w-full">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h4 className="font-bold text-slate-900 text-base">Main Courier Territory Bounds</h4>
                      <Badge variant="outline">{selectedFranchisee.territoryJson?.length || 0} Suburbs</Badge>
                    </div>
                    {selectedFranchisee.territoryJson && selectedFranchisee.territoryJson.length > 0 ? (
                      <div className="rounded-xl border bg-white overflow-hidden shadow-sm w-full">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-slate-50">
                              <TableHead className="font-bold">Suburb</TableHead>
                              <TableHead className="font-bold">Post Code</TableHead>
                              <TableHead className="font-bold">State</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedFranchisee.territoryJson.map((t, i) => (
                              <TableRow key={i}>
                                <TableCell className="font-semibold">{t.suburbs}</TableCell>
                                <TableCell>{t.post_code}</TableCell>
                                <TableCell>{t.state}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic p-4 border border-dashed rounded-lg bg-white w-full">No primary courier territory configured.</p>
                    )}
                  </div>

                  {/* StarTrack Coverage */}
                  <div className="space-y-3 pt-2 w-full">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h4 className="font-bold text-slate-900 text-base">StarTrack Product Coverage</h4>
                      {selectedFranchisee.mpStarTrackActivated ? (
                        <Badge className="bg-blue-600 text-white">{selectedFranchisee.starTrackSuburbsJson?.length || 0} Suburbs</Badge>
                      ) : (
                        <Badge variant="secondary">Inactive</Badge>
                      )}
                    </div>
                    {selectedFranchisee.mpStarTrackActivated && selectedFranchisee.starTrackSuburbsJson && selectedFranchisee.starTrackSuburbsJson.length > 0 ? (
                      <div className="rounded-xl border bg-white overflow-hidden shadow-sm w-full">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-slate-50">
                              <TableHead className="font-bold">Suburb</TableHead>
                              <TableHead className="font-bold">Post Code</TableHead>
                              <TableHead className="font-bold">State</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedFranchisee.starTrackSuburbsJson.map((t, i) => (
                              <TableRow key={i}>
                                <TableCell className="font-semibold">{t.suburbs}</TableCell>
                                <TableCell>{t.post_code}</TableCell>
                                <TableCell>{t.state}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <div className="p-6 border border-dashed rounded-lg text-center text-xs text-muted-foreground bg-white w-full">
                        No Active StarTrack Product Mapping Provisioned
                      </div>
                    )}
                  </div>

                  {/* AusPost Coverage */}
                  <div className="space-y-3 pt-2 w-full">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h4 className="font-bold text-slate-900 text-base">AusPost Product Coverage & LPO Mapping</h4>
                      {selectedFranchisee.ausPostSuburbsJson && selectedFranchisee.ausPostSuburbsJson.length > 0 ? (
                        <Badge className="bg-red-600 text-white">{selectedFranchisee.ausPostSuburbsJson.length} Suburbs</Badge>
                      ) : (
                        <Badge variant="secondary">Inactive</Badge>
                      )}
                    </div>
                    {selectedFranchisee.ausPostSuburbsJson && selectedFranchisee.ausPostSuburbsJson.length > 0 ? (
                      <div className="rounded-xl border bg-white overflow-hidden shadow-sm w-full">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-slate-50">
                              <TableHead className="font-bold">Suburb</TableHead>
                              <TableHead className="font-bold">Post Code</TableHead>
                              <TableHead className="font-bold">State</TableHead>
                              <TableHead className="font-bold">LPO Mapping</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedFranchisee.ausPostSuburbsJson.map((t, i) => (
                              <TableRow key={i}>
                                <TableCell className="font-semibold">{t.suburbs}</TableCell>
                                <TableCell>{t.post_code}</TableCell>
                                <TableCell>{t.state}</TableCell>
                                <TableCell>
                                  {t.parent_lpo_id ? (
                                    <span className="font-bold text-xs text-[#095c7b]">
                                      {t.parent_lpo_id}{lpoNames[t.parent_lpo_id] ? ` - ${lpoNames[t.parent_lpo_id]}` : ''}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground text-xs italic">- No LPO Match -</span>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <div className="p-6 border border-dashed rounded-lg text-center text-xs text-muted-foreground bg-white w-full">
                        No Active AusPost Product Mapping Provisioned
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* TAB 4: CAMPAIGNS */}
                <TabsContent
                  value="campaigns"
                  className="data-[state=active]:flex data-[state=active]:flex-col flex-1 w-full min-h-0 overflow-y-auto p-5 mt-0 space-y-4 focus-visible:outline-none bg-white"
                >
                  <div className="flex items-center justify-between border-b pb-3 w-full">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Campaign Priorities & Sales Assignment</h3>
                      <p className="text-xs text-slate-500">Target marketing campaigns prioritized for this franchisee territory.</p>
                    </div>
                    {canEditCampaigns && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCampaignsDialogTarget(selectedFranchisee);
                          setEditingCampaigns(selectedFranchisee.campaignPriorities || []);
                        }}
                        className="border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 text-xs font-semibold"
                      >
                        Edit Campaigns
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
                    <div className="p-5 border rounded-xl bg-white space-y-4 shadow-sm w-full">
                      <h4 className="font-bold text-slate-900 text-base border-b pb-2 flex items-center gap-2">
                        <Tag className="w-4 h-4 text-[#095c7b]" /> Active Campaign Priorities
                      </h4>
                      {selectedFranchisee.campaignPriorities && selectedFranchisee.campaignPriorities.length > 0 ? (
                        <div className="space-y-2">
                          {selectedFranchisee.campaignPriorities.map((cp, idx) => (
                            <div key={idx} className="p-3 border rounded-lg flex items-center justify-between bg-slate-50">
                              <span className="font-bold text-slate-800 text-xs">{cp.campaign}</span>
                              <Badge className={cp.priority === 'High' ? 'bg-red-600 text-white' : cp.priority === 'Medium' ? 'bg-yellow-600 text-white' : 'bg-slate-600 text-white'}>
                                {cp.priority} Priority
                              </Badge>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic p-4 border border-dashed rounded-lg text-center">No campaign priorities configured.</p>
                      )}
                    </div>

                    <div className="p-5 border rounded-xl bg-white space-y-4 shadow-sm w-full">
                      <h4 className="font-bold text-slate-900 text-base border-b pb-2 flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-[#095c7b]" /> Sales & Account Representation
                      </h4>
                      <div className="space-y-3 text-xs">
                        <div className="p-3 bg-slate-50 border rounded-lg space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">Assigned Sales Representative</span>
                          <p className="font-bold text-slate-900 text-sm">{selectedFranchisee.salesRepAssigned || 'Unassigned'}</p>
                        </div>
                        <div className="p-3 bg-slate-50 border rounded-lg space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">Franchisee NetSuite / Internal Code</span>
                          <p className="font-mono font-bold text-slate-800">{selectedFranchisee.internalId}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </TabsContent>

                {/* TAB 5: OPERATORS */}
                <TabsContent
                  value="operators"
                  className="data-[state=active]:flex data-[state=active]:flex-col flex-1 w-full min-h-0 overflow-y-auto p-5 mt-0 space-y-4 focus-visible:outline-none bg-white"
                >
                  <div className="flex items-center justify-between border-b pb-3 w-full">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Franchisee Operators Roster</h3>
                      <p className="text-xs text-slate-500">Drivers and operational staff linked to {selectedFranchisee.name}.</p>
                    </div>
                    {loadingOperators && <Loader className="w-4 h-4" />}
                  </div>

                  {!loadingOperators && operators.length > 0 ? (
                    <div className="rounded-xl border bg-white overflow-hidden shadow-sm w-full">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-slate-50">
                            <TableHead className="font-bold">Operator Name</TableHead>
                            <TableHead className="font-bold">Phone Number</TableHead>
                            <TableHead className="font-bold">Email Address</TableHead>
                            <TableHead className="font-bold">Status</TableHead>
                            <TableHead className="font-bold">Employment</TableHead>
                            <TableHead className="font-bold">Main Territory</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {operators.map((op) => (
                            <TableRow key={op.internalId}>
                              <TableCell className="font-bold text-slate-900">{`${op.givenNames || ''} ${op.surname || ''}`.trim() || 'N/A'}</TableCell>
                              <TableCell>
                                {op.contactPhone ? (
                                  !isUserRole ? (
                                    <button
                                      onClick={() => setSmsDialogTarget({ phone: op.contactPhone!, name: `${op.givenNames} ${op.surname}`.trim() || 'Operator' })}
                                      className="text-[#095c7b] hover:underline font-medium text-xs"
                                      title="Send SMS"
                                    >
                                      {op.contactPhone}
                                    </button>
                                  ) : (
                                    <span className="text-xs">{op.contactPhone}</span>
                                  )
                                ) : (
                                  <span className="text-muted-foreground text-xs">N/A</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {op.contactEmail ? (
                                  <button
                                    onClick={() => setEmailDialogTarget({ email: op.contactEmail!, name: `${op.givenNames} ${op.surname}`.trim() || 'Operator' })}
                                    className="text-[#095c7b] hover:underline font-medium text-xs"
                                    title="Send Email"
                                  >
                                    {op.contactEmail}
                                  </button>
                                ) : (
                                  <span className="text-muted-foreground text-xs">N/A</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-[11px]">{op.operatorStatus || 'Unknown'}</Badge>
                              </TableCell>
                              <TableCell className="text-xs">{op.employment || 'Unknown'}</TableCell>
                              <TableCell>
                                {(() => {
                                  const { mainTokens } = getOperatorFranchiseeTokens(op);
                                  const primaryToken = mainTokens[0] || '';
                                  const isMain =
                                    primaryToken === String(selectedFranchisee.internalId) ||
                                    primaryToken === String(selectedFranchisee.id) ||
                                    (selectedFranchisee.name &&
                                      primaryToken.toLowerCase() === selectedFranchisee.name.trim().toLowerCase());
                                  return isMain ? (
                                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]">Main</Badge>
                                  ) : (
                                    <Badge variant="secondary" className="text-[10px]">Linked</Badge>
                                  );
                                })()}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : !loadingOperators ? (
                    <div className="p-12 border border-dashed rounded-xl text-center bg-white space-y-2 w-full">
                      <Users className="w-12 h-12 text-slate-300 mx-auto" />
                      <h4 className="font-bold text-slate-800 text-base">No Operators Assigned</h4>
                      <p className="text-xs text-slate-500">No driver or operator records are assigned to this franchisee.</p>
                    </div>
                  ) : null}
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialogs */}
      {emailDialogTarget && (
        <EmailDialog
          isOpen={!!emailDialogTarget}
          onClose={() => setEmailDialogTarget(null)}
          toEmail={emailDialogTarget.email}
          recipientName={emailDialogTarget.name}
          senderEmail={user?.email || undefined}
        />
      )}

      {smsDialogTarget && (
        <SmsDialog
          isOpen={!!smsDialogTarget}
          onClose={() => setSmsDialogTarget(null)}
          phoneNumber={smsDialogTarget.phone}
          recipientName={smsDialogTarget.name}
        />
      )}

      {campaignsDialogTarget && (
        <Dialog open={!!campaignsDialogTarget} onOpenChange={(open) => !open && setCampaignsDialogTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Campaigns for {campaignsDialogTarget.name}</DialogTitle>
              <DialogDescription>
                Add or remove campaigns and set their priority levels.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto">
              {editingCampaigns.map((cp, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input
                    value={cp.campaign}
                    onChange={(e) => {
                      const newArr = [...editingCampaigns];
                      newArr[index].campaign = e.target.value;
                      setEditingCampaigns(newArr);
                    }}
                    placeholder="Campaign Name"
                    className="flex-1"
                  />
                  <select
                    value={cp.priority}
                    onChange={(e) => {
                      const newArr = [...editingCampaigns];
                      newArr[index].priority = e.target.value as any;
                      setEditingCampaigns(newArr);
                    }}
                    className="flex h-9 w-28 items-center justify-between rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                  <Button variant="outline" size="sm" className="px-2" onClick={() => setEditingCampaigns(editingCampaigns.filter((_, i) => i !== index))}>
                    X
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditingCampaigns([...editingCampaigns, { campaign: '', priority: 'Medium' }])}
              >
                + Add Campaign
              </Button>
              <div className="flex justify-end gap-2 pt-4 border-t">
                <Button variant="outline" onClick={() => setCampaignsDialogTarget(null)}>Cancel</Button>
                <Button onClick={handleSaveCampaigns} disabled={savingCampaigns}>
                  {savingCampaigns ? 'Saving...' : 'Save'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {uploadDialogFranchisee && (
        <UploadAgreementDialog
          isOpen={!!uploadDialogFranchisee}
          onClose={() => setUploadDialogFranchisee(null)}
          franchiseeId={uploadDialogFranchisee.internalId}
          franchiseeName={uploadDialogFranchisee.name}
          onSuccess={reloadFranchisees}
        />
      )}

      {callHistoryTarget && (
        <Dialog open={!!callHistoryTarget} onOpenChange={(open) => !open && setCallHistoryTarget(null)}>
          <DialogContent className="bg-white sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#095c7b]" />
                Call History — {callHistoryTarget.name || callHistoryTarget.mainContact}
              </DialogTitle>
              <DialogDescription>
                Includes direct franchisee calls and customer-related calls to this franchisee&apos;s mobile.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto space-y-2 py-2">
              {loadingCallHistory ? (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                  Loading call history...
                </div>
              ) : callHistoryItems.length === 0 ? (
                <div className="text-center py-8 text-sm text-muted-foreground">
                  No logged calls found for this franchisee yet.
                </div>
              ) : (
                callHistoryItems.map((item) => (
                  <div key={`${item.parentCollection}-${item.parentId}-${item.id}`} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className={item.parentCollection === 'franchisees' ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20' : 'bg-amber-50 text-amber-800 border-amber-200'}>
                          {item.parentCollection === 'franchisees' ? 'Franchisee Only' : `Customer: ${item.relatedRecordName || item.parentId}`}
                        </Badge>
                        <span className="font-semibold text-slate-800">{item.author || 'System'}</span>
                        {item.duration && <span className="text-slate-500">({item.duration})</span>}
                      </div>
                      <span className="text-slate-400">{item.date ? new Date(item.date).toLocaleString() : ''}</span>
                    </div>
                    <p className="text-slate-600">{item.notes}</p>
                  </div>
                ))
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
