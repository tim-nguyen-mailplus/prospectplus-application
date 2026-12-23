

'use client';

import { useState, useEffect, Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { isFranchiseeRole } from '@/lib/lead-permissions';
import { FullScreenLoader, Loader } from '@/components/ui/loader';
import { collection, getDocs } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { updateLeadServices, updateLeadStatus, updateContactSendEmail, addContactToLead, getLeadFromFirebase, getServices, updateLeadDetails } from '@/services/firebase';
import { initiateServicesTrial } from '@/services/netsuite-services-proxy';
import { initiateMPProductsTrial } from '@/services/netsuite-localmile-proxy';
import { initiateLocalMileTrial } from '@/services/netsuite-localmile-proxy';
import { initiateSignup } from '@/services/netsuite-signup-proxy';
import { submitServiceQuote } from '@/services/netsuite-services-proxy';
import { isScfAcceptedForLead } from '@/lib/utils';
import { ManualScfUploadDialog } from '@/components/manual-scf-upload-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CalendarIcon, UserPlus, ArrowLeft, Building2, Search, AlertTriangle, Upload } from 'lucide-react';
import { isBankingServiceSelected, isH2hServiceSelected, getNearbyBanks, saveOrUpdateTaggedAddress, normalizeState } from '@/lib/bank-utils';
import { GoogleAddressInput } from '@/components/google-address-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Calendar } from '@/components/ui/calendar';
import { format, differenceInDays, isWeekend, eachDayOfInterval } from 'date-fns';
import { cn } from '@/lib/utils';
import { getQuoteOrSignupPhoneValidationError } from '@/lib/phone-utils';
import type { DateRange } from 'react-day-picker';
import type { Lead, Contact } from '@/lib/types';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AddContactForm } from '@/components/add-contact-form';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MultiSelectCombobox, type Option as MultiSelectOption } from '@/components/ui/multi-select-combobox';




const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

const formSchema = z.object({
  shipmateAccess: z.boolean().optional(),
  localmileAccess: z.boolean().optional(),
  addServices: z.boolean().optional(),
  selectedServices: z.array(z.string()).optional(),
  frequencies: z.record(z.union([z.array(z.string()), z.literal('Adhoc')])),
  rates: z.record(z.string().min(1, "Rate is required.")),
  descriptions: z.record(z.string().optional()).optional(),
  trialDateRange: z.custom<DateRange>().optional(),
  startDate: z.date().optional(),
  serviceCommencementContactId: z.string().optional(),
  shipmateContactIds: z.array(z.string()).optional(),
  localmileContactIds: z.array(z.string()).optional(),
});

type FormValues = z.infer<typeof formSchema>;

