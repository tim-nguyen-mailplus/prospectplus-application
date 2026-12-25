'use client';

import { useState, useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, doc, setDoc } from 'firebase/firestore';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription, 
  DialogFooter 
} from '@/components/ui/dialog';
import { 
  Loader2, Mail, MailOpen, MousePointerClick, ShieldAlert, 
  UserMinus, RefreshCw, Sparkles, CheckCircle2, Download, EyeOff,
  Clock, History, ExternalLink, ArrowRight, CheckCircle, Send,
  Search, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Copy, Check, Users, Eye, X, Zap, BarChart3, Filter
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar } from 'recharts';
import { ResendUnopenedDialog } from '@/components/marketing/resend-unopened-dialog';
import { FullScreenLoader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';

interface ClickEvent {
  url: string;
  button?: string;
  timestamp: string;
}

export interface ButtonRecipientClick {
  deliveryId: string;
  leadId?: string;
  leadName?: string;
  leadEmail: string;
  companyName?: string;
  waveNumber?: number;
  isResend?: boolean;
  clickCount: number;
  timestamps: string[];
  urls: string[];
  lastClickedAt: string;
  delivery: DeliveryLog;
}

export interface ButtonStatDetail {
  rawName: string;
  cleanName: string;
  count: number;
  uniqueRecipients: Set<string>;
  lastClickedAt: string;
  recipients: ButtonRecipientClick[];
}

interface DeliveryLog {
  id: string;
  campaignId: string;
  leadId: string;
  leadEmail: string;
  leadName: string;
  companyName: string;
  sentAt: string;
  status: 'delivered' | 'bounced' | 'opened';
  bounceType?: 'hard' | 'soft' | null;
  openedAt?: string[];
  clickedAt?: string[];
  clickEvents?: ClickEvent[];
  clickedButtons?: string[];
  lastClickedButton?: string;
  lastClickedUrl?: string;
  lastClickedAt?: string;
  lastOpenedAt?: string;
  unsubscribedAt?: string | null;
  waveNumber?: number;
  isResend?: boolean;
  parentDeliveryId?: string;
  subject?: string;
}

interface Campaign {
  id: string;
  name: string;
  type?: 'campaign' | 'journey';
  nurtureJourneyIds?: string[];
  createdBy?: string;
  createdByRole?: string;
  metrics?: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    bounced: number;
    unsubscribed: number;
  };
}

