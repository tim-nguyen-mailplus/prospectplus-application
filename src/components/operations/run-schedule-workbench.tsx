'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Franchisee, Lead, Operator } from '@/lib/types';
import { getAllFranchisees } from '@/services/firebase';
import {
  canManageRunSchedules,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import {
  CustomerScheduleDriftItem,
  CustomerScheduledVisit,
  DailyRunException,
  FranchiseeRunScheduleDoc,
  RecurrenceCadence,
  RUN_DAYS_OF_WEEK,
  RunDayOfWeek,
  RunServiceFlowType,
  RunShiftSlot,
} from '@/lib/run-schedule-types';
import {
  addMinutesToTime24,
  buildDailyRunSchedule,
  buildOnCallCandidateVisits,
  buildVisitPickupAndDropoffStops,
  expandCustomerServicesToVisits,
  formatTime24To12h,
} from '@/lib/run-schedule-engine';
import {
  deleteScheduledVisit,
  fetchFranchiseeRunSchedule,
  saveFranchiseeRunSchedule,
  syncFranchiseeScheduleFromServices,
} from '@/services/run-schedule-service';
import { RunScheduleMap } from '@/components/operations/run-schedule-map';
import { FranchiseeSwitcher } from '@/components/franchisee-switcher';
import { AccessDenied } from '@/components/access-denied';
import { FullScreenLoader } from '@/components/ui/loader';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CalendarClock,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  Truck,
  Users,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Building2,
  CalendarDays,
  Ban,
  Map as MapIcon,
  Columns,
  List,
  HelpCircle,
  Check,
  ChevronUp,
  ChevronDown,
  ArrowRight,
  Landmark,
  Mailbox,
} from 'lucide-react';

const AM_QUICK_TIMES = ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00'];
const PM_QUICK_TIMES = ['13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30'];

function getCurrentWeekday(): RunDayOfWeek {
  const dayIndex = new Date().getDay(); // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
  const map: Record<number, RunDayOfWeek> = {
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
  };
  return map[dayIndex] || 'Mon';
}

