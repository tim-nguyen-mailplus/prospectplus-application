'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { usePerformance } from '@/hooks/use-performance';
import { FranchiseeSwitcher } from '@/components/franchisee-switcher';
import { getLeadsFromFirebase, getAllAppointments } from '@/services/firebase';
import type { Lead, Appointment, Task } from '@/lib/types';
import { AccessDenied } from '@/components/access-denied';

import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Calendar as CalendarWidget } from '@/components/ui/calendar';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { addDays, startOfDay, isBefore, format } from 'date-fns';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { isWeekendOrPublicHoliday } from '@/lib/australian-holidays';
import { formatInTimezone } from '@/lib/utils';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import {
  Calendar as CalendarIcon,
  Clock,
  PlusCircle,
  Briefcase,
  BarChart3,
  Video,
  ExternalLink,
  Mail,
  UserCheck,
  Sparkles,
  TrendingUp,
  ArrowRight,
  PlayCircle,
  Store,
  Flame,
  Zap,
  Info,
  ChevronRight,
  Bell,
  Users,
  CheckCircle2,
  CalendarCheck,
  CheckSquare,
  ListTodo,
  XCircle,
  CheckCircle,
  HelpCircle,
  FileText,
  Search,
  Building2,
  Play,
  ArrowUpRight,
  Layers,
  Target,
  ShieldCheck
} from 'lucide-react';

interface AvailableSlot {
  start: string;
  end: string;
  formattedTime: string;
}

