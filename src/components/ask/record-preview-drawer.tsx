"use client";

import React from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ExternalLink,
  Phone,
  Mail,
  MapPin,
  CheckCircle2,
  Database,
  Barcode,
  MessageSquare
} from "lucide-react";
import Link from "next/link";
import { getStatusColor } from "@/lib/status-colors";
import { useAuth } from "@/hooks/use-auth";
import { logActivity } from "@/services/firebase";
import { initiateOutboundCall, buildInitiatedCallActivity } from "@/lib/telephony";

interface RecordPreviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  record: any;
  collection: string;
  onOpenTaskModal?: (record: any) => void;
}

export function RecordPreviewDrawer({
  isOpen,
  onClose,
  record,
  collection,
  onOpenTaskModal
}: RecordPreviewDrawerProps) {
  const { user, userProfile } = useAuth();
  if (!record) return null;

  const recordName =
    record.companyName ||
    record.lpoName ||
    record.netsuiteItemName ||
    record.fullName ||
    record.franchiseeName ||
    record.name ||
    record.title ||
    record.ticketNumber ||
    record.code ||
    "Record Details";

  const recordId = record.id;

  const getRecordHref = () => {
    if (collection === "leads") return `/leads/${recordId}`;
    if (collection === "companies") return `/companies/${recordId}`;
    if (collection === "tickets") return `/admin/tickets/${recordId}`;
    if (collection === "lpo_leads") return `/lpo-leads`;
    if (collection === "franchisees") return `/franchisees`;
    if (record.leadId) return `/leads/${record.leadId}`;
    return null;
  };

  const statusText = record.customerStatus || record.status || record.appointmentStatus || record.invoiceStatus;
  const statusColor = statusText
    ? getStatusColor(statusText)
    : "bg-slate-100 text-slate-800";

  const franchiseeText = record.franchisee || record.franchiseeName || record.linkedFranchiseeName || record.franchisee_name;
  const phoneText = record.phone || record.customerPhone || record.contactPhone || record.mobile;
  const emailText = record.email || record.customerServiceEmail || record.customerEmail || record.contactEmail || record.leadEmail;

  // Gather scalar fields for property inspection
  const detailEntries = Object.entries(record).filter(
    ([k, v]) =>
      v !== undefined &&
      v !== null &&
      v !== "" &&
      typeof v !== "object" &&
      !["id", "companyName", "name", "customerStatus", "status"].includes(k)
  );

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-md bg-white overflow-y-auto p-6 flex flex-col gap-5 border-l border-slate-200">
        <SheetHeader className="pb-3 border-b border-slate-200/80">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#095c7b]/10 text-[#095c7b] uppercase tracking-wider font-mono flex items-center gap-1">
              <Database className="h-3 w-3" aria-hidden="true" />
              {collection}
            </span>
            {statusText && (
              <Badge className={`${statusColor} border px-2 py-0.5 text-xs font-semibold`}>
                {statusText}
              </Badge>
            )}
          </div>
          <SheetTitle className="text-xl font-bold font-serif text-slate-900 pt-1 text-left">
            {recordName}
          </SheetTitle>
          {franchiseeText && (
            <SheetDescription className="text-xs text-slate-500 text-left flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              Territory: <strong className="text-slate-700">{franchiseeText}</strong>
            </SheetDescription>
          )}
        </SheetHeader>

        {/* Action Header Links */}
        <div className="flex items-center gap-2">
          {getRecordHref() && (
            <Button asChild size="sm" className="bg-[#095c7b] hover:bg-[#07475f] text-white flex-1 text-xs gap-1.5 cursor-pointer">
              <Link href={getRecordHref()!} target="_blank">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Open Full CRM Record
              </Link>
            </Button>
          )}
          {collection === "tickets" && (
            <Button asChild size="sm" variant="outline" className="border-[#095c7b] text-[#095c7b] hover:bg-sky-50 text-xs gap-1.5 cursor-pointer">
              <Link
                href={`/admin/tickets/extract?barcodes=${encodeURIComponent(record.trackingIdentifier || '')}`}
                target="_blank"
              >
                <Barcode className="h-3.5 w-3.5" aria-hidden="true" />
                Dossier & Notes
              </Link>
            </Button>
          )}
          {onOpenTaskModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenTaskModal(record)}
              className="text-xs border-slate-200 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
              New Task
            </Button>
          )}
        </div>

        {/* Dedicated Tickets & Notes Panel */}
        {collection === "tickets" && (
          <div className="flex flex-col gap-2.5 text-xs bg-sky-50/60 border border-sky-200 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between border-b border-sky-200/80 pb-2">
              <span className="font-bold text-[#095c7b] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Barcode className="h-3.5 w-3.5" />
                Ticket Investigation & Notes
              </span>
              {record.trackingIdentifier && (
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                  {record.trackingIdentifier}
                </span>
              )}
            </div>

            {record.customerCompany && (
              <div>
                <span className="text-[10px] text-slate-500 block">Customer</span>
                <span className="font-bold text-slate-800">
                  {record.customerCompany} {record.customerAccountNumber ? `(${record.customerAccountNumber})` : ''}
                </span>
              </div>
            )}

            {record.description && (
              <div>
                <span className="text-[10px] text-slate-500 block font-semibold">Primary Issue / Problem</span>
                <p className="text-slate-800 bg-white p-2.5 rounded-lg border border-slate-200 whitespace-pre-wrap leading-relaxed">
                  {record.description}
                </p>
              </div>
            )}

            {record.notes && record.notes !== record.description && (
              <div>
                <span className="text-[10px] text-slate-500 block font-semibold">Customer Intake Notes</span>
                <p className="text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 whitespace-pre-wrap leading-relaxed">
                  {record.notes}
                </p>
              </div>
            )}

            {record.staffNotes && (
              <div>
                <span className="text-[10px] text-sky-800 block font-bold flex items-center gap-1">
                  <MessageSquare className="h-3 w-3" /> Recent Staff Notes
                </span>
                <p className="text-slate-800 bg-white p-2.5 rounded-lg border border-sky-200 whitespace-pre-wrap leading-relaxed font-sans">
                  {record.staffNotes}
                </p>
              </div>
            )}

            {(record.receiverName || record.receiverAddress) && (
              <div className="pt-1 text-[11px] text-slate-600 border-t border-sky-100 flex items-center justify-between">
                <span><strong className="text-slate-700">Receiver:</strong> {record.receiverName || 'N/A'}</span>
                {record.status && (
                  <Badge variant="outline" className="text-[10px] bg-white">
                    {record.status}
                  </Badge>
                )}
              </div>
            )}
          </div>
        )}

        {/* Key Metrics / Score Card */}
        {(record.totalScore !== undefined ||
          record.jobCount !== undefined ||
          record.invoiceTotal !== undefined ||
          record.originalMRR !== undefined ||
          record.savedMRR !== undefined ||
          record.basePrice !== undefined ||
          record.salesPriceExcGst !== undefined ||
          record.bucket) && (
          <div className="grid grid-cols-2 gap-2.5 bg-slate-50 border border-slate-200/90 rounded-xl p-3 text-xs">
            {record.totalScore !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Lead Score</span>
                <span className="text-lg font-bold font-mono text-[#095c7b]">{record.totalScore}</span>
              </div>
            )}
            {record.jobCount !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">LocalMile Jobs</span>
                <span className="text-lg font-bold font-mono text-slate-800">{record.jobCount}</span>
              </div>
            )}
            {record.invoiceTotal !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Invoice Total</span>
                <span className="text-lg font-bold font-mono text-emerald-700">
                  ${Number(record.invoiceTotal).toLocaleString()}
                </span>
              </div>
            )}
            {record.originalMRR !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Original MRR</span>
                <span className="text-lg font-bold font-mono text-slate-800">
                  ${Number(record.originalMRR).toLocaleString()}
                </span>
              </div>
            )}
            {record.savedMRR !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Saved MRR</span>
                <span className="text-lg font-bold font-mono text-emerald-700">
                  ${Number(record.savedMRR).toLocaleString()}
                </span>
              </div>
            )}
            {record.basePrice !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Base Price</span>
                <span className="text-lg font-bold font-mono text-[#095c7b]">
                  ${Number(record.basePrice).toLocaleString()}
                </span>
              </div>
            )}
            {record.salesPriceExcGst !== undefined && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Price (Ex GST)</span>
                <span className="text-lg font-bold font-mono text-[#095c7b]">
                  ${Number(record.salesPriceExcGst).toLocaleString()}
                </span>
              </div>
            )}
            {record.bucket && (
              <div className="flex flex-col">
                <span className="text-[11px] text-slate-500">Pipeline Bucket</span>
                <span className="text-xs font-semibold font-mono text-slate-800">{record.bucket}</span>
              </div>
            )}
          </div>
        )}

        {/* Contact & Location Info */}
        {(phoneText || emailText || record.city || record.state || record.suburb) && (
          <div className="flex flex-col gap-2.5 text-xs">
            <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px] border-b border-slate-200/70 pb-1">
              Contact & Location
            </div>

            {phoneText && (
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Phone
                </span>
                <button
                  type="button"
                  onClick={() => {
                    initiateOutboundCall(String(phoneText), userProfile);
                    const targetLeadId =
                      collection === "leads" || collection === "companies" || collection === "lpo_leads"
                        ? recordId
                        : record.leadId || record.companyId;
                    const targetCol =
                      collection === "leads" || collection === "companies" || collection === "lpo_leads"
                        ? collection
                        : undefined;
                    if (targetLeadId) {
                      logActivity(
                        String(targetLeadId),
                        buildInitiatedCallActivity(String(phoneText), userProfile || user, {
                          author: userProfile?.displayName || user?.displayName || "System",
                          email: userProfile?.email || user?.email || undefined,
                          sourceLabel: "Ask AI Record Preview",
                        }),
                        targetCol
                      ).catch(err => console.error("Failed to log call activity from drawer:", err));
                    }
                  }}
                  className="font-semibold font-mono text-[#095c7b] hover:underline cursor-pointer"
                  title={`Call ${phoneText}`}
                >
                  {phoneText}
                </button>
              </div>
            )}

            {emailText && (
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Email
                </span>
                <a
                  href={`mailto:${emailText}`}
                  className="font-semibold text-[#095c7b] hover:underline truncate max-w-[220px]"
                >
                  {emailText}
                </a>
              </div>
            )}

            {(record.street || record.city || record.suburb || record.state || record.postcode || record.zip) && (
              <div className="flex items-start justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
                <span className="text-slate-500 flex items-center gap-1.5 shrink-0">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Location
                </span>
                <span className="font-medium text-slate-800 text-right">
                  {[
                    typeof record.address === "string" ? record.address : record.street,
                    record.city || record.suburb,
                    record.state,
                    record.postcode || record.zip || record.postCode
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Full Record Fields Inspector */}
        {detailEntries.length > 0 && (
          <div className="flex flex-col gap-2 text-xs">
            <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px] border-b border-slate-200/70 pb-1">
              Record Attributes ({detailEntries.length})
            </div>
            <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto pr-1">
              {detailEntries.slice(0, 24).map(([key, val]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded-md bg-slate-50/80 border border-slate-200/60 text-[11px]"
                >
                  <span className="font-mono text-slate-500 truncate">{key}</span>
                  <span className="font-medium text-slate-800 text-right truncate max-w-[200px]">
                    {typeof val === "boolean" ? (val ? "Yes" : "No") : String(val)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Record ID Footer */}
        <div className="flex flex-col gap-2 text-xs mt-auto pt-3 border-t border-slate-200/70">
          <span className="text-[11px] text-slate-400">
            Document ID: <code className="font-mono text-[10px] text-slate-600">{record.id}</code>
          </span>
        </div>
      </SheetContent>
    </Sheet>
  );
}
