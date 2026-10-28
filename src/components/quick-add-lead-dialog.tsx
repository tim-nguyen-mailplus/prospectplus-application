
'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Loader } from './ui/loader';
import type { Address } from '@/lib/types';
import { createNewLead, checkForDuplicateLead, getAllFranchisees } from '@/services/firebase';
import { useAuth } from '@/hooks/use-auth';
import { canManageSpecialCustomers } from '@/lib/lead-permissions';
import { useRouter } from 'next/navigation';
import { MULTISITE_ACCOUNT_MANAGER_UID, isMultisiteCampaign } from '@/lib/constants';
import { firestore } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { PlusCircle, Camera, ShieldCheck } from 'lucide-react';
import { SpecialCustomerType, SPECIAL_CUSTOMER_TYPES } from '@/lib/special-customer-utils';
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
import { analyzeBusinessCard } from '@/ai/flows/analyze-business-card';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';

interface QuickAddLeadDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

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
    address.state = get('administrative_area_level_1', true);
    address.zip = get('postal_code');

    return address as Address;
};


export function QuickAddLeadDialog({ isOpen, onOpenChange }: QuickAddLeadDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicateLeadId, setDuplicateLeadId] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<google.maps.places.PlaceResult | null>(null);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [predictions, setPredictions] = useState<google.maps.places.AutocompletePrediction[]>([]);
  
  const autocompleteService = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesService = useRef<google.maps.places.PlacesService | null>(null);
  
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const canManageSpecial = canManageSpecialCustomers(userProfile, isSuperAdmin);
  const router = useRouter();

  const [bucket, setBucket] = useState<string>('outbound');
  const [isSpecialCustomer, setIsSpecialCustomer] = useState(false);
  const [specialCustomerType, setSpecialCustomerType] = useState<SpecialCustomerType>('Secure Cash');
  const [createTwinAccounts, setCreateTwinAccounts] = useState(true);

  const [showCamera, setShowCamera] = useState(false);
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [frontImage, setFrontImage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const resetCameraState = () => {
    setShowCamera(false);
    setFrontImage(null);
    if (videoRef.current && videoRef.current.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach(track => track.stop());
    }
  };
  
  useEffect(() => {
    if (isOpen && window.google && !autocompleteService.current) {
        autocompleteService.current = new window.google.maps.places.AutocompleteService();
        placesService.current = new window.google.maps.places.PlacesService(document.createElement('div'));
    }
    if (!isOpen) {
        setSelectedPlace(null);
        setSearchQuery('');
        setPredictions([]);
        setIsSpecialCustomer(false);
        setSpecialCustomerType('Secure Cash');
        setCreateTwinAccounts(true);
        resetCameraState();
    }
  }, [isOpen]);

  useEffect(() => {
    if (userProfile?.activeRole === 'Account Managers') {
      setBucket('account_manager');
    }
  }, [userProfile]);

  useEffect(() => {
    if (!showCamera) {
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
        setShowCamera(false);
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
  }, [showCamera, toast]);


  const fetchPredictions = useCallback((input: string) => {
    if (autocompleteService.current && input) {
        autocompleteService.current.getPlacePredictions(
            { input, componentRestrictions: { country: 'au' } },
            (preds, status) => {
                if (status === google.maps.places.PlacesServiceStatus.OK && preds) {
                    setPredictions(preds);
                } else {
                    setPredictions([]);
                }
            }
        );
    } else {
        setPredictions([]);
    }
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setSearchQuery(value);
      setSelectedPlace(null);
      fetchPredictions(value);
  };


  const handleCapture = () => {
    if (!videoRef.current) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;

    const context = canvas.getContext('2d');
    context?.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg');
  };

  const handleCaptureFront = () => {
    const image = handleCapture();
    if (image) {
      setFrontImage(image);
    }
  };

  const handleAnalyze = (front: string | null, back: string | null) => {
    resetCameraState();
    setIsAnalyzing(true);
    analyzeBusinessCard({ frontImageDataUri: front || undefined, backImageDataUri: back || undefined })
      .then(result => {
        if (result.companyName) {
            let fullSearchQuery = result.companyName;
            if (result.address) {
              fullSearchQuery += `, ${result.address}`;
            }
            setSearchQuery(fullSearchQuery);
            fetchPredictions(fullSearchQuery);

            toast({
              title: 'Card Analyzed',
              description: 'Business details populated. Please select from the dropdown to confirm.',
            });
        } else {
          toast({ variant: 'destructive', title: 'Analysis Failed', description: 'Could not find a company name on the card.' });
        }
      })
      .catch(err => {
        console.error("Analysis failed:", err);
        toast({ variant: 'destructive', title: 'Analysis Error', description: 'Could not analyze the business card.' });
      })
      .finally(() => {
        setIsAnalyzing(false);
      });
  };

  const handleCaptureBackAndAnalyze = () => {
    const image = handleCapture();
    if (image) {
      handleAnalyze(frontImage, image);
    }
  };

  const handleSkipAndAnalyze = () => {
    handleAnalyze(frontImage, null);
  };
  
  const handlePredictionSelect = (prediction: google.maps.places.AutocompletePrediction) => {
    placesService.current?.getDetails(
      {
        placeId: prediction.place_id,
        fields: ['name', 'formatted_address', 'address_components', 'website', 'formatted_phone_number', 'geometry', 'place_id'],
      },
      (place, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && place) {
          setSelectedPlace(place);
          setSearchQuery(place.name || '');
          setPredictions([]);
        }
      }
    );
  };


  const handleSubmit = async () => {
    if (!selectedPlace) {
        toast({ variant: 'destructive', title: 'No Business Selected', description: 'Please select a business from the search results.' });
        return;
    }
    if (!userProfile) {
        toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in.' });
        return;
    }

    setIsSubmitting(true);
    
    const place = selectedPlace;
    const companyName = place.name || '';
    const websiteUrl = place.website || '';
    const customerPhone = place.formatted_phone_number || '';
    const address = place.address_components ? parseAddressComponents(place.address_components) : {} as Address;
    const websiteDomain = (websiteUrl || '').replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
    const customerServiceEmail = websiteDomain ? `info@${websiteDomain}` : '';

    const duplicateId = await checkForDuplicateLead(companyName, websiteUrl, customerServiceEmail, address);
    if (duplicateId) {
        setDuplicateLeadId(duplicateId);
        setIsSubmitting(false);
        return;
    }

    let franchiseeInternalId: string | undefined = undefined;
    let franchiseeName: string | undefined = undefined;

    const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || 
                             userProfile?.activeRole?.toLowerCase() === 'franchisee' || 
                             userProfile?.role === 'Franchisee' || 
                             userProfile?.assignedRoles?.includes('Franchisee');

    if (isFranchiseeRole) {
        try {
            const allFrs = await getAllFranchisees();
            const myFranchisee = allFrs.find(f => 
                f.internalId === userProfile?.franchisee || 
                f.name?.toLowerCase() === userProfile?.franchisee?.toLowerCase() ||
                (f as any).id === userProfile?.franchisee
            );

            const city = address.city?.trim().toUpperCase();
            const state = address.state?.trim().toUpperCase();
            const zip = address.zip?.trim();

            let canService = false;
            if (myFranchisee && city && state && zip) {
                canService = !!(
                    myFranchisee.territoryJson?.some(t =>
                        t.suburbs?.toUpperCase() === city &&
                        t.state?.toUpperCase() === state &&
                        String(t.post_code) === String(zip)
                    ) ||
                    myFranchisee.ausPostSuburbsJson?.some(t =>
                        t.suburbs?.toUpperCase() === city &&
                        t.state?.toUpperCase() === state &&
                        String(t.post_code) === String(zip)
                    )
                );
            }

            let isOutsideTerritory = false;
            if (myFranchisee) {
                franchiseeInternalId = myFranchisee.internalId;
                franchiseeName = myFranchisee.name;

                if (canService) {
                    toast({
                        title: 'Territory Match',
                        description: `This address is within your territory (${myFranchisee.name}). Lead assigned to your franchise.`,
                    });
                } else {
                    isOutsideTerritory = true;
                    toast({
                        variant: 'destructive',
                        title: 'Address Outside Territory',
                        description: `The address entered is outside your territory. The lead has been assigned to your franchise (${myFranchisee.name}). Head office notification sent.`,
                    });
                }
            }
        } catch (e) {
            console.error("Territory lookup error in quick-add-lead-dialog:", e);
        }
    }

    try {
        const defaultCampaign = userProfile.activeRole?.includes('Field Sales') ? 'Door-to-Door' : (userProfile.activeRole === 'Franchisee' || userProfile.activeRole?.toLowerCase() === 'franchisee' ? 'Franchisee Generated' : 'Outbound');
        const isMultisite = isMultisiteCampaign(defaultCampaign) || bucket === 'multisite';

        let targetAmName: string | undefined = undefined;
        if (isMultisite) {
            try {
                const amSnap = await getDoc(doc(firestore, 'users', MULTISITE_ACCOUNT_MANAGER_UID));
                if (amSnap.exists()) {
                    const amData = amSnap.data();
                    targetAmName = amData.displayName || `${amData.firstName || ''} ${amData.lastName || ''}`.trim() || MULTISITE_ACCOUNT_MANAGER_UID;
                } else {
                    targetAmName = MULTISITE_ACCOUNT_MANAGER_UID;
                }
            } catch (e) {
                targetAmName = MULTISITE_ACCOUNT_MANAGER_UID;
            }
        }

        const targetBucket = isMultisite ? 'multisite' : (isFranchiseeRole ? (bucket || 'outbound') : (userProfile.activeRole === 'Outbound Admin' ? 'outbound' : bucket));
        const isOutboundFranchisee = isFranchiseeRole && targetBucket === 'outbound';

        // Check for Twin Special Customer creation mode
        if (canManageSpecial && isSpecialCustomer && createTwinAccounts) {
          const idToken = user ? await user.getIdToken() : null;
          const pairRes = await fetch('/api/leads/create-special-customer-pair', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              creationMode: 'twin',
              specialCustomerType,
              companyName,
              websiteUrl,
              customerPhone,
              customerServiceEmail,
              address,
              franchiseeInternalId,
              franchiseeName,
              salesRepAssigned: isMultisite ? targetAmName : undefined,
              accountManagerAssigned: isMultisite ? targetAmName : undefined,
              dialerAssigned: isOutboundFranchisee ? 'Franchisee Generated' : ((userProfile.activeRole === 'Outbound Admin' || userProfile.activeRole === 'admin') ? '' : userProfile.displayName),
              requestorName: userProfile.displayName || userProfile.email,
            }),
          });
          const pairData = await pairRes.json();
          if (pairData.success) {
            toast({
              title: 'Special Customer Leads Created',
              description: `Created both "${pairData.parentCompanyName}" and "${pairData.customerCompanyName}" in NetSuite.`,
            });
            onOpenChange(false);
            router.push(`/leads/${pairData.primaryLeadId}`);
            return;
          } else {
            throw new Error(pairData.error || 'Failed to create twin special customer leads in NetSuite.');
          }
        }

        const result = await createNewLead({
            companyName,
            websiteUrl,
            customerPhone,
            customerServiceEmail,
            address,
            contact: {
                firstName: '',
                lastName: '',
                title: '',
                email: '',
                phone: ''
            },
            dialerAssigned: isOutboundFranchisee ? 'Franchisee Generated' : ((userProfile.activeRole === 'Outbound Admin' || userProfile.activeRole === 'admin') ? '' : userProfile.displayName),
            status: isOutboundFranchisee ? 'Priority Lead' : undefined,
            customerStatus: isOutboundFranchisee ? 'Priority Lead' : undefined,
            isPriority: isOutboundFranchisee ? true : undefined,
            campaign: isMultisite ? 'MultiSite' : defaultCampaign,
            leadSource: isFranchiseeRole ? '-4' : undefined,
            bucket: targetBucket,
            accountManagerAssigned: isMultisite ? targetAmName : undefined,
            salesRepAssigned: isMultisite ? targetAmName : undefined,
            franchiseeInternalId,
            franchiseeName,
            isZeeCreated: isFranchiseeRole,
            franchiseeReviewPending: isFranchiseeRole && !isOutboundFranchisee
        } as any);

        if (result && result.success && result.leadId) {
            toast({
                title: 'Lead Created',
                description: `${companyName} has been successfully created.`,
            });
            onOpenChange(false);
            router.push(`/leads/${result.leadId}`);
        } else {
            throw new Error(result.message || 'Failed to create lead in NetSuite.');
        }
    } catch (error: any) {
        console.error('Failed to quick-add lead:', error);
        toast({
            variant: 'destructive',
            title: 'Error',
            description: error.message || 'An unexpected error occurred during lead creation.',
        });
    } finally {
        setIsSubmitting(false);
    }
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Quick Add Lead</DialogTitle>
          <DialogDescription>
            Search for a business or scan a business card to quickly create a new lead.
          </DialogDescription>
        </DialogHeader>

        {isAnalyzing && (
            <div className="flex flex-col items-center justify-center gap-2 p-8">
                <Loader />
                <p className="text-sm text-muted-foreground">Analyzing Business Card...</p>
            </div>
        )}

        {showCamera ? (
            <div className="space-y-4">
                <div className="relative">
                    <video ref={videoRef} className="w-full aspect-video rounded-md bg-muted" autoPlay playsInline muted />
                    {frontImage && (
                        <img 
                            src={frontImage} 
                            alt="Front of business card" 
                            className="absolute top-2 left-2 w-1/4 rounded-md border-2 border-white shadow-lg"
                        />
                    )}
                </div>
                {hasCameraPermission === false && (
                    <Alert variant="destructive">
                        <AlertTitle>Camera Access Required</AlertTitle>
                        <AlertDescription>
                            Please allow camera access in your browser settings to use this feature.
                        </AlertDescription>
                    </Alert>
                )}
                {!frontImage ? (
                    <div className="flex gap-2">
                        <Button onClick={handleCaptureFront} className="w-full" disabled={!hasCameraPermission}>Capture Front</Button>
                        <Button variant="outline" onClick={resetCameraState}>Cancel</Button>
                    </div>
                ) : (
                    <div className="space-y-2">
                        <div className="flex gap-2">
                            <Button onClick={handleCaptureBackAndAnalyze} className="w-full" disabled={!hasCameraPermission}>Capture Back & Analyze</Button>
                            <Button variant="outline" onClick={() => setFrontImage(null)}>Retake Front</Button>
                        </div>
                        <Button variant="secondary" className="w-full" onClick={handleSkipAndAnalyze}>Skip & Analyze Front Only</Button>
                    </div>
                )}
            </div>
        ) : (
            <>
                <div className="py-4 space-y-4">
                    <div className="space-y-2 relative">
                        <Label htmlFor="quick-add-search">Search Business Name or Address</Label>
                         <div className="flex gap-2">
                            <Input 
                                id="quick-add-search" 
                                value={searchQuery}
                                onChange={handleInputChange}
                            />
                            <Button type="button" variant="outline" size="icon" onClick={() => setShowCamera(true)}><Camera className="h-4 w-4" /></Button>
                        </div>
                        {predictions.length > 0 && (
                            <Card className="absolute z-50 w-full mt-1">
                                <CardContent className="p-1">
                                    {predictions.map((prediction) => (
                                        <div
                                            key={prediction.place_id}
                                            className="p-2 hover:bg-accent rounded-md cursor-pointer text-sm"
                                            onClick={() => handlePredictionSelect(prediction)}
                                        >
                                            {prediction.description}
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        )}
                    </div>
                    {selectedPlace && (
                        <div className="p-3 border rounded-md bg-secondary/50 text-sm">
                            <p className="font-semibold">{selectedPlace.name}</p>
                            <p className="text-muted-foreground">{selectedPlace.formatted_address}</p>
                        </div>
                    )}
                    <div className="space-y-2 pt-2">
                        <Label htmlFor="bucket-select">Bucket{!(userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee') && <span className="text-red-500 font-bold ml-1">*</span>}</Label>
                        <Select value={bucket} onValueChange={setBucket}>
                            <SelectTrigger id="bucket-select">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="multisite">MultiSite</SelectItem>
                                <SelectItem value="outbound">Outbound</SelectItem>
                                <SelectItem value="field_sales">Field Sales</SelectItem>
                                <SelectItem value="inbound">Inbound</SelectItem>
                                <SelectItem value="account_manager">Account Manager</SelectItem>
                                <SelectItem value="customer_success">Customer Success</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Special Customer Program (Secure Cash / NeoPost) */}
                    {canManageSpecial && (
                      <div className="rounded-lg border p-3 bg-muted/20 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            <Label htmlFor="special-customer-toggle" className="text-xs font-semibold cursor-pointer">
                              Special Customer (Secure Cash / NeoPost)
                            </Label>
                          </div>
                          <input
                            id="special-customer-toggle"
                            type="checkbox"
                            checked={isSpecialCustomer}
                            onChange={(e) => setIsSpecialCustomer(e.target.checked)}
                            className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                        </div>

                        {isSpecialCustomer && (
                          <div className="space-y-3 pt-1 border-t text-xs">
                            <div className="space-y-1">
                              <Label className="text-xs text-muted-foreground">Special Program</Label>
                              <Select value={specialCustomerType} onValueChange={(val: any) => setSpecialCustomerType(val)}>
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {SPECIAL_CUSTOMER_TYPES.map(t => (
                                    <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1.5">
                              <Label className="text-xs text-muted-foreground">Account Creation Mode</Label>
                              <div className="space-y-1.5 pt-0.5">
                                <label className="flex items-center gap-2 cursor-pointer font-medium text-foreground">
                                  <input
                                    type="radio"
                                    name="twin-toggle"
                                    checked={createTwinAccounts}
                                    onChange={() => setCreateTwinAccounts(true)}
                                    className="text-emerald-600"
                                  />
                                  <span>Create Both Accounts (Parent & End Customer)</span>
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-muted-foreground">
                                  <input
                                    type="radio"
                                    name="twin-toggle"
                                    checked={!createTwinAccounts}
                                    onChange={() => setCreateTwinAccounts(false)}
                                    className="text-emerald-600"
                                  />
                                  <span>Single Account Only</span>
                                </label>
                              </div>
                              {selectedPlace && createTwinAccounts && (
                                <div className="text-[11px] text-muted-foreground bg-muted p-2 rounded mt-1.5 font-mono">
                                  Will create in NetSuite:<br />
                                  1. <strong>{specialCustomerType === 'Secure Cash' ? 'SC - ' : 'NeoPost - '}{selectedPlace.name}</strong> (Parent Billed)<br />
                                  2. <strong>{selectedPlace.name}</strong> (End Customer Billed)
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                </div>
                 <DialogFooter>
                  <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                  <Button onClick={handleSubmit} disabled={!selectedPlace || isSubmitting}>
                    {isSubmitting ? <Loader /> : 'Create Lead'}
                  </Button>
                </DialogFooter>
            </>
        )}
        <canvas ref={canvasRef} style={{ display: 'none' }} />
      </DialogContent>
    </Dialog>
     <AlertDialog open={!!duplicateLeadId} onOpenChange={() => setDuplicateLeadId(null)}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Duplicate Found</AlertDialogTitle>
                <AlertDialogDescription>
                    This business appears to already exist in your system.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel onClick={() => setDuplicateLeadId(null)}>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => {
                    if (duplicateLeadId) {
                         router.push(`/leads/${duplicateLeadId}`);
                         onOpenChange(false);
                         setDuplicateLeadId(null);
                    }
                }}>
                    View Existing Lead
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
