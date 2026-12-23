"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { PageHeader } from '@/components/ui/page-header';
import { collection, query, getDocs, updateDoc, doc, addDoc, limit, getDoc } from 'firebase/firestore';
import { firestore, storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { uploadAndAcceptManualScfAction } from '@/app/scf/[scfId]/actions';
import { deactivateLocalMileAccessForLead } from '@/services/localmile-deactivation';
import { deactivateMailPlusCustomerForLead } from '@/services/mailplus-customer-deactivation';
import { isLostStatusForSignUpSync } from '@/lib/netsuite-1900-helper';
import { syncCompanySignedToNetSuite1900 } from '@/services/netsuite-services-proxy';
import { Lead, CancellationRequest, ServiceSelection, RETENTION_STRATEGIES, RetentionStrategy } from '@/lib/types';
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useExistingServices } from '@/hooks/use-existing-services';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import {
  ShieldAlert,
  Smile,
  Trash2,
  HelpCircle,
  TrendingUp,
  Users,
  DollarSign,
  AlertTriangle,
  Sparkles,
  Calendar,
  ChevronRight,
  Info,
  Phone,
  PhoneCall,
  UploadCloud,
  FileCheck,
  Mail,
  Paperclip,
  FileText,
  Check,
  Plus,
  CheckCircle2
} from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer } from 'recharts';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';
import { logActivity } from '@/services/firebase';
import { ServiceSelectionDialog } from '@/components/service-selection-dialog';
import { fetch3MonthAvgInvoiceMRR } from '@/lib/cancellation-invoice-helper';

import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';

const DAYS_OF_WEEK: ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

const REASONS = ['Price too high', 'Competitor offer', 'Service Quality issues', 'No longer needed', 'Business closed', 'Other'];
const COLORS = ['#095c7b', '#38bdf8', '#fb7185', '#34d399', '#fbbf24', '#a78bfa'];