export function RunScheduleWorkbench() {
  const { userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const exportAccess = useExportAccess('run_schedules', 'Run Schedules');
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const isFranchisee =
    isFranchiseeRole(userProfile) &&
    !isSuperAdmin &&
    !['admin', 'superadmin', 'operations', 'operations manager'].includes(
      String(userProfile?.activeRole || '')
        .toLowerCase()
        .trim()
    );
  const { canView } = usePermissions();
  const hasAccess = canView('runSchedules');

  // Franchisee & Workbench Staged Filter State
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [franchiseeSearch, setFranchiseeSearch] = useState<string>('');
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    setDraftFilters,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    selectedFranchiseeName: '',
    selectedFranchiseeId: '',
    selectedDay: getCurrentWeekday(),
    selectedShift: 'ALL' as RunShiftSlot | 'ALL',
    selectedOperatorId: 'ALL',
    searchQuery: '',
    selectedDateStr: new Date().toISOString().slice(0, 10),
  });
  const {
    selectedFranchiseeName,
    selectedFranchiseeId,
    selectedDay,
    selectedShift,
    selectedOperatorId,
    searchQuery,
    selectedDateStr,
  } = appliedFilters;

  // Schedule & customer state
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const [scheduleDoc, setScheduleDoc] = useState<FranchiseeRunScheduleDoc | null>(null);
  const [visits, setVisits] = useState<CustomerScheduledVisit[]>([]);
  const [exceptions, setExceptions] = useState<DailyRunException[]>([]);
  const [customers, setCustomers] = useState<Array<Lead & { id: string; companyName: string }>>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [driftItems, setDriftItems] = useState<CustomerScheduleDriftItem[]>([]);

  // Workbench view state
  const [activeTab, setActiveTab] = useState<string>('daily');
  const [dailyLayoutMode, setDailyLayoutMode] = useState<'split' | 'list' | 'map'>('split');
  const [expandAllRouteStops, setExpandAllRouteStops] = useState<boolean>(true);
  const [expandAllStopDetails, setExpandAllStopDetails] = useState<boolean>(false);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(false);
  const [showOnCallDrawer, setShowOnCallDrawer] = useState<boolean>(false);
  const [collapseAmGroup, setCollapseAmGroup] = useState<boolean>(false);
  const [collapsePmGroup, setCollapsePmGroup] = useState<boolean>(false);

  // Add / Edit Customer Visit Modal State
  const [isAddVisitOpen, setIsAddVisitOpen] = useState<boolean>(false);
  const [editingVisit, setEditingVisit] = useState<CustomerScheduledVisit | null>(null);
  const [modalCustomerId, setModalCustomerId] = useState<string>('');
  const [modalShift, setModalShift] = useState<RunShiftSlot>('AM');
  const [modalFlowType, setModalFlowType] = useState<RunServiceFlowType>('AMPO');
  const [modalTime, setModalTime] = useState<string>('09:00');
  const [modalPickupName, setModalPickupName] = useState<string>('');
  const [modalPickupTime, setModalPickupTime] = useState<string>('08:30');
  const [modalDropoffName, setModalDropoffName] = useState<string>('');
  const [modalDropoffTime, setModalDropoffTime] = useState<string>('09:00');
  const [modalDuration, setModalDuration] = useState<number>(10);
  const [modalDays, setModalDays] = useState<RunDayOfWeek[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [modalCadence, setModalCadence] = useState<RecurrenceCadence>('weekly');
  const [modalOperatorId, setModalOperatorId] = useState<string>('UNASSIGNED');
  const [modalServicesText, setModalServicesText] = useState<string>('AMPO');
  const [modalAccessNotes, setModalAccessNotes] = useState<string>('');

  // Initialize Franchisee list and default selection
  useEffect(() => {
    if (!userProfile || !hasAccess) return;

    async function initFranchisees() {
      const queryFran = searchParams.get('franchisee')?.trim() || '';

      if (isFranchisee) {
        const activeId = String(
          userProfile?.activeFranchiseeId ||
            userProfile?.franchiseeId ||
            userProfile?.franchiseeInternalId ||
            ''
        ).trim();
        const linked = userProfile?.linkedFranchisees || [];
        const matchedLinked = linked.find((f) => f.franchiseeId === activeId);
        const franName =
          matchedLinked?.franchiseeName || userProfile?.franchisee || '';

        applyFilters((prev) => ({
          ...prev,
          selectedFranchiseeId: activeId,
          selectedFranchiseeName: franName,
        }));
        return;
      }

      // Internal Operations / Admin / SuperAdmin: load all franchisees
      try {
        const list = await getAllFranchisees();
        setAllFranchisees(list);

        if (queryFran) {
          const found = list.find(
            (f) =>
              f.name?.toLowerCase() === queryFran.toLowerCase() ||
              String(f.internalId) === queryFran ||
              f.id === queryFran
          );
          if (found) {
            applyFilters((prev) => ({
              ...prev,
              selectedFranchiseeName: found.name,
              selectedFranchiseeId: String(found.internalId || found.id),
            }));
            return;
          }
          applyFilters((prev) => ({
            ...prev,
            selectedFranchiseeName: queryFran,
          }));
          return;
        }

        if (list.length > 0 && !selectedFranchiseeName) {
          applyFilters((prev) => ({
            ...prev,
            selectedFranchiseeName: list[0].name,
            selectedFranchiseeId: String(list[0].internalId || list[0].id),
          }));
        }
      } catch (err) {
        console.error('Failed to load franchisees:', err);
      }
    }

    initFranchisees();
  }, [
    userProfile,
    hasAccess,
    isFranchisee,
    searchParams,
    userProfile?.activeFranchiseeId,
  ]);

  // Load Run Schedule for selected franchisee
  const loadFranchiseeSchedule = useCallback(async () => {
    if (!userProfile || !hasAccess) return;
    if (!selectedFranchiseeName && !selectedFranchiseeId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await fetchFranchiseeRunSchedule({
        franchiseeId: selectedFranchiseeId,
        franchiseeName: selectedFranchiseeName,
        uid: userProfile.uid,
      });

      setScheduleDoc(res.scheduleDoc);
      setVisits(res.scheduleDoc?.visits || []);
      setExceptions(res.scheduleDoc?.exceptions || []);
      setCustomers(res.customers || []);
      setOperators(res.operators || []);
      setDriftItems(res.driftItems || []);
      setHasUnsavedChanges(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error Loading Run Schedule',
        description: err.message || 'Could not load franchisee run schedule.',
      });
    } finally {
      setLoading(false);
    }
  }, [
    userProfile,
    hasAccess,
    selectedFranchiseeId,
    selectedFranchiseeName,
    toast,
  ]);

  useEffect(() => {
    loadFranchiseeSchedule();
  }, [loadFranchiseeSchedule]);

  // Compute daily chronological run stops for selectedDay
  const dailyStops = useMemo(() => {
    return buildDailyRunSchedule(
      visits,
      selectedDay,
      {
        shift: selectedShift,
        operatorId: selectedOperatorId,
        searchQuery,
        dateStr: selectedDateStr,
        expandLegStops: expandAllRouteStops,
      },
      exceptions
    );
  }, [
    visits,
    selectedDay,
    selectedShift,
    selectedOperatorId,
    searchQuery,
    selectedDateStr,
    expandAllRouteStops,
    exceptions,
  ]);

  // Count stops per weekday
  const stopCountsByDay = useMemo(() => {
    const counts: Record<RunDayOfWeek, { total: number; am: number; pm: number }> = {
      Mon: { total: 0, am: 0, pm: 0 },
      Tue: { total: 0, am: 0, pm: 0 },
      Wed: { total: 0, am: 0, pm: 0 },
      Thu: { total: 0, am: 0, pm: 0 },
      Fri: { total: 0, am: 0, pm: 0 },
    };
    for (const v of visits) {
      if (!v.isActive) continue;
      for (const d of v.activeDays) {
        if (counts[d]) {
          counts[d].total += 1;
          if (v.shift === 'AM') counts[d].am += 1;
          else counts[d].pm += 1;
        }
      }
    }
    return counts;
  }, [visits]);

  // Ad-hoc / On-Call visit candidates (combines saved adhoc visits and customers with adhoc services)
  const onCallVisits = useMemo(() => {
    const all = buildOnCallCandidateVisits(customers, visits);
    const q = searchQuery.trim().toLowerCase();
    return all.filter((v) => {
      if (selectedShift !== 'ALL' && v.shift !== selectedShift) return false;
      if (q) {
        const hay = `${v.companyName} ${v.address?.street || ''} ${v.address?.city || ''} ${v.servicesPerformed.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [customers, visits, selectedShift, searchQuery]);

  // Group visits by customer for the Weekly Customer Matrix (including On-Call candidates)
  const weeklyCustomerRows = useMemo(() => {
    const byCustomer = new Map<
      string,
      {
        customerId: string;
        companyName: string;
        addressStr: string;
        operatorName?: string;
        visits: CustomerScheduledVisit[];
      }
    >();

    const q = searchQuery.trim().toLowerCase();
    const combinedVisits = [...visits];
    for (const oc of onCallVisits) {
      if (!combinedVisits.some((v) => v.id === oc.id)) {
        combinedVisits.push(oc);
      }
    }

    for (const v of combinedVisits) {
      if (!v.isActive) continue;
      if (selectedShift !== 'ALL' && v.shift !== selectedShift) continue;
      if (selectedOperatorId !== 'ALL') {
        if (selectedOperatorId === 'UNASSIGNED' && v.operatorId) continue;
        if (selectedOperatorId !== 'UNASSIGNED' && v.operatorId !== selectedOperatorId) continue;
      }

      const addrStr = [v.address?.street, v.address?.city, v.address?.zip]
        .filter(Boolean)
        .join(', ');

      if (q) {
        const hay = `${v.companyName} ${addrStr} ${v.servicesPerformed.join(' ')} ${
          v.operatorName || ''
        }`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const existing = byCustomer.get(v.customerId);
      if (existing) {
        existing.visits.push(v);
      } else {
        byCustomer.set(v.customerId, {
          customerId: v.customerId,
          companyName: v.companyName,
          addressStr: addrStr,
          operatorName: v.operatorName,
          visits: [v],
        });
      }
    }

    return Array.from(byCustomer.values()).sort((a, b) =>
      a.companyName.localeCompare(b.companyName)
    );
  }, [visits, onCallVisits, selectedShift, selectedOperatorId, searchQuery]);

  // Ad-hoc customers pool
  const adhocCustomers = useMemo(() => {
    return customers.filter((c) => {
      const svcs = Array.isArray(c.services) ? c.services : [];
      return svcs.some((s) => {
        const f = Array.isArray(s.frequency)
          ? s.frequency.join(' ').toLowerCase()
          : String(s.frequency || '').toLowerCase();
        return f.includes('adhoc') || f.includes('ad-hoc') || f.includes('on call');
      });
    });
  }, [customers]);

  // Filtered franchisees for selector
  const filteredFranchiseeOptions = useMemo(() => {
    const q = franchiseeSearch.trim().toLowerCase();
    if (!q) return allFranchisees;
    return allFranchisees.filter(
      (f) =>
        (f.name || '').toLowerCase().includes(q) ||
        String(f.internalId || '').toLowerCase().includes(q)
    );
  }, [allFranchisees, franchiseeSearch]);

  if (!authLoading && userProfile && !hasAccess) {
    return <AccessDenied customPageName="Customer Run Schedules" />;
  }

  // Handlers
  const handleSyncAllFromServices = async (specificCustomerIds?: string[]) => {
    setSyncing(true);
    try {
      const res = await syncFranchiseeScheduleFromServices({
        franchiseeId: selectedFranchiseeId,
        franchiseeName: selectedFranchiseeName,
        customerIds: specificCustomerIds,
        uid: userProfile?.uid,
      });
      setScheduleDoc(res.scheduleDoc);
      setVisits(res.scheduleDoc.visits || []);
      setDriftItems(res.driftItems || []);
      setHasUnsavedChanges(false);
      toast({
        title: 'Customers Loaded Into Schedule',
        description: res.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Sync Failed',
        description: err.message || 'Could not sync run schedules from services.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveAllChanges = async () => {
    setSaving(true);
    try {
      const res = await saveFranchiseeRunSchedule({
        franchiseeId: selectedFranchiseeId,
        franchiseeName: selectedFranchiseeName,
        visits,
        exceptions,
        defaultAmStartTime: scheduleDoc?.defaultAmStartTime || '08:30',
        defaultPmStartTime: scheduleDoc?.defaultPmStartTime || '15:00',
        defaultStopDurationMinutes: scheduleDoc?.defaultStopDurationMinutes || 10,
        uid: userProfile?.uid,
      });
      setScheduleDoc(res.scheduleDoc);
      setVisits(res.scheduleDoc.visits || []);
      setHasUnsavedChanges(false);
      toast({
        title: 'Run Schedule Saved',
        description: `Your customer run schedule for ${selectedFranchiseeName} has been saved.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Could not save franchisee run schedule.',
      });
    } finally {
      setSaving(false);
    }
  };

  const normalizeParentVisitId = (rawId: string) =>
    rawId.replace(/_(PICKUP|DROPOFF)$/, '');

  const handleInlineTimeChange = (visitId: string, newTime: string) => {
    const baseId = normalizeParentVisitId(visitId);
    const isPickupLeg = visitId.endsWith('_PICKUP');
    const isDropoffLeg = visitId.endsWith('_DROPOFF');

    // If this is a consolidated Post Office or Bank stop in dailyStops, update all related customer visits at once
    const matchedDailyStop = dailyStops.find((s) => s.id === visitId);
    const targetIds = new Set<string>(
      matchedDailyStop?.relatedVisitIds && matchedDailyStop.relatedVisitIds.length > 0
        ? matchedDailyStop.relatedVisitIds
        : [baseId]
    );

    setVisits((prev) =>
      prev.map((v) => {
        if (!targetIds.has(v.id)) return v;
        const cust = customers.find((c) => c.id === v.customerId);
        const defaults = buildVisitPickupAndDropoffStops(v, cust);

        if (isPickupLeg && defaults.pickupStop.locationType !== 'customer') {
          return {
            ...v,
            pickupStop: {
              ...(v.pickupStop || defaults.pickupStop),
              scheduledTime: newTime,
            },
          };
        }
        if (isDropoffLeg && defaults.dropoffStop.locationType !== 'customer') {
          return {
            ...v,
            dropoffStop: {
              ...(v.dropoffStop || defaults.dropoffStop),
              scheduledTime: newTime,
            },
          };
        }

        const updated: CustomerScheduledVisit = {
          ...v,
          scheduledTime: newTime,
          timeWindowEnd: addMinutesToTime24(newTime, v.estimatedDurationMinutes || 10),
          pickupStop: undefined,
          dropoffStop: undefined,
        };
        const rebuilt = buildVisitPickupAndDropoffStops(updated, cust);
        updated.serviceFlowType = rebuilt.serviceFlowType;
        updated.pickupStop = rebuilt.pickupStop;
        updated.dropoffStop = rebuilt.dropoffStop;
        return updated;
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleInlineFacilityNameChange = (
    stop: (typeof dailyStops)[number],
    newFacilityName: string
  ) => {
    const baseId = normalizeParentVisitId(stop.id);
    const isPickupLeg = stop.id.endsWith('_PICKUP') || stop.stopRole === 'pickup';
    const targetIds = new Set<string>(
      stop.relatedVisitIds && stop.relatedVisitIds.length > 0
        ? stop.relatedVisitIds
        : [baseId]
    );

    setVisits((prev) =>
      prev.map((v) => {
        if (!targetIds.has(v.id)) return v;
        const cust = customers.find((c) => c.id === v.customerId);
        const defaults = buildVisitPickupAndDropoffStops(v, cust);
        if (isPickupLeg && defaults.pickupStop.locationType !== 'customer') {
          return {
            ...v,
            pickupStop: {
              ...(v.pickupStop || defaults.pickupStop),
              locationName: newFacilityName,
            },
          };
        }
        return {
          ...v,
          dropoffStop: {
            ...(v.dropoffStop || defaults.dropoffStop),
            locationName: newFacilityName,
          },
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleInlineShiftToggle = (visitId: string) => {
    setVisits((prev) =>
      prev.map((v) => {
        if (v.id !== visitId) return v;
        const nextShift: RunShiftSlot = v.shift === 'AM' ? 'PM' : 'AM';
        const nextTime =
          nextShift === 'PM' && v.scheduledTime < '12:00'
            ? '15:30'
            : nextShift === 'AM' && v.scheduledTime >= '12:00'
            ? '09:00'
            : v.scheduledTime;
        return {
          ...v,
          shift: nextShift,
          scheduledTime: nextTime,
          timeWindowEnd: addMinutesToTime24(nextTime, v.estimatedDurationMinutes || 10),
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleInlineDayToggle = (visitId: string, day: RunDayOfWeek) => {
    setVisits((prev) =>
      prev.map((v) => {
        if (v.id !== visitId) return v;
        const has = v.activeDays.includes(day);
        const nextDays = has
          ? v.activeDays.filter((d) => d !== day)
          : RUN_DAYS_OF_WEEK.filter((d) => v.activeDays.includes(d) || d === day);
        return {
          ...v,
          activeDays: nextDays,
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleInlineOperatorChange = (visitId: string, opId: string) => {
    const op = operators.find((o) => o.internalId === opId);
    const opName = op
      ? `${op.givenNames || ''} ${op.surname || ''}`.trim()
      : undefined;
    setVisits((prev) =>
      prev.map((v) =>
        v.id === visitId
          ? {
              ...v,
              operatorId: opId === 'UNASSIGNED' ? undefined : opId,
              operatorName: opId === 'UNASSIGNED' ? undefined : opName,
            }
          : v
      )
    );
    setHasUnsavedChanges(true);
  };

  const handleNudgeStopOrder = (stopIndex: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? stopIndex - 1 : stopIndex + 1;
    if (targetIndex < 0 || targetIndex >= dailyStops.length) return;

    const currentStop = dailyStops[stopIndex];
    const neighborStop = dailyStops[targetIndex];

    let nextCurrentTime = neighborStop.scheduledTime;
    let nextNeighborTime = currentStop.scheduledTime;

    if (nextCurrentTime === nextNeighborTime) {
      if (direction === 'up') {
        nextCurrentTime = addMinutesToTime24(neighborStop.scheduledTime, -5);
      } else {
        nextCurrentTime = addMinutesToTime24(neighborStop.scheduledTime, 5);
      }
    }

    setVisits((prev) =>
      prev.map((v) => {
        if (v.id === currentStop.id) {
          return {
            ...v,
            scheduledTime: nextCurrentTime,
            timeWindowEnd: addMinutesToTime24(nextCurrentTime, v.estimatedDurationMinutes || 10),
            sequenceOrder: targetIndex,
          };
        }
        if (v.id === neighborStop.id) {
          return {
            ...v,
            scheduledTime: nextNeighborTime,
            timeWindowEnd: addMinutesToTime24(nextNeighborTime, v.estimatedDurationMinutes || 10),
            sequenceOrder: stopIndex,
          };
        }
        return v;
      })
    );
    setHasUnsavedChanges(true);
  };

  const handleToggleSkipToday = (visit: CustomerScheduledVisit) => {
    setExceptions((prev) => {
      const existingIdx = prev.findIndex(
        (ex) => ex.visitId === visit.id && ex.date === selectedDateStr
      );
      if (existingIdx >= 0) {
        const current = prev[existingIdx];
        if (current.type === 'skip') {
          return prev.filter((_, idx) => idx !== existingIdx);
        }
      }
      return [
        ...prev,
        {
          id: `ex_${visit.id}_${selectedDateStr}`,
          date: selectedDateStr,
          visitId: visit.id,
          customerId: visit.customerId,
          type: 'skip',
          reason: 'Skipped for today',
          createdAt: new Date().toISOString(),
        },
      ];
    });
    setHasUnsavedChanges(true);
  };

  // Add or remove an On-Call / Ad-Hoc customer visit on today's run (selectedDateStr)
  const handleToggleOnCallToday = (visit: CustomerScheduledVisit) => {
    // Ensure the visit exists in the visits array
    setVisits((prev) => {
      if (prev.some((v) => v.id === visit.id)) return prev;
      return [...prev, { ...visit, isActive: true, updatedAt: new Date().toISOString() }];
    });

    const isAlreadyAddedToday = exceptions.some(
      (ex) =>
        ex.visitId === visit.id &&
        ex.date === selectedDateStr &&
        ex.type === 'extra_adhoc'
    );

    setExceptions((prev) => {
      if (isAlreadyAddedToday) {
        return prev.filter(
          (ex) => !(ex.visitId === visit.id && ex.date === selectedDateStr)
        );
      }
      const filtered = prev.filter(
        (ex) => !(ex.visitId === visit.id && ex.date === selectedDateStr)
      );
      return [
        ...filtered,
        {
          id: `ex_adhoc_${visit.id}_${selectedDateStr}`,
          date: selectedDateStr,
          visitId: visit.id,
          customerId: visit.customerId,
          type: 'extra_adhoc',
          overrideTime: visit.scheduledTime,
          overrideShift: visit.shift,
          reason: `Ad-Hoc pickup scheduled for ${selectedDay} (${selectedDateStr})`,
          createdAt: new Date().toISOString(),
        },
      ];
    });

    setHasUnsavedChanges(true);
    setSelectedStopId(visit.id);
    toast({
      title: isAlreadyAddedToday
        ? `Removed from ${selectedDay}'s Run`
        : `Added to ${selectedDay}'s Run (${formatTime24To12h(visit.scheduledTime)})`,
      description: isAlreadyAddedToday
        ? `${visit.companyName} removed from ${selectedDay} (${selectedDateStr}).`
        : `${visit.companyName} is now on your ${selectedDay} run list and map. Remember to click Save Changes.`,
    });
  };

  // Convert or update an On-Call / Ad-Hoc customer's regular recurring days
  const handleUpdateOnCallVisitDays = (
    visit: CustomerScheduledVisit,
    nextDays: RunDayOfWeek[]
  ) => {
    const ordered = RUN_DAYS_OF_WEEK.filter((d) => nextDays.includes(d));
    setVisits((prev) => {
      const exists = prev.some((v) => v.id === visit.id);
      if (exists) {
        return prev.map((v) =>
          v.id === visit.id
            ? {
                ...v,
                activeDays: ordered,
                cadence: ordered.length > 0 ? 'weekly' : 'adhoc',
                updatedAt: new Date().toISOString(),
              }
            : v
        );
      }
      return [
        ...prev,
        {
          ...visit,
          activeDays: ordered,
          cadence: ordered.length > 0 ? 'weekly' : 'adhoc',
          isActive: true,
          updatedAt: new Date().toISOString(),
        },
      ];
    });
    setHasUnsavedChanges(true);
  };

  // Update the usual time for an On-Call / Ad-Hoc customer visit
  const handleUpdateOnCallVisitTime = (
    visit: CustomerScheduledVisit,
    newTime24: string
  ) => {
    setVisits((prev) => {
      const exists = prev.some((v) => v.id === visit.id);
      if (exists) {
        return prev.map((v) =>
          v.id === visit.id
            ? {
                ...v,
                scheduledTime: newTime24,
                timeWindowEnd: addMinutesToTime24(
                  newTime24,
                  v.estimatedDurationMinutes || 10
                ),
                updatedAt: new Date().toISOString(),
              }
            : v
        );
      }
      return [
        ...prev,
        {
          ...visit,
          scheduledTime: newTime24,
          timeWindowEnd: addMinutesToTime24(
            newTime24,
            visit.estimatedDurationMinutes || 10
          ),
          isActive: true,
          updatedAt: new Date().toISOString(),
        },
      ];
    });
    setHasUnsavedChanges(true);
  };

  const handleOpenAddModal = (
    prefillCustomer?: Lead & { id: string; companyName: string },
    existingToEdit?: CustomerScheduledVisit
  ) => {
    if (existingToEdit) {
      const baseId = normalizeParentVisitId(existingToEdit.id);
      const original = visits.find((v) => v.id === baseId) || existingToEdit;
      const cust = customers.find((c) => c.id === original.customerId);
      const endpoints = buildVisitPickupAndDropoffStops(original, cust);

      setEditingVisit(original);
      setModalCustomerId(original.customerId);
      setModalShift(original.shift);
      setModalFlowType(endpoints.serviceFlowType);
      setModalTime(original.scheduledTime || '09:00');
      setModalPickupName(endpoints.pickupStop.locationName);
      setModalPickupTime(endpoints.pickupStop.scheduledTime || '08:30');
      setModalDropoffName(endpoints.dropoffStop.locationName);
      setModalDropoffTime(endpoints.dropoffStop.scheduledTime || '09:00');
      setModalDuration(original.estimatedDurationMinutes || 10);
      setModalDays(original.activeDays);
      setModalCadence(original.cadence);
      setModalOperatorId(original.operatorId || 'UNASSIGNED');
      setModalServicesText(original.servicesPerformed.join(', '));
      setModalAccessNotes(original.accessNotes || '');
    } else {
      setEditingVisit(null);
      const targetCust = prefillCustomer || customers[0];
      setModalCustomerId(targetCust?.id || '');
      const expanded = targetCust ? expandCustomerServicesToVisits(targetCust) : [];
      const firstSlot = expanded[0];
      const endpoints = buildVisitPickupAndDropoffStops(
        firstSlot || {
          shift: 'AM',
          serviceFlowType: 'AMPO',
          scheduledTime: '09:00',
          companyName: targetCust?.companyName || 'Customer',
        },
        targetCust
      );

      setModalShift(firstSlot?.shift || 'AM');
      setModalFlowType(endpoints.serviceFlowType);
      setModalTime(firstSlot?.scheduledTime || '09:00');
      setModalPickupName(endpoints.pickupStop.locationName);
      setModalPickupTime(endpoints.pickupStop.scheduledTime || '08:30');
      setModalDropoffName(endpoints.dropoffStop.locationName);
      setModalDropoffTime(endpoints.dropoffStop.scheduledTime || '09:00');
      setModalDuration(10);
      setModalDays(
        firstSlot && firstSlot.activeDays.length > 0
          ? firstSlot.activeDays
          : [selectedDay]
      );
      setModalCadence(firstSlot?.cadence || 'weekly');
      setModalOperatorId(operators[0]?.internalId || 'UNASSIGNED');
      setModalServicesText(
        firstSlot?.servicesPerformed.join(', ') || 'AMPO'
      );
      setModalAccessNotes(targetCust?.runSchedule?.accessNotes || '');
    }
    setIsAddVisitOpen(true);
  };

  const handleSaveModalVisit = () => {
    const cust = customers.find((c) => c.id === modalCustomerId);
    const op = operators.find((o) => o.internalId === modalOperatorId);
    const opName = op
      ? `${op.givenNames || ''} ${op.surname || ''}`.trim()
      : undefined;

    const servicesList = modalServicesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const draftVisit: CustomerScheduledVisit = {
      id:
        editingVisit?.id ||
        `visit_${modalCustomerId}_${modalFlowType}_${Date.now()}`,
      customerId: modalCustomerId || editingVisit?.customerId || `custom_${Date.now()}`,
      customerEntityId: cust?.customerEntityId || editingVisit?.customerEntityId,
      companyName: cust?.companyName || editingVisit?.companyName || 'Customer',
      franchiseeId: selectedFranchiseeId || 'unassigned',
      franchiseeName: selectedFranchiseeName || 'Franchise',
      shift: modalShift,
      serviceFlowType: modalFlowType,
      scheduledTime: modalTime,
      timeWindowEnd: addMinutesToTime24(modalTime, modalDuration),
      estimatedDurationMinutes: modalDuration,
      activeDays: modalDays,
      cadence: modalCadence,
      servicesPerformed:
        servicesList.length > 0
          ? servicesList
          : [
              modalFlowType === 'BANKING'
                ? 'EB'
                : modalFlowType === 'PMPO'
                ? 'PMPO'
                : 'AMPO',
            ],
      operatorId: modalOperatorId !== 'UNASSIGNED' ? modalOperatorId : undefined,
      operatorName: modalOperatorId !== 'UNASSIGNED' ? opName : undefined,
      address: cust?.address
        ? {
            address1: cust.address.address1,
            street: cust.address.street || '',
            city: cust.address.city || '',
            state: cust.address.state || '',
            zip: cust.address.zip || '',
            lat: cust.latitude,
            lng: cust.longitude,
          }
        : editingVisit?.address,
      contactPhone: cust?.customerPhone || editingVisit?.contactPhone,
      accessNotes: modalAccessNotes.trim() || undefined,
      isActive: true,
      updatedAt: new Date().toISOString(),
    };

    const defaults = buildVisitPickupAndDropoffStops(draftVisit, cust);
    draftVisit.pickupStop = {
      ...defaults.pickupStop,
      locationName: modalPickupName.trim() || defaults.pickupStop.locationName,
      scheduledTime: modalPickupTime || defaults.pickupStop.scheduledTime,
    };
    draftVisit.dropoffStop = {
      ...defaults.dropoffStop,
      locationName: modalDropoffName.trim() || defaults.dropoffStop.locationName,
      scheduledTime: modalDropoffTime || defaults.dropoffStop.scheduledTime,
    };

    setVisits((prev) => {
      const idx = prev.findIndex((v) => v.id === draftVisit.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = draftVisit;
        return copy;
      }
      return [...prev, draftVisit];
    });
    setHasUnsavedChanges(true);
    setIsAddVisitOpen(false);
  };

  const handleRemoveVisit = async (visitId: string, customerId?: string) => {
    const baseId = normalizeParentVisitId(visitId);
    setVisits((prev) => prev.filter((v) => v.id !== baseId));
    setHasUnsavedChanges(true);
    try {
      await deleteScheduledVisit({
        visitId: baseId,
        customerId,
        franchiseeId: selectedFranchiseeId,
        franchiseeName: selectedFranchiseeName,
        uid: userProfile?.uid,
      });
    } catch {
      // Handled when user saves or next refresh
    }
  };

  const handleExportCsv = () => {
    const grant = exportAccess.getApprovedGrant('Run Schedule CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Run Schedule CSV', 'Run Schedule');
      return;
    }
    const headers = [
      'Day',
      'Stop #',
      'Customer Visit Time',
      'Shift',
      'Service Flow',
      'Customer Name',
      'Customer ID',
      '1. Pickup Stop',
      '1. Pickup Time',
      '2. Delivery / Dropoff Stop',
      '2. Delivery / Dropoff Time',
      'Services Performed',
      'Recurring Days',
      'Cadence',
      'Assigned Operator',
      'Address',
      'Phone',
      'Access Notes',
    ];

    const rows = dailyStops.map((stop) => {
      const addr = [
        stop.address?.address1,
        stop.address?.street,
        stop.address?.city,
        stop.address?.state,
        stop.address?.zip,
      ]
        .filter(Boolean)
        .join(' ');
      return [
        selectedDay,
        String(stop.stopNumber),
        formatTime24To12h(stop.effectiveTime),
        stop.effectiveShift,
        stop.serviceFlowType || stop.effectiveShift,
        `"${(stop.companyName || '').replace(/"/g, '""')}"`,
        stop.customerEntityId || stop.customerId,
        `"${(stop.pickupStop?.locationName || '').replace(/"/g, '""')}"`,
        formatTime24To12h(stop.pickupStop?.scheduledTime),
        `"${(stop.dropoffStop?.locationName || '').replace(/"/g, '""')}"`,
        formatTime24To12h(stop.dropoffStop?.scheduledTime),
        `"${(stop.servicesPerformed || []).join(', ')}"`,
        `"${(stop.activeDays || []).join(', ')}"`,
        stop.cadence,
        `"${stop.effectiveOperatorName || 'Primary Operator'}"`,
        `"${addr.replace(/"/g, '""')}"`,
        `"${stop.contactPhone || ''}"`,
        `"${(stop.accessNotes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `run-schedule-${(selectedFranchiseeName || 'franchise')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${selectedDay.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const uniqueScheduledCustomerCount = useMemo(
    () => new Set(visits.filter((v) => v.isActive).map((v) => v.customerId)).size,
    [visits]
  );

  const quickTimePresets = modalShift === 'AM' ? AM_QUICK_TIMES : PM_QUICK_TIMES;

  // Group daily stops into Morning (AM) and Afternoon (PM) runs for collapsible accordion sections
  const amDailyStops = useMemo(
    () => dailyStops.filter((s) => s.effectiveShift === 'AM'),
    [dailyStops]
  );
  const pmDailyStops = useMemo(
    () => dailyStops.filter((s) => s.effectiveShift === 'PM'),
    [dailyStops]
  );

  // Format active days concisely for the 1-line compact stop strip
  const formatCompactDays = (days: RunDayOfWeek[]) => {
    if (days.length === 5) return 'Mon–Fri';
    if (days.length === 0) return 'Ad-Hoc';
    return days.map((d) => d.slice(0, 2)).join(' ');
  };

  // Render a single stop item as a Compact 1-Line Timeline Row with Click-to-Expand inline editor
  const renderCompactStopRow = (stop: (typeof dailyStops)[number], globalIdx: number) => {
    const isSelected = selectedStopId === stop.id;
    const isExpanded = isSelected || expandAllStopDetails;
    const isSharedFacilityStop =
      stop.stopRole !== 'combined' &&
      (stop.stopLocationType === 'post_office' || stop.stopLocationType === 'bank');
    const relatedCustomers = stop.relatedCompanyNames || [];

    return (
      <div
        key={stop.id}
        onClick={() => setSelectedStopId(isSelected ? null : stop.id)}
        className={`border-b border-slate-100 transition-all cursor-pointer ${
          stop.isSkippedToday
            ? 'bg-slate-50/80 opacity-60'
            : isSelected
            ? 'bg-[#095c7b]/[0.06] border-l-4 border-l-[#095c7b]'
            : isSharedFacilityStop && stop.stopLocationType === 'post_office'
            ? 'bg-red-50/35 hover:bg-red-50/60 border-l-4 border-l-red-500'
            : isSharedFacilityStop && stop.stopLocationType === 'bank'
            ? 'bg-emerald-50/35 hover:bg-emerald-50/60 border-l-4 border-l-emerald-500'
            : 'bg-white hover:bg-slate-50/80'
        }`}
      >
        {/* COMPACT 1-LINE SUMMARY STRIP (~48px height) */}
        <div className="px-3 py-2 flex items-center justify-between gap-2">
          {/* Left: Stop # Pin + Time + Quick -15/+15 + Shift */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center justify-center h-6 w-6 rounded-full text-white font-bold text-[11px] shadow-xs shrink-0 ${
                stop.stopLocationType === 'post_office'
                  ? 'bg-red-600'
                  : stop.stopLocationType === 'bank'
                  ? 'bg-emerald-600'
                  : stop.effectiveShift === 'AM'
                  ? 'bg-amber-500'
                  : 'bg-[#095c7b]'
              }`}
              title="Matches numbered pin on the map"
            >
              {stop.stopNumber}
            </span>

            <div
              className="flex items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() =>
                  handleInlineTimeChange(
                    stop.id,
                    addMinutesToTime24(stop.scheduledTime, -15)
                  )
                }
                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-600 print:hidden cursor-pointer"
                title="15 minutes earlier"
              >
                -15m
              </button>
              <span className="text-xs font-bold text-slate-900 w-[62px] text-center tabular-nums">
                {formatTime24To12h(stop.scheduledTime)}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleInlineTimeChange(
                    stop.id,
                    addMinutesToTime24(stop.scheduledTime, 15)
                  )
                }
                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-600 print:hidden cursor-pointer"
                title="15 minutes later"
              >
                +15m
              </button>
            </div>
          </div>

          {/* Center: Stop Name + 1-Line Pickup -> Dropoff Flow or Consolidated PO/Bank Batch Summary */}
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {isSharedFacilityStop ? (
              <>
                <Badge
                  className={`text-[10px] px-1.5 py-0 border-0 shrink-0 ${
                    stop.stopLocationType === 'post_office'
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {stop.stopLocationType === 'post_office' && stop.stopRole === 'pickup'
                    ? '📮 Morning PO Pickup'
                    : stop.stopLocationType === 'post_office' && stop.stopRole === 'dropoff'
                    ? '📮 Evening Final PO Dropoff'
                    : '🏦 Bank Dropoff'}
                </Badge>

                <span className="font-bold text-xs text-slate-900 truncate max-w-[200px]">
                  {stop.companyName}
                </span>

                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 bg-white/90 border border-slate-200 rounded px-1.5 py-0.5 truncate max-w-[340px]">
                  {stop.stopRole === 'pickup' ? (
                    <>
                      <strong>
                        Collect for {relatedCustomers.length} customer
                        {relatedCustomers.length === 1 ? '' : 's'}:
                      </strong>{' '}
                      <span className="truncate">{relatedCustomers.join(', ')}</span>
                    </>
                  ) : (
                    <>
                      <strong>
                        Drop off all ({relatedCustomers.length} customer
                        {relatedCustomers.length === 1 ? '' : 's'}):
                      </strong>{' '}
                      <span className="truncate">{relatedCustomers.join(', ')}</span>
                    </>
                  )}
                </span>
              </>
            ) : (
              <>
                {stop.stopRole && stop.stopRole !== 'combined' && (
                  <Badge className="text-[10px] px-1.5 py-0 border-0 shrink-0 bg-[#095c7b] text-white">
                    {stop.stopRole === 'delivery'
                      ? 'Deliver to Customer'
                      : 'Pickup from Customer'}
                  </Badge>
                )}

                <Link
                  href={`/companies/${stop.customerId}`}
                  onClick={(e) => e.stopPropagation()}
                  className={`font-bold text-xs text-[#095c7b] hover:underline truncate max-w-[180px] sm:max-w-[220px] ${
                    stop.isSkippedToday ? 'line-through' : ''
                  }`}
                  title={stop.companyName}
                >
                  {stop.companyName}
                </Link>

                {stop.isAdhocToday && (
                  <Badge className="bg-purple-600 text-white border-0 text-[9px] px-1.5 py-0 shrink-0">
                    Ad-Hoc
                  </Badge>
                )}

                {stop.pickupStop && stop.dropoffStop && (
                  <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-100/80 border border-slate-200/80 rounded px-1.5 py-0.5 truncate max-w-[330px]">
                    {stop.pickupStop.locationType === 'post_office' ? (
                      <Mailbox className="h-3 w-3 text-red-600 shrink-0" />
                    ) : (
                      <Building2 className="h-3 w-3 text-[#095c7b] shrink-0" />
                    )}
                    <span className="truncate max-w-[115px]">
                      {stop.pickupStop.locationName}
                    </span>
                    <ArrowRight className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                    {stop.dropoffStop.locationType === 'post_office' ? (
                      <Mailbox className="h-3 w-3 text-red-600 shrink-0" />
                    ) : stop.dropoffStop.locationType === 'bank' ? (
                      <Landmark className="h-3 w-3 text-emerald-600 shrink-0" />
                    ) : (
                      <Building2 className="h-3 w-3 text-[#095c7b] shrink-0" />
                    )}
                    <span className="truncate max-w-[115px]">
                      {stop.dropoffStop.locationName}
                    </span>
                  </span>
                )}
              </>
            )}
          </div>

          {/* Right: Service Badge + Compact Days + Expand Chevron */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isSharedFacilityStop ? (
              <Badge
                variant="outline"
                className="hidden sm:inline-flex bg-white text-slate-700 border-slate-200 text-[10px] px-1.5 py-0 font-semibold"
              >
                {relatedCustomers.length} Customer{relatedCustomers.length === 1 ? '' : 's'}
              </Badge>
            ) : (
              <>
                <div className="hidden sm:flex items-center gap-1">
                  {stop.servicesPerformed.slice(0, 2).map((svc, sIdx) => (
                    <Badge
                      key={`${svc}-${sIdx}`}
                      variant="secondary"
                      className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] px-1.5 py-0 font-semibold"
                    >
                      {svc}
                    </Badge>
                  ))}
                </div>

                <span className="hidden lg:inline-block text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                  {formatCompactDays(stop.activeDays)}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenAddModal(undefined, stop);
                  }}
                  className="text-[11px] font-semibold text-[#095c7b] hover:underline px-1.5 py-0.5 rounded hover:bg-[#095c7b]/10 print:hidden cursor-pointer"
                >
                  Edit
                </button>
              </>
            )}

            <span className="text-slate-400 print:hidden">
              {isExpanded ? (
                <ChevronUp className="h-4 w-4 text-[#095c7b]" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </div>
        </div>

        {/* EXPANDED INLINE DETAIL & QUICK-EDIT DRAWER (Progressive Disclosure) */}
        {isExpanded && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="px-3 pb-3 pt-1.5 bg-slate-50/90 border-t border-slate-200/60 space-y-2.5 text-xs"
          >
            {isSharedFacilityStop ? (
              <div className="rounded-md bg-white border border-slate-200 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {stop.stopLocationType === 'post_office' && stop.stopRole === 'pickup'
                        ? `Morning Post Office Pickup — Collect mail for ${relatedCustomers.length} customer(s) before starting deliveries`
                        : stop.stopLocationType === 'post_office' && stop.stopRole === 'dropoff'
                        ? `Evening Final Post Office Dropoff — Drop off all mail collected from ${relatedCustomers.length} customer(s)`
                        : `Bank Dropoff — Deposit for ${relatedCustomers.length} customer(s)`}
                    </p>
                    {stop.stopPoBoxDetails && (
                      <p className="text-[11px] font-semibold text-red-700 mt-0.5">
                        PO Boxes to clear: {stop.stopPoBoxDetails}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] text-slate-500">
                      {stop.stopLocationType === 'post_office' ? 'Post Office:' : 'Bank:'}
                    </Label>
                    <Input
                      value={stop.companyName}
                      onChange={(e) =>
                        handleInlineFacilityNameChange(stop, e.target.value)
                      }
                      className="h-7 w-48 text-xs bg-white font-semibold"
                    />
                    <Input
                      type="time"
                      value={stop.scheduledTime}
                      onChange={(e) =>
                        handleInlineTimeChange(stop.id, e.target.value)
                      }
                      className="h-7 w-26 text-xs font-semibold bg-white"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                  {relatedCustomers.map((cName, idx) => (
                    <Badge
                      key={`${cName}-${idx}`}
                      variant="secondary"
                      className="bg-slate-100 text-slate-800 border-slate-200 text-[11px] font-medium"
                    >
                      {cName}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : (
              /* Full 2-Step Pickup -> Delivery/Dropoff Detail Cards for Customer Stop */
              stop.pickupStop &&
              stop.dropoffStop && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="rounded-md bg-white border border-slate-200 p-2 flex items-start gap-2">
                    <span className="h-5 w-5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Pickup Stop (
                          {stop.pickupStop.locationType === 'post_office'
                            ? 'Post Office'
                            : 'Customer'}
                          )
                        </span>
                        <span className="text-[11px] font-bold text-slate-900">
                          {formatTime24To12h(stop.pickupStop.scheduledTime)}
                        </span>
                      </div>
                      {stop.pickupStop.locationType === 'post_office' ? (
                        <Input
                          value={stop.pickupStop.locationName}
                          onChange={(e) =>
                            handleInlineFacilityNameChange(
                              { ...stop, stopRole: 'pickup', relatedVisitIds: [stop.parentVisitId || stop.id] },
                              e.target.value
                            )
                          }
                          placeholder="Post Office Name / Suburb"
                          className="h-6 text-xs bg-slate-50 px-1.5 font-semibold"
                          title="Change Post Office address/name (customers sharing the same Post Office are grouped together in the morning pickup)"
                        />
                      ) : (
                        <p className="text-xs font-semibold text-slate-800 truncate">
                          {stop.pickupStop.locationName}
                        </p>
                      )}
                      {stop.pickupStop.poBoxDetails && (
                        <p className="text-[11px] text-red-700 font-medium">
                          PO Box: {stop.pickupStop.poBoxDetails}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="rounded-md bg-white border border-slate-200 p-2 flex items-start gap-2">
                    <span className="h-5 w-5 rounded-full bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {stop.dropoffStop.action === 'delivery'
                            ? 'Delivery Stop (Customer)'
                            : stop.dropoffStop.locationType === 'bank'
                            ? 'Dropoff Stop (Bank)'
                            : 'Dropoff Stop (Post Office)'}
                        </span>
                        <span className="text-[11px] font-bold text-slate-900">
                          {formatTime24To12h(stop.dropoffStop.scheduledTime)}
                        </span>
                      </div>
                      {stop.dropoffStop.locationType !== 'customer' ? (
                        <Input
                          value={stop.dropoffStop.locationName}
                          onChange={(e) =>
                            handleInlineFacilityNameChange(
                              { ...stop, stopRole: 'dropoff', relatedVisitIds: [stop.parentVisitId || stop.id] },
                              e.target.value
                            )
                          }
                          placeholder="Post Office or Bank Name"
                          className="h-6 text-xs bg-slate-50 px-1.5 font-semibold"
                          title="Change Post Office or Bank name"
                        />
                      ) : (
                        <p className="text-xs font-semibold text-slate-800 truncate">
                          {stop.dropoffStop.locationName}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )
            )}

            {/* Street Address & Access Notes */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {(stop.address?.street || stop.address?.city) && (
                <p className="text-[11px] text-slate-600 flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[#095c7b] shrink-0" />
                  {[
                    stop.address?.address1,
                    stop.address?.street,
                    stop.address?.city,
                    stop.address?.zip,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
              {stop.accessNotes && (
                <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 inline-flex items-center gap-1">
                  <KeyRound className="h-3 w-3 text-amber-600 shrink-0" />
                  {stop.accessNotes}
                </span>
              )}
            </div>

            {/* Interactive Controls Row: Time Input, Shift Toggle, Weekday Pills, Driver, Reorder & Delete */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 print:hidden">
              {/* Exact Time & Shift */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  type="time"
                  value={stop.scheduledTime}
                  onChange={(e) =>
                    handleInlineTimeChange(stop.id, e.target.value)
                  }
                  className="h-7 w-26 text-xs font-semibold bg-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleInlineShiftToggle(normalizeParentVisitId(stop.id))
                  }
                  className="cursor-pointer"
                  title="Switch AM / PM"
                >
                  <Badge
                    className={`text-[10px] px-2 py-0.5 ${
                      stop.effectiveShift === 'AM'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-indigo-100 text-indigo-900 border-indigo-300'
                    }`}
                  >
                    {stop.effectiveShift} Run
                  </Badge>
                </button>

                {/* Days Visited Toggles */}
                <div className="flex items-center gap-0.5 ml-1">
                  {RUN_DAYS_OF_WEEK.map((d) => {
                    const isOn = stop.activeDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleInlineDayToggle(stop.id, d)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[#095c7b] text-white border-[#095c7b]'
                            : 'bg-white text-slate-400 border-slate-200 hover:bg-slate-100'
                        }`}
                        title={`Toggle ${d}`}
                      >
                        {d.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Reorder, Driver, Skip & Delete */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center border border-slate-200 rounded bg-white">
                  <button
                    type="button"
                    onClick={() => handleNudgeStopOrder(globalIdx, 'up')}
                    disabled={globalIdx === 0}
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    title="Move earlier in run"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeStopOrder(globalIdx, 'down')}
                    disabled={globalIdx === dailyStops.length - 1}
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 border-l border-slate-200 cursor-pointer"
                    title="Move later in run"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>

                {operators.length > 0 && (
                  <Select
                    value={stop.effectiveOperatorId || 'UNASSIGNED'}
                    onValueChange={(val) =>
                      handleInlineOperatorChange(stop.id, val)
                    }
                  >
                    <SelectTrigger className="h-7 w-36 text-[11px] bg-white">
                      <SelectValue placeholder="Primary Operator" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UNASSIGNED">Primary Operator</SelectItem>
                      {operators.map((op) => {
                        const fullName = `${op.givenNames || ''} ${
                          op.surname || ''
                        }`.trim();
                        return (
                          <SelectItem key={op.internalId} value={op.internalId}>
                            {fullName || op.internalId}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[11px] bg-white cursor-pointer"
                  onClick={() => handleToggleSkipToday(stop)}
                >
                  <Ban className="h-3 w-3 mr-1 text-amber-600" />
                  {stop.isSkippedToday ? 'Restore Today' : 'Skip Today'}
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px] text-red-600 hover:bg-red-50 cursor-pointer"
                  onClick={() => handleRemoveVisit(stop.id, stop.customerId)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return <FullScreenLoader message="Loading customer run schedules..." />;
  }

  return (
    <div
      className={`bg-[#d0dfcd] p-3 sm:p-4 flex flex-col gap-3 ${
        activeTab === 'daily' && dailyLayoutMode === 'split' && !showQuickGuide
          ? 'min-h-screen xl:h-[calc(100vh-4.25rem)] xl:overflow-hidden'
          : 'min-h-screen pb-20'
      }`}
    >
      {/* COMPACT COMMAND HEADER CARD (Combines Title + Inline KPI Pills + Actions + View Tabs + Filters) */}
      <Card className="bg-white border-slate-200 shadow-sm shrink-0 print:shadow-none">
        <CardContent className="p-3 sm:p-3.5 space-y-2.5">
          {/* Row 1: Title + Inline KPI Summary Pills + Franchisee Selector + Primary Action Buttons */}
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="p-2 rounded-lg bg-[#095c7b] text-white shadow-xs shrink-0">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                    Customer Run Schedule &amp; Route Map
                  </h1>
                  {/* Inline KPI Summary Pills (Replaces the 4 tall KPI cards) */}
                  <div className="hidden md:flex flex-wrap items-center gap-1.5 print:hidden">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200">
                      <Users className="h-3 w-3 text-[#095c7b]" />
                      {uniqueScheduledCustomerCount}/{customers.length} Customers
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 text-[11px] font-semibold border border-amber-200">
                      <Clock className="h-3 w-3 text-amber-600" />
                      {selectedDay}: {stopCountsByDay[selectedDay]?.total || 0} Stops (
                      {stopCountsByDay[selectedDay]?.am || 0} AM •{' '}
                      {stopCountsByDay[selectedDay]?.pm || 0} PM)
                    </span>
                    {driftItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('sync')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold hover:bg-amber-600 transition-colors cursor-pointer"
                        title="Click to view unscheduled signed customers"
                      >
                        <AlertCircle className="h-3 w-3" />
                        {driftItems.length} Unscheduled &rarr;
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Controls: Franchisee Switcher / Selector & Primary Actions */}
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {isFranchisee ? (
                <div className="flex items-center gap-1.5">
                  <FranchiseeSwitcher />
                  <Badge
                    variant="outline"
                    className="bg-slate-50 text-slate-700 border-slate-200 py-1 px-2.5 text-xs font-medium"
                  >
                    <Building2 className="h-3.5 w-3.5 mr-1 text-[#095c7b]" />
                    {selectedFranchiseeName || userProfile?.franchisee || 'My Franchise'}
                  </Badge>
                </div>
              ) : (
                <div className="w-full sm:w-64">
                  <SearchableSelect
                    value={draftFilters.selectedFranchiseeName}
                    onValueChange={(val) => {
                      const found = allFranchisees.find((f) => f.name === val);
                      setDraftFilters((prev) => ({
                        ...prev,
                        selectedFranchiseeName: val,
                        selectedFranchiseeId: found ? String(found.internalId || found.id) : '',
                      }));
                    }}
                    placeholder="Choose Franchisee Territory..."
                    searchPlaceholder="Search franchisee name or ID..."
                    sortAlphabetically={true}
                    options={allFranchisees.map((f) => ({
                      value: f.name,
                      label: f.name,
                      sublabel: String(f.internalId || f.id),
                    }))}
                    triggerClassName="h-8 bg-white border-slate-300 text-xs font-semibold"
                  />
                </div>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowQuickGuide((v) => !v)}
                className={`h-8 px-2.5 text-xs font-semibold cursor-pointer ${
                  showQuickGuide
                    ? 'bg-[#095c7b]/10 text-[#095c7b]'
                    : 'text-slate-600 hover:text-[#095c7b]'
                }`}
                title="Show 3-step beginner guide"
              >
                <HelpCircle className="h-3.5 w-3.5 mr-1" />
                How it works
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs font-semibold bg-white border-slate-300 cursor-pointer"
                onClick={() => handleSyncAllFromServices()}
                disabled={syncing || loading}
              >
                <Sparkles className="h-3.5 w-3.5 mr-1 text-[#095c7b]" />
                {syncing ? 'Loading...' : 'Auto-Fill from Services'}
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs font-semibold bg-white border-slate-300 cursor-pointer"
                onClick={() => handleOpenAddModal()}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Stop
              </Button>

              <Button
                size="sm"
                className={`h-8 px-3 text-xs font-bold text-white shadow-xs cursor-pointer ${
                  hasUnsavedChanges
                    ? 'bg-amber-600 hover:bg-amber-700 animate-pulse'
                    : 'bg-[#095c7b] hover:bg-[#074861]'
                }`}
                onClick={handleSaveAllChanges}
                disabled={saving || loading}
              >
                <Save className="h-3.5 w-3.5 mr-1" />
                {saving
                  ? 'Saving...'
                  : hasUnsavedChanges
                  ? 'Save Changes *'
                  : 'Save Schedule'}
              </Button>
            </div>
          </div>

          {/* Collapsible 3-Step Beginner Guide (Only shown when user clicks "How it works") */}
          {showQuickGuide && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 print:hidden">
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-[#095c7b] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Auto-Fill Your Customers
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Click <strong>&ldquo;Auto-Fill from Services&rdquo;</strong> to automatically create AMPO (PO &rarr; Customer), PMPO (Customer &rarr; PO), and Banking (Customer &rarr; Bank) stops.
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-[#095c7b] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Click Any Stop to Adjust Time &amp; Days
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Use <strong>-15m / +15m</strong> on any row or click a stop to expand its Pickup &amp; Dropoff details, days visited, and driver.
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 flex items-start gap-2.5">
                <span className="h-5 w-5 rounded-full bg-[#095c7b] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Follow on the Live Map &amp; Save
                  </p>
                  <p className="text-[11px] text-slate-600">
                    See numbered pins <strong>1 &rarr; 2 &rarr; 3</strong> on the pinned map, click <strong>&ldquo;Navigate&rdquo;</strong> for Google Maps directions, and click <strong>Save Schedule</strong>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Row 2: Integrated View Tabs + Shift/Driver/Search Filters + Export in the same compact bar */}
          <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 print:hidden">
            {/* View Mode Tabs */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('daily')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'daily'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                Daily Run &amp; Map ({selectedDay})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('matrix')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'matrix'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Weekly Mon–Fri Matrix
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'sync'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Unscheduled &amp; On-Call
                {(driftItems.length > 0 || onCallVisits.length > 0) && (
                  <Badge className="ml-1 bg-amber-500 text-white border-0 text-[10px] px-1.5 py-0">
                    {driftItems.length + onCallVisits.length}
                  </Badge>
                )}
              </button>
            </div>

            {/* Compact Right Filter Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Shift Filter Pill */}
              <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                {(['ALL', 'AM', 'PM'] as const).map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => updateDraftFilter('selectedShift', slot)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      draftFilters.selectedShift === slot
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {slot === 'ALL' ? 'All' : slot === 'AM' ? '☀️ AM' : '🌇 PM'}
                  </button>
                ))}
              </div>

              {operators.length > 0 && (
                <SearchableSelect
                  value={draftFilters.selectedOperatorId}
                  onValueChange={(val) => updateDraftFilter('selectedOperatorId', val)}
                  placeholder="All Drivers"
                  searchPlaceholder="Search driver..."
                  sortAlphabetically={true}
                  triggerClassName="h-8 w-36 text-xs bg-white"
                >
                  <SearchableSelectItem value="ALL">All Drivers</SearchableSelectItem>
                  <SearchableSelectItem value="UNASSIGNED">Primary Operator</SearchableSelectItem>
                  {operators.map((op) => {
                    const name = `${op.givenNames || ''} ${op.surname || ''}`.trim();
                    return (
                      <SearchableSelectItem key={op.internalId} value={op.internalId}>
                        {name || op.internalId}
                      </SearchableSelectItem>
                    );
                  })}
                </SearchableSelect>
              )}

              <div className="relative w-40 sm:w-48">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Search customer..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="h-8 pl-8 text-xs bg-white"
                />
              </div>

              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading}
              />

              {activeTab === 'daily' && (
                <div className="flex items-center bg-slate-100 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setDailyLayoutMode('split')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      dailyLayoutMode === 'split'
                        ? 'bg-white text-[#095c7b] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Side-by-side Split View (List + Map)"
                  >
                    <Columns className="h-3 w-3" />
                    Split
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyLayoutMode('list')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      dailyLayoutMode === 'list'
                        ? 'bg-white text-[#095c7b] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Full-width List Only"
                  >
                    <List className="h-3 w-3" />
                    List
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyLayoutMode('map')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      dailyLayoutMode === 'map'
                        ? 'bg-white text-[#095c7b] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Full-screen Route Map"
                  >
                    <MapIcon className="h-3 w-3" />
                    Map
                  </button>
                </div>
              )}

              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs bg-white cursor-pointer"
                onClick={handleExportCsv}
                title="Download CSV Run Sheet"
              >
                <Download className="h-3.5 w-3.5 mr-1" />
                CSV
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs bg-white cursor-pointer"
                onClick={() => window.print()}
                title="Print Daily Run Sheet"
              >
                <Printer className="h-3.5 w-3.5 mr-1" />
                Print
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* MAIN WORKBENCH BODY */}
      {activeTab === 'daily' && (
        <div
          className={
            dailyLayoutMode === 'split'
              ? 'flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch'
              : 'flex-1 min-h-0 space-y-3'
          }
        >
          {/* LEFT PANE: INDEPENDENTLY SCROLLABLE DAILY STOP LIST WITH STICKY WEEKDAY BAR */}
          {dailyLayoutMode !== 'map' && (
            <Card
              className={`bg-white border-slate-200 shadow-sm flex flex-col overflow-hidden ${
                dailyLayoutMode === 'split' ? 'xl:col-span-7 h-full' : 'w-full'
              }`}
            >
              {/* Sticky Top Toolbar inside Left Pane: Mon-Fri Tabs + Mode Toggles + On-Call Pill */}
              <div className="p-2.5 px-3 border-b border-slate-200 bg-slate-50/70 space-y-2 shrink-0 print:hidden">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Weekday Pills (Mon - Fri) */}
                  <div className="flex flex-wrap items-center gap-1">
                    {RUN_DAYS_OF_WEEK.map((day) => {
                      const active = draftFilters.selectedDay === day;
                      const stat = stopCountsByDay[day];
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => updateDraftFilter('selectedDay', day)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                            active
                              ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span>{day}</span>
                          <span
                            className={`px-1.5 py-0 rounded-full text-[10px] font-semibold ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {stat.total}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Controls: On-Call Drawer Button + By Customer / All Stops Toggle + Expand All */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onCallVisits.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowOnCallDrawer((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          showOnCallDrawer
                            ? 'bg-purple-700 text-white border-purple-700 shadow-xs'
                            : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                        }`}
                        title="Open On-Call / Ad-Hoc quick dispatch tray without scrolling"
                      >
                        <span className="h-2 w-2 rounded-full bg-purple-500 inline-block" />
                        On-Call ({onCallVisits.length})
                        {showOnCallDrawer ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    )}

                    <div className="flex items-center bg-slate-200/70 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => setExpandAllRouteStops(false)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                          !expandAllRouteStops
                            ? 'bg-white text-[#095c7b] shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="One row per customer with Pickup -> Dropoff summary"
                      >
                        By Customer
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandAllRouteStops(true)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                          expandAllRouteStops
                            ? 'bg-white text-[#095c7b] shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Show every Post Office, Customer, and Bank leg as its own numbered stop"
                      >
                        All Stops (PO/Bank)
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandAllStopDetails((v) => !v)}
                      className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-600 cursor-pointer"
                      title="Expand or collapse all stop details at once"
                    >
                      {expandAllStopDetails ? 'Compact Rows' : 'Expand All'}
                    </button>
                  </div>
                </div>

                {/* SLIDE-DOWN ON-CALL / AD-HOC QUICK DISPATCH DRAWER (Right at the top of the list!) */}
                {showOnCallDrawer && onCallVisits.length > 0 && (
                  <div className="rounded-lg border border-purple-200 bg-purple-50/90 p-2.5 space-y-2 max-h-56 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                        <Badge className="bg-purple-600 text-white border-0 text-[10px] px-1.5 py-0">
                          OC
                        </Badge>
                        On-Call / Ad-Hoc Customers — Add to {selectedDay} with 1 Click
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowOnCallDrawer(false)}
                        className="text-[11px] font-semibold text-purple-700 hover:underline cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {onCallVisits.map((ocVisit) => {
                        const isAddedToday = exceptions.some(
                          (ex) =>
                            ex.visitId === ocVisit.id &&
                            ex.date === selectedDateStr &&
                            ex.type === 'extra_adhoc'
                        );
                        return (
                          <div
                            key={ocVisit.id}
                            onClick={() => setSelectedStopId(ocVisit.id)}
                            className="rounded-md bg-white border border-purple-200/80 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:border-purple-400"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-xs text-[#095c7b] truncate">
                                  {ocVisit.companyName}
                                </span>
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-purple-50 text-purple-800 border-purple-200 px-1.5 py-0"
                                >
                                  {ocVisit.shift} • {ocVisit.servicesPerformed.join(', ')}
                                </Badge>
                              </div>
                            </div>
                            <div
                              className="flex flex-wrap items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Input
                                type="time"
                                value={ocVisit.scheduledTime}
                                onChange={(e) =>
                                  handleUpdateOnCallVisitTime(
                                    ocVisit,
                                    e.target.value
                                  )
                                }
                                className="h-7 w-24 text-[11px] font-semibold bg-white"
                              />
                              <div className="flex items-center gap-0.5">
                                {RUN_DAYS_OF_WEEK.map((d) => {
                                  const active = ocVisit.activeDays.includes(d);
                                  return (
                                    <button
                                      key={d}
                                      type="button"
                                      onClick={() => {
                                        const nextDays = active
                                          ? ocVisit.activeDays.filter((x) => x !== d)
                                          : [...ocVisit.activeDays, d];
                                        handleUpdateOnCallVisitDays(ocVisit, nextDays);
                                      }}
                                      className={`px-1 py-0.5 rounded text-[9px] font-bold cursor-pointer ${
                                        active
                                          ? 'bg-[#095c7b] text-white'
                                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                      }`}
                                      title={`Set regular weekly visit on ${d}`}
                                    >
                                      {d.slice(0, 2)}
                                    </button>
                                  );
                                })}
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleToggleOnCallToday(ocVisit)}
                                className={`h-7 px-2.5 text-[11px] font-bold cursor-pointer ${
                                  isAddedToday
                                    ? 'bg-purple-100 text-purple-900 border border-purple-300 hover:bg-purple-200'
                                    : 'bg-purple-600 hover:bg-purple-700 text-white'
                                }`}
                              >
                                {isAddedToday
                                  ? `✓ On ${selectedDay}`
                                  : `+ Add ${selectedDay}`}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* INDEPENDENT SCROLLABLE STOP LIST (Only this area scrolls on desktop!) */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {loading ? (
                  <div className="py-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                    <RefreshCw className="h-4 w-4 animate-spin text-[#095c7b]" />
                    Loading customer run schedule...
                  </div>
                ) : dailyStops.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-3">
                    <p className="text-sm font-bold text-slate-800">
                      No customer stops scheduled for {selectedDay} yet
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Click below to automatically load your signed customers and their AMPO, PMPO, and Banking services into your run schedule.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <Button
                        size="sm"
                        className="bg-[#095c7b] hover:bg-[#074861] text-white text-xs font-bold h-9 px-3.5 cursor-pointer"
                        onClick={() => handleSyncAllFromServices()}
                        disabled={syncing}
                      >
                        <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                        {syncing
                          ? 'Loading Customers...'
                          : 'Auto-Fill from Customer Services'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs h-9 px-3 cursor-pointer"
                        onClick={() => handleOpenAddModal()}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add Stop Manually
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {/* COLLAPSIBLE SECTION 1: MORNING RUN (AM) */}
                    {amDailyStops.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setCollapseAmGroup((v) => !v)}
                          className="w-full px-3 py-1.5 bg-amber-50/90 border-b border-amber-200/70 flex items-center justify-between text-left hover:bg-amber-100/70 transition-colors sticky top-0 z-10 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <Sun className="h-3.5 w-3.5 text-amber-600" />
                            <span className="text-xs font-bold text-amber-950">
                              Morning Run (AM)
                            </span>
                            <Badge className="bg-amber-500 text-white border-0 text-[10px] px-1.5 py-0">
                              {amDailyStops.length} Stop{amDailyStops.length === 1 ? '' : 's'}
                            </Badge>
                            <span className="text-[11px] text-amber-800 hidden sm:inline">
                              {formatTime24To12h(amDailyStops[0].scheduledTime)} –{' '}
                              {formatTime24To12h(
                                amDailyStops[amDailyStops.length - 1].scheduledTime
                              )}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-amber-800 flex items-center gap-1">
                            {collapseAmGroup ? 'Show' : 'Hide'}
                            {collapseAmGroup ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronUp className="h-3.5 w-3.5" />
                            )}
                          </span>
                        </button>
                        {!collapseAmGroup &&
                          amDailyStops.map((stop) => {
                            const globalIdx = dailyStops.findIndex(
                              (s) => s.id === stop.id
                            );
                            return renderCompactStopRow(stop, globalIdx);
                          })}
                      </div>
                    )}

                    {/* COLLAPSIBLE SECTION 2: AFTERNOON RUN (PM) */}
                    {pmDailyStops.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setCollapsePmGroup((v) => !v)}
                          className="w-full px-3 py-1.5 bg-[#095c7b]/10 border-b border-[#095c7b]/20 flex items-center justify-between text-left hover:bg-[#095c7b]/15 transition-colors sticky top-0 z-10 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <Sunset className="h-3.5 w-3.5 text-[#095c7b]" />
                            <span className="text-xs font-bold text-slate-900">
                              Afternoon Run (PM)
                            </span>
                            <Badge className="bg-[#095c7b] text-white border-0 text-[10px] px-1.5 py-0">
                              {pmDailyStops.length} Stop{pmDailyStops.length === 1 ? '' : 's'}
                            </Badge>
                            <span className="text-[11px] text-slate-600 hidden sm:inline">
                              {formatTime24To12h(pmDailyStops[0].scheduledTime)} –{' '}
                              {formatTime24To12h(
                                pmDailyStops[pmDailyStops.length - 1].scheduledTime
                              )}
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-[#095c7b] flex items-center gap-1">
                            {collapsePmGroup ? 'Show' : 'Hide'}
                            {collapsePmGroup ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronUp className="h-3.5 w-3.5" />
                            )}
                          </span>
                        </button>
                        {!collapsePmGroup &&
                          pmDailyStops.map((stop) => {
                            const globalIdx = dailyStops.findIndex(
                              (s) => s.id === stop.id
                            );
                            return renderCompactStopRow(stop, globalIdx);
                          })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sticky Bottom Helper Footer inside the Left Pane */}
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 shrink-0 print:hidden">
                <span>
                  💡 <strong>Tip:</strong> Click any stop row to expand its Pickup &amp; Dropoff details and highlight its pin on the map.
                </span>
                <div className="flex items-center gap-1.5">
                  <span>Date:</span>
                  <div className="w-36">
                    <DatePicker
                      value={draftFilters.selectedDateStr}
                      onChange={(_date, dateStr) => updateDraftFilter('selectedDateStr', dateStr)}
                      placeholder="DD/MM/YYYY"
                      inputClassName="h-7 text-xs bg-white px-2"
                    />
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* RIGHT PANE: PINNED FULL-HEIGHT INTERACTIVE ROUTE MAP (Never Scrolls Out of View) */}
          {dailyLayoutMode !== 'list' && (
            <div
              className={
                dailyLayoutMode === 'split'
                  ? 'xl:col-span-5 h-full min-h-[460px] print:hidden'
                  : 'w-full h-[calc(100vh-11rem)] min-h-[540px] print:hidden'
              }
            >
              <RunScheduleMap
                stops={dailyStops}
                onCallVisits={onCallVisits}
                selectedDay={selectedDay}
                franchiseeName={selectedFranchiseeName}
                selectedStopId={selectedStopId}
                onSelectStop={setSelectedStopId}
                onAdjustStopTime={handleInlineTimeChange}
                onToggleOnCallToday={handleToggleOnCallToday}
                heightClass="h-full min-h-[420px]"
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: WEEKLY MON–FRI CUSTOMER MATRIX */}
      {activeTab === 'matrix' && (
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardHeader className="py-3 px-4 border-b border-slate-100">
            <CardTitle className="text-sm font-bold text-slate-900">
              Weekly Mon–Fri Customer Schedule Overview
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              See all your regular and On-Call (Ad-Hoc) customers across the week. Click any time badge to edit, or click &ldquo;+ Day&rdquo; to schedule an On-Call customer.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0 max-h-[calc(100vh-12rem)] overflow-y-auto">
            {weeklyCustomerRows.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No scheduled customers match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-slate-50 z-10">
                    <TableRow className="bg-slate-50/95">
                      <TableHead className="min-w-[220px] text-xs">Customer</TableHead>
                      <TableHead className="w-40 text-xs">Driver / Operator</TableHead>
                      {RUN_DAYS_OF_WEEK.map((day) => (
                        <TableHead key={day} className="text-center text-xs min-w-[125px]">
                          {day}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {weeklyCustomerRows.map((row) => {
                      const hasAdhocSlot = row.visits.some(
                        (v) => v.cadence === 'adhoc' || v.activeDays.length === 0
                      );
                      return (
                        <TableRow key={row.customerId} className="hover:bg-slate-50/50">
                          <TableCell className="py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/companies/${row.customerId}`}
                                className="font-semibold text-xs text-[#095c7b] hover:underline"
                              >
                                {row.companyName}
                              </Link>
                              {hasAdhocSlot && (
                                <Badge className="bg-purple-100 text-purple-800 border-purple-200 hover:bg-purple-100 text-[10px] px-1.5 py-0">
                                  On-Call / Ad-Hoc
                                </Badge>
                              )}
                            </div>
                            {row.addressStr && (
                              <span className="text-[11px] text-slate-500 block truncate max-w-[260px]">
                                {row.addressStr}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 py-2">
                            {row.operatorName || 'Primary Operator'}
                          </TableCell>
                          {RUN_DAYS_OF_WEEK.map((day) => {
                            const dayVisits = row.visits
                              .filter((v) => v.activeDays.includes(day))
                              .sort((a, b) =>
                                a.scheduledTime.localeCompare(b.scheduledTime)
                              );
                            const adhocCandidate = row.visits.find(
                              (v) => !v.activeDays.includes(day)
                            );
                            return (
                              <TableCell key={day} className="text-center align-middle py-2">
                                {dayVisits.length === 0 ? (
                                  adhocCandidate ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateOnCallVisitDays(adhocCandidate, [
                                          ...adhocCandidate.activeDays,
                                          day,
                                        ])
                                      }
                                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded border border-dashed border-purple-300 text-[10px] font-semibold text-purple-700 hover:bg-purple-50 cursor-pointer"
                                      title={`Schedule ${row.companyName} on ${day} at ${formatTime24To12h(
                                        adhocCandidate.scheduledTime
                                      )}`}
                                    >
                                      <Plus className="h-2.5 w-2.5" />
                                      {day}
                                    </button>
                                  ) : (
                                    <span className="text-xs text-slate-300">—</span>
                                  )
                                ) : (
                                  <div className="flex flex-col items-center gap-1">
                                    {dayVisits.map((dv) => (
                                      <button
                                        key={dv.id}
                                        type="button"
                                        onClick={() => handleOpenAddModal(undefined, dv)}
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${
                                          dv.shift === 'AM'
                                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                            : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                                        }`}
                                        title={`${dv.servicesPerformed.join(', ')} — Click to edit`}
                                      >
                                        <span className="font-bold">{dv.shift}</span>
                                        <span>{formatTime24To12h(dv.scheduledTime)}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: UNSCHEDULED & AD-HOC POOL */}
      {activeTab === 'sync' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Unscheduled / Service Drift Customers Card */}
          <Card className="bg-white border-slate-200 shadow-sm">
            <CardHeader className="py-3 px-4 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-slate-900">
                  Customers Ready to Add ({driftItems.length})
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Signed customers with active services that aren&apos;t on your run schedule yet.
                </CardDescription>
              </div>
              {driftItems.length > 0 && (
                <Button
                  size="sm"
                  className="h-8 text-xs bg-[#095c7b] hover:bg-[#074861] text-white cursor-pointer"
                  onClick={() => handleSyncAllFromServices()}
                  disabled={syncing}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                  Add All ({driftItems.length})
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-3">
              {driftItems.length === 0 ? (
                <div className="py-8 text-center space-y-1.5">
                  <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">
                    All Signed Customers Are Scheduled!
                  </p>
                  <p className="text-xs text-slate-500">
                    Every signed customer with recurring services in {selectedFranchiseeName} is on your run schedule.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[calc(100vh-14rem)] overflow-y-auto pr-1">
                  {driftItems.map((item) => (
                    <div
                      key={item.customerId}
                      className="rounded-lg border border-slate-200 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/companies/${item.customerId}`}
                            className="font-semibold text-xs text-[#095c7b] hover:underline"
                          >
                            {item.companyName}
                          </Link>
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-amber-50 text-amber-800 border-amber-200"
                          >
                            {item.driftType === 'unscheduled_customer'
                              ? 'Not Scheduled Yet'
                              : item.driftType === 'missing_shift'
                              ? 'Missing AM/PM Run'
                              : 'Days Updated'}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-600">{item.description}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs shrink-0 bg-white cursor-pointer"
                        onClick={() =>
                          handleSyncAllFromServices([item.customerId])
                        }
                        disabled={syncing}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1 text-[#095c7b]" />
                        Add to Run
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Ad-Hoc / On-Call Customers Card */}
          <Card className="bg-white border-slate-200 shadow-sm">
            <CardHeader className="py-3 px-4 border-b border-slate-100">
              <CardTitle className="text-sm font-bold text-slate-900">
                On-Call / Ad-Hoc Customers ({onCallVisits.length})
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Customers with Ad-Hoc services. Add them for {selectedDay} only, or tap weekdays if you visit them regularly.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-3">
              {onCallVisits.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No On-Call / Ad-Hoc customers found for this franchisee.
                </div>
              ) : (
                <div className="space-y-2 max-h-[calc(100vh-14rem)] overflow-y-auto pr-1">
                  {onCallVisits.map((ocVisit) => {
                    const isAddedToday = exceptions.some(
                      (ex) =>
                        ex.visitId === ocVisit.id &&
                        ex.date === selectedDateStr &&
                        ex.type === 'extra_adhoc'
                    );
                    return (
                      <div
                        key={ocVisit.id}
                        className="rounded-lg border border-slate-200 p-2.5 space-y-2 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/companies/${ocVisit.customerId}`}
                                className="font-semibold text-xs text-[#095c7b] hover:underline"
                              >
                                {ocVisit.companyName}
                              </Link>
                              <Badge className="bg-purple-100 text-purple-800 border-purple-200 hover:bg-purple-100 text-[10px]">
                                {ocVisit.shift} • {formatTime24To12h(ocVisit.scheduledTime)}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {ocVisit.servicesPerformed.join(', ')} (Ad-Hoc / On-Call)
                            </p>
                          </div>
                          <Button
                            size="sm"
                            onClick={() => handleToggleOnCallToday(ocVisit)}
                            className={`h-7 text-xs font-bold cursor-pointer ${
                              isAddedToday
                                ? 'bg-purple-100 text-purple-900 border border-purple-300 hover:bg-purple-200'
                                : 'bg-purple-600 hover:bg-purple-700 text-white'
                            }`}
                          >
                            {isAddedToday ? (
                              <>
                                <Check className="h-3 w-3 mr-1" />
                                Added for {selectedDay}
                              </>
                            ) : (
                              <>
                                <Plus className="h-3 w-3 mr-1" />
                                Add for {selectedDay} Only
                              </>
                            )}
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                          <span className="text-[11px] text-slate-500">
                            Or set regular days:
                          </span>
                          <div className="flex items-center gap-1">
                            {RUN_DAYS_OF_WEEK.map((d) => {
                              const active = ocVisit.activeDays.includes(d);
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => {
                                    const nextDays = active
                                      ? ocVisit.activeDays.filter((x) => x !== d)
                                      : [...ocVisit.activeDays, d];
                                    handleUpdateOnCallVisitDays(ocVisit, nextDays);
                                  }}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#095c7b] text-white border-[#095c7b]'
                                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {d}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sticky Bottom Save Bar when user has unsaved edits */}
      {hasUnsavedChanges && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-2xl bg-[#095c7b] text-white rounded-xl shadow-xl border border-white/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <Clock className="h-5 w-5 text-[#eaf143] shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-bold">
                You have unsaved changes to your run schedule
              </p>
              <p className="text-[11px] text-white/80">
                Click Save Now so your updated visit times and days are stored.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-xs text-white hover:bg-white/10 cursor-pointer"
              onClick={loadFranchiseeSchedule}
              disabled={saving}
            >
              Undo Changes
            </Button>
            <Button
              size="sm"
              className="h-9 px-4 text-xs font-bold bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] cursor-pointer"
              onClick={handleSaveAllChanges}
              disabled={saving}
            >
              <Save className="h-3.5 w-3.5 mr-1.5" />
              {saving ? 'Saving...' : 'Save Now'}
            </Button>
          </div>
        </div>
      )}

      {/* Beginner-Friendly Add / Edit Customer Visit Modal */}
      <Dialog open={isAddVisitOpen} onOpenChange={setIsAddVisitOpen}>
        <DialogContent className="bg-white max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              {editingVisit
                ? `Edit Customer Stop — ${editingVisit.companyName}`
                : 'Add Customer Stop to Run Schedule'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Choose when you normally visit this customer and which days of the week.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {!editingVisit && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  1. Which Customer?
                </Label>
                <Select
                  value={modalCustomerId}
                  onValueChange={(val) => {
                    setModalCustomerId(val);
                    const found = customers.find((c) => c.id === val);
                    if (found) {
                      const expanded = expandCustomerServicesToVisits(found);
                      if (expanded[0]) {
                        setModalShift(expanded[0].shift);
                        setModalTime(expanded[0].scheduledTime);
                        setModalDays(
                          expanded[0].activeDays.length > 0
                            ? expanded[0].activeDays
                            : [selectedDay]
                        );
                        setModalServicesText(
                          expanded[0].servicesPerformed.join(', ')
                        );
                      }
                    }
                  }}
                >
                  <SelectTrigger className="h-10 text-xs bg-white">
                    <SelectValue placeholder="Choose a customer..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.companyName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Service Flow Selection (AMPO, PMPO, or Banking EB/CB) */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                2. Service Pickup &amp; Delivery / Dropoff Type
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const cust = customers.find((c) => c.id === modalCustomerId);
                    const nextTime = modalTime >= '12:00' ? '09:00' : modalTime;
                    setModalFlowType('AMPO');
                    setModalShift('AM');
                    setModalTime(nextTime);
                    setModalServicesText('AMPO');
                    const built = buildVisitPickupAndDropoffStops(
                      {
                        shift: 'AM',
                        serviceFlowType: 'AMPO',
                        scheduledTime: nextTime,
                        companyName: cust?.companyName || editingVisit?.companyName || 'Customer',
                      },
                      cust
                    );
                    setModalPickupName(built.pickupStop.locationName);
                    setModalPickupTime(built.pickupStop.scheduledTime || '08:30');
                    setModalDropoffName(built.dropoffStop.locationName);
                    setModalDropoffTime(built.dropoffStop.scheduledTime || nextTime);
                  }}
                  className={`flex flex-col items-start gap-0.5 py-2 px-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    modalFlowType === 'AMPO'
                      ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-1">
                    <Mailbox className="h-3.5 w-3.5 text-red-600" />
                    AMPO (Morning)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Post Office &rarr; Customer
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const cust = customers.find((c) => c.id === modalCustomerId);
                    const nextTime = modalTime < '12:00' ? '15:30' : modalTime;
                    setModalFlowType('PMPO');
                    setModalShift('PM');
                    setModalTime(nextTime);
                    setModalServicesText('PMPO');
                    const built = buildVisitPickupAndDropoffStops(
                      {
                        shift: 'PM',
                        serviceFlowType: 'PMPO',
                        scheduledTime: nextTime,
                        companyName: cust?.companyName || editingVisit?.companyName || 'Customer',
                      },
                      cust
                    );
                    setModalPickupName(built.pickupStop.locationName);
                    setModalPickupTime(built.pickupStop.scheduledTime || nextTime);
                    setModalDropoffName(built.dropoffStop.locationName);
                    setModalDropoffTime(built.dropoffStop.scheduledTime || '16:00');
                  }}
                  className={`flex flex-col items-start gap-0.5 py-2 px-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    modalFlowType === 'PMPO'
                      ? 'bg-[#095c7b]/10 border-[#095c7b] text-[#095c7b] shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-1">
                    <Sunset className="h-3.5 w-3.5 text-[#095c7b]" />
                    PMPO (Afternoon)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Customer &rarr; Post Office
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const cust = customers.find((c) => c.id === modalCustomerId);
                    const nextTime = modalTime >= '12:00' ? '09:30' : modalTime;
                    setModalFlowType('BANKING');
                    setModalShift('AM');
                    setModalTime(nextTime);
                    setModalServicesText('EB');
                    const built = buildVisitPickupAndDropoffStops(
                      {
                        shift: 'AM',
                        serviceFlowType: 'BANKING',
                        scheduledTime: nextTime,
                        companyName: cust?.companyName || editingVisit?.companyName || 'Customer',
                      },
                      cust
                    );
                    setModalPickupName(built.pickupStop.locationName);
                    setModalPickupTime(built.pickupStop.scheduledTime || nextTime);
                    setModalDropoffName(built.dropoffStop.locationName);
                    setModalDropoffTime(built.dropoffStop.scheduledTime || '10:00');
                  }}
                  className={`flex flex-col items-start gap-0.5 py-2 px-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    modalFlowType === 'BANKING'
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-1">
                    <Landmark className="h-3.5 w-3.5 text-emerald-600" />
                    Banking (EB / CB)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Customer &rarr; Bank
                  </span>
                </button>
              </div>
            </div>

            {/* Pickup Stop & Delivery/Dropoff Stop Details */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold text-slate-700">
                    1. Pickup Stop ({modalFlowType === 'AMPO' ? 'Post Office' : 'Customer'})
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={modalPickupName}
                      onChange={(e) => setModalPickupName(e.target.value)}
                      placeholder="Pickup Location"
                      className="h-8 text-xs bg-white flex-1"
                    />
                    <Input
                      type="time"
                      value={modalPickupTime}
                      onChange={(e) => {
                        setModalPickupTime(e.target.value);
                        if (modalFlowType !== 'AMPO') {
                          setModalTime(e.target.value);
                        }
                      }}
                      className="h-8 w-24 text-xs font-semibold bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-bold text-slate-700">
                    2. {modalFlowType === 'AMPO' ? 'Delivery Stop (Customer)' : modalFlowType === 'BANKING' ? 'Dropoff Stop (Bank)' : 'Dropoff Stop (Post Office)'}
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={modalDropoffName}
                      onChange={(e) => setModalDropoffName(e.target.value)}
                      placeholder="Delivery / Dropoff Location"
                      className="h-8 text-xs bg-white flex-1"
                    />
                    <Input
                      type="time"
                      value={modalDropoffTime}
                      onChange={(e) => {
                        setModalDropoffTime(e.target.value);
                        if (modalFlowType === 'AMPO') {
                          setModalTime(e.target.value);
                        }
                      }}
                      className="h-8 w-24 text-xs font-semibold bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Usual Customer Visit Time with One-Click Quick Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-700">
                  3. Usual Customer Visit Time
                </Label>
                <span className="text-xs font-bold text-[#095c7b]">
                  {formatTime24To12h(modalTime)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickTimePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setModalTime(preset);
                      if (modalFlowType === 'AMPO') {
                        setModalDropoffTime(preset);
                        setModalPickupTime(addMinutesToTime24(preset, -30));
                      } else {
                        setModalPickupTime(preset);
                        setModalDropoffTime(addMinutesToTime24(preset, 30));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                      modalTime === preset
                        ? 'bg-[#095c7b] text-white border-[#095c7b]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {formatTime24To12h(preset)}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3 pt-1">
                <Input
                  type="time"
                  value={modalTime}
                  onChange={(e) => {
                    const val = e.target.value;
                    setModalTime(val);
                    if (modalFlowType === 'AMPO') {
                      setModalDropoffTime(val);
                      setModalPickupTime(addMinutesToTime24(val, -30));
                    } else {
                      setModalPickupTime(val);
                      setModalDropoffTime(addMinutesToTime24(val, 30));
                    }
                  }}
                  className="h-9 w-36 text-xs font-semibold bg-white"
                />
                <span className="text-xs text-slate-500">
                  or pick exact time
                </span>
              </div>
            </div>

            {/* Days of Week with One-Click Presets */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <Label className="text-xs font-semibold text-slate-700">
                  4. Which Days Do You Visit?
                </Label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setModalDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
                    }
                    className="text-[11px] font-semibold text-[#095c7b] hover:underline px-1.5 py-0.5 rounded bg-[#095c7b]/5 cursor-pointer"
                  >
                    Every Weekday (Mon–Fri)
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDays(['Mon', 'Wed', 'Fri'])}
                    className="text-[11px] font-semibold text-slate-600 hover:underline px-1.5 py-0.5 rounded bg-slate-100 cursor-pointer"
                  >
                    Mon/Wed/Fri
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalDays(['Tue', 'Thu'])}
                    className="text-[11px] font-semibold text-slate-600 hover:underline px-1.5 py-0.5 rounded bg-slate-100 cursor-pointer"
                  >
                    Tue/Thu
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {RUN_DAYS_OF_WEEK.map((day) => {
                  const active = modalDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() =>
                        setModalDays((prev) =>
                          prev.includes(day)
                            ? prev.filter((d) => d !== day)
                            : RUN_DAYS_OF_WEEK.filter(
                                (d) => prev.includes(d) || d === day
                              )
                        )
                      }
                      className={`py-2 px-2 rounded-lg text-xs font-bold border flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#095c7b] text-white border-[#095c7b]'
                          : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 shrink-0" />}
                      <span>{day}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  How Often?
                </Label>
                <Select
                  value={modalCadence}
                  onValueChange={(val: RecurrenceCadence) => setModalCadence(val)}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="weekly">Every Week</SelectItem>
                    <SelectItem value="fortnightly">Every 2 Weeks (Fortnightly)</SelectItem>
                    <SelectItem value="monthly">Once a Month</SelectItem>
                    <SelectItem value="adhoc">On-Call / Ad-Hoc</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Assigned Driver / Operator
                </Label>
                <Select
                  value={modalOperatorId}
                  onValueChange={setModalOperatorId}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue placeholder="Primary Operator" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UNASSIGNED">
                      Primary Franchisee Operator
                    </SelectItem>
                    {operators.map((op) => {
                      const fullName = `${op.givenNames || ''} ${
                        op.surname || ''
                      }`.trim();
                      return (
                        <SelectItem key={op.internalId} value={op.internalId}>
                          {fullName || op.internalId}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Services Performed on This Visit
              </Label>
              <Input
                value={modalServicesText}
                onChange={(e) => setModalServicesText(e.target.value)}
                placeholder="e.g. AMPO, Bank Deposit, Parcel Pickup"
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Delivery / Access Instructions (Optional)
              </Label>
              <Textarea
                value={modalAccessNotes}
                onChange={(e) => setModalAccessNotes(e.target.value)}
                placeholder="e.g. Leave mail at Level 2 reception, key fob #4..."
                className="min-h-[60px] text-xs bg-white"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs cursor-pointer"
              onClick={() => setIsAddVisitOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="text-xs font-bold bg-[#095c7b] hover:bg-[#074861] text-white cursor-pointer"
              onClick={handleSaveModalVisit}
            >
              {editingVisit ? 'Update Stop' : 'Add Stop to Schedule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
