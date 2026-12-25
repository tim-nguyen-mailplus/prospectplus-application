'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectGroup, SelectLabel } from '@/components/ui/select';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { firestore, storage } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { CalendarIcon, Plus, Users, Send, Clock, Trash2, Edit3, X, Eye, FileText, CheckCircle2, ChevronRight, ListFilter, Play, FileDown, Search, Loader2, ShieldAlert, MailOpen, CheckCircle, Folder, Save, Smartphone, Mail, TestTube, RefreshCw, AlertTriangle, Paperclip, ExternalLink } from 'lucide-react';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { salesReps } from '@/lib/constants';
import { ResendUnopenedDialog } from '@/components/marketing/resend-unopened-dialog';
import { FullScreenLoader } from '@/components/ui/loader';
import {
  isFranchiseeExcluded,
  isLeadOrCompanyExcluded,
  isStaffUser,
  isStaffUserMatched,
  getStaffUserDisplayName,
} from '@/lib/campaign-audience-filter';
import {
  FranchiseeBulkSelector,
  FranchiseeDirectoryItem,
  CampaignCohortData,
} from '@/components/marketing/franchisee-bulk-selector';
import {
  getLeaveCycleActionedKeys,
  isFranchiseeUnactionedForCycle,
} from '@/lib/franchisee-leave-types';

interface Template {
  id: string;
  name: string;
  subject: string;
  body: string;
}

interface Campaign {
  id?: string;
  name: string;
  campaignType?: 'email' | 'sms' | 'container';
  targetAudience?: 'leads' | 'companies' | 'leads_and_companies' | 'franchisees' | 'users';
  templateId?: string;
  smsMessage?: string;
  templateName?: string;
  audienceFilters?: {
    customerCampaign?: string;
    salesRepAssigned?: string;
    dialerAssigned?: string;
    franchisee?: string;
    marketingList?: string;
    selectedFranchisees?: string[];
    state?: string;
    leadStatus?: string;
    excludedFranchisees?: string[];
    excludedCustomers?: string[];
    userSelectionMode?: 'all_staff' | 'individual';
    selectedUserIds?: string[];
    excludedUserIds?: string[];
  };
  senderType?: 'default' | 'sales_rep';
  senderName?: string;
  replyToEmail?: string;
  senderEmail?: string;
  subjectLine?: string;
  attachments?: { name: string; url: string; size?: number }[];
  schedulingType?: 'instant' | 'scheduled' | 'draft';
  scheduledAt?: string;
  status: 'draft' | 'queued' | 'sending' | 'sent' | 'failed' | 'active';
  createdAt: string;
  sentAt?: string;
  lastResentAt?: string;
  metrics?: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    bounced: number;
    unsubscribed: number;
  };
  nurtureJourneyIds?: string[];
  emailTemplateIds?: string[];
  smsTemplateIds?: string[];
  createdBy?: string;
  createdByRole?: string;
}

import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';

