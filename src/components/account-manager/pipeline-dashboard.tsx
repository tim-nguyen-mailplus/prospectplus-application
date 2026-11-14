"use client"

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { usePerformance } from '@/hooks/use-performance';
import { collection, query, where, getDocs, onSnapshot, collectionGroup, documentId } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Lead, UserProfile, Contact } from '@/lib/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Phone, Building, User as UserIcon, AlertCircle, AlertTriangle, Mail, FileText, Filter, MapPin, Store, Search, Table as TableIcon, List, LayoutGrid, ArrowUpDown, X, SlidersHorizontal, Calendar, ListChecks, ListTodo, CheckCircle2, Users, Zap, Package, Sparkles, ArrowRight } from 'lucide-react';
import { parseISO, startOfDay, format } from 'date-fns';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { logActivity, updateLeadDetails } from '@/services/firebase';
import { initiateOutboundCall, resolveUserTelephonyProvider, buildInitiatedCallActivity } from '@/lib/telephony';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { parseDateString, getLeadDisplayDateValue, getLeadDisplayDateLabel } from '@/lib/utils';
import { getLeadInitialBucket, formatBucketLabel, isLeadTransferred } from '@/lib/lead-stage-analytics';
import { isSignedCustomer, isLostCustomerOrLead } from '@/lib/lead-permissions';
import { AmQueueView } from './am-queue-view';
import { StatusOutcomeGuideButton } from '@/components/status-outcome-guide';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';


// Dialogs
import { LeadEmailDialog } from './lead-email-dialog';
import { LeadNotesDialog } from './lead-notes-dialog';

export const parseApptDate = (app: any): Date | null => {
    const raw = app?.date || app?.appointmentDate || app?.duedate;
    if (!raw) return null;
    if (raw instanceof Date) return raw;
    if (typeof raw === 'object' && typeof raw.toDate === 'function') return raw.toDate();
    if (typeof raw === 'object' && 'seconds' in raw) return new Date(raw.seconds * 1000 + (raw.nanoseconds || 0) / 1000000);
    try {
        const parsed = new Date(raw);
        return isNaN(parsed.getTime()) ? null : parsed;
    } catch {
        return null;
    }
};

export const parseTaskDate = (task: any): Date | null => {
    const raw = task?.dueDate || task?.duedate || task?.createdAt;
    if (!raw) return null;
    if (raw instanceof Date) return raw;
    if (typeof raw === 'object' && typeof raw.toDate === 'function') return raw.toDate();
    if (typeof raw === 'object' && 'seconds' in raw) return new Date(raw.seconds * 1000 + (raw.nanoseconds || 0) / 1000000);
    try {
        const parsed = new Date(raw);
        return isNaN(parsed.getTime()) ? null : parsed;
    } catch {
        return null;
    }
};

const isFranchiseeGeneratedLead = (lead: Lead): boolean => {
    if (!lead) return false;
    if (lead.isZeeCreated || lead.franchiseeReviewPending) return true;
    if (
        lead.customerSource === 'Franchisee Generated' ||
        lead.leadSource === 'Franchisee Generated' ||
        lead.campaign === 'Franchisee Generated' ||
        lead.leadSource === '-4'
    ) return true;
    if (lead.createdByRole && (lead.createdByRole === 'Franchisee' || lead.createdByRole.toLowerCase() === 'franchisee')) return true;
    return false;
};

export function getLeadDaysUntouched(lead: Lead): number {
    if (!lead) return 0;
    const now = new Date();
    const dates: Date[] = [];

    const datesToCheck = [
        (lead as any).lastStatusChangeDate,
        lead.lastContactedDate,
        (lead as any).lastActivityDate,
        (lead as any).updatedAt,
        lead.dateLeadEntered,
        (lead as any).createdAt,
    ];

    datesToCheck.forEach(raw => {
        if (!raw) return;
        const parsed = parseDateString(raw);
        if (parsed && !isNaN(parsed.getTime())) {
            dates.push(parsed);
        }
    });

    if (dates.length === 0) return 0;
    const latestTouch = new Date(Math.max(...dates.map(d => d.getTime())));
    const diffHours = (now.getTime() - latestTouch.getTime()) / (1000 * 60 * 60);
    return Math.max(0, Math.floor(diffHours / 24));
};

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
};

