'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import type { Contact, Lead } from '@/lib/types';
import {
  AM_SALES_REP_ID_MAP,
  buildNetSuite1900RequestData,
  formatCommDateForNetSuite1900,
  resolveNetSuiteServiceItem,
  sanitizeNumericContactId,
  type CatalogServiceLike,
  type NetSuite1900Operation,
  type NetSuite1900ServiceInput,
} from '@/lib/netsuite-1900-helper';
import { reprocessNetSuite1900 } from '@/services/netsuite-services-proxy';
import { getServices, logActivity, updateLeadCommReg } from '@/services/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';

export interface ReprocessNetSuite1900DialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead;
  contacts: Contact[];
  scfs?: any[];
  initialScf?: any | null;
  initialOperation?: NetSuite1900Operation;
  onSuccess?: () => void;
}

interface SelectableServiceRow {
  key: string;
  selected: boolean;
  raw: NetSuite1900ServiceInput;
}

function getDefaultOperation(lead: Lead, initialScf?: any | null): NetSuite1900Operation {
  const status = String(lead.status || '').trim();
  const custStatus = String(lead.customerStatus || '').trim();
  const isSignedOrWon = ['Signed', 'Customer', 'Won'].includes(status) || ['Signed', 'Customer', 'Won'].includes(custStatus);
  const isAccepted =
    status === 'Quote Accepted' ||
    custStatus === 'Quote Accepted' ||
    Boolean((lead as any).scfAcceptedAt) ||
    initialScf?.status === 'Accepted';

  if (isSignedOrWon) return 'signCustomer';
  if (isAccepted && (lead.commRegId || initialScf?.commRegId)) return 'signCustomerSCF';
  return 'quoteCustomer';
}