export default function FranchiseeHomeClient() {
  const router = useRouter();
  const { user, userProfile, loading: authLoading } = useAuth();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Selected date & active calendar month state on calendar widget
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [isVideoOpen, setIsVideoOpen] = useState(false);

  const activeMonthDate = useMemo(() => {
    return selectedDate || calendarMonth || new Date();
  }, [selectedDate, calendarMonth]);

  const activeMonthName = useMemo(() => {
    return activeMonthDate.toLocaleString('en-AU', { month: 'long', year: 'numeric' });
  }, [activeMonthDate]);

  // Quick View Pop-Up Modal State
  const [activeQuickViewModal, setActiveQuickViewModal] = useState<'won' | 'quotes' | 'trials' | 'appointments' | null>(null);
  const [quickViewSearch, setQuickViewSearch] = useState<string>('');

  // Booking Modal States - Earliest booking date is TOMORROW (no same-day or past)
  const tomorrow = useMemo(() => addDays(startOfDay(new Date()), 1), []);
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [bookingDate, setBookingDate] = useState<Date | undefined>(tomorrow);
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState<boolean>(false);
  const [selectedSlot, setSelectedSlot] = useState<string>('10:00 AM');
  const [bookingNotes, setBookingNotes] = useState<string>('');
  const [additionalEmails, setAdditionalEmails] = useState<string>('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);
  const [bookingSuccess, setBookingSuccess] = useState<boolean>(false);
  const [confirmedJoinUrl, setConfirmedJoinUrl] = useState<string | null>(null);
  // Cancellation Modal States
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [apptToCancel, setApptToCancel] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState<boolean>(false);

  const isFranchiseeRole =
    userProfile?.activeRole === 'Franchisee' ||
    userProfile?.activeRole?.toLowerCase() === 'franchisee';

  // Identify active franchisee ID and name
  const currentFranId = useMemo(() => {
    if (!userProfile) return null;
    return userProfile.activeFranchiseeId || userProfile.franchiseeId || userProfile.franchiseeInternalId || null;
  }, [userProfile]);

  const activeFranName = useMemo(() => {
    if (!userProfile) return 'Franchise Territory';
    const linked = userProfile.linkedFranchisees || [];
    const active = linked.find((f) => f.franchiseeId === currentFranId);
    return active?.franchiseeName || userProfile.franchisee || 'My Franchise';
  }, [userProfile, currentFranId]);

  const userDisplayName = userProfile?.displayName || user?.displayName || 'Franchisee';

  // Function to refresh appointments
  const refreshAppointments = async () => {
    try {
      const fetchedAppts = await getAllAppointments();
      setAppointments(fetchedAppts);
    } catch (err) {
      console.error('Failed to refresh appointments:', err);
    }
  };

  const { setLoadTime, setPageName, setIsCustom } = usePerformance();

  useEffect(() => {
    setIsCustom(true);
    setPageName('Franchisee Homepage');
  }, [setIsCustom, setPageName]);

  // Load leads, appointments, and trigger day-of reminder check
  useEffect(() => {
    const startTimePerf = performance.now();
    async function loadData() {
      if (!user) return;
      setLoadingData(true);
      try {
        const targetFranchisee = (activeFranName && activeFranName !== 'Franchise Territory' && activeFranName !== 'My Franchise')
          ? activeFranName
          : userProfile?.franchisee;

        let fetchedLeads = await getLeadsFromFirebase({ summary: true, franchisee: targetFranchisee });
        if (fetchedLeads.length === 0 && targetFranchisee) {
          // Mismatch fallback: load summary leads
          fetchedLeads = await getLeadsFromFirebase({ summary: true });
        }
        const fetchedAppts = await getAllAppointments().catch(() => []);

        // Filter leads for this franchisee territory if applicable
        const territoryLeads = fetchedLeads.filter((l) => {
          if (!currentFranId && !userProfile?.franchisee) return true;
          const leadFranId = l.franchisee_id || (l as any).franchiseeId || (l as any).franchiseeInternalId;
          const matchesFranId =
            leadFranId === currentFranId ||
            userProfile?.linkedFranchiseeIds?.includes(leadFranId || '');
          const matchesFranName = l.franchisee === activeFranName || l.franchisee === userProfile?.franchisee;
          return matchesFranId || matchesFranName;
        });

        setLeads(territoryLeads.length > 0 ? territoryLeads : fetchedLeads);
        setAppointments(fetchedAppts);

        // Background call to process day-of email reminders for training sessions
        fetch('/api/calendar/training-reminders').catch(() => {});
      } catch (error) {
        console.error('Failed to load franchisee home data:', error);
      } finally {
        setLoadingData(false);
        const duration = Math.round(performance.now() - startTimePerf);
        setLoadTime(duration);
        console.log(`[Performance Dynamic] /franchisee-home - Load Time: ${duration}ms`);
      }
    }

    if (!authLoading) {
      loadData();
    }
  }, [user, userProfile, authLoading, currentFranId, activeFranName, setLoadTime]);

  // Fetch real Teams calendar availability for Aleyna when bookingDate changes
  useEffect(() => {
    async function fetchAleynaAvailability() {
      if (!bookingDate || !isBookingOpen) return;
      setLoadingSlots(true);
      try {
        const dateStr = format(bookingDate, 'yyyy-MM-dd');
        const res = await fetch(`/api/calendar/availability?email=aleyna.harnett@mailplus.com.au&date=${dateStr}`);
        const data = await res.json();
        if (res.ok && Array.isArray(data.slots) && data.slots.length > 0) {
          setAvailableSlots(data.slots);
          setSelectedSlot(data.slots[0].formattedTime || '10:00 AM');
        } else {
          setAvailableSlots([]);
        }
      } catch (err) {
        console.error('Failed to fetch Aleyna availability:', err);
        setAvailableSlots([]);
      } finally {
        setLoadingSlots(false);
      }
    }
    fetchAleynaAvailability();
  }, [bookingDate, isBookingOpen]);

  // Map lead IDs to company names
  const leadsMap = useMemo(() => {
    return new Map(leads.map((l) => [l.id, l.companyName]));
  }, [leads]);

  // Set of lead IDs belonging to the logged in franchisee territory
  const territoryLeadIds = useMemo(() => {
    return new Set(leads.map((l) => l.id));
  }, [leads]);

  // Calculate territory lead metrics & distribution breakdown
  const metrics = useMemo(() => {
    const total = leads.length;
    const quotesSent = leads.filter(
      (l) => l.status === 'In Progress' || l.status === 'Contacted' || l.status === 'Pre Qualified'
    ).length;
    const activeTrials = leads.filter((l) => l.status === 'Qualified' || l.status === 'LPO Review').length;
    const wonLeads = leads.filter((l) => l.status === 'Won').length;

    return {
      total,
      quotesSent,
      activeTrials,
      wonLeads,
    };
  }, [leads]);

  // Detailed distribution of leads based on requested categories for active selected month
  const targetMonthLeads = useMemo(() => {
    const targetYear = activeMonthDate.getFullYear();
    const targetMonth = activeMonthDate.getMonth();
    return leads.filter((l) => {
      const dateVal = (l as any).createdAt || (l as any).created_at || (l as any).updatedAt || (l as any).updated_at;
      if (!dateVal) return true;
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return true;
      return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
    });
  }, [leads, activeMonthDate]);

  const leadDistribution = useMemo(() => {
    const pool = targetMonthLeads.length > 0 ? targetMonthLeads : leads;
    const quoteSentAccepted = pool.filter((l) =>
      ['Quote Sent', 'Quote Accepted'].includes(l.status as string)
    ).length;

    const localMileTrial = pool.filter(
      (l) =>
        ['Trialing LocalMile', 'LocalMile Pending', 'LocalMile Opportunity', 'LocalMile Trial'].includes(l.status as string) ||
        ((l as any).trialType || '').toLowerCase().includes('localmile')
    ).length;

    const shipMateTrial = pool.filter(
      (l) =>
        ['Trialing ShipMate', 'ShipMate Trial', 'Free Trial'].includes(l.status as string) ||
        ((l as any).trialType || '').toLowerCase().includes('shipmate')
    ).length;

    const workInProgress = pool.filter((l) =>
      [
        'In Progress',
        'Contacted',
        'Connected',
        'In Qualification',
        'Qualified',
        'Pre Qualified',
        'Reschedule',
        'Future Follow-up',
        'High Touch'
      ].includes(l.status as string)
    ).length;

    const hotPriorityLeads = pool.filter(
      (l) =>
        ['Hot Lead', 'Priority Lead', 'Priority Field Lead'].includes(l.status as string) ||
        (l as any).priority === 'High' ||
        (l as any).isHot === true
    ).length;

    const newLeads = pool.filter(
      (l) => ['New', 'New Lead', 'Uncontacted'].includes(l.status as string) || !l.status
    ).length;

    return {
      quoteSentAccepted,
      localMileTrial,
      shipMateTrial,
      workInProgress,
      hotPriorityLeads,
      newLeads
    };
  }, [leads, targetMonthLeads]);

  // Current Month Performance Snapshot (High level view of selected month)
  const currentMonthSnapshot = useMemo(() => {
    const monthName = activeMonthName;

    const pool = targetMonthLeads.length > 0 ? targetMonthLeads : leads;
    const totalLeads = pool.length;
    const wonLeads = pool.filter((l) => l.status === 'Won').length;
    const inDiscussion = pool.filter((l) =>
      ['In Progress', 'Contacted', 'Pre Qualified', 'Quote Sent', 'Quote Accepted', 'Qualified'].includes(l.status as string)
    ).length;
    const quotesSent = pool.filter((l) =>
      ['Quote Sent', 'Quote Accepted'].includes(l.status as string)
    ).length;

    const conversionRate = totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0;

    return {
      monthName,
      totalLeads,
      wonLeads,
      inDiscussion,
      quotesSent,
      conversionRate
    };
  }, [leads, targetMonthLeads, activeMonthName]);

  // Metric 1: Leads Won / Signed Up This Month
  const wonLeadsThisMonth = useMemo(() => {
    const targetYear = activeMonthDate.getFullYear();
    const targetMonth = activeMonthDate.getMonth();

    return leads.filter((l) => {
      const statusStr = (l.status || '').toLowerCase();
      const custStatusStr = ((l as any).customerStatus || '').toLowerCase();
      const isWon =
        statusStr === 'won' ||
        statusStr === 'signed' ||
        statusStr === 'converted' ||
        custStatusStr === 'won' ||
        custStatusStr === 'signed' ||
        !!(l as any).signedUpAt ||
        !!(l as any).wonAt;

      if (!isWon) return false;

      let dateVal =
        (l as any).signedUpAt ||
        (l as any).wonAt ||
        (l as any).dateWon ||
        (l as any).convertedAt;

      if (!dateVal && (l as any).statusHistory && Array.isArray((l as any).statusHistory)) {
        const hist = (l as any).statusHistory.find((h: any) =>
          ['won', 'signed', 'converted'].includes((h.status || '').toLowerCase())
        );
        if (hist?.date) dateVal = hist.date;
      }

      if (!dateVal) {
        dateVal = (l as any).createdAt || (l as any).created_at;
      }

      if (!dateVal) return false;
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return false;
      return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
    });
  }, [leads, activeMonthDate]);

  // Metric 2: Quotes Sent Leads (Filtered for active month)
  const quotesSentLeads = useMemo(() => {
    const targetYear = activeMonthDate.getFullYear();
    const targetMonth = activeMonthDate.getMonth();

    return leads.filter((l) => {
      const statusStr = (l.status || '').toLowerCase();
      const isQuote =
        statusStr.includes('quote') ||
        statusStr === 'proposal sent' ||
        statusStr === 'in discussion' ||
        !!(l as any).quoteSentAt ||
        !!(l as any).quotesSent;

      if (!isQuote) return false;

      let dateVal =
        (l as any).quoteSentAt ||
        (l as any).quotesSentAt ||
        (l as any).dateQuoteSent ||
        (l as any).scfSentAt;

      if (!dateVal && (l as any).statusHistory && Array.isArray((l as any).statusHistory)) {
        const hist = (l as any).statusHistory.find((h: any) =>
          (h.status || '').toLowerCase().includes('quote')
        );
        if (hist?.date) dateVal = hist.date;
      }

      if (!dateVal) {
        dateVal = (l as any).createdAt || (l as any).created_at;
      }

      if (!dateVal) return false;
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return false;
      return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
    });
  }, [leads, activeMonthDate]);

  // Metric 3: Trials (ShipMate or LocalMile) Leads (Filtered for active month)
  const trialLeads = useMemo(() => {
    const targetYear = activeMonthDate.getFullYear();
    const targetMonth = activeMonthDate.getMonth();

    return leads.filter((l) => {
      const statusStr = (l.status || '').toLowerCase();
      const trialTypeStr = ((l as any).trialType || '').toLowerCase();
      const isShipmate = (l as any).shipmateStatus === 'Activated' || trialTypeStr.includes('shipmate');
      const isLocalmile = trialTypeStr.includes('localmile');

      const isTrial =
        statusStr.includes('trial') ||
        statusStr.includes('localmile') ||
        statusStr.includes('shipmate') ||
        statusStr === 'free trial' ||
        isShipmate ||
        isLocalmile;

      if (!isTrial) return false;

      let dateVal =
        (l as any).trialStartDate ||
        (l as any).trialActivatedAt ||
        (l as any).shipmateActivatedAt ||
        (l as any).localmileActivatedAt;

      if (!dateVal && (l as any).statusHistory && Array.isArray((l as any).statusHistory)) {
        const hist = (l as any).statusHistory.find((h: any) =>
          (h.status || '').toLowerCase().includes('trial') ||
          (h.status || '').toLowerCase().includes('shipmate') ||
          (h.status || '').toLowerCase().includes('localmile')
        );
        if (hist?.date) dateVal = hist.date;
      }

      if (!dateVal) {
        dateVal = (l as any).createdAt || (l as any).created_at;
      }

      if (!dateVal) return false;
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return false;
      return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
    });
  }, [leads, activeMonthDate]);

  // Label for active month appointment scope
  const threeMonthWindowLabel = useMemo(() => {
    return activeMonthName;
  }, [activeMonthName]);

  // Filter appointments specifically linked ONLY to this franchisee's leads/companies OR Aleyna training,
  // restricted to the selected active month
  const franchiseeAppointments = useMemo(() => {
    const targetYear = activeMonthDate.getFullYear();
    const targetMonth = activeMonthDate.getMonth();
    const startOfTargetMonth = new Date(targetYear, targetMonth, 1, 0, 0, 0);
    const endOfTargetMonth = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59, 999);

    return appointments.filter((appt) => {
      const isTerritoryLead = territoryLeadIds.has(appt.leadId);
      const isAleyna =
        appt.assignedTo === 'Aleyna Harnett' ||
        (appt as any).isTeams === true ||
        appt.type === 'Teams Training Session' ||
        (appt as any).isTraining === true;
      const isAssignedToUser =
        appt.assignedTo === userDisplayName ||
        appt.assignedTo === userProfile?.email ||
        (appt as any).franchiseeUserId === user?.uid;
      const isTerritoryFran =
        (appt as any).franchisee === activeFranName ||
        (appt as any).franchisee === userProfile?.franchisee;

      const matchesContext = isTerritoryLead || isAleyna || isAssignedToUser || isTerritoryFran;
      if (!matchesContext) return false;

      // Restrict date range to active selected month
      const rawDate = appt.duedate || appt.appointmentDate || (appt as any).createdAt || (appt as any).created_at;
      if (!rawDate) return true;
      const apptDate = new Date(rawDate);
      if (isNaN(apptDate.getTime())) return true;

      return apptDate >= startOfTargetMonth && apptDate <= endOfTargetMonth;
    });
  }, [appointments, territoryLeadIds, userDisplayName, userProfile, activeFranName, user?.uid, activeMonthDate]);

  // Categorized appointments for status tabs
  const scheduledAppts = useMemo(() => {
    return franchiseeAppointments.filter(
      (a) =>
        !a.appointmentStatus ||
        (a.appointmentStatus as string) === 'Scheduled' ||
        (a.appointmentStatus as string) === 'Upcoming'
    );
  }, [franchiseeAppointments]);

  const pendingAppts = useMemo(() => {
    return franchiseeAppointments.filter((a) => a.appointmentStatus === 'Pending');
  }, [franchiseeAppointments]);

  const completedAppts = useMemo(() => {
    return franchiseeAppointments.filter((a) => a.appointmentStatus === 'Completed');
  }, [franchiseeAppointments]);

  const noShowAppts = useMemo(() => {
    return franchiseeAppointments.filter(
      (a) => a.appointmentStatus === 'No Show' || a.appointmentStatus === 'Cancelled' || a.appointmentStatus === 'Rescheduled'
    );
  }, [franchiseeAppointments]);

  // Aleyna Training Appointments (Dedicated separate tab)
  const aleynaAppts = useMemo(() => {
    return franchiseeAppointments.filter(
      (a) =>
        a.assignedTo === 'Aleyna Harnett' ||
        (a as any).isTeams === true ||
        a.type === 'Teams Training Session' ||
        (a as any).isTraining === true
    );
  }, [franchiseeAppointments]);

  // Quick View Items filter for Metric Card Pop-ups
  const quickViewItems = useMemo(() => {
    let baseList: any[] = [];
    if (activeQuickViewModal === 'won') baseList = wonLeadsThisMonth;
    else if (activeQuickViewModal === 'quotes') baseList = quotesSentLeads;
    else if (activeQuickViewModal === 'trials') baseList = trialLeads;
    else if (activeQuickViewModal === 'appointments') baseList = franchiseeAppointments;

    if (!quickViewSearch.trim()) return baseList;
    const q = quickViewSearch.toLowerCase().trim();
    return baseList.filter((item) => {
      const companyName = (item.companyName || item.leadName || '').toLowerCase();
      const contactName = (item.contactName || item.contactPerson || item.assignedTo || '').toLowerCase();
      const status = (item.status || item.appointmentStatus || '').toLowerCase();
      return companyName.includes(q) || contactName.includes(q) || status.includes(q);
    });
  }, [activeQuickViewModal, wonLeadsThisMonth, quotesSentLeads, trialLeads, franchiseeAppointments, quickViewSearch]);

  // Agenda appointments for selected date on home calendar widget
  const dayAppointments = useMemo(() => {
    if (!selectedDate) return franchiseeAppointments.slice(0, 5);
    const dateStr = formatInTimezone(selectedDate, 'Australia/Sydney', 'yyyy-MM-dd');
    return franchiseeAppointments.filter((a) => {
      if (!a.duedate && !a.appointmentDate) return false;
      const apptDateStr = formatInTimezone(a.duedate || a.appointmentDate, 'Australia/Sydney', 'yyyy-MM-dd');
      return apptDateStr === dateStr;
    });
  }, [franchiseeAppointments, selectedDate]);

  // Helper renderer for appointment list inside tab content
  const renderAppointmentList = (list: Appointment[], emptyMsg: string) => {
    if (loadingData) {
      return (
        <div className="py-12 flex justify-center">
          <Loader />
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="py-12 px-4 text-center border border-dashed border-slate-200 rounded-2xl bg-slate-50/60 flex flex-col items-center justify-center">
          <div className="h-11 w-11 rounded-full bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center mb-3">
            <CalendarIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-slate-700">{emptyMsg}</p>
          <p className="text-xs text-slate-500 mt-1 max-w-sm">
            Need a territory walkthrough or pipeline check-in? Book a 1-on-1 Teams session with Aleyna below.
          </p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {list.map((appt) => {
          const rawName = (appt as any).leadName || (appt as any).companyName;
          const isTrainingAppt = (appt as any).isTraining || appt.type === 'Teams Training Session' || !rawName;
          const leadCompanyName = isTrainingAppt
            ? 'Prospect+ Training x Aleyna'
            : rawName || leadsMap.get(appt.leadId) || 'Prospect+ Training x Aleyna';

          const apptDate = appt.duedate ? new Date(appt.duedate) : appt.appointmentDate ? new Date(appt.appointmentDate) : null;
          let dateFormatted = 'N/A';
          if (apptDate && !isNaN(apptDate.getTime())) {
            const todayStr = formatInTimezone(new Date(), 'Australia/Sydney', 'yyyy-MM-dd');
            const apptStr = formatInTimezone(apptDate, 'Australia/Sydney', 'yyyy-MM-dd');
            dateFormatted = apptStr === todayStr
              ? `Today at ${appt.starttime || 'Scheduled time'}`
              : `${formatInTimezone(apptDate, 'Australia/Sydney', { weekday: 'short', month: 'short', day: 'numeric' })}${appt.starttime ? ` at ${appt.starttime}` : ''}`;
          }

          const isTeams = (appt as any).isTeams || appt.type === 'Teams Training Session' || (appt as any).meetingType === 'teams';
          const status = appt.appointmentStatus || 'Scheduled';
          const joinUrl = (appt as any).joinUrl || (appt as any).teamsUrl;

          let statusBadgeClasses = 'bg-slate-100 text-slate-700 border-slate-200';
          if (status === 'Completed') statusBadgeClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200';
          else if (status === 'No Show' || status === 'Cancelled') statusBadgeClasses = 'bg-rose-50 text-rose-700 border-rose-200';
          else if (status === 'Pending') statusBadgeClasses = 'bg-amber-50 text-amber-700 border-amber-200';
          else if ((status as string) === 'Scheduled' || (status as string) === 'Upcoming') statusBadgeClasses = 'bg-sky-50 text-sky-700 border-sky-200';

          return (
            <div
              key={appt.id}
              className="p-4 rounded-xl border border-slate-200/90 bg-white hover:border-[#095c7b]/40 hover:shadow-md transition-all duration-200 flex flex-col justify-between gap-3 group"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${isTeams ? 'bg-blue-50 text-blue-600' : 'bg-[#095c7b]/10 text-[#095c7b]'}`}>
                    {isTeams ? <Video className="h-4 w-4" aria-hidden="true" /> : <CalendarIcon className="h-4 w-4" aria-hidden="true" />}
                  </div>
                  <div className="min-w-0">
                    {!isTrainingAppt && appt.leadId ? (
                      <Link
                        href={`/leads/${appt.leadId}`}
                        className="font-bold text-sm text-slate-900 hover:text-[#095c7b] transition-colors truncate block"
                      >
                        {leadCompanyName}
                      </Link>
                    ) : (
                      <h4 className="font-bold text-sm text-slate-900 group-hover:text-[#095c7b] transition-colors truncate">
                        {leadCompanyName}
                      </h4>
                    )}
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      Host: <span className="font-semibold text-slate-700">{appt.assignedTo || 'Aleyna Harnett'}</span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isTeams && (
                    <Badge className="bg-blue-600 hover:bg-blue-600 text-white font-semibold text-[10px] px-2 py-0.5">
                      Teams
                    </Badge>
                  )}
                  <Badge variant="outline" className={`text-[10px] font-semibold px-2 py-0.5 ${statusBadgeClasses}`}>
                    {status}
                  </Badge>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2.5 text-xs text-slate-600 font-medium border-t border-slate-100">
                <span className="flex items-center gap-1.5 truncate">
                  <Clock className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                  <span className="truncate">{dateFormatted}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {joinUrl && (
                    <a
                      href={joinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold text-xs transition-colors"
                    >
                      <Video className="h-3 w-3" aria-hidden="true" /> Join Call
                    </a>
                  )}
                  {status !== 'Completed' && status !== 'Cancelled' && status !== 'No Show' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setApptToCancel(appt);
                        setCancelReason('');
                        setIsCancelModalOpen(true);
                      }}
                      className="h-7 px-2 text-xs text-rose-600 font-semibold hover:text-rose-700 hover:bg-rose-50 flex items-center gap-1 rounded-md"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // Handle Confirm Booking with Aleyna via Teams
  const handleConfirmTeamsBooking = async () => {
    if (!bookingDate || !selectedSlot) {
      toast.error('Please select a date and time slot.');
      return;
    }

    setIsSubmittingBooking(true);
    try {
      const res = await fetch('/api/calendar/book-training', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: formatInTimezone(bookingDate, 'Australia/Sydney', 'yyyy-MM-dd'),
          timeSlot: selectedSlot,
          franchiseeName:
            activeFranName !== 'Franchise Territory' && activeFranName !== 'My Franchise'
              ? activeFranName
              : userProfile?.franchisee || (userProfile as any)?.linkedFranchisees?.[0]?.franchiseeName || 'MailPlus Territory',
          userEmail: userProfile?.email || user?.email || '',
          userName:
            userProfile?.displayName ||
            (userProfile?.firstName ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : '') ||
            userProfile?.name ||
            user?.displayName ||
            user?.email ||
            'Franchisee User',
          userId: user?.uid || '',
          notes: bookingNotes,
          additionalEmails
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to schedule appointment');

      setConfirmedJoinUrl(data.joinUrl);
      setBookingSuccess(true);
      toast.success('Training Session Scheduled via Teams!', {
        description: `Marked on your calendar for ${bookingDate.toLocaleDateString()} at ${selectedSlot}`
      });

      // Refresh appointments to immediately display on home calendar widget
      await refreshAppointments();
    } catch (err: any) {
      console.error('Booking error:', err);
      toast.error(err.message || 'Could not schedule appointment');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  // Handle Cancel Appointment
  const handleCancelAppointment = async () => {
    if (!apptToCancel) return;
    setIsSubmittingCancel(true);
    try {
      const res = await fetch('/api/calendar/cancel-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: apptToCancel.id,
          leadId: apptToCancel.leadId,
          reason: cancelReason,
          cancelledBy: userProfile?.displayName || user?.displayName || userProfile?.email || 'Franchisee User',
          userEmail: user?.email || userProfile?.email || ''
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel appointment');

      toast.success('Appointment Cancelled!', {
        description: 'Aleyna and participants have been notified and calendar updated.'
      });

      setIsCancelModalOpen(false);
      setApptToCancel(null);
      setCancelReason('');
      await refreshAppointments();
    } catch (err: any) {
      console.error('Cancellation error:', err);
      toast.error(err.message || 'Could not cancel appointment');
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  if (authLoading || loadingData) {
    return <FullScreenLoader message="Loading Franchisee Homepage..." />;
  }

  if (userProfile && !isFranchiseeRole) {
    return <AccessDenied customPageName="Franchisee Home Page" />;
  }

  const userFirstName = userProfile?.displayName
    ? userProfile.displayName.split(' ')[0]
    : user?.displayName
    ? user.displayName.split(' ')[0]
    : 'Franchisee';

  const openQuickView = (type: 'won' | 'quotes' | 'trials' | 'appointments') => {
    setQuickViewSearch('');
    setActiveQuickViewModal(type);
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] w-full">
      <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
        {/* HERO HEADER BANNER */}
        <section
          aria-label="Franchisee Territory Overview"
          className="relative overflow-hidden bg-gradient-to-br from-[#064259] via-[#095c7b] to-[#0c7296] text-white p-6 sm:p-8 rounded-2xl shadow-md border border-white/15"
        >
          {/* Subtle decorative radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#eaf143]/15 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-teal-400/10 blur-3xl"
          />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs text-xs font-semibold text-slate-100">
                <span className="h-2 w-2 rounded-full bg-[#eaf143] animate-pulse" aria-hidden="true" />
                <span>MailPlus Franchisee Portal</span>
                <span className="text-white/40" aria-hidden="true">•</span>
                <span className="text-[#eaf143] font-bold">{activeMonthName}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white">
                Welcome back, <span className="text-[#eaf143]">{userFirstName}</span>
              </h1>
              <p className="text-slate-100/90 text-sm sm:text-base leading-relaxed">
                Track your territory pipeline, manage customer appointments, and monitor monthly conversions in real time.
              </p>
            </div>

            {/* Territory Switcher & Primary Actions */}
            <div className="flex flex-wrap items-center gap-3 self-start lg:self-center">
              <div className="flex items-center gap-3 bg-white/10 hover:bg-white/15 transition-colors backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/20">
                <div className="p-2 rounded-lg bg-[#eaf143]/20 text-[#eaf143] shrink-0">
                  <Store className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="flex flex-col pr-1">
                  <span className="text-[10px] uppercase font-bold text-slate-200 tracking-wider">Active Territory</span>
                  <span className="text-sm font-bold text-white leading-tight">{activeFranName}</span>
                </div>
                <FranchiseeSwitcher />
              </div>

              <Button
                asChild
                className="bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] font-extrabold shadow-md hover:shadow-lg transition-all duration-200 flex items-center gap-2 h-12 px-5 rounded-xl border border-[#eaf143] shrink-0 cursor-pointer"
              >
                <Link href="/leads/new">
                  <PlusCircle className="h-5 w-5 text-[#095c7b]" aria-hidden="true" />
                  <span>Create New Lead</span>
                </Link>
              </Button>
            </div>
          </div>
        </section>

        {/* HERO QUICK METRICS STRIP (4 INTERACTIVE KPI CARDS) */}
        <section aria-label="Monthly Key Performance Indicators" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* KPI 1: LEADS WON / SIGNED UP THIS MONTH */}
          <Card
            role="button"
            tabIndex={0}
            aria-label={`View ${wonLeadsThisMonth.length} leads won or signed up in ${currentMonthSnapshot.monthName}`}
            onClick={() => openQuickView('won')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQuickView('won');
              }
            }}
            className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md hover:border-emerald-500/60 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <div className="h-1 w-full bg-emerald-500" aria-hidden="true" />
            <CardContent className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
                    Leads Won / Signed
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {wonLeadsThisMonth.length}
                    </span>
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-semibold px-2 py-0">
                      {currentMonthSnapshot.monthName}
                    </Badge>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white transition-colors shrink-0">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-semibold text-slate-500 group-hover:text-emerald-700 transition-colors">
                <span>View converted customers</span>
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>

          {/* KPI 2: QUOTES SENT */}
          <Card
            role="button"
            tabIndex={0}
            aria-label={`View ${quotesSentLeads.length} leads with quotes sent`}
            onClick={() => openQuickView('quotes')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQuickView('quotes');
              }
            }}
            className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md hover:border-amber-500/60 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <div className="h-1 w-full bg-amber-500" aria-hidden="true" />
            <CardContent className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
                    Quotes Sent
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {quotesSentLeads.length}
                    </span>
                    <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-semibold px-2 py-0">
                      Active Proposals
                    </Badge>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 text-amber-700 group-hover:bg-amber-500 group-hover:text-white transition-colors shrink-0">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-semibold text-slate-500 group-hover:text-amber-700 transition-colors">
                <span>Review open quotes</span>
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>

          {/* KPI 3: TRIALS (SHIPMATE OR LOCALMILE) */}
          <Card
            role="button"
            tabIndex={0}
            aria-label={`View ${trialLeads.length} leads on ShipMate or LocalMile trials`}
            onClick={() => openQuickView('trials')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQuickView('trials');
              }
            }}
            className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md hover:border-indigo-500/60 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <div className="h-1 w-full bg-indigo-500" aria-hidden="true" />
            <CardContent className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
                    Active Trials
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {trialLeads.length}
                    </span>
                    <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px] font-semibold px-2 py-0">
                      ShipMate & LocalMile
                    </Badge>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 text-indigo-700 group-hover:bg-indigo-600 group-hover:text-white transition-colors shrink-0">
                  <TrendingUp className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-semibold text-slate-500 group-hover:text-indigo-700 transition-colors">
                <span>Inspect trial accounts</span>
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>

          {/* KPI 4: APPOINTMENTS */}
          <Card
            role="button"
            tabIndex={0}
            aria-label={`View ${franchiseeAppointments.length} scheduled appointments in ${activeMonthName}`}
            onClick={() => openQuickView('appointments')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openQuickView('appointments');
              }
            }}
            className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md hover:border-[#095c7b]/60 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <div className="h-1 w-full bg-[#095c7b]" aria-hidden="true" />
            <CardContent className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
                    Appointments
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {franchiseeAppointments.length}
                    </span>
                    <Badge variant="outline" className="bg-teal-50 text-teal-800 border-teal-200 text-[10px] font-semibold px-2 py-0">
                      {activeMonthName}
                    </Badge>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#095c7b]/10 text-[#095c7b] group-hover:bg-[#095c7b] group-hover:text-white transition-colors shrink-0">
                  <CalendarCheck className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-semibold text-slate-500 group-hover:text-[#095c7b] transition-colors">
                <span>View monthly schedule</span>
                <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ROW 1: CALENDAR & APPOINTMENTS WORKBENCH */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* CALENDAR SECTION (Top Left - 5 cols) */}
          <Card className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
            <CardHeader className="bg-slate-50/70 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                    <CalendarIcon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">Territory Calendar</CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Select a date to filter daily agenda & monthly metrics
                    </CardDescription>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const now = new Date();
                    setSelectedDate(now);
                    setCalendarMonth(now);
                  }}
                  className="h-8 px-2.5 text-xs font-semibold text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10 shrink-0"
                >
                  Today
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col items-center justify-between gap-5">
              <div className="w-full flex justify-center border border-slate-200/80 rounded-xl p-2 bg-white">
                <CalendarWidget
                  mode="single"
                  selected={selectedDate}
                  onSelect={(d) => {
                    setSelectedDate(d);
                    if (d) setCalendarMonth(d);
                  }}
                  month={calendarMonth}
                  onMonthChange={setCalendarMonth}
                  className="rounded-md"
                />
              </div>

              {/* Agenda list for selected date */}
              <div className="w-full space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-600 uppercase tracking-wider px-1">
                  <span>
                    Agenda — {selectedDate ? selectedDate.toLocaleDateString('en-AU', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Today'}
                  </span>
                  <Badge variant="outline" className="text-[10px] font-bold bg-slate-50 text-slate-700 border-slate-200 tabular-nums">
                    {dayAppointments.length} {dayAppointments.length === 1 ? 'Event' : 'Events'}
                  </Badge>
                </div>

                {loadingData ? (
                  <div className="py-4 flex justify-center">
                    <Loader />
                  </div>
                ) : dayAppointments.length > 0 ? (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {dayAppointments.map((appt) => {
                      const rawName = (appt as any).leadName && (appt as any).leadName !== 'Unknown Lead' ? (appt as any).leadName : null;
                      const leadCompanyName =
                        (appt as any).isTraining || appt.type === 'Teams Training Session' || !rawName
                          ? 'Prospect+ Training x Aleyna'
                          : rawName || leadsMap.get(appt.leadId) || 'Prospect+ Training x Aleyna';
                      const isTeams = (appt as any).isTeams || appt.type === 'Teams Training Session' || (appt as any).meetingType === 'teams';

                      return (
                        <div
                          key={appt.id}
                          className="flex items-center justify-between p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-white hover:border-[#095c7b]/40 transition-all text-xs"
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <Clock className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                            <span className="font-semibold text-slate-800 truncate">{leadCompanyName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isTeams && (
                              <Badge className="bg-blue-600 hover:bg-blue-600 text-white text-[9px] font-bold px-1.5 py-0">
                                Teams
                              </Badge>
                            )}
                            <Badge variant="secondary" className="text-[10px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
                              {appt.starttime || 'Scheduled'}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3.5 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-slate-500 text-xs flex items-center justify-center gap-2">
                    <Info className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>No meetings or tasks scheduled for this date.</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* APPOINTMENTS & TRAINING HUB SECTION (Top Right - 7 cols) */}
          <Card className="lg:col-span-7 flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
            <CardHeader className="bg-slate-50/70 border-b border-slate-100 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                    <Bell className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <CardTitle className="text-base font-bold text-slate-900">Appointments & Sessions</CardTitle>
                      <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 text-[11px] font-semibold flex items-center gap-1">
                        <CalendarIcon className="h-3 w-3" aria-hidden="true" />
                        <span>{activeMonthName}</span>
                      </Badge>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Territory lead appointments and 1-on-1 Teams training sessions for {activeMonthName}
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] font-bold text-xs px-2.5 py-1 tabular-nums">
                  {franchiseeAppointments.length} Total
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col justify-between gap-4">
              <Tabs defaultValue="scheduled" className="w-full flex-1 flex flex-col">
                <div className="w-full overflow-x-auto pb-1">
                  <TabsList className="inline-flex sm:grid sm:grid-cols-5 w-full min-w-[460px] sm:min-w-0 bg-slate-100/90 p-1 rounded-xl text-xs h-auto">
                    <TabsTrigger value="scheduled" className="text-xs font-semibold py-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs">
                      Scheduled ({scheduledAppts.length})
                    </TabsTrigger>
                    <TabsTrigger value="pending" className="text-xs font-semibold py-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs">
                      Pending ({pendingAppts.length})
                    </TabsTrigger>
                    <TabsTrigger value="completed" className="text-xs font-semibold py-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs">
                      Completed ({completedAppts.length})
                    </TabsTrigger>
                    <TabsTrigger value="noshow" className="text-xs font-semibold py-2 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs">
                      No Show ({noShowAppts.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="aleyna"
                      className="text-xs font-semibold py-2 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white flex items-center gap-1.5 justify-center"
                    >
                      <Video className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aleyna ({aleynaAppts.length})</span>
                    </TabsTrigger>
                  </TabsList>
                </div>

                {/* TAB CONTENT: SCHEDULED */}
                <TabsContent value="scheduled" className="mt-4 flex-1">
                  {renderAppointmentList(scheduledAppts, 'No scheduled appointments for your territory leads.')}
                </TabsContent>

                {/* TAB CONTENT: PENDING */}
                <TabsContent value="pending" className="mt-4 flex-1">
                  {renderAppointmentList(pendingAppts, 'No pending appointments for your territory leads.')}
                </TabsContent>

                {/* TAB CONTENT: COMPLETED */}
                <TabsContent value="completed" className="mt-4 flex-1">
                  {renderAppointmentList(completedAppts, 'No completed appointments recorded for this month yet.')}
                </TabsContent>

                {/* TAB CONTENT: NO SHOW / CANCELLED */}
                <TabsContent value="noshow" className="mt-4 flex-1">
                  {renderAppointmentList(noShowAppts, 'No "No Show" or cancelled appointments.')}
                </TabsContent>

                {/* TAB CONTENT: ALEYNA TRAINING */}
                <TabsContent value="aleyna" className="mt-4 flex-1">
                  {renderAppointmentList(
                    aleynaAppts,
                    'No training sessions scheduled with Aleyna yet.'
                  )}
                </TabsContent>
              </Tabs>

              {/* Quick Action Footer */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                    <Zap className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="text-slate-600 font-medium">
                    <strong className="text-slate-800">Pro Tip:</strong> Filter appointments by status above or schedule a live 1-on-1 Teams review with Aleyna.
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBookingSuccess(false);
                    setBookingDate(tomorrow);
                    setIsBookingOpen(true);
                  }}
                  className="h-8 px-3 text-xs font-bold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white transition-colors shrink-0 self-start sm:self-center"
                >
                  <Video className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Book 1-on-1
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ROW 2: ALL LEADS HUB & SALES PROCESS SNAPSHOT (CURRENT MONTH VIEW) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* CARD 1: ALL LEADS BREAKDOWN */}
          <Card className="flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md transition-all overflow-hidden group">
            <CardHeader className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b] text-white shadow-xs">
                    <Briefcase className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">Territory Lead Pipeline</CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Live status breakdown across your active territory leads
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-bold text-xs px-2.5 py-1 tabular-nums">
                  {metrics.total} Total Leads
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Real-time distribution of your territory pipeline grouped by active product trials, quote stages, work in progress, and priority flags.
              </p>

              {/* Territory Live Lead Distribution Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex flex-col justify-between gap-1.5 hover:bg-amber-50 transition-colors">
                  <div className="flex items-center justify-between text-amber-800">
                    <span className="text-[11px] font-bold truncate">Quote Sent / Acc.</span>
                    <FileText className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-amber-950 tabular-nums">{leadDistribution.quoteSentAccepted}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex flex-col justify-between gap-1.5 hover:bg-emerald-50 transition-colors">
                  <div className="flex items-center justify-between text-emerald-800">
                    <span className="text-[11px] font-bold truncate">LocalMile Trial</span>
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-emerald-950 tabular-nums">{leadDistribution.localMileTrial}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80 flex flex-col justify-between gap-1.5 hover:bg-indigo-50 transition-colors">
                  <div className="flex items-center justify-between text-indigo-800">
                    <span className="text-[11px] font-bold truncate">ShipMate Trial</span>
                    <Layers className="h-3.5 w-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-indigo-950 tabular-nums">{leadDistribution.shipMateTrial}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200/80 flex flex-col justify-between gap-1.5 hover:bg-sky-50 transition-colors">
                  <div className="flex items-center justify-between text-sky-800">
                    <span className="text-[11px] font-bold truncate">Work In Progress</span>
                    <Clock className="h-3.5 w-3.5 text-sky-600 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-sky-950 tabular-nums">{leadDistribution.workInProgress}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200/80 flex flex-col justify-between gap-1.5 hover:bg-rose-50 transition-colors">
                  <div className="flex items-center justify-between text-rose-800">
                    <span className="text-[11px] font-bold truncate">Hot / Priority</span>
                    <Flame className="h-3.5 w-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-rose-950 tabular-nums">{leadDistribution.hotPriorityLeads}</span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 flex flex-col justify-between gap-1.5 hover:bg-slate-100/80 transition-colors">
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] font-bold truncate">New Leads</span>
                    <Sparkles className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  </div>
                  <span className="text-2xl font-extrabold text-slate-900 tabular-nums">{leadDistribution.newLeads}</span>
                </div>
              </div>
            </CardContent>
            <CardFooter className="p-5 pt-0">
              <Button
                asChild
                className="w-full bg-[#095c7b] hover:bg-[#074861] text-white font-bold shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-2 h-11 rounded-xl text-sm"
              >
                <Link href="/franchisee-leads">
                  <Briefcase className="h-4 w-4 text-[#eaf143]" aria-hidden="true" />
                  <span>Go to All Leads Hub</span>
                  <ArrowRight className="h-4 w-4 ml-1" aria-hidden="true" />
                </Link>
              </Button>
            </CardFooter>
          </Card>

          {/* CARD 2: SALES PROCESS SNAPSHOT (CURRENT MONTH HIGH LEVEL VIEW) */}
          <Card className="flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-sm hover:shadow-md transition-all overflow-hidden group">
            <CardHeader className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b] text-white shadow-xs">
                    <BarChart3 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">Sales Process Snapshot</CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Conversion velocity & funnel health for {currentMonthSnapshot.monthName}
                    </CardDescription>
                  </div>
                </div>
                <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-1 px-2.5 py-1 shadow-2xs">
                  <Sparkles className="h-3 w-3 text-[#eaf143]" aria-hidden="true" />
                  <span>{currentMonthSnapshot.monthName}</span>
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Executive summary of territory lead conversions, active discussions, and issued quotes for <strong>{currentMonthSnapshot.monthName}</strong>.
              </p>

              {/* Current Month High Level Metrics */}
              <div className="space-y-4 bg-slate-50/80 p-4 rounded-xl border border-slate-200/80">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      Monthly Conversion Rate
                    </span>
                    <div className="text-3xl font-extrabold text-[#095c7b] mt-0.5 tabular-nums tracking-tight">
                      {currentMonthSnapshot.conversionRate}%
                    </div>
                  </div>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-bold text-xs tabular-nums">
                    {currentMonthSnapshot.wonLeads} of {currentMonthSnapshot.totalLeads} Converted
                  </Badge>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={currentMonthSnapshot.conversionRate}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Monthly conversion rate: ${currentMonthSnapshot.conversionRate}%`}
                  className="w-full bg-slate-200/90 h-2.5 rounded-full overflow-hidden"
                >
                  <div
                    className="bg-gradient-to-r from-[#095c7b] via-teal-600 to-emerald-500 h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.max(8, currentMonthSnapshot.conversionRate)}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5 pt-1 text-center">
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                    <span className="text-[11px] text-slate-500 block font-semibold">Won Customers</span>
                    <span className="font-extrabold text-emerald-700 text-lg tabular-nums mt-0.5 block">
                      {currentMonthSnapshot.wonLeads}
                    </span>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                    <span className="text-[11px] text-slate-500 block font-semibold">In Discussion</span>
                    <span className="font-extrabold text-sky-700 text-lg tabular-nums mt-0.5 block">
                      {currentMonthSnapshot.inDiscussion}
                    </span>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                    <span className="text-[11px] text-slate-500 block font-semibold">Quotes Sent</span>
                    <span className="font-extrabold text-amber-700 text-lg tabular-nums mt-0.5 block">
                      {currentMonthSnapshot.quotesSent}
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="p-5 pt-0">
              <Button
                asChild
                className="w-full bg-[#095c7b] hover:bg-[#074861] text-white font-bold shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-2 h-11 rounded-xl text-sm"
              >
                <Link href="/sales-snapshot">
                  <BarChart3 className="h-4 w-4 text-[#eaf143]" aria-hidden="true" />
                  <span>View Sales Process Snapshot</span>
                  <ArrowRight className="h-4 w-4 ml-1" aria-hidden="true" />
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </div>

        {/* ROW 3: ENABLEMENT VIDEO & BOOK TRAINING SESSION WITH ALEYNA */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6" id="book-session">
          {/* LINK TO LOOM VIDEO (Bottom Left - 5 cols) */}
          <Card className="lg:col-span-5 flex flex-col border border-slate-200/90 shadow-sm hover:shadow-md transition-all bg-white overflow-hidden rounded-2xl">
            <CardHeader className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                    <Video className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">How to Use ProspectPlus</CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      On-demand video walkthrough for franchisees
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold text-xs py-0.5 px-2.5 rounded-full">
                  Training Guide
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                A step-by-step walkthrough of your dashboard — submitting leads, reading your territory pipeline, and understanding monthly conversion metrics.
              </p>

              {/* Embedded Loom Video Player */}
              <div
                className="relative w-full rounded-xl overflow-hidden shadow-inner border border-slate-200 bg-slate-950"
                style={{ position: 'relative', paddingBottom: '52.5%', height: 0 }}
              >
                <iframe
                  src="https://www.loom.com/embed/0728502b4cae4de98e553af04de9f98e"
                  frameBorder="0"
                  allowFullScreen
                  style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
                  title="ProspectPlus Franchisee Training"
                />
              </div>
            </CardContent>
            <CardFooter className="p-5 pt-0 flex flex-col sm:flex-row gap-2.5">
              <Button
                onClick={() => setIsVideoOpen(true)}
                className="flex-1 bg-[#095c7b] hover:bg-[#074861] text-white font-bold shadow-xs transition-all flex items-center justify-center gap-2 h-11 rounded-xl text-sm cursor-pointer"
              >
                <Play className="h-4 w-4 fill-[#eaf143] text-[#eaf143]" aria-hidden="true" />
                <span>Watch Fullscreen</span>
              </Button>
              <Button
                variant="outline"
                asChild
                className="flex-1 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10 font-bold transition-all flex items-center justify-center gap-1.5 h-11 rounded-xl text-sm"
              >
                <a
                  href="https://www.loom.com/share/0728502b4cae4de98e553af04de9f98e"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>Open in Loom</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
            </CardFooter>
          </Card>

          {/* BOOK SESSION WITH ALEYNA (Bottom Right - 7 cols) */}
          <Card className="lg:col-span-7 flex flex-col border border-slate-200/90 shadow-sm hover:shadow-md transition-all bg-white overflow-hidden rounded-2xl">
            <CardHeader className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">
                      Questions or Need 1-on-1 Training?
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Direct support from your MailPlus Lead Generation & Training Specialist
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs font-semibold py-0.5 px-2.5 rounded-full hidden sm:inline-flex items-center gap-1.5">
                  <Video className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  <span>Microsoft Teams</span>
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
              {/* Specialist Profile Card */}
              <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="h-12 w-12 rounded-full bg-[#095c7b] text-white flex items-center justify-center font-bold text-base border-2 border-[#eaf143] shadow-xs shrink-0">
                    AH
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-base text-slate-900">Aleyna Harnett</h4>
                      <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-semibold px-2 py-0">
                        Available
                      </Badge>
                    </div>
                    <p className="text-xs text-[#095c7b] font-bold mt-0.5">Lead Generation & Territory Training Specialist</p>
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                      <Mail className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      <span>aleyna.harnett@mailplus.com.au</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-1 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Live Calendar Sync</span>
                  <span className="text-[11px]">Mon – Fri (Excl. Public Holidays)</span>
                </div>
              </div>

              {/* Session Focus Pillars */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl border border-slate-200/80 bg-white flex items-start gap-2.5">
                  <Target className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-bold text-slate-800">Pipeline Review</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Prioritize hot leads & active trials</div>
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200/80 bg-white flex items-start gap-2.5">
                  <FileText className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-bold text-slate-800">Quotes & Trials</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Follow-up strategies for conversions</div>
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200/80 bg-white flex items-start gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="font-bold text-slate-800">CRM Walkthrough</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Submitting & managing territory leads</div>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="p-5 pt-0">
              <Button
                onClick={() => {
                  setBookingSuccess(false);
                  setBookingDate(tomorrow);
                  setIsBookingOpen(true);
                }}
                className="w-full bg-[#095c7b] hover:bg-[#074861] text-white font-bold shadow-xs hover:shadow-md transition-all flex items-center justify-center gap-2 h-11 rounded-xl text-sm cursor-pointer"
              >
                <CalendarIcon className="h-4 w-4 text-[#eaf143]" aria-hidden="true" />
                <span>Book a 1-on-1 Session with Aleyna</span>
              </Button>
            </CardFooter>
          </Card>
        </div>

        {/* LOOM VIDEO DIALOG MODAL */}
        <Dialog open={isVideoOpen} onOpenChange={setIsVideoOpen}>
          <DialogContent className="max-w-4xl w-full p-6 bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-[#095c7b] flex items-center gap-2">
                <Video className="h-5 w-5 text-[#095c7b]" aria-hidden="true" />
                ProspectPlus Franchisee Training Video
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Complete walkthrough of the ProspectPlus Franchisee Home, Lead Creation & Reporting workflow.
              </DialogDescription>
            </DialogHeader>
            <div
              className="w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-800 shadow-inner"
              style={{ position: 'relative', paddingBottom: '52.5%', height: 0 }}
            >
              <iframe
                src="https://www.loom.com/embed/0728502b4cae4de98e553af04de9f98e"
                frameBorder="0"
                allowFullScreen
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
                title="ProspectPlus Franchisee Training"
              />
            </div>
            <div className="flex justify-between items-center text-xs text-slate-500 pt-2">
              <span>Powered by Loom</span>
              <Button variant="ghost" size="sm" onClick={() => setIsVideoOpen(false)}>
                Close Video
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* BOOKING SCHEDULING DIALOG MODAL */}
        <Dialog open={isBookingOpen} onOpenChange={setIsBookingOpen}>
          <DialogContent className="max-w-xl w-full p-6 bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-[#095c7b] flex items-center gap-2">
                <CalendarCheck className="h-5 w-5 text-[#095c7b]" aria-hidden="true" />
                Schedule 1-on-1 Training Session with Aleyna
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Select your preferred date & time slot. Availability is fetched live from <strong>Aleyna Harnett&apos;s Teams Calendar</strong>. Bookings cannot be made for past or same day.
              </DialogDescription>
            </DialogHeader>

            {bookingSuccess ? (
              <div className="py-6 space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">Appointment Scheduled & Marked on Calendar!</h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  Your Teams training session with Aleyna Harnett has been booked for{' '}
                  <strong>{bookingDate?.toLocaleDateString()}</strong> at <strong>{selectedSlot}</strong>.
                </p>
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 flex flex-col items-center gap-2">
                  <div className="font-bold flex items-center gap-1.5 text-blue-800">
                    <Video className="h-4 w-4 text-blue-600" aria-hidden="true" /> Microsoft Teams Meeting Link Created
                  </div>
                  {confirmedJoinUrl && (
                    <a
                      href={confirmedJoinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#095c7b] font-bold underline hover:text-[#095c7b]/80 truncate max-w-full"
                    >
                      Click to Open Teams Meeting
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  A confirmation email has been sent. An automated email reminder will also be sent on the morning of your appointment.
                </p>
                <Button
                  onClick={() => setIsBookingOpen(false)}
                  className="bg-[#095c7b] hover:bg-[#095c7b]/90 text-white font-bold text-xs"
                >
                  Done
                </Button>
              </div>
            ) : (
              <div className="space-y-4 py-2">
                {/* Meeting Type Notice: Teams Only */}
                <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <Video className="h-5 w-5 text-blue-600 shrink-0" aria-hidden="true" />
                    <div>
                      <div className="font-bold text-blue-950">Meeting Type: Microsoft Teams Call</div>
                      <div className="text-blue-800 text-[11px]">Synced with aleyna.harnett@mailplus.com.au Teams Calendar</div>
                    </div>
                  </div>
                  <Badge className="bg-blue-600 text-white font-bold text-[10px]">Teams Only</Badge>
                </div>

                {/* Date & Time Slot Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Date Picker (NO SAME-DAY OR PAST DATES ALLOWED) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-slate-700">Select Date</Label>
                      <span className="text-[10px] text-amber-600 font-semibold">(Weekdays, excl. holidays)</span>
                    </div>
                    <div className="border rounded-xl p-1 bg-slate-50/50 flex justify-center">
                      <CalendarWidget
                        mode="single"
                        selected={bookingDate}
                        onSelect={(d) => {
                          if (d) setBookingDate(d);
                        }}
                        disabled={(date) => isBefore(date, startOfDay(addDays(new Date(), 1))) || isWeekendOrPublicHoliday(date)}
                        className="rounded-md"
                      />
                    </div>
                  </div>

                  {/* Time Slots Selector */}
                  <div className="space-y-2 flex flex-col justify-between">
                    <div>
                      <Label className="text-xs font-bold text-slate-700">
                        Aleyna&apos;s Teams Availability
                      </Label>
                      {loadingSlots ? (
                        <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 border rounded-xl mt-2 bg-slate-50">
                          <Loader />
                          <span>Checking Teams Calendar...</span>
                        </div>
                      ) : availableSlots.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2 mt-2 max-h-48 overflow-y-auto pr-1">
                          {availableSlots.map((slot) => {
                            const slotLabel = slot.formattedTime;
                            return (
                              <Button
                                key={slot.start}
                                type="button"
                                variant={selectedSlot === slotLabel ? 'default' : 'outline'}
                                onClick={() => setSelectedSlot(slotLabel)}
                                className={`text-xs font-bold justify-center h-10 ${
                                  selectedSlot === slotLabel
                                    ? 'bg-[#095c7b] text-white'
                                    : 'border-slate-300 hover:border-[#095c7b] text-slate-700'
                                }`}
                              >
                                <Clock className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                {slotLabel}
                              </Button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-4 border rounded-xl bg-amber-50/50 border-amber-200 text-amber-800 text-xs text-center space-y-1 mt-2">
                          <Info className="h-4 w-4 mx-auto text-amber-600" aria-hidden="true" />
                          <div className="font-bold">No Available Slots on this Date</div>
                          <div className="text-[11px] text-amber-700">Please select another date on the calendar.</div>
                        </div>
                      )}
                    </div>

                    {/* Summary Box */}
                    <div className="p-3 bg-slate-100 rounded-xl border text-xs space-y-1 mt-4">
                      <div className="text-slate-500 font-semibold">Booking Summary</div>
                      <div className="font-bold text-[#095c7b]">
                        {bookingDate ? bookingDate.toLocaleDateString('en-AU', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Select Date'}{' '}
                        at {selectedSlot}
                      </div>
                      <div className="text-slate-600 text-[11px]">Territory: {activeFranName}</div>
                    </div>
                  </div>
                </div>

                {/* Additional Attendees */}
                <div className="space-y-1.5">
                  <Label htmlFor="additional-emails" className="text-xs font-bold text-slate-700">
                    Additional Attendee Emails (Optional)
                  </Label>
                  <Input
                    id="additional-emails"
                    type="text"
                    placeholder="e.g. colleague@mailplus.com.au, manager@mailplus.com.au (separated by commas)"
                    value={additionalEmails}
                    onChange={(e) => setAdditionalEmails(e.target.value)}
                    className="text-xs h-9 bg-white"
                  />
                </div>

                {/* Optional Notes */}
                <div className="space-y-1.5">
                  <Label htmlFor="booking-notes" className="text-xs font-bold text-slate-700">
                    Session Focus / Notes (Optional)
                  </Label>
                  <Textarea
                    id="booking-notes"
                    placeholder="e.g. Lead verification questions, onboarding help, or pipeline review..."
                    value={bookingNotes}
                    onChange={(e) => setBookingNotes(e.target.value)}
                    className="text-xs min-h-[60px]"
                  />
                </div>

                {/* Action Buttons */}
                <div className="flex justify-end gap-2 pt-2 border-t">
                  <Button variant="ghost" size="sm" onClick={() => setIsBookingOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={handleConfirmTeamsBooking}
                    disabled={isSubmittingBooking || availableSlots.length === 0}
                    className="bg-[#095c7b] hover:bg-[#095c7b]/90 text-white font-bold text-xs h-10 px-5 flex items-center gap-2"
                  >
                    {isSubmittingBooking ? (
                      <Loader />
                    ) : (
                      <>
                        <Video className="h-4 w-4 text-[#eaf143]" aria-hidden="true" />
                        Confirm Teams Appointment
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* QUICK VIEW POP-UP DIALOG MODAL FOR METRIC CARDS */}
        <Dialog
          open={activeQuickViewModal !== null}
          onOpenChange={(open) => {
            if (!open) setActiveQuickViewModal(null);
          }}
        >
          <DialogContent className="max-w-3xl w-full p-6 bg-white rounded-2xl max-h-[85vh] flex flex-col">
            {activeQuickViewModal && (() => {
              let title = '';
              let subtitle = '';
              let icon = null;
              let badgeBg = '';

              if (activeQuickViewModal === 'won') {
                title = `Leads Won / Signed Up (${currentMonthSnapshot.monthName})`;
                subtitle = `Territory leads won or signed up in ${currentMonthSnapshot.monthName}`;
                icon = <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />;
                badgeBg = 'bg-emerald-100 text-emerald-800';
              } else if (activeQuickViewModal === 'quotes') {
                title = 'Quotes Sent Leads';
                subtitle = 'Territory leads with active quotes or proposals sent';
                icon = <FileText className="h-5 w-5 text-amber-600" aria-hidden="true" />;
                badgeBg = 'bg-amber-100 text-amber-800';
              } else if (activeQuickViewModal === 'trials') {
                title = 'Trials (ShipMate & LocalMile)';
                subtitle = 'Territory leads currently on active ShipMate or LocalMile trials';
                icon = <TrendingUp className="h-5 w-5 text-indigo-600" aria-hidden="true" />;
                badgeBg = 'bg-indigo-100 text-indigo-800';
              } else if (activeQuickViewModal === 'appointments') {
                title = 'Territory Appointments';
                subtitle = `Scheduled appointments for ${threeMonthWindowLabel}`;
                icon = <CalendarCheck className="h-5 w-5 text-teal-600" aria-hidden="true" />;
                badgeBg = 'bg-teal-100 text-teal-800';
              }

              return (
                <>
                  <DialogHeader className="pb-3 border-b">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-slate-100">{icon}</div>
                        <div>
                          <DialogTitle className="text-lg font-bold text-slate-900">{title}</DialogTitle>
                          <DialogDescription className="text-xs text-slate-500">{subtitle}</DialogDescription>
                        </div>
                      </div>
                      <Badge variant="secondary" className={`font-bold text-xs tabular-nums ${badgeBg}`}>
                        {quickViewItems.length} {activeQuickViewModal === 'appointments' ? 'Appointments' : 'Leads'}
                      </Badge>
                    </div>

                    {/* Search Bar */}
                    <div className="relative mt-3">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                      <Input
                        type="text"
                        aria-label="Search records"
                        placeholder={`Search ${activeQuickViewModal === 'appointments' ? 'appointments or leads' : 'company, contact or status'}...`}
                        value={quickViewSearch}
                        onChange={(e) => setQuickViewSearch(e.target.value)}
                        className="pl-9 text-xs h-9 bg-slate-50 border-slate-200"
                      />
                    </div>
                  </DialogHeader>

                  {/* Body Content List */}
                  <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1 max-h-[55vh]">
                    {loadingData ? (
                      <div className="py-12 flex justify-center">
                        <Loader />
                      </div>
                    ) : quickViewItems.length === 0 ? (
                      <div className="py-12 flex flex-col items-center justify-center text-center space-y-2 border-2 border-dashed rounded-xl bg-slate-50/50">
                        <Building2 className="h-8 w-8 text-slate-400" aria-hidden="true" />
                        <p className="text-xs font-semibold text-slate-600">No matching records found</p>
                        <p className="text-[11px] text-slate-400">
                          {quickViewSearch ? 'Try a different search term.' : 'There are currently no records in this section.'}
                        </p>
                      </div>
                    ) : activeQuickViewModal === 'appointments' ? (
                      quickViewItems.map((appt: any) => {
                        const rawName = appt.leadName && appt.leadName !== 'Unknown Lead' ? appt.leadName : null;
                        const leadCompanyName =
                          appt.isTraining || appt.type === 'Teams Training Session' || !rawName
                            ? 'Prospect+ Training x Aleyna'
                            : rawName || leadsMap.get(appt.leadId) || 'Prospect+ Training x Aleyna';
                        const isTeams = appt.isTeams || appt.type === 'Teams Training Session' || appt.meetingType === 'teams';
                        const status = appt.appointmentStatus || 'Scheduled';

                        const apptDate = appt.duedate ? new Date(appt.duedate) : appt.appointmentDate ? new Date(appt.appointmentDate) : null;
                        let dateFormatted = 'N/A';
                        if (apptDate && !isNaN(apptDate.getTime())) {
                          dateFormatted = `${apptDate.toLocaleDateString('en-AU', { weekday: 'short', month: 'short', day: 'numeric' })}${appt.starttime ? ` at ${appt.starttime}` : ''}`;
                        }

                        return (
                          <div
                            key={appt.id}
                            className="p-3.5 rounded-xl border bg-white hover:border-[#095c7b]/40 transition-all shadow-xs flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                                {isTeams ? <Video className="h-4 w-4 text-blue-600" aria-hidden="true" /> : <CalendarIcon className="h-4 w-4" aria-hidden="true" />}
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-bold text-slate-900 truncate">{leadCompanyName}</h4>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                                  <span className="flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-[#095c7b]" aria-hidden="true" /> {dateFormatted}
                                  </span>
                                  <span aria-hidden="true">•</span>
                                  <span>Host: {appt.assignedTo || 'Aleyna Harnett'}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <Badge variant="outline" className="text-[10px] font-semibold">
                                {status}
                              </Badge>
                              {status !== 'Completed' && status !== 'Cancelled' && status !== 'No Show' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setApptToCancel(appt);
                                    setCancelReason('');
                                    setIsCancelModalOpen(true);
                                  }}
                                  className="h-8 text-xs text-rose-600 font-bold hover:text-rose-800 flex items-center gap-1"
                                >
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      quickViewItems.map((lead: any) => {
                        const contactName = lead.contactPerson || lead.contactName || (lead.firstName ? `${lead.firstName || ''} ${lead.lastName || ''}`.trim() : null);
                        const contactPhone = lead.phone || lead.customerPhone;
                        const contactEmail = lead.email || lead.customerServiceEmail;
                        const location = [lead.suburb, lead.state].filter(Boolean).join(', ');

                        return (
                          <div
                            key={lead.id}
                            className="p-3.5 rounded-xl border bg-white hover:border-[#095c7b]/40 transition-all shadow-xs flex items-center justify-between gap-3 text-xs group"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                                <Building2 className="h-4 w-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h4 className="font-bold text-slate-900 group-hover:text-[#095c7b] transition-colors truncate">
                                    {lead.companyName}
                                  </h4>
                                  {lead.status && (
                                    <Badge className="bg-[#095c7b]/10 text-[#095c7b] text-[10px] font-bold shrink-0">
                                      {lead.status}
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
                                  {contactName && <span>Contact: <strong>{contactName}</strong></span>}
                                  {contactPhone && <span>Phone: {contactPhone}</span>}
                                  {contactEmail && <span className="truncate max-w-[200px]">Email: {contactEmail}</span>}
                                  {location && <span>Location: {location}</span>}
                                </div>
                              </div>
                            </div>

                            <Button
                              variant="outline"
                              size="sm"
                              asChild
                              className="h-8 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10 font-bold shrink-0"
                            >
                              <Link href={`/leads/${lead.id}`} className="flex items-center gap-1">
                                View Lead <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </Button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              );
            })()}
          </DialogContent>
        </Dialog>

        {/* CANCELLATION CONFIRMATION DIALOG MODAL */}
        <Dialog open={isCancelModalOpen} onOpenChange={setIsCancelModalOpen}>
          <DialogContent className="max-w-md w-full p-6 bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold text-rose-600 flex items-center gap-2">
                <XCircle className="h-5 w-5 text-rose-600" aria-hidden="true" />
                Cancel Booked Appointment
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Are you sure you want to cancel this appointment? This will notify <strong>Aleyna Harnett</strong> and remove the event from Outlook / Google calendars.
              </DialogDescription>
            </DialogHeader>

            {apptToCancel && (
              <div className="space-y-4 py-2">
                {/* Summary Card */}
                <div className="p-3.5 bg-slate-50 border rounded-xl text-xs space-y-1.5">
                  <div className="font-bold text-slate-900">
                    {apptToCancel.isTraining || apptToCancel.type === 'Teams Training Session' || !apptToCancel.leadName || apptToCancel.leadName === 'Unknown Lead'
                      ? 'Prospect+ Training x Aleyna'
                      : apptToCancel.leadName || leadsMap.get(apptToCancel.leadId) || 'Prospect+ Training x Aleyna'}
                  </div>
                  <div className="text-slate-600 flex items-center gap-1.5 text-[11px]">
                    <Clock className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                    <span>
                      {apptToCancel.duedate ? new Date(apptToCancel.duedate).toLocaleDateString('en-AU', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Scheduled Date'}
                      {apptToCancel.starttime ? ` at ${apptToCancel.starttime}` : ''}
                    </span>
                  </div>
                  <div className="text-slate-500 text-[11px]">
                    Host: <strong>{apptToCancel.assignedTo || 'Aleyna Harnett'}</strong>
                  </div>
                </div>

                {/* Cancellation Reason */}
                <div className="space-y-1.5">
                  <Label htmlFor="cancel-reason" className="text-xs font-bold text-slate-700">
                    Reason for cancellation (Optional)
                  </Label>
                  <Textarea
                    id="cancel-reason"
                    placeholder="e.g. Schedule conflict, client rescheduled, or no longer needed..."
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="text-xs min-h-[70px]"
                  />
                </div>

                {/* Action Buttons */}
                <div className="flex justify-end gap-2 pt-2 border-t">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsCancelModalOpen(false)}
                    disabled={isSubmittingCancel}
                  >
                    Keep Appointment
                  </Button>
                  <Button
                    onClick={handleCancelAppointment}
                    disabled={isSubmittingCancel}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs h-9 px-4 flex items-center gap-1.5"
                  >
                    {isSubmittingCancel ? (
                      <Loader />
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        Confirm Cancellation
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