export function CampaignAnalytics({ header }: { header?: React.ReactNode } = {}) {
  const exportAccess = useExportAccess('marketing_scans', 'Marketing Campaign Analytics');
  const { user, userProfile } = useAuth();
  const [deliveries, setDeliveries] = useState<DeliveryLog[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    selectedCampaignId: 'all',
    selectedCompany: 'all',
  });
  const [statusFilter, setStatusFilter] = useState<'all' | 'opened' | 'unopened' | 'clicked' | 'bounced' | 'unsubscribed'>('all');
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState<string | null>(null);
  const [selectedAuditDelivery, setSelectedAuditDelivery] = useState<DeliveryLog | null>(null);
  const [returnToButtonModal, setReturnToButtonModal] = useState<string | null>(null);
  const [selectedButtonModal, setSelectedButtonModal] = useState<string | null>(null);
  const [selectedButtonFilter, setSelectedButtonFilter] = useState<string | null>(null);
  const [buttonSearchQuery, setButtonSearchQuery] = useState('');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [resendCampaignId, setResendCampaignId] = useState<string | null>(null);
  const {
    draftFilters: draftTableSearch,
    appliedFilters: appliedTableSearch,
    updateDraftFilter: updateTableSearchDraft,
    applyFilters: applyTableSearch,
    hasUnappliedFilters: hasUnappliedTableSearch,
  } = useStagedFilters({
    searchTerm: '',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Helper to format ISO dates to exact Australian timestamp (DD/MM/YYYY, HH:mm:ss)
  const formatExactDateTime = (isoString?: string) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString('en-AU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  // Helper for compact 2-line date and time rendering
  const formatDateTimeParts = (isoString?: string) => {
    if (!isoString) return { date: '', time: '' };
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return { date: '', time: '' };
    return {
      date: date.toLocaleDateString('en-AU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      }),
      time: date.toLocaleTimeString('en-AU', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
    };
  };

  // Helper to sanitize button text (decode HTML entities and trim brackets)
  const cleanButtonLabel = (btn?: string) => {
    if (!btn) return 'Action Button';
    let cleaned = btn
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ');
    cleaned = cleaned.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    return cleaned || 'Action Button';
  };

  // Helper to copy recipient email to clipboard with inline feedback
  const handleCopyEmail = (email: string) => {
    if (!email) return;
    navigator.clipboard.writeText(email);
    setCopiedEmail(email);
    setTimeout(() => setCopiedEmail(null), 2000);
    toast({
      title: 'Email Copied',
      description: `Copied ${email} to clipboard.`
    });
  };

  const { toast } = useToast();

  useEffect(() => {
    fetchAnalyticsData();
  }, []);

  const fetchAnalyticsData = async () => {
    setLoading(true);
    try {
      const [deliveriesSnap, campaignsSnap, journeysSnap] = await Promise.all([
        getDocs(collection(firestore, 'campaign_deliveries')),
        getDocs(collection(firestore, 'marketing_campaigns')),
        getDocs(collection(firestore, 'Journeys'))
      ]);

      const dList = deliveriesSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as DeliveryLog[];
      setDeliveries(dList.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime()));

      const cList = campaignsSnap.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          name: `[Campaign] ${data.name || 'Unnamed Campaign'}`,
          type: 'campaign' as const,
          nurtureJourneyIds: Array.isArray(data.nurtureJourneyIds) ? data.nurtureJourneyIds : [],
          createdBy: data.createdBy,
          createdByRole: data.createdByRole
        };
      }) as Campaign[];

      const jList = journeysSnap.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          name: `[Journey] ${data.name || 'Unnamed Journey'}`,
          type: 'journey' as const,
          nurtureJourneyIds: []
        };
      }) as Campaign[];

      setCampaigns([...cList, ...jList].sort((a, b) => a.name.localeCompare(b.name)));

    } catch (error) {
      console.error('Error fetching analytics:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to fetch analytics statistics.'
      });
    } finally {
      setLoading(false);
    }
  };

  // Filtered Deliveries based on Campaign Selection
  let filteredDeliveries = deliveries;
  if (appliedFilters.selectedCampaignId !== 'all') {
    const selectedCamp = campaigns.find(c => c.id === appliedFilters.selectedCampaignId);
    const targetCampaignIds = new Set<string>([appliedFilters.selectedCampaignId]);

    if (selectedCamp) {
      if (selectedCamp.nurtureJourneyIds && selectedCamp.nurtureJourneyIds.length > 0) {
        selectedCamp.nurtureJourneyIds.forEach(id => targetCampaignIds.add(id));
      }
      if (selectedCamp.type === 'journey') {
        campaigns.forEach(c => {
          if (c.nurtureJourneyIds?.includes(appliedFilters.selectedCampaignId)) {
            targetCampaignIds.add(c.id);
          }
        });
      }
    }

    filteredDeliveries = filteredDeliveries.filter(d => targetCampaignIds.has(d.campaignId));
  }
  if (appliedFilters.selectedCompany !== 'all') {
    filteredDeliveries = filteredDeliveries.filter(d => d.companyName === appliedFilters.selectedCompany);
  }

  const uniqueCompanies = Array.from(new Set(deliveries.map(d => d.companyName).filter(Boolean))).sort();

  // Aggregated Metrics based on selection
  const totalSent = filteredDeliveries.length;
  const totalBounced = filteredDeliveries.filter(d => d.status === 'bounced').length;
  const totalDelivered = totalSent - totalBounced;
  const totalOpened = filteredDeliveries.filter(d => d.openedAt && d.openedAt.length > 0).length;
  const totalUnopened = Math.max(0, totalDelivered - totalOpened);
  const totalClicked = filteredDeliveries.filter(d => d.clickedAt && d.clickedAt.length > 0).length;
  const totalUnsubscribed = filteredDeliveries.filter(d => d.unsubscribedAt).length;

  const openRate = totalDelivered > 0 ? ((totalOpened / totalDelivered) * 100).toFixed(1) : '0.0';
  const unopenedRate = totalDelivered > 0 ? ((totalUnopened / totalDelivered) * 100).toFixed(1) : '0.0';
  const clickRate = totalDelivered > 0 ? ((totalClicked / totalDelivered) * 100).toFixed(1) : '0.0';
  const bounceRate = totalSent > 0 ? ((totalBounced / totalSent) * 100).toFixed(1) : '0.0';
  const unsubscribeRate = totalDelivered > 0 ? ((totalUnsubscribed / totalDelivered) * 100).toFixed(1) : '0.0';

  // Filtered deliveries for table view based on status filter, button filter, and search term
  const displayedDeliveries = filteredDeliveries.filter(d => {
    if (appliedTableSearch.searchTerm.trim()) {
      const q = appliedTableSearch.searchTerm.toLowerCase().trim();
      const matchesSearch = 
        (d.leadName && d.leadName.toLowerCase().includes(q)) ||
        (d.leadEmail && d.leadEmail.toLowerCase().includes(q)) ||
        (d.companyName && d.companyName.toLowerCase().includes(q));
      if (!matchesSearch) return false;
    }

    if (selectedButtonFilter) {
      const targetClean = cleanButtonLabel(selectedButtonFilter).toLowerCase();
      const hasClickedBtn = 
        (d.clickEvents && d.clickEvents.some(e => {
          const b = e.button || 'Action Button';
          return b === selectedButtonFilter || cleanButtonLabel(b).toLowerCase() === targetClean;
        })) ||
        (d.clickedButtons && d.clickedButtons.some(b => b === selectedButtonFilter || cleanButtonLabel(b).toLowerCase() === targetClean)) ||
        (d.lastClickedButton && (d.lastClickedButton === selectedButtonFilter || cleanButtonLabel(d.lastClickedButton).toLowerCase() === targetClean)) ||
        (selectedButtonFilter === 'Action Button / Link' && d.clickedAt && d.clickedAt.length > 0);

      if (!hasClickedBtn) return false;
    }

    if (statusFilter === 'all') return true;
    if (statusFilter === 'opened') return d.openedAt && d.openedAt.length > 0;
    if (statusFilter === 'unopened') return d.status !== 'bounced' && (!d.openedAt || d.openedAt.length === 0);
    if (statusFilter === 'clicked') return (d.clickedAt && d.clickedAt.length > 0) || (d.clickEvents && d.clickEvents.length > 0) || !!d.lastClickedAt;
    if (statusFilter === 'bounced') return d.status === 'bounced';
    if (statusFilter === 'unsubscribed') return !!d.unsubscribedAt;
    return true;
  });

  // Reset pagination on filter or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, appliedFilters, appliedTableSearch, pageSize, selectedButtonFilter]);

  const totalPages = Math.max(1, Math.ceil(displayedDeliveries.length / pageSize));
  const paginatedDeliveries = displayedDeliveries.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Chart Data Generation (engagement over time)
  const getTimelineData = () => {
    if (filteredDeliveries.length === 0) return [];
    
    // Group by Day
    const groups: { [key: string]: { opens: number; clicks: number; sends: number } } = {};
    filteredDeliveries.forEach(d => {
      const day = new Date(d.sentAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      if (!groups[day]) groups[day] = { opens: 0, clicks: 0, sends: 0 };
      
      groups[day].sends++;
      if (d.openedAt && d.openedAt.length > 0) groups[day].opens++;
      if (d.clickedAt && d.clickedAt.length > 0) groups[day].clicks++;
    });

    return Object.keys(groups).map(day => ({
      name: day,
      Dispatched: groups[day].sends,
      Opens: groups[day].opens,
      Clicks: groups[day].clicks
    })).reverse();
  };

  // Chart Data: Status Overview
  const getOverviewData = () => {
    return [
      { name: 'Dispatched', count: totalSent, fill: '#095C7B' },
      { name: 'Delivered', count: totalDelivered, fill: '#1E293B' },
      { name: 'Opened', count: totalOpened, fill: '#10B981' },
      { name: "Didn't Open", count: totalUnopened, fill: '#64748B' },
      { name: 'Clicked', count: totalClicked, fill: '#3B82F6' },
      { name: 'Bounced', count: totalBounced, fill: '#EF4444' },
      { name: 'Opted Out', count: totalUnsubscribed, fill: '#F59E0B' }
    ];
  };

  // Extract button-specific statistics and recipient click details across filtered deliveries
  const buttonStatsMap: Record<string, ButtonStatDetail> = {};

  const getOrCreateStat = (btn: string, initialTimestamp?: string): ButtonStatDetail => {
    if (!buttonStatsMap[btn]) {
      buttonStatsMap[btn] = {
        rawName: btn,
        cleanName: cleanButtonLabel(btn),
        count: 0,
        uniqueRecipients: new Set<string>(),
        lastClickedAt: initialTimestamp || '',
        recipients: []
      };
    }
    return buttonStatsMap[btn];
  };

  const recordRecipientClick = (
    stat: ButtonStatDetail,
    d: DeliveryLog,
    timestamp: string,
    url?: string,
    clicksToAdd: number = 1
  ) => {
    stat.count += clicksToAdd;
    const recipientKey = d.leadEmail || d.id;
    stat.uniqueRecipients.add(recipientKey);

    if (timestamp && (!stat.lastClickedAt || new Date(timestamp) > new Date(stat.lastClickedAt))) {
      stat.lastClickedAt = timestamp;
    }

    let rec = stat.recipients.find(r => (d.leadEmail && r.leadEmail === d.leadEmail) || r.deliveryId === d.id);
    if (!rec) {
      rec = {
        deliveryId: d.id,
        leadId: d.leadId,
        leadName: d.leadName,
        leadEmail: d.leadEmail,
        companyName: d.companyName,
        waveNumber: d.waveNumber,
        isResend: d.isResend,
        clickCount: 0,
        timestamps: [],
        urls: [],
        lastClickedAt: timestamp || d.sentAt,
        delivery: d
      };
      stat.recipients.push(rec);
    }

    rec.clickCount += clicksToAdd;
    if (timestamp) {
      rec.timestamps.push(timestamp);
      if (!rec.lastClickedAt || new Date(timestamp) > new Date(rec.lastClickedAt)) {
        rec.lastClickedAt = timestamp;
      }
    }
    if (url && !rec.urls.includes(url)) {
      rec.urls.push(url);
    }
  };

  filteredDeliveries.forEach(d => {
    if (d.clickEvents && d.clickEvents.length > 0) {
      d.clickEvents.forEach(evt => {
        const btn = evt.button || 'Action Button';
        const stat = getOrCreateStat(btn, evt.timestamp);
        recordRecipientClick(stat, d, evt.timestamp, evt.url, 1);
      });
    } else if (d.clickedButtons && d.clickedButtons.length > 0) {
      d.clickedButtons.forEach((btn, idx) => {
        const time = d.clickedAt?.[idx] || d.lastClickedAt || d.sentAt;
        const stat = getOrCreateStat(btn, time);
        recordRecipientClick(stat, d, time, d.lastClickedUrl, 1);
      });
    } else if (d.lastClickedButton) {
      const btn = d.lastClickedButton;
      const clicks = d.clickedAt?.length || 1;
      const time = d.lastClickedAt || d.clickedAt?.[0] || d.sentAt;
      const stat = getOrCreateStat(btn, time);
      recordRecipientClick(stat, d, time, d.lastClickedUrl, clicks);
    } else if (d.clickedAt && d.clickedAt.length > 0) {
      // Historical records tracked prior to button name tagging
      const btn = 'Action Button / Link';
      const time = d.lastClickedAt || d.clickedAt[d.clickedAt.length - 1] || d.sentAt;
      const stat = getOrCreateStat(btn, time);
      d.clickedAt.forEach(t => {
        recordRecipientClick(stat, d, t, d.lastClickedUrl, 1);
      });
    }
  });

  // Sort each button's recipients by latest clicked timestamp descending
  Object.values(buttonStatsMap).forEach(stat => {
    stat.recipients.sort((a, b) => new Date(b.lastClickedAt).getTime() - new Date(a.lastClickedAt).getTime());
  });

  // Export specific button's clickers to CSV
  const exportButtonClickersToCSV = (stat: ButtonStatDetail) => {
    if (!stat || stat.recipients.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Export Blocked',
        description: 'No recipients have clicked this button.'
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Button Clickers CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Button Clickers CSV', `${stat.recipients.length} recipients`);
      return;
    }

    const headers = [
      'Recipient Name',
      'Recipient Email',
      'Company',
      'Button Name',
      'Total Clicks',
      'Last Clicked At',
      'Click Timestamps',
      'Target URLs'
    ];

    const rows = stat.recipients.map(r => [
      `"${r.leadName ? r.leadName.replace(/"/g, '""') : ''}"`,
      `"${r.leadEmail ? r.leadEmail.replace(/"/g, '""') : ''}"`,
      `"${r.companyName ? r.companyName.replace(/"/g, '""') : ''}"`,
      `"${cleanButtonLabel(stat.rawName).replace(/"/g, '""')}"`,
      r.clickCount,
      `"${formatExactDateTime(r.lastClickedAt)}"`,
      `"${r.timestamps.map(t => formatExactDateTime(t)).join('; ')}"`,
      `"${r.urls.join('; ')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const safeName = cleanButtonLabel(stat.rawName).toLowerCase().replace(/[^a-z0-9]/g, '_');
    link.setAttribute('download', `clickers_${safeName}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: 'Export Complete',
      description: `Exported ${stat.recipients.length} clicker record(s) to CSV.`
    });
  };

  // Open audit modal from button clickers modal with seamless return path
  const handleOpenAuditFromButtonModal = (delivery: DeliveryLog, currentBtnName: string) => {
    setReturnToButtonModal(currentBtnName);
    setSelectedButtonModal(null);
    setSelectedAuditDelivery(delivery);
  };

  // Sandboxed Interaction Simulator
  const handleTriggerSimulate = async (type: 'open' | 'click' | 'button_click' | 'unsubscribe', buttonName?: string) => {
    // Locate a delivered or opened record from filtered deliveries, fallback to any delivery
    const target = filteredDeliveries.find(d => d.status === 'delivered' || d.status === 'opened') 
      || deliveries.find(d => d.status === 'delivered' || d.status === 'opened')
      || filteredDeliveries[0]
      || deliveries[0];

    if (!target) {
      toast({
        variant: 'destructive',
        title: 'Simulation Blocked',
        description: 'You need at least one delivered email record to simulate interactions. Schedule a campaign first!'
      });
      return;
    }

    setSimulating(type);
    try {
      let endpoint = '';
      if (type === 'open') {
        endpoint = `/api/campaigns/track/open?id=${target.id}`;
      } else if (type === 'button_click' || type === 'click') {
        const btn = buttonName || Object.keys(buttonStatsMap)[0] || 'Action Button';
        endpoint = `/api/campaigns/track/click?id=${target.id}&url=https://mailplus.com.au&btn=${encodeURIComponent(btn)}`;
      } else if (type === 'unsubscribe') {
        endpoint = `/api/campaigns/track/unsubscribe?id=${target.id}`;
      }

      const res = await fetch(endpoint);
      
      if (type === 'unsubscribe') {
        toast({
          title: 'Simulated Opt-Out Completed',
          description: `Contact '${target.leadName || target.leadEmail}' has triggered the unsubscribe link. Check suppression lists!`
        });
      } else if (type === 'button_click') {
        const btn = buttonName || Object.keys(buttonStatsMap)[0] || 'Action Button';
        toast({
          title: 'Simulated Action Button Click',
          description: `Button "[${btn}]" click recorded for ${target.leadName || target.leadEmail}. Opens & CTR updated!`
        });
      } else {
        toast({
          title: `Simulated ${type === 'open' ? 'Open Pixel' : 'Link Click'}`,
          description: `Interaction processed for delivery ${target.id} (${target.leadEmail}).`
        });
      }

      await fetchAnalyticsData();

    } catch (err) {
      console.error('Simulated interaction failed:', err);
    } finally {
      setSimulating(null);
    }
  };

  const exportToCSV = () => {
    const recordsToExport = displayedDeliveries.length > 0 ? displayedDeliveries : filteredDeliveries;
    if (recordsToExport.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Export Blocked',
        description: 'There are no delivery records to export.'
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Campaign Analytics CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Campaign Analytics CSV', `${recordsToExport.length} deliveries`);
      return;
    }

    const headers = [
      'Recipient Name',
      'Recipient Email',
      'Associated Company',
      'Campaign ID',
      'Dispatched At',
      'Delivery Status',
      'Open Status',
      'Open Count',
      'Last Opened At',
      'Click Count',
      'Clicked Buttons',
      'Last Clicked Button',
      'Last Clicked At',
      'Unsubscribed At'
    ];

    const rows = recordsToExport.map(d => {
      const isOpened = d.openedAt && d.openedAt.length > 0;
      const isBounced = d.status === 'bounced';
      const openStatusStr = isOpened ? 'Opened' : isBounced ? 'Bounced' : "Didn't Open";
      const lastOpened = isOpened ? (d.lastOpenedAt || d.openedAt![d.openedAt!.length - 1]) : '';
      const buttonList = (d.clickEvents && d.clickEvents.length > 0
        ? d.clickEvents.map(e => e.button || 'Action Button')
        : d.clickedButtons && d.clickedButtons.length > 0
        ? d.clickedButtons
        : d.lastClickedButton ? [d.lastClickedButton] : (d.clickedAt && d.clickedAt.length > 0 ? ['Action Button / Link'] : [])
      ).join(', ');

      return [
        `"${d.leadName ? d.leadName.replace(/"/g, '""') : ''}"`,
        `"${d.leadEmail ? d.leadEmail.replace(/"/g, '""') : ''}"`,
        `"${d.companyName ? d.companyName.replace(/"/g, '""') : ''}"`,
        `"${d.campaignId || ''}"`,
        `"${d.sentAt ? new Date(d.sentAt).toISOString() : ''}"`,
        `"${d.status || ''}"`,
        `"${openStatusStr}"`,
        d.openedAt ? d.openedAt.length : 0,
        `"${lastOpened ? new Date(lastOpened).toISOString() : ''}"`,
        d.clickedAt ? d.clickedAt.length : 0,
        `"${buttonList.replace(/"/g, '""')}"`,
        `"${d.lastClickedButton ? d.lastClickedButton.replace(/"/g, '""') : ''}"`,
        `"${d.lastClickedAt ? new Date(d.lastClickedAt).toISOString() : ''}"`,
        d.unsubscribedAt ? `"${new Date(d.unsubscribedAt).toISOString()}"` : ''
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(e => e.join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `campaign_deliveries_${statusFilter !== 'all' ? statusFilter + '_' : ''}${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: 'Export Successful',
      description: `Exported ${recordsToExport.length} delivery records (${statusFilter === 'all' ? 'All' : statusFilter.toUpperCase()}) to CSV.`
    });
  };

  if (loading) {
    return <FullScreenLoader message="Loading campaign delivery telemetry..." />;
  }

  return (
    <div className="space-y-5">
      {header}
      {/* Campaign Filter & Validation Sandbox Control Bar */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0 mt-0.5">
              <Filter className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Campaign &amp; Audience Attribution Filters</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Filter real-time delivery telemetry, open rates, and interactive button clicks by campaign, nurture journey, or client company
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="w-full sm:w-64">
              <Select value={draftFilters.selectedCampaignId} onValueChange={(v) => updateDraftFilter('selectedCampaignId', v)}>
                <SelectTrigger className="w-full h-9 text-xs bg-slate-50/70 border-slate-200/90 cursor-pointer">
                  <SelectValue placeholder="All Campaigns & Journeys" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Campaigns &amp; Journeys</SelectItem>
                  {campaigns.map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-56">
              <Select value={draftFilters.selectedCompany} onValueChange={(v) => updateDraftFilter('selectedCompany', v)}>
                <SelectTrigger className="w-full h-9 text-xs bg-slate-50/70 border-slate-200/90 cursor-pointer">
                  <SelectValue placeholder="All Companies" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Companies</SelectItem>
                  {uniqueCompanies.map(company => (
                    <SelectItem key={company} value={company}>{company}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              onReset={() => resetFilters()}
              showReset
              size="sm"
            />
            <Button 
              size="sm" 
              variant="outline" 
              onClick={fetchAnalyticsData}
              disabled={loading}
              className="h-9 px-3 bg-white border-slate-200/90 text-slate-700 hover:text-[#095c7b] hover:bg-slate-50 gap-1.5 text-xs font-medium cursor-pointer shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Sync Data
            </Button>
          </div>
        </div>

        {/* Sandboxed Validation Simulator Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/80 border border-slate-200/70 rounded-lg px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center h-6 w-6 rounded-md bg-[#095c7b]/10 text-[#095c7b] shrink-0">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div>
              <span className="text-xs font-semibold text-slate-800">Outbound Validation Simulator</span>
              <span className="text-[11px] text-slate-500 hidden sm:inline ml-2">
                Simulate recipient events to verify real-time pixel opens, button clicks, and opt-out suppressions
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleTriggerSimulate('open')}
              disabled={simulating !== null || deliveries.length === 0}
              className="bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200 gap-1.5 text-xs h-8 font-medium cursor-pointer shadow-2xs"
            >
              {simulating === 'open' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MailOpen className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />}
              Simulate Open
            </Button>

            <Button
              size="sm"
              onClick={() => handleTriggerSimulate('button_click', Object.keys(buttonStatsMap)[0] || 'Action Button')}
              disabled={simulating !== null || deliveries.length === 0}
              className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 text-xs h-8 shadow-2xs font-semibold cursor-pointer"
              title="Simulate recipient clicking an action button inside the email template"
            >
              {simulating === 'button_click' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />}
              Simulate Button Click
            </Button>
            
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleTriggerSimulate('click', 'Generic Link')}
              disabled={simulating !== null || deliveries.length === 0}
              className="bg-white hover:bg-blue-50 text-blue-700 border-blue-200 gap-1.5 text-xs h-8 font-medium cursor-pointer shadow-2xs"
            >
              {simulating === 'click' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MousePointerClick className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />}
              Simulate Link Click
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => handleTriggerSimulate('unsubscribe')}
              disabled={simulating !== null || deliveries.length === 0}
              className="bg-white hover:bg-amber-50 text-amber-700 border-amber-200 gap-1.5 text-xs h-8 font-medium cursor-pointer shadow-2xs"
            >
              {simulating === 'unsubscribe' ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserMinus className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />}
              Simulate Opt-Out
            </Button>
          </div>
        </div>
      </div>

      {/* Executive Aggregate KPI Cards (Clickable Table Filters) */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-8 shadow-sm flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'all' ? 'border-[#095c7b] ring-2 ring-[#095c7b]/20' : 'border-slate-200/80 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">Dispatched</span>
              <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-slate-900 block">{totalSent.toLocaleString()}</span>
              <span className="text-[11px] text-slate-500 font-medium mt-0.5 block">{totalDelivered.toLocaleString()} delivered</span>
            </div>
          </button>
          
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'opened' ? 'all' : 'opened')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'opened' ? 'border-emerald-600 ring-2 ring-emerald-500/20' : 'border-slate-200/80 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-700">Open Rate</span>
              <div className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-emerald-700 block">{openRate}%</span>
              <span className="text-[11px] text-emerald-600 font-medium mt-0.5 block">{totalOpened.toLocaleString()} opened</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'unopened' ? 'all' : 'unopened')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'unopened' ? 'border-slate-700 ring-2 ring-slate-400/30' : 'border-slate-200/80 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-600">Didn&apos;t Open</span>
              <div className="h-7 w-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-slate-800 block">{unopenedRate}%</span>
              <span className="text-[11px] text-slate-500 font-medium mt-0.5 block">{totalUnopened.toLocaleString()} unopened</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'clicked' ? 'all' : 'clicked')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'clicked' ? 'border-blue-600 ring-2 ring-blue-500/20' : 'border-slate-200/80 hover:border-blue-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-blue-700">Click Rate (CTR)</span>
              <div className="h-7 w-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-blue-700 block">{clickRate}%</span>
              <span className="text-[11px] text-blue-600 font-medium mt-0.5 block">{totalClicked.toLocaleString()} clicked</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'bounced' ? 'all' : 'bounced')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'bounced' ? 'border-rose-600 ring-2 ring-rose-500/20' : 'border-slate-200/80 hover:border-rose-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-rose-700">Bounce Rate</span>
              <div className="h-7 w-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-rose-600 block">{bounceRate}%</span>
              <span className="text-[11px] text-rose-600/80 font-medium mt-0.5 block">{totalBounced.toLocaleString()} bounced</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'unsubscribed' ? 'all' : 'unsubscribed')}
            className={`text-left bg-white rounded-xl border p-4 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between ${
              statusFilter === 'unsubscribed' ? 'border-amber-600 ring-2 ring-amber-500/20' : 'border-slate-200/80 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between w-full mb-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-amber-700">Opt-Out Rate</span>
              <div className="h-7 w-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div>
              <span className="text-2xl font-bold text-amber-700 block">{unsubscribeRate}%</span>
              <span className="text-[11px] text-amber-600 font-medium mt-0.5 block">{totalUnsubscribed.toLocaleString()} opted out</span>
            </div>
          </button>
        </div>
      )}

      {/* High-Fidelity Charts Row */}
      {!loading && filteredDeliveries.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Recharts Area: Engagement Over Time */}
          <Card className="lg:col-span-2 bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold text-slate-900">Outbound Engagement &amp; Deliveries Timeline</CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">Daily progression of email opens and CTA clicks</CardDescription>
              </div>
              <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent className="pt-6 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={getTimelineData()} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorOpens" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.22}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorClicks" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#095c7b" stopOpacity={0.22}/>
                      <stop offset="95%" stopColor="#095c7b" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} />
                  <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px', borderColor: '#e2e8f0' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area type="monotone" dataKey="Opens" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorOpens)" />
                  <Area type="monotone" dataKey="Clicks" stroke="#095c7b" strokeWidth={2} fillOpacity={1} fill="url(#colorClicks)" />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Recharts Bar: Metrics breakdown */}
          <Card className="lg:col-span-1 bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100">
              <CardTitle className="text-sm font-semibold text-slate-900">Dispatch Status Funnel</CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-0.5">Breakdown across delivery lifecycle stages</CardDescription>
            </CardHeader>
            <CardContent className="pt-6 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={getOverviewData()} layout="vertical" margin={{ top: 0, right: 10, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" fontSize={10} tickLine={false} stroke="#64748b" />
                  <YAxis dataKey="name" type="category" fontSize={10} tickLine={false} stroke="#475569" width={70} />
                  <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px', borderColor: '#e2e8f0' }} />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tracked Action Buttons & Click Engagement Card */}
      {!loading && filteredDeliveries.length > 0 && Object.keys(buttonStatsMap).length > 0 && (
        <Card className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <CardHeader className="py-4 px-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0 mt-0.5">
                <MousePointerClick className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold text-slate-900">
                  Email Template Action Buttons &amp; Click Analytics
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  Interactive buttons embedded in your email templates. Click any button card to inspect which recipients clicked it.
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedButtonFilter && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedButtonFilter(null)}
                  className="h-7 text-xs text-slate-500 hover:text-slate-800 px-2.5 gap-1 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear Table Filter
                </Button>
              )}
              <span className="text-xs font-semibold text-[#095c7b] bg-[#095c7b]/10 px-2.5 py-1 rounded-full">
                {Object.keys(buttonStatsMap).length} Button{Object.keys(buttonStatsMap).length === 1 ? '' : 's'} Tracked
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-5 sm:p-6 bg-slate-50/40">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Object.entries(buttonStatsMap).map(([btnName, stats]) => {
                const uniqueClicks = stats.uniqueRecipients.size;
                const btnCtr = totalDelivered > 0 ? ((uniqueClicks / totalDelivered) * 100).toFixed(1) : '0.0';
                const hasClicks = stats.count > 0;
                const isFilterActive = selectedButtonFilter === btnName;
                const cleanName = cleanButtonLabel(btnName);

                return (
                  <div
                    key={btnName}
                    onClick={() => {
                      setSelectedButtonModal(btnName);
                      setButtonSearchQuery('');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedButtonModal(btnName);
                        setButtonSearchQuery('');
                      }
                    }}
                    className={`p-4 rounded-xl border transition-all cursor-pointer group relative bg-white ${
                      isFilterActive
                        ? 'border-[#095c7b] shadow-md ring-2 ring-[#095c7b]/25'
                        : hasClicks
                        ? 'border-slate-200/90 hover:border-[#095c7b]/60 hover:shadow-md'
                        : 'border-slate-200/80 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center gap-1.5 font-bold text-xs text-slate-900 truncate block">
                          <span className="w-2 h-2 rounded-full bg-[#095c7b] shrink-0" />
                          [{cleanName}]
                        </span>
                        <span className="text-[10px] text-slate-500 block mt-0.5">
                          {hasClicks && stats.lastClickedAt 
                            ? `Last clicked: ${new Date(stats.lastClickedAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                            : 'Listening for recipient clicks'}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        hasClicks ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {hasClicks ? `${btnCtr}% CTR` : '0% CTR'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-xl font-bold text-slate-900">{stats.count}</span>
                        <span className="text-[11px] text-slate-500 ml-1">total click{stats.count === 1 ? '' : 's'}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-[#095c7b]">{uniqueClicks}</span>
                        <span className="text-[11px] text-slate-500 ml-1">recipient{uniqueClicks === 1 ? '' : 's'}</span>
                      </div>
                    </div>

                    {/* Interactive Bottom Footer */}
                    {!hasClicks ? (
                      <div className="mt-3 pt-2.5 border-t border-dashed border-slate-200 flex items-center justify-between">
                        <span className="text-[10px] text-slate-400 italic">No clicks recorded</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTriggerSimulate('button_click', btnName);
                          }}
                          disabled={simulating !== null}
                          className="h-6 text-[10px] text-[#095c7b] hover:bg-[#095c7b]/10 gap-1 px-2 cursor-pointer"
                        >
                          <MousePointerClick className="h-3 w-3" aria-hidden="true" /> Test Click
                        </Button>
                      </div>
                    ) : (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                        <span className="text-[#095c7b] font-semibold inline-flex items-center gap-1 group-hover:underline">
                          <Users className="h-3 w-3" aria-hidden="true" />
                          View {uniqueClicks} recipient{uniqueClicks === 1 ? '' : 's'}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[#095c7b] text-[11px] font-semibold group-hover:translate-x-0.5 transition-transform">
                          <span>Inspect</span>
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recipient Deliveries Logs Table */}
      <Card id="recipient-delivery-logs" className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="py-4 px-4 sm:px-6 border-b border-slate-100 space-y-3.5 bg-white">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900">Recipient Delivery Logs</CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-0.5">
                Individual engagement, pixel open timestamps, and button tracking for all campaign dispatches
              </CardDescription>
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              {appliedFilters.selectedCampaignId !== 'all' && (() => {
                const selectedCampObj = campaigns.find(c => c.id === appliedFilters.selectedCampaignId);
                const roleLower = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
                const isFullAdmin = ['admin', 'superadmin', 'super user', 'marketing manager', 'dashback'].includes(roleLower) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
                const canResendSelected = isFullAdmin || Boolean(selectedCampObj?.createdBy && selectedCampObj.createdBy === user?.uid);
                if (!canResendSelected) return null;
                return (
                  <Button
                    size="sm"
                    onClick={() => setResendCampaignId(appliedFilters.selectedCampaignId)}
                    disabled={totalUnopened === 0}
                    className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 text-xs h-8 font-semibold shadow-xs cursor-pointer"
                    title={totalUnopened === 0 ? "All delivered emails have already been opened!" : `Resend campaign email to ${totalUnopened} unopened recipient(s)`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Resend to Unopened ({totalUnopened})
                  </Button>
                );
              })()}

              <Button
                size="sm"
                onClick={exportToCSV}
                disabled={displayedDeliveries.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs h-8 font-semibold shadow-xs cursor-pointer"
                title="Export current delivery list to CSV"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
              </Button>
            </div>
          </div>

          {/* Active Button Filter Notice */}
          {selectedButtonFilter && (
            <div className="flex items-center justify-between bg-[#095c7b]/5 border border-[#095c7b]/25 px-3.5 py-2.5 rounded-lg text-xs text-slate-900">
              <div className="flex items-center gap-2">
                <MousePointerClick className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
                <span>
                  Filtered to recipients who clicked{' '}
                  <strong className="font-semibold text-[#095c7b]">
                    [{cleanButtonLabel(selectedButtonFilter)}]
                  </strong>{' '}
                  ({displayedDeliveries.length} recipient{displayedDeliveries.length === 1 ? '' : 's'})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedButtonModal(selectedButtonFilter);
                    setButtonSearchQuery('');
                  }}
                  className="h-7 text-xs text-[#095c7b] hover:bg-[#095c7b]/10 gap-1 px-2.5 font-semibold cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" /> View Clickers Modal
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedButtonFilter(null)}
                  className="h-7 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 px-2.5 gap-1 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" /> Clear Filter
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1">
            {/* Status Filter Tabs */}
            <div className="flex flex-wrap items-center bg-slate-100/80 p-1 rounded-lg border border-slate-200/80 text-xs gap-1">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === 'all' ? 'bg-[#095c7b] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({filteredDeliveries.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('opened')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === 'opened' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 hover:text-emerald-700'
                }`}
              >
                Opened ({totalOpened})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('unopened')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === 'unopened' ? 'bg-slate-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Didn&apos;t Open ({totalUnopened})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('clicked')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === 'clicked' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-blue-700'
                }`}
              >
                Clicked ({totalClicked})
              </button>
              {totalBounced > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('bounced')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    statusFilter === 'bounced' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-600 hover:text-rose-700'
                  }`}
                >
                  Bounced ({totalBounced})
                </button>
              )}
              {totalUnsubscribed > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('unsubscribed')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    statusFilter === 'unsubscribed' ? 'bg-amber-600 text-white shadow-2xs' : 'text-slate-600 hover:text-amber-700'
                  }`}
                >
                  Opted Out ({totalUnsubscribed})
                </button>
              )}
            </div>

            {/* Quick Search */}
            <div className="flex items-center gap-2 w-full lg:w-auto">
              <div className="relative w-full lg:w-72">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
                <Input
                  type="text"
                  placeholder="Search recipient, email, client..."
                  value={draftTableSearch.searchTerm}
                  onChange={(e) => updateTableSearchDraft('searchTerm', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyTableSearch())}
                  className="h-8 pl-8 pr-7 text-xs w-full bg-slate-50/70 focus-visible:bg-white border-slate-200/90"
                />
                {draftTableSearch.searchTerm && (
                  <button
                    type="button"
                    onClick={() => updateTableSearchDraft('searchTerm', '')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <ApplyFiltersButton
                onApply={() => applyTableSearch()}
                hasUnappliedFilters={hasUnappliedTableSearch}
                size="sm"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : displayedDeliveries.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground p-6 text-sm italic">
              {deliveries.length === 0 
                ? "No delivery records compiled. Please execute an active campaign scheduler to display outputs."
                : appliedTableSearch.searchTerm
                ? `No delivery records found matching "${appliedTableSearch.searchTerm}".`
                : statusFilter !== 'all'
                ? `No delivery records found with status "${statusFilter}". Try selecting "All".`
                : "No delivery records found matching the selected campaign filter."}
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left border-collapse table-auto lg:table-fixed text-xs">
                <thead>
                  <tr className="bg-slate-50/90 border-b text-[10px] font-bold uppercase tracking-wider text-slate-500 select-none">
                    <th className="py-2.5 px-3 lg:w-[21%] min-w-[150px]">Recipient</th>
                    <th className="py-2.5 px-2 lg:w-[13%] min-w-[90px]">Client</th>
                    <th className="py-2.5 px-2 lg:w-[11%] min-w-[80px]">Dispatched</th>
                    <th className="py-2.5 px-2 text-center lg:w-[8%] min-w-[70px]">Status</th>
                    <th className="py-2.5 px-2 text-center lg:w-[13%] min-w-[95px]">Open Status</th>
                    <th className="py-2.5 px-2 text-center lg:w-[18%] min-w-[130px]">Clicks &amp; Actions</th>
                    <th className="py-2.5 px-2 text-center lg:w-[8%] min-w-[65px]">Opt-Out</th>
                    <th className="py-2.5 px-2 text-center lg:w-[8%] min-w-[60px]">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-xs">
                  {paginatedDeliveries.map(d => {
                    const hasOpened = d.openedAt && d.openedAt.length > 0;
                    const hasClicked = (d.clickedAt && d.clickedAt.length > 0) || (d.clickEvents && d.clickEvents.length > 0) || !!d.lastClickedAt;

                    return (
                      <tr key={d.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* 1. Recipient Detail */}
                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span 
                                className="font-semibold text-slate-900 truncate max-w-[160px] block" 
                                title={d.leadName || d.companyName || 'Recipient'}
                              >
                                {d.leadName || d.companyName || 'Recipient'}
                              </span>
                              {((d.waveNumber && d.waveNumber > 1) || d.isResend) && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[8.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                  W{d.waveNumber || 2}
                                </span>
                              )}
                            </div>
                            <span 
                              className="text-[11px] text-muted-foreground truncate max-w-[170px] block" 
                              title={d.leadEmail}
                            >
                              {d.leadEmail}
                            </span>
                          </div>
                        </td>

                        {/* 2. Client */}
                        <td className="py-2.5 px-2 align-middle">
                          {d.companyName ? (
                            <span 
                              className="text-slate-700 font-medium truncate max-w-[120px] block" 
                              title={d.companyName}
                            >
                              {d.companyName}
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* 3. Dispatched */}
                        <td className="py-2.5 px-2 align-middle font-mono">
                          {(() => {
                            const { date, time } = formatDateTimeParts(d.sentAt);
                            return (
                              <div className="flex flex-col text-[11px] leading-tight" title={formatExactDateTime(d.sentAt)}>
                                <span className="text-slate-700 font-medium">{date}</span>
                                <span className="text-slate-400 text-[10px]">{time}</span>
                              </div>
                            );
                          })()}
                        </td>

                        {/* 4. Status */}
                        <td className="py-2.5 px-2 text-center align-middle whitespace-nowrap">
                          <span className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                            d.status === 'opened' || (d.openedAt && d.openedAt.length > 0)
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : d.status === 'delivered'
                              ? 'bg-teal-50 text-teal-700 border border-teal-200'
                              : d.status === 'bounced'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                          }`}>
                            {d.status}
                          </span>
                        </td>

                        {/* 5. Open Status */}
                        <td className="py-2.5 px-2 text-center align-middle">
                          {hasOpened ? (
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold border border-emerald-200 text-[9.5px]">
                                <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                                {d.openedAt?.length || 1} Open{(d.openedAt?.length || 1) === 1 ? '' : 's'}
                              </span>
                              {d.openedAt && d.openedAt.length > 0 && (
                                <div className="flex flex-col items-center text-[9.5px] font-mono text-slate-600 leading-tight mt-0.5">
                                  <span 
                                    className="inline-flex items-center gap-0.5" 
                                    title={`Latest open: ${formatExactDateTime(d.openedAt[d.openedAt.length - 1])}`}
                                  >
                                    <Clock className="h-2 w-2 text-emerald-600 shrink-0" />
                                    {formatDateTimeParts(d.openedAt[d.openedAt.length - 1]).time}
                                  </span>
                                  {d.openedAt.length > 1 && (
                                    <span 
                                      className="text-[8.5px] text-slate-400" 
                                      title={`1st open: ${formatExactDateTime(d.openedAt[0])}`}
                                    >
                                      1st: {formatDateTimeParts(d.openedAt[0]).time}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : d.status === 'bounced' ? (
                            <span className="inline-flex items-center gap-1 text-rose-600 font-semibold text-[9.5px] bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                              Bounced
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-slate-50 text-slate-500 px-2 py-0.5 rounded-full text-[9.5px] font-medium border border-slate-200">
                              <EyeOff className="h-2.5 w-2.5 text-slate-400" /> Unopened
                            </span>
                          )}
                        </td>

                        {/* 6. Clicks & Actions */}
                        <td className="py-2.5 px-2 text-center align-middle">
                          {hasClicked ? (
                            <div className="flex flex-col items-center gap-1">
                              <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-bold border border-blue-200 text-[9.5px]">
                                <MousePointerClick className="h-2.5 w-2.5 text-blue-600 shrink-0" />
                                {(d.clickEvents?.length || d.clickedAt?.length || 1)} Click{(d.clickEvents?.length || d.clickedAt?.length || 1) === 1 ? '' : 's'}
                              </span>
                              {(() => {
                                const events = d.clickEvents || [];
                                const buttons = d.clickedButtons || (d.lastClickedButton ? [d.lastClickedButton] : []);
                                const firstEvent = events[0];
                                const rawLabel = firstEvent?.button || buttons[0] || 'Action Link';
                                const displayLabel = cleanButtonLabel(rawLabel);
                                const clickTime = firstEvent?.timestamp || d.lastClickedAt || d.clickedAt?.[0];
                                const extraCount = Math.max(0, (events.length || buttons.length || (d.clickedAt?.length ?? 1)) - 1);

                                return (
                                  <div className="flex flex-col items-center w-full max-w-[140px]">
                                    <div 
                                      className="bg-blue-50/60 px-1.5 py-0.5 rounded border border-blue-100 w-full text-center"
                                      title={`Clicked: ${displayLabel} ${firstEvent?.url ? `(${firstEvent.url})` : ''}`}
                                    >
                                      <span className="text-[#095c7b] font-semibold text-[9.5px] truncate max-w-full block">
                                        {displayLabel}
                                      </span>
                                      {clickTime && (
                                        <span className="text-[8.5px] font-mono text-slate-500 leading-tight block">
                                          {formatDateTimeParts(clickTime).time}
                                        </span>
                                      )}
                                    </div>
                                    {extraCount > 0 && (
                                      <span className="text-[8.5px] text-blue-600 font-medium mt-0.5">
                                        +{extraCount} more
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* 7. Opt-Out */}
                        <td className="py-2.5 px-2 text-center align-middle">
                          {d.unsubscribedAt ? (
                            <div 
                              className="flex flex-col items-center gap-0.5" 
                              title={`Unsubscribed at ${formatExactDateTime(d.unsubscribedAt)}`}
                            >
                              <span className="inline-flex items-center gap-0.5 bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded font-bold border border-amber-200 uppercase text-[8.5px]">
                                <ShieldAlert className="h-2.5 w-2.5 text-amber-600 shrink-0" /> Opt-Out
                              </span>
                              <span className="text-[9px] text-slate-400 font-mono leading-tight">
                                {formatDateTimeParts(d.unsubscribedAt).date}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* 8. Audit */}
                        <td className="py-2.5 px-2 text-center align-middle">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedAuditDelivery(d)}
                            className="h-6 px-2 text-[10px] font-medium gap-1 text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/10 border-slate-200 shadow-none transition-colors"
                            title="View complete engagement audit trail"
                          >
                            <History className="h-3 w-3 text-slate-500" />
                            Audit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>

        {/* Pagination Controls */}
        {!loading && displayedDeliveries.length > 0 && (
          <div className="py-3 px-4 border-t flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50/40 text-xs text-slate-600">
            <div className="text-[11px] text-muted-foreground">
              Showing <span className="font-semibold text-slate-800">{(currentPage - 1) * pageSize + 1}</span> to{' '}
              <span className="font-semibold text-slate-800">
                {Math.min(currentPage * pageSize, displayedDeliveries.length).toLocaleString()}
              </span>{' '}
              of <span className="font-semibold text-slate-800">{displayedDeliveries.length.toLocaleString()}</span> records
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">Per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="h-7 px-2 bg-white border border-slate-200 rounded text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage === 1}
                  className="h-7 w-7 p-0 text-slate-600 disabled:opacity-40"
                  title="First page"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="h-7 w-7 p-0 text-slate-600 disabled:opacity-40"
                  title="Previous page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>

                <span className="px-2 text-[11px] font-medium text-slate-700 whitespace-nowrap">
                  Page {currentPage} of {totalPages}
                </span>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="h-7 w-7 p-0 text-slate-600 disabled:opacity-40"
                  title="Next page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage === totalPages}
                  className="h-7 w-7 p-0 text-slate-600 disabled:opacity-40"
                  title="Last page"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Recipient Engagement Audit Dialog */}
      <Dialog open={!!selectedAuditDelivery} onOpenChange={(open) => !open && setSelectedAuditDelivery(null)}>
        <DialogContent className="sm:max-w-[560px] p-0 overflow-hidden bg-white border-slate-200 rounded-xl shadow-xl">
          <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800">
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-white">
              <div className="h-7 w-7 rounded-lg bg-[#095c7b] text-white flex items-center justify-center shrink-0">
                <History className="h-4 w-4" aria-hidden="true" />
              </div>
              Recipient Engagement Audit Trail
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300 mt-1">
              Complete chronological dispatch, open, and button click timeline for {selectedAuditDelivery?.leadName || selectedAuditDelivery?.leadEmail}
            </DialogDescription>
          </DialogHeader>

          {selectedAuditDelivery && (
            <div className="space-y-4 px-6 py-4 text-xs">
              {/* Recipient summary card */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Recipient</span>
                  <span className="font-bold text-slate-900 mt-0.5 block">{selectedAuditDelivery.leadName || 'Contact'}</span>
                  <span className="text-[11px] text-slate-500 block">{selectedAuditDelivery.leadEmail}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Client / Franchisee</span>
                  <span className="font-semibold text-slate-800 mt-0.5 block">{selectedAuditDelivery.companyName || '-'}</span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">Campaign: {selectedAuditDelivery.campaignId || 'General'}</span>
                </div>
              </div>

              {/* Chronological Event Timeline */}
              <div className="space-y-3 pl-2 border-l-2 border-slate-200 ml-3">
                {/* 1. Dispatch event */}
                <div className="relative pl-6">
                  <div className="absolute -left-[19px] top-0.5 w-7 h-7 rounded-full bg-blue-100 border-2 border-blue-600 flex items-center justify-center">
                    <Send className="h-3.5 w-3.5 text-blue-700" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-800">Email Dispatched</span>
                    <span className="text-[10px] font-mono text-slate-500 block">
                      {formatExactDateTime(selectedAuditDelivery.sentAt)}
                    </span>
                    <span className="text-[11px] text-slate-600 mt-0.5 block">
                      Status: <strong className="capitalize">{selectedAuditDelivery.status}</strong>
                    </span>
                  </div>
                </div>

                {/* 2. Open events */}
                <div className="relative pl-6">
                  <div className={`absolute -left-[19px] top-0.5 w-7 h-7 rounded-full flex items-center justify-center border-2 ${
                    selectedAuditDelivery.openedAt && selectedAuditDelivery.openedAt.length > 0
                      ? 'bg-emerald-100 border-emerald-600'
                      : 'bg-slate-100 border-slate-300'
                  }`}>
                    {selectedAuditDelivery.openedAt && selectedAuditDelivery.openedAt.length > 0 ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </div>
                  <div>
                    <span className="font-bold text-slate-800">
                      {selectedAuditDelivery.openedAt && selectedAuditDelivery.openedAt.length > 0
                        ? `Email Opened (${selectedAuditDelivery.openedAt.length} time${selectedAuditDelivery.openedAt.length === 1 ? '' : 's'})`
                        : "Email Not Opened Yet"}
                    </span>
                    {selectedAuditDelivery.openedAt && selectedAuditDelivery.openedAt.length > 0 ? (
                      <div className="space-y-1 mt-1">
                        {selectedAuditDelivery.openedAt.map((timestamp, idx) => (
                          <div key={idx} className="flex items-center gap-2 text-[11px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 font-mono">
                            <Clock className="h-3 w-3 text-emerald-600 shrink-0" />
                            <span>Open #{idx + 1}: <strong>{formatExactDateTime(timestamp)}</strong></span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground block mt-0.5">
                        Tracking pixel has not been loaded by recipient email client.
                      </span>
                    )}
                  </div>
                </div>

                {/* 3. Click events */}
                <div className="relative pl-6">
                  <div className={`absolute -left-[19px] top-0.5 w-7 h-7 rounded-full flex items-center justify-center border-2 ${
                    (selectedAuditDelivery.clickEvents && selectedAuditDelivery.clickEvents.length > 0) ||
                    (selectedAuditDelivery.clickedAt && selectedAuditDelivery.clickedAt.length > 0)
                      ? 'bg-blue-100 border-blue-600'
                      : 'bg-slate-100 border-slate-300'
                  }`}>
                    <MousePointerClick className={`h-3.5 w-3.5 ${
                      (selectedAuditDelivery.clickEvents && selectedAuditDelivery.clickEvents.length > 0) ||
                      (selectedAuditDelivery.clickedAt && selectedAuditDelivery.clickedAt.length > 0)
                        ? 'text-blue-700'
                        : 'text-slate-400'
                    }`} />
                  </div>
                  <div>
                    <span className="font-bold text-slate-800">
                      {(selectedAuditDelivery.clickEvents && selectedAuditDelivery.clickEvents.length > 0) ||
                      (selectedAuditDelivery.clickedAt && selectedAuditDelivery.clickedAt.length > 0)
                        ? 'Action Button Clicks'
                        : 'No Button Clicks Recorded'}
                    </span>

                    {selectedAuditDelivery.clickEvents && selectedAuditDelivery.clickEvents.length > 0 ? (
                      <div className="space-y-1.5 mt-1.5">
                        {selectedAuditDelivery.clickEvents.map((evt, idx) => (
                          <div key={idx} className="bg-blue-50/70 p-2 rounded border border-blue-200">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#095c7b] text-[11px]">
                                [{evt.button || 'Action Button'}]
                              </span>
                              <span className="text-[10px] font-mono font-semibold text-slate-600">
                                {formatExactDateTime(evt.timestamp)}
                              </span>
                            </div>
                            {evt.url && (
                              <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                                Target: {evt.url}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : selectedAuditDelivery.clickedAt && selectedAuditDelivery.clickedAt.length > 0 ? (
                      <div className="space-y-1.5 mt-1.5">
                        {selectedAuditDelivery.clickedAt.map((time, idx) => {
                          const btn = selectedAuditDelivery.clickedButtons?.[idx] || selectedAuditDelivery.lastClickedButton || 'Action Button / Link';
                          return (
                            <div key={idx} className="bg-blue-50/70 p-2 rounded border border-blue-200">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-[#095c7b] text-[11px]">
                                  [{btn}]
                                </span>
                                <span className="text-[10px] font-mono font-semibold text-slate-600">
                                  {formatExactDateTime(time)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground block mt-0.5">
                        Recipient has not clicked any CTA or links in this email.
                      </span>
                    )}
                  </div>
                </div>

                {/* 4. Opt-Out event if any */}
                {selectedAuditDelivery.unsubscribedAt && (
                  <div className="relative pl-6">
                    <div className="absolute -left-[19px] top-0.5 w-7 h-7 rounded-full bg-amber-100 border-2 border-amber-600 flex items-center justify-center">
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
                    </div>
                    <div>
                      <span className="font-bold text-amber-800">Unsubscribe Triggered</span>
                      <span className="text-[10px] font-mono text-slate-500 block">
                        {formatExactDateTime(selectedAuditDelivery.unsubscribedAt)}
                      </span>
                      <span className="text-[11px] text-amber-700 mt-0.5 block">
                        Recipient has opted out of future promotional communications.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between">
            {returnToButtonModal ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const btn = returnToButtonModal;
                  setSelectedAuditDelivery(null);
                  setReturnToButtonModal(null);
                  setSelectedButtonModal(btn);
                }}
                className="gap-1.5 text-xs text-[#095c7b] border-slate-200 bg-white cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Button Clickers
              </Button>
            ) : <div />}
            <Button 
              size="sm" 
              variant="outline" 
              className="bg-white border-slate-200 text-xs cursor-pointer"
              onClick={() => {
                setSelectedAuditDelivery(null);
                setReturnToButtonModal(null);
              }}
            >
              Close Audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Button Clickers Inspection Dialog */}
      <Dialog open={!!selectedButtonModal} onOpenChange={(open) => !open && setSelectedButtonModal(null)}>
        <DialogContent className="sm:max-w-[740px] max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white border-slate-200 rounded-xl shadow-xl">
          {selectedButtonModal && buttonStatsMap[selectedButtonModal] && (() => {
            const currentStat = buttonStatsMap[selectedButtonModal];
            const cleanName = cleanButtonLabel(currentStat.rawName);
            const filteredRecipients = currentStat.recipients.filter(r => {
              if (!buttonSearchQuery.trim()) return true;
              const q = buttonSearchQuery.toLowerCase().trim();
              return (
                (r.leadName && r.leadName.toLowerCase().includes(q)) ||
                (r.leadEmail && r.leadEmail.toLowerCase().includes(q)) ||
                (r.companyName && r.companyName.toLowerCase().includes(q))
              );
            });

            return (
              <>
                <DialogHeader className="p-5 pb-4 border-b border-slate-800 shrink-0 bg-slate-900 text-white">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[#095c7b] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                        <MousePointerClick className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <DialogTitle className="text-base font-bold text-white flex items-center gap-2 flex-wrap">
                          <span>[{cleanName}]</span>
                          <span className="text-xs font-semibold px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 rounded-full border border-emerald-400/30">
                            {currentStat.uniqueRecipients.size} Recipient{currentStat.uniqueRecipients.size === 1 ? '' : 's'} Clicked
                          </span>
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-300 mt-0.5">
                          Recipients who clicked this interactive button in outbound emails
                        </DialogDescription>
                      </div>
                    </div>
                  </div>

                  {/* Summary Metric Chips */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700/80">
                      <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">Total Clicks</span>
                      <span className="text-base font-bold text-white tabular-nums">{currentStat.count}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700/80">
                      <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">Unique Clickers</span>
                      <span className="text-base font-bold text-white tabular-nums">{currentStat.uniqueRecipients.size}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700/80">
                      <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">Click-Through Rate</span>
                      <span className="text-base font-bold text-emerald-400 tabular-nums">
                        {totalDelivered > 0 ? ((currentStat.uniqueRecipients.size / totalDelivered) * 100).toFixed(1) : '0.0'}%
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700/80">
                      <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">Last Clicked</span>
                      <span className="text-xs font-semibold text-slate-200 font-mono block truncate mt-0.5" title={formatExactDateTime(currentStat.lastClickedAt)}>
                        {currentStat.lastClickedAt 
                          ? new Date(currentStat.lastClickedAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) 
                          : 'Never'}
                      </span>
                    </div>
                  </div>
                </DialogHeader>

                {/* Search & Export Toolbar */}
                <div className="p-3.5 border-b bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                    <Input
                      type="text"
                      placeholder="Search clickers by name, email, company..."
                      value={buttonSearchQuery}
                      onChange={(e) => setButtonSearchQuery(e.target.value)}
                      className="h-8 pl-8 pr-3 text-xs w-full bg-slate-50 border-slate-200"
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => exportButtonClickersToCSV(currentStat)}
                      disabled={currentStat.recipients.length === 0}
                      className="h-8 text-xs gap-1.5 text-slate-700 hover:text-[#095c7b] border-slate-200 shadow-2xs"
                      title="Export this button's recipient clickers to CSV"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </Button>
                  </div>
                </div>

                {/* Recipient List Body */}
                <div className="flex-1 overflow-y-auto min-h-[220px] max-h-[380px] p-0">
                  {currentStat.recipients.length === 0 ? (
                    <div className="py-12 text-center text-muted-foreground text-xs italic px-4">
                      No recipients have clicked this button yet.
                      <div className="mt-3">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            handleTriggerSimulate('button_click', currentStat.rawName);
                          }}
                          disabled={simulating !== null}
                          className="h-7 text-xs gap-1 text-[#095c7b]"
                        >
                          <MousePointerClick className="h-3 w-3" /> Test Click Simulation
                        </Button>
                      </div>
                    </div>
                  ) : filteredRecipients.length === 0 ? (
                    <div className="py-12 text-center text-muted-foreground text-xs italic px-4">
                      No clickers found matching "{buttonSearchQuery}".
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50/90 sticky top-0 z-10 border-b text-[10px] uppercase font-bold text-slate-500">
                        <tr>
                          <th className="py-2.5 px-3">Recipient</th>
                          <th className="py-2.5 px-3">Company / Client</th>
                          <th className="py-2.5 px-2 text-center">Clicks</th>
                          <th className="py-2.5 px-3">Last Clicked</th>
                          <th className="py-2.5 px-2 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRecipients.map((rec) => {
                          const isCopied = copiedEmail === rec.leadEmail;
                          const hasMultipleClicks = rec.clickCount > 1;

                          return (
                            <tr key={rec.deliveryId} className="hover:bg-slate-50/80 transition-colors">
                              {/* Recipient */}
                              <td className="py-2.5 px-3 align-middle">
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-slate-900 truncate max-w-[180px] block">
                                      {rec.leadName || rec.companyName || 'Contact'}
                                    </span>
                                    {((rec.waveNumber && rec.waveNumber > 1) || rec.isResend) && (
                                      <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[8.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                        W{rec.waveNumber || 2}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    <span className="text-[11px] text-muted-foreground truncate max-w-[190px] block" title={rec.leadEmail}>
                                      {rec.leadEmail}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyEmail(rec.leadEmail)}
                                      className="text-slate-400 hover:text-slate-700 transition-colors p-0.5 rounded hover:bg-slate-100"
                                      title="Copy email address"
                                    >
                                      {isCopied ? (
                                        <Check className="h-3 w-3 text-emerald-600" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </td>

                              {/* Company */}
                              <td className="py-2.5 px-3 align-middle">
                                <span className="text-slate-700 font-medium truncate max-w-[140px] block" title={rec.companyName || ''}>
                                  {rec.companyName || '-'}
                                </span>
                              </td>

                              {/* Clicks */}
                              <td className="py-2.5 px-2 text-center align-middle whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-bold border border-blue-200 text-[10px]">
                                  <MousePointerClick className="h-2.5 w-2.5 text-blue-600 shrink-0" />
                                  {rec.clickCount} click{rec.clickCount === 1 ? '' : 's'}
                                </span>
                              </td>

                              {/* Last Clicked */}
                              <td className="py-2.5 px-3 align-middle font-mono text-[11px] text-slate-700">
                                <div className="flex flex-col leading-tight" title={formatExactDateTime(rec.lastClickedAt)}>
                                  <span className="font-medium text-slate-800">{formatDateTimeParts(rec.lastClickedAt).date}</span>
                                  <span className="text-[10px] text-slate-400">{formatDateTimeParts(rec.lastClickedAt).time}</span>
                                </div>
                                {hasMultipleClicks && (
                                  <span className="text-[9px] text-blue-600 font-sans block mt-0.5 font-medium">
                                    {rec.timestamps.length} registered click timestamps
                                  </span>
                                )}
                              </td>

                              {/* Actions */}
                              <td className="py-2.5 px-2 text-center align-middle whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleOpenAuditFromButtonModal(rec.delivery, currentStat.rawName)}
                                    className="h-6 px-2 text-[10px] text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/10 border-slate-200 gap-1 shadow-none"
                                    title="View complete engagement audit trail"
                                  >
                                    <History className="h-3 w-3 text-slate-500" />
                                    Audit
                                  </Button>
                                  {rec.leadId && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      asChild
                                      className="h-6 w-6 p-0 text-slate-400 hover:text-[#095c7b]"
                                      title="Open Lead Profile"
                                    >
                                      <a href={`/leads/${rec.leadId}`} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Dialog Footer with Filter Table & Close */}
                <DialogFooter className="p-3 px-5 border-t bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedButtonFilter(currentStat.rawName);
                        setSelectedButtonModal(null);
                        const el = document.getElementById('recipient-delivery-logs');
                        if (el) {
                          el.scrollIntoView({ behavior: 'smooth' });
                        }
                        toast({
                          title: 'Delivery Logs Filtered',
                          description: `Showing recipients who clicked [${cleanName}].`
                        });
                      }}
                      disabled={currentStat.recipients.length === 0}
                      className="text-xs h-8 gap-1.5 text-slate-700 hover:text-slate-900 border-slate-300 bg-white"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#095c7b]" />
                      Filter Delivery Table Below
                    </Button>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedButtonModal(null)}
                    className="text-xs h-8 px-4"
                  >
                    Close
                  </Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Resend to Unopened Dialog */}
      {resendCampaignId && (
        <ResendUnopenedDialog
          isOpen={!!resendCampaignId}
          onClose={() => setResendCampaignId(null)}
          campaignId={resendCampaignId}
          onResendSuccess={() => {
            fetchAnalyticsData();
          }}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
