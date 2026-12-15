"use client";
import { authFetch } from '@/lib/auth-fetch';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { LossReasonPicker } from '@/components/loss-reason-picker';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { firestore, storage } from '@/lib/firebase';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { getMergedCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import { isFranchiseeRole } from '@/lib/lead-permissions';
import { RETENTION_STRATEGIES, ServiceSelection } from '@/lib/types';
import {
  ServiceScheduleEditor,
  normalizeServiceSelections,
} from '@/components/customer-success/service-schedule-editor';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RotateCcw,
  Trash2,
  UserMinus,
} from 'lucide-react';

export interface CancellationAttachment {
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt?: string;
}

export type ManageCancellationMode = 'edit_date' | 'mark_saved' | 'mark_cancelled';

export interface ManageCancellationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  companyName: string;
  requestId?: string | null;
  currentStatus: 'Cancelled' | 'Scheduled' | 'Saved';
  initialMode?: ManageCancellationMode;
  initialCancellationDate?: string | null;
  initialThemeId?: string | null;
  initialWhyId?: string | null;
  initialReasonId?: string | null;
  initialCancellationType?: string | null;
  initialNotes?: string | null;
  initialSaveStrategy?: string | null;
  initialProcessCommission?: boolean;
  initialAttachments?: CancellationAttachment[];
  cancellationThemes?: any[];
  onSuccess?: (result: {
    action: 'update_date_and_details' | 'mark_saved' | 'mark_cancelled';
    isFuture: boolean;
    newStatus: string;
    cancellationDate?: string;
  }) => void;
}

function getTodaySydney(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
}

