"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Sparkles,
  Mail,
  MessageSquarePlus,
  Globe,
  Search,
  ListChecks,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { CopyButton } from "@/components/ui/copy-button";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import type { AskPendingAction, AskToolResult } from "@/lib/ask/query-spec";

const DEBT_OUTCOME_OPTIONS = [
  "General Note",
  "Spoke - Payment Promised",
  "Spoke - Payment Disputed",
  "Spoke - Customer Hardship",
  "Left Voicemail",
  "Sent Email / SMS",
  "No Answer",
  "Contact Left / Wrong Number",
  "Escalated to CS",
  "Fee Concession Applied",
];

export function AskToolResultCard({ toolResult }: { toolResult: AskToolResult }) {
  const { toolName, targetName, data } = toolResult;

  if (toolName === "next_best_action") {
    return (
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#095c7b]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Next Best Action {targetName ? `• ${targetName}` : ""}
          </div>
          <CopyButton textToCopy={data.nextBestAction || ""} size="xs" />
        </div>
        <p className="text-sm text-slate-800 leading-relaxed font-medium">
          {data.nextBestAction}
        </p>
      </div>
    );
  }

  if (toolName === "generate_email_draft") {
    const fullDraft = `Subject: ${data.subject || ""}\n\n${data.body || ""}`;
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#095c7b]">
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            Email Draft {targetName ? `• ${targetName}` : ""}
          </div>
          <CopyButton textToCopy={fullDraft} size="xs" />
        </div>
        <div className="bg-white rounded-lg border border-slate-200 p-2.5 space-y-2 text-xs">
          <div>
            <span className="font-semibold text-slate-600">Subject: </span>
            <span className="text-slate-900 font-medium">{data.subject}</span>
          </div>
          <div className="border-t border-slate-100 pt-2 whitespace-pre-wrap text-slate-700 leading-relaxed">
            {data.body}
          </div>
        </div>
      </div>
    );
  }

  if (toolName === "talking_points") {
    const points: string[] = Array.isArray(data.talkingPoints) ? data.talkingPoints : [];
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#095c7b]">
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            Talking Points {targetName ? `• ${targetName}` : ""}
          </div>
          <CopyButton textToCopy={points.map((p) => `• ${p}`).join("\n")} size="xs" />
        </div>
        <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
          {points.map((pt, idx) => (
            <li key={idx} className="leading-relaxed">
              {pt}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (toolName === "company_insights") {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-[#095c7b]">
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          Website Insights • {targetName || data.websiteUrl}
        </div>
        {data.industry && (
          <div>
            <span className="font-semibold text-slate-700">Industry: </span>
            <span className="text-slate-600">{data.industry}</span>
          </div>
        )}
        {data.productsServices && (
          <div>
            <span className="font-semibold text-slate-700">Products/Services: </span>
            <span className="text-slate-600">{data.productsServices}</span>
          </div>
        )}
        {data.shippingLogisticsNeeds && (
          <div className="bg-white rounded-lg border border-slate-200 p-2 text-slate-700">
            <span className="font-semibold text-[#095c7b] block mb-0.5">Shipping &amp; Logistics Fit</span>
            {data.shippingLogisticsNeeds}
          </div>
        )}
        {Array.isArray(data.talkingPoints) && data.talkingPoints.length > 0 && (
          <div>
            <span className="font-semibold text-slate-700 block mb-1">Suggested Talking Points</span>
            <ul className="list-disc pl-4 space-y-1 text-slate-600">
              {data.talkingPoints.map((pt: string, i: number) => (
                <li key={i}>{pt}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (toolName === "deep_lead_research") {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-[#095c7b]">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          Deep Lead Research • {targetName}
        </div>
        {data.summary && <p className="text-slate-700 leading-relaxed">{data.summary}</p>}
        {Array.isArray(data.carriersDetected) && data.carriersDetected.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-semibold text-slate-700 mr-1">Carriers:</span>
            {data.carriersDetected.map((c: string, i: number) => (
              <Badge key={i} variant="secondary" className="text-[10px]">
                {c}
              </Badge>
            ))}
          </div>
        )}
        {Array.isArray(data.decisionMakers) && data.decisionMakers.length > 0 && (
          <div>
            <span className="font-semibold text-slate-700 block mb-1">Decision Makers</span>
            <ul className="space-y-1 text-slate-600">
              {data.decisionMakers.slice(0, 4).map((dm: any, i: number) => (
                <li key={i}>
                  <span className="font-medium text-slate-800">{dm.name}</span> — {dm.title}
                </li>
              ))}
            </ul>
          </div>
        )}
        {data.coldCallBattlecard?.tailoredOpener && (
          <div className="bg-white rounded-lg border border-slate-200 p-2.5 space-y-1">
            <span className="font-semibold text-[#095c7b] block">Cold-Call Opener</span>
            <p className="text-slate-700 italic">&ldquo;{data.coldCallBattlecard.tailoredOpener}&rdquo;</p>
          </div>
        )}
      </div>
    );
  }

  return null;
}

export function AskConfirmationCard({
  pendingAction,
}: {
  pendingAction: AskPendingAction;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [note, setNote] = useState(pendingAction.note || "");
  const [outcome, setOutcome] = useState(pendingAction.outcome || "General Note");
  const [promiseToPayDate, setPromiseToPayDate] = useState(
    pendingAction.promiseToPayDate || ""
  );
  const [nextCallbackDate, setNextCallbackDate] = useState(
    pendingAction.nextCallbackDate || ""
  );
  const [taskTitle, setTaskTitle] = useState(
    pendingAction.taskTitle || pendingAction.note || ""
  );
  const [dueDate, setDueDate] = useState(pendingAction.dueDate || "");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<"pending" | "confirmed" | "cancelled">("pending");
  const [savedMessage, setSavedMessage] = useState<string>("");
  const [recordUrl, setRecordUrl] = useState<string | undefined>(undefined);

  const actionTitleMap: Record<AskPendingAction["actionType"], string> = {
    add_debt_note: "Confirm Debt Management Note",
    add_cs_request_note: "Confirm CS Request Note",
    add_record_note: "Confirm Account Note",
    create_task: "Confirm Follow-Up Task",
  };

  const handleConfirm = async () => {
    if (!user || submitting) return;
    if (pendingAction.actionType === "create_task" && !taskTitle.trim()) {
      toast.error("Please enter a task title.");
      return;
    }
    if (pendingAction.actionType !== "create_task" && !note.trim()) {
      toast.error("Please enter a note before saving.");
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask/action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          actionType: pendingAction.actionType,
          targetCollection: pendingAction.targetCollection,
          targetId: pendingAction.targetId,
          targetName: pendingAction.targetName,
          note: note.trim(),
          outcome: pendingAction.actionType === "add_debt_note" ? outcome : undefined,
          promiseToPayDate: promiseToPayDate || undefined,
          nextCallbackDate: nextCallbackDate || undefined,
          promisedAmount: pendingAction.promisedAmount,
          taskTitle: pendingAction.actionType === "create_task" ? taskTitle.trim() : undefined,
          dueDate: dueDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save action.");
      }
      setStatus("confirmed");
      setSavedMessage(data.message || "Saved successfully.");
      setRecordUrl(data.recordUrl);
      toast.success(data.message || "Action saved.");
      router.refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not complete action.");
    } finally {
      setSubmitting(false);
    }
  };

  if (status === "confirmed") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>{savedMessage}</span>
        </div>
        {recordUrl && (
          <a
            href={recordUrl}
            className="inline-flex items-center gap-1 text-[#095c7b] hover:underline font-medium"
          >
            View on record page
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  if (status === "cancelled") {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500 flex items-center gap-2">
        <XCircle className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
        <span>Action cancelled — no changes were saved.</span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-amber-950">
          <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>{actionTitleMap[pendingAction.actionType]}</span>
        </div>
        <Badge variant="outline" className="bg-white text-[10px] border-amber-300 text-amber-900">
          {pendingAction.targetName}
        </Badge>
      </div>

      {pendingAction.contextHint && (
        <p className="text-[11px] text-amber-900/80 leading-snug">
          {pendingAction.contextHint}
        </p>
      )}

      {pendingAction.actionType === "create_task" ? (
        <div className="space-y-2 bg-white rounded-lg border border-amber-200/80 p-2.5">
          <div>
            <Label className="text-[11px] font-semibold text-slate-700">Task Title</Label>
            <Input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className="h-8 text-xs mt-1"
            />
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-slate-700">Due Date (optional)</Label>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="h-8 text-xs mt-1"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2 bg-white rounded-lg border border-amber-200/80 p-2.5">
          {pendingAction.actionType === "add_debt_note" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="sm:col-span-2">
                <Label className="text-[11px] font-semibold text-slate-700">Call / Note Outcome</Label>
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  className="mt-1 w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                >
                  {DEBT_OUTCOME_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-700">Promise to Pay</Label>
                <Input
                  type="date"
                  value={promiseToPayDate}
                  onChange={(e) => setPromiseToPayDate(e.target.value)}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-700">Next Callback</Label>
                <Input
                  type="date"
                  value={nextCallbackDate}
                  onChange={(e) => setNextCallbackDate(e.target.value)}
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
          )}

          <div>
            <Label className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
              <MessageSquarePlus className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
              Note Content
            </Label>
            <Textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Enter note details..."
              className="text-xs mt-1"
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={submitting}
          onClick={() => setStatus("cancelled")}
          className="h-8 text-xs bg-white cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={submitting}
          onClick={handleConfirm}
          className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 cursor-pointer"
        >
          {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          Confirm &amp; Save
        </Button>
      </div>
    </div>
  );
}
