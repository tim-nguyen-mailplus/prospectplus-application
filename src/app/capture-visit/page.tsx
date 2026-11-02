'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider, useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { Mic, MicOff, ChevronLeft, Camera, Search, CircleDot, Check, X, Upload, Mail, TrendingUp, AlertCircle, Phone, Calendar as CalendarIcon, RotateCcw, XCircle } from 'lucide-react';
import { addVisitNote, getAllUsers, updateVisitNote, findExistingCompanyOrLead } from '@/services/firebase';
import { sendVisitNoteToNetSuite } from '@/services/netsuite-visit-note-proxy';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import Image from 'next/image';
import type { Address, UserProfile, DiscoveryData, VisitNote, Lead } from '@/lib/types';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useRouter, useSearchParams } from 'next/navigation';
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
import { salesReps } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import SummaryStep from '@/components/capture-visit/summary-step';
import { calculateScoreAndRouting } from '@/lib/discovery-scoring';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format, startOfToday } from 'date-fns';
import { PATHWAYS } from '@/lib/discovery-constants';



const FieldDiscoveryStep = dynamic(() => import('@/components/capture-visit/field-discovery-step'), {
    loading: () => <div className="flex justify-center p-8"><Loader /></div>,
    ssr: false,
});


const noteSchema = z.object({
  content: z.string().min(1, 'Please provide more detail in your note.'),
});

const isValidRealEmail = (val: string | undefined | null) => {
    if (!val) return true;
    const email = val.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
    const parts = email.split('@');
    const forbidden = ['n/a', 'na', 'none', 'nil', 'null', 'test', 'noemail', 'no-email', 'abc', '123', 'xyz', 'garbage'];
    
    // Check local part for exact forbidden match
    const isUserPartInvalid = forbidden.includes(parts[0]);
    
    // Check domain part labels for exact forbidden matches
    const domainLabels = parts[1].split('.');
    const isDomainPartInvalid = forbidden.some(p => domainLabels.includes(p));
    
    return !isUserPartInvalid && !isDomainPartInvalid;
};

const discoverySchema = z.object({
  discoverySignals: z.array(z.string()).optional(),
  inconvenience: z.enum(['Very inconvenient', 'Somewhat inconvenient', 'Not a big issue']).optional(),
  occurrence: z.enum(['Daily', 'Weekly', 'Ad-hoc']).optional(),
  taskOwner: z.enum(['Shared admin responsibility', 'Dedicated staff role', 'Ad-hoc / whoever is free']).optional(),

  businessType: z.enum(['Retail', 'B2B']).optional(),
  
  personSpokenWithName: z.string().optional(),
  personSpokenWithTitle: z.string().optional(),
  personSpokenWithEmail: z.string().trim()
    .email('Please enter a valid email address.')
    .refine(isValidRealEmail, { message: "Placeholder emails (like N/A) are not allowed." })
    .optional().or(z.literal('')),
  personSpokenWithPhone: z.string().optional(),
  personSpokenWithTags: z.array(z.string()).optional(),

  decisionMakerName: z.string().optional(),
  decisionMakerTitle: z.string().optional(),
  decisionMakerEmail: z.string().trim()
    .email('Please enter a valid email address.')
    .refine(isValidRealEmail, { message: "Placeholder emails (like N/A) are not allowed." })
    .optional().or(z.literal('')),
  decisionMakerPhone: z.string().optional(),

  managementPathway: z.enum(['self_managed', 'aus_post_managed', 'no_aus_post_usage']).nullable().optional(),
  pathwayNotes: z.record(z.string()).optional(),
  discoveryAnswers: z.array(z.object({
    question: z.string(),
    answer: z.string(),
    pathway: z.string().optional()
  })).optional(),

  lostPropertyProcess: z.enum([
    'Staff organise returns manually',
    'Guests contact us to arrange shipping',
    'Rarely happens / informal process',
    'Already use a return platform'
  ]).optional(),

  scheduledDate: z.date().optional(),
  scheduledTime: z.string().optional(),
});


const parseAddressComponents = (components: google.maps.GeocoderAddressComponent[]): Address => {
    const address: Partial<Address> = { country: 'Australia' };
    const get = (type: string, useShortName = false) => {
        const comp = components.find(c => c.types.includes(type));
        return useShortName ? comp?.short_name : comp?.long_name;
    };
    const streetNumber = get('street_number');
    const route = get('route');
    
    address.street = `${streetNumber || ''} ${route || ''}`.trim();
    address.address1 = get('subpremise'); // For level, suite, etc.
    address.city = get('locality') || get('postal_town');
    address.state = get('administrative_area_level_1', true) || '';
    address.zip = get('postal_code');
    return address as Address;
};

const TOTAL_STEPS = 6;
const stepLabels = ["Find Business", "Field Discovery", "Capture Note", "Select Outcome", "Photos", "Summary"];