export function ReprocessNetSuite1900Dialog({
  isOpen,
  onOpenChange,
  lead,
  contacts,
  scfs = [],
  initialScf = null,
  initialOperation,
  onSuccess,
}: ReprocessNetSuite1900DialogProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();

  const [catalogServices, setCatalogServices] = useState<CatalogServiceLike[]>([]);
  const [operation, setOperation] = useState<NetSuite1900Operation>('quoteCustomer');
  const [customerId, setCustomerId] = useState('');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [manualContactId, setManualContactId] = useState('');
  const [salesRecordId, setSalesRecordId] = useState('');
  const [comRegId, setComRegId] = useState('');
  const [accountManagerName, setAccountManagerName] = useState('');
  const [salesRepId, setSalesRepId] = useState('');
  const [commDate, setCommDate] = useState('');
  const [createShipMateAccount, setCreateShipMateAccount] = useState(false);
  const [serviceRows, setServiceRows] = useState<SelectableServiceRow[]>([]);

  const [updateCommRegOnSuccess, setUpdateCommRegOnSuccess] = useState(true);
  const [logTimelineActivity, setLogTimelineActivity] = useState(true);
  const [triggerScript2514, setTriggerScript2514] = useState(false);
  const [includeLpoChildren, setIncludeLpoChildren] = useState(false);

  const [showJsonPreview, setShowJsonPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    statusCode?: number;
    message: string;
    commRegId?: string;
    dynamicScfUrl?: string;
    rawResponse?: any;
    childResults?: { id: string; companyName: string; success: boolean; message: string }[];
  } | null>(null);

  const isLpoParent = Boolean(
    lead.isParentLead ||
      lead.bucket === 'lpo_network' ||
      lead.source === 'LPO Lead Conversion' ||
      lead.leadSource === 'LPO Expressions of Interest'
  );

  // Load services catalog when dialog opens
  useEffect(() => {
    if (!isOpen) return;
    getServices()
      .then((svcs) => {
        if (Array.isArray(svcs)) setCatalogServices(svcs);
      })
      .catch((err) => console.warn('[Reprocess1900] Could not load services catalog:', err));
  }, [isOpen]);

  // Initialize form fields from lead, contacts, and SCF whenever opened
  useEffect(() => {
    if (!isOpen) return;

    const activeScf =
      initialScf ||
      scfs.find((s) => s.status === 'Accepted') ||
      scfs.find((s) => s.status === 'Pending') ||
      scfs[0] ||
      null;

    setOperation(initialOperation || getDefaultOperation(lead, activeScf));
    setCustomerId(String((lead as any).internalid || (lead as any).netsuiteId || lead.id || '').trim());
    setSalesRecordId(String(lead.salesRecordInternalId || '').trim());
    setComRegId(String(activeScf?.commRegId || lead.commRegId || '').trim());

    const am = String(lead.accountManagerAssigned || '').trim();
    setAccountManagerName(am);
    setSalesRepId(AM_SALES_REP_ID_MAP[am] || '');

    const rawStartDate = activeScf?.startDate || (lead as any).startDate || '';
    setCommDate(formatCommDateForNetSuite1900(rawStartDate) || formatCommDateForNetSuite1900(new Date()));
    setCreateShipMateAccount(Boolean((lead as any).createShipMateAccount ?? activeScf?.createShipMateAccount));

    // Resolve default contact
    const preferredContact =
      contacts.find((c) => c.id === activeScf?.contactId) ||
      contacts.find((c) => c.isPrimary) ||
      contacts[0];
    if (preferredContact) {
      setSelectedContactId(preferredContact.id);
      const numericId = sanitizeNumericContactId(
        (preferredContact as any).netsuiteId ||
          (preferredContact as any).internalid ||
          (preferredContact as any).internalId ||
          preferredContact.id
      );
      setManualContactId(numericId);
    } else {
      setSelectedContactId('');
      setManualContactId('');
    }

    // Resolve services from SCF or lead
    const sourceServices: NetSuite1900ServiceInput[] =
      activeScf?.services && activeScf.services.length > 0
        ? activeScf.services
        : Array.isArray(lead.services)
          ? lead.services
          : [];

    setServiceRows(
      sourceServices.map((s, idx) => ({
        key: `${s.name || s.service || 'service'}-${idx}`,
        selected: true,
        raw: s,
      }))
    );

    setUpdateCommRegOnSuccess(true);
    setLogTimelineActivity(true);
    setTriggerScript2514(false);
    setIncludeLpoChildren(false);
    setShowJsonPreview(false);
    setResult(null);
  }, [isOpen, lead, contacts, scfs, initialScf, initialOperation]);

  // Keep salesRepId synced when AM name changes to a known AM
  const handleAccountManagerChange = (val: string) => {
    setAccountManagerName(val);
    if (AM_SALES_REP_ID_MAP[val.trim()]) {
      setSalesRepId(AM_SALES_REP_ID_MAP[val.trim()]);
    }
  };

  const handleContactSelect = (contactDocId: string) => {
    setSelectedContactId(contactDocId);
    const found = contacts.find((c) => c.id === contactDocId);
    if (found) {
      const numericId = sanitizeNumericContactId(
        (found as any).netsuiteId ||
          (found as any).internalid ||
          (found as any).internalId ||
          found.id
      );
      setManualContactId(numericId);
    }
  };

  const mappedSelectedServices = useMemo(() => {
    return serviceRows
      .filter((r) => r.selected)
      .map((r) => resolveNetSuiteServiceItem(r.raw, catalogServices));
  }, [serviceRows, catalogServices]);

  const previewRequestData = useMemo(() => {
    return buildNetSuite1900RequestData({
      operation,
      customerId,
      contactId: manualContactId,
      salesRecordId,
      salesRepId,
      accountManagerId: salesRepId,
      accountManagerName,
      commDate,
      createShipMateAccount,
      services: mappedSelectedServices,
      comRegId,
    });
  }, [
    operation,
    customerId,
    manualContactId,
    salesRecordId,
    salesRepId,
    accountManagerName,
    commDate,
    createShipMateAccount,
    mappedSelectedServices,
    comRegId,
  ]);

  const isCustomerIdNumeric = /^\d+$/.test(customerId.trim());
  const isContactIdNumeric = /^\d+$/.test(manualContactId.trim());

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setResult(null);

    try {
      const res = await reprocessNetSuite1900({
        operation,
        customerId,
        contactId: manualContactId,
        salesRecordId,
        salesRepId,
        accountManagerId: salesRepId,
        accountManagerName,
        userEmail: user?.email || userProfile?.email || undefined,
        commDate,
        createShipMateAccount,
        services: mappedSelectedServices,
        comRegId,
        triggerScript2514OnScfSign: operation === 'signCustomerSCF' && triggerScript2514,
      });

      const childResults: { id: string; companyName: string; success: boolean; message: string }[] = [];

      if (res.success && updateCommRegOnSuccess && res.commRegId && res.dynamicScfUrl) {
        await updateLeadCommReg(lead.id, res.commRegId, res.dynamicScfUrl).catch((err) =>
          console.warn('[Reprocess1900] Failed to update commRegId on lead:', err)
        );
      }

      if (includeLpoChildren && isLpoParent) {
        try {
          const childSnap = await getDocs(
            query(collection(firestore, 'leads'), where('parentLeadId', '==', lead.id))
          );
          for (const cDoc of childSnap.docs) {
            const cData = cDoc.data() as any;
            const cNsId = cData.internalid || cData.netsuiteId || (/^\d+$/.test(cDoc.id) ? cDoc.id : '');
            if (!cNsId || !/^\d+$/.test(String(cNsId))) {
              childResults.push({
                id: cDoc.id,
                companyName: cData.companyName || cDoc.id,
                success: false,
                message: 'Skipped: no numeric NetSuite Customer ID.',
              });
              continue;
            }

            if (operation === 'signCustomerSCF' && !cData.commRegId) {
              childResults.push({
                id: cDoc.id,
                companyName: cData.companyName || cDoc.id,
                success: false,
                message: 'Skipped: child lead has no commRegId.',
              });
              continue;
            }

            const cRes = await reprocessNetSuite1900({
              operation,
              customerId: String(cNsId),
              contactId: manualContactId,
              salesRecordId: String(cData.salesRecordInternalId || ''),
              salesRepId,
              accountManagerId: salesRepId,
              accountManagerName,
              userEmail: user?.email || userProfile?.email || undefined,
              commDate,
              createShipMateAccount,
              services: mappedSelectedServices,
              comRegId: String(cData.commRegId || ''),
              triggerScript2514OnScfSign: operation === 'signCustomerSCF' && triggerScript2514,
            });

            if (cRes.success && updateCommRegOnSuccess && cRes.commRegId && cRes.dynamicScfUrl) {
              await updateLeadCommReg(cDoc.id, cRes.commRegId, cRes.dynamicScfUrl).catch(() => {});
            }

            childResults.push({
              id: cDoc.id,
              companyName: cData.companyName || cDoc.id,
              success: cRes.success,
              message: cRes.message,
            });
          }
        } catch (childErr: any) {
          console.error('[Reprocess1900] Error reprocessing LPO children:', childErr);
        }
      }

      if (logTimelineActivity) {
        const actor = userProfile?.displayName || user?.displayName || user?.email || 'Admin';
        await logActivity(lead.id, {
          type: 'Update',
          notes: `Admin reprocessed NetSuite API 1900 (${operation}) — ${res.success ? 'Success' : 'Failed'}: ${res.message}${
            res.commRegId ? ` | commRegId: ${res.commRegId}` : ''
          }`,
          author: actor,
        }).catch((err) => console.warn('[Reprocess1900] Failed to log activity:', err));
      }

      setResult({
        success: res.success,
        statusCode: res.statusCode,
        message: res.message,
        commRegId: res.commRegId,
        dynamicScfUrl: res.dynamicScfUrl,
        rawResponse: res.rawResponse,
        childResults: childResults.length > 0 ? childResults : undefined,
      });

      if (res.success) {
        toast({
          title: 'NetSuite API 1900 Reprocessed',
          description: res.message,
        });
        onSuccess?.();
      } else {
        toast({
          variant: 'destructive',
          title: 'NetSuite API 1900 Error',
          description: res.message,
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Unexpected error calling NetSuite API 1900.';
      setResult({ success: false, message: msg });
      toast({
        variant: 'destructive',
        title: 'Reprocess Failed',
        description: msg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <RefreshCw className="h-5 w-5 text-[#095c7b]" />
            Reprocess Quote / Sign Up (NetSuite API 1900)
          </DialogTitle>
          <DialogDescription>
            Recall NetSuite Scriptlet 1900 for <strong>{lead.companyName}</strong> ({lead.id}). Review or override
            parameters below before sending.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Operation Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              API 1900 Operation
            </Label>
            <Select value={operation} onValueChange={(v) => setOperation(v as NetSuite1900Operation)}>
              <SelectTrigger className="bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="quoteCustomer">quoteCustomer — Reprocess Quote</SelectItem>
                <SelectItem value="signCustomer">signCustomer — Reprocess Sign Up</SelectItem>
                <SelectItem value="signCustomerSCF">signCustomerSCF — Reprocess SCF Acceptance</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {operation === 'signCustomerSCF' ? (
            <div className="space-y-3 rounded-lg border border-slate-200 p-3 bg-slate-50/50">
              <div className="space-y-1.5">
                <Label htmlFor="ns1900-comreg">Commencement Register ID (comRegId)</Label>
                <Input
                  id="ns1900-comreg"
                  value={comRegId}
                  onChange={(e) => setComRegId(e.target.value)}
                  placeholder="e.g. 123456"
                  className="bg-white"
                />
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="ns1900-script2514"
                  checked={triggerScript2514}
                  onCheckedChange={(checked) => setTriggerScript2514(Boolean(checked))}
                />
                <Label htmlFor="ns1900-script2514" className="text-xs text-slate-700 cursor-pointer">
                  Also trigger Scriptlet 2514 (Sign Up outcome) using Customer ID ({customerId || 'none'})
                </Label>
              </div>
            </div>
          ) : (
            <>
              {/* Identifiers Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="ns1900-customer-id">Customer ID (NetSuite Internal ID)</Label>
                    {!isCustomerIdNumeric && (
                      <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 bg-amber-50">
                        Non-numeric
                      </Badge>
                    )}
                  </div>
                  <Input
                    id="ns1900-customer-id"
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    placeholder="Numeric NetSuite Customer ID"
                    className="bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ns1900-sales-record">Sales Record ID</Label>
                  <Input
                    id="ns1900-sales-record"
                    value={salesRecordId}
                    onChange={(e) => setSalesRecordId(e.target.value)}
                    placeholder="Optional salesRecordInternalId"
                    className="bg-white"
                  />
                </div>
              </div>

              {/* Contact Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Select Contact</Label>
                  <Select value={selectedContactId} onValueChange={handleContactSelect}>
                    <SelectTrigger className="bg-white">
                      <SelectValue placeholder="Choose contact..." />
                    </SelectTrigger>
                    <SelectContent>
                      {contacts.map((c) => {
                        const nsId =
                          (c as any).netsuiteId || (c as any).internalid || (c as any).internalId || '';
                        return (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name} {nsId ? `(#${nsId})` : '(no NS ID)'}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="ns1900-contact-id">Numeric Contact ID</Label>
                    {manualContactId && !isContactIdNumeric && (
                      <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 bg-amber-50">
                        Must be numeric
                      </Badge>
                    )}
                  </div>
                  <Input
                    id="ns1900-contact-id"
                    value={manualContactId}
                    onChange={(e) => setManualContactId(e.target.value)}
                    placeholder="Numeric NetSuite Contact ID"
                    className="bg-white"
                  />
                </div>
              </div>

              {/* Account Manager & Commencement Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ns1900-am-name">Account Manager</Label>
                  <Input
                    id="ns1900-am-name"
                    value={accountManagerName}
                    onChange={(e) => handleAccountManagerChange(e.target.value)}
                    placeholder="Account Manager Name"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ns1900-rep-id">Sales Rep ID</Label>
                  <Input
                    id="ns1900-rep-id"
                    value={salesRepId}
                    onChange={(e) => setSalesRepId(e.target.value)}
                    placeholder="NetSuite Rep ID"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ns1900-comm-date">Commencement Date (DD/MM/YYYY)</Label>
                  <Input
                    id="ns1900-comm-date"
                    value={commDate}
                    onChange={(e) => setCommDate(e.target.value)}
                    placeholder="DD/MM/YYYY"
                    className="bg-white"
                  />
                </div>
              </div>

              {/* ShipMate toggle */}
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="ns1900-shipmate"
                  checked={createShipMateAccount}
                  onCheckedChange={(checked) => setCreateShipMateAccount(Boolean(checked))}
                />
                <Label htmlFor="ns1900-shipmate" className="text-sm text-slate-700 cursor-pointer">
                  Include <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">createShipMateAccount: true</code>
                </Label>
              </div>

              {/* Services Selection */}
              <div className="space-y-2 rounded-lg border border-slate-200 p-3 bg-slate-50/60">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Services to Send ({mappedSelectedServices.length} / {serviceRows.length})
                  </Label>
                  {serviceRows.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-xs"
                      onClick={() => {
                        const allSelected = serviceRows.every((r) => r.selected);
                        setServiceRows((prev) => prev.map((r) => ({ ...r, selected: !allSelected })));
                      }}
                    >
                      {serviceRows.every((r) => r.selected) ? 'Deselect All' : 'Select All'}
                    </Button>
                  )}
                </div>

                {serviceRows.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No saved services found on this record or SCF. API 1900 will receive an empty services array.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {serviceRows.map((row, idx) => {
                      const resolved = resolveNetSuiteServiceItem(row.raw, catalogServices);
                      return (
                        <label
                          key={row.key}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Checkbox
                              checked={row.selected}
                              onCheckedChange={(checked) => {
                                setServiceRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, selected: Boolean(checked) } : r))
                                );
                              }}
                            />
                            <span className="font-medium text-slate-800 truncate">{resolved.name}</span>
                            {!resolved.id && (
                              <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700">
                                No Catalog ID
                              </Badge>
                            )}
                          </div>
                          <span className="text-slate-500 shrink-0">
                            ${resolved.price} · freq: {resolved.freq}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Post-call Options */}
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 bg-white">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="ns1900-update-commreg"
                checked={updateCommRegOnSuccess}
                onCheckedChange={(checked) => setUpdateCommRegOnSuccess(Boolean(checked))}
              />
              <Label htmlFor="ns1900-update-commreg" className="text-xs text-slate-700 cursor-pointer">
                Update <code className="bg-slate-100 px-1 rounded">commRegId</code> &amp;{' '}
                <code className="bg-slate-100 px-1 rounded">dynamicScfUrl</code> on record if returned
              </Label>
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id="ns1900-log-activity"
                checked={logTimelineActivity}
                onCheckedChange={(checked) => setLogTimelineActivity(Boolean(checked))}
              />
              <Label htmlFor="ns1900-log-activity" className="text-xs text-slate-700 cursor-pointer">
                Log audit activity entry on Lead / Company timeline
              </Label>
            </div>
            {isLpoParent && (
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="ns1900-lpo-children"
                  checked={includeLpoChildren}
                  onCheckedChange={(checked) => setIncludeLpoChildren(Boolean(checked))}
                />
                <Label htmlFor="ns1900-lpo-children" className="text-xs text-slate-700 cursor-pointer">
                  Also reprocess synced LPO child leads
                </Label>
              </div>
            )}
          </div>

          {!isCustomerIdNumeric && operation !== 'signCustomerSCF' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Customer ID <strong>{customerId || '(empty)'}</strong> is not numeric. NetSuite API 1900 typically
                requires a numeric NetSuite Internal ID.
              </span>
            </div>
          )}

          {/* Live JSON Payload Preview */}
          <Collapsible open={showJsonPreview} onOpenChange={setShowJsonPreview}>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="w-full justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <Code2 className="h-3.5 w-3.5 text-slate-500" />
                  Preview NetSuite API 1900 JSON Payload (requestData)
                </span>
                {showJsonPreview ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              <pre className="rounded-md bg-slate-950 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-48">
                {JSON.stringify(previewRequestData, null, 2)}
              </pre>
            </CollapsibleContent>
          </Collapsible>

          {/* Execution Result Panel */}
          {result && (
            <div
              className={`rounded-lg border p-3 text-xs space-y-2 ${
                result.success
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {result.success ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                )}
                <span>
                  {result.message}
                  {result.statusCode ? ` (HTTP ${result.statusCode})` : ''}
                </span>
              </div>
              {result.commRegId && (
                <div>
                  <strong>commRegId:</strong> {result.commRegId}
                </div>
              )}
              {result.dynamicScfUrl && (
                <div className="truncate">
                  <strong>dynamicScfUrl:</strong>{' '}
                  <a
                    href={result.dynamicScfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {result.dynamicScfUrl}
                  </a>
                </div>
              )}
              {result.childResults && result.childResults.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-current/15">
                  <div className="font-semibold">LPO Child Leads ({result.childResults.length}):</div>
                  {result.childResults.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{c.companyName}</span>
                      <span>{c.success ? 'Success' : c.message}</span>
                    </div>
                  ))}
                </div>
              )}
              {result.rawResponse !== undefined && (
                <pre className="rounded bg-white/80 text-slate-800 p-2 text-[11px] overflow-x-auto max-h-32 border border-current/10">
                  {typeof result.rawResponse === 'string'
                    ? result.rawResponse
                    : JSON.stringify(result.rawResponse, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Close
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="bg-[#095c7b] hover:bg-[#074860] text-white"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Calling API 1900...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Recall NetSuite API 1900
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
