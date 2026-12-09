'use client';

import { useEffect, useState, useRef, Fragment, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useForm, FormProvider, useFormContext } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getLeadFromFirebase, updateLeadDiscoveryData, addContactToLead, updateContactInLead, logActivity, updateLeadAvatar, updateLeadStatus, updateLeadDetails, getCompaniesFromFirebase, bulkMoveLeadsToBucket, ensureLeadFranchiseeId } from '@/services/firebase';
import type { Lead, DiscoveryData, Contact, LeadStatus, Address, Note } from '@/lib/types';
import Link from 'next/link';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Building, User, Phone, Mail, Sparkles, Calendar, ClipboardEdit, PhoneCall, Star, Briefcase, MapPin, Globe, Tag, Route, Check, MoreVertical, History, ExternalLink, Move, Mic, MicOff, Bot, ThumbsUp, ThumbsDown, CheckSquare, List, StickyNote } from 'lucide-react';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { PostCallOutcomeDialog } from '@/components/post-call-outcome-dialog';
import { LogNoteDialog } from '@/components/log-note-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { cn, isScfAcceptedForLead } from '@/lib/utils';
import React from 'react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { RevisitDialog } from '@/components/revisit-dialog';
import { ScheduleAppointmentDialog } from '@/components/schedule-appointment-dialog';
import { useAuth } from '@/hooks/use-auth';
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogHeader } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { CheckinAnalysis } from '@/ai/flows/analyze-checkin-flow';
import { invokeAiFlow } from '@/lib/ai-client';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { calculateScoreAndRouting } from '@/lib/discovery-scoring';
import { ServiceSelectionDialog } from '@/components/service-selection-dialog';
import { LocalMileAccessDialog } from '@/components/localmile-access-dialog';
import { ShipMateAccessDialog } from '@/components/shipmate-access-dialog';
import { initiateLocalMileTrial, initiateMPProductsTrial } from '@/services/netsuite-localmile-proxy';


const discoverySchema = z.object({
  discoverySignals: z.array(z.string()).optional(),
  inconvenience: z.enum(['Very inconvenient', 'Somewhat inconvenient', 'Not a big issue']).optional(),
  occurrence: z.enum(['Daily', 'Weekly', 'Ad-hoc']).optional(),
  recurring: z.enum(['Yes - predictable', 'Sometimes', 'One-off']).optional(),
});


const newContactSchema = z.object({
    firstName: z.string().min(1, "First name is required."),
    lastName: z.string().min(1, "Last name is required."),
    title: z.string().min(1, "Title is required."),
    email: z.string().email("A valid email is required."),
    phone: z.string().min(1, "Phone number is required."),
});

const TOTAL_STEPS = 4;
const stepLabels = ["Company", "Contact", "Field Discovery", "Finish"];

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

