"use client";

import { useEffect, useState, useMemo } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/hooks/use-auth";
import { useExportAccess } from "@/hooks/use-export-access";
import { ExportRestrictedBanner, ExportRequestDialog } from "@/components/shared/export-request-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { FullScreenLoader } from "@/components/ui/loader";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { AnimatedMetric } from "@/components/ui/animated-number";
import { Badge } from "@/components/ui/badge";
import { UserBadge } from "@/components/ui/user-badge";
import { getUserColor } from "@/lib/user-colors";
import { Button } from "@/components/ui/button";
import {
  Ticket,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldAlert,
  HelpCircle,
  Truck,
  Building2,
  Mail,
  Phone,
  Laptop,
  ArrowRight,
  TrendingUp,
  MapPin,
  Barcode,
  Download,
  Search,
  Filter,
  X,
  Calendar,
  UserCheck,
  Package,
  Send,
  BarChart3,
  Flame,
  Crown,
  Users,
  Gauge,
  CalendarClock,
  Layers,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight
} from "lucide-react";
import {
  AreaChart,
  Area,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import type { DateRange } from "react-day-picker";
import { startOfDay, endOfDay, startOfMonth, endOfMonth, format } from "date-fns";
import { ApplyFiltersButton, onFilterKeyDown } from "@/components/ui/apply-filters-button";
import { useStagedFilters } from "@/hooks/use-staged-filters";
import Link from "next/link";
import { collection, onSnapshot, query } from "firebase/firestore";
import { firestore as db } from "@/lib/firebase";

export default function TicketReportingPage() {
  const { userProfile, loading } = useAuth();
  const exportAccess = useExportAccess("tickets", "Ticket Reporting");
  const { canView } = usePermissions();
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  type TicketTableSortKey =
    | "createdAt"
    | "ticketNumber"
    | "trackingIdentifier"
    | "createdBy"
    | "source"
    | "receiverName"
    | "newReceiverName"
    | "newReceiverAddress"
    | "status"
    | "sla";
  const [tableSort, setTableSort] = useState<{
    key: TicketTableSortKey;
    dir: "asc" | "desc";
  }>({ key: "createdAt", dir: "desc" });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const defaultCreatedDateRange = useMemo<DateRange>(() => {
    const now = new Date();
    return {
      from: startOfMonth(now),
      to: endOfMonth(now),
    };
  }, []);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    selectedSource: string;
    selectedSlaFilter: string;
    selectedRaisedBy: string;
    selectedServiceType: string;
    selectedCreatedBy: string;
    selectedStatus: string;
    selectedPriority: string;
    selectedCustomerTier: string;
    selectedAssignee: string;
    selectedCompany: string;
    selectedFranchisee: string;
    selectedState: string;
    selectedEnquiryType: string;
    incorrectAddressOnly: boolean;
    overdueFollowUpOnly: boolean;
    masterCaseOnly: boolean;
    damagedOnly: boolean;
    lostInTransitOnly: boolean;
    createdDateRange: DateRange | undefined;
  }>({
    searchQuery: "",
    selectedSource: "all",
    selectedSlaFilter: "all",
    selectedRaisedBy: "all",
    selectedServiceType: "all",
    selectedCreatedBy: "all",
    selectedStatus: "all",
    selectedPriority: "all",
    selectedCustomerTier: "all",
    selectedAssignee: "all",
    selectedCompany: "all",
    selectedFranchisee: "all",
    selectedState: "all",
    selectedEnquiryType: "all",
    incorrectAddressOnly: false,
    overdueFollowUpOnly: false,
    masterCaseOnly: false,
    damagedOnly: false,
    lostInTransitOnly: false,
    createdDateRange: defaultCreatedDateRange,
  });

  // Load all tickets in real-time
  useEffect(() => {
    if (loading || !userProfile) return;

    const q = query(collection(db, "tickets"));
    const unsub = onSnapshot(q, (snap) => {
      const list: any[] = [];
      snap.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      setTickets(list);
      setLoadingTickets(false);
    }, (err) => {
      console.error("Failed to fetch tickets for reporting:", err);
      setLoadingTickets(false);
    });

    return () => unsub();
  }, [userProfile, loading]);

  // SLA Calculation Helper
  const getSlaState = (ticket: any) => {
    const isPaused =
      ticket.status === "Awaiting Operations" ||
      ticket.status === "Awaiting IT" ||
      ticket.status === "Closed" ||
      ticket.status === "Resolved" ||
      ticket.status === "Lost in Transit" ||
      ticket.status === "Damaged";

    if (isPaused) {
      return "Resolved / Paused";
    }

    const lastUpdate = ticket.updatedAt || ticket.createdAt;
    const time = lastUpdate?.toDate
      ? lastUpdate.toDate()
      : lastUpdate
        ? new Date(lastUpdate)
        : null;

    if (!time || isNaN(time.getTime())) {
      return "Within SLA";
    }

    const diffMs = Date.now() - time.getTime();
    const ageHours = diffMs / (1000 * 60 * 60);

    if (ageHours > 24) {
      return "Breached";
    } else if (ageHours > 12) {
      return "Approaching SLA";
    }
    return "Within SLA";
  };

  const getTicketCreatedAt = (ticket: any): Date | null => {
    const raw = ticket.createdAt;
    if (!raw) return null;
    if (typeof raw.toDate === "function") return raw.toDate();
    if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
    if (typeof raw === "object" && typeof raw.seconds === "number") {
      return new Date(raw.seconds * 1000);
    }
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  const getTicketServiceType = (ticket: any): string => {
    const raw = String(ticket.trackingData?.serviceType || ticket.serviceType || "").trim();
    if (!raw || raw.toUpperCase() === "N/A") return "Unspecified";
    return raw;
  };

  const getTicketCreatorLabel = (ticket: any): string => {
    const explicitName = String(ticket.createdByName || "").trim();
    if (explicitName && explicitName !== "Website" && explicitName !== "CRM Staff") {
      return explicitName;
    }
    if (ticket.createdBy === "website") {
      return "Website";
    }
    if (
      ticket.createdViaWebsiteApi === true &&
      (!ticket.assignedUser || ticket.assignedUser === "unassigned")
    ) {
      return "Website";
    }
    if (explicitName) return explicitName;
    const src = String(ticket.source || "CRM").trim();
    return src === "CRM" ? "CRM Staff" : `CRM (${src})`;
  };

  const getTicketSlaLabel = (ticket: any): string => {
    const status = ticket.status || "Open";
    const sla = getSlaState(ticket);
    if (sla === "Resolved / Paused") {
      return status === "Awaiting Operations" || status === "Awaiting IT" ? "Paused" : "Resolved";
    }
    return sla;
  };

  const serviceTypeOptions = useMemo(() => {
    const unique = new Set<string>();
    tickets.forEach((t) => unique.add(getTicketServiceType(t)));
    const sorted = Array.from(unique).sort((a, b) => a.localeCompare(b));
    return [
      { value: "all", label: "All Service Types" },
      ...sorted.map((s) => ({ value: s, label: s })),
    ];
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (appliedFilters.createdDateRange?.from || appliedFilters.createdDateRange?.to) {
        const createdAt = getTicketCreatedAt(t);
        if (!createdAt) return false;
        const from = appliedFilters.createdDateRange.from;
        const to = appliedFilters.createdDateRange.to ?? from;
        if (from && createdAt < startOfDay(from)) return false;
        if (to && createdAt > endOfDay(to)) return false;
      }
      if (appliedFilters.selectedSource !== "all") {
        const src = t.source || "CRM";
        if (appliedFilters.selectedSource === "Website" && src !== "Website" && src !== "Portal (StarTrack)") return false;
        if (appliedFilters.selectedSource !== "Website" && src !== appliedFilters.selectedSource) return false;
      }
      if (appliedFilters.selectedSlaFilter !== "all") {
        const sla = getSlaState(t);
        if (sla !== appliedFilters.selectedSlaFilter) return false;
      }
      if (appliedFilters.selectedRaisedBy !== "all") {
        const raisedBy = t.raisedBy || "Receiver";
        if (raisedBy !== appliedFilters.selectedRaisedBy) return false;
      }
      if (appliedFilters.selectedServiceType !== "all") {
        if (getTicketServiceType(t) !== appliedFilters.selectedServiceType) return false;
      }
      if (appliedFilters.selectedCreatedBy !== "all") {
        if (getTicketCreatorLabel(t) !== appliedFilters.selectedCreatedBy) return false;
      }
      if (appliedFilters.selectedStatus !== "all") {
        if ((t.status || "Open") !== appliedFilters.selectedStatus) return false;
      }
      if (appliedFilters.selectedPriority !== "all") {
        const pRaw = String(t.priority || "Standard").toLowerCase();
        const pKey = pRaw === "urgent" ? "Urgent" : pRaw === "high" ? "High" : "Standard";
        if (pKey !== appliedFilters.selectedPriority) return false;
      }
      if (appliedFilters.selectedCustomerTier !== "all") {
        const tierRaw = t.customerTier || "Standard";
        const tierKey = tierRaw === "VIP" || tierRaw === "National Account" ? tierRaw : "Standard";
        if (tierKey !== appliedFilters.selectedCustomerTier) return false;
      }
      if (appliedFilters.selectedAssignee !== "all") {
        const assignee = (t.assignedUserName || t.assignedUser || "").trim() || "Unassigned";
        if (assignee !== appliedFilters.selectedAssignee) return false;
      }
      if (appliedFilters.selectedCompany !== "all") {
        const company = (t.customerCompany || t.companyName || t.customerName || "").trim();
        if (company !== appliedFilters.selectedCompany) return false;
      }
      if (appliedFilters.selectedFranchisee !== "all") {
        const fran = (t.franchisee || "").trim();
        if (fran !== appliedFilters.selectedFranchisee) return false;
      }
      if (appliedFilters.selectedState !== "all") {
        const addr = String(t.receiverAddress || "");
        const stateMatch = addr.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/i);
        const st = stateMatch ? stateMatch[1].toUpperCase() : "";
        if (st !== appliedFilters.selectedState) return false;
      }
      if (appliedFilters.selectedEnquiryType !== "all") {
        const types = Array.isArray(t.enquiryType)
          ? t.enquiryType.map((eq: string) => eq || "Other")
          : [t.enquiryType || "Other"];
        if (!types.includes(appliedFilters.selectedEnquiryType)) return false;
      }
      if (appliedFilters.incorrectAddressOnly && t.hasNewReceiverDetails !== true) {
        return false;
      }
      if (appliedFilters.masterCaseOnly && t.isMasterCase !== true) {
        return false;
      }
      if (appliedFilters.overdueFollowUpOnly) {
        const status = t.status || "Open";
        const isClosedVal =
          status === "Closed" ||
          status === "Resolved" ||
          status === "Lost in Transit" ||
          status === "Damaged";
        if (isClosedVal || !t.followUpDate) return false;
        const followUp = new Date(t.followUpDate);
        if (Number.isNaN(followUp.getTime()) || followUp.getTime() >= startOfDay(new Date()).getTime()) {
          return false;
        }
      }
      if (appliedFilters.damagedOnly) {
        const status = t.status || "Open";
        const isEnquiryDamaged = Array.isArray(t.enquiryType)
          ? t.enquiryType.includes("Damaged Item")
          : t.enquiryType === "Damaged Item";
        if (!(status === "Damaged" || isEnquiryDamaged || t.issueCategory?.includes("Damaged Item"))) {
          return false;
        }
      }
      if (appliedFilters.lostInTransitOnly) {
        const status = t.status || "Open";
        const isEnquiryLost = Array.isArray(t.enquiryType)
          ? t.enquiryType.includes("Lost Item")
          : t.enquiryType === "Lost Item";
        if (!(status === "Lost in Transit" || isEnquiryLost || t.issueCategory?.includes("Lost Item"))) {
          return false;
        }
      }
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase();
        const matchesTicketNo = String(t.ticketNumber || "").toLowerCase().includes(q);
        const matchesBarcode = String(t.trackingIdentifier || "").toLowerCase().includes(q);
        const matchesReceiver = String(t.receiverName || "").toLowerCase().includes(q) || String(t.newReceiverName || "").toLowerCase().includes(q);
        const matchesCompany = String(t.customerCompany || t.companyName || t.customerName || "").toLowerCase().includes(q);
        if (!matchesTicketNo && !matchesBarcode && !matchesReceiver && !matchesCompany) return false;
      }
      return true;
    });
  }, [tickets, appliedFilters]);

  // Compute stats
  const stats = useMemo(() => {
    let total = filteredTickets.length;
    let open = 0;
    let resolved = 0;
    let damaged = 0;
    let lostInTransit = 0;
    let incorrectReceiver = 0;

    let withinSla = 0;
    let approachingSla = 0;
    let breachedSla = 0;
    let pausedSla = 0;

    const statusCounts: Record<string, number> = {};
    const sourceCounts: Record<string, number> = {};
    const createdByCounts: Record<string, number> = {};
    const enquiryCounts: Record<string, number> = {};
    const raisedByCounts: Record<string, number> = {
      Receiver: 0,
      Customer: 0,
      "Delivery Carriers": 0,
      Other: 0,
    };
    const priorityCounts: Record<string, number> = {
      Urgent: 0,
      High: 0,
      Standard: 0,
    };
    const tierCounts: Record<string, number> = {
      VIP: 0,
      "National Account": 0,
      Standard: 0,
    };
    const assigneeCounts: Record<string, number> = {};
    const companyCounts: Record<string, number> = {};
    const serviceTypeCounts: Record<string, number> = {};
    const franchiseeCounts: Record<string, number> = {};
    const stateCounts: Record<string, number> = {};
    const dailyCreationCounts: Record<string, { label: string; count: number; sortKey: number }> = {};
    let totalOpenAgeHours = 0;
    let openWithAgeCount = 0;
    let unassignedCount = 0;
    let overdueFollowUps = 0;
    let masterCaseCount = 0;
    const todayStart = startOfDay(new Date()).getTime();

    filteredTickets.forEach((t) => {
      // Status categorization
      const status = t.status || "Open";
      statusCounts[status] = (statusCounts[status] || 0) + 1;

      const isClosedVal =
        status === "Closed" ||
        status === "Resolved" ||
        status === "Lost in Transit" ||
        status === "Damaged";

      if (isClosedVal) {
        resolved++;
      } else {
        open++;
        const createdAt = getTicketCreatedAt(t);
        if (createdAt) {
          totalOpenAgeHours += Math.max(0, (Date.now() - createdAt.getTime()) / (1000 * 60 * 60));
          openWithAgeCount++;
        }
        if (t.followUpDate) {
          const followUp = new Date(t.followUpDate);
          if (!Number.isNaN(followUp.getTime()) && followUp.getTime() < todayStart) {
            overdueFollowUps++;
          }
        }
      }

      // Damaged/Lost specifics
      const isEnquiryDamaged = Array.isArray(t.enquiryType)
        ? t.enquiryType.includes("Damaged Item")
        : t.enquiryType === "Damaged Item";
      const isEnquiryLost = Array.isArray(t.enquiryType)
        ? t.enquiryType.includes("Lost Item")
        : t.enquiryType === "Lost Item";

      if (status === "Damaged" || isEnquiryDamaged || t.issueCategory?.includes("Damaged Item")) {
        damaged++;
      }
      if (status === "Lost in Transit" || isEnquiryLost || t.issueCategory?.includes("Lost Item")) {
        lostInTransit++;
      }

      // Incorrect receiver details flag
      if (t.hasNewReceiverDetails === true) {
        incorrectReceiver++;
      }

      // SLA states
      const sla = getSlaState(t);
      if (sla === "Within SLA") withinSla++;
      else if (sla === "Approaching SLA") approachingSla++;
      else if (sla === "Breached") breachedSla++;
      else if (sla === "Resolved / Paused") pausedSla++;

      // Source counts
      const source = t.source || "CRM";
      sourceCounts[source] = (sourceCounts[source] || 0) + 1;

      // Created By counts
      const creatorLabel = getTicketCreatorLabel(t);
      createdByCounts[creatorLabel] = (createdByCounts[creatorLabel] || 0) + 1;

      // Raised By (Sender vs Receiver) counts
      const raisedBy = t.raisedBy || "Receiver";
      raisedByCounts[raisedBy] = (raisedByCounts[raisedBy] || 0) + 1;

      // Priority & Customer Tier
      const priorityRaw = String(t.priority || "Standard").toLowerCase();
      const priorityKey =
        priorityRaw === "urgent" ? "Urgent" : priorityRaw === "high" ? "High" : "Standard";
      priorityCounts[priorityKey] = (priorityCounts[priorityKey] || 0) + 1;

      const tierRaw = t.customerTier || "Standard";
      const tierKey =
        tierRaw === "VIP" || tierRaw === "National Account" ? tierRaw : "Standard";
      tierCounts[tierKey] = (tierCounts[tierKey] || 0) + 1;

      // Assigned Staff
      const assignee = (t.assignedUserName || t.assignedUser || "").trim();
      if (!assignee) {
        unassignedCount++;
        assigneeCounts["Unassigned"] = (assigneeCounts["Unassigned"] || 0) + 1;
      } else {
        assigneeCounts[assignee] = (assigneeCounts[assignee] || 0) + 1;
      }

      // Customer Company
      const company = (t.customerCompany || t.companyName || t.customerName || "").trim();
      if (company) {
        companyCounts[company] = (companyCounts[company] || 0) + 1;
      }

      // Delivery Speed / Service Type
      const svc = getTicketServiceType(t);
      serviceTypeCounts[svc] = (serviceTypeCounts[svc] || 0) + 1;

      // Franchisee / Hub
      const fran = (t.franchisee || "").trim();
      if (fran && fran !== "N/A") {
        franchiseeCounts[fran] = (franchiseeCounts[fran] || 0) + 1;
      }

      // Master Cases
      if (t.isMasterCase === true) {
        masterCaseCount++;
      }

      // Destination State (from receiverAddress)
      const addr = String(t.receiverAddress || "");
      const stateMatch = addr.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/i);
      if (stateMatch) {
        const st = stateMatch[1].toUpperCase();
        stateCounts[st] = (stateCounts[st] || 0) + 1;
      }

      // Daily creation trend
      const createdAt = getTicketCreatedAt(t);
      if (createdAt) {
        const dayKey = format(createdAt, "yyyy-MM-dd");
        const label = format(createdAt, "dd MMM");
        if (!dailyCreationCounts[dayKey]) {
          dailyCreationCounts[dayKey] = { label, count: 0, sortKey: startOfDay(createdAt).getTime() };
        }
        dailyCreationCounts[dayKey].count++;
      }

      // Enquiry type
      if (Array.isArray(t.enquiryType)) {
        t.enquiryType.forEach((eq: string) => {
          const key = eq || "Other";
          enquiryCounts[key] = (enquiryCounts[key] || 0) + 1;
        });
      } else {
        const enquiry = t.enquiryType || "Other";
        enquiryCounts[enquiry] = (enquiryCounts[enquiry] || 0) + 1;
      }
    });

    return {
      total,
      open,
      resolved,
      damaged,
      lostInTransit,
      incorrectReceiver,
      withinSla,
      approachingSla,
      breachedSla,
      pausedSla,
      statusCounts,
      sourceCounts,
      createdByCounts,
      enquiryCounts,
      raisedByCounts,
      priorityCounts,
      tierCounts,
      assigneeCounts,
      companyCounts,
      serviceTypeCounts,
      franchiseeCounts,
      stateCounts,
      dailyCreationCounts,
      avgOpenAgeHours: openWithAgeCount > 0 ? Math.round(totalOpenAgeHours / openWithAgeCount) : 0,
      unassignedCount,
      overdueFollowUps,
      masterCaseCount,
    };
  }, [filteredTickets]);

  const ENQUIRY_CHART_COLORS = [
    "#095c7b",
    "#0d9488",
    "#0284c7",
    "#d97706",
    "#e11d48",
    "#7c3aed",
    "#1A3D33",
  ];
  const ENQUIRY_OTHER_COLOR = "#64748b";

  const enquiryChartData = useMemo(() => {
    const totalTags = Object.values(stats.enquiryCounts).reduce((sum, n) => sum + n, 0);
    return Object.entries(stats.enquiryCounts)
      .map(([name, count]) => {
        const rawPct = totalTags > 0 ? (count / totalTags) * 100 : 0;
        const pctLabel = rawPct > 0 && rawPct < 1 ? "<1%" : `${Math.round(rawPct)}%`;
        return {
          name,
          count,
          percentage: Math.round(rawPct),
          pctLabel,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [stats.enquiryCounts]);

  const enquiryDonutData = useMemo(() => {
    const top = enquiryChartData.slice(0, 7).map((item, idx) => ({
      ...item,
      color: ENQUIRY_CHART_COLORS[idx % ENQUIRY_CHART_COLORS.length],
    }));
    const rest = enquiryChartData.slice(7);
    if (rest.length > 0) {
      const restCount = rest.reduce((sum, item) => sum + item.count, 0);
      const totalTags = enquiryChartData.reduce((sum, item) => sum + item.count, 0);
      const rawPct = totalTags > 0 ? (restCount / totalTags) * 100 : 0;
      top.push({
        name: `Other Categories (${rest.length})`,
        count: restCount,
        percentage: Math.round(rawPct),
        pctLabel: rawPct > 0 && rawPct < 1 ? "<1%" : `${Math.round(rawPct)}%`,
        color: ENQUIRY_OTHER_COLOR,
      });
    }
    return top;
  }, [enquiryChartData]);

  const dailyTrendData = useMemo(() => {
    return Object.values(stats.dailyCreationCounts)
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(-30);
  }, [stats.dailyCreationCounts]);

  const topAssignees = useMemo(() => {
    return Object.entries(stats.assigneeCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [stats.assigneeCounts]);

  const topCompanies = useMemo(() => {
    return Object.entries(stats.companyCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [stats.companyCounts]);

  const serviceTypeEntries = useMemo(() => {
    return Object.entries(stats.serviceTypeCounts).sort((a, b) => b[1] - a[1]);
  }, [stats.serviceTypeCounts]);

  const topFranchisees = useMemo(() => {
    return Object.entries(stats.franchiseeCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [stats.franchiseeCounts]);

  const stateEntries = useMemo(() => {
    return Object.entries(stats.stateCounts).sort((a, b) => b[1] - a[1]);
  }, [stats.stateCounts]);

  const createdByEntries = useMemo(() => {
    return Object.entries(stats.createdByCounts).sort((a, b) => b[1] - a[1]);
  }, [stats.createdByCounts]);

  const sortedFilteredTickets = useMemo(() => {
    const getSortValue = (t: any, key: TicketTableSortKey): string | number => {
      switch (key) {
        case "createdAt": {
          const dt = getTicketCreatedAt(t);
          return dt ? dt.getTime() : 0;
        }
        case "ticketNumber":
          return String(t.ticketNumber || t.id || "");
        case "trackingIdentifier":
          return String(t.trackingIdentifier || "");
        case "createdBy":
          return getTicketCreatorLabel(t);
        case "source":
          return String(t.source || "CRM");
        case "receiverName":
          return String(t.receiverName || "");
        case "newReceiverName":
          return String(t.newReceiverName || "");
        case "newReceiverAddress":
          return String(t.newReceiverAddress || "");
        case "status":
          return String(t.status || "Open");
        case "sla":
          return getTicketSlaLabel(t);
      }
    };
    return [...filteredTickets].sort((a, b) => {
      const valA = getSortValue(a, tableSort.key);
      const valB = getSortValue(b, tableSort.key);
      let cmp = 0;
      if (typeof valA === "number" && typeof valB === "number") {
        cmp = valA - valB;
      } else {
        cmp = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: "base" });
      }
      return tableSort.dir === "asc" ? cmp : -cmp;
    });
  }, [filteredTickets, tableSort]);

  const handleTableSort = (key: TicketTableSortKey) => {
    setTableSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "createdAt" ? "desc" : "asc" }
    );
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(sortedFilteredTickets.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTickets = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedFilteredTickets.slice(start, start + pageSize);
  }, [sortedFilteredTickets, safePage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredTickets.length]);

  const activeDrillDownChips = useMemo(() => {
    const chips: Array<{ label: string; clear: () => void }> = [];
    if (appliedFilters.selectedCreatedBy !== "all") {
      chips.push({ label: `Created By: ${appliedFilters.selectedCreatedBy}`, clear: () => applyFilters((p) => ({ ...p, selectedCreatedBy: "all" })) });
    }
    if (appliedFilters.selectedStatus !== "all") {
      chips.push({ label: `Status: ${appliedFilters.selectedStatus}`, clear: () => applyFilters((p) => ({ ...p, selectedStatus: "all" })) });
    }
    if (appliedFilters.selectedPriority !== "all") {
      chips.push({ label: `Priority: ${appliedFilters.selectedPriority}`, clear: () => applyFilters((p) => ({ ...p, selectedPriority: "all" })) });
    }
    if (appliedFilters.selectedCustomerTier !== "all") {
      chips.push({ label: `Tier: ${appliedFilters.selectedCustomerTier}`, clear: () => applyFilters((p) => ({ ...p, selectedCustomerTier: "all" })) });
    }
    if (appliedFilters.selectedAssignee !== "all") {
      chips.push({ label: `Assignee: ${appliedFilters.selectedAssignee}`, clear: () => applyFilters((p) => ({ ...p, selectedAssignee: "all" })) });
    }
    if (appliedFilters.selectedCompany !== "all") {
      chips.push({ label: `Account: ${appliedFilters.selectedCompany}`, clear: () => applyFilters((p) => ({ ...p, selectedCompany: "all" })) });
    }
    if (appliedFilters.selectedFranchisee !== "all") {
      chips.push({ label: `Franchisee: ${appliedFilters.selectedFranchisee}`, clear: () => applyFilters((p) => ({ ...p, selectedFranchisee: "all" })) });
    }
    if (appliedFilters.selectedState !== "all") {
      chips.push({ label: `State: ${appliedFilters.selectedState}`, clear: () => applyFilters((p) => ({ ...p, selectedState: "all" })) });
    }
    if (appliedFilters.selectedEnquiryType !== "all") {
      chips.push({ label: `Enquiry: ${appliedFilters.selectedEnquiryType}`, clear: () => applyFilters((p) => ({ ...p, selectedEnquiryType: "all" })) });
    }
    if (appliedFilters.incorrectAddressOnly) {
      chips.push({ label: "Incorrect Address Only", clear: () => applyFilters((p) => ({ ...p, incorrectAddressOnly: false })) });
    }
    if (appliedFilters.overdueFollowUpOnly) {
      chips.push({ label: "Overdue Follow-ups", clear: () => applyFilters((p) => ({ ...p, overdueFollowUpOnly: false })) });
    }
    if (appliedFilters.masterCaseOnly) {
      chips.push({ label: "Master Cases Only", clear: () => applyFilters((p) => ({ ...p, masterCaseOnly: false })) });
    }
    if (appliedFilters.damagedOnly) {
      chips.push({ label: "Damaged Packages", clear: () => applyFilters((p) => ({ ...p, damagedOnly: false })) });
    }
    if (appliedFilters.lostInTransitOnly) {
      chips.push({ label: "Lost In Transit", clear: () => applyFilters((p) => ({ ...p, lostInTransitOnly: false })) });
    }
    return chips;
  }, [appliedFilters, applyFilters]);

  const handleExportCsv = () => {
    if (filteredTickets.length === 0) return;
    const grant = exportAccess.getApprovedGrant("Ticket Reporting CSV");
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest("Ticket Reporting CSV", `${filteredTickets.length} tickets`);
      return;
    }
    const headers = ["Ticket No", "Barcode / ID", "Created Date", "Created By", "Service Type", "Franchisee", "Raised By", "Priority", "Customer Tier", "Assigned To", "Status", "SLA State", "Source", "Original Recipient", "Corrected Recipient", "Corrected Address"];
    const escapeCsv = (val: any) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = filteredTickets.map((t) => {
      const createdAt = getTicketCreatedAt(t);
      return [
        escapeCsv(t.ticketNumber || t.id),
        escapeCsv(t.trackingIdentifier || "N/A"),
        escapeCsv(createdAt ? createdAt.toISOString() : "N/A"),
        escapeCsv(getTicketCreatorLabel(t)),
        escapeCsv(getTicketServiceType(t)),
        escapeCsv(t.franchisee || "N/A"),
        escapeCsv(t.raisedBy || "Receiver"),
        escapeCsv(t.priority || "Standard"),
        escapeCsv(t.customerTier || "Standard"),
        escapeCsv(t.assignedUserName || t.assignedUser || "Unassigned"),
        escapeCsv(t.status || "Open"),
        escapeCsv(getSlaState(t)),
        escapeCsv(t.source || "CRM"),
        escapeCsv(t.receiverName || "N/A"),
        escapeCsv(t.newReceiverName || "N/A"),
        escapeCsv(t.newReceiverAddress || "N/A"),
      ];
    });
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `ticket_reporting_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading || loadingTickets) {
    return <FullScreenLoader message="Loading ticket intelligence..." />;
  }

  // Color helper for Ticket Status badges
  const getStatusBadgeColor = (status: string) => {
    switch (status) {
      case "Closed":
      case "Resolved":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "Awaiting Operations":
      case "Awaiting IT":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "Lost in Transit":
      case "Damaged":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-sky-50 text-sky-700 border-sky-200";
    }
  };

  // Color helper for SLA badges
  const getSlaBadgeColor = (type: string) => {
    switch (type) {
      case "Within SLA": return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "Approaching SLA": return "bg-amber-50 text-amber-700 border-amber-200";
      case "Breached": return "bg-rose-50 text-rose-700 border-rose-200";
      default: return "bg-slate-100 text-slate-600 border-slate-200";
    }
  };

  // removed manual hasActiveFilters — provided by useStagedFilters

  return (
    <div className="flex-1 bg-[#d0dfcd] min-h-screen p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1700px] mx-auto">
      {/* HEADER */}
      <PageHeader
        title="Ticket Reporting"
        description="Operational SLA compliance, enquiry volume trends, creator breakdown, and delivery quality metrics."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredTickets.length === 0}
              className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 transition-all text-xs font-semibold h-9 shadow-xs"
            >
              <Download className="h-4 w-4 mr-1.5 text-[#095c7b]" />
              Export CSV ({filteredTickets.length})
            </Button>
            <Button
              asChild
              size="sm"
              className="bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold text-xs shadow-xs transition-all h-9"
            >
              <Link href="/admin/tickets">
                <Ticket className="h-4 w-4 mr-1.5" />
                All Tickets Queue
              </Link>
            </Button>
          </>
        }
      />

      {/* FILTER & SEARCH BAR */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="py-3.5 px-5 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#095c7b]" />
            <CardTitle className="text-sm font-bold text-slate-800">Filter &amp; Segment Tickets</CardTitle>
            {hasActiveFilters && (
              <Badge variant="secondary" className="text-[11px] bg-[#095c7b]/10 text-[#095c7b] font-semibold">
                Filtered ({filteredTickets.length} of {tickets.length})
              </Badge>
            )}
          </div>
          <ApplyFiltersButton
            onApply={() => applyFilters()}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            onReset={() => resetFilters()}
            resetLabel="Reset Filters"
          />
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search Ticket / Barcode / Recipient
              </label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Ticket #, barcode, or recipient..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter("searchQuery", e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="h-9 pl-8 pr-8 text-xs bg-white"
                />
                {draftFilters.searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => updateDraftFilter("searchQuery", "")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Laptop className="h-3.5 w-3.5 text-slate-500" />
                Origin Channel
              </label>
              <SearchableSelect
                value={draftFilters.selectedSource}
                onValueChange={(val) => updateDraftFilter("selectedSource", val)}
                options={[
                  { value: "all", label: "All Channels" },
                  { value: "CRM", label: "CRM Direct" },
                  { value: "Website", label: "Website / Portal API" },
                  { value: "Email", label: "Email" },
                  { value: "Phone", label: "Phone Call" },
                ]}
                placeholder="All Channels"
                searchPlaceholder="Search channel..."
                triggerClassName="h-9 text-xs bg-white w-full"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                SLA Benchmark State
              </label>
              <SearchableSelect
                value={draftFilters.selectedSlaFilter}
                onValueChange={(val) => updateDraftFilter("selectedSlaFilter", val)}
                options={[
                  { value: "all", label: "All SLA States" },
                  { value: "Within SLA", label: "Within SLA (<12h)" },
                  { value: "Approaching SLA", label: "Approaching SLA (12h–24h)" },
                  { value: "Breached", label: "Breached SLA (>24h)" },
                  { value: "Resolved / Paused", label: "Resolved / Paused" },
                ]}
                placeholder="All SLA States"
                searchPlaceholder="Search SLA state..."
                triggerClassName="h-9 text-xs bg-white w-full"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                Ticket Creator (Raised By)
              </label>
              <SearchableSelect
                value={draftFilters.selectedRaisedBy}
                onValueChange={(val) => updateDraftFilter("selectedRaisedBy", val)}
                options={[
                  { value: "all", label: "All Creators" },
                  { value: "Receiver", label: "Receiver" },
                  { value: "Customer", label: "Sender (Customer)" },
                  { value: "Delivery Carriers", label: "Delivery Carriers" },
                  { value: "Other", label: "Other" },
                ]}
                placeholder="All Creators"
                searchPlaceholder="Search creator..."
                triggerClassName="h-9 text-xs bg-white w-full"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5 text-slate-500" />
                Delivery Speed / Service
              </label>
              <SearchableSelect
                value={draftFilters.selectedServiceType}
                onValueChange={(val) => updateDraftFilter("selectedServiceType", val)}
                options={serviceTypeOptions}
                placeholder="All Service Types"
                searchPlaceholder="Search service type..."
                triggerClassName="h-9 text-xs bg-white w-full"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Ticket Created Date
              </label>
              <DateRangePicker
                value={draftFilters.createdDateRange}
                onChange={(range) => updateDraftFilter("createdDateRange", range)}
                placeholder="All creation dates..."
                triggerClassName="h-9 text-xs bg-white w-full"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* OVERVIEW STATS ROW */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: "all" }))}
          className={`group border shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-[#095c7b]/40 transition-all duration-150 cursor-pointer ${
            appliedFilters.selectedSlaFilter === "all" ? "border-slate-200/90" : "border-slate-200/70"
          }`}
        >
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[112px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Tickets</span>
              <div className="p-2 bg-[#095c7b]/10 text-[#095c7b] rounded-xl">
                <Ticket className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight block"><AnimatedMetric value={stats.total} /></span>
              <span className="text-[11px] font-medium text-slate-500">
                {stats.avgOpenAgeHours > 0 ? `avg open age ${stats.avgOpenAgeHours}h` : "cumulative volume"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: prev.selectedSlaFilter === "Resolved / Paused" ? "all" : "Resolved / Paused" }))}
          className={`group border shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-emerald-400/60 transition-all duration-150 cursor-pointer ${
            appliedFilters.selectedSlaFilter === "Resolved / Paused" ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-slate-200/80"
          }`}
        >
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[112px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Resolved</span>
              <div className="p-2 bg-emerald-500/10 text-emerald-600 rounded-xl">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums tracking-tight block"><AnimatedMetric value={stats.resolved} /></span>
              <span className="text-[11px] font-medium text-emerald-700/80">
                {stats.total > 0 ? Math.round((stats.resolved / stats.total) * 100) : 0}% resolution rate
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: prev.selectedSlaFilter === "Within SLA" ? "all" : "Within SLA" }))}
          className={`group border shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-sky-400/60 transition-all duration-150 cursor-pointer ${
            appliedFilters.selectedSlaFilter === "Within SLA" ? "border-sky-500 ring-2 ring-sky-500/20" : "border-slate-200/80"
          }`}
        >
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[112px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Backlog</span>
              <div className="p-2 bg-sky-500/10 text-sky-600 rounded-xl">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-bold text-sky-700 tabular-nums tracking-tight block"><AnimatedMetric value={stats.open} /></span>
              <span className="text-[11px] font-medium text-slate-500">
                {stats.unassignedCount > 0 ? `${stats.unassignedCount} unassigned` : "in-progress / open"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: prev.selectedSlaFilter === "Breached" ? "all" : "Breached" }))}
          className={`group border shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-rose-400/60 transition-all duration-150 cursor-pointer ${
            appliedFilters.selectedSlaFilter === "Breached" ? "border-rose-500 ring-2 ring-rose-500/20" : "border-slate-200/80"
          }`}
        >
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[112px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">SLA Breaches</span>
              <div className="p-2 bg-rose-500/10 text-rose-600 rounded-xl">
                <AlertCircle className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums tracking-tight block"><AnimatedMetric value={stats.breachedSla} /></span>
              <span className="text-[11px] font-medium text-rose-600/80">no activity &gt; 24h</span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, incorrectAddressOnly: !prev.incorrectAddressOnly }))}
          className={`border shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-amber-400/60 transition-all duration-150 cursor-pointer col-span-2 lg:col-span-1 ${
            appliedFilters.incorrectAddressOnly ? "border-amber-500 ring-2 ring-amber-500/20" : "border-slate-200/80"
          }`}
        >
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[112px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Incorrect Address</span>
              <div className="p-2 bg-amber-500/10 text-amber-600 rounded-xl">
                <ShieldAlert className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-bold text-amber-700 tabular-nums tracking-tight block"><AnimatedMetric value={stats.incorrectReceiver} /></span>
              <span className="text-[11px] font-medium text-slate-500">packages flagged / corrected</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* TICKET CREATOR & CREATED BY BREAKDOWN */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-3.5 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#095c7b]" />
              Ticket Creator Breakdown (Sender vs Receiver)
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Click any creator type to filter tickets by who raised the enquiry.
            </CardDescription>
          </div>
          {appliedFilters.selectedRaisedBy !== "all" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => applyFilters((prev) => ({ ...prev, selectedRaisedBy: "all" }))}
              className="h-7 text-xs text-slate-600 hover:text-slate-900"
            >
              Show All Creators
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                key: "Receiver",
                label: "Receiver",
                sublabel: "recipient-initiated",
                icon: Package,
                accent: "bg-sky-500/10 text-sky-600",
                activeBorder: "border-sky-500 ring-1 ring-sky-500/30 bg-sky-50/30",
              },
              {
                key: "Customer",
                label: "Sender (Customer)",
                sublabel: "sender-initiated",
                icon: Send,
                accent: "bg-emerald-500/10 text-emerald-600",
                activeBorder: "border-emerald-500 ring-1 ring-emerald-500/30 bg-emerald-50/30",
              },
              {
                key: "Delivery Carriers",
                label: "Delivery Carriers",
                sublabel: "carrier-initiated",
                icon: Truck,
                accent: "bg-amber-500/10 text-amber-600",
                activeBorder: "border-amber-500 ring-1 ring-amber-500/30 bg-amber-50/30",
              },
              {
                key: "Other",
                label: "Other",
                sublabel: "other sources",
                icon: HelpCircle,
                accent: "bg-slate-500/10 text-slate-600",
                activeBorder: "border-slate-500 ring-1 ring-slate-500/30 bg-slate-50/60",
              },
            ].map((item) => {
              const count = stats.raisedByCounts[item.key] || 0;
              const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              const Icon = item.icon;
              const isSelected = appliedFilters.selectedRaisedBy === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    applyFilters((prev) => ({
                      ...prev,
                      selectedRaisedBy: prev.selectedRaisedBy === item.key ? "all" : item.key,
                    }))
                  }
                  className={`text-left border rounded-xl p-3.5 transition-all hover:shadow-sm cursor-pointer ${
                    isSelected
                      ? item.activeBorder
                      : "border-slate-200/80 bg-slate-50/50 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">{item.label}</span>
                    <div className={`p-1.5 rounded-lg shrink-0 ${item.accent}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-xl font-black text-slate-900 tabular-nums">{count.toLocaleString()}</span>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">{pct}%</span>
                  </div>
                  <span className="text-[10px] font-medium text-slate-400 block mt-0.5">{item.sublabel}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* CREATED BY (STAFF / SYSTEM) BREAKDOWN */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-3.5 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Created By (Staff &amp; Website)
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Click any creator to filter tickets by who logged them.
            </CardDescription>
          </div>
          {appliedFilters.selectedCreatedBy !== "all" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => applyFilters((prev) => ({ ...prev, selectedCreatedBy: "all" }))}
              className="h-7 text-xs text-slate-600 hover:text-slate-900"
            >
              Show All
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-4 sm:p-5 space-y-2.5 max-h-[220px] overflow-y-auto">
          {createdByEntries.length === 0 ? (
            <div className="text-center text-xs text-slate-400 italic py-6">No creator data available.</div>
          ) : (
            createdByEntries.map(([creator, count]) => {
              const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              const isSelected = appliedFilters.selectedCreatedBy === creator;
              return (
                <button
                  key={creator}
                  type="button"
                  onClick={() =>
                    applyFilters((prev) => ({
                      ...prev,
                      selectedCreatedBy: prev.selectedCreatedBy === creator ? "all" : creator,
                    }))
                  }
                  className={`w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${
                    isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex justify-between items-center text-xs font-semibold text-slate-700 gap-2">
                    <UserBadge name={creator} />
                    <span className="tabular-nums font-bold shrink-0">{count.toLocaleString()} ({pct}%)</span>
                  </div>
                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: creator === "Website" ? "#0284c7" : getUserColor(creator).bg,
                      }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>
      </div>

      {/* DETAILED ANALYSIS BREAKDOWN GRIDS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* SLA & TARGET RESPONSE BENCHMARKS */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white col-span-1 overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800">SLA Response Performance</CardTitle>
            <CardDescription className="text-xs text-slate-500">SLA targets based on hours elapsed since last staff updates.</CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="space-y-3.5">
              {/* SLA within progress */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Within SLA (&lt;12h)</span>
                  <span className="tabular-nums font-bold">{stats.withinSla} ({stats.total > 0 ? Math.round((stats.withinSla / stats.total) * 100) : 0}%)</span>
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                  <div className="bg-emerald-500 h-full rounded-full transition-all duration-500" style={{ width: `${stats.total > 0 ? (stats.withinSla / stats.total) * 100 : 0}%` }} />
                </div>
              </div>

              {/* SLA approaching progress */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Approaching (12h-24h)</span>
                  <span className="tabular-nums font-bold">{stats.approachingSla} ({stats.total > 0 ? Math.round((stats.approachingSla / stats.total) * 100) : 0}%)</span>
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                  <div className="bg-amber-400 h-full rounded-full transition-all duration-500" style={{ width: `${stats.total > 0 ? (stats.approachingSla / stats.total) * 100 : 0}%` }} />
                </div>
              </div>

              {/* SLA Breached progress */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Breached SLA (&gt;24h)</span>
                  <span className="tabular-nums font-bold text-rose-600">{stats.breachedSla} ({stats.total > 0 ? Math.round((stats.breachedSla / stats.total) * 100) : 0}%)</span>
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                  <div className="bg-rose-500 h-full rounded-full transition-all duration-500" style={{ width: `${stats.total > 0 ? (stats.breachedSla / stats.total) * 100 : 0}%` }} />
                </div>
              </div>

              {/* SLA Paused progress */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Resolved / Paused</span>
                  <span className="tabular-nums font-bold">{stats.pausedSla} ({stats.total > 0 ? Math.round((stats.pausedSla / stats.total) * 100) : 0}%)</span>
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                  <div className="bg-slate-400 h-full rounded-full transition-all duration-500" style={{ width: `${stats.total > 0 ? (stats.pausedSla / stats.total) * 100 : 0}%` }} />
                </div>
              </div>
            </div>

            <div className="mt-4 p-4 bg-sky-50/80 border border-sky-200/80 rounded-xl text-xs text-sky-900 leading-relaxed">
              <strong>SLA Metrics Policy:</strong> Ongoing tickets require updates within 12 hours. Any ticket without action recorded for more than 24 hours breaches SLA targets.
            </div>
          </CardContent>
        </Card>

        {/* STATUS BREAKDOWN PANEL */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white col-span-1 overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800">Status Distribution</CardTitle>
            <CardDescription className="text-xs text-slate-500">Proportional count of tickets in various execution states.</CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-4 max-h-[350px] overflow-y-auto">
            {Object.keys(stats.statusCounts).length === 0 ? (
              <div className="text-center text-xs text-slate-400 italic py-8">No tickets recorded matching active filters.</div>
            ) : (
              Object.entries(stats.statusCounts)
                .sort((a, b) => b[1] - a[1])
                .map(([statusName, count]) => {
                  const percentage = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                  const isSelected = appliedFilters.selectedStatus === statusName;
                  return (
                    <button
                      key={statusName}
                      type="button"
                      onClick={() =>
                        applyFilters((prev) => ({
                          ...prev,
                          selectedStatus: prev.selectedStatus === statusName ? "all" : statusName,
                        }))
                      }
                      className={`w-full text-left space-y-1.5 p-2 -mx-2 rounded-lg transition-colors cursor-pointer ${
                        isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex justify-between text-xs font-semibold text-slate-700">
                        <span>{statusName}</span>
                        <span className="tabular-nums font-bold">{count} ({percentage}%)</span>
                      </div>
                      <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                        <div
                          className="bg-[#095c7b] h-full rounded-full transition-all duration-500"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </button>
                  );
                })
            )}
          </CardContent>
        </Card>

        {/* SOURCE DISTRIBUTION & CARRIER ISSUES */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white col-span-1 overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800">Source Channels &amp; Carrier Scenarios</CardTitle>
            <CardDescription className="text-xs text-slate-500">Volumes categorized by channel origin and major freight issues.</CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-6">
            {/* Source channel icons */}
            <div className="space-y-3.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-100 pb-1.5">Origin Channel</span>

              <div className="grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, selectedSource: prev.selectedSource === "Website" ? "all" : "Website" }))}
                  className={`text-left transition-colors border rounded-xl p-3 flex items-center gap-2.5 cursor-pointer ${
                    appliedFilters.selectedSource === "Website"
                      ? "bg-blue-50/70 border-blue-400 ring-1 ring-blue-400/30"
                      : "bg-slate-50/80 hover:bg-slate-100/80 border-slate-200/70"
                  }`}
                >
                  <div className="p-2 bg-blue-500/10 text-blue-600 rounded-lg shrink-0">
                    <Laptop className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Website API</span>
                    <span className="text-base font-bold text-slate-800 tabular-nums">
                      {(stats.sourceCounts["Website"] || 0) + (stats.sourceCounts["Portal (StarTrack)"] || 0)}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 ml-1.5 tabular-nums">
                      ({stats.total > 0 ? Math.round((((stats.sourceCounts["Website"] || 0) + (stats.sourceCounts["Portal (StarTrack)"] || 0)) / stats.total) * 100) : 0}%)
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, selectedSource: prev.selectedSource === "CRM" ? "all" : "CRM" }))}
                  className={`text-left transition-colors border rounded-xl p-3 flex items-center gap-2.5 cursor-pointer ${
                    appliedFilters.selectedSource === "CRM"
                      ? "bg-[#095c7b]/10 border-[#095c7b] ring-1 ring-[#095c7b]/30"
                      : "bg-slate-50/80 hover:bg-slate-100/80 border-slate-200/70"
                  }`}
                >
                  <div className="p-2 bg-[#095c7b]/10 text-[#095c7b] rounded-lg shrink-0">
                    <Building2 className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">CRM Direct</span>
                    <span className="text-base font-bold text-slate-800 tabular-nums">{stats.sourceCounts["CRM"] || 0}</span>
                    <span className="text-[10px] font-semibold text-slate-400 ml-1.5 tabular-nums">
                      ({stats.total > 0 ? Math.round(((stats.sourceCounts["CRM"] || 0) / stats.total) * 100) : 0}%)
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, selectedSource: prev.selectedSource === "Email" ? "all" : "Email" }))}
                  className={`text-left transition-colors border rounded-xl p-3 flex items-center gap-2.5 cursor-pointer ${
                    appliedFilters.selectedSource === "Email"
                      ? "bg-emerald-50/70 border-emerald-400 ring-1 ring-emerald-400/30"
                      : "bg-slate-50/80 hover:bg-slate-100/80 border-slate-200/70"
                  }`}
                >
                  <div className="p-2 bg-emerald-500/10 text-emerald-600 rounded-lg shrink-0">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Email</span>
                    <span className="text-base font-bold text-slate-800 tabular-nums">{stats.sourceCounts["Email"] || 0}</span>
                    <span className="text-[10px] font-semibold text-slate-400 ml-1.5 tabular-nums">
                      ({stats.total > 0 ? Math.round(((stats.sourceCounts["Email"] || 0) / stats.total) * 100) : 0}%)
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, selectedSource: prev.selectedSource === "Phone" ? "all" : "Phone" }))}
                  className={`text-left transition-colors border rounded-xl p-3 flex items-center gap-2.5 cursor-pointer ${
                    appliedFilters.selectedSource === "Phone"
                      ? "bg-amber-50/70 border-amber-400 ring-1 ring-amber-400/30"
                      : "bg-slate-50/80 hover:bg-slate-100/80 border-slate-200/70"
                  }`}
                >
                  <div className="p-2 bg-amber-500/10 text-amber-600 rounded-lg shrink-0">
                    <Phone className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Phone Call</span>
                    <span className="text-base font-bold text-slate-800 tabular-nums">{stats.sourceCounts["Phone"] || 0}</span>
                    <span className="text-[10px] font-semibold text-slate-400 ml-1.5 tabular-nums">
                      ({stats.total > 0 ? Math.round(((stats.sourceCounts["Phone"] || 0) / stats.total) * 100) : 0}%)
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Carrier scenarios */}
            <div className="space-y-3.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-100 pb-1.5">Major Package Issues</span>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, damagedOnly: !prev.damagedOnly, lostInTransitOnly: false }))}
                  className={`w-full flex justify-between items-center text-xs p-3 border rounded-xl transition-colors cursor-pointer ${
                    appliedFilters.damagedOnly
                      ? "bg-rose-100/80 border-rose-400 ring-1 ring-rose-400/30"
                      : "bg-rose-50/70 hover:bg-rose-50 border-rose-200/70"
                  }`}
                >
                  <span className="font-semibold text-rose-800 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600" /> Damaged Packages
                  </span>
                  <Badge className="bg-rose-600 text-white font-bold tabular-nums">{stats.damaged}</Badge>
                </button>
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, lostInTransitOnly: !prev.lostInTransitOnly, damagedOnly: false }))}
                  className={`w-full flex justify-between items-center text-xs p-3 border rounded-xl transition-colors cursor-pointer ${
                    appliedFilters.lostInTransitOnly
                      ? "bg-orange-100/80 border-orange-400 ring-1 ring-orange-400/30"
                      : "bg-orange-50/70 hover:bg-orange-50 border-orange-200/70"
                  }`}
                >
                  <span className="font-semibold text-orange-800 flex items-center gap-2">
                    <Truck className="h-4 w-4 text-orange-600" /> Lost In Transit
                  </span>
                  <Badge className="bg-orange-500 text-white font-bold tabular-nums">{stats.lostInTransit}</Badge>
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

      </div>

      {/* DAILY TICKET CREATION TREND */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#095c7b]" />
              Ticket Creation Volume Trend
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Daily ticket creation volume (up to last 30 active days in the current filtered view).
            </CardDescription>
          </div>
          <Badge variant="secondary" className="text-[11px] bg-slate-100 text-slate-700 font-semibold w-fit tabular-nums">
            {dailyTrendData.length} {dailyTrendData.length === 1 ? "Day" : "Days"}
          </Badge>
        </CardHeader>
        <CardContent className="p-6">
          {dailyTrendData.length === 0 ? (
            <div className="text-center text-xs text-slate-400 italic py-10">
              No ticket creation dates available for the active filter selection.
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrendData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="ticketTrendGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#095c7b" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#095c7b" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={{ stroke: "#e2e8f0" }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const item = payload[0].payload as { label: string; count: number };
                      return (
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
                          <p className="font-bold text-slate-800">{item.label}</p>
                          <p className="text-slate-600 mt-0.5 tabular-nums">
                            <span className="font-bold text-[#095c7b]">{item.count.toLocaleString()}</span> tickets created
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#095c7b"
                    strokeWidth={2}
                    fill="url(#ticketTrendGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* PRIORITY, CUSTOMER TIER, STAFF WORKLOAD & TOP ACCOUNTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Priority & Customer Tier */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-600" />
              Priority &amp; Customer Tier
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Urgency levels and account tier mix.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-6">
            <div className="space-y-3">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-100 pb-1.5">
                Priority Level
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { key: "Urgent", cls: "bg-rose-50/80 border-rose-200/80 text-rose-700", activeCls: "ring-2 ring-rose-500/30 border-rose-500" },
                  { key: "High", cls: "bg-amber-50/80 border-amber-200/80 text-amber-700", activeCls: "ring-2 ring-amber-500/30 border-amber-500" },
                  { key: "Standard", cls: "bg-slate-50/80 border-slate-200/80 text-slate-700", activeCls: "ring-2 ring-[#095c7b]/30 border-[#095c7b]" },
                ].map((p) => {
                  const isSelected = appliedFilters.selectedPriority === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyFilters((prev) => ({ ...prev, selectedPriority: prev.selectedPriority === p.key ? "all" : p.key }))}
                      className={`text-left border rounded-xl p-3 transition-all cursor-pointer ${p.cls} ${isSelected ? p.activeCls : ""}`}
                    >
                      <span className="text-[10px] font-bold uppercase block">{p.key}</span>
                      <span className="text-lg font-bold tabular-nums mt-0.5 block">
                        {(stats.priorityCounts[p.key] || 0).toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                <Crown className="h-3.5 w-3.5 text-amber-500" />
                Customer Tier
              </span>
              <div className="space-y-2">
                {(["VIP", "National Account", "Standard"] as const).map((tier) => {
                  const count = stats.tierCounts[tier] || 0;
                  const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                  const isSelected = appliedFilters.selectedCustomerTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => applyFilters((prev) => ({ ...prev, selectedCustomerTier: prev.selectedCustomerTier === tier ? "all" : tier }))}
                      className={`w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"}`}
                    >
                      <div className="flex justify-between text-xs font-semibold text-slate-700">
                        <span>{tier}</span>
                        <span className="tabular-nums font-bold">{count} ({pct}%)</span>
                      </div>
                      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-[#1A3D33] h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Staff Workload */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Staff Assignment Load
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Top assignees across filtered tickets.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-3.5">
            {topAssignees.length === 0 ? (
              <div className="text-center text-xs text-slate-400 italic py-8">No assignment data available.</div>
            ) : (
              topAssignees.map(([name, count]) => {
                const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                const isSelected = appliedFilters.selectedAssignee === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => applyFilters((prev) => ({ ...prev, selectedAssignee: prev.selectedAssignee === name ? "all" : name }))}
                    className={`w-full text-left space-y-1.5 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex justify-between items-center text-xs font-semibold text-slate-700 gap-2">
                      <UserBadge name={name} />
                      <span className="tabular-nums font-bold shrink-0">{count} ({pct}%)</span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: name === "Unassigned" ? "#94a3b8" : getUserColor(name).bg,
                        }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Top Customer Accounts */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#095c7b]" />
              Top Customer Accounts
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Accounts generating the highest ticket volume.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-3.5">
            {topCompanies.length === 0 ? (
              <div className="text-center text-xs text-slate-400 italic py-8">No customer company data available.</div>
            ) : (
              topCompanies.map(([company, count]) => {
                const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                const isSelected = appliedFilters.selectedCompany === company;
                return (
                  <button
                    key={company}
                    type="button"
                    onClick={() => applyFilters((prev) => ({ ...prev, selectedCompany: prev.selectedCompany === company ? "all" : company }))}
                    className={`w-full text-left space-y-1.5 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex justify-between text-xs font-semibold text-slate-700 gap-2">
                      <span className="truncate" title={company}>{company}</span>
                      <span className="tabular-nums font-bold shrink-0">{count} ({pct}%)</span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-teal-600 h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* DELIVERY SPEED, FRANCHISEES & OPERATIONAL HEALTH */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Delivery Speed / Service Type */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Gauge className="h-4 w-4 text-[#095c7b]" />
                Delivery Speed / Service Type
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Click a service tier to filter tickets.
              </CardDescription>
            </div>
            {appliedFilters.selectedServiceType !== "all" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => applyFilters((prev) => ({ ...prev, selectedServiceType: "all" }))}
                className="h-7 text-xs text-slate-600 hover:text-slate-900"
              >
                Clear
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-6 space-y-3 max-h-[300px] overflow-y-auto">
            {serviceTypeEntries.length === 0 ? (
              <div className="text-center text-xs text-slate-400 italic py-8">No service type data available.</div>
            ) : (
              serviceTypeEntries.map(([serviceName, count]) => {
                const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                const isSelected = appliedFilters.selectedServiceType === serviceName;
                return (
                  <button
                    key={serviceName}
                    type="button"
                    onClick={() =>
                      applyFilters((prev) => ({
                        ...prev,
                        selectedServiceType: prev.selectedServiceType === serviceName ? "all" : serviceName,
                      }))
                    }
                    className={`w-full text-left space-y-1.5 p-2 -mx-2 rounded-lg transition-colors cursor-pointer ${
                      isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex justify-between text-xs font-semibold text-slate-700 gap-2">
                      <span className="truncate">{serviceName}</span>
                      <span className="tabular-nums font-bold shrink-0">{count} ({pct}%)</span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-[#095c7b] h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Top Franchisees / Hubs */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#095c7b]" />
              Top Franchisees / Hubs
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Territories with the highest ticket volume.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-3.5">
            {topFranchisees.length === 0 ? (
              <div className="text-center text-xs text-slate-400 italic py-8">No franchisee data recorded on filtered tickets.</div>
            ) : (
              topFranchisees.map(([fran, count]) => {
                const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                const isSelected = appliedFilters.selectedFranchisee === fran;
                return (
                  <button
                    key={fran}
                    type="button"
                    onClick={() => applyFilters((prev) => ({ ...prev, selectedFranchisee: prev.selectedFranchisee === fran ? "all" : fran }))}
                    className={`w-full text-left space-y-1.5 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex justify-between text-xs font-semibold text-slate-700 gap-2">
                      <span className="truncate" title={fran}>{fran}</span>
                      <span className="tabular-nums font-bold shrink-0">{count} ({pct}%)</span>
                    </div>
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-[#1A3D33] h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Operational Health & Destination States */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6">
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#095c7b]" />
              Operational Signals &amp; States
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Follow-up compliance, master cases, and destination state mix.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, overdueFollowUpOnly: !prev.overdueFollowUpOnly }))}
                className={`text-left border rounded-xl p-3 transition-all cursor-pointer ${
                  appliedFilters.overdueFollowUpOnly
                    ? "border-rose-500 bg-rose-100/70 ring-2 ring-rose-500/20"
                    : "border-rose-200/80 bg-rose-50/60 hover:bg-rose-50"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-rose-700 uppercase">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Overdue Follow-ups
                </div>
                <span className="text-xl font-bold text-rose-700 tabular-nums mt-1 block">
                  {stats.overdueFollowUps.toLocaleString()}
                </span>
              </button>
              <button
                type="button"
                onClick={() => applyFilters((prev) => ({ ...prev, masterCaseOnly: !prev.masterCaseOnly }))}
                className={`text-left border rounded-xl p-3 transition-all cursor-pointer ${
                  appliedFilters.masterCaseOnly
                    ? "border-[#095c7b] bg-[#095c7b]/10 ring-2 ring-[#095c7b]/20"
                    : "border-slate-200/80 bg-slate-50/70 hover:bg-slate-100/70"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 uppercase">
                  <Layers className="h-3.5 w-3.5 text-[#095c7b]" />
                  Master Cases
                </div>
                <span className="text-xl font-bold text-slate-900 tabular-nums mt-1 block">
                  {stats.masterCaseCount.toLocaleString()}
                </span>
              </button>
            </div>

            <div className="space-y-2.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-100 pb-1.5">
                Destination State Mix
              </span>
              {stateEntries.length === 0 ? (
                <div className="text-xs text-slate-400 italic py-2">No Australian state codes detected in addresses.</div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {stateEntries.slice(0, 6).map(([st, count]) => {
                    const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                    const isSelected = appliedFilters.selectedState === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => applyFilters((prev) => ({ ...prev, selectedState: prev.selectedState === st ? "all" : st }))}
                        className={`flex items-center justify-between text-xs border rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#095c7b]/10 border-[#095c7b] text-[#095c7b]"
                            : "bg-slate-50/80 hover:bg-slate-100 border-slate-200/70"
                        }`}
                      >
                        <span className="font-bold text-slate-700">{st}</span>
                        <span className="tabular-nums font-semibold text-slate-600">{count} ({pct}%)</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ENQUIRY TYPE DISTRIBUTION GRAPH */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#095c7b]" />
              Enquiry Type Breakdown
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Top enquiry categories visualized by share with full ranked distribution.
            </CardDescription>
          </div>
          <Badge variant="secondary" className="text-[11px] bg-slate-100 text-slate-700 font-semibold w-fit tabular-nums">
            {enquiryChartData.length} {enquiryChartData.length === 1 ? "Category" : "Categories"}
          </Badge>
        </CardHeader>
        <CardContent className="p-6">
          {enquiryChartData.length === 0 ? (
            <div className="text-center text-xs text-slate-400 italic py-10">
              No enquiry types recorded matching active filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Donut Chart (Top 7 + Other) */}
              <div className="lg:col-span-5 relative h-[260px] w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={enquiryDonutData}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={66}
                      outerRadius={104}
                      paddingAngle={2}
                      stroke="#ffffff"
                      strokeWidth={2}
                    >
                      {enquiryDonutData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload as { name: string; count: number; pctLabel: string };
                        return (
                          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
                            <p className="font-bold text-slate-800">{item.name}</p>
                            <p className="text-slate-600 mt-0.5 tabular-nums">
                              <span className="font-bold text-[#095c7b]">{item.count.toLocaleString()}</span> tickets ({item.pctLabel})
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                {/* Center Metric Callout */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
                    {enquiryChartData[0]?.pctLabel}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 mt-1 max-w-[110px] truncate">
                    {enquiryChartData[0]?.name}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">top category</span>
                </div>
              </div>

              {/* Ranked Scrollable Category List */}
              <div className="lg:col-span-7 max-h-[268px] overflow-y-auto pr-2 space-y-2">
                {enquiryChartData.map((item, idx) => {
                  const color =
                    idx < 7 ? ENQUIRY_CHART_COLORS[idx % ENQUIRY_CHART_COLORS.length] : ENQUIRY_OTHER_COLOR;
                  const maxCount = enquiryChartData[0]?.count || 1;
                  const barWidth = Math.max(2, Math.round((item.count / maxCount) * 100));
                  const isSelected = appliedFilters.selectedEnquiryType === item.name;
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() =>
                        applyFilters((prev) => ({
                          ...prev,
                          selectedEnquiryType: prev.selectedEnquiryType === item.name ? "all" : item.name,
                        }))
                      }
                      className={`w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${
                        isSelected ? "bg-[#095c7b]/10" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span className="font-semibold text-slate-700 truncate" title={item.name}>
                            {item.name}
                          </span>
                        </div>
                        <span className="tabular-nums font-bold text-slate-800 shrink-0">
                          {item.count.toLocaleString()}{" "}
                          <span className="text-slate-400 font-semibold">({item.pctLabel})</span>
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${barWidth}%`, backgroundColor: color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ALL FILTERED TICKETS TABLE */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">Filtered Tickets</CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Showing all tickets matching active top filters and any clicked report sections.
              </CardDescription>
            </div>
            <Badge className="bg-[#095c7b]/10 hover:bg-[#095c7b]/10 text-[#095c7b] font-bold border border-[#095c7b]/20 py-1 px-2.5 text-xs w-fit tabular-nums">
              {sortedFilteredTickets.length.toLocaleString()} {sortedFilteredTickets.length === 1 ? "Ticket" : "Tickets"}
            </Badge>
          </div>
          {activeDrillDownChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">Section filters:</span>
              {activeDrillDownChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.clear}
                  className="inline-flex items-center gap-1 rounded-full bg-[#095c7b] text-white px-2.5 py-0.5 text-[11px] font-semibold hover:bg-[#07465e] transition-colors cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                  {(
                    [
                      { key: "createdAt", label: "Created" },
                      { key: "ticketNumber", label: "Ticket No" },
                      { key: "trackingIdentifier", label: "Barcode / ID" },
                      { key: "createdBy", label: "Created By" },
                      { key: "source", label: "Source" },
                      { key: "receiverName", label: "Original Recipient" },
                      { key: "newReceiverName", label: "Corrected Recipient" },
                      { key: "newReceiverAddress", label: "Corrected Address" },
                      { key: "status", label: "Status" },
                      { key: "sla", label: "SLA" },
                    ] as Array<{ key: TicketTableSortKey; label: string }>
                  ).map((col) => {
                    const isActive = tableSort.key === col.key;
                    return (
                      <th key={col.key} className="px-4 py-3.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleTableSort(col.key)}
                          className="inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-slate-800 transition-colors cursor-pointer select-none"
                        >
                          <span>{col.label}</span>
                          {isActive ? (
                            tableSort.dir === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 text-slate-400" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {paginatedTickets.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-6 py-10 text-center text-slate-400 italic">
                      No tickets match the active filters.
                    </td>
                  </tr>
                ) : (
                  paginatedTickets.map((t) => {
                    const status = t.status || "Open";
                    const sla = getSlaState(t);
                    const slaLabel = getTicketSlaLabel(t);
                    const creatorLabel = getTicketCreatorLabel(t);
                    const createdAt = getTicketCreatedAt(t);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3.5 whitespace-nowrap text-slate-500 tabular-nums">
                          {createdAt ? format(createdAt, "dd MMM yyyy") : "—"}
                        </td>
                        <td className="px-4 py-3.5 font-bold text-[#095c7b] whitespace-nowrap">
                          {t.ticketNumber || t.id}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span className="flex items-center gap-1.5 font-mono text-[11px]">
                            <Barcode className="h-3.5 w-3.5 text-slate-400" />
                            {t.trackingIdentifier || "—"}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-semibold ${
                              creatorLabel === "Website"
                                ? "bg-sky-50 text-sky-700 border-sky-200"
                                : "bg-slate-50 text-slate-700 border-slate-200"
                            }`}
                          >
                            {creatorLabel}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                          {t.source || "CRM"}
                        </td>
                        <td className="px-4 py-3.5 text-slate-500">
                          {t.receiverName || "—"}
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-slate-800">
                          {t.hasNewReceiverDetails ? (t.newReceiverName || "—") : "—"}
                        </td>
                        <td className="px-4 py-3.5 max-w-[220px] truncate" title={t.hasNewReceiverDetails ? t.newReceiverAddress : undefined}>
                          {t.hasNewReceiverDetails && t.newReceiverAddress ? (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                              {t.newReceiverAddress}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <Badge className={`border text-[10px] font-bold ${getStatusBadgeColor(status)}`}>
                            {status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <Badge className={`border text-[10px] font-bold ${getSlaBadgeColor(sla)}`}>
                            {slaLabel}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <Link
                            href={`/admin/tickets/${t.id}`}
                            className="inline-flex items-center gap-1 font-bold text-[#095c7b] hover:text-[#053647] hover:underline"
                          >
                            Details <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {sortedFilteredTickets.length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50/60 px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-3">
                <span className="tabular-nums">
                  Showing{" "}
                  <strong className="text-slate-800">
                    {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, sortedFilteredTickets.length)}
                  </strong>{" "}
                  of <strong className="text-slate-800">{sortedFilteredTickets.length.toLocaleString()}</strong>
                </span>
                <label className="flex items-center gap-1.5 text-slate-500">
                  <span>Rows:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
                  >
                    {[10, 25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="h-8 px-2.5 text-xs bg-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                  Previous
                </Button>
                <span className="tabular-nums font-semibold text-slate-700 px-2">
                  Page {safePage} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="h-8 px-2.5 text-xs bg-white"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