export function CampaignScheduler({ onCampaignCreated, header }: { onCampaignCreated?: () => void; header?: React.ReactNode }) {
  const exportAccess = useExportAccess('marketing_scans', 'Marketing Campaigns');
  const { userProfile, user } = useAuth();
  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';

  const canManageCampaign = (campaign: Campaign | null) => {
    if (!userProfile || !user) return false;
    if (!campaign || !campaign.id) return true; // Creating a new campaign

    const roleLower = (userProfile.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
    const isOwner = Boolean(campaign.createdBy && campaign.createdBy === user.uid);
    const isFullAdmin = ['admin', 'superadmin', 'super user', 'marketing manager', 'dashback'].includes(roleLower) || user.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

    if (isFullAdmin) return true;

    if (roleLower === 'customer service' || roleLower === 'customer success') {
      return isOwner;
    }

    return isOwner;
  };
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<Campaign | null>(null);
  const [resendCampaignId, setResendCampaignId] = useState<string | null>(null);

  // Table filter states
  const [searchCampaignName, setSearchCampaignName] = useState('');
  const [filterDateSentFrom, setFilterDateSentFrom] = useState('');
  const [filterDateSentTo, setFilterDateSentTo] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'email' | 'sms' | 'draft' | 'queued' | 'sent' | 'container'>('all');
  const [showPoolPreview, setShowPoolPreview] = useState(false);

  const getCampaignSentDateStr = (c: Campaign): string | undefined => {
    if (c.sentAt) return c.sentAt;
    if (c.status === 'sent') return c.scheduledAt || c.createdAt;
    return undefined;
  };

  const toLocalYMD = (isoStr?: string): string => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const campaignStats = useMemo(() => {
    const total = campaigns.length;
    const emailCount = campaigns.filter(c => (c.campaignType || 'email') === 'email').length;
    const smsCount = campaigns.filter(c => c.campaignType === 'sms').length;
    const containerCount = campaigns.filter(c => c.campaignType === 'container').length;
    const draftCount = campaigns.filter(c => c.status === 'draft').length;
    const sentCount = campaigns.filter(c => c.status === 'sent').length;
    const queuedCount = campaigns.filter(c => c.status === 'queued').length;
    const totalRecipientsReached = campaigns.reduce((acc, c) => acc + (c.metrics?.sent || 0), 0);
    return { total, emailCount, smsCount, containerCount, draftCount, sentCount, queuedCount, totalRecipientsReached };
  }, [campaigns]);

  const filteredCampaigns = useMemo(() => {
    const query = searchCampaignName.trim().toLowerCase();
    return campaigns.filter(c => {
      if (filterTab === 'email' && (c.campaignType || 'email') !== 'email') return false;
      if (filterTab === 'sms' && c.campaignType !== 'sms') return false;
      if (filterTab === 'container' && c.campaignType !== 'container') return false;
      if (filterTab === 'draft' && c.status !== 'draft') return false;
      if (filterTab === 'queued' && c.status !== 'queued') return false;
      if (filterTab === 'sent' && c.status !== 'sent') return false;

      if (query) {
        const matchesName = (c.name || '').toLowerCase().includes(query);
        const matchesSourceCampaign = (c.audienceFilters?.customerCampaign || '').toLowerCase().includes(query);
        if (!matchesName && !matchesSourceCampaign) return false;
      }

      if (filterDateSentFrom || filterDateSentTo) {
        const sentStr = getCampaignSentDateStr(c);
        const sentYMD = toLocalYMD(sentStr);
        const resentYMD = toLocalYMD(c.lastResentAt);

        if (!sentYMD && !resentYMD) return false;

        const matchesDate = (ymd: string) => {
          if (!ymd) return false;
          if (filterDateSentFrom && filterDateSentTo) {
            return ymd >= filterDateSentFrom && ymd <= filterDateSentTo;
          }
          if (filterDateSentFrom) {
            return ymd === filterDateSentFrom;
          }
          if (filterDateSentTo) {
            return ymd <= filterDateSentTo;
          }
          return true;
        };

        if (!matchesDate(sentYMD) && !matchesDate(resentYMD)) return false;
      }

      return true;
    });
  }, [campaigns, searchCampaignName, filterDateSentFrom, filterDateSentTo, filterTab]);

  const hasActiveTableFilters = Boolean(searchCampaignName.trim() || filterDateSentFrom || filterDateSentTo || filterTab !== 'all');

  // Library associations choices
  const [allJourneys, setAllJourneys] = useState<{ id: string; name: string }[]>([]);
  const [allSmsTemplates, setAllSmsTemplates] = useState<{ id: string; name: string; body?: string }[]>([]);

  // Selection states
  const [selectedJourneyIds, setSelectedJourneyIds] = useState<string[]>([]);
  const [selectedEmailTemplateIds, setSelectedEmailTemplateIds] = useState<string[]>([]);
  const [selectedSmsTemplateIds, setSelectedSmsTemplateIds] = useState<string[]>([]);
  const [selectedSmsTemplateId, setSelectedSmsTemplateId] = useState('');

  // Test dialog states
  const [isTestDialogOpen, setIsTestDialogOpen] = useState(false);
  const [testType, setTestType] = useState<'email' | 'sms'>('email');
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testSmsMobile, setTestSmsMobile] = useState('');
  const [testSenderName, setTestSenderName] = useState('MailPlus Outbound Marketing');
  const [testSenderEmail, setTestSenderEmail] = useState('marketing@mailplus.com.au');
  const [testSelectedEmailTemplateId, setTestSelectedEmailTemplateId] = useState('');
  const [testSelectedSmsTemplateId, setTestSelectedSmsTemplateId] = useState('');
  const [testEmailSubject, setTestEmailSubject] = useState('');
  const [testEmailBody, setTestEmailBody] = useState('');
  const [testSmsBody, setTestSmsBody] = useState('');
  const [testAttachments, setTestAttachments] = useState<{ name: string; url: string; size?: number }[]>([]);
  const [isUploadingTestAttachments, setIsUploadingTestAttachments] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  // Form states
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [attachments, setAttachments] = useState<{ name: string; url: string; size?: number }[]>([]);
  const [isUploadingAttachments, setIsUploadingAttachments] = useState(false);
  const groupedTemplates = useMemo(() => {
    const groups: { campaignId: string; campaignName: string; templates: Template[] }[] = [];
    
    campaigns.forEach(camp => {
      const campTemplates = templates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id));
      if (campTemplates.length > 0) {
        groups.push({
          campaignId: camp.id || '',
          campaignName: camp.name || 'Unnamed Campaign',
          templates: campTemplates,
        });
      }
    });
    
    const linkedTemplateIds = new Set([
      ...campaigns.map(c => c.templateId),
      ...campaigns.flatMap(c => c.emailTemplateIds || [])
    ]);
    const unlinkedTemplates = templates.filter(t => !linkedTemplateIds.has(t.id));
    if (unlinkedTemplates.length > 0) {
      groups.push({
        campaignId: 'unlinked',
        campaignName: 'Unlinked Templates',
        templates: unlinkedTemplates,
      });
    }
    
    return groups;
  }, [templates, campaigns]);
  const [campaignType, setCampaignType] = useState<'email' | 'sms' | 'container'>('email');
  const [targetAudience, setTargetAudience] = useState<'leads' | 'companies' | 'leads_and_companies' | 'franchisees' | 'users'>('leads');
  const [smsMessage, setSmsMessage] = useState('');
  const [senderType, setSenderType] = useState<'default' | 'sales_rep'>('default');
  const [senderName, setSenderName] = useState('MailPlus Outbound Marketing');
  const [replyToEmail, setReplyToEmail] = useState('marketing@mailplus.com.au');
  const [subjectLine, setSubjectLine] = useState('');
  const [schedulingType, setSchedulingType] = useState<'instant' | 'scheduled' | 'draft'>('draft');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  // Audience filters
  const [filterCampaign, setFilterCampaign] = useState('all');
  const [filterSalesRep, setFilterSalesRep] = useState('all');
  const [filterDialer, setFilterDialer] = useState<string>('all');
  const [filterFranchisee, setFilterFranchisee] = useState<string>('all');
  const [filterSelectedFranchisees, setFilterSelectedFranchisees] = useState<string[]>([]);
  const [filterFranchiseeState, setFilterFranchiseeState] = useState<string>('all');
  const [filterMarketingList, setFilterMarketingList] = useState<string>('all');
  const [filterLeadStatus, setFilterLeadStatus] = useState<string>('all');
  const [filterExcludedFranchisees, setFilterExcludedFranchisees] = useState<string[]>([]);
  const [filterExcludedCustomers, setFilterExcludedCustomers] = useState<string[]>([]);
  const [userSelectionMode, setUserSelectionMode] = useState<'all_staff' | 'individual'>('all_staff');
  const [filterSelectedUsers, setFilterSelectedUsers] = useState<string[]>([]);
  const [filterExcludedUsers, setFilterExcludedUsers] = useState<string[]>([]);
  const [staffUsersDirectory, setStaffUsersDirectory] = useState<{ uid: string; name: string; email: string; role: string }[]>([]);
  const [loadingStaffUsers, setLoadingStaffUsers] = useState<boolean>(true);

  // Query options scanned from leads
  const [uniqueCampaigns, setUniqueCampaigns] = useState<string[]>([]);
  const [uniqueDialers, setUniqueDialers] = useState<string[]>([]);
  const [uniqueFranchisees, setUniqueFranchisees] = useState<string[]>([]);
  const [uniqueMarketingLists, setUniqueMarketingLists] = useState<string[]>([]);
  const [uniqueLeadStatuses, setUniqueLeadStatuses] = useState<string[]>([]);
  const [customerExclusionOptions, setCustomerExclusionOptions] = useState<{ value: string; label: string; sublabel?: string }[]>([]);
  const [franchiseeIdToName, setFranchiseeIdToName] = useState<Record<string, string>>({});
  const [franchiseeNameToIds, setFranchiseeNameToIds] = useState<Record<string, string[]>>({});
  const [franchiseeDirectory, setFranchiseeDirectory] = useState<FranchiseeDirectoryItem[]>([]);
  const [leaveCycleName, setLeaveCycleName] = useState<string>('');
  const [unactionedLeaveNames, setUnactionedLeaveNames] = useState<string[]>([]);
  const [actionedLeaveNames, setActionedLeaveNames] = useState<string[]>([]);
  const [loadingLeaveCohort, setLoadingLeaveCohort] = useState<boolean>(false);
  const [hasLoadedLeaveCohort, setHasLoadedLeaveCohort] = useState<boolean>(false);

  // Calculation metrics
  const [scannedRecipients, setScannedRecipients] = useState(0);
  const [scannedSuppressed, setScannedSuppressed] = useState(0);
  const [scannedRawRecords, setScannedRawRecords] = useState(0);
  const [calculatingRecipients, setCalculatingRecipients] = useState(false);
  const [hasCalculated, setHasCalculated] = useState(false);
  const [recipientsList, setRecipientsList] = useState<any[]>([]);

  // Sender email mailbox verification
  const [senderVerification, setSenderVerification] = useState<{
    valid: boolean;
    canSendDirect: boolean;
    savesToSentItems: boolean;
    status: string;
    displayName?: string;
    message: string;
    errorDetails?: string;
  } | null>(null);
  const [isVerifyingSender, setIsVerifyingSender] = useState(false);

  const { toast } = useToast();

  useEffect(() => {
    fetchCampaignsAndTemplates();
    scanStaffUsers();
    scanUniqueLeadFields();
  }, []);

  useEffect(() => {
    if (isOpen || isTestDialogOpen) {
      refreshTemplates().catch((err) => {
        console.error('Error refreshing templates:', err);
      });
    }
  }, [isOpen, isTestDialogOpen]);

  // Load Leave Register compliance cohort when targeting franchisees
  useEffect(() => {
    if (targetAudience !== 'franchisees' || hasLoadedLeaveCohort || franchiseeDirectory.length === 0 || !user) {
      return;
    }
    let cancelled = false;
    const loadLeaveCohort = async () => {
      setLoadingLeaveCohort(true);
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/franchisee-leave', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = await res.json();
        if (cancelled || !res.ok || !data?.success) return;

        const cycle = data.activeCycle || null;
        setLeaveCycleName(cycle?.name || '');

        const actionedKeys = getLeaveCycleActionedKeys(
          data.entries || [],
          data.noLeaveRecords || [],
          cycle
        );

        const unactioned: string[] = [];
        const actioned: string[] = [];
        franchiseeDirectory.forEach((f) => {
          const st = String(f.status || '').toLowerCase().trim();
          if (st === 'inactive' || st === 'archived' || f.isArchived) return;
          if (isFranchiseeUnactionedForCycle(f, actionedKeys)) {
            unactioned.push(f.name);
          } else {
            actioned.push(f.name);
          }
        });
        setUnactionedLeaveNames(unactioned);
        setActionedLeaveNames(actioned);
        setHasLoadedLeaveCohort(true);
      } catch (err) {
        console.warn('Leave Register cohort load warning:', err);
      } finally {
        if (!cancelled) setLoadingLeaveCohort(false);
      }
    };
    loadLeaveCohort();
    return () => {
      cancelled = true;
    };
  }, [targetAudience, hasLoadedLeaveCohort, franchiseeDirectory, user]);

  const fetchCampaignCohort = async (campaignId: string): Promise<CampaignCohortData | null> => {
    if (!user || !campaignId) return null;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/campaigns/franchisee-cohort?campaignId=${encodeURIComponent(campaignId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        toast({
          title: 'Failed to load campaign cohort',
          description: data?.message || 'Could not analyze campaign deliveries.',
          variant: 'destructive',
        });
        return null;
      }
      return data as CampaignCohortData;
    } catch (err: any) {
      toast({
        title: 'Failed to load campaign cohort',
        description: err?.message || 'Network error while loading campaign deliveries.',
        variant: 'destructive',
      });
      return null;
    }
  };

  // Real-time verification of custom sender email with Microsoft 365
  useEffect(() => {
    const trimmed = (replyToEmail || '').trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setSenderVerification(null);
      setIsVerifyingSender(false);
      return;
    }

    if (!trimmed.endsWith('@mailplus.com.au')) {
      setSenderVerification({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'domain_invalid',
        message: 'Must belong to the @mailplus.com.au domain.'
      });
      setIsVerifyingSender(false);
      return;
    }

    setIsVerifyingSender(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/campaigns/verify-sender?email=${encodeURIComponent(trimmed)}`);
        if (res.ok) {
          const data = await res.json();
          setSenderVerification(data);
        } else {
          setSenderVerification({
            valid: false,
            canSendDirect: false,
            savesToSentItems: false,
            status: 'error',
            message: 'Unable to communicate with mailbox verification service.'
          });
        }
      } catch {
        setSenderVerification({
          valid: false,
          canSendDirect: false,
          savesToSentItems: false,
          status: 'error',
          message: 'Network error checking mailbox.'
        });
      } finally {
        setIsVerifyingSender(false);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [replyToEmail]);

  // Reset the calculation state whenever filters change, forcing manual recalculation
  useEffect(() => {
    setHasCalculated(false);
    setRecipientsList([]);
    setScannedRecipients(0);
    setScannedSuppressed(0);
    setScannedRawRecords(0);
  }, [filterCampaign, filterSalesRep, filterDialer, filterFranchisee, filterSelectedFranchisees, filterFranchiseeState, filterMarketingList, targetAudience, filterLeadStatus, filterExcludedFranchisees, filterExcludedCustomers, userSelectionMode, filterSelectedUsers, filterExcludedUsers]);

  // Attachment format and upload handlers
  const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploadingAttachments(true);
    try {
      const newAttachments: { name: string; url: string; size?: number }[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 25 * 1024 * 1024) {
          toast({
            variant: 'destructive',
            title: 'File Too Large',
            description: `${file.name} exceeds the 25MB attachment limit.`
          });
          continue;
        }
        const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const storagePath = `campaigns/attachments/${Date.now()}_${safeName}`;
        const storageRef = ref(storage, storagePath);

        await uploadBytes(storageRef, file);
        const downloadUrl = await getDownloadURL(storageRef);

        newAttachments.push({
          name: file.name,
          url: downloadUrl,
          size: file.size
        });
      }

      if (newAttachments.length > 0) {
        setAttachments(prev => [...prev, ...newAttachments]);
        toast({
          title: 'Attachment(s) Added',
          description: `${newAttachments.length} file(s) attached to campaign.`
        });
      }
    } catch (err: any) {
      console.error('Error uploading campaign attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Failed to upload attachments.'
      });
    } finally {
      setIsUploadingAttachments(false);
      e.target.value = '';
    }
  };

  const removeAttachment = (indexToRemove: number) => {
    setAttachments(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleTestFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploadingTestAttachments(true);
    try {
      const newAttachments: { name: string; url: string; size?: number }[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 25 * 1024 * 1024) {
          toast({
            variant: 'destructive',
            title: 'File Too Large',
            description: `${file.name} exceeds the 25MB attachment limit.`
          });
          continue;
        }
        const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const storagePath = `campaigns/test_attachments/${Date.now()}_${safeName}`;
        const storageRef = ref(storage, storagePath);

        await uploadBytes(storageRef, file);
        const downloadUrl = await getDownloadURL(storageRef);

        newAttachments.push({
          name: file.name,
          url: downloadUrl,
          size: file.size
        });
      }

      if (newAttachments.length > 0) {
        setTestAttachments(prev => [...prev, ...newAttachments]);
      }
    } catch (err: any) {
      console.error('Error uploading test attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Failed to upload test attachment.'
      });
    } finally {
      setIsUploadingTestAttachments(false);
      e.target.value = '';
    }
  };

  const removeTestAttachment = (indexToRemove: number) => {
    setTestAttachments(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const refreshTemplates = async (): Promise<Template[]> => {
    const [templatesSnap, smsTemplatesSnap, journeysSnap] = await Promise.all([
      getDocs(collection(firestore, 'marketing_templates')),
      getDocs(collection(firestore, 'marketing_sms_templates')),
      getDocs(collection(firestore, 'Journeys'))
    ]);

    const tList = templatesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Template[];
    setTemplates(tList);

    const smsList = smsTemplatesSnap.docs.map(doc => ({
      id: doc.id,
      name: doc.data().name || 'No Name',
      body: doc.data().body || '',
    })) as { id: string; name: string; body?: string }[];
    setAllSmsTemplates(smsList);

    const journeyList = journeysSnap.docs.map(doc => ({
      id: doc.id,
      name: doc.data().name || 'No Name',
    })) as { id: string; name: string }[];
    setAllJourneys(journeyList);

    return tList;
  };

  const fetchCampaignsAndTemplates = async () => {
    setLoading(true);
    try {
      const [campaignsSnap, tList] = await Promise.all([
        getDocs(collection(firestore, 'marketing_campaigns')),
        refreshTemplates(),
      ]);

      const cList = campaignsSnap.docs.map(doc => {
        const data = doc.data();
        const t = tList.find(temp => temp.id === data.templateId);
        return {
          id: doc.id,
          templateName: t ? t.name : 'Unknown Template',
          ...data
        };
      }) as Campaign[];
      
      setCampaigns(cList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    } catch (error) {
      console.error('Error fetching scheduler data:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to load campaigns.'
      });
    } finally {
      setLoading(false);
    }
  };

  const resolveCampaignSenderEmail = (): string => {
    const baseEmail = (replyToEmail || editingCampaign?.senderEmail || editingCampaign?.replyToEmail || 'marketing@mailplus.com.au').trim();
    if (senderType === 'sales_rep' && filterSalesRep !== 'all') {
      const repClean = filterSalesRep.trim().toLowerCase();
      if (repClean === 'lee russell') return 'lee.russell@mailplus.com.au';
      if (repClean === 'kerina helliwell') return 'kerina.helliwell@mailplus.com.au';
      if (repClean === 'luke forbes') return 'luke.forbes@mailplus.com.au';
    }
    return baseEmail;
  };

  const openTestModalForCampaign = (type: 'email' | 'sms') => {
    setTestType(type);
    if (type === 'email') {
      setTestSelectedEmailTemplateId(selectedTemplateId || '');
      setTestEmailSubject(subjectLine || '');
      const tmpl = templates.find(t => t.id === selectedTemplateId);
      setTestEmailBody(tmpl?.body || '');
      setTestSenderName((senderName || editingCampaign?.senderName || 'MailPlus Outbound Marketing').trim());
      setTestSenderEmail(resolveCampaignSenderEmail());
      const campaignAtts = attachments.length > 0 ? attachments : editingCampaign?.attachments ? editingCampaign.attachments : [];
      setTestAttachments(campaignAtts ? [...campaignAtts] : []);
    } else {
      setTestSelectedSmsTemplateId(selectedSmsTemplateId || '');
      setTestSmsBody(smsMessage || '');
    }
    setIsTestDialogOpen(true);
  };

  const handleSendTestEmail = async () => {
    if (!testEmailTo || !testEmailTo.includes('@')) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please enter a valid recipient email address.'
      });
      return;
    }
    if (!testEmailSubject || !testEmailBody) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Subject line and email body content are required.'
      });
      return;
    }

    const effectiveSenderEmail = (
      testSenderEmail ||
      resolveCampaignSenderEmail() ||
      replyToEmail ||
      'marketing@mailplus.com.au'
    ).trim();
    const effectiveSenderName = (
      testSenderName ||
      senderName ||
      'MailPlus Outbound Marketing'
    ).trim();

    if (effectiveSenderEmail && !effectiveSenderEmail.toLowerCase().endsWith('@mailplus.com.au')) {
      toast({
        variant: 'destructive',
        title: 'Domain Security Block',
        description: 'Sender email address must be an authorized @mailplus.com.au address.'
      });
      return;
    }

    const customFrom = effectiveSenderName
      ? `${effectiveSenderName} <${effectiveSenderEmail}>`
      : effectiveSenderEmail;

    setSendingTest(true);
    try {
      // Franchisee leave register and contact links are tokenized server-side in /api/campaigns/send-custom-email
      // with a unique encrypted token based on testEmailTo.
      let htmlToSend = testEmailBody;

      const res = await authFetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: testEmailTo,
          subject: testEmailSubject,
          html: htmlToSend,
          customFrom,
          authorName: effectiveSenderName,
          isTemplate: true,
          attachments: testAttachments.length > 0 ? testAttachments : undefined
        })
      });
      const result = await res.json();
      if (result.success) {
        toast({
          title: 'Test Email Dispatched',
          description: `Sent test email from ${effectiveSenderEmail} to ${testEmailTo}`
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Dispatch Failed',
          description: result.message || 'Failed to send test email.'
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Unexpected error sending test email.'
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendTestSms = async () => {
    if (!testSmsMobile || testSmsMobile.trim().length < 8) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please enter a valid Australian mobile number (e.g. 0412345678).'
      });
      return;
    }
    if (!testSmsBody || !testSmsBody.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'SMS message body cannot be empty.'
      });
      return;
    }

    setSendingTest(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/campaigns/send-custom-sms', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: testSmsMobile,
          message: testSmsBody
        })
      });
      const result = await res.json();
      if (result.success) {
        toast({
          title: 'Test SMS Dispatched',
          description: `Sent test SMS to ${testSmsMobile}`
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Dispatch Failed',
          description: result.message || 'Failed to send test SMS.'
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Unexpected error sending test SMS.'
      });
    } finally {
      setSendingTest(false);
    }
  };

  const normalizeAccountStatus = (d: any, isCompanyDoc = false): string => {
    const raw = String(d?.customerStatus || d?.status || d?.netsuiteLeadStatus || '').trim();
    const lower = raw.toLowerCase();
    if (
      lower === 'won' ||
      lower === 'signed' ||
      lower === 'signed customer' ||
      lower === 'customer' ||
      lower === 'cancellation requested' ||
      lower === 'service change requested' ||
      lower === 'cancellation pending' ||
      lower.startsWith('customer-signed') ||
      lower.startsWith('customer - signed')
    ) {
      return 'Signed';
    }
    if (
      lower === 'lost customer' ||
      lower === 'cancelled' ||
      lower.startsWith('customer-lost') ||
      lower.startsWith('customer - lost') ||
      lower.startsWith('customer-cancelled')
    ) {
      return 'Lost Customer';
    }
    if (isCompanyDoc && !raw) {
      return 'Signed';
    }
    return raw;
  };

  const scanStaffUsers = async () => {
    setLoadingStaffUsers(true);
    try {
      const usersSnap = await getDocs(collection(firestore, 'users'));
      const staffList: { uid: string; name: string; email: string; role: string }[] = [];
      usersSnap.docs.forEach((uDoc) => {
        const uData = uDoc.data();
        if (!isStaffUser(uData)) return;
        const email = String(uData.email || '').trim();
        const name = getStaffUserDisplayName(uData, email);
        const role = String(uData.activeRole || (Array.isArray(uData.assignedRoles) && uData.assignedRoles[0]) || uData.role || 'Staff').trim();
        staffList.push({ uid: uDoc.id, name, email, role });
      });
      staffList.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      setStaffUsersDirectory(staffList);
    } catch (uErr) {
      console.warn('Staff user directory scan warning:', uErr);
    } finally {
      setLoadingStaffUsers(false);
    }
  };

  const scanUniqueLeadFields = async () => {
    try {
      // 1. First scan franchisees collection to build ID <-> Name lookup maps
      const idToNameMap: Record<string, string> = {};
      const nameToIdsMap: Record<string, string[]> = {};
      const franNames = new Set<string>();

      try {
        const franSnap = await getDocs(collection(firestore, 'franchisees'));
        const dirItems: FranchiseeDirectoryItem[] = [];
        franSnap.docs.forEach(fDoc => {
          const fData = fDoc.data();
          const name = (fData?.name || '').trim();
          if (name && !/^\d+$/.test(name)) {
            franNames.add(name);
            const docId = fDoc.id;
            const internalId = fData?.internalId ? String(fData.internalId).trim() : '';
            const franchiseeId = fData?.franchiseeId ? String(fData.franchiseeId).trim() : '';
            const prospectPlusId = fData?.prospectPlusId ? String(fData.prospectPlusId).trim() : '';
            const territories = Array.isArray(fData?.territoryJson) ? fData.territoryJson : [];
            const primaryState =
              String(fData?.state || territories[0]?.state || '').trim().toUpperCase() || undefined;

            dirItems.push({
              id: docId,
              internalId: internalId || undefined,
              prospectPlusId: prospectPlusId || undefined,
              name,
              email: fData?.email ? String(fData.email).trim() : undefined,
              state: primaryState,
              salesRepAssigned: fData?.salesRepAssigned ? String(fData.salesRepAssigned).trim() : undefined,
              status: fData?.status ? String(fData.status).trim() : undefined,
              isArchived: Boolean(fData?.isArchived),
            });

            if (docId) idToNameMap[docId] = name;
            if (internalId) idToNameMap[internalId] = name;
            if (franchiseeId) idToNameMap[franchiseeId] = name;

            const existingIds = nameToIdsMap[name] || [];
            if (docId && !existingIds.includes(docId)) existingIds.push(docId);
            if (internalId && !existingIds.includes(internalId)) existingIds.push(internalId);
            if (franchiseeId && !existingIds.includes(franchiseeId)) existingIds.push(franchiseeId);
            nameToIdsMap[name] = existingIds;
          }
        });

        setFranchiseeDirectory(
          dirItems.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
        );
        // Hydrate franchisee options immediately so the dropdown never flashes "No options found"
        const immediateFranchisees = Array.from(franNames)
          .filter(n => Boolean(n && !/^\d+$/.test(n.trim())))
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
        setUniqueFranchisees(immediateFranchisees);
      } catch (fErr) {
        console.warn('Franchisee list scan warning:', fErr);
      }

      setFranchiseeIdToName(idToNameMap);
      setFranchiseeNameToIds(nameToIdsMap);

      // 2. Scan both leads and companies collections
      const [leadsSnap, companiesSnap] = await Promise.all([
        getDocs(collection(firestore, 'leads')),
        getDocs(collection(firestore, 'companies')).catch(() => ({ docs: [] } as any))
      ]);
      const camps = new Set<string>();
      const dialers = new Set<string>();
      const mLists = new Set<string>();
      const statuses = new Set<string>(['Signed']);
      const customerMap = new Map<string, { value: string; label: string; sublabel?: string }>();

      const processDoc = (docSnap: any, isCompanyDoc: boolean) => {
        const d = docSnap.data();
        if (d.campaign || d.customerCampaign) camps.add(d.campaign || d.customerCampaign);
        if (d.dialerAssigned) dialers.add(d.dialerAssigned);
        const rawFranVal = d.franchisee || d.franchiseeName;
        let resolvedFran = '';
        if (rawFranVal) {
          const rawFran = String(rawFranVal).trim();
          if (idToNameMap[rawFran]) {
            resolvedFran = idToNameMap[rawFran];
            franNames.add(resolvedFran);
          } else if (!/^\d+$/.test(rawFran)) {
            resolvedFran = rawFran;
            franNames.add(rawFran);
          }
        }
        const normStatus = normalizeAccountStatus(d, isCompanyDoc);
        if (normStatus) statuses.add(normStatus);
        if (d.marketingLists && Array.isArray(d.marketingLists)) {
          d.marketingLists.forEach((l: string) => mLists.add(l));
        }
        const displayName = String(d.companyName || d.company || d.name || d.customerName || '').trim();
        if (displayName && (!customerMap.has(docSnap.id) || isCompanyDoc)) {
          customerMap.set(docSnap.id, {
            value: docSnap.id,
            label: displayName,
            sublabel: resolvedFran || normStatus || undefined,
          });
        }
      };

      leadsSnap.docs.forEach((doc: any) => processDoc(doc, false));
      companiesSnap.docs.forEach((doc: any) => processDoc(doc, true));

      // Filter out any pure numeric strings and empty strings, sort alphabetically
      const cleanFranchisees = Array.from(franNames)
        .filter(name => Boolean(name && !/^\d+$/.test(name.trim())))
        .sort((a, b) => a.localeCompare(b));

      setUniqueCampaigns(Array.from(camps).sort());
      setUniqueDialers(Array.from(dialers).sort());
      setUniqueFranchisees(cleanFranchisees);
      setUniqueMarketingLists(Array.from(mLists).sort());
      setUniqueLeadStatuses(Array.from(statuses).sort());
      setCustomerExclusionOptions(
        Array.from(customerMap.values()).sort((a, b) =>
          a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true })
        )
      );
    } catch (error) {
      console.error('Lead scanning failed:', error);
    }
  };

  const calculateAudienceSize = async () => {
    setCalculatingRecipients(true);
    try {
      const suppressionSnap = await getDocs(collection(firestore, 'marketing_suppression_list'));
      const suppressed = new Set(suppressionSnap.docs.map(doc => doc.id.toLowerCase().trim()));

      const tempRecipients: any[] = [];
      let matchedCount = 0;
      let suppressedCount = 0;
      let rawRecordsCount = 0;

      if (targetAudience === 'users') {
        const usersSnap = await getDocs(collection(firestore, 'users'));
        const matchedUsers = usersSnap.docs.filter((docSnap) =>
          isStaffUserMatched(docSnap.id, docSnap.data(), {
            userSelectionMode,
            selectedUserIds: filterSelectedUsers,
            excludedUserIds: filterExcludedUsers,
          })
        );

        rawRecordsCount = matchedUsers.length;
        const isSms = campaignType === 'sms';
        const seenIdentities = new Set<string>();

        matchedUsers.forEach((docSnap) => {
          const u = docSnap.data();
          const email = String(u.email || '').toLowerCase().trim();
          const name = getStaffUserDisplayName(u, email);
          const roleLabel = String(u.activeRole || (Array.isArray(u.assignedRoles) && u.assignedRoles[0]) || u.role || 'Staff').trim();

          if (isSms) {
            const rawPhone = String(u.mobileNumber || u.mobile || u.phoneNumber || u.phone || u.aircallPhoneNumber || u.dialpadPhoneNumber || u.telcodePhoneNumber || '').trim();
            const phoneClean = rawPhone.replace(/[^\d+]/g, '');
            if (phoneClean) {
              if (seenIdentities.has(phoneClean)) return;
              seenIdentities.add(phoneClean);
              matchedCount++;
              tempRecipients.push({
                docId: docSnap.id,
                email,
                phone: phoneClean,
                name,
                companyName: roleLabel || 'MailPlus Staff',
                salesRep: 'Internal',
                dialer: 'N/A',
                franchisee: roleLabel || 'Staff',
                isSuppressed: false,
              });
            }
          } else if (email) {
            if (seenIdentities.has(email)) return;
            seenIdentities.add(email);
            const isSuppressed = suppressed.has(email);
            if (isSuppressed) {
              suppressedCount++;
            } else {
              matchedCount++;
            }
            tempRecipients.push({
              docId: docSnap.id,
              email,
              name,
              companyName: roleLabel || 'MailPlus Staff',
              salesRep: 'Internal',
              dialer: 'N/A',
              franchisee: roleLabel || 'Staff',
              isSuppressed,
            });
          }
        });
      } else if (targetAudience === 'franchisees') {
        const franchiseesSnap = await getDocs(collection(firestore, 'franchisees'));
        const matchedFranchisees = franchiseesSnap.docs.filter(doc => {
          const f = doc.data();
          if (filterSalesRep !== 'all' && f.salesRepAssigned !== filterSalesRep) return false;
          if (filterSelectedFranchisees.length > 0) {
            const matchesSelected = filterSelectedFranchisees.some(sel =>
              sel.toLowerCase().trim() === (f.name || '').toLowerCase().trim() ||
              sel === doc.id ||
              (f.internalId && sel === String(f.internalId))
            );
            if (!matchesSelected) return false;
          }
          if (filterFranchiseeState !== 'all') {
            const territories = f.territoryJson || [];
            const hasState = territories.some((t: any) => t.state?.toUpperCase() === filterFranchiseeState.toUpperCase());
            if (!hasState) return false;
          }
          if (isFranchiseeExcluded(doc.id, f, filterExcludedFranchisees)) return false;
          return true;
        });

        rawRecordsCount = matchedFranchisees.length;
        const isSms = campaignType === 'sms';
        const seenIdentities = new Set<string>();

        matchedFranchisees.forEach(doc => {
          const f = doc.data();
          if (isSms) {
            const rawPhone = (f.mobile || f.phone || '').trim();
            const phoneClean = rawPhone.replace(/[^\d+]/g, '');
            if (phoneClean) {
              if (seenIdentities.has(phoneClean)) return;
              seenIdentities.add(phoneClean);

              matchedCount++;
              tempRecipients.push({
                docId: doc.id,
                email: f.email?.toLowerCase().trim() || '',
                phone: phoneClean,
                name: f.mainContact || f.name || 'Franchisee',
                companyName: f.name || 'Unknown Company',
                salesRep: f.salesRepAssigned || 'Unassigned',
                dialer: 'N/A',
                franchisee: f.name || 'N/A',
                isSuppressed: false
              });
            }
          } else {
            const email = f.email?.toLowerCase().trim();
            if (email) {
              if (seenIdentities.has(email)) return;
              seenIdentities.add(email);

              const isSuppressed = suppressed.has(email);
              if (isSuppressed) {
                suppressedCount++;
              } else {
                matchedCount++;
              }
              tempRecipients.push({
                docId: doc.id,
                email,
                name: f.mainContact || f.name || 'Franchisee',
                companyName: f.name || 'Unknown Company',
                salesRep: f.salesRepAssigned || 'Unassigned',
                dialer: 'N/A',
                franchisee: f.name || 'N/A',
                isSuppressed
              });
            }
          }
        });
      } else {
        const normalizedFilterStatus =
          filterLeadStatus === 'all'
            ? 'all'
            : normalizeAccountStatus({ status: filterLeadStatus }, false);

        // Determine which collections to query based on targetAudience & status filter
        const shouldQueryLeads =
          targetAudience === 'leads' ||
          targetAudience === 'leads_and_companies' ||
          (targetAudience === 'companies' && (normalizedFilterStatus === 'all' || normalizedFilterStatus === 'Signed'));

        const shouldQueryCompanies =
          targetAudience === 'companies' ||
          targetAudience === 'leads_and_companies' ||
          (targetAudience === 'leads' && (normalizedFilterStatus === 'Signed' || normalizedFilterStatus === 'Lost Customer'));

        const [leadsSnap, companiesSnap] = await Promise.all([
          shouldQueryLeads ? getDocs(collection(firestore, 'leads')) : Promise.resolve({ docs: [] } as any),
          shouldQueryCompanies ? getDocs(collection(firestore, 'companies')) : Promise.resolve({ docs: [] } as any),
        ]);

        const candidateDocs: { doc: any; sourceCollection: 'leads' | 'companies'; isCompanyDoc: boolean }[] = [
          ...leadsSnap.docs.map((doc: any) => ({ doc, sourceCollection: 'leads' as const, isCompanyDoc: false })),
          ...companiesSnap.docs.map((doc: any) => ({ doc, sourceCollection: 'companies' as const, isCompanyDoc: true })),
        ];

        // 1. Pre-filter records to avoid querying contacts for skipped ones
        const matchedRecords = candidateDocs.filter(({ doc, isCompanyDoc }) => {
          const lead = doc.data();
          const normStatus = normalizeAccountStatus(lead, isCompanyDoc);

          // If specifically targeting 'companies' (Signed Customers) and no status filter set, only include Signed records
          if (targetAudience === 'companies' && normalizedFilterStatus === 'all') {
            if (normStatus !== 'Signed') return false;
          }

          if (filterCampaign !== 'all' && (lead.campaign || lead.customerCampaign) !== filterCampaign) return false;
          if (filterSalesRep !== 'all' && lead.salesRepAssigned !== filterSalesRep) return false;
          if (filterDialer !== 'all' && lead.dialerAssigned !== filterDialer) return false;
          if (filterFranchisee !== 'all') {
            const leadFran = String(lead.franchisee || lead.franchiseeName || '').trim();
            const leadFranName = franchiseeIdToName[leadFran] || leadFran;
            const filterFranIds = franchiseeNameToIds[filterFranchisee] || [];
            const matches =
              leadFran.toLowerCase() === filterFranchisee.toLowerCase() ||
              leadFranName.toLowerCase() === filterFranchisee.toLowerCase() ||
              filterFranIds.includes(leadFran);
            if (!matches) return false;
          }
          if (filterMarketingList !== 'all' && (!lead.marketingLists || !lead.marketingLists.includes(filterMarketingList))) return false;
          if (normalizedFilterStatus !== 'all') {
            if (normStatus.toLowerCase() !== normalizedFilterStatus.toLowerCase()) return false;
          }
          if (
            isLeadOrCompanyExcluded(
              doc.id,
              lead,
              { excludedCustomers: filterExcludedCustomers, excludedFranchisees: filterExcludedFranchisees },
              franchiseeIdToName,
              franchiseeNameToIds
            )
          ) {
            return false;
          }
          return true;
        });

        rawRecordsCount = matchedRecords.length;

        // 2. Fetch all contacts in parallel from the appropriate collection ('leads' or 'companies')
        const contactsResults = await Promise.all(
          matchedRecords.map(async ({ doc, sourceCollection }) => {
            const lead = doc.data();
            const leadId = doc.id;
            try {
              const contactsSnap = await getDocs(collection(firestore, sourceCollection, leadId, 'contacts'));
              return { leadId, lead: { ...lead, id: leadId }, contactsSnap };
            } catch (e) {
              console.error(`Error fetching contacts for ${sourceCollection}/${leadId}:`, e);
              return { leadId, lead: { ...lead, id: leadId }, contactsSnap: { empty: true, docs: [] } as any };
            }
          })
        );

        // 3. Aggregate results (deduplicating by email so records in both leads & companies aren't double-counted)
        const seenEmails = new Set<string>();
        for (const { lead, contactsSnap } of contactsResults) {
          const contacts: { email: string; name: string }[] = [];
          const displayCompanyName = lead.companyName || lead.company || lead.name || lead.customerName || 'Unknown Company';

          if (contactsSnap && !contactsSnap.empty) {
            contactsSnap.docs.forEach((cDoc: any) => {
              const c = cDoc.data();
              if (c.email && c.sendEmail !== 'no' && !c.optedOut) {
                contacts.push({
                  email: c.email.toLowerCase().trim(),
                  name: c.name || displayCompanyName || 'Customer'
                });
              }
            });
          }

          if (contacts.length === 0) {
            const fallbackEmail = lead.customerServiceEmail || lead.email || lead.contactEmail || lead.primaryEmail;
            if (fallbackEmail) {
              contacts.push({
                email: String(fallbackEmail).toLowerCase().trim(),
                name: lead.mainContact || lead.contactName || displayCompanyName || 'Customer'
              });
            }
          }

          contacts.forEach(({ email, name }) => {
            if (!email || seenEmails.has(email)) return;
            seenEmails.add(email);

            const isSuppressed = suppressed.has(email);
            if (isSuppressed) {
              suppressedCount++;
            } else {
              matchedCount++;
            }
            const rawFran = String(lead.franchisee || lead.franchiseeName || '').trim();
            tempRecipients.push({
              docId: lead.id || '',
              email,
              name,
              companyName: displayCompanyName,
              prospectPlusId: lead.prospectPlusId || lead.customerEntityId || lead.entityId || lead.id || '',
              salesRep: lead.salesRepAssigned || 'Unassigned',
              dialer: lead.dialerAssigned || 'Unassigned',
              franchisee: franchiseeIdToName[rawFran] || rawFran || 'Unassigned',
              isSuppressed
            });
          });
        }
      }

      setScannedRecipients(matchedCount);
      setScannedSuppressed(suppressedCount);
      setScannedRawRecords(rawRecordsCount);
      setRecipientsList(tempRecipients);
      setHasCalculated(true);

    } catch (error) {
      console.error('Error calculating audience size:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to calculate recipient pool.'
      });
    } finally {
      setCalculatingRecipients(false);
    }
  };

  const exportPoolToCSV = () => {
    if (recipientsList.length === 0) return;
    const grant = exportAccess.getApprovedGrant('Campaign Pool CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Campaign Pool CSV', `${recipientsList.length} recipients`);
      return;
    }
    
    // Build CSV headers and content
    const headers = ['Email', 'Name', 'Company', 'Prospect+ ID', 'Sales Rep Assigned', 'Dialer Assigned', 'Franchisee', 'Status'];
    const rows = recipientsList.map(r => [
      r.email,
      r.name,
      r.companyName,
      r.prospectPlusId || '',
      r.salesRep,
      r.dialer,
      r.franchisee,
      r.isSuppressed ? 'Suppressed' : 'Active'
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `recipient_pool_${campaignName.toLowerCase().replace(/\s+/g, '_') || 'export'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleTemplateChange = (val: string) => {
    setSelectedTemplateId(val);
    const temp = templates.find(t => t.id === val);
    if (temp) {
      setSubjectLine(temp.subject);
    }
  };

  const [processingScheduled, setProcessingScheduled] = useState(false);

  const handleRunScheduledQueue = async () => {
    if (!confirm('Do you want to process and dispatch all queued campaigns that are currently due?')) return;
    setProcessingScheduled(true);
    toast({
      title: 'Scheduler Running',
      description: 'Checking and dispatching queued campaigns...'
    });

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }
      const res = await fetch('/api/cron/process-scheduled-campaigns', {
        method: 'POST',
        headers
      });
      const data = await res.json();
      if (data.processedCount > 0) {
        toast({
          title: 'Scheduled Queue Processed',
          description: `Dispatched ${data.processedCount} scheduled campaign(s).`
        });
        fetchCampaignsAndTemplates();
      } else {
        toast({
          title: 'Queue Up to Date',
          description: data.message || 'No scheduled campaigns are currently due for dispatch.'
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Scheduler Error',
        description: err.message || 'Failed to trigger scheduled campaigns.'
      });
    } finally {
      setProcessingScheduled(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const campaignToDelete = campaigns.find(c => c.id === id);
    if (!canManageCampaign(campaignToDelete || null)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to delete this campaign.'
      });
      return;
    }
    if (!confirm('Are you sure you want to delete this campaign?')) return;
    try {
      await deleteDoc(doc(firestore, 'marketing_campaigns', id));
      toast({ title: 'Campaign deleted.' });
      fetchCampaignsAndTemplates();
    } catch {
      toast({ variant: 'destructive', title: 'Deletion failed.' });
    }
  };

  const handleEditCampaign = (c: Campaign) => {
    if (!canManageCampaign(c)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to edit this campaign.'
      });
      return;
    }
    setEditingCampaign(c);
    setCampaignName(c.name);
    setCampaignType(c.campaignType || 'email');
    setTargetAudience(c.targetAudience || 'leads');
    setSmsMessage(c.smsMessage || '');
    setSelectedTemplateId(c.templateId || '');
    setSenderType(c.senderType || 'default');
    setSenderName(c.senderName || 'MailPlus Outbound Marketing');
    setReplyToEmail(c.replyToEmail || 'marketing@mailplus.com.au');
    setSubjectLine(c.subjectLine || '');
    setSchedulingType(c.schedulingType || (c.status === 'draft' ? 'draft' : 'instant'));
    if (c.scheduledAt) {
      try {
        const dt = new Date(c.scheduledAt);
        const year = dt.getFullYear();
        const month = String(dt.getMonth() + 1).padStart(2, '0');
        const day = String(dt.getDate()).padStart(2, '0');
        const hours = String(dt.getHours()).padStart(2, '0');
        const mins = String(dt.getMinutes()).padStart(2, '0');
        setScheduledDate(`${year}-${month}-${day}`);
        setScheduledTime(`${hours}:${mins}`);
      } catch (e) {
        setScheduledDate('');
        setScheduledTime('');
      }
    } else {
      setScheduledDate('');
      setScheduledTime('');
    }
    const filters = c.audienceFilters || {};
    setFilterCampaign(filters.customerCampaign || 'all');
    setFilterSalesRep(filters.salesRepAssigned || 'all');
    setFilterDialer(filters.dialerAssigned || 'all');
    setFilterFranchisee((filters.franchisee ? franchiseeIdToName[filters.franchisee] : undefined) || filters.franchisee || 'all');
    const rawSelectedFrans: string[] = filters.selectedFranchisees || [];
    setFilterSelectedFranchisees(rawSelectedFrans.map(item => franchiseeIdToName[item] || item));
    setFilterFranchiseeState(filters.state || 'all');
    setFilterMarketingList(filters.marketingList || 'all');
    setFilterLeadStatus(filters.leadStatus || 'all');
    const rawExcludedFrans: string[] = filters.excludedFranchisees || [];
    setFilterExcludedFranchisees(rawExcludedFrans.map(item => franchiseeIdToName[item] || item));
    setFilterExcludedCustomers(filters.excludedCustomers || []);
    setUserSelectionMode(filters.userSelectionMode || 'all_staff');
    setFilterSelectedUsers(filters.selectedUserIds || []);
    setFilterExcludedUsers(filters.excludedUserIds || []);
    setSelectedJourneyIds(c.nurtureJourneyIds || []);
    setSelectedEmailTemplateIds(c.emailTemplateIds || []);
    setSelectedSmsTemplateIds(c.smsTemplateIds || []);
    setSelectedSmsTemplateId(c.smsTemplateIds?.[0] || '');
    setAttachments(c.attachments ? [...c.attachments] : []);
    setIsOpen(true);
  };
 
  const saveCampaign = async (overrideSchedulingType?: 'instant' | 'scheduled' | 'draft') => {
    const effectiveSchedulingType = overrideSchedulingType || schedulingType;
    const isSavingDraft = campaignType !== 'container' && effectiveSchedulingType === 'draft';

    // 1. Mandatory Validations
    if (editingCampaign?.id && !canManageCampaign(editingCampaign)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to edit this campaign.'
      });
      return;
    }

    if (!campaignName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Campaign Name is required.'
      });
      return;
    }

    if (campaignType === 'email') {
      if (!isSavingDraft && (!selectedTemplateId || !senderName || !replyToEmail || !subjectLine)) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'All basic setup fields are required before sending or scheduling an Email campaign.'
        });
        return;
      }

      // 2. Outbound @mailplus.com.au check
      if (replyToEmail && !replyToEmail.endsWith('@mailplus.com.au')) {
        toast({
          variant: 'destructive',
          title: 'Domain Security Block',
          description: 'Sender Reply-To Email must route natively through an authorized @mailplus.com.au account to protect domain reputation and deliverability.'
        });
        return;
      }
    } else if (campaignType === 'sms') {
      if (!isSavingDraft && !smsMessage.trim()) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'SMS Message is required before sending or scheduling an SMS campaign.'
        });
        return;
      }
    }

    if (campaignType !== 'container' && targetAudience === 'users' && userSelectionMode === 'individual' && filterSelectedUsers.length === 0 && !isSavingDraft) {
      toast({
        variant: 'destructive',
        title: 'Recipient Selection Required',
        description: 'Please select at least one staff user, or switch to All Staff.'
      });
      return;
    }

    if (campaignType !== 'container' && effectiveSchedulingType === 'scheduled' && (!scheduledDate || !scheduledTime)) {
      toast({
        variant: 'destructive',
        title: 'Scheduling Error',
        description: 'Please specify the future send date and time.'
      });
      return;
    }

    setSubmitting(true);
    const now = new Date().toISOString();
    const scheduledAt = (campaignType !== 'container' && effectiveSchedulingType === 'scheduled') ? new Date(`${scheduledDate}T${scheduledTime}`).toISOString() : null;

    try {
      const campaignData: any = {
        name: campaignName.trim(),
        campaignType,
        nurtureJourneyIds: selectedJourneyIds,
        emailTemplateIds: selectedEmailTemplateIds,
        smsTemplateIds: selectedSmsTemplateId ? [selectedSmsTemplateId] : selectedSmsTemplateIds,
        updatedAt: now,
      };

      if (campaignType === 'container') {
        campaignData.status = 'active';
      } else {
        campaignData.targetAudience = targetAudience;
        campaignData.schedulingType = effectiveSchedulingType;
        campaignData.audienceFilters = {
          customerCampaign: filterCampaign === 'all' ? undefined : filterCampaign,
          salesRepAssigned: filterSalesRep === 'all' ? undefined : filterSalesRep,
          dialerAssigned: filterDialer === 'all' ? undefined : filterDialer,
          franchisee: filterFranchisee === 'all' ? undefined : filterFranchisee,
          marketingList: filterMarketingList === 'all' ? undefined : filterMarketingList,
          leadStatus: filterLeadStatus === 'all' ? undefined : filterLeadStatus,
          selectedFranchisees: filterSelectedFranchisees.length > 0 ? filterSelectedFranchisees : undefined,
          state: filterFranchiseeState === 'all' ? undefined : filterFranchiseeState,
          excludedFranchisees: filterExcludedFranchisees.length > 0 ? filterExcludedFranchisees : undefined,
          excludedCustomers: filterExcludedCustomers.length > 0 ? filterExcludedCustomers : undefined,
          userSelectionMode: targetAudience === 'users' ? userSelectionMode : undefined,
          selectedUserIds: targetAudience === 'users' && userSelectionMode === 'individual' && filterSelectedUsers.length > 0 ? filterSelectedUsers : undefined,
          excludedUserIds: targetAudience === 'users' && filterExcludedUsers.length > 0 ? filterExcludedUsers : undefined,
        };

        // Determine status based on schedulingType and existing status:
        if (effectiveSchedulingType === 'draft') {
          campaignData.status = editingCampaign?.status === 'sent' ? 'sent' : 'draft';
        } else if (effectiveSchedulingType === 'scheduled') {
          campaignData.status = 'queued';
        } else {
          // effectiveSchedulingType === 'instant'
          if (editingCampaign?.id && editingCampaign.status === 'sent') {
            campaignData.status = 'sent';
          } else {
            campaignData.status = 'sending';
          }
        }
      }

      if (campaignType === 'email') {
        campaignData.templateId = selectedTemplateId;
        campaignData.senderType = senderType;
        campaignData.senderName = senderName;
        campaignData.replyToEmail = replyToEmail;
        campaignData.senderEmail = replyToEmail;
        campaignData.subjectLine = subjectLine;
        campaignData.attachments = attachments.map(a => ({
          name: a.name,
          url: a.url,
          ...(a.size ? { size: a.size } : {})
        }));
      } else if (campaignType === 'sms') {
        campaignData.smsMessage = smsMessage;
      }

      // If scheduled, persist the ISO string; otherwise set to null to clear any previous schedule
      campaignData.scheduledAt = (campaignType !== 'container' && effectiveSchedulingType === 'scheduled') ? scheduledAt : null;

      // Clean undefined properties from campaignData and its sub-objects to prevent Firestore write errors
      const cleanUndefined = (obj: any): any => {
        const cleaned: any = {};
        for (const key in obj) {
          if (obj[key] === undefined) continue;
          if (obj[key] !== null && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
            cleaned[key] = cleanUndefined(obj[key]);
          } else {
            cleaned[key] = obj[key];
          }
        }
        return cleaned;
      };
      const cleanedCampaignData = cleanUndefined(campaignData);

      let docId = '';
      if (editingCampaign?.id) {
        const ref = doc(firestore, 'marketing_campaigns', editingCampaign.id);
        await updateDoc(ref, cleanedCampaignData);
        docId = editingCampaign.id;
        toast({
          title: isSavingDraft ? 'Campaign Saved' : 'Campaign Updated',
          description: effectiveSchedulingType === 'instant' && campaignData.status === 'sending'
            ? 'Dispatching campaign immediately...'
            : effectiveSchedulingType === 'scheduled'
              ? `Scheduled to send on ${new Date(scheduledAt!).toLocaleString()}`
              : isSavingDraft
                ? 'Campaign saved. You can come back anytime to send immediately or schedule it.'
                : 'Campaign configuration and linked assets updated successfully.'
        });
      } else {
        cleanedCampaignData.createdAt = now;
        cleanedCampaignData.createdBy = user?.uid || '';
        cleanedCampaignData.createdByRole = userProfile?.activeRole || '';
        cleanedCampaignData.metrics = {
          sent: 0,
          delivered: 0,
          opened: 0,
          clicked: 0,
          bounced: 0,
          unsubscribed: 0
        };
        const docRef = await addDoc(collection(firestore, 'marketing_campaigns'), cleanedCampaignData);
        docId = docRef.id;
        toast({
          title: campaignType === 'container'
            ? 'Campaign Created'
            : isSavingDraft
              ? 'Campaign Saved'
              : effectiveSchedulingType === 'scheduled'
                ? 'Campaign Scheduled'
                : 'Campaign Initiated',
          description: campaignType === 'container' 
            ? 'Container campaign created successfully.' 
            : isSavingDraft
              ? 'Campaign saved for later. You can return anytime to send immediately or schedule it.'
              : effectiveSchedulingType === 'scheduled' 
                ? `Queued to send on ${new Date(scheduledAt!).toLocaleString()}` 
                : `Compiling recipients and dispatching ${campaignType === 'sms' ? 'SMS' : 'Email'} campaign...`
        });
      }

      setIsOpen(false);

      // If instant and not container, trigger backend send immediately (both for new campaigns and edited unsent campaigns)
      const shouldDispatchInstant = campaignType !== 'container' && effectiveSchedulingType === 'instant' && campaignData.status === 'sending';
      if (shouldDispatchInstant) {
        const endpoint = campaignType === 'sms' ? '/api/campaigns/send-sms' : '/api/campaigns/send';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          const idToken = await user.getIdToken();
          headers['Authorization'] = `Bearer ${idToken}`;
        }

        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({ campaignId: docId })
          });
          const result = await response.json();
          
          if (result.success) {
            toast({
              title: 'Dispatched Successfully',
              description: `Sent to ${result.metrics?.sent ?? 0} recipient(s). Bounces: ${result.metrics?.bounced ?? 0}.`
            });
          } else {
            // Revert stuck 'sending' status to 'failed' in Firestore
            await updateDoc(doc(firestore, 'marketing_campaigns', docId), {
              status: 'failed',
              lastError: result.message || 'Dispatch API failed.'
            }).catch(() => {});

            toast({
              variant: 'destructive',
              title: 'Send API Failed',
              description: result.message || 'System was unable to complete campaign dispatch.'
            });
          }
        } catch (sendErr: any) {
          // Revert stuck 'sending' status to 'failed' in Firestore
          await updateDoc(doc(firestore, 'marketing_campaigns', docId), {
            status: 'failed',
            lastError: sendErr.message || 'Network error triggering dispatch.'
          }).catch(() => {});

          toast({
            variant: 'destructive',
            title: 'Send Error',
            description: sendErr.message || 'Failed to trigger dispatch.'
          });
        }
      }

      fetchCampaignsAndTemplates();
      if (onCampaignCreated) onCampaignCreated();

    } catch (error) {
      console.error('Error queuing campaign:', error);
      toast({
        variant: 'destructive',
        title: 'Error Saving Campaign',
        description: 'Failed to write configuration to Firestore.'
      });
    } finally {
      setSubmitting(false);
      resetForm();
    }
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveCampaign();
  };

  const resetForm = () => {
    setEditingCampaign(null);
    setCampaignName('');
    setCampaignType('email');
    setTargetAudience('leads');
    setSmsMessage('');
    setSelectedTemplateId('');
    setSelectedSmsTemplateId('');
    setSenderType('default');
    setSenderName('MailPlus Outbound Marketing');
    setReplyToEmail('marketing@mailplus.com.au');
    setSubjectLine('');
    setAttachments([]);
    setSchedulingType('draft');
    setScheduledDate('');
    setScheduledTime('');
    setFilterCampaign('all');
    setFilterSalesRep('all');
    setFilterDialer('all');
    setFilterFranchisee('all');
    setFilterSelectedFranchisees([]);
    setFilterFranchiseeState('all');
    setFilterMarketingList('all');
    setFilterLeadStatus('all');
    setFilterExcludedFranchisees([]);
    setFilterExcludedCustomers([]);
    setUserSelectionMode('all_staff');
    setFilterSelectedUsers([]);
    setFilterExcludedUsers([]);
    setHasCalculated(false);
    setShowPoolPreview(false);
    setRecipientsList([]);
    setSelectedJourneyIds([]);
    setSelectedEmailTemplateIds([]);
    setSelectedSmsTemplateIds([]);
  };

  if (loading) {
    return <FullScreenLoader message="Loading campaign scheduler & audience lists..." />;
  }

  return (
    <div className="space-y-5">
      {header}
      {/* Executive KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">Total Campaigns</span>
            <span className="text-2xl font-bold text-slate-900 mt-0.5 block">{campaignStats.total}</span>
            <span className="text-[11px] text-slate-500 mt-1 block">
              {campaignStats.emailCount} Email · {campaignStats.smsCount} SMS · {campaignStats.containerCount} Container
            </span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">Completed Dispatches</span>
            <span className="text-2xl font-bold text-emerald-700 mt-0.5 block">{campaignStats.sentCount}</span>
            <span className="text-[11px] text-slate-500 mt-1 block">
              Active &amp; delivered blasts
            </span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">Scheduled Queue</span>
            <span className="text-2xl font-bold text-amber-600 mt-0.5 block">{campaignStats.queuedCount}</span>
            <span className="text-[11px] text-slate-500 mt-1 block">
              Awaiting scheduled trigger
            </span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">Total Reach</span>
            <span className="text-2xl font-bold text-[#095c7b] mt-0.5 block">{campaignStats.totalRecipientsReached.toLocaleString()}</span>
            <span className="text-[11px] text-slate-500 mt-1 block">
              Cumulative recipients dispatched
            </span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-sky-50 text-[#095c7b] flex items-center justify-center shrink-0">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Main Action & Filter Bar Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">Campaign Automations</h2>
            <p className="text-xs text-slate-500">Queue, segment, and dispatch outbound marketing communications across Leads, Signed Customers, and Franchisees</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {campaigns.some(c => c.status === 'queued' && (!c.scheduledAt || new Date(c.scheduledAt) <= new Date())) && (
              <Button
                variant="outline"
                onClick={handleRunScheduledQueue}
                disabled={processingScheduled}
                className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 gap-2 font-medium h-9 text-xs cursor-pointer"
                title="Dispatch campaigns in queue whose scheduled time has arrived"
              >
                {processingScheduled ? (
                  <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                ) : (
                  <Clock className="h-4 w-4 text-amber-600" />
                )}
                Process Due Queue ({campaigns.filter(c => c.status === 'queued' && (!c.scheduledAt || new Date(c.scheduledAt) <= new Date())).length})
              </Button>
            )}

            <Button 
              variant="outline" 
              onClick={() => setIsTestDialogOpen(true)}
              className="border-purple-200 bg-white text-purple-700 hover:bg-purple-50 gap-2 h-9 text-xs cursor-pointer"
            >
              <TestTube className="h-4 w-4 text-purple-600" /> Send Test Email / SMS
            </Button>

            <Dialog open={isOpen} onOpenChange={(open) => { setIsOpen(open); if(!open) resetForm(); }}>
              <DialogTrigger asChild>
                <Button className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-2 h-9 text-xs font-medium shadow-sm cursor-pointer">
                  <Plus className="h-4 w-4" /> Create Campaign
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-4xl bg-white p-0 overflow-hidden border border-slate-200 shadow-2xl sm:rounded-2xl">
                <form onSubmit={handleScheduleSubmit} className="flex flex-col max-h-[90vh]">
                  <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800 shrink-0">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-lg bg-[#095c7b] flex items-center justify-center text-white shrink-0">
                        <Send className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <DialogTitle className="text-base font-semibold text-white">
                          {editingCampaign ? 'Edit Outbound Marketing Campaign' : 'Setup Outbound Marketing Campaign'}
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-300 mt-0.5">
                          Configure Microsoft Outlook-authenticated communications. Follow Spam Act compliance strictly.
                        </DialogDescription>
                      </div>
                    </div>
                  </DialogHeader>

                  <div className="overflow-y-auto px-6 py-5 space-y-5 flex-1 bg-white">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      {/* Left Column: 1. Envelope Setup (5 cols) */}
                      <div className="lg:col-span-5 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-4 flex flex-col justify-between">
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                            <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                              <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-[#095c7b] text-white text-[11px] font-bold">1</span>
                              Envelope Setup
                            </h3>
                            <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">Channel &amp; Identity</span>
                          </div>

                          {/* Segmented Campaign Type Selector */}
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold text-slate-700">Campaign Type</label>
                            <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-lg">
                              <button
                                type="button"
                                onClick={() => setCampaignType('email')}
                                className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  campaignType === 'email'
                                    ? 'bg-white text-[#095c7b] shadow-sm font-semibold'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                Email
                              </button>
                              <button
                                type="button"
                                onClick={() => setCampaignType('sms')}
                                className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  campaignType === 'sms'
                                    ? 'bg-white text-purple-700 shadow-sm font-semibold'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                                SMS
                              </button>
                              <button
                                type="button"
                                onClick={() => setCampaignType('container')}
                                className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  campaignType === 'container'
                                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <Folder className="h-3.5 w-3.5" aria-hidden="true" />
                                Container
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-slate-700">Campaign Identifier</label>
                            <Input 
                              placeholder="e.g. Q2 Outbound Welcome Blast"
                              value={campaignName}
                              onChange={(e) => setCampaignName(e.target.value)}
                              className="bg-white h-9 text-xs"
                            />
                          </div>

                          {campaignType === 'email' && (
                            <>
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-700">Sender Identity</label>
                                <Select value={senderType} onValueChange={(val: 'default' | 'sales_rep') => setSenderType(val)}>
                                  <SelectTrigger className="bg-white h-9 text-xs">
                                    <SelectValue placeholder="Select sender source..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="default">Use Default Address (specified below)</SelectItem>
                                    <SelectItem value="sales_rep">Dynamic Assigned Sales Rep (Lee, Kerina, Luke)</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>

                              {senderType === 'sales_rep' && (
                                <p className="text-[11px] text-slate-600 leading-relaxed bg-sky-50/80 p-2.5 rounded-lg border border-sky-200/80">
                                  <strong className="text-slate-800">Dynamic Mailbox Routing:</strong> Outbound emails route from the mailbox matching the account&apos;s assigned sales rep (e.g. <code>lee.russell@mailplus.com.au</code>), with fallback credentials below.
                                </p>
                              )}

                              <div className="space-y-2.5">
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-slate-700">
                                    {senderType === 'sales_rep' ? 'Fallback Display Name' : 'Sender Display Name'}
                                  </label>
                                  <Input 
                                    placeholder="e.g. MailPlus Outbound Marketing"
                                    value={senderName}
                                    onChange={(e) => setSenderName(e.target.value)}
                                    className="bg-white h-9 text-xs"
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-semibold text-slate-700">
                                      {senderType === 'sales_rep' ? 'Fallback Reply-To Email' : 'Sender / Reply-To Address'}
                                    </label>
                                    {isVerifyingSender && (
                                      <span className="text-[10px] text-slate-500 flex items-center gap-1">
                                        <Loader2 className="w-3 h-3 animate-spin text-sky-600" />
                                        Checking M365 mailbox...
                                      </span>
                                    )}
                                  </div>
                                  <Input 
                                    placeholder="e.g. customerservice@mailplus.com.au"
                                    value={replyToEmail}
                                    onChange={(e) => setReplyToEmail(e.target.value)}
                                    className={`bg-white h-9 text-xs ${
                                      !replyToEmail.endsWith('@mailplus.com.au') || (senderVerification && !senderVerification.valid)
                                        ? 'border-destructive text-destructive'
                                        : senderVerification?.canSendDirect
                                        ? 'border-emerald-500 focus-visible:ring-emerald-500'
                                        : senderVerification && !senderVerification.canSendDirect
                                        ? 'border-amber-500 focus-visible:ring-amber-500'
                                        : ''
                                    }`}
                                  />
                                  {!replyToEmail.endsWith('@mailplus.com.au') && (
                                    <span className="text-[10px] text-destructive font-semibold block">Must match @mailplus.com.au domain</span>
                                  )}

                                  {/* Real-time M365 Mailbox Verification Badge */}
                                  {replyToEmail.endsWith('@mailplus.com.au') && senderVerification && (
                                    <div className={`p-2.5 rounded-lg text-[11px] leading-relaxed border ${
                                      senderVerification.canSendDirect
                                        ? 'bg-emerald-50/90 text-emerald-900 border-emerald-200'
                                        : senderVerification.status === 'not_found' || senderVerification.status === 'forbidden'
                                        ? 'bg-red-50/90 text-red-900 border-red-200'
                                        : 'bg-amber-50/90 text-amber-900 border-amber-200'
                                    }`}>
                                      <div className="flex items-start gap-2">
                                        {senderVerification.canSendDirect ? (
                                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                        ) : (
                                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                        )}
                                        <div className="space-y-0.5">
                                          <div className="font-semibold text-[11px]">
                                            {senderVerification.canSendDirect
                                              ? `✓ Verified Mailbox — Sent messages will save to '${replyToEmail}' Sent Items`
                                              : senderVerification.status === 'not_found'
                                              ? `Mailbox Not Found in Microsoft 365`
                                              : `Sent Items Warning (Will route via fallback)`}
                                          </div>
                                          <p className="text-[10.5px] opacity-90 leading-normal">
                                            {senderVerification.message}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-700">Email Template</label>
                                <Select value={selectedTemplateId} onValueChange={handleTemplateChange}>
                                  <SelectTrigger className="bg-white h-9 text-xs">
                                    <SelectValue placeholder="Select email layout..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {groupedTemplates.map(group => (
                                      <SelectGroup key={group.campaignId}>
                                        <SelectLabel className="font-bold text-[10px] uppercase text-slate-400 bg-slate-100/50 px-2 py-1">
                                          {group.campaignName}
                                        </SelectLabel>
                                        {group.templates.map(t => (
                                          <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                        ))}
                                      </SelectGroup>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>

                              {selectedTemplateId && (() => {
                                const tmpl = templates.find(t => t.id === selectedTemplateId);
                                const body = tmpl?.body || '';
                                const hasContactUpdateLink =
                                  body.includes('franchisee_contact_update_link') ||
                                  body.includes('Franchisee.ContactUpdateLink') ||
                                  body.includes('contact_update_url') ||
                                  body.includes('contact_update_link') ||
                                  body.includes('update_link');
                                if (targetAudience === 'franchisees') {
                                  if (hasContactUpdateLink) {
                                    return (
                                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-md text-[11px] flex items-start gap-2">
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                        <div>
                                          <strong>Franchisee Update Link Detected:</strong> When sent, each franchisee receives an individualized, encrypted 14-day token. Clicking the button opens their Contact &amp; 2FA Update Page.
                                        </div>
                                      </div>
                                    );
                                  } else {
                                    return (
                                      <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-md text-[11px] flex items-start gap-2">
                                        <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                        <div>
                                          <strong>Notice:</strong> This template does not currently contain the Franchisee Contact Update button (<code>{'{{franchisee_contact_update_link}}'}</code>).
                                        </div>
                                      </div>
                                    );
                                  }
                                }
                                return null;
                              })()}

                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-700">Subject Line</label>
                                <Input 
                                  placeholder="Email subject..."
                                  value={subjectLine}
                                  onChange={(e) => setSubjectLine(e.target.value)}
                                  className="bg-white h-9 text-xs"
                                />
                              </div>

                              {/* Email Attachments Section */}
                              <div className="space-y-2 pt-2 border-t border-slate-200/80">
                                <div className="flex items-center justify-between">
                                  <label className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                                    <Paperclip className="h-3.5 w-3.5 text-[#095c7b]" />
                                    <span>Campaign Attachments</span>
                                    {attachments.length > 0 && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#095c7b]/10 text-[#095c7b]">
                                        {attachments.length}
                                      </span>
                                    )}
                                  </label>
                                  <label className="text-[11px] font-semibold text-[#095c7b] hover:text-[#074b64] cursor-pointer flex items-center gap-1">
                                    {isUploadingAttachments ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Plus className="h-3.5 w-3.5" />
                                    )}
                                    <span>{isUploadingAttachments ? 'Uploading...' : 'Add Attachment(s)'}</span>
                                    <input
                                      type="file"
                                      multiple
                                      onChange={handleFileUpload}
                                      className="hidden"
                                      disabled={isUploadingAttachments}
                                    />
                                  </label>
                                </div>

                                {attachments.length > 0 ? (
                                  <div className="space-y-1.5 bg-white p-2.5 rounded-lg border border-slate-200">
                                    {attachments.map((file, idx) => (
                                      <div key={`${file.url}-${idx}`} className="flex items-center justify-between text-xs py-1 px-1.5 rounded hover:bg-slate-50 transition-colors">
                                        <div className="flex items-center gap-2 truncate max-w-[80%]">
                                          <Paperclip className="h-3 w-3 text-slate-400 shrink-0" />
                                          <span className="font-medium text-slate-700 truncate" title={file.name}>
                                            {file.name}
                                          </span>
                                          {file.size && (
                                            <span className="text-[10px] text-slate-400 shrink-0 font-normal">
                                              ({formatFileSize(file.size)})
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          <a
                                            href={file.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-slate-400 hover:text-[#095c7b] p-1 rounded"
                                            title="View / Download attachment"
                                          >
                                            <ExternalLink className="h-3.5 w-3.5" />
                                          </a>
                                          <button
                                            type="button"
                                            onClick={() => removeAttachment(idx)}
                                            className="text-slate-400 hover:text-red-500 p-1 rounded cursor-pointer"
                                            title="Remove attachment"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[10.5px] text-slate-400 italic">
                                    No attachments added. Click &ldquo;Add Attachment(s)&rdquo; to attach multiple brochures, flyers, or collateral.
                                  </p>
                                )}
                              </div>
                            </>
                          )}

                          {campaignType === 'sms' && (
                            <>
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-700 flex items-center justify-between">
                                  <span>SMS Template (Optional)</span>
                                  <span className="text-[10px] text-slate-500 font-normal">Auto-fills body copy</span>
                                </label>
                                <Select 
                                  value={selectedSmsTemplateId} 
                                  onValueChange={(val) => {
                                    setSelectedSmsTemplateId(val === 'custom' ? '' : val);
                                    const selectedTmpl = allSmsTemplates.find(t => t.id === val);
                                    if (selectedTmpl && selectedTmpl.body) {
                                      setSmsMessage(selectedTmpl.body);
                                    }
                                  }}
                                >
                                  <SelectTrigger className="bg-white h-9 text-xs">
                                    <SelectValue placeholder="Select SMS template (or custom)..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="custom">Custom Message (No Template)</SelectItem>
                                    {allSmsTemplates.map(t => (
                                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-slate-700">SMS Message Body</label>
                                <textarea 
                                  className="flex min-h-[120px] w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
                                  placeholder="Enter SMS copy here..."
                                  value={smsMessage}
                                  onChange={(e) => setSmsMessage(e.target.value)}
                                />
                              </div>
                            </>
                          )}

                          {campaignType === 'container' && (
                            <div className="bg-white p-3.5 rounded-lg border border-slate-200 text-xs text-slate-600 leading-relaxed">
                              This campaign is created purely as a container/library to group nurture journeys, email templates, and SMS templates. No live delivery will be dispatched.
                            </div>
                          )}
                        </div>

                        {campaignType !== 'container' && (
                          <div className="pt-3 border-t border-slate-200/80 mt-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openTestModalForCampaign(campaignType)}
                              className="text-xs gap-1.5 border-purple-200 bg-white text-purple-700 hover:bg-purple-50 w-full h-9 font-medium cursor-pointer"
                            >
                              <TestTube className="h-3.5 w-3.5" /> Send Quick Test {campaignType === 'email' ? 'Email' : 'SMS'}
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* Right Column: 2. Target Segmentation (7 cols) */}
                      {campaignType === 'container' ? (
                        <div className="lg:col-span-7 bg-slate-50/70 p-6 rounded-xl border border-slate-200/80 flex flex-col justify-center items-center text-center gap-3">
                          <div className="p-3 bg-blue-100 rounded-full text-blue-600">
                            <Folder className="h-6 w-6" />
                          </div>
                          <h4 className="font-semibold text-sm text-slate-800">Library / Container Mode</h4>
                          <p className="text-xs text-slate-500 max-w-[300px]">
                            This campaign acts as an asset container for library organization. Use Step 4 below to link nurture journeys and templates.
                          </p>
                        </div>
                      ) : (
                        <div className="lg:col-span-7 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 flex flex-col justify-between space-y-4">
                          <div className="space-y-3.5">
                            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                              <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                                <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-[#095c7b] text-white text-[11px] font-bold">2</span>
                                Target Segmentation
                              </h3>
                              {(filterCampaign !== 'all' || filterSalesRep !== 'all' || filterDialer !== 'all' || filterFranchisee !== 'all' || filterMarketingList !== 'all' || filterLeadStatus !== 'all' || filterSelectedFranchisees.length > 0 || filterFranchiseeState !== 'all' || filterExcludedFranchisees.length > 0 || filterExcludedCustomers.length > 0 || userSelectionMode !== 'all_staff' || filterSelectedUsers.length > 0 || filterExcludedUsers.length > 0) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFilterCampaign('all');
                                    setFilterSalesRep('all');
                                    setFilterDialer('all');
                                    setFilterFranchisee('all');
                                    setFilterMarketingList('all');
                                    setFilterLeadStatus(targetAudience === 'companies' ? 'Signed' : 'all');
                                    setFilterSelectedFranchisees([]);
                                    setFilterFranchiseeState('all');
                                    setFilterExcludedFranchisees([]);
                                    setFilterExcludedCustomers([]);
                                    setUserSelectionMode('all_staff');
                                    setFilterSelectedUsers([]);
                                    setFilterExcludedUsers([]);
                                  }}
                                  className="text-[11px] text-[#095c7b] hover:underline font-medium flex items-center gap-1 cursor-pointer"
                                >
                                  <X className="h-3 w-3" /> Reset Filters
                                </button>
                              )}
                            </div>

                            {/* Quick-Select Audience Pills */}
                            <div className="space-y-1.5">
                              <label className="text-[11px] font-semibold text-slate-700">Target Audience Pool</label>
                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                                {[
                                  { id: 'leads', label: 'Leads Only', sub: 'Prospects' },
                                  { id: 'companies', label: 'Signed Customers', sub: 'Companies' },
                                  { id: 'leads_and_companies', label: 'Leads & Customers', sub: 'Combined Pool' },
                                  { id: 'franchisees', label: 'Franchisees', sub: 'Network' },
                                  { id: 'users', label: 'Staff / Users', sub: 'Internal Team' },
                                ].map((aud) => {
                                  const active = targetAudience === aud.id;
                                  return (
                                    <button
                                      key={aud.id}
                                      type="button"
                                      onClick={() => {
                                        const nextVal = aud.id as 'leads' | 'companies' | 'leads_and_companies' | 'franchisees' | 'users';
                                        setTargetAudience(nextVal);
                                        if (nextVal === 'companies') {
                                          setFilterLeadStatus('Signed');
                                        } else if (targetAudience === 'companies' && filterLeadStatus === 'Signed') {
                                          setFilterLeadStatus('all');
                                        }
                                      }}
                                      className={`text-left px-2.5 py-2 rounded-lg border transition-all cursor-pointer ${
                                        active
                                          ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-sm'
                                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                      }`}
                                    >
                                      <span className="text-[11px] font-semibold block leading-tight">{aud.label}</span>
                                      <span className={`text-[10px] block mt-0.5 ${active ? 'text-sky-100' : 'text-slate-400'}`}>{aud.sub}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Filter Dropdowns Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              {targetAudience !== 'franchisees' && targetAudience !== 'users' && (
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-slate-700">Source Campaign</label>
                                  <Select value={filterCampaign} onValueChange={setFilterCampaign}>
                                    <SelectTrigger className="bg-white text-xs h-9">
                                      <SelectValue placeholder="All Campaigns" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="all">All Campaigns</SelectItem>
                                      {uniqueCampaigns.map(c => (
                                        <SelectItem key={c} value={c}>{c}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              )}

                              {targetAudience !== 'users' && (
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-slate-700">Assigned Sales Rep</label>
                                  <Select value={filterSalesRep} onValueChange={setFilterSalesRep}>
                                    <SelectTrigger className="bg-white text-xs h-9">
                                      <SelectValue placeholder="All Reps" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="all">All Sales Reps</SelectItem>
                                      {salesReps.map(r => (
                                        <SelectItem key={r.name} value={r.name}>{r.name}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              )}

                              {targetAudience !== 'franchisees' && targetAudience !== 'users' && (
                                <>
                                  <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Dialer Assigned</label>
                                    <Select value={filterDialer} onValueChange={setFilterDialer}>
                                      <SelectTrigger className="bg-white text-xs h-9">
                                        <SelectValue placeholder="All Dialers" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="all">All Dialers</SelectItem>
                                        {uniqueDialers.map(d => (
                                          <SelectItem key={d} value={d}>{d}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  {!isFranchisee && (
                                    <div className="space-y-1">
                                      <label className="text-[11px] font-semibold text-slate-700">Franchisee Territory</label>
                                      <SearchableSelect 
                                        value={filterFranchisee} 
                                        onValueChange={setFilterFranchisee}
                                        placeholder="All Franchisees"
                                        searchPlaceholder="Search franchisee..."
                                        sortAlphabetically={true}
                                        triggerClassName="bg-white text-xs h-9"
                                      >
                                        <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                                        {uniqueFranchisees.map(f => (
                                          <SearchableSelectItem key={f} value={f}>{f}</SearchableSelectItem>
                                        ))}
                                      </SearchableSelect>
                                    </div>
                                  )}

                                  <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Marketing List</label>
                                    <Select value={filterMarketingList} onValueChange={setFilterMarketingList}>
                                      <SelectTrigger className="bg-white text-xs h-9">
                                        <SelectValue placeholder="All Lists" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="all">All Marketing Lists</SelectItem>
                                        {uniqueMarketingLists.map(l => (
                                          <SelectItem key={l} value={l}>{l}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Lead / Customer Status</label>
                                    <Select value={filterLeadStatus} onValueChange={setFilterLeadStatus}>
                                      <SelectTrigger className="bg-white text-xs h-9">
                                        <SelectValue placeholder="All Statuses" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="all">All Statuses</SelectItem>
                                        {uniqueLeadStatuses.map(s => (
                                          <SelectItem key={s} value={s}>{s === 'Won' ? 'Signed' : s}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </>
                              )}

                              {targetAudience === 'franchisees' && (
                                <>
                                  <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-slate-700">State Filter</label>
                                    <Select value={filterFranchiseeState} onValueChange={setFilterFranchiseeState}>
                                      <SelectTrigger className="bg-white text-xs h-9">
                                        <SelectValue placeholder="All States" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="all">All States</SelectItem>
                                        <SelectItem value="NSW">NSW</SelectItem>
                                        <SelectItem value="VIC">VIC</SelectItem>
                                        <SelectItem value="QLD">QLD</SelectItem>
                                        <SelectItem value="WA">WA</SelectItem>
                                        <SelectItem value="SA">SA</SelectItem>
                                        <SelectItem value="TAS">TAS</SelectItem>
                                        <SelectItem value="ACT">ACT</SelectItem>
                                        <SelectItem value="NT">NT</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <FranchiseeBulkSelector
                                    directory={franchiseeDirectory}
                                    selectedFranchisees={filterSelectedFranchisees}
                                    excludedFranchisees={filterExcludedFranchisees}
                                    onSelectedChange={setFilterSelectedFranchisees}
                                    onExcludedChange={setFilterExcludedFranchisees}
                                    leaveCycleName={leaveCycleName}
                                    unactionedLeaveNames={unactionedLeaveNames}
                                    actionedLeaveNames={actionedLeaveNames}
                                    loadingLeaveCohort={loadingLeaveCohort}
                                    priorCampaigns={campaigns.filter((c): c is Campaign & { id: string } => Boolean(c.id))}
                                    onFetchCampaignCohort={fetchCampaignCohort}
                                    stateFilter={filterFranchiseeState}
                                    onStateFilterChange={setFilterFranchiseeState}
                                    salesRepFilter={filterSalesRep}
                                  />
                                </>
                              )}

                              {targetAudience === 'users' && (
                                <div className="sm:col-span-2 space-y-3">
                                  <div className="space-y-1.5">
                                    <label className="text-[11px] font-semibold text-slate-700">Staff Recipient Scope</label>
                                    <div className="grid grid-cols-2 gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setUserSelectionMode('all_staff')}
                                        className={`text-left px-3 py-2 rounded-lg border transition-all cursor-pointer ${
                                          userSelectionMode === 'all_staff'
                                            ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-sm'
                                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                        }`}
                                      >
                                        <span className="text-xs font-semibold block leading-tight">All Staff</span>
                                        <span className={`text-[10px] mt-0.5 flex items-center gap-1 ${userSelectionMode === 'all_staff' ? 'text-sky-100' : 'text-slate-400'}`}>
                                          {loadingStaffUsers && staffUsersDirectory.length === 0 ? (
                                            <>
                                              <Loader2 className="h-2.5 w-2.5 animate-spin inline" />
                                              Loading staff...
                                            </>
                                          ) : (
                                            `Every active internal user (${staffUsersDirectory.length})`
                                          )}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setUserSelectionMode('individual')}
                                        className={`text-left px-3 py-2 rounded-lg border transition-all cursor-pointer ${
                                          userSelectionMode === 'individual'
                                            ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-sm'
                                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                        }`}
                                      >
                                        <span className="text-xs font-semibold block leading-tight">Select Individual Users</span>
                                        <span className={`text-[10px] block mt-0.5 ${userSelectionMode === 'individual' ? 'text-sky-100' : 'text-slate-400'}`}>
                                          Pick specific team members
                                        </span>
                                      </button>
                                    </div>
                                  </div>

                                  {userSelectionMode === 'individual' ? (
                                    <div className="space-y-1">
                                      <label className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                                        <span>Select Staff Users ({filterSelectedUsers.length} selected)</span>
                                        {loadingStaffUsers && (
                                          <Loader2 className="h-3 w-3 animate-spin text-[#095c7b]" />
                                        )}
                                      </label>
                                      <MultiSelectCombobox
                                        options={staffUsersDirectory.map(u => ({
                                          value: u.uid,
                                          label: u.name,
                                          sublabel: u.email,
                                        }))}
                                        selected={filterSelectedUsers}
                                        onSelectedChange={setFilterSelectedUsers}
                                        placeholder={loadingStaffUsers && staffUsersDirectory.length === 0 ? 'Loading staff users...' : 'Select staff users...'}
                                        searchPlaceholder="Search by name or email..."
                                        emptyMessage="No active staff users found"
                                        loading={loadingStaffUsers}
                                        loadingMessage="Loading staff users..."
                                        sortAlphabetically={true}
                                        showBulkActions={true}
                                        className="bg-white text-xs min-h-9"
                                      />
                                    </div>
                                  ) : (
                                    <div className="space-y-1">
                                      <label className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                                        <span>Exclude Specific Staff (Optional)</span>
                                        {loadingStaffUsers && (
                                          <Loader2 className="h-3 w-3 animate-spin text-[#095c7b]" />
                                        )}
                                      </label>
                                      <MultiSelectCombobox
                                        options={staffUsersDirectory.map(u => ({
                                          value: u.uid,
                                          label: u.name,
                                          sublabel: u.email,
                                        }))}
                                        selected={filterExcludedUsers}
                                        onSelectedChange={setFilterExcludedUsers}
                                        placeholder={loadingStaffUsers && staffUsersDirectory.length === 0 ? 'Loading staff users...' : 'None excluded...'}
                                        searchPlaceholder="Search staff member to exclude..."
                                        emptyMessage="No active staff users found"
                                        loading={loadingStaffUsers}
                                        loadingMessage="Loading staff users..."
                                        sortAlphabetically={true}
                                        showBulkActions={true}
                                        className="bg-white text-xs min-h-9"
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Exclusions (Franchisees & Customers) for non-franchisee, non-user audiences */}
                            {targetAudience !== 'franchisees' && targetAudience !== 'users' && (
                              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-rose-700 flex items-center gap-1.5">
                                    <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                                    Exclusions (Optional)
                                  </span>
                                  {(filterExcludedFranchisees.length > 0 || filterExcludedCustomers.length > 0) && (
                                    <span className="text-[10px] font-medium text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                                      {filterExcludedFranchisees.length + filterExcludedCustomers.length} excluded
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  {!isFranchisee && (
                                    <div className="space-y-1">
                                      <label className="text-[11px] font-semibold text-slate-700">
                                        Exclude Franchisees
                                      </label>
                                      <MultiSelectCombobox
                                        options={uniqueFranchisees.map(f => ({ label: f, value: f }))}
                                        selected={filterExcludedFranchisees}
                                        onSelectedChange={setFilterExcludedFranchisees}
                                        placeholder="None excluded..."
                                        searchPlaceholder="Search franchisee to exclude..."
                                        emptyMessage="No franchisees found"
                                        sortAlphabetically={true}
                                        showBulkActions={true}
                                        className="bg-white text-xs min-h-9"
                                      />
                                    </div>
                                  )}

                                  <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-slate-700">
                                      Exclude Customers / Leads
                                    </label>
                                    <MultiSelectCombobox
                                      options={customerExclusionOptions}
                                      selected={filterExcludedCustomers}
                                      onSelectedChange={setFilterExcludedCustomers}
                                      placeholder="None excluded..."
                                      searchPlaceholder="Search customer or lead name..."
                                      emptyMessage="No matching customers found"
                                      sortAlphabetically={true}
                                      maxRenderedOptions={100}
                                      showBulkActions={true}
                                      className="bg-white text-xs min-h-9"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Reactive Audience Size Calculator & Inline Pool Preview */}
                          <div className="bg-white rounded-xl p-3.5 border border-slate-200/90 shadow-xs space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                <Users className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                Recipient Delivery Pool
                              </span>
                              {hasCalculated && recipientsList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowPoolPreview(prev => !prev)}
                                  className="text-[11px] font-semibold text-[#095c7b] hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="h-3 w-3" />
                                  {showPoolPreview ? 'Hide Recipients' : `Inspect Pool (${recipientsList.length})`}
                                </button>
                              )}
                            </div>

                            {!hasCalculated && !calculatingRecipients ? (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 border border-dashed border-slate-300 rounded-lg bg-slate-50/70 gap-3">
                                <div className="space-y-0.5">
                                  <span className="text-xs font-medium text-slate-700 block">Audience pool not calculated yet</span>
                                  <span className="text-[11px] text-slate-500 block">
                                    {targetAudience === 'users'
                                      ? 'Click calculate to verify matching staff users & active inboxes before dispatch.'
                                      : targetAudience === 'franchisees'
                                        ? 'Click calculate to verify matching franchisees & active inboxes before dispatch.'
                                        : 'Click calculate to verify matching leads & signed customers before dispatch.'}
                                  </span>
                                </div>
                                <Button 
                                  type="button" 
                                  size="sm" 
                                  onClick={calculateAudienceSize}
                                  className="text-xs h-8 bg-[#095c7b] hover:bg-[#074b64] text-white shrink-0 cursor-pointer"
                                >
                                  Calculate Delivery Pool
                                </Button>
                              </div>
                            ) : calculatingRecipients ? (
                              <div className="flex items-center justify-center gap-2 text-xs text-slate-600 py-5 border border-dashed rounded-lg bg-slate-50/50">
                                <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
                                <span className="font-medium">Scanning matching accounts &amp; contacts...</span>
                              </div>
                            ) : (
                              <div className="space-y-3">
                                <div className="grid grid-cols-3 gap-2.5 text-center animate-in fade-in duration-200">
                                  <div className="bg-sky-50/70 p-2.5 rounded-lg border border-sky-200/70">
                                    <span className="text-[10px] uppercase font-bold text-[#095c7b] block tracking-wider">Matched Pool</span>
                                    <span className="text-lg font-bold text-slate-900">{scannedRecipients + scannedSuppressed}</span>
                                  </div>
                                  <div className="bg-amber-50/70 p-2.5 rounded-lg border border-amber-200/70">
                                    <span className="text-[10px] uppercase font-bold text-amber-700 block tracking-wider">Suppressed</span>
                                    <span className="text-lg font-bold text-amber-800">{scannedSuppressed}</span>
                                  </div>
                                  <div className="bg-emerald-50/80 p-2.5 rounded-lg border border-emerald-200/80">
                                    <span className="text-[10px] uppercase font-bold text-emerald-700 block tracking-wider">Net Volume</span>
                                    <span className="text-lg font-bold text-emerald-800">{scannedRecipients}</span>
                                  </div>
                                </div>

                                {scannedRawRecords > (scannedRecipients + scannedSuppressed) && (
                                  <div className="text-[11px] text-slate-600 font-medium bg-slate-50/90 py-1.5 px-2.5 rounded-lg border border-slate-200/90 flex items-center justify-between gap-2">
                                    <span className="truncate">
                                      Deduplicated: <strong>{scannedRecipients + scannedSuppressed} unique {campaignType === 'sms' ? 'mobile recipients' : 'inboxes'}</strong> across <strong>{scannedRawRecords} {targetAudience === 'users' ? 'staff accounts' : targetAudience === 'franchisees' ? 'franchise territories' : 'matching records'}</strong>.
                                    </span>
                                    <span className="text-[10px] text-emerald-700 font-semibold shrink-0 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                      Multi-{targetAudience === 'franchisees' ? 'territory' : 'record'} deduped
                                    </span>
                                  </div>
                                )}

                                {showPoolPreview && recipientsList.length > 0 && (
                                  <div className="border border-slate-200 rounded-lg overflow-hidden bg-white max-h-44 overflow-y-auto">
                                    <table className="w-full text-left border-collapse text-[11px]">
                                      <thead className="bg-slate-100 border-b border-slate-200 sticky top-0">
                                        <tr className="text-[10px] font-bold uppercase text-slate-600">
                                          <th className="py-1.5 px-2.5">{targetAudience === 'users' ? 'Staff Member' : 'Company'}</th>
                                          <th className="py-1.5 px-2.5">Recipient {campaignType === 'sms' ? 'Phone' : 'Email'}</th>
                                          <th className="py-1.5 px-2.5">{targetAudience === 'users' ? 'Role' : 'Franchisee'}</th>
                                          <th className="py-1.5 px-2.5 text-right">Status</th>
                                          <th className="py-1.5 px-2 text-right">Exclude</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {recipientsList.slice(0, 100).map((r, idx) => (
                                          <tr key={`${r.email}-${r.phone || ''}-${idx}`} className="hover:bg-slate-50">
                                            <td className="py-1.5 px-2.5 font-medium text-slate-800 truncate max-w-[140px]" title={targetAudience === 'users' ? r.name : r.companyName}>
                                              {targetAudience === 'users' ? r.name : r.companyName}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-slate-600 truncate max-w-[160px]" title={r.email || r.phone}>
                                              {campaignType === 'sms' ? (r.phone || r.email) : r.email}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-slate-500 truncate max-w-[110px]">
                                              {r.franchisee}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right">
                                              <span className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                                r.isSuppressed ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                                              }`}>
                                                {r.isSuppressed ? 'Suppressed' : 'Active'}
                                              </span>
                                            </td>
                                            <td className="py-1.5 px-2 text-right">
                                              <button
                                                type="button"
                                                title={targetAudience === 'users' ? `Exclude ${r.name}` : targetAudience === 'franchisees' ? `Exclude ${r.franchisee}` : `Exclude ${r.companyName}`}
                                                onClick={() => {
                                                  if (targetAudience === 'users') {
                                                    if (r.docId && !filterExcludedUsers.includes(r.docId)) {
                                                      setFilterExcludedUsers(prev => [...prev, r.docId]);
                                                    }
                                                  } else if (targetAudience === 'franchisees') {
                                                    const franTarget = r.franchisee && r.franchisee !== 'N/A' ? r.franchisee : r.docId;
                                                    if (franTarget && !filterExcludedFranchisees.includes(franTarget)) {
                                                      setFilterExcludedFranchisees(prev => [...prev, franTarget]);
                                                    }
                                                  } else if (r.docId && !filterExcludedCustomers.includes(r.docId)) {
                                                    setFilterExcludedCustomers(prev => [...prev, r.docId]);
                                                  }
                                                }}
                                                className="inline-flex items-center justify-center h-5 w-5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                                              >
                                                <X className="h-3 w-3" />
                                              </button>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}

                                <div className="flex gap-2">
                                  <Button 
                                    type="button" 
                                    size="sm" 
                                    variant="outline" 
                                    onClick={calculateAudienceSize} 
                                    className="flex-1 text-xs h-8 gap-1.5 bg-white cursor-pointer"
                                  >
                                    <RefreshCw className="h-3 w-3" /> Recalculate
                                  </Button>
                                  <Button 
                                    type="button" 
                                    size="sm" 
                                    variant="secondary" 
                                    onClick={exportPoolToCSV} 
                                    className="flex-1 text-xs h-8 gap-1.5 cursor-pointer"
                                    disabled={recipientsList.length === 0}
                                  >
                                    <FileDown className="h-3.5 w-3.5" /> Export Pool (CSV)
                                  </Button>
                                </div>
                              </div>
                            )}
                            {hasCalculated && scannedSuppressed > 0 && (
                              <span className="text-[10px] text-amber-700 flex items-center gap-1 mt-1 font-medium">
                                <ShieldAlert className="h-3 w-3 shrink-0" /> Suppressed emails are automatically excluded from live dispatch.
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Step 3: Schedule Option */}
                    {campaignType !== 'container' && (
                      <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                          <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                            <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-[#095c7b] text-white text-[11px] font-bold">3</span>
                            Delivery &amp; Schedule Option
                          </h3>
                          <span className="text-[10px] font-medium text-slate-500">Save now or choose when to send</span>
                        </div>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <label className={`flex items-center gap-3 p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                            schedulingType === 'draft'
                              ? 'bg-white border-[#095c7b] ring-1 ring-[#095c7b]/20 shadow-xs'
                              : 'bg-white/70 border-slate-200 hover:border-slate-300'
                          }`}>
                            <input 
                              type="radio" 
                              name="sched" 
                              checked={schedulingType === 'draft'}
                              onChange={() => setSchedulingType('draft')}
                              className="accent-[#095c7b]"
                            />
                            <div>
                              <span className="font-semibold text-slate-900 block">Save for Later</span>
                              <span className="text-[11px] text-slate-500">Save campaign now and decide when to send or schedule later</span>
                            </div>
                          </label>

                          <label className={`flex items-center gap-3 p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                            schedulingType === 'instant'
                              ? 'bg-white border-[#095c7b] ring-1 ring-[#095c7b]/20 shadow-xs'
                              : 'bg-white/70 border-slate-200 hover:border-slate-300'
                          }`}>
                            <input 
                              type="radio" 
                              name="sched" 
                              checked={schedulingType === 'instant'}
                              onChange={() => setSchedulingType('instant')}
                              className="accent-[#095c7b]"
                            />
                            <div>
                              <span className="font-semibold text-slate-900 block">Instant Send</span>
                              <span className="text-[11px] text-slate-500">Compile and dispatch immediately upon confirmation</span>
                            </div>
                          </label>

                          <label className={`flex items-center gap-3 p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                            schedulingType === 'scheduled'
                              ? 'bg-white border-[#095c7b] ring-1 ring-[#095c7b]/20 shadow-xs'
                              : 'bg-white/70 border-slate-200 hover:border-slate-300'
                          }`}>
                            <input 
                              type="radio" 
                              name="sched" 
                              checked={schedulingType === 'scheduled'}
                              onChange={() => setSchedulingType('scheduled')}
                              className="accent-[#095c7b]"
                            />
                            <div>
                              <span className="font-semibold text-slate-900 block">Scheduled Send</span>
                              <span className="text-[11px] text-slate-500">Queue campaign for a future date and time trigger</span>
                            </div>
                          </label>
                        </div>

                        {schedulingType === 'scheduled' && (
                          <div className="flex flex-wrap gap-4 pt-2 animate-in slide-in-from-top-1 duration-200">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-600 uppercase">Send Date</label>
                              <Input 
                                type="date"
                                value={scheduledDate}
                                onChange={(e) => setScheduledDate(e.target.value)}
                                className="bg-white text-xs h-9 w-44"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-600 uppercase">Send Time</label>
                              <Input 
                                type="time"
                                value={scheduledTime}
                                onChange={(e) => setScheduledTime(e.target.value)}
                                className="bg-white text-xs h-9 w-36"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 4: Linked Library Elements */}
                    <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                        <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                          <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-slate-600 text-white text-[11px] font-bold">
                            {campaignType === 'container' ? '2' : '4'}
                          </span>
                          Linked Library Elements <span className="text-xs font-normal text-slate-500">(Optional)</span>
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Associate nurture journeys, email templates, or SMS templates with this campaign to organize your library assets.
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700">Linked Nurture Journeys</label>
                          <MultiSelectCombobox
                            options={allJourneys.map(j => ({ label: j.name, value: j.id }))}
                            selected={selectedJourneyIds}
                            onSelectedChange={setSelectedJourneyIds}
                            placeholder="Link Nurture Journeys..."
                            className="bg-white text-xs min-h-9"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700">Linked Email Templates</label>
                          <MultiSelectCombobox
                            options={templates.map(t => ({ label: t.name, value: t.id }))}
                            selected={selectedEmailTemplateIds}
                            onSelectedChange={setSelectedEmailTemplateIds}
                            placeholder="Link Email Templates..."
                            className="bg-white text-xs min-h-9"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700">Linked SMS Templates</label>
                          <MultiSelectCombobox
                            options={allSmsTemplates.map(s => ({ label: s.name, value: s.id }))}
                            selected={selectedSmsTemplateIds}
                            onSelectedChange={setSelectedSmsTemplateIds}
                            placeholder="Link SMS Templates..."
                            className="bg-white text-xs min-h-9"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <DialogFooter className="px-6 py-4 bg-slate-50 border-t border-slate-200 shrink-0 flex items-center justify-between gap-2">
                    <Button 
                      type="button" 
                      variant="outline" 
                      onClick={() => setIsOpen(false)}
                      className="bg-white cursor-pointer"
                    >
                      Cancel
                    </Button>
                    <div className="flex items-center gap-2">
                      {campaignType !== 'container' && schedulingType !== 'draft' && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={submitting || !campaignName.trim()}
                          onClick={() => saveCampaign('draft')}
                          className="bg-white border-slate-300 text-slate-700 hover:bg-slate-100 gap-2 cursor-pointer"
                        >
                          <Save className="h-4 w-4 text-[#095c7b]" />
                          Save for Later
                        </Button>
                      )}
                      <Button 
                        type="submit" 
                        disabled={
                          submitting ||
                          !campaignName.trim() ||
                          (campaignType !== 'container' && schedulingType !== 'draft' && (!hasCalculated || scannedRecipients === 0))
                        }
                        className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-2 cursor-pointer"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                          </>
                        ) : campaignType === 'container' ? (
                          <>
                            <Save className="h-4 w-4" /> {editingCampaign ? 'Update Container' : 'Save Container'}
                          </>
                        ) : schedulingType === 'draft' ? (
                          <>
                            <Save className="h-4 w-4" /> {editingCampaign ? 'Update Saved Campaign' : 'Save Campaign'}
                          </>
                        ) : schedulingType === 'instant' ? (
                          <>
                            <Send className="h-4 w-4" /> Dispatch Now {hasCalculated && scannedRecipients > 0 ? `(${scannedRecipients})` : ''}
                          </>
                        ) : (
                          <>
                            <CalendarIcon className="h-4 w-4" /> Lock In Schedule {hasCalculated && scannedRecipients > 0 ? `(${scannedRecipients})` : ''}
                          </>
                        )}
                      </Button>
                    </div>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Quick-Filter Category Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${campaignStats.total})` },
            { id: 'email', label: `Email (${campaignStats.emailCount})` },
            { id: 'sms', label: `SMS (${campaignStats.smsCount})` },
            { id: 'draft', label: `Saved (${campaignStats.draftCount})` },
            { id: 'queued', label: `Scheduled (${campaignStats.queuedCount})` },
            { id: 'sent', label: `Sent (${campaignStats.sentCount})` },
            { id: 'container', label: `Containers (${campaignStats.containerCount})` },
          ].map(tab => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search & Date Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/70">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 flex-1">
            <div className="flex-1 max-w-sm space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Campaign Name
              </label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  placeholder="Filter by campaign name or source..."
                  value={searchCampaignName}
                  onChange={(e) => setSearchCampaignName(e.target.value)}
                  className="pl-8 pr-8 h-9 text-xs bg-white"
                />
                {searchCampaignName && (
                  <button
                    type="button"
                    onClick={() => setSearchCampaignName('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title="Clear campaign name filter"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Date Sent
              </label>
              <Input
                type="date"
                value={filterDateSentFrom}
                onChange={(e) => setFilterDateSentFrom(e.target.value)}
                className="h-9 text-xs bg-white w-full sm:w-40"
                title="Filter by Date Sent (or start of date range)"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                To Date (Optional)
              </label>
              <Input
                type="date"
                value={filterDateSentTo}
                onChange={(e) => setFilterDateSentTo(e.target.value)}
                className="h-9 text-xs bg-white w-full sm:w-40"
                title="Optional end date for Date Sent range"
              />
            </div>

            {hasActiveTableFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchCampaignName('');
                  setFilterDateSentFrom('');
                  setFilterDateSentTo('');
                  setFilterTab('all');
                }}
                className="h-9 px-3 text-xs text-slate-600 hover:text-slate-900 gap-1.5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" /> Clear Filters
              </Button>
            )}
          </div>

          <div className="text-xs text-slate-500 font-medium shrink-0">
            Showing <span className="font-semibold text-slate-800">{filteredCampaigns.length}</span> of{' '}
            <span className="font-semibold text-slate-800">{campaigns.length}</span> campaign{campaigns.length === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Campaigns Queue Table */}
      <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : campaigns.length === 0 ? (
            <div className="flex flex-col h-40 items-center justify-center p-6 text-center text-muted-foreground gap-2">
              <MailOpen className="h-8 w-8 opacity-40" />
              <span className="text-sm">No campaigns configured yet. Click &apos;Create Campaign&apos; to start.</span>
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="flex flex-col h-40 items-center justify-center p-6 text-center text-muted-foreground gap-2">
              <Search className="h-7 w-7 opacity-40" />
              <span className="text-sm">No campaigns match the selected filters.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchCampaignName('');
                  setFilterDateSentFrom('');
                  setFilterDateSentTo('');
                  setFilterTab('all');
                }}
                className="text-xs h-8 mt-1 cursor-pointer"
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="p-4">Campaign Name</th>
                    <th className="p-4">Type / Content</th>
                    <th className="p-4">Audience Criteria</th>
                    <th className="p-4">Send Queue</th>
                    <th className="p-4">Date Sent</th>
                    <th className="p-4">Deliveries</th>
                    <th className="p-4 text-center">Status</th>
                    <th className="p-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs bg-white">
                  {filteredCampaigns.map(c => {
                    const filters = c.audienceFilters || {};
                    const filterChips = [];
                    if (c.targetAudience === 'users') {
                      filterChips.push('Audience: Staff / Users');
                      if (filters.userSelectionMode === 'individual') {
                        filterChips.push(`Selected Staff: ${filters.selectedUserIds?.length || 0}`);
                      } else {
                        filterChips.push('Scope: All Staff');
                      }
                      if (filters.excludedUserIds && filters.excludedUserIds.length > 0) {
                        filterChips.push(`Excl. Staff: ${filters.excludedUserIds.length}`);
                      }
                    } else if (c.targetAudience === 'franchisees') filterChips.push('Audience: Franchisees');
                    else if (c.targetAudience === 'companies') filterChips.push('Audience: Signed Customers');
                    else if (c.targetAudience === 'leads_and_companies') filterChips.push('Audience: Leads & Customers');
                    if (filters.customerCampaign) filterChips.push(`Campaign: ${filters.customerCampaign}`);
                    if (filters.salesRepAssigned) filterChips.push(`Rep: ${filters.salesRepAssigned}`);
                    if (filters.dialerAssigned) filterChips.push(`Dialer: ${filters.dialerAssigned}`);
                    if (filters.franchisee) filterChips.push(`Franchisee: ${filters.franchisee}`);
                    if (filters.marketingList) filterChips.push(`List: ${filters.marketingList}`);
                    if (filters.leadStatus) filterChips.push(`Status: ${filters.leadStatus === 'Won' ? 'Signed' : filters.leadStatus}`);
                    if (filters.excludedFranchisees && filters.excludedFranchisees.length > 0) {
                      filterChips.push(`Excl. Franchisees: ${filters.excludedFranchisees.length}`);
                    }
                    if (filters.excludedCustomers && filters.excludedCustomers.length > 0) {
                      filterChips.push(`Excl. Customers: ${filters.excludedCustomers.length}`);
                    }

                    const sentDateStr = getCampaignSentDateStr(c);
                    const parsedSentDate = sentDateStr ? new Date(sentDateStr) : null;
                    const validSentDate = parsedSentDate && !isNaN(parsedSentDate.getTime()) ? parsedSentDate : null;

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-4 font-semibold text-xs text-slate-800">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span>{c.name}</span>
                            {(c.campaignType || 'email') === 'email' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-sky-50 text-[#095c7b] border border-sky-200/60">
                                Email
                              </span>
                            )}
                            {c.attachments && c.attachments.length > 0 && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                                title={`${c.attachments.length} attachment(s): ${c.attachments.map(a => a.name).join(', ')}`}
                              >
                                <Paperclip className="h-3 w-3 text-emerald-600" />
                                {c.attachments.length}
                              </span>
                            )}
                            {c.campaignType === 'sms' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-purple-100 text-purple-800">
                                SMS
                              </span>
                            )}
                            {c.campaignType === 'container' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                                Container
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 text-xs text-slate-600 font-medium">
                          {c.campaignType === 'sms' ? (
                            <div className="max-w-[180px] truncate" title={c.smsMessage}>
                              {c.smsMessage || 'SMS Content'}
                            </div>
                          ) : c.campaignType === 'container' ? (
                            <div className="flex flex-col gap-0.5">
                              {c.nurtureJourneyIds && c.nurtureJourneyIds.length > 0 && (
                                <span className="text-[10px] text-slate-500 font-medium">{c.nurtureJourneyIds.length} Nurture Journeys</span>
                              )}
                              {c.emailTemplateIds && c.emailTemplateIds.length > 0 && (
                                <span className="text-[10px] text-slate-500 font-medium">{c.emailTemplateIds.length} Email Templates</span>
                              )}
                              {c.smsTemplateIds && c.smsTemplateIds.length > 0 && (
                                <span className="text-[10px] text-slate-500 font-medium">{c.smsTemplateIds.length} SMS Templates</span>
                              )}
                              {!c.nurtureJourneyIds?.length && !c.emailTemplateIds?.length && !c.smsTemplateIds?.length && (
                                <span className="text-slate-400 italic">Empty Container</span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <span>{c.templateName || 'Unknown Template'}</span>
                              {c.attachments && c.attachments.length > 0 && (
                                <span className="text-[10px] text-slate-500 flex items-center gap-1 font-normal">
                                  <Paperclip className="h-3 w-3 text-slate-400" />
                                  {c.attachments.length} attachment{c.attachments.length > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-4 max-w-[240px]">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">N/A (Container Mode)</span>
                          ) : filterChips.length === 0 ? (
                            <span className="text-slate-400 italic">Broad blast (All Leads)</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {filterChips.map(chip => (
                                <span key={chip} className="bg-slate-100 border border-slate-200/80 text-[10px] px-2 py-0.5 rounded-md font-medium text-slate-700">
                                  {chip}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="p-4 text-muted-foreground">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">No dispatch</span>
                          ) : c.status === 'draft' || (c.schedulingType === 'draft' && c.status !== 'sent' && c.status !== 'sending') ? (
                            <span className="text-slate-500 italic">Saved for later (Not scheduled)</span>
                          ) : c.schedulingType === 'scheduled' && c.scheduledAt ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-slate-700">Scheduled Trigger</span>
                              <span className="text-[10px] text-muted-foreground">
                                {new Date(c.scheduledAt).toLocaleString()}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-700 font-medium">Instant Delivery</span>
                          )}
                        </td>
                        <td className="p-4 text-xs text-slate-600 whitespace-nowrap">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">N/A</span>
                          ) : validSentDate ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-slate-800">
                                {validSentDate.toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {validSentDate.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic">Not sent</span>
                          )}
                        </td>
                        <td className="p-4 font-bold text-slate-700">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic font-normal">N/A</span>
                          ) : c.status === 'sent' ? (
                            <div className="flex items-center gap-1.5">
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                              <span>{c.metrics?.sent ?? 0} Recipient(s)</span>
                            </div>
                          ) : c.status === 'sending' ? (
                            <span className="text-blue-600 animate-pulse">Dispatching...</span>
                          ) : c.status === 'draft' ? (
                            <span className="text-slate-400 italic font-normal">Saved (Decide later)</span>
                          ) : (
                            <span className="text-slate-400 italic font-normal">Pending dispatch</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                            c.status === 'sent' || c.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                            c.status === 'sending' ? 'bg-blue-100 text-blue-800' :
                            c.status === 'queued' ? 'bg-amber-100 text-amber-800' :
                            c.status === 'draft' ? 'bg-slate-100 text-slate-700 border border-slate-300' :
                            c.status === 'failed' ? 'bg-destructive/10 text-destructive' :
                            'bg-slate-100 text-slate-800'
                          }`}>
                            {c.status === 'draft' ? 'saved' : c.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          {canManageCampaign(c) ? (
                            <div className="flex items-center justify-end gap-1">
                              {c.campaignType !== 'container' && c.campaignType !== 'sms' && (c.status === 'sent' || c.status === 'active') && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-[#095c7b] hover:text-[#074b64] hover:bg-sky-50 cursor-pointer"
                                  onClick={(e) => { e.stopPropagation(); setResendCampaignId(c.id!); }}
                                  title="Resend to Unopened Recipients"
                                >
                                  <RefreshCw className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-slate-500 hover:text-primary hover:bg-slate-100 cursor-pointer"
                                onClick={(e) => { e.stopPropagation(); handleEditCampaign(c); }}
                                title="Edit Campaign"
                              >
                                <Edit3 className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                                onClick={(e) => handleDelete(c.id!, e)}
                                title="Delete Campaign"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400 italic pr-2">Read-only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Send Test Email or SMS Dialog */}
      <Dialog open={isTestDialogOpen} onOpenChange={setIsTestDialogOpen}>
        <DialogContent className="max-w-xl bg-white border border-slate-200 shadow-xl sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <TestTube className="h-5 w-5 text-purple-600" />
              Send Test Email or SMS
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Manually enter recipient details to send an instant test message to your inbox or phone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Toggle Test Type */}
            <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setTestType('email')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  testType === 'email' ? 'bg-white text-[#095c7b] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="h-3.5 w-3.5" /> Email Test
              </button>
              <button
                type="button"
                onClick={() => setTestType('sms')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  testType === 'sms' ? 'bg-white text-purple-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> SMS Test
              </button>
            </div>

            {testType === 'email' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Sender Display Name</label>
                    <Input
                      type="text"
                      placeholder="e.g. MailPlus Customer Service"
                      value={testSenderName}
                      onChange={(e) => setTestSenderName(e.target.value)}
                      className="bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Sender Email Address (From)</label>
                    <Input
                      type="email"
                      placeholder="e.g. customerservice@mailplus.com.au"
                      value={testSenderEmail}
                      onChange={(e) => setTestSenderEmail(e.target.value)}
                      className="bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Recipient Email Address</label>
                  <Input
                    type="email"
                    placeholder="e.g. yourname@mailplus.com.au"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Select Email Template</label>
                  <Select
                    value={testSelectedEmailTemplateId}
                    onValueChange={(val) => {
                      setTestSelectedEmailTemplateId(val);
                      const t = templates.find(temp => temp.id === val);
                      if (t) {
                        setTestEmailSubject(t.subject);
                        setTestEmailBody(t.body);
                      }
                      if (!isOpen) {
                        const linkedCamp = campaigns.find(
                          c => c.templateId === val || c.emailTemplateIds?.includes(val)
                        );
                        if (linkedCamp) {
                          if (linkedCamp.senderName) setTestSenderName(linkedCamp.senderName);
                          if (linkedCamp.senderEmail || linkedCamp.replyToEmail) {
                            setTestSenderEmail((linkedCamp.senderEmail || linkedCamp.replyToEmail)!);
                          }
                          if (linkedCamp.attachments && linkedCamp.attachments.length > 0) {
                            setTestAttachments([...linkedCamp.attachments]);
                          }
                        }
                      }
                    }}
                  >
                    <SelectTrigger className="bg-white text-xs">
                      <SelectValue placeholder="Choose an email template..." />
                    </SelectTrigger>
                    <SelectContent>
                      {templates.map(t => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Subject Line</label>
                  <Input
                    placeholder="Test subject..."
                    value={testEmailSubject}
                    onChange={(e) => setTestEmailSubject(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Email HTML Content</label>
                  <textarea
                    className="w-full min-h-[100px] p-2 text-xs font-mono border rounded-md bg-slate-50 resize-y"
                    value={testEmailBody}
                    onChange={(e) => setTestEmailBody(e.target.value)}
                    placeholder="HTML Body..."
                  />
                </div>

                {/* Test Attachments Section */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 text-[#095c7b]" />
                      <span>Test Attachments</span>
                      {testAttachments.length > 0 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#095c7b]/10 text-[#095c7b]">
                          {testAttachments.length}
                        </span>
                      )}
                    </label>
                    <label className="text-xs font-semibold text-[#095c7b] hover:text-[#074b64] cursor-pointer flex items-center gap-1">
                      {isUploadingTestAttachments ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>{isUploadingTestAttachments ? 'Uploading...' : 'Add Attachment'}</span>
                      <input
                        type="file"
                        multiple
                        onChange={handleTestFileUpload}
                        className="hidden"
                        disabled={isUploadingTestAttachments}
                      />
                    </label>
                  </div>
                  {testAttachments.length > 0 ? (
                    <div className="space-y-1 bg-slate-50 p-2 rounded-lg border border-slate-200">
                      {testAttachments.map((file, idx) => (
                        <div key={`${file.url}-${idx}`} className="flex items-center justify-between text-xs py-0.5 px-1">
                          <span className="truncate max-w-[80%] text-slate-700 font-medium">
                            {file.name} {file.size ? `(${formatFileSize(file.size)})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeTestAttachment(idx)}
                            className="text-slate-400 hover:text-red-500 p-0.5 cursor-pointer"
                            title="Remove attachment"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic">No attachments attached to test email.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Recipient Mobile Number</label>
                  <Input
                    type="tel"
                    placeholder="e.g. 0412 345 678 or +61412345678"
                    value={testSmsMobile}
                    onChange={(e) => setTestSmsMobile(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Select SMS Template</label>
                  <Select
                    value={testSelectedSmsTemplateId}
                    onValueChange={(val) => {
                      setTestSelectedSmsTemplateId(val);
                      const t = allSmsTemplates.find(temp => temp.id === val);
                      if (t && t.body) {
                        setTestSmsBody(t.body);
                      }
                    }}
                  >
                    <SelectTrigger className="bg-white text-xs">
                      <SelectValue placeholder="Choose an SMS template..." />
                    </SelectTrigger>
                    <SelectContent>
                      {allSmsTemplates.map(t => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">SMS Message Body</label>
                  <textarea
                    className="w-full min-h-[100px] p-2 text-xs border rounded-md bg-white resize-y"
                    value={testSmsBody}
                    onChange={(e) => setTestSmsBody(e.target.value)}
                    placeholder="Type SMS message..."
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsTestDialogOpen(false)} size="sm" className="cursor-pointer">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={sendingTest}
              onClick={testType === 'email' ? handleSendTestEmail : handleSendTestSms}
              className="bg-purple-600 hover:bg-purple-700 text-white gap-2 cursor-pointer"
            >
              {sendingTest ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Dispatching...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" /> Send Test {testType === 'email' ? 'Email' : 'SMS'}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resend to Unopened Dialog */}
      {resendCampaignId && (
        <ResendUnopenedDialog
          isOpen={!!resendCampaignId}
          onClose={() => setResendCampaignId(null)}
          campaignId={resendCampaignId}
          onResendSuccess={() => {
            fetchCampaignsAndTemplates();
          }}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
