"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import { useRouter } from "next/navigation";
import {
  Search,
  Filter,
  Calendar,
  Barcode,
  Building,
  FileSpreadsheet,
  FileJson,
  Download,
  RefreshCw,
  Copy,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  User,
  MessageSquare,
  Layers,
  MapPin,
  Truck,
  Check,
  AlertCircle,
  X,
  FileText,
  ArrowLeft,
  ArrowUpDown,
  SlidersHorizontal,
  Sparkles,
  Info,
  CornerDownLeft,
  ListFilter,
  CheckSquare,
  Square,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApplyFiltersButton, onFilterKeyDown } from "@/components/ui/apply-filters-button";
import { useStagedFilters } from "@/hooks/use-staged-filters";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FullScreenLoader } from "@/components/ui/loader";
import { AccessDenied } from "@/components/access-denied";
import { ExtractedTicket, ExtractedTicketNote, ExtractedScan } from "@/lib/ticket-extractor";
import { convertExtractedTicketsToCsv, triggerBrowserDownload } from "@/lib/ticket-export-utils";

type SortField = "barcode" | "ticket" | "customer" | "date" | "notes" | "scanDate";
type SortOrder = "asc" | "desc";

export default function BarcodeTicketExtractPage() {
  const { user, userProfile, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();
  const router = useRouter();

  // Mode Selection: "query" (guided filters) or "batch" (direct paste)
  const [activeTabMode, setActiveTabMode] = useState<"query" | "batch">("query");
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  // Filter States
  const [customerFilter, setCustomerFilter] = useState("");
  const [ticketDateFrom, setTicketDateFrom] = useState("");
  const [ticketDateTo, setTicketDateTo] = useState("");
  const [scanDateFrom, setScanDateFrom] = useState("");
  const [scanDateTo, setScanDateTo] = useState("");
  const [barcodesInput, setBarcodesInput] = useState("");

  // Quick Preset Tracker
  const [activeTicketPreset, setActiveTicketPreset] = useState<string | null>(null);
  const [activeScanPreset, setActiveScanPreset] = useState<string | null>(null);

  // Execution States
  const [isExtracting, setIsExtracting] = useState(false);
  const [hasExtracted, setHasExtracted] = useState(false);
  const [tickets, setTickets] = useState<ExtractedTicket[]>([]);

  // Results Management States (staged)
  const {
    draftFilters: draftResultFilters,
    appliedFilters: appliedResultFilters,
    updateDraftFilter: updateDraftResultFilter,
    applyFilters: applyResultFilters,
    resetFilters: resetResultFilters,
    hasUnappliedFilters: hasUnappliedResultFilters,
    hasActiveFilters: hasActiveResultFilters,
  } = useStagedFilters<{
    resultSearchQuery: string;
    statusFilter: string;
    priorityFilter: string;
  }>({
    resultSearchQuery: "",
    statusFilter: "all",
    priorityFilter: "all",
  });
  const [selectedTicketIds, setSelectedTicketIds] = useState<Set<string>>(new Set());
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  // Pagination States
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Drawer / Inspection States
  const [selectedTicketIndex, setSelectedTicketIndex] = useState<number | null>(null);
  const [drawerActiveTab, setDrawerActiveTab] = useState<"notes" | "scans" | "details">("notes");
  const [drawerNoteSearch, setDrawerNoteSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Role access check - strictly identical to tickets page
  useEffect(() => {
    if (authLoading || loadingPermissions) return;

    if (!userProfile) {
      router.push("/signin");
      return;
    }

    if (!canView("tickets")) {
      router.push("/admin/dashboard");
      return;
    }
  }, [userProfile, authLoading, loadingPermissions, canView, router]);

  // Keyboard shortcut listener (Cmd+Enter / Ctrl+Enter to trigger extraction)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        handleRunExtraction();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  // Barcode count indicator
  const parsedBarcodesCount = useMemo(() => {
    if (!barcodesInput.trim()) return 0;
    return barcodesInput
      .split(/[\r\n,;\t]+/)
      .map((s) => s.trim())
      .filter(Boolean).length;
  }, [barcodesInput]);

  // Active filter count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (customerFilter.trim()) count++;
    if (ticketDateFrom || ticketDateTo) count++;
    if (scanDateFrom || scanDateTo) count++;
    if (barcodesInput.trim()) count++;
    return count;
  }, [customerFilter, ticketDateFrom, ticketDateTo, scanDateFrom, scanDateTo, barcodesInput]);

  // Quick Date Range Helper
  const applyDatePreset = (
    type: "ticket" | "scan",
    preset: "today" | "yesterday" | "last7" | "last30" | "thisMonth" | "clear"
  ) => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    let from = "";
    let to = "";

    if (preset === "today") {
      from = fmt(now);
      to = fmt(now);
    } else if (preset === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      from = fmt(y);
      to = fmt(y);
    } else if (preset === "last7") {
      const past = new Date(now);
      past.setDate(past.getDate() - 6);
      from = fmt(past);
      to = fmt(now);
    } else if (preset === "last30") {
      const past = new Date(now);
      past.setDate(past.getDate() - 29);
      from = fmt(past);
      to = fmt(now);
    } else if (preset === "thisMonth") {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      from = fmt(first);
      to = fmt(now);
    }

    if (type === "ticket") {
      setTicketDateFrom(from);
      setTicketDateTo(to);
      setActiveTicketPreset(preset === "clear" ? null : preset);
    } else {
      setScanDateFrom(from);
      setScanDateTo(to);
      setActiveScanPreset(preset === "clear" ? null : preset);
    }
  };

  // Run Extraction Handler
  const handleRunExtraction = async () => {
    if (!user) {
      toast.error("Please sign in to extract tickets");
      return;
    }

    setIsExtracting(true);
    try {
      const idToken = await user.getIdToken();
      const payload: any = {
        customerQuery: customerFilter.trim() || undefined,
        ticketDateFrom: ticketDateFrom || undefined,
        ticketDateTo: ticketDateTo || undefined,
        scanDateFrom: scanDateFrom || undefined,
        scanDateTo: scanDateTo || undefined,
        barcodes: barcodesInput.trim() || undefined,
        limit: 300,
      };

      if (customerFilter.trim() && /^MP-?\d+$/i.test(customerFilter.trim())) {
        payload.customerAccountNumber = customerFilter.trim();
      }

      const res = await fetch("/api/admin/tickets/extract", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to extract tickets");
      }

      setTickets(data.tickets || []);
      setHasExtracted(true);
      setSelectedTicketIds(new Set());
      setCurrentPage(1);

      toast.success(
        `Extracted ${data.totalTickets || 0} tickets across ${data.uniqueBarcodes || 0} barcodes`
      );
    } catch (err: any) {
      console.error("Extraction failed:", err);
      toast.error(err.message || "Failed to execute extraction");
    } finally {
      setIsExtracting(false);
    }
  };

  // Reset Filters Handler
  const handleResetFilters = () => {
    setCustomerFilter("");
    setTicketDateFrom("");
    setTicketDateTo("");
    setScanDateFrom("");
    setScanDateTo("");
    setBarcodesInput("");
    setActiveTicketPreset(null);
    setActiveScanPreset(null);
    resetResultFilters();
    setSelectedTicketIds(new Set());
    toast.info("All query filters reset");
  };

  // Copy to Clipboard
  const handleCopyToClipboard = (text: string, id: string, label: string = "Copied") => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success(`${label} copied to clipboard!`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Scope-aware Export Helpers
  // Scope can be "all-pages" (entire filtered dataset across every page), "selected", or "current-page"
  const getListForScope = (scope: "all-pages" | "selected" | "current-page" = "all-pages"): ExtractedTicket[] => {
    if (scope === "selected") {
      const selected = processedTickets.filter((t) => selectedTicketIds.has(t.ticketId));
      return selected.length > 0 ? selected : tickets.filter((t) => selectedTicketIds.has(t.ticketId));
    }
    if (scope === "current-page") {
      return paginatedTickets;
    }
    // "all-pages": exports ALL records across all pages matching active filters
    return processedTickets.length > 0 ? processedTickets : tickets;
  };

  // Export to CSV Handler (defaults to all pages)
  const handleExportCsv = (scope: "all-pages" | "selected" | "current-page" = "all-pages") => {
    const listToExport = getListForScope(scope);

    if (listToExport.length === 0) {
      toast.error("No tickets available to export");
      return;
    }

    try {
      const csvData = convertExtractedTicketsToCsv(listToExport);
      const dateTag = new Date().toISOString().split("T")[0];
      const scopeSuffix =
        scope === "selected"
          ? "-selected"
          : scope === "current-page"
          ? `-page-${currentPage}`
          : "-all-pages";

      triggerBrowserDownload(
        csvData,
        `barcode-tickets-notes-export${scopeSuffix}-${dateTag}.csv`,
        "text/csv;charset=utf-8;"
      );

      const scopeDescription =
        scope === "current-page"
          ? `page ${currentPage} (${listToExport.length} tickets)`
          : scope === "selected"
          ? `${listToExport.length} selected tickets`
          : `all ${listToExport.length} tickets across all ${totalPages} pages`;

      toast.success(`Exported ${scopeDescription} to CSV!`);
    } catch (err: any) {
      console.error("Export failed:", err);
      toast.error("Failed to generate CSV export");
    }
  };

  // Export to JSON Handler (defaults to all pages)
  const handleExportJson = (scope: "all-pages" | "selected" | "current-page" = "all-pages") => {
    const listToExport = getListForScope(scope);

    if (listToExport.length === 0) {
      toast.error("No tickets available to export");
      return;
    }

    try {
      const jsonString = JSON.stringify(listToExport, null, 2);
      const dateTag = new Date().toISOString().split("T")[0];
      const scopeSuffix =
        scope === "selected"
          ? "-selected"
          : scope === "current-page"
          ? `-page-${currentPage}`
          : "-all-pages";

      triggerBrowserDownload(
        jsonString,
        `barcode-tickets-notes${scopeSuffix}-${dateTag}.json`,
        "application/json"
      );

      const scopeDescription =
        scope === "current-page"
          ? `page ${currentPage} (${listToExport.length} tickets)`
          : scope === "selected"
          ? `${listToExport.length} selected tickets`
          : `all ${listToExport.length} tickets across all ${totalPages} pages`;

      toast.success(`Exported ${scopeDescription} to JSON!`);
    } catch (err: any) {
      console.error("Export failed:", err);
      toast.error("Failed to generate JSON export");
    }
  };

  // Copy Barcodes List (defaults to all pages)
  const handleCopyBarcodes = (scope: "all-pages" | "selected" = "all-pages") => {
    const list = getListForScope(scope);
    const codes = Array.from(
      new Set(list.map((t) => t.trackingIdentifier).filter((b) => b && b !== "N/A"))
    ).join("\n");

    if (!codes) {
      toast.error("No barcodes available to copy");
      return;
    }
    handleCopyToClipboard(
      codes,
      "barcodes-bulk",
      `${list.length} Barcodes (${scope === "selected" ? "Selected" : `All ${totalPages} Pages`})`
    );
  };

  // Format Zendesk / Carrier Dispute Summary
  const formatDisputeSummary = (ticket: ExtractedTicket): string => {
    const latestScanStr = ticket.latestScan
      ? `${ticket.latestScan.event || ticket.latestScan.status} at ${ticket.latestScan.location || "N/A"} on ${
          ticket.latestScan.date ? ticket.latestScan.date.split("T")[0] : ticket.latestScan.rawDate
        }`
      : "No scan events recorded";

    const notesSummary = ticket.combinedNotes
      .slice(0, 5)
      .map(
        (n, i) =>
          `• [${n.type.toUpperCase()}] ${n.date ? n.date.split("T")[0] : "N/A"} (${n.author}): ${n.content}`
      )
      .join("\n");

    return [
      `=== MAILPLUS TICKET INVESTIGATION SUMMARY ===`,
      `Ticket Number:   ${ticket.ticketNumber}`,
      `Barcode / ID:    ${ticket.trackingIdentifier}`,
      `Connote Number:  ${ticket.connoteNumber || "N/A"}`,
      `Customer:        ${ticket.customerCompany} (${ticket.customerAccountNumber || "N/A"})`,
      `Receiver:        ${ticket.receiverName || "N/A"}, ${ticket.receiverAddress || "N/A"}`,
      `Status:          ${ticket.status} (${ticket.priority} priority)`,
      `Enquiry Type:    ${ticket.enquiryType.join(", ")}`,
      `Latest Scan:     ${latestScanStr}`,
      ``,
      `--- RECENT INVESTIGATION & STAFF NOTES ---`,
      notesSummary || "None logged.",
      `=============================================`,
    ].join("\n");
  };

  // Filtered & Sorted Tickets
  const processedTickets = useMemo(() => {
    let result = [...tickets];

    // 1. Text Search Filter
    if (appliedResultFilters.resultSearchQuery.trim()) {
      const q = appliedResultFilters.resultSearchQuery.toLowerCase();
      result = result.filter((t) => {
        const barcodeMatch = t.trackingIdentifier.toLowerCase().includes(q);
        const connoteMatch = (t.connoteNumber || "").toLowerCase().includes(q);
        const ticketNumMatch = t.ticketNumber.toLowerCase().includes(q);
        const custMatch = t.customerCompany.toLowerCase().includes(q);
        const accMatch = t.customerAccountNumber.toLowerCase().includes(q);
        const descMatch = t.issueDescription.toLowerCase().includes(q);
        const notesMatch = t.combinedNotes.some((n) => n.content.toLowerCase().includes(q));
        return (
          barcodeMatch ||
          connoteMatch ||
          ticketNumMatch ||
          custMatch ||
          accMatch ||
          descMatch ||
          notesMatch
        );
      });
    }

    // 2. Status Filter
    if (appliedResultFilters.statusFilter !== "all") {
      result = result.filter((t) => {
        const s = t.status.toLowerCase();
        if (appliedResultFilters.statusFilter === "open") return s === "open";
        if (appliedResultFilters.statusFilter === "investigating") return s === "investigating" || s === "in progress";
        if (appliedResultFilters.statusFilter === "resolved") return s === "closed" || s === "resolved";
        if (appliedResultFilters.statusFilter === "lost") return s === "lost in transit" || s === "damaged";
        return true;
      });
    }

    // 3. Priority Filter
    if (appliedResultFilters.priorityFilter !== "all") {
      result = result.filter((t) => t.priority.toLowerCase() === appliedResultFilters.priorityFilter.toLowerCase());
    }

    // 4. Sorting
    result.sort((a, b) => {
      let comparison = 0;
      if (sortField === "barcode") {
        comparison = a.trackingIdentifier.localeCompare(b.trackingIdentifier);
      } else if (sortField === "ticket") {
        comparison = a.ticketNumber.localeCompare(b.ticketNumber);
      } else if (sortField === "customer") {
        comparison = a.customerCompany.localeCompare(b.customerCompany);
      } else if (sortField === "date") {
        const timeA = new Date(a.createdAt).getTime() || 0;
        const timeB = new Date(b.createdAt).getTime() || 0;
        comparison = timeA - timeB;
      } else if (sortField === "notes") {
        comparison = a.combinedNotes.length - b.combinedNotes.length;
      } else if (sortField === "scanDate") {
        const timeA = a.latestScan?.date ? new Date(a.latestScan.date).getTime() : 0;
        const timeB = b.latestScan?.date ? new Date(b.latestScan.date).getTime() : 0;
        comparison = timeA - timeB;
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [tickets, appliedResultFilters, sortField, sortOrder]);

  // Paginated Slices
  const totalPages = Math.ceil(processedTickets.length / pageSize) || 1;
  const paginatedTickets = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return processedTickets.slice(start, start + pageSize);
  }, [processedTickets, currentPage, pageSize]);

  // Toggle Table Sort
  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  // Multi-page Selection State & Handlers
  const isPageFullySelected = useMemo(() => {
    if (paginatedTickets.length === 0) return false;
    return paginatedTickets.every((t) => selectedTicketIds.has(t.ticketId));
  }, [paginatedTickets, selectedTicketIds]);

  const isAllPagesSelected = useMemo(() => {
    if (processedTickets.length === 0) return false;
    return (
      selectedTicketIds.size >= processedTickets.length &&
      processedTickets.every((t) => selectedTicketIds.has(t.ticketId))
    );
  }, [processedTickets, selectedTicketIds]);

  // Toggle selection for current page
  const toggleSelectCurrentPage = () => {
    const next = new Set(selectedTicketIds);
    if (isPageFullySelected) {
      paginatedTickets.forEach((t) => next.delete(t.ticketId));
    } else {
      paginatedTickets.forEach((t) => next.add(t.ticketId));
    }
    setSelectedTicketIds(next);
  };

  // Select all records across all pages
  const selectAllPages = () => {
    const next = new Set<string>();
    processedTickets.forEach((t) => next.add(t.ticketId));
    setSelectedTicketIds(next);
    toast.success(`Selected all ${processedTickets.length} tickets across all ${totalPages} pages`);
  };

  // Clear all selections
  const clearAllSelections = () => {
    setSelectedTicketIds(new Set());
  };

  const toggleSelectTicket = (id: string) => {
    const next = new Set(selectedTicketIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedTicketIds(next);
  };

  // Aggregate Metrics
  const metrics = useMemo(() => {
    const totalTickets = tickets.length;
    const uniqueBarcodes = new Set(
      tickets.map((t) => t.trackingIdentifier).filter((b) => b && b !== "N/A")
    ).size;
    const totalStaffNotes = tickets.reduce((acc, t) => acc + t.staffNotes.length, 0);
    const totalActions = tickets.reduce((acc, t) => acc + t.actions.length, 0);
    const totalMatchingScans = tickets.reduce((acc, t) => acc + t.matchingScans.length, 0);

    return {
      totalTickets,
      uniqueBarcodes,
      totalNotes: totalStaffNotes + totalActions,
      totalStaffNotes,
      totalActions,
      totalMatchingScans,
    };
  }, [tickets]);

  // Active Ticket for Slide-Over Drawer
  const activeTicket = useMemo(() => {
    if (selectedTicketIndex === null || !processedTickets[selectedTicketIndex]) return null;
    return processedTickets[selectedTicketIndex];
  }, [selectedTicketIndex, processedTickets]);

  // Filtered Notes in Drawer
  const activeTicketNotes = useMemo(() => {
    if (!activeTicket) return [];
    if (!drawerNoteSearch.trim()) return activeTicket.combinedNotes;
    const q = drawerNoteSearch.toLowerCase();
    return activeTicket.combinedNotes.filter(
      (n) => n.content.toLowerCase().includes(q) || n.author.toLowerCase().includes(q)
    );
  }, [activeTicket, drawerNoteSearch]);

  // Status Badge Helper
  const getStatusBadge = (status: string) => {
    const s = (status || "open").toLowerCase();
    if (s === "closed" || s === "resolved") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {status}
        </span>
      );
    }
    if (s === "lost in transit" || s === "damaged") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          {status}
        </span>
      );
    }
    if (s === "investigating" || s === "in progress") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-[#095c7b] border border-sky-200">
          <span className="h-1.5 w-1.5 rounded-full bg-[#095c7b] animate-pulse" />
          {status}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        {status}
      </span>
    );
  };

  // Priority Badge Helper
  const getPriorityBadge = (priority: string) => {
    const p = (priority || "standard").toLowerCase();
    if (p === "urgent") {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white shadow-xs">
          URGENT
        </span>
      );
    }
    if (p === "high") {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white">
          HIGH
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600">
        Standard
      </span>
    );
  };

  if (authLoading || loadingPermissions) {
    return <FullScreenLoader message="Verifying ticket access permissions..." />;
  }

  if (!userProfile || !canView("tickets")) {
    return <AccessDenied customPageName="Barcode & Notes Extractor" />;
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="bg-[#d0dfcd] min-h-screen p-4 sm:p-6 lg:p-8 space-y-6 text-slate-800 font-sans">
        {/* TOP HEADER & BREADCRUMB */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Link
                href="/admin/tickets"
                className="inline-flex items-center text-xs font-semibold text-[#095c7b] hover:text-[#063d52] hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                All Tickets
              </Link>
              <span className="text-slate-400">/</span>
              <span className="text-xs font-medium text-slate-600">Service Desk</span>
              <span className="text-slate-400">/</span>
              <span className="text-xs font-bold text-slate-900 bg-white/60 px-2 py-0.5 rounded-md border border-[#C3D2C2]">
                Barcode & Notes Extractor
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#095c7b] text-white flex items-center justify-center shadow-md">
                <Barcode className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-black text-[#095c7b] tracking-tight">
                  Barcode Ticket & Notes Extractor
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Deep dossier extraction for barcodes: query by customer, ticket date, or physical scan date.
                </p>
              </div>
            </div>
          </div>

          {/* Top Actions & Quick Exports */}
          <div className="flex items-center gap-2 flex-wrap">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowHowItWorks(!showHowItWorks)}
                  className="bg-white text-slate-700 border-[#C3D2C2] hover:bg-slate-50 text-xs font-semibold h-9 shadow-xs"
                >
                  <Info className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                  {showHowItWorks ? "Hide Guide" : "How it Works"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Learn about multi-vector query logic and export options</TooltipContent>
            </Tooltip>

            <Button
              variant="outline"
              size="sm"
              onClick={() => handleExportCsv("all-pages")}
              disabled={tickets.length === 0}
              title={`Export all ${processedTickets.length} tickets across all ${totalPages} pages to CSV`}
              className="bg-white text-emerald-800 border-[#C3D2C2] hover:bg-emerald-50 text-xs font-semibold h-9 shadow-xs transition-all"
            >
              <FileSpreadsheet className="h-4 w-4 mr-1.5 text-emerald-600" />
              Export All Pages CSV ({processedTickets.length})
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => handleExportJson("all-pages")}
              disabled={tickets.length === 0}
              title={`Export all ${processedTickets.length} tickets across all ${totalPages} pages to JSON`}
              className="bg-white text-slate-700 border-[#C3D2C2] hover:bg-slate-50 text-xs font-semibold h-9 shadow-xs"
            >
              <FileJson className="h-4 w-4 mr-1.5 text-slate-600" />
              Export All Pages JSON ({processedTickets.length})
            </Button>
          </div>
        </div>

        {/* COLLAPSIBLE HOW IT WORKS BANNER */}
        {showHowItWorks && (
          <div className="bg-white rounded-2xl p-5 border border-[#C3D2C2] shadow-sm animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <span className="text-xs font-bold uppercase tracking-wider text-[#095c7b] flex items-center gap-1.5">
                <Sparkles className="h-4 w-4" />
                How to use the Barcode & Notes Extractor
              </span>
              <button
                onClick={() => setShowHowItWorks(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 text-xs text-slate-600">
              <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                <span className="font-bold text-slate-900 block flex items-center gap-1">
                  <Building className="h-3.5 w-3.5 text-[#095c7b]" />
                  1. Filter by Customer
                </span>
                <p>
                  Type a Customer Company Name or exact Customer Account Number (e.g. <code>MP-10294</code>). Pulls all tickets and notes associated with that sender.
                </p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                <span className="font-bold text-slate-900 block flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-emerald-700" />
                  2. Ticket Date vs Scan Date
                </span>
                <p>
                  <strong>Ticket Date</strong> filters when the CRM case was logged. <strong>Scan Date</strong> filters physical carrier barcode scans (pickup, transit, delivery) on those dates.
                </p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl space-y-1">
                <span className="font-bold text-slate-900 block flex items-center gap-1">
                  <FileText className="h-3.5 w-3.5 text-amber-700" />
                  3. Audit Dossier & Export
                </span>
                <p>
                  Inspect chronological staff notes, depot investigation actions, and copy formatted carrier dispute summaries directly into Zendesk or StarTrack.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* PRIMARY QUERY WORKBENCH CARD */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-[#C3D2C2] space-y-5">
          {/* Mode Tabs: Guided Filters vs Batch Paste */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveTabMode("query")}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                    activeTabMode === "query"
                      ? "bg-white text-[#095c7b] shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Multi-Dimensional Filter
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTabMode("batch")}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                    activeTabMode === "batch"
                      ? "bg-white text-[#095c7b] shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Barcode className="h-3.5 w-3.5" />
                  Direct Barcode Batch
                  {parsedBarcodesCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#095c7b] text-white">
                      {parsedBarcodesCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Reset All Filters */}
            <div className="flex items-center gap-3">
              {activeFiltersCount > 0 && (
                <button
                  onClick={handleResetFilters}
                  className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear {activeFiltersCount} active filter{activeFiltersCount === 1 ? "" : "s"}
                </button>
              )}
            </div>
          </div>

          {/* TAB 1: GUIDED QUERY CONTROLS */}
          {activeTabMode === "query" ? (
            <div className="space-y-4">
              {/* Row 1: Customer Input & Optional Barcode Paste Hint */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-8 space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Building className="h-3.5 w-3.5 text-[#095c7b]" />
                    Customer Filter (Account Number or Company Name)
                  </label>
                  <div className="relative">
                    <Input
                      placeholder="e.g. MP-10294, Toll, Australian Paper, or partial company name..."
                      value={customerFilter}
                      onChange={(e) => setCustomerFilter(e.target.value)}
                      className="text-xs bg-slate-50 border-slate-200 rounded-xl focus:bg-white focus:border-[#095c7b] pl-9 h-10"
                    />
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                    {customerFilter && (
                      <button
                        onClick={() => setCustomerFilter("")}
                        className="text-slate-400 hover:text-slate-600 absolute right-3 top-3 text-xs"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Matches exact account code or performs case-insensitive search across company titles.
                  </span>
                </div>

                <div className="md:col-span-4 flex flex-col justify-end">
                  <div className="p-3 bg-sky-50/60 rounded-xl border border-sky-100 flex items-center justify-between">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-[#095c7b] block">Target Specific Barcodes?</span>
                      <span className="text-[10px] text-slate-500">
                        {parsedBarcodesCount > 0
                          ? `${parsedBarcodesCount} barcode(s) loaded`
                          : "Paste multiple barcodes or connotes"}
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveTabMode("batch")}
                      className="text-xs font-semibold text-[#095c7b] border-sky-200 hover:bg-sky-100 h-8"
                    >
                      Open Batch
                    </Button>
                  </div>
                </div>
              </div>

              {/* Row 2: Ticket Date Range vs Barcode Scan Date Range */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
                {/* 1. Ticket Creation Date */}
                <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                      Ticket Creation Date Range
                    </label>
                    {(ticketDateFrom || ticketDateTo) && (
                      <button
                        onClick={() => applyDatePreset("ticket", "clear")}
                        className="text-[10px] font-semibold text-rose-600 hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Preset Pills */}
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: "Today", preset: "today" as const },
                      { label: "Yesterday", preset: "yesterday" as const },
                      { label: "Last 7 Days", preset: "last7" as const },
                      { label: "Last 30 Days", preset: "last30" as const },
                      { label: "This Month", preset: "thisMonth" as const },
                    ].map(({ label, preset }) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => applyDatePreset("ticket", preset)}
                        className={`text-[10px] font-medium px-2.5 py-1 rounded-full border transition-all ${
                          activeTicketPreset === preset
                            ? "bg-[#095c7b] text-white border-[#095c7b] font-bold shadow-xs"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">From Date</span>
                      <Input
                        type="date"
                        value={ticketDateFrom}
                        onChange={(e) => {
                          setTicketDateFrom(e.target.value);
                          setActiveTicketPreset(null);
                        }}
                        className="text-xs bg-white border-slate-200 rounded-lg h-8"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">To Date</span>
                      <Input
                        type="date"
                        value={ticketDateTo}
                        onChange={(e) => {
                          setTicketDateTo(e.target.value);
                          setActiveTicketPreset(null);
                        }}
                        className="text-xs bg-white border-slate-200 rounded-lg h-8"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Barcode Scan Date */}
                <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-emerald-700" />
                      Barcode Scan Event Date Range
                    </label>
                    {(scanDateFrom || scanDateTo) && (
                      <button
                        onClick={() => applyDatePreset("scan", "clear")}
                        className="text-[10px] font-semibold text-rose-600 hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Preset Pills */}
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: "Today", preset: "today" as const },
                      { label: "Yesterday", preset: "yesterday" as const },
                      { label: "Last 7 Days", preset: "last7" as const },
                      { label: "Last 30 Days", preset: "last30" as const },
                      { label: "This Month", preset: "thisMonth" as const },
                    ].map(({ label, preset }) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => applyDatePreset("scan", preset)}
                        className={`text-[10px] font-medium px-2.5 py-1 rounded-full border transition-all ${
                          activeScanPreset === preset
                            ? "bg-emerald-700 text-white border-emerald-700 font-bold shadow-xs"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">Scan From</span>
                      <Input
                        type="date"
                        value={scanDateFrom}
                        onChange={(e) => {
                          setScanDateFrom(e.target.value);
                          setActiveScanPreset(null);
                        }}
                        className="text-xs bg-white border-slate-200 rounded-lg h-8"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold text-slate-500 block mb-0.5">Scan To</span>
                      <Input
                        type="date"
                        value={scanDateTo}
                        onChange={(e) => {
                          setScanDateTo(e.target.value);
                          setActiveScanPreset(null);
                        }}
                        className="text-xs bg-white border-slate-200 rounded-lg h-8"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* TAB 2: DIRECT BATCH BARCODE INPUT */
            <div className="p-4 bg-sky-50/50 rounded-xl border border-sky-100 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Paste Barcodes & Consignment Notes
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Paste dozens or hundreds of codes separated by commas, spaces, tabs, or new lines.
                  </p>
                </div>
                {barcodesInput && (
                  <button
                    onClick={() => setBarcodesInput("")}
                    className="text-xs font-semibold text-rose-600 hover:underline"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <Textarea
                rows={4}
                placeholder="Paste barcodes here...&#10;e.g.&#10;STAR102938475&#10;MPCON998877&#10;ABC987654321, XYZ445566"
                value={barcodesInput}
                onChange={(e) => setBarcodesInput(e.target.value)}
                className="text-xs font-mono bg-white border-slate-200 rounded-xl focus:border-[#095c7b] p-3 leading-relaxed"
              />

              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="flex items-center gap-1">
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Auto-trims spaces & duplicates
                </span>
                <Badge variant="secondary" className="bg-[#095c7b] text-white font-mono text-xs">
                  {parsedBarcodesCount} Barcode{parsedBarcodesCount === 1 ? "" : "s"} Detected
                </Badge>
              </div>
            </div>
          )}

          {/* ACTIVE FILTER CHIPS BAR */}
          {activeFiltersCount > 0 && (
            <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-100">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Active Parameters:
              </span>
              {customerFilter && (
                <Badge variant="outline" className="text-xs gap-1 bg-sky-50 border-sky-200 text-[#095c7b]">
                  Customer: {customerFilter}
                  <X
                    className="h-3 w-3 cursor-pointer hover:text-rose-600"
                    onClick={() => setCustomerFilter("")}
                  />
                </Badge>
              )}
              {(ticketDateFrom || ticketDateTo) && (
                <Badge variant="outline" className="text-xs gap-1 bg-slate-100 border-slate-300 text-slate-800">
                  Ticket Date: {ticketDateFrom || "Any"} &rarr; {ticketDateTo || "Any"}
                  <X
                    className="h-3 w-3 cursor-pointer hover:text-rose-600"
                    onClick={() => {
                      setTicketDateFrom("");
                      setTicketDateTo("");
                      setActiveTicketPreset(null);
                    }}
                  />
                </Badge>
              )}
              {(scanDateFrom || scanDateTo) && (
                <Badge variant="outline" className="text-xs gap-1 bg-emerald-50 border-emerald-200 text-emerald-800">
                  Scan Date: {scanDateFrom || "Any"} &rarr; {scanDateTo || "Any"}
                  <X
                    className="h-3 w-3 cursor-pointer hover:text-rose-600"
                    onClick={() => {
                      setScanDateFrom("");
                      setScanDateTo("");
                      setActiveScanPreset(null);
                    }}
                  />
                </Badge>
              )}
              {barcodesInput && (
                <Badge variant="outline" className="text-xs gap-1 bg-purple-50 border-purple-200 text-purple-800">
                  {parsedBarcodesCount} Barcode{parsedBarcodesCount === 1 ? "" : "s"}
                  <X
                    className="h-3 w-3 cursor-pointer hover:text-rose-600"
                    onClick={() => setBarcodesInput("")}
                  />
                </Badge>
              )}
            </div>
          )}

          {/* ACTION TOOLBAR & RUN BUTTON */}
          <div className="pt-2 flex items-center justify-between border-t border-slate-100">
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
              <CornerDownLeft className="h-3.5 w-3.5 text-slate-400" />
              <span>Press</span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 rounded border border-slate-200">
                Cmd+Enter
              </kbd>
              <span>to run query</span>
            </div>

            <Button
              onClick={handleRunExtraction}
              disabled={isExtracting}
              className="bg-[#095c7b] hover:bg-[#063d52] text-white px-6 py-2 rounded-xl text-xs font-bold shadow-md transition-all h-10 w-full sm:w-auto"
            >
              {isExtracting ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Extracting Tickets & Notes...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4 mr-2" />
                  Run Extraction
                </>
              )}
            </Button>
          </div>
        </div>

        {/* KPI METRICS SECTION (WHEN EXTRACTED) */}
        {hasExtracted && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div
              onClick={() => handleSortToggle("ticket")}
              className="bg-white rounded-2xl p-4 border border-[#C3D2C2] shadow-sm cursor-pointer hover:border-[#095c7b] transition-all"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Tickets Found
                </span>
                <FileText className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div className="text-2xl font-black text-slate-900">{metrics.totalTickets}</div>
              <span className="text-[11px] text-slate-500">Click to sort by ticket</span>
            </div>

            <div
              onClick={() => handleSortToggle("barcode")}
              className="bg-white rounded-2xl p-4 border border-[#C3D2C2] shadow-sm cursor-pointer hover:border-[#095c7b] transition-all"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Unique Barcodes
                </span>
                <Barcode className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div className="text-2xl font-black text-[#095c7b]">{metrics.uniqueBarcodes}</div>
              <span className="text-[11px] text-slate-500">Distinct tracking codes</span>
            </div>

            <div
              onClick={() => handleSortToggle("notes")}
              className="bg-white rounded-2xl p-4 border border-[#C3D2C2] shadow-sm cursor-pointer hover:border-emerald-600 transition-all"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Notes Extracted
                </span>
                <MessageSquare className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-black text-emerald-700">{metrics.totalNotes}</div>
              <span className="text-[11px] text-slate-500">
                {metrics.totalStaffNotes} staff · {metrics.totalActions} actions
              </span>
            </div>

            <div
              onClick={() => handleSortToggle("scanDate")}
              className="bg-white rounded-2xl p-4 border border-[#C3D2C2] shadow-sm cursor-pointer hover:border-amber-600 transition-all"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Matched Scans
                </span>
                <Truck className="h-4 w-4 text-amber-600" />
              </div>
              <div className="text-2xl font-black text-amber-700">{metrics.totalMatchingScans}</div>
              <span className="text-[11px] text-slate-500">Carrier milestones</span>
            </div>
          </div>
        )}

        {/* RESULTS DATA GRID */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#C3D2C2] overflow-hidden">
          {/* Table Toolbar: Search, Filters, Selection Bulk Actions */}
          <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ListFilter className="h-4 w-4 text-[#095c7b]" />
                Results ({processedTickets.length})
              </span>

              {/* Status Filter */}
              <select
                value={draftResultFilters.statusFilter}
                onChange={(e) => updateDraftResultFilter("statusFilter", e.target.value)}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 focus:border-[#095c7b] focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="investigating">Investigating / In Progress</option>
                <option value="resolved">Resolved / Closed</option>
                <option value="lost">Lost / Damaged</option>
              </select>

              {/* Priority Filter */}
              <select
                value={draftResultFilters.priorityFilter}
                onChange={(e) => updateDraftResultFilter("priorityFilter", e.target.value)}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 focus:border-[#095c7b] focus:outline-none"
              >
                <option value="all">All Priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="standard">Standard</option>
              </select>

              {/* Bulk Selection Actions */}
              {selectedTicketIds.size > 0 && (
                <div className="flex items-center gap-2 pl-2 border-l border-slate-200 flex-wrap">
                  <Badge variant="secondary" className="bg-[#095c7b] text-white text-[11px] font-semibold">
                    {selectedTicketIds.size} Selected
                  </Badge>
                  {selectedTicketIds.size < processedTickets.length && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={selectAllPages}
                      className="text-xs h-7 text-[#095c7b] hover:bg-[#095c7b]/10 font-medium"
                    >
                      Select All ({processedTickets.length} across all pages)
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleExportCsv("selected")}
                    className="text-xs h-7 text-emerald-800 hover:bg-emerald-50 font-semibold"
                  >
                    <Download className="h-3 w-3 mr-1 text-emerald-600" />
                    Export Selected CSV ({selectedTicketIds.size})
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleExportJson("selected")}
                    className="text-xs h-7 text-slate-700 hover:bg-slate-100 font-semibold"
                  >
                    <FileJson className="h-3 w-3 mr-1 text-slate-600" />
                    Export Selected JSON
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleCopyBarcodes("selected")}
                    className="text-xs h-7 text-slate-700 hover:bg-slate-100"
                  >
                    <Copy className="h-3 w-3 mr-1" />
                    Copy Barcodes
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearAllSelections}
                    className="text-xs h-7 text-slate-500 hover:text-slate-800"
                  >
                    Clear
                  </Button>
                </div>
              )}
            </div>

            {/* Quick Keyword Search & Page Size */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-64 relative">
                <Input
                  placeholder="Filter results (barcode, ticket, note...)"
                  value={draftResultFilters.resultSearchQuery}
                  onChange={(e) => updateDraftResultFilter("resultSearchQuery", e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => { applyResultFilters(); setCurrentPage(1); })}
                  className="text-xs bg-white border-slate-200 rounded-xl h-8 pl-8 pr-8 focus:border-[#095c7b]"
                />
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                {draftResultFilters.resultSearchQuery && (
                  <button
                    onClick={() => updateDraftResultFilter("resultSearchQuery", "")}
                    className="text-slate-400 hover:text-slate-600 absolute right-2.5 top-2 text-xs"
                  >
                    ✕
                  </button>
                )}
              </div>

              <ApplyFiltersButton
                onApply={() => {
                  applyResultFilters();
                  setCurrentPage(1);
                }}
                hasUnappliedFilters={hasUnappliedResultFilters}
                hasActiveFilters={hasActiveResultFilters}
                onReset={() => {
                  resetResultFilters();
                  setCurrentPage(1);
                }}
              />

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-600"
              >
                <option value={15}>15 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>
          </div>

          {/* TABLE CONTENT */}
          {!hasExtracted ? (
            <div className="py-20 text-center space-y-4">
              <div className="h-14 w-14 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center shadow-inner">
                <Barcode className="h-7 w-7 text-[#095c7b]" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="text-base font-bold text-slate-800">Ready to Extract</h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Enter your search criteria above or click one of the quick options below to pull tickets and investigation notes immediately.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    applyDatePreset("ticket", "last7");
                    setTimeout(handleRunExtraction, 100);
                  }}
                  className="text-xs bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                >
                  Tickets logged last 7 days
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    applyDatePreset("scan", "last7");
                    setTimeout(handleRunExtraction, 100);
                  }}
                  className="text-xs bg-slate-50 border-slate-200 text-emerald-800 hover:bg-emerald-50"
                >
                  Barcodes scanned last 7 days
                </Button>
              </div>
            </div>
          ) : paginatedTickets.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <div className="h-12 w-12 rounded-full bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <h3 className="text-sm font-bold text-slate-800">No tickets found</h3>
                <p className="text-xs text-slate-500">
                  No records matched the selected query. Try expanding the date range, clearing the scan date filter, or resetting customer parameters.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="text-xs text-slate-700 border-slate-200 hover:bg-slate-50"
              >
                Reset All Filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              {/* CROSS-PAGE SELECTION BANNER */}
              {selectedTicketIds.size > 0 && (
                <div className="bg-[#095c7b]/10 border-b border-[#095c7b]/20 px-4 py-2.5 flex items-center justify-between text-xs text-[#095c7b] transition-all">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">
                      {isAllPagesSelected ? (
                        <>All {processedTickets.length} tickets across all {totalPages} page{totalPages === 1 ? "" : "s"} are selected.</>
                      ) : (
                        <>
                          {selectedTicketIds.size} ticket{selectedTicketIds.size === 1 ? "" : "s"} selected.
                          {isPageFullySelected && totalPages > 1 && (
                            <span className="text-slate-600 font-normal ml-1">
                              (All {paginatedTickets.length} on page {currentPage} are selected.)
                            </span>
                          )}
                        </>
                      )}
                    </span>
                    {!isAllPagesSelected && totalPages > 1 && (
                      <button
                        onClick={selectAllPages}
                        className="font-bold underline text-[#095c7b] hover:text-[#07475f] cursor-pointer ml-1"
                      >
                        Select all {processedTickets.length} tickets across all {totalPages} pages
                      </button>
                    )}
                  </div>
                  <button
                    onClick={clearAllSelections}
                    className="text-slate-600 hover:text-slate-900 underline text-xs cursor-pointer font-medium"
                  >
                    Clear selection
                  </button>
                </div>
              )}

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none">
                    <th className="py-3 px-3 w-10 text-center">
                      <Checkbox
                        checked={isPageFullySelected}
                        onCheckedChange={toggleSelectCurrentPage}
                        aria-label="Select all on this page"
                        title="Select all tickets on current page"
                      />
                    </th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("barcode")}
                    >
                      <div className="flex items-center gap-1">
                        Barcode / Connote
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("ticket")}
                    >
                      <div className="flex items-center gap-1">
                        Ticket #
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("customer")}
                    >
                      <div className="flex items-center gap-1">
                        Customer
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th className="py-3 px-3">Status & Priority</th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("date")}
                    >
                      <div className="flex items-center gap-1">
                        Ticket Date
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("scanDate")}
                    >
                      <div className="flex items-center gap-1">
                        Latest Scan
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th
                      className="py-3 px-3 cursor-pointer hover:text-slate-900"
                      onClick={() => handleSortToggle("notes")}
                    >
                      <div className="flex items-center gap-1">
                        Notes Dossier
                        <ArrowUpDown className="h-3 w-3" />
                      </div>
                    </th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedTickets.map((t, index) => {
                    const globalIndex = (currentPage - 1) * pageSize + index;
                    const isSelected = selectedTicketIds.has(t.ticketId);
                    const createdDateStr = t.createdAt ? t.createdAt.split("T")[0] : "N/A";
                    const totalNotes = t.combinedNotes.length;

                    return (
                      <tr
                        key={t.ticketId}
                        className={`transition-colors group cursor-pointer ${
                          isSelected ? "bg-sky-50/70" : "hover:bg-sky-50/40"
                        }`}
                        onClick={() => setSelectedTicketIndex(globalIndex)}
                      >
                        {/* Checkbox */}
                        <td
                          className="py-3 px-3 text-center"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectTicket(t.ticketId);
                          }}
                        >
                          <Checkbox checked={isSelected} aria-label={`Select ticket ${t.ticketNumber}`} />
                        </td>

                        {/* Barcode & Connote */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 group-hover:text-[#095c7b]">
                              {t.trackingIdentifier}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCopyToClipboard(t.trackingIdentifier, `bar-${t.ticketId}`, "Barcode");
                              }}
                              className="text-slate-400 hover:text-slate-800 p-0.5"
                              title="Copy Barcode"
                            >
                              {copiedId === `bar-${t.ticketId}` ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                          {t.connoteNumber && (
                            <div className="text-[10px] text-slate-400 font-mono">
                              Con: {t.connoteNumber}
                            </div>
                          )}
                        </td>

                        {/* Ticket Number & Enquiry */}
                        <td className="py-3 px-3">
                          <Link
                            href={`/admin/tickets/${t.ticketId}`}
                            target="_blank"
                            onClick={(e) => e.stopPropagation()}
                            className="font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                          >
                            {t.ticketNumber}
                            <ExternalLink className="h-3 w-3 text-slate-400" />
                          </Link>
                          <div className="text-[10px] text-slate-500 truncate max-w-[120px]">
                            {t.enquiryType.join(", ") || "General"}
                          </div>
                        </td>

                        {/* Customer */}
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-800 truncate max-w-[170px]">
                            {t.customerCompany}
                          </div>
                          {t.customerAccountNumber && (
                            <div className="text-[10px] font-mono text-slate-400">
                              {t.customerAccountNumber}
                            </div>
                          )}
                        </td>

                        {/* Status & Priority */}
                        <td className="py-3 px-3">
                          <div className="flex flex-col gap-1 items-start">
                            {getStatusBadge(t.status)}
                            {getPriorityBadge(t.priority)}
                          </div>
                        </td>

                        {/* Ticket Date */}
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                          <div className="flex items-center gap-1 text-[11px]">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {createdDateStr}
                          </div>
                          {t.assignedUser && (
                            <div className="text-[10px] text-slate-400 truncate max-w-[100px]">
                              {t.assignedUser}
                            </div>
                          )}
                        </td>

                        {/* Latest Scan */}
                        <td className="py-3 px-3">
                          {t.latestScan ? (
                            <div className="space-y-0.5">
                              <span className="text-[11px] font-semibold text-slate-700 block truncate max-w-[150px]">
                                {t.latestScan.event || t.latestScan.status || "Scanned"}
                              </span>
                              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                <MapPin className="h-2.5 w-2.5" />
                                <span className="truncate max-w-[120px]">
                                  {t.latestScan.location || t.latestScan.depot || "In transit"}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">No scan events</span>
                          )}
                        </td>

                        {/* Notes Breakdown */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge
                              variant="secondary"
                              className="text-[10px] bg-slate-100 text-slate-700 font-semibold"
                            >
                              <MessageSquare className="h-2.5 w-2.5 mr-1" />
                              {totalNotes} note{totalNotes === 1 ? "" : "s"}
                            </Badge>
                            {t.staffNotes.length > 0 && (
                              <span className="text-[10px] text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-100 font-medium">
                                {t.staffNotes.length} staff
                              </span>
                            )}
                            {t.actions.length > 0 && (
                              <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-100 font-medium">
                                {t.actions.length} action
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Action: Open Dossier */}
                        <td className="py-3 px-4 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTicketIndex(globalIndex);
                            }}
                            className="text-[#095c7b] hover:bg-[#095c7b]/10 text-xs font-semibold h-7 px-2.5 rounded-lg"
                          >
                            Dossier <ChevronRight className="h-3 w-3 ml-1" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* TABLE FOOTER & PAGINATION */}
          {processedTickets.length > 0 && (
            <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 bg-slate-50/50">
              <div className="flex items-center gap-2 flex-wrap">
                <div>
                  Showing{" "}
                  <span className="font-semibold text-slate-800">
                    {(currentPage - 1) * pageSize + 1}
                  </span>{" "}
                  to{" "}
                  <span className="font-semibold text-slate-800">
                    {Math.min(currentPage * pageSize, processedTickets.length)}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold text-slate-800">
                    {processedTickets.length}
                  </span>{" "}
                  tickets ({totalPages} page{totalPages === 1 ? "" : "s"})
                </div>
                <span className="text-slate-300">·</span>
                <button
                  onClick={() => handleExportCsv("all-pages")}
                  className="text-emerald-700 hover:text-emerald-900 font-semibold underline flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  Export All {processedTickets.length} Tickets (All Pages CSV)
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 text-xs bg-white border-slate-200"
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                </Button>
                <span className="px-3 font-semibold text-slate-700">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-2.5 text-xs bg-white border-slate-200"
                >
                  Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* SLIDE-OVER TICKET DOSSIER SHEET */}
        <Sheet
          open={selectedTicketIndex !== null}
          onOpenChange={(open) => !open && setSelectedTicketIndex(null)}
        >
          <SheetContent className="w-full sm:max-w-2xl overflow-y-auto p-0 bg-white">
            {activeTicket && (
              <div className="flex flex-col h-full">
                {/* Sticky Header with Prev/Next Navigation */}
                <div className="p-5 sm:p-6 border-b border-slate-100 bg-slate-50/80 sticky top-0 z-10 backdrop-blur-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-500 uppercase tracking-wider">
                        Ticket Dossier ({selectedTicketIndex! + 1} of {processedTickets.length})
                      </span>
                      <span className="text-slate-300">·</span>
                      <Link
                        href={`/admin/tickets/${activeTicket.ticketId}`}
                        target="_blank"
                        className="text-xs font-bold text-[#095c7b] hover:underline flex items-center gap-1"
                      >
                        Portal View <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>

                    {/* Prev / Next controls */}
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={selectedTicketIndex! <= 0}
                        onClick={() => setSelectedTicketIndex(selectedTicketIndex! - 1)}
                        className="h-7 w-7 rounded-md bg-white border-slate-200"
                        title="Previous Ticket"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={selectedTicketIndex! >= processedTickets.length - 1}
                        onClick={() => setSelectedTicketIndex(selectedTicketIndex! + 1)}
                        className="h-7 w-7 rounded-md bg-white border-slate-200"
                        title="Next Ticket"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Title & Tracking Row */}
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-black text-slate-900 tracking-tight">
                        {activeTicket.ticketNumber}
                      </h2>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="font-mono text-xs font-bold text-[#095c7b] bg-sky-50 px-2 py-0.5 rounded border border-sky-100">
                          {activeTicket.trackingIdentifier}
                        </span>
                        <button
                          onClick={() =>
                            handleCopyToClipboard(
                              activeTicket.trackingIdentifier,
                              "drawer-bar",
                              "Barcode"
                            )
                          }
                          className="text-slate-400 hover:text-slate-800"
                          title="Copy Barcode"
                        >
                          {copiedId === "drawer-bar" ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                        {activeTicket.connoteNumber && (
                          <span className="font-mono text-xs text-slate-500">
                            Connote: {activeTicket.connoteNumber}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      {getStatusBadge(activeTicket.status)}
                      {getPriorityBadge(activeTicket.priority)}
                    </div>
                  </div>
                </div>

                {/* Dossier Tabs */}
                <Tabs
                  value={drawerActiveTab}
                  onValueChange={(val: any) => setDrawerActiveTab(val)}
                  className="flex-1 flex flex-col"
                >
                  <div className="px-6 border-b border-slate-200 bg-white">
                    <TabsList className="bg-transparent p-0 gap-6">
                      <TabsTrigger
                        value="notes"
                        className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] font-bold text-xs pb-3 pt-2"
                      >
                        <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                        Investigation Notes ({activeTicket.combinedNotes.length})
                      </TabsTrigger>
                      <TabsTrigger
                        value="scans"
                        className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] font-bold text-xs pb-3 pt-2"
                      >
                        <Truck className="h-3.5 w-3.5 mr-1.5" />
                        Carrier Scans ({activeTicket.allScans.length})
                      </TabsTrigger>
                      <TabsTrigger
                        value="details"
                        className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#095c7b] data-[state=active]:text-[#095c7b] font-bold text-xs pb-3 pt-2"
                      >
                        <User className="h-3.5 w-3.5 mr-1.5" />
                        Customer & Receiver
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  {/* TAB 1: NOTES FEED */}
                  <TabsContent value="notes" className="flex-1 p-6 space-y-4 focus-visible:outline-none">
                    {/* Notes Toolbar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2">
                      <div className="w-full sm:w-56 relative">
                        <Input
                          placeholder="Search inside notes..."
                          value={drawerNoteSearch}
                          onChange={(e) => setDrawerNoteSearch(e.target.value)}
                          className="text-xs bg-slate-50 border-slate-200 rounded-lg h-7 pl-7"
                        />
                        <Search className="h-3 w-3 text-slate-400 absolute left-2 top-2" />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const summary = formatDisputeSummary(activeTicket);
                            handleCopyToClipboard(summary, "dispute-summary", "Support Summary");
                          }}
                          className="text-xs h-7 text-[#095c7b] border-[#C3D2C2] hover:bg-sky-50 font-semibold"
                        >
                          <Share2 className="h-3 w-3 mr-1" />
                          Copy Support Summary
                        </Button>
                      </div>
                    </div>

                    {activeTicketNotes.length === 0 ? (
                      <div className="py-12 text-center text-xs text-slate-400 italic">
                        {drawerNoteSearch ? "No notes matched your search." : "No investigation notes logged for this ticket."}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {activeTicketNotes.map((note) => {
                          const isStaff = note.type === "staff";
                          const isAction = note.type === "action";

                          return (
                            <div
                              key={note.id}
                              className={`p-4 rounded-xl border text-xs space-y-2 transition-all ${
                                isStaff
                                  ? "bg-sky-50/50 border-sky-200"
                                  : isAction
                                  ? "bg-amber-50/40 border-amber-200"
                                  : "bg-slate-50 border-slate-200"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                      isStaff
                                        ? "bg-[#095c7b] text-white"
                                        : isAction
                                        ? "bg-amber-600 text-white"
                                        : "bg-slate-700 text-white"
                                    }`}
                                  >
                                    {isStaff ? "Staff Note" : isAction ? "Action Item" : "Intake Issue"}
                                  </span>
                                  <span className="font-bold text-slate-900">{note.author}</span>
                                  {note.status && (
                                    <Badge variant="outline" className="text-[9px] py-0 bg-white">
                                      {note.status}
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] text-slate-400">
                                    {note.date ? new Date(note.date).toLocaleString() : "N/A"}
                                  </span>
                                  <button
                                    onClick={() => handleCopyToClipboard(note.content, note.id, "Note")}
                                    className="text-slate-400 hover:text-slate-700"
                                    title="Copy note text"
                                  >
                                    {copiedId === note.id ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              </div>
                              <div className="text-slate-700 whitespace-pre-wrap leading-relaxed font-sans pl-1">
                                {note.content}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TabsContent>

                  {/* TAB 2: CARRIER SCANS */}
                  <TabsContent value="scans" className="flex-1 p-6 space-y-4 focus-visible:outline-none">
                    <div className="text-xs text-slate-500">
                      Tracking event timeline for barcode{" "}
                      <span className="font-mono font-bold text-slate-800">
                        {activeTicket.trackingIdentifier}
                      </span>
                      :
                    </div>

                    {activeTicket.allScans.length === 0 ? (
                      <div className="py-12 text-center text-xs text-slate-400 italic">
                        No carrier scan events recorded for this shipment.
                      </div>
                    ) : (
                      <div className="relative border-l-2 border-slate-200 ml-3 space-y-4 py-2">
                        {activeTicket.allScans.map((scan, idx) => (
                          <div key={idx} className="relative pl-6">
                            {/* Dot indicator */}
                            <div
                              className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full border-2 bg-white ${
                                scan.matchesFilter
                                  ? "border-emerald-600 bg-emerald-500 shadow-xs"
                                  : "border-[#095c7b]"
                              }`}
                            />
                            <div
                              className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                                scan.matchesFilter
                                  ? "bg-emerald-50/80 border-emerald-200 shadow-xs"
                                  : "bg-slate-50 border-slate-200"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900">
                                  {scan.event || scan.status}
                                </span>
                                {scan.matchesFilter && (
                                  <Badge className="text-[9px] bg-emerald-600 text-white font-semibold">
                                    Matched Scan Window
                                  </Badge>
                                )}
                              </div>
                              <div className="text-slate-500 text-[11px] flex items-center gap-3 flex-wrap">
                                <span className="font-mono">
                                  {scan.date ? new Date(scan.date).toLocaleString() : scan.rawDate}
                                </span>
                                {scan.location && (
                                  <span className="flex items-center gap-0.5">
                                    <MapPin className="h-3 w-3 text-slate-400" />
                                    {scan.location}
                                  </span>
                                )}
                                {scan.operatorId && <span>Operator: {scan.operatorId}</span>}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </TabsContent>

                  {/* TAB 3: CUSTOMER & RECEIVER DETAILS */}
                  <TabsContent value="details" className="flex-1 p-6 space-y-4 focus-visible:outline-none">
                    {/* Sender Box */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Building className="h-3.5 w-3.5 text-[#095c7b]" />
                        Customer / Sender Information
                      </span>
                      <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Company Name</span>
                          <span className="font-semibold text-slate-800">
                            {activeTicket.customerCompany}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Account Number</span>
                          <span className="font-mono font-bold text-slate-800">
                            {activeTicket.customerAccountNumber || "N/A"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Contact Name</span>
                          <span className="text-slate-700">
                            {activeTicket.customerContactName || "N/A"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Email / Phone</span>
                          <span className="text-slate-700">
                            {activeTicket.customerEmail || activeTicket.customerPhone || "N/A"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Receiver Box */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-700" />
                        Receiver / Delivery Destination
                      </span>
                      <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Receiver Name</span>
                          <span className="font-semibold text-slate-800">
                            {activeTicket.receiverName || "N/A"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Company</span>
                          <span className="text-slate-700">
                            {activeTicket.receiverCompanyName || "N/A"}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[10px] text-slate-400 block">Delivery Address</span>
                          <span className="text-slate-800 font-medium">
                            {activeTicket.receiverAddress || "N/A"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Phone</span>
                          <span className="text-slate-700">
                            {activeTicket.receiverPhone || "N/A"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Case Metadata */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-slate-600" />
                        Ticket Assignment & Enquiry Metadata
                      </span>
                      <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Assigned Staff</span>
                          <span className="font-semibold text-slate-800">
                            {activeTicket.assignedUser || "Unassigned"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Enquiry Type(s)</span>
                          <span className="text-slate-800">
                            {activeTicket.enquiryType.join(", ") || "General Enquiry"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Created Timestamp</span>
                          <span className="font-mono text-slate-700">
                            {activeTicket.createdAt ? new Date(activeTicket.createdAt).toLocaleString() : "N/A"}
                          </span>
                        </div>
                        {activeTicket.updatedAt && (
                          <div>
                            <span className="text-[10px] text-slate-400 block">Last Updated</span>
                            <span className="font-mono text-slate-700">
                              {new Date(activeTicket.updatedAt).toLocaleString()}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