export default function UnifiedCheckinPage() {
    const [lead, setLead] = useState<Lead | null>(null);
    const [loading, setLoading] = useState(true);

    const ensureFranchiseeIdField = async () => {
        if (lead && !lead.franchisee_id && lead.franchisee && lead.franchisee !== 'Unassigned') {
            const fId = await ensureLeadFranchiseeId(lead.id, lead.franchisee);
            if (fId) {
                setLead(prev => prev ? { ...prev, franchisee_id: fId } : null);
                lead.franchisee_id = fId;
            }
        }
    };
    const [currentStep, setCurrentStep] = useState(1);
    const [isSaving, setIsSaving] = useState(false);
    
    // Voice check-in states
    const [isRecording, setIsRecording] = useState(false);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [analysisResult, setAnalysisResult] = useState<CheckinAnalysis | null>(null);
    const [hasMicPermission, setHasMicPermission] = useState<boolean | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);
    
    // Dialog states
    const [isLogOutcomeOpen, setIsLogOutcomeOpen] = useState(false);
    const [isLogNoteOpen, setIsLogNoteOpen] = useState(false);
    const [isRevisitDialogOpen, setIsRevisitDialogOpen] = useState(false);
    const [isScheduleAppointmentOpen, setIsScheduleAppointmentOpen] = useState(false);
    const [isMoveToOutboundOpen, setIsMoveToOutboundOpen] = useState(false);
    const [isMoving, setIsMoving] = useState(false);
    const [isServiceSelectionOpen, setIsServiceSelectionOpen] = useState(false);
    const [serviceSelectionMode, setServiceSelectionMode] = useState<'Free Trial' | 'Signup'>('Signup');
    const [isLocalMileDialogOpen, setIsLocalMileDialogOpen] = useState(false);
    const [isShipMateDialogOpen, setIsShipMateDialogOpen] = useState(false);


    // Contact states
    const [isAddingContact, setIsAddingContact] = useState(false);
    const [contacts, setContacts] = useState<Contact[]>([]);

    // Nearby customers
    const [isNearbyCustomersOpen, setIsNearbyCustomersOpen] = useState(false);
    const [nearbyCustomers, setNearbyCompanies] = useState<Lead[]>([]);
    const [allCompanies, setAllCompanies] = useState<Lead[]>([]);
    
    const { userProfile } = useAuth();
    const params = useParams();
    const router = useRouter();
    const { toast } = useToast();

    const leadId = params.leadId as string;

    const methods = useForm<Partial<z.infer<typeof discoverySchema>>>({
        resolver: zodResolver(discoverySchema.partial()),
    });
    
    const newContactForm = useForm<z.infer<typeof newContactSchema>>({
        resolver: zodResolver(newContactSchema),
        defaultValues: { firstName: '', lastName: '', title: '', email: '', phone: '' }
    });
    
    const populateFormFromAnalysis = useCallback((result: CheckinAnalysis) => {
        methods.reset(result.discoveryData);
    }, [methods]);
    
    useEffect(() => {
        if (analysisResult) {
            populateFormFromAnalysis(analysisResult);
        }
    }, [analysisResult, populateFormFromAnalysis]);


    useEffect(() => {
        const fetchInitialData = async () => {
            if (!leadId) {
                router.push('/field-sales');
                return;
            }
            try {
                const [leadData, companiesData] = await Promise.all([
                    getLeadFromFirebase(leadId, true),
                    getCompaniesFromFirebase()
                ]);

                if (leadData) {
                    setLead(leadData);
                    setContacts(leadData.contacts || []);
                    if (leadData.discoveryData) {
                        methods.reset(leadData.discoveryData);
                    }
                    await logActivity(leadId, { type: 'Update', notes: 'Checked in at location via map.' });
                } else {
                    toast({ variant: 'destructive', title: 'Error', description: 'Lead not found.' });
                    router.push('/field-sales');
                }
                setAllCompanies(companiesData);
            } catch (error) {
                console.error(error);
                toast({ variant: 'destructive', title: 'Error', description: 'Failed to load lead data.' });
            } finally {
                setLoading(false);
            }
        };
        
        const getMicPermission = async () => {
            try {
                await navigator.mediaDevices.getUserMedia({ audio: true });
                setHasMicPermission(true);
            } catch (error) {
                console.error("Microphone permission denied:", error);
                setHasMicPermission(false);
                toast({ variant: 'destructive', title: 'Microphone Required', description: 'Please enable microphone access to use the voice feature.' });
            }
        };

        getMicPermission();
        fetchInitialData();
    }, [leadId, router, toast, methods]);
    

    const handleSaveAndNext = async () => {
        setIsSaving(true);
        const formValues = methods.getValues();

        try {
            if(lead?.id) {
                const discoveryData = calculateScoreAndRouting(formValues);
                await updateLeadDiscoveryData(lead.id, discoveryData);
                setLead(prev => prev ? { ...prev, discoveryData } : null);
            }
            if (currentStep === 3) {
                 await logActivity(lead!.id, { type: 'Update', notes: 'Manual check-in discovery form was completed.' });
            }
            setCurrentStep(prev => prev + 1);
        } catch (error) {
             toast({ variant: "destructive", title: "Save Error", description: "Could not save progress." });
        } finally {
            setIsSaving(false);
        }
    };
    
    // Voice Check-in Functions
    const startRecording = async () => {
        if (!hasMicPermission) {
            toast({ variant: 'destructive', title: 'Microphone Required', description: 'Please enable microphone permissions.' });
            return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorderRef.current = new MediaRecorder(stream);
        audioChunksRef.current = [];

        mediaRecorderRef.current.ondataavailable = (event) => {
            audioChunksRef.current.push(event.data);
        };

        mediaRecorderRef.current.onstop = () => {
            const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
            const reader = new FileReader();
            reader.readAsDataURL(audioBlob);
            reader.onloadend = () => {
                const base64Audio = reader.result as string;
                handleAnalyze(base64Audio);
            };
        };

        mediaRecorderRef.current.start();
        setIsRecording(true);
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current) {
            mediaRecorderRef.current.stop();
            mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
            setIsRecording(false);
            setIsAnalyzing(true);
        }
    };
    
    const handleAnalyze = async (audioDataUri: string) => {
        if (!lead) return;
        setIsAnalyzing(true);
        try {
            const leadProfile = `Company: ${lead.companyName}, Industry: ${lead.industryCategory || 'N/A'}, Address: ${lead.address?.city || 'N/A'}`;
            const result = await invokeAiFlow<CheckinAnalysis>('analyzeCheckin', { leadId: lead.id, audioDataUri, leadProfile });
            setAnalysisResult(result);
            setLead(prev => prev ? { ...prev, discoveryData: result.discoveryData } : null);
            toast({ title: 'Analysis Complete', description: 'The form below has been populated with the AI analysis.' });
        } catch (error: any) {
            console.error("Analysis failed:", error);
            toast({ variant: 'destructive', title: 'Analysis Failed', description: error.message || 'Could not analyze the recording.' });
        } finally {
            setIsAnalyzing(false);
        }
    };


    const handleBack = () => setCurrentStep(prev => prev - 1);
    const handleStepClick = (step: number) => setCurrentStep(step);
    
    const handleMoveToOutbound = async () => {
        if (!lead) return;
        setIsMoving(true);
        
        const assignees = ['Lachlan Ball', 'Grant Leddy'];
        const assignee = assignees[Math.floor(Math.random() * assignees.length)];
    
        try {
            await bulkMoveLeadsToBucket({
                leadIds: [lead.id],
                fieldSales: false,
                assigneeDisplayName: assignee,
                activityNote: 'Moved to Outbound',
                author: userProfile?.displayName
            });
            
            await updateLeadStatus(lead.id, 'Priority Field Lead');
    
            toast({ title: "Success", description: `Lead moved to Outbound bucket and assigned to ${assignee}.` });
            router.push('/field-sales');
    
        } catch (error) {
            console.error("Failed to move lead to outbound:", error);
            toast({ variant: 'destructive', title: "Error", description: "Could not move lead." });
        } finally {
            setIsMoving(false);
            setIsMoveToOutboundOpen(false);
        }
    }
    
    const handleAddContact = async (values: z.infer<typeof newContactSchema>) => {
        if (!lead) return;
        setIsAddingContact(true);
        try {
            const firstName = values.firstName.trim();
            const lastName = values.lastName.trim();
            const fullName = `${firstName} ${lastName}`.trim();
            const payload = {
                ...values,
                firstName,
                lastName,
                name: fullName
            };
            const newContactId = await addContactToLead(lead.id, payload);
            const newContact: Contact = { ...payload, id: newContactId };
            setContacts(prev => [...prev, newContact]);
            newContactForm.reset();
            toast({ title: "Success", description: "New contact added." });
        } catch (error) {
            toast({ variant: "destructive", title: "Error", description: "Failed to add contact." });
        } finally {
            setIsAddingContact(false);
        }
    };
    
    const handleNoteLogged = (newNote: Note) => {
        setLead(prev => prev ? { ...prev, notes: [newNote, ...(prev.notes || [])] } : null);
        setIsLogNoteOpen(false);
    };

    const handleRevisitScheduled = () => {
        setIsRevisitDialogOpen(false);
        router.push('/field-sales');
    };
    
    const handleFindNearbyCustomers = () => {
        if (!lead?.latitude || !lead.longitude || !window.google?.maps?.geometry) {
            toast({ variant: 'destructive', title: 'Location Missing', description: 'Lead has no coordinates.' });
            return;
        }
        const leadLatLng = new window.google.maps.LatLng(lead.latitude, lead.longitude);
        const nearby = allCompanies.filter(company => {
            if (!company.latitude || !company.longitude) return false;
            const companyLatLng = new window.google.maps.LatLng(company.latitude, company.longitude);
            return window.google.maps.geometry.spherical.computeDistanceBetween(leadLatLng, companyLatLng) <= 1000;
        });
        setNearbyCompanies(nearby);
        setIsNearbyCustomersOpen(true);
    };

    const handleLocalMileConfirm = async (serviceType: string, rate: number) => {
        try {
            const result = await initiateLocalMileTrial({ leadId: lead!.id, serviceType, rate, accountManagerName: lead?.accountManagerAssigned });
            if (result.success) {
              toast({ title: 'Success', description: 'LocalMile trial initiated.' });
              const regPmpoRate = result.localmilePMPORate !== undefined 
                ? (parseFloat(String(result.localmilePMPORate)) || rate)
                : rate;
              const updates: any = { 
                status: 'LocalMile Opportunity', 
                serviceType, 
                rate,
                pmpoRate: regPmpoRate,
                ...(result.services ? { services: result.services } : {}),
                ...(result.localmilePMPOInternalID ? { localmilePMPOInternalID: String(result.localmilePMPOInternalID) } : {}),
                ...(result.localmileTrialInternalID ? { localmileTrialInternalID: String(result.localmileTrialInternalID) } : {}),
                ...(result.localmilePMPORate !== undefined ? { localmilePMPORate: regPmpoRate } : {})
              };
              await updateLeadDetails(lead!.id, lead!, updates);
              setLead(prev => prev ? { ...prev, ...updates } : null);
            } else {
              toast({ variant: 'destructive', title: 'Error', description: result.message });
              throw new Error(result.message);
            }
        } catch (error: any) {
            // Fallback to local Firestore save if NetSuite fails
            await updateLeadDetails(lead!.id, lead!, { status: 'LocalMile Opportunity', serviceType, rate });
            setLead(prev => prev ? { ...prev, status: 'LocalMile Opportunity', serviceType, rate } : null);
            toast({ 
                variant: 'destructive', 
                title: 'NetSuite Sync Failed', 
                description: `Pricing saved locally. Please contact Ankith Ravindran for manual clean-up routines. Error: ${error.message}` 
            });
            throw error;
        }
    };

    const handleShipMateConfirm = async () => {
        const result = await initiateMPProductsTrial({ leadId: lead!.id, accountManagerName: lead?.accountManagerAssigned });
        if (result.success) {
          toast({ title: 'Success', description: 'ShipMate trial initiated.' });
          setLead(prev => prev ? { ...prev, status: 'Trialing ShipMate' } : null);
        } else {
          toast({ variant: 'destructive', title: 'Error', description: result.message });
          throw new Error(result.message);
        }
    };

    const renderStep = () => {
        const onNextAction = currentStep === 3 ? handleSaveAndNext : () => setCurrentStep(prev => prev + 1);

        const stepProps = {
            onNext: onNextAction,
            onBack: handleBack,
            isSaving: isSaving,
            onOpenLogOutcome: () => setIsLogOutcomeOpen(true),
            onOpenLogNote: () => setIsLogNoteOpen(true),
            onOpenRevisitDialog: () => setIsRevisitDialogOpen(true),
            onMoveToOutbound: () => setIsMoveToOutboundOpen(true)
        };
        switch (currentStep) {
            case 1: return <CompanyDetailsStep lead={lead!} onFindNearby={handleFindNearbyCustomers} {...stepProps} />;
            case 2: return <ContactDetailsStep contacts={contacts} onAddContact={handleAddContact} form={newContactForm} isAddingContact={isAddingContact} {...stepProps} />;
            case 3: return <FieldDiscoveryStep {...stepProps} />;
            case 4: return <FinishStep onBack={handleBack} lead={lead!} onOpenScheduleAppointment={() => setIsScheduleAppointmentOpen(true)} onOpenLogOutcome={() => setIsLogOutcomeOpen(true)} onOpenRevisitDialog={() => setIsRevisitDialogOpen(true)} onMoveToOutbound={() => setIsMoveToOutboundOpen(true)} onOpenServiceDialog={async (mode) => {
                await ensureFranchiseeIdField();
                setServiceSelectionMode(mode);
                setIsServiceSelectionOpen(true);
            }} onOpenLocalMileDialog={async () => {
                await ensureFranchiseeIdField();
                setIsLocalMileDialogOpen(true);
            }} onOpenShipMateDialog={async () => {
                await ensureFranchiseeIdField();
                setIsShipMateDialogOpen(true);
            }} />;
            default: return null;
        }
    };

    if (loading) {
        return <FullScreenLoader />;
    }

    if (!lead) {
        return <div className="flex h-screen w-full items-center justify-center"><p>Lead not found.</p></div>;
    }

    return (
        <FormProvider {...methods}>
            <div className="flex flex-col bg-background max-w-2xl mx-auto w-full h-svh">
                <div className='p-4'>
                    <header className="flex-shrink-0 flex items-center justify-between">
                        <Button variant="ghost" size="icon" onClick={() => router.back()}><ArrowLeft /></Button>
                        <div className="flex flex-col items-center">
                            <h1 className="text-lg font-bold">{lead.companyName}</h1>
                            <p className="text-sm text-muted-foreground">{lead.address?.city || ''}</p>
                        </div>
                        <div className="w-20 text-center"><div className="border border-border rounded-full px-2 py-1 text-xs">Step {currentStep}/{TOTAL_STEPS}</div></div>
                    </header>
                </div>
                
                <main className="flex-grow overflow-y-auto px-4 pb-4 space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Voice Check-in</CardTitle>
                            <CardDescription>Record your conversation and let AI fill out the form for you.</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col items-center justify-center text-center">
                           {hasMicPermission === false && (
                                <Alert variant="destructive">
                                    <AlertTitle>Microphone Access Required</AlertTitle>
                                    <AlertDescription>
                                        Please enable microphone permissions in your browser settings to use this feature.
                                    </AlertDescription>
                                </Alert>
                            )}
                            {isAnalyzing ? (
                                <div className="flex flex-col items-center gap-4">
                                    <Loader />
                                    <p>Analyzing... this may take a moment.</p>
                                </div>
                            ) : (
                                <Button
                                    size="lg"
                                    className={`h-20 w-20 rounded-full transition-all duration-300 ${isRecording ? 'bg-red-500 hover:bg-red-600 animate-pulse' : 'bg-primary'}`}
                                    onClick={isRecording ? stopRecording : startRecording}
                                    disabled={hasMicPermission === false}
                                >
                                    {isRecording ? <MicOff className="h-8 w-8" /> : <Mic className="h-8 w-8" />}
                                </Button>
                            )}
                            <p className="text-muted-foreground mt-4">{isRecording ? 'Recording...' : 'Tap to Record'}</p>
                        </CardContent>
                    </Card>

                    <div className="my-4 flex-shrink-0"><ResponsiveProgress currentStep={currentStep} totalSteps={TOTAL_STEPS} labels={stepLabels} onStepClick={handleStepClick} /></div>
                    {renderStep()}
                </main>
                 
                <PostCallOutcomeDialog isOpen={isLogOutcomeOpen} onClose={() => setIsLogOutcomeOpen(false)} lead={lead} onOutcomeLogged={() => { setIsLogOutcomeOpen(false); router.push('/field-sales'); }} />
                <LogNoteDialog lead={lead} onNoteLogged={handleNoteLogged} isOpen={isLogNoteOpen} onOpenChange={setIsLogNoteOpen} />
                {isRevisitDialogOpen && <RevisitDialog isOpen={isRevisitDialogOpen} onOpenChange={setIsRevisitDialogOpen} lead={lead} onRevisitScheduled={handleRevisitScheduled} />}
                {isScheduleAppointmentOpen && <ScheduleAppointmentDialog isOpen={isScheduleAppointmentOpen} onOpenChange={setIsScheduleAppointmentOpen} lead={lead} />}
                <NearbyCustomersDialog isOpen={isNearbyCustomersOpen} onOpenChange={setIsNearbyCustomersOpen} customers={nearbyCustomers} />
                 <AlertDialog open={isMoveToOutboundOpen} onOpenChange={setIsMoveToOutboundOpen}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Move Lead to Outbound?</AlertDialogTitle>
                            <AlertDialogDescription>
                                This will move the lead to the outbound bucket and randomly assign it to an available dialer. This action cannot be undone.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel disabled={isMoving}>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={handleMoveToOutbound} disabled={isMoving}>
                                {isMoving ? <Loader /> : 'Confirm & Move'}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <ServiceSelectionDialog
                    isOpen={isServiceSelectionOpen}
                    onOpenChange={setIsServiceSelectionOpen}
                    lead={lead}
                    mode={serviceSelectionMode}
                />
                <LocalMileAccessDialog
                    isOpen={isLocalMileDialogOpen}
                    onOpenChange={setIsLocalMileDialogOpen}
                    lead={lead}
                    onConfirm={handleLocalMileConfirm}
                />
                <ShipMateAccessDialog
                    isOpen={isShipMateDialogOpen}
                    onOpenChange={setIsShipMateDialogOpen}
                    lead={lead}
                    onConfirm={handleShipMateConfirm}
                />
            </div>
        </FormProvider>
    );
}

