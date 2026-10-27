
"use client"

import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getLeadsFromFirebase, subscribeLeadsFromFirebase, computeIsAiEnriched } from '@/services/firebase'
import { replaceTemplatePlaceholders, extractUserMobile } from '@/lib/template-replacer'
import { initiateOutboundCall, resolveUserTelephonyProvider } from '@/lib/telephony'
import { LeadStatusBadge } from '@/components/lead-status-badge'
import type { Lead, LeadStatus, Note, Activity, UserProfile, Contact, Franchisee } from '@/lib/types'
import { encryptLeadId } from '@/lib/localmile-security'
import { useEffect, useState, useMemo, useCallback, Fragment } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/hooks/use-auth'
import dynamic from 'next/dynamic'
import type { DialerInsightsData } from '@/components/dialer-insights-dialog'
import { usePerformance } from '@/hooks/use-performance';
import { useDialingSession } from '@/hooks/use-dialing-session'
import { updateLeadDialerRep, logActivity, bulkUpdateLeadDialerRep, getAllUsers, getAllFranchisees, getLastNote, getLastActivity, deleteLead, bulkMoveLeadsToBucket, mergeLeads, mergeMultipleLeads, addLeadsToMarketingList } from '@/services/firebase'

const DialerInsightsDialog = dynamic(() => import('@/components/dialer-insights-dialog').then(mod => mod.DialerInsightsDialog), { ssr: false })
const EnrichmentDialerReviewDialog = dynamic(() => import('@/components/leads/enrichment-dialer-review-dialog').then(mod => mod.EnrichmentDialerReviewDialog), { ssr: false })
const BatchEnrichmentDialog = dynamic(() => import('@/components/leads/batch-enrichment-dialog').then(mod => mod.BatchEnrichmentDialog), { ssr: false })
const AdminEnrichmentBatchesDialog = dynamic(() => import('@/components/leads/admin-enrichment-batches-dialog').then(mod => mod.AdminEnrichmentBatchesDialog), { ssr: false })
const MapModal = dynamic(() => import('@/components/map-modal').then(mod => mod.MapModal), { ssr: false })
const VisualIframeEditor = dynamic(() => import('@/components/ui/visual-iframe-editor').then(mod => mod.VisualIframeEditor), { ssr: false })

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { MoreHorizontal, UserX, UserCheck, MapPin, SlidersHorizontal, X, PhoneCall, UserPlus, Users, Filter, UserCog, Download, ArrowUpDown, History, PlayCircle, RefreshCw, XCircle, Trash2, Move, Calendar as CalendarIcon, AlertTriangle, GitMerge, Mail, Send, Loader2, ListFilter, PlusCircle, Check, ChevronsUpDown, Sparkles, ShieldCheck, Zap, CheckCircle2, Maximize2, Truck } from 'lucide-react'
import { EmailVerificationBadge } from '@/components/ui/email-verification-badge'
import { verifyEmailsClient } from '@/lib/verify-email-client'
import { EmailVerificationResult } from '@/lib/types'
import { Loader } from '@/components/ui/loader'
import { Checkbox } from '@/components/ui/checkbox'
import { firestore } from '@/lib/firebase'
import { collection, getDocs, doc, getDoc, query, where, collectionGroup } from 'firebase/firestore'
import { evaluateDuplicateScore } from '@/lib/duplicate-detector'
import { isMultiSiteBucket } from '@/lib/constants'
import { useToast } from '@/hooks/use-toast'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { CallAttemptBadge } from './call-attempt-badge'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { CustomBulkSelectControl } from '@/components/ui/custom-bulk-select-control'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { format, startOfDay, endOfDay } from 'date-fns'
import { MultiSelectCombobox, type Option } from './ui/multi-select-combobox'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { cn, parseDateString } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip"
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Calendar } from './ui/calendar'
import type { DateRange } from 'react-day-picker';
import { MoveToNurtureDialog } from './marketing/move-to-nurture-dialog';
import { AllocateBucketDialog } from './marketing/allocate-bucket-dialog';
import { MoveLeadDialog } from './move-lead-dialog';
import { canAssignToAm } from '@/lib/leave-utils';
import { canReassignLead, canChangeBucket, isAccountManagerUser } from '@/lib/lead-permissions';



type LeadWithDetails = Lead & { notes?: Note[], activity?: Activity[] };
type SortableLeadKeys = 'companyName' | 'status' | 'prospectPlusId' | 'customerStatus' | 'customerSource' | 'isAiEnriched';

export function getProspectPlusId(lead: Partial<Lead> & Record<string, any>): string {
  const pid = lead.prospectPlusId || lead.prospectplusId || lead.prospect_plus_id;
  if (pid && String(pid).trim() !== '' && String(pid).trim() !== 'undefined') {
    return String(pid).trim();
  }
  const entityId = lead.customerEntityId || lead.entityId;
  if (entityId && String(entityId).trim() !== '' && String(entityId).trim() !== 'undefined') {
    return String(entityId).trim();
  }
  const internalId = lead.internalid || (lead as any).salesRecordInternalId || lead.id;
  if (internalId && String(internalId).trim() !== '' && String(internalId).trim() !== 'undefined') {
    return String(internalId).trim();
  }
  return 'N/A';
}

export function hasLeadContact(lead: Partial<Lead> & Record<string, any>): boolean {
  if (typeof lead.contactCount === 'number' && lead.contactCount > 0) return true;
  if (Array.isArray(lead.contacts) && lead.contacts.length > 0) return true;
  
  const hasName = typeof lead.contactName === 'string' && lead.contactName.trim() !== '' && lead.contactName.trim().toLowerCase() !== 'n/a';
  const hasEmail = typeof lead.contactEmail === 'string' && lead.contactEmail.trim() !== '' && lead.contactEmail.trim().toLowerCase() !== 'n/a';
  const hasPhone = typeof lead.contactPhone === 'string' && lead.contactPhone.trim() !== '' && lead.contactPhone.trim().toLowerCase() !== 'n/a';
  
  return hasName || hasEmail || hasPhone;
}
type ExpandedLeadDetails = {
    note: Note | null;
    activity: Activity | null;
    loading: boolean;
};



