'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectGroup, SelectLabel } from '@/components/ui/select';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { CalendarIcon, Plus, Users, Send, Clock, Trash2, Edit3, X, Eye, FileText, CheckCircle2, ChevronRight, ListFilter, Play, FileDown, Search, Loader2, ShieldAlert, MailOpen, CheckCircle, Folder, Save, Smartphone, Mail, TestTube, RefreshCw } from 'lucide-react';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { salesReps } from '@/lib/constants';
import { ResendUnopenedDialog } from '@/components/marketing/resend-unopened-dialog';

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
  targetAudience?: 'leads' | 'franchisees';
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
  };
  senderType?: 'default' | 'sales_rep';
  senderName?: string;
  replyToEmail?: string;
  senderEmail?: string;
  subjectLine?: string;
  schedulingType?: 'instant' | 'scheduled';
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
}

import { useAuth } from '@/hooks/use-auth';

export function CampaignScheduler({ onCampaignCreated }: { onCampaignCreated?: () => void }) {
  const { userProfile, user } = useAuth();
  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';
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

  const filteredCampaigns = useMemo(() => {
    const query = searchCampaignName.trim().toLowerCase();
    return campaigns.filter(c => {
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
  }, [campaigns, searchCampaignName, filterDateSentFrom, filterDateSentTo]);

  const hasActiveTableFilters = Boolean(searchCampaignName.trim() || filterDateSentFrom || filterDateSentTo);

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
  const [testSelectedEmailTemplateId, setTestSelectedEmailTemplateId] = useState('');
  const [testSelectedSmsTemplateId, setTestSelectedSmsTemplateId] = useState('');
  const [testEmailSubject, setTestEmailSubject] = useState('');
  const [testEmailBody, setTestEmailBody] = useState('');
  const [testSmsBody, setTestSmsBody] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  // Form states
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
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
  const [targetAudience, setTargetAudience] = useState<'leads' | 'franchisees'>('leads');
  const [smsMessage, setSmsMessage] = useState('');
  const [senderType, setSenderType] = useState<'default' | 'sales_rep'>('default');
  const [senderName, setSenderName] = useState('MailPlus Outbound Marketing');
  const [replyToEmail, setReplyToEmail] = useState('marketing@mailplus.com.au');
  const [subjectLine, setSubjectLine] = useState('');
  const [schedulingType, setSchedulingType] = useState<'instant' | 'scheduled'>('instant');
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

  // Query options scanned from leads
  const [uniqueCampaigns, setUniqueCampaigns] = useState<string[]>([]);
  const [uniqueDialers, setUniqueDialers] = useState<string[]>([]);
  const [uniqueFranchisees, setUniqueFranchisees] = useState<string[]>([]);
  const [uniqueMarketingLists, setUniqueMarketingLists] = useState<string[]>([]);
  const [uniqueLeadStatuses, setUniqueLeadStatuses] = useState<string[]>([]);
  const [franchiseeIdToName, setFranchiseeIdToName] = useState<Record<string, string>>({});
  const [franchiseeNameToIds, setFranchiseeNameToIds] = useState<Record<string, string[]>>({});

  // Calculation metrics
  const [scannedRecipients, setScannedRecipients] = useState(0);
  const [scannedSuppressed, setScannedSuppressed] = useState(0);
  const [calculatingRecipients, setCalculatingRecipients] = useState(false);
  const [hasCalculated, setHasCalculated] = useState(false);
  const [recipientsList, setRecipientsList] = useState<any[]>([]);

  const { toast } = useToast();

  useEffect(() => {
    fetchCampaignsAndTemplates();
    scanUniqueLeadFields();
  }, []);

  // Reset the calculation state whenever filters change, forcing manual recalculation
  useEffect(() => {
    setHasCalculated(false);
    setRecipientsList([]);
    setScannedRecipients(0);
    setScannedSuppressed(0);
  }, [filterCampaign, filterSalesRep, filterDialer, filterFranchisee, filterSelectedFranchisees, filterFranchiseeState, filterMarketingList, targetAudience, filterLeadStatus]);

  const fetchCampaignsAndTemplates = async () => {
    setLoading(true);
    try {
      const [campaignsSnap, templatesSnap, smsTemplatesSnap, journeysSnap] = await Promise.all([
        getDocs(collection(firestore, 'marketing_campaigns')),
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

  const openTestModalForCampaign = (type: 'email' | 'sms') => {
    setTestType(type);
    if (type === 'email') {
      setTestSelectedEmailTemplateId(selectedTemplateId || '');
      setTestEmailSubject(subjectLine || '');
      const tmpl = templates.find(t => t.id === selectedTemplateId);
      setTestEmailBody(tmpl?.body || '');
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

    setSendingTest(true);
    try {
      let htmlToSend = testEmailBody;
      const previewLink = `${typeof window !== 'undefined' ? window.location.origin : 'https://prospectplus.com.au'}/franchisee/update-details`;
      htmlToSend = htmlToSend
        .replace(/\{\{\s*(?:franchisee_contact_update_link|Franchisee\.ContactUpdateLink|contact_update_link|contact_update_url|update_link)\s*\}\}/gi, previewLink);

      const res = await fetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: testEmailTo,
          subject: testEmailSubject,
          html: htmlToSend,
          isTemplate: true
        })
      });
      const result = await res.json();
      if (result.success) {
        toast({
          title: 'Test Email Dispatched',
          description: `Sent test email to ${testEmailTo}`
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

  const scanUniqueLeadFields = async () => {
    try {
      // 1. First scan franchisees collection to build ID <-> Name lookup maps
      const idToNameMap: Record<string, string> = {};
      const nameToIdsMap: Record<string, string[]> = {};
      const franNames = new Set<string>();

      try {
        const franSnap = await getDocs(collection(firestore, 'franchisees'));
        franSnap.docs.forEach(fDoc => {
          const fData = fDoc.data();
          const name = (fData?.name || '').trim();
          if (name && !/^\d+$/.test(name)) {
            franNames.add(name);
            const docId = fDoc.id;
            const internalId = fData?.internalId ? String(fData.internalId).trim() : '';
            const franchiseeId = fData?.franchiseeId ? String(fData.franchiseeId).trim() : '';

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
      } catch (fErr) {
        console.warn('Franchisee list scan warning:', fErr);
      }

      setFranchiseeIdToName(idToNameMap);
      setFranchiseeNameToIds(nameToIdsMap);

      // 2. Scan leads collection
      const snap = await getDocs(collection(firestore, 'leads'));
      const camps = new Set<string>();
      const dialers = new Set<string>();
      const mLists = new Set<string>();
      const statuses = new Set<string>();

      snap.docs.forEach(doc => {
        const d = doc.data();
        if (d.campaign || d.customerCampaign) camps.add(d.campaign || d.customerCampaign);
        if (d.dialerAssigned) dialers.add(d.dialerAssigned);
        if (d.franchisee) {
          const rawFran = String(d.franchisee).trim();
          if (idToNameMap[rawFran]) {
            franNames.add(idToNameMap[rawFran]);
          } else if (!/^\d+$/.test(rawFran)) {
            franNames.add(rawFran);
          }
        }
        if (d.status) statuses.add(d.status);
        if (d.customerStatus) statuses.add(d.customerStatus);
        if (d.marketingLists && Array.isArray(d.marketingLists)) {
          d.marketingLists.forEach((l: string) => mLists.add(l));
        }
      });

      // Filter out any pure numeric strings and empty strings, sort alphabetically
      const cleanFranchisees = Array.from(franNames)
        .filter(name => Boolean(name && !/^\d+$/.test(name.trim())))
        .sort((a, b) => a.localeCompare(b));

      setUniqueCampaigns(Array.from(camps).sort());
      setUniqueDialers(Array.from(dialers).sort());
      setUniqueFranchisees(cleanFranchisees);
      setUniqueMarketingLists(Array.from(mLists).sort());
      setUniqueLeadStatuses(Array.from(statuses).sort());
    } catch (error) {
      console.error('Lead scanning failed:', error);
    }
  };

  const calculateAudienceSize = async () => {
    setCalculatingRecipients(true);
    try {
      const leadsSnap = await getDocs(collection(firestore, 'leads'));
      const suppressionSnap = await getDocs(collection(firestore, 'marketing_suppression_list'));
      const suppressed = new Set(suppressionSnap.docs.map(doc => doc.id.toLowerCase().trim()));

      const tempRecipients: any[] = [];
      let matchedCount = 0;
      let suppressedCount = 0;

      if (targetAudience === 'franchisees') {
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
          return true;
        });

        matchedFranchisees.forEach(doc => {
          const f = doc.data();
          const email = f.email?.toLowerCase().trim();
          if (email) {
            const isSuppressed = suppressed.has(email);
            if (isSuppressed) {
              suppressedCount++;
            } else {
              matchedCount++;
            }
            tempRecipients.push({
              email,
              name: f.mainContact || f.name || 'Franchisee',
              companyName: f.name || 'Unknown Company',
              salesRep: f.salesRepAssigned || 'Unassigned',
              dialer: 'N/A',
              franchisee: f.name || 'N/A',
              isSuppressed
            });
          }
        });
      } else {
        // 1. Pre-filter leads to avoid querying contacts for skipped ones
        const matchedLeads = leadsSnap.docs.filter(doc => {
          const lead = doc.data();
          if (filterCampaign !== 'all' && (lead.campaign || lead.customerCampaign) !== filterCampaign) return false;
          if (filterSalesRep !== 'all' && lead.salesRepAssigned !== filterSalesRep) return false;
          if (filterDialer !== 'all' && lead.dialerAssigned !== filterDialer) return false;
          if (filterFranchisee !== 'all') {
            const leadFran = String(lead.franchisee || '').trim();
            const leadFranName = franchiseeIdToName[leadFran] || leadFran;
            const filterFranIds = franchiseeNameToIds[filterFranchisee] || [];
            const matches = 
              leadFran.toLowerCase() === filterFranchisee.toLowerCase() || 
              leadFranName.toLowerCase() === filterFranchisee.toLowerCase() ||
              filterFranIds.includes(leadFran);
            if (!matches) return false;
          }
          if (filterMarketingList !== 'all' && (!lead.marketingLists || !lead.marketingLists.includes(filterMarketingList))) return false;
          if (filterLeadStatus !== 'all') {
            const currentStatus = lead.status || lead.customerStatus;
            if (currentStatus !== filterLeadStatus) return false;
          }
          return true;
        });

        // 2. Fetch all contacts in parallel
        const contactsResults = await Promise.all(
          matchedLeads.map(async (doc) => {
            const lead = doc.data();
            const leadId = doc.id;
            try {
              const contactsSnap = await getDocs(collection(firestore, 'leads', leadId, 'contacts'));
              return { leadId, lead, contactsSnap };
            } catch (e) {
              console.error('Error fetching contacts for lead:', leadId, e);
              return { leadId, lead, contactsSnap: { empty: true, docs: [] } as any };
            }
          })
        );

        // 3. Aggregate results
        for (const { lead, contactsSnap } of contactsResults) {
          const contacts: { email: string; name: string }[] = [];

          if (contactsSnap && !contactsSnap.empty) {
            contactsSnap.docs.forEach((cDoc: any) => {
              const c = cDoc.data();
              if (c.email && c.sendEmail !== 'no' && !c.optedOut) {
                contacts.push({
                  email: c.email.toLowerCase().trim(),
                  name: c.name || lead.companyName || 'Customer'
                });
              }
            });
          } else {
            const email = lead.customerServiceEmail;
            if (email) {
              contacts.push({
                email: email.toLowerCase().trim(),
                name: lead.companyName || 'Customer'
              });
            }
          }

          contacts.forEach(({ email, name }) => {
            const isSuppressed = suppressed.has(email);
            if (isSuppressed) {
              suppressedCount++;
            } else {
              matchedCount++;
            }
            tempRecipients.push({
              email,
              name,
              companyName: lead.companyName || 'Unknown Company',
              prospectPlusId: lead.prospectPlusId || lead.id || '',
              salesRep: lead.salesRepAssigned || 'Unassigned',
              dialer: lead.dialerAssigned || 'Unassigned',
              franchisee: lead.franchisee || 'Unassigned',
              isSuppressed
            });
          });
        }
      }

      setScannedRecipients(matchedCount);
      setScannedSuppressed(suppressedCount);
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

  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  const handleDispatchCampaign = async (c: Campaign, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!c.id) return;
    const confirmMsg = c.status === 'sent'
      ? `This campaign was already sent previously. Do you want to re-dispatch "${c.name}" now?`
      : c.status === 'sending'
        ? `"${c.name}" is currently marked as sending. Do you want to force re-dispatch now?`
        : `Are you sure you want to dispatch "${c.name}" now?`;
    if (!confirm(confirmMsg)) return;

    setDispatchingId(c.id);
    toast({
      title: 'Dispatch Initiated',
      description: `Sending "${c.name}"...`
    });

    try {
      const endpoint = c.campaignType === 'sms' ? '/api/campaigns/send-sms' : '/api/campaigns/send';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ campaignId: c.id })
      });
      const result = await res.json();

      if (result.success) {
        toast({
          title: 'Dispatched Successfully',
          description: `Dispatched to ${result.metrics?.sent ?? 0} recipient(s).`
        });
      } else {
        // Revert stuck sending status in Firestore
        await updateDoc(doc(firestore, 'marketing_campaigns', c.id), {
          status: 'failed',
          lastError: result.message || 'Dispatch failed'
        }).catch(() => {});

        toast({
          variant: 'destructive',
          title: 'Dispatch Failed',
          description: result.message || 'System was unable to complete dispatch.'
        });
      }
    } catch (err: any) {
      if (c.id) {
        await updateDoc(doc(firestore, 'marketing_campaigns', c.id), {
          status: 'failed',
          lastError: err.message || 'Dispatch network error'
        }).catch(() => {});
      }
      toast({
        variant: 'destructive',
        title: 'Dispatch Error',
        description: err.message || 'Unexpected error dispatching campaign.'
      });
    } finally {
      setDispatchingId(null);
      fetchCampaignsAndTemplates();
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
    setSchedulingType(c.schedulingType || 'instant');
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
    setSelectedJourneyIds(c.nurtureJourneyIds || []);
    setSelectedEmailTemplateIds(c.emailTemplateIds || []);
    setSelectedSmsTemplateIds(c.smsTemplateIds || []);
    setSelectedSmsTemplateId(c.smsTemplateIds?.[0] || '');
    setIsOpen(true);
  };
 
  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
 
    // 1. Mandatory Validations
    if (campaignType === 'email') {
      if (!campaignName || !selectedTemplateId || !senderName || !replyToEmail || !subjectLine) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'All basic setup fields are required for Email campaigns.'
        });
        return;
      }
 
      // 2. Outbound @mailplus.com.au check
      if (!replyToEmail.endsWith('@mailplus.com.au')) {
        toast({
          variant: 'destructive',
          title: 'Domain Security Block',
          description: 'Sender Reply-To Email must route natively through an authorized @mailplus.com.au account to protect domain reputation and deliverability.'
        });
        return;
      }
    } else if (campaignType === 'sms') {
      if (!campaignName || !smsMessage.trim()) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'Campaign Name and SMS Message are required for SMS campaigns.'
        });
        return;
      }
    } else {
      // Container campaign type
      if (!campaignName) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'Campaign Name is required.'
        });
        return;
      }
    }
 
    if (campaignType !== 'container' && schedulingType === 'scheduled' && (!scheduledDate || !scheduledTime)) {
      toast({
        variant: 'destructive',
        title: 'Scheduling Error',
        description: 'Please specify the future send date and time.'
      });
      return;
    }
 
    setSubmitting(true);
    const now = new Date().toISOString();
    const scheduledAt = (campaignType !== 'container' && schedulingType === 'scheduled') ? new Date(`${scheduledDate}T${scheduledTime}`).toISOString() : null;
 
    try {
      const campaignData: any = {
        name: campaignName,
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
        campaignData.schedulingType = schedulingType;
        campaignData.audienceFilters = {
          customerCampaign: filterCampaign === 'all' ? undefined : filterCampaign,
          salesRepAssigned: filterSalesRep === 'all' ? undefined : filterSalesRep,
          dialerAssigned: filterDialer === 'all' ? undefined : filterDialer,
          franchisee: filterFranchisee === 'all' ? undefined : filterFranchisee,
          marketingList: filterMarketingList === 'all' ? undefined : filterMarketingList,
          leadStatus: filterLeadStatus === 'all' ? undefined : filterLeadStatus,
          selectedFranchisees: filterSelectedFranchisees.length > 0 ? filterSelectedFranchisees : undefined,
          state: filterFranchiseeState === 'all' ? undefined : filterFranchiseeState
        };

        // If editing an existing campaign:
        if (editingCampaign?.id) {
          if (editingCampaign.status === 'sent') {
            campaignData.status = 'sent';
          } else if (schedulingType === 'scheduled') {
            campaignData.status = 'queued';
          } else {
            // Instant delivery on an unsent campaign -> set status to 'sending' and trigger immediate dispatch!
            campaignData.status = 'sending';
          }
        } else {
          campaignData.status = schedulingType === 'scheduled' ? 'queued' : 'sending';
        }
      }

      if (campaignType === 'email') {
        campaignData.templateId = selectedTemplateId;
        campaignData.senderType = senderType;
        campaignData.senderName = senderName;
        campaignData.replyToEmail = replyToEmail;
        campaignData.senderEmail = replyToEmail;
        campaignData.subjectLine = subjectLine;
      } else if (campaignType === 'sms') {
        campaignData.smsMessage = smsMessage;
      }

      // If scheduled, persist the ISO string; if instant, set to null to clear any previous schedule
      campaignData.scheduledAt = (campaignType !== 'container' && schedulingType === 'scheduled') ? scheduledAt : null;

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
          title: 'Campaign Updated',
          description: schedulingType === 'instant' && campaignData.status === 'sending'
            ? 'Dispatching campaign immediately...'
            : 'Campaign configuration and linked assets updated successfully.'
        });
      } else {
        cleanedCampaignData.createdAt = now;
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
          title: campaignType === 'container' ? 'Campaign Created' : schedulingType === 'scheduled' ? 'Campaign Scheduled' : 'Campaign Initiated',
          description: campaignType === 'container' 
            ? 'Container campaign created successfully.' 
            : schedulingType === 'scheduled' 
              ? `Queued to send on ${new Date(scheduledAt!).toLocaleString()}` 
              : `Compiling recipients and dispatching ${campaignType === 'sms' ? 'SMS' : 'Email'} campaign...`
        });
      }

      setIsOpen(false);

      // If instant and not container, trigger backend send immediately (both for new campaigns and edited unsent campaigns)
      const shouldDispatchInstant = campaignType !== 'container' && schedulingType === 'instant' && campaignData.status === 'sending';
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
    setSchedulingType('instant');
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
    setHasCalculated(false);
    setRecipientsList([]);
    setSelectedJourneyIds([]);
    setSelectedEmailTemplateIds([]);
    setSelectedSmsTemplateIds([]);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-medium tracking-tight">Campaign Automations</h2>
          <p className="text-xs text-muted-foreground">Queue, segments, and dispatch outbound marketing campaigns</p>
        </div>

        <div className="flex items-center gap-2">
          {campaigns.some(c => c.status === 'queued' && (!c.scheduledAt || new Date(c.scheduledAt) <= new Date())) && (
            <Button
              variant="outline"
              onClick={handleRunScheduledQueue}
              disabled={processingScheduled}
              className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 gap-2 font-medium"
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
            className="border-purple-200 text-purple-700 hover:bg-purple-50 gap-2"
          >
            <TestTube className="h-4 w-4 text-purple-600" /> Send Test Email / SMS
          </Button>

          <Dialog open={isOpen} onOpenChange={(open) => { setIsOpen(open); if(!open) resetForm(); }}>
            <DialogTrigger asChild>
              <Button className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
                <Plus className="h-4 w-4" /> Create Campaign
              </Button>
            </DialogTrigger>
          <DialogContent className="max-w-3xl overflow-y-auto max-h-[90vh]">
            <form onSubmit={handleScheduleSubmit}>
              <DialogHeader>
                <DialogTitle>{editingCampaign ? 'Edit Outbound Marketing Campaign' : 'Setup Outbound Marketing Campaign'}</DialogTitle>
                <DialogDescription>
                  Configure Microsoft Outlook-authenticated communications. Follow spam act compliance strictly.
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-6 border-y my-4">
                {/* Left Form: Details */}
                <div className="space-y-4">
                  <h3 className="font-semibold text-sm text-slate-800 border-b pb-1">1. Envelope Setup</h3>
                  
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">Campaign Type</label>
                    <Select value={campaignType} onValueChange={(val: 'email' | 'sms' | 'container') => setCampaignType(val)}>
                      <SelectTrigger className="bg-slate-50">
                        <SelectValue placeholder="Select type..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="email">Email</SelectItem>
                        <SelectItem value="sms">SMS</SelectItem>
                        <SelectItem value="container">Library / Container (No Send)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600">Campaign Identifier</label>
                    <Input 
                      placeholder="e.g. Q2 Outbound Welcome Blast"
                      value={campaignName}
                      onChange={(e) => setCampaignName(e.target.value)}
                    />
                  </div>

                  {campaignType === 'email' && (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Sender Identity</label>
                        <Select value={senderType} onValueChange={(val: 'default' | 'sales_rep') => setSenderType(val)}>
                          <SelectTrigger className="bg-slate-50">
                            <SelectValue placeholder="Select sender source..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="default">Use Default Address (specified below)</SelectItem>
                            <SelectItem value="sales_rep">Dynamic Assigned Sales Rep (Lee, Kerina, Luke)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {senderType === 'sales_rep' && (
                        <p className="text-[10px] text-slate-500 leading-tight bg-slate-100 p-2.5 rounded-lg border border-slate-200">
                          <strong>Dynamic Mailbox Routing:</strong> Outbound emails will route dynamically from the mailbox matching the lead's assigned sales rep (e.g. <code>lee.russell@mailplus.com.au</code>). If unassigned or other, the fallback credentials below are used.
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600">
                            {senderType === 'sales_rep' ? 'Fallback Display Name' : 'Sender Display Name'}
                          </label>
                          <Input 
                            placeholder="e.g. MailPlus Sales"
                            value={senderName}
                            onChange={(e) => setSenderName(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600">
                            {senderType === 'sales_rep' ? 'Fallback Reply-To Email' : 'Reply-To Address'}
                          </label>
                          <Input 
                            placeholder="e.g. info@mailplus.com.au"
                            value={replyToEmail}
                            onChange={(e) => setReplyToEmail(e.target.value)}
                            className={!replyToEmail.endsWith('@mailplus.com.au') ? 'border-destructive text-destructive' : ''}
                          />
                          {!replyToEmail.endsWith('@mailplus.com.au') && (
                            <span className="text-[10px] text-destructive font-semibold">Must match @mailplus.com.au domain</span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600 font-semibold">Email Template</label>
                        <Select value={selectedTemplateId} onValueChange={handleTemplateChange}>
                          <SelectTrigger className="bg-slate-50">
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
                                  <strong>Notice:</strong> This template does not currently contain the Franchisee Contact Update button (<code>{'{{franchisee_contact_update_link}}'}</code>). Edit the template in Email Templates to insert the Contact Update button if you want franchisees to update their details.
                                </div>
                              </div>
                            );
                          }
                        }
                        return null;
                      })()}

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Subject Line</label>
                        <Input 
                          placeholder="Email subject..."
                          value={subjectLine}
                          onChange={(e) => setSubjectLine(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {campaignType === 'sms' && (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600 font-semibold flex items-center justify-between">
                          <span>SMS Template (Optional)</span>
                          <span className="text-[10px] text-muted-foreground font-normal">Auto-fills body copy</span>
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
                          <SelectTrigger className="bg-slate-50">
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
                        <label className="text-xs font-medium text-slate-600 font-semibold">SMS Message Body</label>
                        <textarea 
                          className="flex min-h-[120px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                          placeholder="Enter SMS copy here..."
                          value={smsMessage}
                          onChange={(e) => setSmsMessage(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {campaignType !== 'container' && (
                    <div className="pt-2 border-t mt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openTestModalForCampaign(campaignType)}
                        className="text-xs gap-1.5 border-purple-200 text-purple-700 hover:bg-purple-50 w-full"
                      >
                        <TestTube className="h-3.5 w-3.5" /> Send Quick Test {campaignType === 'email' ? 'Email' : 'SMS'}
                      </Button>
                    </div>
                  )}

                  {campaignType === 'container' && (
                    <div className="bg-slate-100 p-4 rounded-lg border border-slate-200 text-xs text-slate-600 leading-relaxed font-medium">
                      This campaign is created purely as a container/library to group nurture journeys, email templates, and SMS templates. No live delivery will be dispatched.
                    </div>
                  )}
                </div>

                {/* Right Form: Targeting & Segment */}
                {campaignType === 'container' ? (
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex flex-col justify-center items-center text-center p-6 gap-3">
                    <div className="p-3 bg-blue-100 rounded-full text-blue-600">
                      <Folder className="h-6 w-6" />
                    </div>
                    <h4 className="font-semibold text-sm text-slate-800">Library / Container Mode</h4>
                    <p className="text-xs text-slate-500 max-w-[280px]">
                      This campaign acts as an asset container for library organization. Use it to link nurture journeys and templates.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-100 flex flex-col justify-between">
                    <div>
                      <h3 className="font-semibold text-sm text-slate-800 border-b pb-1 flex items-center gap-1.5 mb-3">
                        <ListFilter className="h-4 w-4 text-blue-500" /> 2. Target Segmentation
                      </h3>

                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="space-y-1 col-span-2">
                          <label className="text-[10px] uppercase font-bold text-slate-500">Target Audience</label>
                          <Select value={targetAudience} onValueChange={(val: 'leads' | 'franchisees') => setTargetAudience(val)}>
                            <SelectTrigger className="bg-white text-xs h-9">
                              <SelectValue placeholder="Select audience..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="leads">Leads & Customers</SelectItem>
                              <SelectItem value="franchisees">Franchisees</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {targetAudience === 'leads' && (
                          <div className="space-y-1">
                            <label className="text-[10px] uppercase font-bold text-slate-500">Source Campaign</label>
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

                        <div className="space-y-1">
                          <label className="text-[10px] uppercase font-bold text-slate-500">Assigned Sales Rep</label>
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

                        {targetAudience === 'leads' && (
                          <>
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-slate-500">Dialer Assigned</label>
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
                                <label className="text-[10px] uppercase font-bold text-slate-500">Franchisee</label>
                                <Select value={filterFranchisee} onValueChange={setFilterFranchisee}>
                                  <SelectTrigger className="bg-white text-xs h-9">
                                    <SelectValue placeholder="All Franchisees" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="all">All Franchisees</SelectItem>
                                    {uniqueFranchisees.map(f => (
                                      <SelectItem key={f} value={f}>{f}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-slate-500">Marketing List</label>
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
                              <label className="text-[10px] uppercase font-bold text-slate-500">Lead/Customer Status</label>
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
                              <label className="text-[10px] uppercase font-bold text-slate-500">Target Franchisees</label>
                              <MultiSelectCombobox
                                options={uniqueFranchisees.map(f => ({ label: f, value: f }))}
                                selected={filterSelectedFranchisees}
                                onSelectedChange={setFilterSelectedFranchisees}
                                placeholder="All Franchisees"
                                className="bg-white text-xs min-h-9"
                              />
                            </div>
                            
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-slate-500">State Filter</label>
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
                          </>
                        )}
                      </div>
                    </div>

                    {/* Reactive Audience Size Calculator */}
                    <div className="bg-white rounded-lg p-3 border space-y-2">
                      <span className="text-xs font-semibold text-slate-600 block">Recipient Delivery Pool</span>
                      {!hasCalculated && !calculatingRecipients ? (
                        <div className="flex flex-col items-center justify-center p-4 border border-dashed rounded-lg bg-slate-50/50 gap-2">
                          <span className="text-xs text-slate-500 text-center">Recipient list not loaded yet. Apply filters first.</span>
                          <Button 
                            type="button" 
                            size="sm" 
                            variant="secondary" 
                            onClick={calculateAudienceSize}
                            className="text-xs h-8"
                          >
                            Preview Delivery Pool
                          </Button>
                        </div>
                      ) : calculatingRecipients ? (
                        <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-4 border border-dashed rounded-lg bg-slate-50/50">
                          <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                          <span>Calculating audience...</span>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="grid grid-cols-3 gap-2 text-center animate-in fade-in duration-200">
                            <div className="bg-blue-50/50 p-2 rounded-md border border-blue-100">
                              <span className="text-[9px] uppercase font-bold text-blue-600 block">Matched Pool</span>
                              <span className="text-base font-bold text-blue-700">{scannedRecipients + scannedSuppressed}</span>
                            </div>
                            <div className="bg-amber-50/50 p-2 rounded-md border border-amber-100">
                              <span className="text-[9px] uppercase font-bold text-amber-600 block">Suppressed</span>
                              <span className="text-base font-bold text-amber-700">{scannedSuppressed}</span>
                            </div>
                            <div className="bg-emerald-50 p-2 rounded-md border border-emerald-100">
                              <span className="text-[9px] uppercase font-bold text-emerald-600 block">Net Volume</span>
                              <span className="text-base font-bold text-emerald-700">{scannedRecipients}</span>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <Button 
                              type="button" 
                              size="sm" 
                              variant="outline" 
                              onClick={calculateAudienceSize} 
                              className="w-full text-[11px] h-8"
                            >
                              Recalculate
                            </Button>
                            <Button 
                              type="button" 
                              size="sm" 
                              variant="secondary" 
                              onClick={exportPoolToCSV} 
                              className="w-full text-[11px] h-8 gap-1"
                              disabled={recipientsList.length === 0}
                            >
                              Export Pool (CSV)
                            </Button>
                          </div>
                        </div>
                      )}
                      {hasCalculated && scannedSuppressed > 0 && (
                        <span className="text-[10px] text-amber-600 flex items-center gap-1 mt-1 font-medium">
                          <ShieldAlert className="h-3 w-3 shrink-0" /> Suppressed emails automatically excluded from delivery pool.
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Scheduling */}
              {campaignType !== 'container' && (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-3 mb-6">
                  <h3 className="font-semibold text-sm text-slate-800 border-b pb-1 flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-blue-500" /> 3. Schedule Option
                  </h3>
                  
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input 
                        type="radio" 
                        name="sched" 
                        checked={schedulingType === 'instant'}
                        onChange={() => setSchedulingType('instant')}
                        className="accent-primary"
                      />
                      Instant Send (Immediate dispatch queue)
                    </label>

                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input 
                        type="radio" 
                        name="sched" 
                        checked={schedulingType === 'scheduled'}
                        onChange={() => setSchedulingType('scheduled')}
                        className="accent-primary"
                      />
                      Scheduled Send (Future trigger)
                    </label>
                  </div>

                  {schedulingType === 'scheduled' && (
                    <div className="flex gap-4 pt-2 animate-in slide-in-from-top-1 duration-200">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Send Date</label>
                        <Input 
                          type="date"
                          value={scheduledDate}
                          onChange={(e) => setScheduledDate(e.target.value)}
                          className="bg-white text-xs h-9 w-40"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Send Time</label>
                        <Input 
                          type="time"
                          value={scheduledTime}
                          onChange={(e) => setScheduledTime(e.target.value)}
                          className="bg-white text-xs h-9 w-32"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Step 4: Linked Library Elements */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-3 mb-6">
                <h3 className="font-semibold text-sm text-slate-800 border-b pb-1 flex items-center gap-1.5">
                  <Plus className="h-4 w-4 text-blue-500" /> Linked Library Elements (Optional)
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Associate nurture journeys, email templates, or SMS templates with this campaign to organize your library assets.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-slate-500">Linked Nurture Journeys</label>
                    <MultiSelectCombobox
                      options={allJourneys.map(j => ({ label: j.name, value: j.id }))}
                      selected={selectedJourneyIds}
                      onSelectedChange={setSelectedJourneyIds}
                      placeholder="Link Nurture Journeys..."
                      className="bg-white text-xs min-h-9"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-slate-500">Linked Email Templates</label>
                    <MultiSelectCombobox
                      options={templates.map(t => ({ label: t.name, value: t.id }))}
                      selected={selectedEmailTemplateIds}
                      onSelectedChange={setSelectedEmailTemplateIds}
                      placeholder="Link Email Templates..."
                      className="bg-white text-xs min-h-9"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-slate-500">Linked SMS Templates</label>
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

              <DialogFooter>
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => setIsOpen(false)}
                >
                  Cancel
                </Button>
                <Button 
                  type="submit" 
                  disabled={submitting || (campaignType !== 'container' && (!hasCalculated || scannedRecipients === 0))}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                    </>
                  ) : campaignType === 'container' ? (
                    <>
                      <Save className="h-4 w-4" /> {editingCampaign ? 'Update Container' : 'Save Container'}
                    </>
                  ) : schedulingType === 'instant' ? (
                    <>
                      <Send className="h-4 w-4" /> Dispatch Now
                    </>
                  ) : (
                    <>
                      <CalendarIcon className="h-4 w-4" /> Lock In Schedule
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </div>

      {/* Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 flex-1">
          <div className="flex-1 max-w-sm space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Campaign Name
            </label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                placeholder="Filter by campaign name..."
                value={searchCampaignName}
                onChange={(e) => setSearchCampaignName(e.target.value)}
                className="pl-8 pr-8 h-9 text-xs bg-white"
              />
              {searchCampaignName && (
                <button
                  type="button"
                  onClick={() => setSearchCampaignName('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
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
              }}
              className="h-9 px-3 text-xs text-slate-600 hover:text-slate-900 gap-1.5"
            >
              <X className="h-3.5 w-3.5" /> Clear Filters
            </Button>
          )}
        </div>

        <div className="text-xs text-muted-foreground font-medium shrink-0">
          Showing <span className="font-semibold text-slate-700">{filteredCampaigns.length}</span> of{' '}
          <span className="font-semibold text-slate-700">{campaigns.length}</span> campaign{campaigns.length === 1 ? '' : 's'}
        </div>
      </div>

      {/* Campaigns Queue Table */}
      <Card className="bg-card">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : campaigns.length === 0 ? (
            <div className="flex flex-col h-40 items-center justify-center p-6 text-center text-muted-foreground gap-2">
              <MailOpen className="h-8 w-8 opacity-40" />
              <span className="text-sm">No campaigns configured yet. Click 'Create Campaign' to start.</span>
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
                }}
                className="text-xs h-8 mt-1"
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b text-[10px] font-bold uppercase tracking-wider text-slate-500">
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
                <tbody className="divide-y text-xs">
                  {filteredCampaigns.map(c => {
                    const filters = c.audienceFilters || {};
                    const filterChips = [];
                    if (c.targetAudience === 'franchisees') filterChips.push('Audience: Franchisees');
                    if (filters.customerCampaign) filterChips.push(`Campaign: ${filters.customerCampaign}`);
                    if (filters.salesRepAssigned) filterChips.push(`Rep: ${filters.salesRepAssigned}`);
                    if (filters.dialerAssigned) filterChips.push(`Dialer: ${filters.dialerAssigned}`);
                    if (filters.franchisee) filterChips.push(`Franchisee: ${filters.franchisee}`);
                    if (filters.marketingList) filterChips.push(`List: ${filters.marketingList}`);
                    if (filters.leadStatus) filterChips.push(`Status: ${filters.leadStatus === 'Won' ? 'Signed' : filters.leadStatus}`);

                    const sentDateStr = getCampaignSentDateStr(c);
                    const parsedSentDate = sentDateStr ? new Date(sentDateStr) : null;
                    const validSentDate = parsedSentDate && !isNaN(parsedSentDate.getTime()) ? parsedSentDate : null;

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/50">
                        <td className="p-4 font-medium text-xs text-slate-700">
                          {c.name}
                          {c.campaignType === 'sms' && (
                            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-purple-100 text-purple-800">
                              SMS
                            </span>
                          )}
                          {c.campaignType === 'container' && (
                            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-blue-100 text-blue-800">
                              Container
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-xs text-slate-600 font-medium">
                          {c.campaignType === 'sms' ? (
                            <div className="max-w-[150px] truncate" title={c.smsMessage}>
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
                            c.templateName || 'Unknown Template'
                          )}
                        </td>
                        <td className="p-4 max-w-[200px]">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">N/A (Container Mode)</span>
                          ) : filterChips.length === 0 ? (
                            <span className="text-slate-400 italic">Broad blast (All Leads)</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {filterChips.map(chip => (
                                <span key={chip} className="bg-slate-100 border text-[9px] px-1.5 py-0.5 rounded font-medium text-slate-600">
                                  {chip}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="p-4 text-muted-foreground">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">No dispatch</span>
                          ) : c.schedulingType === 'instant' ? (
                            'Instant Delivery'
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-slate-700">Scheduled Trigger</span>
                              <span className="text-[10px] text-muted-foreground">
                                {new Date(c.scheduledAt!).toLocaleString()}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="p-4 text-xs text-slate-600 whitespace-nowrap">
                          {c.campaignType === 'container' ? (
                            <span className="text-slate-400 italic">N/A</span>
                          ) : validSentDate ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-slate-700">
                                {validSentDate.toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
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
                            <div className="flex items-center gap-1">
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                              <span>{c.metrics?.sent} Recipient(s)</span>
                            </div>
                          ) : c.status === 'sending' ? (
                            <span className="text-blue-500 animate-pulse">Dispatching...</span>
                          ) : (
                            <span className="text-slate-400 italic font-normal">Pending dispatch</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            c.status === 'sent' || c.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                            c.status === 'sending' ? 'bg-blue-100 text-blue-800' :
                            c.status === 'queued' ? 'bg-amber-100 text-amber-800' :
                            c.status === 'failed' ? 'bg-destructive/10 text-destructive' :
                            'bg-slate-100 text-slate-800'
                          }`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {c.campaignType !== 'container' && (
                              <Button
                                size="icon"
                                variant="ghost"
                                disabled={dispatchingId === c.id}
                                className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                onClick={(e) => handleDispatchCampaign(c, e)}
                                title={c.status === 'sent' ? 'Re-dispatch Campaign' : c.status === 'sending' ? 'Currently marked sending - Click to force re-dispatch' : 'Dispatch Campaign Now'}
                              >
                                {dispatchingId === c.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                                ) : (
                                  <Send className="h-4 w-4" />
                                )}
                              </Button>
                            )}
                            {c.campaignType !== 'container' && c.campaignType !== 'sms' && (c.status === 'sent' || c.status === 'active') && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-[#095c7b] hover:text-[#074b64] hover:bg-sky-50"
                                onClick={(e) => { e.stopPropagation(); setResendCampaignId(c.id!); }}
                                title="Resend to Unopened Recipients"
                              >
                                <RefreshCw className="h-4 w-4" />
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-slate-500 hover:text-primary hover:bg-slate-100"
                              onClick={(e) => { e.stopPropagation(); handleEditCampaign(c); }}
                              title="Edit Campaign"
                            >
                              <Edit3 className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={(e) => handleDelete(c.id!, e)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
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
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-800">
              <TestTube className="h-5 w-5 text-purple-600" />
              Send Test Email or SMS
            </DialogTitle>
            <DialogDescription className="text-xs">
              Manually enter recipient details to send an instant test message to your inbox or phone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Toggle Test Type */}
            <div className="flex bg-slate-100 p-1 rounded-lg border">
              <button
                type="button"
                onClick={() => setTestType('email')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors ${
                  testType === 'email' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="h-3.5 w-3.5" /> Email Test
              </button>
              <button
                type="button"
                onClick={() => setTestType('sms')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-2 transition-colors ${
                  testType === 'sms' ? 'bg-white text-purple-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> SMS Test
              </button>
            </div>

            {testType === 'email' ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Recipient Email Address</label>
                  <Input
                    type="email"
                    placeholder="e.g. yourname@mailplus.com.au"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 font-semibold">Select Email Template</label>
                  <Select
                    value={testSelectedEmailTemplateId}
                    onValueChange={(val) => {
                      setTestSelectedEmailTemplateId(val);
                      const t = templates.find(temp => temp.id === val);
                      if (t) {
                        setTestEmailSubject(t.subject);
                        setTestEmailBody(t.body);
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
                  <label className="text-xs font-medium text-slate-700">Subject Line</label>
                  <Input
                    placeholder="Test subject..."
                    value={testEmailSubject}
                    onChange={(e) => setTestEmailSubject(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Email HTML Content</label>
                  <textarea
                    className="w-full min-h-[100px] p-2 text-xs font-mono border rounded-md bg-slate-50 resize-y"
                    value={testEmailBody}
                    onChange={(e) => setTestEmailBody(e.target.value)}
                    placeholder="HTML Body..."
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Recipient Mobile Number</label>
                  <Input
                    type="tel"
                    placeholder="e.g. 0412 345 678 or +61412345678"
                    value={testSmsMobile}
                    onChange={(e) => setTestSmsMobile(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 font-semibold">Select SMS Template</label>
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
                  <label className="text-xs font-medium text-slate-700">SMS Message Body</label>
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
            <Button variant="outline" onClick={() => setIsTestDialogOpen(false)} size="sm">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={sendingTest}
              onClick={testType === 'email' ? handleSendTestEmail : handleSendTestSms}
              className="bg-purple-600 hover:bg-purple-700 text-white gap-2"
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
    </div>
  );
}