const StepWrapper = ({ title, script, children, onNext, onBack, onOpenLogOutcome, onOpenLogNote, onOpenRevisitDialog, onMoveToOutbound, isSaving }: { title: string, script?: string, children: React.ReactNode, onNext?: () => void; onBack?: () => void; onOpenLogOutcome: () => void; onOpenLogNote: () => void; onOpenRevisitDialog: () => void; onMoveToOutbound: () => void; isSaving?: boolean }) => {
    return (
        <div className="space-y-6">
            <div className="text-left space-y-2">
                <h2 className="text-2xl font-bold">{title}</h2>
                {script && <p className="text-sm italic text-primary p-2 bg-primary/10 border-l-4 border-primary rounded-r-md">"{script}"</p>}
            </div>
            <Card>
                <CardContent className="p-6">{children}</CardContent>
                {(onNext || onBack) && (
                    <CardFooter className="flex justify-between items-center gap-2">
                         {onBack && <Button variant="outline" onClick={onBack} disabled={isSaving}>Back</Button>}
                         <div className="flex items-center gap-2">
                             <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="outline"><MoreVertical className="mr-2 h-4 w-4"/>Actions</Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>
                                    <DropdownMenuItem onSelect={onOpenLogOutcome}><PhoneCall className="mr-2 h-4 w-4"/>Log Outcome</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={onOpenLogNote}><ClipboardEdit className="mr-2 h-4 w-4"/>Log Note</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={onOpenRevisitDialog}><History className="mr-2 h-4 w-4"/>Schedule Revisit</DropdownMenuItem>
                                    <DropdownMenuItem onSelect={onMoveToOutbound}><Move className="mr-2 h-4 w-4"/>Move to Outbound</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            {onNext && <Button onClick={onNext} disabled={isSaving}>{isSaving ? <Loader /> : 'Continue'}</Button>}
                         </div>
                    </CardFooter>
                )}
            </Card>
        </div>
    );
};

