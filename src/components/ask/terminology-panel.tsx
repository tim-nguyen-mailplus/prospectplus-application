"use client";

import React, { useState, useMemo } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  BookOpen, Play, Search, Database, Layers, Tag, Sparkles, X, CheckCircle2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export const GLOSSARY = [
  {
    category: "Core CRM & Pipeline",
    items: [
      { term: "Leads", definition: "Prospects, opportunities, and inbound/outbound leads.", field: "leads" },
      { term: "Companies", definition: "Signed customer accounts synced with NetSuite.", field: "companies" },
      { term: "LPO+ Leads", definition: "Australia Post Licensee (LPO+) onboarding & pipeline records.", field: "lpo_leads" },
      { term: "Contacts", definition: "Primary and Accounts Payable contacts linked to leads/companies.", field: "contacts" },
      { term: "Bucket History", definition: "Audit log of pipeline bucket transitions (oldBucket -> newBucket).", field: "buckethistory" }
    ]
  },
  {
    category: "Pipeline Enums (Exact Values)",
    items: [
      {
        term: "Bucket Values",
        definition: "outbound, field_sales, inbound, account_manager, customer_success, nurture, marketing, lpo_plus, lpo_network, in_review, multisite, secure_cash, neopost",
        field: "bucket"
      },
      {
        term: "Status Values",
        definition: "New, Hot Lead, Priority Lead, Priority Field Lead, Contacted, In Progress, Connected, High Touch, Trialing LocalMile, Trialing ShipMate, Qualified, Pre Qualified, Appointment Booked, Quote Sent, Quote Accepted, Won, Lost, Lost Customer, LPO Review, LPO Opportunity, Future Follow-up, No Answer",
        field: "customerStatus"
      },
      {
        term: "Account Types",
        definition: "BAU, J2, Corporate / Multisite, Secure Cash, NeoPost",
        field: "accountType"
      }
    ]
  },
  {
    category: "Customer Success & Retention",
    items: [
      { term: "CS Requests", definition: "Service changes (frequency, price, add/remove) & cancellation requests with MRR delta.", field: "cs_requests" },
      { term: "Cancellations", definition: "Customer cancellation logs, themes, save strategies, and original MRR.", field: "cancellations" },
      { term: "Onboarding Queue", definition: "Customer & LPO+ onboarding requests and scheduled appointments.", field: "onboardingRequests" },
      { term: "SCF Contracts", definition: "Service Confirmation Forms (digital quotes & signed agreements).", field: "scfs" }
    ]
  },
  {
    category: "Billing, Catalog & Logistics",
    items: [
      { term: "Invoices", definition: "Customer billing invoices with invoiceTotal, invoiceDate, and invoiceStatus.", field: "invoices" },
      { term: "Services Catalog", definition: "Active MailPlus services with netsuiteItemName, code, and basePrice.", field: "services" },
      { term: "Products Catalog", definition: "Parcel shipping products with carrier, pricePlan, deliverySpeed, and salesPriceExcGst.", field: "products" },
      { term: "CS Tickets", definition: "Customer service parcel tracking enquiries (ticketNumber, trackingIdentifier, assignedUser).", field: "tickets" },
      { term: "Packages", definition: "Parcel & barcode scan tracking records (code, is_delivered, package_price).", field: "packages" }
    ]
  },
  {
    category: "Field Sales, Marketing & Network",
    items: [
      { term: "Franchisees", definition: "Territory owners (name, territoryRaw, mpExpressActivated, mpStarTrackActivated).", field: "franchisees" },
      { term: "Partner Locations & Operators", definition: "LPO/Bank locations (partner_locations) and franchisee drivers (operators).", field: "partner_locations" },
      { term: "Franchise Sales & Presales", definition: "Buyer enquiries (franchise_prospects) and territory presales (franchisee_presales).", field: "franchise_prospects" },
      { term: "Marketing Campaigns", definition: "Email/SMS campaigns (marketing_campaigns) and recipient opens/clicks (campaign_deliveries).", field: "marketing_campaigns" },
      { term: "Visits & Activity", definition: "Field visit notes (visitnotes, visits), call/email logs (activity), appointments, and tasks.", field: "activity" }
    ]
  }
];

