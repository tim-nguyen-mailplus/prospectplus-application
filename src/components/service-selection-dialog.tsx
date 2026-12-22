'use client';

import { useState, useEffect, useMemo } from 'react';
import { VisualIframeEditor } from './ui/visual-iframe-editor';
import { replaceTemplatePlaceholders, extractUserMobile, extractUserName, extractUserAircallNumber, extractUserTelcodeNumber } from '@/lib/template-replacer';
import { getRepresentativePhoneNumber } from '@/lib/telephony';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { X, Trash2, Inbox, Info, Edit, ChevronDown, ChevronRight, Bell, FileText, ExternalLink, ArrowLeft, Percent, Ban, Award, MapPin } from 'lucide-react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';
import { Loader } from './ui/loader';
import { updateLeadServices, updateLeadStatus, updateContactSendEmail, updateContactInLead, logActivity, getServices, createScfRecord, getFranchiseeByName, updateLeadCommReg, updateLeadDetails, getScfRecords, updateScfRecord, updateScfStatus, getLeadOrCompanyCollection, getLeadFromFirebase } from '@/services/firebase';
import { initiateServicesTrial, submitServiceQuote } from '@/services/netsuite-services-proxy';
import { initiateSignup } from '@/services/netsuite-signup-proxy';
import { useAuth } from '@/hooks/use-auth';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { CalendarIcon, UserPlus, Package, MousePointerClick, CheckCircle2, Circle, Layers, Truck, Building2, Building, Store, Network, Phone, Loader2, Sparkles, Search, Briefcase } from 'lucide-react';
import { getLeadInitialBucket } from '@/lib/lead-stage-analytics';
import { Progress } from '@/components/ui/progress';
import { isBankingServiceSelected, isH2hServiceSelected, getNearbyBanks, saveOrUpdateTaggedAddress, normalizeState, type BankLocationOption } from '@/lib/bank-utils';
import { canAssignToAm } from '@/lib/leave-utils';
import { GoogleAddressInput } from './google-address-input';
import { Calendar } from './ui/calendar';
import { OpenTrackingTips } from '@/components/ui/open-tracking-tips';
import { format, differenceInDays, isWeekend, eachDayOfInterval } from 'date-fns';
import { cn, isScfAcceptedForLead } from '@/lib/utils';
import { isSofEligibleService, isAmStreetService } from '@/lib/standing-order';
import { Switch } from '@/components/ui/switch';
import { ManualScfUploadDialog } from '@/components/manual-scf-upload-dialog';
import { AlertTriangle, Upload } from 'lucide-react';
import { CLEAR_CANCELLATION_FIELDS } from '@/lib/scheduled-cancellation-helper';
import { getQuoteOrSignupPhoneValidationError } from '@/lib/phone-utils';
import type { DateRange } from 'react-day-picker';
import type { Lead, Contact, Franchisee, LeadStatus } from '@/lib/types';
import { ScrollArea } from './ui/scroll-area';
import { AddContactForm } from './add-contact-form';
import { EditPostalAddressDialog } from './edit-postal-address-dialog';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, query, where, doc, updateDoc, getDoc, limit, addDoc } from 'firebase/firestore';
import { generatePricingTable, generateSuburbMapping } from '@/lib/pricing-helpers';
import { encryptLeadId } from '@/lib/localmile-security';
import { isContactEmpty } from '@/lib/contact-utils';
import { normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import { ServiceFrequencySelector } from './service-frequency-selector';
import { authFetch } from '@/lib/auth-fetch';

interface Template {
  id: string;
  name: string;
  subject?: string;
  body?: string;
  htmlContent?: string;
  content?: string;
}

const getSuffixedName = (baseName: string, currentSelections: string[]) => {
  let count = 0;
  for (const s of currentSelections) {
    if (s === baseName || s.startsWith(baseName + ' ')) {
      // Only count exact matches or matches that end with a space and a number
      const suffix = s.substring(baseName.length).trim();
      if (suffix === '' || !isNaN(Number(suffix))) {
        count++;
      }
    }
  }
  return count === 0 ? baseName : `${baseName} ${count + 1}`;
};

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

const VALID_ACCOUNT_MANAGERS = ["Lee Russell", "Kerina Helliwell", "Luke F", "Account Manager"];

const formSchema = z.object({
  selectedServices: z.array(z.string()),
  frequencies: z.record(z.union([z.array(z.string()), z.string()])),
  trialDateRange: z.custom<DateRange>().optional(),
  startDate: z.date().optional(),
  selectedContactId: z.string().optional(),
  selectedContactIds: z.array(z.string()).optional(),
  shipmateContactIds: z.array(z.string()).optional(),
  localmileContactIds: z.array(z.string()).optional(),
  rates: z.record(z.coerce.number().min(0)).optional(),
  rateTypes: z.record(z.enum(['per_service', 'monthly'])).optional(),
  descriptions: z.record(z.string().optional()).optional(),
  serviceDetails: z.record(z.string().optional()).optional(),
  createLocalMileSchedules: z.record(z.boolean().optional()).optional(),
  createLocalMileAccount: z.boolean().optional(),
  createShipMateAccount: z.boolean().optional(),
  chosenPremiumPlan: z.string().default('Merchant'),
  chosenExpressPlan: z.string().optional().default('None'),
  accountType: z.enum(['BAU', 'J2', 'Corporate / Multisite', 'Corporate', 'Multisite', 'Standard']).default('BAU'),
});

type FormValues = z.infer<typeof formSchema>;

interface ServiceSelectionDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead | null;
  mode: 'Free Trial' | 'Signup' | 'Quote' | 'Resend SCF' | 'Confirm Signup' | 'Resell';
  onSuccess?: () => void;
  scfId?: string;
}

