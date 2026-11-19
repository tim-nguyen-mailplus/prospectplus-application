"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search,
  Building2,
  User,
  Loader2,
  Unlink,
  ArrowRightLeft,
} from "lucide-react";

export interface ReassignCallTarget {
  activityId: string;
  callId?: string;
  sourceCollection: "companies" | "leads" | "franchisees";
  sourceId: string;
  currentName: string;
  phoneNumber?: string;
  duration?: string;
  date?: string;
  notes?: string;
}

interface SearchResultItem {
  id: string;
  type: "companies" | "leads";
  name: string;
  status: string;
  matchedInvoiceNumber?: string;
}

interface ReassignCallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ReassignCallTarget | null;
  onCompleted?: (result: {
    action: "unlink" | "reassign";
    targetCollection?: "companies" | "leads";
    targetId?: string;
    targetName?: string;
  }) => void;
}

export function ReassignCallDialog({
  open,
  onOpenChange,
  target,
  onCompleted,
}: ReassignCallDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setSearchQuery("");
      setSearchResults([]);
      setIsSearching(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const headers: Record<string, string> = {};
        if (user && typeof (user as any).getIdToken === "function") {
          const token = await (user as any).getIdToken().catch(() => null);
          if (token) headers["Authorization"] = `Bearer ${token}`;
        }
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(searchQuery.trim())}`,
          { headers }
        );
        if (!res.ok) throw new Error("Search request failed");
        const data = await res.json();
        const mapped: SearchResultItem[] = (data.results || [])
          .map((item: any) => ({
            id: item.id,
            type: item.type === "lead" ? ("leads" as const) : ("companies" as const),
            name: item.title,
            status: item.description,
            matchedInvoiceNumber: item.matchedInvoiceNumber,
          }))
          .filter(
            (item: SearchResultItem) =>
              !(
                target &&
                item.type === target.sourceCollection &&
                item.id === target.sourceId
              )
          );
        setSearchResults(mapped);
      } catch (err) {
        console.error("Reassign call search failed:", err);
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, open, user, target]);

  const getAuthToken = async () => {
    if (user && typeof (user as any).getIdToken === "function") {
      return await (user as any).getIdToken();
    }
    return null;
  };

  const handleUnlink = async () => {
    if (!target) return;
    setIsSubmitting(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Authentication required");

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      if (userProfile?.activeRole) {
        headers["X-Active-Role"] = userProfile.activeRole;
      }

      const res = await fetch("/api/calls/reassign", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "unlink",
          sourceCollection: target.sourceCollection,
          sourceId: target.sourceId,
          activityId: target.activityId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to unlink call");

      toast({
        title: "Call Unlinked",
        description: `Removed from ${target.currentName} and moved to Unassigned Calls.`,
      });
      onCompleted?.({ action: "unlink" });
      onOpenChange(false);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Unlink Failed",
        description: error.message || "Could not unlink call.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReassign = async (dest: SearchResultItem) => {
    if (!target) return;
    setIsSubmitting(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Authentication required");

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      if (userProfile?.activeRole) {
        headers["X-Active-Role"] = userProfile.activeRole;
      }

      const res = await fetch("/api/calls/reassign", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "reassign",
          sourceCollection: target.sourceCollection,
          sourceId: target.sourceId,
          activityId: target.activityId,
          targetCollection: dest.type,
          targetId: dest.id,
          targetName: dest.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reassign call");

      toast({
        title: "Call Reassigned",
        description: `Moved call from ${target.currentName} to ${dest.name}.`,
      });
      onCompleted?.({
        action: "reassign",
        targetCollection: dest.type,
        targetId: dest.id,
        targetName: dest.name,
      });
      onOpenChange(false);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Reassign Failed",
        description: error.message || "Could not reassign call.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!target) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px] bg-white border border-slate-200 shadow-xl rounded-xl">
        <DialogHeader className="space-y-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-[#095c7b]">
            <ArrowRightLeft className="h-5 w-5" />
            <DialogTitle className="text-lg font-bold">
              Unlink or Reassign Call
            </DialogTitle>
          </div>
          <DialogDescription className="text-slate-500 text-xs">
            Currently linked to{" "}
            <strong className="text-slate-800">{target.currentName}</strong>
            {target.callId ? ` • Call ID: ${target.callId}` : ""}
            {target.duration ? ` • ${target.duration}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="py-3 space-y-4">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Reassign to Another Company or Lead
            </span>
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search by company, lead, or invoice #..."
                className="pl-9 pr-4 py-5 border-slate-200 focus-visible:ring-[#095c7b]"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            {searchQuery.trim().length > 0 && (
              <div className="max-h-[210px] overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100 bg-slate-50/50">
                {isSearching ? (
                  <div className="flex items-center justify-center py-6 text-sm text-slate-400 gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
                    Searching...
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">
                    No companies, leads, or invoices found matching "{searchQuery}"
                  </div>
                ) : (
                  searchResults.map((result) => (
                    <div
                      key={`${result.type}-${result.id}`}
                      className="flex items-center justify-between gap-2 p-3 hover:bg-slate-100/70 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {result.type === "companies" ? (
                          <Building2 className="h-4 w-4 text-[#095c7b] shrink-0" />
                        ) : (
                          <User className="h-4 w-4 text-amber-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-medium text-xs text-slate-800 truncate">
                              {result.name}
                            </p>
                            {result.matchedInvoiceNumber && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-[#095c7b] border border-sky-200 shrink-0">
                                Inv {result.matchedInvoiceNumber}
                              </span>
                            )}
                          </div>
                          <p
                            className="text-[10px] text-slate-500 truncate"
                            title={result.status}
                          >
                            {result.status}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="bg-[#095c7b] hover:bg-[#074b64] text-white text-[11px] h-7 px-2.5 shrink-0"
                        onClick={() => handleReassign(result)}
                        disabled={isSubmitting}
                      >
                        {isSubmitting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          "Reassign"
                        )}
                      </Button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="flex sm:justify-between items-center pt-3 border-t border-slate-100 gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="text-xs flex items-center gap-1.5"
            onClick={handleUnlink}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Unlink className="h-3.5 w-3.5" />
            )}
            Unlink to Unassigned Queue
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