export function ManageCancellationDialog({
  open,
  onOpenChange,
  leadId,
  companyName,
  requestId,
  currentStatus,
  initialMode,
  initialCancellationDate,
  initialThemeId,
  initialWhyId,
  initialReasonId,
  initialCancellationType,
  initialNotes,
  initialSaveStrategy,
  initialProcessCommission,
  initialAttachments,
  cancellationThemes: propThemes,
  onSuccess,
}: ManageCancellationDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const isFranchiseeUser = isFranchiseeRole(userProfile);

  const defaultMode: ManageCancellationMode =
    initialMode || (currentStatus === 'Saved' ? 'mark_cancelled' : 'edit_date');

  const [mode, setMode] = useState<ManageCancellationMode>(defaultMode);
  const [themes, setThemes] = useState<any[]>(propThemes || []);
  const [cancellationDate, setCancellationDate] = useState('');
  const [themeId, setThemeId] = useState('');
  const [whyId, setWhyId] = useState('');
  const [reasonId, setReasonId] = useState('');
  const [cancellationType, setCancellationType] = useState('Customer');
  const [notes, setNotes] = useState('');

  // Mark as Saved fields
  const [saveStrategy, setSaveStrategy] = useState<string>(RETENTION_STRATEGIES[0]);
  const [savedDate, setSavedDate] = useState('');
  const [processCommission, setProcessCommission] = useState(false);
  const [newFuelSurchargeRate, setNewFuelSurchargeRate] = useState('');
  const [editServices, setEditServices] = useState<ServiceSelection[]>([]);

  // Attachments
  const [attachments, setAttachments] = useState<CancellationAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Optional notification email (unchecked by default to prevent accidental duplicate emails)
  const [sendNotificationEmail, setSendNotificationEmail] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const today = getTodaySydney();
    setMode(initialMode || (currentStatus === 'Saved' ? 'mark_cancelled' : 'edit_date'));
    setCancellationDate(
      initialCancellationDate ? String(initialCancellationDate).trim().substring(0, 10) : today
    );
    setThemeId(initialThemeId || '');
    setWhyId(initialWhyId || '');
    setReasonId(initialReasonId || '');
    setCancellationType(initialCancellationType || 'Customer');
    setNotes(initialNotes || '');
    setSaveStrategy(initialSaveStrategy || RETENTION_STRATEGIES[0]);
    setSavedDate(today);
    setProcessCommission(Boolean(initialProcessCommission));
    setNewFuelSurchargeRate('');
    setEditServices([]);
    setAttachments(Array.isArray(initialAttachments) ? initialAttachments : []);
    setSendNotificationEmail(false);

    if (leadId) {
      getDoc(doc(firestore, 'companies', leadId))
        .then(async (compSnap) => {
          const snap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', leadId));
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.services)) {
              setEditServices(normalizeServiceSelections(data.services));
            }
            const schedAtts = Array.isArray(data.scheduledCancellation?.attachments)
              ? data.scheduledCancellation.attachments
              : [];
            if (schedAtts.length > 0) {
              setAttachments((prev) => {
                const seen = new Set(prev.map((a) => a.url));
                const merged = [...prev];
                for (const att of schedAtts) {
                  if (att?.url && !seen.has(att.url)) {
                    seen.add(att.url);
                    merged.push(att);
                  }
                }
                return merged;
              });
            }
          }
        })
        .catch(() => {});
    }

    if (!propThemes || propThemes.length === 0) {
      getDocs(collection(firestore, 'cancellation_hierarchy'))
        .then((snap) => {
          setThemes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        })
        .catch(() => {});
    } else {
      setThemes(propThemes);
    }
  }, [
    open,
    currentStatus,
    initialMode,
    initialCancellationDate,
    initialThemeId,
    initialWhyId,
    initialReasonId,
    initialCancellationType,
    initialNotes,
    initialSaveStrategy,
    initialProcessCommission,
    initialAttachments,
    propThemes,
  ]);

  const todayStr = getTodaySydney();
  const isFutureDate = Boolean(cancellationDate && cancellationDate > todayStr);

  const impactSummary = useMemo(() => {
    if (mode === 'mark_saved') {
      return {
        tone: 'emerald' as const,
        title: 'Restore Customer to Signed (Saved)',
        description:
          'Clears scheduled/active cancellation details, restores customer status to Signed, marks linked CS/Cancellation requests as Saved, and reactivates MailPlus & LocalMile if previously deactivated.',
      };
    }

    if (mode === 'mark_cancelled') {
      if (isFutureDate) {
        return {
          tone: 'amber' as const,
          title: `Schedule Cancellation for ${cancellationDate}`,
          description:
            'Changes the Saved outcome back to Cancelled and schedules termination. The customer remains Signed until the day before this date.',
        };
      }
      return {
        tone: 'rose' as const,
        title: 'Immediate Cancellation (Lost Customer)',
        description:
          'Changes the Saved outcome back to Cancelled, immediately marks the customer as Lost Customer, and triggers MailPlus, NetSuite, and LPO deactivation.',
      };
    }

    // edit_date
    if (currentStatus === 'Cancelled' && isFutureDate) {
      return {
        tone: 'amber' as const,
        title: `Move to Future Scheduled Date (${cancellationDate})`,
        description:
          'Restores customer status from Lost Customer back to Signed, schedules cancellation for the new date, and reactivates MailPlus & LocalMile if previously deactivated.',
      };
    }
    if (currentStatus === 'Scheduled' && !isFutureDate) {
      return {
        tone: 'rose' as const,
        title: `Make Effective Immediately (${cancellationDate || todayStr})`,
        description:
          'Clears the future schedule, immediately marks the customer as Lost Customer, and triggers MailPlus, NetSuite, and LPO deactivation.',
      };
    }
    if (isFutureDate) {
      return {
        tone: 'amber' as const,
        title: `Update Scheduled Cancellation Date to ${cancellationDate}`,
        description:
          'Updates the scheduled cancellation date across the company profile and CS records. Customer remains active until then.',
      };
    }
    return {
      tone: 'rose' as const,
      title: `Update Effective Cancellation Date to ${cancellationDate || todayStr}`,
      description:
        'Updates the recorded cancellation date and reason across the company profile, CS Requests, and Cancellation Reporting.',
    };
  }, [mode, currentStatus, isFutureDate, cancellationDate, todayStr]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingFile(true);
    try {
      const uploadedList = [...attachments];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        let fileUrl = '';

        try {
          const storageRef = ref(
            storage,
            `cancellations/proofs/${leadId || 'general'}/${Date.now()}_${file.name}`
          );
          await uploadBytes(storageRef, file);
          fileUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          console.warn('[ManageCancellationDialog] Storage fallback to Base64:', storageErr);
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
      setAttachments(uploadedList);
      toast({
        title: 'Document Attached',
        description: `${files.length} file(s) attached.`,
      });
    } catch (err: any) {
      console.error('[ManageCancellationDialog] Upload error:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Failed to attach document.',
      });
    } finally {
      setUploadingFile(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (!leadId) return;
    if (isFranchiseeUser) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'Franchisees are not permitted to edit cancellation details.',
      });
      return;
    }

    if ((mode === 'edit_date' || mode === 'mark_cancelled') && !cancellationDate) {
      toast({
        variant: 'destructive',
        title: 'Cancellation Date Required',
        description: 'Please select a valid cancellation date.',
      });
      return;
    }

    let parsedFuelSurchargeRate: number | undefined;
    if (mode === 'mark_saved' && newFuelSurchargeRate.trim() !== '') {
      const numericRate = Number(newFuelSurchargeRate.trim());
      if (Number.isNaN(numericRate) || numericRate < 0 || numericRate > 100) {
        toast({
          variant: 'destructive',
          title: 'Invalid Fuel Surcharge Rate',
          description: 'Please enter a valid percentage between 0 and 100.',
        });
        return;
      }
      parsedFuelSurchargeRate = numericRate;
    }

    setSubmitting(true);
    try {
      const mergedThemes = getMergedCancellationHierarchy(themes);
      const themeObj = mergedThemes.find((t: any) => String(t.id) === String(themeId));
      const whyObj = themeObj?.whys?.find((w: any) => String(w.id) === String(whyId));
      const reasonObj = whyObj?.reasons?.find((r: any) => String(r.id) === String(reasonId));

      const action =
        mode === 'mark_saved'
          ? 'mark_saved'
          : mode === 'mark_cancelled'
          ? 'mark_cancelled'
          : 'update_date_and_details';

      const userDisplayName =
        userProfile?.displayName || user?.displayName || userProfile?.email || user?.email || 'Staff User';
      const userEmail = userProfile?.email || user?.email || '';

      const res = await fetch('/api/cancellations/manage', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user?.uid ? { 'x-user-uid': user.uid } : {}),
          ...(userProfile?.activeRole || userProfile?.role
            ? { 'x-user-role': String(userProfile?.activeRole || userProfile?.role) }
            : {}),
        },
        body: JSON.stringify({
          action,
          leadId,
          requestId: requestId || undefined,
          cancellationDate: cancellationDate || undefined,
          cancellationThemeId: themeId || undefined,
          cancellationTheme: themeObj?.name || undefined,
          cancellationWhyId: whyId || undefined,
          cancellationCategory: whyObj?.name || undefined,
          cancellationReasonId: reasonId || undefined,
          cancellationReason: reasonObj?.name || undefined,
          cancellationType,
          notes,
          saveStrategy: mode === 'mark_saved' ? saveStrategy : undefined,
          savedDate: mode === 'mark_saved' ? savedDate : undefined,
          processCommission: mode === 'mark_saved' ? processCommission : undefined,
          newFuelSurchargeRate: mode === 'mark_saved' ? parsedFuelSurchargeRate : undefined,
          services: mode === 'mark_saved' ? editServices : undefined,
          attachments,
          userDisplayName,
          userEmail,
          callerUid: user?.uid || null,
          callerRole: userProfile?.activeRole || userProfile?.role || null,
        }),
      });

      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'Failed to update cancellation record.');
      }

      if (sendNotificationEmail) {
        authFetch('/api/notifications/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'franchisee_cancellation_outcome',
            payload: {
              outcome: action === 'mark_saved' ? 'Saved' : 'Cancelled',
              leadId,
              companyName,
              saveStrategy: action === 'mark_saved' ? saveStrategy : undefined,
              savedDate: action === 'mark_saved' ? savedDate : undefined,
              services: action === 'mark_saved' ? editServices : undefined,
              cancellationTheme: themeObj?.name || '',
              cancellationWhy: whyObj?.name || '',
              cancellationReason: reasonObj?.name || 'Updated Cancellation',
              cancellationDate,
              trueServiceCancellationDate: cancellationDate,
              cancellationNotes: notes,
              processedBy: userDisplayName,
              processedByEmail: userEmail,
              customFrom: userEmail ? `${userDisplayName} <${userEmail}>` : undefined,
            },
          }),
        }).catch((err) => console.warn('[ManageCancellationDialog] Email warning:', err));
      }

      const warnings: string[] = Array.isArray(result.warnings) ? result.warnings : [];
      toast({
        title:
          action === 'mark_saved'
            ? 'Customer Marked as Saved'
            : action === 'mark_cancelled'
            ? 'Outcome Changed to Cancelled'
            : 'Cancellation Details Updated',
        description:
          warnings.length > 0
            ? `Saved with warnings: ${warnings.join(' | ')}`
            : `${companyName} updated successfully (${result.newStatus}).`,
      });

      onOpenChange(false);
      onSuccess?.(result);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err?.message || 'Could not update cancellation record.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (isFranchiseeUser) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-lg font-bold text-[#095c7b] flex items-center gap-2">
              <Edit3 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Manage Cancellation: {companyName}</span>
            </DialogTitle>
            <Badge
              variant="outline"
              className={
                currentStatus === 'Saved'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold'
                  : currentStatus === 'Scheduled'
                  ? 'bg-amber-50 text-amber-900 border-amber-300 font-semibold'
                  : 'bg-rose-50 text-rose-800 border-rose-200 font-semibold'
              }
            >
              Current: {currentStatus === 'Cancelled' ? 'Lost / Cancelled' : currentStatus}
            </Badge>
          </div>
          <DialogDescription className="text-xs text-slate-500">
            Update the cancellation date and classification, or switch the customer between Cancelled and Saved.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Segmented Mode Switcher */}
          <div
            role="tablist"
            aria-label="Cancellation management action"
            className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200"
          >
            {currentStatus !== 'Saved' ? (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'edit_date'}
                  onClick={() => setMode('edit_date')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                    mode === 'edit_date'
                      ? 'bg-white text-[#095c7b] shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit Date &amp; Details
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'mark_saved'}
                  onClick={() => setMode('mark_saved')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                    mode === 'mark_saved'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-emerald-700'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Mark as Saved
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'mark_cancelled'}
                  onClick={() => setMode('mark_cancelled')}
                  className={`col-span-2 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                    mode === 'mark_cancelled'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-rose-700'
                  }`}
                >
                  <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                  Switch Outcome: Mark as Cancelled
                </button>
              </>
            )}
          </div>

          {/* Live Transition Impact Preview */}
          <div
            className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
              impactSummary.tone === 'emerald'
                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                : impactSummary.tone === 'amber'
                ? 'bg-amber-50/80 border-amber-200 text-amber-950'
                : 'bg-rose-50/80 border-rose-200 text-rose-950'
            }`}
          >
            {impactSummary.tone === 'emerald' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            ) : impactSummary.tone === 'amber' ? (
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div>
              <div className="font-bold">{impactSummary.title}</div>
              <p className="mt-0.5 opacity-90 leading-relaxed">{impactSummary.description}</p>
            </div>
          </div>

          {mode === 'mark_saved' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="manage-save-strategy" className="text-xs font-semibold text-slate-700">
                    Retention / Save Strategy
                  </Label>
                  <Select value={saveStrategy} onValueChange={setSaveStrategy} disabled={submitting}>
                    <SelectTrigger
                      id="manage-save-strategy"
                      className="bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    >
                      <SelectValue placeholder="Select save strategy" />
                    </SelectTrigger>
                    <SelectContent>
                      {RETENTION_STRATEGIES.map((st) => (
                        <SelectItem key={st} value={st}>
                          {st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="manage-saved-date" className="text-xs font-semibold text-slate-700">
                    Saved Date
                  </Label>
                  <Input
                    id="manage-saved-date"
                    type="date"
                    value={savedDate}
                    onChange={(e) => setSavedDate(e.target.value)}
                    disabled={submitting}
                    className="bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Award className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <Label
                      htmlFor="manage-commission-switch"
                      className="text-xs font-bold text-amber-900 cursor-pointer"
                    >
                      Process for Commission
                    </Label>
                    <p className="text-[11px] text-amber-800/80">
                      Mark this saved customer as eligible for retention commission.
                    </p>
                  </div>
                </div>
                <Switch
                  id="manage-commission-switch"
                  checked={processCommission}
                  onCheckedChange={setProcessCommission}
                  disabled={submitting}
                  className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                />
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <Label htmlFor="manage-fuel-surcharge-rate" className="text-xs font-bold text-slate-800 block">
                    New Fuel Surcharge Rate (%) <span className="text-slate-500 font-normal">(Optional)</span>
                  </Label>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    If saved with a new fuel surcharge rate, enter it here to update ProspectPlus &amp; NetSuite and notify MailPlus IT.
                  </p>
                </div>
                <div className="relative w-full sm:w-32 shrink-0">
                  <Input
                    id="manage-fuel-surcharge-rate"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    placeholder="e.g. 12.5"
                    value={newFuelSurchargeRate}
                    onChange={(e) => setNewFuelSurchargeRate(e.target.value)}
                    disabled={submitting}
                    className="h-9 pr-7 text-xs font-semibold bg-white text-right focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 pointer-events-none">
                    %
                  </span>
                </div>
              </div>

              <ServiceScheduleEditor
                services={editServices}
                onChange={setEditServices}
                title="Agreed Services & Frequency"
                collapsible
                defaultExpanded={false}
                disabled={submitting}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="manage-cancel-date" className="text-xs font-semibold text-slate-700">
                    True Service Cancellation Date
                  </Label>
                  <Input
                    id="manage-cancel-date"
                    type="date"
                    value={cancellationDate}
                    onChange={(e) => setCancellationDate(e.target.value)}
                    disabled={submitting}
                    className="bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="manage-cancel-type" className="text-xs font-semibold text-slate-700">
                    Cancellation Initiated By
                  </Label>
                  <Select value={cancellationType} onValueChange={setCancellationType} disabled={submitting}>
                    <SelectTrigger
                      id="manage-cancel-type"
                      className="bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Customer">Customer</SelectItem>
                      <SelectItem value="Franchisee">Franchisee</SelectItem>
                      <SelectItem value="Internal / Admin">Internal / Admin</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Cancellation Classification (Theme / Category / Reason)
                </span>
                <LossReasonPicker
                  cancellationThemes={themes}
                  selectedThemeId={themeId}
                  selectedWhyId={whyId}
                  selectedReasonId={reasonId}
                  onSelect={(tId, wId, rId) => {
                    setThemeId(tId);
                    setWhyId(wId);
                    setReasonId(rId);
                  }}
                  disabled={submitting}
                />
              </div>
            </div>
          )}

          {/* Shared Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="manage-cancel-notes" className="text-xs font-semibold text-slate-700">
              Notes / Reason for Update
            </Label>
            <Textarea
              id="manage-cancel-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              placeholder="Optional context about this date change or status update..."
              className="bg-white text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            />
          </div>

          {/* Supporting Attachments */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                <span>Supporting Attachments</span>
                <span className="text-slate-400 font-normal">(Optional)</span>
              </Label>
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#095c7b] text-white hover:bg-[#07475f] text-xs font-semibold transition-colors ${
                  uploadingFile || submitting ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                {uploadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{uploadingFile ? 'Uploading...' : 'Attach File'}</span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFileUpload}
                  disabled={uploadingFile || submitting}
                />
              </label>
            </div>

            {attachments.length > 0 ? (
              <div className="space-y-1.5">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.url}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-xs"
                  >
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[#095c7b] font-medium hover:underline truncate min-w-0"
                      title={att.name}
                    >
                      <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{att.name}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveAttachment(idx)}
                      disabled={submitting || uploadingFile}
                      aria-label={`Remove ${att.name}`}
                      className="h-6 w-6 p-0 text-rose-600 hover:bg-rose-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                No files attached. Upload emails, screenshots, or supporting proof documents.
              </p>
            )}
          </div>

          {/* Opt-in Notification Email */}
          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer text-xs text-slate-700 select-none">
            <input
              type="checkbox"
              checked={sendNotificationEmail}
              onChange={(e) => setSendNotificationEmail(e.target.checked)}
              disabled={submitting}
              className="rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b] h-3.5 w-3.5"
            />
            <Mail className="w-3.5 h-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
            <span>
              <strong>Notify Franchisee by Email</strong> (unchecked by default so routine edits do not send duplicate emails)
            </span>
          </label>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || uploadingFile}
            className={
              mode === 'mark_saved'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-semibold'
                : mode === 'mark_cancelled'
                ? 'bg-rose-600 hover:bg-rose-700 text-white font-semibold'
                : 'bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold'
            }
          >
            {submitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" aria-hidden="true" />}
            {mode === 'mark_saved'
              ? 'Confirm & Mark as Saved'
              : mode === 'mark_cancelled'
              ? 'Confirm Cancellation'
              : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
