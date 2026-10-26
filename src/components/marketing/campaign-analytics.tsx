'use client';

import { useState, useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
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
  Search, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar } from 'recharts';
import { ResendUnopenedDialog } from '@/components/marketing/resend-unopened-dialog';

interface ClickEvent {
  url: string;
  button?: string;
  timestamp: string;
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
  metrics?: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    bounced: number;
    unsubscribed: number;
  };
}

export function CampaignAnalytics() {
  const [deliveries, setDeliveries] = useState<DeliveryLog[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('all');
  const [selectedCompany, setSelectedCompany] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'opened' | 'unopened' | 'clicked' | 'bounced' | 'unsubscribed'>('all');
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState<string | null>(null);
  const [selectedAuditDelivery, setSelectedAuditDelivery] = useState<DeliveryLog | null>(null);
  const [resendCampaignId, setResendCampaignId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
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
      .replace(/&quot;/g, '"');
    cleaned = cleaned.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    return cleaned || 'Action Button';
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
          nurtureJourneyIds: Array.isArray(data.nurtureJourneyIds) ? data.nurtureJourneyIds : []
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
  if (selectedCampaignId !== 'all') {
    const selectedCamp = campaigns.find(c => c.id === selectedCampaignId);
    const targetCampaignIds = new Set<string>([selectedCampaignId]);

    if (selectedCamp) {
      if (selectedCamp.nurtureJourneyIds && selectedCamp.nurtureJourneyIds.length > 0) {
        selectedCamp.nurtureJourneyIds.forEach(id => targetCampaignIds.add(id));
      }
      if (selectedCamp.type === 'journey') {
        campaigns.forEach(c => {
          if (c.nurtureJourneyIds?.includes(selectedCampaignId)) {
            targetCampaignIds.add(c.id);
          }
        });
      }
    }

    filteredDeliveries = filteredDeliveries.filter(d => targetCampaignIds.has(d.campaignId));
  }
  if (selectedCompany !== 'all') {
    filteredDeliveries = filteredDeliveries.filter(d => d.companyName === selectedCompany);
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

  // Filtered deliveries for table view based on status filter and search term
  const displayedDeliveries = filteredDeliveries.filter(d => {
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      const matchesSearch = 
        (d.leadName && d.leadName.toLowerCase().includes(q)) ||
        (d.leadEmail && d.leadEmail.toLowerCase().includes(q)) ||
        (d.companyName && d.companyName.toLowerCase().includes(q));
      if (!matchesSearch) return false;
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
  }, [statusFilter, selectedCampaignId, selectedCompany, searchTerm, pageSize]);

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

  // Extract button-specific statistics across filtered deliveries
  const buttonStatsMap: Record<string, { count: number; uniqueRecipients: Set<string>; lastClickedAt: string }> = {};

  filteredDeliveries.forEach(d => {
    if (d.clickEvents && d.clickEvents.length > 0) {
      d.clickEvents.forEach(evt => {
        const btn = evt.button || 'Action Button';
        if (!buttonStatsMap[btn]) {
          buttonStatsMap[btn] = { count: 0, uniqueRecipients: new Set(), lastClickedAt: evt.timestamp };
        }
        buttonStatsMap[btn].count += 1;
        buttonStatsMap[btn].uniqueRecipients.add(d.leadEmail || d.id);
        if (new Date(evt.timestamp) > new Date(buttonStatsMap[btn].lastClickedAt)) {
          buttonStatsMap[btn].lastClickedAt = evt.timestamp;
        }
      });
    } else if (d.clickedButtons && d.clickedButtons.length > 0) {
      d.clickedButtons.forEach(btn => {
        if (!buttonStatsMap[btn]) {
          buttonStatsMap[btn] = { count: 0, uniqueRecipients: new Set(), lastClickedAt: d.lastClickedAt || d.sentAt };
        }
        buttonStatsMap[btn].count += 1;
        buttonStatsMap[btn].uniqueRecipients.add(d.leadEmail || d.id);
      });
    } else if (d.lastClickedButton) {
      const btn = d.lastClickedButton;
      if (!buttonStatsMap[btn]) {
        buttonStatsMap[btn] = { count: 0, uniqueRecipients: new Set(), lastClickedAt: d.lastClickedAt || d.sentAt };
      }
      buttonStatsMap[btn].count += d.clickedAt?.length || 1;
      buttonStatsMap[btn].uniqueRecipients.add(d.leadEmail || d.id);
    } else if (d.clickedAt && d.clickedAt.length > 0) {
      // Historical records tracked prior to button name tagging
      const btn = 'Action Button / Link';
      if (!buttonStatsMap[btn]) {
        buttonStatsMap[btn] = { count: 0, uniqueRecipients: new Set(), lastClickedAt: d.lastClickedAt || d.clickedAt[d.clickedAt.length - 1] || d.sentAt };
      }
      buttonStatsMap[btn].count += d.clickedAt.length;
      buttonStatsMap[btn].uniqueRecipients.add(d.leadEmail || d.id);
    }
  });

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

  return (
    <div className="space-y-6">
      {/* Real-time Simulator Panel */}
      <Card className="border border-blue-200 bg-blue-50/50">
        <CardHeader className="py-3 px-4 flex flex-row items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-5 w-5 text-blue-600" />
            <div>
              <CardTitle className="text-sm font-semibold text-blue-800">Outbound Campaign Validation Simulator</CardTitle>
              <CardDescription className="text-[10px] text-blue-600">Simulate recipient reactions to test real-time analytics and opt-out suppressions instantly</CardDescription>
            </div>
          </div>
          <Button 
            size="sm" 
            variant="outline" 
            onClick={fetchAnalyticsData} 
            className="h-8 bg-white border-blue-200 text-blue-700 hover:bg-blue-100/50 gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Data
          </Button>
        </CardHeader>
        <CardContent className="py-2.5 px-4 flex flex-wrap gap-2.5 items-center">
          <Button
            size="sm"
            onClick={() => handleTriggerSimulate('open')}
            disabled={simulating !== null || deliveries.length === 0}
            className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5 text-xs h-8 shadow-xs"
          >
            {simulating === 'open' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MailOpen className="h-3.5 w-3.5" />}
            Simulate Email Open
          </Button>

          <Button
            size="sm"
            onClick={() => handleTriggerSimulate('button_click', Object.keys(buttonStatsMap)[0] || 'Action Button')}
            disabled={simulating !== null || deliveries.length === 0}
            className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 text-xs h-8 shadow-xs font-semibold"
            title="Simulate recipient clicking an action button inside the email template"
          >
            {simulating === 'button_click' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MousePointerClick className="h-3.5 w-3.5 text-emerald-300" />}
            ⚡ Simulate Button Click
          </Button>
          
          <Button
            size="sm"
            onClick={() => handleTriggerSimulate('click', 'Generic Link')}
            disabled={simulating !== null || deliveries.length === 0}
            className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1 text-xs h-8"
          >
            {simulating === 'click' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MousePointerClick className="h-3.5 w-3.5" />}
            Simulate Generic Link Click
          </Button>

          <Button
            size="sm"
            onClick={() => handleTriggerSimulate('unsubscribe')}
            disabled={simulating !== null || deliveries.length === 0}
            className="bg-amber-600 hover:bg-amber-700 text-white gap-1 text-xs h-8"
          >
            {simulating === 'unsubscribe' ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserMinus className="h-3.5 w-3.5" />}
            Simulate Unsubscribe Click
          </Button>
        </CardContent>
      </Card>

      {/* Campaign Selector / Filter Card */}
      <Card>
        <CardContent className="py-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">Campaign Analytics Filtering</h3>
            <p className="text-xs text-muted-foreground">Filter dispatch statistics and engagement logs by campaign</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
            <div className="w-full sm:w-64">
              <Select value={selectedCampaignId} onValueChange={setSelectedCampaignId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="All Campaigns & Journeys" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Campaigns & Journeys</SelectItem>
                  {campaigns.map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-64">
              <Select value={selectedCompany} onValueChange={setSelectedCompany}>
                <SelectTrigger className="w-full">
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
          </div>
        </CardContent>
      </Card>

      {/* Aggregate Statistics */}
      {loading ? (
        <div className="flex h-20 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card className="bg-card shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Dispatched</span>
              <span className="text-2xl font-bold text-slate-800">{totalSent}</span>
              <span className="text-[10px] text-muted-foreground block">{totalDelivered} delivered</span>
            </CardContent>
          </Card>
          
          <Card className="bg-card border-l-4 border-emerald-500 shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-emerald-600 block mb-1">Opened</span>
              <span className="text-2xl font-bold text-emerald-700">{openRate}%</span>
              <span className="text-[10px] text-emerald-600 font-medium block">{totalOpened} opened</span>
            </CardContent>
          </Card>

          <Card className="bg-card border-l-4 border-slate-400 bg-slate-50/50 shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Didn't Open</span>
              <span className="text-2xl font-bold text-slate-700">{unopenedRate}%</span>
              <span className="text-[10px] text-slate-500 font-medium block">{totalUnopened} unopened</span>
            </CardContent>
          </Card>

          <Card className="bg-card border-l-4 border-blue-500 shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-blue-600 block mb-1">Click-Through (CTR)</span>
              <span className="text-2xl font-bold text-blue-700">{clickRate}%</span>
              <span className="text-[10px] text-blue-600 font-medium block">{totalClicked} clicks</span>
            </CardContent>
          </Card>

          <Card className="bg-card border-l-4 border-destructive shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-destructive block mb-1">Bounce Rate</span>
              <span className="text-2xl font-bold text-destructive">{bounceRate}%</span>
              <span className="text-[10px] text-destructive/80 font-medium block">{totalBounced} bounces</span>
            </CardContent>
          </Card>

          <Card className="bg-card border-l-4 border-amber-500 shadow-xs">
            <CardContent className="pt-4 pb-3 text-center">
              <span className="text-[10px] uppercase font-bold text-amber-600 block mb-1">Unsubscribe Rate</span>
              <span className="text-2xl font-bold text-amber-700">{unsubscribeRate}%</span>
              <span className="text-[10px] text-amber-600 font-medium block">{totalUnsubscribed} opted out</span>
            </CardContent>
          </Card>
        </div>
      )}

      {/* High-Fidelity Charts Row */}
      {!loading && filteredDeliveries.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Recharts Area: Engagement Over Time */}
          <Card className="lg:col-span-2 bg-card">
            <CardHeader className="py-4 px-6 border-b">
              <CardTitle className="text-sm font-semibold text-slate-800">Outbound Engagement & Deliveries Timeline</CardTitle>
            </CardHeader>
            <CardContent className="pt-6 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={getTimelineData()} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorOpens" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorClicks" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Area type="monotone" dataKey="Opens" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorOpens)" />
                  <Area type="monotone" dataKey="Clicks" stroke="#3b82f6" strokeWidth={2} fillOpacity={1} fill="url(#colorClicks)" />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Recharts Bar: Metrics breakdown */}
          <Card className="lg:col-span-1 bg-card">
            <CardHeader className="py-4 px-6 border-b">
              <CardTitle className="text-sm font-semibold text-slate-800">Dispatch Status Overview</CardTitle>
            </CardHeader>
            <CardContent className="pt-6 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={getOverviewData()} layout="vertical" margin={{ top: 0, right: 10, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" fontSize={10} tickLine={false} stroke="#94a3b8" />
                  <YAxis dataKey="name" type="category" fontSize={10} tickLine={false} stroke="#94a3b8" width={65} />
                  <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tracked Action Buttons & Click Engagement Card */}
      {!loading && filteredDeliveries.length > 0 && Object.keys(buttonStatsMap).length > 0 && (
        <Card className="bg-card border-t-2 border-t-[#095c7b] shadow-xs">
          <CardHeader className="py-3.5 px-6 border-b flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <MousePointerClick className="h-4 w-4 text-[#095c7b]" />
                Email Template Action Buttons &amp; Click Analytics
              </CardTitle>
              <CardDescription className="text-xs">
                Real-time engagement tracking for interactive buttons embedded in your email templates
              </CardDescription>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
              {Object.keys(buttonStatsMap).length} Button{Object.keys(buttonStatsMap).length === 1 ? '' : 's'} Tracked
            </span>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(buttonStatsMap).map(([btnName, stats]) => {
                const uniqueClicks = stats.uniqueRecipients.size;
                const btnCtr = totalDelivered > 0 ? ((uniqueClicks / totalDelivered) * 100).toFixed(1) : '0.0';
                const hasClicks = stats.count > 0;

                return (
                  <div
                    key={btnName}
                    className={`p-3.5 rounded-lg border transition-all ${
                      hasClicks
                        ? 'border-blue-200 bg-blue-50/30 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center gap-1.5 font-bold text-xs text-slate-800 truncate block">
                          <span className="w-2 h-2 rounded-full bg-[#095c7b] shrink-0" />
                          [{btnName}]
                        </span>
                        <span className="text-[10px] text-muted-foreground block mt-0.5">
                          {hasClicks && stats.lastClickedAt 
                            ? `Last clicked: ${new Date(stats.lastClickedAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                            : 'Listening for recipient clicks'}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        hasClicks ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {hasClicks ? `${btnCtr}% CTR` : '0% CTR'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-lg font-bold text-slate-900">{stats.count}</span>
                        <span className="text-[10px] text-muted-foreground ml-1">total click{stats.count === 1 ? '' : 's'}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-semibold text-slate-700">{uniqueClicks}</span>
                        <span className="text-[10px] text-muted-foreground ml-1">recipient{uniqueClicks === 1 ? '' : 's'}</span>
                      </div>
                    </div>

                    {!hasClicks && (
                      <div className="mt-2.5 pt-2 border-t border-dashed border-slate-200 flex justify-end">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleTriggerSimulate('button_click', btnName)}
                          disabled={simulating !== null}
                          className="h-6 text-[10px] text-[#095c7b] hover:bg-[#095c7b]/10 gap-1 px-2"
                        >
                          <MousePointerClick className="h-3 w-3" /> Test Click
                        </Button>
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
      <Card className="bg-card shadow-sm border overflow-hidden">
        <CardHeader className="py-3.5 px-4 sm:px-6 border-b space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-800">Recipient Delivery Logs</CardTitle>
              <CardDescription className="text-xs">
                Individual engagement and button tracking for all campaign dispatches
              </CardDescription>
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              {selectedCampaignId !== 'all' && (
                <Button
                  size="sm"
                  onClick={() => setResendCampaignId(selectedCampaignId)}
                  disabled={totalUnopened === 0}
                  className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 text-xs h-8 shadow-xs"
                  title={totalUnopened === 0 ? "All delivered emails have already been opened!" : `Resend campaign email to ${totalUnopened} unopened recipient(s)`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Resend to Unopened ({totalUnopened})
                </Button>
              )}

              <Button
                size="sm"
                onClick={exportToCSV}
                disabled={displayedDeliveries.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs h-8"
                title="Export current delivery list to CSV"
              >
                <Download className="h-3.5 w-3.5" /> Export to CSV
              </Button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1">
            {/* Status Filter Tabs */}
            <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  statusFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({filteredDeliveries.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('opened')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  statusFilter === 'opened' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-emerald-700'
                }`}
              >
                Opened ({totalOpened})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('unopened')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  statusFilter === 'unopened' ? 'bg-slate-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Didn't Open ({totalUnopened})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('clicked')}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  statusFilter === 'clicked' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-blue-700'
                }`}
              >
                Clicked ({totalClicked})
              </button>
              {totalBounced > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('bounced')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                    statusFilter === 'bounced' ? 'bg-red-600 text-white shadow-xs' : 'text-slate-600 hover:text-red-700'
                  }`}
                >
                  Bounced ({totalBounced})
                </button>
              )}
              {totalUnsubscribed > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('unsubscribed')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                    statusFilter === 'unsubscribed' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-amber-700'
                  }`}
                >
                  Opted Out ({totalUnsubscribed})
                </button>
              )}
            </div>

            {/* Quick Search */}
            <div className="relative w-full lg:w-64">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <Input
                type="text"
                placeholder="Search recipient, email, client..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-8 pl-8 pr-3 text-xs w-full bg-white border-slate-200"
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
                : searchTerm
                ? `No delivery records found matching "${searchTerm}".`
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
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-800">
              <History className="h-5 w-5 text-[#095c7b]" />
              Recipient Engagement Audit Trail
            </DialogTitle>
            <DialogDescription className="text-xs">
              Complete chronological dispatch, open, and button click timeline for {selectedAuditDelivery?.leadName || selectedAuditDelivery?.leadEmail}
            </DialogDescription>
          </DialogHeader>

          {selectedAuditDelivery && (
            <div className="space-y-4 py-2 text-xs">
              {/* Recipient summary card */}
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Recipient</span>
                  <span className="font-bold text-slate-800">{selectedAuditDelivery.leadName || 'Contact'}</span>
                  <span className="text-[11px] text-slate-500 block">{selectedAuditDelivery.leadEmail}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Client / Franchisee</span>
                  <span className="font-semibold text-slate-700">{selectedAuditDelivery.companyName || '-'}</span>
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

          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setSelectedAuditDelivery(null)}>
              Close Audit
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
            fetchAnalyticsData();
          }}
        />
      )}
    </div>
  );
}
