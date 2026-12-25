'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, deleteDoc, updateDoc } from 'firebase/firestore';
import { Loader2, Plus, Trash2, Play, Pause, AlertCircle, Copy, ArrowRight, HelpCircle, Settings, Mail, FileText, CheckCircle, Pencil, Users, Clock, GitBranch, ExternalLink, MessageSquare, ChevronRight, ChevronDown, Eye, Search, X, Folder, Sparkles } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { getMergedCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import { FullScreenLoader } from '@/components/ui/loader';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';

interface Template {
  id: string;
  name: string;
  subject: string;
}

interface JourneyNode {
  id: string;
  type: 'trigger' | 'action' | 'wait' | 'condition' | 'email_open_condition' | 'action_button' | 'end_action';
  config: Record<string, any>;
}

interface JourneyEdge {
  id: string;
  source: string;
  target: string;
  condition?: string; // 'true' | 'false' | 'match' | 'no-match'
}

interface Journey {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'paused';
  nodes: JourneyNode[];
  edges: JourneyEdge[];
  createdAt?: string;
}

const AVAILABLE_STATUSES = [
  'New',
  'Priority Lead',
  'Contacted',
  'In Progress',
  'Connected',
  'High Touch',
  'Trialing ShipMate',
  'Reschedule',
  'Qualified',
  'Pre Qualified',
  'Won',
  'Lost',
  'Lost Customer',
  'LPO Review',
  'Unqualified',
  'LocalMile Pending',
  'LocalMile Opportunity',
  'Trialing LocalMile',
  'Free Trial',
  'Prospect Opportunity',
  'Customer Opportunity',
  'Priority Field Lead',
  'Email Brush Off',
  'In Qualification',
  'Quote Sent',
  'Out of Territory',
  'Future Follow-up'
];

const AVAILABLE_BUCKETS = [
  { value: 'outbound', label: 'Outbound' },
  { value: 'field_sales', label: 'Field Sales' },
  { value: 'inbound', label: 'Inbound' },
  { value: 'account_manager', label: 'Account Manager' },
  { value: 'customer_success', label: 'Customer Success' },
  { value: 'nurture', label: 'Nurture' },
  { value: 'marketing', label: 'Marketing' }
];

const AVAILABLE_LEAD_SOURCES = [
  { value: "491777", label: "LocalMile.Plus" },
  { value: "487126", label: "WooCommerce" },
  { value: "437098", label: "ProspectPlus Lead Generation" },
  { value: "246306", label: "Shopify" },
  { value: "207048", label: "NeoPost" },
  { value: "97943", label: "Head Office Generated" },
  { value: "17", label: "Inbound - Call" },
  { value: "11", label: "Referral" },
  { value: "-4", label: "Franchisee Generated" },
  { value: "492239", label: "Account Manager Generated" }
];

const AVAILABLE_CAMPAIGNS = [
  "Outbound",
  "Door-to-Door",
  "MultiSite",
  "Account Manager Generated"
];

const getStepIcon = (type: JourneyNode['type'], config?: any) => {
  switch (type) {
    case 'trigger':
      return <Play className="h-3.5 w-3.5 text-emerald-600 fill-emerald-600" aria-hidden="true" />;
    case 'action':
      return config?.actionType === 'sms' ? (
        <MessageSquare className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
      ) : (
        <Mail className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
      );
    case 'wait':
      return <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />;
    case 'condition':
      return <GitBranch className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />;
    case 'email_open_condition':
      return <Eye className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />;
    case 'action_button':
      return <ExternalLink className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />;
    case 'end_action':
      return <CheckCircle className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />;
    default:
      return <Settings className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />;
  }
};

const getStepDescription = (type: JourneyNode['type'], config?: any) => {
  switch (type) {
    case 'trigger':
      return 'Trigger: Lead enrolled';
    case 'action':
      return `Action: Send ${config?.actionType === 'sms' ? 'SMS' : 'Email'}`;
    case 'wait':
      return `Wait: ${config?.duration || 1} ${config?.unit || 'days'}`;
    case 'condition':
      return `Condition: Check if ${config?.field || 'status'} equals ${config?.value || ''}`;
    case 'email_open_condition':
      return `Open Trigger: Wait ${config?.timeoutHours || 72}h for Email Open`;
    case 'action_button':
      return `Button Link: ${config?.name || 'Link'}`;
    case 'end_action':
      return `End: Set status to ${config?.newStatus || 'Qualified'}`;
    default:
      return 'Step';
  }
};

const getStepColorClass = (type: JourneyNode['type']) => {
  switch (type) {
    case 'trigger':
      return 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100';
    case 'action':
      return 'bg-blue-50 border-blue-200 hover:bg-blue-100';
    case 'wait':
      return 'bg-amber-50 border-amber-200 hover:bg-amber-100';
    case 'condition':
      return 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100';
    case 'email_open_condition':
      return 'bg-violet-50 border-violet-200 hover:bg-violet-100';
    case 'action_button':
      return 'bg-rose-50 border-rose-200 hover:bg-rose-100';
    case 'end_action':
      return 'bg-teal-50 border-teal-200 hover:bg-teal-100';
    default:
      return 'bg-slate-50 border-slate-200 hover:bg-slate-100';
  }
};

function MiniFlowPreview({ nodes }: { nodes: JourneyNode[] }) {
  if (!nodes || nodes.length === 0) return null;

  const maxDisplay = 5;
  const displayedNodes = nodes.slice(0, maxDisplay);
  const remainingCount = nodes.length - maxDisplay;

  return (
    <div className="flex items-center gap-1.5 py-2 overflow-x-auto select-none no-scrollbar">
      {displayedNodes.map((node, idx) => (
        <div key={node.id} className="flex items-center gap-1.5 shrink-0">
          <div
            title={getStepDescription(node.type, node.config)}
            className={`flex items-center justify-center h-7 w-7 rounded-lg border transition-colors cursor-help ${getStepColorClass(
              node.type
            )}`}
          >
            {getStepIcon(node.type, node.config)}
          </div>
          {idx < displayedNodes.length - 1 && (
            <ChevronRight className="h-3 w-3 text-slate-300" />
          )}
        </div>
      ))}
      {remainingCount > 0 && (
        <>
          <ChevronRight className="h-3 w-3 text-slate-300 shrink-0" />
          <div
            title={`${remainingCount} more steps`}
            className="flex items-center justify-center h-7 px-2 text-[10px] font-bold text-slate-500 bg-slate-100 border border-slate-200 rounded-lg shrink-0"
          >
            +{remainingCount}
          </div>
        </>
      )}
    </div>
  );
}

export function NurtureJourneys({ header }: { header?: React.ReactNode } = {}) {
  const router = useRouter();
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [smsTemplates, setSmsTemplates] = useState<Template[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [cancellationCategories, setCancellationCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingJourneyId, setEditingJourneyId] = useState<string | null>(null);

  // Search & Filter states
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    searchQuery: '',
    selectedCampaignId: 'all',
  });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  
  // New Journey Form
  const [journeyName, setJourneyName] = useState('');
  const [nodes, setNodes] = useState<JourneyNode[]>([
    { id: 'trigger_1', type: 'trigger', config: { label: 'Lead enrolled in campaign' } }
  ]);
  const [edges, setEdges] = useState<JourneyEdge[]>([]);

  const { toast } = useToast();

  useEffect(() => {
    fetchJourneysAndTemplates();
  }, []);

  const fetchJourneysAndTemplates = async () => {
    setLoading(true);
    try {
      const [journeysSnap, templatesSnap, smsTemplatesSnap, campaignsSnap, hierarchySnap] = await Promise.all([
        getDocs(collection(firestore, 'Journeys')),
        getDocs(collection(firestore, 'marketing_templates')),
        getDocs(collection(firestore, 'marketing_sms_templates')),
        getDocs(collection(firestore, 'marketing_campaigns')),
        getDocs(collection(firestore, 'cancellation_hierarchy')).catch(() => ({ docs: [] } as any))
      ]);

      const jList = journeysSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Journey[];

      const tList = templatesSnap.docs.map(doc => ({
        id: doc.id,
        name: doc.data().name || 'No Name',
        subject: doc.data().subject || ''
      })) as Template[];

      const sList = smsTemplatesSnap.docs.map(doc => ({
        id: doc.id,
        name: doc.data().name || 'No Name',
        subject: doc.data().body || ''
      })) as Template[];

      const cList = campaignsSnap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      const fetchedThemes = hierarchySnap.docs?.map((d: any) => ({ id: d.id, ...d.data() })) || [];
      const mergedHierarchy = getMergedCancellationHierarchy(fetchedThemes);
      const whysSet = new Set<string>();
      mergedHierarchy.forEach((t: any) => {
        (t.whys || []).forEach((w: any) => {
          if (w.name) whysSet.add(w.name);
        });
      });
      setCancellationCategories(Array.from(whysSet).sort());

      setJourneys(jList);
      setTemplates(tList);
      setSmsTemplates(sList);
      setCampaigns(cList);
    } catch (error) {
      console.error('Error fetching nurture data:', error);
      toast({
        variant: 'destructive',
        title: 'Error loading data',
        description: 'Failed to fetch active journeys, templates, or campaigns.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAddStep = (type: 'action' | 'wait' | 'condition' | 'email_open_condition' | 'action_button' | 'end_action', insertIndex?: number) => {
    const nextId = `${type}_${Date.now()}`;
    const newConfig: Record<string, any> = {};

    if (type === 'action') {
      newConfig.actionType = 'email';
      newConfig.templateId = templates[0]?.id || '';
    } else if (type === 'wait') {
      newConfig.duration = '1';
      newConfig.unit = 'days';
    } else if (type === 'condition') {
      newConfig.field = 'bucket';
      newConfig.value = 'outbound';
    } else if (type === 'email_open_condition') {
      newConfig.timeoutHours = '72';
      newConfig.label = 'Wait for Email Open (3 Days)';
    } else if (type === 'action_button') {
      newConfig.name = 'Book a Meeting';
      newConfig.redirectUrl = 'https://mailplus.com.au';
      newConfig.targetBucket = 'account_manager';
      newConfig.targetRole = 'Account Manager';
      newConfig.targetUser = 'Lee Russell';
    } else if (type === 'end_action') {
      newConfig.newStatus = 'In Qualification';
      newConfig.newBucket = 'outbound';
      newConfig.deactivateLocalMilePlus = false;
    }

    const newNode: JourneyNode = { id: nextId, type, config: newConfig };

    const newNodes = [...nodes];
    if (insertIndex !== undefined) {
      newNodes.splice(insertIndex, 0, newNode);
    } else {
      newNodes.push(newNode);
    }

    // Rebuild all edges based on sequential order
    const updatedEdges: JourneyEdge[] = [];
    for (let i = 0; i < newNodes.length - 1; i++) {
      updatedEdges.push({
        id: `edge_${newNodes[i].id}_${newNodes[i+1].id}`,
        source: newNodes[i].id,
        target: newNodes[i+1].id
      });
    }

    setNodes(newNodes);
    setEdges(updatedEdges);
  };

  const handleUpdateNodeConfig = (id: string, key: string, val: any) => {
    setNodes(nodes.map(node => {
      if (node.id === id) {
        return {
          ...node,
          config: {
            ...node.config,
            [key]: val
          }
        };
      }
      return node;
    }));
  };

  const handleRemoveNode = (id: string) => {
    if (id.startsWith('trigger')) return; // Trigger is mandatory
    
    // Remove node
    const filteredNodes = nodes.filter(n => n.id !== id);
    
    // Re-link remaining steps sequentially
    const updatedEdges: JourneyEdge[] = [];
    for (let i = 0; i < filteredNodes.length - 1; i++) {
      updatedEdges.push({
        id: `edge_${filteredNodes[i].id}_${filteredNodes[i+1].id}`,
        source: filteredNodes[i].id,
        target: filteredNodes[i+1].id
      });
    }

    setNodes(filteredNodes);
    setEdges(updatedEdges);
  };

  const handleEditJourney = (journey: Journey) => {
    setEditingJourneyId(journey.id);
    setJourneyName(journey.name);
    setNodes(journey.nodes as any[] || []);
    setEdges(journey.edges || []);
    setIsOpen(true);
  };

  const handleSaveJourney = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!journeyName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Failed',
        description: 'Please specify a name for this nurture journey.'
      });
      return;
    }

    setSubmitting(true);
    try {
      if (editingJourneyId) {
        await updateDoc(doc(firestore, 'Journeys', editingJourneyId), {
          name: journeyName,
          nodes,
          edges
        });
        toast({ title: 'Success', description: 'Nurture Journey updated successfully.' });
      } else {
        const journeyData = {
          name: journeyName,
          status: 'draft' as const,
          nodes,
          edges,
          createdAt: new Date().toISOString()
        };
        await addDoc(collection(firestore, 'Journeys'), journeyData);
        toast({ title: 'Success', description: 'Nurture Journey created successfully.' });
      }
      setIsOpen(false);
      resetForm();
      fetchJourneysAndTemplates();
    } catch (error) {
      console.error('Error saving journey:', error);
      toast({
        variant: 'destructive',
        title: 'Error saving',
        description: 'Could not write journey schema to database.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleJourneyStatus = async (id: string, currentStatus: Journey['status']) => {
    const nextStatus = currentStatus === 'active' ? 'paused' : 'active';
    try {
      await updateDoc(doc(firestore, 'Journeys', id), { status: nextStatus });
      toast({ title: `Journey ${nextStatus === 'active' ? 'activated' : 'paused'}` });
      fetchJourneysAndTemplates();
    } catch {
      toast({ variant: 'destructive', title: 'Action failed.' });
    }
  };

  const deleteJourney = async (id: string) => {
    if (!confirm('Are you sure you want to delete this nurture campaign?')) return;
    try {
      await deleteDoc(doc(firestore, 'Journeys', id));
      toast({ title: 'Journey deleted.' });
      fetchJourneysAndTemplates();
    } catch {
      toast({ variant: 'destructive', title: 'Deletion failed.' });
    }
  };

  const resetForm = () => {
    setEditingJourneyId(null);
    setJourneyName('');
    setNodes([{ id: 'trigger_1', type: 'trigger', config: { label: 'Lead enrolled in campaign' } }]);
    setEdges([]);
  };

  const totalJourneys = journeys.length;
  const activeJourneysCount = journeys.filter(j => j.status === 'active').length;
  const pausedOrDraftCount = journeys.filter(j => j.status !== 'active').length;
  const linkedCampaignsCount = campaigns.filter(c => (c.nurtureJourneyIds || []).length > 0).length;

  if (loading) {
    return <FullScreenLoader message="Loading automated nurture sequences..." />;
  }

  return (
    <div className="space-y-5">
      {header}
      {/* Executive KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Total Journeys</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{totalJourneys}</span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">Configured drip sequences</span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
            <GitBranch className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 block">Active Sequences</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{activeJourneysCount}</span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">Enrolling &amp; dispatching live</span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60 flex items-center justify-center shrink-0">
            <Play className="h-5 w-5 fill-emerald-600/20" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 block">Paused / Drafts</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{pausedOrDraftCount}</span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">Standby or in staging</span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-amber-50 text-amber-600 border border-amber-200/60 flex items-center justify-center shrink-0">
            <Pause className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 block">Linked Campaigns</span>
            <span className="text-2xl font-bold text-slate-900 tabular-nums mt-1 block">{linkedCampaignsCount}</span>
            <span className="text-[11px] text-slate-500 mt-0.5 block">Parent campaign folders</span>
          </div>
          <div className="h-10 w-10 rounded-lg bg-blue-50 text-blue-600 border border-blue-200/60 flex items-center justify-center shrink-0">
            <Folder className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Unified Search, Filter & Primary Action Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200/80 shadow-sm">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <Input 
              placeholder="Search journeys by name..."
              value={draftFilters.searchQuery}
              onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              className="w-full h-9 pl-9 pr-8 text-xs bg-slate-50/70 border-slate-200 focus:bg-white"
            />
            {draftFilters.searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => updateDraftFilter('searchQuery', '')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="w-full sm:w-64">
            <Select value={draftFilters.selectedCampaignId} onValueChange={(v) => updateDraftFilter('selectedCampaignId', v)}>
              <SelectTrigger className="w-full h-9 text-xs bg-slate-50/70 border-slate-200 cursor-pointer">
                <SelectValue placeholder="Filter by Campaign..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">All Campaigns</SelectItem>
                {campaigns.map(c => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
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
        </div>

        <Dialog open={isOpen} onOpenChange={(open) => { setIsOpen(open); if(!open) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="h-9 bg-[#095c7b] hover:bg-[#074860] text-white text-xs font-semibold gap-2 shadow-xs cursor-pointer shrink-0">
              <Plus className="h-4 w-4" aria-hidden="true" /> Create Drip Journey
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-4xl p-0 overflow-hidden max-h-[90vh] flex flex-col bg-white border-slate-200 rounded-xl shadow-xl">
            <form onSubmit={handleSaveJourney} className="flex flex-col max-h-[90vh] overflow-hidden">
              <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800 shrink-0">
                <DialogTitle className="flex items-center gap-2 text-base font-bold text-white">
                  <div className="h-7 w-7 rounded-lg bg-[#095c7b] text-white flex items-center justify-center shrink-0">
                    <GitBranch className="h-4 w-4" aria-hidden="true" />
                  </div>
                  {editingJourneyId ? 'Edit Lead Nurture Journey' : 'Create Lead Nurture Journey'}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-300 mt-1">
                  Configure automated drip schedules, criteria branches, and action reassignments.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 px-6 py-5 overflow-y-auto flex-1">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">Journey Name</label>
                  <Input 
                    placeholder="e.g. Inbound Marketing Drip v1"
                    value={journeyName}
                    onChange={(e) => setJourneyName(e.target.value)}
                    className="h-10 bg-white border-slate-200 font-medium"
                  />
                </div>

                <div className="border border-slate-200/80 rounded-xl p-4 bg-slate-50/70 space-y-4">
                  <div className="border-b border-slate-200/80 pb-2.5 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">Journey Flow Sequence</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                        {nodes.length} Step{nodes.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium">Sequential Execution Flow</span>
                  </div>

                  {/* Nodes list */}
                  <div className="space-y-4">
                    {nodes.map((node, index) => (
                      <div key={node.id} className="relative flex flex-col items-center">
                        {index > 0 && (
                          <div className="flex flex-col items-center my-2 relative group w-full">
                            <div className="h-4 w-px bg-slate-300"></div>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="icon" className="h-6 w-6 rounded-full absolute top-1/2 -translate-y-1/2 bg-white shadow-sm opacity-0 group-hover:opacity-100 transition-opacity z-10 border-slate-300 hover:bg-slate-50 hover:text-blue-600 focus:opacity-100">
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="center" className="w-48">
                                <DropdownMenuItem onClick={() => handleAddStep('action', index)}>
                                  <Mail className="h-4 w-4 mr-2" /> Add Action
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleAddStep('wait', index)}>
                                  <FileText className="h-4 w-4 mr-2" /> Add Wait
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleAddStep('condition', index)}>
                                  <Settings className="h-4 w-4 mr-2" /> Add Field Condition
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleAddStep('email_open_condition', index)}>
                                  <Mail className="h-4 w-4 mr-2 text-indigo-600" /> Add Email Open Trigger
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleAddStep('action_button', index)}>
                                  <CheckCircle className="h-4 w-4 mr-2" /> Add Button Link
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleAddStep('end_action', index)}>
                                  <CheckCircle className="h-4 w-4 mr-2" /> Add End Action
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                            <ArrowRight className="h-4 w-4 text-slate-400 rotate-90 mt-[-2px] shrink-0" />
                          </div>
                        )}
                        
                        <Card className="w-full bg-white border border-slate-200 shadow-sm overflow-hidden">
                          <CardHeader className="py-2.5 px-4 bg-slate-50 border-b flex flex-row items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                              {node.type === 'trigger' && <Play className="h-3 w-3 text-emerald-500 fill-emerald-500" />}
                              {node.type === 'action' && <Mail className="h-3.5 w-3.5 text-blue-500" />}
                              {node.type === 'wait' && <FileText className="h-3.5 w-3.5 text-amber-500" />}
                              {node.type === 'condition' && <Settings className="h-3.5 w-3.5 text-indigo-500" />}
                              {node.type === 'action_button' && <CheckCircle className="h-3.5 w-3.5 text-rose-500" />}
                              {node.type === 'end_action' && <CheckCircle className="h-3.5 w-3.5 text-teal-500" />}
                              {node.type} step
                            </span>
                            {node.type !== 'trigger' && (
                              <Button 
                                type="button" 
                                variant="ghost" 
                                size="sm" 
                                className="h-6 px-1.5 text-destructive hover:bg-destructive/10"
                                onClick={() => handleRemoveNode(node.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </CardHeader>
                          
                          <CardContent className="p-4 space-y-3">
                            {node.type === 'trigger' && (
                              <div className="space-y-4">
                                <p className="text-xs text-slate-600 font-medium border-b pb-2">
                                  Triggered when a lead is enrolled into this nurture campaign.
                                </p>
                                <div className="space-y-3">
                                  <div className="flex items-center gap-2">
                                    <Checkbox 
                                      id={`autoenroll_${node.id}`} 
                                      checked={!!node.config.autoEnroll} 
                                      onCheckedChange={(checked) => handleUpdateNodeConfig(node.id, 'autoEnroll', !!checked)}
                                    />
                                    <label htmlFor={`autoenroll_${node.id}`} className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                      Enable Automatic Enrollment
                                    </label>
                                  </div>
                                  <div className="flex items-center gap-2 mt-1">
                                    <Checkbox 
                                      id={`cancelothers_${node.id}`} 
                                      checked={!!node.config.cancelOtherJourneys} 
                                      onCheckedChange={(checked) => handleUpdateNodeConfig(node.id, 'cancelOtherJourneys', !!checked)}
                                    />
                                    <label htmlFor={`cancelothers_${node.id}`} className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                      Cancel all other active nurture journeys for lead upon enrollment
                                    </label>
                                  </div>
                                  
                                  {node.config.autoEnroll && (
                                    <div className="space-y-4 mt-4">
                                      {(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', value: '' }] }]).map((group: any, groupIndex: number) => (
                                        <div key={groupIndex} className="bg-slate-50 p-3 rounded-lg border space-y-3 relative">
                                          {groupIndex > 0 && (
                                            <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-white px-2 text-[10px] font-bold text-slate-500 border rounded-full">OR</div>
                                          )}
                                          <div className="flex justify-between items-center">
                                            <span className="text-[10px] font-bold text-slate-500 uppercase">Condition Group {groupIndex + 1} (Match ALL)</span>
                                            {((node.config.enrollConditionGroups?.length || 1) > 1) && (
                                              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-destructive hover:bg-destructive/10 text-xs" onClick={() => {
                                                const newGroups = [...(node.config.enrollConditionGroups || [])];
                                                newGroups.splice(groupIndex, 1);
                                                handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                              }}>
                                                <Trash2 className="h-3 w-3 mr-1" /> Remove Group
                                              </Button>
                                            )}
                                          </div>
                                          
                                          {group.conditions.map((cond: any, condIndex: number) => (
                                            <div key={condIndex} className="grid grid-cols-[1.1fr_0.9fr_1.1fr_auto] gap-2 items-end">
                                              <div className="space-y-1">
                                                {condIndex === 0 ? <label className="text-[10px] font-bold text-slate-500 uppercase">Field</label> : <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">AND</div>}
                                                <Select 
                                                  value={cond.field || 'customerStatus'} 
                                                  onValueChange={(val) => {
                                                    const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                    newGroups[groupIndex].conditions[condIndex] = { ...cond, field: val, value: '' };
                                                    handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                  }}
                                                >
                                                  <SelectTrigger className="h-9 bg-white">
                                                    <SelectValue />
                                                  </SelectTrigger>
                                                  <SelectContent>
                                                    <SelectItem value="customerStatus">Lead Status</SelectItem>
                                                    <SelectItem value="bucket">Lead Bucket</SelectItem>
                                                    <SelectItem value="leadSource">Lead Source</SelectItem>
                                                    <SelectItem value="campaign">Campaign</SelectItem>
                                                    <SelectItem value="cancellationCategory">Cancellation Category</SelectItem>
                                                    <SelectItem value="isCompany">Company or Leads</SelectItem>
                                                    <SelectItem value="selectedServiceOption">Selected Service Option</SelectItem>
                                                    <SelectItem value="leadType">Lead Type</SelectItem>
                                                    <SelectItem value="dateLeadEntered">Date Lead Entered</SelectItem>
                                                    <SelectItem value="localMileJobCount">LocalMile Job Count</SelectItem>
                                                    <SelectItem value="localMileTermsAccepted">LocalMile Terms Accepted</SelectItem>
                                                  </SelectContent>
                                                </Select>
                                              </div>

                                              <div className="space-y-1">
                                                {condIndex === 0 && <label className="text-[10px] font-bold text-slate-500 uppercase">Condition</label>}
                                                <Select
                                                  value={cond.operator || 'equals'}
                                                  onValueChange={(val) => {
                                                    const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                    newGroups[groupIndex].conditions[condIndex] = { ...cond, operator: val };
                                                    handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                  }}
                                                >
                                                  <SelectTrigger className="h-9 bg-white">
                                                    <SelectValue />
                                                  </SelectTrigger>
                                                  <SelectContent>
                                                    {cond.field === 'dateLeadEntered' ? [
                                                      <SelectItem key="between" value="between">is between (range)</SelectItem>,
                                                      <SelectItem key="after" value="after">is on or after (from)</SelectItem>,
                                                      <SelectItem key="before" value="before">is on or before (to)</SelectItem>,
                                                      <SelectItem key="equals" value="equals">is on date</SelectItem>,
                                                      <SelectItem key="not_equals" value="not_equals">is not on date</SelectItem>,
                                                      <SelectItem key="is_empty" value="is_empty">is empty</SelectItem>,
                                                      <SelectItem key="is_not_empty" value="is_not_empty">is not empty</SelectItem>
                                                    ] : [
                                                      <SelectItem key="equals" value="equals">is (=)</SelectItem>,
                                                      <SelectItem key="not_equals" value="not_equals">is not (!=)</SelectItem>,
                                                      <SelectItem key="is_empty" value="is_empty">is empty</SelectItem>,
                                                      <SelectItem key="is_not_empty" value="is_not_empty">is not empty</SelectItem>
                                                    ]}
                                                  </SelectContent>
                                                </Select>
                                              </div>

                                              <div className="space-y-1">
                                                {condIndex === 0 && <label className="text-[10px] font-bold text-slate-500 uppercase">Target Value</label>}
                                                {(cond.operator === 'is_empty' || cond.operator === 'is_not_empty') ? (
                                                  <Input disabled placeholder="N/A for empty check" className="h-9 bg-slate-100/70 text-slate-400 text-xs" />
                                                ) : cond.field === 'dateLeadEntered' ? (
                                                  cond.operator === 'between' ? (
                                                    <div className="flex items-center gap-1.5">
                                                      <div className="flex-1 space-y-0.5">
                                                        <span className="text-[9px] text-slate-500 font-semibold uppercase">From</span>
                                                        <Input
                                                          type="date"
                                                          className="h-8 bg-white text-xs px-2"
                                                          value={cond.valueFrom || (cond.value?.includes('|') ? cond.value.split('|')[0] : cond.value || '')}
                                                          onChange={(e) => {
                                                            const valFrom = e.target.value;
                                                            const valTo = cond.valueTo || (cond.value?.includes('|') ? cond.value.split('|')[1] : '');
                                                            const combined = `${valFrom}|${valTo}`;
                                                            const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                            newGroups[groupIndex].conditions[condIndex] = { ...cond, valueFrom: valFrom, valueTo: valTo, value: combined };
                                                            handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                          }}
                                                        />
                                                      </div>
                                                      <div className="flex-1 space-y-0.5">
                                                        <span className="text-[9px] text-slate-500 font-semibold uppercase">To</span>
                                                        <Input
                                                          type="date"
                                                          className="h-8 bg-white text-xs px-2"
                                                          value={cond.valueTo || (cond.value?.includes('|') ? cond.value.split('|')[1] : '')}
                                                          onChange={(e) => {
                                                            const valFrom = cond.valueFrom || (cond.value?.includes('|') ? cond.value.split('|')[0] : '');
                                                            const valTo = e.target.value;
                                                            const combined = `${valFrom}|${valTo}`;
                                                            const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                            newGroups[groupIndex].conditions[condIndex] = { ...cond, valueFrom: valFrom, valueTo: valTo, value: combined };
                                                            handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                          }}
                                                        />
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <Input
                                                      type="date"
                                                      className="h-9 bg-white text-xs px-2"
                                                      value={cond.valueFrom || cond.value || ''}
                                                      onChange={(e) => {
                                                        const val = e.target.value;
                                                        const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                        newGroups[groupIndex].conditions[condIndex] = { ...cond, valueFrom: val, value: val };
                                                        handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                      }}
                                                    />
                                                  )
                                                ) : (
                                                  <Select 
                                                    value={cond.value || ''} 
                                                    onValueChange={(val) => {
                                                      const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', operator: 'equals', value: '' }] }])];
                                                      newGroups[groupIndex].conditions[condIndex] = { ...cond, value: val };
                                                      handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                                    }}
                                                  >
                                                    <SelectTrigger className="h-9 bg-white">
                                                      <SelectValue placeholder="Select target value..." />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                      {cond.field === 'bucket' ? AVAILABLE_BUCKETS.map(b => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>) :
                                                       cond.field === 'leadSource' ? AVAILABLE_LEAD_SOURCES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>) :
                                                       cond.field === 'campaign' ? AVAILABLE_CAMPAIGNS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>) :
                                                       cond.field === 'cancellationCategory' ? cancellationCategories.map(cat => <SelectItem key={cat} value={cat}>{cat}</SelectItem>) :
                                                       cond.field === 'isCompany' ? [
                                                         <SelectItem key="Company" value="Company">Company</SelectItem>,
                                                         <SelectItem key="Lead" value="Lead">Lead</SelectItem>
                                                       ] :
                                                       cond.field === 'selectedServiceOption' ? [
                                                         <SelectItem key="five-free" value="five-free">Five Free</SelectItem>,
                                                         <SelectItem key="express" value="express">Express</SelectItem>,
                                                         <SelectItem key="corporate" value="corporate">Corporate</SelectItem>,
                                                         <SelectItem key="standard" value="standard">Standard</SelectItem>,
                                                         <SelectItem key="localmile" value="localmile">LocalMile</SelectItem>
                                                       ] :
                                                       cond.field === 'leadType' ? [
                                                         <SelectItem key="Product" value="Product">Product</SelectItem>,
                                                         <SelectItem key="Service" value="Service">Service</SelectItem>,
                                                         <SelectItem key="Service & Product" value="Service & Product">Service &amp; Product</SelectItem>
                                                       ] :
                                                       cond.field === 'localMileJobCount' ? ['1', '2', '3', '4', '5'].map(v => <SelectItem key={v} value={v}>{v}</SelectItem>) :
                                                       cond.field === 'localMileTermsAccepted' ? [
                                                         <SelectItem key="true" value="true">True</SelectItem>,
                                                         <SelectItem key="false" value="false">False</SelectItem>
                                                       ] :
                                                       AVAILABLE_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                                                    </SelectContent>
                                                  </Select>
                                                )}
                                              </div>
                                              <Button type="button" variant="ghost" size="sm" className="h-9 px-2 text-destructive" disabled={group.conditions.length === 1} onClick={() => {
                                                const newGroups = [...(node.config.enrollConditionGroups || [])];
                                                newGroups[groupIndex].conditions.splice(condIndex, 1);
                                                handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                              }}>
                                                <Trash2 className="h-4 w-4" />
                                              </Button>
                                            </div>
                                          ))}
                                          
                                          <Button type="button" variant="outline" size="sm" className="text-xs w-full mt-2" onClick={() => {
                                            const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', value: '' }] }])];
                                            newGroups[groupIndex].conditions.push({ field: 'customerStatus', value: '' });
                                            handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                          }}>
                                            + Add AND Condition
                                          </Button>
                                        </div>
                                      ))}

                                      <Button type="button" variant="secondary" size="sm" className="text-xs w-full" onClick={() => {
                                        const newGroups = [...(node.config.enrollConditionGroups || [{ conditions: [{ field: 'customerStatus', value: '' }] }])];
                                        newGroups.push({ conditions: [{ field: 'customerStatus', value: '' }] });
                                        handleUpdateNodeConfig(node.id, 'enrollConditionGroups', newGroups);
                                      }}>
                                        + Add OR Group
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {node.type === 'action' && (
                              <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Action Type</label>
                                  <Select 
                                    value={node.config.actionType || 'email'} 
                                    onValueChange={(val) => handleUpdateNodeConfig(node.id, 'actionType', val)}
                                  >
                                    <SelectTrigger className="h-9 bg-slate-50/50">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="email">Send Email</SelectItem>
                                      <SelectItem value="sms">Send SMS</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>

                                 {node.config.actionType === 'email' ? (
                                  <>
                                    <div className="space-y-1">
                                      <label className="text-[10px] font-bold text-slate-500 uppercase">Email Template</label>
                                      <Select 
                                        value={node.config.templateId || ''} 
                                        onValueChange={(val) => handleUpdateNodeConfig(node.id, 'templateId', val)}
                                      >
                                        <SelectTrigger className="h-9 bg-slate-50/50">
                                          <SelectValue placeholder="Select template..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {templates.map(t => (
                                            <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </div>

                                    <div className="space-y-1">
                                      <label className="text-[10px] font-bold text-slate-500 uppercase">From Email Address Mode</label>
                                      <Select 
                                        value={node.config.fromEmailMode || 'dynamic'} 
                                        onValueChange={(val) => handleUpdateNodeConfig(node.id, 'fromEmailMode', val)}
                                      >
                                        <SelectTrigger className="h-9 bg-slate-50/50">
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="dynamic">Dynamic (AM / Sales Rep)</SelectItem>
                                          <SelectItem value="static">Static Custom Address</SelectItem>
                                        </SelectContent>
                                      </Select>
                                    </div>

                                    {node.config.fromEmailMode === 'static' ? (
                                      <div className="col-span-2 space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase">Custom From Email</label>
                                        <Input 
                                          value={node.config.customFromEmail || ''} 
                                          onChange={(e) => handleUpdateNodeConfig(node.id, 'customFromEmail', e.target.value)}
                                          placeholder="e.g. sales@mailplus.com.au" 
                                        />
                                      </div>
                                    ) : (
                                      <div className="col-span-2 space-y-1">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase">Fallback Default From Email</label>
                                        <Input 
                                          value={node.config.fallbackFromEmail || 'info@mailplus.com.au'} 
                                          onChange={(e) => handleUpdateNodeConfig(node.id, 'fallbackFromEmail', e.target.value)}
                                          placeholder="e.g. info@mailplus.com.au" 
                                        />
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <div className="col-span-2 space-y-1">
                                      <label className="text-[10px] font-bold text-slate-500 uppercase">SMS Template</label>
                                      <Select 
                                        value={node.config.smsTemplateId || 'custom'} 
                                        onValueChange={(val) => handleUpdateNodeConfig(node.id, 'smsTemplateId', val)}
                                      >
                                        <SelectTrigger className="h-9 bg-slate-50/50">
                                          <SelectValue placeholder="Select template or use custom message..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="custom">Custom SMS Message</SelectItem>
                                          {smsTemplates.map(t => (
                                            <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </div>
                                    {(!node.config.smsTemplateId || node.config.smsTemplateId === 'custom') && (
                                      <div className="col-span-2 space-y-1 mt-2">
                                        <label className="text-[10px] font-bold text-slate-500 uppercase">Custom SMS Text Body</label>
                                        <Input 
                                          value={node.config.smsMessage || ''} 
                                          onChange={(e) => handleUpdateNodeConfig(node.id, 'smsMessage', e.target.value)}
                                          placeholder="SMS Content..." 
                                        />
                                        <p className="text-[10px] text-muted-foreground mt-1">
                                          Placeholders: {`{{Contact.FirstName}}, {{Company.Name}}, {{SalesRep.Name}}, {{Contact.LocalMilePlusAuthLink}}`}
                                        </p>
                                      </div>
                                    )}
                                  </>
                                )}

                                <div className="col-span-2 flex items-center gap-2 mt-2 pt-2 border-t">
                                  <Checkbox 
                                    id={`weekdays_${node.id}`} 
                                    checked={!!node.config.weekdaysOnly} 
                                    onCheckedChange={(checked) => handleUpdateNodeConfig(node.id, 'weekdaysOnly', !!checked)}
                                  />
                                  <label htmlFor={`weekdays_${node.id}`} className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                    Send only during weekdays (Mon - Fri)
                                  </label>
                                </div>

                                {node.config.actionType === 'email' && (
                                  <div className="col-span-2 flex items-center gap-2 mt-1">
                                    <Checkbox 
                                      id={`notify_${node.id}`} 
                                      checked={!!node.config.notifyOnOpen} 
                                      onCheckedChange={(checked) => handleUpdateNodeConfig(node.id, 'notifyOnOpen', !!checked)}
                                    />
                                    <label htmlFor={`notify_${node.id}`} className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                      Notify Account Manager (In-App & Email Alert) when recipient opens this email
                                    </label>
                                  </div>
                                )}

                                <div className="col-span-2 space-y-1 pt-1 border-t mt-2">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Preferred Send Time (Sydney/Australia Time)</label>
                                  <Select 
                                    value={node.config.sendTime || 'any'} 
                                    onValueChange={(val) => handleUpdateNodeConfig(node.id, 'sendTime', val)}
                                  >
                                    <SelectTrigger className="h-9 bg-slate-50/50">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="any">Any Time (Send immediately when step is reached)</SelectItem>
                                      <SelectItem value="08:00">08:00 AM</SelectItem>
                                      <SelectItem value="09:00">09:00 AM</SelectItem>
                                      <SelectItem value="10:00">10:00 AM</SelectItem>
                                      <SelectItem value="11:00">11:00 AM</SelectItem>
                                      <SelectItem value="12:00">12:00 PM</SelectItem>
                                      <SelectItem value="13:00">01:00 PM</SelectItem>
                                      <SelectItem value="14:00">02:00 PM</SelectItem>
                                      <SelectItem value="15:00">03:00 PM</SelectItem>
                                      <SelectItem value="16:00">04:00 PM</SelectItem>
                                      <SelectItem value="17:00">05:00 PM</SelectItem>
                                      <SelectItem value="18:00">06:00 PM</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )}

                            {node.type === 'wait' && (
                              <div className="flex gap-4">
                                <div className="space-y-1 flex-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Delay duration</label>
                                  <Input 
                                    type="number"
                                    min="1"
                                    value={node.config.duration || '1'} 
                                    onChange={(e) => handleUpdateNodeConfig(node.id, 'duration', e.target.value)}
                                  />
                                </div>
                                <div className="space-y-1 flex-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Unit</label>
                                  <Select 
                                    value={node.config.unit || 'days'} 
                                    onValueChange={(val) => handleUpdateNodeConfig(node.id, 'unit', val)}
                                  >
                                    <SelectTrigger className="h-9 bg-slate-50/50">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="hours">Hours</SelectItem>
                                      <SelectItem value="days">Days</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )}

                             {node.type === 'condition' && (
                              <div className="grid grid-cols-3 gap-3">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Evaluation Field</label>
                                  <Select 
                                    value={node.config.field || 'customerStatus'} 
                                    onValueChange={(val) => handleUpdateNodeConfig(node.id, 'field', val)}
                                  >
                                    <SelectTrigger className="h-9 bg-slate-50/50">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="customerStatus">Lead Status</SelectItem>
                                      <SelectItem value="bucket">Lead Bucket</SelectItem>
                                      <SelectItem value="leadSource">Lead Source</SelectItem>
                                      <SelectItem value="campaign">Campaign</SelectItem>
                                      <SelectItem value="cancellationCategory">Cancellation Category</SelectItem>
                                      <SelectItem value="isCompany">Company or Leads</SelectItem>
                                      <SelectItem value="selectedServiceOption">Selected Service Option</SelectItem>
                                      <SelectItem value="leadType">Lead Type</SelectItem>
                                      <SelectItem value="localMileJobCount">LocalMile Job Count</SelectItem>
                                      <SelectItem value="localMileTermsAccepted">LocalMile Terms Accepted</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Condition</label>
                                  <Select 
                                    value={node.config.operator || 'equals'} 
                                    onValueChange={(val) => handleUpdateNodeConfig(node.id, 'operator', val)}
                                  >
                                    <SelectTrigger className="h-9 bg-slate-50/50">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="equals">is (=)</SelectItem>
                                      <SelectItem value="not_equals">is not (!=)</SelectItem>
                                      <SelectItem value="is_empty">is empty</SelectItem>
                                      <SelectItem value="is_not_empty">is not empty</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Target Value</label>
                                  {(node.config.operator === 'is_empty' || node.config.operator === 'is_not_empty') ? (
                                    <Input disabled placeholder="N/A for empty check" className="h-9 bg-slate-100/70 text-slate-400 text-xs" />
                                  ) : node.config.field === 'cancellationCategory' ? (
                                    <Select 
                                      value={node.config.value || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'value', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-slate-50/50">
                                        <SelectValue placeholder="Select category..." />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {cancellationCategories.map(cat => (
                                          <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  ) : node.config.field === 'isCompany' ? (
                                    <Select 
                                      value={node.config.value || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'value', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-slate-50/50">
                                        <SelectValue placeholder="Select type..." />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="Company">Company</SelectItem>
                                        <SelectItem value="Lead">Lead</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  ) : node.config.field === 'selectedServiceOption' ? (
                                    <Select 
                                      value={node.config.value || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'value', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-slate-50/50">
                                        <SelectValue placeholder="Select option..." />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="five-free">Five Free</SelectItem>
                                        <SelectItem value="express">Express</SelectItem>
                                        <SelectItem value="corporate">Corporate</SelectItem>
                                        <SelectItem value="standard">Standard</SelectItem>
                                        <SelectItem value="localmile">LocalMile</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  ) : node.config.field === 'leadType' ? (
                                    <Select 
                                      value={node.config.value || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'value', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-slate-50/50">
                                        <SelectValue placeholder="Select lead type..." />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="Product">Product</SelectItem>
                                        <SelectItem value="Service">Service</SelectItem>
                                        <SelectItem value="Service & Product">Service &amp; Product</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  ) : (
                                    <Input 
                                      value={node.config.value || ''} 
                                      onChange={(e) => handleUpdateNodeConfig(node.id, 'value', e.target.value)}
                                      placeholder="e.g. outbound"
                                    />
                                  )}
                                </div>
                              </div>
                            )}

                            {node.type === 'email_open_condition' && (
                              <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase">Wait Timeout (Hours)</label>
                                  <Input 
                                    type="number"
                                    min="1"
                                    value={node.config.timeoutHours || '72'} 
                                    onChange={(e) => handleUpdateNodeConfig(node.id, 'timeoutHours', e.target.value)}
                                    placeholder="e.g. 72 (3 days)"
                                  />
                                </div>
                                <div className="col-span-2 text-xs text-slate-600 bg-indigo-50/60 p-3 rounded-lg border border-indigo-200/80 flex items-start gap-2.5">
                                  <GitBranch className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
                                  <div>
                                    <strong className="text-indigo-900">Branching Logic:</strong> If the recipient opens any previous email step within <strong>{node.config.timeoutHours || '72'} hours</strong>, the lead proceeds down the <strong>Opened (Yes)</strong> branch. If unanswered after timeout, the lead proceeds down the <strong>Unopened (No)</strong> branch.
                                  </div>
                                </div>
                              </div>
                            )}

                            {node.type === 'action_button' && (
                              <div className="space-y-3">
                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase">Button Label</label>
                                    <Input 
                                      value={node.config.name || ''} 
                                      onChange={(e) => handleUpdateNodeConfig(node.id, 'name', e.target.value)}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase">Redirect URL</label>
                                    <Input 
                                      value={node.config.redirectUrl || ''} 
                                      onChange={(e) => handleUpdateNodeConfig(node.id, 'redirectUrl', e.target.value)}
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-lg border">
                                  <div className="space-y-1">
                                    <label className="text-[9px] font-bold text-slate-600 uppercase">New Bucket</label>
                                    <Select 
                                      value={node.config.targetBucket || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'targetBucket', val)}
                                    >
                                      <SelectTrigger className="h-8 bg-white text-xs">
                                        <SelectValue placeholder="No bucket change" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="outbound">Outbound</SelectItem>
                                        <SelectItem value="field_sales">Field Sales</SelectItem>
                                        <SelectItem value="inbound">Inbound</SelectItem>
                                        <SelectItem value="account_manager">Account Manager</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[9px] font-bold text-slate-600 uppercase">Reassign Role</label>
                                    <Select 
                                      value={node.config.targetRole || 'Account Manager'} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'targetRole', val)}
                                    >
                                      <SelectTrigger className="h-8 bg-white text-xs">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="Account Manager">Account Manager</SelectItem>
                                        <SelectItem value="Sales Rep">Sales Rep</SelectItem>
                                        <SelectItem value="Dialer">Dialer</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[9px] font-bold text-slate-600 uppercase">Assigned Rep</label>
                                    <Input 
                                      className="h-8 bg-white text-xs"
                                      value={node.config.targetUser || ''} 
                                      onChange={(e) => handleUpdateNodeConfig(node.id, 'targetUser', e.target.value)}
                                      placeholder="Name..."
                                    />
                                  </div>
                                </div>

                                <div className="bg-blue-50/50 text-[11px] p-2 rounded border border-blue-100 flex items-center justify-between font-mono">
                                  <span>Tag to paste in template: <strong>{`{{Journey.${node.id}}}`}</strong></span>
                                  <Button 
                                    type="button" 
                                    variant="ghost" 
                                    className="h-6 p-1 text-[10px]"
                                    onClick={() => {
                                      navigator.clipboard.writeText(`{{Journey.${node.id}}}`);
                                      toast({ title: 'Tag copied to clipboard.' });
                                    }}
                                  >
                                    <Copy className="h-3 w-3" />
                                  </Button>
                                </div>
                              </div>
                            )}

                            {node.type === 'end_action' && (
                              <div className="space-y-3 bg-slate-50 p-3 rounded-lg border">
                                <div className="grid grid-cols-2 gap-4">
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase">New Status</label>
                                    <Select
                                      value={node.config.newStatus || ''}
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'newStatus', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-white">
                                        <SelectValue placeholder="Select status..." />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {AVAILABLE_STATUSES.map(status => (
                                          <SelectItem key={status} value={status}>{status}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase">New Bucket</label>
                                    <Select 
                                      value={node.config.newBucket || ''} 
                                      onValueChange={(val) => handleUpdateNodeConfig(node.id, 'newBucket', val)}
                                    >
                                      <SelectTrigger className="h-9 bg-white">
                                        <SelectValue placeholder="No change" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {AVAILABLE_BUCKETS.map(bucket => (
                                          <SelectItem key={bucket.value} value={bucket.value}>{bucket.label}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                                  <Checkbox 
                                    id={`deactivate_lm_${node.id}`} 
                                    checked={!!node.config.deactivateLocalMilePlus} 
                                    onCheckedChange={(checked) => handleUpdateNodeConfig(node.id, 'deactivateLocalMilePlus', !!checked)}
                                  />
                                  <label htmlFor={`deactivate_lm_${node.id}`} className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                    Deactivate LocalMile Plus Contact Account
                                  </label>
                                </div>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      </div>
                    ))}
                  </div>

                  {/* Add node buttons */}
                  <div className="pt-4 border-t border-slate-200/80 flex flex-wrap gap-2 justify-center">
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('action')} className="text-xs bg-white border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 cursor-pointer">
                      + Add Action (Email/SMS)
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('wait')} className="text-xs bg-white border-slate-200 hover:border-amber-300 hover:bg-amber-50/40 cursor-pointer">
                      + Add Wait
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('condition')} className="text-xs bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 cursor-pointer">
                      + Add Field Condition
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('email_open_condition')} className="text-xs text-indigo-700 border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100 cursor-pointer">
                      + Add Email Open Trigger
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('action_button')} className="text-xs bg-white border-slate-200 hover:border-rose-300 hover:bg-rose-50/40 cursor-pointer">
                      + Add Action Button Link
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => handleAddStep('end_action')} className="text-xs bg-white border-slate-200 hover:border-teal-300 hover:bg-teal-50/40 cursor-pointer">
                      + Add End Action
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 shrink-0 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setIsOpen(false); resetForm(); }}
                  className="h-9 text-xs bg-white border-slate-200 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting} className="h-9 bg-[#095c7b] hover:bg-[#074860] text-white text-xs font-semibold cursor-pointer">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" /> : null}
                  {editingJourneyId ? 'Update Journey Schema' : 'Save Journey Schema'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm flex h-48 items-center justify-center">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" aria-hidden="true" />
            <span className="text-xs text-slate-500 font-medium">Loading nurture sequences...</span>
          </div>
        </div>
      ) : journeys.length === 0 ? (
        <Card className="p-10 text-center bg-white border border-dashed border-slate-300 rounded-xl shadow-sm">
          <div className="h-12 w-12 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-3">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="font-bold text-slate-800 text-sm">No Journeys Configured</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">Configure your first automated email drip sequence and conditional branch pathways using the Create Drip Journey button above.</p>
        </Card>
      ) : (() => {
        const filteredJourneys = journeys.filter(j => {
          if (appliedFilters.searchQuery.trim() && !j.name?.toLowerCase().includes(appliedFilters.searchQuery.toLowerCase())) {
            return false;
          }
          if (appliedFilters.selectedCampaignId && appliedFilters.selectedCampaignId !== 'all') {
            const camp = campaigns.find(c => c.id === appliedFilters.selectedCampaignId);
            if (camp) {
              const isLinked = camp.nurtureJourneyIds?.includes(j.id);
              if (!isLinked) return false;
            } else {
              return false;
            }
          }
          return true;
        });

        if (filteredJourneys.length === 0) {
          return (
            <Card className="p-10 text-center bg-white border border-dashed border-slate-300 rounded-xl shadow-sm">
              <div className="h-12 w-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                <Search className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm">No matching journeys found</h3>
              <p className="text-xs text-slate-500 mt-1">Try adjusting your search query or campaign filter criteria.</p>
            </Card>
          );
        }

        const groupedData: { campaignId: string; campaignName: string; journeys: Journey[] }[] = [];
        
        campaigns.forEach(camp => {
          const campaignJourneys = filteredJourneys.filter(j => camp.nurtureJourneyIds?.includes(j.id));
          if (campaignJourneys.length > 0) {
            groupedData.push({
              campaignId: camp.id,
              campaignName: camp.name || 'Unnamed Campaign',
              journeys: campaignJourneys
            });
          }
        });
        
        const linkedJourneyIds = new Set(campaigns.flatMap(c => c.nurtureJourneyIds || []));
        const unlinkedJourneys = filteredJourneys.filter(j => !linkedJourneyIds.has(j.id));
        if (unlinkedJourneys.length > 0) {
          groupedData.push({
            campaignId: 'unlinked',
            campaignName: 'Unlinked Journeys',
            journeys: unlinkedJourneys
          });
        }

        const toggleGroup = (groupId: string) => {
          setCollapsedGroups(prev => ({
            ...prev,
            [groupId]: prev[groupId] === false ? true : false
          }));
        };

        return (
          <div className="space-y-4">
            {groupedData.map(group => {
              const isCollapsed = collapsedGroups[group.campaignId] !== false;
              const activeInGroup = group.journeys.filter(j => j.status === 'active').length;
              return (
                <div key={group.campaignId} className="space-y-3">
                  <div 
                    role="button"
                    tabIndex={0}
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.campaignId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleGroup(group.campaignId);
                      }
                    }}
                    className="flex items-center justify-between px-4 py-3.5 bg-white border border-slate-200/80 rounded-xl shadow-xs cursor-pointer hover:border-[#095c7b]/40 transition-all select-none"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>
                      <Folder className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="font-bold text-sm text-slate-800">{group.campaignName}</span>
                      <span className="text-[11px] bg-slate-100 text-slate-700 border border-slate-200/80 px-2.5 py-0.5 rounded-full font-bold tabular-nums">
                        {group.journeys.length} {group.journeys.length === 1 ? 'Journey' : 'Journeys'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeInGroup > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                          {activeInGroup} Active
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                        {isCollapsed ? 'Click to expand' : 'Click to collapse'}
                      </span>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-2 sm:pl-4">
                      {group.journeys.map(journey => (
                        <Card key={journey.id} className="group relative overflow-hidden bg-white border border-slate-200/80 rounded-xl shadow-sm hover:shadow-md hover:border-[#095c7b]/40 transition-all duration-200 flex flex-col justify-between">
                          <div className="p-5 space-y-4">
                            <div className="flex items-start justify-between gap-4">
                              <div className="space-y-1.5 min-w-0">
                                <CardTitle className="text-base font-bold text-slate-900 tracking-tight group-hover:text-[#095c7b] transition-colors truncate">
                                  {journey.name}
                                </CardTitle>
                                <div className="flex items-center gap-2 flex-wrap">
                                  {journey.status === 'active' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                                      </span>
                                      Active
                                    </span>
                                  ) : journey.status === 'paused' ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                                      Paused
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200">
                                      Draft
                                    </span>
                                  )}
                                  {journey.nodes?.[0]?.config?.autoEnroll && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                      <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                                      Auto-Enroll
                                    </span>
                                  )}
                                </div>
                              </div>
                              
                              <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-lg border border-slate-200/80 shrink-0">
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  title="Edit Journey"
                                  aria-label={`Edit ${journey.name}`}
                                  onClick={() => handleEditJourney(journey)}
                                  className="h-7 w-7 rounded-md text-slate-500 hover:text-[#095c7b] hover:bg-white hover:shadow-2xs transition-all cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  title={journey.status === 'active' ? 'Pause Journey' : 'Activate Journey'}
                                  aria-label={journey.status === 'active' ? `Pause ${journey.name}` : `Activate ${journey.name}`}
                                  onClick={() => toggleJourneyStatus(journey.id, journey.status)}
                                  className="h-7 w-7 rounded-md text-slate-500 hover:text-slate-800 hover:bg-white hover:shadow-2xs transition-all cursor-pointer"
                                >
                                  {journey.status === 'active' ? (
                                    <Pause className="h-3.5 w-3.5 text-amber-600 fill-amber-500/20" aria-hidden="true" />
                                  ) : (
                                    <Play className="h-3.5 w-3.5 text-emerald-600 fill-emerald-500/20" aria-hidden="true" />
                                  )}
                                </Button>
                                <Button 
                                  size="icon" 
                                  variant="ghost" 
                                  title="Delete Journey"
                                  aria-label={`Delete ${journey.name}`}
                                  onClick={() => deleteJourney(journey.id)}
                                  className="h-7 w-7 rounded-md text-slate-500 hover:text-rose-600 hover:bg-white hover:shadow-2xs transition-all cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>

                            <div className="pt-1">
                              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                Sequence Flow Preview
                              </div>
                              <MiniFlowPreview nodes={journey.nodes || []} />
                            </div>
                          </div>

                          <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between gap-3">
                            <div className="text-xs text-slate-600 font-semibold tabular-nums">
                              {journey.nodes?.length || 0} step{journey.nodes?.length === 1 ? '' : 's'} configured
                            </div>
                            {journey.status === 'active' ? (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="h-8 text-xs font-semibold bg-[#095c7b] hover:bg-[#074860] border-[#095c7b] text-white shadow-2xs shrink-0 gap-1.5 cursor-pointer" 
                                onClick={() => router.push(`/admin/marketing/nurture-journeys/${journey.id}/enroll`)}
                              >
                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Enroll Leads</span>
                              </Button>
                            ) : (
                              <Button 
                                variant="outline" 
                                size="sm" 
                                className="h-8 text-xs font-semibold bg-white hover:bg-slate-100 hover:text-slate-900 border-slate-200 text-slate-700 shadow-2xs shrink-0 gap-1.5 cursor-pointer" 
                                onClick={() => router.push(`/admin/marketing/nurture-journeys/${journey.id}/enroll`)}
                              >
                                <Eye className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                                <span>Preview Leads</span>
                              </Button>
                            )}
                          </div>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}
