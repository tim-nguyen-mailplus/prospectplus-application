"use client";

import { useEffect, useState, useMemo } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/hooks/use-auth";
import { useExportAccess } from "@/hooks/use-export-access";
import { ExportRequestDialog } from "@/components/shared/export-request-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { useRouter } from "next/navigation";
import { FullScreenLoader } from "@/components/ui/loader";
import { collection, query, orderBy, onSnapshot } from "firebase/firestore";
import { firestore as db } from "@/lib/firebase";
import Link from "next/link";
import {
  Search,
  Download,
  ArrowLeft,
  Archive,
  CheckCircle2,
  AlertOctagon,
  PackageX,
  ShieldCheck,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Calendar,
  Tag,
  UserCheck,
  MapPin,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { ApplyFiltersButton, onFilterKeyDown } from "@/components/ui/apply-filters-button";
import { useStagedFilters } from "@/hooks/use-staged-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OverviewKpiCard } from "@/components/overview/overview-primitives";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

type SortField = "closedAt" | "ticket" | "customer" | "ageAtClose";

function toMs(val: any): number {
  if (!val) return 0;
  if (typeof val?.toDate === "function") return val.toDate().getTime();
  const ms = new Date(val).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function getAgeMs(createdAt: any, updatedAt: any): number {
  const created = toMs(createdAt);
  const updated = toMs(updatedAt);
  if (!created || !updated) return 0;
  return Math.max(0, updated - created);
}

export default function ArchivedTicketsListPage() {
  const { userProfile, loading } = useAuth();
  const exportAccess = useExportAccess("tickets", "Archived Tickets");
  const { canView } = usePermissions();
  const router = useRouter();

  // Data states
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  // Filters, sorting, and pagination states
  const [activeOutcomeTab, setActiveOutcomeTab] = useState<string>("all");
  const [sortField, setSortField] = useState<SortField>("closedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);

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
    selectedDateRange: string;
    selectedEnquiryType: string;
    selectedAssignee: string;
    selectedDepot: string;
  }>({
    searchQuery: "",
    selectedDateRange: "all",
    selectedEnquiryType: "all",
    selectedAssignee: "all",
    selectedDepot: "all",
  });

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "closedAt" || field === "ageAtClose" ? "desc" : "asc");
    }
    setCurrentPage(1);
  };

  // Fetch archived tickets
  useEffect(() => {
    if (loading) return;

    if (!userProfile) {
      router.push("/signin");
      return;
    }

    if (!canView("tickets")) {
      router.push("/admin/dashboard");
      return;
    }

    const q = query(collection(db, "tickets"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ticketsData = snapshot.docs
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        .filter(
          (t: any) =>
            t.status === "Resolved" ||
            t.status === "Closed" ||
            t.status === "Lost in Transit" ||
            t.status === "Damaged"
        );
      setTickets(ticketsData);
      setLoadingTickets(false);
    });

    return () => unsubscribe();
  }, [userProfile, loading, router, canView]);

  // Helpers for identifying outcomes
  const getTicketOutcomes = (t: any) => {
    const enquiryTypeStr = Array.isArray(t.enquiryType)
      ? t.enquiryType.join(" ")
      : typeof t.enquiryType === "string"
        ? t.enquiryType
        : "";

    const isDamaged =
      (t.status || "").toLowerCase().includes("damaged") ||
      enquiryTypeStr.toLowerCase().includes("damaged") ||
      (t.issueCategory || []).some((c: string) => c.toLowerCase().includes("damaged"));

    const isLost =
      (t.status || "").toLowerCase().includes("lost") ||
      enquiryTypeStr.toLowerCase().includes("lost") ||
      (t.notes || "").toLowerCase().includes("lost in transit");

    return { isDamaged, isLost };
  };

  // Helper: Name formatting
  const formatResolvedBy = (assignedUser: string) => {
    if (!assignedUser || assignedUser === "unassigned") return "—";
    if (assignedUser.includes("@")) {
      const parts = assignedUser.split("@")[0].split(".");
      if (parts.length >= 2) {
        const first = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
        const last = parts[1].charAt(0).toUpperCase() + ".";
        return `${first} ${last}`;
      }
      return parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    }
    const parts = assignedUser.split(" ");
    if (parts.length >= 2) {
      const first = parts[0];
      const last = parts[parts.length - 1];
      return `${first} ${last.charAt(0).toUpperCase()}.`;
    }
    return assignedUser;
  };

  // Helper: Closed date formatting
  const formatClosedDate = (dateVal: any) => {
    const ms = toMs(dateVal);
    if (!ms) return "—";
    return new Date(ms).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Australia/Sydney",
    });
  };

  // Helper: Age at Close
  const formatAgeAtClose = (createdAt: any, updatedAt: any) => {
    const diffMs = getAgeMs(createdAt, updatedAt);
    if (diffMs <= 0) return "1h";
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 24) {
      return `${Math.max(1, diffHours)}h`;
    }
    const days = Math.floor(diffHours / 24);
    return `${days}d`;
  };

  // Outcome counts across all archived tickets
  const outcomeCounts = useMemo(() => {
    let resolved = 0;
    let lost = 0;
    let damaged = 0;
    let freightsafe = 0;

    tickets.forEach((t) => {
      const { isDamaged, isLost } = getTicketOutcomes(t);
      if (isLost) lost++;
      if (isDamaged) damaged++;
      if (!isLost && !isDamaged) resolved++;
      if (t.freightSafeEligible === true) freightsafe++;
    });

    return {
      all: tickets.length,
      resolved,
      lost,
      damaged,
      freightsafe,
    };
  }, [tickets]);

  // Dynamic filter options for SearchableSelect
  const dateRangeOptions: SearchableSelectOption[] = useMemo(
    () => [
      { value: "all", label: "All Time" },
      { value: "today", label: "Today" },
      { value: "yesterday", label: "Yesterday" },
      { value: "7days", label: "Last 7 Days" },
      { value: "30days", label: "Last 30 Days" },
    ],
    []
  );

  const enquiryTypeOptions: SearchableSelectOption[] = useMemo(() => {
    const types = new Set<string>();
    tickets.forEach((t) => {
      if (t.enquiryType) {
        if (Array.isArray(t.enquiryType)) {
          t.enquiryType.forEach((type: string) => types.add(type));
        } else {
          types.add(t.enquiryType);
        }
      }
    });
    const sorted = Array.from(types).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })
    );
    return [
      { value: "all", label: "All Enquiry Types" },
      ...sorted.map((type) => ({ value: type, label: type })),
    ];
  }, [tickets]);

  const assigneeOptions: SearchableSelectOption[] = useMemo(() => {
    const assignees = new Set<string>();
    tickets.forEach((t) => {
      if (t.assignedUser && t.assignedUser !== "unassigned") {
        assignees.add(t.assignedUser);
      }
    });
    const sorted = Array.from(assignees)
      .map((user) => ({ value: user, label: formatResolvedBy(user), sublabel: user }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true })
      );
    return [{ value: "all", label: "All Assignees" }, ...sorted];
  }, [tickets]);

  const depotOptions: SearchableSelectOption[] = useMemo(() => {
    const depots = new Set<string>();
    tickets.forEach((t) => {
      const depotVal = t.currentDepot || t.franchisee || t.depot;
      if (depotVal && depotVal !== "N/A" && depotVal !== "Unknown") {
        depots.add(depotVal);
      }
    });
    const sorted = Array.from(depots).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })
    );
    return [
      { value: "all", label: "All Depots" },
      ...sorted.map((depot) => ({ value: depot, label: depot })),
    ];
  }, [tickets]);

  // Main Filtering & Sorting Logic
  const filteredTickets = useMemo(() => {
    const filtered = tickets.filter((t) => {
      const { isDamaged, isLost } = getTicketOutcomes(t);

      // 1. Outcome Tabs
      if (activeOutcomeTab === "resolved" && (isLost || isDamaged)) return false;
      if (activeOutcomeTab === "lost" && !isLost) return false;
      if (activeOutcomeTab === "damaged" && !isDamaged) return false;
      if (activeOutcomeTab === "freightsafe" && t.freightSafeEligible !== true) return false;

      // 2. Search query matching barcode, ticket #, customer
      if (appliedFilters.searchQuery.trim() !== "") {
        const queryLower = appliedFilters.searchQuery.toLowerCase();
        const cleanQuery = queryLower.startsWith("#") ? queryLower.slice(1) : queryLower;
        const ticketId = (t.id || "").toLowerCase();
        const ticketNum = (t.ticketNumber || "").toLowerCase();
        const barcode = (t.trackingIdentifier || "").toLowerCase();
        const contactName = (t.customerContactName || "").toLowerCase();
        const companyName = (t.customerCompany || "").toLowerCase();

        if (
          !ticketId.includes(queryLower) &&
          !ticketId.includes(cleanQuery) &&
          !ticketNum.includes(queryLower) &&
          !ticketNum.includes(cleanQuery) &&
          !barcode.includes(queryLower) &&
          !contactName.includes(queryLower) &&
          !companyName.includes(queryLower)
        ) {
          return false;
        }
      }

      // 3. Date Range
      if (appliedFilters.selectedDateRange !== "all") {
        const updatedTime = toMs(t.updatedAt || t.createdAt);
        const now = Date.now();
        const oneDayMs = 24 * 60 * 60 * 1000;

        if (appliedFilters.selectedDateRange === "today") {
          const startOfToday = new Date();
          startOfToday.setHours(0, 0, 0, 0);
          if (updatedTime < startOfToday.getTime()) return false;
        } else if (appliedFilters.selectedDateRange === "yesterday") {
          const startOfToday = new Date();
          startOfToday.setHours(0, 0, 0, 0);
          const startOfYesterday = new Date(startOfToday.getTime() - oneDayMs);
          if (updatedTime < startOfYesterday.getTime() || updatedTime >= startOfToday.getTime())
            return false;
        } else if (appliedFilters.selectedDateRange === "7days") {
          if (now - updatedTime > 7 * oneDayMs) return false;
        } else if (appliedFilters.selectedDateRange === "30days") {
          if (now - updatedTime > 30 * oneDayMs) return false;
        }
      }

      // 4. Enquiry Type Dropdown
      if (appliedFilters.selectedEnquiryType !== "all") {
        if (Array.isArray(t.enquiryType)) {
          if (!t.enquiryType.includes(appliedFilters.selectedEnquiryType)) return false;
        } else if (t.enquiryType !== appliedFilters.selectedEnquiryType) {
          return false;
        }
      }

      // 5. Assignee Dropdown
      if (
        appliedFilters.selectedAssignee !== "all" &&
        t.assignedUser !== appliedFilters.selectedAssignee
      ) {
        return false;
      }

      // 6. Depot Dropdown
      if (appliedFilters.selectedDepot !== "all") {
        const depotVal = t.currentDepot || t.franchisee || t.depot;
        if (depotVal !== appliedFilters.selectedDepot) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === "closedAt") {
        cmp = toMs(a.updatedAt || a.createdAt) - toMs(b.updatedAt || b.createdAt);
      } else if (sortField === "ticket") {
        cmp = (a.ticketNumber || a.id || "").localeCompare(b.ticketNumber || b.id || "", undefined, {
          numeric: true,
        });
      } else if (sortField === "customer") {
        cmp = (a.customerCompany || "").localeCompare(b.customerCompany || "", undefined, {
          sensitivity: "base",
        });
      } else if (sortField === "ageAtClose") {
        cmp = getAgeMs(a.createdAt, a.updatedAt) - getAgeMs(b.createdAt, b.updatedAt);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [tickets, activeOutcomeTab, appliedFilters, sortField, sortDir]);

  // Reset pagination when filter results change
  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTickets = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTickets.slice(start, start + PAGE_SIZE);
  }, [filteredTickets, safePage]);

  // CSV Export handler
  const handleExportCSV = () => {
    const grant = exportAccess.getApprovedGrant("Archived Tickets CSV");
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest("Archived Tickets CSV", `${filteredTickets.length} tickets`);
      return;
    }
    const headers = [
      "Ticket ID",
      "Barcode",
      "Customer Contact",
      "Customer Company",
      "Enquiry Type",
      "Outcome",
      "Closed Date",
      "Resolved By",
      "Age at Close",
    ];

    const escapeCsvCell = (val: any) => `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = filteredTickets.map((t) => {
      const { isDamaged, isLost } = getTicketOutcomes(t);
      const outcome = isLost ? "Lost in Transit" : isDamaged ? "Damaged" : "Resolved";
      return [
        escapeCsvCell(t.ticketNumber || (t.id ? `#${t.id.toUpperCase()}` : "")),
        escapeCsvCell(t.trackingIdentifier || ""),
        escapeCsvCell(t.customerContactName || ""),
        escapeCsvCell(t.customerCompany || ""),
        escapeCsvCell(Array.isArray(t.enquiryType) ? t.enquiryType.join(", ") : t.enquiryType || ""),
        escapeCsvCell(outcome),
        escapeCsvCell(formatClosedDate(t.updatedAt || t.createdAt)),
        escapeCsvCell(formatResolvedBy(t.assignedUser)),
        escapeCsvCell(formatAgeAtClose(t.createdAt, t.updatedAt)),
      ];
    });

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `archived_tickets_${new Date().toISOString().split("T")[0]}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading || loadingTickets) return <FullScreenLoader message="Loading archived tickets..." />;

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[#095C7B]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#095C7B]" />
    );
  };

  const hasAnyFilter = hasActiveFilters || activeOutcomeTab !== "all";

  const handleResetAll = () => {
    resetFilters();
    setActiveOutcomeTab("all");
    setCurrentPage(1);
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33] font-sans">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* HEADER */}
        <PageHeader
          title="Archived Tickets"
          description="Browse, filter, and export closed and resolved support tickets by outcome."
          actions={
            <>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/admin/tickets">
                  <ArrowLeft className="h-4 w-4 mr-1.5 text-[#2A4E43]" />
                  Active Tickets
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCSV}
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Download className="h-4 w-4 mr-1.5 text-[#095C7B]" />
                Export CSV
              </Button>
            </>
          }
        />

        {/* KPI STRIP */}
        <section
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          aria-label="Archived Tickets Summary"
        >
          <OverviewKpiCard
            label="Total Archived"
            value={outcomeCounts.all}
            valueTone="ink"
            footer="All closed and resolved tickets"
          />
          <OverviewKpiCard
            label="Resolved / Closed"
            value={outcomeCounts.resolved}
            valueTone="teal"
            footer="Standard resolutions without claim"
          />
          <OverviewKpiCard
            label="Lost in Transit"
            value={outcomeCounts.lost}
            valueTone={outcomeCounts.lost > 0 ? "danger" : "ink"}
            footer="Confirmed or escalated lost items"
          />
          <OverviewKpiCard
            label="Damaged Items"
            value={outcomeCounts.damaged}
            valueTone="amber"
            badge={
              outcomeCounts.freightsafe > 0 ? (
                <Badge
                  variant="secondary"
                  className="bg-sky-100 text-[#095C7B] text-[11px] font-semibold"
                >
                  {outcomeCounts.freightsafe} FreightSafe
                </Badge>
              ) : null
            }
            footer="Damaged claims & FreightSafe eligible"
          />
        </section>

        {/* OUTCOME TABS */}
        <div className="bg-white rounded-xl border border-[#1A3D33]/10 p-2 shadow-sm">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Ticket Outcome Filter"
          >
            {[
              { id: "all", label: "All Closed", count: outcomeCounts.all, icon: Archive },
              {
                id: "resolved",
                label: "Resolved / Closed",
                count: outcomeCounts.resolved,
                icon: CheckCircle2,
              },
              {
                id: "lost",
                label: "Lost in Transit",
                count: outcomeCounts.lost,
                icon: AlertOctagon,
              },
              {
                id: "damaged",
                label: "Damaged",
                count: outcomeCounts.damaged,
                icon: PackageX,
              },
              {
                id: "freightsafe",
                label: "FreightSafe",
                count: outcomeCounts.freightsafe,
                icon: ShieldCheck,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeOutcomeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveOutcomeTab(tab.id);
                    setCurrentPage(1);
                  }}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]",
                    active
                      ? "bg-[#095C7B] text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums",
                      active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-700"
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* SEARCH & STAGED FILTERS */}
        <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
          <CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-2 lg:col-span-4 space-y-1.5">
                <label
                  htmlFor="archived-search"
                  className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <Search className="h-3.5 w-3.5 text-[#095C7B]" />
                  Search Tickets
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input
                    id="archived-search"
                    value={draftFilters.searchQuery}
                    onChange={(e) => updateDraftFilter("searchQuery", e.target.value)}
                    onKeyDown={(e) =>
                      onFilterKeyDown(e, () => {
                        applyFilters();
                        setCurrentPage(1);
                      })
                    }
                    placeholder="Barcode, ticket #, customer…"
                    className="pl-9 bg-white"
                  />
                </div>
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095C7B]" />
                  Closed Date
                </span>
                <SearchableSelect
                  value={draftFilters.selectedDateRange}
                  onValueChange={(val) => updateDraftFilter("selectedDateRange", val)}
                  options={dateRangeOptions}
                  placeholder="All Time"
                  searchPlaceholder="Filter date range..."
                  sortAlphabetically={false}
                  aria-label="Filter by closed date range"
                />
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-[#095C7B]" />
                  Enquiry Type
                </span>
                <SearchableSelect
                  value={draftFilters.selectedEnquiryType}
                  onValueChange={(val) => updateDraftFilter("selectedEnquiryType", val)}
                  options={enquiryTypeOptions}
                  placeholder="All Enquiry Types"
                  searchPlaceholder="Search enquiry type..."
                  sortAlphabetically={false}
                  aria-label="Filter by enquiry type"
                />
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-[#095C7B]" />
                  Assignee
                </span>
                <SearchableSelect
                  value={draftFilters.selectedAssignee}
                  onValueChange={(val) => updateDraftFilter("selectedAssignee", val)}
                  options={assigneeOptions}
                  placeholder="All Assignees"
                  searchPlaceholder="Search assignee..."
                  sortAlphabetically={false}
                  aria-label="Filter by assignee"
                />
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#095C7B]" />
                  Depot
                </span>
                <SearchableSelect
                  value={draftFilters.selectedDepot}
                  onValueChange={(val) => updateDraftFilter("selectedDepot", val)}
                  options={depotOptions}
                  placeholder="All Depots"
                  searchPlaceholder="Search depot..."
                  sortAlphabetically={true}
                  aria-label="Filter by depot"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <p className="text-xs text-[#2A4E43] tabular-nums">
                Showing <strong className="font-semibold text-[#1A3D33]">{filteredTickets.length}</strong> of{" "}
                <strong className="font-semibold text-[#1A3D33]">{tickets.length}</strong> archived tickets
              </p>
              <ApplyFiltersButton
                onApply={() => {
                  applyFilters();
                  setCurrentPage(1);
                }}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasAnyFilter}
                onReset={handleResetAll}
                resetLabel="Reset Filters"
              />
            </div>
          </CardContent>
        </Card>

        {/* TICKETS TABLE */}
        <Card className="bg-white border-[#1A3D33]/10 shadow-sm overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/90 hover:bg-slate-50/90 border-b border-slate-200">
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("ticket")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33]"
                  >
                    Ticket <SortIcon field="ticket" />
                  </button>
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Barcode
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("customer")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33]"
                  >
                    Customer <SortIcon field="customer" />
                  </button>
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Enquiry Type
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Outcome
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("closedAt")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33]"
                  >
                    Closed Date <SortIcon field="closedAt" />
                  </button>
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Resolved By
                </TableHead>
                <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("ageAtClose")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33] ml-auto"
                  >
                    Age at Close <SortIcon field="ageAtClose" />
                  </button>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedTickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2.5 max-w-sm mx-auto">
                      <div className="h-10 w-10 rounded-full bg-[#d0dfcd]/60 flex items-center justify-center text-[#1A3D33]">
                        <Archive className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-semibold text-[#1A3D33]">
                        No archived tickets match your filters
                      </p>
                      <p className="text-xs text-[#2A4E43]">
                        {hasAnyFilter
                          ? "Try adjusting your outcome tab, search query, or date range to see more closed tickets."
                          : "Resolved and closed tickets will appear here once archived."}
                      </p>
                      {hasAnyFilter && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleResetAll}
                          className="mt-1 bg-white"
                        >
                          Reset All Filters
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                paginatedTickets.map((t) => {
                  const { isDamaged, isLost } = getTicketOutcomes(t);
                  const ticketLabel =
                    t.ticketNumber || (t.id ? `#${t.id.slice(0, 8).toUpperCase()}` : "MPS-NEW");

                  return (
                    <TableRow
                      key={t.id}
                      tabIndex={0}
                      onClick={() => router.push(`/admin/tickets/${t.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          router.push(`/admin/tickets/${t.id}`);
                        }
                      }}
                      className="cursor-pointer hover:bg-[#d0dfcd]/20 focus-visible:outline-none focus-visible:bg-[#d0dfcd]/25 transition-colors"
                    >
                      {/* Ticket */}
                      <TableCell>
                        <span className="font-mono font-semibold text-[#095C7B] tabular-nums hover:underline">
                          {ticketLabel}
                        </span>
                      </TableCell>

                      {/* Barcode */}
                      <TableCell className="font-mono text-xs tabular-nums text-slate-600">
                        {t.trackingIdentifier || "—"}
                      </TableCell>

                      {/* Customer */}
                      <TableCell className="max-w-[260px]">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-[#1A3D33] line-clamp-2">
                            {t.customerCompany || "—"}
                          </span>
                          {t.customerContactName &&
                            t.customerContactName !== t.customerCompany && (
                              <span className="text-[11px] text-slate-500 truncate">
                                {t.customerContactName}
                              </span>
                            )}
                        </div>
                      </TableCell>

                      {/* Enquiry Type */}
                      <TableCell className="text-xs text-slate-700 max-w-[200px]">
                        <span className="line-clamp-2">
                          {Array.isArray(t.enquiryType)
                            ? t.enquiryType.join(", ")
                            : t.enquiryType || "—"}
                        </span>
                      </TableCell>

                      {/* Outcome */}
                      <TableCell>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isLost && (
                            <Badge
                              variant="outline"
                              className="bg-rose-50 text-[#D32F2F] border-rose-200 text-[11px] font-semibold whitespace-nowrap"
                            >
                              Lost in Transit
                            </Badge>
                          )}
                          {isDamaged && (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-800 border-amber-200 text-[11px] font-semibold whitespace-nowrap"
                            >
                              Damaged
                            </Badge>
                          )}
                          {!isLost && !isDamaged && (
                            <Badge
                              variant="outline"
                              className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px] font-semibold whitespace-nowrap"
                            >
                              Resolved
                            </Badge>
                          )}
                          {t.freightSafeEligible && (
                            <Badge
                              variant="outline"
                              className="bg-sky-50 text-[#095C7B] border-sky-200 text-[11px] font-semibold whitespace-nowrap"
                            >
                              FreightSafe
                            </Badge>
                          )}
                        </div>
                      </TableCell>

                      {/* Closed Date */}
                      <TableCell className="text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatClosedDate(t.updatedAt || t.createdAt)}
                      </TableCell>

                      {/* Resolved By */}
                      <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                        {formatResolvedBy(t.assignedUser)}
                      </TableCell>

                      {/* Age at Close */}
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {formatAgeAtClose(t.createdAt, t.updatedAt)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {/* TABLE FOOTER & PAGINATION */}
          <div className="px-4 py-3 border-t border-slate-200/80 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs text-[#2A4E43]">
            <span className="tabular-nums">
              Showing{" "}
              <strong className="font-semibold text-[#1A3D33]">
                {filteredTickets.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredTickets.length)}
              </strong>{" "}
              of <strong className="font-semibold text-[#1A3D33]">{filteredTickets.length}</strong>{" "}
              matching tickets
            </span>

            <div className="flex items-center gap-3">
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="h-7 px-2 bg-white text-xs"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <span className="tabular-nums font-medium text-[#1A3D33] px-1">
                    Page {safePage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="h-7 px-2 bg-white text-xs"
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
              <span className="hidden sm:inline">Click any row to open the Case Viewer</span>
            </div>
          </div>
        </Card>

        <ExportRequestDialog {...exportAccess.dialogProps} />
      </div>
    </div>
  );
}
