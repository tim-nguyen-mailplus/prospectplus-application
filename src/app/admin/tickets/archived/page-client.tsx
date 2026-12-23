"use client";

import { useEffect, useState, useMemo } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/hooks/use-auth";
import { useExportAccess } from "@/hooks/use-export-access";
import { ExportRestrictedBanner, ExportRequestDialog } from "@/components/shared/export-request-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { useRouter } from "next/navigation";
import { FullScreenLoader } from "@/components/ui/loader";
import { collection, query, orderBy, onSnapshot } from "firebase/firestore";
import { firestore as db } from "@/lib/firebase";
import { getAllUsers } from "@/services/firebase";
import Link from "next/link";
import { Search, RefreshCw, Download } from "lucide-react";
import { ApplyFiltersButton, onFilterKeyDown } from "@/components/ui/apply-filters-button";
import { useStagedFilters } from "@/hooks/use-staged-filters";

export default function ArchivedTicketsListPage() {
  const { userProfile, loading } = useAuth();
  const exportAccess = useExportAccess("tickets", "Archived Tickets");
  const { canView } = usePermissions();
  const router = useRouter();

  // Data states
  const [tickets, setTickets] = useState<any[]>([]);
  const [csUsers, setCsUsers] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  // Filters and views states
  const [activeOutcomeTab, setActiveOutcomeTab] = useState<string>("all"); // "all", "resolved", "lost", "damaged"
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

    // Subscribe to tickets (where status is Closed or Resolved)
    const q = query(collection(db, "tickets"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const ticketsData = snapshot.docs
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        .filter((t: any) => t.status === "Resolved" || t.status === "Closed" || t.status === "Lost in Transit" || t.status === "Damaged");
      setTickets(ticketsData);
      setLoadingTickets(false);
    });

    // Load users
    async function loadUsers() {
      try {
        const users = await getAllUsers();
        setCsUsers(users);
      } catch (err) {
        console.error("Failed to load customer service users:", err);
      }
    }
    loadUsers();

    return () => unsubscribe();
  }, [userProfile, loading, router]);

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
      (t.issueCategory || []).some((c: string) =>
        c.toLowerCase().includes("damaged")
      );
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
    const date = dateVal?.toDate ? dateVal.toDate() : dateVal ? new Date(dateVal) : null;
    if (!date || isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Australia/Sydney",
    }); // "28 Jun 2026"
  };

  // Helper: Age at Close
  const formatAgeAtClose = (createdAt: any, updatedAt: any) => {
    const created = createdAt?.toDate ? createdAt.toDate() : createdAt ? new Date(createdAt) : null;
    const updated = updatedAt?.toDate ? updatedAt.toDate() : updatedAt ? new Date(updatedAt) : null;
    if (!created || !updated) return "1h";
    const diffMs = updated.getTime() - created.getTime();
    if (diffMs <= 0) return "1h";
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 24) {
      return `${Math.max(1, diffHours)}h`;
    }
    const days = Math.floor(diffHours / 24);
    return `${days}d`;
  };

  // Dynamic filter values
  const uniqueEnquiryTypes = useMemo(() => {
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
    return Array.from(types).sort();
  }, [tickets]);

  const uniqueAssignees = useMemo(() => {
    const assignees = new Set<string>();
    tickets.forEach((t) => {
      if (t.assignedUser && t.assignedUser !== "unassigned") {
        assignees.add(t.assignedUser);
      }
    });
    return Array.from(assignees).sort();
  }, [tickets]);

  const uniqueDepots = useMemo(() => {
    const depots = new Set<string>();
    tickets.forEach((t) => {
      const depotVal = t.currentDepot || t.franchisee || t.depot;
      if (depotVal && depotVal !== "N/A" && depotVal !== "Unknown") {
        depots.add(depotVal);
      }
    });
    return Array.from(depots).sort();
  }, [tickets]);

  // Main Filtering Logic
  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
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
        const updatedTime = t.updatedAt?.toDate ? t.updatedAt.toDate().getTime() : t.updatedAt ? new Date(t.updatedAt).getTime() : 0;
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
          if (updatedTime < startOfYesterday.getTime() || updatedTime >= startOfToday.getTime()) return false;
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
      if (appliedFilters.selectedAssignee !== "all" && t.assignedUser !== appliedFilters.selectedAssignee) {
        return false;
      }

      // 6. Depot Dropdown
      if (appliedFilters.selectedDepot !== "all") {
        const depotVal = t.currentDepot || t.franchisee || t.depot;
        if (depotVal !== appliedFilters.selectedDepot) return false;
      }

      return true;
    }).sort((a, b) => {
      const dateA = a.updatedAt?.toDate ? a.updatedAt.toDate().getTime() : a.updatedAt ? new Date(a.updatedAt).getTime() : a.createdAt?.toDate ? a.createdAt.toDate().getTime() : a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.updatedAt?.toDate ? b.updatedAt.toDate().getTime() : b.updatedAt ? new Date(b.updatedAt).getTime() : b.createdAt?.toDate ? b.createdAt.toDate().getTime() : b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });
  }, [
    tickets,
    activeOutcomeTab,
    appliedFilters,
  ]);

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
        escapeCsvCell(t.id ? `#${t.id.toUpperCase()}` : ""),
        escapeCsvCell(t.trackingIdentifier || ""),
        escapeCsvCell(t.customerContactName || ""),
        escapeCsvCell(t.customerCompany || ""),
        escapeCsvCell(Array.isArray(t.enquiryType) ? t.enquiryType.join(", ") : (t.enquiryType || "")),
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
    link.setAttribute(
      "download",
      `archived_tickets_${new Date().toISOString().split("T")[0]}.csv`
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading || loadingTickets) return <FullScreenLoader message="Loading archived tickets..." />;

  return (
    <div className="min-h-screen bg-[#D7E3D2] text-[#0E3D3B] font-sans p-6 md:p-8">
      {/* HEADER */}
      <PageHeader
        eyebrow={
          <span className="text-[10px] font-mono tracking-wider text-[#2A4E43] uppercase">
            HOME / TICKETS
          </span>
        }
        title="Archived tickets"
        description="Browse closed and resolved support tickets by outcome."
      />

      {/* OUTCOME TAB FILTERS */}
      <div className="flex flex-wrap gap-2 mt-6">
        {[
          { id: "all", label: "All closed" },
          { id: "resolved", label: "✅ Resolved / Closed" },
          { id: "lost", label: "🔴 Lost in Transit" },
          { id: "damaged", label: "🟡 Damaged" },
          { id: "freightsafe", label: "📦 FreightSafe" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveOutcomeTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              activeOutcomeTab === tab.id
                ? "bg-[#0E3D3B] text-white border-[#0E3D3B] shadow-sm"
                : "bg-white text-[#5E706A] border-[#D7E2D5] hover:border-[#1A5A55]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* FILTERS & SEARCH ROW */}
      <div className="flex flex-col xl:flex-row gap-3 mt-6 items-stretch xl:items-center">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3.5 h-3.5 w-3.5 text-[#5E706A]" />
          <input
            value={draftFilters.searchQuery}
            onChange={(e) => updateDraftFilter("searchQuery", e.target.value)}
            onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
            className="w-full pl-10 pr-4 py-2.5 text-xs bg-white border border-[#D7E2D5] rounded-xl focus:outline-none focus:ring-1 focus:ring-[#0E3D3B] text-[#0E3D3B] placeholder-[#93A49B] shadow-sm"
            placeholder="Search barcode, ticket #, customer..."
          />
        </div>

        {/* Filters Select row */}
        <div className="flex flex-wrap gap-2 items-center">
          {/* Date range dropdown */}
          <select
            value={draftFilters.selectedDateRange}
            onChange={(e) => updateDraftFilter("selectedDateRange", e.target.value)}
            className="bg-white border border-[#D7E2D5] rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none text-[#5E706A] shadow-sm cursor-pointer"
          >
            <option value="all">Date range: All time</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="7days">Last 7 days</option>
            <option value="30days">Last 30 days</option>
          </select>

          {/* Enquiry type dropdown */}
          <select
            value={draftFilters.selectedEnquiryType}
            onChange={(e) => updateDraftFilter("selectedEnquiryType", e.target.value)}
            className="bg-white border border-[#D7E2D5] rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none text-[#5E706A] shadow-sm cursor-pointer"
          >
            <option value="all">Enquiry type: All</option>
            {uniqueEnquiryTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>

          {/* Assignee dropdown */}
          <select
            value={draftFilters.selectedAssignee}
            onChange={(e) => updateDraftFilter("selectedAssignee", e.target.value)}
            className="bg-white border border-[#D7E2D5] rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none text-[#5E706A] shadow-sm cursor-pointer"
          >
            <option value="all">Assignee: All</option>
            {uniqueAssignees.map((user) => (
              <option key={user} value={user}>
                {formatResolvedBy(user)}
              </option>
            ))}
          </select>

          {/* Depot dropdown */}
          <select
            value={draftFilters.selectedDepot}
            onChange={(e) => updateDraftFilter("selectedDepot", e.target.value)}
            className="bg-white border border-[#D7E2D5] rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none text-[#5E706A] shadow-sm cursor-pointer"
          >
            <option value="all">Depot: All</option>
            {uniqueDepots.map((depot) => (
              <option key={depot} value={depot}>
                {depot}
              </option>
            ))}
          </select>

          <ApplyFiltersButton
            onApply={() => applyFilters()}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            onReset={() => resetFilters()}
            resetLabel="Reset Filters"
          />

          {/* Export CSV Button */}
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 bg-white text-[#0E3D3B] border border-[#D7E2D5] px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-[#EAF1E7] transition-all shadow-sm"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* TICKETS TABLE */}
      <div className="bg-white border border-[#D7E2D5] rounded-2xl overflow-hidden mt-4 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#EAF1E7] border-b border-[#D7E2D5] text-[#5E706A] uppercase font-mono tracking-wider text-[10px]">
                <th className="px-5 py-3">Ticket</th>
                <th className="px-5 py-3">Barcode</th>
                <th className="px-5 py-3">Customer</th>
                <th className="px-5 py-3">Enquiry Type</th>
                <th className="px-5 py-3">Outcome</th>
                <th className="px-5 py-3">Closed Date</th>
                <th className="px-5 py-3">Resolved By</th>
                <th className="px-5 py-3">Age at Close</th>
              </tr>
            </thead>
            <tbody>
              {filteredTickets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-16 text-center text-[#93A49B] italic">
                    No archived tickets found.
                  </td>
                </tr>
              ) : (
                filteredTickets.map((t) => {
                  const { isDamaged, isLost } = getTicketOutcomes(t);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => router.push(`/admin/tickets/${t.id}`)}
                      className="border-b border-[#EAF1E7] hover:bg-[#E2EFF1]/50 cursor-pointer transition-colors"
                    >
                      {/* Ticket */}
                      <td className="px-5 py-4 font-mono font-bold text-[#14606F] hover:underline">
                        {t.ticketNumber || (t.id ? `#${t.id.slice(0, 8).toUpperCase()}` : "MPS-NEW")}
                      </td>

                      {/* Barcode */}
                      <td className="px-5 py-4 font-mono text-[#5E706A]">
                        {t.trackingIdentifier || "—"}
                      </td>

                      {/* Customer */}
                      <td className="px-5 py-4">
                        <span className="font-bold text-[#0E3D3B] bg-[#EAF1E7] px-2 py-1 rounded-md border border-[#C3D2C2] inline-block">
                          {t.customerCompany || "—"}
                        </span>
                      </td>

                      {/* Enquiry Type */}
                      <td className="px-5 py-4 font-medium">
                        {Array.isArray(t.enquiryType) ? t.enquiryType.join(", ") : (t.enquiryType || "—")}
                      </td>

                      {/* Outcome */}
                      <td className="px-5 py-4">
                        <div className="flex gap-1.5 flex-wrap animate-fade-in">
                          {isLost && (
                            <span className="bg-[#FCEAEA] text-[#B23B3B] px-2.5 py-1 rounded-md text-[10px] font-bold">
                              Lost in transit
                            </span>
                          )}
                          {isDamaged && (
                            <span className="bg-[#FBF3DA] text-[#8A6D00] px-2.5 py-1 rounded-md text-[10px] font-bold">
                              Damaged
                            </span>
                          )}
                          {!isLost && !isDamaged && (
                            <span className="bg-[#E4F3E5] text-[#2F7A3C] px-2.5 py-1 rounded-md text-[10px] font-bold">
                              Resolved
                            </span>
                          )}
                          {t.freightSafeEligible && (
                            <span className="bg-[#E2F0FB] text-[#0A6CB0] px-2.5 py-1 rounded-md text-[10px] font-bold">
                              FreightSafe
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Closed Date */}
                      <td className="px-5 py-4 text-[#5E706A]">
                        {formatClosedDate(t.updatedAt || t.createdAt)}
                      </td>

                      {/* Resolved By */}
                      <td className="px-5 py-4 text-[#5E706A]">
                        {formatResolvedBy(t.assignedUser)}
                      </td>

                      {/* Age at Close */}
                      <td className="px-5 py-4 font-mono">
                        {formatAgeAtClose(t.createdAt, t.updatedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Summary Text */}
      <div className="mt-4 text-xs text-[#5E706A] font-medium">
        Showing {filteredTickets.length} of {tickets.length} archived tickets · Use date range filter to narrow results.
      </div>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
