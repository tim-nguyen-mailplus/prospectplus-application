"use client";
import { authFetch } from '@/lib/auth-fetch';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { doc, getDoc, getDocs, collection, updateDoc, query, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { firestore, storage } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useExistingServices } from '@/hooks/use-existing-services';
import { LossReasonPicker } from '@/components/loss-reason-picker';
import { ServiceSelectionDialog } from '@/components/service-selection-dialog';
import { CsRequestCommsPanel } from '@/components/customer-success/cs-request-comms-panel';
import {
  ServiceScheduleEditor,
  normalizeServiceSelections,
} from '@/components/customer-success/service-schedule-editor';
import { getMergedCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import { buildFranchiseeOutcomeEmailContent } from '@/lib/cancellation-franchisee-email-template';
import { CLEAR_CANCELLATION_FIELDS } from '@/lib/scheduled-cancellation-helper';
import { deactivateLocalMileAccessForLead } from '@/services/localmile-deactivation';
import { deactivateMailPlusCustomerForLead } from '@/services/mailplus-customer-deactivation';
import { logActivity } from '@/services/firebase';
import { uploadAndAcceptManualScfAction } from '@/app/scf/[scfId]/actions';
import { calculateMonthlyValue } from '@/lib/mrr';
import { formatMultiCustomerLabel } from '@/lib/accounts-enquiry-helper';
import type { CsOutreachEntry } from '@/lib/cs-request-comms-server';
import {
  CSRequest,
  Lead,
  RETENTION_STRATEGIES,
  RetentionStrategy,
  ServiceSelection,
} from '@/lib/types';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  ExternalLink,
  FileCheck,
  Loader2,
  Mail,
  Network,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  UploadCloud,
  UserCheck,
  UserMinus,
  Wrench,
  X,
  Zap,
} from 'lucide-react';

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

function calculateTotalMRR(services: ServiceSelection[]): number {
  return calculateMonthlyValue({ services, customerStatus: 'Won' }, true);
}

function normalizeInitialServices(services: any[]): ServiceSelection[] {
  return normalizeServiceSelections(services);
}

type WorkspaceCSRequest = CSRequest & {
  _sourceCollection?: 'cs_requests' | 'cancellations';
  sourceEnquiryId?: string;
  outreachHistory?: CsOutreachEntry[];
  newFuelSurchargeRate?: number;
  source?: string;
};

