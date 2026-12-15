"use client";

import { useEffect, useState, useMemo } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/hooks/use-auth";
import { useExportAccess } from "@/hooks/use-export-access";
import { ExportRestrictedBanner, ExportRequestDialog } from "@/components/shared/export-request-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { FullScreenLoader } from "@/components/ui/loader";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  BarChart3
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import type { DateRange } from "react-day-picker";
import { startOfDay, endOfDay } from "date-fns";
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
    createdDateRange: DateRange | undefined;
  }>({
    searchQuery: "",
    selectedSource: "all",
    selectedSlaFilter: "all",
    selectedRaisedBy: "all",
    createdDateRange: undefined,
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
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase();
        const matchesTicketNo = String(t.ticketNumber || "").toLowerCase().includes(q);
        const matchesBarcode = String(t.trackingIdentifier || "").toLowerCase().includes(q);
        const matchesReceiver = String(t.receiverName || "").toLowerCase().includes(q) || String(t.newReceiverName || "").toLowerCase().includes(q);
        const matchesCompany = String(t.companyName || t.customerName || "").toLowerCase().includes(q);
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
    const enquiryCounts: Record<string, number> = {};
    const raisedByCounts: Record<string, number> = {
      Receiver: 0,
      Customer: 0,
      "Delivery Carriers": 0,
      Other: 0,
    };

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

      // Raised By (Sender vs Receiver) counts
      const raisedBy = t.raisedBy || "Receiver";
      raisedByCounts[raisedBy] = (raisedByCounts[raisedBy] || 0) + 1;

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
      enquiryCounts,
      raisedByCounts
    };
  }, [filteredTickets]);

  const enquiryChartData = useMemo(() => {
    return Object.entries(stats.enquiryCounts)
      .map(([name, count]) => ({
        name,
        count,
        percentage: stats.total > 0 ? Math.round((count / stats.total) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [stats.enquiryCounts, stats.total]);

  const ENQUIRY_BAR_COLORS = [
    "#095c7b",
    "#0d9488",
    "#0284c7",
    "#d97706",
    "#e11d48",
    "#7c3aed",
    "#1A3D33",
    "#64748b",
  ];

  const handleExportCsv = () => {
    if (filteredTickets.length === 0) return;
    const grant = exportAccess.getApprovedGrant("Ticket Reporting CSV");
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest("Ticket Reporting CSV", `${filteredTickets.length} tickets`);
      return;
    }
    const headers = ["Ticket No", "Barcode / ID", "Created Date", "Raised By", "Status", "SLA State", "Source", "Original Recipient", "Corrected Recipient", "Corrected Address"];
    const escapeCsv = (val: any) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = filteredTickets.map((t) => {
      const createdAt = getTicketCreatedAt(t);
      return [
        escapeCsv(t.ticketNumber || t.id),
        escapeCsv(t.trackingIdentifier || "N/A"),
        escapeCsv(createdAt ? createdAt.toISOString() : "N/A"),
        escapeCsv(t.raisedBy || "Receiver"),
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

  // Color helper for SLA badges
  const getSlaBadgeColor = (type: string) => {
    switch (type) {
      case "Within SLA": return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "Approaching SLA": return "bg-amber-50 text-amber-700 border-amber-200";
      case "Breached": return "bg-rose-50 text-rose-700 border-rose-200 animate-pulse";
      default: return "bg-slate-100 text-slate-600 border-slate-200";
    }
  };

  // removed manual hasActiveFilters — provided by useStagedFilters

  return (
    <div className="flex-1 bg-[#d0dfcd] min-h-screen p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1700px] mx-auto">
      {/* EXECUTIVE HERO HEADER */}
      <PageHeader
        eyebrow={
          <Badge className="bg-white text-[#1A3D33] border-[#1A3D33]/10 text-xs font-medium px-2.5 py-0.5 flex items-center gap-1.5 shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live SLA Monitoring
          </Badge>
        }
        title="Ticket Reporting"
        description="Track ticket resolution times, response SLAs, and delivery quality trends."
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Search Ticket / Barcode / Recipient</label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Search ticket #, barcode, or recipient..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter("searchQuery", e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="h-9 pl-8 pr-8 text-xs bg-white"
                />
                {draftFilters.searchQuery && (
                  <button
                    type="button"
                    onClick={() => updateDraftFilter("searchQuery", "")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Origin Channel</label>
              <Select value={draftFilters.selectedSource} onValueChange={(val) => updateDraftFilter("selectedSource", val)}>
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue placeholder="All Channels" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Channels</SelectItem>
                  <SelectItem value="CRM">CRM Direct</SelectItem>
                  <SelectItem value="Website">Website / Portal API</SelectItem>
                  <SelectItem value="Email">Email</SelectItem>
                  <SelectItem value="Phone">Phone Call</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">SLA Benchmark State</label>
              <Select value={draftFilters.selectedSlaFilter} onValueChange={(val) => updateDraftFilter("selectedSlaFilter", val)}>
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue placeholder="All SLA States" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All SLA States</SelectItem>
                  <SelectItem value="Within SLA">Within SLA (&lt;12h)</SelectItem>
                  <SelectItem value="Approaching SLA">Approaching SLA (12h–24h)</SelectItem>
                  <SelectItem value="Breached">Breached SLA (&gt;24h)</SelectItem>
                  <SelectItem value="Resolved / Paused">Resolved / Paused</SelectItem>
                </SelectContent>
              </Select>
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
          className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#095c7b] via-sky-500 to-[#103d39]" />
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[116px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Tickets</span>
              <div className="p-2 bg-[#095c7b]/10 text-[#095c7b] group-hover:bg-[#095c7b] group-hover:text-white transition-colors rounded-xl">
                <Ticket className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums tracking-tight block">{stats.total.toLocaleString()}</span>
              <span className="text-[11px] font-medium text-slate-500">cumulative volume</span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: "Resolved / Paused" }))}
          className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-green-600" />
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[116px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Resolved</span>
              <div className="p-2 bg-emerald-500/10 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors rounded-xl">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-emerald-600 tabular-nums tracking-tight block">{stats.resolved.toLocaleString()}</span>
              <span className="text-[11px] font-medium text-emerald-700">
                {stats.total > 0 ? Math.round((stats.resolved / stats.total) * 100) : 0}% resolution rate
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: "Within SLA" }))}
          className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-sky-400 to-cyan-600" />
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[116px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Backlog</span>
              <div className="p-2 bg-blue-500/10 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors rounded-xl">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-blue-600 tabular-nums tracking-tight block">{stats.open.toLocaleString()}</span>
              <span className="text-[11px] font-medium text-slate-500">in-progress / open</span>
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => applyFilters((prev) => ({ ...prev, selectedSlaFilter: "Breached" }))}
          className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-rose-500 via-red-400 to-pink-600" />
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[116px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">SLA Breaches</span>
              <div className="p-2 bg-rose-500/10 text-rose-600 group-hover:bg-rose-600 group-hover:text-white transition-colors rounded-xl">
                <AlertCircle className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-rose-600 tabular-nums tracking-tight block">{stats.breachedSla.toLocaleString()}</span>
              <span className="text-[11px] font-medium text-rose-600/80">no activity &gt; 24h</span>
            </div>
          </CardContent>
        </Card>

        <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 col-span-2 lg:col-span-1">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-orange-400 to-yellow-500" />
          <CardContent className="p-5 flex flex-col justify-between h-full min-h-[116px]">
            <div className="flex justify-between items-start">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Incorrect Address</span>
              <div className="p-2 bg-amber-500/10 text-amber-600 group-hover:bg-amber-500 group-hover:text-white transition-colors rounded-xl">
                <ShieldAlert className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-amber-600 tabular-nums tracking-tight block">{stats.incorrectReceiver.toLocaleString()}</span>
              <span className="text-[11px] font-medium text-slate-500">packages flagged / corrected</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* TICKET CREATOR BREAKDOWN (SENDER VS RECEIVER) */}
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
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" /> Breached SLA (&gt;24h)</span>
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
                  return (
                    <div key={statusName} className="space-y-1.5">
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
                    </div>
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
                <div className="bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70 rounded-xl p-3 flex items-center gap-2.5">
                  <div className="p-2 bg-blue-500/10 text-blue-600 rounded-lg shrink-0">
                    <Laptop className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Website API</span>
                    <span className="text-base font-black text-slate-800 tabular-nums">{stats.sourceCounts["Website"] || stats.sourceCounts["Portal (StarTrack)"] || 0}</span>
                  </div>
                </div>

                <div className="bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70 rounded-xl p-3 flex items-center gap-2.5">
                  <div className="p-2 bg-[#095c7b]/10 text-[#095c7b] rounded-lg shrink-0">
                    <Building2 className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">CRM Direct</span>
                    <span className="text-base font-black text-slate-800 tabular-nums">{stats.sourceCounts["CRM"] || 0}</span>
                  </div>
                </div>

                <div className="bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70 rounded-xl p-3 flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-500/10 text-emerald-600 rounded-lg shrink-0">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Email</span>
                    <span className="text-base font-black text-slate-800 tabular-nums">{stats.sourceCounts["Email"] || 0}</span>
                  </div>
                </div>

                <div className="bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-200/70 rounded-xl p-3 flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500/10 text-amber-600 rounded-lg shrink-0">
                    <Phone className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block uppercase">Phone Call</span>
                    <span className="text-base font-black text-slate-800 tabular-nums">{stats.sourceCounts["Phone"] || 0}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Carrier scenarios */}
            <div className="space-y-3.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-100 pb-1.5">Major Package Issues</span>
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs p-3 bg-rose-50/70 hover:bg-rose-50 border border-rose-200/70 rounded-xl transition-colors">
                  <span className="font-semibold text-rose-800 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600" /> Damaged Packages
                  </span>
                  <Badge className="bg-rose-600 text-white font-bold tabular-nums">{stats.damaged}</Badge>
                </div>
                <div className="flex justify-between items-center text-xs p-3 bg-orange-50/70 hover:bg-orange-50 border border-orange-200/70 rounded-xl transition-colors">
                  <span className="font-semibold text-orange-800 flex items-center gap-2">
                    <Truck className="h-4 w-4 text-orange-600" /> Lost In Transit
                  </span>
                  <Badge className="bg-orange-500 text-white font-bold tabular-nums">{stats.lostInTransit}</Badge>
                </div>
              </div>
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
              Volume of tickets by enquiry category across the current filtered view.
            </CardDescription>
          </div>
          <Badge variant="secondary" className="text-[11px] bg-slate-100 text-slate-700 font-semibold w-fit">
            {enquiryChartData.length} {enquiryChartData.length === 1 ? "Category" : "Categories"}
          </Badge>
        </CardHeader>
        <CardContent className="p-6">
          {enquiryChartData.length === 0 ? (
            <div className="text-center text-xs text-slate-400 italic py-10">
              No enquiry types recorded matching active filters.
            </div>
          ) : (
            <div style={{ height: Math.max(220, enquiryChartData.length * 40 + 40) }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={enquiryChartData}
                  layout="vertical"
                  margin={{ top: 8, right: 56, left: 16, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={{ stroke: "#cbd5e1" }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={210}
                    tick={{ fontSize: 11, fill: "#334155", fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "#f8fafc" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const item = payload[0].payload as { name: string; count: number; percentage: number };
                      return (
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
                          <p className="font-bold text-slate-800">{item.name}</p>
                          <p className="text-slate-600 mt-0.5 tabular-nums">
                            <span className="font-bold text-[#095c7b]">{item.count.toLocaleString()}</span> tickets ({item.percentage}%)
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={22}>
                    {enquiryChartData.map((_, idx) => (
                      <Cell key={idx} fill={ENQUIRY_BAR_COLORS[idx % ENQUIRY_BAR_COLORS.length]} />
                    ))}
                    <LabelList
                      dataKey="count"
                      position="right"
                      formatter={(val: unknown) => {
                        const num = Number(val) || 0;
                        const pct = stats.total > 0 ? Math.round((num / stats.total) * 100) : 0;
                        return `${num} (${pct}%)`;
                      }}
                      style={{ fontSize: 11, fontWeight: 700, fill: "#334155" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* QUICK TABLE: FLAGGED INCORRECT RECEIVER PACKAGES */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-slate-50/50 py-4 px-6 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800">Incorrect Barcode &amp; Receiver Flag History</CardTitle>
            <CardDescription className="text-xs text-slate-500">List of barcode tickets flagged with incorrect details and updated receiver profiles.</CardDescription>
          </div>
          <Badge className="bg-amber-100 hover:bg-amber-100 text-amber-800 font-bold border border-amber-300 py-1 px-2.5 text-xs">
            {stats.incorrectReceiver} Flagged Packages
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                  <th className="px-6 py-3.5">Ticket No</th>
                  <th className="px-6 py-3.5">Barcode / ID</th>
                  <th className="px-6 py-3.5">Original Recipient</th>
                  <th className="px-6 py-3.5">Corrected Recipient</th>
                  <th className="px-6 py-3.5">Corrected Address</th>
                  <th className="px-6 py-3.5">SLA</th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {filteredTickets.filter(t => t.hasNewReceiverDetails === true).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-400 italic">
                      No packages are currently flagged with incorrect receiver details.
                    </td>
                  </tr>
                ) : (
                  filteredTickets
                    .filter(t => t.hasNewReceiverDetails === true)
                    .map((t) => {
                      const sla = getSlaState(t);
                      return (
                        <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4 font-bold text-[#095c7b]">
                            {t.ticketNumber}
                          </td>
                          <td className="px-6 py-4">
                            <span className="flex items-center gap-1.5 font-mono text-[11px]">
                              <Barcode className="h-3.5 w-3.5 text-slate-400" />
                              {t.trackingIdentifier}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-slate-500">
                            {t.receiverName || "N/A"}
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-800">
                            {t.newReceiverName || "N/A"}
                          </td>
                          <td className="px-6 py-4 max-w-[240px] truncate" title={t.newReceiverAddress}>
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                              {t.newReceiverAddress || "N/A"}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <Badge className={`border text-[10px] font-bold ${getSlaBadgeColor(sla)}`}>
                              {sla}
                            </Badge>
                          </td>
                          <td className="px-6 py-4 text-right">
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
        </CardContent>
      </Card>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
