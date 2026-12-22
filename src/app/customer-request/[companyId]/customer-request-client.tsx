"use client";

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Badge } from '@/components/ui/badge';
import { ServiceSelection } from '@/lib/types';
import { storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { 
  Wrench, 
  UserMinus, 
  CheckCircle2, 
  AlertCircle, 
  Calendar, 
  Building2, 
  Mail, 
  Phone, 
  User, 
  DollarSign, 
  Clock, 
  Plus, 
  Trash2, 
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Paperclip,
  FileText,
  UploadCloud,
  X
} from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { LossReasonPicker } from '@/components/loss-reason-picker';
import { isValidEmailAddress } from '@/lib/staff-lookup-utils';
import { firestore } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';

interface PublicCompany {
  id: string;
  prospectPlusId?: string;
  companyName: string;
  netsuiteId: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  services: ServiceSelection[];
}

interface RequestAttachment {
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt: string;
}

const CANCELLATION_REASONS = [
  'Price too high / Budget constraints',
  'Competitor offer',
  'Service Quality issues',
  'No longer needed / Business model changed',
  'Business closing / Relocating',
  'Other'
];

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
type DayOfWeek = typeof DAYS_OF_WEEK[number];

const parseFrequencyDays = (freq: any): DayOfWeek[] => {
  if (Array.isArray(freq)) {
    return freq.filter((d): d is DayOfWeek => DAYS_OF_WEEK.includes(d as any));
  }
  if (typeof freq === 'string') {
    if (freq === 'Adhoc') return [];
    if (freq.includes('5')) return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    if (freq.includes('3')) return ['Mon', 'Wed', 'Fri'];
    if (freq.includes('2')) return ['Tue', 'Thu'];
    if (freq.includes('1')) return ['Mon'];
    if (freq.includes('4')) return ['Mon', 'Tue', 'Wed', 'Thu'];
  }
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
};

const getFrequencySelectValue = (freq: any): string => {
  if (freq === 'Adhoc') return 'Adhoc';
  const days = parseFrequencyDays(freq);
  if (days.length === 5) return '5 Days / Week';
  if (days.length === 3) return '3 Days / Week';
  if (days.length === 2) return '2 Days / Week';
  if (days.length === 1) return '1 Day / Week';
  if (days.length === 0) return 'Adhoc';
  return '5 Days / Week';
};

export default function CustomerRequestClient({ companyId }: { companyId: string }) {
  const { userProfile, user } = useAuth();
  const [company, setCompany] = useState<PublicCompany | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Request mode
  const [requestType, setRequestType] = useState<'change_of_service' | 'cancellation'>('change_of_service');

  // Contact Info
  const [contactName, setContactName] = useState('');
  const [capturedBy, setCapturedBy] = useState('');
  const [capturedByEmail, setCapturedByEmail] = useState('');
  const [staffLookupStatus, setStaffLookupStatus] = useState<'idle' | 'checking' | 'found' | 'not_found'>('idle');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // Change of Service States
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['frequency_change']);
  const [services, setServices] = useState<ServiceSelection[]>([]);
  const [newServiceName, setNewServiceName] = useState('');
  const [newServiceFrequency, setNewServiceFrequency] = useState('5 Days / Week');
  const [newServiceDays, setNewServiceDays] = useState<DayOfWeek[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [newServiceRate, setNewServiceRate] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [serviceChangeNotes, setServiceChangeNotes] = useState('');

  // Cancellation States
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [selectedThemeId, setSelectedThemeId] = useState('');
  const [selectedWhyId, setSelectedWhyId] = useState('');
  const [selectedReasonId, setSelectedReasonId] = useState('');
  const [cancellationReason, setCancellationReason] = useState(CANCELLATION_REASONS[0]);
  const [cancellationWhy, setCancellationWhy] = useState('');
  const [cancellationDate, setCancellationDate] = useState('');
  const [cancellationNotes, setCancellationNotes] = useState('');

  // Attachments
  const [attachments, setAttachments] = useState<RequestAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Form handling
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [serviceAddError, setServiceAddError] = useState<string | null>(null);

  const calculateItemMonthlyCost = (srv: ServiceSelection): number => {
    const rate = Number(srv.rate) || 0;
    if (!rate) return 0;
    if (srv.frequency === 'Adhoc') return Math.round(rate * 4.33 * 100) / 100;
    const days = parseFrequencyDays(srv.frequency);
    if (days.length === 0) return Math.round(rate * 100) / 100;
    return Math.round(rate * days.length * 4.33 * 100) / 100;
  };

  const totalEstimatedMRR = services.reduce((sum, srv) => sum + calculateItemMonthlyCost(srv), 0);

  useEffect(() => {
    const staffName = userProfile?.displayName || user?.displayName || user?.email || '';
    if (staffName) {
      setCapturedBy((prev) => prev || staffName);
    }
  }, [userProfile?.displayName, user?.displayName, user?.email]);

  useEffect(() => {
    const trimmed = capturedBy.trim();
    if (trimmed.length < 2) {
      setStaffLookupStatus('idle');
      return;
    }

    const authMatches = [
      userProfile?.displayName,
      userProfile?.email,
      user?.displayName,
      user?.email,
    ]
      .filter((v): v is string => Boolean(v))
      .map((v) => v.trim().toLowerCase());

    if (authMatches.includes(trimmed.toLowerCase())) {
      setStaffLookupStatus('found');
      return;
    }

    const controller = new AbortController();
    setStaffLookupStatus('checking');

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/public/staff-lookup?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setStaffLookupStatus('idle');
          return;
        }
        const data = await res.json();
        setStaffLookupStatus(data.found ? 'found' : 'not_found');
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setStaffLookupStatus('idle');
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [capturedBy, userProfile?.displayName, userProfile?.email, user?.displayName, user?.email]);

  useEffect(() => {
    const fetchHierarchy = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'cancellation_hierarchy'));
        setCancellationThemes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.error('Error fetching cancellation hierarchy:', e);
      }
    };
    fetchHierarchy();
  }, []);

  useEffect(() => {
    async function loadCompany() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/public/company/${companyId}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Unable to load company details. Please verify your link.');
        }
        const data = await res.json();
        setCompany(data.company);
        setContactName(data.company.contactName || '');
        setContactEmail(data.company.contactEmail || '');
        setContactPhone(data.company.contactPhone || '');
        setServices(JSON.parse(JSON.stringify(data.company.services || [])));
        
        // Set default effective / cancellation date to 14 days out
        const defaultDate = new Date();
        defaultDate.setDate(defaultDate.getDate() + 14);
        const isoDate = defaultDate.toISOString().split('T')[0];
        setEffectiveDate(isoDate);
        setCancellationDate(isoDate);
      } catch (err: any) {
        setError(err.message || 'Error loading page');
      } finally {
        setLoading(false);
      }
    }
    loadCompany();
  }, [companyId]);

  const toggleCategory = (cat: string) => {
    if (selectedCategories.includes(cat)) {
      setSelectedCategories(selectedCategories.filter(c => c !== cat));
    } else {
      setSelectedCategories([...selectedCategories, cat]);
    }
  };

  const handleUpdateServiceRate = (index: number, newRateStr: string) => {
    const val = parseFloat(newRateStr);
    const updated = [...services];
    updated[index].rate = isNaN(val) ? 0 : val;
    setServices(updated);
  };

  const handleUpdateServiceFrequency = (index: number, newFreq: string) => {
    const updated = [...services];
    if (newFreq === 'Adhoc') {
      updated[index].frequency = 'Adhoc';
    } else if (newFreq === '5 Days / Week') {
      updated[index].frequency = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    } else if (newFreq === '3 Days / Week') {
      updated[index].frequency = ['Mon', 'Wed', 'Fri'];
    } else if (newFreq === '2 Days / Week') {
      updated[index].frequency = ['Tue', 'Thu'];
    } else if (newFreq === '1 Day / Week') {
      updated[index].frequency = ['Mon'];
    } else {
      updated[index].frequency = newFreq;
    }
    setServices(updated);
  };

  const handleToggleServiceDay = (index: number, day: DayOfWeek) => {
    const updated = [...services];
    const currentDays = parseFrequencyDays(updated[index].frequency);
    let nextDays: DayOfWeek[];
    if (currentDays.includes(day)) {
      nextDays = currentDays.filter(d => d !== day);
    } else {
      nextDays = DAYS_OF_WEEK.filter(d => currentDays.includes(d) || d === day);
    }
    updated[index].frequency = nextDays.length === 0 ? 'Adhoc' : nextDays;
    setServices(updated);
  };

  const handleRemoveServiceItem = (index: number) => {
    setServices(services.filter((_, i) => i !== index));
  };

  const handleNewServiceFrequencyChange = (val: string) => {
    setNewServiceFrequency(val);
    if (val === '5 Days / Week') setNewServiceDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    else if (val === '3 Days / Week') setNewServiceDays(['Mon', 'Wed', 'Fri']);
    else if (val === '2 Days / Week') setNewServiceDays(['Tue', 'Thu']);
    else if (val === '1 Day / Week') setNewServiceDays(['Mon']);
    else if (val === 'Adhoc') setNewServiceDays([]);
  };

  const handleToggleNewServiceDay = (day: DayOfWeek) => {
    let nextDays: DayOfWeek[];
    if (newServiceDays.includes(day)) {
      nextDays = newServiceDays.filter(d => d !== day);
    } else {
      nextDays = DAYS_OF_WEEK.filter(d => newServiceDays.includes(d) || d === day);
    }
    setNewServiceDays(nextDays);
    if (nextDays.length === 5) setNewServiceFrequency('5 Days / Week');
    else if (nextDays.length === 3) setNewServiceFrequency('3 Days / Week');
    else if (nextDays.length === 2) setNewServiceFrequency('2 Days / Week');
    else if (nextDays.length === 1) setNewServiceFrequency('1 Day / Week');
    else if (nextDays.length === 0) setNewServiceFrequency('Adhoc');
  };

  const handleAddNewService = () => {
    if (!newServiceName.trim()) {
      setServiceAddError('Please enter a service name before adding.');
      return;
    }
    setServiceAddError(null);
    const rateVal = parseFloat(newServiceRate);
    const newSrv: ServiceSelection = {
      id: 'custom-' + Date.now(),
      name: newServiceName.trim(),
      frequency: newServiceFrequency === 'Adhoc' ? 'Adhoc' : (newServiceDays.length > 0 ? newServiceDays : '5 Days / Week'),
      rate: isNaN(rateVal) ? 0 : rateVal,
      quantity: 1,
    };
    setServices([...services, newSrv]);
    setNewServiceName('');
    setNewServiceRate('');
    setNewServiceFrequency('5 Days / Week');
    setNewServiceDays(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingFile(true);
    setFormError(null);
    try {
      const uploadedList: RequestAttachment[] = [...attachments];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const storageRef = ref(storage, `cs-requests/${companyId}/${Date.now()}_${file.name}`);
        await uploadBytes(storageRef, file);
        const downloadUrl = await getDownloadURL(storageRef);
        uploadedList.push({
          name: file.name,
          url: downloadUrl,
          size: file.size,
          type: file.type,
          uploadedAt: new Date().toISOString(),
        });
      }
      setAttachments(uploadedList);
    } catch (err: any) {
      setFormError(`Error uploading file: ${err.message}`);
    } finally {
      setUploadingFile(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveAttachment = (index: number) => {
    setAttachments(attachments.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company) return;

    if (!contactName.trim() || !capturedBy.trim()) {
      setFormError('Please fill out both the External Contact Name (person requesting) and Internal Staff Name (person capturing).');
      return;
    }

    if (staffLookupStatus === 'not_found' && !isValidEmailAddress(capturedByEmail)) {
      setFormError('Please enter a valid email address so we can CC you on the request notification.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const selectedThemeObj = cancellationThemes.find((t) => t.id === selectedThemeId);
      const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => w.id === selectedWhyId);
      const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => r.id === selectedReasonId);

      const themeName = selectedThemeObj?.name || 'Customer Portal Request';
      const whyName = selectedWhyObj?.name || cancellationWhy || '';
      const reasonName = selectedReasonObj?.name || cancellationReason || 'Unspecified / Other';

      const payload = {
        requestType,
        leadId: company.id ? String(company.id) : '',
        netsuiteId: company.netsuiteId ? String(company.netsuiteId) : '',
        companyName: company.companyName || '',
        contactName: contactName.trim(),
        requestedBy: contactName.trim(),
        capturedBy: capturedBy.trim(),
        capturedByEmail: staffLookupStatus === 'not_found' ? capturedByEmail.trim() : undefined,
        processedBy: capturedBy.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        attachments,
        notes: requestType === 'change_of_service' ? serviceChangeNotes : cancellationNotes,
        
        ...(requestType === 'change_of_service' ? {
          serviceChangeCategories: selectedCategories,
          requestedServices: services,
          effectiveDate,
        } : {
          cancellationReason: reasonName,
          cancellationReasonId: selectedReasonId || '',
          cancellationWhy: whyName,
          cancellationWhyId: selectedWhyId || '',
          cancellationDate,
          cancellationTheme: themeName,
          cancellationThemeId: selectedThemeId || '',
        })
      };

      const res = await fetch('/api/cs-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit request');
      }

      setSubmittedRef(data.requestId || data.cancellationId || 'REQ-' + Date.now().toString().slice(-6));
    } catch (err: any) {
      setFormError(`Error submitting request: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <FullScreenLoader message="Loading your account details..." />;
  }

  if (error || !company) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#d0dfcd] p-4">
        <Card className="max-w-md w-full border-rose-200 shadow-md">
          <CardHeader className="text-center">
            <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-2" />
            <CardTitle className="text-rose-900 text-xl">Account Not Found</CardTitle>
            <CardDescription className="text-slate-600">
              {error || 'The requested customer profile could not be found. Please double check your link or contact MailPlus support.'}
            </CardDescription>
          </CardHeader>
          <CardFooter className="flex justify-center">
            <Button variant="outline" onClick={() => window.location.reload()}>
              Retry
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  if (submittedRef) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex flex-col justify-center items-center p-4">
        <Card className="max-w-lg w-full shadow-lg border-emerald-100 bg-white overflow-hidden">
          <div className="bg-[#095c7b] p-6 text-center text-white">
            <div className="flex justify-center mb-3">
              <Image 
                src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" 
                alt="MailPlus Logo" 
                width={140} 
                height={40} 
                unoptimized
                className="h-10 w-auto"
              />
            </div>
            <h1 className="text-2xl font-bold">Request Submitted</h1>
            <p className="text-cyan-100 text-sm mt-1">Thank you for getting in touch with MailPlus.</p>
          </div>
          <CardContent className="p-8 text-center space-y-6">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <div>
              <p className="text-slate-500 text-sm font-medium uppercase tracking-wider">Reference Number</p>
              <p className="text-2xl font-extrabold text-[#095c7b] tracking-wider mt-1">{submittedRef}</p>
            </div>
            <div className="bg-slate-50 rounded-lg p-4 text-left border border-slate-200 space-y-2 text-sm text-slate-700">
              <div className="flex justify-between">
                <span className="font-semibold text-slate-500">Company:</span>
                <span className="font-bold text-slate-900">{company.companyName}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-slate-500">Prospect+ ID:</span>
                <span className="font-bold text-slate-900">#{company.prospectPlusId || company.id}</span>
              </div>
              {company.netsuiteId && (
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">NetSuite ID:</span>
                  <span className="font-bold text-slate-900">#{company.netsuiteId}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="font-semibold text-slate-500">Request Type:</span>
                <Badge variant={requestType === 'change_of_service' ? 'default' : 'destructive'}>
                  {requestType === 'change_of_service' ? 'Change of Service' : 'Cancellation Request'}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-slate-500">Contact:</span>
                <span>{contactName} ({contactEmail})</span>
              </div>
              {attachments.length > 0 && (
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-500">Attachments:</span>
                  <span className="font-bold text-[#095c7b]">{attachments.length} file(s) attached</span>
                </div>
              )}
            </div>
            <p className="text-sm text-slate-600">
              Our Customer Success team has received your request and will review it promptly. We will contact you if any further details are required.
            </p>
          </CardContent>
          <CardFooter className="bg-slate-50 p-4 flex justify-center border-t border-slate-100">
            <p className="text-xs text-slate-400">© 2026 MailPlus Australia. All rights reserved.</p>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] py-8 px-4 sm:px-6 lg:px-8 font-sans">
      <div className="max-w-3xl mx-auto space-y-6">
        
        {/* Brand Banner Header */}
        <div className="bg-gradient-to-r from-[#095c7b] via-[#0b6b8e] to-[#07475f] rounded-2xl p-6 sm:p-8 text-white shadow-xl flex flex-col sm:flex-row items-center justify-between gap-6 border border-white/10">
          <div className="flex items-center space-x-4">
            <div className="bg-white/15 p-3 rounded-xl backdrop-blur-sm border border-white/20 shadow-inner">
              <Image 
                src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" 
                alt="MailPlus Logo" 
                width={130} 
                height={38} 
                unoptimized
                className="h-8 w-auto"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Service Portal</h1>
                <Badge className="bg-white/15 hover:bg-white/20 text-cyan-50 border-white/20 text-[10px] font-bold uppercase tracking-wider">
                  Customer Care
                </Badge>
              </div>
              <p className="text-xs sm:text-sm text-cyan-100 mt-0.5">Business logistics, made simple.</p>
            </div>
          </div>

          <div className="sm:text-right sm:border-l sm:border-white/20 sm:pl-6 w-full sm:w-auto bg-black/10 sm:bg-transparent p-3.5 sm:p-0 rounded-xl">
            <p className="text-[10px] text-cyan-200 uppercase font-bold tracking-wider">Active Account</p>
            <p className="text-lg sm:text-xl font-extrabold text-white leading-tight break-words mt-0.5">{company.companyName}</p>
            <div className="flex flex-wrap items-center sm:justify-end gap-2 text-xs text-cyan-100 mt-1.5">
              <span className="bg-white/10 px-2 py-0.5 rounded font-mono text-[11px] border border-white/15">
                P+ ID: <strong className="text-white">#{company.prospectPlusId || company.id}</strong>
              </span>
              {company.netsuiteId && (
                <span className="bg-white/10 px-2 py-0.5 rounded font-mono text-[11px] border border-white/15">
                  NS ID: <strong className="text-white">#{company.netsuiteId}</strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Main Request Form Card */}
        <Card className="shadow-xl border-slate-200/90 overflow-hidden bg-white rounded-2xl">
          <CardHeader className="border-b border-slate-100 bg-slate-50/70 pb-6">
            <CardTitle className="text-xl text-[#095c7b] flex items-center gap-2 font-extrabold tracking-tight">
              <Sparkles className="w-5 h-5 text-sky-500" aria-hidden="true" />
              What would you like to request today?
            </CardTitle>
            <CardDescription className="text-slate-600">
              Select your request type below to update your MailPlus service schedule, rates, or account status.
            </CardDescription>

            {/* Request Type Selector Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-2" role="group" aria-label="Select Request Type">
              <button
                type="button"
                aria-pressed={requestType === 'change_of_service'}
                onClick={() => {
                  setRequestType('change_of_service');
                  setFormError(null);
                }}
                className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer flex items-start space-x-3.5 ${
                  requestType === 'change_of_service'
                    ? 'border-[#095c7b] bg-sky-50/70 shadow-sm ring-2 ring-[#095c7b]/15'
                    : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/60'
                }`}
              >
                <div className={`p-2.5 rounded-xl transition-colors shrink-0 ${requestType === 'change_of_service' ? 'bg-[#095c7b] text-white shadow-sm' : 'bg-slate-100 text-slate-600'}`}>
                  <Wrench className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900 text-base">Change of Service</h3>
                    {requestType === 'change_of_service' && (
                      <Badge className="bg-[#095c7b] text-white text-[10px] px-1.5 py-0">Selected</Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Modify service price, frequency, add new service, or remove service.
                  </p>
                </div>
              </button>

              <button
                type="button"
                aria-pressed={requestType === 'cancellation'}
                onClick={() => {
                  setRequestType('cancellation');
                  setFormError(null);
                }}
                className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer flex items-start space-x-3.5 ${
                  requestType === 'cancellation'
                    ? 'border-rose-600 bg-rose-50/70 shadow-sm ring-2 ring-rose-600/15'
                    : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/60'
                }`}
              >
                <div className={`p-2.5 rounded-xl transition-colors shrink-0 ${requestType === 'cancellation' ? 'bg-rose-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}`}>
                  <UserMinus className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900 text-base">Cancellation Request</h3>
                    {requestType === 'cancellation' && (
                      <Badge className="bg-rose-600 text-white text-[10px] px-1.5 py-0">Selected</Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Request to pause or cancel your current MailPlus services.
                  </p>
                </div>
              </button>
            </div>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="p-6 space-y-6">

              {/* Accessible Form Error Banner */}
              {formError && (
                <div
                  role="alert"
                  className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start justify-between gap-3 shadow-sm"
                >
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm font-medium">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-bold text-rose-900">Please check your submission</p>
                      <p className="text-rose-700 mt-0.5">{formError}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormError(null)}
                    aria-label="Dismiss error"
                    className="text-rose-400 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* ---------------- CHANGE OF SERVICE FORM ---------------- */}
              {requestType === 'change_of_service' && (
                <div className="space-y-6">
                  
                  {/* Category check options */}
                  <div>
                    <Label className="text-sm font-semibold text-slate-800 mb-2 block">
                      Select all change types that apply:
                    </Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" role="group" aria-label="Change categories">
                      {[
                        { id: 'price_change', label: 'Price Change' },
                        { id: 'frequency_change', label: 'Frequency Change' },
                        { id: 'add_service', label: 'Add Service' },
                        { id: 'remove_service', label: 'Remove Service' },
                      ].map((cat) => {
                        const isSelected = selectedCategories.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => toggleCategory(cat.id)}
                            className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-all text-left cursor-pointer ${
                              isSelected
                                ? 'border-[#095c7b] bg-sky-50 text-[#095c7b] shadow-xs ring-1 ring-[#095c7b]/20'
                                : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100 hover:border-slate-300'
                            }`}
                          >
                            <span>{cat.label}</span>
                            <div className={`h-4 w-4 rounded-sm border flex items-center justify-center transition-colors ${
                              isSelected ? 'bg-[#095c7b] text-white border-[#095c7b]' : 'border-slate-300 bg-white'
                            }`}>
                              {isSelected && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Services List & Adjustments */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Label className="text-sm font-semibold text-slate-800 block">
                          Current Services & Requested Updates
                        </Label>
                        <span className="text-xs text-slate-500">Edit frequencies, operating days, or rates directly below</span>
                      </div>
                      {services.length > 0 && (
                        <div className="bg-emerald-50 border border-emerald-200/80 px-3 py-1.5 rounded-lg flex items-center gap-2">
                          <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">Est. Monthly Total:</span>
                          <span className="text-sm font-extrabold text-emerald-900 tabular-nums">
                            ${totalEstimatedMRR.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/mo
                          </span>
                        </div>
                      )}
                    </div>

                    {services.length === 0 ? (
                      <div className="p-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-slate-500 text-sm">
                        No active services recorded for this account. You can add a new service below.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {services.map((srv, idx) => {
                          const itemMonthly = calculateItemMonthlyCost(srv);
                          return (
                            <div key={srv.id || idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 transition-colors space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900 text-sm flex items-center gap-2 flex-wrap">
                                  <Badge variant="outline" className="bg-white text-[#095c7b] border-[#095c7b]/30 font-mono">
                                    #{idx + 1}
                                  </Badge>
                                  {srv.name}
                                  {itemMonthly > 0 && (
                                    <Badge variant="secondary" className="bg-emerald-100/80 text-emerald-800 border-emerald-200 text-[11px] font-bold tabular-nums">
                                      Est. ${itemMonthly.toFixed(2)}/mo
                                    </Badge>
                                  )}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveServiceItem(idx)}
                                  className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-8 px-2.5 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4 mr-1" aria-hidden="true" />
                                  Remove
                                </Button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                <div>
                                  <Label className="text-xs font-medium text-slate-600 mb-1 block">Frequency & Schedule</Label>
                                  <Select
                                    value={getFrequencySelectValue(srv.frequency)}
                                    onValueChange={(val) => handleUpdateServiceFrequency(idx, val)}
                                  >
                                    <SelectTrigger className="bg-white h-9 text-xs">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="5 Days / Week">5 Days / Week (Mon - Fri)</SelectItem>
                                      <SelectItem value="3 Days / Week">3 Days / Week (MWF)</SelectItem>
                                      <SelectItem value="2 Days / Week">2 Days / Week (TT)</SelectItem>
                                      <SelectItem value="1 Day / Week">1 Day / Week</SelectItem>
                                      <SelectItem value="Adhoc">Adhoc / On Demand</SelectItem>
                                    </SelectContent>
                                  </Select>

                                  {/* Interactive Day of Week Pills */}
                                  {srv.frequency !== 'Adhoc' && (
                                    <div className="pt-2">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-[11px] font-semibold text-slate-500 mr-0.5">Days:</span>
                                        {DAYS_OF_WEEK.map((day) => {
                                          const currentDays = parseFrequencyDays(srv.frequency);
                                          const isSelected = currentDays.includes(day);
                                          return (
                                            <button
                                              key={day}
                                              type="button"
                                              aria-pressed={isSelected}
                                              onClick={() => handleToggleServiceDay(idx, day)}
                                              className={`h-7 px-2.5 text-xs font-bold rounded-md transition-all flex items-center justify-center cursor-pointer ${
                                                isSelected
                                                  ? 'bg-[#095c7b] text-white shadow-sm ring-1 ring-[#095c7b]'
                                                  : 'bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 border border-slate-200'
                                              }`}
                                              title={`Toggle ${day}`}
                                            >
                                              {day}
                                            </button>
                                          );
                                        })}
                                        {parseFrequencyDays(srv.frequency).length > 0 && (
                                          <span className="text-[11px] text-slate-400 ml-1 tabular-nums">
                                            ({parseFrequencyDays(srv.frequency).length} {parseFrequencyDays(srv.frequency).length === 1 ? 'day' : 'days'}/wk)
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <Label className="text-xs font-medium text-slate-600 mb-1 block">Requested Rate ($ per service)</Label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">$</span>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      value={srv.rate || ''}
                                      onChange={(e) => handleUpdateServiceRate(idx, e.target.value)}
                                      className="pl-7 bg-white h-9 text-xs font-semibold tabular-nums"
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Add New Service Box */}
                  <div className="p-4 rounded-xl border border-dashed border-sky-300 bg-sky-50/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold uppercase tracking-wider text-[#095c7b] flex items-center gap-1.5">
                        <Plus className="w-4 h-4" aria-hidden="true" /> Add Another Service
                      </Label>
                      {serviceAddError && (
                        <span role="alert" className="text-xs font-semibold text-rose-600 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          {serviceAddError}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <Input
                          placeholder="Service Name (e.g. Express Satchels)"
                          value={newServiceName}
                          onChange={(e) => {
                            setNewServiceName(e.target.value);
                            if (serviceAddError) setServiceAddError(null);
                          }}
                          className="bg-white h-9 text-xs"
                        />
                      </div>
                      <div>
                        <Select value={newServiceFrequency} onValueChange={handleNewServiceFrequencyChange}>
                          <SelectTrigger className="bg-white h-9 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="5 Days / Week">5 Days / Week</SelectItem>
                            <SelectItem value="3 Days / Week">3 Days / Week</SelectItem>
                            <SelectItem value="2 Days / Week">2 Days / Week</SelectItem>
                            <SelectItem value="1 Day / Week">1 Day / Week</SelectItem>
                            <SelectItem value="Adhoc">Adhoc</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex gap-2">
                        <Input
                          type="number"
                          step="0.01"
                          placeholder="Rate ($)"
                          value={newServiceRate}
                          onChange={(e) => setNewServiceRate(e.target.value)}
                          className="bg-white h-9 text-xs tabular-nums"
                        />
                        <Button
                          type="button"
                          onClick={handleAddNewService}
                          size="sm"
                          className="bg-[#095c7b] hover:bg-[#07475f] text-white h-9 px-3.5 text-xs font-semibold cursor-pointer"
                        >
                          Add
                        </Button>
                      </div>
                    </div>

                    {/* New Service Day Pills if not Adhoc */}
                    {newServiceFrequency !== 'Adhoc' && (
                      <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                        <span className="text-[11px] font-semibold text-slate-500 mr-0.5">Days:</span>
                        {DAYS_OF_WEEK.map((day) => {
                          const isSelected = newServiceDays.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => handleToggleNewServiceDay(day)}
                              className={`h-6 px-2 text-[11px] font-bold rounded transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-[#095c7b] text-white shadow-sm ring-1 ring-[#095c7b]'
                                  : 'bg-white text-slate-500 hover:bg-slate-100 border border-slate-200'
                              }`}
                            >
                              {day}
                            </button>
                          );
                        })}
                        {newServiceDays.length > 0 && (
                          <span className="text-[11px] text-slate-400 ml-1 tabular-nums">
                            ({newServiceDays.length} {newServiceDays.length === 1 ? 'day' : 'days'}/wk)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Effective Date & Additional Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">Requested Effective Start Date (Optional)</Label>
                      <Input
                        type="date"
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        className="h-10 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">Additional Details & Notes (Optional)</Label>
                    <Textarea
                      placeholder="Please explain any specific requirements, timing preferences, or price change details..."
                      value={serviceChangeNotes}
                      onChange={(e) => setServiceChangeNotes(e.target.value)}
                      rows={3}
                      className="text-xs"
                    />
                  </div>

                </div>
              )}

              {/* ---------------- CANCELLATION FORM ---------------- */}
              {requestType === 'cancellation' && (
                <div className="space-y-6">
                  {/* Helpful Retention Alternative Callout */}
                  <div className="p-4 rounded-xl bg-sky-50/80 border border-sky-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#095c7b] flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                        Need to reduce days or adjust pricing instead of cancelling?
                      </p>
                      <p className="text-xs text-slate-600">
                        You can switch to a flexible schedule (e.g., 2 or 3 days/week or Adhoc) at any time.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRequestType('change_of_service')}
                      className="shrink-0 h-8 text-xs font-bold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white cursor-pointer"
                    >
                      Switch to Service Change
                    </Button>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">Requested Stop Date (Optional)</Label>
                    <Input
                      type="date"
                      value={cancellationDate}
                      onChange={(e) => setCancellationDate(e.target.value)}
                      className="h-10 text-xs bg-white max-w-xs"
                    />
                  </div>

                  <div className="pt-2 border-t border-slate-200">
                    <Label className="text-xs font-semibold text-slate-700 block mb-2">
                      Reason for Cancellation (Optional)
                    </Label>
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
                      disabled={submitting}
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">Additional Notes & Feedback (Optional)</Label>
                    <Textarea
                      placeholder="Any additional notes or comments regarding cancellation details..."
                      value={cancellationNotes}
                      onChange={(e) => setCancellationNotes(e.target.value)}
                      rows={3}
                      className="text-xs"
                    />
                  </div>

                </div>
              )}

              {/* ---------------- FILE ATTACHMENTS SECTION ---------------- */}
              <div className="border-t border-slate-200 pt-6 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Paperclip className="w-4 h-4 text-[#095c7b]" />
                    Upload Supporting Attachments (Optional)
                  </Label>
                  <span className="text-xs text-slate-400">PDF, Images, Word, Excel, etc.</span>
                </div>

                {/* Upload Trigger Area */}
                <div className="relative border-2 border-dashed border-slate-200 hover:border-[#095c7b] bg-slate-50 hover:bg-sky-50/50 rounded-xl p-4 text-center transition-all">
                  <input 
                    type="file" 
                    multiple 
                    onChange={handleFileUpload} 
                    disabled={uploadingFile}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" 
                  />
                  <div className="flex flex-col items-center justify-center space-y-1">
                    {uploadingFile ? (
                      <div className="flex items-center space-x-2 text-xs font-semibold text-[#095c7b]">
                        <Loader /> Uploading attachment...
                      </div>
                    ) : (
                      <>
                        <UploadCloud className="w-8 h-8 text-[#095c7b] mb-1" />
                        <p className="text-xs font-bold text-slate-700">Click or drag files here to attach</p>
                        <p className="text-[11px] text-slate-400">Rate sheets, cancellation letters, or supporting documents</p>
                      </>
                    )}
                  </div>
                </div>

                {/* Attached Files List */}
                {attachments.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <Label className="text-xs font-semibold text-slate-600 block">Attached Files ({attachments.length}):</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {attachments.map((att, idx) => (
                        <div key={idx} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-white text-xs">
                          <div className="flex items-center space-x-2 truncate">
                            <FileText className="w-4 h-4 text-[#095c7b] shrink-0" />
                            <span className="font-semibold text-slate-800 truncate" title={att.name}>{att.name}</span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveAttachment(idx)}
                            className="h-6 w-6 p-0 text-slate-400 hover:text-rose-600 rounded-full"
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ---------------- SECTION 1: EXTERNAL CONTACT DETAILS ---------------- */}
              <div className="border-t border-slate-200 pt-6 space-y-4">
                <Label className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#095c7b]" />
                  External Customer Contact Details
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                      Person Requesting / Authorising Cancellation (External Contact)*
                    </Label>
                    <Input
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="e.g. Customer Contact Name or Representative"
                      className="h-9 text-xs"
                      required
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-600 mb-1 block">Customer Email Address</Label>
                    <Input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-600 mb-1 block">Customer Phone Number</Label>
                    <Input
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="0400 000 000"
                      className="h-9 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* ---------------- SECTION 2: INTERNAL STAFF DETAILS (DEDICATED SECTION & ROW) ---------------- */}
              <div className="border-t border-slate-200 pt-6 space-y-3">
                <Label className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[#095c7b]" />
                  Internal Staff Verification
                </Label>
                <div className="max-w-md space-y-3">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                      Captured / Submitted By (Internal Staff)*
                    </Label>
                    <Input
                      value={capturedBy}
                      onChange={(e) => setCapturedBy(e.target.value)}
                      placeholder="e.g. Staff Member Name"
                      className="h-9 text-xs font-medium"
                      required
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Name of the MailPlus staff member logging this request.
                    </p>
                    {staffLookupStatus === 'checking' && (
                      <p className="text-[11px] text-slate-400 mt-1">
                        Checking ProspectPlus users...
                      </p>
                    )}
                    {staffLookupStatus === 'found' && (
                      <p className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        ProspectPlus user recognized.
                      </p>
                    )}
                  </div>

                  {staffLookupStatus === 'not_found' && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-800 block">
                        Your Email Address (for CC confirmation)*
                      </Label>
                      <Input
                        type="email"
                        value={capturedByEmail}
                        onChange={(e) => setCapturedByEmail(e.target.value)}
                        placeholder="e.g. name@mailplus.com.au"
                        className="h-9 text-xs font-medium bg-white"
                        required
                      />
                      <p className="text-[11px] text-amber-800 leading-relaxed">
                        You&apos;re not listed in ProspectPlus users. Enter your email address so you&apos;ll be CC&apos;ed on the confirmation email sent to Sarah and Alex.
                      </p>
                    </div>
                  )}
                </div>
              </div>

            </CardContent>

            <CardFooter className="bg-slate-50 border-t border-slate-100 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Submitting will log your request with MailPlus Customer Success.
              </p>
              <Button
                type="submit"
                disabled={submitting || uploadingFile}
                className={`w-full sm:w-auto h-11 px-8 font-bold text-white shadow-md ${
                  requestType === 'change_of_service' 
                    ? 'bg-[#095c7b] hover:bg-[#07475f]' 
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {submitting ? (
                  <span className="flex items-center gap-2">
                    <Loader /> Submitting...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    Submit Request <ArrowRight className="w-4 h-4" />
                  </span>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>

      </div>
    </div>
  );
}