const CompanyDetailsStep = ({ lead, onNext, onFindNearby, isSaving, onOpenLogOutcome, onOpenLogNote, onOpenRevisitDialog, onMoveToOutbound }: { lead: Lead; onNext: () => void; onFindNearby: () => void; isSaving?: boolean; onOpenLogOutcome: () => void; onOpenLogNote: () => void; onOpenRevisitDialog: () => void; onMoveToOutbound: () => void; }) => (
    <StepWrapper title="Company Details" script="Confirm you're at the right place." onNext={onNext} onOpenLogOutcome={onOpenLogOutcome} onOpenLogNote={onOpenLogNote} onOpenRevisitDialog={onOpenRevisitDialog} onMoveToOutbound={onMoveToOutbound} isSaving={isSaving}>
        <div className="space-y-4">
             <div className="space-y-2"><Label>Business name</Label><Input readOnly value={lead.companyName} /></div>
             <div className="space-y-2"><Label>Address</Label><Input readOnly value={[lead.address?.address1, lead.address?.street, lead.address?.city, lead.address?.state, lead.address?.zip].filter(Boolean).join(', ')} /></div>
             <Button variant="outline" onClick={onFindNearby} className="w-full"><Building className="mr-2 h-4 w-4" />Nearby Signed Customers</Button>
        </div>
    </StepWrapper>
);

