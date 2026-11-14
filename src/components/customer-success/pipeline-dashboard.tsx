"use client"

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { collection, query, where, getDocs, collectionGroup } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Lead, UserProfile, Contact } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Phone, Building, User as UserIcon, AlertCircle, Mail, FileText, Filter, MapPin, Store, Search, Kanban, List, LayoutGrid, ArrowUpDown, TableProperties as TableIcon, UserCog, PhoneCall, Ban, Sparkles, Calendar, Clock } from 'lucide-react';
import { parseISO, startOfDay } from 'date-fns';
import { logActivity, logCallActivity, logCsCallActivity, updateLeadDetails } from '@/services/firebase';
import { initiateOutboundCall, resolveUserTelephonyProvider, buildInitiatedCallActivity } from '@/lib/telephony';
import { deactivateLocalMileAccessForLead } from '@/services/localmile-deactivation';
import { deactivateMailPlusCustomerForLead } from '@/services/mailplus-customer-deactivation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { parseDateString, safeFormatDate } from '@/lib/utils';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';


// Dialogs
import { LeadEmailDialog } from '../account-manager/lead-email-dialog';
import { LeadNotesDialog } from '../account-manager/lead-notes-dialog';
import { SmsDialog } from '@/components/sms-dialog';

export interface LeadOriginInfo {
    label: string;
    type: 'outbound' | 'inbound' | 'field_sales' | 'account_manager' | 'multisite' | 'franchisee' | 'marketing' | 'customer_success' | 'other';
    badgeClass: string;
}

