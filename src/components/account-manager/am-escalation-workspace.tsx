"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import { useExistingServices } from '@/hooks/use-existing-services';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ServiceSelectionDialog } from '@/components/service-selection-dialog';
import { CsRequestCommsPanel } from '@/components/customer-success/cs-request-comms-panel';
import {
  ServiceScheduleEditor,
  normalizeServiceSelections,
} from '@/components/customer-success/service-schedule-editor';
import { calculateMonthlyValue } from '@/lib/mrr';
import type { CsOutreachEntry } from '@/lib/cs-request-comms-server';
import type { CSRequest, Lead, ServiceSelection } from '@/lib/types';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileCheck,
  Loader2,
  Plus,
  Send,
  UserCheck,
  Wrench,
} from 'lucide-react';

type EscalationCSRequest = CSRequest & {
  source?: string;
  sourceEnquiryId?: string;
  outreachHistory?: CsOutreachEntry[];
  newFuelSurchargeRate?: number;
};

export function AmEscalationWorkspace({ requestId }: { requestId: string }) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const { services: existingServices } = useExistingServices();

  const [loading, setLoading] = useState(true);
  const [reqDoc, setReqDoc] = useState<EscalationCSRequest | null>(null);
  const [companyDoc, setCompanyDoc] = useState<Lead | null>(null);
  const [outreachHistory, setOutreachHistory] = useState<CsOutreachEntry[]>([]);

  // Editor state
  const [editServices, setEditServices] = useState<ServiceSelection[]>([]);
  const [effectiveDate, setEffectiveDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Australia/Sydney',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  );
  const [newFuelSurchargeRate, setNewFuelSurchargeRate] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [isResellOpen, setIsResellOpen] = useState(false);

  const serviceAddOptions = useMemo(
    () =>
      existingServices.map((s) => ({
        value: s.name,
        label: s.name,
        sublabel: s.description,
      })),
    [existingServices]
  );

  const loadWorkspace = useCallback(async () => {
    if (!requestId) return;
    setLoading(true);
    try {
      let snap = await getDoc(doc(firestore, 'cs_requests', requestId));
      if (!snap.exists()) {
        snap = await getDoc(doc(firestore, 'cancellations', requestId));
      }
      if (!snap.exists()) {
        setReqDoc(null);
        return;
      }

      const data = { id: snap.id, ...snap.data() } as EscalationCSRequest;
      setReqDoc(data);
      setOutreachHistory(Array.isArray(data.outreachHistory) ? [...data.outreachHistory].reverse() : []);

      if (data.effectiveDate) setEffectiveDate(data.effectiveDate);

      if (data.leadId) {
        const compSnap = await getDoc(doc(firestore, 'companies', data.leadId));
        const leadSnap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', data.leadId));
        if (leadSnap.exists()) {
          const leadData = { id: leadSnap.id, ...leadSnap.data() } as Lead;
          setCompanyDoc(leadData);
          const baseServices =
            Array.isArray(data.updatedServices) && data.updatedServices.length > 0
              ? data.updatedServices
              : Array.isArray(data.requestedServices) && data.requestedServices.length > 0
                ? data.requestedServices
                : Array.isArray(leadData.services)
                  ? leadData.services
                  : data.originalServices || [];
          setEditServices(normalizeServiceSelections(baseServices));

          if (data.newFuelSurchargeRate !== undefined) {
            setNewFuelSurchargeRate(String(data.newFuelSurchargeRate));
          } else if (leadData.serviceFuelSurchargeValue !== undefined && leadData.serviceFuelSurchargeValue !== null) {
            setNewFuelSurchargeRate(String(leadData.serviceFuelSurchargeValue));
          }
        }
      }
    } catch (err) {
      console.error('[AmEscalationWorkspace] Load failed:', err);
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const currentMrr = useMemo(
    () =>
      calculateMonthlyValue(
        { services: companyDoc?.services || reqDoc?.originalServices || [], customerStatus: 'Won' },
        true
      ),
    [companyDoc, reqDoc]
  );

  const proposedMrr = useMemo(
    () => calculateMonthlyValue({ services: editServices, customerStatus: 'Won' }, true),
    [editServices]
  );

  const currentFsLabel = useMemo(() => {
    if (!companyDoc) return 'N/A';
    if (companyDoc.serviceFuelSurcharge === 'No') return '0% (Exempt)';
    if (companyDoc.serviceFuelSurchargeValue !== undefined && companyDoc.serviceFuelSurchargeValue !== null) {
      return `${companyDoc.serviceFuelSurchargeValue}%`;
    }
    return 'Default';
  }, [companyDoc]);

  const handleAddService = (name: string) => {
    if (!name) return;
    const found = existingServices.find((s) => s.name === name);
    setEditServices((prev) => [
      ...prev,
      {
        name,
        rate: found?.defaultRate || 0,
        rateType: 'per_service',
        frequency: ['Mon'],
        description: found?.description || '',
      } as ServiceSelection,
    ]);
    setSelectedServiceToAdd('');
  };

  const handleResolve = async (finalizeRequest: boolean) => {
    if (!reqDoc) return;
    setSubmitting(true);
    try {
      const res = await authFetch(`/api/cs-requests/${encodeURIComponent(reqDoc.id)}/am-resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'apply_changes',
          updatedServices: editServices,
          effectiveDate,
          newFuelSurchargeRate: newFuelSurchargeRate.trim() !== '' ? Number(newFuelSurchargeRate) : undefined,
          resolutionNotes,
          outcome: reqDoc.requestType === 'cancellation' ? 'saved' : 'service_change',
          finalizeRequest,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to apply AM changes');
      }
      toast({
        title: finalizeRequest ? 'Changes Applied & Escalation Resolved' : 'Changes Saved & Handed Back to CS',
        description: json.appliedChangesSummary,
      });
      await loadWorkspace();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not save AM changes.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnWithoutChanges = async () => {
    if (!reqDoc) return;
    setSubmitting(true);
    try {
      const res = await authFetch(`/api/cs-requests/${encodeURIComponent(reqDoc.id)}/am-resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'return_to_cs',
          resolutionNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to return to CS');
      }
      toast({ title: 'Returned to Customer Success' });
      await loadWorkspace();
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not return request to CS.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <Loader2 className="w-6 h-6 animate-spin text-[#095c7b]" />
      </div>
    );
  }

  if (!reqDoc) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6">
        <div className="max-w-xl mx-auto bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Escalation Not Found</h2>
          <Button asChild variant="outline" size="sm">
            <Link href="/account-manager/escalations">Back to AM Escalations</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/account-manager/escalations"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A3D33] hover:text-[#095c7b]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to AM Escalations</span>
          </Link>

          <div className="flex items-center gap-2 flex-wrap">
            {reqDoc.leadId && (
              <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs">
                <Link href={`/companies/${reqDoc.leadId}`}>
                  <Building2 className="w-3.5 h-3.5 mr-1.5 text-[#095c7b]" />
                  Company Profile
                  <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" />
                </Link>
              </Button>
            )}
            <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs">
              <Link href={`/customer-success/requests/${encodeURIComponent(reqDoc.id)}`}>
                CS Request View
                <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" />
              </Link>
            </Button>
            {reqDoc.sourceEnquiryId && (
              <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs">
                <Link href={`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(reqDoc.sourceEnquiryId)}`}>
                  Linked Account Enquiry
                  <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" />
                </Link>
              </Button>
            )}
          </div>
        </div>

        <PageHeader
          title={`${reqDoc.companyName} — AM Escalation`}
          description="Discuss rates, frequency, services, or Fuel Surcharge with the customer and apply approved changes directly."
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className="bg-amber-100 text-amber-950 border border-amber-300">
                <UserCheck className="w-3 h-3 mr-1" />
                AM: {reqDoc.amEscalation?.assignedAmName || 'Assigned'}
              </Badge>
              <Badge variant="outline" className="bg-white text-slate-800 border-slate-300">
                Status: {reqDoc.status}
              </Badge>
            </div>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Context + Rate/Service/FS Editor */}
          <div className="lg:col-span-7 space-y-6">
            {/* Escalation Context */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Escalation Context &amp; Current Terms</h2>
                {reqDoc.sourceEnquiryId && (
                  <Badge className="bg-sky-50 text-sky-900 border border-sky-200 text-[11px]">
                    Accounts Enquiry → CS → AM
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 p-3 border border-slate-100">
                  <div className="text-slate-500">Current MRR</div>
                  <div className="font-bold text-slate-900 tabular-nums mt-0.5">${currentMrr.toFixed(2)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 border border-slate-100">
                  <div className="text-slate-500">Proposed MRR</div>
                  <div className="font-bold text-[#095c7b] tabular-nums mt-0.5">${proposedMrr.toFixed(2)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 border border-slate-100">
                  <div className="text-slate-500">Current FS</div>
                  <div className="font-bold text-slate-900 tabular-nums mt-0.5">{currentFsLabel}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 border border-slate-100">
                  <div className="text-slate-500">Escalated By</div>
                  <div className="font-semibold text-slate-900 mt-0.5 truncate">
                    {reqDoc.amEscalation?.escalatedBy || 'Customer Success'}
                  </div>
                </div>
              </div>

              {reqDoc.amEscalation?.reasons?.length ? (
                <div className="text-xs text-slate-700">
                  <span className="font-semibold">Escalation Reasons:</span>{' '}
                  {reqDoc.amEscalation.reasons.join(', ')}
                </div>
              ) : null}
              {reqDoc.amEscalation?.notes ? (
                <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-950">
                  <div className="font-semibold mb-1">Notes from CS:</div>
                  <div>{reqDoc.amEscalation.notes}</div>
                </div>
              ) : null}
            </div>

            {/* Service, Rate, Frequency & FS Editor */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[#095c7b]" />
                    Update Services, Rates, Frequency &amp; Fuel Surcharge
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Edit services directly for this escalated company, or send an electronic Resell SCF quote.
                  </p>
                </div>

                {companyDoc && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsResellOpen(true)}
                    className="h-8 text-xs border-[#095c7b]/40 text-[#095c7b] hover:bg-sky-50"
                  >
                    <Send className="w-3.5 h-3.5 mr-1.5" />
                    Send Resell Quote (SCF)
                  </Button>
                )}
              </div>

              {/* Add Service */}
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Add Service</Label>
                  <SearchableSelect
                    value={selectedServiceToAdd}
                    onValueChange={handleAddService}
                    placeholder="Select a service to add..."
                    searchPlaceholder="Search services..."
                    options={serviceAddOptions}
                    triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!selectedServiceToAdd}
                  onClick={() => handleAddService(selectedServiceToAdd)}
                  className="h-9 text-xs"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add
                </Button>
              </div>

              <ServiceScheduleEditor
                services={editServices}
                onChange={setEditServices}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-1.5">
                  <Label htmlFor="am-effective-date" className="text-xs font-semibold text-slate-700">
                    Effective Date
                  </Label>
                  <Input
                    id="am-effective-date"
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="am-fs-rate" className="text-xs font-semibold text-slate-700">
                    Request Fuel Surcharge (FS) Change (%) <span className="text-slate-400 font-normal">(Current: {currentFsLabel})</span>
                  </Label>
                  <Input
                    id="am-fs-rate"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={newFuelSurchargeRate}
                    onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                    placeholder="Leave blank if no FS change needed"
                    className="h-9 text-xs tabular-nums"
                  />
                  <p className="text-[11px] text-slate-500">
                    AMs cannot change FS directly — entering a new rate emails <span className="font-medium">mailplusit@mailplus.com.au</span> to action the change.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="am-resolution-notes" className="text-xs font-semibold text-slate-700">
                  AM Resolution / Discussion Notes
                </Label>
                <Textarea
                  id="am-resolution-notes"
                  rows={3}
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  placeholder="Record what was agreed with the customer..."
                  className="text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleResolve(true)}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-9"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />}
                  Apply Changes &amp; Resolve Escalation
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => handleResolve(false)}
                  className="text-xs h-9"
                >
                  <FileCheck className="w-3.5 h-3.5 mr-1.5" />
                  Save Changes &amp; Hand Back to CS
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={handleReturnWithoutChanges}
                  className="text-xs h-9 text-slate-600"
                >
                  Return to CS Without Changes
                </Button>
              </div>
            </div>
          </div>

          {/* RIGHT STICKY COLUMN: Customer Outreach */}
          <div className="lg:col-span-5 lg:sticky lg:top-6">
            <CsRequestCommsPanel
              csRequestId={reqDoc.id}
              leadId={reqDoc.leadId}
              sourceEnquiryId={reqDoc.sourceEnquiryId}
              companyName={reqDoc.companyName}
              contactName={reqDoc.contactName}
              contactEmail={reqDoc.contactEmail}
              contactPhone={reqDoc.contactPhone}
              requestType={reqDoc.requestType}
              effectiveDate={effectiveDate}
              currentFuelSurchargeLabel={currentFsLabel}
              newFuelSurchargeRate={newFuelSurchargeRate}
              outreachHistory={outreachHistory}
              user={user}
              userProfile={userProfile}
              onOutreachRecorded={(entry) => {
                setOutreachHistory((prev) => [entry, ...prev]);
              }}
            />
          </div>
        </div>
      </div>

      {isResellOpen && companyDoc && (
        <ServiceSelectionDialog
          isOpen={isResellOpen}
          onOpenChange={setIsResellOpen}
          lead={companyDoc}
          mode="Resell"
          onSuccess={async (scfId?: string) => {
            await authFetch(`/api/cs-requests/${encodeURIComponent(reqDoc.id)}/am-resolve`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: 'link_resell_scf',
                scfId: scfId || '',
                notes: resolutionNotes,
              }),
            }).catch(() => {});
            toast({ title: 'Resell SCF Quote Sent', description: 'Linked to this AM escalation.' });
            await loadWorkspace();
          }}
        />
      )}
    </div>
  );
}
