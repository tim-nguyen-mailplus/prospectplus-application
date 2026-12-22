"use client";

import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import {
  CALL_CLASSIFICATION_OPTIONS,
} from "@/lib/call-classification";
import type { CallClassificationCategory } from "@/lib/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  Package,
  Ban,
  Building2,
  ShieldAlert,
  Tag,
  Loader2,
  ChevronDown,
} from "lucide-react";

function CategoryIcon({ category }: { category: CallClassificationCategory }) {
  switch (category) {
    case "receiver":
      return <Package className="h-3.5 w-3.5 text-amber-700 shrink-0" />;
    case "non_customer":
      return <Ban className="h-3.5 w-3.5 text-slate-600 shrink-0" />;
    case "internal":
      return <Building2 className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />;
    case "spam":
      return <ShieldAlert className="h-3.5 w-3.5 text-rose-600 shrink-0" />;
  }
}

interface ClassifyCallPopoverProps {
  callId: string;
  phoneNumber?: string;
  compact?: boolean;
  disabled?: boolean;
  onResolved?: () => void;
}

export function ClassifyCallPopover({
  callId,
  phoneNumber,
  compact = false,
  disabled = false,
  onResolved,
}: ClassifyCallPopoverProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [applyToNumber, setApplyToNumber] = useState(true);
  const [submittingCategory, setSubmittingCategory] =
    useState<CallClassificationCategory | null>(null);

  const handleClassify = async (category: CallClassificationCategory) => {
    setSubmittingCategory(category);
    try {
      const res = await authFetch("/api/calls/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callId,
          action: "classify",
          classification: category,
          label: label.trim(),
          applyToNumber,
          phoneNumber,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to classify call.");
      }

      const opt = CALL_CLASSIFICATION_OPTIONS.find((o) => o.value === category);
      const extraCount = Number(data.resolvedMatchingCount || 0);
      const extraNote =
        extraCount > 0
          ? ` (+${extraCount} other pending call${extraCount === 1 ? "" : "s"} from this number)`
          : "";

      toast({
        title: `Marked as ${opt?.shortLabel || category}`,
        description: applyToNumber
          ? `Future calls from ${phoneNumber || "this number"} will be auto-suppressed${extraNote}.`
          : `This call was marked as ${opt?.shortLabel || category}.`,
      });

      setOpen(false);
      setLabel("");
      onResolved?.();
    } catch (error: any) {
      console.error("Failed to classify call:", error);
      toast({
        variant: "destructive",
        title: "Classification Failed",
        description: error?.message || "Could not classify this call.",
      });
    } finally {
      setSubmittingCategory(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || submittingCategory !== null}
          className={
            compact
              ? "h-7 px-2 text-[11px] font-medium border-slate-200 text-slate-700 hover:bg-slate-100 gap-1"
              : "h-7 px-2.5 text-xs font-medium border-slate-200 text-slate-700 hover:bg-slate-100 gap-1"
          }
          title="Classify as Receiver, Non-Customer, Internal, or Spam"
        >
          <Tag className="h-3 w-3 text-[#095c7b]" />
          <span>Classify</span>
          <ChevronDown className="h-3 w-3 text-slate-400" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3 space-y-3 bg-white border-slate-200 shadow-lg">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-900">
            Classify {phoneNumber || "Number"}
          </p>
          <p className="text-[11px] text-slate-500">
            Choose why this call cannot be linked to a customer record.
          </p>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`classify-label-${callId}`} className="text-[11px] font-medium text-slate-600">
            Optional note / label
          </Label>
          <Input
            id={`classify-label-${callId}`}
            placeholder="e.g. Receiver - Connote 12345, AusPost..."
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-7 text-xs bg-white"
            disabled={submittingCategory !== null}
          />
        </div>

        <div className="flex items-center space-x-2 pt-0.5">
          <Checkbox
            id={`apply-number-${callId}`}
            checked={applyToNumber}
            onCheckedChange={(checked) => setApplyToNumber(Boolean(checked))}
            disabled={submittingCategory !== null}
          />
          <Label
            htmlFor={`apply-number-${callId}`}
            className="text-[11px] text-slate-700 font-normal cursor-pointer leading-snug"
          >
            Auto-ignore future calls from this number
          </Label>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-slate-100">
          {CALL_CLASSIFICATION_OPTIONS.map((opt) => {
            const isSubmitting = submittingCategory === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={submittingCategory !== null}
                onClick={() => handleClassify(opt.value)}
                className="w-full flex items-start gap-2.5 p-2 rounded-lg border border-slate-200/80 hover:border-[#095c7b]/40 hover:bg-slate-50 text-left transition-colors disabled:opacity-50"
              >
                <div className="mt-0.5">
                  {isSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                  ) : (
                    <CategoryIcon category={opt.value} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800">{opt.label}</p>
                  <p className="text-[11px] text-slate-500 leading-tight">{opt.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