export function getLeadOrigin(lead: Lead): LeadOriginInfo {
    if (!lead) {
        return { label: 'Unknown', type: 'other', badgeClass: 'bg-slate-50 text-slate-600 border-slate-200' };
    }

    // 1. Check bucketHistory if available (earliest oldBucket before customer_success)
    if (lead.bucketHistory && Array.isArray(lead.bucketHistory) && lead.bucketHistory.length > 0) {
        const sortedHistory = [...lead.bucketHistory].sort((a, b) => {
            const dateA = a.date ? new Date(a.date).getTime() : 0;
            const dateB = b.date ? new Date(b.date).getTime() : 0;
            return dateA - dateB;
        });

        for (const entry of sortedHistory) {
            const oldB = (entry.oldBucket || '').trim().toLowerCase();
            if (oldB && oldB !== 'customer_success' && oldB !== 'unassigned' && oldB !== 'blank' && oldB !== 'none') {
                if (oldB === 'outbound') {
                    return { label: 'Outbound', type: 'outbound', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
                }
                if (oldB === 'inbound' || oldB === 'website') {
                    return { label: 'Inbound (Website)', type: 'inbound', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
                }
                if (oldB === 'field_sales' || oldB === 'field') {
                    return { label: 'Field Sales', type: 'field_sales', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
                }
                if (oldB === 'account_manager' || oldB === 'am') {
                    return { label: 'Account Manager', type: 'account_manager', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' };
                }
                if (oldB === 'multisite') {
                    return { label: 'MultiSite', type: 'multisite', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' };
                }
                if (oldB === 'marketing' || oldB === 'nurture') {
                    return { label: 'Marketing / Nurture', type: 'marketing', badgeClass: 'bg-pink-50 text-pink-700 border-pink-200' };
                }
                if (oldB === 'lpo_plus') {
                    return { label: 'LPO.Plus', type: 'other', badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
                }
            }
        }
    }

    // 2. Check explicit attributes
    const custSourceLower = (lead.customerSource || '').toLowerCase();
    const leadSourceLower = (lead.leadSource || '').toLowerCase();
    const campaignLower = (lead.campaign || '').toLowerCase();

    // Inbound / Website check
    const isInbound = 
        custSourceLower.includes('inbound') || custSourceLower.includes('website') || custSourceLower.includes('web') ||
        leadSourceLower.includes('inbound') || leadSourceLower.includes('website') || leadSourceLower.includes('web') ||
        campaignLower.includes('inbound') || campaignLower.includes('website') ||
        !!lead.inboundDetails;

    // Outbound check
    const isOutbound = 
        lead.wasOutbound === true ||
        !!lead.dialerAssigned ||
        custSourceLower.includes('outbound') || custSourceLower.includes('dialer') ||
        leadSourceLower.includes('outbound') || leadSourceLower.includes('dialer');

    // Franchisee check
    const isFranchisee = 
        lead.isZeeCreated === true ||
        lead.leadSource === 'Franchisee Generated' ||
        lead.customerSource === 'Franchisee Generated' ||
        lead.campaign === 'Franchisee Generated' ||
        lead.createdByRole?.toLowerCase() === 'franchisee' ||
        lead.leadSource === '-4';

    if (isInbound) {
        return { label: 'Inbound (Website)', type: 'inbound', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    }

    if (isOutbound) {
        return { label: 'Outbound', type: 'outbound', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
    }

    if (isFranchisee) {
        return { label: 'Franchisee', type: 'franchisee', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' };
    }

    if (lead.fieldSales || lead.fieldRepAssigned) {
        return { label: 'Field Sales', type: 'field_sales', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    }

    if (lead.campaign === 'MultiSite' || (lead.multiSiteLocations && lead.multiSiteLocations.length > 0)) {
        return { label: 'MultiSite', type: 'multisite', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' };
    }

    if (lead.accountManagerAssigned) {
        return { label: 'Account Manager', type: 'account_manager', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' };
    }

    if (lead.campaign === 'Customer Success Generated') {
        return { label: 'CS Direct', type: 'customer_success', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200' };
    }

    if (lead.customerSource && lead.customerSource !== 'Unassigned') {
        return { label: lead.customerSource, type: 'other', badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' };
    }

    if (lead.leadSource && lead.leadSource !== '-4') {
        return { label: lead.leadSource, type: 'other', badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' };
    }

    return { label: 'Outbound', type: 'outbound', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
}

export function getLeadSystemEnteredDate(lead: Lead): string | undefined {
    if (!lead) return undefined;
    return (
        lead.dateLeadEntered ||
        (lead as any).dateCreated ||
        (lead as any).createdAt ||
        lead.inboundDetails?.submittedAt ||
        lead.assignedToDialerAt
    );
}

export function getLeadCsBucketDate(lead: Lead): string | undefined {
    if (!lead) return undefined;

    // 1. Check explicit fields if set
    const explicitDate = (lead as any).dateCustomerSuccessEntered || 
                         (lead as any).customerSuccessDate || 
                         (lead as any).dateCustomerSuccessAssigned || 
                         (lead as any).customerSuccessAssignedAt ||
                         (lead as any).dateMovedToCS;
    if (explicitDate) return explicitDate;

    // 2. Check bucketHistory for entry where newBucket === 'customer_success'
    if (lead.bucketHistory && Array.isArray(lead.bucketHistory) && lead.bucketHistory.length > 0) {
        const csHistoryEntries = lead.bucketHistory.filter(
            bh => (bh.newBucket || '').trim().toLowerCase() === 'customer_success'
        );
        if (csHistoryEntries.length > 0) {
            const sorted = [...csHistoryEntries].sort((a, b) => {
                const dA = a.date ? new Date(a.date).getTime() : 0;
                const dB = b.date ? new Date(b.date).getTime() : 0;
                return dA - dB;
            });
            if (sorted[0]?.date) {
                return sorted[0].date;
            }
        }
    }

    // 3. If lead was generated directly in CS
    if (lead.campaign === 'Customer Success Generated' || (lead as any).leadSource === 'Customer Success Generated') {
        return getLeadSystemEnteredDate(lead);
    }

    // 4. Fallback for lead in customer_success bucket
    if (lead.bucket === 'customer_success') {
        return getLeadSystemEnteredDate(lead);
    }

    return undefined;
}

export function getPrimaryContact(lead: Lead): Contact | null {
    if (lead?.contacts && Array.isArray(lead.contacts) && lead.contacts.length > 0) {
        return lead.contacts.find((c: any) => c.isPrimary) || lead.contacts[0];
    }
    return null;
}

export function getLeadContactName(lead: Lead): string {
    if (!lead) return 'No Contact';
    const primary = getPrimaryContact(lead);
    if (primary?.name && primary.name.trim() && primary.name.trim().toLowerCase() !== 'n/a') {
        return primary.name.trim();
    }
    if (primary?.firstName || primary?.lastName) {
        const full = [primary.firstName, primary.lastName].filter(Boolean).join(' ').trim();
        if (full) return full;
    }
    const legacyName = (lead as any).contactName || (lead as any).contact_name || (lead as any).primaryContactPerson;
    if (typeof legacyName === 'string' && legacyName.trim() && legacyName.trim().toLowerCase() !== 'n/a') {
        return legacyName.trim();
    }
    if (lead.discoveryData?.personSpokenWithName && lead.discoveryData.personSpokenWithName.trim()) {
        return lead.discoveryData.personSpokenWithName.trim();
    }
    if (lead.discoveryData?.decisionMakerName && lead.discoveryData.decisionMakerName.trim()) {
        return lead.discoveryData.decisionMakerName.trim();
    }
    const inbound = lead.inboundDetails as any;
    if (inbound?.name && typeof inbound.name === 'string' && inbound.name.trim()) {
        return inbound.name.trim();
    }
    if (inbound?.fullName && typeof inbound.fullName === 'string' && inbound.fullName.trim()) {
        return inbound.fullName.trim();
    }
    return 'No Contact';
}

export default function CustomerSuccessDashboard() {
    const { userProfile, loading } = useAuth();
    
    const [leads, setLeads] = useState<Lead[]>([]);
    const [isLoadingData, setIsLoadingData] = useState(true);
    const [accountManagers, setAccountManagers] = useState<UserProfile[]>([]);

    const [viewMode, setViewMode] = useState<'board' | 'accordion' | 'grid' | 'table'>('table');
    const [sortBy, setSortBy] = useState<'franchisee' | 'companyName' | 'dateLeadEntered' | 'dateCsEntered'>('franchisee');

    const {
        draftFilters,
        appliedFilters,
        updateDraftFilter,
        applyFilters,
        resetFilters,
        hasUnappliedFilters,
        hasActiveFilters,
    } = useStagedFilters({
        selectedCs: 'all',
        searchQuery: '',
        status: 'all',
        campaign: 'all',
        origin: 'all',
        franchisee: '',
        state: '',
        suburb: '',
        postcode: '',
    });

    // Dialog state
    const [emailDialogOpen, setEmailDialogOpen] = useState(false);
    const [notesDialogOpen, setNotesDialogOpen] = useState(false);
    const [activeLead, setActiveLead] = useState<Lead | null>(null);
    const [calledDialogOpen, setCalledDialogOpen] = useState(false);
    const [calledLead, setCalledLead] = useState<Lead | null>(null);
    const [lostDialogOpen, setLostDialogOpen] = useState(false);
    const [lostLead, setLostLead] = useState<Lead | null>(null);
    const [smsDialogOpen, setSmsDialogOpen] = useState(false);
    const [smsTargetPhone, setSmsTargetPhone] = useState('');
    const [smsTargetName, setSmsTargetName] = useState('');

    // Hierarchy reasons dropdowns
    const [hierarchyThemes, setHierarchyThemes] = useState<any[]>([]);
    const [selectedThemeId, setSelectedThemeId] = useState<string>('');
    const [selectedWhyId, setSelectedWhyId] = useState<string>('');
    const [selectedReasonId, setSelectedReasonId] = useState<string>('');

    // Journeys & States
    const [journeys, setJourneys] = useState<any[]>([]);
    const [journeyStates, setJourneyStates] = useState<Record<string, any[]>>({});
    
    const [submittingCall, setSubmittingCall] = useState(false);
    const [callOutcome, setCallOutcome] = useState('Call Back/Follow-up');
    const [callNotes, setCallNotes] = useState('');

    const [submittingLost, setSubmittingLost] = useState(false);
    const [lostNotes, setLostNotes] = useState('');
    const [lostAction, setLostAction] = useState('none'); // 'none', 'email', 'sms'

    const [assignDialogOpen, setAssignDialogOpen] = useState(false);
    const [selectedCsForAssign, setSelectedCsForAssign] = useState<string>('');
    const [submittingAssign, setSubmittingAssign] = useState(false);

    useEffect(() => {
        if (assignDialogOpen && activeLead) {
            setSelectedCsForAssign(activeLead.customerSuccessAssigned || 'unassigned');
        }
    }, [assignDialogOpen, activeLead]);

    const handleAssignCs = async () => {
        if (!activeLead || !activeLead.id) return;
        setSubmittingAssign(true);
        try {
            const csValue = selectedCsForAssign === 'unassigned' ? '' : selectedCsForAssign;
            await updateLeadDetails(activeLead.id, activeLead, {
                customerSuccessAssigned: csValue
            });
            await logActivity(activeLead.id, {
                type: 'Update',
                notes: `Reassigned Customer Success to ${csValue || 'Unassigned'}`,
                author: loggedInCsName || 'System'
            });

            setLeads(prevLeads => prevLeads.map(l => {
                if (l.id === activeLead.id) {
                    return { ...l, customerSuccessAssigned: csValue };
                }
                return l;
            }));

            setAssignDialogOpen(false);
            setSelectedCsForAssign('');
        } catch (error) {
            console.error("Failed to assign CS", error);
        } finally {
            setSubmittingAssign(false);
        }
    };

    const handleSaveCallOutcome = async () => {
        if (!calledLead || !calledLead.id) return;
        setSubmittingCall(true);
        try {
            await logCsCallActivity(calledLead.id, {
                outcome: callOutcome,
                notes: callNotes,
                author: loggedInCsName || 'System',
                salesRecordInternalId: calledLead.salesRecordInternalId
            });

            const nowStr = new Date().toISOString();
            const newCallCount = (calledLead.csCallCount || 0) + 1;
            
            // Auto mapping hierarchy fields if callOutcome matches mapped reasons
            const { autoMapLostOutcome } = await import('@/lib/cancellation-reasons-mapper');
            const match = autoMapLostOutcome(callOutcome);
            const mappingUpdate = match ? {
                cancellationTheme: match.themeName,
                cancellationThemeId: match.themeId,
                cancellationCategory: match.whyName,
                cancellationWhyId: match.whyId,
                cancellationReason: match.reasonName,
                cancellationReasonId: match.reasonId,
                cancellationdate: nowStr.split('T')[0]
            } : {};

            await updateLeadDetails(calledLead.id, calledLead, {
                csCalled: true,
                lastContactedDate: nowStr,
                lastCsOutcome: callOutcome,
                csCallCount: newCallCount,
                ...mappingUpdate
            });

            setLeads(prevLeads => prevLeads.map(l => {
                if (l.id === calledLead.id) {
                    return {
                        ...l,
                        csCalled: true,
                        lastContactedDate: nowStr,
                        lastCsOutcome: callOutcome,
                        csCallCount: newCallCount
                    };
                }
                return l;
            }));

            setCalledDialogOpen(false);
            setCallNotes('');
            setCallOutcome('Call Back/Follow-up');
        } catch (error) {
            console.error("Failed to log call outcome", error);
        } finally {
            setSubmittingCall(false);
        }
    };

    const handleSaveLost = async () => {
        if (!lostLead || !lostLead.id) return;
        setSubmittingLost(true);
        try {
            await logActivity(lostLead.id, {
                type: 'Update',
                notes: `Marked as Lost. Notes: ${lostNotes}`,
                author: loggedInCsName || 'System'
            });

            const nowStr = new Date().toISOString();
            
            const selectedThemeObj = hierarchyThemes.find(t => t.id === selectedThemeId);
            const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => w.id === selectedWhyId);
            const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => r.id === selectedReasonId);

            await updateLeadDetails(lostLead.id, lostLead, {
                customerStatus: 'Lost',
                status: 'Lost',
                lastContactedDate: nowStr,
                cancellationTheme: selectedThemeObj?.name || '',
                cancellationThemeId: selectedThemeId,
                cancellationCategory: selectedWhyObj?.name || '',
                cancellationWhyId: selectedWhyId,
                cancellationReason: selectedReasonObj?.name || '',
                cancellationReasonId: selectedReasonId,
                cancellationdate: nowStr.split('T')[0]
            });

            // Deactivate MailPlus / ShipMate customer access if they have access
            const resolvedNsId = String(
                (lostLead as any)?.netsuiteId ||
                lostLead.internalid ||
                lostLead.internalId ||
                (lostLead as any)?.customerEntityId ||
                (/^\d+$/.test(String(lostLead.id).trim()) ? String(lostLead.id).trim() : '')
            ).trim();
            deactivateMailPlusCustomerForLead(
                lostLead.id,
                resolvedNsId || undefined,
                loggedInCsName || 'System'
            ).catch(apiError => {
                console.error("Error calling deactivateMailPlusCustomerForLead in CS pipeline", apiError);
            });

            // Call LocalMile.Plus API to deactivate the user account if they have access
            deactivateLocalMileAccessForLead(lostLead.id, lostLead.contacts).catch(apiError => {
                console.error("Error calling deactivateLocalMileAccessForLead in CS pipeline", apiError);
            });

            setLeads(prevLeads => prevLeads.map(l => {
                if (l.id === lostLead.id) {
                    return {
                        ...l,
                        customerStatus: 'Lost',
                        status: 'Lost',
                        lastContactedDate: nowStr
                    };
                }
                return l;
            }));

            setLostDialogOpen(false);
            setLostNotes('');
            
            const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user' || userProfile?.role === 'user';

            if (lostAction === 'email') {
                setActiveLead(lostLead);
                setEmailDialogOpen(true);
            } else if (lostAction === 'sms' && !isUserRole) {
                const phone = lostLead.customerPhone || (lostLead.contacts && lostLead.contacts.length > 0 ? lostLead.contacts[0].phone : '');
                const name = lostLead.companyName || '';
                if (phone) {
                    setSmsTargetPhone(phone);
                    setSmsTargetName(name);
                    setSmsDialogOpen(true);
                } else {
                    console.log('No phone number found to send SMS.');
                }
            }
            setLostAction('none');
        } catch (error) {
            console.error("Failed to mark as lost", error);
        } finally {
            setSubmittingLost(false);
        }
    };

    const isAdmin = userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Sales Manager' || userProfile?.activeRole === 'Marketing Manager' || userProfile?.activeRole === 'super user';
    const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';
    const isCs = userProfile?.activeRole === 'Customer Success';
    const canAssignCs = isAdmin;
    
    const getCsName = (am: UserProfile) => {
        return am.displayName || [am.firstName, am.lastName].filter(Boolean).join(' ') || am.email || am.uid;
    };
    
    const loggedInCsName = userProfile ? getCsName(userProfile as UserProfile) : '';

    // Fetch cancellation reasons hierarchy
    useEffect(() => {
        async function fetchHierarchy() {
            try {
                const snap = await getDocs(collection(firestore, 'cancellation_hierarchy'));
                setHierarchyThemes(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
            } catch (error) {
                console.error("Failed to fetch cancellation reasons hierarchy", error);
            }
        }
        fetchHierarchy();
    }, []);

    // Fetch Customer Success for dropdown (only if admin)
    useEffect(() => {
        async function fetchAMs() {
            if (!isAdmin) return;
            try {
                const usersRef = collection(firestore, 'users');
                const q = query(usersRef, where('assignedRoles', 'array-contains', 'Customer Success'));
                const snap = await getDocs(q);
                const ams = snap.docs.map(doc => ({ uid: doc.id, ...doc.data() } as UserProfile));
                setAccountManagers(ams);
            } catch (error) {
                console.error("Failed to fetch account managers", error);
            }
        }
        if (isAdmin) fetchAMs();
    }, [isAdmin]);

    // Fetch Journeys definitions once
    useEffect(() => {
        async function fetchJourneys() {
            try {
                const snap = await getDocs(collection(firestore, 'Journeys'));
                setJourneys(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
            } catch (error) {
                console.error("Failed to fetch journeys", error);
            }
        }
        fetchJourneys();
    }, []);

    // Fetch Journey States for active leads to determine nurture stage
    useEffect(() => {
        if (leads.length === 0) return;
        async function fetchAllJourneyStates() {
            try {
                const statesMap: Record<string, any[]> = {};
                const snap = await getDocs(collectionGroup(firestore, 'journey_states'));
                snap.docs.forEach(doc => {
                    const parentId = doc.ref.parent.parent?.id;
                    if (parentId) {
                        if (!statesMap[parentId]) {
                            statesMap[parentId] = [];
                        }
                        statesMap[parentId].push({ id: doc.id, ...doc.data() });
                    }
                });
                leads.forEach(lead => {
                    if (lead.id && !statesMap[lead.id]) {
                        statesMap[lead.id] = [];
                    }
                });
                setJourneyStates(statesMap);
            } catch (error) {
                console.error("Failed to fetch journey states", error);
            }
        }
        fetchAllJourneyStates();
    }, [leads]);
    
    useEffect(() => {
        if (loading) return;
        if (!isAdmin && !isCs) {
             setIsLoadingData(false);
             return;
        }
        
        async function fetchPipeline() {
            setIsLoadingData(true);
            try {
                const leadsRef = collection(firestore, 'leads');
                let q;
                
                if (isCs) {
                    // Fetch all leads in the customer_success bucket so CS users can see unassigned leads too
                    q = query(leadsRef, where('bucket', '==', 'customer_success'));
                } else if (isAdmin) {
                    if (appliedFilters.selectedCs !== 'all' && appliedFilters.selectedCs !== 'unassigned') {
                        q = query(leadsRef, where('customerSuccessAssigned', '==', appliedFilters.selectedCs));
                    } else {
                        // For 'all' or 'unassigned', fetch leads in the customer_success bucket
                        q = query(leadsRef, where('bucket', '==', 'customer_success'));
                    }
                } else {
                     setIsLoadingData(false);
                     return;
                }
                
                if (q) {
                    const snap = await getDocs(q);
                    const fetchedLeads = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead));
                    
                    // Client-side filtering in case query doesn't match perfectly
                    const filteredLeads = fetchedLeads.filter(l => 
                        isCs ? (l.customerSuccessAssigned === loggedInCsName || !l.customerSuccessAssigned) : 
                        (appliedFilters.selectedCs !== 'all' && appliedFilters.selectedCs !== 'unassigned' ? l.customerSuccessAssigned === appliedFilters.selectedCs : true)
                    );
                    
                    // Fetch contacts subcollection and bucket_history subcollection for leads
                    const leadsWithDetails = await Promise.all(
                        filteredLeads.map(async (l) => {
                            let updated = { ...l };
                            
                            // Fetch contacts subcollection if not populated
                            if (!updated.contacts || !Array.isArray(updated.contacts) || updated.contacts.length === 0) {
                                try {
                                    let cSnap = await getDocs(collection(firestore, 'leads', l.id, 'contacts'));
                                    if (cSnap.empty) {
                                        cSnap = await getDocs(collection(firestore, 'companies', l.id, 'contacts'));
                                    }
                                    if (!cSnap.empty) {
                                        updated.contacts = cSnap.docs.map(d => ({ id: d.id, ...d.data() } as Contact));
                                    }
                                } catch (err) {
                                    console.error(`Error fetching contacts for lead ${l.id}:`, err);
                                }
                            }

                            // Fetch bucket_history subcollection for leads where bucketHistory array is missing
                            if (!updated.bucketHistory || !Array.isArray(updated.bucketHistory) || updated.bucketHistory.length === 0) {
                                try {
                                    const bhSnap = await getDocs(collection(firestore, 'leads', l.id, 'bucket_history'));
                                    if (!bhSnap.empty) {
                                        const historyList = bhSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));
                                        updated.bucketHistory = historyList;
                                    }
                                } catch (err) {
                                    // ignore
                                }
                            }

                            return updated;
                        })
                    );

                    setLeads(leadsWithDetails);
                }
            } catch (error) {
                console.error("Error fetching pipeline leads", error);
            } finally {
                setIsLoadingData(false);
            }
        }
        
        fetchPipeline();
    }, [loading, isCs, isAdmin, loggedInCsName, appliedFilters.selectedCs]);
    
    // Apply Advanced Filters and Search
    const filteredLeads = useMemo(() => {
        const amNames = new Set(accountManagers.map(getCsName));
        return leads.filter(lead => {
            // Must be in the customer_success bucket
            if (lead.bucket !== 'customer_success') return false;

            const statusClean = (lead.status || '').trim().toLowerCase();
            const customerStatusClean = (lead.customerStatus || '').trim().toLowerCase();
            const currentStatusClean = (lead.customerStatus || lead.status || '').trim().toLowerCase();

            const lostStatuses = ['lost', 'lost customer', 'unqualified'];
            const signedStatuses = ['signed', 'won', 'customer', 'signed customer'];

            const isLost = lostStatuses.includes(statusClean) ||
                           lostStatuses.includes(customerStatusClean) ||
                           lostStatuses.includes(currentStatusClean);

            const isSigned = signedStatuses.includes(statusClean) ||
                             signedStatuses.includes(customerStatusClean) ||
                             signedStatuses.includes(currentStatusClean);

            if (isLost || isSigned) return false;

            const currentStatus = lead.customerStatus || lead.status;

            // Filter by Customer Success assignment if admin
            if (isAdmin) {
                if (appliedFilters.selectedCs === 'unassigned') {
                    if (lead.customerSuccessAssigned) return false;
                } else if (appliedFilters.selectedCs !== 'all') {
                    if (lead.customerSuccessAssigned !== appliedFilters.selectedCs) return false;
                }
            } else if (isCs) {
                // CS users only see their own assigned leads + unassigned leads
                if (lead.customerSuccessAssigned && lead.customerSuccessAssigned !== loggedInCsName) {
                    return false;
                }
            }

            if (appliedFilters.searchQuery) {
                const qLower = appliedFilters.searchQuery.toLowerCase();
                const companyMatch = lead.companyName?.toLowerCase().includes(qLower);
                const idMatch = lead.prospectPlusId?.toLowerCase().includes(qLower);
                const contactMatch = getLeadContactName(lead).toLowerCase().includes(qLower);
                const phoneMatch = (lead.customerPhone || lead.contacts?.[0]?.phone || '').toLowerCase().includes(qLower);
                const emailMatch = (lead.customerServiceEmail || lead.contacts?.[0]?.email || '').toLowerCase().includes(qLower);
                if (!companyMatch && !idMatch && !contactMatch && !phoneMatch && !emailMatch) return false;
            }
            if (appliedFilters.status !== 'all' && currentStatus !== appliedFilters.status) return false;
            if (appliedFilters.campaign !== 'all' && lead.campaign !== appliedFilters.campaign) return false;
            if (appliedFilters.origin !== 'all') {
                const origin = getLeadOrigin(lead);
                if (origin.type !== appliedFilters.origin) return false;
            }
            if (appliedFilters.franchisee && !lead.franchisee?.toLowerCase().includes(appliedFilters.franchisee.toLowerCase())) return false;
            if (appliedFilters.state && !lead.address?.state?.toLowerCase().includes(appliedFilters.state.toLowerCase())) return false;
            if (appliedFilters.suburb && !lead.address?.city?.toLowerCase().includes(appliedFilters.suburb.toLowerCase())) return false;
            if (appliedFilters.postcode && !lead.address?.zip?.toLowerCase().includes(appliedFilters.postcode.toLowerCase())) return false;
            return true;
        });
    }, [leads, appliedFilters, accountManagers, isAdmin, isCs, loggedInCsName]);

    // Segmentation Logic
    const priorityLeads = useMemo(() => {
        const today = startOfDay(new Date()).getTime();
        return filteredLeads.filter(lead => {
            const currentStatus = lead.customerStatus || lead.status;
            if (currentStatus === 'Quote Sent') return false;

            const isPriorityStatus = ['Priority Lead', 'High Touch', 'Reschedule', 'Hot Lead'].includes(currentStatus);
            
            const hasAppointmentToday = lead.appointments?.some(app => {
                if (!app.appointmentDate) return false;
                try { return startOfDay(parseISO(app.appointmentDate)).getTime() === today; } catch(e) { return false; }
            });
            
            const hasTaskToday = lead.tasks?.some(task => {
                if (!task.dueDate) return false;
                try { return startOfDay(parseISO(task.dueDate)).getTime() === today; } catch(e) { return false; }
            });
            
            return isPriorityStatus || hasAppointmentToday || hasTaskToday;
        });
    }, [filteredLeads]);
    
    const quotesOut = useMemo(() => {
        return filteredLeads.filter(lead => {
            if (priorityLeads.includes(lead)) return false;
            const currentStatus = lead.customerStatus || lead.status;
            return currentStatus === 'Quote Sent';
        });
    }, [filteredLeads, priorityLeads]);

    const quotesAccepted = useMemo(() => {
        return filteredLeads.filter(lead => {
            if (priorityLeads.includes(lead)) return false;
            const currentStatus = lead.customerStatus || lead.status;
            return currentStatus === 'Quote Accepted';
        });
    }, [filteredLeads, priorityLeads]);

    const productPending = useMemo(() => {
        return filteredLeads.filter(lead => {
            if (priorityLeads.includes(lead)) return false;
            const currentStatus = lead.customerStatus || lead.status;
            return ['ShipMate Pending', 'Trialing ShipMate'].includes(currentStatus);
        });
    }, [filteredLeads, priorityLeads]);

    const localMilePending = useMemo(() => {
        return filteredLeads.filter(lead => {
            if (priorityLeads.includes(lead)) return false;
            const currentStatus = lead.customerStatus || lead.status;
            return ['LocalMile Opportunity', 'LocalMile Pending'].includes(currentStatus);
        });
    }, [filteredLeads, priorityLeads]);

    const wipLeads = useMemo(() => {
        const wipStatuses = ['New', 'In Progress', 'Connected', 'In Qualification'];
        return filteredLeads.filter(lead => {
            if (priorityLeads.includes(lead) || quotesOut.includes(lead) || quotesAccepted.includes(lead) || productPending.includes(lead) || localMilePending.includes(lead)) return false;
            const currentStatus = lead.customerStatus || lead.status;
            return wipStatuses.includes(currentStatus) || !currentStatus;
        });
    }, [filteredLeads, priorityLeads, quotesOut, quotesAccepted, productPending, localMilePending]);
    
    const handleCall = async (leadId: string, phone: string) => {
        initiateOutboundCall(phone, userProfile);
        await logActivity(
            leadId,
            buildInitiatedCallActivity(phone, userProfile, {
                author: loggedInCsName || 'System',
                email: userProfile?.email || undefined,
                sourceLabel: 'Customer Success Pipeline',
            })
        );
    };

    const openLead = (leadId: string) => {
        window.open(`/leads/${leadId}`, '_blank');
    };

    if (loading || isLoadingData) {
        return <FullScreenLoader />;
    }

    if (!isAdmin && !isCs) {
        return <div className="p-6">You do not have permission to view this page.</div>;
    }
    
    return (
        <div className="p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-[#095c7b] tracking-tight">Customer Success Pipeline</h1>
                    <p className="text-[#095c7b]/80 mt-1">Manage your pipeline and daily focus</p>
                </div>
                
                <div className="flex items-center gap-3">
                    {isAdmin && (
                        <>
                            <span className="text-[#095c7b] font-medium text-sm hidden md:inline">View Pipeline For:</span>
                            <div className="w-[220px]">
                                <SearchableSelect
                                    value={draftFilters.selectedCs}
                                    onValueChange={(val) => updateDraftFilter('selectedCs', val)}
                                    placeholder="All Customer Success"
                                    searchPlaceholder="Search CS rep..."
                                    options={[
                                        { value: "all", label: "All Customer Success" },
                                        { value: "unassigned", label: "Unassigned Leads" },
                                        ...accountManagers.map(am => {
                                            const name = getCsName(am);
                                            return { value: name, label: name };
                                        })
                                    ]}
                                    triggerClassName="bg-white border-[#095c7b]/20 h-9"
                                />
                            </div>
                        </>
                    )}

                    <div id="step-cs-search" className="relative hidden md:block w-64">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            type="search"
                            placeholder="Search company..."
                            className="w-full bg-white pl-8 border-[#095c7b]/20"
                            value={draftFilters.searchQuery}
                            onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                        />
                    </div>

                    <Popover>
                        <PopoverTrigger asChild>
                            <Button id="step-cs-filters" variant="outline" className="bg-white border-[#095c7b]/20 text-[#095c7b] gap-2">
                                <Filter className="h-4 w-4" /> Filters
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80">
                            <div className="grid gap-4">
                                <div className="space-y-2">
                                    <h4 className="font-medium leading-none">Advanced Filters</h4>
                                    <p className="text-sm text-muted-foreground">Filter your pipeline leads.</p>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="status">Lead Status</Label>
                                    <SearchableSelect
                                        id="status"
                                        value={draftFilters.status}
                                        onValueChange={(val) => updateDraftFilter('status', val)}
                                        placeholder="All Statuses"
                                        searchPlaceholder="Search statuses..."
                                        options={[
                                            { value: "all", label: "All Statuses" },
                                            { value: "New", label: "New" },
                                            { value: "In Progress", label: "In Progress" },
                                            { value: "Quote Sent", label: "Quote Sent" },
                                            { value: "ShipMate Pending", label: "ShipMate Pending" },
                                            { value: "Trialing ShipMate", label: "Trialing ShipMate" },
                                            { value: "LocalMile Opportunity", label: "LocalMile Opportunity" },
                                            { value: "LocalMile Pending", label: "LocalMile Pending" },
                                        ]}
                                    />
                                </div>
                                {!isFranchiseeRole && (
                                    <>
                                        <div className="grid gap-2">
                                            <Label htmlFor="origin">Original Bucket / Source</Label>
                                            <SearchableSelect
                                                id="origin"
                                                value={draftFilters.origin}
                                                onValueChange={(val) => updateDraftFilter('origin', val)}
                                                placeholder="All Sources"
                                                searchPlaceholder="Search sources..."
                                                options={[
                                                    { value: "all", label: "All Sources" },
                                                    { value: "outbound", label: "Outbound Team" },
                                                    { value: "inbound", label: "Inbound (Website)" },
                                                    { value: "field_sales", label: "Field Sales" },
                                                    { value: "account_manager", label: "Account Manager" },
                                                    { value: "franchisee", label: "Franchisee Generated" },
                                                    { value: "multisite", label: "MultiSite" },
                                                    { value: "marketing", label: "Marketing / Nurture" },
                                                    { value: "customer_success", label: "Customer Success Direct" },
                                                ]}
                                            />
                                        </div>
                                        <div className="grid gap-2">
                                            <Label htmlFor="campaign">Campaign</Label>
                                            <Input id="campaign" placeholder="e.g. MultiSite" value={draftFilters.campaign === 'all' ? '' : draftFilters.campaign} onChange={(e) => updateDraftFilter('campaign', e.target.value || 'all')} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                                        </div>
                                        <div className="grid gap-2">
                                            <Label htmlFor="franchisee">Franchisee</Label>
                                            <Input id="franchisee" placeholder="Filter by Franchisee" value={draftFilters.franchisee} onChange={(e) => updateDraftFilter('franchisee', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                                        </div>
                                    </>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="grid gap-2">
                                        <Label htmlFor="state">State</Label>
                                        <Input id="state" placeholder="State" value={draftFilters.state} onChange={(e) => updateDraftFilter('state', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                                    </div>
                                    <div className="grid gap-2">
                                        <Label htmlFor="suburb">Suburb</Label>
                                        <Input id="suburb" placeholder="Suburb" value={draftFilters.suburb} onChange={(e) => updateDraftFilter('suburb', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                                    </div>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="postcode">Postcode</Label>
                                    <Input id="postcode" placeholder="Postcode" value={draftFilters.postcode} onChange={(e) => updateDraftFilter('postcode', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                                </div>
                                <ApplyFiltersButton
                                    onApply={() => applyFilters()}
                                    hasUnappliedFilters={hasUnappliedFilters}
                                    hasActiveFilters={hasActiveFilters}
                                    onReset={() => resetFilters()}
                                />
                            </div>
                        </PopoverContent>
                    </Popover>

                    <ApplyFiltersButton
                        onApply={() => applyFilters()}
                        hasUnappliedFilters={hasUnappliedFilters}
                        hasActiveFilters={hasActiveFilters}
                        isLoading={isLoadingData}
                        onReset={() => resetFilters()}
                    />
                </div>
            </div>
            
            <div className="md:hidden mb-4 relative w-full">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    type="search"
                    placeholder="Search company..."
                    className="w-full bg-white pl-8 border-[#095c7b]/20"
                    value={draftFilters.searchQuery}
                    onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                />
            </div>
            
            <Tabs defaultValue="priority" className="flex-1 flex flex-col h-full overflow-hidden">
                <div className="bg-white/80 p-1.5 rounded-t-xl border border-white/60 shrink-0 flex flex-col lg:flex-row justify-between items-center gap-3">
                    {viewMode === 'table' ? (
                        <div className="hidden lg:block w-full lg:w-auto flex-1"></div>
                    ) : (
                        <TabsList id="step-cs-tabs" className="bg-transparent overflow-x-auto flex w-full lg:w-auto justify-start lg:justify-start">
                            <TabsTrigger value="priority" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                Priority <Badge variant="secondary" className="ml-2 bg-[#eaf143] text-[#095c7b]">{priorityLeads.length}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="wip" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                Work in Progress <Badge variant="secondary" className="ml-2 bg-slate-200 text-slate-800">{wipLeads.length}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="quotes-out" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                Quotes Out <Badge variant="secondary" className="ml-2 bg-slate-200 text-slate-800">{quotesOut.length}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="quotes-accepted" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                Quote Accepted <Badge variant="secondary" className="ml-2 bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold">{quotesAccepted.length}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="product-pending" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                Product Pending <Badge variant="secondary" className="ml-2 bg-slate-200 text-slate-800">{productPending.length}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="localmile" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                                LocalMile <Badge variant="secondary" className="ml-2 bg-slate-200 text-slate-800">{localMilePending.length}</Badge>
                            </TabsTrigger>
                        </TabsList>
                    )}

                    <div className="flex flex-col sm:flex-row items-center gap-3 w-full lg:w-auto px-2 pb-1.5 lg:pb-0 shrink-0">
                        <div id="step-process-mode-toggle" className="flex items-center gap-1 bg-[#095c7b]/5 border border-[#095c7b]/10 p-0.5 rounded-lg w-full sm:w-auto justify-between sm:justify-start">
                            <span className="text-[10px] font-bold text-[#095c7b] uppercase tracking-wider px-2 hidden sm:inline">View</span>
                            <Button
                                size="sm"
                                variant={viewMode === 'table' ? 'default' : 'ghost'}
                                className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${
                                    viewMode === 'table' 
                                        ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-sm' 
                                        : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                }`}
                                onClick={() => setViewMode('table')}
                                title="Table Tracker View"
                            >
                                <TableIcon className="h-3.5 w-3.5" />
                                <span className="inline">Table</span>
                            </Button>
                            <Button
                                size="sm"
                                variant={viewMode === 'board' ? 'default' : 'ghost'}
                                className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${
                                    viewMode === 'board' 
                                        ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-sm' 
                                        : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                }`}
                                onClick={() => setViewMode('board')}
                                title="Kanban Board View"
                            >
                                <Kanban className="h-3.5 w-3.5" />
                                <span className="inline">Board</span>
                            </Button>
                            <Button
                                size="sm"
                                variant={viewMode === 'accordion' ? 'default' : 'ghost'}
                                className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${
                                    viewMode === 'accordion' 
                                        ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-sm' 
                                        : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                }`}
                                onClick={() => setViewMode('accordion')}
                                title="Accordion Groups View"
                            >
                                <List className="h-3.5 w-3.5" />
                                <span className="inline">Groups</span>
                            </Button>
                            <Button
                                size="sm"
                                variant={viewMode === 'grid' ? 'default' : 'ghost'}
                                className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${
                                    viewMode === 'grid' 
                                        ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-sm' 
                                        : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                }`}
                                onClick={() => setViewMode('grid')}
                                title="Flat Grid View"
                            >
                                <LayoutGrid className="h-3.5 w-3.5" />
                                <span className="inline">Grid</span>
                            </Button>
                        </div>

                        <div id="step-cs-sort" className="flex items-center gap-1.5 w-full sm:w-auto">
                            <ArrowUpDown className="h-3.5 w-3.5 text-[#095c7b]/60 shrink-0" />
                            <span className="text-[10px] font-bold text-[#095c7b]/75 uppercase tracking-wider shrink-0 hidden sm:inline">Sort</span>
                            <Select value={sortBy} onValueChange={(val) => setSortBy(val as any)}>
                                <SelectTrigger className="h-8 w-full sm:w-[170px] text-xs bg-white border-[#095c7b]/20 text-[#095c7b] focus:ring-0">
                                    <SelectValue placeholder="Sort by..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="franchisee" className="text-xs">Franchisee</SelectItem>
                                    <SelectItem value="companyName" className="text-xs">Company Name</SelectItem>
                                    <SelectItem value="dateLeadEntered" className="text-xs">Date Lead Entered</SelectItem>
                                    <SelectItem value="dateCsEntered" className="text-xs">Date Entered CS</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>

                <div className={`flex-1 bg-white/50 rounded-b-xl border border-t-0 border-white/60 p-4 ${viewMode === 'board' ? 'overflow-hidden flex flex-col h-full' : 'overflow-y-auto'}`}>
                    {viewMode === 'table' ? (
                        <LeadGrid leads={filteredLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                    ) : (
                        <>
                            <TabsContent value="priority" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={priorityLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                            <TabsContent value="wip" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={wipLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                            <TabsContent value="quotes-out" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={quotesOut} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                            <TabsContent value="quotes-accepted" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={quotesAccepted} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                            <TabsContent value="product-pending" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={productPending} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                            <TabsContent value="localmile" className={`m-0 h-full ${viewMode === 'board' ? 'flex flex-col overflow-hidden' : ''}`}>
                                <LeadGrid leads={localMilePending} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} journeys={journeys} journeyStates={journeyStates} onMarkCalled={(l) => { setCalledLead(l); setCalledDialogOpen(true); }} onMarkLost={(l) => { setLostLead(l); setLostDialogOpen(true); }} canAssignCs={canAssignCs} onAssign={(l) => { setActiveLead(l); setAssignDialogOpen(true); }} />
                            </TabsContent>
                        </>
                    )}
                </div>
            </Tabs>

            <LeadEmailDialog isOpen={emailDialogOpen} onClose={() => setEmailDialogOpen(false)} lead={activeLead} />
            <LeadNotesDialog isOpen={notesDialogOpen} onClose={() => setNotesDialogOpen(false)} lead={activeLead} />

            <Dialog open={calledDialogOpen} onOpenChange={setCalledDialogOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-[#095c7b] font-bold">Mark Lead as Called</DialogTitle>
                        <DialogDescription>
                            Log call details for {calledLead?.companyName}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Call Outcome</label>
                            <Select value={callOutcome} onValueChange={setCallOutcome}>
                                <SelectTrigger className="w-full bg-white border-slate-200">
                                    <SelectValue placeholder="Select outcome..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Busy">Busy</SelectItem>
                                    <SelectItem value="Call Back/Follow-up">Call Back/Follow-up</SelectItem>
                                    <SelectItem value="Disconnected">Disconnected</SelectItem>
                                    <SelectItem value="DNC - Stop List">DNC - Stop List</SelectItem>
                                    <SelectItem value="Email Interested">Email Interested</SelectItem>
                                    <SelectItem value="Empty / Closed">Empty / Closed</SelectItem>
                                    <SelectItem value="Gatekeeper">Gatekeeper</SelectItem>
                                    <SelectItem value="LOST - No Contact">LOST - No Contact</SelectItem>
                                    <SelectItem value="LOST - No Response">LOST - No Response</SelectItem>
                                    <SelectItem value="LOST - Duplicate">LOST - Duplicate</SelectItem>
                                    <SelectItem value="LOST - Existing Customer">LOST - Existing Customer</SelectItem>
                                    <SelectItem value="No Answer">No Answer</SelectItem>
                                    <SelectItem value="Not a Fit">Not a Fit</SelectItem>
                                    <SelectItem value="Not Interested">Not Interested</SelectItem>
                                    <SelectItem value="Prospect - No Access/No Contact">Prospect - No Access/No Contact</SelectItem>
                                    <SelectItem value="Qualified - Call Back/Send Info">Qualified - Call Back/Send Info</SelectItem>
                                    <SelectItem value="Reschedule">Reschedule</SelectItem>
                                    <SelectItem value="Unqualified Opportunity">Unqualified Opportunity</SelectItem>
                                    <SelectItem value="Upsell">Upsell</SelectItem>
                                    <SelectItem value="Voicemail">Voicemail</SelectItem>
                                    <SelectItem value="Wrong Number">Wrong Number</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Call Notes</label>
                            <Textarea
                                placeholder="Enter details of the call..."
                                value={callNotes}
                                onChange={(e) => setCallNotes(e.target.value)}
                                className="min-h-[100px]"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setCalledDialogOpen(false)} disabled={submittingCall}>
                            Cancel
                        </Button>
                        <Button 
                            onClick={handleSaveCallOutcome} 
                            disabled={submittingCall}
                            className="bg-[#095c7b] text-white hover:bg-[#084c66]"
                        >
                            {submittingCall ? 'Saving...' : 'Save Notes & Complete'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={lostDialogOpen} onOpenChange={setLostDialogOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-red-700 font-bold">Mark Lead as Lost</DialogTitle>
                        <DialogDescription>
                            Mark {lostLead?.companyName} as Lost and log reasons.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Theme</label>
                            <Select value={selectedThemeId} onValueChange={(val) => {
                                setSelectedThemeId(val);
                                setSelectedWhyId('');
                                setSelectedReasonId('');
                            }}>
                                <SelectTrigger className="w-full bg-white border-slate-200">
                                    <SelectValue placeholder="Select Theme..." />
                                </SelectTrigger>
                                <SelectContent>
                                    {hierarchyThemes.map(t => (
                                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {selectedThemeId && (
                            <div className="grid gap-2">
                                <label className="text-sm font-bold text-slate-700">Why</label>
                                <Select value={selectedWhyId} onValueChange={(val) => {
                                    setSelectedWhyId(val);
                                    setSelectedReasonId('');
                                }}>
                                    <SelectTrigger className="w-full bg-white border-slate-200">
                                        <SelectValue placeholder="Select Subcategory..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {hierarchyThemes.find(t => t.id === selectedThemeId)?.whys?.map((w: any) => (
                                            <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        {selectedWhyId && (
                            <div className="grid gap-2">
                                <label className="text-sm font-bold text-slate-700">Reason</label>
                                <Select value={selectedReasonId} onValueChange={setSelectedReasonId}>
                                    <SelectTrigger className="w-full bg-white border-slate-200">
                                        <SelectValue placeholder="Select Reason..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {hierarchyThemes.find(t => t.id === selectedThemeId)?.whys?.find((w: any) => w.id === selectedWhyId)?.reasons?.map((r: any) => (
                                            <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Lost Notes / Comments</label>
                            <Textarea
                                placeholder="Additional details..."
                                value={lostNotes}
                                onChange={(e) => setLostNotes(e.target.value)}
                                className="min-h-[80px]"
                            />
                        </div>
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Follow-up Action</label>
                            <Select value={lostAction} onValueChange={setLostAction}>
                                <SelectTrigger className="w-full bg-white border-slate-200">
                                    <SelectValue placeholder="Select action..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">No Action Required</SelectItem>
                                    <SelectItem value="email">Send Email</SelectItem>
                                    {userProfile?.activeRole !== 'user' && userProfile?.activeRole?.toLowerCase() !== 'user' && userProfile?.role !== 'user' && (
                                        <SelectItem value="sms">Send SMS</SelectItem>
                                    )}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setLostDialogOpen(false)} disabled={submittingLost}>
                            Cancel
                        </Button>
                        <Button 
                            onClick={handleSaveLost} 
                            disabled={submittingLost}
                            className="bg-red-600 text-white hover:bg-red-700"
                        >
                            {submittingLost ? 'Saving...' : 'Mark Lost'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <SmsDialog
                isOpen={smsDialogOpen}
                onClose={() => setSmsDialogOpen(false)}
                phoneNumber={smsTargetPhone}
                recipientName={smsTargetName}
            />

            <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-[#095c7b] font-bold">Assign Customer Success</DialogTitle>
                        <DialogDescription>
                            Assign a Customer Success representative for {activeLead?.companyName}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <label className="text-sm font-bold text-slate-700">Customer Success Rep</label>
                            <Select value={selectedCsForAssign} onValueChange={setSelectedCsForAssign}>
                                <SelectTrigger className="w-full bg-white border-slate-200">
                                    <SelectValue placeholder="Select Customer Success..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="unassigned">Unassigned</SelectItem>
                                    {accountManagers.map(am => {
                                        const name = getCsName(am);
                                        return <SelectItem key={am.uid || name} value={name}>{name}</SelectItem>
                                    })}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setAssignDialogOpen(false)} disabled={submittingAssign}>
                            Cancel
                        </Button>
                        <Button 
                            onClick={handleAssignCs} 
                            disabled={submittingAssign}
                            className="bg-[#095c7b] text-white hover:bg-[#084c66]"
                        >
                            {submittingAssign ? 'Saving...' : 'Assign'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

const STATUS_MAP: Record<string, string> = {
    'Appointment Booked': 'Qualified',
    'Busy': 'In Progress',
    'Call Back/Follow-up': 'High Touch',
    'Disconnected': 'Lost',
    'DNC - Stop List': 'Lost',
    'Email Interested': 'Pre Qualified',
    'Empty / Closed': 'Lost',
    'Gatekeeper': 'Connected',
    'LOST - No Contact': 'Lost',
    'LOST - No Response': 'Lost',
    'Lost - Out of Territory': 'Lost',
    'LOST - Duplicate': 'Lost',
    'LOST - Existing Customer': 'Lost',
    'No Answer': 'In Progress',
    'Not a Fit': 'Lost',
    'Not Interested': 'Lost',
    'Prospect - No Access/No Contact': 'New',
    'Qualified - Call Back/Send Info': 'In Qualification',
    'Reschedule': 'Reschedule',
    'Unqualified Opportunity': 'Priority Field Lead',
    'Upsell': 'Won',
    'Voicemail': 'In Progress',
    'Wrong Number': 'Lost',
};

interface GroupedLeads {
    [status: string]: Lead[];
}

const STATUS_ORDER: { [status: string]: number } = {
    'New': 10,
    'Priority Lead': 20,
    'Hot Lead': 21,
    'High Touch': 22,
    'Reschedule': 23,
    'In Progress': 30,
    'Connected': 31,
    'In Qualification': 32,
    'Quote Sent': 40,
    'ShipMate Pending': 50,
    'Trialing ShipMate': 51,
    'LocalMile Opportunity': 60,
    'LocalMile Pending': 61,
};

const getStatusOrder = (status: string) => {
    return STATUS_ORDER[status] !== undefined ? STATUS_ORDER[status] : 999;
};

function LeadGrid({ 
    leads, 
    viewMode, 
    sortBy, 
    onCall, 
    onClick, 
    onEmail, 
    onNotes,
    journeys = [],
    journeyStates = {},
    onMarkCalled,
    onMarkLost,
    canAssignCs,
    onAssign
}: { 
    leads: Lead[], 
    viewMode: 'board' | 'accordion' | 'grid' | 'table', 
    sortBy: 'franchisee' | 'companyName' | 'dateLeadEntered' | 'dateCsEntered', 
    onCall: (id: string, phone: string) => void, 
    onClick: (id: string) => void, 
    onEmail: (lead: Lead) => void, 
    onNotes: (lead: Lead) => void,
    journeys?: any[],
    journeyStates?: Record<string, any[]>,
    onMarkCalled: (lead: Lead) => void,
    onMarkLost: (lead: Lead) => void,
    canAssignCs?: boolean,
    onAssign?: (lead: Lead) => void
}) {
    if (leads.length === 0) {
        return <div className="text-center p-12 text-muted-foreground">No leads in this bucket.</div>;
    }

    // 1. Sort leads
    const sortedLeads = useMemo(() => {
        return [...leads].sort((a, b) => {
            if (sortBy === 'franchisee') {
                const valA = a.franchisee || '';
                const valB = b.franchisee || '';
                if (!valA && valB) return 1;
                if (valA && !valB) return -1;
                if (!valA && !valB) return (a.companyName || '').localeCompare(b.companyName || '');
                const cmp = valA.localeCompare(valB);
                return cmp !== 0 ? cmp : (a.companyName || '').localeCompare(b.companyName || '');
            } else if (sortBy === 'companyName') {
                return (a.companyName || '').localeCompare(b.companyName || '');
            } else if (sortBy === 'dateLeadEntered') {
                const dateA = parseDateString(getLeadSystemEnteredDate(a))?.getTime() || 0;
                const dateB = parseDateString(getLeadSystemEnteredDate(b))?.getTime() || 0;
                return dateB - dateA;
            } else if (sortBy === 'dateCsEntered') {
                const dateA = parseDateString(getLeadCsBucketDate(a))?.getTime() || 0;
                const dateB = parseDateString(getLeadCsBucketDate(b))?.getTime() || 0;
                return dateB - dateA;
            }
            return 0;
        });
    }, [leads, sortBy]);

    // 2. Group leads by status if not in grid mode
    const groupedLeads = useMemo(() => {
        if (viewMode === 'grid' || viewMode === 'table') return {};
        const groups: GroupedLeads = {};
        sortedLeads.forEach(lead => {
            const status = lead.customerStatus || lead.status || 'No Status';
            if (!groups[status]) {
                groups[status] = [];
            }
            groups[status].push(lead);
        });
        return groups;
    }, [sortedLeads, viewMode]);

    // 3. Get sorted status headers
    const sortedStatuses = useMemo(() => {
        if (viewMode === 'grid' || viewMode === 'table') return [];
        return Object.keys(groupedLeads).sort((a, b) => getStatusOrder(a) - getStatusOrder(b));
    }, [groupedLeads, viewMode]);

    // 4. Render based on view mode
    if (viewMode === 'table') {
        return (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                <Table>
                    <TableHeader className="bg-slate-50">
                        <TableRow>
                            <TableHead className="font-bold text-[#095c7b]">Company & Status</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Original Bucket / Source</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Date Lead Entered</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Date Entered CS</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Assigned CS</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Franchisee</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Contact Details</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Address</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Nurture Journey Stage</TableHead>
                            <TableHead className="font-bold text-[#095c7b]">Call Tracker</TableHead>
                            <TableHead className="font-bold text-[#095c7b] text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {sortedLeads.map((lead) => {
                            const primaryContact = getPrimaryContact(lead);
                            const contactName = getLeadContactName(lead);
                            const phone = primaryContact?.phone || lead.customerPhone || '';
                            const email = primaryContact?.email || lead.customerServiceEmail || '';
                            const address = [
                                lead.address?.address1 || (lead as any).address1,
                                lead.address?.street || (lead as any).street,
                                lead.address?.city || (lead as any).city,
                                lead.address?.state || (lead as any).state,
                                lead.address?.zip || (lead as any).zip
                            ].filter(v => Boolean(v) && v !== 'undefined' && v !== 'null').join(', ');
                            
                            // Find active nurture journeys and their states
                            const activeJStates = journeyStates[lead.id!] || [];
                            const activeJourneyStages = activeJStates
                                .filter((s: any) => s.status === 'active')
                                .map((s: any) => {
                                    const jDef = journeys.find((j: any) => j.id === s.journeyId);
                                    const jName = jDef?.name || 'Campaign';
                                    
                                    const currentNode = jDef?.nodes?.find((n: any) => n.id === s.currentNodeId);
                                    let nodeName = currentNode?.config?.label || currentNode?.config?.subject || currentNode?.type || s.currentNodeId;
                                    
                                    if (currentNode?.type === 'wait') {
                                        nodeName = `Waiting (${currentNode.config?.duration || 0} ${currentNode.config?.unit || 'days'})`;
                                    }
                                    
                                    // Find the last action that was completed
                                    const lastActionHistory = s.executionHistory?.filter((h: any) => h.nodeType === 'action').pop();
                                    let lastSent = '';
                                    if (lastActionHistory) {
                                        const actionNode = jDef?.nodes?.find((n: any) => n.id === lastActionHistory.nodeId);
                                        const actionType = actionNode?.config?.actionType === 'sms' ? 'SMS' : 'Email';
                                        const actionLabel = actionNode?.config?.label || actionNode?.config?.subject || actionNode?.config?.actionType || 'Message';
                                        lastSent = `Last: ${actionType} - ${actionLabel}`;
                                    }
                                    
                                    return {
                                        jName,
                                        nodeName,
                                        lastSent
                                    };
                                });
                                
                            const isCalled = lead.csCalled || false;
                            const origin = getLeadOrigin(lead);
                            
                            const systemDateVal = getLeadSystemEnteredDate(lead);
                            const csDateVal = getLeadCsBucketDate(lead);
                            const systemDateStr = systemDateVal ? safeFormatDate(systemDateVal, 'dd/MM/yyyy') : '-';
                            const csDateStr = csDateVal ? safeFormatDate(csDateVal, 'dd/MM/yyyy') : '-';
                            
                            const currentStatus = lead.customerStatus || lead.status;
                            let rowBgClass = "hover:bg-slate-50/80 transition-colors";
                            if (currentStatus === "LocalMile Opportunity") {
                                rowBgClass = "bg-purple-50/60 hover:bg-purple-100/60 transition-colors";
                            } else if (currentStatus === "LocalMile Pending") {
                                rowBgClass = "bg-amber-50/60 hover:bg-amber-100/60 transition-colors";
                            }
                            
                            return (
                                <TableRow key={lead.id} className={rowBgClass}>
                                    <TableCell className="font-medium">
                                        <div className="flex flex-col gap-1">
                                            <span 
                                                className="font-bold text-[#095c7b] hover:underline cursor-pointer"
                                                onClick={() => onClick(lead.id!)}
                                            >
                                                {lead.companyName}
                                            </span>
                                            <div className="flex gap-1.5 items-center">
                                                <Badge variant="outline" className="text-[10px] bg-slate-50 border-slate-200 uppercase font-semibold">
                                                    {lead.customerStatus || lead.status}
                                                </Badge>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell className="font-medium">
                                        <Badge variant="outline" className={`text-[11px] font-semibold border ${origin.badgeClass}`}>
                                            {origin.label}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                                        <div className="flex items-center gap-1.5" title="When lead came into the system">
                                            <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                            <span className="font-medium">{systemDateStr}</span>
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                                        <div className="flex items-center gap-1.5" title="When lead came into Customer Success bucket">
                                            <Clock className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                                            <span className="font-medium text-indigo-950">{csDateStr}</span>
                                        </div>
                                    </TableCell>
                                    <TableCell className="font-medium text-slate-700">
                                        {lead.customerSuccessAssigned || <span className="text-slate-400 italic text-xs">Unassigned</span>}
                                    </TableCell>
                                    <TableCell className="font-medium text-slate-700">
                                        {lead.franchisee || <span className="text-slate-400 italic text-xs">Unassigned</span>}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col text-xs gap-1 text-slate-600">
                                            <span className="font-semibold text-slate-800">{contactName}</span>
                                            {phone && (
                                                <div 
                                                    className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit"
                                                    onClick={() => onCall(lead.id!, phone)}
                                                    title="Call Lead"
                                                >
                                                    <Phone className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                                                    <span>{phone}</span>
                                                </div>
                                            )}
                                            {email && (
                                                <div 
                                                    className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit max-w-[200px]"
                                                    onClick={() => onEmail(lead)}
                                                    title="Send Email"
                                                >
                                                    <Mail className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                                                    <span className="truncate">{email}</span>
                                                </div>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-xs text-slate-600 max-w-[220px]">
                                        <div className="line-clamp-2" title={address}>
                                            {address || <span className="text-slate-400 italic">No Address</span>}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        {activeJourneyStages.length > 0 ? (
                                            <div className="flex flex-col gap-2 min-w-[180px]">
                                                {activeJourneyStages.map((stageInfo, idx) => (
                                                    <div key={idx} className="flex flex-col bg-emerald-50 border border-emerald-200 rounded-md p-1.5 text-xs">
                                                        <div className="font-semibold text-emerald-800 flex items-center gap-1 leading-tight">
                                                            <span className="shrink-0">⏳</span> 
                                                            <span className="line-clamp-1" title={stageInfo.jName}>{stageInfo.jName}</span>
                                                        </div>
                                                        <div className="text-emerald-700 mt-1 ml-4 leading-tight">
                                                            <span className="font-medium">Current:</span> {stageInfo.nodeName}
                                                        </div>
                                                        {stageInfo.lastSent && (
                                                            <div className="text-emerald-600/80 italic text-[10px] ml-4 mt-0.5 leading-tight">
                                                                {stageInfo.lastSent}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <span className="text-slate-400 italic text-xs">Not in nurture</span>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center gap-1.5">
                                            {isCalled ? (
                                                <Badge className="bg-emerald-500 text-white text-[10px] font-semibold flex items-center gap-1">
                                                    ✓ Called {lead.csCallCount ? `(${lead.csCallCount}x)` : ''}
                                                </Badge>
                                            ) : (
                                                <Badge variant="outline" className="bg-slate-100 text-slate-600 border-slate-200 text-[10px] font-semibold">
                                                    Pending Call
                                                </Badge>
                                            )}
                                            {lead.lastContactedDate && (
                                                <span className="text-[9px] text-slate-400 block mt-0.5">
                                                    {new Date(lead.lastContactedDate).toLocaleDateString()}
                                                </span>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex items-center justify-end gap-1.5">
                                            {canAssignCs && onAssign && (
                                                <Button
                                                    size="icon"
                                                    variant="outline"
                                                    className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                                                    onClick={() => onAssign(lead)}
                                                    title={lead.customerSuccessAssigned ? 'Reassign CS' : 'Assign CS'}
                                                >
                                                    <UserCog className="h-3.5 w-3.5" />
                                                </Button>
                                            )}
                                            <Button
                                                size="icon"
                                                variant="outline"
                                                className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                                                onClick={() => onMarkCalled(lead)}
                                                title="Mark Called"
                                            >
                                                <PhoneCall className="h-3.5 w-3.5" />
                                            </Button>
                                            <Button
                                                size="icon"
                                                variant="outline"
                                                className="h-8 w-8 rounded-full border-red-200 text-red-600 hover:bg-red-50"
                                                onClick={() => onMarkLost(lead)}
                                                title="Mark Lost"
                                            >
                                                <Ban className="h-3.5 w-3.5" />
                                            </Button>

                                            <Button
                                                size="icon"
                                                variant="outline"
                                                className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                                                onClick={() => onNotes(lead)}
                                                title="View Notes & Activities"
                                            >
                                                <FileText className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </div>
        );
    }

    if (viewMode === 'grid') {
        return (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {sortedLeads.map(lead => (
                    <LeadCard key={lead.id} lead={lead} onCall={onCall} onClick={() => onClick(lead.id!)} onEmail={() => onEmail(lead)} onNotes={() => onNotes(lead)} journeys={journeys} journeyStates={journeyStates} />
                ))}
            </div>
        );
    }

    if (viewMode === 'accordion') {
        return (
            <Accordion type="multiple" className="space-y-4">
                {sortedStatuses.map(status => (
                    <AccordionItem key={status} value={status} className="border border-[#095c7b]/10 bg-white/70 rounded-lg px-4 shadow-sm">
                        <AccordionTrigger className="hover:no-underline py-3">
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-[#095c7b]">{status}</span>
                                <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none">{groupedLeads[status].length}</Badge>
                            </div>
                        </AccordionTrigger>
                        <AccordionContent className="pt-2 pb-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                {groupedLeads[status].map(lead => (
                                    <LeadCard key={lead.id} lead={lead} onCall={onCall} onClick={() => onClick(lead.id!)} onEmail={() => onEmail(lead)} onNotes={() => onNotes(lead)} journeys={journeys} journeyStates={journeyStates} />
                                ))}
                            </div>
                        </AccordionContent>
                    </AccordionItem>
                ))}
            </Accordion>
        );
    }

    // Default: 'board' (Kanban layout)
    return (
        <div className="flex gap-4 overflow-x-auto pb-2 flex-1 h-full select-none">
            {sortedStatuses.map(status => (
                <div key={status} className="flex flex-col bg-white/40 border border-[#095c7b]/10 rounded-xl p-3 w-80 md:w-96 shrink-0 h-full max-h-full">
                    <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#095c7b]/10 shrink-0">
                        <div className="flex items-center gap-2">
                            <h3 className="font-bold text-sm text-[#095c7b]">{status}</h3>
                            <Badge className="bg-[#095c7b] text-white text-[10px]">{groupedLeads[status].length}</Badge>
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto space-y-3 pr-1 scrollbar-thin scrollbar-thumb-slate-300">
                        {groupedLeads[status].map(lead => (
                            <div key={lead.id} className="transform hover:-translate-y-0.5 transition-transform duration-200">
                                <LeadCard lead={lead} onCall={onCall} onClick={() => onClick(lead.id!)} onEmail={() => onEmail(lead)} onNotes={() => onNotes(lead)} journeys={journeys} journeyStates={journeyStates} />
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

function LeadCard({ lead, onCall, onClick, onEmail, onNotes, journeys = [], journeyStates = {} }: { lead: Lead, onCall: (id: string, phone: string) => void, onClick: () => void, onEmail: () => void, onNotes: () => void, journeys?: any[], journeyStates?: Record<string, any[]> }) {
    const primaryContact = getPrimaryContact(lead);
    const contactName = getLeadContactName(lead);
    const origin = getLeadOrigin(lead);
    
    const systemDateVal = getLeadSystemEnteredDate(lead);
    const csDateVal = getLeadCsBucketDate(lead);
    const systemDateStr = systemDateVal ? safeFormatDate(systemDateVal, 'dd/MM/yyyy') : '-';
    const csDateStr = csDateVal ? safeFormatDate(csDateVal, 'dd/MM/yyyy') : '-';

    // Gather unique phone numbers
    const phoneNumbers: { label: string; phone: string }[] = [];
    if (lead.customerPhone) {
        phoneNumbers.push({ label: 'Main', phone: lead.customerPhone });
    }
    if (lead.contacts && lead.contacts.length > 0) {
        lead.contacts.forEach((c) => {
            if (c.phone) {
                phoneNumbers.push({ label: c.name || 'Contact', phone: c.phone });
            }
        });
    }
    const uniquePhones = Array.from(new Map(phoneNumbers.map(item => [item.phone, item])).values());
    
    const email = lead.customerServiceEmail || primaryContact?.email;
    const currentStatus = lead.customerStatus || lead.status;
    const fullAddress = [
        lead.address?.address1 || (lead as any).address1,
        lead.address?.street || (lead as any).street,
        lead.address?.city || (lead as any).city,
        lead.address?.state || (lead as any).state,
        lead.address?.zip || (lead as any).zip
    ].filter(v => Boolean(v) && v !== 'undefined' && v !== 'null').join(', ');
    
    // Find active nurture journeys and their states
    const activeJStates = journeyStates[lead.id!] || [];
    const activeJourneyStages = activeJStates
        .filter((s: any) => s.status === 'active')
        .map((s: any) => {
            const jDef = journeys.find((j: any) => j.id === s.journeyId);
            const jName = jDef?.name || 'Campaign';
            
            const currentNode = jDef?.nodes?.find((n: any) => n.id === s.currentNodeId);
            let nodeName = currentNode?.config?.label || currentNode?.config?.subject || currentNode?.type || s.currentNodeId;
            
            if (currentNode?.type === 'wait') {
                nodeName = `Waiting (${currentNode.config?.duration || 0} ${currentNode.config?.unit || 'days'})`;
            }
            
            return {
                jName,
                nodeName
            };
        });
    
    return (
        <Card className="hover:shadow-md transition-shadow cursor-pointer border-[#095c7b]/10 group flex flex-col justify-between" onClick={onClick}>
            <CardContent className="p-4 flex-1 flex flex-col">
                <div className="flex justify-between items-start mb-3">
                    <div className="pr-2">
                        <h3 className="font-bold text-[#095c7b] line-clamp-1 group-hover:underline" title={lead.companyName}>
                            {lead.companyName}
                        </h3>
                        <div className="flex flex-wrap gap-1 mt-1">
                            <Badge variant="outline" className="text-[10px] bg-slate-50 border-slate-200 uppercase shrink-0">
                                {currentStatus}
                            </Badge>
                            <Badge 
                                variant="outline" 
                                className={`text-[10px] uppercase font-semibold shrink-0 border ${origin.badgeClass}`}
                                title={`Lead originally came from ${origin.label}`}
                            >
                                Origin: {origin.label}
                            </Badge>
                        </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 z-10">
                        {email && (
                            <Button 
                                size="icon" 
                                variant="outline"
                                className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onEmail();
                                }}
                                title="Send Email"
                            >
                                <Mail className="h-4 w-4" />
                            </Button>
                        )}
                        <Button 
                            size="icon" 
                            variant="outline"
                            className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                            onClick={(e) => {
                                e.stopPropagation();
                                onNotes();
                            }}
                            title="View Notes & Activities"
                        >
                            <FileText className="h-4 w-4" />
                        </Button>
                        {uniquePhones.length === 1 && (
                            <Button 
                                size="icon" 
                                variant="default"
                                className="h-8 w-8 rounded-full bg-[#eaf143] text-[#095c7b] hover:bg-[#d4dd33]"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCall(lead.id!, uniquePhones[0].phone);
                                }}
                                title={`Call ${uniquePhones[0].phone} with AirCall`}
                            >
                                <Phone className="h-4 w-4" />
                            </Button>
                        )}
                        {uniquePhones.length > 1 && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button 
                                        size="icon" 
                                        variant="default"
                                        className="h-8 w-8 rounded-full bg-[#eaf143] text-[#095c7b] hover:bg-[#d4dd33]"
                                        onClick={(e) => e.stopPropagation()}
                                        title="Select number to call"
                                    >
                                        <Phone className="h-4 w-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                    {uniquePhones.map((p, idx) => (
                                        <DropdownMenuItem key={idx} onClick={() => onCall(lead.id!, p.phone)}>
                                            <Phone className="mr-2 h-4 w-4 text-[#095c7b]" />
                                            <span className="font-medium mr-1">{p.label}:</span> {p.phone}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                </div>
                
                <div className="space-y-2 text-sm text-slate-600 flex-1">
                    <div className="flex items-center gap-2">
                        <UserIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="line-clamp-1">{contactName}</span>
                    </div>
                    {lead.customerSuccessAssigned && (
                         <div className="flex items-center gap-2">
                            <span className="font-medium text-xs text-slate-400 shrink-0">CS:</span>
                            <span className="line-clamp-1 font-medium">{lead.customerSuccessAssigned}</span>
                        </div>
                    )}
                    {lead.franchisee && (
                        <div className="flex items-center gap-2">
                            <Store className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <span className="line-clamp-1 font-medium text-[#095c7b]">{lead.franchisee}</span>
                        </div>
                    )}
                    {fullAddress && (
                        <div className="flex items-start gap-2">
                            <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span className="line-clamp-2 text-xs">{fullAddress}</span>
                        </div>
                    )}
                    {activeJourneyStages.length > 0 && (
                        <div className="flex items-start gap-2 mt-2 pt-2 border-t border-[#095c7b]/10">
                            <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <div className="flex flex-col gap-1">
                                {activeJourneyStages.map((stageInfo, idx) => (
                                    <div key={idx} className="text-[10px] leading-tight">
                                        <span className="font-semibold text-emerald-700">{stageInfo.jName}:</span>{' '}
                                        <span className="text-emerald-600/90">{stageInfo.nodeName}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-[#095c7b]/10 mt-2">
                        <div className="flex items-center gap-1" title="When lead came into system">
                            <Calendar className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>Entered: <strong className="font-semibold text-slate-700">{systemDateStr}</strong></span>
                        </div>
                        <div className="flex items-center gap-1" title="When lead came into Customer Success bucket">
                            <Clock className="h-3 w-3 text-indigo-500 shrink-0" />
                            <span>CS: <strong className="font-semibold text-indigo-900">{csDateStr}</strong></span>
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
