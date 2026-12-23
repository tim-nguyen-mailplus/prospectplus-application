"use client";

import { useEffect, useState, useMemo } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import { useRouter } from "next/navigation";
import { FullScreenLoader } from "@/components/ui/loader";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  where,
  getDocs,
  doc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { firestore as db } from "@/lib/firebase";
import { getAllUsers } from "@/services/firebase";
import { BulkUploadDialog } from "./components/bulk-upload-dialog";
import Link from "next/link";
import {
  PlusCircle,
  FileSpreadsheet,
  Search,
  Barcode,
  AlertTriangle,
  UserCheck,
  Inbox,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Archive,
  Ticket as TicketIcon,
} from "lucide-react";
import { ApplyFiltersButton, onFilterKeyDown } from "@/components/ui/apply-filters-button";
import { useStagedFilters } from "@/hooks/use-staged-filters";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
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

export default function TicketsListPage() {
  const { userProfile, loading } = useAuth();
  const { canView } = usePermissions();
  const router = useRouter();
  
  // Data states
  const [tickets, setTickets] = useState<any[]>([]);
  const [csUsers, setCsUsers] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [showBulkUpload, setShowBulkUpload] = useState(false);

  // Filters and views states
  const [activeStatusTab, setActiveStatusTab] = useState<string>("All active");
  const [savedView, setSavedView] = useState<string>("None");
  const [sortField, setSortField] = useState<"createdAt" | "updatedAt" | "priority" | "customer" | "ticket">("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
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
    selectedPriority: string;
    selectedAssignee: string;
    selectedSource: string;
  }>({
    searchQuery: "",
    selectedPriority: "all",
    selectedAssignee: "all",
    selectedSource: "all",
  });
  const [packageConnotes, setPackageConnotes] = useState<Record<string, string>>({});

  const toggleSort = (field: "createdAt" | "updatedAt" | "priority" | "customer" | "ticket") => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "createdAt" || field === "updatedAt" ? "desc" : "asc");
    }
  };

  // Helper to extract connote number from package
  const getConnoteFromPackage = (pkg: any) => {
    if (pkg.connote_number) return pkg.connote_number;
    const scansList = pkg.scans || pkg.scanss;
    if (scansList && Array.isArray(scansList) && scansList.length > 0) {
      for (let i = scansList.length - 1; i >= 0; i--) {
        if (scansList[i] && scansList[i].connote_number) {
          return scansList[i].connote_number;
        }
      }
    }
    return null;
  };

  // Helper to chunk arrays
  const chunkArray = (arr: any[], size: number) => {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  };

  // Resolve package connote numbers
  useEffect(() => {
    if (tickets.length === 0) return;
    
    const fetchConnotes = async () => {
      try {
        const trackingIds = Array.from(
          new Set(
            tickets
              .map((t: any) => t.trackingIdentifier)
              .filter((id) => id && id !== "N/A" && id.trim() !== "")
          )
        );
        
        if (trackingIds.length === 0) return;

        const connoteMap: Record<string, string> = {};
        const packagesRef = collection(db, "packages");
        const chunks = chunkArray(trackingIds, 30);
        
        await Promise.all(
          chunks.map(async (chunk) => {
            // Query by code (barcode)
            const qCode = query(packagesRef, where("code", "in", chunk));
            const snapCode = await getDocs(qCode);
            snapCode.docs.forEach((doc) => {
              const data = doc.data();
              const connote = getConnoteFromPackage(data);
              if (connote) {
                connoteMap[data.code] = connote;
              }
            });
            
            // Query by order_number
            const qOrder = query(packagesRef, where("order_number", "in", chunk));
            const snapOrder = await getDocs(qOrder);
            snapOrder.docs.forEach((doc) => {
              const data = doc.data();
              const connote = getConnoteFromPackage(data);
              if (connote) {
                if (data.order_number) connoteMap[data.order_number] = connote;
                if (data.code) connoteMap[data.code] = connote;
              }
            });
          })
        );
        
        setPackageConnotes((prev) => ({ ...prev, ...connoteMap }));
      } catch (err) {
        console.error("Error fetching package connotes:", err);
      }
    };
    
    fetchConnotes();
  }, [tickets]);

  // Fetch tickets and users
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

    // Subscribe to tickets
    const q = query(collection(db, "tickets"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ticketsData = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setTickets(ticketsData);
      setLoadingTickets(false);
    });

    // Load users
    async function loadUsers() {
      try {
        const users = await getAllUsers();
        const cs = users.filter((u) => {
          const hasCsInAssigned = u.assignedRoles?.some(
            (r: string) =>
              r.toLowerCase() === "customer service" ||
              r.toLowerCase() === "customer success"
          );
          const isCsDefault =
            u.defaultRole?.toLowerCase() === "customer service" ||
            u.defaultRole?.toLowerCase() === "customer success";
          const isCsRole =
            u.role?.toLowerCase() === "customer service" ||
            u.role?.toLowerCase() === "customer success";
          return hasCsInAssigned || isCsDefault || isCsRole;
        });
        setCsUsers(cs);
      } catch (err) {
        console.error("Failed to load customer service users:", err);
      }
    }
    loadUsers();

    return () => unsubscribe();
  }, [userProfile, loading, router]);

  // SLA State Helper
  const getSlaState = (ticket: any) => {
    const isPaused = ticket.status === "Awaiting Operations" || ticket.status === "Awaiting IT" || ticket.status === "Closed" || ticket.status === "Resolved" || ticket.status === "Lost in Transit" || ticket.status === "Damaged";
    if (isPaused) {
      return { color: "green", label: "Resolved / Paused" };
    }

    const lastUpdate = ticket.updatedAt || ticket.createdAt;
    const time = lastUpdate?.toDate
      ? lastUpdate.toDate()
      : lastUpdate
      ? new Date(lastUpdate)
      : null;

    if (!time || isNaN(time.getTime())) {
      return { color: "green", label: "Within SLA" };
    }

    const diffMs = Date.now() - time.getTime();
    const ageHours = diffMs / (1000 * 60 * 60);

    if (ageHours > 24) {
      return { color: "red", label: "Breached (no activity > 24h)" };
    } else if (ageHours > 12) {
      return { color: "amber", label: "Approaching SLA (>12h)" };
    }
    return { color: "green", label: "Within SLA" };
  };

  // Age Formatting Helper
  const formatAge = (createdAt: any) => {
    const created = createdAt?.toDate
      ? createdAt.toDate()
      : createdAt
      ? new Date(createdAt)
      : null;
    if (!created || isNaN(created.getTime())) return "1h";
    const diffMs = Date.now() - created.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 24) {
      return `${Math.max(1, diffHours)}h`;
    }
    const days = Math.floor(diffHours / 24);
    const remainingHours = diffHours % 24;
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
  };

  // Last Update Formatting Helper
  const formatLastUpdate = (updatedAt: any, createdAt: any) => {
    const time = updatedAt || createdAt;
    const date = time?.toDate
      ? time.toDate()
      : time
      ? new Date(time)
      : null;
    if (!date || isNaN(date.getTime())) return "1h ago";
    const diffMs = Date.now() - date.getTime();
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    if (diffMinutes < 60) {
      return `${Math.max(1, diffMinutes)}m ago`;
    }
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) {
      return `${diffHours}h ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
  };

  // Dynamic Statistics Calculations
  const stats = useMemo(() => {
    let openCount = 0;
    let breachedCount = 0;
    let dueSoonCount = 0;
    let resolvedTodayCount = 0;

    const getSydneyTime = (dateVal: Date) => {
      return new Date(dateVal.toLocaleString("en-US", { timeZone: "Australia/Sydney" }));
    };
    const nowSydney = getSydneyTime(new Date());
    const startOfToday = new Date(nowSydney);
    startOfToday.setHours(0, 0, 0, 0);

    tickets.forEach((t) => {
      const isClosed = t.status === "Resolved" || t.status === "Closed" || t.status === "Lost in Transit" || t.status === "Damaged";
      
      // Open tickets count
      if (!isClosed) {
        openCount++;
        
        // SLA Statuses
        const sla = getSlaState(t);
        if (sla.color === "red") {
          breachedCount++;
        } else if (sla.color === "amber") {
          dueSoonCount++;
        }
      }

      // Resolved today calculation
      if (isClosed) {
        const rawUpdatedDate = t.updatedAt?.toDate
          ? t.updatedAt.toDate()
          : t.updatedAt
          ? new Date(t.updatedAt)
          : t.createdAt?.toDate
          ? t.createdAt.toDate()
          : null;
        if (rawUpdatedDate) {
          const updatedDateSydney = getSydneyTime(rawUpdatedDate);
          if (updatedDateSydney >= startOfToday) {
            resolvedTodayCount++;
          }
        }
      }
    });

    return {
      open: openCount,
      breached: breachedCount,
      dueSoon: dueSoonCount,
      resolvedToday: resolvedTodayCount,
    };
  }, [tickets]);

  // Active tickets base list (non-closed, non-child unless searching)
  const activeTicketsBase = useMemo(() => {
    return tickets.filter((t) => {
      if (t.parentTicketId) return false;
      const isClosed =
        t.status === "Resolved" ||
        t.status === "Closed" ||
        t.status === "Lost in Transit" ||
        t.status === "Damaged";
      return !isClosed;
    });
  }, [tickets]);

  // Queue counts for status tabs and saved views
  const queueCounts = useMemo(() => {
    let open = 0;
    let investigating = 0;
    let awaitingOps = 0;
    let awaitingCustomer = 0;
    let myOpen = 0;
    let unassigned = 0;
    let breached = 0;

    const userEmailLower = (userProfile?.email || "").toLowerCase();
    const userNameLower = (userProfile?.displayName || "").toLowerCase();

    activeTicketsBase.forEach((t) => {
      if (t.status === "Open") open++;
      else if (t.status === "Investigating") investigating++;
      else if (t.status === "Awaiting Operations") awaitingOps++;
      else if (t.status === "Awaiting Customer") awaitingCustomer++;

      if (userProfile) {
        const assignedLower = (t.assignedUser || "").toLowerCase();
        if (
          assignedLower === userEmailLower ||
          assignedLower === userNameLower ||
          t.assignedUser === userProfile.uid
        ) {
          myOpen++;
        }
      }

      if (!t.assignedUser || t.assignedUser.toLowerCase() === "unassigned") {
        unassigned++;
      }

      if (getSlaState(t).color === "red") {
        breached++;
      }
    });

    return {
      allActive: activeTicketsBase.length,
      open,
      investigating,
      awaitingOps,
      awaitingCustomer,
      myOpen,
      unassigned,
      breached,
    };
  }, [activeTicketsBase, userProfile]);

  // Filter options for SearchableSelect
  const priorityOptions = useMemo(
    () => [
      { value: "all", label: "All Priorities" },
      { value: "Urgent", label: "Urgent" },
      { value: "High", label: "High" },
      { value: "Standard", label: "Standard" },
    ],
    []
  );

  const assigneeFilterOptions = useMemo(() => {
    const sortedUsers = [...csUsers]
      .map((u) => u.displayName || u.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));

    return [
      { value: "all", label: "All Assignees" },
      { value: "unassigned", label: "Unassigned" },
      ...sortedUsers.map((name) => ({ value: name, label: name })),
    ];
  }, [csUsers]);

  const inlineAssigneeOptions = useMemo(() => {
    const sortedUsers = [...csUsers]
      .map((u) => u.displayName || u.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));

    return [
      { value: "unassigned", label: "Unassigned" },
      ...sortedUsers.map((name) => ({ value: name, label: name })),
    ];
  }, [csUsers]);

  const sourceOptions = useMemo(
    () => [
      { value: "all", label: "All Sources" },
      { value: "CRM", label: "CRM" },
      { value: "Email", label: "Email" },
      { value: "Phone", label: "Phone" },
      { value: "Website", label: "Website" },
    ],
    []
  );

  // Main Filtering & Sorting Logic
  const filteredTickets = useMemo(() => {
    const toMs = (val: any) => {
      if (!val) return 0;
      const d = val?.toDate ? val.toDate() : new Date(val);
      return isNaN(d.getTime()) ? 0 : d.getTime();
    };

    const priorityRank = (p: string) => {
      if (p === "Urgent") return 3;
      if (p === "High") return 2;
      return 1;
    };

    const filtered = tickets.filter((t) => {
      // 0. Hide child tickets from the dashboard list unless we are performing a text search
      if (!appliedFilters.searchQuery.trim() && t.parentTicketId) {
        return false;
      }

      const isClosed =
        t.status === "Resolved" ||
        t.status === "Closed" ||
        t.status === "Lost in Transit" ||
        t.status === "Damaged";

      // Active views omit Resolved/Closed
      if (isClosed) return false;

      // 1. Status Tabs
      if (activeStatusTab === "Open" && t.status !== "Open") return false;
      if (activeStatusTab === "Investigating" && t.status !== "Investigating") return false;
      if (activeStatusTab === "Awaiting Ops" && t.status !== "Awaiting Operations") return false;
      if (activeStatusTab === "Awaiting Customer" && t.status !== "Awaiting Customer") return false;

      // 2. Saved Views Filter
      if (savedView === "My open tickets" && userProfile) {
        const assignedLower = (t.assignedUser || "").toLowerCase();
        const userEmailLower = (userProfile.email || "").toLowerCase();
        const userNameLower = (userProfile.displayName || "").toLowerCase();
        if (
          assignedLower !== userEmailLower &&
          assignedLower !== userNameLower &&
          t.assignedUser !== userProfile.uid
        ) {
          return false;
        }
      }
      if (savedView === "Unassigned") {
        if (t.assignedUser && t.assignedUser.toLowerCase() !== "unassigned") {
          return false;
        }
      }
      if (savedView === "Breached SLA") {
        if (getSlaState(t).color !== "red") return false;
      }

      // 3. Search Barcode, ticket #, customer, reference, connote number
      if (appliedFilters.searchQuery.trim() !== "") {
        const queryLower = appliedFilters.searchQuery.toLowerCase();
        const cleanQuery = queryLower.startsWith("#") ? queryLower.slice(1) : queryLower;
        const ticketId = (t.id || "").toLowerCase();
        const ticketNum = (t.ticketNumber || "").toLowerCase();
        const barcode = (t.trackingIdentifier || "").toLowerCase();
        const connote = (
          t.connoteNumber ||
          (t.trackingIdentifier && packageConnotes[t.trackingIdentifier]) ||
          ""
        ).toLowerCase();
        const customer = (t.customerName || t.customerCompany || "").toLowerCase();
        const reference = (t.description || "").toLowerCase();

        if (
          !ticketId.includes(queryLower) &&
          !ticketId.includes(cleanQuery) &&
          !ticketNum.includes(queryLower) &&
          !ticketNum.includes(cleanQuery) &&
          !barcode.includes(queryLower) &&
          !connote.includes(queryLower) &&
          !customer.includes(queryLower) &&
          !reference.includes(queryLower)
        ) {
          return false;
        }
      }

      // 4. Select dropdowns
      if (
        appliedFilters.selectedPriority !== "all" &&
        (t.priority || "Standard") !== appliedFilters.selectedPriority
      ) {
        return false;
      }
      if (appliedFilters.selectedAssignee !== "all") {
        if (appliedFilters.selectedAssignee === "unassigned") {
          if (t.assignedUser && t.assignedUser.toLowerCase() !== "unassigned") {
            return false;
          }
        } else if (t.assignedUser !== appliedFilters.selectedAssignee) {
          return false;
        }
      }
      if (
        appliedFilters.selectedSource !== "all" &&
        (t.source || "CRM") !== appliedFilters.selectedSource
      ) {
        return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === "createdAt") {
        cmp = toMs(a.createdAt) - toMs(b.createdAt);
      } else if (sortField === "updatedAt") {
        cmp = toMs(a.updatedAt || a.createdAt) - toMs(b.updatedAt || b.createdAt);
      } else if (sortField === "priority") {
        cmp = priorityRank(a.priority || "Standard") - priorityRank(b.priority || "Standard");
      } else if (sortField === "customer") {
        cmp = (a.customerCompany || "").localeCompare(b.customerCompany || "");
      } else if (sortField === "ticket") {
        cmp = (a.ticketNumber || a.id || "").localeCompare(b.ticketNumber || b.id || "", undefined, {
          numeric: true,
        });
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [tickets, activeStatusTab, savedView, appliedFilters, userProfile, packageConnotes, sortField, sortDir]);

  if (loading || loadingTickets) return <FullScreenLoader message="Loading CRM tickets..." />;

  const SortIcon = ({ field }: { field: typeof sortField }) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[#095C7B]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#095C7B]" />
    );
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case "Investigating":
        return "bg-[#095C7B]/10 text-[#095C7B] border-[#095C7B]/20";
      case "Awaiting Operations":
        return "bg-amber-50 text-amber-800 border-amber-200";
      case "Awaiting Customer":
        return "bg-sky-50 text-sky-800 border-sky-200";
      case "Awaiting Assignment":
        return "bg-yellow-50 text-yellow-800 border-yellow-200";
      case "Resolved":
      case "Closed":
      case "Lost in Transit":
      case "Damaged":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      default:
        return "bg-slate-100 text-[#1A3D33] border-slate-200";
    }
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33] font-sans">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* HEADER */}
        <PageHeader
          title="Active Tickets"
          description="Track, investigate, and resolve open customer support tickets."
          actions={
            <>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/admin/tickets/archived">
                  <Archive className="h-4 w-4 mr-1.5 text-[#2A4E43]" />
                  Archived
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/admin/tickets/extract">
                  <Barcode className="h-4 w-4 mr-1.5 text-[#095C7B]" />
                  Barcode &amp; Notes Extractor
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowBulkUpload(true)}
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <FileSpreadsheet className="h-4 w-4 mr-1.5 text-[#2A4E43]" />
                Bulk Upload
              </Button>
              <Button
                asChild
                size="sm"
                className="bg-[#095C7B] hover:bg-[#07475F] text-white shadow-sm"
              >
                <Link href="/admin/tickets/create">
                  <PlusCircle className="h-4 w-4 mr-1.5" />
                  New Ticket
                </Link>
              </Button>
            </>
          }
        />

        {/* KPI STRIP */}
        <section
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          aria-label="Active Tickets KPIs"
        >
          <OverviewKpiCard
            label="Open Tickets"
            value={stats.open}
            valueTone="ink"
            footer="Total active tickets in queue"
          />
          <OverviewKpiCard
            label="SLA Breached"
            value={stats.breached}
            valueTone={stats.breached > 0 ? "danger" : "ink"}
            badge={
              stats.breached > 0 ? (
                <Badge className="bg-[#D32F2F] text-white text-[11px] font-semibold">
                  &gt;24h idle
                </Badge>
              ) : null
            }
            footer="No activity for more than 24 hours"
          />
          <OverviewKpiCard
            label="Due Soon"
            value={stats.dueSoon}
            valueTone="amber"
            badge={
              stats.dueSoon > 0 ? (
                <Badge
                  variant="secondary"
                  className="bg-amber-100 text-amber-800 text-[11px] font-semibold"
                >
                  &gt;12h idle
                </Badge>
              ) : null
            }
            footer="Approaching 24-hour SLA threshold"
          />
          <OverviewKpiCard
            label="Resolved Today"
            value={stats.resolvedToday}
            valueTone="teal"
            footer="Closed or resolved today (Sydney)"
          />
        </section>

        {/* QUEUE SCOPE & SAVED VIEWS */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white rounded-xl border border-[#1A3D33]/10 p-2 shadow-sm">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Ticket Status Queue"
          >
            {[
              { id: "All active", label: "All Active", count: queueCounts.allActive },
              { id: "Open", label: "Open", count: queueCounts.open },
              { id: "Investigating", label: "Investigating", count: queueCounts.investigating },
              { id: "Awaiting Ops", label: "Awaiting Ops", count: queueCounts.awaitingOps },
              { id: "Awaiting Customer", label: "Awaiting Customer", count: queueCounts.awaitingCustomer },
            ].map((tab) => {
              const active = activeStatusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveStatusTab(tab.id)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]",
                    active
                      ? "bg-[#095C7B] text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  )}
                >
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

          <div className="flex flex-wrap items-center gap-1.5 border-t lg:border-t-0 lg:border-l border-slate-200/80 pt-2 lg:pt-0 lg:pl-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]/70 px-1">
              Views:
            </span>
            {[
              {
                id: "My open tickets",
                label: "My Open",
                count: queueCounts.myOpen,
                icon: UserCheck,
              },
              {
                id: "Unassigned",
                label: "Unassigned",
                count: queueCounts.unassigned,
                icon: Inbox,
              },
              {
                id: "Breached SLA",
                label: "Breached SLA",
                count: queueCounts.breached,
                icon: AlertTriangle,
              },
            ].map((view) => {
              const Icon = view.icon;
              const active = savedView === view.id;
              return (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => setSavedView(active ? "None" : view.id)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors inline-flex items-center gap-1.5 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]",
                    active
                      ? "bg-[#1A3D33] text-white border-[#1A3D33]"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{view.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
                      active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-700"
                    )}
                  >
                    {view.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* SEARCH & FILTERS */}
        <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="relative md:col-span-5">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter("searchQuery", e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  placeholder="Search barcode, connote #, ticket #, customer, reference…"
                  aria-label="Search active tickets"
                  className="pl-9 bg-white"
                />
              </div>

              <div className="md:col-span-2">
                <SearchableSelect
                  value={draftFilters.selectedPriority}
                  onValueChange={(val) => updateDraftFilter("selectedPriority", val)}
                  options={priorityOptions}
                  placeholder="Priority"
                  searchPlaceholder="Filter priority..."
                  sortAlphabetically={false}
                  aria-label="Filter by priority"
                />
              </div>

              <div className="md:col-span-2">
                <SearchableSelect
                  value={draftFilters.selectedAssignee}
                  onValueChange={(val) => updateDraftFilter("selectedAssignee", val)}
                  options={assigneeFilterOptions}
                  placeholder="Assignee"
                  searchPlaceholder="Search assignee..."
                  sortAlphabetically={false}
                  aria-label="Filter by assignee"
                />
              </div>

              <div className="md:col-span-2">
                <SearchableSelect
                  value={draftFilters.selectedSource}
                  onValueChange={(val) => updateDraftFilter("selectedSource", val)}
                  options={sourceOptions}
                  placeholder="Source"
                  searchPlaceholder="Search source..."
                  sortAlphabetically={false}
                  aria-label="Filter by source"
                />
              </div>

              <div className="md:col-span-1 flex justify-end">
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={
                    hasActiveFilters ||
                    activeStatusTab !== "All active" ||
                    savedView !== "None"
                  }
                  onReset={() => {
                    resetFilters();
                    setActiveStatusTab("All active");
                    setSavedView("None");
                  }}
                  resetLabel="Reset"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* TICKETS TABLE */}
        <Card className="bg-white border-[#1A3D33]/10 shadow-sm overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/90 hover:bg-slate-50/90 border-b border-slate-200">
                <TableHead className="w-[84px] text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  SLA
                </TableHead>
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
                  Tracking / Connote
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
                  Source
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Status
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("priority")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33]"
                  >
                    Priority <SortIcon field="priority" />
                  </button>
                </TableHead>
                <TableHead className="w-[185px] text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  Assignee
                </TableHead>
                <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("createdAt")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33] ml-auto"
                  >
                    Age <SortIcon field="createdAt" />
                  </button>
                </TableHead>
                <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-[#2A4E43]">
                  <button
                    type="button"
                    onClick={() => toggleSort("updatedAt")}
                    className="inline-flex items-center gap-1 hover:text-[#1A3D33] ml-auto"
                  >
                    Updated <SortIcon field="updatedAt" />
                  </button>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredTickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center gap-2.5 max-w-sm mx-auto">
                      <div className="h-10 w-10 rounded-full bg-[#d0dfcd]/60 flex items-center justify-center text-[#1A3D33]">
                        <TicketIcon className="h-5 w-5" />
                      </div>
                      <p className="text-sm font-semibold text-[#1A3D33]">
                        No active tickets match your view
                      </p>
                      <p className="text-xs text-[#2A4E43]">
                        {hasActiveFilters ||
                        activeStatusTab !== "All active" ||
                        savedView !== "None"
                          ? "Try clearing your search or status filters to see all open tickets."
                          : "Create a new ticket or bulk upload a CSV to get started."}
                      </p>
                      {(hasActiveFilters ||
                        activeStatusTab !== "All active" ||
                        savedView !== "None") ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            resetFilters();
                            setActiveStatusTab("All active");
                            setSavedView("None");
                          }}
                          className="mt-1 bg-white"
                        >
                          Reset All Filters
                        </Button>
                      ) : (
                        <Button
                          asChild
                          size="sm"
                          className="mt-1 bg-[#095C7B] hover:bg-[#07475F] text-white"
                        >
                          <Link href="/admin/tickets/create">
                            <PlusCircle className="h-4 w-4 mr-1.5" />
                            New Ticket
                          </Link>
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredTickets.map((t) => {
                  const sla = getSlaState(t);
                  const connote =
                    t.connoteNumber ||
                    (t.trackingIdentifier && packageConnotes[t.trackingIdentifier]) ||
                    null;
                  const isUnassigned =
                    !t.assignedUser || t.assignedUser.toLowerCase() === "unassigned";

                  return (
                    <TableRow
                      key={t.id}
                      onClick={() => router.push(`/admin/tickets/${t.id}`)}
                      className="cursor-pointer hover:bg-[#d0dfcd]/20 transition-colors"
                    >
                      {/* SLA */}
                      <TableCell>
                        <div
                          className="inline-flex items-center gap-1.5"
                          title={sla.label}
                        >
                          <span
                            className={cn(
                              "w-2 h-2 rounded-full shrink-0",
                              sla.color === "red"
                                ? "bg-[#D32F2F] animate-pulse"
                                : sla.color === "amber"
                                ? "bg-[#A8763A]"
                                : "bg-emerald-600"
                            )}
                          />
                          <span
                            className={cn(
                              "text-[11px] font-medium tabular-nums",
                              sla.color === "red"
                                ? "text-[#D32F2F] font-semibold"
                                : sla.color === "amber"
                                ? "text-[#A8763A]"
                                : "text-slate-600"
                            )}
                          >
                            {sla.color === "red"
                              ? ">24h"
                              : sla.color === "amber"
                              ? ">12h"
                              : "OK"}
                          </span>
                        </div>
                      </TableCell>

                      {/* Ticket Identifier */}
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <span className="font-mono font-semibold text-[#095C7B] tabular-nums hover:underline">
                            {t.ticketNumber ||
                              (t.id ? `#${t.id.slice(0, 8).toUpperCase()}` : "MPS-NEW")}
                          </span>
                          {t.isMasterCase && (
                            <Badge className="bg-[#095C7B] text-white text-[10px] font-semibold px-1.5 py-0 w-max">
                              Master Case
                            </Badge>
                          )}
                          {t.parentTicketId && (
                            <Badge
                              variant="secondary"
                              className="bg-slate-200 text-slate-700 text-[10px] font-semibold px-1.5 py-0 w-max"
                            >
                              Child Ticket
                            </Badge>
                          )}
                        </div>
                      </TableCell>

                      {/* Tracking / Connote */}
                      <TableCell>
                        <div className="flex flex-col gap-0.5 font-mono text-xs tabular-nums">
                          <span className="text-[#1A3D33]">
                            {t.trackingIdentifier || "—"}
                          </span>
                          {connote && (
                            <span className="text-[11px] text-slate-500">
                              Connote: {connote}
                            </span>
                          )}
                          {isUnassigned && (
                            <Badge
                              variant="outline"
                              className="mt-0.5 bg-rose-50 text-[#D32F2F] border-rose-200 text-[10px] font-semibold px-1.5 py-0 w-max"
                            >
                              Unassigned
                            </Badge>
                          )}
                        </div>
                      </TableCell>

                      {/* Customer */}
                      <TableCell>
                        <span className="font-semibold text-[#1A3D33] line-clamp-2">
                          {t.customerCompany || "—"}
                        </span>
                      </TableCell>

                      {/* Enquiry Type */}
                      <TableCell className="text-xs text-slate-700 max-w-[180px]">
                        <span className="line-clamp-2">
                          {Array.isArray(t.enquiryType)
                            ? t.enquiryType.join(", ")
                            : t.enquiryType || "—"}
                        </span>
                      </TableCell>

                      {/* Source */}
                      <TableCell className="text-xs text-slate-600">
                        {t.source || "—"}
                      </TableCell>

                      {/* Status */}
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[11px] font-semibold whitespace-nowrap",
                            getStatusBadgeClass(t.status || "New")
                          )}
                        >
                          {t.status || "New"}
                        </Badge>
                      </TableCell>

                      {/* Priority */}
                      <TableCell>
                        <span
                          className={cn(
                            "text-xs font-semibold",
                            t.priority === "Urgent"
                              ? "text-[#D32F2F]"
                              : t.priority === "High"
                              ? "text-[#A8763A]"
                              : "text-slate-600"
                          )}
                        >
                          {t.priority || "Standard"}
                        </span>
                      </TableCell>

                      {/* Assignee */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <SearchableSelect
                          value={t.assignedUser || "unassigned"}
                          onValueChange={async (newAssignee) => {
                            try {
                              const ticketRef = doc(db, "tickets", t.id);
                              await updateDoc(ticketRef, {
                                assignedUser: newAssignee,
                                updatedAt: serverTimestamp(),
                              });
                              toast.success(
                                `Assigned ticket ${t.ticketNumber || t.id} to ${
                                  newAssignee === "unassigned" ? "Unassigned" : newAssignee
                                }`
                              );
                            } catch (err) {
                              console.error("Error updating assignee:", err);
                              toast.error("Failed to update assignee");
                            }
                          }}
                          options={inlineAssigneeOptions}
                          placeholder="Assign..."
                          searchPlaceholder="Search rep..."
                          sortAlphabetically={false}
                          triggerClassName="h-8 text-xs px-2.5 bg-white border-slate-200"
                          aria-label={`Assignee for ticket ${t.ticketNumber || t.id}`}
                        />
                      </TableCell>

                      {/* Age */}
                      <TableCell className="text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {formatAge(t.createdAt)}
                      </TableCell>

                      {/* Last Update */}
                      <TableCell className="text-right text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {formatLastUpdate(t.updatedAt, t.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {/* TABLE FOOTER */}
          <div className="px-4 py-3 border-t border-slate-200/80 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 text-xs text-[#2A4E43]">
            <span className="tabular-nums">
              Showing <strong className="font-semibold text-[#1A3D33]">{filteredTickets.length}</strong> of{" "}
              <strong className="font-semibold text-[#1A3D33]">{activeTicketsBase.length}</strong> active tickets
            </span>
            <span>Click any row to open the Case Viewer</span>
          </div>
        </Card>

        {/* BULK UPLOAD DIALOG */}
        <BulkUploadDialog
          open={showBulkUpload}
          onOpenChange={setShowBulkUpload}
          csUsers={csUsers}
          onImportComplete={() => {
            // Snapshot listener updates tickets automatically
          }}
        />
      </div>
    </div>
  );
}
