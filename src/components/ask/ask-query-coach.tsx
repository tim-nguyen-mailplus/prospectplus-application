"use client";

import React from "react";
import { Sparkles, Calendar, Building2, Calculator, ArrowUpRight, Lightbulb } from "lucide-react";

interface PromptTemplate {
  label: string;
  category: string;
  template: string;
  runnable?: boolean;
}

const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    label: "Multi-site child invoices & fuel rate",
    category: "Multi-Site Billing",
    template:
      'Show all invoices for all child locations linked with company "Company Name" for the last 3 months, including service rates and fuel surcharge'
  },
  {
    label: "Company service rates & fuel surcharge",
    category: "Company Billing",
    template:
      'For company "Company Name", show the services charged, rate for each service, and fuel surcharge for the last 3 months'
  },
  {
    label: "Account Manager pipeline breakdown",
    category: "Sales Pipeline",
    template:
      "Show leads per account manager based on quote sent, in trial, and signed this month",
    runnable: true
  },
  {
    label: "Open or overdue invoices by status",
    category: "Receivables",
    template: "Count invoices by invoiceStatus for this year",
    runnable: true
  }
];

interface AskQueryCoachProps {
  onSelectTemplate: (template: string, autoRun?: boolean) => void;
  compact?: boolean;
}

export function AskQueryCoach({ onSelectTemplate, compact = false }: AskQueryCoachProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-3">
      <div className="flex items-start gap-2">
        <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0 mt-0.5">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
        <div>
          <h4 className="text-xs font-semibold text-slate-900">
            How to get the best answer
          </h4>
          <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">
            Pick a template below to pre-fill your question, or combine a company name, time period, and metric.
          </p>
        </div>
      </div>

      {/* Quick Guidelines */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <Building2 className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
            Company &amp; Sites
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
            Use the exact company name. Add <span className="font-medium text-slate-800">child locations</span> for multi-site rollups.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <Calendar className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
            Time Periods
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
            Try <span className="font-medium text-slate-800">this month</span>, <span className="font-medium text-slate-800">last 3 months</span>, <span className="font-medium text-slate-800">last quarter</span>, or <span className="font-medium text-slate-800">this year</span>.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <Calculator className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
            Calculations
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
            Ask for <span className="font-medium text-slate-800">service rates</span>, <span className="font-medium text-slate-800">fuel surcharge</span>, <span className="font-medium text-slate-800">totals</span>, or <span className="font-medium text-slate-800">averages</span>.
          </p>
        </div>
      </div>

      {/* Starter Templates */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-500">
          {compact ? "Starter templates (click to use):" : "Try a starter template:"}
        </div>
        <div className="flex flex-col gap-1.5">
          {PROMPT_TEMPLATES.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onSelectTemplate(item.template, item.runnable)}
              className="group text-left w-full rounded-xl border border-slate-200 hover:border-[#095c7b]/40 bg-white hover:bg-[#095c7b]/5 px-2.5 py-2 transition-colors cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-[#095c7b] bg-[#095c7b]/10 px-1.5 py-0.5 rounded">
                    {item.category}
                  </span>
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {item.label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {item.template}
                </p>
              </div>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b] shrink-0 transition-colors"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface LiveQueryHint {
  label: string;
  addition: string;
}

export function getLiveQueryHints(draft: string): LiveQueryHint[] {
  const q = draft.trim().toLowerCase();
  if (q.length < 3) return [];

  const hints: LiveQueryHint[] = [];
  const hasDate =
    /\b(today|yesterday|this week|last week|this month|last month|last \d+ (?:days?|weeks?|months?|years?)|this quarter|last quarter|this year|last year|\d{4}-\d{2}-\d{2})\b/i.test(
      q
    );

  if (!hasDate && (q.includes("invoice") || q.includes("lead") || q.includes("quote") || q.includes("fuel"))) {
    hints.push({
      label: "+ for the last 3 months",
      addition: " for the last 3 months"
    });
    hints.push({
      label: "+ this month",
      addition: " this month"
    });
  }

  if (q.includes("invoice") && !q.includes("child") && !q.includes("multi")) {
    hints.push({
      label: "+ include all child locations",
      addition: " across all child locations"
    });
  }

  if (q.includes("invoice") && !q.includes("fuel") && !q.includes("rate")) {
    hints.push({
      label: "+ show service rates & fuel surcharge",
      addition: " including service rates and fuel surcharge"
    });
  }

  return hints.slice(0, 3);
}

export function LiveQueryHintBar({
  draft,
  onApplyHint
}: {
  draft: string;
  onApplyHint: (addition: string) => void;
}) {
  const hints = getLiveQueryHints(draft);
  if (hints.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-2">
      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
        <Lightbulb className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
        Refine:
      </span>
      {hints.map((h) => (
        <button
          key={h.label}
          type="button"
          onClick={() => onApplyHint(h.addition)}
          className="text-[11px] font-medium text-[#095c7b] bg-[#095c7b]/8 hover:bg-[#095c7b]/15 border border-[#095c7b]/20 rounded-full px-2 py-0.5 transition-colors cursor-pointer"
        >
          {h.label}
        </button>
      ))}
    </div>
  );
}