export default function CancellationDashboard() {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const [requests, setRequests] = useState<CancellationRequest[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal states
  const [selectedRequest, setSelectedRequest] = useState<CancellationRequest | null>(null);
  const [processModalOpen, setProcessModalOpen] = useState(false);
  const [processMode, setProcessMode] = useState<'save' | 'cancel'>('save');

  // Save Strategy Form States
  const [saveStrategy, setSaveStrategy] = useState<RetentionStrategy>('Keep Existing Services & Pricing');
  const [savedDate, setSavedDate] = useState<string>('');
  const [editServices, setEditServices] = useState<ServiceSelection[]>([]);
  const [saveNotes, setSaveNotes] = useState('');

  // Offline Acceptance States
  const [retentionAcceptanceMode, setRetentionAcceptanceMode] = useState<'offline_upload' | 'electronic_scf'>('offline_upload');
  const [retentionAcceptanceType, setRetentionAcceptanceType] = useState<'email_acceptance' | 'manual_scf'>('email_acceptance');
  const [acceptanceFile, setAcceptanceFile] = useState<File | null>(null);
  const [retentionSignerName, setRetentionSignerName] = useState('');
  const [retentionSignerEmail, setRetentionSignerEmail] = useState('');
  const [retentionAcceptedDate, setRetentionAcceptedDate] = useState('');
  const [retentionEffectiveDate, setRetentionEffectiveDate] = useState('');
  const [retentionExcerptNotes, setRetentionExcerptNotes] = useState('');
  const [complianceAffirmed, setComplianceAffirmed] = useState(false);

  const handleAcceptanceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validExtensions = /\.(pdf|jpe?g|png|webp|eml|msg)$/i;
    if (!validExtensions.test(file.name)) {
      toast({
        variant: 'destructive',
        title: 'Unsupported File Type',
        description: 'Please upload a PDF document, image (JPEG, PNG), or email file (.eml, .msg).',
      });
      return;
    }

    if (file.size > 30 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'File Too Large',
        description: 'The maximum allowed file size is 30MB.',
      });
      return;
    }

    setAcceptanceFile(file);
    toast({
      title: 'Document Attached',
      description: `${file.name} ready for retention verification.`,
    });
  };

  // Retention Service Editing States & Helpers
  const [showServiceEditorInRetention, setShowServiceEditorInRetention] = useState(false);
  const [isAddingCustomService, setIsAddingCustomService] = useState(false);
  const [customServiceName, setCustomServiceName] = useState('');
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState('');

  const parseFrequencyDays = (freq: any): ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')[] => {
    if (Array.isArray(freq)) return freq as ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')[];
    if (typeof freq === 'string') {
      if (freq === 'Adhoc') return [];
      if (freq.includes(',')) return freq.split(',').map(s => s.trim()) as ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')[];
      if ((DAYS_OF_WEEK as string[]).includes(freq)) return [freq as ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')];
    }
    return [];
  };

  const calculateServiceMonthlyCost = (rate: number, freq: any) => {
    if (!rate) return 0;
    if (freq === 'Adhoc') return rate * 4.33;
    if (Array.isArray(freq)) {
      return rate * freq.length * 4.33;
    }
    if (typeof freq === 'string' && freq.includes(',')) {
      return rate * freq.split(',').length * 4.33;
    }
    return rate * 1 * 4.33;
  };

  const handleToggleServiceDay = (index: number, day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri') => {
    const updated = [...editServices];
    const srv = { ...updated[index] };
    let currentDays = parseFrequencyDays(srv.frequency);
    if (srv.frequency === 'Adhoc') {
      currentDays = [];
    }
    if (currentDays.includes(day)) {
      currentDays = currentDays.filter(d => d !== day);
    } else {
      currentDays = [...currentDays, day];
    }
    srv.frequency = currentDays.length === 0 ? 'Adhoc' : currentDays;
    updated[index] = srv;
    setEditServices(updated);
  };

  const handleSetAllDays = (index: number) => {
    const updated = [...editServices];
    updated[index] = { ...updated[index], frequency: [...DAYS_OF_WEEK] };
    setEditServices(updated);
  };

  const handleSetAdhoc = (index: number) => {
    const updated = [...editServices];
    updated[index] = { ...updated[index], frequency: 'Adhoc' };
    setEditServices(updated);
  };

  const { services: existingServices } = useExistingServices();

  const availableServiceAddOptions = useMemo(() => {
    const filtered = existingServices.filter(
      (cs) => !editServices.some((es) => es.name.toLowerCase() === cs.name.toLowerCase())
    );
    return [
      ...filtered.map((s) => ({
        value: s.name,
        label: s.name,
        sublabel: s.description,
      })),
      {
        value: '__custom__',
        label: '+ Custom Service Name...',
        sublabel: 'Enter a custom name',
      },
    ];
  }, [existingServices, editServices]);

  const handleAddService = (name: string) => {
    if (!name.trim()) return;
    const trimmed = name.trim();
    const matched = existingServices.find(
      (s) => s.name.toLowerCase() === trimmed.toLowerCase()
    );
    const defaultFreqParts = matched?.defaultFrequency
      ? matched.defaultFrequency
          .split(',')
          .map((d) => d.trim())
          .filter((d): d is typeof DAYS_OF_WEEK[number] => DAYS_OF_WEEK.includes(d as any))
      : [];
    const frequency: any =
      matched?.defaultFrequency?.toLowerCase() === 'adhoc'
        ? 'Adhoc'
        : defaultFreqParts.length > 0
          ? defaultFreqParts
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    setEditServices(prev => [
      ...prev,
      {
        id: `srv-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: trimmed,
        rate: matched?.defaultRate ?? 15,
        frequency,
      }
    ]);
    setIsAddingCustomService(false);
    setCustomServiceName('');
    setSelectedServiceToAdd('');
  };

  // Cancel Form States
  const [cancelReason, setCancelReason] = useState('');
  const [trueCancellationDate, setTrueCancellationDate] = useState('');
  const [cancelNotes, setCancelNotes] = useState('');

  // Signed customer & 3-month avg invoice states
  const [avg3MonthInvoice, setAvg3MonthInvoice] = useState<number | null>(null);
  const [isSignedCustomer, setIsSignedCustomer] = useState<boolean>(false);
  const [loadingInvoiceAvg, setLoadingInvoiceAvg] = useState<boolean>(false);
  const [cancelledByFranchisee, setCancelledByFranchisee] = useState<boolean>(false);
  const [isReductionTurnedCancellation, setIsReductionTurnedCancellation] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState(false);

  // Resell workflow states
  const [fullLeadForResell, setFullLeadForResell] = useState<Lead | null>(null);
  const [isResellDialogOpen, setIsResellDialogOpen] = useState(false);
  const [loadingResellLead, setLoadingResellLead] = useState(false);

  const handleOpenResellDialog = async () => {
    if (!selectedRequest) return;
    setLoadingResellLead(true);
    try {
      const compSnap = await getDoc(doc(firestore, 'companies', selectedRequest.leadId));
      const leadSnap = compSnap.exists() ? compSnap : await getDoc(doc(firestore, 'leads', selectedRequest.leadId));
      if (leadSnap.exists()) {
        setFullLeadForResell({ id: leadSnap.id, ...leadSnap.data() } as Lead);
        setIsResellDialogOpen(true);
      } else {
        console.error("Lead/Company not found for resell dialog:", selectedRequest.leadId);
        toast({
          title: 'Customer Not Found',
          description: 'Could not locate customer details for sending resell quote.',
          variant: 'destructive',
        });
      }
    } catch (e) {
      console.error("Failed to load lead for resell:", e);
    } finally {
      setLoadingResellLead(false);
    }
  };

  const handleResellSuccess = async () => {
    if (!selectedRequest) return;
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'System';
      const processedAt = new Date().toISOString();

      await updateDoc(doc(firestore, 'cancellations', selectedRequest.id), {
        status: 'Saved',
        saveStrategy: saveStrategy || 'Change Frequency & Update Price',
        notes: saveNotes ? `Resell / Quote issued. Notes: ${saveNotes}` : 'Resell / Quote issued to customer',
        processedBy: userDisplayName,
        processedAt
      });

      const compRef = doc(firestore, 'companies', selectedRequest.leadId);
      const leadRef = doc(firestore, 'leads', selectedRequest.leadId);
      const [compSnap, leadSnap] = await Promise.all([
        getDoc(compRef),
        getDoc(leadRef)
      ]);

      const updates = {
        cancellationRequested: false,
        customerStatus: 'Won'
      };

      if (compSnap.exists()) {
        await updateDoc(compRef, updates);
        await logActivity(selectedRequest.leadId, {
          type: 'Update',
          date: processedAt,
          notes: `Customer Saved from Cancellation via Resell / Quote Update.`,
          author: userDisplayName,
        }, 'companies');
      }

      if (leadSnap.exists()) {
        await updateDoc(leadRef, updates);
        await logActivity(selectedRequest.leadId, {
          type: 'Update',
          date: processedAt,
          notes: `Customer Saved from Cancellation via Resell / Quote Update.`,
          author: userDisplayName,
        }, 'leads');
      }

      // Also resolve any matching Pending requests in 'cs_requests' for this lead
      try {
        const csSnap = await getDocs(collection(firestore, 'cs_requests'));
        const targetLeadId = String(selectedRequest.leadId || '');
        const targetNsId = String(selectedRequest.netsuiteId || '');
        const matchingCs = csSnap.docs.filter(d => {
          const dData = d.data();
          if (dData.status !== 'Pending') return false;
          const dLeadId = String(dData.leadId || '');
          const dNsId = String(dData.netsuiteId || '');
          const dPpId = String(dData.prospectPlusId || '');
          return (targetLeadId && (dLeadId === targetLeadId || dNsId === targetLeadId || dPpId === targetLeadId)) ||
            (targetNsId && (dLeadId === targetNsId || dNsId === targetNsId || dPpId === targetNsId));
        });

        for (const csDoc of matchingCs) {
          await updateDoc(csDoc.ref, {
            status: 'Saved',
            saveStrategy: saveStrategy || 'Change Frequency & Update Price',
            notes: saveNotes ? `Resell / Quote issued. Notes: ${saveNotes}` : 'Resell / Quote issued to customer',
            processedBy: userDisplayName,
            processedAt,
            updatedAt: processedAt
          }).catch(() => { });
        }
      } catch (csErr) {
        console.warn('[CancellationDashboard] Error resolving mirrored cs_requests:', csErr);
      }

      setIsResellDialogOpen(false);
      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error("Error finalizing resell save for cancellation request:", e);
    }
  };

  // Dynamic hierarchy states
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [selectedThemeId, setSelectedThemeId] = useState<string>('');
  const [selectedWhyId, setSelectedWhyId] = useState<string>('');
  const [selectedReasonId, setSelectedReasonId] = useState<string>('');

  useEffect(() => {
    fetchRequests();
    async function fetchHierarchy() {
      try {
        const snap = await getDocs(collection(firestore, 'cancellation_hierarchy'));
        setCancellationThemes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.error("Error fetching cancellation hierarchy:", e);
      }
    }
    fetchHierarchy();
  }, []);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(firestore, 'cancellations'));
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as CancellationRequest));
      // Sort: Pending first, then by requestedDate desc
      const sorted = list.sort((a, b) => {
        if (a.status === 'Pending' && b.status !== 'Pending') return -1;
        if (a.status !== 'Pending' && b.status === 'Pending') return 1;
        return new Date(b.requestedDate).getTime() - new Date(a.requestedDate).getTime();
      });
      setRequests(sorted);
    } catch (e) {
      console.error("Error fetching cancellation requests:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenProcess = async (req: CancellationRequest) => {
    setSelectedRequest(req);
    // Initialize services editing from request original services or lead's current services
    setEditServices(JSON.parse(JSON.stringify(req.originalServices || [])));
    setSaveStrategy('Keep Existing Services & Pricing');
    setSavedDate(new Date().toISOString().substring(0, 10));
    setProcessMode('save');
    setCancelReason(req.cancellationReason || 'Price too high');
    setSelectedThemeId(req.cancellationThemeId || '');
    setSelectedWhyId(req.cancellationWhyId || '');
    setSelectedReasonId(req.cancellationReasonId || '');
    setTrueCancellationDate(req.cancellationDate?.substring(0, 10) || new Date().toISOString().substring(0, 10));
    setSaveNotes('');
    setCancelNotes('');
    setCancelledByFranchisee(Boolean(req.cancelledByFranchisee || req.isFranchiseeCancelled));
    setIsReductionTurnedCancellation(Boolean(req.isReductionTurnedCancellation));

    // Reset offline acceptance states
    setRetentionAcceptanceMode('offline_upload');
    setRetentionAcceptanceType('email_acceptance');
    setAcceptanceFile(null);
    setRetentionSignerName('');
    setRetentionSignerEmail('');
    setRetentionAcceptedDate(new Date().toISOString().substring(0, 10));
    setRetentionEffectiveDate(new Date().toISOString().substring(0, 10));
    setRetentionExcerptNotes('');
    setComplianceAffirmed(false);
    setShowServiceEditorInRetention(false);
    setIsAddingCustomService(false);
    setCustomServiceName('');
    setSelectedServiceToAdd('');

    setProcessModalOpen(true);

    // Fetch signed status and 3-month average invoice value
    setLoadingInvoiceAvg(true);
    try {
      const leadDoc = await getDoc(doc(firestore, 'leads', req.leadId));
      const compDoc = await getDoc(doc(firestore, 'companies', req.leadId));
      const leadData = (compDoc.exists() ? compDoc.data() : leadDoc.data()) || {};
      const statusStr = leadData.customerStatus || leadData.status || '';
      const isSigned = ['Won', 'Signed', 'Customer', 'Lost Customer'].includes(statusStr) || compDoc.exists() || !!leadData.signedUpAt;

      setIsSignedCustomer(isSigned);

      // Pre-fill contact details from lead/company if available
      const contactPerson = leadData.primaryContactName || leadData.contactName || leadData.fullName || (leadData.contacts?.[0]?.name) || '';
      const contactMail = leadData.primaryContactEmail || leadData.email || (leadData.contacts?.[0]?.email) || '';
      setRetentionSignerName(contactPerson);
      setRetentionSignerEmail(contactMail);

      // If originalServices is empty on the request, fallback to company services
      if ((!req.originalServices || req.originalServices.length === 0) && Array.isArray(leadData.services) && leadData.services.length > 0) {
        setEditServices(JSON.parse(JSON.stringify(leadData.services)));
      }

      if (isSigned) {
        const invoiceRes = await fetch3MonthAvgInvoiceMRR(req.leadId, req.leadId);
        setAvg3MonthInvoice(invoiceRes.avgMonthlyInvoice);
      } else {
        setAvg3MonthInvoice(null);
      }
    } catch (err) {
      console.error("Error fetching signed customer invoice average:", err);
      setIsSignedCustomer(false);
      setAvg3MonthInvoice(null);
    } finally {
      setLoadingInvoiceAvg(false);
    }
  };

  const calculateMRR = (services: ServiceSelection[]) => {
    if (!services || services.length === 0) return 0;
    let mrr = 0;
    for (const service of services) {
      if (!service.rate) continue;
      if (service.frequency === 'Adhoc') {
        mrr += service.rate * 4.33;
      } else if (Array.isArray(service.frequency)) {
        const weeklyDays = service.frequency.length;
        if (weeklyDays > 0) {
          mrr += service.rate * weeklyDays * 4.33;
        }
      }
    }
    return mrr;
  };

  const handleInitiateCall = async (req: CancellationRequest, phoneNumber: string) => {
    if (!phoneNumber) return;
    try {
      initiateOutboundCall(
        phoneNumber,
        userProfile,
        undefined,
        req.contactName
          ? {
              contactName: req.contactName,
              contactType: 'contact',
              description: req.companyName || 'Cancellation Request',
            }
          : undefined
      );
      const newCallsCount = (req.callsCount || 0) + 1;

      // Update local state
      setRequests(prev => prev.map(r => r.id === req.id ? { ...r, callsCount: newCallsCount } : r));

      // Update firestore request document
      await updateDoc(doc(firestore, 'cancellations', req.id), {
        callsCount: newCallsCount
      });

      // Log activity to company/lead profile
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'System';
      await logActivity(
        req.leadId,
        buildInitiatedCallActivity(phoneNumber, userProfile, {
          author: userDisplayName,
          email: userProfile?.email || undefined,
          sourceLabel: `Cancellation Request - Total calls: ${newCallsCount}`,
        }),
        'companies'
      );
    } catch (e) {
      console.error("Error logging call:", e);
    }
  };

  const handleSaveCustomer = async () => {
    if (!selectedRequest) return;

    // Validate offline acceptance if that mode is active
    if (retentionAcceptanceMode === 'offline_upload') {
      if (!acceptanceFile) {
        toast({
          variant: 'destructive',
          title: 'Acceptance Proof Required',
          description: 'Please upload the customer email acceptance or signed manual SCF document to proceed.',
        });
        return;
      }
      if (!retentionSignerName.trim()) {
        toast({
          variant: 'destructive',
          title: 'Signer / Authorizer Name Required',
          description: 'Please provide the name of the customer representative who agreed to the retention terms.',
        });
        return;
      }
      if (!complianceAffirmed) {
        toast({
          variant: 'destructive',
          title: 'Verification Confirmation Required',
          description: 'Please confirm that the customer has explicitly approved the continued or updated service terms.',
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'System';
      const effectiveSavedDate = savedDate || new Date().toISOString().substring(0, 10);
      const processedAt = savedDate ? new Date(`${savedDate}T12:00:00`).toISOString() : new Date().toISOString();

      // 1. Calculate updated services based on strategy
      let finalServices = [...editServices];
      if (saveStrategy === 'Keep Existing Services & Pricing') {
        finalServices = [...(selectedRequest.originalServices || [])];
      }

      // If offline upload mode, upload document to Firebase Storage and create accepted SCF record
      let uploadedFileUrl = '';
      let uploadedFileName = '';
      let generatedScfId = '';

      if (retentionAcceptanceMode === 'offline_upload' && acceptanceFile) {
        try {
          const timestamp = Date.now();
          const cleanFileName = acceptanceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `scf_documents/${selectedRequest.leadId}_retention_${timestamp}_${cleanFileName}`;
          const storageRef = ref(storage, storagePath);

          const fileBytes = await acceptanceFile.arrayBuffer();
          const metadata = {
            contentType: acceptanceFile.type || 'application/octet-stream',
            customMetadata: {
              uploadedBy: userDisplayName,
              uploadedByEmail: userProfile?.email || '',
              leadId: selectedRequest.leadId,
              companyName: selectedRequest.companyName || '',
              acceptanceType: retentionAcceptanceType,
              retentionStrategy: saveStrategy,
            }
          };

          const uploadResult = await uploadBytes(storageRef, new Uint8Array(fileBytes), metadata);
          uploadedFileUrl = await getDownloadURL(uploadResult.ref);
          uploadedFileName = acceptanceFile.name;

          // Invoke uploadAndAcceptManualScfAction to register the accepted SCF document
          generatedScfId = `retention-scf-${timestamp}`;
          const manualScfRes = await uploadAndAcceptManualScfAction({
            scfId: generatedScfId,
            leadId: selectedRequest.leadId,
            pdfUrl: uploadedFileUrl,
            pdfName: uploadedFileName,
            signerName: retentionSignerName.trim(),
            signerEmail: retentionSignerEmail.trim() || undefined,
            acceptedAt: retentionAcceptedDate ? new Date(`${retentionAcceptedDate}T12:00:00`).toISOString() : processedAt,
            effectiveDate: retentionEffectiveDate || effectiveSavedDate,
            acceptanceType: retentionAcceptanceType,
            services: finalServices,
            retentionStrategy: saveStrategy,
            isRetention: true,
            notes: retentionExcerptNotes ? `Customer Acceptance Excerpt: ${retentionExcerptNotes}\n\nInternal Notes: ${saveNotes}` : saveNotes,
            uploaderName: userDisplayName,
            uploaderEmail: userProfile?.email || '',
            uploaderUid: userProfile?.uid || '',
          });

          if (!manualScfRes.success) {
            console.warn('[handleSaveCustomer] uploadAndAcceptManualScfAction warning:', manualScfRes.message);
          }
        } catch (uploadErr: any) {
          console.error('[handleSaveCustomer] File upload / SCF record creation error:', uploadErr);
          toast({
            variant: 'destructive',
            title: 'File Upload Error',
            description: uploadErr?.message || 'Failed to upload acceptance proof to storage.',
          });
          setSubmitting(false);
          return;
        }
      }

      // Analyze changes
      const originalServices = selectedRequest.originalServices || [];
      let serviceRateChanged = false;
      let serviceFrequencyChanged = false;
      let serviceDeleted = false;

      for (const orig of originalServices) {
        const match = finalServices.find(s => s.name === orig.name);
        if (!match) {
          serviceDeleted = true;
        } else {
          if (orig.rate !== match.rate) {
            serviceRateChanged = true;
          }
          const origFreqStr = Array.isArray(orig.frequency) ? [...orig.frequency].sort().join(',') : orig.frequency;
          const matchFreqStr = Array.isArray(match.frequency) ? [...match.frequency].sort().join(',') : match.frequency;
          if (origFreqStr !== matchFreqStr) {
            serviceFrequencyChanged = true;
          }
        }
      }

      if (finalServices.length < originalServices.length) {
        serviceDeleted = true;
      }

      const newInvoiceMRR = calculateMRR(finalServices);
      const savedMRR = newInvoiceMRR; // Retained revenue monthly value
      const baselineAvg = isSignedCustomer ? (avg3MonthInvoice ?? 0) : calculateMRR(originalServices);

      // 2. Update Company/Lead document
      const saveCompRef = doc(firestore, 'companies', selectedRequest.leadId);
      const saveLeadRef = doc(firestore, 'leads', selectedRequest.leadId);
      const [saveCompSnap, saveLeadSnap] = await Promise.all([
        getDoc(saveCompRef),
        getDoc(saveLeadRef)
      ]);
      const wasCompanyLost =
        (saveCompSnap.exists() &&
          (isLostStatusForSignUpSync(saveCompSnap.data()?.customerStatus) ||
            isLostStatusForSignUpSync(saveCompSnap.data()?.status) ||
            isLostStatusForSignUpSync(saveCompSnap.data()?.netsuiteLeadStatus))) ||
        (saveLeadSnap.exists() &&
          (isLostStatusForSignUpSync(saveLeadSnap.data()?.customerStatus) ||
            isLostStatusForSignUpSync(saveLeadSnap.data()?.status) ||
            isLostStatusForSignUpSync(saveLeadSnap.data()?.netsuiteLeadStatus)));

      const saveUpdates: any = {
        status: 'Won',
        customerStatus: 'Won',
        netsuiteLeadStatus: 'CUSTOMER - Signed',
        bucket: 'customer_success',
        services: finalServices,
        cancellationRequested: false,
        scheduledCancellation: null,
        cancellationDate: null,
        cancellationdate: null,
        cancellationReason: null,
        cancellationReasonId: null,
        cancellationTheme: null,
        cancellationThemeId: null,
        cancellationCategory: null,
        cancellationWhyId: null,
        cancellationType: null,
        cancellationProcessedAt: null,
        cancellationProcessedBy: null,
        serviceCancelledOnDate: null,
        serviceCancelledBy: null,
        cancellationReminderSent: false,
        updatedAt: processedAt,
      };

      if (retentionAcceptanceMode === 'offline_upload' && uploadedFileUrl) {
        saveUpdates.manualScfUploaded = true;
        saveUpdates.manualScfUrl = uploadedFileUrl;
        saveUpdates.manualScfName = uploadedFileName;
        saveUpdates.scfAcceptedAt = retentionAcceptedDate || effectiveSavedDate;
        saveUpdates.scfAcceptedBy = retentionSignerName.trim();
        saveUpdates.termsAccepted = true;
        saveUpdates.termsAcceptedAt = retentionAcceptedDate || effectiveSavedDate;
        saveUpdates.acceptanceMethod = retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Manual Signed SCF';
        if (retentionSignerEmail.trim()) {
          saveUpdates.scfAcceptedByEmail = retentionSignerEmail.trim();
        }
      }

      const activityNotes = retentionAcceptanceMode === 'offline_upload'
        ? `Customer Saved from Cancellation with Offline Proof (${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF'}). Approved by: ${retentionSignerName}${retentionSignerEmail ? ` (${retentionSignerEmail})` : ''}. Strategy: ${saveStrategy}. Notes: ${saveNotes}${retentionExcerptNotes ? ` | Customer Excerpt: "${retentionExcerptNotes}"` : ''}`
        : `Customer Saved from Cancellation. Strategy: ${saveStrategy}. Notes: ${saveNotes}`;

      const activityPayload: any = {
        type: 'Update',
        date: processedAt,
        notes: activityNotes,
        author: userDisplayName,
      };
      if (uploadedFileUrl) {
        activityPayload.attachments = [{
          name: uploadedFileName,
          url: uploadedFileUrl,
          uploadedAt: new Date().toISOString()
        }];
      }

      if (saveCompSnap.exists()) {
        await updateDoc(saveCompRef, saveUpdates);
        await logActivity(selectedRequest.leadId, activityPayload, 'companies');
      }

      if (saveLeadSnap.exists()) {
        await updateDoc(saveLeadRef, saveUpdates);
        await logActivity(selectedRequest.leadId, activityPayload, 'leads');
      }

      if (wasCompanyLost) {
        await syncCompanySignedToNetSuite1900({
          leadId: selectedRequest.leadId,
          commDate: effectiveSavedDate,
          userEmail: userProfile?.email || undefined,
          servicesOverride: finalServices,
        }).catch((err: any) => {
          console.warn('[handleSaveCustomer] NetSuite 1900 signCustomer warning:', err);
        });
      }

      // 3. Update Cancellation Request document
      const cancelReqRef = doc(firestore, 'cancellations', selectedRequest.id);
      const cancelReqUpdates: any = {
        status: 'Saved',
        saveStrategy,
        savedDate: effectiveSavedDate,
        updatedServices: finalServices,
        notes: saveNotes,
        processedBy: userDisplayName,
        processedAt,
        isSignedCustomer,
        avg3MonthInvoiceMRR: isSignedCustomer ? (avg3MonthInvoice ?? 0) : undefined,
        newInvoiceMRR,
        originalMRR: baselineAvg,
        savedMRR,
        serviceRateChanged,
        serviceFrequencyChanged,
        serviceDeleted,
        isReductionTurnedCancellation,
        cancelledByFranchisee,
        isFranchiseeCancelled: cancelledByFranchisee
      };

      if (retentionAcceptanceMode === 'offline_upload' && uploadedFileUrl) {
        cancelReqUpdates.acceptanceMethod = retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Manual Signed SCF';
        cancelReqUpdates.acceptanceSignerName = retentionSignerName;
        cancelReqUpdates.acceptanceSignerEmail = retentionSignerEmail;
        cancelReqUpdates.acceptanceDocumentUrl = uploadedFileUrl;
        cancelReqUpdates.acceptanceDocumentName = uploadedFileName;
        cancelReqUpdates.acceptanceNotes = retentionExcerptNotes;
        cancelReqUpdates.scfId = generatedScfId;
        cancelReqUpdates.attachments = [{
          name: uploadedFileName,
          url: uploadedFileUrl,
          uploadedAt: new Date().toISOString()
        }];
      }

      await updateDoc(cancelReqRef, cancelReqUpdates);

      // 4. Also resolve matching cs_requests
      try {
        const csQuery = query(collection(firestore, 'cs_requests'), limit(100));
        const csSnap = await getDocs(csQuery);
        const targetLeadId = String(selectedRequest.leadId || '');
        const targetNsId = String(selectedRequest.netsuiteId || '');
        const matchingCs = csSnap.docs.filter(d => {
          const dData = d.data();
          if (dData.status !== 'Pending') return false;
          const dLeadId = String(dData.leadId || '');
          const dNsId = String(dData.netsuiteId || '');
          const dPpId = String(dData.prospectPlusId || '');
          return (targetLeadId && (dLeadId === targetLeadId || dNsId === targetLeadId || dPpId === targetLeadId)) ||
            (targetNsId && (dLeadId === targetNsId || dNsId === targetNsId || dPpId === targetNsId));
        });

        for (const csDoc of matchingCs) {
          await updateDoc(csDoc.ref, {
            status: 'Saved',
            saveStrategy: saveStrategy || 'Change Frequency & Update Price',
            notes: saveNotes ? `Customer retained. ${saveNotes}` : 'Customer retained',
            processedBy: userDisplayName,
            processedAt,
            updatedAt: processedAt,
            ...(uploadedFileUrl ? {
              acceptanceMethod: retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Manual Signed SCF',
              acceptanceDocumentUrl: uploadedFileUrl,
              acceptanceDocumentName: uploadedFileName,
            } : {})
          }).catch(() => { });
        }
      } catch (csErr) {
        console.warn('[CancellationDashboard] Error resolving mirrored cs_requests:', csErr);
      }

      // Trigger automated Franchisee Email Notification (Saved)
      authFetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'franchisee_cancellation_outcome',
          payload: {
            outcome: 'Saved',
            leadId: selectedRequest.leadId,
            companyName: selectedRequest.companyName,
            saveStrategy,
            savedDate: effectiveSavedDate,
            services: finalServices,
            saveNotes: `${saveNotes ? saveNotes + '\n' : ''}${retentionAcceptanceMode === 'offline_upload'
              ? `[Customer Acceptance On File]: Verified via ${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF'} from ${retentionSignerName} on ${retentionAcceptedDate || effectiveSavedDate}.`
              : ''
              }`,
            processedBy: userDisplayName,
            processedByEmail: userProfile?.email || '',
            customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
          }
        })
      }).catch(emailErr => console.error("Error sending franchisee save notification email:", emailErr));

      toast({
        title: 'Customer Retained & Saved',
        description: retentionAcceptanceMode === 'offline_upload'
          ? `${selectedRequest.companyName} saved successfully with verified ${retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Manual SCF'} proof.`
          : `${selectedRequest.companyName} saved successfully.`,
      });

      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error("Error saving customer:", e);
      toast({
        variant: 'destructive',
        title: 'Error Saving Customer',
        description: (e as any)?.message || 'An unexpected error occurred while saving customer.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelCustomer = async () => {
    if (!selectedRequest) return;
    setSubmitting(true);
    try {
      const userDisplayName = userProfile?.displayName || userProfile?.email || 'System';
      const processedAt = new Date().toISOString();

      const selectedThemeObj = cancellationThemes.find(t => t.id === selectedThemeId);
      const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => w.id === selectedWhyId);
      const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => r.id === selectedReasonId);

      // 1. Update document in both 'companies' and 'leads' collections if present
      const compRef = doc(firestore, 'companies', selectedRequest.leadId);
      const leadRef = doc(firestore, 'leads', selectedRequest.leadId);
      const [compSnap, leadSnap] = await Promise.all([
        getDoc(compRef),
        getDoc(leadRef)
      ]);

      const leadData = (compSnap.exists() ? compSnap.data() : leadSnap.data()) || {};
      const todayStr = new Date().toISOString().substring(0, 10);
      const normalizedCancelDate = String(trueCancellationDate || selectedRequest.cancellationDate || todayStr).trim().substring(0, 10);
      const isFutureCancellation = Boolean(normalizedCancelDate && normalizedCancelDate > todayStr);
      const resolvedNsId = String(
        selectedRequest.netsuiteId ||
        leadData?.netsuiteId ||
        leadData?.internalid ||
        leadData?.internalId ||
        (/^\d+$/.test(String(selectedRequest.leadId).trim()) ? String(selectedRequest.leadId).trim() : '')
      ).trim();

      const cancellationUpdates: Record<string, any> = {
        ...(isFutureCancellation
          ? {
            scheduledCancellation: {
              cancellationDate: normalizedCancelDate,
              netsuiteId: resolvedNsId,
              companyName: selectedRequest.companyName,
              linkedSalesRep: leadData?.salesRepAssigned || leadData?.accountManagerAssigned || 'Unassigned',
              cancellationReason: selectedReasonObj?.name || cancelReason,
              cancellationReasonId: selectedReasonId,
              cancellationTheme: selectedThemeObj?.name || '',
              cancellationThemeId: selectedThemeId,
              cancellationCategory: selectedWhyObj?.name || '',
              cancellationWhyId: selectedWhyId,
              cancelledByFranchisee,
              isFranchiseeCancelled: cancelledByFranchisee,
              notes: cancelNotes,
              processedBy: userDisplayName,
              processedAt,
            },
          }
          : {
            customerStatus: 'Lost Customer',
            netsuiteLeadStatus: 'Customer - Lost',
            status: 'Lost Customer',
            scheduledCancellation: null,
          }),
        cancellationReason: selectedReasonObj?.name || cancelReason,
        cancellationReasonId: selectedReasonId,
        cancellationTheme: selectedThemeObj?.name || '',
        cancellationThemeId: selectedThemeId,
        cancellationCategory: selectedWhyObj?.name || '',
        cancellationWhyId: selectedWhyId,
        cancellationdate: trueCancellationDate,
        cancellationDate: trueCancellationDate,
        cancellationProcessedAt: processedAt,
        cancellationProcessedBy: userDisplayName,
        serviceCancelledOnDate: processedAt,
        serviceCancelledBy: userDisplayName,
        cancellationRequested: false,
        cancelledByFranchisee,
        isFranchiseeCancelled: cancelledByFranchisee
      };

      const actNote = isFutureCancellation
        ? `Customer Cancellation processed & scheduled for ${trueCancellationDate} (customer will be marked as Lost Customer and deactivated in MailPlus on ${trueCancellationDate}). Reason: ${cancelReason}. True Stop Date: ${trueCancellationDate}. Notes: ${cancelNotes}`
        : `Customer Cancellation Completed. Reason: ${cancelReason}. True Stop Date: ${trueCancellationDate}. Notes: ${cancelNotes}`;

      if (compSnap.exists()) {
        await updateDoc(compRef, cancellationUpdates);
        await addDoc(collection(firestore, 'companies', selectedRequest.leadId, 'activity'), {
          type: 'Update',
          date: processedAt,
          notes: actNote,
          author: userDisplayName,
          syncedWithNetSuite: false
        });
      }

      if (leadSnap.exists()) {
        await updateDoc(leadRef, cancellationUpdates);
        await addDoc(collection(firestore, 'leads', selectedRequest.leadId, 'activity'), {
          type: 'Update',
          date: processedAt,
          notes: actNote,
          author: userDisplayName,
          syncedWithNetSuite: false
        });
      }

      const originalServices = selectedRequest.originalServices || [];
      const lostMRR = isSignedCustomer ? (avg3MonthInvoice ?? 0) : calculateMRR(originalServices);

      // 2. Update Cancellation Request document
      const cancelReqRef = doc(firestore, 'cancellations', selectedRequest.id);
      await updateDoc(cancelReqRef, {
        status: 'Cancelled',
        trueServiceCancellationDate: trueCancellationDate,
        cancellationReason: selectedReasonObj?.name || cancelReason,
        cancellationReasonId: selectedReasonId,
        cancellationTheme: selectedThemeObj?.name || '',
        cancellationThemeId: selectedThemeId,
        cancellationWhyId: selectedWhyId,
        notes: cancelNotes,
        processedBy: userDisplayName,
        processedAt,
        isSignedCustomer,
        avg3MonthInvoiceMRR: isSignedCustomer ? (avg3MonthInvoice ?? 0) : undefined,
        originalMRR: lostMRR,
        cancelledByFranchisee,
        isFranchiseeCancelled: cancelledByFranchisee
      });

      if (!isFutureCancellation) {
        // Call NetSuite outcome sync with Customer - Lost outcome
        try {
          await sendFieldSalesOutcomeToNetSuite({
            leadId: selectedRequest.leadId,
            outcome: "Customer - Lost",
            linkedSalesRep: leadData?.salesRepAssigned || 'Unassigned',
            processedBy: userDisplayName,
            cancellationTheme: selectedThemeObj?.name || '',
            cancellationThemeId: selectedThemeId,
            cancellationWhy: selectedWhyObj?.name || '',
            cancellationWhyId: selectedWhyId,
            cancellationReason: selectedReasonObj?.name || cancelReason,
            cancellationReasonId: selectedReasonId,
            cancellationDate: trueCancellationDate,
            cancellationNotes: cancelNotes
          });
        } catch (nsErr) {
          console.error("NetSuite outcome sync failed during cancellation", nsErr);
        }

        // Deactivate customer in MailPlus (PUT /api/v1/general/customers/deactivate_customer?ns_id=)
        deactivateMailPlusCustomerForLead(
          selectedRequest.leadId,
          resolvedNsId || undefined,
          userDisplayName,
          { deactivateStaff: true }
        ).catch(err => {
          console.error("MailPlus customer deactivation api fail", err);
        });

        // Call external LocalMile deactivation logic
        deactivateLocalMileAccessForLead(selectedRequest.leadId, undefined, compSnap.exists() ? 'companies' : 'leads').catch(err => {
          console.error("LocalMile deactivation api fail", err);
        });

        // Trigger LPO cancellation cascade (child cancellation & LPO.Plus access disabling)
        try {
          await fetch('/api/companies/cancel-cascade', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              leadId: selectedRequest.leadId,
              companyName: selectedRequest.companyName,
              cancellationReason: selectedReasonObj?.name || cancelReason,
              cancelledBy: userDisplayName
            })
          });
        } catch (cascadeErr) {
          console.error("Error triggering LPO cancellation cascade:", cascadeErr);
        }
      }

      // Trigger automated Franchisee Email Notification (Cancelled)
      authFetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'franchisee_cancellation_outcome',
          payload: {
            outcome: 'Cancelled',
            leadId: selectedRequest.leadId,
            companyName: selectedRequest.companyName,
            cancellationTheme: selectedThemeObj?.name || '',
            cancellationWhy: selectedWhyObj?.name || '',
            cancellationReason: selectedReasonObj?.name || cancelReason,
            cancellationDate: trueCancellationDate,
            trueServiceCancellationDate: trueCancellationDate,
            cancellationNotes: cancelNotes,
            processedBy: userDisplayName,
            processedByEmail: userProfile?.email || '',
            customFrom: userProfile?.email ? `${userDisplayName} <${userProfile.email}>` : undefined,
          }
        })
      }).catch(emailErr => console.error("Error sending franchisee cancel notification email:", emailErr));

      setProcessModalOpen(false);
      fetchRequests();
    } catch (e) {
      console.error("Error cancelling customer:", e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateServiceRate = (index: number, rate: number) => {
    setEditServices(prev => prev.map((s, idx) => idx === index ? { ...s, rate } : s));
  };

  const handleUpdateServiceFreq = (index: number, day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Adhoc', checked: boolean) => {
    setEditServices(prev => prev.map((s, idx) => {
      if (idx !== index) return s;
      if (day === 'Adhoc') {
        return { ...s, frequency: checked ? 'Adhoc' : [] };
      }
      let currentFreq = Array.isArray(s.frequency) ? [...s.frequency] : [];
      if (checked) {
        if (!currentFreq.includes(day)) currentFreq.push(day);
      } else {
        currentFreq = currentFreq.filter(d => d !== day);
      }
      return { ...s, frequency: currentFreq };
    }));
  };

  const handleRemoveService = (index: number) => {
    setEditServices(prev => prev.filter((_, idx) => idx !== index));
  };

  // Reporting Calculations
  const stats = useMemo(() => {
    const total = requests.length;
    const pending = requests.filter(r => r.status === 'Pending').length;
    const saved = requests.filter(r => r.status === 'Saved').length;
    const cancelled = requests.filter(r => r.status === 'Cancelled').length;
    const successRate = total > 0 ? Math.round((saved / (saved + cancelled || 1)) * 100) : 0;

    // Reason breakdown
    const reasonsMap: Record<string, number> = {};
    requests.filter(r => r.status === 'Cancelled').forEach(r => {
      const reason = r.cancellationReason || 'Other';
      reasonsMap[reason] = (reasonsMap[reason] || 0) + 1;
    });
    const reasonsData = Object.entries(reasonsMap).map(([name, value]) => ({ name, value }));

    // Strategy breakdown
    const strategyMap: Record<string, number> = {};
    requests.filter(r => r.status === 'Saved').forEach(r => {
      const strategy = r.saveStrategy || 'Keep Existing';
      strategyMap[strategy] = (strategyMap[strategy] || 0) + 1;
    });
    const strategyData = Object.entries(strategyMap).map(([name, value]) => ({ name, value }));

    // Dates trend
    const dateMap: Record<string, { requested: number; cancelled: number }> = {};
    requests.forEach(r => {
      const reqDate = r.requestedDate?.substring(0, 7) || 'N/A'; // YYYY-MM
      if (!dateMap[reqDate]) dateMap[reqDate] = { requested: 0, cancelled: 0 };
      dateMap[reqDate].requested += 1;

      if (r.status === 'Cancelled' && r.trueServiceCancellationDate) {
        const cancelDate = r.trueServiceCancellationDate.substring(0, 7);
        if (!dateMap[cancelDate]) dateMap[cancelDate] = { requested: 0, cancelled: 0 };
        dateMap[cancelDate].cancelled += 1;
      }
    });
    const trendData = Object.entries(dateMap)
      .map(([month, data]) => ({ month, ...data }))
      .sort((a, b) => a.month.localeCompare(b.month));

    return {
      total,
      pending,
      saved,
      cancelled,
      successRate,
      reasonsData,
      strategyData,
      trendData
    };
  }, [requests]);

  if (loading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="p-6 h-full flex flex-col bg-[#d0dfcd] min-h-screen sidebar-nav-theme">

      {/* Header */}
      <PageHeader
        className="mb-6"
        title="Customer Retention Center"
        description="Manage cancellation requests, apply save strategies, and track retention health."
      />

      {/* KPI Section */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card className="bg-white/90 border-[#095c7b]/20 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Total Enquiries</p>
              <h3 className="text-2xl font-bold text-[#095c7b]">{stats.total}</h3>
            </div>
            <div className="p-2.5 bg-[#095c7b]/10 rounded-full text-[#095c7b]">
              <HelpCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/90 border-[#095c7b]/20 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Active Pipeline</p>
              <h3 className="text-2xl font-bold text-amber-600">{stats.pending}</h3>
            </div>
            <div className="p-2.5 bg-amber-50 rounded-full text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/90 border-[#095c7b]/20 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Customers Saved</p>
              <h3 className="text-2xl font-bold text-emerald-600">{stats.saved}</h3>
            </div>
            <div className="p-2.5 bg-emerald-50 rounded-full text-emerald-600">
              <Smile className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/90 border-[#095c7b]/20 shadow-sm hover:shadow-md transition-shadow">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Save Success Rate</p>
              <h3 className="text-2xl font-bold text-[#095c7b]">{stats.successRate}%</h3>
            </div>
            <div className="p-2.5 bg-[#eaf143]/20 rounded-full text-[#095c7b]">
              <TrendingUp className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="pipeline" className="flex-1 flex flex-col h-full overflow-hidden">
        <TabsList className="bg-white/80 p-1.5 rounded-t-xl border border-white/60 w-fit shrink-0 gap-2 mb-0">
          <TabsTrigger value="pipeline" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
            Cancellation Pipeline ({stats.pending})
          </TabsTrigger>
          <TabsTrigger value="reports" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
            Reports & Analytics
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pipeline" className="m-0 flex-1 bg-white/70 rounded-b-xl border border-t-0 border-white/60 p-4 overflow-y-auto">
          {requests.filter(r => r.status === 'Pending').length === 0 ? (
            <div className="text-center p-12 text-slate-500">No active cancellation requests found.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="font-bold text-[#095c7b]">Company Name</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Requested Date</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Target Cancel Date</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Reason</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Calls Made</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Status</TableHead>
                  <TableHead className="font-bold text-[#095c7b]">Processed By</TableHead>
                  <TableHead className="font-bold text-[#095c7b] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.filter(r => r.status === 'Pending').map(req => (
                  <TableRow key={req.id}>
                    <TableCell className="font-semibold text-slate-800">
                      <div>
                        <a
                          href={`/companies/${req.leadId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline text-[#095c7b] font-bold inline-block"
                        >
                          {req.companyName}
                        </a>
                        <div className="text-xs text-slate-500 font-normal flex items-center gap-2 mt-1 flex-wrap">
                          <span>{req.contactName || 'No Contact'}</span>
                          {req.contactPhone && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-[#095c7b] hover:bg-[#095c7b]/10 rounded-full"
                              onClick={() => handleInitiateCall(req, req.contactPhone!)}
                              title="Call Customer"
                            >
                              <PhoneCall className="h-3 w-3" />
                            </Button>
                          )}
                          {(req.contactEmail || req.contactPhone) && <span className="text-slate-300">|</span>}
                          {req.contactPhone && (
                            <button
                              type="button"
                              onClick={() => handleInitiateCall(req, req.contactPhone!)}
                              className="text-[#095c7b] hover:underline font-medium cursor-pointer"
                              title={`Call ${req.contactPhone}`}
                            >
                              {req.contactPhone}
                            </button>
                          )}
                          {req.contactPhone && req.contactEmail && <span className="text-slate-300">|</span>}
                          {req.contactEmail && <span>{req.contactEmail}</span>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-slate-600">
                      {req.requestedDate ? new Date(req.requestedDate).toLocaleDateString() : 'N/A'}
                    </TableCell>
                    <TableCell className="text-sm text-slate-600">
                      {req.cancellationDate ? new Date(req.cancellationDate).toLocaleDateString() : 'N/A'}
                    </TableCell>
                    <TableCell className="text-sm text-slate-600 font-medium">
                      <Badge variant="outline" className="bg-slate-50 text-slate-700">
                        {req.cancellationReason}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm font-semibold text-slate-700 text-center">
                      <Badge variant="secondary" className="font-semibold">
                        {req.callsCount || 0}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={
                        req.status === 'Pending' ? 'bg-amber-500 text-white' :
                          req.status === 'Saved' ? 'bg-emerald-500 text-white' :
                            'bg-rose-500 text-white'
                      }>
                        {req.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-slate-600">
                      {req.processedBy ? (
                        <div>
                          <div>{req.processedBy}</div>
                          <div className="text-[10px] text-slate-400">
                            {req.processedAt ? new Date(req.processedAt).toLocaleDateString() : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Unprocessed</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {req.status === 'Pending' ? (
                        <Button
                          onClick={() => handleOpenProcess(req)}
                          className="bg-[#095c7b] text-white hover:bg-[#074760] size-sm rounded-full gap-1"
                        >
                          Process Request <ChevronRight className="h-4 w-4" />
                        </Button>
                      ) : (
                        <div className="text-slate-400 text-xs italic">
                          {req.status === 'Saved' ? `Saved: ${req.saveStrategy}` : 'Cancelled'}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="reports" className="m-0 flex-1 bg-white/70 rounded-b-xl border border-t-0 border-white/60 p-4 overflow-y-auto space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* Cancellation Reason Chart */}
            <Card className="bg-white/95 shadow-sm border-[#095c7b]/10">
              <CardHeader>
                <CardTitle className="text-[#095c7b] text-base font-bold">Cancellation Reasons</CardTitle>
                <CardDescription>Breakdown of cancellation reasons for lost customers</CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                {stats.reasonsData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-slate-400 italic">No cancellation data yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.reasonsData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {stats.reasonsData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Save Strategy Chart */}
            <Card className="bg-white/95 shadow-sm border-[#095c7b]/10">
              <CardHeader>
                <CardTitle className="text-[#095c7b] text-base font-bold">Save Strategies Performance</CardTitle>
                <CardDescription>Breakdown of retention strategies used to save customers</CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                {stats.strategyData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-slate-400 italic">No saved customers data yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.strategyData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {stats.strategyData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Monthly Trend Chart */}
            <Card className="bg-white/95 shadow-sm border-[#095c7b]/10 md:col-span-2">
              <CardHeader>
                <CardTitle className="text-[#095c7b] text-base font-bold">Retention & Cancellation Trend</CardTitle>
                <CardDescription>Requested cancellations vs actual true service cancellations</CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                {stats.trendData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-slate-400 italic">No trend data yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.trendData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="month" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="requested" fill="#095c7b" name="Requested Cancellations" />
                      <Bar dataKey="cancelled" fill="#fb7185" name="True Service Cancellations" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

          </div>
        </TabsContent>
      </Tabs>

      {/* Process Request Dialog */}
      <Dialog open={processModalOpen} onOpenChange={setProcessModalOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold text-[#095c7b]">
              Process Request: {selectedRequest?.companyName}
            </DialogTitle>
            <DialogDescription>
              Decide whether to apply a save strategy or execute the customer cancellation.
            </DialogDescription>
          </DialogHeader>

          {isSignedCustomer && (
            <div className="bg-sky-50/90 border border-sky-200 p-3.5 rounded-xl mb-4 flex items-center justify-between text-xs text-sky-900 shadow-2xs">
              <div className="flex items-center gap-2">
                <Badge className="bg-[#095c7b] text-white">Signed Customer</Badge>
                <span className="font-semibold text-slate-700">3-Month Avg Invoice Value:</span>
              </div>
              <span className="font-bold text-sm text-[#095c7b]">
                {loadingInvoiceAvg ? 'Calculating...' : `$${(avg3MonthInvoice ?? 0).toFixed(2)}/mo`}
              </span>
            </div>
          )}

          {/* Toggle Process Mode */}
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg mb-6">
            <Button
              variant={processMode === 'save' ? 'default' : 'ghost'}
              className={`rounded-md py-1.5 text-sm ${processMode === 'save' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
              onClick={() => setProcessMode('save')}
            >
              <Smile className="h-4 w-4 mr-2" /> Save Customer
            </Button>
            <Button
              variant={processMode === 'cancel' ? 'default' : 'ghost'}
              className={`rounded-md py-1.5 text-sm ${processMode === 'cancel' ? 'bg-rose-600 text-white' : 'text-slate-600'}`}
              onClick={() => setProcessMode('cancel')}
            >
              <ShieldAlert className="h-4 w-4 mr-2" /> Complete Cancel
            </Button>
          </div>

          {processMode === 'save' ? (
            <div className="space-y-6">
              {/* Existing Services & Price Points Overview */}
              <div className="border border-slate-200 p-3.5 rounded-xl bg-slate-50 space-y-2.5">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#095c7b] flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-[#095c7b]" /> Current Active Services & Price Points
                  </span>
                  <Badge variant="outline" className="text-xs font-semibold text-[#095c7b] bg-[#095c7b]/5 border-[#095c7b]/20">
                    Est. MRR: ${calculateMRR(selectedRequest?.originalServices || []).toFixed(2)}/mo
                  </Badge>
                </div>

                {(!selectedRequest?.originalServices || selectedRequest.originalServices.length === 0) ? (
                  <div className="text-xs text-slate-500 italic py-1">No existing active services listed on this request.</div>
                ) : (
                  <div className="space-y-2">
                    {selectedRequest.originalServices.map((srv, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-slate-200 text-xs shadow-2xs">
                        <div>
                          <div className="font-bold text-slate-800">{srv.name}</div>
                          <div className="text-slate-500 text-[11px] mt-0.5">
                            Frequency: <span className="font-medium text-slate-700">{Array.isArray(srv.frequency) ? srv.frequency.join(', ') : (srv.frequency || 'Adhoc')}</span>
                          </div>
                        </div>
                        <div className="font-bold text-[#095c7b] bg-[#095c7b]/5 px-3 py-1.5 rounded-md border border-[#095c7b]/15 text-xs">
                          ${srv.rate ? srv.rate.toFixed(2) : '0.00'} / trip
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Acceptance Route Toggle: Offline Proof vs Electronic SCF */}
              <div className="border border-slate-200 p-4 rounded-xl bg-slate-50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#095c7b]" /> Customer Acceptance Method
                  </span>
                  <Badge variant="outline" className="text-[11px] font-semibold text-[#095c7b] bg-white border-[#095c7b]/30">
                    {retentionAcceptanceMode === 'offline_upload' ? 'Direct / Offline Proof' : 'Electronic Resell Quote'}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRetentionAcceptanceMode('offline_upload')}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-left transition-all ${retentionAcceptanceMode === 'offline_upload'
                      ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-2xs ring-1 ring-[#095c7b]'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                  >
                    <div className={`mt-0.5 rounded-full p-1 ${retentionAcceptanceMode === 'offline_upload' ? 'bg-[#095c7b] text-white' : 'bg-slate-100 text-slate-400'}`}>
                      <Check className="w-3 h-3" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">Customer Already Accepted (Offline)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        Customer agreed via email, phone, or manual signed SCF. Attach proof to save immediately without sending an electronic SCF.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRetentionAcceptanceMode('electronic_scf')}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border text-left transition-all ${retentionAcceptanceMode === 'electronic_scf'
                      ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-2xs ring-1 ring-[#095c7b]'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                  >
                    <div className={`mt-0.5 rounded-full p-1 ${retentionAcceptanceMode === 'electronic_scf' ? 'bg-[#095c7b] text-white' : 'bg-slate-100 text-slate-400'}`}>
                      <Check className="w-3 h-3" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">Send Electronic Resell Quote</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        Issue a new digital quote link to the customer for electronic review and digital signing.
                      </div>
                    </div>
                  </button>
                </div>

                {/* Sub-Panel: Offline Acceptance Details */}
                {retentionAcceptanceMode === 'offline_upload' && (
                  <div className="mt-3 pt-3 border-t border-slate-200/90 space-y-4">
                    {/* Document Type Selector */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-2 block">
                        Acceptance Document Type <span className="text-rose-500">*</span>
                      </Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setRetentionAcceptanceType('email_acceptance')}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${retentionAcceptanceType === 'email_acceptance'
                            ? 'bg-[#095c7b]/5 border-[#095c7b] ring-2 ring-[#095c7b]/15 shadow-2xs'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                            }`}
                        >
                          <div className={`p-2 rounded-lg shrink-0 transition-colors ${retentionAcceptanceType === 'email_acceptance'
                            ? 'bg-[#095c7b] text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-500'
                            }`}>
                            <Mail className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-xs font-bold ${retentionAcceptanceType === 'email_acceptance' ? 'text-[#095c7b]' : 'text-slate-800'
                                }`}>
                                Email Acceptance
                              </span>
                              {retentionAcceptanceType === 'email_acceptance' && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                              )}
                            </div>
                            <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                              PDF, screenshot, .eml, or .msg
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRetentionAcceptanceType('manual_scf')}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${retentionAcceptanceType === 'manual_scf'
                            ? 'bg-[#095c7b]/5 border-[#095c7b] ring-2 ring-[#095c7b]/15 shadow-2xs'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                            }`}
                        >
                          <div className={`p-2 rounded-lg shrink-0 transition-colors ${retentionAcceptanceType === 'manual_scf'
                            ? 'bg-[#095c7b] text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-500'
                            }`}>
                            <FileCheck className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-xs font-bold ${retentionAcceptanceType === 'manual_scf' ? 'text-[#095c7b]' : 'text-slate-800'
                                }`}>
                                Signed Manual SCF
                              </span>
                              {retentionAcceptanceType === 'manual_scf' && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                              )}
                            </div>
                            <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                              Physical signed form or scan
                            </p>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* File Upload Dropzone */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                        Upload Proof Document <span className="text-rose-500">*</span>
                      </Label>
                      {acceptanceFile ? (
                        <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs">
                          <div className="flex items-center gap-2 truncate max-w-[80%]">
                            <Paperclip className="w-4 h-4 text-emerald-700 shrink-0" />
                            <div className="truncate">
                              <p className="font-semibold text-emerald-950 truncate">{acceptanceFile.name}</p>
                              <p className="text-[10.5px] text-emerald-700">{(acceptanceFile.size / 1024).toFixed(1)} KB • {retentionAcceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed SCF'}</p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setAcceptanceFile(null)}
                            className="h-7 px-2 text-rose-600 hover:bg-rose-50 text-xs"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                            Change
                          </Button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center border-2 border-dashed border-emerald-300 hover:border-emerald-500 rounded-xl p-4 bg-emerald-50/30 cursor-pointer transition-all">
                          <UploadCloud className="w-6 h-6 text-emerald-600 mb-1" />
                          <span className="text-xs font-semibold text-slate-800">
                            {retentionAcceptanceType === 'email_acceptance' ? 'Click or drag email proof (.pdf, .eml, .msg, .png, .jpg)' : 'Click or drag signed manual SCF (.pdf, .png, .jpg)'}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5">Maximum file size: 30MB</span>
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.webp,.eml,.msg"
                            onChange={handleAcceptanceFileChange}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* Confirmer Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                          Confirmed By (Contact Name) <span className="text-rose-500">*</span>
                        </Label>
                        <Input
                          value={retentionSignerName}
                          onChange={(e) => setRetentionSignerName(e.target.value)}
                          placeholder="e.g. Jane Smith"
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                          Confirmed By (Email)
                        </Label>
                        <Input
                          type="email"
                          value={retentionSignerEmail}
                          onChange={(e) => setRetentionSignerEmail(e.target.value)}
                          placeholder="e.g. jane@client.com.au"
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                    </div>

                    {/* Acceptance Date & Effective Date */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                          Acceptance Date <span className="text-rose-500">*</span>
                        </Label>
                        <Input
                          type="date"
                          value={retentionAcceptedDate}
                          onChange={(e) => setRetentionAcceptedDate(e.target.value)}
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                          Effective Date Services Apply
                        </Label>
                        <Input
                          type="date"
                          value={retentionEffectiveDate}
                          onChange={(e) => setRetentionEffectiveDate(e.target.value)}
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                    </div>

                    {/* Email Excerpt / Agreement Summary */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                        Email Excerpt / Acceptance Note
                      </Label>
                      <Textarea
                        value={retentionExcerptNotes}
                        onChange={(e) => setRetentionExcerptNotes(e.target.value)}
                        placeholder="Paste confirmation text or summary (e.g. 'Customer confirmed via email 26/10 agreeing to revised $14/day rate across 5 days')..."
                        rows={2}
                        className="text-xs bg-white"
                      />
                    </div>

                    {/* Toggle to Review / Adjust Agreed Services */}
                    <div className="pt-2 border-t border-slate-200">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">Agreed Services Schedule</span>
                          <span className="text-[11px] text-slate-500">
                            {editServices.length} service(s) configured • Total Est. ${calculateMRR(editServices).toFixed(2)}/mo
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setShowServiceEditorInRetention(!showServiceEditorInRetention)}
                          className="h-7 text-xs border-slate-300 font-semibold"
                        >
                          {showServiceEditorInRetention ? 'Hide Service Editor' : 'Review / Adjust Services'}
                        </Button>
                      </div>

                      {/* Collapsible Service Editor */}
                      {showServiceEditorInRetention && (
                        <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#095c7b]">Adjust Rates &amp; Days of Week</span>
                            {!isAddingCustomService && (
                              <SearchableSelect
                                value={selectedServiceToAdd}
                                onValueChange={(val) => {
                                  if (!val) return;
                                  if (val === '__custom__') {
                                    setIsAddingCustomService(true);
                                  } else {
                                    handleAddService(val);
                                  }
                                }}
                                options={availableServiceAddOptions}
                                sortAlphabetically={false}
                                placeholder="+ Add Service"
                                searchPlaceholder="Search services..."
                                emptyMessage="No matching services"
                                triggerClassName="h-7 w-[170px] text-xs bg-white border-dashed border-[#095c7b] text-[#095c7b] px-2.5 font-semibold"
                                contentClassName="w-72"
                              />
                            )}
                          </div>

                          {/* Custom Service Name Input Box */}
                          {isAddingCustomService && (
                            <div className="p-2.5 rounded-lg border border-sky-200 bg-sky-50 flex items-center gap-2">
                              <Input
                                type="text"
                                placeholder="Enter custom service name"
                                value={customServiceName}
                                onChange={(e) => setCustomServiceName(e.target.value)}
                                className="h-7 text-xs bg-white flex-1"
                                autoFocus
                              />
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleAddService(customServiceName)}
                                className="h-7 text-xs bg-[#095c7b] text-white"
                              >
                                Add
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setIsAddingCustomService(false)}
                                className="h-7 text-xs text-slate-500"
                              >
                                Cancel
                              </Button>
                            </div>
                          )}

                          {/* Service Items */}
                          <div className="space-y-2">
                            {editServices.map((srv, idx) => {
                              const currentDays = parseFrequencyDays(srv.frequency);
                              const isAdhoc = srv.frequency === 'Adhoc';
                              const serviceMonthlyCost = calculateServiceMonthlyCost(srv.rate || 0, srv.frequency);
                              return (
                                <div key={srv.id || idx} className="p-2.5 rounded-md bg-white border border-slate-200 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-xs text-slate-900 bg-slate-100 px-2 py-0.5 rounded">{srv.name}</span>
                                      <span className="text-[11px] font-semibold text-[#095c7b]">Est. ${serviceMonthlyCost.toFixed(2)}/mo</span>
                                    </div>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setEditServices(editServices.filter((_, i) => i !== idx))}
                                      className="h-6 px-1.5 text-rose-600 hover:bg-rose-50 text-[11px]"
                                    >
                                      <Trash2 className="w-3 h-3 mr-1" /> Remove
                                    </Button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 items-center">
                                    <div>
                                      <div className="flex flex-wrap items-center gap-1">
                                        {DAYS_OF_WEEK.map((day) => {
                                          const isSelected = !isAdhoc && currentDays.includes(day);
                                          return (
                                            <button
                                              key={day}
                                              type="button"
                                              onClick={() => handleToggleServiceDay(idx, day)}
                                              className={`h-6 px-2 text-[11px] font-bold rounded transition-all ${isSelected ? 'bg-[#095c7b] text-white shadow-2xs' : 'bg-slate-50 text-slate-600 border border-slate-200'
                                                }`}
                                            >
                                              {day}
                                            </button>
                                          );
                                        })}
                                        <button
                                          type="button"
                                          onClick={() => handleSetAllDays(idx)}
                                          className="h-6 px-1.5 text-[10px] rounded border bg-white text-slate-600 hover:bg-slate-100"
                                        >
                                          All (M-F)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSetAdhoc(idx)}
                                          className={`h-6 px-1.5 text-[10px] rounded border transition-all ${isAdhoc ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold' : 'bg-white text-slate-600'
                                            }`}
                                        >
                                          Adhoc
                                        </button>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-end gap-2">
                                      <Label className="text-[11px] text-slate-600">Rate ($):</Label>
                                      <Input
                                        type="number"
                                        step="0.01"
                                        value={srv.rate ?? 0}
                                        onChange={(e) => {
                                          const val = parseFloat(e.target.value) || 0;
                                          const updated = [...editServices];
                                          updated[idx] = { ...updated[idx], rate: val };
                                          setEditServices(updated);
                                        }}
                                        className="h-7 w-24 text-xs text-right bg-white"
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Compliance / Authorization Affirmation */}
                    <div className="pt-2 border-t border-slate-200">
                      <label className="flex items-start gap-2 cursor-pointer select-none">
                        <Checkbox
                          checked={complianceAffirmed}
                          onCheckedChange={(checked) => setComplianceAffirmed(Boolean(checked))}
                          className="mt-0.5"
                        />
                        <span className="text-[11px] text-slate-600 leading-tight">
                          <strong className="text-slate-800">Retention Verification Confirmation:</strong> I confirm the customer has formally agreed to continue services (via email, call agreement, or signed form) and authorize activating these terms immediately without issuing an electronic SCF link.
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Sub-Panel: Electronic Resell Action */}
                {retentionAcceptanceMode === 'electronic_scf' && (
                  <div className="mt-3 pt-3 border-t border-slate-200/90 space-y-2">
                    <p className="text-xs text-slate-600">
                      Launch the interactive Resell dialog to modify service line items, set new trip rates, and send a commencement form link for the customer to review and sign digitally.
                    </p>
                    <Button
                      type="button"
                      onClick={handleOpenResellDialog}
                      disabled={loadingResellLead}
                      className="w-full bg-[#095c7b] hover:bg-[#074760] text-white font-semibold text-xs py-2.5 shadow-sm rounded-lg flex items-center justify-center gap-2"
                    >
                      {loadingResellLead ? (
                        <Loader />
                      ) : (
                        <>
                          <TrendingUp className="h-4 w-4" />
                          Launch Resell / Quote Workflow
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>

              {/* General Strategy & Notes */}
              <div className="space-y-4 pt-3 border-t border-slate-200/80">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="saveStrategy" className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                      Retention Strategy
                    </Label>
                    <Select
                      value={saveStrategy}
                      onValueChange={(val: any) => setSaveStrategy(val)}
                    >
                      <SelectTrigger id="saveStrategy">
                        <SelectValue placeholder="Select strategy..." />
                      </SelectTrigger>
                      <SelectContent>
                        {RETENTION_STRATEGIES.map((strat) => (
                          <SelectItem key={strat} value={strat}>
                            {strat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="savedDate" className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                      Saved / Retention Date
                    </Label>
                    <Input
                      id="savedDate"
                      type="date"
                      value={savedDate}
                      onChange={(e) => setSavedDate(e.target.value)}
                      className="w-full"
                    />
                  </div>
                </div>

                <div className="flex items-center space-x-2 bg-amber-50/70 border border-amber-200/80 p-3 rounded-lg">
                  <Checkbox
                    id="reductionSave"
                    checked={isReductionTurnedCancellation}
                    onCheckedChange={(checked) => setIsReductionTurnedCancellation(Boolean(checked))}
                  />
                  <div>
                    <Label htmlFor="reductionSave" className="text-xs font-semibold text-amber-900 cursor-pointer">
                      Reduction Turned Cancellation (Tracked for Commissions)
                    </Label>
                    <p className="text-[11px] text-amber-700 font-normal">
                      Check if customer requested cancellation after a price increase/reduction, but was saved with a revised offer.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="saveNotes" className="font-bold text-slate-700">Retention Notes</Label>
                  <Textarea
                    id="saveNotes"
                    placeholder="Enter notes about how the customer was saved, discounts offered, or general agreement..."
                    value={saveNotes}
                    onChange={(e) => setSaveNotes(e.target.value)}
                    className="min-h-[90px]"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => setProcessModalOpen(false)} disabled={submitting}>Cancel</Button>
                {retentionAcceptanceMode === 'electronic_scf' ? (
                  <Button
                    type="button"
                    onClick={handleOpenResellDialog}
                    disabled={loadingResellLead || submitting}
                    className="bg-[#095c7b] text-white hover:bg-[#074760] flex items-center gap-1.5"
                  >
                    {loadingResellLead ? <Loader /> : (
                      <>
                        <TrendingUp className="h-4 w-4 mr-1" />
                        Configure Services &amp; Send Resell Quote
                      </>
                    )}
                  </Button>
                ) : (
                  <Button
                    onClick={handleSaveCustomer}
                    className="bg-[#095c7b] text-white hover:bg-[#074760] flex items-center gap-1.5"
                    disabled={submitting || (retentionAcceptanceMode === 'offline_upload' && (!acceptanceFile || !retentionSignerName || !complianceAffirmed))}
                  >
                    {submitting ? (
                      <>
                        <Loader />
                        <span>Verifying &amp; Saving...</span>
                      </>
                    ) : (
                      <>
                        <FileCheck className="w-4 h-4 mr-1" />
                        <span>Save &amp; Verify Retention</span>
                      </>
                    )}
                  </Button>
                )}
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="cancelTheme" className="font-bold text-rose-700">Theme</Label>
                  <Select
                    value={selectedThemeId}
                    onValueChange={(val) => {
                      setSelectedThemeId(val);
                      setSelectedWhyId('');
                      setSelectedReasonId('');
                    }}
                  >
                    <SelectTrigger id="cancelTheme">
                      <SelectValue placeholder="Select Theme..." />
                    </SelectTrigger>
                    <SelectContent>
                      {cancellationThemes.map(t => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="trueDate" className="font-bold text-rose-700">True Cancellation Date</Label>
                  <div className="relative">
                    <Input
                      id="trueDate"
                      type="date"
                      value={trueCancellationDate}
                      onChange={(e) => setTrueCancellationDate(e.target.value)}
                      className="w-full"
                    />
                  </div>
                </div>

                {selectedThemeId && (
                  <div className="space-y-2">
                    <Label htmlFor="cancelWhy" className="font-bold text-rose-700">Why</Label>
                    <Select
                      value={selectedWhyId}
                      onValueChange={(val) => {
                        setSelectedWhyId(val);
                        setSelectedReasonId('');
                      }}
                    >
                      <SelectTrigger id="cancelWhy">
                        <SelectValue placeholder="Select Subcategory..." />
                      </SelectTrigger>
                      <SelectContent>
                        {cancellationThemes.find(t => t.id === selectedThemeId)?.whys?.map((w: any) => (
                          <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {selectedWhyId && (
                  <div className="space-y-2">
                    <Label htmlFor="cancelReason" className="font-bold text-rose-700">Reason</Label>
                    <Select
                      value={selectedReasonId}
                      onValueChange={setSelectedReasonId}
                    >
                      <SelectTrigger id="cancelReason">
                        <SelectValue placeholder="Select Reason..." />
                      </SelectTrigger>
                      <SelectContent>
                        {cancellationThemes.find(t => t.id === selectedThemeId)?.whys?.find((w: any) => w.id === selectedWhyId)?.reasons?.map((r: any) => (
                          <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <div className="flex items-center space-x-2 bg-amber-50/90 border border-amber-200 p-3 rounded-lg">
                <Checkbox
                  id="franchiseeCancel"
                  checked={cancelledByFranchisee}
                  onCheckedChange={(checked) => setCancelledByFranchisee(Boolean(checked))}
                />
                <div>
                  <Label htmlFor="franchiseeCancel" className="text-xs font-semibold text-amber-900 cursor-pointer">
                    Cancelled by Franchisee (End of Month - Yellow EOM Tag)
                  </Label>
                  <p className="text-[11px] text-amber-700 font-normal">
                    Check if this cancellation was initiated by the Franchisee at EOM to separate it from real customer churn.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cancelNotes" className="font-bold text-slate-700">Cancellation Notes</Label>
                <Textarea
                  id="cancelNotes"
                  placeholder="Enter detailed reasons why the customer cannot be saved or additional exit survey info..."
                  value={cancelNotes}
                  onChange={(e) => setCancelNotes(e.target.value)}
                  className="min-h-[100px]"
                />
              </div>

              <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl flex items-start gap-3">
                <Info className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-xs text-rose-700 space-y-1">
                  <p className="font-bold">Important Notice</p>
                  <p>Completing the cancellation will change the customer status to <span className="font-bold">Lost Customer</span> and deactivate any associated external platform user accounts.</p>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setProcessModalOpen(false)} disabled={submitting}>Cancel</Button>
                <Button
                  onClick={handleCancelCustomer}
                  className="bg-rose-600 text-white hover:bg-rose-700"
                  disabled={submitting}
                >
                  {submitting ? 'Cancelling...' : 'Confirm & Cancel Service'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Service Selection / Resell Dialog for Cancellation Save */}
      {isResellDialogOpen && fullLeadForResell && (
        <ServiceSelectionDialog
          isOpen={isResellDialogOpen}
          onOpenChange={setIsResellDialogOpen}
          lead={fullLeadForResell}
          mode="Resell"
          onSuccess={handleResellSuccess}
        />
      )}

    </div>
  );
}
