"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { FullScreenLoader } from "@/components/ui/loader";
import { PageHeader } from "@/components/ui/page-header";
import { firestore } from "@/lib/firebase";
import {
  collection,
  query,
  onSnapshot,
  doc,
  deleteDoc
} from "firebase/firestore";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useStagedFilters } from "@/hooks/use-staged-filters";
import { ApplyFiltersButton } from "@/components/ui/apply-filters-button";
import { getQuickDateRange } from "@/lib/utils";
import { endOfDay, format, startOfDay } from "date-fns";
import type { DateRange } from "react-day-picker";
import { Phone, PhoneIncoming, PhoneOutgoing, Search, Link as LinkIcon, Building2, User, Store, UserCheck, Loader2, Trash2, ChevronDown, ChevronUp, Calendar as CalendarIcon, X, RotateCcw, SkipForward, PhoneOff, Undo2, UserPlus, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { CallRecordingActions } from "@/components/call-recording-actions";
import { authFetch } from "@/lib/auth-fetch";
import { getClassificationMeta } from "@/lib/call-classification";
import type { CallClassificationType, UnassignedCallResolutionStatus } from "@/lib/types";
import { ClassifyCallPopover } from "@/components/calls/classify-call-popover";
import { ClassifiedNumbersDialog } from "@/components/calls/classified-numbers-dialog";
import { CreateLeadFromCallDialog } from "@/components/calls/create-lead-from-call-dialog";

type LinkTargetType = "leads" | "companies" | "franchisees" | "operators";

function TargetTypeIcon({ type }: { type: LinkTargetType }) {
  switch (type) {
    case "companies":
      return <Building2 className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />;
    case "franchisees":
      return <Store className="h-3.5 w-3.5 text-emerald-600 shrink-0" />;
    case "operators":
      return <UserCheck className="h-3.5 w-3.5 text-indigo-600 shrink-0" />;
    case "leads":
    default:
      return <User className="h-3.5 w-3.5 text-amber-600 shrink-0" />;
  }
}

function getTargetTypeLabel(type: LinkTargetType): string {
  switch (type) {
    case "companies":
      return "Company";
    case "franchisees":
      return "Franchisee";
    case "operators":
      return "Operator";
    case "leads":
    default:
      return "Lead";
  }
}

interface UnassignedCall {
  callId: string;
  phoneNumber: string;
  direction: string;
  recordingUrl?: string;
  recordingAssetUrl?: string;
  duration: string;
  notes: string;
  author: string;
  email: string | null;
  date: string;
  resolutionStatus?: UnassignedCallResolutionStatus;
  classification?: CallClassificationType;
  classificationLabel?: string;
  autoClassified?: boolean;
  resolvedBy?: string;
  resolvedByName?: string;
  resolvedAt?: string;
  matches: Array<{
    id: string;
    type: LinkTargetType;
    name: string;
    status: string;
  }>;
}

function formatCallDate(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr || "Unknown date";
  return format(parsed, "dd MMM yyyy, h:mm a");
}

function DirectionBadge({ direction }: { direction: string }) {
  const norm = (direction || "").trim().toLowerCase();
  const isInbound = norm === "inbound" || norm === "incoming";
  const isOutbound = norm === "outbound" || norm === "outgoing";

  if (isInbound) {
    return (
      <Badge
        variant="outline"
        className="text-[11px] font-medium capitalize bg-emerald-50 text-emerald-700 border-emerald-200/80 gap-1 px-2 py-0.5"
      >
        <PhoneIncoming className="h-3 w-3 shrink-0" />
        Inbound
      </Badge>
    );
  }

  if (isOutbound) {
    return (
      <Badge
        variant="outline"
        className="text-[11px] font-medium capitalize bg-sky-50 text-[#095c7b] border-sky-200/80 gap-1 px-2 py-0.5"
      >
        <PhoneOutgoing className="h-3 w-3 shrink-0" />
        Outbound
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="text-[11px] font-medium capitalize text-slate-600 px-2 py-0.5">
      {direction || "Unknown"}
    </Badge>
  );
}

function SuggestedMatchesCell({
  matches,
  onLink,
  linkingCallId,
  linkingTargetKey,
  callId
}: {
  matches: Array<{ id: string; type: LinkTargetType; name: string; status: string }>;
  onLink: (targetId: string, targetType: LinkTargetType, targetName: string) => void;
  linkingCallId: string | null;
  linkingTargetKey: string | null;
  callId: string;
}) {
  const [expanded, setExpanded] = useState(false);

  if (!matches || matches.length === 0) {
    return (
      <span className="inline-flex items-center text-xs text-slate-500 italic">
        No automatic matches — use search to link
      </span>
    );
  }

  const visibleMatches = expanded ? matches : matches.slice(0, 2);
  const hiddenCount = matches.length - 2;

  return (
    <div className="space-y-1.5 max-w-xs">
      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 pb-0.5">
        <span className="tabular-nums">{matches.length} Suggestion{matches.length !== 1 ? 's' : ''}</span>
        {matches.length > 2 && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="text-[11px] font-semibold text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 flex items-center gap-0.5"
          >
            {expanded ? (
              <>Show less <ChevronUp className="h-3 w-3" /></>
            ) : (
              <>+{hiddenCount} more <ChevronDown className="h-3 w-3" /></>
            )}
          </button>
        )}
      </div>

      <div className={`space-y-1.5 ${expanded && matches.length > 3 ? 'max-h-[180px] overflow-y-auto pr-1' : ''}`}>
        {visibleMatches.map((m) => {
          const isThisLinking = linkingTargetKey === `${callId}:${m.id}`;
          return (
            <div
              key={m.id}
              className="flex items-center justify-between p-2 border border-slate-200/90 bg-slate-50/70 hover:bg-slate-100/70 rounded-lg text-xs transition-colors duration-150"
            >
              <div className="space-y-0.5 min-w-0 max-w-[165px]">
                <p className="font-semibold text-slate-800 flex items-center gap-1.5 truncate" title={m.name}>
                  <TargetTypeIcon type={m.type} />
                  <span className="truncate">{m.name}</span>
                </p>
                <p className="text-[11px] text-slate-500 capitalize truncate">
                  {getTargetTypeLabel(m.type)} • {m.status || 'Active'}
                </p>
              </div>
              <Button
                size="sm"
                className="bg-[#095c7b] hover:bg-[#07475f] text-white h-7 px-2.5 text-xs shrink-0 ml-2 font-medium"
                onClick={() => onLink(m.id, m.type, m.name)}
                disabled={linkingCallId !== null}
              >
                {isThisLinking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <LinkIcon className="h-3 w-3 mr-1" />
                )}
                {isThisLinking ? "Linking" : "Link"}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface UnassignedCallsFilters {
  date: DateRange | undefined;
  agent: string;
}

export default function UnassignedCallsPage() {
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const [unassignedCalls, setUnassignedCalls] = useState<UnassignedCall[]>([]);
  const [loading, setLoading] = useState(true);

  const activeRoleLower = String(userProfile?.activeRole || "").trim().toLowerCase();
  const roleLower = String(userProfile?.role || "").trim().toLowerCase();
  const isAdminOrSuperAdmin = Boolean(
    isSuperAdmin ||
      (userProfile as any)?.isSuperAdmin ||
      activeRoleLower === "admin" ||
      activeRoleLower === "superadmin" ||
      activeRoleLower === "superadmins" ||
      roleLower === "admin" ||
      roleLower === "superadmin"
  );

  const hasAccess = Boolean(user);

  // Search state per callId
  const [searchQueries, setSearchQueries] = useState<Record<string, string>>({});
  const [searchResults, setSearchResults] = useState<Record<string, Array<{ id: string; type: LinkTargetType; name: string; status: string }>>>({});
  const [searchingIds, setSearchingIds] = useState<Record<string, boolean>>({});
  const [linkingCallId, setLinkingCallId] = useState<string | null>(null);
  const [linkingTargetKey, setLinkingTargetKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingCallId, setDeletingCallId] = useState<string | null>(null);
  const [classifyingCallId, setClassifyingCallId] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<"pending" | "resolved" | "all">("pending");
  const [showClassifiedNumbers, setShowClassifiedNumbers] = useState(false);
  const [createLeadCall, setCreateLeadCall] = useState<UnassignedCall | null>(null);
  const [savePhoneToContact, setSavePhoneToContact] = useState(true);

  const [filterMode, setFilterMode] = useState<"all" | "my">("all");

  const initialFilters = useMemo<UnassignedCallsFilters>(
    () => ({
      date: undefined,
      agent: "all",
    }),
    []
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<UnassignedCallsFilters>(initialFilters);

  // Subscribe to unassigned calls
  useEffect(() => {
    if (authLoading) return;
    if (!user || !hasAccess) {
      setLoading(false);
      return;
    }

    const q = query(collection(firestore, "unassigned_calls"));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const calls: UnassignedCall[] = [];
      snapshot.forEach((doc) => {
        calls.push({ callId: doc.id, ...doc.data() } as UnassignedCall);
      });
      setUnassignedCalls(calls.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      setLoading(false);
    }, (error) => {
      console.error("Subscription failed:", error);
      toast({
        variant: "destructive",
        title: "Error Loading Unassigned Calls",
        description: error.message || "Failed to load calls queue from database.",
      });
      setLoading(false);
    });

    return () => unsubscribe();
  }, [authLoading, user, hasAccess, toast]);

  const userEmailLower = user?.email?.toLowerCase().trim();
  const userDisplayNameLower = userProfile?.displayName?.toLowerCase().trim();

  const accessibleCalls = useMemo(() => {
    if (isAdminOrSuperAdmin) {
      return unassignedCalls;
    }
    return unassignedCalls.filter((call) => {
      const callEmailLower = call.email?.toLowerCase().trim();
      if (callEmailLower) {
        return Boolean(userEmailLower && callEmailLower === userEmailLower);
      }
      const callAuthorLower = call.author?.toLowerCase().trim();
      return Boolean(userDisplayNameLower && callAuthorLower && callAuthorLower === userDisplayNameLower);
    });
  }, [unassignedCalls, isAdminOrSuperAdmin, userEmailLower, userDisplayNameLower]);

  const agentOptions = useMemo(() => {
    const agentMap = new Map<string, { name: string; email?: string | null; count: number }>();
    for (const call of accessibleCalls) {
      const agentName = call.author?.trim() || "Unknown Agent";
      const existing = agentMap.get(agentName);
      if (existing) {
        existing.count += 1;
        if (!existing.email && call.email) existing.email = call.email;
      } else {
        agentMap.set(agentName, {
          name: agentName,
          email: call.email,
          count: 1,
        });
      }
    }

    const sortedAgents = Array.from(agentMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );

    return [
      { value: "all", label: "All Agents", badge: accessibleCalls.length },
      ...sortedAgents.map((agent) => ({
        value: agent.name,
        label: agent.name,
        sublabel: agent.email || undefined,
        badge: agent.count,
      })),
    ];
  }, [accessibleCalls]);

  const pendingAccessibleCount = useMemo(
    () =>
      accessibleCalls.filter(
        (c) => !c.resolutionStatus || c.resolutionStatus === "pending"
      ).length,
    [accessibleCalls]
  );

  const resolvedAccessibleCount = useMemo(
    () =>
      accessibleCalls.filter(
        (c) => c.resolutionStatus === "skipped" || c.resolutionStatus === "classified"
      ).length,
    [accessibleCalls]
  );

  const displayedCalls = useMemo(() => {
    const fromTime = appliedFilters.date?.from ? startOfDay(appliedFilters.date.from).getTime() : null;
    const toTime = appliedFilters.date?.from
      ? endOfDay(appliedFilters.date.to ?? appliedFilters.date.from).getTime()
      : null;

    return accessibleCalls.filter((call) => {
      const isResolved =
        call.resolutionStatus === "skipped" || call.resolutionStatus === "classified";
      if (statusTab === "pending" && isResolved) return false;
      if (statusTab === "resolved" && !isResolved) return false;

      if (isAdminOrSuperAdmin && filterMode === "my") {
        const callEmailLower = call.email?.toLowerCase().trim();
        const isMine = callEmailLower
          ? Boolean(userEmailLower && callEmailLower === userEmailLower)
          : Boolean(
              userDisplayNameLower &&
                call.author?.toLowerCase().trim() === userDisplayNameLower
            );
        if (!isMine) return false;
      }

      if (isAdminOrSuperAdmin && appliedFilters.agent !== "all") {
        const callAuthor = call.author?.trim() || "Unknown Agent";
        if (callAuthor !== appliedFilters.agent) return false;
      }

      if (fromTime !== null && toTime !== null) {
        const callTime = new Date(call.date).getTime();
        if (Number.isNaN(callTime) || callTime < fromTime || callTime > toTime) {
          return false;
        }
      }

      return true;
    });
  }, [
    accessibleCalls,
    statusTab,
    isAdminOrSuperAdmin,
    filterMode,
    userEmailLower,
    userDisplayNameLower,
    appliedFilters,
  ]);

  if (authLoading || loading) {
    return <FullScreenLoader message="Loading unassigned calls queue..." />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view this page. Please contact Ankith Ravindran if you need access.</p>
      </div>
    );
  }


  // Handle lead search per callId
  const handleSearch = async (callId: string, queryText: string) => {
    setSearchQueries(prev => ({ ...prev, [callId]: queryText }));
    
    if (queryText.trim().length < 2) {
      setSearchResults(prev => ({ ...prev, [callId]: [] }));
      return;
    }

    setSearchingIds(prev => ({ ...prev, [callId]: true }));
    try {
      const headers: Record<string, string> = {};
      if (user && typeof (user as any).getIdToken === "function") {
        const token = await (user as any).getIdToken().catch(() => null);
        if (token) headers["Authorization"] = `Bearer ${token}`;
      }
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(queryText.trim())}&includeFranchiseesAndOperators=true`,
        { headers }
      );
      if (!res.ok) throw new Error("Search request failed");
      const data = await res.json();
      const typeMap: Record<string, LinkTargetType> = {
        lead: "leads",
        company: "companies",
        franchisee: "franchisees",
        operator: "operators",
      };
      const results = (data.results || [])
        .filter((item: any) => Boolean(typeMap[item.type]))
        .map((item: any) => ({
          id: item.id,
          type: typeMap[item.type],
          name: item.title,
          status: item.description,
          matchedInvoiceNumber: item.matchedInvoiceNumber,
        }));
      setSearchResults(prev => ({ ...prev, [callId]: results.slice(0, 10) }));
    } catch (err) {
      console.error("Search failed:", err);
    } finally {
      setSearchingIds(prev => ({ ...prev, [callId]: false }));
    }
  };

  const handleLink = async (call: UnassignedCall, targetId: string, targetType: LinkTargetType, targetName: string) => {
    setLinkingCallId(call.callId);
    setLinkingTargetKey(`${call.callId}:${targetId}`);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (user && typeof (user as any).getIdToken === "function") {
        const token = await (user as any).getIdToken().catch(() => null);
        if (token) headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/calls/link", {
        method: "POST",
        headers,
        body: JSON.stringify({
          callId: call.callId,
          targetCollection: targetType,
          targetId,
          targetName,
          callData: call,
          savePhoneToContact,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to link call.");
      }

      toast({
        title: "Call Linked Successfully",
        description: `Associated call with ${targetName}`,
      });
    } catch (err: any) {
      console.error("Failed to link call:", err);
      toast({
        variant: "destructive",
        title: "Linking Failed",
        description: err?.message || "An error occurred while linking the call.",
      });
    } finally {
      setLinkingCallId(null);
      setLinkingTargetKey(null);
    }
  };

  const handleDelete = async (callId: string) => {
    setDeletingCallId(callId);
    try {
      await deleteDoc(doc(firestore, "unassigned_calls", callId));
      setConfirmDeleteId(null);
      toast({
        title: "Call Removed",
        description: "Unassigned call has been deleted from the queue.",
      });
    } catch (err: any) {
      console.error("Failed to delete unassigned call:", err);
      toast({
        variant: "destructive",
        title: "Removal Failed",
        description: err?.message || "Could not remove this unassigned call. Please try again.",
      });
    } finally {
      setDeletingCallId(null);
    }
  };

  const handleSkipCall = async (callId: string) => {
    setClassifyingCallId(callId);
    try {
      const res = await authFetch("/api/calls/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId, action: "skip" }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to skip call.");
      }
      toast({
        title: "Call Skipped",
        description: "Moved to Skipped & Classified. Future calls from this number will still appear.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Skip Failed",
        description: err?.message || "Could not skip this call.",
      });
    } finally {
      setClassifyingCallId(null);
    }
  };

  const handleRestoreCall = async (callId: string) => {
    setClassifyingCallId(callId);
    try {
      const res = await authFetch("/api/calls/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId, action: "restore" }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to restore call.");
      }
      toast({
        title: "Call Restored",
        description: "Call moved back to Pending queue.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Restore Failed",
        description: err?.message || "Could not restore this call.",
      });
    } finally {
      setClassifyingCallId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Unassigned Calls Queue"
        description="Calls that matched multiple leads or had no direct phone matching. Assign them to the correct record, skip one-off calls, or classify non-customer/receiver numbers."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-white text-xs"
            onClick={() => setShowClassifiedNumbers(true)}
          >
            <PhoneOff className="h-3.5 w-3.5 text-[#095c7b]" />
            Manage Classified Numbers
          </Button>
        }
      />
      <ClassifiedNumbersDialog
        open={showClassifiedNumbers}
        onOpenChange={setShowClassifiedNumbers}
      />

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between space-y-0">
          <div className="space-y-2">
            <div>
              <CardTitle className="text-lg">Calls Awaiting Action</CardTitle>
              <CardDescription>
                Showing {displayedCalls.length} of {accessibleCalls.length} call{accessibleCalls.length !== 1 && 's'}.
              </CardDescription>
            </div>
            <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              <Button
                type="button"
                size="sm"
                variant={statusTab === "pending" ? "default" : "ghost"}
                className={statusTab === "pending" ? "bg-[#095c7b] hover:bg-[#074b64] text-white h-7 text-xs px-3" : "h-7 text-xs px-3 text-slate-600"}
                onClick={() => setStatusTab("pending")}
              >
                Pending ({pendingAccessibleCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusTab === "resolved" ? "default" : "ghost"}
                className={statusTab === "resolved" ? "bg-[#095c7b] hover:bg-[#074b64] text-white h-7 text-xs px-3" : "h-7 text-xs px-3 text-slate-600"}
                onClick={() => setStatusTab("resolved")}
              >
                Classified / Skipped ({resolvedAccessibleCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusTab === "all" ? "default" : "ghost"}
                className={statusTab === "all" ? "bg-[#095c7b] hover:bg-[#074b64] text-white h-7 text-xs px-3" : "h-7 text-xs px-3 text-slate-600"}
                onClick={() => setStatusTab("all")}
              >
                All ({accessibleCalls.length})
              </Button>
            </div>
          </div>
          {isAdminOrSuperAdmin && (
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg self-start sm:self-auto">
              <Button
                size="sm"
                variant={filterMode === "all" ? "default" : "ghost"}
                className={filterMode === "all" ? "bg-[#095c7b] hover:bg-[#074b64] text-white h-7 text-xs px-3" : "h-7 text-xs px-3 text-slate-600"}
                onClick={() => setFilterMode("all")}
              >
                All Calls ({accessibleCalls.length})
              </Button>
              <Button
                size="sm"
                variant={filterMode === "my" ? "default" : "ghost"}
                className={filterMode === "my" ? "bg-[#095c7b] hover:bg-[#074b64] text-white h-7 text-xs px-3" : "h-7 text-xs px-3 text-slate-600"}
                onClick={() => setFilterMode("my")}
              >
                My Calls
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className={`grid grid-cols-1 gap-3 ${isAdminOrSuperAdmin ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"} items-end`}>
              <div className="space-y-1.5">
                <Label htmlFor="unassigned-date-filter" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <CalendarIcon className="h-3.5 w-3.5 text-slate-500" />
                  Date Range
                </Label>
                <div className="flex items-center gap-1.5">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id="unassigned-date-filter"
                        type="button"
                        variant="outline"
                        className="w-full justify-start text-left font-normal bg-white h-9 text-xs"
                      >
                        <CalendarIcon className="mr-2 h-3.5 w-3.5 text-slate-500 shrink-0" />
                        {draftFilters.date?.from ? (
                          draftFilters.date.to ? (
                            <span className="truncate">
                              {format(draftFilters.date.from, "LLL dd, y")} - {format(draftFilters.date.to, "LLL dd, y")}
                            </span>
                          ) : (
                            <span className="truncate">{format(draftFilters.date.from, "LLL dd, y")}</span>
                          )
                        ) : (
                          <span className="text-slate-500">All dates</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0 flex flex-col sm:flex-row" align="start">
                      <div className="flex flex-col space-y-1 border-b sm:border-b-0 sm:border-r p-2">
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("Today"))}>Today</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("Yesterday"))}>Yesterday</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("This Week"))}>This Week</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("Last Week"))}>Last Week</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("This Month"))}>This Month</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8" onClick={() => updateDraftFilter("date", getQuickDateRange("Last Month"))}>Last Month</Button>
                        <Button variant="ghost" size="sm" className="justify-start text-xs h-8 text-slate-500" onClick={() => updateDraftFilter("date", undefined)}>All Dates</Button>
                      </div>
                      <CalendarPicker
                        mode="range"
                        selected={draftFilters.date}
                        onSelect={(date) => updateDraftFilter("date", date)}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  {draftFilters.date?.from && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 shrink-0 text-slate-400 hover:text-slate-700"
                      onClick={() => updateDraftFilter("date", undefined)}
                      title="Clear date filter"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              {isAdminOrSuperAdmin && (
                <div className="space-y-1.5">
                  <Label htmlFor="unassigned-agent-filter" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-slate-500" />
                    Agent
                  </Label>
                  <SearchableSelect
                    id="unassigned-agent-filter"
                    value={draftFilters.agent}
                    onValueChange={(value) => updateDraftFilter("agent", value)}
                    options={agentOptions}
                    placeholder="All Agents"
                    searchPlaceholder="Search agent..."
                    emptyMessage="No agents found."
                    triggerClassName="bg-white h-9 text-xs"
                  />
                </div>
              )}

              <div className="flex items-end justify-start sm:justify-end">
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  onReset={() => resetFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  showPendingHint
                />
              </div>
            </div>
          </div>

          {displayedCalls.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/40 px-4 py-14 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Phone className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">No unassigned calls found</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                {hasActiveFilters
                  ? "No unassigned calls match your active date or agent filters."
                  : !isAdminOrSuperAdmin || filterMode === "my"
                    ? "You have no unassigned calls waiting to be linked."
                    : "All calls in the queue have been linked or cleared."}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs bg-white"
                    onClick={() => resetFilters()}
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Reset Filters
                  </Button>
                )}
                {isAdminOrSuperAdmin && filterMode === "my" && accessibleCalls.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs bg-white"
                    onClick={() => setFilterMode("all")}
                  >
                    View All Calls ({accessibleCalls.length})
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200/80">
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-200/80 bg-slate-50/80 hover:bg-slate-50/80">
                      <TableHead className="w-[260px] text-xs font-semibold uppercase tracking-wider text-slate-600">Call Details</TableHead>
                      <TableHead className="w-[320px] text-xs font-semibold uppercase tracking-wider text-slate-600">Suggested Matches</TableHead>
                      <TableHead className="min-w-[260px] text-xs font-semibold uppercase tracking-wider text-slate-600">Custom Search Link</TableHead>
                      <TableHead className="w-[120px] text-right text-xs font-semibold uppercase tracking-wider text-slate-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedCalls.map((call) => {
                      const queryVal = searchQueries[call.callId] || "";
                      const isConfirmingDelete = confirmDeleteId === call.callId;
                      const isDeleting = deletingCallId === call.callId;

                      return (
                        <TableRow key={call.callId} className="border-slate-100 align-top hover:bg-slate-50/60 transition-colors">
                          <TableCell className="space-y-2 py-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900 tabular-nums">{call.phoneNumber}</span>
                              <DirectionBadge direction={call.direction} />
                              {(call.resolutionStatus === "skipped" || call.resolutionStatus === "classified") && (() => {
                                const meta = getClassificationMeta(call.classification || call.resolutionStatus);
                                return (
                                  <Badge variant="outline" className={`text-[10px] font-semibold px-1.5 py-0 h-5 ${meta.badgeClass}`}>
                                    {meta.shortLabel}
                                    {call.autoClassified ? " (Auto)" : ""}
                                  </Badge>
                                );
                              })()}
                            </div>
                            {call.classificationLabel && (
                              <p className="text-[11px] text-slate-600 bg-slate-100/80 px-2 py-0.5 rounded inline-block">
                                {call.classificationLabel}
                              </p>
                            )}
                            <dl className="text-xs text-slate-500 space-y-1">
                              <div className="flex items-baseline gap-1.5">
                                <dt className="text-slate-500">Duration:</dt>
                                <dd className="font-medium text-slate-700 tabular-nums">{call.duration || "—"}</dd>
                              </div>
                              <div className="flex items-baseline gap-1.5">
                                <dt className="text-slate-500">Date:</dt>
                                <dd className="font-medium text-slate-700 tabular-nums">{formatCallDate(call.date)}</dd>
                              </div>
                              <div className="flex items-baseline gap-1.5">
                                <dt className="text-slate-500">Agent:</dt>
                                <dd className="font-medium text-slate-700 truncate max-w-[180px]" title={call.author}>
                                  {call.author || "Unknown Agent"}
                                </dd>
                              </div>
                            </dl>
                            {(call as any).aiTriageLabel && (
                              <div className="pt-0.5">
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-medium bg-violet-50 text-violet-700 border-violet-200 gap-1 px-1.5 py-0.5"
                                >
                                  <Sparkles className="h-2.5 w-2.5 shrink-0" />
                                  {(call as any).aiTriageLabel}
                                </Badge>
                              </div>
                            )}
                            {(call.recordingUrl || call.recordingAssetUrl || (call as any).eightByEightRecordingObjectId) && (
                              <div className="pt-1">
                                <CallRecordingActions
                                  compact
                                  callId={call.callId}
                                  recordingUrl={call.recordingUrl || call.recordingAssetUrl}
                                  objectId={(call as any).eightByEightRecordingObjectId}
                                  region={(call as any).eightByEightStorageRegion}
                                  author={call.author}
                                  callDate={call.date}
                                  existingTranscript={(call as any).transcriptContent || (call as any).transcriptText}
                                  existingAnalysis={(call as any).transcriptAnalysis}
                                />
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="py-4">
                            <SuggestedMatchesCell
                              matches={call.matches || []}
                              onLink={(tId, tType, tName) => handleLink(call, tId, tType, tName)}
                              linkingCallId={linkingCallId}
                              linkingTargetKey={linkingTargetKey}
                              callId={call.callId}
                            />
                          </TableCell>

                          <TableCell className="py-4">
                            <div className="space-y-2 max-w-xs">
                              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                                <Checkbox
                                  checked={savePhoneToContact}
                                  onCheckedChange={(checked) => setSavePhoneToContact(Boolean(checked))}
                                  className="h-3.5 w-3.5"
                                />
                                <span>Save number to contact</span>
                              </label>
                              <div className="relative">
                                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                                <Input
                                  aria-label={`Search record to link call ${call.phoneNumber}`}
                                  placeholder="Search lead, company, franchisee, operator, or inv #..."
                                  className="pl-8 pr-7 h-8 text-xs bg-white"
                                  value={queryVal}
                                  onChange={(e) => handleSearch(call.callId, e.target.value)}
                                />
                                {queryVal && (
                                  <button
                                    type="button"
                                    aria-label="Clear search"
                                    onClick={() => handleSearch(call.callId, "")}
                                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>

                              {queryVal && (
                                <div className="border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 shadow-sm max-h-[176px] overflow-y-auto">
                                  {searchingIds[call.callId] ? (
                                    <div className="flex items-center justify-center p-3 text-xs text-slate-500 gap-1.5">
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                                      Searching...
                                    </div>
                                  ) : queryVal.trim().length < 2 ? (
                                    <div className="p-3 text-center text-xs text-slate-500">Type at least 2 characters</div>
                                  ) : !searchResults[call.callId] || searchResults[call.callId].length === 0 ? (
                                    <div className="p-3 text-center text-xs text-slate-500">No results found</div>
                                  ) : (
                                    searchResults[call.callId].map(res => {
                                      const isThisLinking = linkingTargetKey === `${call.callId}:${res.id}`;
                                      return (
                                        <div key={`${res.type}-${res.id}`} className="flex items-center justify-between gap-2 p-2 text-[11px] hover:bg-slate-50 transition-colors">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <TargetTypeIcon type={res.type} />
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1">
                                                <span className="font-medium text-slate-800 truncate max-w-[130px]" title={res.name}>{res.name}</span>
                                                {(res as any).matchedInvoiceNumber && (
                                                  <span className="px-1 py-0.5 rounded bg-sky-50 text-[#095c7b] border border-sky-200 text-[10px] font-semibold shrink-0 tabular-nums">
                                                    Inv {(res as any).matchedInvoiceNumber}
                                                  </span>
                                                )}
                                              </div>
                                              <p className="text-[10px] text-slate-500 truncate max-w-[165px]" title={res.status}>
                                                {res.status || getTargetTypeLabel(res.type)}
                                              </p>
                                            </div>
                                          </div>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-6 px-2 text-[#095c7b] hover:text-[#07475f] hover:bg-sky-50 font-semibold shrink-0"
                                            onClick={() => handleLink(call, res.id, res.type, res.name)}
                                            disabled={linkingCallId !== null}
                                          >
                                            {isThisLinking ? (
                                              <Loader2 className="h-3 w-3 animate-spin" />
                                            ) : (
                                              "Link"
                                            )}
                                          </Button>
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="text-right py-4">
                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 px-2 text-xs"
                                  disabled={isDeleting}
                                  onClick={() => handleDelete(call.callId)}
                                >
                                  {isDeleting ? <Loader2 className="h-3 w-3 animate-spin" /> : "Remove"}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs text-slate-600"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                                {call.resolutionStatus === "skipped" || call.resolutionStatus === "classified" ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2 text-xs gap-1 bg-white"
                                    disabled={classifyingCallId === call.callId}
                                    onClick={() => handleRestoreCall(call.callId)}
                                    title="Restore back to Pending queue"
                                  >
                                    {classifyingCallId === call.callId ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Undo2 className="h-3 w-3" />
                                    )}
                                    Restore
                                  </Button>
                                ) : (
                                  <>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2 text-xs text-[#095c7b] border-[#095c7b]/30 hover:bg-sky-50 gap-1 bg-white"
                                      onClick={() => setCreateLeadCall(call)}
                                    >
                                      <UserPlus className="h-3 w-3" />
                                      Create Lead
                                    </Button>
                                    <ClassifyCallPopover
                                      callId={call.callId}
                                      phoneNumber={call.phoneNumber}
                                      compact
                                      disabled={classifyingCallId === call.callId}
                                    />
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 gap-1"
                                      title="Skip this call once"
                                      disabled={classifyingCallId === call.callId}
                                      onClick={() => handleSkipCall(call.callId)}
                                    >
                                      {classifyingCallId === call.callId ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <SkipForward className="h-3 w-3" />
                                      )}
                                      Skip
                                    </Button>
                                  </>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove unassigned call ${call.phoneNumber}`}
                                  className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50"
                                  onClick={() => setConfirmDeleteId(call.callId)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {displayedCalls.map((call) => {
                  const queryVal = searchQueries[call.callId] || "";
                  const isConfirmingDelete = confirmDeleteId === call.callId;
                  const isDeleting = deletingCallId === call.callId;

                  return (
                    <div key={call.callId} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900 tabular-nums">{call.phoneNumber}</span>
                            <DirectionBadge direction={call.direction} />
                            {(call.resolutionStatus === "skipped" || call.resolutionStatus === "classified") && (() => {
                              const meta = getClassificationMeta(call.classification || call.resolutionStatus);
                              return (
                                <Badge variant="outline" className={`text-[10px] font-semibold px-1.5 py-0 h-5 ${meta.badgeClass}`}>
                                  {meta.shortLabel}
                                  {call.autoClassified ? " (Auto)" : ""}
                                </Badge>
                              );
                            })()}
                          </div>
                          {call.classificationLabel && (
                            <p className="text-[11px] text-slate-600">{call.classificationLabel}</p>
                          )}
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatCallDate(call.date)} • {call.duration || "—"}
                          </p>
                          <p className="text-xs text-slate-600">
                            Agent: <span className="font-medium text-slate-800">{call.author || "Unknown Agent"}</span>
                          </p>
                        </div>

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-7 px-2 text-xs"
                              disabled={isDeleting}
                              onClick={() => handleDelete(call.callId)}
                            >
                              {isDeleting ? <Loader2 className="h-3 w-3 animate-spin" /> : "Remove"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-slate-600"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove unassigned call ${call.phoneNumber}`}
                            className="h-8 w-8 shrink-0 text-slate-400 hover:text-red-600 hover:bg-red-50"
                            onClick={() => setConfirmDeleteId(call.callId)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>

                      {(call.recordingUrl || call.recordingAssetUrl || (call as any).eightByEightRecordingObjectId) && (
                        <div>
                          <CallRecordingActions
                            compact
                            callId={call.callId}
                            recordingUrl={call.recordingUrl || call.recordingAssetUrl}
                            objectId={(call as any).eightByEightRecordingObjectId}
                            region={(call as any).eightByEightStorageRegion}
                            author={call.author}
                            callDate={call.date}
                            existingTranscript={(call as any).transcriptContent || (call as any).transcriptText}
                            existingAnalysis={(call as any).transcriptAnalysis}
                          />
                        </div>
                      )}

                      <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2 flex-wrap">
                        {call.resolutionStatus === "skipped" || call.resolutionStatus === "classified" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs gap-1 bg-white"
                            disabled={classifyingCallId === call.callId}
                            onClick={() => handleRestoreCall(call.callId)}
                          >
                            {classifyingCallId === call.callId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Undo2 className="h-3 w-3" />
                            )}
                            Restore to Pending
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs text-[#095c7b] border-[#095c7b]/30 hover:bg-sky-50 gap-1 bg-white"
                              onClick={() => setCreateLeadCall(call)}
                            >
                              <UserPlus className="h-3 w-3" />
                              Create Lead
                            </Button>
                            <ClassifyCallPopover
                              callId={call.callId}
                              phoneNumber={call.phoneNumber}
                              compact
                              disabled={classifyingCallId === call.callId}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs text-slate-600 gap-1 bg-white"
                              disabled={classifyingCallId === call.callId}
                              onClick={() => handleSkipCall(call.callId)}
                            >
                              {classifyingCallId === call.callId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <SkipForward className="h-3 w-3" />
                              )}
                              Skip Once
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="border-t border-slate-100 pt-3 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Suggested Matches</p>
                        <SuggestedMatchesCell
                          matches={call.matches || []}
                          onLink={(tId, tType, tName) => handleLink(call, tId, tType, tName)}
                          linkingCallId={linkingCallId}
                          linkingTargetKey={linkingTargetKey}
                          callId={call.callId}
                        />
                      </div>

                      <div className="border-t border-slate-100 pt-3 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Custom Search Link</p>
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                          <Input
                            aria-label={`Search record to link call ${call.phoneNumber}`}
                            placeholder="Search lead, company, franchisee, operator, or inv #..."
                            className="pl-8 pr-7 h-9 text-xs bg-white"
                            value={queryVal}
                            onChange={(e) => handleSearch(call.callId, e.target.value)}
                          />
                          {queryVal && (
                            <button
                              type="button"
                              aria-label="Clear search"
                              onClick={() => handleSearch(call.callId, "")}
                              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {queryVal && (
                          <div className="border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 shadow-sm max-h-[176px] overflow-y-auto">
                            {searchingIds[call.callId] ? (
                              <div className="flex items-center justify-center p-3 text-xs text-slate-500 gap-1.5">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                                Searching...
                              </div>
                            ) : queryVal.trim().length < 2 ? (
                              <div className="p-3 text-center text-xs text-slate-500">Type at least 2 characters</div>
                            ) : !searchResults[call.callId] || searchResults[call.callId].length === 0 ? (
                              <div className="p-3 text-center text-xs text-slate-500">No results found</div>
                            ) : (
                              searchResults[call.callId].map(res => {
                                const isThisLinking = linkingTargetKey === `${call.callId}:${res.id}`;
                                return (
                                  <div key={`${res.type}-${res.id}`} className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-slate-50">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <TargetTypeIcon type={res.type} />
                                      <div className="min-w-0">
                                        <p className="font-medium text-slate-800 truncate">{res.name}</p>
                                        <p className="text-[11px] text-slate-500 truncate">{res.status || getTargetTypeLabel(res.type)}</p>
                                      </div>
                                    </div>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-[#095c7b] font-semibold shrink-0"
                                      onClick={() => handleLink(call, res.id, res.type, res.name)}
                                      disabled={linkingCallId !== null}
                                    >
                                      {isThisLinking ? <Loader2 className="h-3 w-3 animate-spin" /> : "Link"}
                                    </Button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <CreateLeadFromCallDialog
        call={createLeadCall}
        isOpen={Boolean(createLeadCall)}
        onClose={() => setCreateLeadCall(null)}
      />
    </div>
  );
}
