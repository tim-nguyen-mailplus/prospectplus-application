"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { firestore } from "@/lib/firebase";
import {
  collection,
  query,
  onSnapshot,
} from "firebase/firestore";
import { authFetch } from "@/lib/auth-fetch";
import { ClassifyCallPopover } from "@/components/calls/classify-call-popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Phone,
  ArrowRight,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Sparkles,
  SkipForward,
  Loader2
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type LinkTargetType = "leads" | "companies" | "franchisees" | "operators";

interface UnassignedCall {
  callId: string;
  phoneNumber: string;
  direction: string;
  duration: string;
  notes: string;
  author: string;
  email: string | null;
  date: string;
  aircallStatus?: string;
  recordingUrl?: string;
  recordingAssetUrl?: string;
  resolutionStatus?: "pending" | "skipped" | "classified";
  matches: Array<{
    id: string;
    type: LinkTargetType;
    name: string;
    status: string;
  }>;
}

const DEFERRED_STORAGE_KEY = "prospectplus_deferred_unassigned_calls";

function readDeferredIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(DEFERRED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function writeDeferredIds(ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(DEFERRED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export function UnassignedCallDialog() {
  const { user } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [unassignedCalls, setUnassignedCalls] = useState<UnassignedCall[]>([]);
  const [deferredCallIds, setDeferredCallIds] = useState<string[]>(() => readDeferredIds());
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  // Subscribe to unassigned calls for the logged-in user
  useEffect(() => {
    if (!user) return;

    const q = query(collection(firestore, "unassigned_calls"));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const calls: UnassignedCall[] = [];
        const userEmailLower = user.email?.toLowerCase();

        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as UnassignedCall;
          const callEmailLower = data.email?.toLowerCase();

          // Ignore calls that were already skipped or classified (e.g. receiver, non-customer, spam)
          if (data.resolutionStatus === "skipped" || data.resolutionStatus === "classified") {
            return;
          }

          // Only show pop-up alert to the specific agent who made/received the call
          if (callEmailLower && userEmailLower && callEmailLower === userEmailLower) {
            calls.push({ ...data, callId: docSnap.id });
          }
        });

        calls.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setUnassignedCalls(calls);
      },
      (error) => {
        console.error("Unassigned call subscription error:", error);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const pendingCalls = useMemo(
    () => unassignedCalls.filter((c) => !deferredCallIds.includes(c.callId)),
    [unassignedCalls, deferredCallIds]
  );

  const isOnQueuePage = pathname?.startsWith("/unassigned-calls") || pathname?.startsWith("/unassigned_calls");
  const isOpen = pendingCalls.length > 0 && !isOnQueuePage;

  const deferAllCurrent = () => {
    const allPendingIds = Array.from(new Set([...deferredCallIds, ...unassignedCalls.map((c) => c.callId)]));
    setDeferredCallIds(allPendingIds);
    writeDeferredIds(allPendingIds);
  };

  const handleOpenQueuePage = () => {
    deferAllCurrent();
    router.push("/unassigned-calls");
  };

  const handleSkipSingle = async (callId: string) => {
    setDismissingId(callId);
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
        description: "Skipped once. Future calls from this number will still appear unless classified.",
      });
    } catch (error: any) {
      console.error("Failed to skip call:", error);
      toast({
        variant: "destructive",
        title: "Skip Failed",
        description: error?.message || "Could not skip this call.",
      });
    } finally {
      setDismissingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && deferAllCurrent()}>
      <DialogContent className="sm:max-w-[560px] border border-slate-200 shadow-xl rounded-xl">
        <DialogHeader className="space-y-2 pb-4 border-b border-slate-100">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2.5 text-[#095c7b]">
              <Phone className="h-5 w-5 animate-pulse shrink-0" />
              <DialogTitle className="text-xl font-bold">
                Unassigned Calls Detected
              </DialogTitle>
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 shrink-0">
              {pendingCalls.length} pending
            </span>
          </div>
          <DialogDescription className="text-slate-500">
            You have <strong className="text-slate-800 font-semibold">{pendingCalls.length}</strong>{" "}
            {pendingCalls.length === 1 ? "call" : "calls"} waiting to be linked to a lead, company, franchisee, or operator. Review and link them all in one place on the Unassigned Calls page.
          </DialogDescription>
        </DialogHeader>

        <div className="py-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Calls Awaiting Assignment ({pendingCalls.length})
            </span>
          </div>

          <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 border border-slate-200/80 rounded-lg bg-slate-50/40">
            {pendingCalls.map((call) => {
              const isInbound = call.direction?.toLowerCase() === "inbound";
              const matchCount = call.matches?.length || 0;
              const formattedDate = call.date
                ? new Date(call.date).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "";

              return (
                <div
                  key={call.callId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`mt-0.5 p-1.5 rounded-md shrink-0 ${
                        isInbound
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-sky-50 text-[#095c7b]"
                      }`}
                    >
                      {isInbound ? (
                        <ArrowDownLeft className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-slate-800 truncate">
                          {call.phoneNumber || "Unknown Number"}
                        </span>
                        <Badge variant="outline" className="text-[10px] capitalize px-1.5 py-0 h-4">
                          {call.direction || "call"}
                        </Badge>
                        {matchCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/70">
                            <Sparkles className="h-2.5 w-2.5" />
                            {matchCount} {matchCount === 1 ? "match" : "matches"}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-slate-400" />
                          {call.duration || "0s"}
                        </span>
                        {formattedDate && (
                          <>
                            <span className="text-slate-300">•</span>
                            <span>{formattedDate}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <ClassifyCallPopover
                      callId={call.callId}
                      phoneNumber={call.phoneNumber}
                      compact
                      disabled={dismissingId === call.callId}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0 focus-visible:ring-2 focus-visible:ring-[#095c7b] gap-1"
                      title="Skip this call once (does not block future calls from this number)"
                      aria-label={`Skip call ${call.phoneNumber}`}
                      disabled={dismissingId === call.callId}
                      onClick={() => handleSkipSingle(call.callId)}
                    >
                      {dismissingId === call.callId ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <SkipForward className="h-3 w-3" />
                      )}
                      <span>Skip</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <DialogFooter className="flex sm:justify-between items-center pt-3 border-t border-slate-100 gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-slate-200 text-slate-600 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            onClick={deferAllCurrent}
          >
            Decide Later
          </Button>
          <Button
            type="button"
            className="bg-[#095c7b] hover:bg-[#074b64] text-white text-xs font-semibold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            onClick={handleOpenQueuePage}
          >
            Open Unassigned Calls Page ({pendingCalls.length})
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