const ContactDetailsStep = ({ contacts, onAddContact, form, isAddingContact, onNext, onBack, isSaving, onOpenLogOutcome, onOpenLogNote, onOpenRevisitDialog, onMoveToOutbound }: { contacts: Contact[], onAddContact: (values: any) => void, form: any, isAddingContact: boolean, onNext: () => void; onBack: () => void; isSaving?: boolean; onOpenLogOutcome: () => void; onOpenLogNote: () => void; onOpenRevisitDialog: () => void; onMoveToOutbound: () => void; }) => (
    <StepWrapper title="Contact Details" script='"Hi there, I was hoping to speak to the person in charge of your postage and deliveries?"' onNext={onNext} onBack={onBack} onOpenLogOutcome={onOpenLogOutcome} onOpenLogNote={onOpenLogNote} onOpenRevisitDialog={onOpenRevisitDialog} onMoveToOutbound={onMoveToOutbound} isSaving={isSaving}>
        <div className="space-y-4">
            <h4 className="font-semibold text-lg">Existing Contacts</h4>
            {contacts.length > 0 ? <div className="space-y-3">{contacts.map(c => <div key={c.id} className="p-3 border rounded-md"><p className="font-semibold">{c.name} ({c.title})</p><p className="text-sm text-muted-foreground">{c.email}</p><p className="text-sm text-muted-foreground">{c.phone}</p></div>)}</div> : <p className="text-sm text-center text-muted-foreground">No contacts found.</p>}
            <hr className="my-4" />
            <h4 className="font-semibold">Add New Contact</h4>
            <Form {...form}><form onSubmit={form.handleSubmit(onAddContact)} className="space-y-4"><div className="grid grid-cols-1 md:grid-cols-2 gap-4"><FormField control={form.control} name="firstName" render={({ field }) => (<FormItem><FormLabel>First Name</FormLabel><FormControl><Input placeholder="John" {...field} /></FormControl><FormMessage /></FormItem>)}/><FormField control={form.control} name="lastName" render={({ field }) => (<FormItem><FormLabel>Last Name</FormLabel><FormControl><Input placeholder="Doe" {...field} /></FormControl><FormMessage /></FormItem>)}/><FormField control={form.control} name="title" render={({ field }) => (<FormItem><FormLabel>Job Title</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>)}/><FormField control={form.control} name="email" render={({ field }) => (<FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" {...field} /></FormControl><FormMessage /></FormItem>)}/><FormField control={form.control} name="phone" render={({ field }) => (<FormItem><FormLabel>Phone</FormLabel><FormControl><Input type="tel" {...field} /></FormControl><FormMessage /></FormItem>)}/></div><Button type="submit" disabled={isAddingContact}>{isAddingContact ? <Loader /> : 'Add Contact'}</Button></form></Form>
        </div>
    </StepWrapper>
);

const discoverySignals = [
  { id: 'pays_aus_post', label: 'Pays Australia Post (Services)', description: 'They currently pay for Australia Post' },
  { id: 'staff_handle_post', label: 'Staff Handle Post', description: 'Staff leave the office to lodge' },
  { id: 'drop_off_hassle', label: 'Drop-off is a Hassle', description: 'Drop-offs are inconvenient' },
  { id: 'uses_couriers_lt_5kg', label: 'Uses Other Couriers (<5kg)', description: 'TGE, StarTrack, TNT' },
  { id: 'uses_couriers_100_plus', label: 'Uses Other Couriers (100+/wk)', description: 'High-volume standard freight' },
  { id: 'banking_runs', label: 'Banking Runs', description: 'Staff leave office for banking' },
  { id: 'needs_same_day', label: 'Needs Same-Day Delivery', description: 'Uses or wants same-day' },
  { id: 'inter_office', label: 'Inter-Office Deliveries', description: 'Movement between offices' },
];

const FieldDiscoveryStep = ({ onNext, onBack, isSaving, onOpenLogOutcome, onOpenLogNote, onOpenRevisitDialog, onMoveToOutbound }: { onNext: () => void; onBack: () => void; isSaving?: boolean; onOpenLogOutcome: () => void; onOpenLogNote: () => void; onOpenRevisitDialog: () => void; onMoveToOutbound: () => void; }) => {
    const { control } = useFormContext<z.infer<typeof discoverySchema>>();

    return (
         <StepWrapper title="Field Discovery" onNext={onNext} onBack={onBack} onOpenLogOutcome={onOpenLogOutcome} onOpenLogNote={onOpenLogNote} onOpenRevisitDialog={onOpenRevisitDialog} onMoveToOutbound={onMoveToOutbound} isSaving={isSaving}>
            <div className="space-y-8">
                <FormField
                    control={control}
                    name="discoverySignals"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel className="text-lg font-semibold">Discovery Signals</FormLabel>
                            <FormDescription>Capture observable behaviour and decision context.</FormDescription>
                            <div className="flex flex-wrap gap-2 pt-2">
                                {discoverySignals.map((signal) => {
                                    const isSelected = field.value?.includes(signal.label);
                                    return (
                                        <Button
                                            key={signal.id}
                                            type="button"
                                            variant={isSelected ? 'default' : 'outline'}
                                            className="h-auto flex flex-col items-start p-3 text-left"
                                            onClick={() => {
                                                const newValue = isSelected
                                                    ? field.value?.filter((v) => v !== signal.label)
                                                    : [...(field.value || []), signal.label];
                                                field.onChange(newValue);
                                            }}
                                        >
                                            <span className="font-semibold">{signal.label}</span>
                                            <span className="text-xs font-normal opacity-70">{signal.description}</span>
                                        </Button>
                                    );
                                })}
                            </div>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <div className="space-y-6 pt-4 border-t">
                    <h3 className="text-lg font-semibold">Qualification Context (Fast Picks)</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                        <FormField
                            control={control}
                            name="inconvenience"
                            render={({ field }) => (
                                <FormItem className="space-y-3">
                                    <FormLabel>How inconvenient is this today?</FormLabel>
                                    <FormControl>
                                        <RadioGroup onValueChange={field.onChange} defaultValue={field.value} className="flex flex-col space-y-1">
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Very inconvenient" /></FormControl><FormLabel className="font-normal">Very inconvenient</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Somewhat inconvenient" /></FormControl><FormLabel className="font-normal">Somewhat inconvenient</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Not a big issue" /></FormControl><FormLabel className="font-normal">Not a big issue</FormLabel></FormItem>
                                        </RadioGroup>
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={control}
                            name="occurrence"
                            render={({ field }) => (
                                <FormItem className="space-y-3">
                                    <FormLabel>How often does this occur?</FormLabel>
                                    <FormControl>
                                        <RadioGroup onValueChange={field.onChange} defaultValue={field.value} className="flex flex-col space-y-1">
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Daily" /></FormControl><FormLabel className="font-normal">Daily</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Weekly" /></FormControl><FormLabel className="font-normal">Weekly</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Ad-hoc" /></FormControl><FormLabel className="font-normal">Ad-hoc</FormLabel></FormItem>
                                        </RadioGroup>
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={control}
                            name="recurring"
                            render={({ field }) => (
                                <FormItem className="space-y-3">
                                    <FormLabel>Is this recurring?</FormLabel>
                                    <FormControl>
                                        <RadioGroup onValueChange={field.onChange} defaultValue={field.value} className="flex flex-col space-y-1">
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Yes - predictable" /></FormControl><FormLabel className="font-normal">Yes - predictable</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="Sometimes" /></FormControl><FormLabel className="font-normal">Sometimes</FormLabel></FormItem>
                                            <FormItem className="flex items-center space-x-3 space-y-0"><FormControl><RadioGroupItem value="One-off" /></FormControl><FormLabel className="font-normal">One-off</FormLabel></FormItem>
                                        </RadioGroup>
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>
                </div>
            </div>
        </StepWrapper>
    );
};

const FinishStep = ({ onBack, lead, onOpenScheduleAppointment, onOpenLogOutcome, onOpenRevisitDialog, onMoveToOutbound, onOpenServiceDialog, onOpenLocalMileDialog, onOpenShipMateDialog }: { onBack: () => void; lead: Lead; onOpenScheduleAppointment: () => void; onOpenLogOutcome: () => void; onOpenRevisitDialog: () => void; onMoveToOutbound: () => void; onOpenServiceDialog: (mode: 'Free Trial' | 'Signup') => void; onOpenLocalMileDialog: () => void; onOpenShipMateDialog: () => void; }) => {
    const router = useRouter();
    const isScfAccepted = isScfAcceptedForLead(lead);
    
    return (
        <StepWrapper title="Finish" onBack={onBack} onOpenLogOutcome={onOpenLogOutcome} onOpenLogNote={() => {}} onOpenRevisitDialog={onOpenRevisitDialog} onMoveToOutbound={onMoveToOutbound}>
            <div className="text-center space-y-4">
                 <Card>
                    <CardHeader>
                        <CardTitle>Discovery Analysis</CardTitle>
                    </CardHeader>
                    <CardContent className="text-center space-y-4">
                        <p className="text-muted-foreground">Based on the answers provided, here is the lead analysis:</p>
                        <div className="flex items-center justify-center gap-6 p-4 rounded-lg bg-muted">
                            <div className="flex flex-col items-center">
                                <p className="text-sm text-muted-foreground">Score</p>
                                <p className="text-3xl font-bold">{lead.discoveryData?.score ?? 'N/A'}</p>
                            </div>
                            <div className="flex flex-col items-center">
                                <p className="text-sm text-muted-foreground">Routing Tag</p>
                                <Badge variant="outline" className="text-lg mt-1">{lead.discoveryData?.routingTag ?? 'N/A'}</Badge>
                            </div>
                        </div>
                        {lead.discoveryData?.scoringReason && (
                             <p className="text-xs text-muted-foreground p-2 border-t">
                                <strong>Scoring Rationale:</strong> {lead.discoveryData.scoringReason}
                            </p>
                        )}
                    </CardContent>
                </Card>

                <h3 className="text-xl font-semibold">Check-in Complete! Choose your next action.</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                    {isScfAccepted && (
                        <Button size="lg" className="h-auto py-4" onClick={() => onOpenServiceDialog('Signup')}><Briefcase className="mr-2"/> Signup</Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="lg" className="h-auto py-4 bg-green-600 hover:bg-green-700">
                          <Star className="mr-2"/> Free Trial
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={onOpenShipMateDialog}>ShipMate</DropdownMenuItem>
                        <DropdownMenuItem onSelect={onOpenLocalMileDialog}>LocalMile</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button size="lg" className="h-auto py-4" variant="secondary" onClick={onOpenScheduleAppointment}><Calendar className="mr-2"/> Schedule Appointment</Button>
                    <Button size="lg" className="h-auto py-4" variant="secondary" onClick={onOpenRevisitDialog}><History className="mr-2"/> Schedule Revisit</Button>
                    <Button size="lg" className="h-auto py-4" variant="secondary" onClick={onOpenLogOutcome}><PhoneCall className="mr-2"/> Log Outcome</Button>
                    <Button size="lg" className="h-auto py-4" variant="secondary" onClick={() => router.push('/field-sales')}><Route className="mr-2"/> Back to Route</Button>
                </div>
            </div>
        </StepWrapper>
    );
};

const NearbyCustomersDialog = ({ isOpen, onOpenChange, customers }: { isOpen: boolean, onOpenChange: (open: boolean) => void, customers: Lead[] }) => (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
            <DialogHeader>
                <DialogTitle>Nearby Signed Customers</DialogTitle>
                <DialogDescription>Found {customers.length} customer(s) within a 1km radius.</DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto">
                {customers.length > 0 ? (
                    <Table>
                        <TableHeader><TableRow><TableHead>Company Name</TableHead><TableHead>Address</TableHead><TableHead>Industry</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {customers.map(c => (
                                <TableRow key={c.id}>
                                    <TableCell><Button asChild variant="link" className="p-0 h-auto"><Link href={`/companies/${c.id}`} target="_blank">{c.companyName}</Link></Button></TableCell>
                                    <TableCell>{[c.address?.street, c.address?.city].filter(Boolean).join(', ')}</TableCell>
                                    <TableCell>{c.industryCategory || 'N/A'}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                ) : <p className="text-center py-8 text-muted-foreground">No nearby customers found.</p>}
            </div>
        </DialogContent>
    </Dialog>
);