export function CsRequestDetailWorkspace({ requestId }: { requestId: string }) {
  const router = useRouter();
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reqDoc, setReqDoc] = useState<WorkspaceCSRequest | null>(null);
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [currentFuelSurchargeLabel, setCurrentFuelSurchargeLabel] = useState<string | null>(null);
  const [companyAddress, setCompanyAddress] = useState<string>('');
  const [outreachHistory, setOutreachHistory] = useState<CsOutreachEntry[]>([]);

  // Processing state
  const [submitting, setSubmitting] = useState(false);
  const [isCancellingFromServiceChange, setIsCancellingFromServiceChange] = useState(false);
  const [processMode, setProcessMode] = useState<'save' | 'cancel' | 'no_change'>('save');

  // Service Change state
  const [editServices, setEditServices] = useState<ServiceSelection[]>([]);
  const [serviceEffectiveDate, setServiceEffectiveDate] = useState('');
  const [serviceChangeNotes, setServiceChangeNotes] = useState('');
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState('');
  const [customServiceName, setCustomServiceName] = useState('');
  const [isAddingCustomService, setIsAddingCustomService] = useState(false);
  const { services: existingServices } = useExistingServices();

  const serviceAddOptions = useMemo(() => {
    return [
      ...existingServices.map((s) => ({
        value: s.name,
        label: s.name,
        sublabel: s.description,
      })),
      {
        value: '__custom__',
        label: 'Custom Service...',
        sublabel: 'Enter a custom name',
      },
    ];
  }, [existingServices]);

  // Cancellation / Save state
  const [selectedCancellationType, setSelectedCancellationType] = useState('Customer');

  // AM Escalation state
  const [amModalOpen, setAmModalOpen] = useState(false);
  const [amUsers, setAmUsers] = useState<Array<{ uid: string; displayName: string; email: string }>>([]);
  const [selectedAmEmail, setSelectedAmEmail] = useState('');
  const [amReasons, setAmReasons] = useState<string[]>(['Rate / Pricing Negotiation']);
  const [amNotes, setAmNotes] = useState('');
  const [escalatingToAm, setEscalatingToAm] = useState(false);
  const [cancelSaveStrategy, setCancelSaveStrategy] = useState<RetentionStrategy>('Keep Existing Services & Pricing');
  const [cancelSavedDate, setCancelSavedDate] = useState('');
  const [processCommission, setProcessCommission] = useState(true);
  const [newFuelSurchargeRate, setNewFuelSurchargeRate] = useState('');
  const [cancelNotes, setCancelNotes] = useState('');
  const [trueCancellationDate, setTrueCancellationDate] = useState('');
  const [selectedThemeId, setSelectedThemeId] = useState('');
  const [selectedWhyId, setSelectedWhyId] = useState('');
  const [selectedReasonId, setSelectedReasonId] = useState('');

  // Retention Acceptance state
  const [retentionAcceptanceMode, setRetentionAcceptanceMode] = useState<'offline_upload' | 'electronic_scf'>('offline_upload');
  const [retentionAcceptanceType, setRetentionAcceptanceType] = useState<'email_acceptance' | 'manual_scf'>('email_acceptance');
  const [acceptanceFile, setAcceptanceFile] = useState<File | null>(null);
  const [retentionSignerName, setRetentionSignerName] = useState('');
  const [retentionSignerEmail, setRetentionSignerEmail] = useState('');
  const [retentionAcceptedDate, setRetentionAcceptedDate] = useState('');
  const [retentionEffectiveDate, setRetentionEffectiveDate] = useState('');
  const [retentionExcerptNotes, setRetentionExcerptNotes] = useState('');
  const [complianceAffirmed, setComplianceAffirmed] = useState(false);
  const [proofAttachments, setProofAttachments] = useState<Array<{ name: string; url: string; size?: number; type?: string; uploadedAt?: string }>>([]);
  const [uploadingRequestAttachments, setUploadingRequestAttachments] = useState(false);

  // Franchisee Notification Email state
  const [sendNotificationEmail, setSendNotificationEmail] = useState(true);
  const [showOutcomeEmailPreview, setShowOutcomeEmailPreview] = useState(true);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au');
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [recipientSuggestions, setRecipientSuggestions] = useState<{
    franchiseeEmail?: string;
    franchiseeName?: string;
    contactEmail?: string;
    contactName?: string;
  }>({});

  const handleAddEmail = (target: 'to' | 'cc', email?: string) => {
    if (!email) return;
    const setter = target === 'to' ? setEmailTo : setEmailCc;
    setter((prev) => {
      const existing = prev
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean);
      if (existing.some((e) => e.toLowerCase() === email.trim().toLowerCase())) return prev;
      return [...existing, email.trim()].join(', ');
    });
  };

  // Resell Dialog
  const [fullLeadForResell, setFullLeadForResell] = useState<Lead | null>(null);
  const [isResellDialogOpen, setIsResellDialogOpen] = useState(false);
  const [loadingResellLead, setLoadingResellLead] = useState(false);
  const [multiCustomerChildCount, setMultiCustomerChildCount] = useState<number>(0);

  const loadWorkspaceData = useCallback(async () => {
    if (!requestId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [csSnap, themesSnap] = await Promise.all([
        getDoc(doc(firestore, 'cs_requests', requestId)),
        getDocs(collection(firestore, 'cancellation_hierarchy')).catch(() => null),
      ]);

      let resolvedSnap = csSnap;
      let sourceCol: 'cs_requests' | 'cancellations' = 'cs_requests';
      if (!resolvedSnap.exists()) {
        const cancelSnap = await getDoc(doc(firestore, 'cancellations', requestId));
        if (cancelSnap.exists()) {
          resolvedSnap = cancelSnap;
          sourceCol = 'cancellations';
        }
      }

      if (!resolvedSnap.exists()) {
        setLoadError('CS Request not found.');
        setLoading(false);
        return;
      }

      const raw = resolvedSnap.data() as any;
      const item: WorkspaceCSRequest = {
        id: resolvedSnap.id,
        ...raw,
        requestType: raw.requestType || 'cancellation',
        _sourceCollection: sourceCol,
      };

      const targetCustomerId = String(item.leadId || item.prospectPlusId || '').trim();
      if (targetCustomerId) {
        try {
          const ctxRes = await fetch(
            `/api/accounts-enquiries/customer-context?leadId=${encodeURIComponent(targetCustomerId)}`
          );
          if (ctxRes.ok) {
            const ctxData = await ctxRes.json();
            if (ctxData?.success) {
              if (ctxData.isMultiCustomer) {
                item.isMultiCustomer = true;
                item.multiCustomerRole = ctxData.multiCustomerRole;
                item.parentCompanyId = ctxData.parentCompanyId;
                item.parentCompanyName = ctxData.parentCompanyName;
              } else {
                item.isMultiCustomer = false;
                item.multiCustomerRole = undefined;
                item.parentCompanyId = undefined;
                item.parentCompanyName = undefined;
              }
              setMultiCustomerChildCount(typeof ctxData.childCount === 'number' ? ctxData.childCount : 0);
            }
          }
        } catch {
          // Non-fatal
        }
      }

      setReqDoc(item);
      setOutreachHistory(Array.isArray(raw.outreachHistory) ? raw.outreachHistory : []);
      setProofAttachments(Array.isArray(raw.attachments) ? raw.attachments : []);

      const themesList = themesSnap ? themesSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
      setCancellationThemes(themesList);

      const todayStr = new Date().toISOString().substring(0, 10);
      setEditServices(normalizeInitialServices(item.requestedServices || item.originalServices || []));
      setServiceChangeNotes(item.notes || '');
      setServiceEffectiveDate(item.effectiveDate || item.requestedDate?.substring(0, 10) || todayStr);
      setSelectedCancellationType(item.cancellationType || 'Customer');
      setProcessCommission(
        item.requestType === 'change_of_service'
          ? Boolean(item.processCommission ?? item.isEligibleForCommission ?? false)
          : item.processCommission ?? item.isEligibleForCommission ?? item.isReductionTurnedCancellation ?? true
      );
      setCancelSaveStrategy((item.saveStrategy as RetentionStrategy) || 'Keep Existing Services & Pricing');
      setCancelSavedDate(item.savedDate || todayStr);
      setTrueCancellationDate(
        item.trueServiceCancellationDate?.substring(0, 10) ||
          item.cancellationDate?.substring(0, 10) ||
          todayStr
      );
      setCancelNotes(item.notes || '');
      setNewFuelSurchargeRate(
        item.newFuelSurchargeRate !== undefined && item.newFuelSurchargeRate !== null
          ? String(item.newFuelSurchargeRate)
          : ''
      );
      setRetentionAcceptedDate(todayStr);
      setRetentionEffectiveDate(todayStr);
      setRetentionSignerName(item.contactName || '');
      setRetentionSignerEmail(item.contactEmail || '');
      setEmailTo(item.contactEmail || '');

      const merged = getMergedCancellationHierarchy(themesList);
      const tObj = merged.find(
        (t: any) => String(t.id) === String(item.cancellationThemeId) || t.name === item.cancellationTheme
      );
      if (tObj) {
        setSelectedThemeId(String(tObj.id));
        const wObj = tObj.whys?.find(
          (w: any) => String(w.id) === String(item.cancellationWhyId) || w.name === (item as any).cancellationWhy
        );
        if (wObj) {
          setSelectedWhyId(String(wObj.id));
          const rObj = wObj.reasons?.find(
            (r: any) => String(r.id) === String(item.cancellationReasonId) || r.name === item.cancellationReason
          );
          if (rObj) setSelectedReasonId(String(rObj.id));
        }
      }

      if (item.leadId) {
        getDoc(doc(firestore, 'companies', item.leadId))
          .then(async (compSnap) => {
            const snap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', item.leadId));
            if (snap.exists()) {
              const data = snap.data();
              if (
                (!item.requestedServices || item.requestedServices.length === 0) &&
                (!item.originalServices || item.originalServices.length === 0) &&
                Array.isArray(data.services) &&
                data.services.length > 0
              ) {
                setEditServices(normalizeInitialServices(data.services));
              }
              const rawVal = data.serviceFuelSurchargeValue;
              const flag = data.serviceFuelSurcharge;
              if (flag === 'No' || rawVal === 0 || rawVal === '0') {
                setCurrentFuelSurchargeLabel('0% (Exempt)');
              } else if (rawVal !== undefined && rawVal !== null && rawVal !== '' && !Number.isNaN(Number(rawVal))) {
                setCurrentFuelSurchargeLabel(`${Number(rawVal)}%`);
              } else if (flag === 'Yes') {
                setCurrentFuelSurchargeLabel('Standard');
              }
              const addrParts = [data.address, data.suburb, data.state, data.postcode].filter(Boolean);
              if (addrParts.length > 0) {
                setCompanyAddress(addrParts.join(', '));
              }
            }
          })
          .catch(() => {});

        setLoadingRecipients(true);
        fetch(`/api/cs-requests?action=recipients&leadId=${encodeURIComponent(item.leadId)}`)
          .then((res) => res.json())
          .then((data) => {
            if (data?.success) {
              setRecipientSuggestions({
                franchiseeEmail: data.franchiseeEmail,
                franchiseeName: data.franchiseeName,
                contactEmail: data.contactEmail || item.contactEmail,
                contactName: data.contactName || item.contactName,
              });
              if (data.franchiseeEmail) setEmailTo(data.franchiseeEmail);
              if (data.defaultCc) setEmailCc(data.defaultCc);
              if (data.contactName && !item.contactName) setRetentionSignerName(data.contactName);
              if (data.contactEmail && !item.contactEmail) setRetentionSignerEmail(data.contactEmail);
            }
          })
          .catch(() => {})
          .finally(() => setLoadingRecipients(false));
      }
    } catch (err: any) {
      console.error('[CsRequestDetailWorkspace] Error loading request:', err);
      setLoadError(err?.message || 'Failed to load CS request.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const parseOptionalFuelSurchargeRate = (): { valid: boolean; rate?: number } => {
    const trimmed = newFuelSurchargeRate.trim();
    if (trimmed === '') return { valid: true, rate: undefined };
    const numericRate = Number(trimmed);
    if (Number.isNaN(numericRate) || numericRate < 0 || numericRate > 100) {
      toast({
        variant: 'destructive',
        title: 'Invalid Fuel Surcharge Rate',
        description: 'Please enter a valid percentage between 0 and 100.',
      });
      return { valid: false };
    }
    return { valid: true, rate: numericRate };
  };

  const applyFuelSurchargeAndNotifyIt = async (params: {
    rate: number;
    effectiveDate: string;
    requestType: 'cancellation' | 'change_of_service';
    saveStrategy?: string;
    notes?: string;
    userDisplayName: string;
  }) => {
    if (!reqDoc) return;
    try {
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/cs-requests/apply-fuel-surcharge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          leadId: reqDoc.leadId,
          csRequestId: reqDoc.id,
          requestType: params.requestType,
          newFuelSurchargeRate: params.rate,
          effectiveDate: params.effectiveDate,
          reason: params.notes || params.saveStrategy,
          actorName: params.userDisplayName,
          actorEmail: userProfile?.email || '',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast({
          title: 'Fuel Surcharge Sync Warning',
          description: `Request processed, but updating ProspectPlus/NetSuite failed: ${data?.error || 'Unknown error'}`,
          variant: 'destructive',
        });
      }
    } catch (err) {
      console.error('[CsRequestDetailWorkspace] Fuel surcharge apply error:', err);
    }

    authFetch('/api/notifications/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'cs_fuel_surcharge_update_it',
        payload: {
          leadId: reqDoc.leadId,
          companyName: reqDoc.companyName,
          newFuelSurchargeRate: params.rate,
          effectiveDate: params.effectiveDate,
          requestType: params.requestType,
          saveStrategy: params.saveStrategy,
          confirmedByName: params.userDisplayName,
          confirmedByEmail: userProfile?.email || '',
          notes: params.notes,
        },
      }),
    }).catch(() => {});
  };

  const syncMirroredCancellation = async (payload: Record<string, any>) => {
    if (!reqDoc?.leadId) return;
    try {
      const q = query(collection(firestore, 'cancellations'), where('leadId', '==', reqDoc.leadId));
      const snap = await getDocs(q);
      await Promise.all(snap.docs.map((d) => updateDoc(d.ref, payload).catch(() => {})));
    } catch {}
  };

  const persistRequestAttachments = async (
    updatedAttachments: Array<{ name: string; url: string; size?: number; type?: string; uploadedAt?: string }>
  ) => {
    if (!reqDoc) return;
    await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), {
      attachments: updatedAttachments,
      updatedAt: new Date().toISOString(),
    });

    if (reqDoc.requestType === 'cancellation') {
      await syncMirroredCancellation({ attachments: updatedAttachments });
    }

    if (reqDoc.leadId) {
      for (const colName of ['companies', 'leads'] as const) {
        const refDoc = doc(firestore, colName, reqDoc.leadId);
        const snap = await getDoc(refDoc).catch(() => null);
        if (snap?.exists()) {
          await updateDoc(refDoc, { attachments: updatedAttachments }).catch(() => {});
        }
      }
    }

    setProofAttachments(updatedAttachments);
    setReqDoc((prev) => (prev ? { ...prev, attachments: updatedAttachments } : prev));
  };

  const handleRequestAttachmentsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !reqDoc) return;

    setUploadingRequestAttachments(true);
    try {
      const uploadedList = [...proofAttachments];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        let fileUrl = '';

        try {
          const storageRef = ref(storage, `cs_requests/${reqDoc.leadId || reqDoc.id || 'general'}/${Date.now()}_${file.name}`);
          await uploadBytes(storageRef, file);
          fileUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          console.warn('[Request Attachment Upload] Firebase Storage fallback to Base64:', storageErr);
          fileUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }

        uploadedList.push({
          name: file.name,
          url: fileUrl,
          size: file.size,
          type: file.type,
          uploadedAt: new Date().toISOString(),
        });
      }

      await persistRequestAttachments(uploadedList);
      toast({
        title: 'Attachments Uploaded',
        description: `${files.length} file(s) added to this request.`,
      });
    } catch (err: any) {
      console.error('Error uploading request attachments:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Failed to upload attachments.',
      });
    } finally {
      setUploadingRequestAttachments(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveRequestAttachment = async (index: number) => {
    if (!reqDoc) return;
    const updatedList = proofAttachments.filter((_, i) => i !== index);
    try {
      await persistRequestAttachments(updatedList);
      toast({
        title: 'Attachment Removed',
        description: 'The attachment has been removed from this request.',
      });
    } catch (err: any) {
      console.error('Error removing request attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err?.message || 'Failed to remove attachment.',
      });
    }
  };

  const handleOpenResellDialog = async () => {
    if (!reqDoc?.leadId) return;
    setLoadingResellLead(true);
    try {
      const compSnap = await getDoc(doc(firestore, 'companies', reqDoc.leadId));
      const leadSnap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', reqDoc.leadId));
      if (leadSnap.exists()) {
        setFullLeadForResell({ id: leadSnap.id, ...leadSnap.data() } as Lead);
        setIsResellDialogOpen(true);
      } else {
        toast({ variant: 'destructive', title: 'Customer Not Found', description: 'Could not locate customer record.' });
      }
    } finally {
      setLoadingResellLead(false);
    }
  };

  const handleResellSuccess = async () => {
    if (!reqDoc) return;
    const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
    const processedAt = new Date().toISOString();
    const parsedFuel = parseOptionalFuelSurchargeRate();
    const rate = parsedFuel.valid ? parsedFuel.rate : undefined;

    await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), {
      status: 'Saved',
      saveStrategy: cancelSaveStrategy,
      ...(rate !== undefined ? { newFuelSurchargeRate: rate } : {}),
      notes: cancelNotes || 'Resell / Quote issued to customer',
      processedBy: userDisplayName,
      processedAt,
      updatedAt: processedAt,
    }).catch(() => {});

    if (rate !== undefined) {
      authFetch('/api/accounts-enquiries/sync-cs-outcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: reqDoc.leadId,
          csRequestDocId: reqDoc.id,
          outcome: 'saved',
          actor: userDisplayName,
          notes: cancelNotes || undefined,
          finalSurchargeRate: rate,
        }),
      }).catch(() => {});

      await applyFuelSurchargeAndNotifyIt({
        rate,
        effectiveDate: retentionEffectiveDate || cancelSavedDate || processedAt.substring(0, 10),
        requestType: 'cancellation',
        saveStrategy: cancelSaveStrategy,
        notes: cancelNotes || undefined,
        userDisplayName,
      });
    }

    toast({ title: 'Resell Quote Sent', description: `${reqDoc.companyName} marked as Saved.` });
    setIsResellDialogOpen(false);
    router.push('/customer-success/requests');
  };

  const handleProcessServiceChange = async (actionStatus: 'Service Change Processed' | 'Cancelled') => {
    if (!reqDoc) return;
    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const processedAt = new Date().toISOString();
      const todayStr = processedAt.substring(0, 10);
      const targetEffectiveDate = (serviceEffectiveDate || reqDoc.effectiveDate || todayStr).trim();
      const isFutureDated = targetEffectiveDate > todayStr;

      if (actionStatus === 'Service Change Processed') {
        const parsedFuel = parseOptionalFuelSurchargeRate();
        if (!parsedFuel.valid) {
          setSubmitting(false);
          return;
        }
        const parsedFuelRate = parsedFuel.rate;

        const compRef = doc(firestore, 'companies', reqDoc.leadId);
        const leadRef = doc(firestore, 'leads', reqDoc.leadId);
        const [compSnap, leadSnap] = await Promise.all([getDoc(compRef), getDoc(leadRef)]);
        const existingData = compSnap.exists() ? compSnap.data() : leadSnap.exists() ? leadSnap.data() : null;
        const originalServices = reqDoc.originalServices || existingData?.services || [];
        const baselineMRR = reqDoc.originalMRR ?? calculateTotalMRR(originalServices);
        const calculatedNewMRR = calculateTotalMRR(editServices);
        const calculatedDelta = Math.round((calculatedNewMRR - baselineMRR) * 100) / 100;

        if (isFutureDated) {
          const updates = {
            scheduledServiceChange: {
              services: editServices,
              monthlyValue: calculatedNewMRR,
              mrr: calculatedNewMRR,
              effectiveDate: targetEffectiveDate,
              requestedAt: processedAt,
              processedBy: userDisplayName,
              notes: serviceChangeNotes,
              mrrDelta: calculatedDelta,
              originalMRR: baselineMRR,
            },
            serviceChangeRequested: false,
            customerStatus: 'Won',
            updatedAt: processedAt,
          };
          if (compSnap.exists()) await updateDoc(compRef, updates);
          if (leadSnap.exists()) await updateDoc(leadRef, updates);
        } else {
          const prevHistory = existingData?.serviceHistory || [];
          const updates = {
            services: editServices,
            monthlyValue: calculatedNewMRR,
            mrr: calculatedNewMRR,
            estimatedMrr: calculatedNewMRR,
            serviceChangeRequested: false,
            scheduledServiceChange: null,
            lastServiceChangeDate: processedAt,
            customerStatus: 'Won',
            serviceHistory: [
              {
                services: originalServices,
                replacedAt: processedAt,
                replacedBy: userDisplayName,
                reason: serviceChangeNotes || 'Change of Service completed in CS Requests',
                source: 'Direct Staff Adjustment (No SF Sent)',
                previousMRR: baselineMRR,
                newMRR: calculatedNewMRR,
                mrrDelta: calculatedDelta,
                effectiveDate: targetEffectiveDate,
              },
              ...prevHistory,
            ],
            updatedAt: processedAt,
          };
          if (compSnap.exists()) await updateDoc(compRef, updates);
          if (leadSnap.exists()) await updateDoc(leadRef, updates);
        }

        await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), {
          status: 'Service Change Processed',
          cancellationType: selectedCancellationType,
          processCommission,
          isEligibleForCommission: processCommission,
          updatedServices: editServices,
          originalMRR: baselineMRR,
          newMRR: calculatedNewMRR,
          savedMRR: calculatedNewMRR,
          mrrDelta: calculatedDelta,
          effectiveDate: targetEffectiveDate,
          isScheduledFuture: isFutureDated,
          ...(parsedFuelRate !== undefined ? { newFuelSurchargeRate: parsedFuelRate } : {}),
          notes: serviceChangeNotes,
          processedBy: userDisplayName,
          processedAt,
        });

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: reqDoc.leadId,
            csRequestDocId: reqDoc.id,
            outcome: 'service_change',
            actor: userDisplayName,
            previousMrr: baselineMRR,
            newMrr: calculatedNewMRR,
            serviceChangeSummary: `Effective ${targetEffectiveDate}: MRR $${baselineMRR.toFixed(2)} -> $${calculatedNewMRR.toFixed(2)}`,
            notes: serviceChangeNotes || undefined,
            ...(parsedFuelRate !== undefined ? { finalSurchargeRate: parsedFuelRate } : {}),
          }),
        }).catch(() => {});

        if (parsedFuelRate !== undefined) {
          await applyFuelSurchargeAndNotifyIt({
            rate: parsedFuelRate,
            effectiveDate: targetEffectiveDate,
            requestType: 'change_of_service',
            notes: serviceChangeNotes || undefined,
            userDisplayName,
          });
        }

        await logActivity(
          reqDoc.leadId,
          {
            type: 'Update',
            date: processedAt,
            notes: `Service Change Request processed by ${userDisplayName}. Effective: ${targetEffectiveDate}. MRR: $${baselineMRR.toFixed(2)} → $${calculatedNewMRR.toFixed(2)}.${parsedFuelRate !== undefined ? ` New Fuel Surcharge Rate: ${parsedFuelRate}%.` : ''}`,
            author: userDisplayName,
          },
          compSnap.exists() ? 'companies' : 'leads'
        );

        const sanitizedTo = emailTo.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        const sanitizedCc = emailCc.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        if (sendNotificationEmail && sanitizedTo) {
          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'service_change_outcome',
              payload: {
                outcome: 'Service Change',
                leadId: reqDoc.leadId,
                companyName: reqDoc.companyName,
                services: editServices,
                originalMRR: baselineMRR,
                newMRR: calculatedNewMRR,
                mrrDelta: calculatedDelta,
                serviceChangeNotes,
                effectiveDate: targetEffectiveDate,
                isFutureDated,
                processedBy: userDisplayName,
                processedByEmail: userProfile?.email || '',
                customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                customTo: sanitizedTo,
                customCc: sanitizedCc,
              },
            }),
          }).catch(() => {});
        }

        toast({
          title: isFutureDated ? 'Service Change Scheduled' : 'Service Change Processed',
          description: `Updated ${reqDoc.companyName}${parsedFuelRate !== undefined ? ` & fuel surcharge (${parsedFuelRate}%)` : ''}.`,
        });
      } else {
        await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), {
          status: 'Cancelled',
          notes: serviceChangeNotes,
          processedBy: userDisplayName,
          processedAt,
        });
        toast({ title: 'Request Dismissed', description: 'Service change request marked as cancelled.' });
      }

      router.push('/customer-success/requests');
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err?.message || 'Failed to process service change.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseNoChange = async (notesText: string) => {
    if (!reqDoc) return;
    const trimmed = notesText.trim();
    if (!trimmed) {
      toast({
        variant: 'destructive',
        title: 'Resolution Notes Required',
        description: 'Enter notes explaining the enquiry answer / why no changes were needed.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const res = await authFetch('/api/cs-requests/close-no-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: reqDoc.id,
          sourceCollection: reqDoc._sourceCollection || 'cs_requests',
          leadId: reqDoc.leadId,
          notes: trimmed,
          actorName: userDisplayName,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to close request with no changes.');
      }
      toast({
        title: 'Request Closed (No Change)',
        description: `${reqDoc.companyName} logged as Enquiry Answered (No Change) in Account Enquiries & Cancellation reporting.`,
      });
      router.push('/customer-success/requests');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Failed to close request with no changes.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleProcessCancellation = async () => {
    if (!reqDoc) return;

    if (processMode === 'no_change') {
      await handleCloseNoChange(cancelNotes);
      return;
    }

    if (processMode === 'cancel' && (!selectedThemeId || !selectedWhyId || !selectedReasonId)) {
      toast({
        variant: 'destructive',
        title: 'Theme, Why & Reason Required',
        description: 'Select Theme, Category, and Reason to confirm cancellation.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'Customer Success Rep';
      const effectiveSavedDate = cancelSavedDate || new Date().toISOString().substring(0, 10);
      const processedAt = cancelSavedDate ? new Date(`${cancelSavedDate}T12:00:00`).toISOString() : new Date().toISOString();

      if (processMode === 'save') {
        const parsedFuel = parseOptionalFuelSurchargeRate();
        if (!parsedFuel.valid) {
          setSubmitting(false);
          return;
        }
        const parsedFuelRate = parsedFuel.rate;

        if (
          ['Change Frequency & Update Price', 'Keep Frequency & Update Price', 'Remove Specific Service Item'].includes(cancelSaveStrategy) &&
          retentionAcceptanceMode === 'electronic_scf'
        ) {
          setSubmitting(false);
          await handleOpenResellDialog();
          return;
        }

        const updatedAttachments = [...proofAttachments];
        let uploadedDocUrl = '';
        if (retentionAcceptanceMode === 'offline_upload') {
          if (!acceptanceFile || !retentionSignerName.trim() || !complianceAffirmed) {
            toast({
              variant: 'destructive',
              title: 'Verification Incomplete',
              description: 'Upload acceptance document, enter Confirmed By name, and affirm customer authorization.',
            });
            setSubmitting(false);
            return;
          }

          const cleanFileName = acceptanceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storageRef = ref(storage, `scf_documents/${reqDoc.leadId}_retention_${Date.now()}_${cleanFileName}`);
          await uploadBytes(storageRef, acceptanceFile);
          uploadedDocUrl = await getDownloadURL(storageRef);

          updatedAttachments.push({
            name: acceptanceFile.name,
            url: uploadedDocUrl,
            size: acceptanceFile.size,
            type: retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF',
            uploadedAt: processedAt,
          });

          await uploadAndAcceptManualScfAction({
            leadId: reqDoc.leadId,
            pdfUrl: uploadedDocUrl,
            pdfName: acceptanceFile.name,
            acceptedAt: retentionAcceptedDate ? new Date(`${retentionAcceptedDate}T12:00:00`).toISOString() : processedAt,
            signerName: retentionSignerName.trim(),
            signerEmail: retentionSignerEmail.trim(),
            uploaderName: userDisplayName,
            uploaderEmail: userProfile?.email || '',
            uploaderUid: userProfile?.uid || '',
            notes: retentionExcerptNotes || cancelNotes,
            acceptanceType: retentionAcceptanceType,
            services: editServices,
            effectiveDate: retentionEffectiveDate || effectiveSavedDate,
            retentionStrategy: cancelSaveStrategy,
            isRetention: true,
          }).catch(() => {});
        }

        const savePayload = {
          status: 'Saved',
          cancellationType: selectedCancellationType,
          processCommission,
          isEligibleForCommission: processCommission,
          isReductionTurnedCancellation: processCommission,
          saveStrategy: cancelSaveStrategy,
          savedDate: effectiveSavedDate,
          effectiveDate: retentionEffectiveDate || effectiveSavedDate,
          acceptanceMethod: retentionAcceptanceMode === 'offline_upload' ? retentionAcceptanceType : 'electronic_scf',
          updatedServices: editServices,
          ...(parsedFuelRate !== undefined ? { newFuelSurchargeRate: parsedFuelRate } : {}),
          notes: cancelNotes,
          attachments: updatedAttachments,
          processedBy: userDisplayName,
          processedAt,
        };

        await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), savePayload);
        await syncMirroredCancellation(savePayload);

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: reqDoc.leadId,
            csRequestDocId: reqDoc.id,
            outcome: 'saved',
            actor: userDisplayName,
            notes: cancelNotes || undefined,
            ...(parsedFuelRate !== undefined ? { finalSurchargeRate: parsedFuelRate } : {}),
          }),
        }).catch(() => {});

        const saveCompRef = doc(firestore, 'companies', reqDoc.leadId);
        const saveLeadRef = doc(firestore, 'leads', reqDoc.leadId);
        const [saveCompSnap, saveLeadSnap] = await Promise.all([getDoc(saveCompRef), getDoc(saveLeadRef)]);
        const saveUpdates: any = {
          ...CLEAR_CANCELLATION_FIELDS,
          services: editServices,
          serviceChangeRequested: false,
          customerStatus: 'Won',
          bucket: 'customer_success',
        };
        if (saveCompSnap.exists()) await updateDoc(saveCompRef, saveUpdates);
        if (saveLeadSnap.exists()) await updateDoc(saveLeadRef, saveUpdates);

        if (parsedFuelRate !== undefined) {
          await applyFuelSurchargeAndNotifyIt({
            rate: parsedFuelRate,
            effectiveDate: retentionEffectiveDate || effectiveSavedDate,
            requestType: 'cancellation',
            saveStrategy: cancelSaveStrategy,
            notes: cancelNotes || retentionExcerptNotes || undefined,
            userDisplayName,
          });
        }

        const sanitizedTo = emailTo.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        const sanitizedCc = emailCc.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        if (sendNotificationEmail && sanitizedTo) {
          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'franchisee_cancellation_outcome',
              payload: {
                outcome: 'Saved',
                leadId: reqDoc.leadId,
                companyName: reqDoc.companyName,
                saveStrategy: cancelSaveStrategy,
                savedDate: effectiveSavedDate,
                services: editServices,
                saveNotes: cancelNotes,
                processedBy: userDisplayName,
                processedByEmail: userProfile?.email || '',
                customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                customTo: sanitizedTo,
                customCc: sanitizedCc,
              },
            }),
          }).catch(() => {});
        }

        toast({
          title: 'Customer Saved',
          description: `${reqDoc.companyName} marked as Saved${parsedFuelRate !== undefined ? ` with ${parsedFuelRate}% fuel surcharge` : ''}.`,
        });
      } else {
        const activeThemes = getMergedCancellationHierarchy(cancellationThemes);
        const tObj = activeThemes.find((t: any) => String(t.id) === String(selectedThemeId));
        const wObj = tObj?.whys?.find((w: any) => String(w.id) === String(selectedWhyId));
        const rObj = wObj?.reasons?.find((r: any) => String(r.id) === String(selectedReasonId));
        const cancelPayload = {
          status: 'Cancelled',
          cancellationType: selectedCancellationType,
          trueServiceCancellationDate: trueCancellationDate,
          cancellationTheme: tObj?.name || reqDoc.cancellationTheme || '',
          cancellationThemeId: selectedThemeId,
          cancellationWhy: wObj?.name || '',
          cancellationWhyId: selectedWhyId,
          cancellationReason: rObj?.name || reqDoc.cancellationReason || 'Other',
          cancellationReasonId: selectedReasonId,
          notes: cancelNotes,
          processedBy: userDisplayName,
          processedAt,
        };
        await updateDoc(doc(firestore, reqDoc._sourceCollection || 'cs_requests', reqDoc.id), cancelPayload);
        await syncMirroredCancellation(cancelPayload);

        const todayYmd = new Date().toISOString().substring(0, 10);
        const isFutureCancel = trueCancellationDate > todayYmd;
        if (!isFutureCancel && reqDoc.leadId) {
          await Promise.allSettled([
            deactivateMailPlusCustomerForLead(reqDoc.leadId, undefined, userDisplayName, { deactivateStaff: true }),
            deactivateLocalMileAccessForLead(reqDoc.leadId, []),
          ]);
        }

        authFetch('/api/accounts-enquiries/sync-cs-outcome', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: reqDoc.leadId,
            csRequestDocId: reqDoc.id,
            outcome: 'cancelled',
            actor: userDisplayName,
            notes: cancelNotes || undefined,
          }),
        }).catch(() => {});

        const sanitizedTo = emailTo.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        const sanitizedCc = emailCc.split(',').map((e) => e.trim()).filter(Boolean).join(', ');
        if (sendNotificationEmail && sanitizedTo) {
          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'franchisee_cancellation_outcome',
              payload: {
                outcome: 'Cancelled',
                leadId: reqDoc.leadId,
                companyName: reqDoc.companyName,
                cancellationTheme: tObj?.name || reqDoc.cancellationTheme || '',
                cancellationWhy: wObj?.name || '',
                cancellationReason: rObj?.name || reqDoc.cancellationReason || 'Other',
                cancellationDate: trueCancellationDate,
                cancellationNotes: cancelNotes,
                processedBy: userDisplayName,
                processedByEmail: userProfile?.email || '',
                customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
                customTo: sanitizedTo,
                customCc: sanitizedCc,
              },
            }),
          }).catch(() => {});
        }

        toast({ title: 'Cancellation Processed', description: `${reqDoc.companyName} cancellation recorded.` });
      }

      router.push('/customer-success/requests');
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err?.message || 'Failed to process cancellation.' });
    } finally {
      setSubmitting(false);
    }
  };

  const isServiceChange = reqDoc?.requestType === 'change_of_service' && !isCancellingFromServiceChange;
  const originalMRR = reqDoc?.originalMRR ?? calculateTotalMRR(reqDoc?.originalServices || []);
  const newMRR = calculateTotalMRR(editServices);

  const outcomeEmailPreview = useMemo(() => {
    const companyName = reqDoc?.companyName || 'Customer';
    const todayStr = new Date().toISOString().substring(0, 10);
    const targetEffDate = (serviceEffectiveDate || reqDoc?.effectiveDate || todayStr).trim();
    const isFutureServiceChange = Boolean(isServiceChange && targetEffDate > todayStr);
    const activeThemes = getMergedCancellationHierarchy(cancellationThemes);
    const tObj = activeThemes.find((t: any) => String(t.id) === String(selectedThemeId));
    const wObj = tObj?.whys?.find((w: any) => String(w.id) === String(selectedWhyId));
    const rObj = wObj?.reasons?.find((r: any) => String(r.id) === String(selectedReasonId));
    const actorName = userProfile?.displayName || userProfile?.email || 'Customer Success Team';

    return buildFranchiseeOutcomeEmailContent({
      outcome: isServiceChange ? 'Service Change' : processMode === 'save' ? 'Saved' : 'Cancelled',
      leadId: reqDoc?.leadId || '',
      companyName,
      address: companyAddress || 'Address on file',
      greetingName: recipientSuggestions.franchiseeName || reqDoc?.franchisee || 'Valued Team',
      franchiseeName: reqDoc?.franchisee || recipientSuggestions.franchiseeName || 'Assigned Territory',
      saveStrategy: cancelSaveStrategy,
      savedDate: cancelSavedDate || todayStr,
      services: editServices,
      saveNotes: cancelNotes,
      effectiveDate: targetEffDate,
      isFutureDated: isFutureServiceChange,
      serviceChangeNotes,
      cancellationTheme: tObj?.name || reqDoc?.cancellationTheme || '',
      cancellationWhy: wObj?.name || '',
      cancellationReason: rObj?.name || reqDoc?.cancellationReason || 'Other',
      cancellationDate: trueCancellationDate || todayStr,
      trueServiceCancellationDate: trueCancellationDate || todayStr,
      cancellationNotes: cancelNotes,
      processedBy: actorName,
    });
  }, [
    reqDoc?.companyName,
    reqDoc?.leadId,
    reqDoc?.effectiveDate,
    reqDoc?.franchisee,
    reqDoc?.cancellationTheme,
    reqDoc?.cancellationReason,
    isServiceChange,
    serviceEffectiveDate,
    companyAddress,
    recipientSuggestions.franchiseeName,
    processMode,
    cancelSaveStrategy,
    cancelSavedDate,
    editServices,
    cancelNotes,
    serviceChangeNotes,
    cancellationThemes,
    selectedThemeId,
    selectedWhyId,
    selectedReasonId,
    trueCancellationDate,
    userProfile?.displayName,
    userProfile?.email,
  ]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
        <div className="max-w-[1440px] mx-auto space-y-6">
          <div className="h-10 w-64 bg-white/70 rounded-lg animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 h-96 bg-white rounded-xl border border-slate-200 animate-pulse" />
            <div className="lg:col-span-5 h-96 bg-white rounded-xl border border-slate-200 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !reqDoc) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
        <div className="max-w-xl mx-auto bg-white rounded-xl border border-slate-200 p-8 text-center space-y-4 mt-12">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">{loadError || 'Request Not Found'}</h2>
          <div className="flex items-center justify-center gap-3">
            <Button variant="outline" asChild>
              <Link href="/customer-success/requests">Back to CS Requests</Link>
            </Button>
            <Button onClick={loadWorkspaceData} className="bg-[#095c7b] hover:bg-[#07475f] text-white">
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Back link */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Link
            href="/customer-success/requests"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A3D33] hover:text-[#095c7b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded px-1 py-0.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to CS Requests</span>
          </Link>

          <div className="flex items-center gap-2 flex-wrap">
            {reqDoc.leadId && (
              <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs">
                <Link href={`/companies/${reqDoc.leadId}`}>
                  <Building2 className="w-3.5 h-3.5 mr-1.5 text-[#095c7b]" aria-hidden="true" />
                  Company Profile
                  <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" aria-hidden="true" />
                </Link>
              </Button>
            )}
            {reqDoc.sourceEnquiryId && (
              <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs">
                <Link href={`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(reqDoc.sourceEnquiryId)}`}>
                  Linked Account Enquiry
                  <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" aria-hidden="true" />
                </Link>
              </Button>
            )}
            {!['Cancelled', 'Service Change Processed', 'Saved', 'Completed', 'Escalated to AM'].includes(reqDoc.status) && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  setAmModalOpen(true);
                  if (amUsers.length === 0) {
                    try {
                      const res = await authFetch('/api/accounts-enquiries/am-users');
                      const json = await res.json();
                      if (json?.success && Array.isArray(json.users)) {
                        setAmUsers(json.users);
                        if (!selectedAmEmail && json.users[0]?.email) {
                          setSelectedAmEmail(json.users[0].email);
                        }
                      }
                    } catch {
                      // ignore
                    }
                  }
                }}
                className="bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100 h-8 text-xs font-semibold"
              >
                <UserCheck className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Escalate to AM
              </Button>
            )}
          </div>
        </div>

        <PageHeader
          title={reqDoc.companyName || 'CS Request'}
          description={`Review request context, contact the customer, and record the resolution for this ${
            reqDoc.requestType === 'change_of_service' ? 'Service Change Request' : 'Cancellation Request'
          }.`}
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className={reqDoc.requestType === 'change_of_service' ? 'bg-sky-700 text-white' : 'bg-rose-700 text-white'}>
                {reqDoc.requestType === 'change_of_service' ? (
                  <>
                    <Wrench className="w-3 h-3 mr-1" aria-hidden="true" /> Service Change
                  </>
                ) : (
                  <>
                    <UserMinus className="w-3 h-3 mr-1" aria-hidden="true" /> Cancellation
                  </>
                )}
              </Badge>
              <Badge variant="outline" className="bg-white text-slate-800 border-slate-300">
                Status: {reqDoc.status}
              </Badge>
              {reqDoc.isMultiCustomer && (
                <Badge
                  title={formatMultiCustomerLabel(reqDoc)}
                  className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50 gap-1"
                >
                  <Network className="w-3 h-3" aria-hidden="true" />
                  Multi-Customer
                </Badge>
              )}
              {reqDoc.source && (
                <Badge variant="outline" className="bg-white text-slate-700 border-slate-300">
                  Source: {reqDoc.source.replace(/_/g, ' ')}
                </Badge>
              )}
            </div>
          }
        />

        {reqDoc.amEscalation && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <UserCheck className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-amber-950">
                    Escalated to AM: {reqDoc.amEscalation.assignedAmName}
                  </span>
                  <Badge className="bg-white text-amber-900 border border-amber-300 text-[10px] font-semibold">
                    {reqDoc.amEscalation.status === 'resolved'
                      ? 'AM Resolved'
                      : reqDoc.amEscalation.status === 'in_progress'
                        ? 'AM In Progress'
                        : reqDoc.amEscalation.status === 'returned_to_cs'
                          ? 'Returned to CS'
                          : 'Pending AM Review'}
                  </Badge>
                </div>
                {reqDoc.amEscalation.reasons?.length > 0 && (
                  <p className="text-xs text-amber-900">
                    <span className="font-semibold">Reasons:</span> {reqDoc.amEscalation.reasons.join(', ')}
                  </p>
                )}
                {reqDoc.amEscalation.notes && (
                  <p className="text-xs text-amber-900/90">{reqDoc.amEscalation.notes}</p>
                )}
                {reqDoc.amEscalation.appliedChangesSummary && (
                  <p className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 mt-1">
                    AM Resolution: {reqDoc.amEscalation.appliedChangesSummary}
                  </p>
                )}
              </div>
            </div>
            <Button variant="outline" size="sm" asChild className="bg-white h-8 text-xs shrink-0">
              <Link href={`/account-manager/escalations/${encodeURIComponent(reqDoc.id)}`}>
                Open AM Workspace
                <ExternalLink className="w-3 h-3 ml-1.5 text-slate-400" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        )}

        {reqDoc.isMultiCustomer && (
          <div
            role="status"
            className="rounded-lg border border-violet-200 bg-violet-50/80 px-4 py-2.5 flex items-start gap-2.5"
          >
            <Network className="w-4 h-4 text-violet-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-violet-950">
                  Multi-Customer Account
                </span>
                <Badge className="bg-white text-violet-800 border border-violet-200 hover:bg-white text-[10px] font-medium">
                  {formatMultiCustomerLabel(reqDoc)}
                </Badge>
                {multiCustomerChildCount > 0 && (
                  <Badge className="bg-violet-100 text-violet-800 border border-violet-200 hover:bg-violet-100 text-[10px] font-medium">
                    {multiCustomerChildCount} Linked {multiCustomerChildCount === 1 ? 'Site' : 'Sites'}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-violet-800/90">
                {reqDoc.multiCustomerRole === 'child' && reqDoc.parentCompanyName
                  ? `Child site linked under parent account "${reqDoc.parentCompanyName}".`
                  : reqDoc.multiCustomerRole === 'parent'
                  ? 'Parent account for a multi-site customer group. Check whether this request impacts linked child sites.'
                  : 'Flagged as a Multi-Site / Corporate customer.'}
              </p>
            </div>
          </div>
        )}

        {/* 2-Column Operate Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Request Context & Processing Workbench */}
          <div className="lg:col-span-7 space-y-6">
            {/* Request Context Card */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">Request Context</h2>
                {currentFuelSurchargeLabel && (
                  <Badge variant="outline" className="bg-sky-50 border-sky-200 text-sky-900 font-semibold tabular-nums">
                    Current Fuel Surcharge: {currentFuelSurchargeLabel}
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Franchisee</span>
                  <span className="font-semibold text-slate-900">{reqDoc.franchisee || 'Unassigned'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Requested By</span>
                  <span className="font-semibold text-slate-900">{reqDoc.requestedBy || reqDoc.contactName || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Captured By</span>
                  <span className="font-semibold text-slate-900">{reqDoc.capturedBy || 'System'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Requested Date</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {reqDoc.requestedDate ? reqDoc.requestedDate.substring(0, 10) : 'N/A'}
                  </span>
                </div>
              </div>

              {reqDoc.notes && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                  <span className="font-semibold text-slate-900 block mb-1">Request Notes</span>
                  {reqDoc.notes}
                </div>
              )}

              <div className="pt-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                    Uploaded Attachments ({proofAttachments.length})
                  </span>
                  <label
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#095c7b] text-white hover:bg-[#07475f] text-[11px] font-semibold transition-colors shadow-2xs ${
                      uploadingRequestAttachments || submitting ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                    }`}
                  >
                    {uploadingRequestAttachments ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{uploadingRequestAttachments ? 'Uploading...' : 'Upload Attachments'}</span>
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={handleRequestAttachmentsUpload}
                      disabled={uploadingRequestAttachments || submitting}
                    />
                  </label>
                </div>
                {proofAttachments.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {proofAttachments.map((att, idx) => (
                      <div
                        key={`${att.url}-${idx}`}
                        className="inline-flex items-center rounded-lg bg-white border border-slate-200 shadow-2xs overflow-hidden"
                      >
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#095c7b] hover:bg-sky-50 font-medium transition-colors"
                        >
                          <Paperclip className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[180px]">{att.name}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleRemoveRequestAttachment(idx)}
                          disabled={uploadingRequestAttachments || submitting}
                          title={`Remove ${att.name}`}
                          aria-label={`Remove ${att.name}`}
                          className="px-2 py-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-l border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">
                    No attachments uploaded yet. You can upload one or multiple files.
                  </p>
                )}
              </div>
            </div>

            {/* Processing Form Card */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-5">
              {isServiceChange ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">Process Service Change</h2>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        Baseline MRR: ${originalMRR.toFixed(2)}/mo → New MRR: ${newMRR.toFixed(2)}/mo
                      </p>
                    </div>
                  </div>

                  {/* Services Editor */}
                  <ServiceScheduleEditor
                    services={editServices}
                    onChange={setEditServices}
                    title="Active / Requested Services"
                  />

                  {/* Effective Date */}
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/80 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <Label htmlFor="ws-service-eff-date" className="text-xs font-bold text-slate-800 flex items-center gap-1.5 mb-1">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                          Effective Date *
                        </Label>
                        <Input
                          id="ws-service-eff-date"
                          type="date"
                          value={serviceEffectiveDate}
                          onChange={(e) => setServiceEffectiveDate(e.target.value)}
                          className="h-9 text-xs bg-white"
                        />
                      </div>
                      <div className="text-xs">
                        {serviceEffectiveDate > new Date().toISOString().substring(0, 10) ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-semibold">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" /> Future Scheduled
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold">
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" /> Immediate Update
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* New Fuel Surcharge Rate (%) */}
                  <div className="p-3.5 rounded-lg border border-sky-200 bg-sky-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="space-y-0.5">
                      <Label htmlFor="ws-service-fuel-rate" className="text-xs font-bold text-slate-800 block">
                        New Fuel Surcharge Rate (%) <span className="text-slate-500 font-normal">(Optional)</span>
                      </Label>
                      <p className="text-[11px] text-slate-600">
                        Updates ProspectPlus &amp; NetSuite, records history, and notifies MailPlus IT.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-32 shrink-0">
                      <Input
                        id="ws-service-fuel-rate"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        placeholder="e.g. 12.5"
                        value={newFuelSurchargeRate}
                        onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                        className="h-9 pr-7 text-xs font-semibold bg-white text-right tabular-nums"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="ws-service-notes" className="text-xs font-semibold text-slate-700 mb-1 block">
                      Resolution Notes
                    </Label>
                    <Textarea
                      id="ws-service-notes"
                      rows={2}
                      value={serviceChangeNotes}
                      onChange={(e) => setServiceChangeNotes(e.target.value)}
                      placeholder="Resolution details..."
                      className="text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setIsCancellingFromServiceChange(true)}
                        className="text-rose-700 border-rose-200 hover:bg-rose-50 text-xs"
                      >
                        Cancel Customer Instead
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={submitting}
                        onClick={() => handleCloseNoChange(serviceChangeNotes)}
                        className="text-slate-700 border-slate-300 hover:bg-slate-100 text-xs"
                      >
                        Close (No Change)
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={submitting}
                        onClick={() => handleProcessServiceChange('Cancelled')}
                        className="text-slate-600 text-xs"
                      >
                        Dismiss
                      </Button>
                    </div>
                    <Button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleProcessServiceChange('Service Change Processed')}
                      className="bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold text-xs"
                    >
                      {submitting ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />}
                      Apply Service Changes
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">Process Cancellation Request</h2>
                    {isCancellingFromServiceChange && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setIsCancellingFromServiceChange(false)} className="text-xs">
                        Back to Service Change
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
                    <button
                      type="button"
                      onClick={() => setProcessMode('save')}
                      className={`py-2 text-xs font-bold rounded-md transition-colors ${
                        processMode === 'save' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Save Customer (Retention)
                    </button>
                    <button
                      type="button"
                      onClick={() => setProcessMode('cancel')}
                      className={`py-2 text-xs font-bold rounded-md transition-colors ${
                        processMode === 'cancel' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Confirm Cancellation
                    </button>
                    <button
                      type="button"
                      onClick={() => setProcessMode('no_change')}
                      className={`py-2 text-xs font-bold rounded-md transition-colors ${
                        processMode === 'no_change' ? 'bg-slate-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      No Change (Enquiry)
                    </button>
                  </div>

                  {processMode === 'save' ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Cancellation Type</Label>
                          <Select value={selectedCancellationType} onValueChange={setSelectedCancellationType}>
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {['Customer', 'Franchisee', 'Change of Entity', 'Relocation', 'Data Wash'].map((t) => (
                                <SelectItem key={t} value={t} className="text-xs">
                                  {t}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Retention Strategy</Label>
                          <Select value={cancelSaveStrategy} onValueChange={(v: any) => setCancelSaveStrategy(v)}>
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {RETENTION_STRATEGIES.map((s) => (
                                <SelectItem key={s} value={s} className="text-xs">
                                  {s}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                        <div>
                          <Label htmlFor="ws-saved-date" className="text-xs font-semibold text-slate-700 mb-1 block">
                            Saved / Effective Date
                          </Label>
                          <Input
                            id="ws-saved-date"
                            type="date"
                            value={cancelSavedDate}
                            onChange={(e) => {
                              setCancelSavedDate(e.target.value);
                              setRetentionEffectiveDate(e.target.value);
                            }}
                            className="h-9 text-xs bg-white"
                          />
                        </div>
                        <div className="flex items-center justify-between p-2.5 rounded-lg border border-amber-200 bg-amber-50/70">
                          <Label htmlFor="ws-commission-switch" className="text-xs font-bold text-amber-900 flex items-center gap-1.5 cursor-pointer">
                            <Award className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                            Process for Commission
                          </Label>
                          <Switch id="ws-commission-switch" checked={processCommission} onCheckedChange={setProcessCommission} />
                        </div>
                      </div>

                      {/* New Fuel Surcharge Rate (%) */}
                      <div className="p-3.5 rounded-lg border border-sky-200 bg-sky-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-0.5">
                          <Label htmlFor="ws-save-fuel-rate" className="text-xs font-bold text-slate-800 block">
                            New Fuel Surcharge Rate (%) <span className="text-slate-500 font-normal">(Optional)</span>
                          </Label>
                          <p className="text-[11px] text-slate-600">
                            Updates ProspectPlus &amp; NetSuite, records history, and notifies MailPlus IT.
                          </p>
                        </div>
                        <div className="relative w-full sm:w-32 shrink-0">
                          <Input
                            id="ws-save-fuel-rate"
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            placeholder="e.g. 12.5"
                            value={newFuelSurchargeRate}
                            onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                            className="h-9 pr-7 text-xs font-semibold bg-white text-right tabular-nums"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">%</span>
                        </div>
                      </div>

                      {/* Agreed Services & Frequency (for Save / FS Save & Notification Email) */}
                      <ServiceScheduleEditor
                        services={editServices}
                        onChange={setEditServices}
                        title="Agreed Services & Frequency"
                        collapsible
                        defaultExpanded={false}
                      />

                      {/* Customer Acceptance Method */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setRetentionAcceptanceMode('offline_upload')}
                          className={`p-3 rounded-lg border text-left text-xs ${
                            retentionAcceptanceMode === 'offline_upload' ? 'border-[#095c7b] bg-[#095c7b]/5' : 'border-slate-200'
                          }`}
                        >
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <UploadCloud className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" /> Offline Acceptance Upload
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">Upload email approval or signed manual SCF.</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRetentionAcceptanceMode('electronic_scf')}
                          className={`p-3 rounded-lg border text-left text-xs ${
                            retentionAcceptanceMode === 'electronic_scf' ? 'border-[#095c7b] bg-[#095c7b]/5' : 'border-slate-200'
                          }`}
                        >
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" /> Electronic Resell Quote
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">Configure services &amp; send digital SCF link.</span>
                        </button>
                      </div>

                      {retentionAcceptanceMode === 'offline_upload' ? (
                        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-3">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setRetentionAcceptanceType('email_acceptance')}
                              className={`p-2 rounded-md border text-xs font-semibold flex items-center gap-1.5 ${
                                retentionAcceptanceType === 'email_acceptance' ? 'border-[#095c7b] bg-white text-[#095c7b]' : 'border-slate-200 text-slate-600'
                              }`}
                            >
                              <Mail className="w-3.5 h-3.5" aria-hidden="true" /> Email Acceptance
                            </button>
                            <button
                              type="button"
                              onClick={() => setRetentionAcceptanceType('manual_scf')}
                              className={`p-2 rounded-md border text-xs font-semibold flex items-center gap-1.5 ${
                                retentionAcceptanceType === 'manual_scf' ? 'border-[#095c7b] bg-white text-[#095c7b]' : 'border-slate-200 text-slate-600'
                              }`}
                            >
                              <FileCheck className="w-3.5 h-3.5" aria-hidden="true" /> Signed Manual SCF
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <Label htmlFor="ws-signer-name" className="text-xs font-semibold text-slate-700">Confirmed By *</Label>
                              <Input
                                id="ws-signer-name"
                                value={retentionSignerName}
                                onChange={(e) => setRetentionSignerName(e.target.value)}
                                className="h-8 text-xs bg-white mt-1"
                              />
                            </div>
                            <div>
                              <Label htmlFor="ws-signer-email" className="text-xs font-semibold text-slate-700">Signer Email</Label>
                              <Input
                                id="ws-signer-email"
                                type="email"
                                value={retentionSignerEmail}
                                onChange={(e) => setRetentionSignerEmail(e.target.value)}
                                className="h-8 text-xs bg-white mt-1"
                              />
                            </div>
                          </div>
                          <div>
                            <Label htmlFor="ws-acceptance-file" className="text-xs font-semibold text-slate-700">Acceptance Document *</Label>
                            <Input
                              id="ws-acceptance-file"
                              type="file"
                              onChange={(e) => setAcceptanceFile(e.target.files?.[0] || null)}
                              className="h-9 text-xs bg-white mt-1"
                            />
                          </div>
                          <div className="flex items-start gap-2">
                            <Checkbox
                              id="ws-compliance-check"
                              checked={complianceAffirmed}
                              onCheckedChange={(v) => setComplianceAffirmed(Boolean(v))}
                            />
                            <Label htmlFor="ws-compliance-check" className="text-xs text-slate-700 leading-snug cursor-pointer">
                              I affirm the customer has authorized these retention terms.
                            </Label>
                          </div>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          onClick={handleOpenResellDialog}
                          disabled={loadingResellLead}
                          className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-semibold"
                        >
                          {loadingResellLead ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5 mr-1.5" />}
                          Configure Services &amp; Send Resell Quote
                        </Button>
                      )}

                      <div>
                        <Label htmlFor="ws-save-notes" className="text-xs font-semibold text-slate-700 mb-1 block">Save Notes</Label>
                        <Textarea id="ws-save-notes" rows={2} value={cancelNotes} onChange={(e) => setCancelNotes(e.target.value)} className="text-xs" />
                      </div>
                    </div>
                  ) : processMode === 'no_change' ? (
                    <div className="space-y-4">
                      <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 leading-relaxed">
                        <strong className="font-semibold text-slate-900">Enquiry Answered — No Changes:</strong>{' '}
                        Use this when the request was an enquiry that has been answered with no service, rate, or cancellation changes. It will be logged in both Account Enquiries and Cancellation reporting as <strong>Closed (No Change)</strong> and will <strong>not</strong> be counted as Saved or Cancelled.
                      </div>
                      <div>
                        <Label htmlFor="ws-nochange-notes" className="text-xs font-semibold text-slate-700 mb-1 block">
                          Resolution Notes *
                        </Label>
                        <Textarea
                          id="ws-nochange-notes"
                          rows={3}
                          value={cancelNotes}
                          onChange={(e) => setCancelNotes(e.target.value)}
                          placeholder="Explain what enquiry was answered and why no changes were needed..."
                          className="text-xs"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label htmlFor="ws-cancel-date" className="text-xs font-semibold text-slate-700 mb-1 block">
                            True Service Cancellation Date *
                          </Label>
                          <Input
                            id="ws-cancel-date"
                            type="date"
                            value={trueCancellationDate}
                            onChange={(e) => setTrueCancellationDate(e.target.value)}
                            className="h-9 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-slate-700 mb-1 block">Cancellation Type</Label>
                          <Select value={selectedCancellationType} onValueChange={setSelectedCancellationType}>
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {['Customer', 'Franchisee', 'Change of Entity', 'Relocation', 'Data Wash'].map((t) => (
                                <SelectItem key={t} value={t} className="text-xs">
                                  {t}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <LossReasonPicker
                        cancellationThemes={cancellationThemes}
                        selectedThemeId={selectedThemeId}
                        selectedWhyId={selectedWhyId}
                        selectedReasonId={selectedReasonId}
                        onSelect={(tId, wId, rId) => {
                          setSelectedThemeId(tId);
                          setSelectedWhyId(wId);
                          setSelectedReasonId(rId);
                        }}
                      />

                      <div>
                        <Label htmlFor="ws-cancel-notes" className="text-xs font-semibold text-slate-700 mb-1 block">Cancellation Notes</Label>
                        <Textarea id="ws-cancel-notes" rows={2} value={cancelNotes} onChange={(e) => setCancelNotes(e.target.value)} className="text-xs" />
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex justify-end">
                    <Button
                      type="button"
                      disabled={submitting}
                      onClick={handleProcessCancellation}
                      className={`text-white font-semibold text-xs ${
                        processMode === 'save'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : processMode === 'no_change'
                          ? 'bg-slate-700 hover:bg-slate-800'
                          : 'bg-rose-600 hover:bg-rose-700'
                      }`}
                    >
                      {submitting && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                      {processMode === 'save'
                        ? 'Save Customer'
                        : processMode === 'no_change'
                        ? 'Close (No Change)'
                        : 'Confirm Cancellation'}
                    </Button>
                  </div>
                </>
              )}

              {/* Email Notification Recipients (Sent on Process) */}
              <div className="p-4 rounded-xl border border-sky-200/80 bg-sky-50/50 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#095c7b]" aria-hidden="true" />
                    <span className="text-xs font-bold text-slate-800">Email Notification Recipients</span>
                    {loadingRecipients && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-sky-700">
                        <Loader2 className="w-3 h-3 animate-spin" /> Resolving franchisee...
                      </span>
                    )}
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 select-none">
                    <input
                      type="checkbox"
                      checked={sendNotificationEmail}
                      onChange={(e) => setSendNotificationEmail(e.target.checked)}
                      className="rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b] h-3.5 w-3.5"
                    />
                    Send Email on Process
                  </label>
                </div>

                {sendNotificationEmail && (
                  <div className="space-y-3 pt-2.5 border-t border-sky-100">
                    <div className="space-y-1.5">
                      <Label htmlFor="ws-notify-to" className="text-[11px] font-bold text-slate-700">
                        TO Address <span className="text-slate-500 font-normal">(Primary Recipient / Franchisee)</span>
                      </Label>
                      <Input
                        id="ws-notify-to"
                        type="text"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        placeholder="e.g. franchisee@mailplus.com.au, customer@example.com"
                        className="h-8 text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                      />
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {recipientSuggestions.franchiseeEmail && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', recipientSuggestions.franchiseeEmail)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors"
                          >
                            + Franchisee: {recipientSuggestions.franchiseeEmail}
                          </button>
                        )}
                        {recipientSuggestions.contactEmail && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', recipientSuggestions.contactEmail)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors"
                          >
                            + Contact: {recipientSuggestions.contactEmail}
                          </button>
                        )}
                        {userProfile?.email && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('to', userProfile.email!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors"
                          >
                            + Myself: {userProfile.email}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ws-notify-cc" className="text-[11px] font-bold text-slate-700">
                        CC Address <span className="text-slate-500 font-normal">(Internal &amp; Tracking)</span>
                      </Label>
                      <Input
                        id="ws-notify-cc"
                        type="text"
                        value={emailCc}
                        onChange={(e) => setEmailCc(e.target.value)}
                        placeholder="e.g. mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au"
                        className="h-8 text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                      />
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {[
                          'mailplusit@mailplus.com.au',
                          'sarah.hart@mailplus.com.au',
                          'alexandra.bathman@mailplus.com.au',
                        ].map((addr) => (
                          <button
                            key={addr}
                            type="button"
                            onClick={() => handleAddEmail('cc', addr)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
                          >
                            + {addr}
                          </button>
                        ))}
                        {userProfile?.email && (
                          <button
                            type="button"
                            onClick={() => handleAddEmail('cc', userProfile.email!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
                          >
                            + Myself: {userProfile.email}
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[10.5px] text-slate-500">
                      Separate multiple email addresses with commas. Notification contains the full service and outcome breakdown.
                    </p>

                    {/* Live Outcome Email Preview */}
                    <div className="pt-2 border-t border-sky-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700">Outcome Email Preview</span>
                        <button
                          type="button"
                          onClick={() => setShowOutcomeEmailPreview((p) => !p)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                        >
                          {showOutcomeEmailPreview ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                          {showOutcomeEmailPreview ? 'Hide Preview' : 'Show Preview'}
                        </button>
                      </div>

                      {showOutcomeEmailPreview && (
                        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden text-xs">
                          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 space-y-0.5">
                            <div>
                              <span className="font-semibold text-slate-700">To:</span> {emailTo || '(none)'}
                            </div>
                            {emailCc.trim() && (
                              <div>
                                <span className="font-semibold text-slate-700">CC:</span> {emailCc}
                              </div>
                            )}
                            <div>
                              <span className="font-semibold text-slate-700">Subject:</span>{' '}
                              <span className="text-slate-900 font-medium">{outcomeEmailPreview.subject}</span>
                            </div>
                          </div>
                          <iframe
                            title="Outcome Email Preview"
                            srcDoc={outcomeEmailPreview.html}
                            className="w-full h-[520px] border-0 bg-[#f4f7f8]"
                            sandbox="allow-same-origin"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT STICKY COLUMN: Customer Outreach & Unified Timeline */}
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
              effectiveDate={serviceEffectiveDate || reqDoc.effectiveDate}
              currentFuelSurchargeLabel={currentFuelSurchargeLabel}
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

      {isResellDialogOpen && fullLeadForResell && (
        <ServiceSelectionDialog
          isOpen={isResellDialogOpen}
          onOpenChange={setIsResellDialogOpen}
          lead={fullLeadForResell}
          mode="Resell"
          onSuccess={handleResellSuccess}
        />
      )}

      <Dialog open={amModalOpen} onOpenChange={setAmModalOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#1A3D33]">
              <UserCheck className="w-5 h-5 text-amber-700" aria-hidden="true" />
              Escalate to Account Manager
            </DialogTitle>
            <DialogDescription>
              Involve an Account Manager to discuss rates, frequency, services, or Fuel Surcharge with {reqDoc.companyName}. This will be tracked on CS Requests, Accounts Enquiries, and Reporting.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Assign Account Manager</Label>
              <SearchableSelect
                value={selectedAmEmail}
                onValueChange={setSelectedAmEmail}
                placeholder="Select Account Manager..."
                searchPlaceholder="Search AMs..."
                options={amUsers.map((u) => ({
                  value: u.email,
                  label: u.displayName,
                  sublabel: u.email,
                }))}
                triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-700">Escalation Reasons</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  'Rate / Pricing Negotiation',
                  'Service Frequency / Scope',
                  'Fuel Surcharge (FS) Review',
                  'Add / Remove Services',
                  'Retention / Competitor Threat',
                ].map((reason) => {
                  const checked = amReasons.includes(reason);
                  return (
                    <label
                      key={reason}
                      className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer rounded border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(val) => {
                          setAmReasons((prev) =>
                            val ? [...prev, reason] : prev.filter((r) => r !== reason)
                          );
                        }}
                      />
                      <span>{reason}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="am-escalation-notes" className="text-xs font-semibold text-slate-700">
                Context & Notes for Account Manager
              </Label>
              <Textarea
                id="am-escalation-notes"
                rows={3}
                value={amNotes}
                onChange={(e) => setAmNotes(e.target.value)}
                placeholder="Summarize what the customer is asking for and what the AM needs to discuss or update..."
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAmModalOpen(false)} disabled={escalatingToAm}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!selectedAmEmail || escalatingToAm}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              onClick={async () => {
                const chosen = amUsers.find((u) => u.email === selectedAmEmail);
                if (!chosen) return;
                setEscalatingToAm(true);
                try {
                  const res = await authFetch('/api/cs-requests/escalate-am', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      requestId: reqDoc.id,
                      assignedAmName: chosen.displayName,
                      assignedAmEmail: chosen.email,
                      assignedAmUid: chosen.uid,
                      reasons: amReasons,
                      notes: amNotes,
                    }),
                  });
                  const json = await res.json();
                  if (!res.ok || !json?.success) {
                    throw new Error(json?.error || 'Failed to escalate to AM');
                  }
                  setReqDoc((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: 'Escalated to AM',
                          amEscalation: json.amEscalation,
                        }
                      : prev
                  );
                  toast({
                    title: 'Escalated to Account Manager',
                    description: `${reqDoc.companyName} escalated to ${chosen.displayName}.`,
                  });
                  setAmModalOpen(false);
                } catch (err: any) {
                  toast({
                    title: 'Escalation failed',
                    description: err?.message || 'Could not escalate request to AM.',
                    variant: 'destructive',
                  });
                } finally {
                  setEscalatingToAm(false);
                }
              }}
            >
              {escalatingToAm ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Escalating...
                </>
              ) : (
                'Confirm & Escalate to AM'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