function MergeLeadsDialog({ masterLead, similarLeads, isOpen, onOpenChange, onMerged }: { masterLead: Lead | null, similarLeads: Lead[], isOpen: boolean, onOpenChange: (open: boolean) => void, onMerged: () => void }) {
    const [selectedDuplicateIds, setSelectedDuplicateIds] = useState<string[]>([]);
    const [isMerging, setIsMerging] = useState(false);
    const { toast } = useToast();

    const filteredSimilarLeads = useMemo(() => {
        return similarLeads.filter(l => !isMultiSiteBucket(l));
    }, [similarLeads]);

    // Default all similar leads to checked when dialog opens or similarLeads change
    useEffect(() => {
        if (isOpen && filteredSimilarLeads.length > 0) {
            setSelectedDuplicateIds(filteredSimilarLeads.map(l => l.id));
        } else if (!isOpen) {
            setSelectedDuplicateIds([]);
        }
    }, [isOpen, filteredSimilarLeads]);

    const toggleLeadSelection = (leadId: string) => {
        setSelectedDuplicateIds(prev =>
            prev.includes(leadId) ? prev.filter(id => id !== leadId) : [...prev, leadId]
        );
    };

    const toggleSelectAll = () => {
        if (selectedDuplicateIds.length === filteredSimilarLeads.length) {
            setSelectedDuplicateIds([]);
        } else {
            setSelectedDuplicateIds(filteredSimilarLeads.map(l => l.id));
        }
    };

    const handleMerge = async () => {
        if (!masterLead || selectedDuplicateIds.length === 0) return;
        setIsMerging(true);
        try {
            const result = await mergeMultipleLeads(masterLead.id, selectedDuplicateIds);
            const lmNotice = result?.localMileMerged ? " Associated LocalMile Plus accounts and jobs were also merged." : "";
            toast({ 
                title: "Success", 
                description: `Successfully merged ${selectedDuplicateIds.length} duplicate lead(s) into ${masterLead.companyName}. Master lead main fields remain unchanged.${lmNotice}` 
            });
            onMerged();
            onOpenChange(false);
        } catch (error) {
            console.error("Merge error:", error);
            toast({ variant: "destructive", title: "Error", description: "Failed to merge leads." });
        } finally {
            setIsMerging(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-[#095c7b]">
                        <GitMerge className="h-5 w-5" /> Merge Potential Duplicates
                    </DialogTitle>
                    <DialogDescription>
                        Select duplicate lead(s) to merge into Master record <strong>{masterLead?.companyName}</strong>. 
                        Subcollection records (contacts, notes, activity, tasks, emails, scorecards, LocalMile jobs) and associated LocalMile Plus database accounts will be merged into the Master record — 
                        the Master lead's main collection fields will remain unchanged.
                    </DialogDescription>
                </DialogHeader>
                <div className="py-3 space-y-3">
                    <div className="flex items-center justify-between">
                        <Label className="font-semibold text-xs text-slate-700">Found Similar Lead(s)</Label>
                        <button
                            type="button"
                            onClick={toggleSelectAll}
                            className="text-xs text-[#095c7b] hover:underline font-medium"
                        >
                            {selectedDuplicateIds.length === filteredSimilarLeads.length ? 'Deselect All' : 'Select All'}
                        </button>
                    </div>
                    <ScrollArea className="h-56 border rounded-md p-2 bg-slate-50/50">
                        <div className="space-y-2.5">
                            {filteredSimilarLeads.map((lead) => {
                                const evalRes = masterLead ? evaluateDuplicateScore(masterLead, lead) : null;
                                const confidence = lead.duplicateConfidence || evalRes?.confidence || 'Low';
                                const reasons = lead.duplicateMatchReasons || evalRes?.matchedCriteria || ['Company Name'];
                                const isChecked = selectedDuplicateIds.includes(lead.id);

                                return (
                                    <div 
                                        key={lead.id} 
                                        onClick={() => toggleLeadSelection(lead.id)}
                                        className={`flex items-start space-x-3 p-3 border rounded-lg cursor-pointer transition-all ${
                                            isChecked 
                                                ? 'border-amber-400 bg-amber-50/60 shadow-xs' 
                                                : 'border-slate-200 bg-white hover:bg-slate-50'
                                        }`}
                                    >
                                        <Checkbox
                                            id={`merge-${lead.id}`}
                                            checked={isChecked}
                                            onCheckedChange={() => toggleLeadSelection(lead.id)}
                                            className="mt-1"
                                        />
                                        <Label htmlFor={`merge-${lead.id}`} className="font-normal flex flex-col cursor-pointer w-full space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className="font-semibold text-sm text-slate-900">{lead.companyName}</span>
                                                <Badge
                                                    variant="outline"
                                                    className={`text-[10px] px-2 py-0.5 font-medium ${
                                                        confidence === 'High'
                                                            ? 'bg-red-50 text-red-700 border-red-200'
                                                            : confidence === 'Medium'
                                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                            : 'bg-yellow-50 text-yellow-700 border-yellow-200'
                                                    }`}
                                                >
                                                    {confidence} Match ({evalRes?.score ?? 50}%)
                                                </Badge>
                                            </div>
                                            <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                                                <span><strong>City:</strong> {lead.address?.city || 'N/A'}</span>
                                                <span><strong>Phone:</strong> {lead.customerPhone || 'N/A'}</span>
                                                <span><strong>Email:</strong> {lead.customerServiceEmail || 'N/A'}</span>
                                            </div>
                                            <div className="text-xs text-slate-500 pt-0.5">
                                                <span className="font-medium text-slate-700">Matched on:</span> {reasons.join(', ')}
                                            </div>
                                            <div className="text-[11px] text-slate-400 pt-0.5">
                                                Bucket: {lead.bucket || 'outbound'} | Status: {lead.status}
                                            </div>
                                        </Label>
                                    </div>
                                );
                            })}
                        </div>
                    </ScrollArea>

                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                        <p className="font-bold flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-700" /> Selected for Merge ({selectedDuplicateIds.length}):
                        </p>
                        <p className="mt-0.5 text-[11px]">
                            {selectedDuplicateIds.length > 0
                                ? `The ${selectedDuplicateIds.length} checked duplicate lead(s) will have their subcollections and any associated LocalMile Plus accounts merged into ${masterLead?.companyName} and then be deleted. Master main fields will be preserved.`
                                : 'No duplicate leads checked. Please select at least one duplicate lead to merge.'}
                        </p>
                    </div>
                </div>
                <DialogFooter className="flex items-center justify-between sm:justify-end gap-2 border-t pt-3">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                    <Button 
                        onClick={handleMerge} 
                        disabled={selectedDuplicateIds.length === 0 || isMerging} 
                        className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                    >
                        {isMerging ? <Loader className="mr-2 h-4 w-4" /> : null}
                        Confirm Merge ({selectedDuplicateIds.length})
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export interface AddToMarketingListDialogProps {
    leads: Lead[];
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onLeadsAdded: () => void;
    existingLists: string[];
}

function CreatableListCombobox({
    options,
    value,
    onChange,
    placeholder
}: {
    options: string[];
    value: string;
    onChange: (val: string) => void;
    placeholder?: string;
}) {
    const [open, setOpen] = useState(false);
    const [inputValue, setInputValue] = useState('');

    const exactMatch = options.find(o => o.toLowerCase() === inputValue.toLowerCase());

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between font-normal"
                >
                    {value || placeholder || "Select or type list name..."}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command>
                    <CommandInput 
                        placeholder="Search or type new list..." 
                        value={inputValue} 
                        onValueChange={setInputValue} 
                    />
                    <CommandList>
                        <CommandEmpty>
                            {inputValue.trim() !== '' ? (
                                <div 
                                    className="p-2 cursor-pointer hover:bg-muted text-sm flex items-center gap-2"
                                    onClick={() => {
                                        onChange(inputValue.trim());
                                        setOpen(false);
                                        setInputValue('');
                                    }}
                                >
                                    <PlusCircle className="h-4 w-4 text-primary" />
                                    Create "{inputValue}"
                                </div>
                            ) : "No existing lists."}
                        </CommandEmpty>
                        <CommandGroup>
                            {inputValue.trim() !== '' && !exactMatch && (
                                <CommandItem
                                    value={inputValue.trim()}
                                    onSelect={() => {
                                        onChange(inputValue.trim());
                                        setOpen(false);
                                        setInputValue('');
                                    }}
                                    className="font-medium text-primary"
                                >
                                    <PlusCircle className="mr-2 h-4 w-4" />
                                    Create "{inputValue}"
                                </CommandItem>
                            )}
                            {options.map((option) => (
                                <CommandItem
                                    key={option}
                                    value={option}
                                    onSelect={() => {
                                        onChange(option);
                                        setOpen(false);
                                        setInputValue('');
                                    }}
                                >
                                    <Check
                                        className={cn(
                                            "mr-2 h-4 w-4",
                                            value === option ? "opacity-100" : "opacity-0"
                                        )}
                                    />
                                    {option}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

export function AddToMarketingListDialog({ leads, isOpen, onOpenChange, onLeadsAdded, existingLists }: AddToMarketingListDialogProps) {
    const [listName, setListName] = useState<string>('');
    const [noteText, setNoteText] = useState<string>('');
    const [isSaving, setIsSaving] = useState(false);
    const { toast } = useToast();
    const { user, userProfile } = useAuth();

    const handleSave = async () => {
        if (leads.length === 0 || !listName.trim()) {
            toast({ variant: 'destructive', title: 'Error', description: 'Please select leads and provide a list name.' });
            return;
        }
        if (!noteText.trim()) {
            toast({ variant: 'destructive', title: 'Error', description: 'Notes are mandatory when adding to a marketing list.' });
            return;
        }
        setIsSaving(true);
        try {
            const author = user?.displayName || user?.email || 'System';
            const isAccountManager = isAccountManagerUser(userProfile);
            await addLeadsToMarketingList(leads.map(l => l.id), listName.trim(), author, noteText.trim(), isAccountManager);
            toast({ title: 'Success', description: `${leads.length} lead(s) have been added to the marketing list: ${listName.trim()}` });
            onLeadsAdded();
            onOpenChange(false);
        } catch (error) {
            console.error("Failed to add leads to marketing list:", error);
            toast({ variant: 'destructive', title: 'Error', description: 'Could not add the selected leads to the list.' });
        } finally {
            setIsSaving(false);
        }
    };
    
    useEffect(() => {
        if (!isOpen) {
            setListName('');
            setNoteText('');
        }
    }, [isOpen]);

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Add {leads.length} Lead(s) to Marketing List</DialogTitle>
                    <DialogDescription>Type a new list name or choose an existing one.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    <div className="space-y-2">
                        <Label htmlFor="marketing-list-name">List Name</Label>
                        <CreatableListCombobox 
                            options={existingLists}
                            value={listName}
                            onChange={setListName}
                            placeholder="Select existing or type new..."
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="marketing-list-note">Notes <span className="text-red-500">*</span></Label>
                        <Textarea 
                            id="marketing-list-note"
                            placeholder="Why are you adding these leads to this marketing list?"
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            rows={3}
                            className="bg-slate-50 border-slate-200 rounded-lg text-xs"
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                    <Button onClick={handleSave} disabled={!listName.trim() || !noteText.trim() || isSaving}>
                        {isSaving ? <Loader/> : 'Add to List'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

const leadStatuses: LeadStatus[] = ['New', 'Priority Lead', 'Priority Field Lead', 'Contacted', 'In Progress', 'Connected', 'High Touch', 'Trialing ShipMate', 'Reschedule', 'In Qualification', 'Quote Sent', 'Quote Accepted', 'Qualified', 'Pre Qualified', 'Unqualified', 'LocalMile Pending', 'LocalMile Opportunity', 'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'Future Follow-up', 'LPO Opportunity', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];


interface LeadsClientPageProps {
  title?: string;
  initialBucket?: string;
}

export default function LeadsClientPage({ 
  title = "Outbound Leads", 
  initialBucket = "outbound" 
}: LeadsClientPageProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { isSessionActive, startSession, endSession } = useDialingSession();
  const { toast } = useToast();
  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';

  const [allLeads, setAllLeads] = useState<LeadWithDetails[]>([]);
  const [allDialers, setAllDialers] = useState<UserProfile[]>([]);

  const activeUserRoleUserNames = useMemo(() => {
    const set = new Set<string>();
    allDialers.forEach(u => {
      if (u.disabled) return;
      if (userProfile?.activeRole === 'Outbound Admin' && u.uid === 'mrSuI8158RN5vMumjIBq7Za8uTg2') return;
      const role = u.role || u.activeRole || '';
      const assignedRoles = u.assignedRoles || [];
      const isUserRole = role === 'user' || role.toLowerCase() === 'user' || assignedRoles.some(r => r === 'user' || r.toLowerCase() === 'user');
      if (isUserRole) {
        if (u.displayName) set.add(u.displayName);
        const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ');
        if (fullName) set.add(fullName);
        if (u.email) set.add(u.email);
      }
    });
    return set;
  }, [allDialers, userProfile]);

  const reassignUserList = useMemo(() => {
    if (userProfile?.activeRole === 'Outbound Admin') {
      return allDialers.filter(u => {
        if (u.disabled || u.uid === 'mrSuI8158RN5vMumjIBq7Za8uTg2') return false;
        const role = u.role || u.activeRole || '';
        const assignedRoles = u.assignedRoles || [];
        return role === 'user' || role.toLowerCase() === 'user' || assignedRoles.some(r => r === 'user' || r.toLowerCase() === 'user');
      });
    }
    return allDialers;
  }, [allDialers, userProfile]);
  const [loading, setLoading] = useState(true);
  const { setLoadTime, setPageName, setIsCustom } = usePerformance();
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    setIsCustom(true);
    setPageName(initialBucket === 'inbound' ? 'Inbound Leads' : 'Outbound Leads');
  }, [setIsCustom, setPageName, initialBucket]);
  const [selectedLeads, setSelectedLeads] = useState<string[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [isReassignDialogOpen, setIsReassignDialogOpen] = useState(false);
  const [reassignToUsers, setReassignToUsers] = useState<string[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: SortableLeadKeys; direction: 'ascending' | 'descending' } | null>(null);
  const [myLeadsPagination, setMyLeadsPagination] = useState<Record<string, number>>({});
  const [expandedDetails, setExpandedDetails] = useState<Record<string, ExpandedLeadDetails>>({});
  const [isStartingDialing, setIsStartingDialing] = useState(false);
  const [leadsToDelete, setLeadsToDelete] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBatchEnrichDialogOpen, setIsBatchEnrichDialogOpen] = useState(false);
  const [isBatchMonitorOpen, setIsBatchMonitorOpen] = useState(false);
  const [batchEnrichTargetIds, setBatchEnrichTargetIds] = useState<string[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [backgroundJob, setBackgroundJob] = useState<any | null>(null);
  const [isJobBannerDismissed, setIsJobBannerDismissed] = useState(false);
  const [allUsersState, setAllUsersState] = useState<UserProfile[]>([]);
  const [allFranchiseesState, setAllFranchiseesState] = useState<Franchisee[]>([]);
  const [isEnrichmentReviewOpen, setIsEnrichmentReviewOpen] = useState(false);
  const [enrichedLeadsToAssign, setEnrichedLeadsToAssign] = useState<Lead[]>([]);
  const [isMoveToNurtureDialogOpen, setIsMoveToNurtureDialogOpen] = useState(false);
  const [leadsToMoveToNurture, setLeadsToMoveToNurture] = useState<Lead[]>([]);
  const [isAllocateBucketDialogOpen, setIsAllocateBucketDialogOpen] = useState(false);
  const [leadsToAllocate, setLeadsToAllocate] = useState<Lead[]>([]);
  const [isMoveLeadDialogOpen, setIsMoveLeadDialogOpen] = useState(false);
  const [leadsToMove, setLeadsToMove] = useState<Lead[]>([]);
  const [idsForReassignment, setIdsForReassignment] = useState<string[]>([]);
  const [reassignQuantityMode, setReassignQuantityMode] = useState<'all' | 'custom'>('all');
  const [reassignCustomCount, setReassignCustomCount] = useState<string>('');
  const [reassignSelectionStrategy, setReassignSelectionStrategy] = useState<'random' | 'sequential'>('random');
  const [reassignDialerFilter, setReassignDialerFilter] = useState<string>('all');
  const [reassignStatusFilter, setReassignStatusFilter] = useState<string>('all');
  const [isMergeDialogOpen, setIsMergeDialogOpen] = useState(false);
  const [masterLeadForMerge, setMasterLeadForMerge] = useState<Lead | null>(null);
  const [similarLeadsForMerge, setSimilarLeadsForMerge] = useState<Lead[]>([]);
  const [isMarketingListDialogOpen, setIsMarketingListDialogOpen] = useState(false);
  const [templates, setTemplates] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [isBulkEmailDialogOpen, setIsBulkEmailDialogOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [isSendingEmails, setIsSendingEmails] = useState(false);
  const [senderType, setSenderType] = useState<'default' | 'me' | 'custom'>('default');
  const [customSenderEmail, setCustomSenderEmail] = useState<string>('');

  const [accountManagerMobile, setAccountManagerMobile] = useState<string>('');
  const [accountManagerCalendly, setAccountManagerCalendly] = useState<string>('');

  // Poll for active background enrichment job across logouts & sessions
  useEffect(() => {
    let isMounted = true;

    const checkActiveJob = async () => {
      try {
        const res = await fetch('/api/admin/leads/batch-enrich/job?active=true');
        if (!res.ok) return;
        const data = await res.json();
        if (isMounted) {
          if (data.success && data.job) {
            setBackgroundJob(data.job);
            if (!activeJobId && (data.job.status === 'running' || data.job.status === 'paused')) {
              setActiveJobId(data.job.id);
            }
          } else {
            setBackgroundJob(null);
          }
        }
      } catch (e) {
        // silent fail on network glitch
      }
    };

    checkActiveJob();
    const intervalTime = backgroundJob?.status === 'running' ? 3000 : 15000;
    const interval = setInterval(checkActiveJob, intervalTime);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [backgroundJob?.status, activeJobId]);
  const getCallCount = useCallback((lead: Lead) => {
    if (Array.isArray(lead.activity) && lead.activity.length > 0) {
      const callActs = lead.activity.filter(a => a.type === 'Call');
      if (callActs.length > 0) return callActs.length;
    }
    if (typeof lead.attemptCount === 'number' && lead.attemptCount > 0) return lead.attemptCount;
    if (typeof lead.totalCalls === 'number' && lead.totalCalls > 0) return lead.totalCalls;
    if (Array.isArray(lead.activity)) return lead.activity.filter(a => a.type === 'Call').length;
    return 0;
  }, []);

  useEffect(() => {
    const resolveAmDetails = async () => {
      const firstLeadId = selectedLeads[0];
      if (!firstLeadId) {
        setAccountManagerMobile('');
        setAccountManagerCalendly('');
        return;
      }
      const lead = allLeads.find(l => l.id === firstLeadId);
      const amAssigned = lead?.accountManagerAssigned;
      if (!amAssigned) {
        setAccountManagerMobile('');
        setAccountManagerCalendly(lead?.salesRepAssignedCalendlyLink || '');
        return;
      }
      try {
        const usersRef = collection(firestore, 'users');
        let matchedData: any = null;

        // Try UID
        const docRef = doc(usersRef, amAssigned);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          matchedData = docSnap.data();
        } else {
          // Try displayName
          const qDisplayName = query(usersRef, where('displayName', '==', amAssigned));
          const snapDisplayName = await getDocs(qDisplayName);
          if (!snapDisplayName.empty) {
            matchedData = snapDisplayName.docs[0].data();
          } else {
            // Check all docs
            const qAll = query(usersRef);
            const snapAll = await getDocs(qAll);
            const name = amAssigned.toLowerCase();
            const found = snapAll.docs.find(d => {
              const data = d.data();
              const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
              const dispName = (data.displayName || '').toLowerCase();
              const emailName = (data.email || '').split('@')[0].toLowerCase();
              return fullName === name || dispName === name || emailName === name || d.id === amAssigned;
            });
            if (found) {
              matchedData = found.data();
            }
          }
        }

        if (matchedData) {
          setAccountManagerMobile(matchedData.mobileNumber || matchedData.mobile || matchedData.phoneNumber || matchedData.phone || matchedData.aircallPhoneNumber || '');
          setAccountManagerCalendly(matchedData.calendlyLink || matchedData.calendly || lead?.salesRepAssignedCalendlyLink || '');
        } else {
          setAccountManagerMobile('');
          setAccountManagerCalendly(lead?.salesRepAssignedCalendlyLink || '');
        }
      } catch (error) {
        console.error("Error resolving AM details", error);
      }
    };
    resolveAmDetails();
  }, [selectedLeads, allLeads]);

  const [isVerifyingBulkRecipients, setIsVerifyingBulkRecipients] = useState(false);
  const [bulkEmailVerificationResults, setBulkEmailVerificationResults] = useState<Record<string, EmailVerificationResult>>({});

  const handleVerifyBulkRecipients = async () => {
    const targetEmails: string[] = [];
    selectedLeads.forEach(leadId => {
      const lead = allLeads.find(l => l.id === leadId);
      if (lead) {
        const email = lead.contacts?.find((c: any) => c.isPrimary)?.email || lead.contacts?.[0]?.email;
        if (email && email.includes('@')) {
          targetEmails.push(email);
        }
      }
    });

    if (targetEmails.length === 0) {
      toast({ title: 'No Emails Found', description: 'Selected leads have no valid email addresses.' });
      return;
    }

    setIsVerifyingBulkRecipients(true);
    try {
      const results = await verifyEmailsClient({ emails: targetEmails });
      const resultMap: Record<string, EmailVerificationResult> = {};
      results.forEach(r => {
        resultMap[r.email.toLowerCase().trim()] = r;
      });
      setBulkEmailVerificationResults(prev => ({ ...prev, ...resultMap }));

      const cachedCount = results.filter(r => r.cached).length;
      const apiCount = results.length - cachedCount;
      toast({
        title: 'Recipients Verified',
        description: `Verified ${results.length} email(s) (${apiCount} via Hunter.io API, ${cachedCount} from cache).`,
      });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Verification Error', description: err.message || 'Failed to verify recipients.' });
    } finally {
      setIsVerifyingBulkRecipients(false);
    }
  };

  const bulkEmailPreviewBody = useMemo(() => {
    if (!selectedTemplateId) return '';
    const selectedTemplate = templates.find(t => t.id === selectedTemplateId);
    const rawBody = selectedTemplate?.body || selectedTemplate?.htmlContent || selectedTemplate?.content || '';
    const lead = allLeads.find(l => l.id === selectedLeads[0]);
    let parsedBody = rawBody;
    if (lead) {
      const leadData = lead as any;
      const primaryContact = lead.contacts?.find((c: any) => c.isPrimary) || (lead.contacts?.[0] || null);
      const contactName = primaryContact?.name || 'Customer';
      const contactFirstName = contactName.split(' ')[0];
      const localMilePlusAuthLink = primaryContact?.localMilePlusAuthLink || '';

      const localMileLink = leadData.localMileRegistrationLink || (leadData.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(leadData.id)}` : '');
      const localMileActivationLink = primaryContact?.localMilePlusAuthLink || leadData.localMileActivationLink || localMileLink;
      const localMileSecurityCode = primaryContact?.securityCode || leadData.securityCode || leadData.localMileSecurityCode || '';
      const sofPublicLink = leadData.sofLink || (leadData as any).standingOrderFormLink || (leadData.id ? `https://prospectplus.com.au/sof/${encryptLeadId(leadData.id)}` : '');
      const amName = leadData.accountManagerAssigned || leadData.salesRepAssigned || '';

      parsedBody = replaceTemplatePlaceholders(parsedBody, {
        lead: leadData,
        contact: { ...primaryContact, name: contactName, firstName: contactFirstName, localMilePlusAuthLink },
        accountManager: {
          name: amName,
          mobile: accountManagerMobile,
          calendly: accountManagerCalendly
        },
        salesRep: leadData.salesRepAssigned || userProfile?.displayName || userProfile?.firstName || 'Representative',
        franchisee: {
          name: leadData.franchisee || 'MailPlus'
        },
        customLinks: {
          localMileLink,
          localMileActivationLink,
          localMileSecurityCode,
          sofLink: sofPublicLink,
          acceptUrl: leadData.acceptUrl || '',
          receiverName: leadData.receiverDetails?.name || '',
          receiverCompanyName: leadData.receiverDetails?.companyName || leadData.receiverDetails?.company || leadData.receiverCompanyName || '',
          receiverAddress: leadData.receiverDetails?.address || '',
          ticketNumber: leadData.ticketNumber || '',
          trackingIdentifier: leadData.trackingIdentifier || ''
        }
      });
    }
    return parsedBody;
  }, [selectedTemplateId, templates, selectedLeads, allLeads, userProfile, accountManagerMobile, accountManagerCalendly]);


  const LEADS_PER_PAGE = 10;
  const [paginationState, setPaginationState] = useState<Record<string, number>>({});
  const [filters, setFilters] = useState({
    prospectPlusId: '',
    companyName: '',
    status: [] as string[],
    franchisee: [] as string[],
    campaign: 'all',
    suburb: '',
    state: [] as string[],
    dateLeadEntered: undefined as DateRange | undefined,
    dateDialerAssigned: undefined as DateRange | undefined,
    source: [] as string[],
    entityId: '',
    bucket: initialBucket,
    customerStatus: [] as string[],
    aiEnrichment: (searchParams.get('aiEnriched') === 'enriched' || searchParams.get('enriched') === 'true'
      ? 'enriched'
      : searchParams.get('aiEnriched') === 'not_enriched' || searchParams.get('enriched') === 'false'
      ? 'not_enriched'
      : 'all') as 'all' | 'enriched' | 'not_enriched',
  });

  useEffect(() => {
    const aiParam = searchParams.get('aiEnriched') || searchParams.get('enriched');
    if (aiParam) {
      if (aiParam === 'enriched' || aiParam === 'true') {
        setFilters(prev => ({ ...prev, aiEnrichment: 'enriched' }));
      } else if (aiParam === 'not_enriched' || aiParam === 'false') {
        setFilters(prev => ({ ...prev, aiEnrichment: 'not_enriched' }));
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
      return;
    }
    
    let unsubscribe: (() => void) | undefined;

    if (user && userProfile) {
        setLoading(true);
        fetchData();

        let hasMeasuredTime = false;
        const timerLabel = `${initialBucket === 'inbound' ? 'Inbound' : 'Outbound'} Leads List - Load Time`;
        console.time(timerLabel);
        const startTimePerf = performance.now();

        const isDialerOnly = userProfile?.activeRole === 'user' || userProfile?.activeRole === 'Dialer' || userProfile?.activeRole === 'dialers';
        const dialerName = userProfile?.displayName || (userProfile?.firstName && userProfile?.lastName ? `${userProfile.firstName} ${userProfile.lastName}` : user?.displayName) || undefined;

        unsubscribe = subscribeLeadsFromFirebase(
          (leads) => {
            setAllLeads(leads);
            setLoading(false);
            if (!hasMeasuredTime) {
              hasMeasuredTime = true;
              console.timeEnd(timerLabel);
              setLoadTime(Math.round(performance.now() - startTimePerf));
            }
          },
          {
            franchisee: userProfile?.activeRole === 'Franchisee' ? userProfile.franchisee : undefined,
            bucket: initialBucket,
            dialerAssigned: isDialerOnly ? dialerName : undefined
          }
        );
    }

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };

  }, [user, authLoading, router, userProfile]);

  useEffect(() => {
    const fetchTemplatesAndCampaigns = async () => {
      try {
        const [templatesSnap, campaignsSnap] = await Promise.all([
          getDocs(collection(firestore, 'marketing_templates')),
          getDocs(collection(firestore, 'marketing_campaigns'))
        ]);
        setTemplates(templatesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        setCampaigns(campaignsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      } catch (error) {
        console.error('Failed to load templates or campaigns for quick send:', error);
      }
    };
    fetchTemplatesAndCampaigns();
  }, []);

  const groupedTemplates = useMemo(() => {
    const groups: { campaignId: string; campaignName: string; templates: any[] }[] = [];
    
    campaigns.forEach(camp => {
      const campName = (camp.name || '').toLowerCase();
      if (campName.includes('sales quotes') || campName.includes('quotes & sign up')) {
        return;
      }

      const campTemplates = templates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id));
      if (campTemplates.length > 0) {
        groups.push({
          campaignId: camp.id,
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

  const handleSendBulkEmail = async () => {
    if (userProfile?.activeRole?.toLowerCase() === 'user') {
      toast({ variant: 'destructive', title: 'Action Denied', description: 'Users with role user are not permitted to send emails from the leads page.' });
      return;
    }
    if (selectedLeads.length === 0 || !selectedTemplateId) {
      toast({ variant: 'destructive', title: 'Selection Error', description: 'Please select both leads and a template.' });
      return;
    }

    let finalSenderEmail: string | undefined = undefined;
    if (senderType === 'default') {
      if (userProfile?.activeRole === 'user') {
        finalSenderEmail = 'sales@mailplus.com.au';
      }
    } else if (senderType === 'me') {
      if (user?.email && user.email.endsWith('@mailplus.com.au')) {
        finalSenderEmail = user.email;
      } else {
        toast({
          variant: 'destructive',
          title: 'Authorization Error',
          description: 'Your logged-in email address must belong to the @mailplus.com.au domain to send emails.'
        });
        return;
      }
    } else if (senderType === 'custom') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!customSenderEmail || !emailRegex.test(customSenderEmail) || !customSenderEmail.endsWith('@mailplus.com.au')) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'Please specify a valid custom sender email ending with @mailplus.com.au.'
        });
        return;
      }
      finalSenderEmail = customSenderEmail;
    }

    setIsSendingEmails(true);
    try {
      const response = await fetch('/api/campaigns/send-direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadIds: selectedLeads,
          templateId: selectedTemplateId,
          customSenderEmail: finalSenderEmail
        })
      });

      const result = await response.json();
      if (result.success) {
        toast({
          title: 'Dispatch Successful',
          description: `Template sent directly to ${result.metrics.sent} lead contact(s). Bounces: ${result.metrics.bounced}.`
        });
        setSelectedLeads([]);
        setIsBulkEmailDialogOpen(false);
        setSelectedTemplateId('');
        setSenderType('default');
        setCustomSenderEmail('');
      } else {
        toast({
          variant: 'destructive',
          title: 'Send Failed',
          description: result.message || 'System failed to send the template email.'
        });
      }
    } catch (error: any) {
      console.error('Bulk send error:', error);
      toast({
        variant: 'destructive',
        title: 'Network Error',
        description: error.message || 'Unable to connect to the bulk send API.'
      });
    } finally {
      setIsSendingEmails(false);
    }
  };

  const fetchData = async () => {
    try {
        const [fetchedUsers, fetchedFrans] = await Promise.all([
            getAllUsers(),
            getAllFranchisees().catch(() => [])
        ]);
        setAllUsersState(fetchedUsers);
        setAllFranchiseesState(fetchedFrans);

        const dialers = fetchedUsers.filter(u => {
            if (u.disabled) return false;
            const roles = u.assignedRoles || [];
            const isDialer = roles.some(r => ['user', 'Dialer', 'dialers'].includes(r));
            const isAM = roles.some(r => ['Account Manager', 'Account Managers', 'account managers'].includes(r));
            return isDialer || (isAM && canAssignToAm(u));
        });
        setAllDialers(dialers);

    } catch (error) {
        toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch dialers.' });
    }
  }


  const handleRefresh = () => {
    setIsRefreshing(true);
    fetchData().finally(() => setIsRefreshing(false));
  };
  
  const requestSort = (key: SortableLeadKeys) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };
  
  const getSortIndicator = (key: SortableLeadKeys) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-2 h-4 w-4 opacity-0 group-hover:opacity-50" />;
    }
    return sortConfig.direction === 'ascending' ? '▲' : '▼';
  };

  const [currentPage, setCurrentPage] = useState(1);
  const handleFilterChange = (filterName: keyof typeof filters, value: string | string[] | DateRange | undefined) => {
    setFilters(prev => ({ ...prev, [filterName]: value }));
    setCurrentPage(1); 
  };

  const clearFilters = () => {
    setFilters({
      prospectPlusId: '',
      companyName: '',
      status: [],
      franchisee: [],
      campaign: 'all',
      suburb: '',
      state: [],
      dateLeadEntered: undefined,
      dateDialerAssigned: undefined,
      source: [],
      entityId: '',
      bucket: initialBucket,
      customerStatus: [],
      aiEnrichment: 'all',
    });
    setCurrentPage(1);
  };

  const isLeadEnriched = useCallback((lead: Lead): boolean => {
    return Boolean(lead.isAiEnriched || computeIsAiEnriched(lead));
  }, []);

  const filteredLeads = useMemo(() => {
    let leads = allLeads.filter(lead => {
      const isAccountManager = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';
      const loggedInAmName = userProfile?.displayName || [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ');
      if (isAccountManager && lead.accountManagerAssigned !== loggedInAmName) {
          return false;
      }

      if (userProfile?.activeRole === 'Outbound Admin') {
        const assignedRep = lead.dialerAssigned || lead.salesRepAssigned;
        if (!assignedRep || assignedRep === 'mrSuI8158RN5vMumjIBq7Za8uTg2' || !activeUserRoleUserNames.has(assignedRep)) {
          return false;
        }
      }
        
      const companyNameMatch = filters.companyName ? (lead.companyName.toLowerCase().includes(filters.companyName.toLowerCase()) || (lead.prospectPlusId && lead.prospectPlusId.toLowerCase().includes(filters.companyName.toLowerCase()))) : true;
      const prospectPlusIdMatch = filters.prospectPlusId ? (lead.prospectPlusId && lead.prospectPlusId.toLowerCase().includes(filters.prospectPlusId.toLowerCase())) : true;
      const statusMatch = filters.status.length > 0 ? filters.status.includes(lead.status) : true;
      const franchiseeMatch = filters.franchisee.length === 0 || (lead.franchisee && filters.franchisee.includes(lead.franchisee));
      const suburbMatch = filters.suburb ? lead.address?.city?.toLowerCase().includes(filters.suburb.toLowerCase()) : true;
      const stateMatch = filters.state.length === 0 || (
        Boolean(lead.address?.state) && filters.state.some(s => s.toLowerCase() === lead.address?.state?.trim().toLowerCase())
      );
      const isArchived = filters.bucket === 'inbound'
        ? ['Lost', 'Won', 'LPO Review', 'LPO Opportunity'].includes(lead.status)
        : ['Lost', 'Qualified', 'Appointment Booked', 'LPO Review', 'LPO Opportunity', 'Unqualified', 'Trialing ShipMate', 'Won', 'LocalMile Pending', 'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'In Qualification', 'Quote Sent', 'Quote Accepted'].includes(lead.status);
          // New bucket filtering logic
       let bucketMatch = true;
       if (filters.bucket !== 'all') {
           bucketMatch = lead.bucket === filters.bucket;
       } else {
           bucketMatch = lead.bucket !== 'nurture' && lead.bucket !== 'account_manager' && lead.bucket !== 'customer_success' && lead.bucket !== 'marketing' && lead.bucket !== 'lpo_plus';
       }
      
      const isFieldSalesLead = (lead.bucket === 'field_sales' || (lead.fieldSales === true && !lead.bucket)) && lead.status !== 'Priority Field Lead';

      let campaignMatch = true;
        if (filters.campaign && filters.campaign !== 'all') {
            const leadCampaign = (lead as Lead).campaign;
            const filterCampaign = filters.campaign;
            if (filterCampaign === 'D2D') {
              campaignMatch = leadCampaign === 'Door-to-Door Field Sales' || leadCampaign === 'Door-to-door Field Sales';
            } else {
              campaignMatch = leadCampaign === filterCampaign;
            }
        }
        
      const parsedDate = parseDateString(lead.dateLeadEntered);
      const dateLeadEnteredMatch = !filters.dateLeadEntered?.from || (parsedDate && parsedDate >= startOfDay(filters.dateLeadEntered.from) && parsedDate <= endOfDay(filters.dateLeadEntered.to || filters.dateLeadEntered.from));
      const parsedDialerDate = parseDateString(lead.assignedToDialerAt);
      const dateDialerAssignedMatch = !filters.dateDialerAssigned?.from || (parsedDialerDate && parsedDialerDate >= startOfDay(filters.dateDialerAssigned.from) && parsedDialerDate <= endOfDay(filters.dateDialerAssigned.to || filters.dateDialerAssigned.from));
      const sourceMatch = filters.source.length === 0 || (lead.customerSource && filters.source.includes(lead.customerSource));
      const entityIdMatch = filters.entityId ? lead.entityId?.toLowerCase().includes(filters.entityId.toLowerCase()) : true;
      const customerStatusMatch = filters.customerStatus.length === 0 || (lead.customerStatus && filters.customerStatus.includes(lead.customerStatus));

      const isEnriched = isLeadEnriched(lead);
      const aiEnrichmentMatch =
        filters.aiEnrichment === 'all' ||
        (filters.aiEnrichment === 'enriched' && isEnriched) ||
        (filters.aiEnrichment === 'not_enriched' && !isEnriched);

      return !isArchived && !isFieldSalesLead && companyNameMatch && prospectPlusIdMatch && statusMatch && franchiseeMatch && campaignMatch && suburbMatch && stateMatch && dateLeadEnteredMatch && dateDialerAssignedMatch && sourceMatch && entityIdMatch && bucketMatch && customerStatusMatch && aiEnrichmentMatch;
    });

    if (sortConfig !== null) {
      leads.sort((a, b) => {
        let aValue: any = '';
        let bValue: any = '';
        if (sortConfig.key === 'prospectPlusId') {
          aValue = getProspectPlusId(a);
          bValue = getProspectPlusId(b);
        } else if (sortConfig.key === 'customerSource') {
          aValue = a.customerSource || '';
          bValue = b.customerSource || '';
        } else if (sortConfig.key === 'isAiEnriched') {
          aValue = isLeadEnriched(a) ? 1 : 0;
          bValue = isLeadEnriched(b) ? 1 : 0;
        } else {
          aValue = a[sortConfig.key as keyof Lead] ?? '';
          bValue = b[sortConfig.key as keyof Lead] ?? '';
        }
        if (aValue < bValue) {
          return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
      });
    }
    return leads;
  }, [allLeads, filters, sortConfig]);

  const myLeads = useMemo(() => {
    if (user?.displayName) {
      const isInbound = filters.bucket === 'inbound';
      return filteredLeads.filter(lead => {
        const assignedToMe = isInbound 
          ? lead.salesRepAssigned === user.displayName 
          : lead.dialerAssigned === user.displayName;
        return assignedToMe || (userProfile?.activeRole === 'Franchisee' && lead.franchisee === userProfile.franchisee)
      });
    }
    return [];
  }, [filteredLeads, user, userProfile, filters.bucket]);

  const groupedMyLeads = useMemo(() => {
    return myLeads.reduce((acc, lead) => {
      const status = lead.status;
      if (!acc[status]) {
        acc[status] = [];
      }
      acc[status].push(lead);
      return acc;
    }, {} as Record<string, LeadWithDetails[]>);
  }, [myLeads]);

  const groupedAssignedLeads = useMemo(() => {
    const isInbound = filters.bucket === 'inbound';
    const assignedLeads = filteredLeads.filter(lead => 
      isInbound ? !!lead.salesRepAssigned : !!lead.dialerAssigned
    );
    
    return assignedLeads.reduce((acc, lead) => {
      const assignee = (isInbound ? lead.salesRepAssigned : lead.dialerAssigned)!;
      const status = lead.status;

      if (!acc[assignee]) {
        acc[assignee] = {};
      }
      if (!acc[assignee][status]) {
        acc[assignee][status] = [];
      }
      acc[assignee][status].push(lead);

      return acc;
    }, {} as Record<string, Record<string, LeadWithDetails[]>>);
  }, [filteredLeads, filters.bucket]);


  const unassignedLeads = useMemo(() => {
    const isInbound = filters.bucket === 'inbound';
    return filteredLeads.filter(lead => 
      isInbound ? !lead.salesRepAssigned : !lead.dialerAssigned
    );
  }, [filteredLeads, filters.bucket]);

  const groupedUnassignedLeads = useMemo(() => {
    return unassignedLeads.reduce((acc, lead) => {
      const status = lead.status;
      if (!acc[status]) {
        acc[status] = [];
      }
      acc[status].push(lead);
      return acc;
    }, {} as Record<string, LeadWithDetails[]>);
  }, [unassignedLeads]);

  const reassignScopeInfo = useMemo(() => {
    if (idsForReassignment.length === 0) {
      return { dialers: [], statuses: [], unassignedCount: 0, filteredPool: [] };
    }
    const leadMap = new Map(allLeads.map(l => [l.id, l]));
    const isInbound = filters.bucket === 'inbound';
    const leads = idsForReassignment.map(id => leadMap.get(id)).filter(Boolean) as LeadWithDetails[];

    const dialerCounts = new Map<string, number>();
    let unassigned = 0;
    leads.forEach(l => {
      const rawRep = isInbound ? l.salesRepAssigned : l.dialerAssigned;
      const isUnassigned =
        !rawRep ||
        typeof rawRep !== 'string' ||
        rawRep.trim() === '' ||
        rawRep.trim().toLowerCase() === 'unassigned' ||
        rawRep.trim().toLowerCase() === 'undefined' ||
        rawRep.trim().toLowerCase() === 'null';

      if (isUnassigned) {
        unassigned++;
      } else {
        const rep = rawRep.trim();
        dialerCounts.set(rep, (dialerCounts.get(rep) || 0) + 1);
      }
    });

    const leadsMatchingDialer = leads.filter(l => {
      const rawRep = isInbound ? l.salesRepAssigned : l.dialerAssigned;
      const isUnassigned =
        !rawRep ||
        typeof rawRep !== 'string' ||
        rawRep.trim() === '' ||
        rawRep.trim().toLowerCase() === 'unassigned' ||
        rawRep.trim().toLowerCase() === 'undefined' ||
        rawRep.trim().toLowerCase() === 'null';

      if (reassignDialerFilter === 'unassigned') return isUnassigned;
      if (reassignDialerFilter !== 'all') return !isUnassigned && rawRep.trim() === reassignDialerFilter;
      return true;
    });

    const statusCounts = new Map<string, number>();
    leadsMatchingDialer.forEach(l => {
      const st = l.status || 'Unknown';
      statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
    });

    const filtered = leadsMatchingDialer.filter(l => {
      if (reassignStatusFilter === 'all') return true;
      return (l.status || 'Unknown') === reassignStatusFilter;
    });

    return {
      dialers: Array.from(dialerCounts.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name)),
      unassignedCount: unassigned,
      statuses: Array.from(statusCounts.entries()).map(([status, count]) => ({ status, count })).sort((a, b) => a.status.localeCompare(b.status)),
      filteredPool: filtered.map(l => l.id),
    };
  }, [idsForReassignment, allLeads, filters.bucket, reassignDialerFilter, reassignStatusFilter]);

  const escapeCsvCell = (cellData: any) => {
    if (cellData === null || cellData === undefined) {
        return '';
    }
    const stringData = String(cellData);
    if (stringData.includes('"') || stringData.includes(',') || stringData.includes('\n')) {
        return `"${stringData.replace(/"/g, '""')}"`;
    }
    return stringData;
  };

  const getContactFirstAndLastName = (contact?: Partial<Contact>) => {
    if (!contact) return { firstName: '', lastName: '' };
    if (contact.firstName) {
      const lastName = contact.name ? contact.name.replace(contact.firstName, '').trim() : '';
      return { firstName: contact.firstName, lastName };
    }
    if (contact.name) {
      const parts = contact.name.trim().split(/\s+/);
      const firstName = parts[0] || '';
      const lastName = parts.slice(1).join(' ') || '';
      return { firstName, lastName };
    }
    return { firstName: '', lastName: '' };
  };

  const generateLeadsRows = (leads: Lead[]) => {
      const rows: string[][] = [];
      for (const lead of leads) {
          const contacts = lead.contacts || [];
          const c1 = getContactFirstAndLastName(contacts[0]);
          const c2 = getContactFirstAndLastName(contacts[1]);
          const c3 = getContactFirstAndLastName(contacts[2]);

          const addrs = lead.additionalAddresses || [];
          const a2 = addrs[0];
          const a3 = addrs[1];

          const row = [
              escapeCsvCell(lead.companyName),
              escapeCsvCell(lead.prospectPlusId || ''),
              escapeCsvCell(lead.websiteUrl),
              escapeCsvCell(lead.customerPhone),
              escapeCsvCell(lead.customerServiceEmail),
              escapeCsvCell(lead.abn),
              escapeCsvCell(lead.address?.street),
              escapeCsvCell(lead.address?.city),
              escapeCsvCell(lead.address?.state),
              escapeCsvCell(lead.address?.zip),
              escapeCsvCell(lead.address?.country),
              // Postal Address
              escapeCsvCell(lead.postalAddress?.street),
              escapeCsvCell(lead.postalAddress?.city),
              escapeCsvCell(lead.postalAddress?.state),
              escapeCsvCell(lead.postalAddress?.zip),
              // Address 2 (Tagged)
              escapeCsvCell(a2?.tag),
              escapeCsvCell(a2?.street),
              escapeCsvCell(a2?.city),
              escapeCsvCell(a2?.state),
              escapeCsvCell(a2?.zip),
              // Address 3 (Tagged)
              escapeCsvCell(a3?.tag),
              escapeCsvCell(a3?.street),
              escapeCsvCell(a3?.city),
              escapeCsvCell(a3?.state),
              escapeCsvCell(a3?.zip),
              escapeCsvCell(lead.id),
              escapeCsvCell(lead.entityId),
              escapeCsvCell(lead.status),
              escapeCsvCell(lead.statusReason),
              escapeCsvCell(lead.franchisee),
              escapeCsvCell(lead.dialerAssigned),
              escapeCsvCell(lead.salesRepAssigned),
              escapeCsvCell(filters.bucket === 'inbound' ? lead.salesRepAssigned : lead.dialerAssigned),
              escapeCsvCell(lead.industryCategory),
              escapeCsvCell(lead.industrySubCategory),
              escapeCsvCell(lead.aiScore),
              escapeCsvCell(lead.aiReason),
              escapeCsvCell(lead.discoveryData?.score),
              escapeCsvCell(lead.discoveryData?.routingTag),
              escapeCsvCell(lead.discoveryData?.postOfficeRelationship),
              escapeCsvCell(lead.discoveryData?.logisticsSetup),
              escapeCsvCell(lead.discoveryData?.shippingVolume),
              escapeCsvCell(lead.discoveryData?.expressVsStandard),
              escapeCsvCell(lead.discoveryData?.packageType?.join('; ')),
              escapeCsvCell(lead.discoveryData?.currentProvider?.join('; ')),
              escapeCsvCell(lead.discoveryData?.eCommerceTech?.join('; ')),
              escapeCsvCell(lead.discoveryData?.sameDayCourier),
              escapeCsvCell(lead.discoveryData?.decisionMakerName),
              escapeCsvCell(lead.discoveryData?.painPoints),
              // Contact 1
              escapeCsvCell(c1.firstName),
              escapeCsvCell(c1.lastName),
              escapeCsvCell(contacts[0]?.title),
              escapeCsvCell(contacts[0]?.email),
              escapeCsvCell(contacts[0]?.phone),
              // Contact 2
              escapeCsvCell(c2.firstName),
              escapeCsvCell(c2.lastName),
              escapeCsvCell(contacts[1]?.title),
              escapeCsvCell(contacts[1]?.email),
              escapeCsvCell(contacts[1]?.phone),
              // Contact 3
              escapeCsvCell(c3.firstName),
              escapeCsvCell(c3.lastName),
              escapeCsvCell(contacts[2]?.title),
              escapeCsvCell(contacts[2]?.email),
              escapeCsvCell(contacts[2]?.phone),
          ];

          rows.push(row);
      }
      return rows;
  };

  const downloadCsv = (headers: string[], rows: string[][], filename: string) => {
      const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
  };

  const leadExportHeaders = [
    'Company Name', 'Prospect+ ID', 'Website URL', 'Company Phone', 'Company Email', 'ABN', 'Street Address', 'Suburb / City', 'State', 'Postcode', 'Country',
    'Postal Street Address', 'Postal Suburb / City', 'Postal State', 'Postal Postcode',
    'Address 2 Tag', 'Address 2 Street', 'Address 2 Suburb / City', 'Address 2 State', 'Address 2 Postcode',
    'Address 3 Tag', 'Address 3 Street', 'Address 3 Suburb / City', 'Address 3 State', 'Address 3 Postcode',
    'Internal ID', 'Customer ID', 'Status', 'Status Reason', 'Franchisee', 'Dialer Assigned', 'Sales Rep Assigned', 'Allocated To', 'Industry', 'Sub-Industry', 'AI Score', 'AI Reason',
    'Discovery Score', 'Discovery Routing Tag', 'Post Office Relationship', 'Logistics Setup', 'Shipping Volume', 'Express vs Standard', 'Package Types', 'Current Providers', 'E-commerce Tech', 'Same Day Courier', 'Decision Maker', 'Pain Points',
    'Contact 1 First Name', 'Contact 1 Last Name', 'Contact 1 Title', 'Contact 1 Email', 'Contact 1 Phone',
    'Contact 2 First Name', 'Contact 2 Last Name', 'Contact 2 Title', 'Contact 2 Email', 'Contact 2 Phone',
    'Contact 3 First Name', 'Contact 3 Last Name', 'Contact 3 Title', 'Contact 3 Email', 'Contact 3 Phone'
  ];

  const handleExportAll = async () => {
    toast({ title: 'Starting Export', description: 'Fetching all lead data. This may take a moment...' });
    try {
        const allLeadsData = await getLeadsFromFirebase({ 
            summary: false,
            franchisee: userProfile?.activeRole === 'Franchisee' ? userProfile.franchisee : undefined
        });

        const rows = generateLeadsRows(allLeadsData);
        downloadCsv(leadExportHeaders, rows, `all_leads_export_${new Date().toISOString().split('T')[0]}.csv`);
        
        toast({ title: 'Export Complete', description: `${allLeadsData.length} leads have been exported.` });

    } catch (error) {
        console.error("Failed to export all leads:", error);
        toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export all leads.' });
    }
  };

  const handleExportSelected = async () => {
    if (selectedLeads.length === 0) return;
    
    toast({ title: 'Starting Export', description: `Fetching data for ${selectedLeads.length} selected leads...` });
    try {
        const selectedLeadsData = await getLeadsFromFirebase({ 
            leadIds: selectedLeads,
            summary: false
        });

        const rows = generateLeadsRows(selectedLeadsData);
        downloadCsv(leadExportHeaders, rows, `selected_leads_export_${new Date().toISOString().split('T')[0]}.csv`);
        
        toast({ title: 'Export Complete', description: `${selectedLeadsData.length} leads have been exported.` });

    } catch (error) {
        console.error("Failed to export selected leads:", error);
        toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export selected leads.' });
    }
  };

  const handleExportMyLeads = async () => {
    toast({ title: 'Starting Export', description: `Fetching full data for ${myLeads.length} leads...` });
    try {
        const leadIds = myLeads.map(l => l.id);
        const fullLeadsData = await getLeadsFromFirebase({ 
            summary: false,
            leadIds: leadIds
        });

        const rows = generateLeadsRows(fullLeadsData);
        downloadCsv(leadExportHeaders, rows, `my_leads_export_${new Date().toISOString().split('T')[0]}.csv`);
        
        toast({ title: 'Export Complete', description: `${fullLeadsData.length} leads have been exported.` });

    } catch (error) {
        console.error("Failed to export my leads:", error);
        toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export my leads.' });
    }
  };

  const handleExportAllAssigned = async () => {
    const assignedLeads = filteredLeads.filter(l => l.dialerAssigned || l.salesRepAssigned);
    if (assignedLeads.length === 0) return;
    
    toast({ title: 'Starting Export', description: `Fetching full data for ${assignedLeads.length} leads...` });
    try {
        const leadIds = assignedLeads.map(l => l.id);
        const fullLeadsData = await getLeadsFromFirebase({ 
            summary: false,
            leadIds: leadIds
        });

        const rows = generateLeadsRows(fullLeadsData);
        downloadCsv(leadExportHeaders, rows, `all_assigned_leads_${new Date().toISOString().split('T')[0]}.csv`);
        
        toast({ title: 'Export Complete', description: `${fullLeadsData.length} leads have been exported.` });

    } catch (error) {
        console.error("Failed to export all assigned leads:", error);
        toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export assigned leads.' });
    }
  };

  const handleStartDialing = async (leads: LeadWithDetails[], startingFromLeadId?: string) => {
    if (leads.length === 0 || isStartingDialing) return;
    
    setIsStartingDialing(true);

    let sortedLeadIds = leads.map(l => l.id);

    if (startingFromLeadId) {
        const startIndex = sortedLeadIds.indexOf(startingFromLeadId);
        if (startIndex !== -1) {
            sortedLeadIds = [
                ...sortedLeadIds.slice(startIndex),
                ...sortedLeadIds.slice(0, startIndex)
            ];
        }
    }
    
    const currentUrl = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/leads';
    await startSession(sortedLeadIds, currentUrl);
    setIsStartingDialing(false);
    router.push(`/leads/${sortedLeadIds[0]}`);
  };

  const handleEndSession = async () => {
    await endSession();
  };


  const handleBulkUnassign = async (idsToUnassign: string[]) => {
    if (userProfile?.activeRole === 'Outbound Admin') {
      toast({ variant: 'destructive', title: 'Action Denied', description: 'Outbound Admins cannot unassign leads.' });
      return;
    }
    if (idsToUnassign.length === 0) return;
    try {
      const isInbound = filters.bucket === 'inbound';
      const updateData = isInbound ? { salesRepAssigned: undefined } : { dialerAssigned: undefined };
      await bulkUpdateLeadDialerRep(idsToUnassign, [null], isInbound);
      
      const updatedLeads = allLeads.map(lead =>
        idsToUnassign.includes(lead.id) ? { ...lead, ...updateData } : lead
      );
      setAllLeads(updatedLeads);
      toast({ title: "Success", description: `${idsToUnassign.length} lead(s) unassigned.` });
      setSelectedLeads([]);
    } catch (error) {
      console.error("Failed to bulk unassign leads:", error);
      toast({ variant: "destructive", title: "Error", description: "Failed to unassign leads." });
    }
  };
  
  const handleBulkAssign = async () => {
    if (selectedLeads.length === 0 || !user?.displayName) return;
    try {
        const isInbound = filters.bucket === 'inbound';
        const updateData = isInbound ? { salesRepAssigned: user.displayName! } : { dialerAssigned: user.displayName! };
        await bulkUpdateLeadDialerRep(selectedLeads, [user.displayName], isInbound);
        
        const updatedLeads = allLeads.map(lead =>
            selectedLeads.includes(lead.id) ? { ...lead, ...updateData } : lead
        );
        setAllLeads(updatedLeads);
        toast({ title: "Success", description: `${selectedLeads.length} lead(s) assigned to you.` });
        setSelectedLeads([]);
    } catch (error) {
        console.error("Failed to bulk assign leads:", error);
        toast({ variant: "destructive", title: "Error", description: "Failed to assign leads." });
    }
  };

  const handleBatchEnrich = () => {
    if (selectedLeads.length === 0) return;
    const targetLeads = allLeads.filter(l => selectedLeads.includes(l.id));
    setBatchEnrichTargetIds([...selectedLeads]);
    setEnrichedLeadsToAssign(targetLeads);
    // STEP 1: Ask user which dialer(s) to assign to BEFORE enrichment begins
    setIsEnrichmentReviewOpen(true);
  };

  const handleSingleLeadEnrich = (lead: Lead) => {
    setSelectedLeads([lead.id]);
    setBatchEnrichTargetIds([lead.id]);
    setEnrichedLeadsToAssign([lead]);
    setIsEnrichmentReviewOpen(true);
  };

  const renderAiEnrichmentCell = (lead: Lead) => {
    if (isLeadEnriched(lead)) {
      const ecom = lead.ecommercePlatform || lead.shopifyDetected;
      const showEcom = ecom && !['no', 'none', 'not detected', 'not checked', 'false'].includes(ecom.toLowerCase().trim());
      const formattedDate = lead.enrichedAt ? (() => {
        try {
          const d = new Date(lead.enrichedAt);
          return !isNaN(d.getTime()) ? format(d, 'PP') : null;
        } catch {
          return null;
        }
      })() : null;

      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 flex items-center gap-1 w-fit font-medium cursor-help">
                <Sparkles className="w-3 h-3 text-emerald-600" />
                Enriched
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="text-xs max-w-xs space-y-1.5 p-3">
              <div className="flex items-center gap-1.5 font-bold text-slate-900 border-b border-slate-100 pb-1">
                <Sparkles className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>AI &amp; Agent Reach Enriched</span>
              </div>
              {lead.enrichedBy && <p className="text-slate-600 text-[11px]">By: {lead.enrichedBy}</p>}
              {formattedDate && <p className="text-slate-500 text-[11px]">Date: {formattedDate}</p>}
              {showEcom && <p className="text-emerald-700 font-medium">eCommerce: {ecom}</p>}
              {lead.hasMultipleBranches && <p className="text-blue-700 font-medium">Branches: {lead.totalBranchCount || 'Multiple'}</p>}
              {lead.hasPoBox && <p className="text-amber-700 font-medium">PO Box Detected</p>}
              {(lead.decisionMakerName || lead.agentReachDossier?.decisionMakers?.[0]?.name) && (
                <p className="text-sky-700 font-medium flex items-center gap-1">
                  <Users className="w-3 h-3 text-sky-600 shrink-0" />
                  <span>Contact: {lead.decisionMakerName || lead.agentReachDossier?.decisionMakers?.[0]?.name} {lead.decisionMakerTitle ? `(${lead.decisionMakerTitle})` : ''}</span>
                </p>
              )}
              {(lead.agentReachDossier?.logisticsSignals?.carrierDetected && lead.agentReachDossier.logisticsSignals.carrierDetected.length > 0) && (
                <p className="text-emerald-700 font-medium flex items-center gap-1">
                  <Truck className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>Carriers: {lead.agentReachDossier.logisticsSignals.carrierDetected.join(', ')}</span>
                </p>
              )}
              {lead.prospectSummary && (
                <p className="text-slate-600 text-[11px] line-clamp-2 italic pt-1 border-t border-slate-100">
                  &ldquo;{lead.prospectSummary}&rdquo;
                </p>
              )}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      );
    }

    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleSingleLeadEnrich(lead);
              }}
              className="group inline-flex items-center text-left"
            >
              <Badge variant="outline" className="bg-slate-50 text-slate-400 border-slate-200 group-hover:border-[#095c7b]/40 group-hover:bg-[#095c7b]/10 group-hover:text-[#095c7b] flex items-center gap-1 w-fit text-xs transition-colors cursor-pointer">
                <Sparkles className="w-3 h-3 text-slate-400 group-hover:text-[#095c7b]" />
                Not Enriched
              </Badge>
            </button>
          </TooltipTrigger>
          <TooltipContent className="text-xs">
            Click to enrich with AI Crawl &amp; Agent Reach Deep Intelligence
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  };

  const handleConfirmAndStartEnrichment = async (
    reassignments: Array<{ leadId: string; targetDialer: string }> | null
  ) => {
    setIsEnrichmentReviewOpen(false);

    // 1. Prepare target assignments to pass to the background enrichment job.
    // The server worker will reassign each lead to its target dialer ONLY AFTER successful enrichment.
    const leadAssignmentsMap: Record<string, string> = {};
    const assignedDialersList: string[] = [];
    if (reassignments && reassignments.length > 0) {
      reassignments.forEach(r => {
        leadAssignmentsMap[r.leadId] = r.targetDialer;
      });
      assignedDialersList.push(...Array.from(new Set(reassignments.map(r => r.targetDialer))));
    }

    // 2. Create and start cloud background job
    try {
      const leadNamesMap: Record<string, string> = {};
      batchEnrichTargetIds.forEach(id => {
        const found = allLeads.find(l => l.id === id);
        if (found) {
          leadNamesMap[id] = found.companyName || `Lead #${id.slice(0, 6)}`;
        }
      });

      const response = await fetch('/api/admin/leads/batch-enrich/job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          leadIds: batchEnrichTargetIds,
          leadNames: leadNamesMap,
          leadAssignments: leadAssignmentsMap,
          assignedDialers: assignedDialersList,
          isInbound: filters.bucket === 'inbound',
          requestorUid: userProfile?.uid || user?.uid,
        }),
      });

      const data = await response.json();
      if (response.ok && data.success && data.jobId) {
        setActiveJobId(data.jobId);
        setIsBatchEnrichDialogOpen(true);
        setSelectedLeads([]);
        setIsJobBannerDismissed(false);
        toast({
          title: "AI & Agent Reach Enrichment Running in Cloud",
          description: reassignments && reassignments.length > 0
            ? `Processing ${batchEnrichTargetIds.length} lead(s) with AI crawl, carrier detection, & LinkedIn decision makers. Dialers will be automatically assigned upon successful enrichment.`
            : `Processing ${batchEnrichTargetIds.length} lead(s) with AI & Agent Reach. Safe to close browser or log out anytime!`,
        });
      } else {
        throw new Error(data.error || 'Failed to start cloud enrichment job');
      }
    } catch (error: any) {
      console.error("Failed to launch batch enrichment job:", error);
      toast({
        title: "Enrichment Error",
        description: error.message || "Failed to start enrichment job",
        variant: "destructive",
      });
    }
  };

  const handleBatchEnrichComplete = (enrichedLeadIds: string[]) => {
    handleRefresh();
    toast({
      title: "Batch Enrichment Finished",
      description: "Leads have been successfully enriched and updated.",
    });
  };
  
  const handleBulkReassign = async () => {
    if (idsForReassignment.length === 0 || reassignToUsers.length === 0) return;
    const pool = reassignScopeInfo.filteredPool.length > 0 ? reassignScopeInfo.filteredPool : idsForReassignment;
    let targetIdsToReassign = pool;

    const totalInPool = pool.length;
    const parsedCount = parseInt(reassignCustomCount, 10);
    const effectiveCount = reassignQuantityMode === 'custom' && !isNaN(parsedCount) && parsedCount > 0
      ? Math.min(parsedCount, totalInPool)
      : totalInPool;

    if (reassignQuantityMode === 'custom' && effectiveCount < totalInPool) {
      if (reassignSelectionStrategy === 'random') {
        targetIdsToReassign = [...pool].sort(() => 0.5 - Math.random()).slice(0, effectiveCount);
      } else {
        targetIdsToReassign = pool.slice(0, effectiveCount);
      }
    }

    try {
        const isInbound = filters.bucket === 'inbound';
        await bulkUpdateLeadDialerRep(targetIdsToReassign, reassignToUsers, isInbound);
        
        const assignedLeadsMap = new Map<string, string>();
        targetIdsToReassign.forEach((leadId, index) => {
            const userToAssign = reassignToUsers[index % reassignToUsers.length];
            assignedLeadsMap.set(leadId, userToAssign);
        });

        const updatedLeads = allLeads.map(lead => {
            if (assignedLeadsMap.has(lead.id)) {
                const assignee = assignedLeadsMap.get(lead.id)!;
                return isInbound 
                    ? { ...lead, salesRepAssigned: assignee } 
                    : { ...lead, dialerAssigned: assignee };
            }
            return lead;
        });
        setAllLeads(updatedLeads);

        toast({ 
          title: "Success", 
          description: `${targetIdsToReassign.length} lead(s) ${reassignQuantityMode === 'custom' ? `(out of ${totalInPool} scoped)` : ''} reassigned to ${reassignToUsers.length} user(s).` 
        });
    } catch (error) {
        console.error("Failed to bulk reassign leads:", error);
        toast({ variant: "destructive", title: "Error", description: "Failed to reassign leads." });
    } finally {
        setSelectedLeads(prev => prev.filter(id => !targetIdsToReassign.includes(id)));
        setIdsForReassignment([]);
        setReassignToUsers([]);
        setReassignQuantityMode('all');
        setReassignCustomCount('');
        setReassignDialerFilter('all');
        setReassignStatusFilter('all');
        setIsReassignDialogOpen(false);
    }
  };

  const handleSelectLead = (leadId: string, checked: boolean | 'indeterminate') => {
    if (checked) {
      setSelectedLeads(prev => [...prev, leadId]);
    } else {
      setSelectedLeads(prev => prev.filter(id => id !== leadId));
    }
  };

  const handleSelectAllInGroup = (leadsInGroup: LeadWithDetails[]) => {
      const leadIdsInGroup = leadsInGroup.map(l => l.id);
      const isChecked = leadIdsInGroup.length > 0 && leadIdsInGroup.every(id => selectedLeads.includes(id));
      
      let newSelectedLeads = [...selectedLeads];
      if (isChecked) {
          newSelectedLeads = newSelectedLeads.filter(id => !leadIdsInGroup.includes(id));
      } else {
          newSelectedLeads = [...new Set([...newSelectedLeads, ...leadIdsInGroup])];
      }
      setSelectedLeads(newSelectedLeads);
  };

  const handleUnassign = async (leadId: string) => {
    if (userProfile?.activeRole === 'Outbound Admin') {
      toast({ variant: 'destructive', title: 'Action Denied', description: 'Outbound Admins cannot unassign leads.' });
      return;
    }
    try {
      const isInbound = filters.bucket === 'inbound';
      await updateLeadDialerRep(leadId, null, isInbound);
      const updatedLeads = allLeads.map(lead => {
        if (lead.id === leadId) {
            return isInbound ? { ...lead, salesRepAssigned: undefined } : { ...lead, dialerAssigned: undefined };
        }
        return lead;
      });
      setAllLeads(updatedLeads);
      toast({ title: "Success", description: "Lead unassigned." });
    } catch (error) {
      console.error("Failed to unassign lead:", error);
      toast({ variant: "destructive", title: "Error", description: "Failed to unassign lead." });
    }
  };
  
  const handleAssign = async (leadId: string) => {
    if (!user?.displayName) return;
    try {
        const isInbound = filters.bucket === 'inbound';
        await updateLeadDialerRep(leadId, user.displayName!, isInbound );
        const updatedLeads = allLeads.map(lead => {
            if (lead.id === leadId) {
                return isInbound ? { ...lead, salesRepAssigned: user.displayName! } : { ...lead, dialerAssigned: user.displayName! };
            }
            return lead;
        });
        setAllLeads(updatedLeads);
        toast({ title: "Success", description: "Lead assigned to you." });
    } catch (error) {
        console.error("Failed to assign lead:", error);
        toast({ variant: "destructive", title: "Error", description: "Failed to assign lead." });
    }
  };
  
  const [dialerInsightsOpen, setDialerInsightsOpen] = useState(false);
  const [pendingDialData, setPendingDialData] = useState<DialerInsightsData | null>(null);

  const executeCall = (leadId: string, phoneNumber: string) => {
    initiateOutboundCall(phoneNumber, userProfile);
    const provider = resolveUserTelephonyProvider(userProfile);
    const providerLabel = provider === 'dialpad' ? 'Dialpad' : 'AirCall';
    logActivity(leadId, { 
      type: 'Call', 
      notes: `Initiated call to ${phoneNumber} via ${providerLabel} app.`,
      author: user?.displayName || 'Unknown',
      email: user?.email || undefined,
      telephonyProvider: provider,
      telephonyStatus: 'initiated',
      aircallStatus: provider === 'aircall' ? 'initiated' : undefined,
      phoneNumber,
    });
    toast({
        title: `Opening ${providerLabel}`,
        description: `Attempting to dial ${phoneNumber}...`,
    });
  };

  const handleInitiateCall = (leadId: string, phoneNumber: string) => {
    if (!phoneNumber) return;
    const targetLead = allLeads.find(l => l.id === leadId);

    const opener = targetLead?.suggestedOpener || targetLead?.discoveryData?.suggestedOpener || (targetLead as any)?.['Suggessted Product'] || (targetLead as any)?.['Suggessted Opener'] || (targetLead as any)?.['Suggested Opener'];
    const personalisation = targetLead?.suggestedPersonalisation || targetLead?.discoveryData?.suggestedPersonalisation || (targetLead as any)?.['Suggested Personalisation'];
    const apRel = targetLead?.apRelationship || targetLead?.discoveryData?.apRelationship || (targetLead as any)?.['AP Relationship'] || (targetLead as any)?.['AP Relationship '];

    const hasInsights = Boolean(
      (opener && opener.trim().length > 0) ||
      (personalisation && personalisation.trim().length > 0) ||
      (apRel && apRel.trim().length > 0)
    );

    if (!hasInsights) {
      executeCall(leadId, phoneNumber);
    } else {
      setPendingDialData({
        leadId,
        companyName: targetLead?.companyName,
        phoneNumber,
        suggestedOpener: opener,
        suggestedPersonalisation: personalisation,
        apRelationship: apRel
      });
      setDialerInsightsOpen(true);
    }
  };
  
  const handleReassignUserSelect = (checked: boolean, userId: string) => {
    setReassignToUsers(prev => 
        checked ? [...prev, userId] : prev.filter(id => id !== userId)
    );
  };
  
  const handlePageChange = (groupKey: string, newPage: number) => {
    setPaginationState(prev => ({...prev, [groupKey]: newPage}));
  };

  const handleMyLeadsPageChange = (status: string, newPage: number) => {
    setMyLeadsPagination(prev => ({ ...prev, [status]: newPage }));
  };

  const handleJumpToPage = (e: React.FormEvent<HTMLFormElement>, groupKey: string, totalPages: number, setPageFn: (key: string, page: number) => void) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const page = parseInt(formData.get('page') as string, 10);
    if (!isNaN(page) && page > 0 && page <= totalPages) {
        setPageFn(groupKey, page);
    }
  };

  const toggleLeadDetails = async (leadId: string) => {
        if (expandedDetails[leadId]) {
            setExpandedDetails(prev => {
                const newState = { ...prev };
                delete newState[leadId];
                return newState;
            });
            return;
        }

        setExpandedDetails(prev => ({
            ...prev,
            [leadId]: { note: null, activity: null, loading: true },
        }));

        try {
            const [note, activity] = await Promise.all([
                getLastNote(leadId),
                getLastActivity(leadId)
            ]);
            setExpandedDetails(prev => ({
                ...prev,
                [leadId]: { note, activity, loading: false },
            }));
        } catch (error) {
            console.error("Failed to fetch lead details:", error);
            toast({ variant: "destructive", title: "Error", description: "Could not load lead details." });
            setExpandedDetails(prev => ({
                ...prev,
                [leadId]: { note: null, activity: null, loading: false },
            }));
        }
    };
    
    const confirmDelete = (ids: string[]) => {
        if (ids.length > 0) {
            setLeadsToDelete(ids);
        }
    };

    const handleDelete = async () => {
        if (leadsToDelete.length === 0) return;

        setIsDeleting(true);
        try {
            await deleteLead(leadsToDelete);
            toast({ title: 'Success', description: `${leadsToDelete.length} lead(s) have been permanently deleted.` });
            setAllLeads(prev => prev.filter(l => !leadsToDelete.includes(l.id)));
            setSelectedLeads([]);
        } catch (error) {
            console.error("Failed to delete leads:", error);
            toast({ variant: "destructive", title: "Error", description: "Could not delete the selected leads." });
        } finally {
            setIsDeleting(false);
            setLeadsToDelete([]);
        }
    };
    
    const openMoveLeadsDialog = (targetBucket: 'field' | 'outbound') => {
        if (!canChangeBucket(userProfile, isSuperAdmin)) {
            toast({ variant: 'destructive', title: 'Action Denied', description: 'You do not have permission to change lead buckets.' });
            return;
        }
        const leads = allLeads.filter(l => selectedLeads.includes(l.id));
        setLeadsToMove(leads);
        setIsMoveLeadDialogOpen(true);
    };

    const openMoveToNurtureDialog = () => {
        if (userProfile?.activeRole === 'user' || userProfile?.activeRole === 'Outbound Admin') {
            toast({ variant: 'destructive', title: 'Action Denied', description: 'You are not permitted to manually move leads to nurture.' });
            return;
        }
        const leads = allLeads.filter(l => selectedLeads.includes(l.id));
        setLeadsToMoveToNurture(leads);
        setIsMoveToNurtureDialogOpen(true);
    };

    const openMarketingListDialog = () => {
        if (userProfile?.activeRole === 'user') {
            toast({ variant: 'destructive', title: 'Action Denied', description: 'Dialers are not permitted to manually add leads to marketing lists.' });
            return;
        }
        setIsMarketingListDialogOpen(true);
    };

    const openAllocateBucketDialog = () => {
        if (userProfile?.activeRole === 'Outbound Admin' || !canChangeBucket(userProfile, isSuperAdmin)) {
            toast({ variant: 'destructive', title: 'Action Denied', description: 'You do not have permission to change lead buckets.' });
            return;
        }
        const leads = allLeads.filter(l => selectedLeads.includes(l.id));
        setLeadsToAllocate(leads);
        setIsAllocateBucketDialogOpen(true);
    };

  const hasActiveFilters = Object.values(filters).some(val => (Array.isArray(val) ? val.length > 0 : val && val !== 'all'));
  
  const leadStatusOptions: Option[] = leadStatuses.map(s => ({ value: s, label: s === 'Won' ? 'Signed' : s })).sort((a,b) => a.label.localeCompare(b.label));
  
  const uniqueFranchisees: Option[] = useMemo(() => {
    const franchisees = new Set(allLeads.map(lead => lead.franchisee).filter(Boolean));
    return Array.from(franchisees).map(f => ({ value: f!, label: f! })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allLeads]);

  const uniqueStates: Option[] = useMemo(() => {
    const states = new Set<string>();
    const standardStates = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];
    standardStates.forEach(s => states.add(s));
    allLeads.forEach(lead => {
      const st = lead.address?.state?.trim();
      if (st) {
        const standardMatch = standardStates.find(s => s.toLowerCase() === st.toLowerCase());
        states.add(standardMatch || st.toUpperCase());
      }
    });
    return Array.from(states)
      .filter(Boolean)
      .map(s => ({ value: s, label: s }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [allLeads]);
  
  const uniqueSources: Option[] = useMemo(() => {
    const sources = new Set(allLeads.map(lead => lead.customerSource).filter(Boolean));
    return Array.from(sources).map(s => ({ value: s!, label: s! })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allLeads]);
  
  const uniqueCampaigns: Option[] = useMemo(() => {
    const campaigns = new Set(allLeads.map(lead => {
        const campaign = lead.campaign;
        if (campaign === 'Door-to-Door Field Sales' || campaign === 'Door-to-door Field Sales') {
            return 'D2D';
        }
        return campaign;
    }).filter(Boolean));

    return Array.from(campaigns).map(c => ({ value: c!, label: c! })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allLeads]);

  const uniqueMarketingLists: string[] = useMemo(() => {
    const lists = new Set<string>();
    allLeads.forEach(lead => {
        lead.marketingLists?.forEach(list => lists.add(list));
    });
    return Array.from(lists).sort((a, b) => a.localeCompare(b));
  }, [allLeads]);

  const uniqueCustomerStatuses: Option[] = useMemo(() => {
    const statuses = new Set(allLeads.map(lead => lead.customerStatus).filter(Boolean));
    return Array.from(statuses).map(s => ({ value: s!, label: s! })).sort((a, b) => a.label.localeCompare(b.label));
  }, [allLeads]);
  
  const dialerOptions: Option[] = useMemo(() => {
    const uniqueNames = new Set(allDialers.map(d => d.displayName).filter(Boolean));
    return Array.from(uniqueNames).map(name => ({ value: name!, label: name! })).sort((a,b) => a.label.localeCompare(b.label));
  }, [allDialers]);
  
  const isAdminView = userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Marketing Manager' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Lead Gen Admin' || userProfile?.activeRole === 'Sales Manager' || userProfile?.activeRole === 'Outbound Admin';

  if (loading || authLoading) {
    return (
      <div className="flex h-[calc(100vh-10rem)] w-full items-center justify-center">
        <Loader />
      </div>
    )
  }

  return (
    <>
        <AllocateBucketDialog
        leads={leadsToAllocate}
        isOpen={isAllocateBucketDialogOpen}
        onOpenChange={setIsAllocateBucketDialogOpen}
        onLeadsMoved={() => {
            fetchData();
            setSelectedLeads([]);
        }}
    />
    <MoveToNurtureDialog
        leads={leadsToMoveToNurture}
        isOpen={isMoveToNurtureDialogOpen}
        onOpenChange={setIsMoveToNurtureDialogOpen}
        onLeadsMoved={() => {
            fetchData();
            setSelectedLeads([]);
        }}
    />
    <MoveLeadDialog
        leads={leadsToMove}
        isOpen={isMoveLeadDialogOpen}
        onOpenChange={setIsMoveLeadDialogOpen}
        onLeadsMoved={() => {
            fetchData(); // Refresh data after moving
            setSelectedLeads([]);
        }}
        targetBucket="field"
        currentBucket={filters.bucket}
    />
    <MergeLeadsDialog
        masterLead={masterLeadForMerge}
        similarLeads={similarLeadsForMerge}
        isOpen={isMergeDialogOpen}
        onOpenChange={setIsMergeDialogOpen}
        onMerged={() => {
            fetchData();
            setMasterLeadForMerge(null);
            setSimilarLeadsForMerge([]);
        }}
    />
    <AddToMarketingListDialog
        leads={allLeads.filter(l => selectedLeads.includes(l.id))}
        isOpen={isMarketingListDialogOpen}
        onOpenChange={setIsMarketingListDialogOpen}
        onLeadsAdded={() => {
            fetchData();
            setSelectedLeads([]);
        }}
        existingLists={uniqueMarketingLists}
    />
    <Dialog open={isBulkEmailDialogOpen} onOpenChange={(open) => { setIsBulkEmailDialogOpen(open); if(!open) setSelectedTemplateId(''); }}>
        <DialogContent className="max-w-3xl bg-card border w-full max-h-[90vh] overflow-y-auto">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                    <Mail className="h-5 w-5 text-primary" />
                    <span>Send Dynamic Template Email</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                    Choose a marketing template to email directly to the <strong>{selectedLeads.length}</strong> selected lead contact(s).
                </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4 border-y my-2">
                <div className="space-y-2">
                    <Label className="text-xs font-semibold text-slate-700">Send From</Label>
                    <div className="grid grid-cols-3 gap-2">
                        <button
                            type="button"
                            onClick={() => setSenderType('default')}
                            className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${
                                senderType === 'default'
                                    ? 'bg-primary border-primary text-white shadow-sm'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                        >
                            Default
                        </button>
                        <button
                            type="button"
                            onClick={() => setSenderType('me')}
                            disabled={!user?.email || !user.email.endsWith('@mailplus.com.au')}
                            className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${
                                !user?.email || !user.email.endsWith('@mailplus.com.au')
                                    ? 'opacity-40 cursor-not-allowed bg-slate-100 border-slate-200 text-slate-400'
                                    : senderType === 'me'
                                    ? 'bg-primary border-primary text-white shadow-sm'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                            title={user?.email ? `Send as ${user.email}` : 'Log in using @mailplus.com.au to enable'}
                        >
                            My Account
                        </button>
                        <button
                            type="button"
                            onClick={() => setSenderType('custom')}
                            className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${
                                senderType === 'custom'
                                    ? 'bg-primary border-primary text-white shadow-sm'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                        >
                            Custom
                        </button>
                    </div>
                    {senderType === 'default' && (
                        <p className="text-[10px] text-slate-500 italic mt-1">
                            Email will be dispatched from: <strong className="text-slate-600">{userProfile?.activeRole === 'user' ? 'sales@mailplus.com.au' : 'campaigns@mailplus.com.au'}</strong>
                        </p>
                    )}
                    {senderType === 'me' && user?.email && (
                        <p className="text-[10px] text-slate-500 italic mt-1">
                            Email will be dispatched from your account: <strong className="text-slate-600">{user.email}</strong>
                        </p>
                    )}
                    {senderType === 'custom' && (
                        <div className="space-y-1.5 mt-2 animate-in fade-in duration-200">
                            <Input
                                type="email"
                                placeholder="e.g., info@mailplus.com.au"
                                value={customSenderEmail}
                                onChange={(e) => setCustomSenderEmail(e.target.value)}
                                className="bg-slate-50 text-xs h-8 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0"
                            />
                            <p className="text-[9px] text-slate-400">
                                Address must end with <strong className="text-slate-500">@mailplus.com.au</strong>.
                            </p>
                        </div>
                    )}
                </div>

                <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">Email Template</Label>
                    <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                        <SelectTrigger className="bg-slate-50 text-xs">
                            <SelectValue placeholder="Choose a layout template..." />
                        </SelectTrigger>
                        <SelectContent>
                            {groupedTemplates.map((group: any) => (
                                <SelectGroup key={group.campaignId}>
                                    <SelectLabel className="font-bold text-[10px] uppercase text-slate-400 bg-slate-100/50 px-2 py-1">
                                        {group.campaignName}
                                    </SelectLabel>
                                    {group.templates.map((t: any) => (
                                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                    ))}
                                </SelectGroup>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                {selectedTemplateId && (
                    <div className="bg-slate-50 border rounded-lg p-3 space-y-3 animate-in fade-in duration-200">
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Email Preview</span>
                            <div className="bg-white rounded-lg shadow-md border overflow-hidden flex flex-col w-full">
                               {/* Simulated Email Header */}
                               <div className="border-b bg-slate-50 px-6 py-4 text-sm text-muted-foreground shrink-0 space-y-1 text-left">
                                  <div><span className="font-semibold text-slate-700 w-16 inline-block">From:</span> outbound@mailplus.com.au</div>
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div>
                                      <span className="font-semibold text-slate-700 w-16 inline-block">To:</span> 
                                      {selectedLeads.length === 1 
                                        ? (allLeads.find(l => l.id === selectedLeads[0])?.contacts?.[0]?.email || 'recipient@example.com') 
                                        : `${selectedLeads.length} Selected Leads`}
                                    </div>
                                    {selectedLeads.length === 1 && (() => {
                                        const email = allLeads.find(l => l.id === selectedLeads[0])?.contacts?.[0]?.email;
                                        const vResult = email ? bulkEmailVerificationResults[email.toLowerCase().trim()] : null;
                                        return (
                                          <EmailVerificationBadge
                                            status={vResult?.status || allLeads.find(l => l.id === selectedLeads[0])?.contacts?.[0]?.verificationStatus}
                                            score={vResult?.score ?? allLeads.find(l => l.id === selectedLeads[0])?.contacts?.[0]?.verificationScore}
                                            verifiedAt={vResult?.verifiedAt || allLeads.find(l => l.id === selectedLeads[0])?.contacts?.[0]?.verifiedAt}
                                            onVerify={handleVerifyBulkRecipients}
                                            loading={isVerifyingBulkRecipients}
                                            size="sm"
                                          />
                                        );
                                    })()}
                                    {selectedLeads.length > 1 && (
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          onClick={handleVerifyBulkRecipients}
                                          disabled={isVerifyingBulkRecipients}
                                          className="h-6 text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 font-semibold gap-1"
                                        >
                                          {isVerifyingBulkRecipients ? <RefreshCw className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3 text-emerald-600" />}
                                          <span>Verify All {selectedLeads.length} Recipients</span>
                                        </Button>
                                    )}
                                  </div>
                                  <div className="truncate"><span className="font-semibold text-slate-700 w-16 inline-block">Subject:</span> {templates.find(t => t.id === selectedTemplateId)?.subject || '(No Subject)'}</div>
                                </div>
                                {/* Email Body Wrapper */}
                                <div className="border-t bg-white min-h-[400px] flex flex-col relative overflow-hidden">
                                    {bulkEmailPreviewBody ? (
                                        <VisualIframeEditor 
                                            body={bulkEmailPreviewBody}
                                            setBody={() => {}}
                                            primaryColor="#095c7b"
                                            fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                                            readOnly={true}
                                        />
                                    ) : (
                                        <div className="flex-1 flex items-center justify-center p-4">
                                            <span className="text-xs text-muted-foreground">No preview available</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setIsBulkEmailDialogOpen(false)}>
                    Cancel
                </Button>
                <Button 
                    onClick={handleSendBulkEmail} 
                    disabled={!selectedTemplateId || isSendingEmails}
                    size="sm"
                    className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
                >
                    {isSendingEmails ? (
                        <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Sending Outbound...</span>
                        </>
                    ) : (
                        <>
                            <Send className="h-3.5 w-3.5" />
                            <span>Dispatch Email</span>
                        </>
                    )}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
    <div className="flex flex-col gap-6">
      <header id="step-performance-telemetry">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">Manage and engage with your leads.</p>
      </header>

      {/* CLOUD BATCH ENRICHMENT BANNER (RUNNING / PAUSED) */}
      {backgroundJob && (backgroundJob.status === 'running' || backgroundJob.status === 'paused') && (
        <div className="bg-gradient-to-r from-[#095c7b]/10 via-[#0b6d91]/15 to-[#04435b]/10 border border-[#095c7b]/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#095c7b] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles className="h-5 w-5 animate-pulse text-teal-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Cloud AI Batch Enrichment in Progress
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] font-bold uppercase tracking-wider',
                    backgroundJob.status === 'running' && 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/60 animate-pulse',
                    backgroundJob.status === 'paused' && 'bg-amber-50 text-amber-700 border-amber-300'
                  )}
                >
                  {backgroundJob.status === 'running' ? 'Active in Cloud' : 'Paused'}
                </Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {backgroundJob.requestorName && (
                  <>
                    Started by <strong className="text-slate-800 dark:text-slate-200">{backgroundJob.requestorName}</strong>
                    {backgroundJob.requestorEmail ? <span className="text-slate-500 font-normal"> ({backgroundJob.requestorEmail})</span> : ''} &bull;{' '}
                  </>
                )}
                Processed <strong>{backgroundJob.processedCount || 0}</strong> of <strong>{backgroundJob.totalLeads || 0}</strong> leads ({Math.min(100, Math.round(((backgroundJob.processedCount || 0) / (backgroundJob.totalLeads || 1)) * 100))}%) &bull; <strong>Safe across logouts:</strong> you can safely close your browser or navigate away
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            {isAdminView && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsBatchMonitorOpen(true)}
                className="text-xs font-semibold h-8 border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 shadow-xs"
              >
                <History className="h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-slate-300" />
                All Batches
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => {
                setActiveJobId(backgroundJob.id);
                setIsBatchEnrichDialogOpen(true);
              }}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-semibold h-8 shadow-xs"
            >
              <Zap className="h-3.5 w-3.5 mr-1.5" />
              View Live Progress & Controls
            </Button>
          </div>
        </div>
      )}

      {/* CLOUD BATCH ENRICHMENT BANNER (COMPLETED RECENTLY) */}
      {backgroundJob && backgroundJob.status === 'completed' && !isJobBannerDismissed && (
        <div className="bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in duration-300">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <CheckCircle2 className="h-5 w-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-sm text-emerald-900 dark:text-emerald-100">
                AI Batch Enrichment Completed
              </span>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                {backgroundJob.requestorName && (
                  <>Started by <strong>{backgroundJob.requestorName}</strong> &bull; </>
                )}
                Processed <strong>{backgroundJob.totalLeads}</strong> leads ({backgroundJob.successCount} enriched, {backgroundJob.failureCount || 0} skipped).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            {isAdminView && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsBatchMonitorOpen(true)}
                className="border-emerald-300 text-emerald-800 hover:bg-emerald-100/50 text-xs font-medium h-8"
              >
                <History className="h-3.5 w-3.5 mr-1.5 text-emerald-700" />
                All Batches
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveJobId(backgroundJob.id);
                setIsBatchEnrichDialogOpen(true);
              }}
              className="border-emerald-300 text-emerald-800 hover:bg-emerald-100/50 text-xs font-medium h-8"
            >
              View Summary
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setIsJobBannerDismissed(true)}
              className="text-xs text-slate-500 hover:text-slate-700 h-8"
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}
        <Collapsible id="step-leads-filters">
            <Card>
                <CardHeader id="step-audience-filters" className="flex flex-row items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                        <Filter className="h-5 w-5" />
                        <span>Filters</span>
                    </CardTitle>
                    <div className="flex items-center gap-2">
                        {isAdminView && (
                          <Button
                            onClick={() => setIsBatchMonitorOpen(true)}
                            variant="outline"
                            size="sm"
                            className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10 font-semibold"
                            title="Monitor active and past AI enrichment batches"
                          >
                            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                            Enrichment Batches
                          </Button>
                        )}
                        <Button onClick={handleRefresh} variant="outline" size="sm" disabled={isRefreshing}>
                          <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                           {isRefreshing ? 'Refreshing...' : 'Refresh Data'}
                        </Button>
                        <CollapsibleTrigger asChild>
                            <Button variant="ghost" size="sm">
                                <SlidersHorizontal className="h-4 w-4" />
                                <span className="ml-2">Toggle Filters</span>
                            </Button>
                        </CollapsibleTrigger>
                    </div>
                </CardHeader>
                <CollapsibleContent>
                    <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-end">
                        <div className="space-y-2">
                            <Label htmlFor="prospectPlusId">Prospect+ ID</Label>
                            <Input id="prospectPlusId" value={filters.prospectPlusId} onChange={(e) => handleFilterChange('prospectPlusId', e.target.value)} placeholder="Filter Prospect+ ID..." />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="entityId">Customer ID</Label>
                            <Input id="entityId" value={filters.entityId} onChange={(e) => handleFilterChange('entityId', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="companyName">Company Name</Label>
                            <Input id="companyName" value={filters.companyName} onChange={(e) => handleFilterChange('companyName', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="suburb">Suburb</Label>
                            <Input id="suburb" value={filters.suburb} onChange={(e) => handleFilterChange('suburb', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="state">State</Label>
                            <MultiSelectCombobox
                                options={uniqueStates}
                                selected={filters.state}
                                onSelectedChange={(selected) => handleFilterChange('state', selected)}
                                placeholder="Select states..."
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="status">Status</Label>
                             <MultiSelectCombobox
                                options={leadStatusOptions}
                                selected={filters.status}
                                onSelectedChange={(selected) => handleFilterChange('status', selected)}
                                placeholder="Select statuses..."
                            />
                        </div>
                        {!isFranchisee && (
                            <>
                                <div className="space-y-2">
                                    <Label htmlFor="franchisee">Franchisee</Label>
                                     <MultiSelectCombobox
                                        options={uniqueFranchisees}
                                        selected={filters.franchisee}
                                        onSelectedChange={(selected) => handleFilterChange('franchisee', selected)}
                                        placeholder="Select franchisees..."
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="campaign">Campaign</Label>
                                     <Select value={filters.campaign} onValueChange={(value) => handleFilterChange('campaign', value)}>
                                        <SelectTrigger id="campaign-select">
                                            <SelectValue placeholder="Select a campaign" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">All Campaigns</SelectItem>
                                            {uniqueCampaigns.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="source">Source</Label>
                                    <MultiSelectCombobox
                                        options={uniqueSources}
                                        selected={filters.source}
                                        onSelectedChange={(selected) => handleFilterChange('source', selected)}
                                        placeholder="Select sources..."
                                    />
                                </div>
                            </>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="dateLeadEntered">Date Lead Entered</Label>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button id="dateLeadEntered" variant="outline" className="w-full h-10 px-3 py-2 justify-start text-left font-normal text-xs md:text-sm overflow-hidden whitespace-nowrap text-ellipsis">
                                        <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                                        <span className="truncate">
                                            {filters.dateLeadEntered?.from ? (filters.dateLeadEntered.to ? <>{format(filters.dateLeadEntered.from, "LLL dd, y")} - {format(filters.dateLeadEntered.to, "LLL dd, y")}</> : format(filters.dateLeadEntered.from, "LLL dd, y")) : "Pick a date"}
                                        </span>
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0 flex" align="start">
                                    <Calendar mode="range" selected={filters.dateLeadEntered} onSelect={(date) => handleFilterChange('dateLeadEntered', date)} initialFocus />
                                </PopoverContent>
                            </Popover>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="dateDialerAssigned">Date Dialer Assigned</Label>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button id="dateDialerAssigned" variant="outline" className="w-full h-10 px-3 py-2 justify-start text-left font-normal text-xs md:text-sm overflow-hidden whitespace-nowrap text-ellipsis">
                                        <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                                        <span className="truncate">
                                            {filters.dateDialerAssigned?.from ? (filters.dateDialerAssigned.to ? <>{format(filters.dateDialerAssigned.from, "LLL dd, y")} - {format(filters.dateDialerAssigned.to, "LLL dd, y")}</> : format(filters.dateDialerAssigned.from, "LLL dd, y")) : "Pick a date"}
                                        </span>
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0 flex" align="start">
                                    <Calendar mode="range" selected={filters.dateDialerAssigned} onSelect={(date) => handleFilterChange('dateDialerAssigned', date)} initialFocus />
                                </PopoverContent>
                            </Popover>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="customerStatus">Status</Label>
                            <MultiSelectCombobox
                                options={uniqueCustomerStatuses}
                                selected={filters.customerStatus}
                                onSelectedChange={(selected) => handleFilterChange('customerStatus', selected)}
                                placeholder="Select statuses..."
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="aiEnrichment-select">AI Enrichment</Label>
                            <Select
                                value={filters.aiEnrichment}
                                onValueChange={(value) => handleFilterChange('aiEnrichment', value)}
                            >
                                <SelectTrigger id="aiEnrichment-select" className="w-full h-10 px-3 py-2 text-xs md:text-sm">
                                    <SelectValue placeholder="All Leads" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All Leads</SelectItem>
                                    <SelectItem value="enriched">✨ Enriched Only</SelectItem>
                                    <SelectItem value="not_enriched">⚠️ Not Enriched</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </CardContent>
                    {hasActiveFilters && (
                        <CardContent>
                            <Button variant="ghost" onClick={clearFilters}>
                                <X className="mr-2 h-4 w-4" /> Clear Filters
                            </Button>
                        </CardContent>
                    )}
                </CollapsibleContent>
            </Card>
        </Collapsible>

      {/* Dedicated Top Action & Bulk Management Bar */}
      <Card className="border shadow-sm bg-card">
        <CardContent className="p-4 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <CustomBulkSelectControl
              allAvailableIds={isAdminView ? filteredLeads.map(l => l.id) : myLeads.map(l => l.id)}
              scopeLeads={isAdminView ? filteredLeads : myLeads}
              isInbound={filters.bucket === 'inbound'}
              selectedIds={selectedLeads}
              onSelect={setSelectedLeads}
              onClear={() => setSelectedLeads([])}
            />
            {selectedLeads.length > 0 && (
              <Badge variant="secondary" className="px-2.5 py-1 text-xs font-semibold">
                {selectedLeads.length} lead{selectedLeads.length === 1 ? '' : 's'} selected
              </Badge>
            )}
            {isSessionActive && (
              <Button onClick={handleEndSession} variant="destructive" size="sm">
                <XCircle className="mr-2 h-4 w-4" />
                End Session
              </Button>
            )}
          </div>

          {selectedLeads.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {isAdminView && (
                <>
                  <Button onClick={() => confirmDelete(selectedLeads)} variant="destructive" size="sm">
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete ({selectedLeads.length})
                  </Button>
                  {userProfile?.activeRole !== 'Outbound Admin' && (
                    <Button onClick={() => handleBulkUnassign(selectedLeads)} variant="outline" size="sm">
                      <UserX className="mr-2 h-4 w-4" />
                      Unassign ({selectedLeads.length})
                    </Button>
                  )}
                  <Button onClick={handleBulkAssign} variant="outline" size="sm">
                    <UserPlus className="mr-2 h-4 w-4" />
                    Assign to Me ({selectedLeads.length})
                  </Button>
                  <Button 
                    onClick={() => {
                      setIdsForReassignment(selectedLeads);
                      setIsReassignDialogOpen(true);
                    }} 
                    variant="outline" 
                    size="sm"
                  >
                    <UserCog className="mr-2 h-4 w-4" />
                    Assign / Reassign ({selectedLeads.length})
                  </Button>
                  <Button 
                    onClick={handleBatchEnrich} 
                    variant="outline" 
                    size="sm" 
                    className="bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/20 border-[#095c7b]/30 font-semibold"
                  >
                    <Sparkles className="mr-2 h-4 w-4 text-[#095c7b]" />
                    Enrich with AI ({selectedLeads.length})
                  </Button>
                  <Button
                    onClick={() => setIsBatchMonitorOpen(true)}
                    variant="ghost"
                    size="sm"
                    className="text-xs text-slate-600 hover:text-slate-900"
                    title="View all background enrichment batches"
                  >
                    <History className="mr-1.5 h-3.5 w-3.5 text-slate-500" />
                    Batches
                  </Button>
                </>
              )}
              {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                <Button onClick={() => setIsBulkEmailDialogOpen(true)} variant="outline" size="sm" className="border-primary text-primary hover:bg-primary/5">
                  <Mail className="h-4 w-4 mr-2" />
                  Send Email ({selectedLeads.length})
                </Button>
              )}
              {userProfile?.activeRole !== 'user' && userProfile?.activeRole !== 'Outbound Admin' && (
                <>
                  <Button onClick={openAllocateBucketDialog} variant="outline" size="sm" className="border-primary/30 text-primary hover:bg-primary/5">
                    <Users className="h-4 w-4 mr-2 text-primary" />
                    Allocate Bucket ({selectedLeads.length})
                  </Button>
                  <Button onClick={openMoveToNurtureDialog} variant="outline" size="sm" className="border-yellow-600/30 text-yellow-700 hover:bg-yellow-50/50">
                    <Sparkles className="h-4 w-4 mr-2 text-yellow-500 fill-yellow-400" />
                    Move to Nurture ({selectedLeads.length})
                  </Button>
                </>
              )}
              {userProfile?.activeRole !== 'user' && (
                <Button onClick={openMarketingListDialog} variant="outline" size="sm" className="border-secondary text-secondary-foreground hover:bg-secondary/80">
                  <ListFilter className="h-4 w-4 mr-2" />
                  Add to List ({selectedLeads.length})
                </Button>
              )}
              <Button onClick={handleExportSelected} variant="outline" size="sm">
                <Download className="mr-2 h-4 w-4" />
                Export Selected ({selectedLeads.length})
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full">
              <div className="text-xs text-muted-foreground italic">
                Select leads from any section below to perform bulk actions
              </div>
              {isAdminView && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsBatchMonitorOpen(true)}
                  className="text-xs text-slate-700 dark:text-slate-300 h-8 border-dashed"
                >
                  <History className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
                  Enrichment Batches Monitor
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
                <span>{userProfile?.activeRole === 'Franchisee' ? `${userProfile.franchisee} Franchise Leads` : 'My Assigned Leads'}</span>
                <Badge variant="secondary">{myLeads.length} lead(s)</Badge>
            </CardTitle>
        </CardHeader>
        <CardContent id="step-priority-dial-table">
           {loading || isRefreshing ? (
             <div className="text-center"><Loader /></div>
           ) : myLeads.length > 0 ? (
            <Accordion id="step-leads-table" type="single" collapsible defaultValue="my-leads" className="w-full space-y-2">
              {Object.entries(groupedMyLeads).sort(([statusA], [statusB]) => statusA.localeCompare(statusB)).map(([status, leads]) => {
                const sortedLeads = [...leads].sort((a, b) => (hasLeadContact(b) ? 1 : 0) - (hasLeadContact(a) ? 1 : 0));
                const currentPage = myLeadsPagination[status] || 1;
                const totalPages = Math.ceil(sortedLeads.length / LEADS_PER_PAGE);
                const paginatedLeads = sortedLeads.slice((currentPage - 1) * LEADS_PER_PAGE, currentPage * LEADS_PER_PAGE);
                const isAllInGroupSelected = leads.length > 0 && leads.every(l => selectedLeads.includes(l.id));

                return (
                  <AccordionItem value={status} key={status}>
                    <div className="bg-muted px-4 rounded-md flex items-center justify-between">
                        <div className="flex items-center gap-2">
                           <Checkbox
                                checked={isAllInGroupSelected}
                                onCheckedChange={() => handleSelectAllInGroup(leads)}
                                onClick={(e) => e.stopPropagation()}
                                id={`select-all-myleads-${status}`}
                            />
                            <div onClick={(e) => e.stopPropagation()} className="mr-1">
                              <CustomBulkSelectControl
                                  compact={true}
                                  label={`My Leads (${status})`}
                                  allAvailableIds={leads.map(l => l.id)}
                                  scopeLeads={myLeads}
                                  isInbound={filters.bucket === 'inbound'}
                                  initialStatusScope={status}
                                  selectedIds={selectedLeads}
                                  onSelect={setSelectedLeads}
                              />
                            </div>
                            <AccordionTrigger className="py-0 flex-1">
                              <div className="flex items-center gap-2">
                                <LeadStatusBadge status={status as LeadStatus} />
                                <Badge>{leads.length} Leads</Badge>
                              </div>
                            </AccordionTrigger>
                        </div>
                        {!isFranchisee && (
                          <Button
                              variant="default"
                              size="sm"
                              onClick={(e) => {
                                  e.stopPropagation();
                                  handleStartDialing(leads);
                              }}
                              disabled={leads.length === 0 || isStartingDialing}
                               className="ml-4 bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent/90"
                          >
                              {isStartingDialing ? <Loader /> : <PlayCircle className="mr-2 h-4 w-4" />}
                              {isStartingDialing ? 'Starting...' : 'Start Dialing'}
                          </Button>
                        )}
                      </div>
                    <AccordionContent className="pt-2">
                        <div className="overflow-x-auto">
                            <Table id="step-priority-dial-table">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-8 px-2 md:px-4"></TableHead>
                                        <TableHead className="px-2 md:px-4"><Button variant="ghost" onClick={() => requestSort('prospectPlusId')} className="group -ml-4">Prospect+ ID{getSortIndicator('prospectPlusId')}</Button></TableHead>
                                        <TableHead className="px-2 md:px-4"><Button variant="ghost" onClick={() => requestSort('companyName')} className="group -ml-4">Company{getSortIndicator('companyName')}</Button></TableHead>
                                        <TableHead className="px-2 md:px-4 text-center">Calls Made</TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4"><Button variant="ghost" onClick={() => requestSort('customerSource')} className="group -ml-4">Source{getSortIndicator('customerSource')}</Button></TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4">Contact</TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4"><Button variant="ghost" onClick={() => requestSort('isAiEnriched')} className="group -ml-4">AI Enrichment{getSortIndicator('isAiEnriched')}</Button></TableHead>
                                        <TableHead className="w-[120px] text-right px-2 md:px-4">Actions</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {paginatedLeads.map((lead) => (
                                        <Fragment key={lead.id}>
                                        <TableRow data-state={selectedLeads.includes(lead.id) && "selected"}>
                                            <TableCell className="px-2 md:px-4">
                                            <Checkbox 
                                                    checked={selectedLeads.includes(lead.id)} 
                                                    onCheckedChange={(checked) => handleSelectLead(lead.id, !!checked)} 
                                                    aria-label={`Select lead ${lead.companyName}`} 
                                                />
                                            </TableCell>
                                            <TableCell className="px-2 md:px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                                                {getProspectPlusId(lead)}
                                            </TableCell>
                                            <TableCell className="px-2 md:px-4">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button variant="link" className="p-0 h-auto text-left flex items-center gap-2">
                                                            {lead.companyName}
                                                            <CallAttemptBadge attempts={getCallCount(lead)} variant="compact" />
                                                            {lead.bucket === 'inbound' && <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Inbound</Badge>}
                                                            {lead.isDuplicate && (
                                                                <TooltipProvider>
                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <AlertTriangle className="h-4 w-4 text-orange-500" />
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>Potential Duplicate Found</TooltipContent>
                                                                    </Tooltip>
                                                                </TooltipProvider>
                                                            )}
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent>
                                                        <DropdownMenuItem onClick={() => window.open(`/leads/${lead.id}`, '_blank')}>View Lead</DropdownMenuItem>
                                                        {!isFranchisee && (
                                                          <DropdownMenuItem onClick={() => handleStartDialing(leads, lead.id)}>Start dialing from here</DropdownMenuItem>
                                                        )}
                                                        {lead.isDuplicate && !isMultiSiteBucket(lead) && !isFranchisee && (
                                                            <DropdownMenuItem onClick={() => {
                                                                 setMasterLeadForMerge(lead);
                                                                 let matches = allLeads.filter(l => l.id !== lead.id && lead.similarLeads?.includes(l.id));
                                                                 if (matches.length === 0) {
                                                                     matches = allLeads.filter(l => l.id !== lead.id && evaluateDuplicateScore(lead, l).isMatch);
                                                                 }
                                                                 matches = matches.filter(l => !isMultiSiteBucket(l));
                                                                 setSimilarLeadsForMerge(matches);
                                                                 setIsMergeDialogOpen(true);
                                                            }} className="text-orange-600 focus:text-orange-600 font-semibold">
                                                                <GitMerge className="mr-2 h-4 w-4" />
                                                                Merge Duplicate
                                                            </DropdownMenuItem>
                                                        )}
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </TableCell>
                                            <TableCell className="text-center px-2 md:px-4 font-medium text-xs text-slate-700">{getCallCount(lead)}</TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4 font-medium text-xs text-slate-700">{lead.customerSource || 'N/A'}</TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                {hasLeadContact(lead) ? (
                                                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 flex items-center gap-1 w-fit">
                                                        <UserCheck className="w-3 h-3 text-emerald-600" />
                                                        Has Contact
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="bg-slate-100/80 text-slate-500 border-slate-200 flex items-center gap-1 w-fit">
                                                        <UserX className="w-3 h-3 text-slate-400" />
                                                        No Contact
                                                    </Badge>
                                                )}
                                            </TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                {renderAiEnrichmentCell(lead)}
                                            </TableCell>
                                            <TableCell className="text-right px-2 md:px-4">
                                                <div className="hidden md:inline-flex">
                                                    <Button variant="ghost" size="sm" onClick={() => toggleLeadDetails(lead.id)}>
                                                        <History className="mr-2 h-4 w-4"/>
                                                        {expandedDetails[lead.id] ? 'Hide' : 'History'}
                                                    </Button>
                                                </div>
                                                <div className="inline-flex md:hidden">
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal className="h-4 w-4"/></Button></DropdownMenuTrigger>
                                                        <DropdownMenuContent>
                                                            <DropdownMenuItem onClick={() => toggleLeadDetails(lead.id)}><History className="mr-2 h-4 w-4"/>View History</DropdownMenuItem>
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                        {expandedDetails[lead.id] && (
                                            <TableRow>
                                                <TableCell colSpan={8} className="p-0">
                                                    <div className="p-4 bg-secondary/50">
                                                        {expandedDetails[lead.id].loading ? (
                                                            <Loader />
                                                        ) : (
                                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                                                                <div>
                                                                    <h4 className="font-semibold mb-2">Last Activity</h4>
                                                                    {expandedDetails[lead.id].activity ? (
                                                                        <div>
                                                                            <p className="font-medium">{format(new Date(expandedDetails[lead.id].activity!.date), 'PPpp')}</p>
                                                                            <p className="text-muted-foreground">{expandedDetails[lead.id].activity!.notes}</p>
                                                                        </div>
                                                                    ) : <p className="text-muted-foreground">No activities found.</p>}
                                                                </div>
                                                                <div>
                                                                    <h4 className="font-semibold mb-2">Last Note</h4>
                                                                    {expandedDetails[lead.id].note ? (
                                                                        <div>
                                                                            <p className="font-medium">{format(new Date(expandedDetails[lead.id].note!.date), 'PPpp')}</p>
                                                                            <p className="text-muted-foreground">{expandedDetails[lead.id].note!.content}</p>
                                                                        </div>
                                                                    ) : <p className="text-muted-foreground">No notes found.</p>}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        )}
                                        </Fragment>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                         {totalPages > 1 && (
                            <div className="flex items-center justify-end gap-2 pt-4 text-sm">
                                <Button variant="outline" size="sm" onClick={() => handleMyLeadsPageChange(status, currentPage - 1)} disabled={currentPage === 1}>Previous</Button>
                                <div className="flex items-center gap-1">
                                    Page
                                    <form onSubmit={(e) => handleJumpToPage(e, status, totalPages, handleMyLeadsPageChange)} >
                                        <Input
                                            type="number"
                                            name="page"
                                            defaultValue={currentPage}
                                            className="h-7 w-12"
                                            min="1"
                                            max={totalPages}
                                        />
                                    </form>
                                    of {totalPages}
                                </div>
                                <Button variant="outline" size="sm" onClick={() => handleMyLeadsPageChange(status, currentPage + 1)} disabled={currentPage === totalPages}>Next</Button>
                            </div>
                        )}
                    </AccordionContent>
                  </AccordionItem>
                )
              })}
            </Accordion>
           ) : (
             <div className="py-10 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                You have no actionable leads assigned.
             </div>
           )}
        </CardContent>
      </Card>
      
      {isAdminView && (
       <Card>
        <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
                <span>All Assigned Leads</span>
                <Badge variant="secondary">{Object.values(groupedAssignedLeads).flat().flatMap(s => Object.values(s)).flat().length} lead(s)</Badge>
            </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
             <div className="text-center"><Loader /></div>
           ) : Object.keys(groupedAssignedLeads).length > 0 ? (
              <Accordion type="multiple" className="w-full space-y-2">
                {Object.entries(groupedAssignedLeads).sort(([dialerA], [dialerB]) => dialerA.localeCompare(dialerB)).map(([dialer, statusGroups]) => (
                  <AccordionItem value={dialer} key={dialer}>
                    <div className="bg-muted px-4 rounded-md flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Checkbox
                              checked={Object.values(statusGroups).flat().length > 0 && Object.values(statusGroups).flat().every(l => selectedLeads.includes(l.id))}
                              onCheckedChange={() => handleSelectAllInGroup(Object.values(statusGroups).flat())}
                              onClick={(e) => e.stopPropagation()}
                              id={`select-all-${dialer}`}
                              aria-label={`Select all leads for ${dialer}`}
                          />
                          <div onClick={(e) => e.stopPropagation()}>
                            <CustomBulkSelectControl
                                compact={true}
                                label={`Leads for ${dialer}`}
                                allAvailableIds={Object.values(statusGroups).flat().map(l => l.id)}
                                scopeLeads={Object.values(statusGroups).flat()}
                                isInbound={filters.bucket === 'inbound'}
                                initialDialerScope={dialer}
                                selectedIds={selectedLeads}
                                onSelect={setSelectedLeads}
                            />
                          </div>
                          <AccordionTrigger className="py-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">{dialer}</span>
                              <Badge>{Object.values(statusGroups).flat().length} Leads</Badge>
                            </div>
                          </AccordionTrigger>
                        </div>
                    </div>
                    <AccordionContent className="pt-2">
                       <Accordion type="multiple" className="w-full space-y-1">
                          {Object.entries(statusGroups).sort(([statusA], [statusB]) => statusA.localeCompare(statusB)).map(([status, leads]) => {
                              const sortedLeads = [...leads].sort((a, b) => (hasLeadContact(b) ? 1 : 0) - (hasLeadContact(a) ? 1 : 0));
                              const groupKey = `${dialer}-${status}`;
                              const currentPage = paginationState[groupKey] || 1;
                              const totalPages = Math.ceil(sortedLeads.length / LEADS_PER_PAGE);
                              const paginatedLeads = sortedLeads.slice((currentPage - 1) * LEADS_PER_PAGE, currentPage * LEADS_PER_PAGE);
                              const areAllInGroupSelected = leads.length > 0 && leads.every(l => selectedLeads.includes(l.id));
 
                              return (
                                <AccordionItem value={status} key={status}>
                                  <div className="bg-secondary/50 px-4 rounded-md flex items-center">
                                    <Checkbox
                                        checked={areAllInGroupSelected}
                                        onCheckedChange={() => handleSelectAllInGroup(leads)}
                                        onClick={(e) => e.stopPropagation()}
                                        id={`select-all-${dialer}-${status}`}
                                        className="mr-2"
                                        aria-label={`Select all leads for ${dialer} with status ${status}`}
                                    />
                                    <div onClick={(e) => e.stopPropagation()} className="mr-1">
                                      <CustomBulkSelectControl
                                          compact={true}
                                          label={`Leads for ${dialer} (${status})`}
                                          allAvailableIds={leads.map(l => l.id)}
                                          scopeLeads={Object.values(statusGroups).flat()}
                                          isInbound={filters.bucket === 'inbound'}
                                          initialDialerScope={dialer}
                                          initialStatusScope={status}
                                          selectedIds={selectedLeads}
                                          onSelect={setSelectedLeads}
                                      />
                                    </div>
                                    <AccordionTrigger className="py-2 text-sm flex-1">
                                      <div className="flex items-center gap-2">
                                          <LeadStatusBadge status={status as LeadStatus} />
                                          <Badge variant="outline">{leads.length} Leads</Badge>
                                      </div>
                                    </AccordionTrigger>
                                  </div>
                                  <AccordionContent className="p-2">
                                     <div className="overflow-x-auto">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="w-8 px-2 md:px-4"></TableHead>
                                                    <TableHead className="px-2 md:px-4">Prospect+ ID</TableHead>
                                                    <TableHead className="px-2 md:px-4">Company</TableHead>
                                                    <TableHead className="px-2 md:px-4 text-center">Calls Made</TableHead>
                                                    <TableHead className="hidden md:table-cell px-2 md:px-4">Source</TableHead>
                                                    <TableHead className="hidden md:table-cell px-2 md:px-4">Contact</TableHead>
                                                    <TableHead className="hidden md:table-cell px-2 md:px-4">AI Enrichment</TableHead>
                                                    <TableHead className="w-[120px] text-right px-2 md:px-4">Actions</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                            {paginatedLeads.map((lead) => (
                                                <Fragment key={lead.id}>
                                                <TableRow data-state={selectedLeads.includes(lead.id) && "selected"}>
                                                    <TableCell className="px-2 md:px-4">
                                                        <Checkbox
                                                            checked={selectedLeads.includes(lead.id)}
                                                            onCheckedChange={(checked) => handleSelectLead(lead.id, !!checked)}
                                                            aria-label={`Select lead ${lead.companyName}`}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 md:px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                                                        {getProspectPlusId(lead)}
                                                    </TableCell>
                                                    <TableCell className="px-2 md:px-4"><Button variant="link" className="p-0 h-auto text-left" onClick={() => window.open(`/leads/${lead.id}`, '_blank')}>{lead.companyName}</Button></TableCell>
                                                    <TableCell className="px-2 md:px-4 text-center"><CallAttemptBadge attempts={getCallCount(lead)} variant="default" /></TableCell>
                                                    <TableCell className="hidden md:table-cell px-2 md:px-4 font-medium text-xs text-slate-700">{lead.customerSource || 'N/A'}</TableCell>
                                                    <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                        {hasLeadContact(lead) ? (
                                                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 flex items-center gap-1 w-fit">
                                                                <UserCheck className="w-3 h-3 text-emerald-600" />
                                                                Has Contact
                                                            </Badge>
                                                        ) : (
                                                            <Badge variant="outline" className="bg-slate-100/80 text-slate-500 border-slate-200 flex items-center gap-1 w-fit">
                                                                <UserX className="w-3 h-3 text-slate-400" />
                                                                No Contact
                                                            </Badge>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                        {renderAiEnrichmentCell(lead)}
                                                    </TableCell>
                                                    <TableCell className="text-right px-2 md:px-4">
                                                         <div className="hidden md:inline-flex">
                                                             <Button variant="ghost" size="sm" onClick={() => toggleLeadDetails(lead.id)}><History className="mr-2 h-4 w-4"/>{expandedDetails[lead.id] ? 'Hide' : 'History'}</Button>
                                                             <DropdownMenu>
                                                                 <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                                                                 <DropdownMenuContent>
                                                                     <DropdownMenuItem onClick={() => handleSingleLeadEnrich(lead)} className="text-[#095c7b] focus:text-[#095c7b] font-medium"><Sparkles className="mr-2 h-4 w-4 text-[#095c7b]" />Enrich with AI</DropdownMenuItem>
                                                                     {userProfile?.activeRole !== 'Outbound Admin' && (
                                                                       <DropdownMenuItem onClick={() => handleUnassign(lead.id)}><UserX className="mr-2 h-4 w-4" />Unassign</DropdownMenuItem>
                                                                     )}
                                                                     <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => confirmDelete([lead.id])}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                                                                 </DropdownMenuContent>
                                                             </DropdownMenu>
                                                         </div>
                                                         <div className="inline-flex md:hidden">
                                                             <DropdownMenu>
                                                                 <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreHorizontal className="h-4 w-4"/></Button></DropdownMenuTrigger>
                                                                 <DropdownMenuContent>
                                                                     <DropdownMenuItem onClick={() => handleSingleLeadEnrich(lead)} className="text-[#095c7b] focus:text-[#095c7b] font-medium"><Sparkles className="mr-2 h-4 w-4 text-[#095c7b]" />Enrich with AI</DropdownMenuItem>
                                                                     <DropdownMenuItem onClick={() => toggleLeadDetails(lead.id)}><History className="mr-2 h-4 w-4"/>View History</DropdownMenuItem>
                                                                     {userProfile?.activeRole !== 'Outbound Admin' && (
                                                                       <DropdownMenuItem onClick={() => handleUnassign(lead.id)}><UserX className="mr-2 h-4 w-4" />Unassign</DropdownMenuItem>
                                                                     )}
                                                                     <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => confirmDelete([lead.id])}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                                                                 </DropdownMenuContent>
                                                             </DropdownMenu>
                                                         </div>
                                                    </TableCell>
                                                </TableRow>
                                                {expandedDetails[lead.id] && (
                                                    <TableRow>
                                                        <TableCell colSpan={8} className="p-0">
                                                            <div className="p-4 bg-secondary/50">
                                                                {expandedDetails[lead.id].loading ? (
                                                                    <Loader />
                                                                ) : (
                                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                                                                        <div>
                                                                            <h4 className="font-semibold mb-2">Last Activity</h4>
                                                                            {expandedDetails[lead.id].activity ? (
                                                                                <div>
                                                                                    <p className="font-medium">{format(new Date(expandedDetails[lead.id].activity!.date), 'PPpp')}</p>
                                                                                    <p className="text-muted-foreground">{expandedDetails[lead.id].activity!.notes}</p>
                                                                                </div>
                                                                            ) : <p className="text-muted-foreground">No activities found.</p>}
                                                                        </div>
                                                                        <div>
                                                                            <h4 className="font-semibold mb-2">Last Note</h4>
                                                                            {expandedDetails[lead.id].note ? (
                                                                                <div>
                                                                                    <p className="font-medium">{format(new Date(expandedDetails[lead.id].note!.date), 'PPpp')}</p>
                                                                                    <p className="text-muted-foreground">{expandedDetails[lead.id].note!.content}</p>
                                                                                </div>
                                                                            ) : <p className="text-muted-foreground">No notes found.</p>}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                                </Fragment>
                                            ))}
                                            </TableBody>
                                        </Table>
                                     </div>
                                    {totalPages > 1 && (
                                        <div className="flex items-center justify-end gap-2 pt-4 text-sm">
                                            <Button variant="outline" size="sm" onClick={() => handlePageChange(groupKey, currentPage - 1)} disabled={currentPage === 1}>Previous</Button>
                                             <div className="flex items-center gap-1">
                                                Page
                                                <form onSubmit={(e) => handleJumpToPage(e, groupKey, totalPages, handlePageChange)}>
                                                    <Input
                                                        type="number"
                                                        name="page"
                                                        defaultValue={currentPage}
                                                        className="h-7 w-12"
                                                        min="1"
                                                        max={totalPages}
                                                    />
                                                </form>
                                                of {totalPages}
                                            </div>
                                            <Button variant="outline" size="sm" onClick={() => handlePageChange(groupKey, currentPage + 1)} disabled={currentPage === totalPages}>Next</Button>
                                        </div>
                                    )}
                                  </AccordionContent>
                                </AccordionItem>
                              )
                          })}
                       </Accordion>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
           ) : (
             <div className="py-10 text-center text-muted-foreground">
                No leads are currently assigned to any user.
             </div>
           )}
        </CardContent>
      </Card>
      )}

      {isAdminView && userProfile?.activeRole !== 'Outbound Admin' && (
       <Card>
        <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
            <CardTitle className="flex items-center gap-2">
                <span>All Unassigned Leads</span>
                <Badge variant="secondary">{unassignedLeads.length} lead(s)</Badge>
            </CardTitle>
            <CustomBulkSelectControl
                label="Unassigned Leads"
                allAvailableIds={unassignedLeads.map(l => l.id)}
                scopeLeads={unassignedLeads}
                isInbound={filters.bucket === 'inbound'}
                initialDialerScope="unassigned"
                selectedIds={selectedLeads}
                onSelect={setSelectedLeads}
                onClear={() => setSelectedLeads([])}
            />
        </CardHeader>
        <CardContent>
           {loading || isRefreshing ? (
             <div className="text-center"><Loader /></div>
           ) : unassignedLeads.length > 0 ? (
            <Accordion type="multiple" defaultValue={['New']} className="w-full space-y-2">
              {Object.entries(groupedUnassignedLeads).sort(([statusA], [statusB]) => statusA.localeCompare(statusB)).map(([status, leads]) => {
                const sortedLeads = [...leads].sort((a, b) => (hasLeadContact(b) ? 1 : 0) - (hasLeadContact(a) ? 1 : 0));
                const groupKey = `unassigned-${status}`;
                const currentPage = paginationState[groupKey] || 1;
                const totalPages = Math.ceil(sortedLeads.length / LEADS_PER_PAGE);
                const paginatedLeads = sortedLeads.slice((currentPage - 1) * LEADS_PER_PAGE, currentPage * LEADS_PER_PAGE);
                const isAllInGroupSelected = leads.length > 0 && leads.every(l => selectedLeads.includes(l.id));

                return (
                  <AccordionItem value={status} key={status}>
                    <div className="bg-muted px-4 rounded-md flex items-center justify-between">
                        <div className="flex items-center gap-2">
                           <Checkbox
                                checked={isAllInGroupSelected}
                                onCheckedChange={() => handleSelectAllInGroup(leads)}
                                onClick={(e) => e.stopPropagation()}
                                id={`select-all-unassigned-${status}`}
                            />
                            <div onClick={(e) => e.stopPropagation()} className="mr-1">
                              <CustomBulkSelectControl
                                  compact={true}
                                  label={`Unassigned (${status})`}
                                  allAvailableIds={leads.map(l => l.id)}
                                  scopeLeads={unassignedLeads}
                                  isInbound={filters.bucket === 'inbound'}
                                  initialDialerScope="unassigned"
                                  initialStatusScope={status}
                                  selectedIds={selectedLeads}
                                  onSelect={setSelectedLeads}
                              />
                            </div>
                            <AccordionTrigger className="py-0 flex-1">
                              <div className="flex items-center gap-2">
                                <LeadStatusBadge status={status as LeadStatus} />
                                <Badge>{leads.length} Leads</Badge>
                              </div>
                            </AccordionTrigger>
                        </div>
                      </div>
                    <AccordionContent className="pt-2">
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-8 px-2 md:px-4"></TableHead>
                                        <TableHead className="px-2 md:px-4">Prospect+ ID</TableHead>
                                        <TableHead className="px-2 md:px-4">Company</TableHead>
                                        <TableHead className="px-2 md:px-4 text-center">Calls Made</TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4">Source</TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4">Contact</TableHead>
                                        <TableHead className="hidden md:table-cell px-2 md:px-4">AI Enrichment</TableHead>
                                        <TableHead className="w-[120px] text-right px-2 md:px-4">Actions</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {paginatedLeads.map((lead) => (
                                        <TableRow key={lead.id} data-state={selectedLeads.includes(lead.id) && "selected"}>
                                            <TableCell className="px-2 md:px-4">
                                                <Checkbox 
                                                    checked={selectedLeads.includes(lead.id)} 
                                                    onCheckedChange={(checked) => handleSelectLead(lead.id, !!checked)} 
                                                    aria-label={`Select lead ${lead.companyName}`} 
                                                />
                                            </TableCell>
                                            <TableCell className="px-2 md:px-4 font-mono text-xs text-muted-foreground whitespace-nowrap">
                                                {getProspectPlusId(lead)}
                                            </TableCell>
                                            <TableCell className="px-2 md:px-4">
                                                <Button variant="link" className="p-0 h-auto text-left" onClick={() => window.open(`/leads/${lead.id}`, '_blank')}>
                                                    {lead.companyName}
                                                </Button>
                                            </TableCell>
                                            <TableCell className="px-2 md:px-4 text-center"><CallAttemptBadge attempts={getCallCount(lead)} variant="default" /></TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4 font-medium text-xs text-slate-700">{lead.customerSource || 'N/A'}</TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                {hasLeadContact(lead) ? (
                                                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 flex items-center gap-1 w-fit">
                                                        <UserCheck className="w-3 h-3 text-emerald-600" />
                                                        Has Contact
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="bg-slate-100/80 text-slate-500 border-slate-200 flex items-center gap-1 w-fit">
                                                        <UserX className="w-3 h-3 text-slate-400" />
                                                        No Contact
                                                    </Badge>
                                                )}
                                            </TableCell>
                                            <TableCell className="hidden md:table-cell px-2 md:px-4">
                                                {renderAiEnrichmentCell(lead)}
                                            </TableCell>
                                            <TableCell className="text-right px-2 md:px-4">
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button variant="ghost" size="icon">
                                                            <MoreHorizontal className="h-4 w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent>
                                                        <DropdownMenuItem
                                                            onClick={() => handleSingleLeadEnrich(lead)}
                                                            className="text-[#095c7b] focus:text-[#095c7b] font-medium"
                                                        >
                                                            <Sparkles className="mr-2 h-4 w-4 text-[#095c7b]" />
                                                            Enrich with AI
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem onClick={() => handleAssign(lead.id)}>
                                                            <UserPlus className="mr-2 h-4 w-4" />
                                                            Assign to Me
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => confirmDelete([lead.id])}>
                                                            <Trash2 className="mr-2 h-4 w-4" />
                                                            Delete
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                         {totalPages > 1 && (
                            <div className="flex items-center justify-end gap-2 pt-4 text-sm">
                                <Button variant="outline" size="sm" onClick={() => handlePageChange(groupKey, currentPage - 1)} disabled={currentPage === 1}>Previous</Button>
                                <div className="flex items-center gap-1">
                                    Page
                                    <form onSubmit={(e) => handleJumpToPage(e, groupKey, totalPages, handlePageChange)} >
                                        <Input
                                            type="number"
                                            name="page"
                                            defaultValue={currentPage}
                                            className="h-7 w-12"
                                            min="1"
                                            max={totalPages}
                                        />
                                    </form>
                                    of {totalPages}
                                </div>
                                <Button variant="outline" size="sm" onClick={() => handlePageChange(groupKey, currentPage + 1)} disabled={currentPage === totalPages}>Next</Button>
                            </div>
                        )}
                    </AccordionContent>
                  </AccordionItem>
                )
              })}
            </Accordion>
           ) : (
             <div className="py-10 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                No unassigned leads found.
             </div>
           )}
        </CardContent>
      </Card>
      )}
    </div>
     <MapModal
        isOpen={!!selectedAddress}
        onClose={() => setSelectedAddress(null)}
        address={selectedAddress || ''}
      />
    <Dialog open={isReassignDialogOpen} onOpenChange={(open) => {
        setIsReassignDialogOpen(open);
        if (!open) {
            setReassignToUsers([]);
            setReassignQuantityMode('all');
            setReassignCustomCount('');
            setReassignDialerFilter('all');
            setReassignStatusFilter('all');
        }
    }}>
        <DialogContent className="max-w-lg">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                    <UserCog className="h-5 w-5 text-primary" />
                    <span>Reassign Leads</span>
                </DialogTitle>
                <DialogDescription>
                    You have selected <strong>{idsForReassignment.length}</strong> lead(s). Choose how many to reassign and select target users for distribution.
                </DialogDescription>
            </DialogHeader>
            <div className="py-3 space-y-4">
                {/* Quantity Mode Selection */}
                <div className="space-y-2 border rounded-md p-3 bg-muted/30">
                    <Label className="text-xs font-semibold text-foreground">Reassign Quantity</Label>
                    <div className="flex items-center gap-2 pt-1">
                        <Button
                            type="button"
                            size="sm"
                            variant={reassignQuantityMode === 'all' ? 'default' : 'outline'}
                            onClick={() => setReassignQuantityMode('all')}
                            className="h-8 text-xs flex-1"
                        >
                            All ({idsForReassignment.length})
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={reassignQuantityMode === 'custom' ? 'default' : 'outline'}
                            onClick={() => {
                                setReassignQuantityMode('custom');
                                if (!reassignCustomCount) setReassignCustomCount(Math.min(25, reassignScopeInfo.filteredPool.length || idsForReassignment.length).toString());
                            }}
                            className="h-8 text-xs flex-1"
                        >
                            Custom Quantity
                        </Button>
                    </div>

                    {reassignQuantityMode === 'custom' && (
                        <div className="space-y-2.5 pt-2 border-t border-border mt-2 animate-in fade-in duration-150">
                            {/* Filter preselected pool by Dialer / Unassigned & Status */}
                            {(reassignScopeInfo.dialers.length > 0 || reassignScopeInfo.unassignedCount > 0) && (
                                <div className="p-2 rounded bg-background border border-border/80 space-y-1.5">
                                    <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                                        <span>Target Scope from Selection:</span>
                                        <span className="font-mono text-primary font-semibold">
                                            {reassignScopeInfo.filteredPool.length} available
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <select
                                            value={reassignDialerFilter}
                                            onChange={(e) => {
                                                setReassignDialerFilter(e.target.value);
                                                setReassignCustomCount('');
                                            }}
                                            className="w-full h-7 text-xs rounded border border-input bg-card px-2 py-0.5 text-foreground"
                                        >
                                            <option value="all">All Selected ({idsForReassignment.length})</option>
                                            {reassignScopeInfo.unassignedCount > 0 && (
                                                <option value="unassigned">Unassigned ({reassignScopeInfo.unassignedCount})</option>
                                            )}
                                            {reassignScopeInfo.dialers.map((d) => (
                                                <option key={d.name} value={d.name}>{d.name} ({d.count})</option>
                                            ))}
                                        </select>
                                        <select
                                            value={reassignStatusFilter}
                                            onChange={(e) => {
                                                setReassignStatusFilter(e.target.value);
                                                setReassignCustomCount('');
                                            }}
                                            className="w-full h-7 text-xs rounded border border-input bg-card px-2 py-0.5 text-foreground"
                                        >
                                            <option value="all">All Statuses ({reassignScopeInfo.statuses.reduce((acc, s) => acc + s.count, 0)})</option>
                                            {reassignScopeInfo.statuses.map((s) => (
                                                <option key={s.status} value={s.status}>{s.status} ({s.count})</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            )}

                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <span>Amount from pool (max {reassignScopeInfo.filteredPool.length}):</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Input
                                    type="number"
                                    min={1}
                                    max={reassignScopeInfo.filteredPool.length}
                                    value={reassignCustomCount}
                                    onChange={(e) => setReassignCustomCount(e.target.value)}
                                    placeholder={`1 - ${reassignScopeInfo.filteredPool.length}`}
                                    className="h-8 text-xs font-mono"
                                />
                                <div className="flex gap-1">
                                    {[10, 25, 50, 100].filter(n => n < reassignScopeInfo.filteredPool.length).map(n => (
                                        <Button
                                            key={n}
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setReassignCustomCount(n.toString())}
                                            className="h-8 px-2 text-[11px] font-mono"
                                        >
                                            {n}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                            <div className="flex items-center justify-between text-xs pt-1">
                                <span className="text-muted-foreground">Selection Strategy:</span>
                                <div className="flex gap-1 bg-background p-0.5 rounded border border-border">
                                    <button
                                        type="button"
                                        onClick={() => setReassignSelectionStrategy('random')}
                                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                            reassignSelectionStrategy === 'random' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                                        }`}
                                    >
                                        Random Sample
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setReassignSelectionStrategy('sequential')}
                                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                            reassignSelectionStrategy === 'sequential' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                                        }`}
                                    >
                                        Top / First N
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Target Users */}
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold">Assign to</Label>
                        <span className="text-xs text-muted-foreground">{reassignToUsers.length} user(s) selected</span>
                    </div>
                    <ScrollArea className="h-44 border rounded-md p-2 bg-background">
                        <div className="space-y-2">
                            {reassignUserList.map((u) => (
                                <div key={u.uid} className="flex items-center space-x-2">
                                    <Checkbox
                                        id={`reassign-${u.uid}`}
                                        checked={reassignToUsers.includes(u.displayName!)}
                                        onCheckedChange={(checked) => handleReassignUserSelect(!!checked, u.displayName!)}
                                    />
                                    <Label htmlFor={`reassign-${u.uid}`} className="font-normal text-xs cursor-pointer">
                                        {u.displayName}
                                    </Label>
                                </div>
                            ))}
                        </div>
                    </ScrollArea>
                </div>
            </div>
            <DialogFooter className="gap-2">
                <DialogClose asChild>
                    <Button variant="outline" size="sm">Cancel</Button>
                </DialogClose>
                <Button 
                    onClick={handleBulkReassign} 
                    disabled={
                        reassignToUsers.length === 0 || 
                        (reassignQuantityMode === 'custom' && (!reassignCustomCount || parseInt(reassignCustomCount, 10) <= 0 || reassignScopeInfo.filteredPool.length === 0))
                    }
                    size="sm"
                >
                    Confirm Reassignment ({
                        reassignQuantityMode === 'custom' && parseInt(reassignCustomCount, 10) > 0
                            ? Math.min(parseInt(reassignCustomCount, 10), reassignScopeInfo.filteredPool.length)
                            : (reassignQuantityMode === 'custom' ? reassignScopeInfo.filteredPool.length : idsForReassignment.length)
                    })
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <AlertDialog open={leadsToDelete.length > 0} onOpenChange={(open) => !open && setLeadsToDelete([])}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                <AlertDialogDescription>
                    This will permanently delete {leadsToDelete.length} lead(s) and all associated data (contacts, notes, etc.). This action cannot be undone.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} disabled={isDeleting} className="bg-destructive hover:bg-destructive/90">
                    {isDeleting ? <Loader /> : 'Delete'}
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
    <DialerInsightsDialog
      open={dialerInsightsOpen}
      onOpenChange={setDialerInsightsOpen}
      data={pendingDialData}
      onConfirmDial={() => {
        if (pendingDialData) {
          executeCall(pendingDialData.leadId || '', pendingDialData.phoneNumber || '');
        }
      }}
    />
    <BatchEnrichmentDialog
      isOpen={isBatchEnrichDialogOpen}
      onOpenChange={setIsBatchEnrichDialogOpen}
      jobId={activeJobId}
      leadIds={batchEnrichTargetIds}
      allLeads={allLeads}
      requestorUid={userProfile?.uid || user?.uid}
      onComplete={handleBatchEnrichComplete}
    />
    <AdminEnrichmentBatchesDialog
      isOpen={isBatchMonitorOpen}
      onOpenChange={setIsBatchMonitorOpen}
      onOpenLiveBatch={(jobId) => {
        setActiveJobId(jobId);
        setIsBatchEnrichDialogOpen(true);
      }}
    />
    <EnrichmentDialerReviewDialog
      isOpen={isEnrichmentReviewOpen}
      onOpenChange={setIsEnrichmentReviewOpen}
      selectedLeads={enrichedLeadsToAssign}
      allDialers={allDialers}
      onConfirmAndStart={handleConfirmAndStartEnrichment}
      onCancel={() => setIsEnrichmentReviewOpen(false)}
    />

    {/* FLOATING MINIMIZED PICTURE-IN-PICTURE DOCK WHEN DIALOG IS CLOSED */}
    {!isBatchEnrichDialogOpen && backgroundJob && (backgroundJob.status === 'running' || backgroundJob.status === 'paused') && (
      <aside
        aria-label="Background enrichment status"
        onClick={() => {
          setActiveJobId(backgroundJob.id);
          setIsBatchEnrichDialogOpen(true);
        }}
        className="fixed bottom-6 right-6 z-50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#095c7b]/30 hover:border-[#095c7b] shadow-2xl rounded-2xl p-3.5 flex items-center gap-3.5 max-w-sm cursor-pointer transition-all duration-200 hover:scale-[1.02] group ring-1 ring-black/5 animate-in slide-in-from-bottom-4 fade-in"
      >
        <div className="h-9 w-9 rounded-xl bg-[#095c7b] text-white flex items-center justify-center shrink-0 shadow-xs">
          <Sparkles className="h-4 w-4 animate-pulse text-teal-300" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
              AI Batch Enrichment
            </span>
            <Badge
              variant="outline"
              className={cn(
                'text-[9px] px-1.5 py-0 uppercase font-bold shrink-0',
                backgroundJob.status === 'running' && 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/60 animate-pulse',
                backgroundJob.status === 'paused' && 'bg-amber-50 text-amber-700 border-amber-300'
              )}
            >
              {backgroundJob.status === 'running' ? 'Active' : 'Paused'}
            </Badge>
          </div>

          <div className="w-40 bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-[#095c7b] h-full transition-all duration-300 rounded-full"
              style={{
                width: `${Math.min(100, Math.round(((backgroundJob.processedCount || 0) / (backgroundJob.totalLeads || 1)) * 100))}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {backgroundJob.processedCount || 0} / {backgroundJob.totalLeads || 0} ({Math.min(100, Math.round(((backgroundJob.processedCount || 0) / (backgroundJob.totalLeads || 1)) * 100))}%)
            </p>
            {backgroundJob.requestorName && (
              <span
                className="text-[9px] text-slate-500 dark:text-slate-400 truncate max-w-[100px] font-medium"
                title={`Started by ${backgroundJob.requestorName}${backgroundJob.requestorEmail ? ` (${backgroundJob.requestorEmail})` : ''}`}
              >
                by {backgroundJob.requestorName.split(' ')[0]}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          title="Maximize Progress Modal"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Maximize2 className="h-4 w-4 text-[#095c7b] dark:text-teal-400 group-hover:scale-110 transition-transform" />
        </button>
      </aside>
    )}
    </>
  )
}
