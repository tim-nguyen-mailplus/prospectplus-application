"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import {
  CALL_CLASSIFICATION_OPTIONS,
  getClassificationMeta,
} from "@/lib/call-classification";
import type { CallClassificationCategory, ClassifiedPhoneNumber } from "@/lib/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Loader2, Search, Trash2, PhoneOff, RefreshCw } from "lucide-react";

interface ClassifiedNumbersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ClassifiedNumbersDialog({
  open,
  onOpenChange,
}: ClassifiedNumbersDialogProps) {
  const { toast } = useToast();
  const [items, setItems] = useState<ClassifiedPhoneNumber[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/calls/classified-numbers");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to load classified numbers.");
      }
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (error: any) {
      console.error("Failed to fetch classified numbers:", error);
      toast({
        variant: "destructive",
        title: "Load Failed",
        description: error?.message || "Could not load classified phone numbers.",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) {
      fetchItems();
    }
  }, [open, fetchItems]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== "all" && item.classification !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.normalizedPhone.toLowerCase().includes(q) ||
        item.rawPhone.toLowerCase().includes(q) ||
        (item.label || "").toLowerCase().includes(q) ||
        (item.classifiedByName || item.classifiedBy || "").toLowerCase().includes(q)
      );
    });
  }, [items, searchTerm, categoryFilter]);

  const handleDelete = async (id: string, displayPhone: string) => {
    setDeletingId(id);
    try {
      const res = await authFetch(
        `/api/calls/classified-numbers?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove number.");
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      toast({
        title: "Number Un-ignored",
        description: `${displayPhone} was removed from classified numbers. Future calls will appear in the queue.`,
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Remove Failed",
        description: error?.message || "Could not remove classified number.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleUpdateCategory = async (
    id: string,
    classification: CallClassificationCategory
  ) => {
    setUpdatingId(id);
    try {
      const res = await authFetch("/api/calls/classified-numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, classification }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update category.");
      }
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, classification } : item
        )
      );
      toast({
        title: "Category Updated",
        description: "Number classification updated.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: error?.message || "Could not update classification.",
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const categoryOptions = useMemo(
    () => [
      { value: "all", label: "All Categories" },
      ...CALL_CLASSIFICATION_OPTIONS.map((o) => ({
        value: o.value,
        label: o.label,
      })),
    ],
    []
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] border border-slate-200 shadow-xl rounded-xl bg-white">
        <DialogHeader className="pb-3 border-b border-slate-100">
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <PhoneOff className="h-5 w-5 text-[#095c7b]" />
              Classified &amp; Ignored Phone Numbers
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-slate-600"
              onClick={fetchItems}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
          <DialogDescription className="text-xs text-slate-500">
            Calls from these numbers are automatically classified and will not trigger the Unassigned Calls pop-up. Remove a number if they later become a customer.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              placeholder="Search phone number, label, or agent..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 h-8 text-xs bg-white"
            />
          </div>
          <div className="w-full sm:w-52">
            <SearchableSelect
              options={categoryOptions}
              value={categoryFilter}
              onValueChange={setCategoryFilter}
              placeholder="All Categories"
              searchPlaceholder="Filter category..."
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="max-h-[380px] overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-slate-50/40">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
              Loading classified numbers...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {items.length === 0
                ? "No phone numbers have been classified yet."
                : "No classified numbers match your filter."}
            </div>
          ) : (
            filteredItems.map((item) => {
              const meta = getClassificationMeta(item.classification);
              const formattedDate = item.lastCallAt || item.updatedAt;
              const dateLabel = formattedDate
                ? (() => {
                    const d = new Date(formattedDate);
                    return Number.isNaN(d.getTime()) ? "" : format(d, "dd MMM yyyy");
                  })()
                : "";

              return (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 bg-white hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900 tabular-nums">
                        {item.rawPhone || item.normalizedPhone}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold px-1.5 py-0 h-5 ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </Badge>
                      {typeof item.hitCount === "number" && item.hitCount > 1 && (
                        <span className="text-[10px] text-slate-500 tabular-nums">
                          {item.hitCount} calls
                        </span>
                      )}
                    </div>
                    {item.label && (
                      <p className="text-xs text-slate-700 truncate">{item.label}</p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Classified by {item.classifiedByName || item.classifiedBy || "Unknown"}
                      {dateLabel ? ` • Last seen ${dateLabel}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-36">
                      <SearchableSelect
                        options={CALL_CLASSIFICATION_OPTIONS.map((o) => ({
                          value: o.value,
                          label: o.shortLabel,
                        }))}
                        value={item.classification}
                        onValueChange={(val) =>
                          handleUpdateCategory(item.id, val as CallClassificationCategory)
                        }
                        disabled={updatingId === item.id || deletingId === item.id}
                        className="h-7 text-xs"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50"
                      title="Remove from classified numbers"
                      aria-label={`Remove ${item.rawPhone || item.normalizedPhone}`}
                      disabled={deletingId === item.id}
                      onClick={() =>
                        handleDelete(item.id, item.rawPhone || item.normalizedPhone)
                      }
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