export default function PipelineDashboard() {
    const { userProfile, loading, isSuperAdmin } = useAuth();
    const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';

    const [leads, setLeads] = useState<Lead[]>([]);
    const [isLoadingData, setIsLoadingData] = useState(true);
    const [accountManagers, setAccountManagers] = useState<UserProfile[]>([]);

    const [viewMode, setViewMode] = useState<'table' | 'accordion' | 'grid' | 'queue'>('table');
    const [sortBy, setSortBy] = useState<'franchisee' | 'companyName' | 'dateLeadEntered' | 'weeklyParcels'>('dateLeadEntered');

    const {
        draftFilters,
        appliedFilters,
        setDraftFilters,
        updateDraftFilter,
        applyFilters,
        resetFilters: clearAllFilters,
        hasUnappliedFilters,
        hasActiveFilters,
    } = useStagedFilters({
        selectedAm: 'all',
        searchQuery: '',
        status: 'all',
        campaign: 'all',
        appointmentStatus: 'all',
        franchisee: '',
        state: '',
        suburb: '',
        postcode: '',
        appointmentDateFrom: '',
        appointmentDateTo: '',
        dateEnteredFrom: '',
        dateEnteredTo: '',
        weeklyParcels: '',
        selectedServiceOption: 'all',
        originBucket: 'all',
        onlyBucketShifted: false,
    });

    // Dialog state
    const [emailDialogOpen, setEmailDialogOpen] = useState(false);
    const [notesDialogOpen, setNotesDialogOpen] = useState(false);
    const [activeLead, setActiveLead] = useState<Lead | null>(null);
    const { setLoadTime, setPageName, setIsCustom } = usePerformance();

    useEffect(() => {
        setIsCustom(true);
        setPageName("AM Pipeline");
    }, [setIsCustom, setPageName]);

    const isAdmin = isSuperAdmin || userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Sales Manager';
    const isAm = userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers';

    const getAmName = (am: UserProfile) => {
        return am.displayName || [am.firstName, am.lastName].filter(Boolean).join(' ') || am.email || am.uid;
    };

    const loggedInAmName = userProfile ? getAmName(userProfile as UserProfile) : '';

    // Default to table/list view when an AM loads their dashboard
    useEffect(() => {
        if (!loading && isAm) {
            setViewMode('table');
        }
    }, [loading, isAm]);

    // Fetch Account Managers for dropdown (only if admin)
    useEffect(() => {
        async function fetchAMs() {
            if (!isAdmin) return;
            try {
                const usersRef = collection(firestore, 'users');
                const q = query(usersRef, where('assignedRoles', 'array-contains', 'Account Managers'));
                const snap = await getDocs(q);
                const ams = snap.docs.map(doc => ({ uid: doc.id, ...doc.data() } as UserProfile));
                setAccountManagers(ams);
            } catch (error) {
                console.error("Failed to fetch account managers", error);
            }
        }
        if (isAdmin) fetchAMs();
    }, [isAdmin]);

    useEffect(() => {
        if (loading) return;
        if (!isAdmin && !isAm) {
            setIsLoadingData(false);
            return;
        }

        async function fetchPipeline() {
            setIsLoadingData(true);
            console.time("AM Pipeline - Load Time");
            const startTimePerf = performance.now();
            try {
                const leadsRef = collection(firestore, 'leads');
                let q;

                q = query(leadsRef, where('bucket', 'in', ['account_manager', 'inbound']));

                if (q) {
                    const snap = await getDocs(q);
                    const rawLeads = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead));

                    // Client-side filtering in case query doesn't match perfectly
                    const filteredLeads = rawLeads.filter(l =>
                        isAm ? l.accountManagerAssigned === loggedInAmName :
                            (appliedFilters.selectedAm !== 'all' ? l.accountManagerAssigned === appliedFilters.selectedAm : true)
                    );

                    // Fetch matching company documents to exclude signed customers
                    const leadIds = filteredLeads.map(l => l.id);
                    const signedCompanyIds = new Set<string>();

                    if (leadIds.length > 0) {
                        const chunks: string[][] = [];
                        for (let i = 0; i < leadIds.length; i += 30) {
                            chunks.push(leadIds.slice(i, i + 30));
                        }

                        const companyQueries = chunks.map(chunk =>
                            getDocs(query(collection(firestore, 'companies'), where(documentId(), 'in', chunk)))
                        );

                        const companySnaps = await Promise.all(companyQueries);
                        companySnaps.forEach(snap => {
                            snap.docs.forEach(doc => {
                                signedCompanyIds.add(doc.id);
                            });
                        });
                    }

                    const filteredLeadsWithoutCompanies = filteredLeads.filter(l => !signedCompanyIds.has(l.id));

                    // Fetch appointments and tasks in parallel
                    const appointmentsByLead: Record<string, any[]> = {};
                    const tasksByLead: Record<string, any[]> = {};
                    const thirtyDaysAgo = new Date();
                    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
                    const startISO = thirtyDaysAgo.toISOString();

                    const apptQuery = query(
                        collectionGroup(firestore, 'appointments'),
                        where('duedate', '>=', startISO)
                    );
                    const taskQuery = query(collectionGroup(firestore, 'tasks'));

                    const [apptSnap, taskSnap] = await Promise.all([
                        getDocs(apptQuery).catch(err => {
                            console.error("Error fetching appointments:", err);
                            return { docs: [] } as any;
                        }),
                        getDocs(taskQuery).catch(err => {
                            console.error("Error fetching tasks:", err);
                            return { docs: [] } as any;
                        })
                    ]);

                    apptSnap.docs.forEach((doc: any) => {
                        const parentId = doc.ref.parent.parent?.id;
                        if (parentId) {
                            if (!appointmentsByLead[parentId]) {
                                appointmentsByLead[parentId] = [];
                            }
                            appointmentsByLead[parentId].push({ ...doc.data(), id: doc.id });
                        }
                    });

                    taskSnap.docs.forEach((doc: any) => {
                        const parentId = doc.ref.parent.parent?.id;
                        if (parentId) {
                            if (!tasksByLead[parentId]) {
                                tasksByLead[parentId] = [];
                            }
                            tasksByLead[parentId].push({ ...doc.data(), id: doc.id });
                        }
                    });

                    const fetchedLeads = await Promise.all(
                        filteredLeadsWithoutCompanies.map(async (l) => {
                            let updatedLead = { ...l };

                            // Fetch contacts subcollection if missing or empty
                            if (!updatedLead.contacts || !Array.isArray(updatedLead.contacts) || updatedLead.contacts.length === 0) {
                                try {
                                    let cSnap = await getDocs(collection(firestore, 'leads', l.id, 'contacts'));
                                    if (cSnap.empty) {
                                        cSnap = await getDocs(collection(firestore, 'companies', l.id, 'contacts'));
                                    }
                                    if (!cSnap.empty) {
                                        updatedLead.contacts = cSnap.docs.map(d => ({ id: d.id, ...d.data() } as Contact));
                                    }
                                } catch (err) {
                                    console.error(`Error fetching contacts for lead ${l.id}:`, err);
                                }
                            }

                            const appts = appointmentsByLead[l.id] || [];
                            const existingAppts = l.appointments || [];
                            const combinedApptsMap = new Map();
                            existingAppts.forEach((a: any) => {
                                if (a?.id) combinedApptsMap.set(a.id, a);
                            });
                            appts.forEach((a: any) => {
                                if (a?.id) {
                                    const existing = combinedApptsMap.get(a.id);
                                    combinedApptsMap.set(a.id, existing ? { ...existing, ...a } : a);
                                }
                            });
                            const combinedAppts = Array.from(combinedApptsMap.values());

                            const tsks = tasksByLead[l.id] || [];
                            const existingTsks = l.tasks || [];
                            const combinedTsks = [...existingTsks];
                            tsks.forEach(tsk => {
                                if (!combinedTsks.some(ex => ex.id === tsk.id)) {
                                    combinedTsks.push(tsk);
                                }
                            });

                            return { ...updatedLead, appointments: combinedAppts, tasks: combinedTsks };
                        })
                    );

                    setLeads(fetchedLeads);
                }
            } catch (error) {
                console.error("Error fetching pipeline leads", error);
            } finally {
                setIsLoadingData(false);
                console.timeEnd("AM Pipeline - Load Time");
                setLoadTime(Math.round(performance.now() - startTimePerf));
            }
        }

        fetchPipeline();
    }, [loading, isAm, isAdmin, loggedInAmName, appliedFilters.selectedAm]);

    const uniqueCampaigns = useMemo(() => {
        const campaigns = new Set<string>();
        leads.forEach(lead => {
            if (lead.campaign) {
                if (lead.campaign === 'Door-to-Door Field Sales' || lead.campaign === 'Door-to-door Field Sales') {
                    campaigns.add('D2D');
                } else {
                    campaigns.add(lead.campaign);
                }
            }
        });
        campaigns.add('Franchisee');
        return Array.from(campaigns).map(c => ({ value: c, label: c })).sort((a, b) => a.label.localeCompare(b.label));
    }, [leads]);

    const uniqueFranchisees = useMemo(() => {
        const franchisees = new Set<string>();
        leads.forEach(lead => {
            if (lead.franchisee && isNaN(Number(lead.franchisee))) {
                franchisees.add(lead.franchisee);
            }
        });
        return Array.from(franchisees).map(f => ({ value: f, label: f })).sort((a, b) => a.label.localeCompare(b.label));
    }, [leads]);

    // Active leads belonging to current AM pipeline
    const baseAmPipelineLeads = useMemo(() => {
        const amNames = new Set(accountManagers.map(getAmName));
        return leads.filter(lead => {
            // Must be assigned to the account_manager or inbound bucket (where source is Website)
            if (lead.bucket === 'inbound') {
                const isWebsite = lead.customerSource === 'Website' || (lead as any).source === 'Website';
                if (!isWebsite) return false;
            } else if (lead.bucket !== 'account_manager') {
                return false;
            }

            const currentStatus = lead.customerStatus || lead.status;
            if (currentStatus === 'Lost' || currentStatus === 'LPO Opportunity') return false;

            // Only show leads assigned to existing users with "Account Managers" role
            if (isAdmin && appliedFilters.selectedAm === 'all') {
                if (!lead.accountManagerAssigned || !amNames.has(lead.accountManagerAssigned)) {
                    return false;
                }
            }

            if (appliedFilters.selectedAm !== 'all' && lead.accountManagerAssigned !== appliedFilters.selectedAm) {
                return false;
            }

            return true;
        });
    }, [leads, accountManagers, isAdmin, appliedFilters.selectedAm]);

    // Apply Advanced Filters and Search
    const filteredLeads = useMemo(() => {
        return baseAmPipelineLeads.filter(lead => {
            if (appliedFilters.searchQuery && !lead.companyName?.toLowerCase().includes(appliedFilters.searchQuery.toLowerCase()) && !(lead.prospectPlusId && lead.prospectPlusId.toLowerCase().includes(appliedFilters.searchQuery.toLowerCase()))) return false;
            if (appliedFilters.status !== 'all' && (lead.customerStatus || lead.status) !== appliedFilters.status) return false;
            if (appliedFilters.campaign !== 'all' && lead.campaign !== appliedFilters.campaign) return false;
            if (appliedFilters.appointmentStatus !== 'all') {
                const hasMatchingAppt = lead.appointments?.some(a => {
                    const status = a.appointmentStatus || 'Pending';
                    return status === appliedFilters.appointmentStatus;
                });
                if (!hasMatchingAppt) return false;
            }
            if (appliedFilters.appointmentDateFrom || appliedFilters.appointmentDateTo) {
                const hasMatchingApptDate = lead.appointments?.some(a => {
                    const d = a.date || a.appointmentDate;
                    if (!d) return false;
                    try {
                        const apptDate = startOfDay(new Date(d)).getTime();
                        if (appliedFilters.appointmentDateFrom) {
                            const fromDate = startOfDay(new Date(appliedFilters.appointmentDateFrom)).getTime();
                            if (apptDate < fromDate) return false;
                        }
                        if (appliedFilters.appointmentDateTo) {
                            const toDate = startOfDay(new Date(appliedFilters.appointmentDateTo)).getTime();
                            if (apptDate > toDate) return false;
                        }
                        return true;
                    } catch (e) {
                        return false;
                    }
                });
                if (!hasMatchingApptDate) return false;
            }

            if (appliedFilters.dateEnteredFrom || appliedFilters.dateEnteredTo) {
                if (!lead.dateLeadEntered) return false;
                const parsedDate = parseDateString(lead.dateLeadEntered);
                if (!parsedDate) return false;

                try {
                    const enteredDate = startOfDay(parsedDate).getTime();
                    if (appliedFilters.dateEnteredFrom) {
                        const fromDate = startOfDay(new Date(appliedFilters.dateEnteredFrom)).getTime();
                        if (enteredDate < fromDate) return false;
                    }
                    if (appliedFilters.dateEnteredTo) {
                        const toDate = startOfDay(new Date(appliedFilters.dateEnteredTo)).getTime();
                        if (enteredDate > toDate) return false;
                    }
                } catch (e) {
                    return false;
                }
            }

            if (appliedFilters.franchisee && !lead.franchisee?.toLowerCase().includes(appliedFilters.franchisee.toLowerCase())) return false;
            if (appliedFilters.state && !lead.address?.state?.toLowerCase().includes(appliedFilters.state.toLowerCase())) return false;
            if (appliedFilters.suburb && !lead.address?.city?.toLowerCase().includes(appliedFilters.suburb.toLowerCase())) return false;
            if (appliedFilters.postcode && !lead.address?.zip?.toLowerCase().includes(appliedFilters.postcode.toLowerCase())) return false;

            if (appliedFilters.weeklyParcels) {
                const leadVal = lead.weeklyParcels || lead.discoveryData?.weeklyParcels;
                if (!leadVal) return false;

                const filterNum = parseInt(appliedFilters.weeklyParcels, 10);
                if (!isNaN(filterNum)) {
                    const leadNum = parseInt(leadVal.replace(/[^0-9]/g, ''), 10);
                    if (isNaN(leadNum) || leadNum < filterNum) {
                        if (!leadVal.toLowerCase().includes(appliedFilters.weeklyParcels.toLowerCase())) {
                            return false;
                        }
                    }
                } else {
                    if (!leadVal.toLowerCase().includes(appliedFilters.weeklyParcels.toLowerCase())) {
                        return false;
                    }
                }
            }

            if (appliedFilters.selectedServiceOption && appliedFilters.selectedServiceOption !== 'all') {
                if (appliedFilters.selectedServiceOption === 'none') {
                    if (lead.selectedServiceOption) return false;
                } else if (lead.selectedServiceOption !== appliedFilters.selectedServiceOption) {
                    return false;
                }
            }

            if (appliedFilters.originBucket && appliedFilters.originBucket !== 'all') {
                const initialOrigin = getLeadInitialBucket(lead);
                if (initialOrigin !== appliedFilters.originBucket) return false;
            }

            if (appliedFilters.onlyBucketShifted) {
                if (!isLeadTransferred(lead)) return false;
            }

            return true;
        });
    }, [baseAmPipelineLeads, appliedFilters]);

    const [showAmOriginBreakdown, setShowAmOriginBreakdown] = useState(false);

    const originBreakdown = useMemo(() => {
        const counts: Record<string, number> = {};
        baseAmPipelineLeads.forEach(lead => {
            if (isLeadTransferred(lead)) {
                const origin = getLeadInitialBucket(lead);
                counts[origin] = (counts[origin] || 0) + 1;
            }
        });
        return counts;
    }, [baseAmPipelineLeads]);

    const totalTransferredCount = useMemo(() => {
        return Object.values(originBreakdown).reduce((sum, count) => sum + count, 0);
    }, [originBreakdown]);

    const amOriginBreakdown = useMemo(() => {
        const result: Record<string, { total: number; origins: Record<string, number> }> = {};
        baseAmPipelineLeads.forEach(lead => {
            if (!isLeadTransferred(lead)) return; // Exclude matching origin & current bucket leads

            const amName = lead.accountManagerAssigned || 'Unassigned';
            if (!result[amName]) {
                result[amName] = { total: 0, origins: {} };
            }
            result[amName].total += 1;
            const origin = getLeadInitialBucket(lead);
            result[amName].origins[origin] = (result[amName].origins[origin] || 0) + 1;
        });
        return result;
    }, [baseAmPipelineLeads]);

    const router = useRouter();

    const getTransferredCount = (leadList: Lead[]) => {
        return leadList.filter(isLeadTransferred).length;
    };

    // Single-pass segmentation logic & precomputed transferred counts
    const {
        pastPendingAppointmentsLeads,
        todayAppointmentsLeads,
        futureAppointmentsLeads,
        noShowAppointmentsLeads,
        pastPendingTasksLeads,
        todayTasksLeads,
        futureTasksLeads,
        completedTasksLeads,
        priorityLeads,
        quotesOut,
        quotesAccepted,
        productPending,
        localMilePending,
        outOfTerritoryLeads,
        newLeads,
        futureFollowUpLeads,
        wipLeads,
        staleLeads,
        transferredCounts
    } = useMemo(() => {
        const today = startOfDay(new Date()).getTime();
        const pastPendingAppointments: Lead[] = [];
        const todayAppointments: Lead[] = [];
        const futureAppointments: Lead[] = [];
        const noShowAppointments: Lead[] = [];
        const pastPendingTasks: Lead[] = [];
        const todayTasks: Lead[] = [];
        const futureTasks: Lead[] = [];
        const completedTasks: Lead[] = [];
        const priority: Lead[] = [];
        const quotesOutList: Lead[] = [];
        const quotesAcceptedList: Lead[] = [];
        const productPendingList: Lead[] = [];
        const localMilePendingList: Lead[] = [];
        const outOfTerritory: Lead[] = [];
        const newList: Lead[] = [];
        const futureFollowUp: Lead[] = [];
        const wipList: Lead[] = [];
        const staleList: { lead: Lead; days: number }[] = [];

        const priorityStatuses = new Set(['Priority Lead', 'High Touch', 'Reschedule', 'Hot Lead']);
        const newStatuses = new Set(['New', 'Suspect - Unqualified', 'SUSPECT-Unqualified']);
        const productPendingStatuses = new Set(['ShipMate Pending', 'Trialing ShipMate']);
        const localMileStatuses = new Set(['LocalMile Opportunity', 'LocalMile Pending', 'Trialing LocalMile']);
        const wipStatuses = new Set(['In Progress', 'Connected', 'In Qualification', 'Email Brush Off']);

        for (const lead of filteredLeads) {
            const currentStatus = lead.customerStatus || lead.status;

            // Appointments categorization
            if (lead.appointments && lead.appointments.length > 0) {
                let hasPastPending = false;
                let hasTodayPending = false;
                let hasFuturePending = false;
                let hasNoShow = false;

                for (const app of lead.appointments) {
                    const apptStatus = app.appointmentStatus || 'Pending';
                    if (apptStatus === 'No Show') {
                        hasNoShow = true;
                    }
                    const apptDate = parseApptDate(app);
                    if (apptDate && apptStatus === 'Pending') {
                        const apptDay = startOfDay(apptDate).getTime();
                        if (apptDay < today) hasPastPending = true;
                        else if (apptDay === today) hasTodayPending = true;
                        else if (apptDay > today) hasFuturePending = true;
                    }
                }

                if (hasPastPending) pastPendingAppointments.push(lead);
                if (hasTodayPending) todayAppointments.push(lead);
                if (hasFuturePending) futureAppointments.push(lead);
                if (hasNoShow) noShowAppointments.push(lead);
            }

            // Tasks categorization
            if (lead.tasks && lead.tasks.length > 0) {
                let hasPastTask = false;
                let hasTodayTask = false;
                let hasFutureTask = false;
                let hasCompletedTask = false;

                for (const t of lead.tasks) {
                    if (t.isCompleted) {
                        hasCompletedTask = true;
                        continue;
                    }
                    const taskDate = parseTaskDate(t);
                    if (taskDate) {
                        const taskDay = startOfDay(taskDate).getTime();
                        if (taskDay < today) hasPastTask = true;
                        else if (taskDay === today) hasTodayTask = true;
                        else if (taskDay > today) hasFutureTask = true;
                    }
                }

                if (hasPastTask) pastPendingTasks.push(lead);
                if (hasTodayTask) todayTasks.push(lead);
                if (hasFutureTask) futureTasks.push(lead);
                if (hasCompletedTask) completedTasks.push(lead);
            }

            // Stale check (14+ days untouched)
            const daysUntouched = getLeadDaysUntouched(lead);
            if (daysUntouched >= 14) {
                staleList.push({ lead, days: daysUntouched });
            }

            // Priority check
            let isPriority = false;
            if (currentStatus !== 'Quote Sent') {
                const isPriorityStatus = priorityStatuses.has(currentStatus);
                const hasAppointmentToday = lead.appointments?.some(app => {
                    if (!app.appointmentDate) return false;
                    try { return startOfDay(parseISO(app.appointmentDate)).getTime() === today; } catch { return false; }
                }) || false;
                const hasTaskToday = lead.tasks?.some(task => {
                    if (!task.dueDate) return false;
                    try { return startOfDay(parseISO(task.dueDate)).getTime() === today; } catch { return false; }
                }) || false;
                const isLowOnLocalMileTrials = !isSignedCustomer(lead) && !isLostCustomerOrLead(lead) && lead.localMileTrialsRemaining !== undefined && lead.localMileTrialsRemaining <= 1;

                if (isPriorityStatus || hasAppointmentToday || hasTaskToday || isLowOnLocalMileTrials) {
                    isPriority = true;
                    priority.push(lead);
                }
            }

            // Stage buckets
            const isNew = newStatuses.has(currentStatus);
            const isOutOfTerritory = currentStatus === 'Out of Territory';
            const isFutureFollowUp = currentStatus === 'Future Follow-up';

            if (isNew) newList.push(lead);
            if (isOutOfTerritory) outOfTerritory.push(lead);
            if (isFutureFollowUp) futureFollowUp.push(lead);

            let isQuoteOut = false;
            let isQuoteAccepted = false;
            let isProductPending = false;
            let isLocalMilePending = false;

            if (!isPriority) {
                if (currentStatus === 'Quote Sent') {
                    isQuoteOut = true;
                    quotesOutList.push(lead);
                } else if (currentStatus === 'Quote Accepted') {
                    isQuoteAccepted = true;
                    quotesAcceptedList.push(lead);
                } else if (productPendingStatuses.has(currentStatus)) {
                    isProductPending = true;
                    productPendingList.push(lead);
                } else if (localMileStatuses.has(currentStatus)) {
                    isLocalMilePending = true;
                    localMilePendingList.push(lead);
                }
            }

            if (
                !isPriority &&
                !isNew &&
                !isQuoteOut &&
                !isQuoteAccepted &&
                !isProductPending &&
                !isLocalMilePending &&
                !isOutOfTerritory &&
                !isFutureFollowUp &&
                (wipStatuses.has(currentStatus) || !currentStatus)
            ) {
                wipList.push(lead);
            }
        }

        staleList.sort((a, b) => b.days - a.days);
        const sortedStaleLeads = staleList.map(item => item.lead);

        const allApptLeads = [...pastPendingAppointments, ...todayAppointments, ...futureAppointments, ...noShowAppointments];
        const allTaskLeads = [...pastPendingTasks, ...todayTasks, ...futureTasks, ...completedTasks];

        return {
            pastPendingAppointmentsLeads: pastPendingAppointments,
            todayAppointmentsLeads: todayAppointments,
            futureAppointmentsLeads: futureAppointments,
            noShowAppointmentsLeads: noShowAppointments,
            pastPendingTasksLeads: pastPendingTasks,
            todayTasksLeads: todayTasks,
            futureTasksLeads: futureTasks,
            completedTasksLeads: completedTasks,
            priorityLeads: priority,
            quotesOut: quotesOutList,
            quotesAccepted: quotesAcceptedList,
            productPending: productPendingList,
            localMilePending: localMilePendingList,
            outOfTerritoryLeads: outOfTerritory,
            newLeads: newList,
            futureFollowUpLeads: futureFollowUp,
            wipLeads: wipList,
            staleLeads: sortedStaleLeads,
            transferredCounts: {
                appointments: getTransferredCount(allApptLeads),
                tasks: getTransferredCount(allTaskLeads),
                stale: getTransferredCount(sortedStaleLeads),
                priority: getTransferredCount(priority),
                new: getTransferredCount(newList),
                wip: getTransferredCount(wipList),
                quotesOut: getTransferredCount(quotesOutList),
                quotesAccepted: getTransferredCount(quotesAcceptedList),
                productPending: getTransferredCount(productPendingList),
                localMile: getTransferredCount(localMilePendingList),
                outOfTerritory: getTransferredCount(outOfTerritory),
                futureFollowUp: getTransferredCount(futureFollowUp),
            }
        };
    }, [filteredLeads]);

    const allLeadAppointments = useMemo(() => {
        return leads.flatMap(l => l.appointments || []);
    }, [leads]);

    const activeFilterChips = useMemo(() => {
        const chips: { key: string; label: string; onRemove: () => void }[] = [];
        if (appliedFilters.searchQuery.trim()) {
            chips.push({ key: 'search', label: `Search: "${appliedFilters.searchQuery.trim()}"`, onRemove: () => applyFilters(p => ({ ...p, searchQuery: '' })) });
        }
        if (appliedFilters.onlyBucketShifted) {
            chips.push({ key: 'onlyBucketShifted', label: 'Transferred Only', onRemove: () => applyFilters(p => ({ ...p, onlyBucketShifted: false })) });
        }
        if (appliedFilters.originBucket !== 'all') {
            chips.push({ key: 'originBucket', label: `Origin: ${appliedFilters.originBucket}`, onRemove: () => applyFilters(p => ({ ...p, originBucket: 'all' })) });
        }
        if (appliedFilters.status !== 'all') {
            chips.push({ key: 'status', label: `Status: ${appliedFilters.status}`, onRemove: () => applyFilters(p => ({ ...p, status: 'all' })) });
        }
        if (appliedFilters.campaign !== 'all') {
            chips.push({ key: 'campaign', label: `Campaign: ${appliedFilters.campaign}`, onRemove: () => applyFilters(p => ({ ...p, campaign: 'all' })) });
        }
        if (appliedFilters.appointmentStatus !== 'all') {
            chips.push({ key: 'appointmentStatus', label: `Appt: ${appliedFilters.appointmentStatus}`, onRemove: () => applyFilters(p => ({ ...p, appointmentStatus: 'all' })) });
        }
        if (appliedFilters.appointmentDateFrom) {
            chips.push({ key: 'appointmentDateFrom', label: `Appt From: ${appliedFilters.appointmentDateFrom}`, onRemove: () => applyFilters(p => ({ ...p, appointmentDateFrom: '' })) });
        }
        if (appliedFilters.appointmentDateTo) {
            chips.push({ key: 'appointmentDateTo', label: `Appt To: ${appliedFilters.appointmentDateTo}`, onRemove: () => applyFilters(p => ({ ...p, appointmentDateTo: '' })) });
        }
        if (appliedFilters.dateEnteredFrom) {
            chips.push({ key: 'dateEnteredFrom', label: `Entered From: ${appliedFilters.dateEnteredFrom}`, onRemove: () => applyFilters(p => ({ ...p, dateEnteredFrom: '' })) });
        }
        if (appliedFilters.dateEnteredTo) {
            chips.push({ key: 'dateEnteredTo', label: `Entered To: ${appliedFilters.dateEnteredTo}`, onRemove: () => applyFilters(p => ({ ...p, dateEnteredTo: '' })) });
        }
        if (appliedFilters.franchisee) {
            chips.push({ key: 'franchisee', label: `Franchisee: ${appliedFilters.franchisee}`, onRemove: () => applyFilters(p => ({ ...p, franchisee: '' })) });
        }
        if (appliedFilters.state) {
            chips.push({ key: 'state', label: `State: ${appliedFilters.state}`, onRemove: () => applyFilters(p => ({ ...p, state: '' })) });
        }
        if (appliedFilters.suburb) {
            chips.push({ key: 'suburb', label: `Suburb: ${appliedFilters.suburb}`, onRemove: () => applyFilters(p => ({ ...p, suburb: '' })) });
        }
        if (appliedFilters.postcode) {
            chips.push({ key: 'postcode', label: `Postcode: ${appliedFilters.postcode}`, onRemove: () => applyFilters(p => ({ ...p, postcode: '' })) });
        }
        if (appliedFilters.weeklyParcels) {
            chips.push({ key: 'weeklyParcels', label: `Parcels: ${appliedFilters.weeklyParcels}+/wk`, onRemove: () => applyFilters(p => ({ ...p, weeklyParcels: '' })) });
        }
        if (appliedFilters.selectedServiceOption !== 'all') {
            chips.push({ key: 'selectedServiceOption', label: `Service: ${appliedFilters.selectedServiceOption}`, onRemove: () => applyFilters(p => ({ ...p, selectedServiceOption: 'all' })) });
        }
        return chips;
    }, [appliedFilters, applyFilters]);

    const handleCall = async (leadId: string, phone: string) => {
        initiateOutboundCall(phone, userProfile);
        const nowStr = new Date().toISOString();
        await logActivity(
            leadId,
            buildInitiatedCallActivity(phone, userProfile, {
                author: loggedInAmName || 'System',
                email: userProfile?.email || undefined,
                sourceLabel: 'AM Pipeline',
            })
        );
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, lastActivityDate: nowStr, lastContactedDate: nowStr, updatedAt: nowStr } : l));
    };

    const openLead = (leadId: string) => {
        router.push(`/leads/${leadId}?from=am-pipeline`);
    };

    const handleAmReassign = async (leadId: string, amName: string) => {
        try {
            if (!isAdmin) {
                console.error("Unauthorized: Account Managers are not allowed to reassign leads.");
                return;
            }
            const finalAmName = amName === 'unassigned' ? '' : amName;
            await updateLeadDetails(leadId, {} as any, { accountManagerAssigned: finalAmName });
            await logActivity(leadId, {
                type: 'Update',
                notes: `Reassigned Account Manager to ${finalAmName || 'Unassigned'} from Pipeline Dashboard.`,
                author: loggedInAmName || 'System'
            });
            // Optimistically update local state
            setLeads(prev => prev.map(l => l.id === leadId ? { ...l, accountManagerAssigned: finalAmName } : l));
        } catch (error) {
            console.error("Failed to reassign AM", error);
        }
    };

    if (loading || isLoadingData) {
        return <FullScreenLoader />;
    }

    if (!isAdmin && !isAm) {
        return <div className="p-6">You do not have permission to view this page.</div>;
    }

    return (
        <div className="p-4 md:p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen">
            {/* Compact Top Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-3 gap-3">
                <div className="flex items-baseline gap-3">
                    <h1 className="text-2xl font-bold text-[#095c7b] tracking-tight">AM Pipeline</h1>
                    <p className="text-xs text-[#095c7b]/80 hidden sm:inline">Manage your pipeline and daily focus</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                    {isAdmin && (
                        <div className="flex items-center gap-2">
                            <span className="text-[#095c7b] font-semibold text-xs hidden md:inline">AM:</span>
                            <SearchableSelect
                                value={draftFilters.selectedAm}
                                onValueChange={(v) => updateDraftFilter('selectedAm', v)}
                                placeholder="All Account Managers"
                                searchPlaceholder="Search AM..."
                                triggerClassName="h-8 w-[190px] text-xs bg-white border-[#095c7b]/20"
                            >
                                <SearchableSelectItem value="all">All Account Managers</SearchableSelectItem>
                                {accountManagers.map(am => {
                                    const name = getAmName(am);
                                    return <SearchableSelectItem key={am.uid || am.email || name} value={name}>{name}</SearchableSelectItem>
                                })}
                            </SearchableSelect>
                        </div>
                    )}
                    <StatusOutcomeGuideButton className="h-8 bg-white/90 border-[#095c7b]/20 text-[#095c7b] hover:bg-white font-semibold shadow-2xs" />
                </div>
            </div>

            {/* Compact Single-Row Transferred Metrics Strip */}
            <Card className="mb-3 border-[#095c7b]/15 bg-gradient-to-r from-slate-900 via-[#095c7b] to-slate-900 text-white px-3.5 py-2 shadow-sm rounded-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <Store className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
                        <span className="text-xs font-bold text-white whitespace-nowrap">Transferred Origins</span>
                        <span className="text-[11px] text-slate-300 hidden xl:inline">
                            — Initial bucket of leads transferred into AM pipeline
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                            type="button"
                            variant={appliedFilters.onlyBucketShifted ? 'secondary' : 'outline'}
                            size="sm"
                            className={appliedFilters.onlyBucketShifted ? 'h-7 px-2.5 bg-amber-400 text-slate-950 font-bold text-[11px] shadow-xs gap-1' : 'h-7 px-2.5 bg-white/10 text-amber-300 border-amber-300/40 hover:bg-white/20 text-[11px] font-semibold gap-1'}
                            onClick={() => applyFilters(prev => ({ ...prev, onlyBucketShifted: !prev.onlyBucketShifted }))}
                        >
                            <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Transferred Only ({totalTransferredCount})</span>
                        </Button>
                        <Button
                            type="button"
                            variant={appliedFilters.originBucket === 'all' && !appliedFilters.onlyBucketShifted ? 'secondary' : 'outline'}
                            size="sm"
                            className={appliedFilters.originBucket === 'all' && !appliedFilters.onlyBucketShifted ? 'h-7 px-2.5 bg-white text-[#095c7b] font-bold text-[11px]' : 'h-7 px-2.5 bg-white/10 text-white border-white/20 hover:bg-white/20 text-[11px]'}
                            onClick={() => applyFilters(prev => ({ ...prev, originBucket: 'all', onlyBucketShifted: false }))}
                        >
                            All ({totalTransferredCount})
                        </Button>
                        {Object.entries(originBreakdown).map(([origin, count]) => (
                            <Button
                                key={origin}
                                type="button"
                                variant={appliedFilters.originBucket === origin ? 'secondary' : 'outline'}
                                size="sm"
                                className={appliedFilters.originBucket === origin ? 'h-7 px-2.5 bg-sky-400 text-slate-950 font-bold text-[11px]' : 'h-7 px-2.5 bg-white/10 text-white border-white/20 hover:bg-white/20 text-[11px]'}
                                onClick={() => applyFilters(prev => ({ ...prev, originBucket: prev.originBucket === origin ? 'all' : origin, onlyBucketShifted: false }))}
                            >
                                {origin}: <span className="ml-1 font-extrabold">{count}</span>
                            </Button>
                        ))}
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 bg-sky-500/20 text-sky-200 border-sky-400/40 hover:bg-sky-500/30 text-[11px] font-semibold gap-1"
                            onClick={() => setShowAmOriginBreakdown(prev => !prev)}
                        >
                            <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{showAmOriginBreakdown ? 'Hide Breakdown' : 'AM Breakdown'}</span>
                        </Button>
                    </div>
                </div>

                {showAmOriginBreakdown && (
                    <div className="mt-2.5 pt-2.5 border-t border-white/20">
                        <div className="bg-slate-950/70 p-2.5 rounded-lg border border-white/10 text-xs overflow-x-auto">
                            <div className="flex items-center justify-between mb-2">
                                <h4 className="font-bold text-sky-300 flex items-center gap-1.5 text-xs">
                                    <Users className="h-4 w-4 text-sky-400" aria-hidden="true" />
                                    Transferred Origin Leads Assigned per Account Manager
                                </h4>
                                <span className="text-[11px] text-slate-300">
                                    Excludes leads originating directly in Account Manager bucket
                                </span>
                            </div>
                            <Table>
                                <TableHeader className="bg-slate-900/90">
                                    <TableRow className="border-slate-800">
                                        <TableHead className="text-sky-200 font-bold text-xs">Account Manager</TableHead>
                                        <TableHead className="text-center text-sky-200 font-bold text-xs">Total Transferred</TableHead>
                                        {Object.keys(originBreakdown).map(origin => (
                                            <TableHead key={origin} className="text-center text-sky-200 font-bold text-xs">{origin}</TableHead>
                                        ))}
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {Object.entries(amOriginBreakdown).length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={2 + Object.keys(originBreakdown).length} className="text-center text-slate-400 py-3">
                                                No transferred leads found.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        Object.entries(amOriginBreakdown).map(([amName, data]) => (
                                            <TableRow key={amName} className="hover:bg-slate-800/50 border-slate-800/60">
                                                <TableCell className="font-semibold text-white">{amName}</TableCell>
                                                <TableCell className="text-center font-bold text-amber-300">{data.total}</TableCell>
                                                {Object.keys(originBreakdown).map(origin => (
                                                    <TableCell key={origin} className="text-center text-slate-200 font-medium">
                                                        {data.origins[origin] ? (
                                                            <Badge variant="outline" className="bg-sky-500/20 text-sky-200 border-sky-400/40 text-[10px] font-bold">
                                                                {data.origins[origin]}
                                                            </Badge>
                                                        ) : (
                                                            <span className="text-slate-500">0</span>
                                                        )}
                                                    </TableCell>
                                                ))}
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </div>
                    </div>
                )}
            </Card>

            {/* Unified Command Toolbar: View Switcher + Search + Sort + Expandable Filters */}
            <Collapsible className="mb-3 shrink-0" id="step-pipeline-filters">
                <Card className="border-white/70 bg-white/85 shadow-xs rounded-xl">
                    <div className="p-2.5 flex flex-col gap-2">
                        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
                            {/* Left: View Mode Switcher + Count */}
                            <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5">
                                <div id="step-pipeline-views" className="flex items-center gap-1 bg-[#095c7b]/5 border border-[#095c7b]/10 p-1 rounded-lg">
                                    <span className="text-[10px] font-bold text-[#095c7b] uppercase tracking-wider px-2 hidden sm:inline">View</span>
                                    <Button
                                        size="sm"
                                        variant={viewMode === 'queue' ? 'default' : 'ghost'}
                                        className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${viewMode === 'queue'
                                                ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs'
                                                : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                            }`}
                                        onClick={() => setViewMode('queue')}
                                        title="Priority Queue View"
                                    >
                                        <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Queue</span>
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant={viewMode === 'table' ? 'default' : 'ghost'}
                                        className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${viewMode === 'table'
                                                ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs'
                                                : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                            }`}
                                        onClick={() => setViewMode('table')}
                                        title="List Tracker View"
                                    >
                                        <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>List</span>
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant={viewMode === 'accordion' ? 'default' : 'ghost'}
                                        className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${viewMode === 'accordion'
                                                ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs'
                                                : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                            }`}
                                        onClick={() => setViewMode('accordion')}
                                        title="Accordion Groups View"
                                    >
                                        <List className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Groups</span>
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant={viewMode === 'grid' ? 'default' : 'ghost'}
                                        className={`h-7 px-2.5 rounded-md gap-1.5 text-xs ${viewMode === 'grid'
                                                ? 'bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs'
                                                : 'text-[#095c7b] hover:bg-[#095c7b]/10'
                                            }`}
                                        onClick={() => setViewMode('grid')}
                                        title="Flat Grid View"
                                    >
                                        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Grid</span>
                                    </Button>
                                </div>

                                <span className="text-xs text-slate-500 font-medium hidden xl:inline whitespace-nowrap">
                                    Showing <strong className="text-[#095c7b]">{filteredLeads.length}</strong> of {baseAmPipelineLeads.length} leads
                                </span>
                            </div>

                            {/* Right: Search + Sort + Filter Drawer Trigger */}
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative flex-1 sm:flex-initial sm:w-60" id="step-pipeline-search">
                                    <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    <Input
                                        type="search"
                                        placeholder="Search company or ID..."
                                        className="h-8 w-full bg-white pl-8 text-xs border-[#095c7b]/20"
                                        value={draftFilters.searchQuery}
                                        onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                                        onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                                    />
                                </div>

                                <div id="step-pipeline-sort" className="flex items-center gap-1.5">
                                    <ArrowUpDown className="h-3.5 w-3.5 text-[#095c7b]/60 shrink-0 hidden sm:inline" aria-hidden="true" />
                                    <Select value={sortBy} onValueChange={(val) => setSortBy(val as any)}>
                                        <SelectTrigger className="h-8 w-[155px] text-xs bg-white border-[#095c7b]/20 text-[#095c7b] focus:ring-0">
                                            <SelectValue placeholder="Sort by..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="dateLeadEntered" className="text-xs">Date Lead Entered</SelectItem>
                                            <SelectItem value="companyName" className="text-xs">Company</SelectItem>
                                            <SelectItem value="franchisee" className="text-xs">Franchisee</SelectItem>
                                            <SelectItem value="weeklyParcels" className="text-xs">Weekly Parcels</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <CollapsibleTrigger asChild>
                                    <Button
                                        variant={activeFilterChips.length > 0 ? 'default' : 'outline'}
                                        size="sm"
                                        className={`h-8 text-xs font-semibold gap-1.5 ${activeFilterChips.length > 0
                                                ? 'bg-[#095c7b] text-white hover:bg-[#084c66]'
                                                : 'border-[#095c7b]/20 text-[#095c7b] bg-white hover:bg-[#095c7b]/10'
                                            }`}
                                    >
                                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Filters</span>
                                        {activeFilterChips.length > 0 && (
                                            <Badge variant="secondary" className="bg-[#eaf143] text-[#095c7b] text-[10px] font-extrabold px-1.5 py-0 h-4 whitespace-nowrap">
                                                {activeFilterChips.length}
                                            </Badge>
                                        )}
                                    </Button>
                                </CollapsibleTrigger>

                                <ApplyFiltersButton
                                    onApply={() => applyFilters()}
                                    hasUnappliedFilters={hasUnappliedFilters}
                                    hasActiveFilters={hasActiveFilters}
                                    isLoading={isLoadingData}
                                    onReset={() => clearAllFilters()}
                                    resetLabel="Clear"
                                />
                            </div>
                        </div>

                        {activeFilterChips.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#095c7b]/10" role="region" aria-label="Active filters">
                                <span className="text-[11px] font-semibold text-slate-500 mr-1">Active:</span>
                                {activeFilterChips.map(chip => (
                                    <Badge
                                        key={chip.key}
                                        variant="secondary"
                                        className="bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/15 border border-[#095c7b]/20 text-xs font-medium pl-2.5 pr-1 py-0.5 flex items-center gap-1 whitespace-nowrap"
                                    >
                                        <span>{chip.label}</span>
                                        <button
                                            type="button"
                                            onClick={chip.onRemove}
                                            className="rounded-full p-0.5 hover:bg-[#095c7b]/20 text-[#095c7b] transition-colors cursor-pointer"
                                            aria-label={`Remove filter ${chip.label}`}
                                        >
                                            <X className="h-3 w-3" aria-hidden="true" />
                                        </button>
                                    </Badge>
                                ))}
                            </div>
                        )}
                    </div>

                    <CollapsibleContent>
                        <CardContent className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 items-end px-3.5 pb-3.5 pt-3 border-t border-[#095c7b]/10 bg-slate-50/50 rounded-b-xl">
                            <div className="space-y-1.5">
                                <Label htmlFor="originBucketFilter" className="text-xs font-semibold text-[#095c7b]">Initial Origin</Label>
                                <SearchableSelect
                                    id="originBucketFilter"
                                    value={draftFilters.originBucket}
                                    onValueChange={(val) => updateDraftFilter('originBucket', val)}
                                    placeholder="All Origins"
                                    searchPlaceholder="Search origin..."
                                    triggerClassName="bg-white h-9 text-xs"
                                >
                                    <SearchableSelectItem value="all">All Origins</SearchableSelectItem>
                                    <SearchableSelectItem value="Outbound">Outbound</SearchableSelectItem>
                                    <SearchableSelectItem value="Inbound">Inbound</SearchableSelectItem>
                                    <SearchableSelectItem value="Field Sales">Field Sales</SearchableSelectItem>
                                    <SearchableSelectItem value="Marketing">Marketing</SearchableSelectItem>
                                    <SearchableSelectItem value="Nurture">Nurture</SearchableSelectItem>
                                    <SearchableSelectItem value="LPO">LPO</SearchableSelectItem>
                                </SearchableSelect>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="status" className="text-xs font-semibold text-[#095c7b]">Lead Status</Label>
                                <SearchableSelect
                                    id="status"
                                    value={draftFilters.status}
                                    onValueChange={(val) => updateDraftFilter('status', val)}
                                    placeholder="All Statuses"
                                    searchPlaceholder="Search status..."
                                    triggerClassName="bg-white h-9 text-xs"
                                >
                                    <SearchableSelectItem value="all">All Statuses</SearchableSelectItem>
                                    <SearchableSelectItem value="New">New</SearchableSelectItem>
                                    <SearchableSelectItem value="In Progress">In Progress</SearchableSelectItem>
                                    <SearchableSelectItem value="Quote Sent">Quote Sent</SearchableSelectItem>
                                    <SearchableSelectItem value="ShipMate Pending">ShipMate Pending</SearchableSelectItem>
                                    <SearchableSelectItem value="Trialing ShipMate">Trialing ShipMate</SearchableSelectItem>
                                    <SearchableSelectItem value="LocalMile Opportunity">LocalMile Opportunity</SearchableSelectItem>
                                    <SearchableSelectItem value="LocalMile Pending">LocalMile Pending</SearchableSelectItem>
                                    <SearchableSelectItem value="Trialing LocalMile">Trialing LocalMile</SearchableSelectItem>
                                </SearchableSelect>
                            </div>
                            {!isFranchiseeRole && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="campaign" className="text-xs font-semibold text-[#095c7b]">Campaign</Label>
                                    <SearchableSelect
                                        id="campaign"
                                        value={draftFilters.campaign}
                                        onValueChange={(val) => updateDraftFilter('campaign', val)}
                                        placeholder="All Campaigns"
                                        searchPlaceholder="Search campaign..."
                                        triggerClassName="bg-white h-9 text-xs"
                                    >
                                        <SearchableSelectItem value="all">All Campaigns</SearchableSelectItem>
                                        {uniqueCampaigns.map(c => <SearchableSelectItem key={c.value} value={c.value}>{c.label}</SearchableSelectItem>)}
                                    </SearchableSelect>
                                </div>
                            )}
                            <div className="space-y-1.5">
                                <Label htmlFor="appointmentStatus" className="text-xs font-semibold text-[#095c7b]">Appointment Status</Label>
                                <SearchableSelect
                                    id="appointmentStatus"
                                    value={draftFilters.appointmentStatus}
                                    onValueChange={(val) => updateDraftFilter('appointmentStatus', val)}
                                    placeholder="All Appointments"
                                    searchPlaceholder="Search status..."
                                    sortAlphabetically={false}
                                    triggerClassName="bg-white h-9 text-xs"
                                >
                                    <SearchableSelectItem value="all">All Appointments</SearchableSelectItem>
                                    <SearchableSelectItem value="Pending">Pending</SearchableSelectItem>
                                    <SearchableSelectItem value="Completed">Completed</SearchableSelectItem>
                                    <SearchableSelectItem value="No Show">No Show</SearchableSelectItem>
                                    <SearchableSelectItem value="Rescheduled">Rescheduled</SearchableSelectItem>
                                    <SearchableSelectItem value="Cancelled">Cancelled</SearchableSelectItem>
                                </SearchableSelect>
                            </div>
                            {!isFranchiseeRole && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="franchisee" className="text-xs font-semibold text-[#095c7b]">Franchisee</Label>
                                    <SearchableSelect
                                        id="franchisee"
                                        value={draftFilters.franchisee || 'all'}
                                        onValueChange={(val) => updateDraftFilter('franchisee', val === 'all' ? '' : val)}
                                        placeholder="All Franchisees"
                                        searchPlaceholder="Search franchisee..."
                                        sortAlphabetically={true}
                                        triggerClassName="bg-white h-9 text-xs"
                                    >
                                        <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                                        {uniqueFranchisees.map(f => <SearchableSelectItem key={f.value} value={f.value}>{f.label}</SearchableSelectItem>)}
                                    </SearchableSelect>
                                </div>
                            )}
                            <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
                                <Label className="text-xs font-semibold text-[#095c7b]">Appointment Date Range</Label>
                                <DateRangePicker
                                    value={{
                                        from: draftFilters.appointmentDateFrom ? new Date(draftFilters.appointmentDateFrom) : undefined,
                                        to: draftFilters.appointmentDateTo ? new Date(draftFilters.appointmentDateTo) : undefined,
                                    }}
                                    onChange={(range) => {
                                        setDraftFilters(prev => ({
                                            ...prev,
                                            appointmentDateFrom: range?.from ? format(range.from, 'yyyy-MM-dd') : '',
                                            appointmentDateTo: range?.to ? format(range.to, 'yyyy-MM-dd') : '',
                                        }))
                                    }}
                                    placeholder="Select appointment dates..."
                                />
                            </div>
                            <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
                                <Label className="text-xs font-semibold text-[#095c7b]">Date Entered Range</Label>
                                <DateRangePicker
                                    value={{
                                        from: draftFilters.dateEnteredFrom ? new Date(draftFilters.dateEnteredFrom) : undefined,
                                        to: draftFilters.dateEnteredTo ? new Date(draftFilters.dateEnteredTo) : undefined,
                                    }}
                                    onChange={(range) => {
                                        setDraftFilters(prev => ({
                                            ...prev,
                                            dateEnteredFrom: range?.from ? format(range.from, 'yyyy-MM-dd') : '',
                                            dateEnteredTo: range?.to ? format(range.to, 'yyyy-MM-dd') : '',
                                        }))
                                    }}
                                    placeholder="Select entered dates..."
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="serviceOptionFilter" className="text-xs font-semibold text-[#095c7b]">Service Option</Label>
                                <SearchableSelect
                                    id="serviceOptionFilter"
                                    value={draftFilters.selectedServiceOption}
                                    onValueChange={(val) => updateDraftFilter('selectedServiceOption', val)}
                                    placeholder="All Options"
                                    searchPlaceholder="Search option..."
                                    triggerClassName="bg-white h-9 text-xs"
                                >
                                    <SearchableSelectItem value="all">All Options</SearchableSelectItem>
                                    <SearchableSelectItem value="none">None / No Option</SearchableSelectItem>
                                    <SearchableSelectItem value="five-free">Five Free</SearchableSelectItem>
                                    <SearchableSelectItem value="express">Express</SearchableSelectItem>
                                    <SearchableSelectItem value="corporate">Corporate</SearchableSelectItem>
                                </SearchableSelect>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="weeklyParcelsFilter" className="text-xs font-semibold text-[#095c7b]">Weekly Parcels</Label>
                                <Input id="weeklyParcelsFilter" placeholder="e.g. 50" className="bg-white h-9 text-xs" value={draftFilters.weeklyParcels} onChange={(e) => updateDraftFilter('weeklyParcels', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="state" className="text-xs font-semibold text-[#095c7b]">State</Label>
                                <Input id="state" placeholder="State" className="bg-white h-9 text-xs" value={draftFilters.state} onChange={(e) => updateDraftFilter('state', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="suburb" className="text-xs font-semibold text-[#095c7b]">Suburb</Label>
                                <Input id="suburb" placeholder="Suburb" className="bg-white h-9 text-xs" value={draftFilters.suburb} onChange={(e) => updateDraftFilter('suburb', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="postcode" className="text-xs font-semibold text-[#095c7b]">Postcode</Label>
                                <Input id="postcode" placeholder="Postcode" className="bg-white h-9 text-xs" value={draftFilters.postcode} onChange={(e) => updateDraftFilter('postcode', e.target.value)} onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())} />
                            </div>
                        </CardContent>
                    </CollapsibleContent>
                </Card>
            </Collapsible>

            {viewMode === 'queue' ? (
                <div className="flex-1 flex flex-col h-full overflow-hidden">
                    <div className="flex-1 bg-white/50 rounded-xl border border-white/60 p-4 overflow-y-auto">
                        <AmQueueView
                            leads={filteredLeads}
                            appointments={allLeadAppointments}
                            onCall={handleCall}
                            onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }}
                            onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }}
                            onClickLead={openLead}
                            setLeads={setLeads}
                        />
                    </div>
                </div>
            ) : (
                <Tabs defaultValue="appointments" className="flex-1 flex flex-col h-full overflow-hidden">
                    <div className="bg-white/85 p-1.5 rounded-t-xl border border-white/60 shrink-0">
                        <TabsList id="step-retention-segments" className="bg-transparent overflow-x-auto flex w-full justify-start gap-1 h-auto py-0.5 no-scrollbar">
                            {/* Group 1: Daily Focus & Action Required */}
                            <TabsTrigger
                                value="appointments"
                                title={transferredCounts.appointments > 0 ? `${transferredCounts.appointments} transferred leads in Appointments` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <Calendar className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                                <span>Appointments</span>
                                <Badge variant="secondary" className="bg-[#eaf143] text-[#095c7b] font-bold text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {pastPendingAppointmentsLeads.length + todayAppointmentsLeads.length + futureAppointmentsLeads.length + noShowAppointmentsLeads.length}
                                </Badge>
                                {transferredCounts.appointments > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.appointments}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="tasks"
                                title={transferredCounts.tasks > 0 ? `${transferredCounts.tasks} transferred leads in Tasks & Reminders` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <ListTodo className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                                <span>Tasks & Reminders</span>
                                <Badge variant="secondary" className="bg-[#eaf143] text-[#095c7b] font-bold text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {pastPendingTasksLeads.length + todayTasksLeads.length + futureTasksLeads.length + completedTasksLeads.length}
                                </Badge>
                                {transferredCounts.tasks > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.tasks}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="stale"
                                title={`Leads untouched for 14 or more days${transferredCounts.stale > 0 ? ` (${transferredCounts.stale} transferred)` : ''}`}
                                className="shrink-0 whitespace-nowrap !bg-orange-500 !text-white hover:!bg-orange-600 data-[state=active]:!bg-orange-600 data-[state=active]:!text-white data-[state=active]:ring-2 data-[state=active]:ring-orange-300 border border-orange-600 gap-1.5 text-xs px-3 py-1.5 font-bold shadow-xs cursor-pointer"
                            >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Stale Leads</span>
                                <Badge variant="secondary" className="bg-white text-orange-950 font-extrabold text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {staleLeads.length}
                                </Badge>
                                {transferredCounts.stale > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-orange-700/80 text-white border border-orange-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.stale}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="priority"
                                title={transferredCounts.priority > 0 ? `${transferredCounts.priority} transferred leads in Priority` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Priority</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {priorityLeads.length}
                                </Badge>
                                {transferredCounts.priority > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.priority}
                                    </span>
                                )}
                            </TabsTrigger>

                            {/* Visual separator between Action Views and Pipeline Stage Buckets */}
                            <div className="h-5 w-px bg-[#095c7b]/20 mx-1 shrink-0 self-center" aria-hidden="true" />

                            {/* Group 2: Pipeline Stage Buckets */}
                            <TabsTrigger
                                value="new"
                                title={transferredCounts.new > 0 ? `${transferredCounts.new} transferred leads in New` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>New</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {newLeads.length}
                                </Badge>
                                {transferredCounts.new > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.new}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="wip"
                                title={transferredCounts.wip > 0 ? `${transferredCounts.wip} transferred leads in Work in Progress` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Work in Progress</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {wipLeads.length}
                                </Badge>
                                {transferredCounts.wip > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.wip}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="quotes-out"
                                title={transferredCounts.quotesOut > 0 ? `${transferredCounts.quotesOut} transferred leads in Quotes Out` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Quotes Out</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {quotesOut.length}
                                </Badge>
                                {transferredCounts.quotesOut > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.quotesOut}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="quotes-accepted"
                                title={transferredCounts.quotesAccepted > 0 ? `${transferredCounts.quotesAccepted} transferred leads in Quote Accepted` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Quote Accepted</span>
                                <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {quotesAccepted.length}
                                </Badge>
                                {transferredCounts.quotesAccepted > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.quotesAccepted}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="product-pending"
                                title={transferredCounts.productPending > 0 ? `${transferredCounts.productPending} transferred leads in Product Pending` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Product Pending</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {productPending.length}
                                </Badge>
                                {transferredCounts.productPending > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.productPending}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="localmile"
                                title={transferredCounts.localMile > 0 ? `${transferredCounts.localMile} transferred leads in LocalMile` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>LocalMile</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {localMilePending.length}
                                </Badge>
                                {transferredCounts.localMile > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.localMile}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="out-of-territory"
                                title={transferredCounts.outOfTerritory > 0 ? `${transferredCounts.outOfTerritory} transferred leads in Out of Territory` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Out of Territory</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {outOfTerritoryLeads.length}
                                </Badge>
                                {transferredCounts.outOfTerritory > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.outOfTerritory}
                                    </span>
                                )}
                            </TabsTrigger>

                            <TabsTrigger
                                value="future-follow-up"
                                title={transferredCounts.futureFollowUp > 0 ? `${transferredCounts.futureFollowUp} transferred leads in Future Follow-up` : undefined}
                                className="shrink-0 whitespace-nowrap data-[state=active]:bg-[#095c7b] data-[state=active]:text-white gap-1.5 text-xs px-3 py-1.5"
                            >
                                <span>Future Follow-up</span>
                                <Badge variant="secondary" className="bg-slate-200 text-slate-800 text-[11px] px-1.5 py-0 h-5 whitespace-nowrap">
                                    {futureFollowUpLeads.length}
                                </Badge>
                                {transferredCounts.futureFollowUp > 0 && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0 h-4 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        {transferredCounts.futureFollowUp}
                                    </span>
                                )}
                            </TabsTrigger>
                        </TabsList>
                    </div>

                    <div className="flex-1 bg-white/50 rounded-b-xl border border-t-0 border-white/60 p-4 overflow-y-auto">
                        <TabsContent value="appointments" className="m-0 h-full space-y-6">
                            {pastPendingAppointmentsLeads.length > 0 && (
                                <div className="space-y-3 pb-4 border-b border-rose-200/80">
                                    <div className="flex items-center gap-2 px-1">
                                        <AlertCircle className="h-4 w-4 text-rose-600" />
                                        <h3 className="text-sm font-bold text-rose-700 uppercase tracking-wider">Past Pending Appointments (Action Required)</h3>
                                        <Badge variant="secondary" className="bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs">
                                            {pastPendingAppointmentsLeads.length}
                                        </Badge>
                                    </div>
                                    <LeadGrid leads={pastPendingAppointmentsLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isPastSection={true} emptyMessage="No past pending appointments." />
                                </div>
                            )}

                            <div className="space-y-3">
                                <div className="flex items-center gap-2 px-1">
                                    <Calendar className="h-4 w-4 text-[#095c7b]" />
                                    <h3 className="text-sm font-bold text-[#095c7b] uppercase tracking-wider">Today's Appointments</h3>
                                    <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-bold text-xs">
                                        {todayAppointmentsLeads.length}
                                    </Badge>
                                </div>
                                <LeadGrid leads={todayAppointmentsLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} emptyMessage="No appointments scheduled for today." />
                            </div>

                            <div className="space-y-3 pt-4 border-t border-slate-200/80">
                                <div className="flex items-center gap-2 px-1">
                                    <Calendar className="h-4 w-4 text-[#095c7b]" />
                                    <h3 className="text-sm font-bold text-[#095c7b] uppercase tracking-wider">Future Appointments</h3>
                                    <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-bold text-xs">
                                        {futureAppointmentsLeads.length}
                                    </Badge>
                                </div>
                                <LeadGrid leads={futureAppointmentsLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} emptyMessage="No future appointments scheduled." />
                            </div>

                            <div className="space-y-3 pt-4 border-t border-amber-200/80">
                                <div className="flex items-center gap-2 px-1">
                                    <AlertCircle className="h-4 w-4 text-amber-600" />
                                    <h3 className="text-sm font-bold text-amber-700 uppercase tracking-wider">No Show Appointments</h3>
                                    <Badge variant="secondary" className="bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs">
                                        {noShowAppointmentsLeads.length}
                                    </Badge>
                                </div>
                                <LeadGrid leads={noShowAppointmentsLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} appointmentColumnHeader="No Show Appointment" isNoShowSection={true} emptyMessage="No appointments marked as No Show." />
                            </div>
                        </TabsContent>
                        <TabsContent value="tasks" className="m-0 h-full space-y-6">
                            {pastPendingTasksLeads.length > 0 && (
                                <div className="space-y-3 pb-4 border-b border-rose-200/80">
                                    <div className="flex items-center gap-2 px-1">
                                        <AlertCircle className="h-4 w-4 text-rose-600" />
                                        <h3 className="text-sm font-bold text-rose-700 uppercase tracking-wider">Overdue Tasks & Reminders (Action Required)</h3>
                                        <Badge variant="secondary" className="bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs">
                                            {pastPendingTasksLeads.length}
                                        </Badge>
                                    </div>
                                    <LeadGrid leads={pastPendingTasksLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isPastTaskSection={true} taskColumnHeader="Overdue Task / Reminder" emptyMessage="No overdue tasks." />
                                </div>
                            )}

                            <div className="space-y-3">
                                <div className="flex items-center gap-2 px-1">
                                    <ListTodo className="h-4 w-4 text-[#095c7b]" />
                                    <h3 className="text-sm font-bold text-[#095c7b] uppercase tracking-wider">Today's Tasks & Reminders</h3>
                                    <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-bold text-xs">
                                        {todayTasksLeads.length}
                                    </Badge>
                                </div>
                                <LeadGrid leads={todayTasksLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isTodayTaskSection={true} taskColumnHeader="Today's Task / Reminder" emptyMessage="No tasks scheduled for today." />
                            </div>

                            <div className="space-y-3 pt-4 border-t border-slate-200/80">
                                <div className="flex items-center gap-2 px-1">
                                    <ListTodo className="h-4 w-4 text-[#095c7b]" />
                                    <h3 className="text-sm font-bold text-[#095c7b] uppercase tracking-wider">Future Tasks & Reminders</h3>
                                    <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-bold text-xs">
                                        {futureTasksLeads.length}
                                    </Badge>
                                </div>
                                <LeadGrid leads={futureTasksLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isFutureTaskSection={true} taskColumnHeader="Upcoming Task / Reminder" emptyMessage="No future tasks scheduled." />
                            </div>

                            {completedTasksLeads.length > 0 && (
                                <div className="space-y-3 pt-4 border-t border-emerald-200/80">
                                    <div className="flex items-center gap-2 px-1">
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                        <h3 className="text-sm font-bold text-emerald-700 uppercase tracking-wider">Completed Tasks & Reminders</h3>
                                        <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-xs">
                                            {completedTasksLeads.length}
                                        </Badge>
                                    </div>
                                    <LeadGrid leads={completedTasksLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isCompletedTaskSection={true} taskColumnHeader="Completed Task / Reminder" emptyMessage="No completed tasks." />
                                </div>
                            )}
                        </TabsContent>
                        <TabsContent value="priority" className="m-0 h-full">
                            <LeadGrid leads={priorityLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="new" className="m-0 h-full">
                            <LeadGrid leads={newLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="wip" className="m-0 h-full">
                            <LeadGrid leads={wipLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="quotes-out" className="m-0 h-full">
                            <LeadGrid leads={quotesOut} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="quotes-accepted" className="m-0 h-full">
                            <LeadGrid leads={quotesAccepted} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="product-pending" className="m-0 h-full">
                            <LeadGrid leads={productPending} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="localmile" className="m-0 h-full">
                            <LeadGrid leads={localMilePending} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="out-of-territory" className="m-0 h-full">
                            <LeadGrid leads={outOfTerritoryLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="future-follow-up" className="m-0 h-full">
                            <LeadGrid leads={futureFollowUpLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} />
                        </TabsContent>
                        <TabsContent value="stale" className="m-0 h-full space-y-4">
                            <div className="bg-orange-50/90 border border-orange-200/80 rounded-xl p-3.5 text-xs text-orange-950 flex items-start gap-3 shadow-xs">
                                <AlertCircle className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
                                <div className="space-y-0.5">
                                    <p className="font-bold text-orange-900">
                                        When does a lead fall into Stale Leads?
                                    </p>
                                    <p className="text-orange-800/90 leading-relaxed">
                                        A lead appears in this tab when it has not had any activity, note, call, email, status update, or edit for <strong className="font-semibold text-orange-950">14 or more consecutive days</strong>.
                                        Actioning the lead (e.g. logging a call, adding a note, sending an email, or updating its status) will immediately reset the timer and return it to its active pipeline stage.
                                    </p>
                                </div>
                            </div>
                            <LeadGrid leads={staleLeads} viewMode={viewMode} sortBy={sortBy} onCall={handleCall} onClick={openLead} onEmail={(l) => { setActiveLead(l); setEmailDialogOpen(true); }} onNotes={(l) => { setActiveLead(l); setNotesDialogOpen(true); }} onAmReassign={handleAmReassign} accountManagers={accountManagers} canReassign={isAdmin} canUnassign={isAdmin} isStaleSection={true} emptyMessage="No stale leads! All leads have been touched within the last 14 days." />
                        </TabsContent>
                    </div>
                </Tabs>
            )}

            <LeadEmailDialog
                isOpen={emailDialogOpen}
                onClose={() => setEmailDialogOpen(false)}
                lead={activeLead}
                onEmailSent={(leadId, timestamp) => {
                    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, lastActivityDate: timestamp, lastContactedDate: timestamp, updatedAt: timestamp } : l));
                }}
            />
            <LeadNotesDialog
                isOpen={notesDialogOpen}
                onClose={() => setNotesDialogOpen(false)}
                lead={activeLead}
                onNoteAdded={(leadId, timestamp) => {
                    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, lastActivityDate: timestamp, updatedAt: timestamp } : l));
                }}
            />
        </div>
    );
}

interface GroupedLeads {
    [status: string]: Lead[];
}

const STATUS_ORDER: { [status: string]: number } = {
    'New': 10,
    'Hot Leads': 20,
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
    'Trialing LocalMile': 62,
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
    onAmReassign,
    accountManagers,
    canReassign,
    canUnassign,
    appointmentColumnHeader,
    taskColumnHeader,
    isPastSection = false,
    isNoShowSection = false,
    isPastTaskSection = false,
    isTodayTaskSection = false,
    isFutureTaskSection = false,
    isCompletedTaskSection = false,
    isStaleSection = false,
    emptyMessage = "No leads in this bucket.",
    statusFilter
}: {
    leads: Lead[],
    viewMode: 'table' | 'accordion' | 'grid' | 'queue',
    sortBy: 'franchisee' | 'companyName' | 'dateLeadEntered' | 'weeklyParcels',
    onCall: (id: string, phone: string) => void,
    onClick: (id: string) => void,
    onEmail: (lead: Lead) => void,
    onNotes: (lead: Lead) => void,
    onAmReassign?: (leadId: string, amName: string) => void,
    accountManagers?: UserProfile[],
    canReassign?: boolean,
    canUnassign?: boolean,
    appointmentColumnHeader?: string,
    taskColumnHeader?: string,
    isPastSection?: boolean,
    isNoShowSection?: boolean,
    isPastTaskSection?: boolean,
    isTodayTaskSection?: boolean,
    isFutureTaskSection?: boolean,
    isCompletedTaskSection?: boolean,
    isStaleSection?: boolean,
    emptyMessage?: string,
    statusFilter?: string
}) {
    if (leads.length === 0) {
        return <div className="text-center p-8 text-muted-foreground bg-white/40 rounded-lg border border-dashed border-slate-200">{emptyMessage}</div>;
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
                const dateA = parseDateString(a.dateLeadEntered)?.getTime() || 0;
                const dateB = parseDateString(b.dateLeadEntered)?.getTime() || 0;
                return dateB - dateA;
            } else if (sortBy === 'weeklyParcels') {
                const valA = parseInt(a.weeklyParcels || a.discoveryData?.weeklyParcels || '0', 10) || 0;
                const valB = parseInt(b.weeklyParcels || b.discoveryData?.weeklyParcels || '0', 10) || 0;
                return valB - valA;
            }
            return 0;
        });
    }, [leads, sortBy]);

    // 2. Group leads by status if not in grid mode
    const groupedLeads = useMemo(() => {
        if (viewMode === 'grid') return {};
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
        if (viewMode === 'grid') return [];
        return Object.keys(groupedLeads).sort((a, b) => getStatusOrder(a) - getStatusOrder(b));
    }, [groupedLeads, viewMode]);

    // 4. Render based on view mode
    if (viewMode === 'grid') {
        return (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {sortedLeads.map(lead => (
                    <LeadCard key={lead.id} lead={lead} onCall={onCall} onClick={() => onClick(lead.id!)} onEmail={() => onEmail(lead)} onNotes={() => onNotes(lead)} onAmReassign={onAmReassign} accountManagers={accountManagers} canReassign={canReassign} canUnassign={canUnassign} isPastSection={isPastSection} isNoShowSection={isNoShowSection} isPastTaskSection={isPastTaskSection} isTodayTaskSection={isTodayTaskSection} isFutureTaskSection={isFutureTaskSection} isCompletedTaskSection={isCompletedTaskSection} isStaleSection={isStaleSection} />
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
                                    <LeadCard key={lead.id} lead={lead} onCall={onCall} onClick={() => onClick(lead.id!)} onEmail={() => onEmail(lead)} onNotes={() => onNotes(lead)} onAmReassign={onAmReassign} accountManagers={accountManagers} canReassign={canReassign} canUnassign={canUnassign} isPastSection={isPastSection} isNoShowSection={isNoShowSection} isPastTaskSection={isPastTaskSection} isTodayTaskSection={isTodayTaskSection} isFutureTaskSection={isFutureTaskSection} isCompletedTaskSection={isCompletedTaskSection} isStaleSection={isStaleSection} />
                                ))}
                            </div>
                        </AccordionContent>
                    </AccordionItem>
                ))}
            </Accordion>
        );
    }

    const isTaskMode = Boolean(taskColumnHeader || isPastTaskSection || isTodayTaskSection || isFutureTaskSection || isCompletedTaskSection);

    // Default: 'table' (List layout)
    return (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
            <Table>
                <TableHeader className="bg-slate-50">
                    <TableRow>
                        <TableHead className="font-bold text-[#095c7b]">{statusFilter === 'LocalMile Opportunity' ? 'Date Registration Sent' : statusFilter === 'LocalMile Pending' ? 'Date LocalMile Accepted' : 'Date Entered'}</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Company & Status</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Assigned AM</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Franchisee</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Weekly Parcels</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Service Option</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">Contact Details</TableHead>
                        <TableHead className="font-bold text-[#095c7b]">{taskColumnHeader || appointmentColumnHeader || "Upcoming Appointment"}</TableHead>
                        <TableHead className="font-bold text-[#095c7b] text-right">Actions</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {sortedLeads.map((lead) => {
                        const primaryContact = getPrimaryContact(lead);
                        const contactName = getLeadContactName(lead);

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

                        const email = lead.customerServiceEmail || primaryContact?.email || '';

                        const now = new Date();

                        const allAppointmentsMap = new Map();
                        lead.appointments?.forEach(a => allAppointmentsMap.set(a.id, a));
                        const allAppointments = Array.from(allAppointmentsMap.values());

                        let upcomingAppointment: any = null;
                        if (isNoShowSection) {
                            upcomingAppointment = allAppointments
                                .filter(a => a.appointmentStatus === 'No Show')
                                .sort((a, b) => {
                                    const dA = parseApptDate(a)?.getTime() || 0;
                                    const dB = parseApptDate(b)?.getTime() || 0;
                                    return dB - dA;
                                })[0];
                        } else if (isPastSection) {
                            upcomingAppointment = allAppointments
                                .filter(a => {
                                    const parsed = parseApptDate(a);
                                    const status = a.appointmentStatus || 'Pending';
                                    return parsed && startOfDay(parsed).getTime() < startOfDay(now).getTime() && status === 'Pending';
                                })
                                .sort((a, b) => {
                                    const dA = parseApptDate(a)?.getTime() || 0;
                                    const dB = parseApptDate(b)?.getTime() || 0;
                                    return dB - dA;
                                })[0];
                        } else {
                            upcomingAppointment = allAppointments
                                .filter(a => {
                                    const parsed = parseApptDate(a);
                                    const status = a.appointmentStatus || 'Pending';
                                    return parsed && startOfDay(parsed).getTime() >= startOfDay(now).getTime() && status === 'Pending';
                                })
                                .sort((a, b) => {
                                    const dA = parseApptDate(a)?.getTime() || 0;
                                    const dB = parseApptDate(b)?.getTime() || 0;
                                    return dA - dB;
                                })[0];
                        }

                        if (!upcomingAppointment && allAppointments.length > 0) {
                            upcomingAppointment = allAppointments[0];
                        }

                        const allTasksMap = new Map();
                        lead.tasks?.forEach(t => allTasksMap.set(t.id, t));
                        const allTasks = Array.from(allTasksMap.values());

                        let relevantTask: any = null;
                        if (isPastTaskSection) {
                            relevantTask = allTasks
                                .filter(t => {
                                    if (t.isCompleted) return false;
                                    const parsed = parseTaskDate(t);
                                    return parsed && startOfDay(parsed).getTime() < startOfDay(now).getTime();
                                })
                                .sort((a, b) => (parseTaskDate(b)?.getTime() || 0) - (parseTaskDate(a)?.getTime() || 0))[0];
                        } else if (isTodayTaskSection) {
                            relevantTask = allTasks
                                .filter(t => {
                                    if (t.isCompleted) return false;
                                    const parsed = parseTaskDate(t);
                                    return parsed && startOfDay(parsed).getTime() === startOfDay(now).getTime();
                                })[0];
                        } else if (isFutureTaskSection) {
                            relevantTask = allTasks
                                .filter(t => {
                                    if (t.isCompleted) return false;
                                    const parsed = parseTaskDate(t);
                                    return parsed && startOfDay(parsed).getTime() > startOfDay(now).getTime();
                                })
                                .sort((a, b) => (parseTaskDate(a)?.getTime() || 0) - (parseTaskDate(b)?.getTime() || 0))[0];
                        } else if (isCompletedTaskSection) {
                            relevantTask = allTasks
                                .filter(t => t.isCompleted)
                                .sort((a, b) => (parseTaskDate(b)?.getTime() || 0) - (parseTaskDate(a)?.getTime() || 0))[0];
                        } else if (allTasks.length > 0) {
                            relevantTask = allTasks.find(t => !t.isCompleted) || allTasks[0];
                        }

                        const currentStatus = lead.customerStatus || lead.status;
                        let rowBgClass = "hover:bg-slate-50/80 transition-colors";
                        if (currentStatus === "LocalMile Opportunity") {
                            rowBgClass = "bg-purple-50/60 hover:bg-purple-100/60 transition-colors";
                        } else if (currentStatus === "LocalMile Pending") {
                            rowBgClass = "bg-amber-50/60 hover:bg-amber-100/60 transition-colors";
                        } else if (currentStatus === "Trialing LocalMile") {
                            rowBgClass = "bg-emerald-50/60 hover:bg-emerald-100/60 transition-colors";
                        }

                        return (
                            <TableRow key={lead.id} className={rowBgClass}>
                                <TableCell className="text-xs text-slate-600 font-medium">
                                    {(() => {
                                        const dateVal = getLeadDisplayDateValue(lead);
                                        const parsed = dateVal ? parseDateString(dateVal) : null;
                                        return parsed ? format(parsed, 'MMM d, yyyy') : (dateVal || '-');
                                    })()}
                                </TableCell>
                                <TableCell className="font-medium">
                                    <div className="flex flex-col gap-1.5">
                                        <span
                                            className="font-bold text-[#095c7b] hover:underline cursor-pointer w-fit"
                                            onClick={() => onClick(lead.id!)}
                                        >
                                            {lead.companyName}
                                        </span>
                                        {/* Primary Status & Urgency Row */}
                                        <div className="flex flex-wrap gap-1.5 items-center">
                                            <Badge variant="outline" className="text-[10px] bg-slate-50 border-slate-200 uppercase font-semibold whitespace-nowrap shrink-0">
                                                {currentStatus}
                                            </Badge>
                                            {!isSignedCustomer(lead) && !isLostCustomerOrLead(lead) && lead.localMileTrialsRemaining !== undefined && lead.localMileTrialsRemaining <= 1 && (
                                                <Badge
                                                    variant="outline"
                                                    className="text-[10px] uppercase shrink-0 whitespace-nowrap border bg-red-50 text-red-700 border-red-200 animate-pulse flex items-center gap-1"
                                                >
                                                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                                    <span>{lead.localMileTrialsRemaining === 0 ? 'Out of Trials' : '1 Trial Left'}</span>
                                                </Badge>
                                            )}
                                            {(() => {
                                                const daysUntouched = getLeadDaysUntouched(lead);
                                                if (daysUntouched >= 14 || isStaleSection) {
                                                    return (
                                                        <Badge
                                                            variant="outline"
                                                            title={`Untouched for ${daysUntouched} days (exceeds 14-day threshold). Log a note, call, email, or status update to refresh.`}
                                                            className="text-[10px] uppercase shrink-0 whitespace-nowrap border bg-orange-100 text-orange-800 border-orange-300 font-bold cursor-help flex items-center gap-1"
                                                        >
                                                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                                            <span>{daysUntouched}d Untouched</span>
                                                        </Badge>
                                                    );
                                                }
                                                return null;
                                            })()}
                                        </div>
                                        {/* Compact Provenance Metadata Row */}
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                            {(() => {
                                                const isTransferred = isLeadTransferred(lead);
                                                const origin = getLeadInitialBucket(lead);
                                                const currentBucketName = formatBucketLabel(lead.bucket || 'account_manager');
                                                return isTransferred ? (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/90 text-amber-900 border border-amber-300 font-semibold text-[10px] whitespace-nowrap"
                                                        title={`Transferred from ${origin} to ${currentBucketName}`}
                                                    >
                                                        <Zap className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                                        <span>{origin}</span>
                                                        <ArrowRight className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden="true" />
                                                        <span>{currentBucketName}</span>
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 bg-slate-100/80 px-1.5 py-0.5 rounded whitespace-nowrap">
                                                        Origin: {origin}
                                                    </span>
                                                );
                                            })()}
                                            {isFranchiseeGeneratedLead(lead) && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold text-[10px] whitespace-nowrap">
                                                    <Store className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                                    Franchisee Lead
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </TableCell>
                                <TableCell className="font-medium text-slate-700">
                                    {canReassign && accountManagers && onAmReassign ? (
                                        <div onClick={(e) => e.stopPropagation()} className="w-[180px]">
                                            <Select
                                                value={lead.accountManagerAssigned || 'unassigned'}
                                                onValueChange={(val) => onAmReassign(lead.id!, val)}
                                            >
                                                <SelectTrigger className="h-8 px-2 text-xs w-full bg-white border-[#095c7b]/20">
                                                    <SelectValue placeholder="Unassigned" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {canUnassign && <SelectItem value="unassigned">Unassigned</SelectItem>}
                                                    {accountManagers.map(am => {
                                                        const name = am.displayName || [am.firstName, am.lastName].filter(Boolean).join(' ') || am.email;
                                                        return <SelectItem key={am.uid} value={name}>{name}</SelectItem>
                                                    })}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    ) : (
                                        <span>{lead.accountManagerAssigned || <span className="text-slate-400 italic text-xs">Unassigned</span>}</span>
                                    )}
                                </TableCell>
                                <TableCell className="font-medium text-slate-700">
                                    {lead.franchisee || <span className="text-slate-400 italic text-xs">Unassigned</span>}
                                </TableCell>
                                <TableCell className="font-medium text-slate-700">
                                    {(lead.weeklyParcels || lead.discoveryData?.weeklyParcels) || <span className="text-slate-400 italic text-xs">-</span>}
                                </TableCell>
                                <TableCell className="font-medium text-slate-700">
                                    {lead.selectedServiceOption ? (
                                        <Badge variant="outline" className="text-[10px] bg-purple-50 border-purple-200 text-purple-700 uppercase font-bold">
                                            {lead.selectedServiceOption.replace('-', ' ')}
                                        </Badge>
                                    ) : (
                                        <span className="text-slate-400 italic text-xs">-</span>
                                    )}
                                </TableCell>
                                <TableCell>
                                    <div className="flex flex-col text-xs gap-1 text-slate-600">
                                        <span className="font-semibold text-slate-800">{contactName}</span>
                                        {uniquePhones.length === 1 && (
                                            <div
                                                className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit"
                                                onClick={() => onCall(lead.id!, uniquePhones[0].phone)}
                                                title="Call Lead"
                                            >
                                                <Phone className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                                                <span>{uniquePhones[0].phone}</span>
                                            </div>
                                        )}
                                        {uniquePhones.length > 1 && (
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <div className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit">
                                                        <Phone className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                                                        <span>{uniquePhones[0].phone} (+{uniquePhones.length - 1} more)</span>
                                                    </div>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="start" onClick={(e) => e.stopPropagation()}>
                                                    {uniquePhones.map((p, idx) => (
                                                        <DropdownMenuItem key={idx} onClick={() => onCall(lead.id!, p.phone)}>
                                                            <Phone className="mr-2 h-4 w-4 text-[#095c7b]" />
                                                            <span className="font-medium mr-1">{p.label}:</span> {p.phone}
                                                        </DropdownMenuItem>
                                                    ))}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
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

                                <TableCell>
                                    {isTaskMode ? (
                                        relevantTask ? (
                                            <div className="flex flex-col gap-0.5 text-xs text-[#095c7b]">
                                                <div className="flex items-center gap-1.5 font-semibold">
                                                    <ListTodo className="h-3.5 w-3.5 shrink-0 text-[#095c7b]" />
                                                    <span className="line-clamp-1">{relevantTask.title}</span>
                                                    {relevantTask.isCompleted && (
                                                        <Badge variant="outline" className="ml-1 text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 uppercase font-semibold shrink-0">
                                                            Done
                                                        </Badge>
                                                    )}
                                                </div>
                                                {relevantTask.dueDate && (
                                                    <span className="text-[11px] text-slate-500 pl-5">
                                                        Due: {(() => {
                                                            const parsed = parseTaskDate(relevantTask);
                                                            return parsed ? format(parsed, 'MMM d, yyyy') : relevantTask.dueDate;
                                                        })()}
                                                    </span>
                                                )}
                                            </div>
                                        ) : (
                                            <span className="text-slate-400 italic text-xs">-</span>
                                        )
                                    ) : upcomingAppointment ? (
                                        <div className="flex items-center gap-1.5 text-xs text-[#095c7b] font-semibold">
                                            <Calendar className="h-3.5 w-3.5 shrink-0" />
                                            <span>
                                                {(() => {
                                                    const parsed = parseApptDate(upcomingAppointment);
                                                    return parsed ? format(parsed, 'MMM d, yyyy h:mm a') : (upcomingAppointment.date || upcomingAppointment.appointmentDate || '-');
                                                })()}
                                            </span>
                                            {upcomingAppointment.appointmentStatus === 'No Show' && (
                                                <Badge variant="outline" className="ml-1 text-[10px] bg-amber-50 text-amber-700 border-amber-200 uppercase font-semibold">
                                                    No Show
                                                </Badge>
                                            )}
                                        </div>
                                    ) : (
                                        <span className="text-slate-400 italic text-xs">-</span>
                                    )}
                                </TableCell>
                                <TableCell className="text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                        {email && (
                                            <Button
                                                size="icon"
                                                variant="outline"
                                                className="h-8 w-8 rounded-full border-[#095c7b]/20 text-[#095c7b] hover:bg-slate-100"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onEmail(lead);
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
                                                onNotes(lead);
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
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}

function LeadCard({
    lead,
    onCall,
    onClick,
    onEmail,
    onNotes,
    onAmReassign,
    accountManagers = [],
    canReassign = false,
    canUnassign = false,
    isPastSection = false,
    isNoShowSection = false,
    isPastTaskSection = false,
    isTodayTaskSection = false,
    isFutureTaskSection = false,
    isCompletedTaskSection = false,
    isStaleSection = false
}: {
    lead: Lead,
    onCall: (id: string, phone: string) => void,
    onClick: () => void,
    onEmail: () => void,
    onNotes: () => void,
    onAmReassign?: (leadId: string, amName: string) => void,
    accountManagers?: UserProfile[],
    canReassign?: boolean,
    canUnassign?: boolean,
    isPastSection?: boolean,
    isNoShowSection?: boolean,
    isPastTaskSection?: boolean,
    isTodayTaskSection?: boolean,
    isFutureTaskSection?: boolean,
    isCompletedTaskSection?: boolean,
    isStaleSection?: boolean
}) {
    const primaryContact = getPrimaryContact(lead);
    const contactName = getLeadContactName(lead);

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
    const fullAddress = [lead.address?.street, lead.address?.city, lead.address?.state, lead.address?.zip].filter(Boolean).join(', ');

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const allAppointmentsMap = new Map();
    lead.appointments?.forEach(a => allAppointmentsMap.set(a.id, a));
    const allAppointments = Array.from(allAppointmentsMap.values());

    let upcomingAppointment: any = null;
    if (isNoShowSection) {
        upcomingAppointment = allAppointments
            .filter(a => a.appointmentStatus === 'No Show')
            .sort((a, b) => {
                const dA = parseApptDate(a)?.getTime() || 0;
                const dB = parseApptDate(b)?.getTime() || 0;
                return dB - dA;
            })[0];
    } else if (isPastSection) {
        upcomingAppointment = allAppointments
            .filter(a => {
                const parsed = parseApptDate(a);
                const status = a.appointmentStatus || 'Pending';
                return parsed && startOfDay(parsed).getTime() < startOfDay(now).getTime() && status === 'Pending';
            })
            .sort((a, b) => {
                const dA = parseApptDate(a)?.getTime() || 0;
                const dB = parseApptDate(b)?.getTime() || 0;
                return dB - dA;
            })[0];
    } else {
        upcomingAppointment = allAppointments
            .filter(a => {
                const parsed = parseApptDate(a);
                const status = a.appointmentStatus || 'Pending';
                return parsed && status === 'Pending';
            })
            .sort((a, b) => {
                const dA = parseApptDate(a)?.getTime() || 0;
                const dB = parseApptDate(b)?.getTime() || 0;
                return dA - dB;
            })[0];
    }

    if (!upcomingAppointment && allAppointments.length > 0) {
        upcomingAppointment = allAppointments[0];
    }

    const isTaskMode = Boolean(isPastTaskSection || isTodayTaskSection || isFutureTaskSection || isCompletedTaskSection);
    const allTasksMap = new Map();
    lead.tasks?.forEach(t => allTasksMap.set(t.id, t));
    const allTasks = Array.from(allTasksMap.values());

    let relevantTask: any = null;
    if (isPastTaskSection) {
        relevantTask = allTasks
            .filter(t => {
                if (t.isCompleted) return false;
                const parsed = parseTaskDate(t);
                return parsed && startOfDay(parsed).getTime() < startOfDay(now).getTime();
            })
            .sort((a, b) => (parseTaskDate(b)?.getTime() || 0) - (parseTaskDate(a)?.getTime() || 0))[0];
    } else if (isTodayTaskSection) {
        relevantTask = allTasks
            .filter(t => {
                if (t.isCompleted) return false;
                const parsed = parseTaskDate(t);
                return parsed && startOfDay(parsed).getTime() === startOfDay(now).getTime();
            })[0];
    } else if (isFutureTaskSection) {
        relevantTask = allTasks
            .filter(t => {
                if (t.isCompleted) return false;
                const parsed = parseTaskDate(t);
                return parsed && startOfDay(parsed).getTime() > startOfDay(now).getTime();
            })
            .sort((a, b) => (parseTaskDate(a)?.getTime() || 0) - (parseTaskDate(b)?.getTime() || 0))[0];
    } else if (isCompletedTaskSection) {
        relevantTask = allTasks
            .filter(t => t.isCompleted)
            .sort((a, b) => (parseTaskDate(b)?.getTime() || 0) - (parseTaskDate(a)?.getTime() || 0))[0];
    } else if (allTasks.length > 0) {
        relevantTask = allTasks.find(t => !t.isCompleted) || allTasks[0];
    }

    return (
        <Card className="hover:shadow-md transition-shadow cursor-pointer border-[#095c7b]/10 group flex flex-col justify-between" onClick={onClick}>
            <CardContent className="p-4 flex-1 flex flex-col">
                <div className="flex justify-between items-start mb-3">
                    <div className="pr-2">
                        <h3 className="font-bold text-[#095c7b] line-clamp-1 group-hover:underline" title={lead.companyName}>
                            {lead.companyName}
                        </h3>
                        <div className="flex flex-wrap gap-1 mt-1.5 items-center">
                            <Badge variant="outline" className="text-[10px] bg-slate-50 border-slate-200 uppercase shrink-0 whitespace-nowrap font-semibold">
                                {currentStatus}
                            </Badge>
                            {!isSignedCustomer(lead) && !isLostCustomerOrLead(lead) && lead.localMileTrialsRemaining !== undefined && lead.localMileTrialsRemaining <= 1 && (
                                <Badge
                                    variant="outline"
                                    className="text-[10px] uppercase shrink-0 whitespace-nowrap border bg-red-50 text-red-700 border-red-200 animate-pulse flex items-center gap-1"
                                >
                                    <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{lead.localMileTrialsRemaining === 0 ? 'Out of Trials' : '1 Trial Left'}</span>
                                </Badge>
                            )}
                            {(() => {
                                const daysUntouched = getLeadDaysUntouched(lead);
                                if (daysUntouched >= 14 || isStaleSection) {
                                    return (
                                        <Badge
                                            variant="outline"
                                            title={`Untouched for ${daysUntouched} days (exceeds 14-day threshold). Log a note, call, email, or status update to refresh.`}
                                            className="text-[10px] uppercase shrink-0 whitespace-nowrap border bg-orange-100 text-orange-800 border-orange-300 font-bold cursor-help flex items-center gap-1"
                                        >
                                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                            <span>{daysUntouched}d Untouched</span>
                                        </Badge>
                                    );
                                }
                                return null;
                            })()}
                            {(lead.weeklyParcels || lead.discoveryData?.weeklyParcels) && (
                                <Badge
                                    variant="outline"
                                    className="text-[10px] bg-sky-50 border-sky-200 text-sky-700 uppercase shrink-0 whitespace-nowrap font-medium flex items-center gap-1"
                                >
                                    <Package className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{lead.weeklyParcels || lead.discoveryData?.weeklyParcels} / wk</span>
                                </Badge>
                            )}
                            {lead.selectedServiceOption && (
                                <Badge
                                    variant="outline"
                                    className="text-[10px] bg-purple-50 border-purple-200 text-purple-700 uppercase shrink-0 whitespace-nowrap font-bold flex items-center gap-1"
                                >
                                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{lead.selectedServiceOption.replace('-', ' ')}</span>
                                </Badge>
                            )}
                            {isFranchiseeGeneratedLead(lead) && (
                                <Badge
                                    variant="outline"
                                    className="text-[10px] uppercase shrink-0 whitespace-nowrap border bg-amber-50 text-amber-700 border-amber-200 font-semibold flex items-center gap-1"
                                >
                                    <Store className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                    <span>Franchisee Lead</span>
                                </Badge>
                            )}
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
                    {lead.accountManagerAssigned && !canReassign && (
                        <div className="flex items-center gap-2">
                            <span className="font-medium text-xs text-slate-400 shrink-0">AM:</span>
                            <span className="line-clamp-1 font-medium">{lead.accountManagerAssigned}</span>
                        </div>
                    )}
                    {canReassign && accountManagers && onAmReassign && (
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                            <span className="font-medium text-xs text-slate-400 shrink-0">AM:</span>
                            <Select
                                value={lead.accountManagerAssigned || 'unassigned'}
                                onValueChange={(val) => onAmReassign(lead.id!, val)}
                            >
                                <SelectTrigger className="h-6 px-2 text-xs w-full bg-white border-[#095c7b]/20">
                                    <SelectValue placeholder="Unassigned" />
                                </SelectTrigger>
                                <SelectContent>
                                    {canUnassign && <SelectItem value="unassigned">Unassigned</SelectItem>}
                                    {accountManagers.map(am => {
                                        const name = am.displayName || [am.firstName, am.lastName].filter(Boolean).join(' ') || am.email;
                                        return <SelectItem key={am.uid} value={name}>{name}</SelectItem>
                                    })}
                                </SelectContent>
                            </Select>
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
                    {lead.dateLeadEntered && (() => {
                        const parsed = parseDateString(lead.dateLeadEntered);
                        return parsed ? (
                            <div className="flex items-center gap-2">
                                <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <span className="text-xs">Entered: {format(parsed, 'MMM d, yyyy')}</span>
                            </div>
                        ) : null;
                    })()}
                    {isTaskMode && relevantTask ? (
                        <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-[#095c7b]/10">
                            <div className="flex items-center gap-2 overflow-hidden">
                                <ListTodo className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                                <div className="flex flex-col text-xs font-semibold text-[#095c7b] truncate">
                                    <span className="truncate" title={relevantTask.title}>{relevantTask.title}</span>
                                    {relevantTask.dueDate && (
                                        <span className="text-[10px] text-slate-500 font-normal">
                                            Due: {(() => {
                                                const parsed = parseTaskDate(relevantTask);
                                                return parsed ? format(parsed, 'MMM d, yyyy') : relevantTask.dueDate;
                                            })()}
                                        </span>
                                    )}
                                </div>
                            </div>
                            {relevantTask.isCompleted ? (
                                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 uppercase font-semibold shrink-0">
                                    Done
                                </Badge>
                            ) : (
                                <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 uppercase font-semibold shrink-0">
                                    Task
                                </Badge>
                            )}
                        </div>
                    ) : upcomingAppointment ? (
                        <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-[#095c7b]/10">
                            <div className="flex items-center gap-2">
                                <Calendar className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                                <span className="text-xs font-semibold text-[#095c7b]">
                                    Appt: {(() => {
                                        const parsed = parseApptDate(upcomingAppointment);
                                        return parsed ? format(parsed, 'MMM d, yyyy h:mm a') : (upcomingAppointment.date || upcomingAppointment.appointmentDate || '-');
                                    })()}
                                </span>
                            </div>
                            {upcomingAppointment.appointmentStatus === 'No Show' && (
                                <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 uppercase font-semibold shrink-0">
                                    No Show
                                </Badge>
                            )}
                        </div>
                    ) : null}
                </div>
            </CardContent>
        </Card>
    );
}