export const EXAMPLES = [
  {
    title: "Pipeline & Leads",
    questions: [
      "Show leads per account manager based on quote sent, in trial, and signed this month",
      "Show leads per account manager based on quote sent, in trial, and signed last month",
      "Show leads per account manager based on quote sent, in trial, and signed this week",
      "Quotes sent per account manager this month",
      "Leads in trial per account manager this month",
      "Signed leads per account manager this month",
      "Show my hot leads",
      "Count leads by customerStatus",
      "Count leads by bucket",
      "Leads in the outbound bucket in NSW sorted by totalScore",
      "Show AI enriched leads with Shopify detected"
    ]
  },
  {
    title: "LPO+ & Network",
    questions: [
      "Count lpo_leads by status",
      "Show converted LPO+ leads in NSW",
      "Show LPO+ leads by lpoTier",
      "List partner locations in VIC"
    ]
  },
  {
    title: "Customer Success & Retention",
    questions: [
      "Count cs_requests by requestType",
      "Show pending cs_requests",
      "Sum of savedMRR in cs_requests by status",
      "Count cancellations by cancellationTheme",
      "Show pending onboardingRequests"
    ]
  },
  {
    title: "Invoices & Catalog",
    questions: [
      "Show invoices from last month",
      "Count invoices by invoiceStatus",
      "Sum of invoiceTotal in invoices by invoiceStatus",
      "Show active services",
      "Show products by carrier"
    ]
  },
  {
    title: "Tickets, Packages & Marketing",
    questions: [
      "Count tickets by enquiryType",
      "Show open tickets with high priority",
      "Show marketing_campaigns sent this month",
      "Show franchise_prospects by status",
      "Show bucket history this week"
    ]
  }
];

interface TerminologyPanelProps {
  onSelectExample: (q: string) => void;
  onClose?: () => void;
}

export function TerminologyPanel({ onSelectExample, onClose }: TerminologyPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"examples" | "schema">("examples");

  const filteredGlossary = useMemo(() => {
    if (!searchQuery.trim()) return GLOSSARY;
    const q = searchQuery.toLowerCase();
    return GLOSSARY.map((group) => ({
      ...group,
      items: group.items.filter(
        (it) =>
          it.term.toLowerCase().includes(q) ||
          it.definition.toLowerCase().includes(q) ||
          it.field.toLowerCase().includes(q)
      )
    })).filter((g) => g.items.length > 0);
  }, [searchQuery]);

  const filteredExamples = useMemo(() => {
    if (!searchQuery.trim()) return EXAMPLES;
    const q = searchQuery.toLowerCase();
    return EXAMPLES.map((group) => ({
      ...group,
      questions: group.questions.filter(
        (question) => question.toLowerCase().includes(q) || group.title.toLowerCase().includes(q)
      )
    })).filter((g) => g.questions.length > 0);
  }, [searchQuery]);

  return (
    <aside className="w-full lg:w-80 bg-white border-l border-slate-200/90 text-slate-700 flex flex-col h-full shrink-0 shadow-xs">
      {/* Header */}
      <div className="p-3.5 border-b border-slate-200/80 flex items-center justify-between bg-white">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
            <Database className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-[#1A3D33] font-serif leading-tight">
              Schema & Query Guide
            </h3>
            <p className="text-[10px] text-slate-500">34 trained collections & prompts</p>
          </div>
        </div>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close Schema Guide"
            className="h-7 w-7 p-0 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      {/* Search & Mode Switcher */}
      <div className="p-3 border-b border-slate-200/60 flex flex-col gap-2.5 bg-slate-50/50">
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter collections, enums, or prompts..."
            className="h-8 pl-8 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
          />
        </div>
        <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab("examples")}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "examples"
                ? "bg-white text-[#095c7b] shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Prompt Library
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("schema")}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "schema"
                ? "bg-white text-[#095c7b] shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            DB Schema
          </button>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-4">
        {activeTab === "examples" ? (
          <div className="flex flex-col gap-4">
            {filteredExamples.map((group, idx) => (
              <div key={idx} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    {group.title}
                  </h4>
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-slate-200 text-slate-500">
                    {group.questions.length}
                  </Badge>
                </div>
                <div className="flex flex-col gap-1.5">
                  {group.questions.map((q, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onSelectExample(q)}
                      className="text-left text-xs bg-white hover:bg-[#095c7b]/5 text-slate-700 hover:text-[#095c7b] border border-slate-200/90 hover:border-[#095c7b]/30 p-2.5 rounded-lg transition duration-150 flex items-start gap-2 group shadow-2xs cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 mt-0.5 text-[#095c7b] shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                      <span className="leading-snug font-medium">{q}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {filteredExamples.length === 0 && (
              <div className="text-center py-8 text-xs text-slate-400">
                No matching example prompts found.
              </div>
            )}
          </div>
        ) : (
          <Accordion type="multiple" defaultValue={["item-0", "item-1"]} className="w-full">
            {filteredGlossary.map((group, idx) => (
              <AccordionItem key={idx} value={`item-${idx}`} className="border-slate-200/80">
                <AccordionTrigger className="text-xs font-bold uppercase tracking-wider py-2.5 hover:text-[#095c7b] text-slate-700 hover:no-underline cursor-pointer">
                  {group.category}
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-2.5 pt-1 pb-3 text-xs text-slate-600">
                  {group.items.map((it, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-200/70 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{it.term}</span>
                        <code className="text-[10px] font-mono text-[#095c7b] bg-[#095c7b]/10 px-1.5 py-0.5 rounded font-semibold shrink-0">
                          {it.field}
                        </code>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">{it.definition}</p>
                    </div>
                  ))}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>
    </aside>
  );
}