export function ServiceSelectionDialog({
  isOpen,
  onOpenChange,
  lead,
  mode: initialMode,
  onSuccess,
  scfId,
}: ServiceSelectionDialogProps) {
  const [mode, setMode] = useState(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, isOpen]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingStep, setSubmittingStep] = useState<string>('');
  const [submittingProgress, setSubmittingProgress] = useState<number>(0);
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [isPostalAddressDialogOpen, setIsPostalAddressDialogOpen] = useState(false);
  const [localLead, setLocalLead] = useState<Lead | null>(lead);
  const [isManualScfUploadOpen, setIsManualScfUploadOpen] = useState(false);
  const [leadScfs, setLeadScfs] = useState<any[]>([]);

  useEffect(() => {
    if (lead?.id) {
      getScfRecords(lead.id).then(setLeadScfs).catch(console.error);
    }
  }, [lead?.id]);

  const acceptedScf = useMemo(() => {
    return (leadScfs || []).find((s: any) =>
      s.status !== 'Cancelled' && (s.status === 'Accepted' || s.status === 'Signed' || s.status === 'Quote Accepted' || !!s.acceptedAt || !!s.signedAt)
    );
  }, [leadScfs]);

  const hasAcceptedScf = Boolean(acceptedScf || (lead && isScfAcceptedForLead(lead)));

  const [isRevisionConfirmed, setIsRevisionConfirmed] = useState(false);
  const [isConfirmReviseQuoteOpen, setIsConfirmReviseQuoteOpen] = useState(false);
  const [pendingValuesForConfirm, setPendingValuesForConfirm] = useState<FormValues | null>(null);
  const [resellUpdateFuelSurcharge, setResellUpdateFuelSurcharge] = useState(false);
  const [resellNewFuelSurchargeRate, setResellNewFuelSurchargeRate] = useState('');
  const [resellDisableAdminFee, setResellDisableAdminFee] = useState(false);
  const [resellProcessCommission, setResellProcessCommission] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setIsRevisionConfirmed(false);
      setIsConfirmReviseQuoteOpen(false);
      setPendingValuesForConfirm(null);
      setResellUpdateFuelSurcharge(false);
      setResellNewFuelSurchargeRate('');
      setResellDisableAdminFee(false);
      setResellProcessCommission(false);
    }
  }, [isOpen]);

  const [selectionType, setSelectionType] = useState<'services' | 'products' | 'both' | null>(null);

  useEffect(() => {
    async function initSelectionType() {
      if (mode === 'Free Trial' || mode === 'Resend SCF' || mode === 'Confirm Signup') {
        setSelectionType('services');
        return;
      }
      if (lead && (lead as any).lastSelectionType) {
        setSelectionType((lead as any).lastSelectionType);
        return;
      }
      if (lead?.id && isOpen) {
        try {
          const scfs = await getScfRecords(lead.id);
          if (scfs && scfs.length > 0) {
            scfs.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
            const latest = scfs[0];
            const hasProds = latest.products && latest.products.length > 0;
            const hasServs = latest.services && latest.services.length > 0;
            if (hasProds && hasServs) {
              setSelectionType('both');
              return;
            } else if (hasProds) {
              setSelectionType('products');
              return;
            } else if (hasServs) {
              setSelectionType('services');
              return;
            }
          }
        } catch (e) {
          console.error("Error determining initial selection type from SCF:", e);
        }
      }
      if (lead?.services && lead.services.length > 0) {
        setSelectionType('services');
        return;
      }
      if ((lead as any)?.scheduledServiceChange?.services && (lead as any).scheduledServiceChange.services.length > 0) {
        setSelectionType('services');
        return;
      }
      setSelectionType(null);
    }

    if (isOpen) {
      initSelectionType();
      setSkipEmail(false);
    }
  }, [mode, isOpen, lead]);

  useEffect(() => {
    setLocalLead(lead);
  }, [lead]);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [availableServices, setAvailableServices] = useState<{ internalId: number | string, label: string }[]>([]);
  const [rawServices, setRawServices] = useState<any[]>([]);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [skipEmail, setSkipEmail] = useState(false);
  const [emailPreviewData, setEmailPreviewData] = useState({
    to: '',
    cc: '',
    bcc: '',
    subject: '',
    html: '',
    scfId: '',
    primaryColor: '#095C7B',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    logoUrl: '',
    senderEmail: '',
    notifyOnOpen: true
  });
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [franchiseeEmail, setFranchiseeEmail] = useState('');
  const [accountManagerEmail, setAccountManagerEmail] = useState('');
  const [partnerLocations, setPartnerLocations] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>(lead?.bankLocationId || '');
  const [selectedBank, setSelectedBank] = useState<any | null>(null);
  const [bankSearchQuery, setBankSearchQuery] = useState<string>('');
  const [h2hAddress, setH2hAddress] = useState<any | null>(null);

  const [lpoChildFranchiseeEmails, setLpoChildFranchiseeEmails] = useState<string>('');

  const isLpoProcessLead = Boolean(
    lead?.bucket === 'lpo_network' ||
    (lead?.bucket as string)?.toLowerCase() === 'lpo_network' ||
    lead?.bucket === 'LPO Network' ||
    (lead as any)?.source === 'LPO Lead Conversion' ||
    lead?.leadSource === 'LPO Expressions of Interest' ||
    lead?.lpoLeadId ||
    (lead as any)?.linkedLpoLeadId
  );

  const [availableChildLeads, setAvailableChildLeads] = useState<Lead[]>([]);
  const [selectedChildLeadIds, setSelectedChildLeadIds] = useState<Set<string>>(new Set());
  const [replicateServicesToChildLeads, setReplicateServicesToChildLeads] = useState<boolean>(true);
  const [preparedChildScfPayload, setPreparedChildScfPayload] = useState<any>(null);
  const [preparedServiceSelections, setPreparedServiceSelections] = useState<any[]>([]);

  useEffect(() => {
    async function fetchMultiSiteChildLeads() {
      if (!isOpen || !lead?.id || isLpoProcessLead) {
        setAvailableChildLeads([]);
        setSelectedChildLeadIds(new Set());
        return;
      }
      try {
        const parentId = lead.isParentLead ? lead.id : (lead.parentLeadId || lead.id);
        const childMap = new Map<string, Lead>();

        if (parentId) {
          const qChildLeads = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentId));
          const qChildComps = query(collection(firestore, 'companies'), where('parentLeadId', '==', parentId));
          const [snapLeads, snapComps] = await Promise.all([getDocs(qChildLeads), getDocs(qChildComps)]);

          [...snapLeads.docs, ...snapComps.docs].forEach(d => {
            const data = d.data();
            if (d.id !== lead.id && d.id !== parentId && !data.isParentLead) {
              childMap.set(d.id, { id: d.id, ...data } as Lead);
            }
          });
        }

        if (lead.createdChildLeadIds && Array.isArray(lead.createdChildLeadIds)) {
          for (const cId of lead.createdChildLeadIds) {
            if (cId !== lead.id && cId !== parentId && !childMap.has(cId)) {
              try {
                let cSnap = await getDoc(doc(firestore, 'leads', cId));
                if (!cSnap.exists()) cSnap = await getDoc(doc(firestore, 'companies', cId));
                if (cSnap.exists()) {
                  const cData = cSnap.data();
                  if (!cData?.isParentLead) {
                    childMap.set(cSnap.id, { id: cSnap.id, ...cData } as Lead);
                  }
                }
              } catch (e) { }
            }
          }
        }

        const childArray = Array.from(childMap.values());
        setAvailableChildLeads(childArray);
        setSelectedChildLeadIds(new Set());
      } catch (err) {
        console.warn('Error fetching multi-site child leads:', err);
      }
    }

    fetchMultiSiteChildLeads();
  }, [isOpen, lead?.id, isLpoProcessLead]);

  const processMultiSiteChildLeads = async (
    targetStatus: LeadStatus,
    scfDataToCopy?: any,
    serviceSelectionsToCopy?: any[]
  ) => {
    if (selectedChildLeadIds.size === 0 || !lead) return;

    const selectedIds = Array.from(selectedChildLeadIds);
    console.log(`[Multi-Site Batch Action] Applying ${targetStatus} to ${selectedIds.length} child leads:`, selectedIds);

    for (const childId of selectedIds) {
      try {
        const childDoc = availableChildLeads.find(c => c.id === childId);
        if (!childDoc) continue;

        const nowIso = new Date().toISOString();

        if (replicateServicesToChildLeads && serviceSelectionsToCopy && serviceSelectionsToCopy.length > 0) {
          const childRef = doc(firestore, 'leads', childId);
          await updateDoc(childRef, {
            services: serviceSelectionsToCopy,
            serviceOption: (lead as any).serviceOption || 'corporate',
            selectedServiceOption: lead.selectedServiceOption || 'corporate',
            updatedAt: nowIso
          }).catch(err => console.warn(`Could not replicate services for child ${childId}:`, err));

          if (scfDataToCopy) {
            const childScfPayload = {
              ...scfDataToCopy,
              companyName: childDoc.companyName || (childDoc as any).businessName || '',
              franchisee: childDoc.franchisee || '',
              franchisee_id: childDoc.franchisee_id || (childDoc as any).franchiseeInternalId || '',
              createdAt: nowIso,
              updatedAt: nowIso
            };

            // Deduplication: reuse active pending SCF for child if one already exists
            const existingChildScfs = await getScfRecords(childId);
            const activeChildScfs = (existingChildScfs || []).filter((s: any) => s.status !== 'Cancelled');
            const pendingChildScf = activeChildScfs.find((s: any) => s.status === 'Pending');

            let childScfId: string;
            if (pendingChildScf) {
              childScfId = pendingChildScf.id;
              await updateScfRecord(childId, childScfId, childScfPayload);
              for (const oldScf of activeChildScfs) {
                if (oldScf.id !== childScfId) {
                  await updateScfStatus(childId, oldScf.id, 'Cancelled', `Superseded by updated child quote SCF (${childScfId})`).catch(() => { });
                }
              }
            } else {
              childScfId = await createScfRecord(childId, childScfPayload);
            }
            const childScfUrl = `${window.location.origin}/scf/${childScfId}`;
            await updateLeadCommReg(childId, childDoc.commRegId || '', childScfUrl).catch(() => { });
          }
        }

        await updateLeadStatus(childId, targetStatus, undefined, {
          source: targetStatus === 'Won' ? 'signup' : undefined,
          author: userProfile?.displayName || user?.displayName || user?.email || undefined,
          authorEmail: user?.email || userProfile?.email || undefined,
          authorUid: user?.uid || userProfile?.uid || undefined,
        });

        await logActivity(childId, {
          type: 'Update',
          notes: `Processed multi-site action: ${mode} (${targetStatus}) replicated from parent/linked account ${lead.companyName} (${lead.id}).`,
          author: user?.displayName || user?.email || 'Unknown User'
        });
      } catch (childErr) {
        console.error(`Failed to process multi-site child lead ${childId}:`, childErr);
      }
    }
  };

  const computeServicesMrr = (servicesList: any[] = []) => {
    return servicesList.reduce((sum, s) => {
      const rate = Number(s?.rate ?? s?.price ?? 0);
      if (!Number.isFinite(rate) || rate <= 0) return sum;
      const freq = s?.frequency ?? s?.freq;
      if (freq === 'Adhoc' || (typeof freq === 'string' && freq.toLowerCase() === 'adhoc')) {
        return sum + Math.round(rate * 4.33 * 100) / 100;
      }
      const daysCount = Array.isArray(freq)
        ? freq.length
        : (typeof freq === 'string' ? freq.split(',').map((d: string) => d.trim()).filter(Boolean).length : 0);
      return sum + Math.round(rate * daysCount * 4.33 * 100) / 100;
    }, 0);
  };

  const autoResolvePendingCsAndCancellationRequests = async (
    targetLead: Lead,
    serviceSelectionsToSummarize?: any[],
    scfIdUsed?: string
  ) => {
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || user?.displayName || user?.email || 'System';
      const userEmail = user?.email || userProfile?.email || '';
      const userUid = user?.uid || userProfile?.uid || '';
      const userRole = userProfile?.role || '';
      const processedAt = new Date().toISOString();
      const serviceSummary = serviceSelectionsToSummarize && serviceSelectionsToSummarize.length > 0
        ? serviceSelectionsToSummarize.map(s => `${s.name} (${Array.isArray(s.frequency) ? s.frequency.join(',') : s.frequency})`).join(', ')
        : 'Updated Services';

      const previousMRR = computeServicesMrr(targetLead.services || []);
      const newMRR = computeServicesMrr(serviceSelectionsToSummarize || []);
      const mrrDelta = Math.round((newMRR - previousMRR) * 100) / 100;
      const commissionFlag = isCustomerSuccessOrAdmin ? resellProcessCommission : false;
      const commNoteSuffix = commissionFlag ? ' | Commission: Yes (Tracked)' : '';

      const leadIds = new Set<string>([
        targetLead.id,
        (targetLead as any).internalid,
        (targetLead as any).internalId,
        (targetLead as any).netsuiteId,
        targetLead.prospectPlusId,
      ].filter(Boolean).map(String));

      // 1. Resolve matching Pending requests in 'cs_requests'
      const csSnap = await getDocs(collection(firestore, 'cs_requests'));
      const matchingCsDocs = csSnap.docs.filter(d => {
        const data = d.data();
        if (data.status !== 'Pending') return false;
        const dLeadId = String(data.leadId || '');
        const dNsId = String(data.netsuiteId || '');
        const dPpId = String(data.prospectPlusId || '');
        return leadIds.has(dLeadId) || leadIds.has(dNsId) || leadIds.has(dPpId);
      });

      for (const docSnap of matchingCsDocs) {
        await updateDoc(docSnap.ref, {
          status: 'Saved',
          saveStrategy: 'Change Frequency & Update Price',
          origin: 'cs_request',
          isResell: true,
          scfId: scfIdUsed || null,
          processCommission: commissionFlag,
          isEligibleForCommission: commissionFlag,
          previousMRR,
          newMRR,
          mrrDelta,
          notes: (docSnap.data().notes ? `${docSnap.data().notes}\n` : '') + `[Retention Processed]: Customer retained via Resell workflow (${serviceSummary}).${commNoteSuffix}`,
          processedBy: userDisplayName,
          processedByEmail: userEmail,
          processedByUid: userUid,
          processedByRole: userRole,
          processedAt,
          updatedAt: processedAt
        }).catch(err => console.warn('[ServiceSelectionDialog] Error updating cs_requests doc:', err));
      }

      // 2. Resolve matching Pending requests in 'cancellations'
      const cancelSnap = await getDocs(collection(firestore, 'cancellations'));
      const matchingCancelDocs = cancelSnap.docs.filter(d => {
        const data = d.data();
        if (data.status !== 'Pending') return false;
        const dLeadId = String(data.leadId || '');
        const dNsId = String(data.netsuiteId || '');
        return leadIds.has(dLeadId) || leadIds.has(dNsId);
      });

      for (const docSnap of matchingCancelDocs) {
        await updateDoc(docSnap.ref, {
          status: 'Saved',
          saveStrategy: 'Change Frequency & Update Price',
          origin: 'cs_request',
          isResell: true,
          scfId: scfIdUsed || null,
          processCommission: commissionFlag,
          isEligibleForCommission: commissionFlag,
          previousMRR,
          newMRR,
          mrrDelta,
          notes: (docSnap.data().notes ? `${docSnap.data().notes}\n` : '') + `[Retention Processed]: Customer retained via Resell workflow (${serviceSummary}).${commNoteSuffix}`,
          processedBy: userDisplayName,
          processedByEmail: userEmail,
          processedByUid: userUid,
          processedByRole: userRole,
          processedAt,
          updatedAt: processedAt
        }).catch(err => console.warn('[ServiceSelectionDialog] Error updating cancellations doc:', err));
      }

      // 3. If no pending CS/Cancellation request existed and a CS/Admin user processed the resell,
      //    create a Direct Resell record in 'cs_requests' so it is captured in CS Resell reporting.
      if (matchingCsDocs.length === 0 && matchingCancelDocs.length === 0 && (isCustomerSuccessOrAdmin || commissionFlag)) {
        await addDoc(collection(firestore, 'cs_requests'), {
          leadId: targetLead.id,
          prospectPlusId: targetLead.prospectPlusId || null,
          netsuiteId: (targetLead as any).netsuiteId || (targetLead as any).internalid || null,
          companyName: targetLead.companyName || 'Customer',
          franchisee: targetLead.franchisee || null,
          franchiseeName: targetLead.franchisee || null,
          requestType: 'Resell',
          origin: 'direct_resell',
          isResell: true,
          status: 'Saved',
          saveStrategy: 'Direct Resell (No Prior CS Request)',
          scfId: scfIdUsed || null,
          processCommission: commissionFlag,
          isEligibleForCommission: commissionFlag,
          previousMRR,
          newMRR,
          mrrDelta,
          originalServices: targetLead.services || [],
          updatedServices: serviceSelectionsToSummarize || [],
          requestedDate: processedAt,
          requestedBy: userDisplayName,
          processedBy: userDisplayName,
          processedByEmail: userEmail,
          processedByUid: userUid,
          processedByRole: userRole,
          processedAt,
          createdAt: processedAt,
          updatedAt: processedAt,
          notes: `[Direct Resell Processed]: Processed by ${userDisplayName} without a prior CS Request (${serviceSummary}).${commNoteSuffix}`
        }).catch(err => console.warn('[ServiceSelectionDialog] Error creating direct resell cs_requests doc:', err));
      }

      // 3. Archive any prior cancellation details into Activity History, then clear cancellation & service change flags
      const compRef = doc(firestore, 'companies', targetLead.id);
      const leadRef = doc(firestore, 'leads', targetLead.id);
      const [compSnap, lSnap] = await Promise.all([getDoc(compRef), getDoc(leadRef)]);
      const existingData: Record<string, any> =
        (compSnap.exists() ? compSnap.data() : null) ||
        (lSnap.exists() ? lSnap.data() : null) ||
        (targetLead as any) ||
        {};

      const hadPriorCancellation = Boolean(
        existingData.cancellationRequested ||
        existingData.scheduledCancellation ||
        existingData.cancellationDate ||
        existingData.cancellationdate ||
        existingData.trueServiceCancellationDate ||
        existingData.cancellationTheme ||
        existingData.cancellationCategory ||
        existingData.cancellationReason ||
        existingData.serviceCancelledOnDate ||
        existingData.serviceCancelledBy ||
        existingData.cancellationProcessedAt ||
        existingData.cancellationNotes ||
        String(existingData.status || '').toLowerCase().includes('lost')
      );

      if (hadPriorCancellation) {
        const stopDate =
          existingData.scheduledCancellation?.cancellationDate ||
          existingData.cancellationDate ||
          existingData.cancellationdate ||
          existingData.trueServiceCancellationDate ||
          '';
        const cancelledOn = existingData.serviceCancelledOnDate || '';
        const cancelledBy =
          existingData.serviceCancelledBy ||
          existingData.cancellationProcessedBy ||
          existingData.scheduledCancellation?.processedBy ||
          '';
        const reasonParts = [
          existingData.cancellationTheme,
          existingData.cancellationCategory || existingData.cancellationWhy,
          existingData.cancellationReason,
        ].filter(Boolean);
        const detailLines: string[] = [
          `Previous cancellation details archived and cleared upon sending Resell quote (${serviceSummary}).`,
        ];
        if (existingData.status) detailLines.push(`Previous Status: ${existingData.status}`);
        if (stopDate) detailLines.push(`Stop Date: ${stopDate}`);
        if (cancelledOn) detailLines.push(`Service Cancelled On: ${cancelledOn}`);
        if (cancelledBy) detailLines.push(`Cancelled By: ${cancelledBy}`);
        if (reasonParts.length > 0) detailLines.push(`Reason: ${reasonParts.join(' > ')}`);
        if (existingData.cancellationNotes) detailLines.push(`Cancellation Notes: ${existingData.cancellationNotes}`);

        await logActivity(targetLead.id, {
          type: 'Update',
          notes: detailLines.join('\n'),
          author: userDisplayName,
        }).catch(err => console.warn('[ServiceSelectionDialog] Error logging archived cancellation activity:', err));
      }

      const isCurrentlyLost =
        existingData.status === 'Lost' ||
        existingData.status === 'Lost Customer' ||
        String(existingData.status || '').toLowerCase().includes('lost');

      const resetFlags: Record<string, any> = {
        ...CLEAR_CANCELLATION_FIELDS,
        serviceChangeRequested: false,
        ...(isCurrentlyLost
          ? { status: 'Quote Sent', customerStatus: 'Quote Sent' }
          : { customerStatus: 'Won' }),
      };
      if (compSnap.exists()) await updateDoc(compRef, resetFlags).catch(() => { });
      if (lSnap.exists()) await updateDoc(leadRef, resetFlags).catch(() => { });
    } catch (err) {
      console.warn('[ServiceSelectionDialog] Error auto-resolving CS/Cancellation requests:', err);
    }
  };

  const isLpoNetworkBucket = lead?.bucket === 'lpo_network' || (lead?.bucket as string)?.toLowerCase() === 'lpo_network' || lead?.bucket === 'LPO Network';

  const resolveLpoCcEmails = async (baseCc: string) => {
    let ccList = baseCc ? baseCc.split(',').map(s => s.trim()).filter(Boolean) : [];

    if (!isLpoProcessLead || !lead?.id) return baseCc;

    try {
      const parentId = lead.isParentLead ? lead.id : (lead.parentLeadId || lead.id);
      const childDocs: any[] = [];

      if (parentId) {
        const qChild = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentId));
        const childSnap = await getDocs(qChild);
        childSnap.docs.forEach(d => childDocs.push({ id: d.id, ...d.data() }));
      }

      const createdChildIds = lead.createdChildLeadIds || [];
      if (Array.isArray(createdChildIds)) {
        for (const childId of createdChildIds) {
          if (!childDocs.some(d => d.id === childId)) {
            try {
              const cSnap = await getDoc(doc(firestore, 'leads', childId));
              if (cSnap.exists()) childDocs.push({ id: cSnap.id, ...cSnap.data() });
            } catch (e) { }
          }
        }
      }

      const franSnap = await getDocs(collection(firestore, 'franchisees'));
      const franchiseesList = franSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));

      for (const childData of childDocs) {
        if (childData.id === lead.id) continue;

        let emailFound = childData.franchiseeEmail;

        if (!emailFound) {
          const childZeeId = childData.franchisee_id || childData.franchiseeInternalId;
          const childZeeName = childData.franchisee;

          const matchedZee = franchiseesList.find(f =>
            (childZeeId && (String(f.id) === String(childZeeId) || String(f.internalid) === String(childZeeId) || String(f.internalId) === String(childZeeId))) ||
            (childZeeName && f.name?.toLowerCase().trim() === childZeeName?.toLowerCase().trim())
          );

          if (matchedZee?.email) {
            emailFound = matchedZee.email;
          }
        }

        if (!emailFound && childData.customerServiceEmail && childData.customerServiceEmail.includes('@mailplus.com.au')) {
          emailFound = childData.customerServiceEmail;
        }

        if (emailFound && !ccList.includes(emailFound)) {
          ccList.push(emailFound);
        }
      }
    } catch (err) {
      console.warn('Error resolving child franchisee CC emails for LPO lead:', err);
    }

    return ccList.join(', ');
  };

  const triggerNetSuiteQuoteForChildLeads = async (
    parentLead: Lead,
    quotePayload: {
      operation: string;
      services: any[];
      commDateVal: string;
      amNameVal: string;
      salesRepId: string;
      contactIdVal: string;
      salesRecordIdVal: string;
      createShipMateAccount?: boolean;
    }
  ) => {
    try {
      const parentId = parentLead.isParentLead ? parentLead.id : (parentLead.parentLeadId || parentLead.id);
      const childDocs: any[] = [];

      const qChild = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentId));
      const childSnap = await getDocs(qChild);
      childSnap.docs.forEach(d => childDocs.push({ id: d.id, ...d.data() }));

      if (parentLead.createdChildLeadIds && Array.isArray(parentLead.createdChildLeadIds)) {
        for (const cId of parentLead.createdChildLeadIds) {
          if (!childDocs.some(cd => cd.id === cId)) {
            try {
              const cSnap = await getDoc(doc(firestore, 'leads', cId));
              if (cSnap.exists()) {
                childDocs.push({ id: cSnap.id, ...cSnap.data() });
              }
            } catch (e) { }
          }
        }
      }

      console.log(`[LPO Child NetSuite 1900] Triggering API 1900 for ${childDocs.length} child lead(s) of parent ${parentId}`);

      for (const child of childDocs) {
        const childNsId = child.netsuiteId || child.internalid || (child.id && /^\d+$/.test(String(child.id)) ? String(child.id) : null);
        if (childNsId) {
          console.log(`[LPO Child NetSuite 1900 Call] Child ${child.id} -> NetSuite Customer ID: ${childNsId}`);

          submitServiceQuote({
            operation: quotePayload.operation as any,
            customerId: String(childNsId),
            contactId: quotePayload.contactIdVal,
            salesRecordId: child.salesRecordInternalId || quotePayload.salesRecordIdVal,
            salesRepId: quotePayload.salesRepId,
            services: quotePayload.services,
            commDate: quotePayload.commDateVal,
            accountManagerName: quotePayload.amNameVal,
            userEmail: user?.email || userProfile?.email || undefined,
            createShipMateAccount: quotePayload.createShipMateAccount,
          })
            .then(async (nsRes) => {
              console.log(`[LPO Child NetSuite 1900 Response] Child ${child.id} (${childNsId}):`, nsRes);
              if (nsRes.success && nsRes.commRegId && nsRes.dynamicScfUrl) {
                await updateLeadCommReg(child.id, nsRes.commRegId, nsRes.dynamicScfUrl);
              }
              await logActivity(child.id, {
                type: 'Update',
                notes: `NetSuite API 1900 quote sync triggered for LPO child lead (NetSuite Customer ID: ${childNsId}).`,
                author: 'System'
              });
            })
            .catch(async (err) => {
              console.error(`[LPO Child NetSuite 1900 Error] Child ${child.id}:`, err);
            });
        } else {
          console.warn(`[LPO Child NetSuite 1900 Skip] Child Lead ${child.id} does not have a numeric NetSuite ID yet.`);
        }
      }
    } catch (err) {
      console.error('Error triggering NetSuite API 1900 for LPO child leads:', err);
    }
  };

  useEffect(() => {
    setLocalLead(lead);
  }, [lead]);

  useEffect(() => {
    if (isOpen && lead) {
      resolveLpoCcEmails(franchiseeEmail).then(resolvedCc => {
        if (resolvedCc) {
          setLpoChildFranchiseeEmails(resolvedCc);
          setEmailPreviewData(prev => ({
            ...prev,
            cc: resolvedCc
          }));
        }
      });
    }
  }, [isOpen, lead, franchiseeEmail]);

  useEffect(() => {
    if (!isOpen) return;
    async function fetchPartnerLocations() {
      try {
        const snap = await getDocs(collection(firestore, 'partner_locations'));
        const locs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setPartnerLocations(locs);

        const currentLead = localLead || lead;
        const targetId = currentLead?.bankLocationId || (currentLead as any)?.bankLocation?.id;
        const targetName = currentLead?.bankLocationName || (currentLead as any)?.bankLocation?.name;

        if (targetId) {
          const pre = locs.find(l => l.id === targetId || (l as any).internalId === targetId);
          if (pre) {
            setSelectedBank(pre);
            setSelectedBankId(pre.id || (pre as any).internalId);
          }
        } else if (targetName) {
          const pre = locs.find(l => (l as any).name?.toLowerCase() === targetName.toLowerCase() || (l as any).locationName?.toLowerCase() === targetName.toLowerCase());
          if (pre) {
            setSelectedBank(pre);
            setSelectedBankId(pre.id || (pre as any).internalId);
          }
        }
      } catch (err) {
        console.error('Error fetching partner locations:', err);
      }
    }
    fetchPartnerLocations();
  }, [isOpen, lead, localLead]);

  useEffect(() => {
    const resolveAmEmail = async () => {
      const amAssigned = lead?.accountManagerAssigned;
      if (!amAssigned) {
        setAccountManagerEmail('');
        return;
      }
      try {
        const usersRef = collection(firestore, 'users');
        // Try UID
        const docRef = doc(usersRef, amAssigned);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists() && docSnap.data()?.email) {
          setAccountManagerEmail(docSnap.data().email);
          return;
        }
        // Try displayName
        const qDisplayName = query(usersRef, where('displayName', '==', amAssigned));
        const snapDisplayName = await getDocs(qDisplayName);
        if (!snapDisplayName.empty && snapDisplayName.docs[0].data()?.email) {
          setAccountManagerEmail(snapDisplayName.docs[0].data().email);
          return;
        }
        // Check all docs
        const qAll = query(usersRef);
        const snapAll = await getDocs(qAll);
        const name = amAssigned.toLowerCase();
        const found = snapAll.docs.find(d => {
          const data = d.data();
          const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
          const dispName = (data.displayName || '').toLowerCase();
          const emailName = (data.email || '').split('@')[0].toLowerCase();
          return fullName === name || dispName === name || emailName === name || d.id === amAssigned;
        });
        if (found && found.data()?.email) {
          setAccountManagerEmail(found.data().email);
        } else {
          setAccountManagerEmail('');
        }
      } catch (error) {
        console.error("Error resolving AM email", error);
      }
    };
    resolveAmEmail();
  }, [lead?.accountManagerAssigned]);
  const [isSending, setIsSending] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [isTemplatePopoverOpen, setIsTemplatePopoverOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<string>('custom');
  const [currentFuelSurchargeRate, setCurrentFuelSurchargeRate] = useState<number | null>(null);
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const isCustomerSuccessOrAdmin = useMemo(() => {
    const role = (userProfile?.role || '').toLowerCase().trim();
    return ['customer success', 'customer_success', 'admin', 'superadmin', 'super user'].includes(role);
  }, [userProfile?.role]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/surcharges')
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (!cancelled && data) {
          const rate = data.latest?.rate ?? data.resolvedRate;
          if (typeof rate === 'number' && !isNaN(rate)) {
            setCurrentFuelSurchargeRate(rate);
          }
        }
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, []);

  const groupedTemplates = useMemo(() => {
    const groups: { campaignId: string; campaignName: string; templates: Template[] }[] = [];

    campaigns.forEach(camp => {
      const campTemplates = templates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id));
      if (campTemplates.length > 0) {
        groups.push({
          campaignId: camp.id,
          campaignName: camp.name || 'Unnamed Campaign',
          templates: campTemplates,
        });
      }
    });

    const linkedTemplateIds = new Set([
      ...campaigns.map(c => c.templateId),
      ...campaigns.flatMap(c => c.emailTemplateIds || [])
    ]);
    const unlinkedTemplates = templates.filter(t => !linkedTemplateIds.has(t.id));
    if (unlinkedTemplates.length > 0) {
      groups.push({
        campaignId: 'unlinked',
        campaignName: 'Unlinked Templates',
        templates: unlinkedTemplates,
      });
    }

    return groups;
  }, [templates, campaigns]);

  const groupedUsers = useMemo(() => {
    let filtered = allUsers.filter(u => u.email && !u.disabled);

    const loggedInRoles = userProfile?.assignedRoles || (userProfile?.activeRole ? [userProfile.activeRole] : []);
    const hasRole = (roleNames: string[]) => {
      return loggedInRoles.some(r => roleNames.map(rn => rn.toLowerCase().trim()).includes(r?.toLowerCase().trim()));
    };

    const isAccountManagerUser = hasRole(['Account Manager', 'Account Managers', 'account managers']);
    const isDialerUser = hasRole(['user', 'Dialer', 'dialers']);

    const userHasRole = (u: any, roleNames: string[]) => {
      const normalizedNames = roleNames.map(name => name.toLowerCase().trim());
      const rolesToCheck = [
        ...(u.assignedRoles || []),
        u.activeRole,
        u.defaultRole,
        u.role
      ].filter(Boolean).map((r: string) => r.toLowerCase().trim());
      return rolesToCheck.some(r => normalizedNames.includes(r));
    };

    if (isAccountManagerUser) {
      filtered = filtered.filter(u => userHasRole(u, ['Account Manager', 'Account Managers', 'account managers', 'Sales Manager']));
    } else if (isDialerUser) {
      filtered = filtered.filter(u => userHasRole(u, ['user', 'Dialer', 'dialers', 'Account Manager', 'Account Managers', 'account managers', 'Sales Manager']));
    }

    const getGroupRoleName = (u: any): string => {
      const primaryRole = u.activeRole || u.defaultRole || u.role || (u.assignedRoles && u.assignedRoles[0]) || 'Other';
      const lower = primaryRole.toLowerCase().trim();
      if (lower === 'admin') return 'Admin';
      if (lower === 'user' || lower === 'dialer' || lower === 'dialers') return 'Dialer';
      if (lower === 'field sales' || lower === 'field sales admin' || lower === 'dashback') return 'Field Sales';
      if (lower === 'lead gen' || lower === 'lead gen admin') return 'Lead Gen';
      if (lower === 'account manager' || lower === 'account managers') return 'Account Manager';
      if (lower === 'customer success' || lower === 'customer service') return 'Customer Success/Service';
      if (lower === 'super user') return 'Super User';
      if (lower === 'sales manager') return 'Sales Manager';
      if (lower === 'franchisee') return 'Franchisee';
      if (lower.startsWith('finance')) return 'Finance';
      if (lower === 'operations') return 'Operations';
      return primaryRole.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    };

    const groups: Record<string, any[]> = {};
    filtered.forEach(u => {
      const groupName = getGroupRoleName(u);
      if (!groups[groupName]) {
        groups[groupName] = [];
      }
      groups[groupName].push(u);
    });

    Object.keys(groups).forEach(groupName => {
      groups[groupName].sort((a, b) => {
        const nameA = (a.displayName || a.email || '').toLowerCase();
        const nameB = (b.displayName || b.email || '').toLowerCase();
        return nameA.localeCompare(nameB);
      });
    });

    const sortedGroupNames = Object.keys(groups).sort((a, b) => a.localeCompare(b));
    return sortedGroupNames.map(name => ({
      name,
      users: groups[name]
    }));
  }, [allUsers, userProfile]);
  const [products, setProducts] = useState<any[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [pricePlan, setPricePlan] = useState('Premium Merchant');
  const [availablePricePlans, setAvailablePricePlans] = useState<string[]>(['Premium Merchant', 'Standard', 'Enterprise']);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [surchargeRates, setSurchargeRates] = useState<{ express: number, premium: number } | null>(null);

  const [franchisee, setFranchisee] = useState<Franchisee | null>(null);
  const [isPremiumEligible, setIsPremiumEligible] = useState<boolean>(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      selectedServices: [],
      frequencies: {},
      rates: {},
      rateTypes: {},
      descriptions: {},
      serviceDetails: {},
      createLocalMileSchedules: {},
      createLocalMileAccount: false,
      createShipMateAccount: false,
      selectedContactIds: [],
      shipmateContactIds: [],
      localmileContactIds: [],
      chosenPremiumPlan: 'Merchant',
      chosenExpressPlan: 'None',
    },
  });

  useEffect(() => {
    if (isOpen && (selectionType === 'products' || selectionType === 'both')) {
      const currentServices = form.getValues('selectedServices') || [];
      if (!currentServices.includes('MP Parcel Pickup')) {
        form.setValue('selectedServices', [...currentServices, 'MP Parcel Pickup']);
      }
      const currentRates = form.getValues('rates') || {};
      if (currentRates['MP Parcel Pickup'] === undefined) {
        form.setValue('rates', { ...currentRates, 'MP Parcel Pickup': 0 });
      }
      const currentFreqs = form.getValues('frequencies') || {};
      if (!currentFreqs['MP Parcel Pickup']) {
        form.setValue('frequencies', { ...currentFreqs, 'MP Parcel Pickup': 'Adhoc' });
      }
    }
  }, [selectionType, isOpen, form]);

  useEffect(() => {
    const activeLead = localLead || lead;
    if (activeLead) {
      setContacts((activeLead.contacts || []).filter(c => !isContactEmpty(c)));
      const fetchFran = async () => {
        let f: Franchisee | null = null;
        const effectiveFranId = activeLead.franchisee_id || (activeLead.franchisee && !isNaN(Number(activeLead.franchisee)) ? String(activeLead.franchisee) : null);
        if (effectiveFranId) {
          try {
            const fIdStr = String(effectiveFranId).trim();
            const fDoc = await getDoc(doc(firestore, 'franchisees', fIdStr));
            if (fDoc.exists()) {
              f = { internalId: fDoc.id, ...fDoc.data() } as Franchisee;
            } else {
              const q1 = query(collection(firestore, 'franchisees'), where('internalId', '==', fIdStr), limit(1));
              const snap1 = await getDocs(q1);
              if (!snap1.empty) {
                f = { internalId: snap1.docs[0].id, ...snap1.docs[0].data() } as Franchisee;
              } else if (!isNaN(Number(fIdStr))) {
                const q2 = query(collection(firestore, 'franchisees'), where('internalId', '==', Number(fIdStr)), limit(1));
                const snap2 = await getDocs(q2);
                if (!snap2.empty) {
                  f = { internalId: snap2.docs[0].id, ...snap2.docs[0].data() } as Franchisee;
                }
              }
            }
          } catch (e) {
            console.error("Error fetching franchisee by id:", e);
          }
        }
        if (!f && activeLead.franchisee && activeLead.franchisee !== 'Unassigned') {
          f = await getFranchiseeByName(activeLead.franchisee);
        }
        if (f) {
          setFranchisee(f);
          if (f.email) setFranchiseeEmail(f.email);

          const addrObj: any = (typeof activeLead.address === 'object' && activeLead.address)
            ? activeLead.address
            : ((activeLead as any).customerAddress || {});
          const leadSuburb = String(addrObj.city || addrObj.suburb || (activeLead as any).city || (activeLead as any).suburb || '').trim().toUpperCase();
          const leadState = normalizeState(String(addrObj.state || activeLead.state || '').trim()).toUpperCase();
          const leadPostcode = String(addrObj.zip || addrObj.postcode || addrObj.postalCode || (activeLead as any).zip || (activeLead as any).postcode || '').trim();

          let starTrackList: any[] = [];
          if (Array.isArray(f.starTrackSuburbsJson)) {
            starTrackList = f.starTrackSuburbsJson;
          } else if (typeof f.starTrackSuburbsJson === 'string' && f.starTrackSuburbsJson) {
            try {
              const parsed = JSON.parse(f.starTrackSuburbsJson);
              if (Array.isArray(parsed)) starTrackList = parsed;
            } catch {
              starTrackList = [];
            }
          }

          const eligible = starTrackList.some((mapping: any) => {
            const mapSuburb = String(mapping?.suburbs || mapping?.suburb || '').trim().toUpperCase();
            const mapState = normalizeState(String(mapping?.state || '').trim()).toUpperCase();
            const mapPostcode = String(mapping?.post_code ?? mapping?.postcode ?? '').trim();
            return (
              Boolean(leadSuburb && mapSuburb === leadSuburb) &&
              Boolean(!leadState || !mapState || mapState === leadState) &&
              Boolean(leadPostcode && mapPostcode === leadPostcode)
            );
          });
          setIsPremiumEligible(eligible);
        } else {
          setFranchisee(null);
          setIsPremiumEligible(false);
        }
      };
      fetchFran();
    }
  }, [lead, localLead]);

  useEffect(() => {
    getServices().then((services) => {
      setRawServices(services);
      const formattedServices = services.map(s => {
        const rawLabel = s.code || s.name || s.id;
        const label = (isLpoProcessLead && String(rawLabel).trim().toLowerCase() === 'additional mail bag')
          ? 'Additional LPO Bag'
          : rawLabel;
        return {
          internalId: s.id,
          label
        };
      });
      if (isLpoProcessLead && !formattedServices.some(s => s.label === 'Additional LPO Bag')) {
        const lpoBagMatch = services.find(s =>
          String(s.netsuiteItemName || s.itemName || s.name || '').trim().toLowerCase() === 'additional lpo bag' ||
          String(s.code || '').trim() === '10910'
        );
        formattedServices.push({
          internalId: lpoBagMatch?.id || '10910',
          label: 'Additional LPO Bag'
        });
      }
      formattedServices.sort((a, b) => a.label.localeCompare(b.label));
      setAvailableServices(formattedServices);
    });
  }, [isLpoProcessLead]);

  useEffect(() => {
    if ((mode === 'Quote' || mode === 'Signup' || mode === 'Resell') && isOpen) {
      const fetchSurcharge = async () => {
        try {
          const res = await fetch('/api/surcharge');
          const data = await res.json();
          if (data && !data.error) {
            setSurchargeRates(data);
          }
        } catch (error) {
          console.error("Error fetching surcharge rates:", error);
        }
      };
      fetchSurcharge();

      const fetchProducts = async () => {
        setProductsLoading(true);
        try {
          const EXCLUDED_PRODUCTS = [
            "MailPlus Premium - Small Merchant 1kg (D: REM)",
            "MailPlus Premium - Medium Merchant 3kg (D: REM)",
            "MailPlus Premium - Large Merchant 5kg (D: REM)"
          ];

          let rawProducts: any[] = [];
          try {
            const res = await authFetch('/api/admin/products');
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data.products)) {
                rawProducts = data.products.filter(
                  (p: any) => p.isActive !== false && String(p.deliverySpeed || '').toLowerCase() === 'premium'
                );
              }
            }
          } catch (apiErr) {
            console.warn("API fetch for products failed, falling back to Firestore client query:", apiErr);
          }

          if (rawProducts.length === 0) {
            const q = query(
              collection(firestore, 'products'),
              where('deliverySpeed', '==', 'Premium'),
              where('isActive', '==', true)
            );
            const snapshot = await getDocs(q);
            rawProducts = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));
          }

          const fetchedProducts = rawProducts.filter(p => !EXCLUDED_PRODUCTS.includes(p.name));

          const plans = new Set<string>();
          fetchedProducts.forEach(p => {
            if (p.pricePlan) plans.add(p.pricePlan);
          });
          if (plans.size > 0) {
            setAvailablePricePlans(Array.from(plans));
            if (!plans.has('Premium Merchant')) {
              setAvailablePricePlans(prev => ['Premium Merchant', ...prev]);
            }
          }

          setProducts(fetchedProducts);
          const defaultPlanProds = fetchedProducts.filter(p => p.pricePlan === 'Premium Merchant');
          setSelectedProducts(defaultPlanProds.map(p => p.id));
        } catch (error) {
          console.error("Error fetching products:", error);
        } finally {
          setProductsLoading(false);
        }
      };
      fetchProducts();
    }
  }, [mode, isOpen]);

  useEffect(() => {
    async function fetchTemplates() {
      try {
        const [templatesSnap, campaignsSnap] = await Promise.all([
          getDocs(collection(firestore, 'marketing_templates')),
          getDocs(collection(firestore, 'marketing_campaigns'))
        ]);
        const list = templatesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Template));
        setTemplates(list);
        setCampaigns(campaignsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      } catch (error) {
        console.error('Error fetching templates/campaigns', error);
      }
    }
    async function fetchUsers() {
      try {
        const snap = await getDocs(collection(firestore, 'users'));
        const list = snap.docs.map(doc => ({ uid: doc.id, ...doc.data() } as any));
        setAllUsers(list);
      } catch (error) {
        console.error('Error fetching users:', error);
      }
    }
    if (isOpen) {
      fetchTemplates();
      fetchUsers();
      setSelectedTemplate('custom');
      let initialSelectedServices: string[] = [];
      let initialFrequencies: Record<string, any> = {};
      let initialRates: Record<string, any> = {};
      let initialRateTypes: Record<string, 'per_service' | 'monthly'> = {};
      let initialDescriptions: Record<string, string> = {};
      let startDate = undefined;

      let candidateServices: any[] = [];
      if (lead?.services && lead.services.length > 0) {
        candidateServices = lead.services;
      } else if ((lead as any)?.scheduledServiceChange?.services && (lead as any).scheduledServiceChange.services.length > 0) {
        candidateServices = (lead as any).scheduledServiceChange.services;
        if ((lead as any).scheduledServiceChange.effectiveDate) {
          try {
            startDate = new Date((lead as any).scheduledServiceChange.effectiveDate);
          } catch (e) {
            // ignore
          }
        }
      } else if (leadScfs && leadScfs.length > 0) {
        const sortedScfs = [...leadScfs].sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        const activeScf = sortedScfs.find((s: any) => s.status !== 'Cancelled' && s.services && s.services.length > 0);
        if (activeScf) {
          candidateServices = activeScf.services;
          if (activeScf.startDate) {
            try {
              const rawSd = activeScf.startDate;
              startDate = new Date(
                typeof rawSd === 'object' && '_seconds' in rawSd
                  ? rawSd._seconds * 1000
                  : rawSd
              );
            } catch (e) {
              // ignore
            }
          }
        }
      }

      if (candidateServices.length > 0) {
        const normalizeLpoServiceName = (rawName: any) => {
          const str = String(rawName || '').trim();
          if (isLpoProcessLead && str.toLowerCase() === 'additional mail bag') {
            return 'Additional LPO Bag';
          }
          return str;
        };
        initialSelectedServices = candidateServices.map((s: any) => normalizeLpoServiceName(s.name || s.service)).filter(Boolean);
        initialFrequencies = candidateServices.reduce((acc: any, s: any) => {
          const sName = normalizeLpoServiceName(s.name || s.service);
          return { ...acc, [sName]: isLpoProcessLead ? 'Adhoc' : (s.frequency || s.freq || 'Adhoc') };
        }, {});
        initialRates = candidateServices.reduce((acc: any, s: any) => {
          const sName = normalizeLpoServiceName(s.name || s.service);
          return { ...acc, [sName]: s.rate ?? s.price ?? '' };
        }, {});
        initialRateTypes = candidateServices.reduce((acc: any, s: any) => {
          const sName = normalizeLpoServiceName(s.name || s.service);
          return { ...acc, [sName]: s.rateType === 'monthly' ? 'monthly' : 'per_service' };
        }, {});
        initialDescriptions = candidateServices.reduce((acc: any, s: any) => {
          const sName = normalizeLpoServiceName(s.name || s.service);
          return { ...acc, [sName]: s.description || s.details || '' };
        }, {});
        if (!startDate && candidateServices[0]?.startDate) {
          try {
            const rawSd = candidateServices[0].startDate;
            startDate = new Date(
              typeof rawSd === 'object' && '_seconds' in rawSd
                ? rawSd._seconds * 1000
                : rawSd
            );
          } catch (e) {
            // ignore
          }
        }
      }

      const hasLocalMile = lead?.localMileTrialsRemaining !== undefined || lead?.contacts?.some(c => c.accessToLocalMile === 'yes');
      if (mode === 'Signup' && hasLocalMile) {
        if (initialSelectedServices.length === 0 && !initialSelectedServices.includes('PMPO')) {
          initialSelectedServices.push('PMPO');
          initialFrequencies['PMPO'] = lead?.serviceType === 'Recurring' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] : 'Adhoc';
          initialRates['PMPO'] = lead?.rate ?? 15;
        }
      }

      const currentSelectionType = selectionType || (lead as any)?.lastSelectionType || null;
      if ((currentSelectionType === 'products' || currentSelectionType === 'both') && !initialSelectedServices.includes('MP Parcel Pickup')) {
        initialSelectedServices.push('MP Parcel Pickup');
        initialFrequencies['MP Parcel Pickup'] = initialFrequencies['MP Parcel Pickup'] || 'Adhoc';
        initialRates['MP Parcel Pickup'] = initialRates['MP Parcel Pickup'] ?? 0;
      }

      const validContacts = (lead?.contacts || []).filter(c => !isContactEmpty(c));
      const defaultContact = validContacts.find(c => c.isPrimary) || (validContacts.length > 0 ? validContacts[0] : null);
      const isIdValid = (id?: string) => id ? validContacts.some(c => c.id === id) : false;
      const defaultContactId = (isIdValid((lead as any)?.bookingContactId) ? (lead as any)?.bookingContactId : undefined)
        || (isIdValid((lead as any)?.serviceCommencementContactId) ? (lead as any)?.serviceCommencementContactId : undefined)
        || (defaultContact ? defaultContact.id : undefined);

      const hasExistingLocalMileAccess = !isLpoNetworkBucket && (lead?.hasCreatedJob === true || lead?.localMileTrialsRemaining !== undefined || (lead as any)?.localmileAccess === true || validContacts.some(c => c?.accessToLocalMile === 'yes'));

      const isOutboundLead =
        lead?.wasOutbound === true ||
        lead?.originalBucket?.toLowerCase() === 'outbound' ||
        lead?.bucket?.toLowerCase() === 'outbound' ||
        !!lead?.dialerAssigned ||
        (lead ? getLeadInitialBucket(lead) === 'Outbound' : false);

      let defaultAccountType: 'BAU' | 'J2' | 'Corporate / Multisite' = 'BAU';
      if (lead?.accountType === 'Corporate / Multisite' || lead?.accountType === 'Corporate' || lead?.accountType === 'Multisite') {
        defaultAccountType = 'Corporate / Multisite';
      } else if (lead?.accountType === 'J2') {
        defaultAccountType = 'J2';
      } else if (lead?.accountType === 'BAU' || lead?.accountType === 'Standard') {
        defaultAccountType = 'BAU';
      } else if (lead?.selectedServiceOption === 'corporate' || lead?.bucket === 'multisite' || lead?.isParentLead || lead?.isChildLead || lead?.parentLeadId) {
        defaultAccountType = 'Corporate / Multisite';
      } else if (isOutboundLead) {
        defaultAccountType = 'J2';
      }

      const existingLocalMileContactIds = validContacts.filter(c => c.accessToLocalMile === 'yes').map(c => c.id);
      const defaultLocalMileContactIds = existingLocalMileContactIds.length > 0
        ? existingLocalMileContactIds
        : (defaultContactId ? [defaultContactId] : []);

      form.reset({
        selectedServices: initialSelectedServices,
        frequencies: initialFrequencies,
        rates: initialRates,
        rateTypes: initialRateTypes,
        descriptions: initialDescriptions,
        serviceDetails: initialDescriptions,
        startDate: startDate,
        accountType: defaultAccountType,
        chosenPremiumPlan: (lead as any)?.chosenPremiumPlan || 'Merchant',
        chosenExpressPlan: (lead as any)?.chosenExpressPlan || 'None',
        createLocalMileAccount: isLpoNetworkBucket ? false : hasExistingLocalMileAccess,
        createShipMateAccount: false,
        selectedContactId: defaultContactId,
        selectedContactIds: defaultContactId ? [defaultContactId] : [],
        shipmateContactIds: defaultContactId ? [defaultContactId] : [],
        localmileContactIds: defaultLocalMileContactIds,
      });
    } else {
      setIsAddingContact(false);
      setIsPostalAddressDialogOpen(false);
      setShowEmailPreview(false);
      setEmailPreviewData({
        to: '',
        cc: '',
        bcc: '',
        subject: '',
        html: '',
        scfId: '',
        primaryColor: '#095C7B',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        logoUrl: '',
        senderEmail: '',
        notifyOnOpen: true
      });
    }
  }, [isOpen, form, lead]);

  const generateServiceTableHtml = () => {
    const values = form.getValues();
    const selectedServices = values.selectedServices || [];
    if (selectedServices.length === 0) return '<p>No services selected.</p>';

    let html = `
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; border: 1px solid #ced4da;">
        <thead>
          <tr style="background-color: #075d7b; text-align: left; color: #ffffff;">
            <th style="padding: 8px; border: 1px solid #ced4da; font-weight: bold; background-color: #075d7b; color: #ffffff; text-align: left;">Service</th>
            <th style="padding: 8px; border: 1px solid #ced4da; font-weight: bold; background-color: #075d7b; color: #ffffff; text-align: left;">Frequency</th>
            <th style="padding: 8px; border: 1px solid #ced4da; font-weight: bold; text-align: right; background-color: #075d7b; color: #ffffff;">Rate</th>
          </tr>
        </thead>
        <tbody>
    `;

    selectedServices.forEach(s => {
      const rawFreq = values.frequencies?.[s];
      const freqDisplay = Array.isArray(rawFreq) ? rawFreq.join(', ') : (rawFreq || '');
      const rate = Number(values.rates?.[s] || 0).toFixed(2);
      const isMonthlyRate = values.rateTypes?.[s] === 'monthly';

      const cleanName = s.replace(/\s+\d+$/, '').trim();
      const matchedService = rawServices.find(rs =>
        rs.code === cleanName ||
        rs.name === cleanName ||
        rs.id === cleanName
      );
      const displayName = matchedService?.netsuiteItemName || s;

      html += `
        <tr>
          <td style="padding: 8px; border: 1px solid #ced4da;">${displayName}</td>
          <td style="padding: 8px; border: 1px solid #ced4da;">${freqDisplay}</td>
          <td style="padding: 8px; border: 1px solid #ced4da; text-align: right;">$${rate}${isMonthlyRate ? ' / month' : ''}</td>
        </tr>
      `;
    });

    html += `</tbody></table>`;
    return html;
  };

  const generateProductTableHtml = () => {
    if (selectedProducts.length === 0) return '<p>No products selected.</p>';

    let html = `
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; border-bottom: 1px solid #e5e7eb;">
        <thead>
          <tr style="background-color: #f7f6f4; text-align: left; border-bottom: 1px solid #e5e7eb; color: #4b5563;">
            <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Product</th>
            <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Weight</th>
            <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Base Price (Inc. GST)</th>
            <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Total (Inc. Fuel Surcharge & GST)</th>
          </tr>
        </thead>
        <tbody>
    `;

    const sortedSelected = [...products.filter(p => selectedProducts.includes(p.id))].sort((a, b) => {
      const parseWeight = (p: any) => {
        const weightStr = String(p.productWeight || p.weightRange || p.weight || '');
        const match = weightStr.match(/(\d+(?:\.\d+)?)\s*kg/i);
        return match ? parseFloat(match[1]) : 999;
      };
      return parseWeight(a) - parseWeight(b);
    });

    sortedSelected.forEach(p => {
      const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
      const surchargePerc = surchargeRates ? (p.deliverySpeed?.toLowerCase() === 'premium' ? surchargeRates.premium : (p.deliverySpeed?.toLowerCase() === 'express' ? surchargeRates.express : 0)) : 12.5;
      const surchargeAmt = basePrice * (surchargePerc / 100);
      const totalVal = basePrice + surchargeAmt;

      html += `
        <tr style="border-bottom: 1px solid #e5e7eb; color: #1f2937;">
          <td style="padding: 12px 10px; vertical-align: middle;">${p.name || p.id}</td>
          <td style="padding: 12px 10px; vertical-align: middle;">${p.productWeight || p.weightRange || p.weight || '-'}</td>
          <td style="padding: 12px 10px; text-align: right; vertical-align: middle;">$${basePrice.toFixed(2)}</td>
          <td style="padding: 12px 10px; text-align: right; vertical-align: middle; font-weight: bold;">$${totalVal.toFixed(2)}</td>
        </tr>
      `;
    });

    html += `</tbody></table>`;
    return html;
  };

  const resolvePlaceholders = (text: string) => {
    if (!lead || !text) return text;
    const selectedContactIds = form.getValues('selectedContactIds') || [];
    const primaryContact = contacts.find(c => selectedContactIds.includes(c.id)) || contacts.find(c => c.id === form.getValues('selectedContactId')) || (contacts.length > 0 ? contacts[0] : null);
    const contactName = primaryContact?.name || 'Customer';
    const firstName = contactName.split(' ')[0];
    const salesRepName = lead.accountManagerAssigned || user?.displayName || 'Account Manager';
    const scfUrl = emailPreviewData.scfId ? `${window.location.origin}/scf/${emailPreviewData.scfId}` : '';

    // Find the assigned AM user to resolve mobile and calendly links using robust matching
    const amUser = allUsers.find(u => {
      const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase();
      const dispName = (u.displayName || '').toLowerCase();
      const emailName = (u.email || '').split('@')[0].toLowerCase();
      const amAssigned = (lead.accountManagerAssigned || '').toLowerCase().trim();
      return fullName === amAssigned || dispName === amAssigned || emailName === amAssigned || u.uid === lead.accountManagerAssigned || u.email?.toLowerCase().trim() === amAssigned;
    });
    const amMobile =
      getRepresentativePhoneNumber(amUser, 'telcode') ||
      amUser?.mobileNumber ||
      amUser?.mobile ||
      amUser?.phoneNumber ||
      amUser?.phone ||
      amUser?.aircallPhoneNumber ||
      (user as any)?.mobileNumber ||
      (user as any)?.mobile ||
      (user as any)?.phoneNumber ||
      (user as any)?.phone ||
      '';
    const amTelcodeNumber = extractUserTelcodeNumber(amUser || userProfile || user, 'telcode') || amMobile;
    const amCalendly = amUser?.calendly || (user as any)?.calendly || '';

    // Format Start Date
    const startDateVal = form.getValues('startDate');
    const formattedStartDate = startDateVal ? format(new Date(startDateVal), 'dd/MM/yyyy') : '';

    let resolved = text;
    resolved = resolved.replace(/\{\{Contact\.Name\}\}/gi, contactName);
    const franName = franchisee?.name || franchisee?.mainContact || lead.franchisee || 'MailPlus';
    const franContact = franchisee?.mainContact || franchisee?.name || lead.franchisee || 'MailPlus';
    const franEmailVal = franchisee?.email || franchiseeEmail || '';
    const franMobileVal = franchisee?.mobile || (franchisee as any)?.phone || '';

    const localMileLink = lead.localMileRegistrationLink || (lead.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(lead.id)}` : '');
    const localMileActivationLink = primaryContact?.localMilePlusAuthLink || (lead as any).localMileActivationLink || localMileLink;
    const localMileSecurityCode = primaryContact?.securityCode || (lead as any).securityCode || (lead as any).localMileSecurityCode || '';
    const sofPublicLink = lead.sofLink || (lead as any).standingOrderFormLink || (lead.id ? `https://prospectplus.com.au/sof/${encryptLeadId(lead.id)}` : '');

    resolved = replaceTemplatePlaceholders(resolved, {
      lead: lead,
      contact: { ...primaryContact, name: contactName, firstName: firstName, localMilePlusAuthLink: localMileActivationLink, securityCode: localMileSecurityCode },
      accountManager: {
        name: lead.accountManagerAssigned || salesRepName,
        mobile: amMobile,
        telcodeNumber: amTelcodeNumber,
        calendly: amCalendly
      },
      currentUser: {
        name: extractUserName(userProfile || user),
        aircallNumber: extractUserAircallNumber(userProfile, 'telcode'),
        telcodeNumber: extractUserTelcodeNumber(userProfile || user, 'telcode')
      },
      fuelSurchargeRate: currentFuelSurchargeRate,
      salesRep: salesRepName,
      franchisee: {
        name: franName,
        mainContact: franContact,
        email: franEmailVal,
        mobile: franMobileVal
      },
      scheduledServiceDate: formattedStartDate,
      customLinks: {
        bookingUrlId: lead.bookingUrlId || '',
        generalBookingUrlId: lead.generalBookingUrlId || '',
        scfLink: scfUrl,
        sofLink: sofPublicLink,
        localMileLink,
        localMileActivationLink,
        localMileSecurityCode,
        acceptUrl: scfUrl
      }
    });
    resolved = resolved.replace(/\{\{Prospect\.ProspectPlusID\}\}/gi, lead.prospectPlusId || '');
    resolved = resolved.replace(/\{\{prospect_plus_id\}\}/gi, lead.prospectPlusId || '');

    const currentSenderEmail = emailPreviewData.senderEmail;
    const senderUser = allUsers.find(u => u.email?.toLowerCase().trim() === currentSenderEmail?.toLowerCase().trim());
    const senderNameVal = senderUser?.displayName || (currentSenderEmail ? currentSenderEmail.split('@')[0] : 'Account Manager');
    const senderPhoneVal = senderUser?.phoneNumber || senderUser?.mobile || '';
    const senderSignatureVal = `
      <p style="margin-top: 20px;">Kind regards,<br/>
      <strong>${senderNameVal}</strong><br/>
      MailPlus<br/>
      ${senderPhoneVal ? `Phone: ${senderPhoneVal}<br/>` : ''}Email: <a href="mailto:${currentSenderEmail}">${currentSenderEmail}</a></p>
    `;
    resolved = resolved.replace(/\{\{Sender\.Signature\}\}/gi, senderSignatureVal);

    const thermoguardLinkVal = `
      <p>Also please see link to thermoguard as promised:<br/>
      Thermo guard cool‑chain packaging<br/>
      <a href="https://www.thermogard.com/" target="_blank" rel="noopener noreferrer">https://www.thermogard.com/</a></p>
    `;
    resolved = resolved.replace(/\{\{Thermoguard\.Link\}\}/gi, thermoguardLinkVal);

    if (resolved.includes('{{service_details_html}}') || resolved.includes('{{serviceDetailsHtml}}')) {
      const tableHtml = generateServiceTableHtml();
      resolved = resolved.replace(/\{\{service_details_html\}\}/gi, tableHtml);
      resolved = resolved.replace(/\{\{serviceDetailsHtml\}\}/gi, tableHtml);
    }
    if (resolved.includes('{{products_details_html}}') || resolved.includes('{{products_table}}') || resolved.includes('{{products_section_html}}')) {
      const prodTableHtml = generateProductTableHtml();
      resolved = resolved.replace(/\{\{products_details_html\}\}/gi, prodTableHtml);
      resolved = resolved.replace(/\{\{products_table\}\}/gi, prodTableHtml);
      resolved = resolved.replace(/\{\{products_section_html\}\}/gi, prodTableHtml);
    }

    return resolved;
  };

  const insertContent = (htmlContent: string) => {
    const subjectInput = document.getElementById('service-email-subject') as HTMLInputElement;
    if (document.activeElement === subjectInput) {
      const start = subjectInput.selectionStart || 0;
      const end = subjectInput.selectionEnd || 0;
      const text = subjectInput.value;
      const before = text.substring(0, start);
      const after = text.substring(end, text.length);
      const newSubject = before + htmlContent + after;
      setEmailPreviewData(prev => ({ ...prev, subject: newSubject }));
      setTimeout(() => {
        subjectInput.focus();
        subjectInput.setSelectionRange(start + htmlContent.length, start + htmlContent.length);
      }, 0);
    } else if ((window as any).__iframeEditorInsert) {
      (window as any).__iframeEditorInsert(htmlContent);
    }
  };

  const applyTemplate = (templateId: string) => {
    setSelectedTemplate(templateId);
    if (templateId === 'custom') {
      setEmailPreviewData(prev => ({
        ...prev,
        subject: '',
        html: '<p>Hi,</p><p><br></p>'
      }));
      return;
    }
    const template = templates.find(t => t.id === templateId);
    if (template && lead) {
      const parsedBody = template.body || template.htmlContent || template.content || '';
      const resolvedBody = resolvePlaceholders(parsedBody);
      const resolvedSubject = resolvePlaceholders(template.subject || '');

      setEmailPreviewData(prev => ({
        ...prev,
        subject: resolvedSubject || template.subject || prev.subject,
        html: resolvedBody
      }));
    }
  };

  const dispatchResellItNotificationIfNeeded = async () => {
    if (!lead || mode !== 'Resell') return;
    const trimmedRate = resellNewFuelSurchargeRate.trim();
    const parsedRate = trimmedRate !== '' ? Number(trimmedRate) : NaN;
    const shouldSendFuel = resellUpdateFuelSurcharge && !Number.isNaN(parsedRate) && parsedRate >= 0;
    const shouldDisableAdminFee = resellDisableAdminFee;

    if (!shouldSendFuel && !shouldDisableAdminFee) return;

    const requestedByName = userProfile?.displayName || user?.displayName || user?.email || 'MailPlus User';
    const requestedByEmail = user?.email || userProfile?.email || '';

    try {
      const res = await authFetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'resell_billing_update_it',
          payload: {
            leadId: lead.id,
            companyName: lead.companyName || 'Customer',
            updateFuelSurcharge: shouldSendFuel,
            newFuelSurchargeRate: shouldSendFuel ? parsedRate : null,
            previousFuelSurchargeRate: (lead as any)?.serviceFuelSurchargeValue ?? null,
            disableAccountAdminFee: shouldDisableAdminFee,
            requestedByName,
            requestedByEmail,
          },
        }),
      });
      const data = await res.json();
      if (data?.success) {
        toast({
          title: 'IT Team Notified',
          description: `Billing update request emailed to mailplusit@mailplus.com.au${requestedByEmail ? ` (CC: ${requestedByEmail})` : ''}.`,
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'IT Notification Warning',
          description: data?.reason || 'Resell completed, but the IT billing email could not be sent.',
        });
      }
    } catch (err) {
      console.error('Failed to send Resell IT billing email:', err);
      toast({
        variant: 'destructive',
        title: 'IT Notification Warning',
        description: 'Resell completed, but the IT billing email could not be sent.',
      });
    }
  };

  const handleSendEmail = async () => {
    if (!lead) return;
    const phoneErr = getQuoteOrSignupPhoneValidationError(localLead || lead, mode);
    if (phoneErr) {
      toast({ variant: 'destructive', title: 'Invalid Contact Phone Number', description: phoneErr });
      return;
    }
    setIsSending(true);
    try {
      const finalHtml = resolvePlaceholders(emailPreviewData.html);
      const finalSubject = resolvePlaceholders(emailPreviewData.subject);

      if (mode === 'Quote' || mode === 'Resell') {
        const res = await authFetch('/api/scf/send-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId: lead.id,
            contactId: form.getValues('selectedContactId'),
            scfUrl: `${window.location.origin}/scf/${emailPreviewData.scfId}`,
            scfId: emailPreviewData.scfId,
            customHtml: finalHtml,
            customSubject: finalSubject,
            customTo: emailPreviewData.to,
            cc: emailPreviewData.cc,
            bcc: emailPreviewData.bcc,
            customFrom: emailPreviewData.senderEmail,
            isTemplate: selectedTemplate !== 'custom',
            notifyOnOpen: emailPreviewData.notifyOnOpen,
            notifyUserId: user?.uid,
            notifyUserEmail: user?.email || emailPreviewData.senderEmail,
            trackingCategory: mode === 'Quote' ? 'quote' : 'custom'
          })
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.message);

        const isCompanyOrSignedCustomer =
          mode === 'Resell' ||
          (lead as any).leadType === 'Company' ||
          ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '') ||
          (typeof window !== 'undefined' && window.location.pathname.startsWith('/companies/'));

        const isResendingQuote =
          !!scfId ||
          ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '');

        if (!isCompanyOrSignedCustomer && !isResendingQuote) {
          await updateLeadStatus(lead.id, 'Quote Sent');
        }
        if (selectedChildLeadIds.size > 0) {
          await processMultiSiteChildLeads('Quote Sent', preparedChildScfPayload, preparedServiceSelections);
        }
        if (mode === 'Resell') {
          await autoResolvePendingCsAndCancellationRequests(lead, preparedServiceSelections || [], emailPreviewData.scfId);
          await dispatchResellItNotificationIfNeeded();
        }
        const actionLabel = mode === 'Resell' ? 'Resell' : 'Quote';
        await logActivity(lead.id, {
          type: 'Update',
          notes: `Processed sales option: ${actionLabel} for services and sent email.`,
          author: user?.displayName || 'Unknown'
        });
        toast({ title: 'Success!', description: selectedChildLeadIds.size > 0 ? `${actionLabel} sent for active lead and ${selectedChildLeadIds.size} child account(s).` : `The ${actionLabel.toLowerCase()} email has been sent.` });
      } else if (mode === 'Signup' || mode === 'Resend SCF' || mode === 'Confirm Signup') {
        const response = await authFetch('/api/campaigns/send-custom-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: emailPreviewData.to,
            cc: emailPreviewData.cc,
            bcc: emailPreviewData.bcc,
            subject: finalSubject,
            html: finalHtml,
            customFrom: emailPreviewData.senderEmail,
            isTemplate: selectedTemplate !== 'custom',
            leadId: lead.id,
            notifyOnOpen: emailPreviewData.notifyOnOpen,
            notifyUserId: user?.uid,
            notifyUserEmail: user?.email || emailPreviewData.senderEmail,
            trackingCategory: mode === 'Signup' ? 'signup' : 'custom'
          })
        });
        const result = await response.json();
        if (!result.success) throw new Error(result.message);

        if (mode === 'Signup') {
          await updateLeadStatus(lead.id, 'Won', undefined, {
            source: 'signup',
            author: userProfile?.displayName || user?.displayName || user?.email || undefined,
            authorEmail: user?.email || userProfile?.email || undefined,
            authorUid: user?.uid || userProfile?.uid || undefined,
          });
        }

        if (selectedChildLeadIds.size > 0 && mode === 'Signup') {
          await processMultiSiteChildLeads('Won', preparedChildScfPayload, preparedServiceSelections);
        }

        let activityNotes = `Sent Signup confirmation email to ${emailPreviewData.to}`;
        if (mode === 'Resend SCF') {
          activityNotes = `Resent SCF email to ${emailPreviewData.to}`;
        } else if (mode === 'Confirm Signup') {
          activityNotes = `Sent Signup Completion confirmation email to ${emailPreviewData.to}`;
        }

        await logActivity(lead.id, {
          type: 'Email',
          notes: activityNotes,
          author: user?.displayName || 'Unknown'
        });
        toast({ title: 'Success!', description: selectedChildLeadIds.size > 0 ? `Signup completed for active lead and ${selectedChildLeadIds.size} child account(s).` : 'The email has been sent.' });
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (e: any) {
      console.error("Failed to send email:", e);
      toast({ variant: 'destructive', title: 'Error', description: e.message || 'Failed to send email.' });
    } finally {
      setIsSending(false);
    }
  };

  const handleCompleteWithoutEmail = async () => {
    if (!lead) return;
    setIsSending(true);
    try {
      if (mode === 'Quote' || mode === 'Resell') {
        const isCompanyOrSignedCustomer =
          mode === 'Resell' ||
          (lead as any).leadType === 'Company' ||
          ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '') ||
          (typeof window !== 'undefined' && window.location.pathname.startsWith('/companies/'));

        const isResendingQuote =
          !!emailPreviewData.scfId ||
          ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '');

        if (!isCompanyOrSignedCustomer && !isResendingQuote) {
          await updateLeadStatus(lead.id, 'Quote Sent');
        }
        if (selectedChildLeadIds.size > 0) {
          await processMultiSiteChildLeads('Quote Sent', preparedChildScfPayload, preparedServiceSelections);
        }
        if (mode === 'Resell') {
          await autoResolvePendingCsAndCancellationRequests(lead, preparedServiceSelections || [], emailPreviewData.scfId);
          await dispatchResellItNotificationIfNeeded();
        }
        const actionLabel = mode === 'Resell' ? 'Resell' : 'Quote';
        await logActivity(lead.id, {
          type: 'Update',
          notes: `Processed sales option: ${actionLabel} for services (no email sent).`,
          author: user?.displayName || 'Unknown'
        });
        toast({ title: 'Success!', description: selectedChildLeadIds.size > 0 ? `${actionLabel} saved for active lead and ${selectedChildLeadIds.size} child account(s).` : `The ${actionLabel.toLowerCase()} process has been completed without sending an email.` });
      } else if (mode === 'Signup' || mode === 'Resend SCF' || mode === 'Confirm Signup') {
        if (mode === 'Signup' || mode === 'Confirm Signup') {
          await updateLeadStatus(lead.id, 'Won', undefined, {
            source: mode === 'Signup' ? 'signup' : undefined,
            author: userProfile?.displayName || user?.displayName || user?.email || undefined,
            authorEmail: user?.email || userProfile?.email || undefined,
            authorUid: user?.uid || userProfile?.uid || undefined,
          });
        }
        if (selectedChildLeadIds.size > 0 && (mode === 'Signup' || mode === 'Confirm Signup')) {
          await processMultiSiteChildLeads('Won', preparedChildScfPayload, preparedServiceSelections);
        }

        let activityNotes = `Processed sales option: Signup (no email sent).`;
        if (mode === 'Resend SCF') {
          activityNotes = `Processed sales option: Resend SCF (no email sent).`;
        } else if (mode === 'Confirm Signup') {
          activityNotes = `Processed sales option: Confirm Signup (no email sent).`;
        }

        await logActivity(lead.id, {
          type: 'Update',
          notes: activityNotes,
          author: user?.displayName || 'Unknown'
        });
        toast({ title: 'Success!', description: selectedChildLeadIds.size > 0 ? `${mode} completed for active lead and ${selectedChildLeadIds.size} child account(s).` : `${mode} completed without sending an email.` });
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (e: any) {
      console.error("Failed to complete without email:", e);
      toast({ variant: 'destructive', title: 'Error', description: e.message || 'Failed to complete.' });
    } finally {
      setIsSending(false);
    }
  };


  const selectedServices = form.watch('selectedServices');
  const selectedContactId = form.watch('selectedContactId');
  const primaryContactRender = contacts.find(c => c.id === selectedContactId) || (contacts.length > 0 ? contacts[0] : null);
  const watchCreateLocalMileAccount = form.watch('createLocalMileAccount');
  const hasLocalMileAccessRender = !isLpoNetworkBucket && Boolean(
    watchCreateLocalMileAccount ||
    lead?.hasCreatedJob === true ||
    lead?.localMileTrialsRemaining !== undefined ||
    (lead as any)?.localmileAccess === true ||
    (contacts || []).some(c => c?.accessToLocalMile === 'yes') ||
    primaryContactRender?.accessToLocalMile === 'yes'
  );
  const watchedStartDate = form.watch('startDate');
  const watchedContactIds = form.watch('selectedContactIds');

  useEffect(() => {
    if (selectedTemplate && selectedTemplate !== 'custom') {
      applyTemplate(selectedTemplate);
    }
  }, [watchedStartDate, selectedContactId, watchedContactIds, allUsers, selectedTemplate]);

  const hasAmpoService = selectedServices.some(s => isSofEligibleService(s));

  const handleDateSelect = (
    range: DateRange | undefined,
    onChange: (...event: any[]) => void
  ) => {
    if (range?.from && range?.to) {
      if (differenceInDays(range.to, range.from) > 4) {
        toast({
          variant: 'destructive',
          title: 'Invalid Date Range',
          description: 'Free trial period cannot exceed 5 business days.',
        });
        return;
      }
    }
    onChange(range);
  };

  const handleContactAdded = (newContact: Contact) => {
    if (!lead) return;
    setContacts((prev) => [...prev, newContact]);
    form.setValue('selectedContactId', newContact.id);
    const currentIds = form.getValues('selectedContactIds') || [];
    form.setValue('selectedContactIds', [...currentIds, newContact.id]);
    setIsAddingContact(false);
  };


  const handleSubmit = async (values: FormValues) => {
    if (!lead) return;

    const phoneErr = getQuoteOrSignupPhoneValidationError(localLead || lead, mode);
    if (phoneErr) {
      toast({
        variant: 'destructive',
        title: 'Invalid Contact Phone Number',
        description: phoneErr,
      });
      return;
    }

    if (mode === 'Resend SCF' || mode === 'Confirm Signup') {
      const validC = (contacts || []).filter(c => !isContactEmpty(c));
      if (!values.selectedContactIds || values.selectedContactIds.length === 0) {
        if (validC.length > 0) {
          const defC = validC.find(c => c.isPrimary) || validC[0];
          const isDefValid = (id?: string) => id ? validC.some(c => c.id === id) : false;
          const defId = (isDefValid((lead as any)?.bookingContactId) ? (lead as any)?.bookingContactId : undefined)
            || (isDefValid((lead as any)?.serviceCommencementContactId) ? (lead as any)?.serviceCommencementContactId : undefined)
            || defC.id;
          values.selectedContactIds = [defId];
          form.setValue('selectedContactIds', [defId]);
        } else if (!skipEmail) {
          form.setError('selectedContactIds', { type: 'manual', message: 'Please select at least one contact.' });
          toast({ variant: 'destructive', title: 'Validation Error', description: 'Please select at least one contact to receive the email.' });
          return;
        }
      }
      setIsSubmitting(true);
      try {
        if (skipEmail) {
          if (mode === 'Confirm Signup') {
            await updateLeadStatus(lead.id, 'Won', undefined, {
              author: userProfile?.displayName || user?.displayName || user?.email || undefined,
              authorEmail: user?.email || userProfile?.email || undefined,
              authorUid: user?.uid || userProfile?.uid || undefined,
            });
          }
          await logActivity(lead.id, {
            type: 'Update',
            notes: `Processed sales option: ${mode} (no email sent).`,
            author: user?.displayName || 'Unknown'
          });
          toast({ title: 'Success!', description: `${mode} completed without sending an email.` });
          setIsSubmitting(false);
          onOpenChange(false);
          onSuccess?.();
          return;
        }

        const selectedContacts = contacts.filter(c => values.selectedContactIds?.includes(c.id));
        const contactEmails = selectedContacts.map(c => c.email).filter(Boolean);
        const emailTo = contactEmails.length > 0 ? contactEmails.join(', ') : (lead.customerServiceEmail || '');

        const amUser = allUsers.find(u => u.displayName?.toLowerCase().trim() === lead.accountManagerAssigned?.toLowerCase().trim());
        const defaultSenderEmail = amUser?.email || user?.email || '';

        setSelectedTemplate('custom');
        setEmailPreviewData({
          to: emailTo,
          cc: franchiseeEmail,
          bcc: '',
          subject: mode === 'Resend SCF' ? 'Resend Service Commencement Form' : 'Welcome to MailPlus - Onboarding Confirmed',
          html: mode === 'Resend SCF'
            ? `<p>Hi {{Contact.FirstName}},</p><p>Please find the link to complete the Service Commencement Form below:</p><p><a href="{{Lead.SCFLink}}">{{Lead.SCFLink}}</a></p><p>If you have any questions, let me know.</p>`
            : `<p>Hi {{Contact.FirstName}},</p><p>We are pleased to confirm that your signup has been completed. Welcome to MailPlus!</p>`,
          scfId: mode === 'Resend SCF' ? (scfId || '') : '',
          primaryColor: '#095C7B',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          logoUrl: '',
          senderEmail: defaultSenderEmail,
          notifyOnOpen: true
        });
        setShowEmailPreview(true);
        setIsSubmitting(false);
        return;
      } catch (e) {
        console.error("Failed to generate resend preview:", e);
        setIsSubmitting(false);
        return;
      }
    }

    // Custom validation based on selectionType
    if (selectionType === 'services' || selectionType === 'both') {
      if (!values.selectedServices || values.selectedServices.length === 0) {
        toast({ variant: 'destructive', title: 'Selection Error', description: 'Please select at least one service.' });
        return;
      }
      const invalidRateService = values.selectedServices.find(s => {
        const r = values.rates?.[s];
        if (s === 'MP Parcel Pickup') {
          return r === undefined || r === null || (r as any) === '' || isNaN(Number(r)) || Number(r) < 0;
        }
        return r === undefined || r === null || (r as any) === '' || isNaN(Number(r)) || Number(r) <= 0;
      });
      if (invalidRateService) {
        toast({
          variant: 'destructive',
          title: 'Missing Rate',
          description: invalidRateService === 'MP Parcel Pickup'
            ? 'Please provide a valid rate (>= $0) for MP Parcel Pickup.'
            : 'Please provide a valid rate (> $0) for all selected services.'
        });
        return;
      }
      const hasAmpo = values.selectedServices.some(s => isSofEligibleService(s));
      const hasStrictAmpo = values.selectedServices.some(s => isSofEligibleService(s) && (!isAmStreetService(s) || String(s).toLowerCase().includes('ampo')));
      const hasPostalAddr = !!(localLead?.postalAddress?.street || lead.postalAddress?.street || localLead?.postalAddress?.address1 || lead.postalAddress?.address1);
      const hasSiteAddr = !!(localLead?.address?.street || lead.address?.street || localLead?.address?.address1 || lead.address?.address1);
      if (!isLpoProcessLead && hasStrictAmpo && !hasPostalAddr) {
        toast({
          variant: 'destructive',
          title: 'Postal Address Required',
          description: 'A Postal / PO Box Address must be added to proceed with the AMPO service.'
        });
        return;
      }
      if (!isLpoProcessLead && hasAmpo && !hasStrictAmpo && !hasPostalAddr && !hasSiteAddr) {
        toast({
          variant: 'destructive',
          title: 'Address Required',
          description: 'A Street or Postal Address must be added to proceed with the AM Street service.'
        });
        return;
      }
      if (isBankingServiceSelected(values.selectedServices) && !selectedBankId && !selectedBank && !lead?.bankLocationId) {
        toast({
          variant: 'destructive',
          title: 'Bank Selection Required',
          description: 'Selecting a Bank partner location is mandatory when EB or CB service is selected.'
        });
        return;
      }
      if (isH2hServiceSelected(values.selectedServices) && !h2hAddress) {
        toast({
          variant: 'destructive',
          title: 'H2H Address Required',
          description: 'Providing a service address is mandatory when an H2H service is selected.'
        });
        return;
      }
    }

    if (selectionType !== 'services' && (mode === 'Quote' || mode === 'Signup' || mode === 'Resell')) {
      if (selectedProducts.length === 0) {
        toast({ variant: 'destructive', title: 'Selection Error', description: 'Please select at least one product.' });
        return;
      }
    }

    if (mode === 'Resell' && resellUpdateFuelSurcharge) {
      const trimmedRate = resellNewFuelSurchargeRate.trim();
      const parsedRate = trimmedRate !== '' ? Number(trimmedRate) : NaN;
      if (trimmedRate === '' || Number.isNaN(parsedRate) || parsedRate < 0 || parsedRate > 100) {
        toast({
          variant: 'destructive',
          title: 'Invalid Fuel Surcharge Rate',
          description: 'Please enter a valid Fuel Surcharge Rate (%) between 0 and 100, or uncheck Update Fuel Surcharge Rate.',
        });
        return;
      }
    }

    if (mode === 'Free Trial' && !values.trialDateRange?.from) {
      form.setError('trialDateRange', { type: 'manual', message: 'Please select a trial period.' });
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Please select a trial period.' });
      return;
    }
    const validC = (contacts || []).filter(c => !isContactEmpty(c));
    if (!values.selectedContactIds || values.selectedContactIds.length === 0) {
      if (validC.length > 0) {
        const defC = validC.find(c => c.isPrimary) || validC[0];
        const isDefValid = (id?: string) => id ? validC.some(c => c.id === id) : false;
        const defId = (isDefValid((lead as any)?.bookingContactId) ? (lead as any)?.bookingContactId : undefined)
          || (isDefValid((lead as any)?.serviceCommencementContactId) ? (lead as any)?.serviceCommencementContactId : undefined)
          || defC.id;
        values.selectedContactIds = [defId];
        form.setValue('selectedContactIds', [defId]);
      } else if (!skipEmail) {
        form.setError('selectedContactIds', { type: 'manual', message: 'Please select at least one contact.' });
        toast({ variant: 'destructive', title: 'Validation Error', description: 'Please select at least one contact to receive the quote/email.' });
        return;
      }
    }

    if (!values.shipmateContactIds || values.shipmateContactIds.length === 0) {
      if (values.selectedContactIds && values.selectedContactIds.length > 0) {
        values.shipmateContactIds = values.selectedContactIds;
        form.setValue('shipmateContactIds', values.selectedContactIds);
      }
    }

    if (!values.localmileContactIds || values.localmileContactIds.length === 0) {
      if (values.selectedContactIds && values.selectedContactIds.length > 0) {
        values.localmileContactIds = values.selectedContactIds;
        form.setValue('localmileContactIds', values.selectedContactIds);
      }
    }

    if (mode === 'Signup' && (selectionType === 'both' || selectionType === 'products')) {
      if (!skipEmail && (!values.shipmateContactIds || values.shipmateContactIds.length === 0)) {
        form.setError('shipmateContactIds' as any, { type: 'manual', message: 'Please select at least one contact for ShipMate access.' });
        toast({
          variant: 'destructive',
          title: 'ShipMate Access Required',
          description: 'Selecting at least one contact for ShipMate access is mandatory when signing up for Products or Both.'
        });
        return;
      }
    }

    if (mode === 'Signup' && !isLpoNetworkBucket && values.createLocalMileAccount) {
      const validLocalMileContacts = (values.localmileContactIds || []).filter(id => {
        const c = contacts.find(ct => ct.id === id);
        return Boolean(c?.name?.trim() && c?.email?.trim());
      });

      if (validLocalMileContacts.length === 0) {
        form.setError('localmileContactIds' as any, {
          type: 'manual',
          message: 'Please select at least one contact with a valid name and email for LocalMile access.'
        });
        toast({
          variant: 'destructive',
          title: 'LocalMile Contact Required',
          description: 'A contact must be selected to grant access before creating a company in LocalMile.'
        });
        return;
      }
    }

    // Fallback for fields relying on selectedContactId
    values.selectedContactId = values.selectedContactIds?.[0] || "";

    if (selectionType === 'products' || selectionType === 'both') {
      if (!values.selectedServices.includes('MP Parcel Pickup')) {
        values.selectedServices.push('MP Parcel Pickup');
      }
      if (values.rates?.['MP Parcel Pickup'] === undefined) {
        values.rates = { ...(values.rates || {}), 'MP Parcel Pickup': 0 };
      }
      if (!values.frequencies?.['MP Parcel Pickup']) {
        values.frequencies = { ...(values.frequencies || {}), 'MP Parcel Pickup': 'Adhoc' };
      }
    }

    if (mode === 'Signup' && !values.startDate) {
      form.setError('startDate', { type: 'manual', message: 'Please select a start date.' });
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Please select a service start date.' });
      return;
    }

    if (mode === 'Signup' && !isScfAcceptedForLead(lead)) {
      toast({
        variant: 'destructive',
        title: 'Signed SCF Required',
        description: 'This lead cannot be signed up without an accepted SCF. Please upload the signed manual SCF or send an SCF quote for customer acceptance.',
      });
      setIsManualScfUploadOpen(true);
      return;
    }

    if (mode === 'Quote' && hasAcceptedScf && !isRevisionConfirmed) {
      setPendingValuesForConfirm(values);
      setIsConfirmReviseQuoteOpen(true);
      return;
    }

    handleConfirm(values);
  };

  const handleConfirm = async (values: FormValues) => {
    if (!lead) return;

    const isLpoProcessLead = Boolean(
      lead.isParentLead ||
      lead.isChildLead ||
      lead.bucket === 'lpo_network' ||
      (lead as any).source === 'LPO Lead Conversion' ||
      lead.leadSource === 'LPO Expressions of Interest' ||
      lead.lpoLeadId ||
      lead.parentLeadId
    );

    setIsSubmitting(true);
    setSubmittingProgress(10);
    setSubmittingStep('Initializing contact preferences & permissions...');

    try {
      if (values.selectedContactIds) {
        for (const cid of values.selectedContactIds) {
          await updateContactSendEmail(lead.id, cid);
        }
      }

      const serviceSelections = (values.selectedServices || []).map(serviceName => {
        const desc = (values.descriptions?.[serviceName] || values.serviceDetails?.[serviceName] || '').trim();
        const priorMatch = Array.isArray(lead.services)
          ? lead.services.find((ps: any) => String(ps?.name || '').trim().toLowerCase() === String(serviceName).trim().toLowerCase())
          : undefined;
        const selectedRateType = values.rateTypes?.[serviceName] || priorMatch?.rateType;
        const svc: any = {
          name: serviceName as any,
          frequency: (values.frequencies[serviceName] || 'Adhoc') as "Adhoc" | ("Mon" | "Tue" | "Wed" | "Thu" | "Fri")[],
          rate: values.rates?.[serviceName] !== undefined && values.rates?.[serviceName] !== null && (values.rates?.[serviceName] as any) !== '' ? Number(values.rates[serviceName]) : 0,
          ...(selectedRateType ? { rateType: selectedRateType } : {}),
          ...(desc ? { description: desc, details: desc } : {}),
        };
        if (mode === 'Free Trial') {
          if (values.trialDateRange?.from) svc.trialStartDate = values.trialDateRange.from.toISOString();
          if (values.trialDateRange?.to) svc.trialEndDate = values.trialDateRange.to.toISOString();
        }
        if ((mode === 'Signup' || mode === 'Quote' || mode === 'Resell') && values.startDate) {
          svc.startDate = values.startDate.toISOString();
        }
        return svc;
      });

      if (mode === 'Free Trial') {

        const trialDates = eachDayOfInterval({
          start: values.trialDateRange!.from!,
          end: values.trialDateRange!.to || values.trialDateRange!.from!,
        }).filter(d => !isWeekend(d)).map(date => format(date, 'dd/MM/yyyy'));

        const nsResponse = await initiateServicesTrial({
          leadId: lead.id,
          services: serviceSelections.map(s => ({
            service: s.name,
            frequency: s.frequency,
            rate: 0, // Default for trial
          })),
          trialPeriod: trialDates,
          accountManagerName: lead.accountManagerAssigned,
        });

        if (!nsResponse.success) {
          throw new Error(nsResponse.message || 'An unknown error occurred in NetSuite.');
        }

        await updateLeadStatus(lead.id, 'Free Trial');
      } else if (mode === 'Quote' || mode === 'Signup' || mode === 'Resell') {
        setSubmittingProgress(30);
        setSubmittingStep('Syncing account details & services with NetSuite...');

        const premiumPlan = (selectionType !== 'services' && isPremiumEligible) ? (values.chosenPremiumPlan || 'Merchant') : 'None';
        const expressPlan = (selectionType !== 'services') ? (values.chosenExpressPlan || 'None') : 'None';
        const pricingTable = selectionType === 'services' ? [] : generatePricingTable(premiumPlan, expressPlan);
        const suburbMapping = generateSuburbMapping(lead, franchisee);

        const collectionName = await getLeadOrCompanyCollection(lead.id, lead);
        const rawAccountType = values.accountType;
        const finalAccountType = (rawAccountType === 'Standard' ? 'BAU' : (rawAccountType === 'Corporate' || rawAccountType === 'Multisite' ? 'Corporate / Multisite' : (rawAccountType || 'BAU')));
        await updateDoc(doc(firestore, collectionName, lead.id), {
          chosenPremiumPlan: premiumPlan,
          chosenExpressPlan: expressPlan,
          pricing_table: pricingTable,
          suburb_mapping: suburbMapping,
          accountType: finalAccountType,
          ...(finalAccountType === 'Corporate / Multisite' ? { selectedServiceOption: 'corporate' } : {}),
          updatedAt: new Date()
        });

        const salesRepIdMap: Record<string, string> = {
          "Kerina Helliwell": "696160",
          "Lee Russell": "668711",
          "Luke Forbes": "653718",
          "Luke F": "653718",
          "Ankith Ravindran": "409635",
          "Account Manager": "409635"
        };

        let selectedAm = lead.accountManagerAssigned;
        const isValidAmAssigned = VALID_ACCOUNT_MANAGERS.includes(selectedAm || '');

        if (!isValidAmAssigned) {
          const usersRef = collection(firestore, 'users');
          const q = query(usersRef, where('assignedRoles', 'array-contains', 'Account Managers'));
          const snap = await getDocs(q);
          const ams = snap.docs.map(doc => ({ uid: doc.id, ...(doc.data() as object) } as any));

          const poolNames = ["Lee Russell", "Kerina Helliwell"];
          const pool = ams.filter(am => poolNames.includes(am.displayName || `${am.firstName || ''} ${am.lastName || ''}`.trim()));

          let availableAms = pool.filter(am => canAssignToAm(am));

          if (availableAms.length === 0) {
            const backups = pool.map(am => am.leaveProfile?.backupAmName).filter(Boolean);
            if (backups.length > 0) {
              availableAms = ams.filter(am => backups.includes(am.displayName || `${am.firstName || ''} ${am.lastName || ''}`.trim()) && canAssignToAm(am));
            }
          }

          if (availableAms.length > 0) {
            const randomIndex = Math.floor(Math.random() * availableAms.length);
            const assignedUser = availableAms[randomIndex];
            selectedAm = assignedUser.displayName || `${assignedUser.firstName || ''} ${assignedUser.lastName || ''}`.trim();
          } else {
            selectedAm = "Account Manager";
          }

          await updateLeadDetails(lead.id, lead, { accountManagerAssigned: selectedAm });
        }

        const salesRepId = selectedAm ? salesRepIdMap[selectedAm] || "" : "";

        const mappedServices = serviceSelections.map(s => {
          const matchingService = availableServices.find(as => as.label === s.name) ||
            rawServices.find(rs =>
              rs.code === s.name ||
              rs.name === s.name ||
              rs.netsuiteItemName === s.name ||
              rs.itemName === s.name ||
              (s.name === 'Additional LPO Bag' && (
                String(rs.code || '').toLowerCase() === 'additional mail bag' ||
                String(rs.name || '').toLowerCase() === 'additional mail bag' ||
                String(rs.code || '') === '10910'
              ))
            );
          const resolvedServiceId = matchingService ? String((matchingService as any).internalId ?? (matchingService as any).id ?? '') : '';

          let freqStr = "0,0,0,0,0,0";
          if (s.frequency === 'Adhoc') {
            freqStr = "0,0,0,0,0,1";
          } else if (Array.isArray(s.frequency)) {
            const daysMap = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
            const boolArr = daysMap.map(d => s.frequency.includes(d) ? '1' : '0');
            freqStr = [...boolArr, '0'].join(',');
          }

          return {
            id: resolvedServiceId,
            name: s.name,
            price: String(s.rate),
            freq: freqStr
          };
        });

        const opName = (mode === 'Quote' || mode === 'Resell') ? 'quoteCustomer' : 'signCustomer';
        const customerIdVal = (lead as any).internalid || lead.id;

        const rawSelContactId = values.selectedContactId || (values.selectedContactIds && values.selectedContactIds.length > 0 ? values.selectedContactIds[0] : "");
        const matchedContactObj = contacts.find(c => String(c.id || '').trim() === String(rawSelContactId).trim());
        const candidateContactId = (matchedContactObj as any)?.netsuiteId || (matchedContactObj as any)?.internalid || (matchedContactObj as any)?.internalId || rawSelContactId;
        const contactIdVal = (candidateContactId && /^\d+$/.test(String(candidateContactId).trim())) ? String(candidateContactId).trim() : "";
        const salesRecordIdVal = lead.salesRecordInternalId || "";
        const commDateVal = values.startDate ? format(values.startDate, 'dd/MM/yyyy') : "";
        const amNameVal = lead.accountManagerAssigned || "";

        const expectedPayload = {
          operation: opName,
          requestParams: {
            customerId: customerIdVal,
            contactId: contactIdVal,
            salesRecordId: salesRecordIdVal,
            salesRepId: salesRepId,
            accountManagerId: salesRepId,
            accountManagerName: amNameVal,
            commDate: commDateVal,
            createShipMateAccount: values.createShipMateAccount || undefined,
            services: mappedServices,
            dateArray: []
          }
        };

        const expectedUrl = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc&requestData=${encodeURIComponent(JSON.stringify(expectedPayload))}&accountManagerName=${encodeURIComponent(amNameVal)}&accountManagerId=${encodeURIComponent(salesRepId)}`;

        // If Quote or Resell mode, trigger NetSuite Quote API in background
        if (mode === 'Quote' || mode === 'Resell') {
          const existingScfsForQuote = await getScfRecords(lead.id);
          const latestScfForQuote = (existingScfsForQuote && existingScfsForQuote.length > 0) ? existingScfsForQuote[0] : null;
          const priorServicesListForQuote = (latestScfForQuote && latestScfForQuote.services && latestScfForQuote.services.length > 0)
            ? latestScfForQuote.services
            : (lead?.services || []);

          const isServiceModifiedOrNew = (s: any, priorList: any[]) => {
            const sName = (s.name || s.service || '').toLowerCase().trim();
            const priorMatch = priorList.find((p: any) => (p.name || p.service || '').toLowerCase().trim() === sName);
            if (!priorMatch) return true;
            const newPrice = Number(s.price || s.rate || 0);
            const oldPrice = Number(priorMatch.price || priorMatch.rate || 0);
            if (Math.abs(newPrice - oldPrice) > 0.001) return true;
            const formatFreq = (f: any) => Array.isArray(f) ? [...f].sort().join(',') : String(f || '').trim();
            return formatFreq(s.freq || s.frequency) !== formatFreq(priorMatch.freq || priorMatch.frequency);
          };

          const modifiedOrNewServicesForQuote = mappedServices.filter(s => isServiceModifiedOrNew(s, priorServicesListForQuote));

          const hasPriorQuote = (existingScfsForQuote && existingScfsForQuote.length > 0) ||
            !!lead.commRegId ||
            ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won'].includes(lead.status || '');

          const servicesToPassToQuote = (mode === 'Resell' || isLpoProcessLead)
            ? mappedServices
            : (hasPriorQuote
              ? (modifiedOrNewServicesForQuote.length > 0 ? modifiedOrNewServicesForQuote : mappedServices)
              : mappedServices);

          const expectedPayloadQuote = {
            operation: opName,
            requestParams: {
              customerId: customerIdVal,
              contactId: contactIdVal,
              salesRecordId: salesRecordIdVal,
              salesRepId: salesRepId,
              accountManagerId: salesRepId,
              accountManagerName: amNameVal,
              commDate: commDateVal,
              createShipMateAccount: values.createShipMateAccount || undefined,
              services: servicesToPassToQuote,
              dateArray: []
            }
          };

          const expectedUrlQuote = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc&requestData=${encodeURIComponent(JSON.stringify(expectedPayloadQuote))}&accountManagerName=${encodeURIComponent(amNameVal)}&accountManagerId=${encodeURIComponent(salesRepId)}`;

          console.group(`🌐 [NetSuite API 1900 Call] ${opName}`);
          console.log(`📡 Full Request URL:\n${expectedUrlQuote}`);
          console.log(`📦 Unencoded JSON Payload (requestData):\n`, expectedPayloadQuote);
          console.log(`📋 Parameters Breakdown:`, {
            operation: opName,
            customerId: customerIdVal,
            contactId: contactIdVal,
            salesRecordId: salesRecordIdVal,
            salesRepId: salesRepId,
            accountManagerId: salesRepId,
            accountManagerName: amNameVal,
            commDate: commDateVal,
            createShipMateAccount: values.createShipMateAccount || undefined,
            services: servicesToPassToQuote
          });
          console.groupEnd();

          submitServiceQuote({
            operation: opName,
            customerId: customerIdVal,
            contactId: contactIdVal,
            salesRecordId: salesRecordIdVal,
            salesRepId: salesRepId,
            services: servicesToPassToQuote,
            commDate: commDateVal,
            accountManagerName: amNameVal,
            userEmail: user?.email || userProfile?.email || undefined,
            createShipMateAccount: values.createShipMateAccount || undefined,
          })
            .then(async (nsResponse) => {
              console.group(`✅ [NetSuite API 1900 Response]`);
              console.log(`Response Payload:`, nsResponse);
              if (nsResponse.requestUrl) console.log(`Executed Request URL:\n${nsResponse.requestUrl}`);
              if (nsResponse.requestData) console.log(`Executed JSON Payload:\n`, nsResponse.requestData);
              console.groupEnd();

              if (nsResponse.success) {
                if (nsResponse.commRegId && nsResponse.dynamicScfUrl) {
                  await updateLeadCommReg(lead.id, nsResponse.commRegId, nsResponse.dynamicScfUrl);
                  console.log(`[NetSuite Sync Success] Updated commRegId ${nsResponse.commRegId} for lead ${lead.id}`);
                }
              } else {
                console.warn(`[NetSuite Sync Warning] NetSuite response message:`, nsResponse.message);
                await logActivity(lead.id, {
                  type: 'Update',
                  notes: `Background NetSuite Sync status: ${nsResponse.message || 'Unknown status'}`,
                  author: 'System'
                });
              }
            })
            .catch(async (err) => {
              console.warn(`[NetSuite API 1900 Warning]`, err);
              await logActivity(lead.id, {
                type: 'Update',
                notes: `Background NetSuite Sync notice: ${err.message || err}`,
                author: 'System'
              });
            });

          if (isLpoProcessLead) {
            triggerNetSuiteQuoteForChildLeads(lead, {
              operation: opName,
              services: servicesToPassToQuote,
              commDateVal: commDateVal,
              amNameVal: amNameVal,
              salesRepId: salesRepId,
              contactIdVal: contactIdVal,
              salesRecordIdVal: salesRecordIdVal,
              createShipMateAccount: values.createShipMateAccount || undefined,
            });
          }
        }

        // Map selected products with precalculated fuel surcharges to save directly on SCF document
        const scfProducts = selectionType === 'services' ? [] : products.filter(p => selectedProducts.includes(p.id)).map(p => {
          const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
          const speed = (p.deliverySpeed || '').toLowerCase();
          const surchargePerc = surchargeRates ? (speed === 'premium' ? surchargeRates.premium : (speed === 'express' ? surchargeRates.express : 0)) : 12.5;
          const surchargeAmt = basePrice * (surchargePerc / 100);
          const totalVal = basePrice + surchargeAmt;
          return {
            ...p,
            surchargePerc,
            surchargeAmt,
            totalVal
          };
        });

        if (mode === 'Quote' || mode === 'Resell') {
          setSubmittingProgress(60);
          setSubmittingStep('Generating service commencement contract & link...');

          const existingScfs = await getScfRecords(lead.id);
          let activeOrNewScfId: string;

          const currentUserName = userProfile?.displayName || user?.displayName || '';
          const currentUserEmail = user?.email || userProfile?.email || '';
          const createdByString = currentUserName
            ? (currentUserEmail ? `${currentUserName} (${currentUserEmail})` : currentUserName)
            : (currentUserEmail || 'Unknown User');

          const scfData = {
            contactId: values.selectedContactIds?.join(','),
            services: serviceSelections,
            products: scfProducts,
            startDate: values.startDate ? values.startDate.toISOString() : new Date().toISOString(),
            accountType: values.accountType === 'Standard' ? 'BAU' : (values.accountType === 'Corporate' || values.accountType === 'Multisite' ? 'Corporate / Multisite' : (values.accountType || 'BAU')),
            status: 'Pending' as const,
            isResell: mode === 'Resell',
            processCommission: mode === 'Resell' && isCustomerSuccessOrAdmin ? resellProcessCommission : false,
            createdBy: createdByString,
            createdByName: currentUserName,
            createdByEmail: currentUserEmail,
            createdByUid: user?.uid || userProfile?.uid || '',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

          setPreparedChildScfPayload(scfData);
          setPreparedServiceSelections(serviceSelections);

          const activeScfs = (existingScfs || []).filter((s: any) => s.status !== 'Cancelled');
          activeScfs.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

          // 1. Explicit target SCF passed via prop (e.g. from Redo Quote button)
          const targetPendingScf = scfId ? activeScfs.find((s: any) => s.id === scfId && s.status === 'Pending') : null;

          // 2. Find any active Pending SCF
          const latestPendingScf = activeScfs.find((s: any) => s.status === 'Pending');

          // 3. Find any Accepted/Signed SCF
          const latestAcceptedScf = activeScfs.find((s: any) =>
            s.status === 'Signed' || s.status === 'Accepted' || s.status === 'Quote Accepted' || !!s.acceptedAt || !!s.signedAt
          );

          if (targetPendingScf) {
            activeOrNewScfId = targetPendingScf.id;
            await updateScfRecord(lead.id, activeOrNewScfId, scfData);
            for (const oldScf of activeScfs) {
              if (oldScf.id !== activeOrNewScfId) {
                await updateScfStatus(lead.id, oldScf.id, 'Cancelled', `Superseded by updated quote SCF (${activeOrNewScfId})`).catch(() => { });
              }
            }
          } else if (latestPendingScf) {
            // If a pending SCF already exists, reuse and update it to PREVENT duplicate pending SCFs
            activeOrNewScfId = latestPendingScf.id;
            await updateScfRecord(lead.id, activeOrNewScfId, scfData);
            for (const oldScf of activeScfs) {
              if (oldScf.id !== activeOrNewScfId) {
                await updateScfStatus(lead.id, oldScf.id, 'Cancelled', `Superseded by updated quote SCF (${activeOrNewScfId})`).catch(() => { });
              }
            }
          } else if (latestAcceptedScf) {
            // An accepted agreement exists and user explicitly confirmed a revision
            const revisionScfData = {
              ...scfData,
              isRevision: true,
              supersedesScfId: latestAcceptedScf.id
            };
            activeOrNewScfId = await createScfRecord(lead.id, revisionScfData);
            await logActivity(lead.id, {
              type: 'Update',
              notes: `Created revised quote SCF (${activeOrNewScfId}) superseding previously accepted SCF (${latestAcceptedScf.id}). Prior SCF(s) marked as Cancelled.`,
              author: user?.displayName || currentUserName || 'System'
            });
          } else {
            activeOrNewScfId = await createScfRecord(lead.id, scfData);
            if (activeScfs.length > 0) {
              await logActivity(lead.id, {
                type: 'Update',
                notes: `Created new quote SCF (${activeOrNewScfId}). Prior SCF(s) marked as Cancelled.`,
                author: user?.displayName || currentUserName || 'System'
              });
            }
          }

          const scfUrl = `${window.location.origin}/scf/${activeOrNewScfId}`;
          await updateLeadCommReg(lead.id, lead.commRegId || '', scfUrl);

          if (skipEmail) {
            const isCompanyOrSignedCustomer =
              mode === 'Resell' ||
              (lead as any).leadType === 'Company' ||
              ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '') ||
              (typeof window !== 'undefined' && window.location.pathname.startsWith('/companies/'));

            const isResendingQuote =
              !!scfId ||
              !!latestPendingScf ||
              ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won', 'Signed Customer'].includes(lead.status || '');

            if (!isCompanyOrSignedCustomer && !isResendingQuote) {
              await updateLeadStatus(lead.id, 'Quote Sent');
            }
            if (selectedChildLeadIds.size > 0) {
              await processMultiSiteChildLeads('Quote Sent', scfData, serviceSelections);
            }
            if (mode === 'Resell') {
              await autoResolvePendingCsAndCancellationRequests(lead, serviceSelections, activeOrNewScfId);
              await dispatchResellItNotificationIfNeeded();
            }
            const actionLabel = mode === 'Resell' ? 'Resell' : 'Quote';
            await logActivity(lead.id, {
              type: 'Update',
              notes: `Processed sales option: ${actionLabel} for services (no email sent).`,
              author: user?.displayName || 'Unknown'
            });
            toast({
              title: 'Success!',
              description: selectedChildLeadIds.size > 0
                ? `${actionLabel} saved for active lead and ${selectedChildLeadIds.size} child account(s).`
                : `The ${actionLabel.toLowerCase()} process has been completed without sending an email.`
            });
            setIsSubmitting(false);
            onOpenChange(false);
            onSuccess?.();
            return;
          }

          try {
            setSubmittingProgress(85);
            setSubmittingStep('Compiling quote & resell email preview template...');

            const res = await fetch('/api/scf/generate-quote-preview', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                leadId: lead.id,
                contactId: values.selectedContactIds?.join(','),
                scfUrl,
                startDate: values.startDate ? format(values.startDate, 'MMM dd, yyyy') : '',
                services: serviceSelections,
                products: selectionType === 'services' ? [] : products.filter(p => selectedProducts.includes(p.id))
              })
            });
            const data = await res.json();
            if (data.success) {

              const amUser = allUsers.find(u => u.displayName?.toLowerCase().trim() === lead.accountManagerAssigned?.toLowerCase().trim());
              const defaultSenderEmail = mode === 'Resell'
                ? (user?.email || userProfile?.email || amUser?.email || '')
                : (amUser?.email || user?.email || '');
              const lpoCcEmails = await resolveLpoCcEmails(franchiseeEmail);
              const resolvedCc = mode === 'Resell'
                ? Array.from(new Set([
                  'alexandra.bathman@mailplus.com.au',
                  ...(franchiseeEmail ? [franchiseeEmail] : []),
                  ...(lpoCcEmails ? lpoCcEmails.split(',').map((e: string) => e.trim()).filter(Boolean) : [])
                ])).join(', ')
                : lpoCcEmails;

              setSelectedTemplate('custom');
              setEmailPreviewData({
                to: data.contactEmail,
                cc: resolvedCc,
                bcc: '',
                subject: '',
                html: '<p>Hi,</p><p><br></p>',
                scfId: activeOrNewScfId,
                primaryColor: data.primaryColor || '#095C7B',
                fontFamily: data.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                logoUrl: data.logoUrl || '',
                senderEmail: defaultSenderEmail,
                notifyOnOpen: true
              });
              setSubmittingProgress(100);
              setShowEmailPreview(true);
              setIsSubmitting(false);
              return; // Wait for user to click send email
            } else {
              throw new Error(data.message);
            }
          } catch (e) {
            console.error("Failed to generate quote preview:", e);
            toast({ variant: 'destructive', title: 'Preview Error', description: 'Failed to generate email preview.' });
            setIsSubmitting(false);
            return;
          }
        } else if (mode === 'Signup') {
          // Check if there is an existing SCF record. If not, create one and notify the user.
          const existingScfs = await getScfRecords(lead.id);
          if (!existingScfs || existingScfs.length === 0) {
            const scfProducts = selectionType === 'services' ? [] : products.filter(p => selectedProducts.includes(p.id)).map(p => {
              const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
              const speed = (p.deliverySpeed || '').toLowerCase();
              const surchargePerc = surchargeRates ? (speed === 'premium' ? surchargeRates.premium : (speed === 'express' ? surchargeRates.express : 0)) : 12.5;
              const surchargeAmt = basePrice * (surchargePerc / 100);
              const totalVal = basePrice + surchargeAmt;
              return {
                ...p,
                surchargePerc,
                surchargeAmt,
                totalVal
              };
            });

            const currentUserName = userProfile?.displayName || user?.displayName || '';
            const currentUserEmail = user?.email || userProfile?.email || '';
            const createdByString = currentUserName
              ? (currentUserEmail ? `${currentUserName} (${currentUserEmail})` : currentUserName)
              : (currentUserEmail || 'Unknown User');

            const signupScfData = {
              contactId: values.selectedContactId || values.selectedContactIds?.join(',') || '',
              services: serviceSelections,
              products: scfProducts,
              startDate: values.startDate ? values.startDate.toISOString() : new Date().toISOString(),
              accountType: values.accountType === 'Standard' ? 'BAU' : (values.accountType === 'Corporate' || values.accountType === 'Multisite' ? 'Corporate / Multisite' : (values.accountType || 'BAU')),
              status: 'Pending',
              createdBy: createdByString,
              createdByName: currentUserName,
              createdByEmail: currentUserEmail,
              createdByUid: user?.uid || userProfile?.uid || '',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };

            setPreparedChildScfPayload(signupScfData);
            setPreparedServiceSelections(serviceSelections);

            const scfId = await createScfRecord(lead.id, signupScfData);

            const scfUrl = `${window.location.origin}/scf/${scfId}`;
            await updateLeadCommReg(lead.id, lead.commRegId || '', scfUrl);

            toast({
              title: "SCF Created",
              description: "The Service Creation Form (SCF) has been created. The Terms & Conditions (T&Cs) have not yet been accepted via the SCF."
            });
          } else {
            const latestScf = existingScfs[0];
            setPreparedChildScfPayload(latestScf || { services: serviceSelections });
            setPreparedServiceSelections(serviceSelections);
          }

          // 1. Call NetSuite APIs first
          try {
            const latestScf = (existingScfs && existingScfs.length > 0) ? existingScfs[0] : null;
            const priorServicesList = (latestScf && latestScf.services && latestScf.services.length > 0)
              ? latestScf.services
              : (lead?.services || []);

            const isServiceModifiedOrNewSignup = (s: any, priorList: any[]) => {
              const sName = (s.name || s.service || '').toLowerCase().trim();
              const priorMatch = priorList.find((p: any) => (p.name || p.service || '').toLowerCase().trim() === sName);
              if (!priorMatch) return true;
              const newPrice = Number(s.price || s.rate || 0);
              const oldPrice = Number(priorMatch.price || priorMatch.rate || 0);
              if (Math.abs(newPrice - oldPrice) > 0.001) return true;
              const formatFreq = (f: any) => Array.isArray(f) ? [...f].sort().join(',') : String(f || '').trim();
              return formatFreq(s.freq || s.frequency) !== formatFreq(priorMatch.freq || priorMatch.frequency);
            };

            const modifiedOrNewServices = mappedServices.filter(s => isServiceModifiedOrNewSignup(s, priorServicesList));

            const hasPriorQuote = (existingScfs && existingScfs.length > 0) ||
              !!lead.commRegId ||
              ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won'].includes(lead.status || '');

            const signupServices = isLpoProcessLead
              ? mappedServices
              : (hasPriorQuote
                ? (modifiedOrNewServices.length > 0 ? modifiedOrNewServices : mappedServices)
                : mappedServices);

            const nsResponse = await submitServiceQuote({
              operation: 'signCustomer',
              customerId: (lead as any).internalid || lead.id,
              contactId: contactIdVal,
              salesRecordId: lead.salesRecordInternalId || "",
              salesRepId: salesRepId,
              services: signupServices,
              commDate: values.startDate ? format(values.startDate, 'dd/MM/yyyy') : "",
              accountManagerName: lead.accountManagerAssigned,
              userEmail: user?.email || userProfile?.email || undefined,
              createShipMateAccount: values.createShipMateAccount || undefined,
            });
            if (nsResponse.success && nsResponse.commRegId && nsResponse.dynamicScfUrl) {
              await updateLeadCommReg(lead.id, nsResponse.commRegId, nsResponse.dynamicScfUrl);
            }
          } catch (nsSyncErr) {
            console.error("NetSuite submitServiceQuote failed:", nsSyncErr);
          }

          const shouldCreateLocalMile = !isLpoNetworkBucket && Boolean(values.createLocalMileAccount);
          const shouldCreateShipMate = !isLpoNetworkBucket && Boolean(values.createShipMateAccount);

          if (shouldCreateLocalMile || shouldCreateShipMate) {
            if (shouldCreateLocalMile) {
              await updateLeadDetails(lead.id, lead, { localMileTrialsRemaining: 0 });
              if (values.localmileContactIds && values.localmileContactIds.length > 0) {
                await Promise.all(
                  values.localmileContactIds.map(contactId =>
                    Promise.all([
                      updateContactSendEmail(lead.id, contactId),
                      updateContactInLead(lead.id, contactId, { accessToLocalMile: 'yes' })
                    ])
                  )
                );
              }
            }
            try {
              await initiateSignup({
                leadId: lead.id,
                services: [],
                startDate: values.startDate ? format(values.startDate, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
                localmileAccess: shouldCreateLocalMile || undefined,
                shipmateAccess: shouldCreateShipMate || undefined,
                accountManagerName: lead.accountManagerAssigned
              });
            } catch (nsErr) {
              console.error("Failed to initiate NetSuite signup for products:", nsErr);
            }
          }

          // 2. Update services & signup metadata AFTER NetSuite API calls complete
          await updateLeadServices(lead.id, serviceSelections, {
        effectiveDate: values.startDate ? format(values.startDate, 'yyyy-MM-dd') : undefined,
        archiveHistory: true,
        reason: 'Updated via Service Selection Dialog',
        updatedBy: user?.displayName || 'Staff',
      });
          await updateLeadDetails(lead.id, lead, {
            ...(values.startDate ? { startDate: values.startDate.toISOString() } : {}),
            ...(scfProducts && scfProducts.length > 0 ? { products: scfProducts } : {}),
            createShipMateAccount: shouldCreateShipMate,
            createLocalMileAccount: shouldCreateLocalMile,
            ...(selectionType ? { lastSelectionType: selectionType } : {}),
          });

          if (selectedBank) {
            const bankLocId = selectedBank.id || selectedBank.internalId || selectedBankId;
            const bankLocName = selectedBank.name || selectedBank.locationName || '';
            await saveOrUpdateTaggedAddress(lead.id, {
              tag: 'EB/CB Bank',
              address1: selectedBank.address1 || selectedBank.name,
              street: selectedBank.address1 || selectedBank.name,
              city: selectedBank.suburb || selectedBank.city,
              suburb: selectedBank.suburb || selectedBank.city,
              state: selectedBank.state,
              zip: selectedBank.postCode || selectedBank.postcode,
              lat: selectedBank.lat || selectedBank.latitude,
              lng: selectedBank.lng || selectedBank.longitude
            });
            const locUpdates = {
              bankLocationId: bankLocId,
              bankLocationName: bankLocName,
              bankLocation: {
                id: bankLocId,
                name: bankLocName,
                suburb: selectedBank.suburb || selectedBank.city || '',
                state: selectedBank.state || '',
                postCode: selectedBank.postCode || selectedBank.postcode || '',
                address1: selectedBank.address1 || selectedBank.name || ''
              }
            };
            await updateLeadDetails(lead.id, lead, locUpdates);
            setLocalLead(prev => prev ? ({ ...prev, ...locUpdates }) : prev);
          }

          if (h2hAddress) {
            await saveOrUpdateTaggedAddress(lead.id, {
              tag: 'H2H Address',
              ...h2hAddress
            });
          }

          const selectedContacts = contacts.filter(c => values.selectedContactIds?.includes(c.id));
          const contactEmails = selectedContacts.map(c => c.email).filter(Boolean);
          const signupEmailsString = contactEmails.length > 0 ? contactEmails.join(', ') : (lead.customerServiceEmail || '');

          // Handle LocalMile schedule creation ONLY for confirmed existing LocalMile customers
          const hasLocalMileAccess = !isLpoNetworkBucket && (values.createLocalMileAccount || lead?.hasCreatedJob === true || lead?.localMileTrialsRemaining !== undefined || selectedContacts.some(c => c?.accessToLocalMile === 'yes'));
          if (hasLocalMileAccess) {
            const todayStr = format(new Date(), 'yyyy-MM-dd');
            const chosenStartStr = values.startDate ? format(values.startDate, 'yyyy-MM-dd') : todayStr;
            const effectiveStartDate = chosenStartStr >= todayStr ? chosenStartStr : todayStr;

            for (const s of serviceSelections) {
              const isPmpo = s.name.toLowerCase().includes('pmpo') || s.name.toLowerCase().includes('outgoing mail lodgement');
              const isRecurring = Array.isArray(s.frequency) || (typeof s.frequency === 'string' && s.frequency.toLowerCase() !== 'adhoc');
              const shouldSyncSchedule = values.createLocalMileSchedules?.[s.name] !== false;
              if (isPmpo && isRecurring && shouldSyncSchedule) {
                try {
                  const normDays = normalizeFrequencyDays(s.frequency);
                  const freqArr = Array.isArray(normDays) && normDays.length > 0 ? normDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
                  const schedRes = await fetch('/api/localmile/scheduled-jobs', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      companyId: lead.id,
                      parentId: "",
                      startDate: effectiveStartDate,
                      frequency: freqArr,
                      service: 'site-to-australia post',
                      userRole: 'customer',
                      accountManagerName: lead.accountManagerAssigned || '',
                      customer: {
                        company: lead.companyName || '',
                        address: lead.postalAddress?.street || lead.address?.street || '',
                        suburb: lead.postalAddress?.city || lead.address?.city || '',
                        state: lead.postalAddress?.state || lead.address?.state || 'NSW',
                        postcode: lead.postalAddress?.zip || lead.address?.zip || '',
                        email: selectedContacts[0]?.email || lead.customerServiceEmail || '',
                        phone: selectedContacts[0]?.phone || lead.customerPhone || ''
                      },
                      recipient: {
                        company: 'Australia Post',
                        address: lead.postalAddress?.street || lead.address?.street || '',
                        suburb: lead.postalAddress?.city || lead.address?.city || '',
                        state: lead.postalAddress?.state || lead.address?.state || 'NSW',
                        postcode: lead.postalAddress?.zip || lead.address?.zip || '',
                        firstName: 'Australia',
                        lastName: 'Post',
                        phone: '13 13 18',
                        email: 'no-reply@auspost.com.au'
                      },
                      auspostContact: {
                        firstName: 'Australia',
                        lastName: 'Post',
                        phone: '13 13 18',
                        email: 'no-reply@auspost.com.au'
                      }
                    })
                  });
                  if (!schedRes.ok) {
                    const errJson = await schedRes.json().catch(() => ({}));
                    console.error('Failed to create localmile schedule:', errJson);
                    toast({
                      variant: 'destructive',
                      title: 'LocalMile Schedule Warning',
                      description: errJson?.message || `Could not create ${s.name} schedule in LocalMile Plus.`,
                    });
                  }
                } catch (e: any) {
                  console.error('Failed to create localmile schedule', e);
                  toast({
                    variant: 'destructive',
                    title: 'LocalMile Schedule Warning',
                    description: e?.message || `Could not create ${s.name} schedule in LocalMile Plus.`,
                  });
                }
              }
            }
          }

          if (skipEmail) {
            await updateLeadStatus(lead.id, 'Won', undefined, {
              source: 'signup',
              author: userProfile?.displayName || user?.displayName || user?.email || undefined,
              authorEmail: user?.email || userProfile?.email || undefined,
              authorUid: user?.uid || userProfile?.uid || undefined,
            });
            if (selectedChildLeadIds.size > 0) {
              await processMultiSiteChildLeads('Won', preparedChildScfPayload, serviceSelections);
            }
            const signupDesc = selectionType === 'both'
              ? `both services (${values.selectedServices.join(', ')}) and products`
              : selectionType === 'products'
                ? 'products only'
                : `services only (${values.selectedServices.join(', ')})`;

            await logActivity(lead.id, {
              type: 'Update',
              notes: `Processed sales option: Signup for ${signupDesc} (no email sent).`,
              author: user?.displayName || 'Unknown'
            });
            toast({ title: 'Success!', description: selectedChildLeadIds.size > 0 ? `Signup completed for active lead and ${selectedChildLeadIds.size} child account(s).` : 'Signup has been completed successfully without sending an email.' });
            setIsSubmitting(false);
            onOpenChange(false);
            onSuccess?.();
            return;
          }

          const amUser = allUsers.find(u => u.displayName?.toLowerCase().trim() === lead.accountManagerAssigned?.toLowerCase().trim());
          const defaultSenderEmail = amUser?.email || user?.email || '';
          const lpoCcEmails = await resolveLpoCcEmails(franchiseeEmail);

          setSelectedTemplate('custom');
          setEmailPreviewData({
            to: signupEmailsString,
            cc: lpoCcEmails,
            bcc: '',
            subject: '',
            html: '<p>Hi,</p><p><br></p>',
            scfId: '',
            primaryColor: '#095C7B',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            logoUrl: '',
            senderEmail: defaultSenderEmail,
            notifyOnOpen: true
          });
          setShowEmailPreview(true);
          setIsSubmitting(false);

          const signupDesc = selectionType === 'both'
            ? `both services (${values.selectedServices.join(', ')}) and products`
            : selectionType === 'products'
              ? 'products only'
              : `services only (${values.selectedServices.join(', ')})`;

          await logActivity(lead.id, {
            type: 'Update',
            notes: `Processed sales option: Signup for ${signupDesc}`,
            author: user?.displayName || 'Unknown'
          });

          return; // Wait for user to click send email
        }
      }

      await updateLeadServices(lead.id, serviceSelections, {
        effectiveDate: values.startDate ? format(values.startDate, 'yyyy-MM-dd') : undefined,
        archiveHistory: true,
        reason: 'Updated via Service Selection Dialog',
        updatedBy: user?.displayName || 'Staff',
      });

      if (selectedBank) {
        const bankLocId = selectedBank.id || selectedBank.internalId || selectedBankId;
        const bankLocName = selectedBank.name || selectedBank.locationName || '';
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'EB/CB Bank',
          address1: selectedBank.address1 || selectedBank.name,
          street: selectedBank.address1 || selectedBank.name,
          city: selectedBank.suburb || selectedBank.city,
          suburb: selectedBank.suburb || selectedBank.city,
          state: selectedBank.state,
          zip: selectedBank.postCode || selectedBank.postcode,
          lat: selectedBank.lat || selectedBank.latitude,
          lng: selectedBank.lng || selectedBank.longitude
        });
        const locUpdates = {
          bankLocationId: bankLocId,
          bankLocationName: bankLocName,
          bankLocation: {
            id: bankLocId,
            name: bankLocName,
            suburb: selectedBank.suburb || selectedBank.city || '',
            state: selectedBank.state || '',
            postCode: selectedBank.postCode || selectedBank.postcode || '',
            address1: selectedBank.address1 || selectedBank.name || ''
          }
        };
        await updateLeadDetails(lead.id, lead, locUpdates);
        setLocalLead(prev => prev ? ({ ...prev, ...locUpdates }) : prev);
      }

      if (h2hAddress) {
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'H2H Address',
          ...h2hAddress
        });
      }

      const rawTrialAccountType = values.accountType;
      const finalTrialAccountType = (rawTrialAccountType === 'Standard' ? 'BAU' : (rawTrialAccountType === 'Corporate' || rawTrialAccountType === 'Multisite' ? 'Corporate / Multisite' : (rawTrialAccountType || 'BAU')));
      await updateLeadDetails(lead.id, lead, {
        accountType: finalTrialAccountType,
        ...(finalTrialAccountType === 'Corporate / Multisite' ? { selectedServiceOption: 'corporate' } : {})
      });

      const actionDesc = selectionType === 'both'
        ? `both services (${values.selectedServices.join(', ')}) and products`
        : selectionType === 'products'
          ? 'products only'
          : `services only (${values.selectedServices.join(', ')})`;

      await logActivity(lead.id, {
        type: 'Update',
        notes: `Processed sales option: ${mode} for ${actionDesc}`,
        author: user?.displayName || 'Unknown'
      });

      toast({
        title: 'Success!',
        description: `The ${mode.toLowerCase()} has been configured successfully.`,
      });
      onOpenChange(false);
      onSuccess?.();
    } catch (error: any) {
      console.error('Failed to save service selection:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'Failed to save service selection. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      {!lead ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Loading...</DialogTitle>
            <div className="py-8 flex justify-center"><Loader /></div>
          </DialogHeader>
        </DialogContent>
      ) : (
        <DialogContent id="step-scf-form" className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader className="pb-4 border-b space-y-3">
            <div>
              <DialogTitle>{mode} for {mode === 'Free Trial' ? 'Services' : 'Services & Products'}</DialogTitle>
              <DialogDescription>
                Configure the required details for {lead.companyName}.
              </DialogDescription>
            </div>
            {(mode === 'Quote' || mode === 'Resell' || mode === 'Signup') && (
              <nav aria-label="Workflow progress" className="flex items-center gap-2 pt-1">
                <div className={cn(
                  "flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium transition-colors",
                  !showEmailPreview
                    ? "bg-[#095c7b] text-white shadow-xs"
                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                )}>
                  {showEmailPreview ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/20 text-[10px] font-bold">1</span>
                  )}
                  <span>1. Select Services &amp; Details</span>
                </div>
                <div className="h-px flex-1 bg-slate-200 max-w-[36px]" aria-hidden="true" />
                <div className={cn(
                  "flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium transition-colors",
                  showEmailPreview
                    ? "bg-[#095c7b] text-white shadow-xs"
                    : "bg-slate-100 text-slate-500 border border-slate-200"
                )}>
                  <span className={cn(
                    "flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold",
                    showEmailPreview ? "bg-white/20 text-white" : "bg-slate-200 text-slate-600"
                  )}>2</span>
                  <span>2. Review Documents &amp; Send</span>
                </div>
              </nav>
            )}
          </DialogHeader>

          {isSubmitting ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 min-h-[360px]">
              <div className="w-full max-w-md bg-card border border-border/80 rounded-2xl p-6 sm:p-8 shadow-xl text-center space-y-6 animate-in fade-in-50 zoom-in-95 duration-200">
                <div className="relative inline-flex items-center justify-center">
                  <div className="absolute -inset-2 rounded-full bg-primary/20 animate-ping opacity-75" />
                  <div className="relative p-4 bg-primary/10 text-primary rounded-full border border-primary/20">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h3 className="font-bold text-lg text-foreground tracking-tight">
                    {mode === 'Signup' ? 'Preparing Signup Email' : mode === 'Quote' ? 'Preparing Quote Email' : mode === 'Resell' ? 'Preparing Resell Email' : 'Processing Request'}
                  </h3>
                  <p className="text-xs text-muted-foreground transition-all duration-300 min-h-[20px] font-medium">
                    {submittingStep || 'Please wait while system processes your request...'}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-muted-foreground">Progress</span>
                    <span className="font-mono text-primary font-bold text-sm">{Math.round(submittingProgress)}%</span>
                  </div>
                  <Progress value={submittingProgress} className="h-3 w-full bg-muted transition-all duration-300" />
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-4 text-[10px] border-t border-border/60">
                  <div className={cn("flex flex-col items-center gap-1.5 font-medium transition-colors", submittingProgress >= 10 ? "text-primary font-semibold" : "text-muted-foreground/50")}>
                    <div className={cn("w-2.5 h-2.5 rounded-full transition-all", submittingProgress >= 10 ? "bg-primary shadow-xs" : "bg-muted")} />
                    <span>Contacts</span>
                  </div>
                  <div className={cn("flex flex-col items-center gap-1.5 font-medium transition-colors", submittingProgress >= 30 ? "text-primary font-semibold" : "text-muted-foreground/50")}>
                    <div className={cn("w-2.5 h-2.5 rounded-full transition-all", submittingProgress >= 30 ? "bg-primary shadow-xs" : "bg-muted")} />
                    <span>NetSuite</span>
                  </div>
                  <div className={cn("flex flex-col items-center gap-1.5 font-medium transition-colors", submittingProgress >= 60 ? "text-primary font-semibold" : "text-muted-foreground/50")}>
                    <div className={cn("w-2.5 h-2.5 rounded-full transition-all", submittingProgress >= 60 ? "bg-primary shadow-xs" : "bg-muted")} />
                    <span>SCF Link</span>
                  </div>
                  <div className={cn("flex flex-col items-center gap-1.5 font-medium transition-colors", submittingProgress >= 85 ? "text-primary font-semibold" : "text-muted-foreground/50")}>
                    <div className={cn("w-2.5 h-2.5 rounded-full transition-all", submittingProgress >= 85 ? "bg-primary shadow-xs" : "bg-muted")} />
                    <span>Preview</span>
                  </div>
                </div>
              </div>
            </div>
          ) : isSending ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 min-h-[360px]">
              <div className="w-full max-w-md bg-card border border-border/80 rounded-2xl p-6 sm:p-8 shadow-xl text-center space-y-6 animate-in fade-in-50 zoom-in-95 duration-200">
                <div className="relative inline-flex items-center justify-center">
                  <div className="absolute -inset-2 rounded-full bg-primary/20 animate-ping opacity-75" />
                  <div className="relative p-4 bg-primary/10 text-primary rounded-full border border-primary/20">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h3 className="font-bold text-lg text-foreground tracking-tight">Sending Email</h3>
                  <p className="text-xs text-muted-foreground transition-all duration-300 min-h-[20px] font-medium">
                    {submittingStep || 'Delivering email to customer and updating records...'}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-muted-foreground">Sending Progress</span>
                    <span className="font-mono text-primary font-bold text-sm">{Math.round(submittingProgress)}%</span>
                  </div>
                  <Progress value={submittingProgress} className="h-3 w-full bg-muted transition-all duration-300" />
                </div>
              </div>
            </div>
          ) : showEmailPreview ? (
            <div className="flex-1 flex flex-col overflow-hidden pt-4">
              <div className="flex-1 overflow-y-auto pr-2 space-y-4 min-h-0">
                {(mode === 'Quote' || mode === 'Resell' || Boolean(emailPreviewData.scfId)) && (() => {
                  const scfPreviewUrl = emailPreviewData.scfId && typeof window !== 'undefined'
                    ? `${window.location.origin}/scf/${emailPreviewData.scfId}`
                    : '';
                  const hasStandingOrderForm = !isLpoProcessLead && (
                    hasAmpoService ||
                    Boolean(lead?.sofLink || (lead as any)?.standingOrderFormLink)
                  );
                  const sofPreviewUrl = hasStandingOrderForm && lead?.id
                    ? (lead.sofLink || (lead as any).standingOrderFormLink || (typeof window !== 'undefined' ? `${window.location.origin}/sof/${encryptLeadId(lead.id)}` : ''))
                    : '';
                  const isSofSigned = Boolean((lead as any)?.sofDetails?.signatureDataUrl);

                  if (!scfPreviewUrl && !sofPreviewUrl) return null;

                  return (
                    <div className="rounded-xl border border-[#095c7b]/20 bg-gradient-to-br from-sky-50/80 to-white p-4 shadow-xs space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                            <FileText className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900 leading-tight">
                              Review Generated Documents
                            </h4>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Verify the {hasStandingOrderForm ? 'Service Commencement Form (SCF) and Standing Order Form' : 'Service Commencement Form (SCF)'} before sending to the customer.
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {scfPreviewUrl && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => window.open(scfPreviewUrl, '_blank', 'noopener,noreferrer')}
                            className="h-9 bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white font-semibold gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>View SCF</span>
                            <ExternalLink className="h-3 w-3 opacity-75 shrink-0" aria-hidden="true" />
                          </Button>
                        )}
                        {sofPreviewUrl && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => window.open(sofPreviewUrl, '_blank', 'noopener,noreferrer')}
                            className="h-9 bg-white border-emerald-600/30 text-emerald-800 hover:bg-emerald-600 hover:text-white font-semibold gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1"
                          >
                            <Inbox className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>View Standing Order Form</span>
                            {isSofSigned && (
                              <Badge variant="secondary" className="ml-0.5 bg-emerald-100 text-emerald-800 text-[10px] px-1.5 py-0 h-4 border border-emerald-200">
                                Signed
                              </Badge>
                            )}
                            <ExternalLink className="h-3 w-3 opacity-75 shrink-0" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })()}
                {(mode === 'Signup' || mode === 'Quote' || mode === 'Resend SCF' || mode === 'Confirm Signup' || mode === 'Resell') && (
                  <div className="space-y-2">
                    <Label>Email Template</Label>
                    <Popover open={isTemplatePopoverOpen} onOpenChange={setIsTemplatePopoverOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="w-full justify-between bg-slate-50 text-xs font-normal border-slate-200">
                          <span>{selectedTemplate === 'custom' ? 'Custom Email' : (templates.find(t => t.id === selectedTemplate)?.name || 'Select a template')}</span>
                          <ChevronDown className="h-4 w-4 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[580px] p-0 max-h-[350px] overflow-y-auto" align="start">
                        <div className="p-1 space-y-1">
                          <button
                            type="button"
                            className={cn(
                              "w-full text-left px-2 py-1.5 text-xs rounded hover:bg-slate-100 transition-colors font-medium",
                              selectedTemplate === 'custom' && "bg-slate-100 font-semibold"
                            )}
                            onClick={() => {
                              applyTemplate('custom');
                              setIsTemplatePopoverOpen(false);
                            }}
                          >
                            Custom Email
                          </button>
                          <div className="border-t my-1" />
                          {groupedTemplates.map(group => {
                            const isExpanded = !!expandedGroups[group.campaignId];
                            return (
                              <div key={group.campaignId} className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => setExpandedGroups(prev => ({ ...prev, [group.campaignId]: !prev[group.campaignId] }))}
                                  className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-bold uppercase text-slate-400 bg-slate-50/50 hover:bg-slate-100/70 rounded transition-colors"
                                >
                                  <span>{group.campaignName}</span>
                                  {isExpanded ? (
                                    <ChevronDown className="h-3 w-3" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3" />
                                  )}
                                </button>
                                {isExpanded && (
                                  <div className="pl-2 space-y-0.5 animate-in slide-in-from-top-1 duration-150">
                                    {group.templates.map(t => (
                                      <button
                                        key={t.id}
                                        type="button"
                                        className={cn(
                                          "w-full text-left px-2 py-1.5 text-xs rounded hover:bg-slate-100 transition-colors",
                                          selectedTemplate === t.id && "bg-slate-100 font-semibold text-primary"
                                        )}
                                        onClick={() => {
                                          applyTemplate(t.id);
                                          setIsTemplatePopoverOpen(false);
                                        }}
                                      >
                                        {t.name}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                )}
                <div className="space-y-2">
                  <Label>From</Label>
                  <Select
                    value={emailPreviewData.senderEmail}
                    onValueChange={(val) => setEmailPreviewData(prev => ({ ...prev, senderEmail: val }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select Sender Email" />
                    </SelectTrigger>
                    <SelectContent>
                      {groupedUsers.map(group => (
                        <SelectGroup key={group.name}>
                          <SelectLabel>{group.name}</SelectLabel>
                          {group.users.map(u => (
                            <SelectItem key={u.uid || u.email} value={u.email}>
                              {u.displayName || u.email} ({u.email})
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                      {groupedUsers.length === 0 && user?.email && (
                        <SelectItem value={user.email}>
                          {user.displayName || user.email} ({user.email})
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>To</Label>
                  <Input value={emailPreviewData.to} disabled className="bg-muted" />
                </div>
                <div className="space-y-2">
                  <Label>CC (Comma separated)</Label>
                  <Input
                    value={emailPreviewData.cc}
                    onChange={e => setEmailPreviewData(prev => ({ ...prev, cc: e.target.value }))}
                    placeholder="e.g. manager@mailplus.com.au"
                  />
                  <div className="flex flex-col gap-1 mt-1">
                    {lpoChildFranchiseeEmails && !emailPreviewData.cc.includes(lpoChildFranchiseeEmails) && (
                      <p className="text-xs text-muted-foreground cursor-pointer hover:underline" onClick={() => setEmailPreviewData(prev => ({ ...prev, cc: prev.cc ? `${prev.cc}, ${lpoChildFranchiseeEmails}` : lpoChildFranchiseeEmails }))}>
                        Suggestion (LPO Child Franchisees): <span className="font-semibold text-primary">{lpoChildFranchiseeEmails}</span>
                      </p>
                    )}
                    {franchiseeEmail && !emailPreviewData.cc.includes(franchiseeEmail) && (
                      <p className="text-xs text-muted-foreground cursor-pointer hover:underline" onClick={() => setEmailPreviewData(prev => ({ ...prev, cc: prev.cc ? `${prev.cc}, ${franchiseeEmail}` : franchiseeEmail }))}>
                        Suggestion (Franchisee): <span className="font-semibold text-primary">{franchiseeEmail}</span>
                      </p>
                    )}
                    {accountManagerEmail && !emailPreviewData.cc.includes(accountManagerEmail) && (
                      <p className="text-xs text-muted-foreground cursor-pointer hover:underline" onClick={() => setEmailPreviewData(prev => ({ ...prev, cc: prev.cc ? `${prev.cc}, ${accountManagerEmail}` : accountManagerEmail }))}>
                        Suggestion (Account Manager): <span className="font-semibold text-primary">{accountManagerEmail}</span>
                      </p>
                    )}
                    {mode === 'Resell' && (
                      <p className="text-[11px] text-[#095c7b] bg-sky-50/80 border border-sky-200/80 rounded-md px-2.5 py-1.5 mt-1">
                        Resell correspondence defaults to your email as sender, with Alexandra Bathman and the Franchisee automatically CC&apos;d.
                      </p>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>BCC (Comma separated)</Label>
                  <Input
                    value={emailPreviewData.bcc}
                    onChange={e => setEmailPreviewData(prev => ({ ...prev, bcc: e.target.value }))}
                    placeholder="e.g. bcc@mailplus.com.au"
                  />
                  {accountManagerEmail && !emailPreviewData.bcc.includes(accountManagerEmail) && (
                    <p className="text-xs text-muted-foreground mt-1 cursor-pointer hover:underline" onClick={() => setEmailPreviewData(prev => ({ ...prev, bcc: prev.bcc ? `${prev.bcc}, ${accountManagerEmail}` : accountManagerEmail }))}>
                      Suggestion (Account Manager): <span className="font-semibold text-primary">{accountManagerEmail}</span>
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Subject</Label>
                  <Input
                    id="service-email-subject"
                    value={emailPreviewData.subject}
                    onChange={e => setEmailPreviewData(prev => ({ ...prev, subject: e.target.value }))}
                    placeholder="Enter email subject..."
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-md p-3">
                    <Checkbox
                      id="notifyOnOpenServiceQuote"
                      checked={emailPreviewData.notifyOnOpen}
                      onCheckedChange={(checked) => setEmailPreviewData(prev => ({ ...prev, notifyOnOpen: !!checked }))}
                    />
                    <div className="grid gap-1 leading-none">
                      <label
                        htmlFor="notifyOnOpenServiceQuote"
                        className="text-xs font-semibold leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex items-center gap-1.5 cursor-pointer text-slate-800"
                      >
                        <Bell className="h-3.5 w-3.5 text-[#095c7b]" />
                        Notify me (In-App & Email Alert) when recipient opens this email
                      </label>
                      <p className="text-[11px] text-slate-500">
                        You will receive a notification and inbox alert when this quote/signup email is opened.
                      </p>
                    </div>
                  </div>
                  {emailPreviewData.notifyOnOpen && <OpenTrackingTips className="mt-1" />}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Email Body</Label>
                    <div className="flex gap-2 flex-wrap items-center">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1">
                            Placeholders <ChevronDown className="h-3 w-3" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-h-60 overflow-y-auto">
                          <DropdownMenuItem onClick={() => insertContent('{{Contact.Name}}')}>Contact Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Contact.FirstName}}')}>Contact First Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Company.Name}}')}>Company Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Prospect.ProspectPlusID}}')}>Prospect+ ID</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{SalesRep.Name}}')}>Sales Rep Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Name}}')}>Franchisee Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Name}}')}>AM Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{AccountManager.TelcodeNumber}}')}>AM Telcode Number</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Mobile}}')}>AM Mobile</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Calendly}}')}>AM Calendly</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.Name}}')}>Logged-In User Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.TelcodeNumber}}')}>Logged-In User Telcode Number</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.AirCallNumber}}')}>Logged-In User AirCall Number</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{FuelSurcharge.Rate}}')}>Current Fuel Surcharge Rate</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.ContactBookingLink}}')}>Contact Booking Link</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.GeneralBookingLink}}')}>General Booking Link</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.City}}')}>Lead City</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Trials.Remaining}}')}>Trials Remaining</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{acceptUrl}}')}>Accept URL (SCF Link)</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Sender.Signature}}')}>Sender Signature</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Thermoguard.Link}}')}>Thermoguard Link</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileRegistrationLink}}')}>LocalMile Registration Link</DropdownMenuItem>
                          {!isLpoProcessLead && (
                            <DropdownMenuItem onClick={() => insertContent('{{Lead.StandingOrderFormLink}}')}>Standing Order Form Link</DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileActivationLink}}')}>LocalMile Activation Link</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileSecurityCode}}')}>LocalMile Security Code</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Schedule.ServiceDate}}')}>Scheduled Service Date</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Franchisee.MainContact}}')}>Franchisee Contact Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Email}}')}>Franchisee Email</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Mobile}}')}>Franchisee Mobile</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => insertContent('{{Receiver.Name}}')}>Receiver Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Receiver.CompanyName}}')}>Receiver Company Name</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Receiver.FullAddress}}')}>Receiver Full Address</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Ticket.Number}}')}>Ticket Number</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Tracking.ID}}')}>Tracking ID</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Packages.Code}}')}>Package Code</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => insertContent('{{Packages.ConnoteNumber}}')}>Connote Number</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => insertContent('{{unsubscribe_link}}')}>Unsubscribe Link</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => insertContent(generateServiceTableHtml())}
                      >
                        + Service Table
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => insertContent('{{Thermoguard.Link}}')}
                      >
                        + Thermoguard Link
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => insertContent('{{Lead.LocalMileRegistrationLink}}')}
                      >
                        + LocalMile Link
                      </Button>

                      {!isLpoProcessLead && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => insertContent('{{Lead.StandingOrderFormLink}}')}
                        >
                          + Standing Order Link
                        </Button>
                      )}

                      {selectedProducts.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => insertContent(generateProductTableHtml())}
                        >
                          + Product Table
                        </Button>
                      )}
                    </div>
                  </div>
                  <VisualIframeEditor
                    body={emailPreviewData.html}
                    setBody={html => setEmailPreviewData(prev => ({ ...prev, html }))}
                    primaryColor={emailPreviewData.primaryColor}
                    fontFamily={emailPreviewData.fontFamily}
                    logoUrl={emailPreviewData.logoUrl}
                  />
                </div>
              </div>
              <DialogFooter className="flex-shrink-0 pt-4 border-t mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    disabled={isSending}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowEmailPreview(false)}
                    disabled={isSending}
                    className="text-slate-700 hover:text-slate-900 gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Back to Services
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleCompleteWithoutEmail}
                    disabled={isSending}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    Complete without Email
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSendEmail}
                    disabled={isSending}
                    className="bg-[#095c7b] hover:bg-[#064258] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1"
                  >
                    {isSending ? <Loader /> : 'Send Email'}
                  </Button>
                </div>
              </DialogFooter>
            </div>
          ) : isAddingContact ? (
            <div className="flex-1 overflow-y-auto pr-2 py-4 min-h-0 space-y-4">
              <AddContactForm leadId={lead.id} onContactAdded={handleContactAdded} />
              <Button variant="ghost" size="sm" className="w-full mt-4" onClick={() => setIsAddingContact(false)}>Cancel</Button>
            </div>
          ) : (
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(
                  handleSubmit,
                  (errors) => {
                    console.error("Form validation failed:", errors);
                    toast({
                      variant: 'destructive',
                      title: 'Form Validation Error',
                      description: 'Please check the form fields and ensure everything is filled correctly.'
                    });
                  }
                )}
                className="flex-1 flex flex-col overflow-hidden pt-4"
              >
                <div className="flex-1 overflow-y-auto -mx-6 px-6 py-2 space-y-6 min-h-0">

                  {(() => {
                    const phoneErr = getQuoteOrSignupPhoneValidationError(localLead || lead, mode);
                    if (!phoneErr) return null;
                    return (
                      <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
                        <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-rose-950 dark:text-rose-100">Head Office Number Not Allowed</p>
                          <p className="mt-0.5 leading-relaxed">{phoneErr}</p>
                        </div>
                      </div>
                    );
                  })()}

                  {mode === 'Signup' && !isScfAcceptedForLead(lead) && (
                    <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                        <div>
                          <p className="font-semibold text-sm text-amber-950 dark:text-amber-100">No Signed SCF Present</p>
                          <p className="text-slate-600 dark:text-slate-300 text-xs">
                            This lead has not accepted an SCF online. If you received a physical/manual SCF, upload it now to record the accepted Terms &amp; Conditions date and unlock signup.
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setIsManualScfUploadOpen(true)}
                        className="bg-[#095c7b] hover:bg-[#064258] text-white shrink-0 w-full sm:w-auto"
                      >
                        <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload Manual SCF
                      </Button>
                    </div>
                  )}

                  {mode === 'Resell' && (
                    <div className="rounded-xl border border-[#095c7b]/20 bg-gradient-to-r from-sky-50/80 via-white to-emerald-50/50 p-3.5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                          <Briefcase className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            Resell Workflow &bull; {lead?.companyName || 'Customer'}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Configure updated services below. Emails will be sent from your account with Alexandra Bathman &amp; the Franchisee CC&apos;d.
                          </p>
                        </div>
                      </div>
                      {(() => {
                        const prevMrr = computeServicesMrr(lead?.services || []);
                        const watchedRates = form.getValues('rates') || {};
                        const nextMrr = (selectedServices || []).reduce((sum, sName) => {
                          const rate = Number(watchedRates[sName] || 0);
                          if (!Number.isFinite(rate) || rate <= 0) return sum;
                          const freq = form.getValues(`frequencies.${sName}` as any);
                          if (freq === 'Adhoc') return sum + Math.round(rate * 4.33 * 100) / 100;
                          const daysCount = Array.isArray(freq) ? freq.length : 0;
                          return sum + Math.round(rate * daysCount * 4.33 * 100) / 100;
                        }, 0);
                        const delta = Math.round((nextMrr - prevMrr) * 100) / 100;
                        return (
                          <div className="flex items-center gap-2 shrink-0 bg-white/90 border border-slate-200 rounded-lg px-2.5 py-1.5">
                            <div className="text-right">
                              <div className="text-[10px] font-medium text-slate-500">Projected MRR</div>
                              <div className="text-xs font-bold text-slate-900">
                                ${prevMrr.toFixed(0)} &rarr; ${nextMrr.toFixed(0)}/mo
                              </div>
                            </div>
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[11px] font-bold",
                                delta > 0
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : delta < 0
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-slate-50 text-slate-600 border-slate-200"
                              )}
                            >
                              {delta > 0 ? `+$${delta.toFixed(0)}` : delta < 0 ? `-$${Math.abs(delta).toFixed(0)}` : '$0'}
                            </Badge>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {mode === 'Quote' && hasAcceptedScf && (
                    <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-blue-900 dark:text-blue-200">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                        <div>
                          <p className="font-semibold text-sm text-blue-950 dark:text-blue-100">
                            SCF Already Accepted {acceptedScf?.acceptedAt ? `(${format(new Date(acceptedScf.acceptedAt), 'dd MMM yyyy')})` : ''}
                          </p>
                          <p className="text-slate-600 dark:text-slate-300 text-xs">
                            This lead already has an accepted Service Commencement Form on file. If you are completing customer onboarding, switch to <strong>Signup</strong> to finalize services without creating a duplicate agreement.
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setMode('Signup')}
                        className="bg-[#095c7b] hover:bg-[#064258] text-white shrink-0 w-full sm:w-auto font-medium"
                      >
                        <Briefcase className="h-3.5 w-3.5 mr-1.5" /> Switch to Signup
                      </Button>
                    </div>
                  )}

                  {(mode === 'Quote' || mode === 'Signup' || mode === 'Resell') && (
                    <div className="space-y-3 pb-5 border-b">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MousePointerClick className="w-4 h-4 text-primary animate-pulse" />
                          <Label className="text-sm font-bold text-foreground">
                            {mode === 'Quote' || mode === 'Resell' ? 'Select Quote Configuration (Required)' : 'Select Signup Configuration (Required)'}
                          </Label>
                        </div>
                        <span className="text-[11px] font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/20">
                          Click 1 of 3 Options Below
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground">
                        Please click one of the 3 cards below to configure what is included in this {mode === 'Quote' || mode === 'Resell' ? 'quote' : 'signup'}:
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        {[
                          {
                            id: 'both',
                            title: 'Both',
                            subtitle: 'Services & Products',
                            description: 'Includes pickup services and product price plans.',
                            badge: 'Full Package',
                            icon: Layers,
                          },
                          {
                            id: 'services',
                            title: 'Services Only',
                            subtitle: 'Pickup & Lodgement',
                            description: 'Includes pickup & lodgement services only. Product price plans will be hidden.',
                            badge: 'Services Only',
                            icon: Truck,
                          },
                          {
                            id: 'products',
                            title: 'Products Only',
                            subtitle: 'Satchels & Freight',
                            description: 'Includes satchel, express & freight product rate plans only.',
                            badge: 'Products Only',
                            icon: Package,
                          },
                        ].map((opt) => {
                          const isSelected = selectionType === opt.id;
                          const IconComponent = opt.icon;
                          return (
                            <div
                              key={opt.id}
                              role="button"
                              tabIndex={0}
                              onClick={async () => {
                                const newType = opt.id as 'both' | 'services' | 'products';
                                setSelectionType(newType);
                                if (newType === 'products' || newType === 'both') {
                                  const currentServices = form.getValues('selectedServices') || [];
                                  if (!currentServices.includes('MP Parcel Pickup')) {
                                    form.setValue('selectedServices', [...currentServices, 'MP Parcel Pickup']);
                                    const currentRates = form.getValues('rates') || {};
                                    form.setValue('rates', { ...currentRates, 'MP Parcel Pickup': currentRates['MP Parcel Pickup'] ?? 0 });
                                    const currentFreqs = form.getValues('frequencies') || {};
                                    form.setValue('frequencies', { ...currentFreqs, 'MP Parcel Pickup': currentFreqs['MP Parcel Pickup'] || 'Adhoc' });
                                  }
                                }
                                if (lead) {
                                  try {
                                    await updateLeadDetails(lead.id, lead, { lastSelectionType: newType as any });
                                  } catch (err) {
                                    console.error("Failed to save selection type:", err);
                                  }
                                }
                              }}
                              className={cn(
                                "relative flex flex-col justify-between p-3.5 rounded-xl border-2 cursor-pointer transition-all duration-200 select-none text-left group",
                                isSelected
                                  ? "border-primary bg-primary/10 shadow-md ring-2 ring-primary/20 dark:bg-primary/20"
                                  : "border-slate-200 dark:border-slate-800 bg-card hover:border-primary/60 hover:bg-accent/50 hover:shadow-sm"
                              )}
                            >
                              <div>
                                <div className="flex items-center justify-between w-full mb-2">
                                  <span className={cn(
                                    "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border",
                                    isSelected
                                      ? "bg-primary text-primary-foreground border-primary"
                                      : "bg-muted text-muted-foreground border-slate-200 dark:border-slate-700"
                                  )}>
                                    {opt.badge}
                                  </span>
                                  {isSelected ? (
                                    <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
                                  ) : (
                                    <Circle className="w-5 h-5 text-muted-foreground/40 shrink-0 group-hover:text-primary/60 transition-colors" />
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 mb-1">
                                  <IconComponent className={cn("w-4 h-4 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} />
                                  <h4 className={cn(
                                    "text-xs sm:text-sm font-bold",
                                    isSelected ? "text-primary" : "text-foreground group-hover:text-primary transition-colors"
                                  )}>
                                    {opt.title}
                                  </h4>
                                </div>

                                <p className="text-[11px] text-muted-foreground leading-snug">
                                  {opt.description}
                                </p>
                              </div>

                              <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[10px] font-semibold">
                                <span className={isSelected ? "text-primary font-bold" : "text-muted-foreground group-hover:text-primary transition-colors"}>
                                  {isSelected ? "✓ Option Selected" : "Click to Select →"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {selectionType === null && (
                        <div className="mt-3 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
                          <Info className="w-4 h-4 text-amber-600 shrink-0" />
                          <p className="text-xs font-medium">
                            <strong>Action Required:</strong> Please click one of the 3 cards above (Services Only, Products Only, or Both) to display the corresponding form options.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {selectionType !== null && (
                    <>
                      {(mode === 'Free Trial' || mode === 'Quote' || mode === 'Signup' || mode === 'Resend SCF' || mode === 'Confirm Signup' || mode === 'Resell') && (
                        <FormField
                          control={form.control}
                          name="selectedContactIds"
                          render={() => (
                            <FormItem>
                              <FormLabel>Send {mode === 'Quote' || mode === 'Resell' ? 'Commencement Form' : 'Email'} To</FormLabel>
                              <div className="max-h-48 overflow-y-auto w-full rounded-md border p-4 space-y-3">
                                {(contacts || []).filter(c => !isContactEmpty(c)).length > 0 ? (
                                  (contacts || []).filter(c => !isContactEmpty(c)).map((contact, index) => {
                                    const contactVal = contact.id || contact.email || `contact-${index}`;
                                    return (
                                      <FormField
                                        key={contactVal}
                                        control={form.control}
                                        name="selectedContactIds"
                                        render={({ field }) => {
                                          const currentValue = field.value || [];
                                          const isChecked = currentValue.includes(contactVal);
                                          return (
                                            <FormItem
                                              key={contactVal}
                                              className="flex flex-row items-start space-x-3 space-y-0"
                                            >
                                              <FormControl>
                                                <Checkbox
                                                  checked={isChecked}
                                                  onCheckedChange={(checked) => {
                                                    const nextContactIds = checked
                                                      ? [...currentValue, contactVal]
                                                      : currentValue.filter(
                                                        (value) => value !== contactVal
                                                      );
                                                    field.onChange(nextContactIds);
                                                    form.setValue('shipmateContactIds', nextContactIds);
                                                  }}
                                                />
                                              </FormControl>
                                              <FormLabel className="text-sm font-normal flex flex-col w-full cursor-pointer">
                                                <span className="flex items-center gap-2 font-medium">
                                                  {contact.name || 'Unnamed Contact'}
                                                  {contact.isPrimary && (
                                                    <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-700 border-amber-200 py-0 px-1.5 h-3.5 font-bold">Primary</Badge>
                                                  )}
                                                  {contact.isAccountsPayable && (
                                                    <Badge variant="outline" className="text-[9px] bg-purple-50 text-purple-700 border-purple-200 py-0 px-1.5 h-3.5 font-bold">AP</Badge>
                                                  )}
                                                </span>
                                                <span className="text-xs text-muted-foreground">{contact.email}</span>
                                              </FormLabel>
                                            </FormItem>
                                          )
                                        }}
                                      />
                                    )
                                  })
                                ) : (
                                  <p className="text-xs text-muted-foreground italic">No contacts available.</p>
                                )}
                              </div>
                              <Button variant="outline" size="sm" className="w-full mt-2" onClick={() => setIsAddingContact(true)}>
                                <UserPlus className="mr-2 h-4 w-4" /> Add New Contact
                              </Button>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {(mode === 'Quote' || mode === 'Signup' || mode === 'Resell') && selectionType !== 'services' && (
                        <div className="space-y-4 border-t pt-4">
                          <h3 className="font-semibold text-sm">Chosen Pricing Plan</h3>

                          <div className="max-w-md">
                            <FormField
                              control={form.control}
                              name="chosenPremiumPlan"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Premium Price Plan</FormLabel>
                                  <Select
                                    disabled={!isPremiumEligible}
                                    value={isPremiumEligible ? (field.value || 'Merchant') : 'None'}
                                    onValueChange={field.onChange}
                                  >
                                    <FormControl>
                                      <SelectTrigger className="bg-card">
                                        <SelectValue placeholder="Select plan" />
                                      </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                      {!isPremiumEligible && (
                                        <SelectItem value="None">None (Not Eligible)</SelectItem>
                                      )}
                                      <SelectItem value="Merchant">Merchant Selected</SelectItem>
                                      <SelectItem value="Standard">Standard</SelectItem>
                                      <SelectItem value="Enterprise">Enterprise</SelectItem>
                                    </SelectContent>
                                  </Select>
                                  {!isPremiumEligible ? (
                                    <p className="text-xs text-red-500 font-medium">
                                      Not Eligible: Address is not in linked franchisee's StarTrack territory.
                                    </p>
                                  ) : (
                                    <p className="text-xs text-green-600 font-medium">
                                      Eligible: Address mapped in franchisee's territory.
                                    </p>
                                  )}
                                </FormItem>
                              )}
                            />
                          </div>
                        </div>
                      )}

                      {(selectionType === 'services' || selectionType === 'both') && (
                        <FormField
                          control={form.control}
                          name="selectedServices"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Add Services</FormLabel>
                              <FormControl>
                                <Select
                                  onValueChange={(val) => {
                                    const newName = getSuffixedName(val, field.value || []);
                                    field.onChange([...(field.value || []), newName]);
                                    form.setValue(`frequencies.${newName}`, isLpoProcessLead ? 'Adhoc' : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
                                    form.setValue(`rateTypes.${newName}`, 'per_service');
                                    const matchingService = rawServices.find(rs => rs.name === val || rs.code === val || rs.netsuiteItemName === val);
                                    const defaultDesc = matchingService?.description || matchingService?.details || '';
                                    if (defaultDesc) {
                                      form.setValue(`descriptions.${newName}`, defaultDesc);
                                      form.setValue(`serviceDetails.${newName}`, defaultDesc);
                                    }
                                  }}
                                >
                                  <SelectTrigger className="w-[300px] bg-card">
                                    <SelectValue placeholder="Select a service to add" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {availableServices.map(s => (
                                      <SelectItem key={s.internalId} value={s.label}>
                                        {s.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {selectedServices.length > 0 && (
                        <div className="rounded-xl border border-slate-200 mt-6 bg-white overflow-hidden shadow-sm">
                          <div className="bg-slate-50/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Truck className="w-4 h-4 text-[#095c7b]" />
                              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                {selectionType === 'products' ? 'Included Default Service' : 'Selected Services'}
                              </h4>
                            </div>
                            {selectionType === 'products' ? (
                              <span className="text-[11px] bg-[#095c7b]/10 text-[#095c7b] font-medium px-2 py-0.5 rounded-full border border-[#095c7b]/20">
                                Default service for Products Only
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                                {selectedServices.length} {selectedServices.length === 1 ? 'service' : 'services'}
                              </span>
                            )}
                          </div>

                          <div className="divide-y divide-slate-200/80">
                            {selectedServices.map((serviceName) => (
                              <div key={serviceName} className="p-4 space-y-3.5 hover:bg-slate-50/30 transition-colors">
                                {/* Header: Service Name + LocalMile Sync + Remove */}
                                <div className="flex items-center justify-between gap-3">
                                  <div className="font-semibold text-sm text-slate-900 min-w-0 truncate">
                                    {serviceName}
                                  </div>
                                  <div className="flex items-center gap-3 shrink-0">
                                    {mode === 'Signup' && !isLpoNetworkBucket && (serviceName.toLowerCase().includes('ampo') || serviceName.toLowerCase().includes('pmpo')) && hasLocalMileAccessRender && (
                                      <FormField
                                        control={form.control}
                                        name={`createLocalMileSchedules.${serviceName}`}
                                        render={({ field }) => (
                                          <FormItem className="flex flex-row items-center space-x-2 space-y-0">
                                            <FormControl>
                                              <Checkbox
                                                checked={field.value !== false}
                                                onCheckedChange={field.onChange}
                                              />
                                            </FormControl>
                                            <FormLabel className="font-medium text-xs text-slate-600 cursor-pointer whitespace-nowrap">
                                              LocalMile Sync
                                            </FormLabel>
                                          </FormItem>
                                        )}
                                      />
                                    )}
                                    {!(selectionType === 'products' && serviceName === 'MP Parcel Pickup') && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label={`Remove ${serviceName}`}
                                        className="h-8 w-8 p-0 rounded-full text-slate-400 hover:text-destructive hover:bg-red-50"
                                        onClick={() => {
                                          const newSelected = selectedServices.filter(s => s !== serviceName);
                                          form.setValue('selectedServices', newSelected);

                                          const freqs = { ...form.getValues('frequencies') };
                                          delete freqs[serviceName];
                                          form.setValue('frequencies', freqs);

                                          const rates = { ...form.getValues('rates') };
                                          delete rates[serviceName];
                                          form.setValue('rates', rates);
                                          const rTypes = { ...form.getValues('rateTypes') };
                                          delete rTypes[serviceName];
                                          form.setValue('rateTypes', rTypes);
                                          form.clearErrors(`rates.${serviceName}` as any);
                                          form.clearErrors(`frequencies.${serviceName}` as any);

                                          const descs = { ...form.getValues('descriptions') };
                                          delete descs[serviceName];
                                          form.setValue('descriptions', descs);

                                          const sDetails = { ...form.getValues('serviceDetails') };
                                          delete sDetails[serviceName];
                                          form.setValue('serviceDetails', sDetails);

                                          const schedules = { ...form.getValues('createLocalMileSchedules') };
                                          if (schedules[serviceName] !== undefined) {
                                            delete schedules[serviceName];
                                            form.setValue('createLocalMileSchedules', schedules);
                                          }
                                        }}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    )}
                                  </div>
                                </div>

                                {/* Controls: Frequency + Rate stacked cleanly on mobile/narrow, side-by-side on wider */}
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                                  <div className={cn(
                                    'space-y-1.5',
                                    (mode === 'Signup' || mode === 'Quote' || mode === 'Resell') ? 'md:col-span-7' : 'md:col-span-12'
                                  )}>
                                    <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                      Frequency
                                    </span>
                                    <FormField
                                      control={form.control}
                                      name={`frequencies.${serviceName}`}
                                      render={({ field }) => (
                                        <FormItem className="space-y-1">
                                          <FormControl>
                                            <ServiceFrequencySelector
                                              value={field.value}
                                              onChange={field.onChange}
                                            />
                                          </FormControl>
                                        </FormItem>
                                      )}
                                    />
                                  </div>

                                  {(mode === 'Signup' || mode === 'Quote' || mode === 'Resell') && (
                                    <div className="md:col-span-5 space-y-2">
                                      <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        Rate
                                      </span>
                                      <FormField
                                        control={form.control}
                                        name={`rates.${serviceName}`}
                                        render={({ field }) => (
                                          <FormItem>
                                            <FormControl>
                                              <div className="relative">
                                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-medium">$</span>
                                                <Input
                                                  type="number"
                                                  step="0.01"
                                                  min="0"
                                                  placeholder="0.00"
                                                  className="pl-7 h-9 tabular-nums bg-white"
                                                  {...field}
                                                  onChange={(e) => {
                                                    const val = e.target.value;
                                                    field.onChange(val === '' ? '' : parseFloat(val));
                                                  }}
                                                  value={field.value !== undefined && field.value !== null ? field.value : ''}
                                                />
                                              </div>
                                            </FormControl>
                                          </FormItem>
                                        )}
                                      />
                                      <FormField
                                        control={form.control}
                                        name={`rateTypes.${serviceName}`}
                                        render={({ field }) => {
                                          const isMonthlyRate = field.value === 'monthly';
                                          return (
                                            <div className="space-y-1">
                                              <div className="inline-flex w-full p-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
                                                <button
                                                  type="button"
                                                  onClick={() => field.onChange('per_service')}
                                                  className={cn(
                                                    'flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-all',
                                                    !isMonthlyRate
                                                      ? 'bg-white text-[#095c7b] shadow-2xs ring-1 ring-slate-200/80'
                                                      : 'text-slate-500 hover:text-slate-800'
                                                  )}
                                                >
                                                  Per Service
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => field.onChange('monthly')}
                                                  className={cn(
                                                    'flex-1 px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-all',
                                                    isMonthlyRate
                                                      ? 'bg-indigo-600 text-white shadow-2xs'
                                                      : 'text-slate-500 hover:text-slate-800'
                                                  )}
                                                >
                                                  Monthly
                                                </button>
                                              </div>
                                              {isMonthlyRate && (
                                                <p className="text-[11px] text-indigo-700 font-medium leading-snug">
                                                  Billed as qty 1/month; keep pickup days selected.
                                                </p>
                                              )}
                                            </div>
                                          );
                                        }}
                                      />
                                    </div>
                                  )}
                                </div>

                                {/* Optional Description / Details */}
                                <FormField
                                  control={form.control}
                                  name={`descriptions.${serviceName}`}
                                  render={({ field }) => (
                                    <FormItem className="space-y-0">
                                      <FormControl>
                                        <Input
                                          placeholder="Description / details (optional)"
                                          className="text-xs h-8 bg-slate-50/70 hover:bg-slate-50 focus:bg-white border-slate-200 placeholder:text-slate-400"
                                          {...field}
                                          value={field.value || ''}
                                          onChange={(e) => {
                                            field.onChange(e.target.value);
                                            form.setValue(`serviceDetails.${serviceName}`, e.target.value);
                                          }}
                                        />
                                      </FormControl>
                                    </FormItem>
                                  )}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Mandatory Bank Location Selection when EB or CB is selected */}
                      {(selectionType === 'services' || selectionType === 'both') && isBankingServiceSelected(selectedServices) && (() => {
                        const stateVal = normalizeState(lead?.state || lead?.address?.state || '');
                        const nearbyBanks = getNearbyBanks(lead, partnerLocations);
                        const query = bankSearchQuery.trim().toLowerCase();

                        let displayBanks = nearbyBanks.filter((b) => {
                          if (!query) return true;
                          return (
                            (b.name || '').toLowerCase().includes(query) ||
                            (b.suburb || b.city || '').toLowerCase().includes(query) ||
                            (b.postCode || b.postcode || '').toLowerCase().includes(query) ||
                            (b.displayLabel || '').toLowerCase().includes(query)
                          );
                        });

                        const isFallback = query !== '' && displayBanks.length === 0;
                        if (isFallback) {
                          const allStateBanks = getNearbyBanks({ ...lead, state: '' }, partnerLocations);
                          displayBanks = allStateBanks.filter((b) =>
                            (b.name || '').toLowerCase().includes(query) ||
                            (b.suburb || b.city || '').toLowerCase().includes(query) ||
                            (b.postCode || b.postcode || '').toLowerCase().includes(query) ||
                            (b.displayLabel || '').toLowerCase().includes(query)
                          );
                        }

                        const activeBankId = selectedBankId || (selectedBank ? String(selectedBank.id || selectedBank.internalId) : '') || String(lead?.bankLocationId || lead?.partnerLocationId || '');
                        const matchingBank = displayBanks.find(b =>
                          b.id === activeBankId ||
                          String(b.raw?.id) === activeBankId ||
                          String(b.raw?.internalId) === activeBankId
                        ) || (activeBankId ? null : displayBanks.find(b =>
                          (lead?.bankLocationName && b.name.toLowerCase() === lead.bankLocationName.toLowerCase()) ||
                          (lead?.partnerLocationName && b.name.toLowerCase() === lead.partnerLocationName.toLowerCase())
                        ));
                        const effectiveValue = matchingBank ? matchingBank.id : activeBankId;

                        return (
                          <div className="mt-4 p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-2.5">
                            <Label className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                              <Building2 className="h-4 w-4 text-[#095c7b]" />
                              Select Bank Location <span className="text-rose-500">*</span>
                            </Label>
                            <p className="text-[11px] text-slate-500">
                              Selecting a Bank partner location is mandatory for Express Banking (EB) and Cash Banking (CB) services.
                              {stateVal ? ` Showing bank locations in ${stateVal}.` : ' Showing all nearby bank locations.'}
                            </p>

                            <div className="relative">
                              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                              <Input
                                type="text"
                                placeholder="Search bank name, suburb, or postcode..."
                                value={bankSearchQuery}
                                onChange={(e) => setBankSearchQuery(e.target.value)}
                                className="pl-8 h-8 text-xs bg-white border-slate-200"
                              />
                            </div>

                            <Select
                              value={effectiveValue}
                              onValueChange={(val) => {
                                setSelectedBankId(val);
                                const allLocs = isFallback ? getNearbyBanks({ ...lead, state: '' }, partnerLocations) : nearbyBanks;
                                const found = allLocs.find(b => b.id === val || String(b.raw?.id) === val || String(b.raw?.internalId) === val);
                                setSelectedBank(found ? found.raw : null);
                              }}
                            >
                              <SelectTrigger className="w-full bg-white text-xs border-slate-200 h-9">
                                <SelectValue placeholder="Select Bank location..." />
                              </SelectTrigger>
                              <SelectContent className="max-h-60 overflow-y-auto">
                                {displayBanks.length > 0 ? (
                                  displayBanks.map((b) => (
                                    <SelectItem key={b.id} value={b.id} className="text-xs">
                                      {b.displayLabel}
                                    </SelectItem>
                                  ))
                                ) : (
                                  <div className="p-2 text-xs text-slate-500 text-center">
                                    {query
                                      ? `No bank locations match "${bankSearchQuery}"`
                                      : `No bank locations found${stateVal ? ` in ${stateVal}` : ''}.`}
                                  </div>
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })()}

                      {/* Mandatory H2H Address Selection when H2H service is selected */}
                      {(selectionType === 'services' || selectionType === 'both') && isH2hServiceSelected(selectedServices) && (
                        <div className="mt-4 p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                          <GoogleAddressInput
                            label="H2H Service Address"
                            placeholder="Type address for H2H service..."
                            required={true}
                            showAttention={true}
                            onAddressSelect={(parsed) => setH2hAddress(parsed)}
                          />
                        </div>
                      )}

                      {(selectionType === 'products' || selectionType === 'both') && (mode === 'Quote' || mode === 'Signup' || mode === 'Resell') && (
                        <div className="space-y-4 border-t pt-6">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <h3 className="font-bold text-sm flex items-center gap-2">
                              <Package className="w-5 h-5 text-primary shrink-0" />
                              Add Premium Products to {mode}
                            </h3>
                            <Select value={pricePlan} onValueChange={(val) => {
                              setPricePlan(val);
                              const planProds = products.filter(p => p.pricePlan === val);
                              setSelectedProducts(planProds.map(p => p.id));
                            }}>
                              <SelectTrigger className="w-[180px] h-9 bg-card">
                                <SelectValue placeholder="Price Plan" />
                              </SelectTrigger>
                              <SelectContent>
                                {availablePricePlans.map(plan => (
                                  <SelectItem key={plan} value={plan}>{plan}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {productsLoading ? (
                            <div className="flex justify-center py-4"><Loader /></div>
                          ) : products.filter(p => p.pricePlan === pricePlan).length === 0 ? (
                            <p className="text-xs text-muted-foreground">No products found for this plan.</p>
                          ) : (
                            <div className="rounded-md border bg-card overflow-hidden">
                              <Table>
                                <TableHeader className="bg-muted/50">
                                  <TableRow>
                                    <TableHead className="w-[50px]">Include</TableHead>
                                    <TableHead>Product</TableHead>
                                    <TableHead>Weight</TableHead>
                                    <TableHead className="text-right">Base Price (Inc. GST)</TableHead>
                                    <TableHead className="text-right">Surcharge</TableHead>
                                    <TableHead className="text-right">Total (Inc. Fuel Surcharge & GST)</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {(() => {
                                    const filtered = products.filter(p => p.pricePlan === pricePlan);
                                    const sorted = [...filtered].sort((a, b) => {
                                      const parseWeight = (p: any) => {
                                        const weightStr = String(p.productWeight || p.weightRange || p.weight || '');
                                        const match = weightStr.match(/(\d+(?:\.\d+)?)\s*kg/i);
                                        return match ? parseFloat(match[1]) : 999;
                                      };
                                      return parseWeight(a) - parseWeight(b);
                                    });
                                    return sorted.map(product => {
                                      const isChecked = selectedProducts.includes(product.id);
                                      const basePrice = Number(product.salesPriceIncGst || Number(product.salesPriceExcGst || 0) * 1.1);
                                      const surchargePerc = surchargeRates ? (product.deliverySpeed?.toLowerCase() === 'premium' ? surchargeRates.premium : (product.deliverySpeed?.toLowerCase() === 'express' ? surchargeRates.express : 0)) : 12.5;
                                      const surchargeAmt = basePrice * (surchargePerc / 100);
                                      const totalVal = basePrice + surchargeAmt;
                                      return (
                                        <TableRow key={product.id}>
                                          <TableCell className="align-middle">
                                            <Checkbox
                                              checked={isChecked}
                                              onCheckedChange={() => {
                                                setSelectedProducts(prev =>
                                                  isChecked ? prev.filter(id => id !== product.id) : [...prev, product.id]
                                                );
                                              }}
                                            />
                                          </TableCell>
                                          <TableCell className="font-medium text-xs align-middle">{product.name || product.id}</TableCell>
                                          <TableCell className="text-xs align-middle">{product.productWeight || '-'}</TableCell>
                                          <TableCell className="text-right text-xs align-middle">${basePrice.toFixed(2)}</TableCell>
                                          <TableCell className="text-right text-xs align-middle">
                                            {surchargePerc > 0 ? `$${surchargeAmt.toFixed(2)} (${surchargePerc}%)` : '-'}
                                          </TableCell>
                                          <TableCell className="text-right text-xs font-bold align-middle">${totalVal.toFixed(2)}</TableCell>
                                        </TableRow>
                                      );
                                    });
                                  })()}
                                </TableBody>
                              </Table>
                            </div>
                          )}
                        </div>
                      )}

                      {mode === 'Free Trial' && (
                        <FormField
                          control={form.control}
                          name="trialDateRange"
                          render={({ field }) => (
                            <FormItem className="flex flex-col">
                              <FormLabel>Free Trial Period (max 5 days, no weekends)</FormLabel>
                              <Popover>
                                <PopoverTrigger asChild>
                                  <FormControl>
                                    <Button
                                      variant={"outline"}
                                      className={cn(
                                        "w-[300px] justify-start text-left font-normal bg-card hover:bg-card/90",
                                        !field.value?.from && "text-muted-foreground"
                                      )}
                                    >
                                      <CalendarIcon className="mr-2 h-4 w-4" />
                                      {field.value?.from ? (
                                        field.value.to ? (
                                          <>
                                            {format(field.value.from, "LLL dd, y")} -{" "}
                                            {format(field.value.to, "LLL dd, y")}
                                          </>
                                        ) : (
                                          format(field.value.from, "LLL dd, y")
                                        )
                                      ) : (
                                        <span>Pick a date range</span>
                                      )}
                                    </Button>
                                  </FormControl>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                  <Calendar
                                    initialFocus
                                    mode="range"
                                    defaultMonth={field.value?.from}
                                    selected={field.value}
                                    onSelect={(range) => handleDateSelect(range, field.onChange)}
                                    numberOfMonths={2}
                                    disabled={(date) => isWeekend(date) || date < new Date()}
                                  />
                                </PopoverContent>
                              </Popover>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {(mode === 'Signup' || mode === 'Quote' || mode === 'Resell' || mode === 'Free Trial' || mode === 'Confirm Signup') && (
                        <FormField
                          control={form.control}
                          name="accountType"
                          render={({ field }) => (
                            <FormItem className="space-y-2">
                              <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                                <Building className="w-3.5 h-3.5 text-[#095c7b]" />
                                Account Classification
                              </FormLabel>
                              <FormControl>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  {[
                                    { id: 'BAU', label: 'BAU', desc: 'Standard single site account', icon: Store },
                                    { id: 'J2', label: 'J2', desc: 'Outbound campaign lead', icon: Phone },
                                    { id: 'Corporate / Multisite', label: 'Corporate / Multisite', desc: 'Head office or multi-site branch account', icon: Building },
                                  ].map((item) => {
                                    const currentValue = field.value === 'Standard' ? 'BAU' : (field.value === 'Corporate' || field.value === 'Multisite' ? 'Corporate / Multisite' : (field.value || 'BAU'));
                                    const isSelected = currentValue === item.id;
                                    const Icon = item.icon;
                                    return (
                                      <div
                                        key={item.id}
                                        onClick={() => field.onChange(item.id)}
                                        className={cn(
                                          "cursor-pointer rounded-lg border-2 p-2.5 transition-all flex flex-col justify-between select-none",
                                          isSelected
                                            ? "border-[#095c7b] bg-[#095c7b]/5 shadow-xs"
                                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80"
                                        )}
                                      >
                                        <div className="flex items-center justify-between mb-1">
                                          <div className="flex items-center gap-1.5 font-semibold text-xs text-slate-800">
                                            <Icon className={cn("w-3.5 h-3.5", isSelected ? "text-[#095c7b]" : "text-slate-500")} />
                                            {item.label}
                                          </div>
                                          {isSelected ? (
                                            <span className="h-2 w-2 rounded-full bg-[#095c7b]" />
                                          ) : (
                                            <span className="h-2 w-2 rounded-full border border-slate-300" />
                                          )}
                                        </div>
                                        <p className="text-[11px] text-muted-foreground leading-tight">
                                          {item.desc}
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {(mode === 'Signup' || mode === 'Quote' || mode === 'Resell') && (

                        <FormField
                          control={form.control}
                          name="startDate"
                          render={({ field }) => (
                            <FormItem className="flex flex-col">
                              <FormLabel>Service Start Date</FormLabel>
                              <Popover>
                                <PopoverTrigger asChild>
                                  <FormControl>
                                    <Button
                                      variant={"outline"}
                                      className={cn(
                                        "w-[240px] pl-3 text-left font-normal bg-card hover:bg-card/90",
                                        !field.value && "text-muted-foreground"
                                      )}
                                    >
                                      {field.value ? (
                                        format(field.value, "PPP")
                                      ) : (
                                        <span>Pick a date</span>
                                      )}
                                      <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                    </Button>
                                  </FormControl>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                  <Calendar
                                    mode="single"
                                    selected={field.value}
                                    onSelect={field.onChange}
                                    disabled={(date) =>
                                      date < new Date() || isWeekend(date)
                                    }
                                    initialFocus
                                  />
                                </PopoverContent>
                              </Popover>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}

                      {mode === 'Signup' && !isLpoNetworkBucket && (
                        <div className="space-y-4">
                          <div className="space-y-3">
                            <FormField
                              control={form.control}
                              name="createLocalMileAccount"
                              render={({ field }) => (
                                <FormItem className={cn(
                                  "flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4 bg-card transition-colors",
                                  field.value && "border-primary/40 bg-primary/5"
                                )}>
                                  <FormControl>
                                    <Checkbox
                                      checked={field.value || false}
                                      onCheckedChange={(checked) => {
                                        field.onChange(checked);
                                        if (checked) {
                                          const currentLocalMileContacts = form.getValues('localmileContactIds') || [];
                                          if (currentLocalMileContacts.length === 0) {
                                            const defaultContactId = form.getValues('selectedContactIds')?.[0] || form.getValues('selectedContactId');
                                            if (defaultContactId) {
                                              form.setValue('localmileContactIds', [defaultContactId], { shouldValidate: true });
                                            }
                                          }
                                        }
                                      }}
                                    />
                                  </FormControl>
                                  <div className="space-y-1 leading-none">
                                    <FormLabel className="font-medium cursor-pointer">
                                      Create LocalMile account (0 free trials)
                                    </FormLabel>
                                    <p className="text-xs text-muted-foreground">
                                      This will provision a LocalMile account for this customer with 0 free trials.
                                    </p>
                                  </div>
                                </FormItem>
                              )}
                            />

                            {watchCreateLocalMileAccount && (
                              <div className="ml-2 sm:ml-4 rounded-xl border border-primary/20 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5">
                                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                                      Select Contact(s) for LocalMile Access <span className="text-destructive">*</span>
                                    </Label>
                                  </div>
                                  <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/20">
                                    Mandatory
                                  </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  Choose which contact from {lead?.companyName || 'this company'} will receive access credentials for LocalMile.
                                </p>

                                <div className="space-y-2">
                                  {contacts && contacts.filter(c => !isContactEmpty(c)).length > 0 ? (
                                    contacts.filter(c => !isContactEmpty(c)).map((contact) => {
                                      const isValidContact = Boolean(contact.name?.trim() && contact.email?.trim());
                                      const currentLmIds = form.watch('localmileContactIds') || [];
                                      const isChecked = currentLmIds.includes(contact.id);

                                      return (
                                        <div
                                          key={contact.id}
                                          className={cn(
                                            "flex items-center space-x-3 rounded-lg border p-3 bg-white dark:bg-slate-950 transition-all",
                                            !isValidContact && "opacity-60 bg-muted/40",
                                            isChecked && isValidContact && "border-primary/50 bg-primary/5 shadow-xs"
                                          )}
                                        >
                                          <Checkbox
                                            id={`lm-signup-contact-${contact.id}`}
                                            disabled={!isValidContact}
                                            checked={isValidContact && isChecked}
                                            onCheckedChange={(checked) => {
                                              if (!isValidContact) return;
                                              const nextIds = checked
                                                ? [...currentLmIds, contact.id]
                                                : currentLmIds.filter((id: string) => id !== contact.id);
                                              form.setValue('localmileContactIds', nextIds, { shouldValidate: true });
                                            }}
                                          />
                                          <Label
                                            htmlFor={`lm-signup-contact-${contact.id}`}
                                            className={cn(
                                              "flex flex-col flex-1",
                                              isValidContact ? "cursor-pointer" : "cursor-not-allowed"
                                            )}
                                          >
                                            <span className="font-semibold text-sm flex items-center gap-2">
                                              {contact.name || 'Unnamed Contact'}
                                              {contact.isPrimary && (
                                                <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-700 border-amber-200 py-0 px-1.5 h-3.5 font-bold">Primary</Badge>
                                              )}
                                              {contact.isAccountsPayable && (
                                                <Badge variant="outline" className="text-[9px] bg-purple-50 text-purple-700 border-purple-200 py-0 px-1.5 h-3.5 font-bold">AP</Badge>
                                              )}
                                              {!isValidContact && (
                                                <span className="text-xs text-destructive font-normal">(Name & email required)</span>
                                              )}
                                            </span>
                                            <span className="text-xs text-muted-foreground">{contact.email || 'No email specified'}</span>
                                          </Label>
                                        </div>
                                      );
                                    })
                                  ) : (
                                    <div className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 p-3 rounded-lg flex items-center gap-2">
                                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                                      <span>No contacts available. You must add a contact before granting LocalMile access.</span>
                                    </div>
                                  )}
                                </div>

                                {form.formState.errors.localmileContactIds && (
                                  <p className="text-xs font-semibold text-destructive mt-1.5">
                                    {form.formState.errors.localmileContactIds.message as string}
                                  </p>
                                )}

                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="w-full mt-2"
                                  onClick={() => setIsAddingContact(true)}
                                >
                                  <UserPlus className="mr-2 h-4 w-4" /> Add New Contact
                                </Button>
                              </div>
                            )}
                          </div>

                          <FormField
                            control={form.control}
                            name="createShipMateAccount"
                            render={({ field }) => (
                              <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4 bg-card">
                                <FormControl>
                                  <Checkbox
                                    checked={field.value || false}
                                    onCheckedChange={field.onChange}
                                  />
                                </FormControl>
                                <div className="space-y-1 leading-none">
                                  <FormLabel className="font-medium cursor-pointer">
                                    Create ShipMate account
                                  </FormLabel>
                                  <p className="text-xs text-muted-foreground">
                                    This will provision a ShipMate account for this customer.
                                  </p>
                                </div>
                              </FormItem>
                            )}
                          />
                        </div>
                      )}

                      {!isLpoProcessLead && selectionType !== 'products' && hasAmpoService && localLead && (() => {
                        const extraPoBoxes = (localLead.additionalAddresses || []).filter((addr) => {
                          const t = (addr.tag || '').trim().toLowerCase();
                          return t === 'po box' || t === 'additional po box';
                        });
                        const amStreetAddrs = (localLead.additionalAddresses || []).filter((addr) =>
                          (addr.tag || '').trim().toLowerCase() === 'am street'
                        );
                        const hasPrimaryPostal = Boolean(localLead.postalAddress?.street || localLead.postalAddress?.address1);
                        const hasAnyPostalOrAmst = hasPrimaryPostal || extraPoBoxes.length > 0 || amStreetAddrs.length > 0;

                        return (
                        <div className={cn("border-2 rounded-lg p-4 transition-all duration-300", hasAnyPostalOrAmst ? "border-primary/20 bg-card" : "border-amber-300 bg-amber-50/10 dark:bg-amber-950/10")}>
                          <div className="flex items-center gap-2 mb-2">
                            <Inbox className="w-5 h-5 text-primary" />
                            <h3 className="font-bold">Postal / PO Box &amp; AM Street Addresses</h3>
                          </div>
                          <p className="text-xs text-muted-foreground mb-4">Used for AMPO / AM Street service to auto-fill the Standing Order Form.</p>

                          {hasAnyPostalOrAmst ? (
                            <div className="space-y-3 mb-4">
                              {hasPrimaryPostal && localLead.postalAddress && (
                                <div className="flex items-start gap-2.5">
                                  <Inbox className="w-4.5 h-4.5 text-muted-foreground mt-1 shrink-0" />
                                  <div>
                                    {localLead.postalAddress.attention && (
                                      <p className="text-xs font-semibold text-[#095c7b]">Attention: {localLead.postalAddress.attention}</p>
                                    )}
                                    {localLead.postalAddress.address1 && (
                                      <p className="text-sm font-bold text-foreground">{localLead.postalAddress.address1}</p>
                                    )}
                                    {localLead.postalAddress.street && (
                                      <p className="text-sm font-semibold text-foreground">{localLead.postalAddress.street}</p>
                                    )}
                                    <p className="text-sm text-muted-foreground">{localLead.postalAddress.city}, {localLead.postalAddress.state} {localLead.postalAddress.zip}</p>
                                    <p className="text-xs text-muted-foreground mt-0.5">{localLead.postalAddress.country}</p>
                                  </div>
                                </div>
                              )}
                              {extraPoBoxes.map((po, idx) => (
                                <div key={po.id || idx} className="flex items-start gap-2.5 pt-2 border-t border-slate-200/70">
                                  <Inbox className="w-4.5 h-4.5 text-muted-foreground mt-1 shrink-0" />
                                  <div>
                                    {po.attention && <p className="text-xs font-semibold text-[#095c7b]">Attention: {po.attention}</p>}
                                    {po.address1 && <p className="text-sm font-bold text-foreground">{po.address1}</p>}
                                    {po.street && <p className="text-sm font-semibold text-foreground">{po.street}</p>}
                                    <p className="text-sm text-muted-foreground">{po.city}, {po.state} {po.zip}</p>
                                  </div>
                                </div>
                              ))}
                              {amStreetAddrs.map((am, idx) => (
                                <div key={am.id || idx} className="flex items-start gap-2.5 pt-2 border-t border-slate-200/70">
                                  <MapPin className="w-4.5 h-4.5 text-primary mt-1 shrink-0" />
                                  <div>
                                    <p className="text-[11px] font-bold uppercase text-primary">AM Street #{idx + 1}</p>
                                    {am.attention && <p className="text-xs font-semibold text-[#095c7b]">Attention: {am.attention}</p>}
                                    <p className="text-sm font-semibold text-foreground">{[am.address1, am.street].filter(Boolean).join(', ')}</p>
                                    <p className="text-sm text-muted-foreground">{am.city}, {am.state} {am.zip}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-amber-600 bg-amber-50 dark:bg-amber-950/20 p-3 rounded-lg text-xs font-semibold mb-4">
                              <Info className="w-4 h-4 shrink-0" />
                              <span>Please add a PO Box or AM Street address to complete Standing Order requirements.</span>
                            </div>
                          )}

                          <Button
                            type="button"
                            variant="outline"
                            className="w-full bg-primary/5 hover:bg-primary/10 border-primary/20 hover:border-primary/30 text-primary font-semibold py-5 rounded-full transition-all"
                            onClick={() => setIsPostalAddressDialogOpen(true)}
                          >
                            <Edit className="mr-2 h-4 w-4" />
                            {hasAnyPostalOrAmst ? 'Edit Postal / AM Street Addresses' : 'Add Postal / AM Street Address'}
                          </Button>
                        </div>
                        );
                      })()}

                      {mode === 'Resell' && (
                        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 shadow-xs mt-4">
                          <div className="flex items-start gap-2.5 border-b border-slate-100 pb-3">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                              <Percent className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div>
                              <h4 className="text-sm font-semibold text-slate-900">
                                Resell Commercial &amp; Billing Adjustments
                              </h4>
                              <p className="text-xs text-slate-600 mt-0.5">
                                Optional: request a Fuel Surcharge Rate change or disable the Account Admin Fee. Selecting either will email{' '}
                                <span className="font-semibold text-[#095c7b]">mailplusit@mailplus.com.au</span> (CC&apos;ing you) to update ProspectPlus.
                              </p>
                            </div>
                          </div>

                          <div className="space-y-3">
                            <div className={cn(
                              "rounded-lg border p-3 transition-colors",
                              resellUpdateFuelSurcharge ? "border-[#095c7b]/40 bg-sky-50/50" : "border-slate-200 bg-slate-50/50"
                            )}>
                              <div className="flex items-start gap-3">
                                <Checkbox
                                  id="resellUpdateFuelSurcharge"
                                  checked={resellUpdateFuelSurcharge}
                                  onCheckedChange={(checked) => setResellUpdateFuelSurcharge(!!checked)}
                                  className="mt-0.5"
                                />
                                <div className="flex-1 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label
                                      htmlFor="resellUpdateFuelSurcharge"
                                      className="text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5"
                                    >
                                      Update Fuel Surcharge Rate
                                    </label>
                                    {(lead as any)?.serviceFuelSurchargeValue !== undefined && (lead as any)?.serviceFuelSurchargeValue !== null && String((lead as any).serviceFuelSurchargeValue).trim() !== '' && (
                                      <Badge variant="outline" className="text-[11px] bg-white text-slate-600 border-slate-200">
                                        Current: {String((lead as any).serviceFuelSurchargeValue).replace(/%/g, '')}%
                                      </Badge>
                                    )}
                                  </div>
                                  {resellUpdateFuelSurcharge && (
                                    <div className="pt-1 space-y-1.5">
                                      <Label htmlFor="resellNewFuelSurchargeRate" className="text-xs font-medium text-slate-700">
                                        New Fuel Surcharge Rate (%)
                                      </Label>
                                      <div className="relative max-w-[180px]">
                                        <Input
                                          id="resellNewFuelSurchargeRate"
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          max="100"
                                          placeholder="e.g. 12.5"
                                          value={resellNewFuelSurchargeRate}
                                          onChange={(e) => setResellNewFuelSurchargeRate(e.target.value)}
                                          className="h-9 pr-7 bg-white text-sm focus-visible:ring-[#095c7b]"
                                        />
                                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 pointer-events-none">
                                          %
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className={cn(
                              "rounded-lg border p-3 transition-colors",
                              resellDisableAdminFee ? "border-amber-300 bg-amber-50/50" : "border-slate-200 bg-slate-50/50"
                            )}>
                              <div className="flex items-start gap-3">
                                <Checkbox
                                  id="resellDisableAdminFee"
                                  checked={resellDisableAdminFee}
                                  onCheckedChange={(checked) => setResellDisableAdminFee(!!checked)}
                                  className="mt-0.5"
                                />
                                <div className="flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label
                                      htmlFor="resellDisableAdminFee"
                                      className="text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5"
                                    >
                                      <Ban className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                                      Disable Account Admin Fee
                                    </label>
                                    {(lead as any)?.accountAdminFeeNotApplicable?.toLowerCase() === 'yes' && (
                                      <Badge variant="outline" className="text-[11px] bg-amber-50 text-amber-800 border-amber-200">
                                        Currently Disabled
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500">
                                    Requests the IT Team to set Account Admin Fee to Not Applicable for this company in ProspectPlus.
                                  </p>
                                </div>
                              </div>
                            </div>

                            {isCustomerSuccessOrAdmin && (
                              <div className="flex items-center justify-between p-3 rounded-lg border border-amber-200 bg-amber-50/70">
                                <div className="space-y-0.5 pr-3">
                                  <Label htmlFor="resell-commission" className="text-xs font-bold text-amber-900 cursor-pointer flex items-center gap-1.5">
                                    <Award className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                                    Process for Commission
                                  </Label>
                                  <p className="text-[11px] text-amber-800/90 leading-snug">
                                    Mark if this resell is commissionable for the Customer Success processor.
                                  </p>
                                </div>
                                <Switch
                                  id="resell-commission"
                                  checked={resellProcessCommission}
                                  onCheckedChange={setResellProcessCommission}
                                  className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {availableChildLeads.length > 0 && !isLpoProcessLead && (
                        <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3.5 mt-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2">
                              <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                                    Multi-Site Child Accounts
                                  </h4>
                                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300 font-medium">
                                    {availableChildLeads.length} Linked Sites
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                  Choose which child locations to apply this {mode} to. Unselected sites will not have their status changed.
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[11px] px-2"
                                onClick={() => setSelectedChildLeadIds(new Set(availableChildLeads.map(c => c.id)))}
                              >
                                Select All
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 text-[11px] px-2 text-muted-foreground hover:text-foreground"
                                onClick={() => setSelectedChildLeadIds(new Set())}
                              >
                                Clear Selection
                              </Button>
                            </div>
                          </div>

                          {/* Service & Pricing Replication Switch */}
                          <div className="flex items-center justify-between p-2.5 bg-white dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 rounded-lg">
                            <div className="space-y-0.5 pr-2">
                              <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                                Replicate Services, Rates &amp; Frequencies
                              </Label>
                              <p className="text-[11px] text-muted-foreground">
                                Apply the configured services, custom rates, and pickup frequency to all selected child accounts.
                              </p>
                            </div>
                            <Switch
                              checked={replicateServicesToChildLeads}
                              onCheckedChange={setReplicateServicesToChildLeads}
                            />
                          </div>

                          {/* Child Sites List */}
                          <div className="max-h-[180px] overflow-y-auto space-y-1.5 pr-1">
                            {availableChildLeads.map(child => {
                              const isChecked = selectedChildLeadIds.has(child.id);
                              const childStatus = child.customerStatus || child.status || 'New';
                              return (
                                <label
                                  key={child.id}
                                  className={cn(
                                    "flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors",
                                    isChecked
                                      ? "bg-indigo-50/70 border-indigo-200 text-indigo-950 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-200"
                                      : "bg-white border-slate-200 hover:bg-slate-100/60 dark:bg-slate-950 dark:border-slate-800 dark:hover:bg-slate-900"
                                  )}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                    <Checkbox
                                      checked={isChecked}
                                      onCheckedChange={(checked) => {
                                        setSelectedChildLeadIds(prev => {
                                          const next = new Set(prev);
                                          if (checked) next.add(child.id);
                                          else next.delete(child.id);
                                          return next;
                                        });
                                      }}
                                    />
                                    <div className="min-w-0">
                                      <p className="font-semibold truncate text-slate-800 dark:text-slate-200">
                                        {child.companyName || (child as any).businessName || 'Unnamed Child'}
                                      </p>
                                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                                        {((child as any).suburb || child.postalAddress?.city || child.address?.city) && (
                                          <span>{(child as any).suburb || child.postalAddress?.city || child.address?.city} {child.postalAddress?.state || child.address?.state || child.state}</span>
                                        )}
                                        {child.franchisee && <span>• Zee: {child.franchisee}</span>}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-slate-300">
                                      {childStatus}
                                    </Badge>
                                  </div>
                                </label>
                              );
                            })}
                          </div>

                          {selectedChildLeadIds.size > 0 && (
                            <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium pt-1">
                              ✓ This action will be applied to <strong>{lead.companyName}</strong> and <strong>{selectedChildLeadIds.size} child account(s)</strong>.
                            </div>
                          )}
                        </div>
                      )}

                      {(mode === 'Quote' || mode === 'Signup' || mode === 'Resell' || mode === 'Resend SCF' || mode === 'Confirm Signup') && (
                        <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-lg p-3 mt-4">
                          <Checkbox
                            id="skipEmailCheckbox"
                            checked={skipEmail}
                            onCheckedChange={(checked) => setSkipEmail(!!checked)}
                          />
                          <div className="grid gap-0.5 leading-none">
                            <label
                              htmlFor="skipEmailCheckbox"
                              className="text-xs font-semibold leading-none cursor-pointer text-slate-800"
                            >
                              Complete without sending email to customer
                            </label>
                            <p className="text-[11px] text-slate-500">
                              Saves services, creates SCF records, and syncs NetSuite without sending an email.
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <DialogFooter className="flex-shrink-0 pt-4 border-t mt-4">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                    Cancel
                  </Button>
                  {selectionType !== null && (
                    <Button id="step-netsuite-sync-btn" type="submit" disabled={isSubmitting}>
                      {isSubmitting ? <Loader /> : (skipEmail ? `Complete ${mode} (No Email)` : ((mode === 'Quote' || mode === 'Signup' || mode === 'Resell') ? `Preview ${mode === 'Resell' ? 'Resell' : mode} Email` : 'Submit'))}
                    </Button>
                  )}
                </DialogFooter>
              </form>
            </Form>
          )}
          {localLead && (
            <EditPostalAddressDialog
              lead={localLead}
              isOpen={isPostalAddressDialogOpen}
              onOpenChange={setIsPostalAddressDialogOpen}
              onLeadUpdated={(updates) => setLocalLead(prev => prev ? ({ ...prev, ...updates }) : prev)}
              onAddressesUpdated={async () => {
                const refreshed = await getLeadFromFirebase(localLead.id, true);
                if (refreshed) setLocalLead(refreshed);
              }}
            />
          )}
          {lead && (
            <ManualScfUploadDialog
              isOpen={isManualScfUploadOpen}
              onOpenChange={setIsManualScfUploadOpen}
              lead={lead}
              pendingScfs={leadScfs}
              onSuccess={async () => {
                if (lead?.id) {
                  getScfRecords(lead.id).then(setLeadScfs).catch(console.error);
                }
                if (onSuccess) {
                  onSuccess();
                }
              }}
            />
          )}

          <AlertDialog open={isConfirmReviseQuoteOpen} onOpenChange={setIsConfirmReviseQuoteOpen}>
            <AlertDialogContent className="w-[calc(100vw-32px)] sm:max-w-xl bg-white dark:bg-slate-900 rounded-2xl border-slate-200/80 dark:border-slate-800 p-6 shadow-2xl gap-5">
              <AlertDialogHeader className="space-y-3 text-left">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 border border-amber-200/70 dark:bg-amber-950/50 dark:border-amber-800/60 shrink-0">
                    <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  </div>
                  <AlertDialogTitle className="text-lg font-semibold text-[#095c7b] dark:text-sky-400 leading-snug">
                    Existing Accepted Agreement Detected
                  </AlertDialogTitle>
                </div>
                <AlertDialogDescription asChild>
                  <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    <p>
                      <strong className="font-semibold text-slate-900 dark:text-slate-100">{lead?.companyName || 'This lead'}</strong> already accepted an SCF{' '}
                      {acceptedScf?.acceptedAt ? (
                        <>on <strong className="font-semibold text-slate-800 dark:text-slate-200">{format(new Date(acceptedScf.acceptedAt), 'PPp')}</strong></>
                      ) : 'on file'}.
                    </p>
                    <p>
                      Creating a new quote will generate a <strong className="font-semibold text-slate-800 dark:text-slate-200">new Pending SCF</strong> and mark this proposal as a revision.
                    </p>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>

              <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 dark:border-sky-800/60 dark:bg-sky-950/40 p-3.5 text-xs leading-relaxed text-sky-900 dark:text-sky-200">
                If you are completing customer onboarding or sending next steps/welcome emails, click <strong className="font-semibold">Switch to Signup</strong> to finalize services without creating a duplicate agreement.
              </div>

              <AlertDialogFooter className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2.5 pt-1">
                <AlertDialogCancel
                  onClick={() => { setIsConfirmReviseQuoteOpen(false); setPendingValuesForConfirm(null); }}
                  className="w-full sm:w-auto mt-0 bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                >
                  Cancel
                </AlertDialogCancel>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsConfirmReviseQuoteOpen(false);
                    setIsRevisionConfirmed(true);
                    if (pendingValuesForConfirm) {
                      handleConfirm(pendingValuesForConfirm);
                    }
                  }}
                  className="w-full sm:w-auto bg-white border-amber-300 text-amber-800 hover:bg-amber-50"
                >
                  Issue Revised Quote
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setIsConfirmReviseQuoteOpen(false);
                    setPendingValuesForConfirm(null);
                    setMode('Signup');
                  }}
                  className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#064258] text-white shadow-sm"
                >
                  <Briefcase className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
                  Switch to Signup
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </DialogContent>
      )}
    </Dialog>
  );
}