const ResponsiveProgress = ({ currentStep, totalSteps, labels, onStepClick }: { currentStep: number; totalSteps: number; labels: string[]; onStepClick: (step: number) => void; }) => {
    return (
        <div className="flex items-center w-full" aria-label={"Step " + currentStep + " of " + totalSteps}>
            {labels.map((label, index) => {
                const step = index + 1;
                const isCompleted = currentStep > step;
                const isCurrent = currentStep === step;

                return (
                    <React.Fragment key={step}>
                        <button
                            type="button"
                            onClick={() => onStepClick(step)}
                            className="flex flex-col items-center text-center cursor-pointer disabled:cursor-not-allowed group"
                        >
                            <div className={cn(
                                "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all duration-300 group-hover:ring-2 group-hover:ring-primary/50",
                                isCompleted ? "bg-primary text-primary-foreground" : isCurrent ? "border-2 border-primary bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                            )}>
                                {isCompleted ? <Check className="w-5 h-5" /> : step}
                            </div>
                            <p className={cn("text-xs mt-1 hidden md:block", isCurrent ? "font-bold text-primary" : "text-muted-foreground")}>
                                {label}
                            </p>
                        </button>
                        {step < labels.length && (
                            <div className={cn("flex-1 h-0.5 transition-all duration-300", currentStep > step ? "bg-primary" : "bg-muted")} />
                        )}
                    </React.Fragment>
                );
            })}
        </div>
    );
};

const MandatoryFieldsForOutcome = ({ hideSchedule = false }: { hideSchedule?: boolean }) => {
    const { control, watch, setValue } = useFormContext();
    
    const personName = watch("personSpokenWithName");
    const personEmail = watch("personSpokenWithEmail");
    const personPhone = watch("personSpokenWithPhone");
    
    const dmName = watch("decisionMakerName");
    const dmEmail = watch("decisionMakerEmail");
    const dmPhone = watch("decisionMakerPhone");
    const dmTitle = watch("decisionMakerTitle");

    const hasDM = !!dmName;
    const hasExistingInfo = !!personName || !!personEmail || !!personPhone;

    const handleUseDM = () => {
        setValue("personSpokenWithName", dmName);
        setValue("personSpokenWithEmail", dmEmail);
        setValue("personSpokenWithPhone", dmPhone);
        setValue("personSpokenWithTitle", dmTitle);
    };

    return (
        <div className="space-y-4 p-4 border rounded-md bg-muted/30">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-primary font-semibold">
                    <AlertCircle className="h-4 w-4" />
                    <p className="text-sm">
                        {hasExistingInfo ? "Verify contact details:" : "Contact details are mandatory:"}
                    </p>
                </div>
                {hasDM && (
                    <Button type="button" variant="outline" size="sm" onClick={handleUseDM}>
                        Use Decision Maker Info
                    </Button>
                )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField control={control} name="personSpokenWithName" render={({ field }) => (
                    <FormItem><FormLabel>Name*</FormLabel><FormControl><Input placeholder="Jane Doe" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={control} name="personSpokenWithPhone" render={({ field }) => (
                    <FormItem><FormLabel>Phone*</FormLabel><FormControl><Input type="tel" placeholder="0400 123 456" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={control} name="personSpokenWithEmail" render={({ field }) => (
                    <FormItem className="sm:col-span-2"><FormLabel>Email*</FormLabel><FormControl><Input type="email" placeholder="jane@example.com" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
            </div>

            {!hideSchedule && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4 mt-4">
                    <FormField control={control} name="scheduledDate" render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel>Scheduled Date*</FormLabel>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <FormControl>
                                        <Button variant="outline" className={cn("pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                                            {field.value ? format(field.value, "PPP") : <span>Pick a date</span>}
                                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                                        </Button>
                                    </FormControl>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                    <Calendar 
                                        mode="single" 
                                        selected={field.value} 
                                        onSelect={field.onChange} 
                                        disabled={(date) => date < startOfToday()} 
                                        initialFocus 
                                    />
                                </PopoverContent>
                            </Popover>
                            <FormMessage />
                        </FormItem>
                    )} />
                    <FormField control={control} name="scheduledTime" render={({ field }) => (
                        <FormItem>
                            <FormLabel>Scheduled Time*</FormLabel>
                            <FormControl><Input type="time" {...field} /></FormControl>
                            <FormMessage />
                        </FormItem>
                    )} />
                </div>
            )}
        </div>
    );
};

const contactTagOptions: Option[] = [
    { value: 'Decision Maker', label: 'Decision Maker' },
    { value: 'Influencer', label: 'Influencer' },
    { value: 'Gatekeeper', label: 'Gatekeeper' },
];

async function compressImage(dataUrl: string, maxWidth = 1024, quality = 0.6): Promise<string> {
    return new Promise((resolve) => {
        const img = new window.Image();
        img.src = dataUrl;
        img.onload = () => {
            const canvas = document.createElement('canvas');
            let width = img.width;
            let height = img.height;

            if (width > maxWidth) {
                height = (height * maxWidth) / width;
                width = maxWidth;
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
    });
}

const DRAFT_KEY = 'visit_note_draft_v2';

function CaptureVisitContent() {
    const [step, setStep] = useState<'search' | 'discovery' | 'capture' | 'outcome' | 'photos' | 'summary' | 'camera'>('search');
    const [noteContent, setNoteContent] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef<any>(null);

    const [selectedPlace, setSelectedPlace] = useState<any | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    
    const [outcomeData, setOutcomeData] = useState<{ type: string; details: Record<string, any> } | null>(null);
    
    const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
    const [images, setImages] = useState<string[]>([]);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    
    const [fieldSalesUsers, setFieldSalesUsers] = useState<UserProfile[]>([]);
    const [selectedFieldSalesRep, setSelectedFieldSalesRep] = useState<string>('');

    const [editingNote, setEditingNote] = useState<VisitNote | null>(null);
    const [isLoadingNote, setIsLoadingNote] = useState(false);
    const [previousStep, setPreviousStep] = useState<'search' | 'capture' | 'photos'>('search');
    const [hasDraft, setHasDraft] = useState(false);
    const [existingRecord, setExistingRecord] = useState<{ id: string; type: 'Lead' | 'Signed Customer'; companyName: string } | null>(null);
    const [isCheckingExistence, setIsCheckingExistence] = useState(false);
    const autocompleteInstanceRef = useRef<google.maps.places.Autocomplete | null>(null);
  
    const { toast } = useToast();
    const { userProfile, refreshToken } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const noteIdToEdit = searchParams.get('noteId');

    const { isLoaded } = useGoogleMapsScript();

    const captureForm = useForm<z.infer<typeof noteSchema>>({
        resolver: zodResolver(noteSchema),
        defaultValues: { content: '' },
    });

    const discoveryForm = useForm<z.infer<typeof discoverySchema>>({
        resolver: zodResolver(discoverySchema),
        defaultValues: {
            discoverySignals: [],
            managementPathway: null,
            pathwayNotes: {},
            discoveryAnswers: [],
            personSpokenWithName: '',
            personSpokenWithTitle: '',
            personSpokenWithEmail: '',
            personSpokenWithPhone: '',
            personSpokenWithTags: [],
            decisionMakerName: '',
            decisionMakerTitle: '',
            decisionMakerEmail: '',
            decisionMakerPhone: '',
            scheduledDate: undefined,
            scheduledTime: '',
        },
    });
    
    const { control, watch } = discoveryForm;

    const watchedSignals = watch("discoverySignals") || [];
    const hasDiscoveryValues = watchedSignals.length > 0;
    const isNoOpportunity = watch("managementPathway") === 'no_aus_post_usage';

    const isAdminOrLeadGen = userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Lead Gen Admin';
    const isFranchisee = userProfile?.activeRole?.toLowerCase() === 'franchisee';
    const [selectedFranchiseeOutcome, setSelectedFranchiseeOutcome] = useState<'Qualified - Set Appointment' | 'Qualified - Call Back/Send Info'>('Qualified - Set Appointment');

    const currentStepNumber = {
        search: 1,
        camera: 5,
        discovery: 2,
        capture: 3,
        outcome: 4,
        photos: 5,
        summary: 6,
    }[step] || 1;

    const searchInputCallbackRef = useCallback((node: HTMLInputElement | null) => {
        if (!isLoaded) return;

        if (node) {
            if (autocompleteInstanceRef.current) return;

            console.log('Initializing Google Autocomplete for Capture Visit...');
            try {
                const autocomplete = new window.google.maps.places.Autocomplete(node, {
                    types: ['establishment', 'geocode'],
                    componentRestrictions: { country: 'au' },
                    fields: ['name', 'formatted_address', 'address_components', 'geometry', 'place_id', 'website', 'formatted_phone_number'],
                });
                
                autocompleteInstanceRef.current = autocomplete;
                
                autocomplete.addListener('place_changed', () => {
                    let place: google.maps.places.PlaceResult | undefined;
                    try {
                        place = autocomplete.getPlace();
                    } catch (e) {
                        console.error('Google Maps getPlace error:', e);
                        return;
                    }
                    
                    if (!place || !place.address_components) return;

                    setSelectedPlace(place);
                    setSearchQuery(place.name || '');
                    setExistingRecord(null);

                    if (place.name) {
                        setIsCheckingExistence(true);
                        findExistingCompanyOrLead(place.name, place.website, place.formatted_phone_number)
                            .then(duplicate => {
                                console.log('Duplicate check result:', duplicate);
                                setExistingRecord(duplicate);
                            })
                            .catch(err => {
                                console.error('Duplicate check error:', err);
                            })
                            .finally(() => {
                                setIsCheckingExistence(false);
                            });
                    }
                });
            } catch (err) {
                console.error('Failed to initialize Google Autocomplete:', err);
            }
        } else {
            // When node is null, it means the input is unmounting
            autocompleteInstanceRef.current = null;
        }
    }, [isLoaded]);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [currentStepNumber]);

    useEffect(() => {
        if (typeof window !== 'undefined' && !noteIdToEdit) {
            const draft = localStorage.getItem(DRAFT_KEY);
            if (draft) {
                setHasDraft(true);
            }
        }
    }, [noteIdToEdit]);

    const saveDraft = useCallback(() => {
        if (noteIdToEdit) return;
        const draftData = {
            selectedPlace,
            discoveryValues: discoveryForm.getValues(),
            noteContent: captureForm.getValues('content'),
            images,
            step,
            outcomeData,
            searchQuery,
        };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draftData));
    }, [selectedPlace, discoveryForm, captureForm, images, step, outcomeData, searchQuery, noteIdToEdit]);

    useEffect(() => {
        const interval = setInterval(saveDraft, 5000);
        return () => clearInterval(interval);
    }, [saveDraft]);

    const handleRestoreDraft = () => {
        const draft = localStorage.getItem(DRAFT_KEY);
        if (draft) {
            const data = JSON.parse(draft);
            setSelectedPlace(data.selectedPlace);
            discoveryForm.reset(data.discoveryValues);
            captureForm.setValue('content', data.noteContent);
            setNoteContent(data.noteContent);
            setImages(data.images);
            setStep(data.step);
            setOutcomeData(data.outcomeData);
            setSearchQuery(data.searchQuery);
            setHasDraft(false);
            toast({ title: 'Draft Restored', description: 'Your previous session has been recovered.' });
        }
    };

    const clearDraft = () => {
        localStorage.removeItem(DRAFT_KEY);
        setHasDraft(false);
    };

    useEffect(() => {
        if (noteIdToEdit && userProfile) {
            setIsLoadingNote(true);
            const fetchNote = async () => {
                try {
                    const noteRef = doc(firestore, 'visitnotes', noteIdToEdit);
                    const noteSnap = await getDoc(noteRef);
                    if (noteSnap.exists()) {
                        const noteData = { id: noteSnap.id, ...noteSnap.data() } as VisitNote;
                        
                        // Access control check for Field Sales / Dashback users
                        if ((userProfile.activeRole === 'Field Sales' || userProfile.activeRole === 'Dashback') && noteData.status === 'Converted') {
                            toast({ 
                                variant: 'destructive', 
                                title: 'Access Denied', 
                                description: 'Converted visit notes cannot be edited by Field Sales representatives.' 
                            });
                            router.replace('/visit-notes');
                            return;
                        }

                        setEditingNote(noteData);

                        if (noteData.companyName) {
                            setSearchQuery(noteData.companyName);
                            setSelectedPlace({
                                name: noteData.companyName,
                                formatted_address: [noteData.address?.address1, noteData.address?.street, noteData.address?.city, noteData.address?.state, noteData.address?.zip].filter(Boolean).join(', '),
                                website: noteData.websiteUrl,
                                address_components: [],
                                geometry: noteData.address?.lat ? { location: new google.maps.LatLng(noteData.address.lat, noteData.address.lng!) } : undefined,
                                place_id: noteData.googlePlaceId
                            });
                        }
                        if (noteData.discoveryData) {
                            // Reconstruct pathwayNotes from discoveryAnswers if they exist
                            const restoredNotes: Record<string, string> = {};
                            if (noteData.discoveryData.discoveryAnswers) {
                                // Try to match by question text to IDs
                                const currentPathway = PATHWAYS.find(p => p.id === noteData.discoveryData?.managementPathway);
                                noteData.discoveryData.discoveryAnswers.forEach(ans => {
                                    const qMatch = currentPathway?.questions.find(q => q.label === ans.question);
                                    if (qMatch) restoredNotes[qMatch.id] = ans.answer;
                                });
                            }

                            discoveryForm.reset({
                                ...noteData.discoveryData,
                                pathwayNotes: Object.keys(restoredNotes).length > 0 ? restoredNotes : (noteData.discoveryData as any).pathwayNotes || {},
                                scheduledDate: noteData.scheduledDate ? new Date(noteData.scheduledDate) : undefined,
                                scheduledTime: noteData.scheduledTime || '',
                            } as any);
                        }
                        if (noteData.content) {
                            captureForm.setValue('content', noteData.content);
                            setNoteContent(noteData.content);
                        }
                        if (noteData.imageUrls) setImages(noteData.imageUrls);
                        
                    } else {
                        toast({ variant: 'destructive', title: 'Error', description: 'Visit note not found.' });
                        router.push('/visit-notes');
                    }
                } catch (e) {
                    console.error(e);
                    toast({ variant: 'destructive', title: 'Error', description: 'Failed to load visit note.' });
                } finally {
                    setIsLoadingNote(false);
                }
            }
            fetchNote();
        }
    }, [noteIdToEdit, router, toast, discoveryForm, captureForm, userProfile]);

    useEffect(() => {
        if (isAdminOrLeadGen) {
            getAllUsers().then(users => {
                const fsUsers = users.filter(u => (u.assignedRoles?.includes('Field Sales') || u.assignedRoles?.includes('Dashback')) && !u.disabled);
                setFieldSalesUsers(fsUsers);
            });
        }
    }, [isAdminOrLeadGen]);

    const resetState = useCallback(() => {
        captureForm.reset();
        discoveryForm.reset();
        setStep('search');
        setNoteContent('');
        setIsSubmitting(false);
        if (recognitionRef.current && isListening) {
            recognitionRef.current.stop();
        }
        setIsListening(false);
        setOutcomeData(null);
        setImages([]);
        setHasCameraPermission(null);
        setSelectedPlace(null);
        setSearchQuery('');
        setEditingNote(null);
        setIsLoadingNote(false);
        if (videoRef.current?.srcObject) {
            (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
        }
        localStorage.removeItem(DRAFT_KEY);
    }, [captureForm, discoveryForm, isListening]);

    useEffect(() => {
        if (step !== 'camera') {
          if (videoRef.current && videoRef.current.srcObject) {
            (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
          }
          return;
        }
    
        const getCameraPermission = async () => {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            setHasCameraPermission(true);
            if (videoRef.current) {
              videoRef.current.srcObject = stream;
            }
          } catch (error) {
            console.error('Error accessing camera:', error);
            setHasCameraPermission(false);
            setStep(previousStep); 
            toast({
              variant: 'destructive',
              title: 'Camera Access Denied',
              description: 'Please enable camera permissions in your browser settings to use this feature.',
            });
          }
        };
        getCameraPermission();
        return () => {
            if (videoRef.current && videoRef.current.srcObject) {
                (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
            }
        };
      }, [step, toast, previousStep]);

    useEffect(() => {
        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) return;
        recognitionRef.current = new SpeechRecognition();
        const recognition = recognitionRef.current;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-AU';

        recognition.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) finalTranscript += event.results[i][0].transcript;
        }
        if (finalTranscript) {
            captureForm.setValue('content', (captureForm.getValues('content') + ' ' + finalTranscript).trim());
        }
        };
        recognition.onerror = (event: any) => {
        toast({ variant: 'destructive', title: 'Speech Recognition Error', description: event.error });
        setIsListening(false);
        };
        recognition.onend = () => setIsListening(false);
        return () => recognitionRef.current?.stop();
    }, [captureForm, toast]);

    const handleToggleListening = () => {
        if (isListening) {
          recognitionRef.current?.stop();
        } else if (recognitionRef.current) {
          try {
            recognitionRef.current.start();
            setIsListening(true);
          } catch (e) {
            toast({ variant: 'destructive', title: 'Recognition Error', description: 'Could not start voice recognition.' });
          }
        }
    };
    
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setSearchQuery(value);
        if (selectedPlace && value !== selectedPlace.name) {
            setSelectedPlace(null);
            setExistingRecord(null);
        }
    };
    
    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            const files = Array.from(e.target.files);
            if (files.length > 0) {
                 toast({
                    title: 'Processing images...',
                    description: `Resizing and compressing ${files.length} image(s).`,
                });
            }
            files.forEach(file => {
                const reader = new FileReader();
                reader.onloadend = async () => {
                    if (typeof reader.result === 'string') {
                        const compressed = await compressImage(reader.result);
                        setImages(prev => [...prev, compressed]);
                    }
                };
                reader.onerror = () => {
                    toast({
                        variant: 'destructive',
                        title: 'Upload Failed',
                        description: `Could not read file: ${file.name}`,
                    });
                };
                reader.readAsDataURL(file);
            });
        }
    };

    const handleCaptureImage = async () => {
        if (!videoRef.current || !canvasRef.current) return;
        const canvas = canvasRef.current;
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const context = canvas.getContext('2d');
        context?.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg');
        
        const compressed = await compressImage(dataUrl);
        setImages(prev => [...prev, compressed]);
        setStep(previousStep);
    };

    const handleDeleteImage = (indexToDelete: number) => {
        setImages(prev => prev.filter((_, index) => index !== indexToDelete));
    };

    const handleFinalSubmit = async () => {
        if (!outcomeData) {
            toast({ variant: 'destructive', title: 'Error', description: 'No outcome selected.' });
            return;
        }

        let captureUser = userProfile;
        if (isAdminOrLeadGen) {
            if (selectedFieldSalesRep) {
                const selectedUser = fieldSalesUsers.find(u => u.uid === selectedFieldSalesRep);
                if (selectedUser) {
                    captureUser = selectedUser;
                } else {
                    toast({ variant: 'destructive', title: 'Error', description: 'Selected Field Sales Rep not found.' });
                    setIsSubmitting(false);
                    return;
                }
            } else {
                toast({ variant: 'destructive', title: 'Error', description: 'Please select a Field Sales Rep to assign this visit note to.' });
                setIsSubmitting(false);
                return;
            }
        }

        if (!captureUser) {
          toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in.' });
          return;
        }

        setIsSubmitting(true);
        
        try {
            await refreshToken();
        } catch (e) {
            console.warn("Session refresh failed, attempting write anyway...");
        }
            
        const rawNote = captureForm.getValues('content');
    
        let addressData: Address | undefined;
        if (selectedPlace?.address_components) {
            addressData = parseAddressComponents(selectedPlace.address_components);
            if (selectedPlace.geometry?.location) {
                addressData.lat = selectedPlace.geometry.location.lat();
                addressData.lng = selectedPlace.geometry.location.lng();
            }
        }
        
        const discoveryValues = discoveryForm.getValues();
        const currentPathway = PATHWAYS.find(p => p.id === discoveryValues.managementPathway);
        
        // Convert pathwayNotes map to discoveryAnswers array with labels
        const discoveryAnswers = Object.entries(discoveryValues.pathwayNotes || {}).map(([qId, answer]) => {
            const questionLabel = currentPathway?.questions.find(q => q.id === qId)?.label || qId;
            return {
                question: questionLabel,
                answer: answer as string,
                pathway: discoveryValues.managementPathway as string
            };
        }).filter(a => !!a.answer);

        const scoredDiscoveryData = calculateScoreAndRouting({
            ...discoveryValues,
            discoveryAnswers
        });
    
        if (editingNote) {
            try {
                await updateVisitNote(editingNote.id, {
                    content: rawNote,
                    companyName: selectedPlace?.name,
                    address: addressData,
                    websiteUrl: selectedPlace?.website,
                    googlePlaceId: selectedPlace?.place_id,
                    leadId: existingRecord?.id || editingNote.leadId,
                    outcome: { type: outcomeData.type, details: outcomeData.details },
                    discoveryData: scoredDiscoveryData,
                    imageUrls: images,
                    scheduledDate: discoveryForm.getValues().scheduledDate?.toISOString(),
                    scheduledTime: discoveryForm.getValues().scheduledTime,
                    capturedTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                });
                toast({ title: 'Success', description: 'Your visit note has been updated.' });
                router.push('/visit-notes');
            } catch (error) {
                console.error('Failed to update visit note:', error);
                toast({ variant: 'destructive', title: 'Update Failed', description: 'Could not update your visit note.' });
            } finally {
                setIsSubmitting(false);
            }
            return;
        }


        // Determine status for Dashback notes
        const isDashbackNote = !!scoredDiscoveryData.lostPropertyProcess;
        let initialStatus = 'New';
        
        if (isDashbackNote) {
            // Note: Normalizing the outcome type to check for qualified Dashback leads
            const qualifiedOutcomes = ['Qualified - Set Appointment', 'Qualified - Call Back/Send Info', 'Qualified - Call Back /Send Info'];
            if (!qualifiedOutcomes.includes(outcomeData.type)) {
                initialStatus = 'Converted';
            }
        }

        try {
            await addVisitNote({
                content: rawNote,
                capturedBy: captureUser.displayName || 'Unknown User',
                capturedByUid: captureUser.uid,
                franchisee: captureUser.franchisee || null,
                imageUrls: images,
                googlePlaceId: selectedPlace?.place_id,
                companyName: selectedPlace?.name,
                address: addressData,
                websiteUrl: selectedPlace?.website,
                leadId: existingRecord?.id,
                status: initialStatus,
                outcome: {
                    type: outcomeData.type,
                    details: outcomeData.details,
                },
                discoveryData: scoredDiscoveryData,
                scheduledDate: discoveryForm.getValues().scheduledDate?.toISOString(),
                scheduledTime: discoveryForm.getValues().scheduledTime,
                capturedTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });

            const discoveryAnswers = Object.entries(scoredDiscoveryData)
                .map(([key, value]) => {
                    if (!value || (Array.isArray(value) && value.length === 0)) return null;
                    const formattedKey = key.replace(/([A-Z])/g, ' $1').replace(/^./, (str) => str.toUpperCase());
                    const formattedValue = Array.isArray(value) ? value.join(', ') : String(value);
                    return `${formattedKey}: ${formattedValue}`;
                })
                .filter(Boolean)
                .join('\n');

            const nsPayload = {
                capturedBy: captureUser.displayName || 'Unknown User',
                outcome: outcomeData.type,
                companyName: selectedPlace?.name || 'Unknown Company',
                discoveryAnswers,
            };

            const nsResult = await sendVisitNoteToNetSuite(nsPayload);

            if (nsResult.success) {
                toast({ title: 'Success', description: 'Visit note submitted and synced with NetSuite. A notification will be sent to the Teams channel.' });
            } else {
                toast({
                    title: 'Partial Success',
                    description: `Visit note saved, but failed to sync with NetSuite. A Teams notification will still be sent. Error: ${nsResult.message}`,
                    variant: 'destructive',
                });
            }
            
            resetState();
        } catch (error) {
          console.error('Failed to submit visit note:', error);
          toast({ variant: 'destructive', title: 'Submission Failed', description: 'Could not save your visit note. This may be due to network issues or file size.' });
        } finally {
          setIsSubmitting(false);
        }
      };

    const validateProgression = async (targetStepNum: number, overrideOutcome?: { type: string; details: Record<string, any> }) => {
        // Validation for moving from Step 2 (Discovery) to Step 3 (Capture)
        if (targetStepNum === 3 && userProfile?.activeRole === 'Dashback') {
            const lostPropertyProcess = discoveryForm.getValues('lostPropertyProcess');
            if (!lostPropertyProcess) {
                toast({ 
                    variant: 'destructive', 
                    title: 'Process Required', 
                    description: 'Please select how you handle lost property returns before proceeding.' 
                });
                return false;
            }
        }

        // Allow free movement for other steps below 4 (except the Dashback validation above)
        if (targetStepNum <= 4) return true;

        const currentOutcome = overrideOutcome || outcomeData;

        // Step 4 -> Beyond (Validation Point)
        if (targetStepNum > 4) {
            if (!currentOutcome) {
                toast({ variant: 'destructive', title: 'Outcome Required', description: 'Please select an outcome to proceed.' });
                return false;
            }

            const type = currentOutcome.type;

            if (type === 'Qualified - Set Appointment') {
                const values = discoveryForm.getValues();
                const isPersonEmailValid = isValidRealEmail(values.personSpokenWithEmail);
                const isDecisionEmailValid = isValidRealEmail(values.decisionMakerEmail);
                
                const isPersonComplete = !!(values.personSpokenWithName?.trim() && values.personSpokenWithPhone?.trim() && values.personSpokenWithEmail?.trim() && isPersonEmailValid);
                const isDecisionComplete = !!(values.decisionMakerName?.trim() && values.decisionMakerPhone?.trim() && values.decisionMakerEmail?.trim() && isDecisionEmailValid);

                if ((!isPersonComplete && !isDecisionComplete) || !values.scheduledDate || !values.scheduledTime?.trim()) {
                    let errorMsg = 'Please complete mandatory details.';
                    
                    if (!values.scheduledDate || !values.scheduledTime?.trim()) {
                        errorMsg = 'Schedule date and time are mandatory.';
                    } else if (!isPersonComplete && !isDecisionComplete) {
                        errorMsg = 'Contact details (Name, Phone, and valid Email) are required for either the "Person Spoken With" or the "Decision Maker".';
                    }

                    toast({ variant: 'destructive', title: 'Details Required', description: errorMsg });
                    return false;
                }

                if (userProfile?.activeRole === 'Dashback') {
                    if (!values.lostPropertyProcess) {
                        toast({ variant: 'destructive', title: 'Process Required', description: 'Please go back to Step 2 and select how you handle lost property returns.' });
                        return false;
                    }
                } else {
                    // Pathway validation
                    const pathwayId = values.managementPathway;
                    if (!pathwayId) {
                        toast({ variant: 'destructive', title: 'Pathway Required', description: 'Please go back to Step 2 and select a discovery pathway.' });
                        return false;
                    }
                    const pathway = PATHWAYS.find(p => p.id === pathwayId);
                    const allQuestionsAnswered = pathway?.questions.every(q => !!values.pathwayNotes?.[q.id]?.trim());
                    if (!allQuestionsAnswered) {
                        toast({ variant: 'destructive', title: 'Pathway Incomplete', description: 'Please ensure all questions for the selected pathway are answered in Step 2.' });
                        return false;
                    }
                }
            }

            if (type === 'Qualified - Call Back/Send Info') {
                const values = discoveryForm.getValues();
                const isPersonEmailValid = isValidRealEmail(values.personSpokenWithEmail);
                const isDecisionEmailValid = isValidRealEmail(values.decisionMakerEmail);
                
                const isPersonComplete = !!(values.personSpokenWithName?.trim() && values.personSpokenWithPhone?.trim() && values.personSpokenWithEmail?.trim() && isPersonEmailValid);
                const isDecisionComplete = !!(values.decisionMakerName?.trim() && values.decisionMakerPhone?.trim() && values.decisionMakerEmail?.trim() && isDecisionEmailValid);

                if (!isPersonComplete && !isDecisionComplete) {
                    toast({ 
                        variant: 'destructive', 
                        title: 'Contact Details Required', 
                        description: 'Please complete contact details for either the "Person Spoken With" or the "Decision Maker" (Name, Phone, and valid Email).' 
                    });
                    return false;
                }

                if (userProfile?.activeRole === 'Dashback') {
                    if (!values.lostPropertyProcess) {
                        toast({ variant: 'destructive', title: 'Process Required', description: 'Please go back to Step 2 and select how you handle lost property returns.' });
                        return false;
                    }
                } else {
                    // Pathway validation
                    const pathwayId = values.managementPathway;
                    if (!pathwayId) {
                        toast({ variant: 'destructive', title: 'Pathway Required', description: 'Please go back to Step 2 and select a discovery pathway.' });
                        return false;
                    }
                    const pathway = PATHWAYS.find(p => p.id === pathwayId);
                    const allQuestionsAnswered = pathway?.questions.every(q => !!values.pathwayNotes?.[q.id]?.trim());
                    if (!allQuestionsAnswered) {
                        toast({ variant: 'destructive', title: 'Pathway Incomplete', description: 'Please ensure all questions for the selected pathway are answered in Step 2.' });
                        return false;
                    }
                }
            }

            if (type === 'Unqualified Opportunity') {
                const currentNote = captureForm.getValues('content');
                if (!currentNote || currentNote.trim().length < 10) {
                    toast({ 
                        variant: 'destructive', 
                        title: 'Visit Note Required', 
                        description: 'Please provide more detail in the visit note (Step 3) for unqualified opportunities (minimum 10 characters).' 
                    });
                    return false;
                }
            }
        }

        return true;
    };

    const handleNextStep = async (manualOutcome?: { type: string; details: Record<string, any> }) => {
        const nextStepNum = currentStepNumber + 1;
        const isValid = await validateProgression(nextStepNum, manualOutcome);
        if (!isValid) return;

        if (manualOutcome) {
            setOutcomeData(manualOutcome);
        }

        switch(step) {
            case 'search': setStep('discovery'); break;
            case 'discovery': setStep('capture'); break;
            case 'capture': setStep('outcome'); break;
            case 'outcome': setStep('photos'); break;
            case 'photos': setStep('summary'); break;
            default: break;
        }
    }

    const handlePreviousStep = () => {
        switch(step) {
            case 'discovery': setStep('search'); break;
            case 'capture': setStep('discovery'); break;
            case 'outcome': setStep('capture'); break;
            case 'photos': setStep('outcome'); break;
            case 'summary': setStep('photos'); break;
            default: setStep('search'); break;
        }
    }

    const handleStepClick = async (stepNumber: number) => {
        // Always allow jumping between Steps 1, 2, 3, and 4
        if (stepNumber <= 4) {
            if (stepNumber === 1) setStep('search');
            else if (stepNumber === 2) setStep('discovery');
            else if (stepNumber === 3) setStep('capture');
            else if (stepNumber === 4) setStep('outcome');
            return;
        }

        // Jumping beyond Step 4 requires validation
        const canMove = await validateProgression(stepNumber);
        if (canMove) {
            if (stepNumber === 5) setStep('photos');
            else if (stepNumber === 6) setStep('summary');
        }
    };

    if (isLoadingNote || !isLoaded) {
        return <FullScreenLoader />;
    }

    if (isFranchisee) {
        return <AccessDenied />;
    }

    return (
        <React.Fragment>
            <FormProvider {...discoveryForm}>
                <div className="flex flex-col gap-6 hide-scrollbar max-w-2xl mx-auto w-full">
                    <header>
                        <h1 className="text-3xl font-bold tracking-tight">Capture Visit</h1>
                        <p className="text-muted-foreground">Log your field sales visits and interactions.</p>
                    </header>
                    
                    {hasDraft && (
                        <Alert className="bg-primary/10 border-primary/20">
                            <RotateCcw className="h-4 w-4" />
                            <AlertTitle>Draft Detected</AlertTitle>
                            <AlertDescription className="flex items-center justify-between">
                                You have an unsaved visit note. Would you like to restore it?
                                <div className="flex gap-2">
                                    <Button variant="outline" size="sm" onClick={clearDraft}>Discard</Button>
                                    <Button size="sm" onClick={handleRestoreDraft}>Restore</Button>
                                </div>
                            </AlertDescription>
                        </Alert>
                    )}

                    <div className="my-4">
                        <ResponsiveProgress currentStep={currentStepNumber} totalSteps={TOTAL_STEPS} labels={stepLabels} onStepClick={handleStepClick} />
                    </div>

                    <Card>
                        <CardHeader>
                            <div className="flex items-center gap-4">
                                {(step !== 'search' && step !== 'camera') && (
                                    <Button variant="ghost" size="icon" onClick={handlePreviousStep} className="shrink-0">
                                        <ChevronLeft />
                                    </Button>
                                )}
                                <div className="flex-grow">
                                    <CardTitle>{stepLabels[currentStepNumber - 1]}</CardTitle>
                                    <CardDescription>
                                        {step === 'search' ? 'Search for the business you visited, or capture a business card.' :
                                        step === 'discovery' ? 'Capture observable behaviour and decision context.' :
                                        step === 'capture' ? 'Record the details of your visit.' :
                                        step === 'outcome' ? 'Choose the final outcome of your visit.' : 
                                        step === 'photos' ? 'Upload or capture evidence photos.' :
                                        'Review and submit.'}
                                    </CardDescription>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="p-6">
                            {step === 'search' ? (
                                <div className="py-4 space-y-4">
                                    {isAdminOrLeadGen && (
                                        <div className="space-y-2">
                                            <Label>Assign to Field Sales Rep*</Label>
                                            <Select onValueChange={setSelectedFieldSalesRep} value={selectedFieldSalesRep}>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Select a user..." />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {fieldSalesUsers.map(user => (
                                                        <SelectItem key={user.uid} value={user.uid}>
                                                            {user.displayName}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    )}
                                    <div className="space-y-2 relative">
                                        <div className="flex gap-2">
                                            <Input
                                                id="visit-note-search"
                                                ref={searchInputCallbackRef}
                                                placeholder="Start typing business name..."
                                                value={searchQuery}
                                                onChange={handleInputChange}
                                            />
                                            <Button type="button" variant="outline" size="icon" onClick={() => { setPreviousStep('search'); setStep('camera'); }}><Camera className="h-4 w-4" /></Button>
                                            <Label htmlFor="image-upload" className={cn(buttonVariants({ variant: "outline", size: "icon" }), "cursor-pointer")}>
                                                <Upload className="h-4 w-4" />
                                                <span className="sr-only">Upload images</span>
                                            </Label>
                                            <Input id="image-upload" type="file" className="sr-only" accept="image/*" multiple onChange={handleImageUpload} />
                                        </div>
                                    </div>

                                    {isCheckingExistence && (
                                        <div className="flex items-center gap-2 text-sm text-muted-foreground animate-pulse px-1">
                                            <Search className="h-3 w-3" /> Checking system for existing record...
                                        </div>
                                    )}

                                    {existingRecord && (
                                        <Alert 
                                            variant={existingRecord.type === 'Signed Customer' ? "destructive" : "default"} 
                                            className={existingRecord.type === 'Signed Customer' 
                                                ? "bg-red-50 border-red-200 text-red-900" 
                                                : "bg-amber-50 border-amber-200 text-amber-900"}
                                        >
                                            {existingRecord.type === 'Signed Customer' ? (
                                                <XCircle className="h-4 w-4 text-red-600" />
                                            ) : (
                                                <AlertCircle className="h-4 w-4 text-amber-600" />
                                            )}
                                            <AlertTitle className={existingRecord.type === 'Signed Customer' ? "text-red-800 font-bold" : "text-amber-800 font-bold"}>
                                                {existingRecord.type === 'Signed Customer' ? '⚠️ Visit Blocked' : '⚠️ Company Already Exists'}
                                            </AlertTitle>
                                            <AlertDescription className={existingRecord.type === 'Signed Customer' ? "text-red-700" : "text-amber-700"}>
                                                <strong>{existingRecord.companyName}</strong> is already a <strong>Signed Customer</strong>. 
                                                {existingRecord.type === 'Signed Customer' 
                                                    ? " You cannot enter new visit notes for existing signed customers."
                                                    : " Proceeding will link this visit note to the existing lead record."}
                                            </AlertDescription>
                                        </Alert>
                                    )}

                                    { (selectedPlace || images.length > 0) && (
                                        <div className="space-y-6 pt-4">
                                            {selectedPlace && (
                                                <div className="p-3 border rounded-md bg-secondary/50 text-sm">
                                                    <p className="font-semibold">{selectedPlace.name}</p>
                                                    <p className="text-muted-foreground">{selectedPlace.formatted_address}</p>
                                                </div>
                                            )}
                                            
                                            {images.length > 0 && (
                                                <div className="space-y-2">
                                                    <Label>Captured Images</Label>
                                                    <div className="flex gap-2 flex-wrap">
                                                        {images.map((img, index) => (
                                                            <div key={index} className="relative cursor-pointer group" onClick={() => window.open(img, '_blank')}>
                                                                <Image src={img} alt={`Captured image ${index + 1}`} width={100} height={60} className="rounded-md border object-cover transition-opacity group-hover:opacity-80" />
                                                                <Button 
                                                                variant="destructive" 
                                                                size="icon" 
                                                                className="absolute -top-1 -right-1 h-5 w-5" 
                                                                onClick={(e) => { e.stopPropagation(); handleDeleteImage(index); }}
                                                                >
                                                                <X className="h-3 w-3" />
                                                                </Button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <FormField
                                                control={discoveryForm.control}
                                                name="businessType"
                                                render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Business Type</FormLabel>
                                                    <FormControl>
                                                    <RadioGroup onValueChange={field.onChange} defaultValue={field.value} className="flex gap-4">
                                                        <FormItem className="flex items-center space-x-2"><FormControl><RadioGroupItem value="Retail" /></FormControl><FormLabel className="font-normal">Retail</FormLabel></FormItem>
                                                        <FormItem className="flex items-center space-x-2"><FormControl><RadioGroupItem value="B2B" /></FormControl><FormLabel className="font-normal">B2B</FormLabel></FormItem>
                                                    </RadioGroup>
                                                    </FormControl>
                                                </FormItem>
                                                )}
                                            />
                                            
                                            <Card>
                                                <CardHeader><CardTitle>Person Spoken With</CardTitle></CardHeader>
                                                <CardContent className="space-y-4">
                                                    <FormField control={discoveryForm.control} name="personSpokenWithName" render={({ field }) => (<FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="Jane Doe" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="personSpokenWithTitle" render={({ field }) => (<FormItem><FormLabel>Job Title</FormLabel><FormControl><Input placeholder="Manager" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="personSpokenWithEmail" render={({ field }) => (<FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="jane@example.com" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="personSpokenWithPhone" render={({ field }) => (<FormItem><FormLabel>Phone</FormLabel><FormControl><Input type="tel" placeholder="0400 123 456" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="personSpokenWithTags" render={({ field }) => (
                                                        <FormItem>
                                                            <FormLabel>Role</FormLabel>
                                                            <MultiSelectCombobox options={contactTagOptions} selected={field.value || []} onSelectedChange={field.onChange} placeholder="Select roles..." />
                                                            <FormMessage />
                                                        </FormItem>
                                                    )} />
                                                </CardContent>
                                            </Card>

                                            <Card>
                                                <CardHeader><CardTitle>Decision Maker Details</CardTitle><CardDescription>Optional: Add their details if you have them.</CardDescription></CardHeader>
                                                <CardContent className="space-y-4">
                                                    <FormField control={discoveryForm.control} name="decisionMakerName" render={({ field }) => (<FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="John Smith" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="decisionMakerTitle" render={({ field }) => (<FormItem><FormLabel>Job Title</FormLabel><FormControl><Input placeholder="Owner" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="decisionMakerEmail" render={({ field }) => (<FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="john@example.com" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                    <FormField control={discoveryForm.control} name="decisionMakerPhone" render={({ field }) => (<FormItem><FormLabel>Phone</FormLabel><FormControl><Input type="tel" placeholder="0411 987 654" {...field} /></FormControl><FormMessage /></FormItem>)} />
                                                </CardContent>
                                            </Card>
                                        </div>
                                    )}
                                    <div className="flex justify-end pt-4">
                                        <Button 
                                            onClick={() => handleNextStep()} 
                                            disabled={existingRecord?.type === 'Signed Customer'}
                                        >
                                            Next
                                        </Button>
                                    </div>
                                </div>
                            ) : step === 'discovery' ? (
                                <FieldDiscoveryStep onNext={() => handleNextStep()} onBack={handlePreviousStep} />
                            ) : step === 'capture' ? (
                                <FormProvider {...captureForm}>
                                    <div id="step-capture-visit-form" className="space-y-4">
                                        <FormField
                                        control={captureForm.control}
                                        name="content"
                                        render={({ field }) => (
                                            <FormItem>
                                            <FormControl>
                                                <div className="relative">
                                                    <Textarea placeholder="Why is this a good lead? What are their pain points? e.g. 'Interested in a free trial for express parcel delivery. Currently using AusPost but unhappy with drop-offs.'" {...field} rows={10} />
                                                    <div className="absolute bottom-2 right-2 flex gap-1">
                                                        <Button type="button" variant="ghost" size="icon" onClick={handleToggleListening}>
                                                            {isListening ? <MicOff className="text-destructive animate-pulse" /> : <Mic />}
                                                            <span className="sr-only">{isListening ? 'Stop' : 'Start'} listening</span>
                                                        </Button>
                                                    </div>
                                                </div>
                                            </FormControl>
                                            <FormMessage />
                                            </FormItem>
                                        )}
                                        />
                                        <div className="flex justify-between">
                                            <Button type="button" variant="outline" onClick={handlePreviousStep}>Back</Button>
                                            <Button type="button" onClick={() => handleNextStep()}>Next</Button>
                                        </div>
                                    </div>
                                </FormProvider>
                            ) : step === 'outcome' ? (
                                isFranchisee ? (
                                    <div className="space-y-6">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div
                                                onClick={() => setSelectedFranchiseeOutcome('Qualified - Set Appointment')}
                                                className={cn(
                                                    "cursor-pointer rounded-xl border-2 p-5 transition-all duration-200 flex flex-col justify-between space-y-3 bg-card hover:shadow-md",
                                                    selectedFranchiseeOutcome === 'Qualified - Set Appointment'
                                                        ? "border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-sm ring-1 ring-emerald-600"
                                                        : "border-border hover:border-emerald-300"
                                                )}
                                            >
                                                <div className="flex items-start justify-between">
                                                    <div className="flex items-center gap-3">
                                                        <div className={cn(
                                                            "p-2.5 rounded-lg",
                                                            selectedFranchiseeOutcome === 'Qualified - Set Appointment'
                                                                ? "bg-emerald-600 text-white"
                                                                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                                        )}>
                                                            <CalendarIcon className="h-5 w-5" />
                                                        </div>
                                                        <div>
                                                            <h3 className="font-semibold text-base">Qualified - Set Appointment</h3>
                                                            <p className="text-xs text-muted-foreground mt-0.5">Schedule a meeting with date & time</p>
                                                        </div>
                                                    </div>
                                                    {selectedFranchiseeOutcome === 'Qualified - Set Appointment' && (
                                                        <div className="h-5 w-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                                            <Check className="h-3 w-3 stroke-[3]" />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div
                                                onClick={() => setSelectedFranchiseeOutcome('Qualified - Call Back/Send Info')}
                                                className={cn(
                                                    "cursor-pointer rounded-xl border-2 p-5 transition-all duration-200 flex flex-col justify-between space-y-3 bg-card hover:shadow-md",
                                                    selectedFranchiseeOutcome === 'Qualified - Call Back/Send Info'
                                                        ? "border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-sm ring-1 ring-emerald-600"
                                                        : "border-border hover:border-emerald-300"
                                                )}
                                            >
                                                <div className="flex items-start justify-between">
                                                    <div className="flex items-center gap-3">
                                                        <div className={cn(
                                                            "p-2.5 rounded-lg",
                                                            selectedFranchiseeOutcome === 'Qualified - Call Back/Send Info'
                                                                ? "bg-emerald-600 text-white"
                                                                : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                                        )}>
                                                            <Mail className="h-5 w-5" />
                                                        </div>
                                                        <div>
                                                            <h3 className="font-semibold text-base">Qualified - Call Back/Send Info</h3>
                                                            <p className="text-xs text-muted-foreground mt-0.5">Follow up call or information packet</p>
                                                        </div>
                                                    </div>
                                                    {selectedFranchiseeOutcome === 'Qualified - Call Back/Send Info' && (
                                                        <div className="h-5 w-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                                            <Check className="h-3 w-3 stroke-[3]" />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {selectedFranchiseeOutcome === 'Qualified - Set Appointment' && (
                                            <div className="space-y-4 pt-2 border-t">
                                                <MandatoryFieldsForOutcome hideSchedule={false} />
                                                <Button 
                                                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-2.5" 
                                                    onClick={() => {
                                                        const details: Record<string, any> = {};
                                                        if (userProfile?.linkedSalesRep) {
                                                            details.salesRep = userProfile.linkedSalesRep;
                                                        }
                                                        handleNextStep({ type: 'Qualified - Set Appointment', details });
                                                    }}>
                                                    Confirm Appointment & Next
                                                </Button>
                                            </div>
                                        )}

                                        {selectedFranchiseeOutcome === 'Qualified - Call Back/Send Info' && (
                                            <div className="space-y-4 pt-2 border-t">
                                                <MandatoryFieldsForOutcome hideSchedule={true} />
                                                <Button 
                                                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-2.5" 
                                                    onClick={() => handleNextStep({ type: 'Qualified - Call Back/Send Info', details: {} })}>
                                                    Confirm & Next
                                                </Button>
                                            </div>
                                        )}

                                        <div className="flex justify-start pt-2">
                                            <Button type="button" variant="outline" onClick={handlePreviousStep}>Back</Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        {!isNoOpportunity && (
                                            <Accordion type="single" collapsible className="w-full">
                                                <AccordionItem value="item-1">
                                                    <AccordionTrigger>Qualified - Set Appointment</AccordionTrigger>
                                                    <AccordionContent className="space-y-4 pt-2">
                                                        <MandatoryFieldsForOutcome />
                                                        <Button 
                                                            className="w-full bg-green-600 hover:bg-green-700" 
                                                            onClick={() => {
                                                                const details: Record<string, any> = {};
                                                                if (userProfile?.linkedSalesRep) {
                                                                    details.salesRep = userProfile.linkedSalesRep;
                                                                }
                                                                handleNextStep({ type: 'Qualified - Set Appointment', details });
                                                            }}>
                                                            Confirm & Next
                                                        </Button>
                                                    </AccordionContent>
                                                </AccordionItem>
                                            </Accordion>
                                        )}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
                                            {!isNoOpportunity && (
                                                <>
                                                    <Button 
                                                        className="w-full bg-[#dcfce7] hover:bg-[#bbf7d0] text-[#166534] border-[#86efac]" 
                                                        variant="outline"
                                                        onClick={() => handleNextStep({ type: 'Qualified - Call Back/Send Info', details: {} })}
                                                    >
                                                        <Mail className="mr-2 h-4 w-4" />
                                                        Qualified - Call Back/Send Info
                                                    </Button>
                                                    
                                                    {userProfile?.activeRole !== 'Dashback' && (
                                                        <>
                                                            <Button className="w-full bg-indigo-600 hover:bg-indigo-700 text-white" onClick={() => handleNextStep({ type: 'Upsell', details: {} })}>
                                                                <TrendingUp className="mr-2 h-4 w-4" />
                                                                Upsell
                                                            </Button>
                                                            <Button className="w-full bg-amber-500 hover:bg-amber-600" onClick={() => handleNextStep({ type: 'Unqualified Opportunity', details: {} })}>
                                                                Unqualified Opportunity
                                                            </Button>
                                                        </>
                                                    )}
                                                </>
                                            )}

                                            <Button id="step-no-access-outcome" className="w-full bg-gray-600 hover:bg-gray-700 text-white" onClick={() => handleNextStep({ type: 'Prospect - No Access/No Contact', details: {} })}>
                                                <XCircle className="mr-2 h-4 w-4" />
                                                Prospect - No Access/No Contact
                                            </Button>
                                            <Button className="w-full bg-gray-600 hover:bg-gray-700 text-white" onClick={() => handleNextStep({ type: 'Not Interested', details: {} })}>
                                                Not Interested
                                            </Button>
                                            
                                            {(userProfile?.activeRole !== 'Dashback' || isNoOpportunity) && (
                                                <Button className="w-full bg-slate-600 hover:bg-slate-700 text-white" onClick={() => handleNextStep({ type: 'Empty / Closed', details: {} })}>
                                                    Empty / Closed
                                                </Button>
                                            )}
                                        </div>
                                        <div className="flex justify-start pt-4">
                                            <Button type="button" variant="outline" onClick={handlePreviousStep}>Back</Button>
                                        </div>
                                    </div>
                                )
                            ) : step === 'photos' ? (
                                <div className="space-y-6">
                                    <div className="flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-lg bg-muted/30 gap-4">
                                        <div className="flex gap-4">
                                            <Button type="button" size="lg" onClick={() => { setPreviousStep('photos'); setStep('camera'); }}>
                                                <Camera className="mr-2 h-5 w-5" />
                                                Take Photo
                                            </Button>
                                            <Label htmlFor="image-upload-photos" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "cursor-pointer")}>
                                                <Upload className="mr-2 h-5 w-5" />
                                                Upload Files
                                            </Label>
                                            <Input id="image-upload-photos" type="file" className="sr-only" accept="image/*" multiple onChange={handleImageUpload} />
                                        </div>
                                        <p className="text-sm text-muted-foreground">Capture business cards, shipping labels, or store fronts.</p>
                                    </div>

                                    {images.length > 0 && (
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                                            {images.map((img, index) => (
                                                <div key={index} className="relative aspect-video rounded-md overflow-hidden border shadow-sm group">
                                                    <Image src={img} alt={`Captured ${index}`} fill className="object-cover" />
                                                    <Button 
                                                        variant="destructive" 
                                                        size="icon" 
                                                        className="absolute top-1 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity" 
                                                        onClick={() => handleDeleteImage(index)}
                                                    >
                                                        <X className="h-3 w-3" />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="flex justify-between pt-4 border-t">
                                        <Button type="button" variant="outline" onClick={handlePreviousStep}>Back</Button>
                                        <Button type="button" onClick={() => handleNextStep()}>Review & Summary</Button>
                                    </div>
                                </div>
                            ) : step === 'camera' ? (
                                <div className="space-y-4">
                                    <div className="relative overflow-hidden rounded-md bg-black">
                                        <video ref={videoRef} className="w-full aspect-video" autoPlay playsInline muted />
                                    </div>
                                    {hasCameraPermission === false && (
                                        <Alert variant="destructive">
                                            <AlertTitle>Camera Access Required</AlertTitle>
                                            <AlertDescription>Please allow camera access in your browser settings.</AlertDescription>
                                        </Alert>
                                    )}
                                    <div className="flex gap-2">
                                        <Button onClick={handleCaptureImage} className="w-full" disabled={!hasCameraPermission}>
                                            <CircleDot className="mr-2 h-4 w-4" /> Capture Photo
                                        </Button>
                                        <Button variant="outline" onClick={() => setStep(previousStep)}>Cancel</Button>
                                    </div>
                                </div>
                            ) : (
                                <SummaryStep
                                    discoveryData={discoveryForm.getValues()}
                                    onSubmit={handleFinalSubmit}
                                    onBack={handlePreviousStep}
                                    isSubmitting={isSubmitting}
                                />
                            )}
                        </CardContent>
                    </Card>
                </div>
            </FormProvider>
            <canvas ref={canvasRef} style={{ display: 'none' }} />
        </React.Fragment>
    );
}

export default function CaptureVisitPage() {
    return (
        <React.Suspense fallback={<FullScreenLoader />}>
            <CaptureVisitContent />
        </React.Suspense>
    );
}