function SelectServicesContent() {
  const [lead, setLead] = useState<Lead | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [availableServices, setAvailableServices] = useState<{id: string, label: string}[]>([]);
  const [partnerLocations, setPartnerLocations] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [selectedBank, setSelectedBank] = useState<any | null>(null);
  const [bankSearchQuery, setBankSearchQuery] = useState<string>('');
  const [h2hAddress, setH2hAddress] = useState<any | null>(null);

  useEffect(() => {
    async function fetchLocations() {
      try {
        const snap = await getDocs(collection(firestore, 'partner_locations'));
        setPartnerLocations(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.error('Error fetching partner locations:', e);
      }
    }
    fetchLocations();
  }, []);

  useEffect(() => {
    if (lead && partnerLocations.length > 0 && !selectedBankId) {
      const targetId = lead.bankLocationId || (lead as any).bankLocation?.id;
      const targetName = lead.bankLocationName || (lead as any).bankLocation?.name;

      if (targetId) {
        const found = partnerLocations.find(l => l.id === targetId || (l as any).internalId === targetId);
        if (found) {
          setSelectedBank(found);
          setSelectedBankId(found.id || (found as any).internalId);
        }
      } else if (targetName) {
        const found = partnerLocations.find(l => (l as any).name?.toLowerCase() === targetName.toLowerCase() || (l as any).locationName?.toLowerCase() === targetName.toLowerCase());
        if (found) {
          setSelectedBank(found);
          setSelectedBankId(found.id || (found as any).internalId);
        }
      }
    }
  }, [lead, partnerLocations, selectedBankId]);
  const { toast } = useToast();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const { user, userProfile } = useAuth();

  const mode = searchParams.get('mode') as 'signup' | 'service-trial' | 'shipmate-trial' | 'localmile-trial' | null;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      shipmateAccess: false,
      localmileAccess: false,
      addServices: false,
      selectedServices: [],
      frequencies: {},
      rates: {},
      descriptions: {},
      shipmateContactIds: [],
      localmileContactIds: [],
    },
  });

  const [isManualUploadOpen, setIsManualUploadOpen] = useState(false);

  useEffect(() => {
    const leadId = params.leadId as string;
    if (leadId) {
      getLeadFromFirebase(leadId, true).then(leadData => {
        if (leadData) {
          setLead(leadData);
          setContacts(leadData.contacts || []);
        } else {
          toast({ variant: 'destructive', title: 'Error', description: 'Lead not found.' });
          router.push('/field-sales');
        }
      });
    }
  }, [params.leadId, router, toast]);

  useEffect(() => {
    if (lead && mode === 'signup') {
      if (!isScfAcceptedForLead(lead)) {
        toast({
          title: 'Signed SCF Required',
          description: 'This lead requires an accepted SCF before signing up. If you received a manual SCF, please upload it to record accepted Terms & Conditions.',
        });
        setIsManualUploadOpen(true);
      }
    }
  }, [lead, mode, toast]);

  useEffect(() => {
    getServices().then((data) => {
      const formattedServices = data.map(s => ({
        id: s.id,
        label: s.code || s.name || s.id
      })).sort((a,b) => a.label.localeCompare(b.label));
      setAvailableServices(formattedServices);
    });
  }, []);
  
  const selectedServices = form.watch('selectedServices') || [];
  const addServices = form.watch('addServices');
  const shipmateAccess = form.watch('shipmateAccess');
  const localmileAccess = form.watch('localmileAccess');

  const isLpoNetworkBucket = lead?.bucket === 'lpo_network' || (lead?.bucket as string)?.toLowerCase() === 'lpo_network' || lead?.bucket === 'LPO Network';

  useEffect(() => {
    let initialSelectedServices: string[] = [];
    let initialFrequencies: Record<string, any> = {};
    let initialRates: Record<string, any> = {};
    if (lead?.services && lead.services.length > 0) {
      initialSelectedServices = lead.services.map(s => s.name);
      initialFrequencies = lead.services.reduce((acc, s) => ({ ...acc, [s.name]: s.frequency }), {});
      initialRates = lead.services.reduce((acc, s) => ({ ...acc, [s.name]: s.rate }), {});
    }

    const isIdValid = (id?: string) => id ? (contacts || []).some(c => c.id === id) : false;
    const defaultContactId = (isIdValid((lead as any)?.serviceCommencementContactId) ? (lead as any)?.serviceCommencementContactId : undefined)
      || (isIdValid((lead as any)?.bookingContactId) ? (lead as any)?.bookingContactId : undefined)
      || (contacts.find(c => c.isPrimary)?.id)
      || (contacts[0]?.id);

    const hasExistingLocalMileAccess = !isLpoNetworkBucket && (lead?.hasCreatedJob === true || lead?.localMileTrialsRemaining !== undefined || (lead as any)?.localmileAccess === true || (contacts || []).some(c => c?.accessToLocalMile === 'yes'));

    form.reset({
      shipmateAccess: false,
      localmileAccess: hasExistingLocalMileAccess,
      addServices: initialSelectedServices.length > 0,
      selectedServices: initialSelectedServices,
      frequencies: initialFrequencies,
      rates: initialRates,
      serviceCommencementContactId: defaultContactId,
      shipmateContactIds: defaultContactId ? [defaultContactId] : [],
      localmileContactIds: defaultContactId ? [defaultContactId] : [],
    });
    setIsAddingContact(false);
  }, [form, mode, lead, contacts]);

  const handleDateSelect = (range: DateRange | undefined, onChange: (...event: any[]) => void) => {
    if (range?.from && range?.to && differenceInDays(range.to, range.from) > 4) {
      toast({ variant: 'destructive', title: 'Invalid Date Range', description: 'Free trial period cannot exceed 5 business days.' });
      return;
    }
    onChange(range);
  };

  const handleContactAdded = (newContact: Contact) => {
    setContacts((prev) => [...prev, newContact]);
    setIsAddingContact(false);
  };

  const handleSubmit = async (values: FormValues) => {
    if (!lead || !mode) return;

    const phoneErr = getQuoteOrSignupPhoneValidationError(lead, mode);
    if (phoneErr) {
      toast({
        variant: 'destructive',
        title: 'Invalid Contact Phone Number',
        description: phoneErr,
      });
      return;
    }

    if (mode === 'signup' && !isScfAcceptedForLead(lead)) {
      toast({
        variant: 'destructive',
        title: 'Signed SCF Required',
        description: 'Lead cannot be signed up without an accepted SCF. Please upload the signed manual SCF first.',
      });
      setIsManualUploadOpen(true);
      return;
    }
    
    // Validations based on mode
    if (mode === 'service-trial' && (!values.selectedServices || values.selectedServices.length === 0)) {
      form.setError('selectedServices', { type: 'manual', message: 'Please select at least one service.' }); return;
    }
    if (mode === 'signup' && values.addServices) {
        if (!values.selectedServices || values.selectedServices.length === 0) {
            form.setError('selectedServices', { type: 'manual', message: 'Please select at least one service.' }); return;
        }
        if (!values.serviceCommencementContactId) {
            form.setError('serviceCommencementContactId', { type: 'manual', message: 'Please select a contact for the commencement form.' }); return;
        }
    }
    if (mode === 'signup' && values.shipmateAccess && (!values.shipmateContactIds || values.shipmateContactIds.length === 0)) {
        form.setError('shipmateContactIds', { type: 'manual', message: 'Please select at least one contact for ShipMate access.' }); return;
    }
    if (mode === 'signup' && values.localmileAccess && (!values.localmileContactIds || values.localmileContactIds.length === 0)) {
        form.setError('localmileContactIds', { type: 'manual', message: 'Please select at least one contact for LocalMile access.' }); return;
    }
    if ((mode === 'service-trial' || mode === 'localmile-trial' || mode === 'shipmate-trial') && !values.serviceCommencementContactId) {
        form.setError('serviceCommencementContactId', { type: 'manual', message: 'Please select a contact.' }); return;
    }
    if (mode === 'service-trial' && !values.trialDateRange?.from) {
      form.setError('trialDateRange', { type: 'manual', message: 'Please select a trial period.' }); return;
    }
    if (mode === 'signup' && values.addServices && !values.startDate) {
      form.setError('startDate', { type: 'manual', message: 'Please select a start date.' }); return;
    }

    if (isBankingServiceSelected(values.selectedServices || []) && !selectedBankId && !selectedBank && !lead?.bankLocationId) {
      toast({ variant: 'destructive', title: 'Bank Selection Required', description: 'Selecting a Bank partner location is mandatory when choosing EB or CB services.' });
      return;
    }
    if (isH2hServiceSelected(values.selectedServices || []) && !h2hAddress) {
      toast({ variant: 'destructive', title: 'H2H Address Required', description: 'Providing a service address is mandatory when choosing H2H services.' });
      return;
    }
    
    setIsSubmitting(true);

    try {
      let nsResponse: { success: boolean; message: string };
      let newStatus: Lead['status'];
      let successDescription: string;
      
      const allContactIdsToUpdate = new Set<string>();
      if (mode === 'signup') {
        if (values.addServices && values.serviceCommencementContactId) allContactIdsToUpdate.add(values.serviceCommencementContactId);
        if (values.shipmateAccess) values.shipmateContactIds?.forEach(id => allContactIdsToUpdate.add(id));
        if (values.localmileAccess) values.localmileContactIds?.forEach(id => allContactIdsToUpdate.add(id));
      } else {
         if (values.serviceCommencementContactId) allContactIdsToUpdate.add(values.serviceCommencementContactId);
      }

      for (const contactId of Array.from(allContactIdsToUpdate)) {
        await updateContactSendEmail(lead.id, contactId);
      }

      const serviceSelections = (values.selectedServices || []).map(serviceName => ({
        service: serviceName as any,
        frequency: values.frequencies[serviceName],
        rate: parseFloat(values.rates[serviceName]),
        description: values.descriptions?.[serviceName] || '',
        details: values.descriptions?.[serviceName] || '',
      }));

      if (mode === 'service-trial') {
        const trialDates = eachDayOfInterval({
          start: values.trialDateRange!.from!,
          end: values.trialDateRange!.to || values.trialDateRange!.from!,
        }).filter(d => !isWeekend(d)).map(date => format(date, 'dd/MM/yyyy'));
        
        nsResponse = await initiateServicesTrial({ leadId: lead.id, services: serviceSelections, trialPeriod: trialDates, accountManagerName: lead.accountManagerAssigned });
        newStatus = 'Free Trial';
        successDescription = 'The services free trial has been configured.';
      } else if (mode === 'shipmate-trial') {
        nsResponse = await initiateMPProductsTrial({ leadId: lead.id, accountManagerName: lead.accountManagerAssigned });
        newStatus = 'Trialing ShipMate';
        successDescription = 'The ShipMate free trial has been initiated.';
      } else if (mode === 'localmile-trial') {
        nsResponse = await initiateLocalMileTrial({ leadId: lead.id, accountManagerName: lead.accountManagerAssigned });
        newStatus = 'LocalMile Opportunity';
        successDescription = 'The LocalMile free trial has been initiated.';
      } else if (mode === 'signup') {
        const salesRepIdMap: Record<string, string> = {
          "Lee Russell": "668711",
          "Kerina Helliwell": "696160",
          "Luke F": "653718",
          "Account Manager": "409635"
        };
        const salesRepId = lead.accountManagerAssigned ? salesRepIdMap[lead.accountManagerAssigned] || "" : "";
        
        const mappedServices = (values.addServices && values.startDate) ? serviceSelections.map(s => {
          const matchingService = availableServices.find(as => as.label === s.service);
          
          let freqStr = "0,0,0,0,0,0";
          if (s.frequency === 'Adhoc') {
             freqStr = "0,0,0,0,0,1";
          } else if (Array.isArray(s.frequency)) {
             const daysMap = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
             const boolArr = daysMap.map(d => s.frequency.includes(d) ? '1' : '0');
             freqStr = [...boolArr, '0'].join(',');
          }
          
          return {
             id: matchingService ? String(matchingService.id) : "",
             name: s.service,
             price: String(s.rate),
             freq: freqStr
          };
        }) : [];

        // NetSuite API 1900 MUST ALWAYS be called during signup, irrespective of whether services were selected
        const hasPriorQuote = !!(lead as any).commRegId || 
                              ['Quote Sent', 'Quote Accepted', 'Signed', 'Customer', 'Won'].includes((lead as any).status || '') || 
                              !!(lead as any).scfAcceptedAt;
        const signupServices = hasPriorQuote ? [] : mappedServices;
        const effectiveShipmateAccess = !isLpoNetworkBucket && Boolean(values.shipmateAccess);
        const effectiveLocalmileAccess = !isLpoNetworkBucket && Boolean(values.localmileAccess);

        nsResponse = await submitServiceQuote({
           operation: 'signCustomer',
           customerId: (lead as any).internalid || lead.entityId || "",
           contactId: values.serviceCommencementContactId || "",
           salesRecordId: lead.salesRecordInternalId || "",
           salesRepId: salesRepId,
           services: signupServices,
           commDate: values.startDate ? format(values.startDate, 'dd/MM/yyyy') : format(new Date(), 'dd/MM/yyyy'),
           accountManagerName: lead.accountManagerAssigned,
           userEmail: user?.email || userProfile?.email || undefined,
           createShipMateAccount: effectiveShipmateAccess || undefined
        });
        
        if (!nsResponse.success) throw new Error(nsResponse.message);
        
        // Also call initiateSignup for shipmate/localmile if requested
        if (effectiveShipmateAccess || effectiveLocalmileAccess) {
           await initiateSignup({
             leadId: lead.id,
             services: [], // Services already handled via submitServiceQuote above
             startDate: values.startDate ? format(values.startDate, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
             shipmateAccess: effectiveShipmateAccess,
             localmileAccess: effectiveLocalmileAccess,
             accountManagerName: lead.accountManagerAssigned
           });
        }
        newStatus = 'Won';
        successDescription = 'The new customer has been signed up.';
      } else {
        throw new Error('Invalid mode');
      }

      if (!nsResponse.success) {
        throw new Error(nsResponse.message || 'An unknown error occurred with the integration.');
      }
      
      if (values.selectedServices && values.selectedServices.length > 0) {
        const serviceSelectionsForDb = values.selectedServices.map(serviceName => ({
          name: serviceName as any,
          frequency: values.frequencies[serviceName] as any,
          rate: parseFloat(values.rates[serviceName]),
          description: values.descriptions?.[serviceName] || '',
          details: values.descriptions?.[serviceName] || '',
          trialStartDate: mode === 'service-trial' ? values.trialDateRange?.from?.toISOString() : undefined,
          trialEndDate: mode === 'service-trial' ? values.trialDateRange?.to?.toISOString() : undefined,
          startDate: (mode === 'signup' && addServices) ? values.startDate?.toISOString() : undefined,
        }));
        await updateLeadServices(lead.id, serviceSelectionsForDb);

        if (mode === 'signup' && !isLpoNetworkBucket && (values.localmileAccess || lead?.hasCreatedJob === true || lead?.localMileTrialsRemaining !== undefined)) {
          const todayStr = format(new Date(), 'yyyy-MM-dd');
          const chosenStartStr = values.startDate ? format(values.startDate, 'yyyy-MM-dd') : todayStr;
          const effectiveStartDate = chosenStartStr >= todayStr ? chosenStartStr : todayStr;

          for (const serviceName of values.selectedServices) {
            const isPmpo = serviceName.toLowerCase().includes('pmpo') || serviceName.toLowerCase().includes('outgoing mail lodgement');
            const freq = values.frequencies[serviceName];
            const isRecurring = Array.isArray(freq) || (typeof freq === 'string' && freq.toLowerCase() !== 'adhoc');
            if (isPmpo && isRecurring) {
              try {
                const freqArr = Array.isArray(freq) ? freq : (typeof freq === 'string' ? freq.split(',').map((f: string) => f.trim()).filter(Boolean) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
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
                      email: lead.customerServiceEmail || '',
                      phone: lead.customerPhone || ''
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
                  console.error('Failed to create localmile schedule in check-in signup:', errJson);
                  toast({
                    variant: 'destructive',
                    title: 'LocalMile Schedule Warning',
                    description: errJson?.message || `Could not create ${serviceName} schedule in LocalMile Plus.`,
                  });
                }
              } catch (e: any) {
                console.error('Failed to create localmile schedule in check-in signup', e);
                toast({
                  variant: 'destructive',
                  title: 'LocalMile Schedule Warning',
                  description: e?.message || `Could not create ${serviceName} schedule in LocalMile Plus.`,
                });
              }
            }
          }
        }
      }
      
      if (selectedBank) {
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'EB/CB Bank',
          address1: selectedBank.address1 || selectedBank.name,
          street: selectedBank.address1 || selectedBank.name,
          city: selectedBank.suburb || selectedBank.city,
          suburb: selectedBank.suburb || selectedBank.city,
          state: selectedBank.state,
          zip: selectedBank.postCode || selectedBank.postcode,
          lat: selectedBank.lat || selectedBank.latitude,
          lng: selectedBank.lng || selectedBank.longitude,
        });
        const bankLocId = selectedBank.id || selectedBank.internalId || selectedBankId;
        const bankLocName = selectedBank.name || selectedBank.locationName || '';
        await updateLeadDetails(lead.id, lead, {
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
        });
      }
      if (h2hAddress) {
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'H2H Address',
          ...h2hAddress,
        });
      }

      if (mode === 'signup') {
        await updateLeadDetails(lead.id, lead, {
          ...(values.startDate ? { startDate: values.startDate.toISOString() } : {}),
          createShipMateAccount: !isLpoNetworkBucket && Boolean(values.shipmateAccess),
          createLocalMileAccount: !isLpoNetworkBucket && Boolean(values.localmileAccess),
        });
      }

      await updateLeadStatus(lead.id, newStatus, undefined, {
        source: mode === 'signup' ? 'signup' : undefined,
      });

      toast({ title: 'Success!', description: successDescription });
      
      const activeRouteId = localStorage.getItem('activeRouteId');
      if (activeRouteId) {
        router.push('/saved-routes');
      } else {
        router.push('/field-sales');
      }

    } catch (error: any) {
      console.error('Failed to submit:', error);
      toast({ variant: 'destructive', title: 'Submission Error', description: error.message || 'An unexpected error occurred.' });
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const getTitle = () => {
    switch(mode) {
        case 'signup': return 'Signup for Services';
        case 'service-trial': return 'Free Trial for Services';
        case 'shipmate-trial': return 'Free Trial for ShipMate';
        case 'localmile-trial': return 'Free Trial for LocalMile';
        default: return 'Select Services';
    }
  }

  const contactOptions: MultiSelectOption[] = contacts.map(c => ({ value: c.id, label: `${c.name} (${c.email})` }));

  if (!lead) {
    return <FullScreenLoader message="Loading Lead Details..." />;
  }
  
  if (!mode) {
      router.back();
      return <FullScreenLoader />;
  }

  return (
    <div className="flex flex-col bg-background max-w-2xl mx-auto w-full min-h-svh p-4 sm:p-6">
        <header className="flex-shrink-0 flex items-center justify-between">
            <Button variant="ghost" size="icon" onClick={() => router.back()}><ArrowLeft /></Button>
            <div className="flex flex-col items-center">
                <h1 className="text-lg font-bold text-center">{getTitle()}</h1>
                <p className="text-sm text-muted-foreground">{lead.companyName}</p>
            </div>
            <div className="w-10"></div>
        </header>
        <main className="flex-grow mt-6">
            <Card className="h-full flex flex-col">
                <CardContent className="p-6 flex-grow flex flex-col">
                    {isAddingContact ? (
                        <div className="py-4">
                            <h3 className="font-semibold mb-4">Add New Contact</h3>
                            <AddContactForm leadId={lead.id} onContactAdded={handleContactAdded} />
                             <Button variant="outline" size="sm" className="w-full mt-4" onClick={() => setIsAddingContact(false)}>
                                Cancel
                            </Button>
                        </div>
                    ) : (
                        <Form {...form}>
                            <form onSubmit={form.handleSubmit(handleSubmit)} className="flex flex-col h-full gap-6">
                                <ScrollArea className="flex-grow pr-4 -mr-4">
                                    <div className="space-y-6">
                                    {mode === 'signup' && !isScfAcceptedForLead(lead) && (
                                      <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                                        <div className="flex items-center gap-2.5">
                                          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                                          <div>
                                            <p className="font-semibold text-sm text-amber-950 dark:text-amber-100">No Signed SCF Present</p>
                                            <p className="text-slate-600 dark:text-slate-300 text-xs">
                                              This lead requires an accepted SCF before finalizing signup. If you received a physical/manual form, upload it now to record accepted Terms &amp; Conditions.
                                            </p>
                                          </div>
                                        </div>
                                        <Button
                                          type="button"
                                          size="sm"
                                          onClick={() => setIsManualUploadOpen(true)}
                                          className="bg-[#095c7b] hover:bg-[#064258] text-white shrink-0 w-full sm:w-auto"
                                        >
                                          <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload Manual SCF
                                        </Button>
                                      </div>
                                    )}
                                    {(mode === 'service-trial' || mode === 'localmile-trial' || mode === 'shipmate-trial') && (
                                        <FormField
                                        control={form.control}
                                        name="serviceCommencementContactId"
                                        render={({ field }) => (
                                            <FormItem>
                                            <FormLabel>Send Commencement Form To*</FormLabel>
                                            <div className="h-40 overflow-y-auto w-full rounded-md border p-4">
                                                <RadioGroup onValueChange={field.onChange} value={field.value} className="space-y-3">
                                                {contacts.map((contact) => (
                                                    <FormItem key={contact.id} className="flex items-center space-x-3">
                                                    <FormControl>
                                                        <RadioGroupItem value={contact.id} />
                                                    </FormControl>
                                                    <FormLabel className="font-normal flex flex-col cursor-pointer">
                                                        <span>{contact.name}</span>
                                                        <span className="text-xs text-muted-foreground">{contact.email}</span>
                                                    </FormLabel>
                                                    </FormItem>
                                                ))}
                                                </RadioGroup>
                                            </div>
                                            <Button variant="outline" size="sm" className="w-full mt-2" onClick={() => setIsAddingContact(true)}>
                                                <UserPlus className="mr-2 h-4 w-4" /> Add New Contact
                                            </Button>
                                            <FormMessage />
                                            </FormItem>
                                        )}
                                        />
                                    )}

                                    {mode === 'signup' && (
                                        <div className="space-y-6">
                                            {!isLpoNetworkBucket && !isFranchiseeRole(userProfile) && (
                                                <div className="space-y-4 rounded-md border p-4">
                                                    <FormField control={form.control} name="shipmateAccess" render={({ field }) => (
                                                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                                                            <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                                                            <div className="space-y-1 leading-none"><FormLabel>Grant ShipMate Access</FormLabel></div>
                                                        </FormItem>
                                                    )}/>
                                                    {shipmateAccess && (
                                                         <FormField control={form.control} name="shipmateContactIds" render={({ field }) => (
                                                            <FormItem><FormLabel>ShipMate Contacts*</FormLabel>
                                                                <MultiSelectCombobox options={contactOptions} selected={field.value || []} onSelectedChange={field.onChange} placeholder="Select contacts..." />
                                                            <FormMessage /></FormItem>
                                                        )}/>
                                                    )}
                                                </div>
                                            )}
                                            {!isLpoNetworkBucket && !isFranchiseeRole(userProfile) && (
                                                <div className="space-y-4 rounded-md border p-4">
                                                     <FormField control={form.control} name="localmileAccess" render={({ field }) => (
                                                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                                                            <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                                                            <div className="space-y-1 leading-none"><FormLabel>Grant LocalMile Access</FormLabel></div>
                                                        </FormItem>
                                                    )}/>
                                                     {localmileAccess && (
                                                         <FormField control={form.control} name="localmileContactIds" render={({ field }) => (
                                                            <FormItem><FormLabel>LocalMile Contacts*</FormLabel>
                                                                <MultiSelectCombobox options={contactOptions} selected={field.value || []} onSelectedChange={field.onChange} placeholder="Select contacts..." />
                                                            <FormMessage /></FormItem>
                                                        )}/>
                                                     )}
                                                </div>
                                            )}
                                            <div className="space-y-4 rounded-md border p-4">
                                                <FormField control={form.control} name="addServices" render={({ field }) => (
                                                     <FormItem className="flex flex-row items-center space-x-3 space-y-0">
                                                         <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                                                         <FormLabel>Add prospect.plus Services</FormLabel>
                                                     </FormItem>
                                                )}/>
                                                {addServices && (
                                                    <FormField control={form.control} name="serviceCommencementContactId" render={({ field }) => (
                                                        <FormItem className="pt-4"><FormLabel>Send Commencement Form To*</FormLabel>
                                                            <RadioGroup onValueChange={field.onChange} value={field.value} className="p-4 border rounded-md">
                                                                {contacts.map((contact) => (
                                                                    <FormItem key={contact.id} className="flex items-center space-x-3"><FormControl><RadioGroupItem value={contact.id} /></FormControl>
                                                                    <FormLabel className="font-normal flex flex-col"><span>{contact.name}</span><span className="text-xs text-muted-foreground">{contact.email}</span></FormLabel>
                                                                    </FormItem>
                                                                ))}
                                                            </RadioGroup>
                                                            <Button variant="outline" size="sm" className="w-full mt-2" onClick={() => setIsAddingContact(true)}><UserPlus className="mr-2 h-4 w-4" />Add New Contact</Button>
                                                        <FormMessage /></FormItem>
                                                    )}/>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {(mode === 'service-trial' || (mode === 'signup' && addServices)) && (
                                        <>
                                            <FormField
                                            control={form.control}
                                            name="selectedServices"
                                            render={() => (
                                                <FormItem>
                                                <FormLabel>Services*</FormLabel>
                                                <div className="space-y-2">
                                                    {availableServices.map((service) => (
                                                    <FormField
                                                        key={service.id}
                                                        control={form.control}
                                                        name="selectedServices"
                                                        render={({ field }) => (
                                                        <FormItem className="flex items-center space-x-3">
                                                            <FormControl>
                                                            <Checkbox
                                                                checked={field.value?.includes(service.label)}
                                                                onCheckedChange={(checked) => {
                                                                    const newSelected = checked
                                                                        ? [...(field.value || []), service.label]
                                                                        : field.value?.filter((value) => value !== service.label);
                                                                    field.onChange(newSelected);

                                                                    if (checked) {
                                                                        form.setValue(`frequencies.${service.label}`, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
                                                                    }
                                                                }}
                                                            />
                                                            </FormControl>
                                                            <FormLabel className="font-normal">{service.label}</FormLabel>
                                                        </FormItem>
                                                        )}
                                                    />
                                                    ))}
                                                </div>
                                                <FormMessage />
                                                </FormItem>
                                            )}
                                            />

                                            {selectedServices.length > 0 && <hr />}

                                            {selectedServices?.map((serviceName) => (
                                            <div key={serviceName} className="space-y-4 rounded-md border p-4">
                                                <h3 className="font-medium">{serviceName}</h3>
                                                <FormField
                                                    control={form.control}
                                                    name={`rates.${serviceName}`}
                                                    render={({ field }) => (
                                                        <FormItem>
                                                            <FormLabel>Rate ($)*</FormLabel>
                                                            <FormControl>
                                                                <Input type="number" placeholder="e.g. 15.50" {...field} />
                                                            </FormControl>
                                                            <FormMessage />
                                                        </FormItem>
                                                    )}
                                                    />
                                                <FormField
                                                    control={form.control}
                                                    name={`descriptions.${serviceName}`}
                                                    render={({ field }) => (
                                                        <FormItem>
                                                            <div className="flex items-center justify-between">
                                                                <FormLabel>Description / Details</FormLabel>
                                                                <span className="text-[11px] text-muted-foreground font-normal">Optional</span>
                                                            </div>
                                                            <FormControl>
                                                                <Input placeholder="Optional service instructions or details..." {...field} value={field.value || ''} />
                                                            </FormControl>
                                                            <FormMessage />
                                                        </FormItem>
                                                    )}
                                                />
                                                <FormField
                                                control={form.control}
                                                name={`frequencies.${serviceName}`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                    <FormLabel>Frequency*</FormLabel>
                                                    <RadioGroup
                                                        onValueChange={(value) => {
                                                            const newFrequency = value === 'Daily' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] : value === 'Adhoc' ? 'Adhoc' : field.value === 'Adhoc' ? [] : field.value;
                                                            field.onChange(newFrequency);
                                                        }}
                                                        value={
                                                            Array.isArray(field.value) && field.value.length === 5 ? 'Daily'
                                                            : field.value === 'Adhoc' ? 'Adhoc'
                                                            : 'Custom'
                                                        }
                                                        className="mb-2"
                                                    >
                                                        <FormItem className="flex items-center space-x-2"><FormControl><RadioGroupItem value="Daily" /></FormControl><FormLabel className="font-normal">Daily (Mon-Fri)</FormLabel></FormItem>
                                                        <FormItem className="flex items-center space-x-2"><FormControl><RadioGroupItem value="Adhoc" /></FormControl><FormLabel className="font-normal">Adhoc (On Demand)</FormLabel></FormItem>
                                                        <FormItem className="flex items-center space-x-2"><FormControl><RadioGroupItem value="Custom" /></FormControl><FormLabel className="font-normal">Custom</FormLabel></FormItem>
                                                    </RadioGroup>
                                                    {field.value !== 'Adhoc' && (
                                                        <div className="flex flex-wrap gap-4 pt-2">
                                                        {days.map((day) => (
                                                            <FormField key={day} control={form.control} name={`frequencies.${serviceName}`} render={({ field: dayField }) => (
                                                            <FormItem className="flex items-center space-x-2">
                                                                <FormControl>
                                                                <Checkbox
                                                                    checked={Array.isArray(dayField.value) && dayField.value.includes(day)}
                                                                    onCheckedChange={(checked) => {
                                                                        const currentDays = Array.isArray(dayField.value) ? dayField.value : [];
                                                                        const newDays = checked
                                                                            ? [...currentDays, day]
                                                                            : currentDays.filter((d) => d !== day);
                                                                        dayField.onChange(newDays);
                                                                    }}
                                                                />
                                                                </FormControl>
                                                                <FormLabel className="font-normal">{day}</FormLabel>
                                                            </FormItem>
                                                            )}/>
                                                        ))}
                                                        </div>
                                                    )}
                                                    <FormMessage />
                                                    </FormItem>
                                                )}
                                                />
                                            </div>
                                            ))}

                                             {isBankingServiceSelected(selectedServices) && (() => {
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

                                               const activeBankId = selectedBankId || (selectedBank ? String(selectedBank.id || selectedBank.internalId) : '') || String(lead?.bankLocationId || (lead as any)?.partnerLocationId || '');
                                               const matchingBank = displayBanks.find(b =>
                                                 b.id === activeBankId ||
                                                 String(b.raw?.id) === activeBankId ||
                                                 String(b.raw?.internalId) === activeBankId
                                               ) || (activeBankId ? null : displayBanks.find(b =>
                                                 (lead?.bankLocationName && b.name.toLowerCase() === lead.bankLocationName.toLowerCase()) ||
                                                 ((lead as any)?.partnerLocationName && b.name.toLowerCase() === (lead as any).partnerLocationName.toLowerCase())
                                               ));
                                               const effectiveValue = matchingBank ? matchingBank.id : activeBankId;

                                               return (
                                                 <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-2.5 mt-4">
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

                                             {isH2hServiceSelected(selectedServices) && (
                                               <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2 mt-4">
                                                 <GoogleAddressInput
                                                   label="H2H Service Address"
                                                   placeholder="Type address for H2H service..."
                                                   required={true}
                                                   showAttention={true}
                                                   onAddressSelect={(parsed) => setH2hAddress(parsed)}
                                                 />
                                               </div>
                                             )}
                                         </>
                                    )}

                                    {mode === 'service-trial' && (
                                        <FormField
                                        control={form.control}
                                        name="trialDateRange"
                                        render={({ field }) => (
                                            <FormItem className="flex flex-col">
                                            <FormLabel>Free Trial Period (max 5 business days)*</FormLabel>
                                            <Popover>
                                                <PopoverTrigger asChild>
                                                <FormControl>
                                                    <Button variant={"outline"} className={cn("w-full justify-start text-left font-normal sm:w-[300px]", !field.value?.from && "text-muted-foreground")}>
                                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                                    {field.value?.from ? field.value.to ? `${format(field.value.from, "LLL dd, y")} - ${format(field.value.to, "LLL dd, y")}` : format(field.value.from, "LLL dd, y") : <span>Pick a date range</span>}
                                                    </Button>
                                                </FormControl>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-auto p-0" align="start">
                                                <Calendar initialFocus mode="range" defaultMonth={field.value?.from} selected={field.value} onSelect={(range) => handleDateSelect(range, field.onChange)} numberOfMonths={2} disabled={(date) => isWeekend(date) || date < new Date()} />
                                                </PopoverContent>
                                            </Popover>
                                            <FormMessage />
                                            </FormItem>
                                        )}
                                        />
                                    )}
                                    
                                    {(mode === 'signup' && addServices) && (
                                        <FormField
                                        control={form.control}
                                        name="startDate"
                                        render={({ field }) => (
                                            <FormItem className="flex flex-col">
                                            <FormLabel>Service Start Date*</FormLabel>
                                            <Popover>
                                                <PopoverTrigger asChild>
                                                <FormControl>
                                                    <Button variant={"outline"} className={cn("w-full sm:w-[240px] pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                                                    {field.value ? format(field.value, "PPP") : <span>Pick a date</span>}
                                                    <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                                    </Button>
                                                </FormControl>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-auto p-0" align="start">
                                                <Calendar mode="single" selected={field.value} onSelect={field.onChange} disabled={(date) => date < new Date() || isWeekend(date)} initialFocus />
                                                </PopoverContent>
                                            </Popover>
                                            <FormMessage />
                                            </FormItem>
                                        )}
                                        />
                                    )}
                                    </div>
                                </ScrollArea>
                                <div className="flex justify-end pt-4 border-t flex-shrink-0">
                                    <Button type="submit" disabled={isSubmitting}>
                                        {isSubmitting ? <Loader /> : 'Submit'}
                                    </Button>
                                </div>
                            </form>
                        </Form>
                    )}
                </CardContent>
            </Card>
        </main>
        {lead && (
          <ManualScfUploadDialog
            isOpen={isManualUploadOpen}
            onOpenChange={setIsManualUploadOpen}
            lead={lead}
            onSuccess={() => {
              getLeadFromFirebase(lead.id, true).then(updated => {
                if (updated) {
                  setLead(updated);
                  setContacts(updated.contacts || []);
                }
              });
            }}
          />
        )}
    </div>
  );
}

export default function SelectServicesPage() {
    return (
        <Suspense fallback={<FullScreenLoader />}>
            <SelectServicesContent />
        </Suspense>
    )
}
