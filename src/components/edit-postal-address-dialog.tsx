'use client'

import { useEffect, useRef, useState, useCallback, useMemo } from "react"
import { usePathname } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { canEditSignedCustomerAddress, isAdminUser, isSignedCustomer } from "@/lib/lead-permissions"
import { sendAddressUpdateToNetSuite } from "@/services/netsuite"
import type { Lead, Address } from "@/lib/types"
import { useGoogleMapsScript } from '@/hooks/use-google-maps'
import { firestore } from "@/lib/firebase"
import { updateLeadDetails, addAdditionalAddress, updateAdditionalAddress, deleteAdditionalAddress } from "@/services/firebase"
import { collection, getDocs } from "firebase/firestore"
import { Search, Building2, Loader2, MapPin, Plus, Trash2, Copy, Inbox } from "lucide-react"
import { GoogleAddressInput } from "./google-address-input"
import { NetSuiteSyncToggle } from "./netsuite-sync-toggle"

const boxTypes = ["PO Box", "GPO Box"];

export function normalizeState(stateStr?: string): string {
  if (!stateStr) return '';
  const s = stateStr.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (s === 'nsw' || s === 'newsouthwales') return 'NSW';
  if (s === 'vic' || s === 'victoria') return 'VIC';
  if (s === 'qld' || s === 'queensland') return 'QLD';
  if (s === 'sa' || s === 'southaustralia') return 'SA';
  if (s === 'wa' || s === 'westernaustralia') return 'WA';
  if (s === 'tas' || s === 'tasmania') return 'TAS';
  if (s === 'act' || s === 'australiancapitalterritory') return 'ACT';
  if (s === 'nt' || s === 'northernterritory') return 'NT';
  return stateStr.trim().toUpperCase();
}

function calculateDistanceInKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const formSchema = z.object({
  boxType: z.string().default("PO Box"),
  boxNumber: z.string().default(""),
  partnerLocationId: z.string().optional(),
  address: z.object({
    attention: z.string().optional(),
    street: z.string().default(""),
    city: z.string().default(""),
    state: z.string().default(""),
    zip: z.string().default(""),
    country: z.string().default("Australia"),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
  })
})

interface ExtraPoBoxEntry {
  localId: string
  existingDocId?: string
  attention?: string
  boxType: string
  boxNumber: string
  partnerLocationId?: string
  partnerLocationName?: string
  suburbSearch: string
  address: {
    street: string
    city: string
    state: string
    zip: string
    country: string
    lat?: number
    lng?: number
  }
}

interface AmStreetEntry {
  localId: string
  existingDocId?: string
  attention?: string
  address1?: string
  street: string
  city: string
  state: string
  zip: string
  country: string
  lat?: number
  lng?: number
}

interface EditPostalAddressDialogProps {
  lead: Lead
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onLeadUpdated: (updatedLead: Partial<Lead>, oldLead: Lead) => void
  isCompany?: boolean
  onAddressesUpdated?: () => void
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
  address.address1 = get('subpremise');
  address.city = get('locality') || get('postal_town');
  address.state = get('administrative_area_level_1', true);
  address.zip = get('postal_code');

  return address as Address;
};

// Parser function to split the existing postalAddress
const parseExistingPostal = (postalAddress: any) => {
  if (!postalAddress) {
    return { boxType: "PO Box", boxNumber: "", street: "", partnerLocationId: "" };
  }
  
  const addr1 = postalAddress.address1 || "";
  const street = postalAddress.street || "";
  const partnerLocationId = postalAddress.partnerLocationId || "";
  
  // Try parsing address1 first (new format)
  const match1 = addr1.match(/^(PO Box|P\.O\. Box|GPO Box|G\.P\.O Box)\s+([A-Za-z0-9\-]+)$/i);
  if (match1) {
    const foundPrefix = match1[1];
    const boxType = foundPrefix.toUpperCase().includes("GPO") ? "GPO Box" : "PO Box";
    return {
      boxType,
      boxNumber: match1[2],
      street,
      partnerLocationId
    };
  }
  
  // Fallback: parse street (old format)
  const match2 = street.match(/^(PO Box|P\.O\. Box|GPO Box|G\.P\.O Box)\s+([A-Za-z0-9\-]+)(?:,\s*(.*))?$/i);
  if (match2) {
    const foundPrefix = match2[1];
    const boxType = foundPrefix.toUpperCase().includes("GPO") ? "GPO Box" : "PO Box";
    return {
      boxType,
      boxNumber: match2[2],
      street: match2[3] || "",
      partnerLocationId
    };
  }
  
  // Complete fallback
  return {
    boxType: "PO Box",
    boxNumber: "",
    street: street || addr1 || "",
    partnerLocationId
  };
};

export function EditPostalAddressDialog({
  lead,
  isOpen,
  onOpenChange,
  onLeadUpdated,
  isCompany,
  onAddressesUpdated,
}: EditPostalAddressDialogProps) {
  const pathname = usePathname()
  const effectiveIsCompany = isCompany ?? (pathname?.startsWith('/companies/') || false)
  const { toast } = useToast()
  const { userProfile, isSuperAdmin } = useAuth()
  const isAdmin = isAdminUser(userProfile, isSuperAdmin)
  const [syncWithNetSuite, setSyncWithNetSuite] = useState(false)
  const [predictions, setPredictions] = useState<google.maps.places.AutocompletePrediction[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const [partnerLocations, setPartnerLocations] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [suburbSearch, setSuburbSearch] = useState('');
  const [extraPoBoxes, setExtraPoBoxes] = useState<ExtraPoBoxEntry[]>([]);
  const [initialExtraPoBoxIds, setInitialExtraPoBoxIds] = useState<string[]>([]);
  const [amStreetAddresses, setAmStreetAddresses] = useState<AmStreetEntry[]>([]);
  const [initialAmStreetIds, setInitialAmStreetIds] = useState<string[]>([]);

  const autocompleteService = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesService = useRef<google.maps.places.PlacesService | null>(null);
  
  const { isLoaded } = useGoogleMapsScript();

  const dummyDivRef = useCallback((node: HTMLDivElement | null) => {
    if (node && isLoaded && window.google && !placesService.current) {
      placesService.current = new window.google.maps.places.PlacesService(node);
    }
  }, [isLoaded]);

  useEffect(() => {
    if (isLoaded && window.google && !autocompleteService.current) {
      autocompleteService.current = new window.google.maps.places.AutocompleteService();
    }
  }, [isLoaded]);

  const parsed = parseExistingPostal(lead.postalAddress);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      boxType: parsed.boxType,
      boxNumber: parsed.boxNumber,
      partnerLocationId: parsed.partnerLocationId,
      address: {
        attention: lead.postalAddress?.attention ?? "",
        street: parsed.street,
        city: lead.postalAddress?.city ?? "",
        state: lead.postalAddress?.state ?? "",
        zip: lead.postalAddress?.zip ?? "",
        country: lead.postalAddress?.country ?? "Australia",
        lat: lead.postalAddress?.lat ?? undefined,
        lng: lead.postalAddress?.lng ?? undefined,
      }
    },
  })

  // Determine customer's state
  const formState = form.watch("address.state");
  const customerState = useMemo(() => {
    const rawState = formState || lead.address?.state || lead.state || '';
    return normalizeState(rawState);
  }, [formState, lead]);

  // Extract site coordinates for distance sorting if available
  const leadLat = lead?.latitude != null ? Number(lead.latitude) : ((lead as any)?.lat != null ? Number((lead as any).lat) : (lead?.address?.lat != null ? Number(lead.address.lat) : null));
  const leadLng = lead?.longitude != null ? Number(lead.longitude) : ((lead as any)?.lng != null ? Number((lead as any).lng) : (lead?.address?.lng != null ? Number(lead.address.lng) : null));

  // Load Australia Post partner locations in the customer's state
  useEffect(() => {
    if (!isOpen) return;

    async function loadStatePartnerLocations() {
      setLoadingLocations(true);
      try {
        const locationsSnap = await getDocs(collection(firestore, 'partner_locations'));
        const locs: any[] = [];

        locationsSnap.forEach((docSnap) => {
          const data = docSnap.data();
          const locType = (data.locationType || data.type || '').toString().trim().toLowerCase();
          const isAusPost = locType === 'auspost' || locType === 'australia post' || locType === 'lpo' || locType === 'post office' || locType === 'postshop' || !locType;

          if (isAusPost) {
            const locState = normalizeState(data.state || data.address?.state);
            if (!customerState || locState === customerState) {
              const locLat = parseFloat(data.lat || data.latitude);
              const locLng = parseFloat(data.lng || data.longitude);
              const hasCoords = leadLat !== null && leadLng !== null && !isNaN(leadLat) && !isNaN(leadLng) && !isNaN(locLat) && !isNaN(locLng);
              const distanceKm = hasCoords ? calculateDistanceInKm(leadLat, leadLng, locLat, locLng) : null;

              locs.push({
                id: docSnap.id,
                ...data,
                distanceKm
              });
            }
          }
        });

        // Sort by distance if available, otherwise by suburb and name
        locs.sort((a, b) => {
          if (a.distanceKm !== null && b.distanceKm !== null) {
            return a.distanceKm - b.distanceKm;
          }
          if (a.distanceKm !== null) return -1;
          if (b.distanceKm !== null) return 1;
          const subA = (a.suburb || a.city || '').toLowerCase();
          const subB = (b.suburb || b.city || '').toLowerCase();
          if (subA !== subB) return subA.localeCompare(subB);
          return (a.name || '').localeCompare(b.name || '');
        });

        setPartnerLocations(locs);
      } catch (error) {
        console.error("Failed to load state partner locations:", error);
      } finally {
        setLoadingLocations(false);
      }
    }

    loadStatePartnerLocations();
  }, [isOpen, customerState, leadLat, leadLng]);

  useEffect(() => {
    if (isOpen) {
      const parsedValues = parseExistingPostal(lead.postalAddress);
      form.reset({
        boxType: parsedValues.boxType,
        boxNumber: parsedValues.boxNumber,
        partnerLocationId: parsedValues.partnerLocationId,
        address: {
          attention: lead.postalAddress?.attention ?? "",
          street: parsedValues.street,
          city: lead.postalAddress?.city ?? "",
          state: lead.postalAddress?.state ?? "",
          zip: lead.postalAddress?.zip ?? "",
          country: lead.postalAddress?.country ?? "Australia",
          lat: lead.postalAddress?.lat ?? undefined,
          lng: lead.postalAddress?.lng ?? undefined,
        }
      })
      setSuburbSearch('');
      setSyncWithNetSuite(false);

      const existingAddrs = Array.isArray(lead.additionalAddresses) ? lead.additionalAddresses : [];
      const existingExtraPos = existingAddrs.filter((a) => {
        const t = (a.tag || '').trim().toLowerCase();
        return t === 'po box' || t === 'additional po box';
      });
      setInitialExtraPoBoxIds(existingExtraPos.map((a) => a.id).filter(Boolean) as string[]);
      setExtraPoBoxes(
        existingExtraPos.map((a, idx) => {
          const parsedExtra = parseExistingPostal(a);
          return {
            localId: a.id || `extra-po-${idx}-${Date.now()}`,
            existingDocId: a.id,
            attention: a.attention || '',
            boxType: parsedExtra.boxType || 'PO Box',
            boxNumber: parsedExtra.boxNumber || '',
            partnerLocationId: a.partnerLocationId || '',
            partnerLocationName: a.partnerLocationName || '',
            suburbSearch: '',
            address: {
              street: parsedExtra.street || a.street || '',
              city: a.city || '',
              state: a.state || '',
              zip: a.zip || '',
              country: a.country || 'Australia',
              lat: a.lat ?? undefined,
              lng: a.lng ?? undefined,
            },
          };
        })
      );

      const existingAmStreets = existingAddrs.filter((a) => {
        const t = (a.tag || '').trim().toLowerCase();
        return t === 'am street';
      });
      setInitialAmStreetIds(existingAmStreets.map((a) => a.id).filter(Boolean) as string[]);
      setAmStreetAddresses(
        existingAmStreets.map((a, idx) => ({
          localId: a.id || `am-street-${idx}-${Date.now()}`,
          existingDocId: a.id,
          attention: a.attention || '',
          address1: a.address1 || '',
          street: a.street || '',
          city: a.city || '',
          state: a.state || '',
          zip: a.zip || '',
          country: a.country || 'Australia',
          lat: a.lat ?? undefined,
          lng: a.lng ?? undefined,
        }))
      );
    }
  }, [isOpen, lead, form])

  // Filter partner locations dynamically based on suburb search or form suburb value
  const cityValue = form.watch("address.city");
  
  const filteredLocations = useMemo(() => {
    const searchTerm = (suburbSearch || cityValue || '').trim().toLowerCase();
    if (!searchTerm) return partnerLocations;

    return partnerLocations.filter((loc) => {
      const suburb = (loc.suburb || loc.city || '').toLowerCase();
      const postcode = (loc.postCode || loc.postcode || loc.zip || '').toLowerCase();
      const name = (loc.name || loc.locationName || '').toLowerCase();
      const street = (loc.address1 || loc.street || '').toLowerCase();

      return (
        suburb.includes(searchTerm) ||
        postcode.includes(searchTerm) ||
        name.includes(searchTerm) ||
        street.includes(searchTerm)
      );
    });
  }, [partnerLocations, suburbSearch, cityValue]);

  // Handler for selecting a partner location (prefills address details)
  const handleSelectPartnerLocation = useCallback((loc: any) => {
    if (!loc) {
      form.setValue('partnerLocationId', '', { shouldDirty: true });
      return;
    }

    const streetAddr = loc.address1 || loc.street || loc.address || loc.name || '';
    const suburb = loc.suburb || loc.city || '';
    const state = loc.state || customerState || '';
    const zip = loc.postCode || loc.postcode || loc.zip || '';
    const lat = parseFloat(loc.lat || loc.latitude);
    const lng = parseFloat(loc.lng || loc.longitude);

    form.setValue('partnerLocationId', loc.id || loc.internalId || '', { shouldDirty: true, shouldValidate: true });
    form.setValue('address.street', streetAddr, { shouldDirty: true, shouldValidate: true });
    form.setValue('address.city', suburb, { shouldDirty: true, shouldValidate: true });
    form.setValue('address.state', state, { shouldDirty: true, shouldValidate: true });
    form.setValue('address.zip', zip, { shouldDirty: true, shouldValidate: true });

    if (!isNaN(lat)) form.setValue('address.lat', lat, { shouldDirty: true });
    if (!isNaN(lng)) form.setValue('address.lng', lng, { shouldDirty: true });

    form.trigger(['address.street', 'address.city', 'address.state', 'address.zip']);

    toast({
      title: "AusPost Location Selected",
      description: `Prefilled address details for ${loc.name || suburb}.`,
    });
  }, [form, customerState, toast]);

  const handleInputChange = useCallback((value: string) => {
    if (autocompleteService.current && value.trim()) {
        autocompleteService.current.getPlacePredictions(
            { 
                input: value, 
                componentRestrictions: { country: 'au' }
            },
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

  const handlePredictionSelect = useCallback((prediction: google.maps.places.AutocompletePrediction) => {
    if (!placesService.current) return;
    
    placesService.current.getDetails(
        {
            placeId: prediction.place_id,
            fields: ['address_components', 'geometry', 'formatted_address', 'name'],
        },
        async (place, status) => {
            if (status === google.maps.places.PlacesServiceStatus.OK && place) {
                if (place.address_components) {
                    const parsedData = parseAddressComponents(place.address_components);
                    
                    let street = parsedData.street || '';
                    if (!street && place.formatted_address) {
                        const parts = place.formatted_address.split(',');
                        if (parts.length > 0) {
                            street = parts[0].trim();
                        }
                    }
                    if (!street && place.name) {
                        street = place.name;
                    }

                    form.setValue('address.street', street, { shouldValidate: true, shouldDirty: true });
                    form.setValue('address.city', parsedData.city || '', { shouldValidate: true, shouldDirty: true });
                    form.setValue('address.state', parsedData.state || '', { shouldValidate: true, shouldDirty: true });
                    form.setValue('address.zip', parsedData.zip || '', { shouldValidate: true, shouldDirty: true });
                    form.setValue('address.country', parsedData.country || 'Australia', { shouldValidate: true, shouldDirty: true });
                }
                if (place.geometry?.location) {
                    form.setValue('address.lat', place.geometry.location.lat(), { shouldDirty: true });
                    form.setValue('address.lng', place.geometry.location.lng(), { shouldDirty: true });
                }
                
                setPredictions([]);
                setIsFocused(false);
                
                await form.trigger(['address.street', 'address.city', 'address.state', 'address.zip', 'address.country']);
            }
        }
    );
  }, [form]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (isSignedCustomer(lead) && !canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({
        variant: "destructive",
        title: "Permission Denied",
        description: "Only admins can edit addresses for signed customers.",
      });
      return;
    }

    const hasPrimaryPoInput = Boolean(
      values.boxNumber?.trim() ||
      values.address?.street?.trim() ||
      values.address?.city?.trim() ||
      values.address?.zip?.trim()
    );

    if (hasPrimaryPoInput) {
      if (!values.boxNumber?.trim()) {
        form.setError("boxNumber", { type: "manual", message: "Box number is required" });
        return;
      }
      if (!values.address?.street?.trim()) {
        form.setError("address.street", { type: "manual", message: "Post Office location is required" });
        return;
      }
      if (!values.address?.city?.trim()) {
        form.setError("address.city", { type: "manual", message: "Suburb is required" });
        return;
      }
      if (!values.address?.state?.trim()) {
        form.setError("address.state", { type: "manual", message: "State is required" });
        return;
      }
      if (!values.address?.zip?.trim()) {
        form.setError("address.zip", { type: "manual", message: "Postcode is required" });
        return;
      }
    } else if (extraPoBoxes.length === 0 && amStreetAddresses.length === 0) {
      form.setError("boxNumber", { type: "manual", message: "Enter at least one PO Box or AM Street address" });
      return;
    }

    for (let i = 0; i < extraPoBoxes.length; i++) {
      const entry = extraPoBoxes[i];
      if (!entry.boxNumber?.trim() || !entry.address.street?.trim() || !entry.address.city?.trim() || !entry.address.state?.trim() || !entry.address.zip?.trim()) {
        toast({
          variant: "destructive",
          title: `Incomplete PO Box #${i + 2}`,
          description: "Please enter a Box Number and Post Office address (street, suburb, state, postcode) for each additional PO Box.",
        });
        return;
      }
    }

    for (let i = 0; i < amStreetAddresses.length; i++) {
      const entry = amStreetAddresses[i];
      if (!entry.street?.trim() || !entry.city?.trim() || !entry.state?.trim() || !entry.zip?.trim()) {
        toast({
          variant: "destructive",
          title: `Incomplete AM Street Address #${i + 1}`,
          description: "Please select or enter a complete street address for each AM Street entry.",
        });
        return;
      }
    }

    try {
      let updatedPostalAddress: any = undefined;
      const updateData: Record<string, any> = {};

      if (hasPrimaryPoInput) {
        const selectedPartnerLoc = partnerLocations.find(l => l.id === values.partnerLocationId || l.internalId === values.partnerLocationId);
        const partnerLocName = selectedPartnerLoc ? (selectedPartnerLoc.name || selectedPartnerLoc.locationName || '') : '';

        updatedPostalAddress = {
          attention: values.address.attention?.trim() || undefined,
          address1: `${values.boxType} ${values.boxNumber.trim()}`,
          street: values.address.street.trim(),
          city: values.address.city.trim(),
          state: values.address.state.trim(),
          zip: values.address.zip.trim(),
          country: values.address.country || "Australia",
          lat: values.address.lat ?? undefined,
          lng: values.address.lng ?? undefined,
          partnerLocationId: values.partnerLocationId || undefined,
          partnerLocationName: partnerLocName || undefined,
        };

        updateData.postalAddress = updatedPostalAddress;
        if (values.partnerLocationId) {
          updateData.partnerLocationId = values.partnerLocationId;
          if (selectedPartnerLoc) {
            updateData.partnerLocation = selectedPartnerLoc;
          }
        }
        if (partnerLocName) {
          updateData.partnerLocationName = partnerLocName;
        }
        await updateLeadDetails(lead.id, lead, updateData);
      }

      // Sync Additional PO Box entries (tag: 'PO Box')
      const keptExtraPoIds = new Set(extraPoBoxes.map(e => e.existingDocId).filter(Boolean) as string[]);
      for (const oldId of initialExtraPoBoxIds) {
        if (!keptExtraPoIds.has(oldId)) {
          await deleteAdditionalAddress(lead.id, oldId, effectiveIsCompany);
        }
      }
      for (const entry of extraPoBoxes) {
        const matchedPartner = partnerLocations.find(l => l.id === entry.partnerLocationId || l.internalId === entry.partnerLocationId);
        const pName = matchedPartner ? (matchedPartner.name || matchedPartner.locationName || '') : (entry.partnerLocationName || '');
        const payload = {
          tag: 'PO Box',
          attention: entry.attention?.trim() || undefined,
          address1: `${entry.boxType || 'PO Box'} ${entry.boxNumber.trim()}`,
          street: entry.address.street.trim(),
          city: entry.address.city.trim(),
          state: entry.address.state.trim(),
          zip: entry.address.zip.trim(),
          country: entry.address.country || 'Australia',
          lat: entry.address.lat ?? undefined,
          lng: entry.address.lng ?? undefined,
          partnerLocationId: entry.partnerLocationId || undefined,
          partnerLocationName: pName || undefined,
        };
        if (entry.existingDocId) {
          await updateAdditionalAddress(lead.id, entry.existingDocId, payload, effectiveIsCompany);
        } else {
          await addAdditionalAddress(lead.id, payload, effectiveIsCompany);
        }
      }

      // Sync AM Street entries (tag: 'AM Street')
      const keptAmStreetIds = new Set(amStreetAddresses.map(e => e.existingDocId).filter(Boolean) as string[]);
      for (const oldId of initialAmStreetIds) {
        if (!keptAmStreetIds.has(oldId)) {
          await deleteAdditionalAddress(lead.id, oldId, effectiveIsCompany);
        }
      }
      for (const entry of amStreetAddresses) {
        const payload = {
          tag: 'AM Street',
          attention: entry.attention?.trim() || undefined,
          address1: entry.address1?.trim() || undefined,
          street: entry.street.trim(),
          city: entry.city.trim(),
          state: entry.state.trim(),
          zip: entry.zip.trim(),
          country: entry.country || 'Australia',
          lat: entry.lat ?? undefined,
          lng: entry.lng ?? undefined,
        };
        if (entry.existingDocId) {
          await updateAdditionalAddress(lead.id, entry.existingDocId, payload, effectiveIsCompany);
        } else {
          await addAdditionalAddress(lead.id, payload, effectiveIsCompany);
        }
      }

      onLeadUpdated(updateData, lead);
      if (onAddressesUpdated) {
        await onAddressesUpdated();
      }

      const mergedSiteAddress = {
          ...lead.address,
          lat: lead.latitude,
          lng: lead.longitude,
      };

      const shouldSyncNetSuite = isAdmin ? syncWithNetSuite : true;

      if (shouldSyncNetSuite) {
        await sendAddressUpdateToNetSuite({
          leadId: lead.id,
          address: mergedSiteAddress,
          ...(updatedPostalAddress ? { postalAddress: updatedPostalAddress, tag: "postal", partnerLocationId: values.partnerLocationId || undefined } : {}),
        })
      }

      toast({
        title: "Addresses Updated",
        description: shouldSyncNetSuite
          ? "PO Box and AM Street address details have been saved and synced to NetSuite."
          : "PO Box and AM Street address details have been saved.",
      })
      onOpenChange(false)
    } catch (error) {
      console.error("Failed to update postal address:", error)
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to save postal address. Please try again.",
      })
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-card border">
        <DialogHeader>
          <DialogTitle>Edit Postal / PO Box &amp; AM Street Addresses</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div ref={dummyDivRef} className="hidden" />

            <FormField
              control={form.control}
              name="address.attention"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Attention (Optional)</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. Accounts Payable / John Smith" {...field} value={field.value ?? ""} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="boxType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Box Type*</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {boxTypes.map((type) => (
                          <SelectItem key={type} value={type}>{type}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="boxNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Box Number*</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. 1234" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* AusPost Partner Location Selector & Suburb Search */}
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center justify-between">
                <FormLabel className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                  <Building2 className="h-4 w-4 text-primary" />
                  Select Partner AusPost Location
                </FormLabel>
                {customerState && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-primary/10 text-primary">
                    State: {customerState}
                  </span>
                )}
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Search by suburb or location name..."
                  value={suburbSearch}
                  onChange={(e) => setSuburbSearch(e.target.value)}
                  className="pl-9 pr-14 bg-background h-9 text-xs"
                />
                {suburbSearch && (
                  <button
                    type="button"
                    onClick={() => setSuburbSearch('')}
                    className="absolute right-2.5 top-2.5 text-xs text-muted-foreground hover:text-foreground font-medium"
                  >
                    Clear
                  </button>
                )}
              </div>

              {loadingLocations ? (
                <div className="flex items-center justify-center py-3 text-xs text-muted-foreground gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  Loading Australia Post locations...
                </div>
              ) : (
                <FormField
                  control={form.control}
                  name="partnerLocationId"
                  render={({ field }) => (
                    <FormItem>
                      <Select
                        onValueChange={(val) => {
                          field.onChange(val);
                          const match = partnerLocations.find(l => l.id === val || l.internalId === val);
                          if (match) {
                            handleSelectPartnerLocation(match);
                          }
                        }}
                        value={field.value || ""}
                      >
                        <FormControl>
                          <SelectTrigger className="bg-background text-xs">
                            <SelectValue placeholder={filteredLocations.length > 0 ? "Select AusPost location in state..." : "No matching AusPost locations found"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-h-60">
                          {filteredLocations.length === 0 ? (
                            <div className="p-3 text-xs text-center text-muted-foreground">
                              No Australia Post locations found{suburbSearch ? ` matching "${suburbSearch}"` : ''}{customerState ? ` in ${customerState}` : ''}.
                            </div>
                          ) : (
                            filteredLocations.map((loc) => {
                              const locId = loc.id || loc.internalId;
                              const name = loc.name || loc.locationName || 'AusPost Location';
                              const suburb = loc.suburb || loc.city || '';
                              const postcode = loc.postCode || loc.postcode || loc.zip || '';
                              const addr = loc.address1 || loc.street || '';
                              const dist = loc.distanceKm !== null && loc.distanceKm !== undefined ? ` (${loc.distanceKm.toFixed(1)} km)` : '';

                              return (
                                <SelectItem key={locId} value={locId}>
                                  <div className="flex flex-col text-left py-0.5">
                                    <span className="font-medium text-xs">
                                      {name} {suburb ? `(${suburb})` : ''} {dist}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">
                                      {[addr, suburb, loc.state, postcode].filter(Boolean).join(', ')}
                                    </span>
                                  </div>
                                </SelectItem>
                              );
                            })
                          )}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            <FormField
              control={form.control}
              name="address.street"
              render={({ field }) => (
                <FormItem className="relative">
                  <FormLabel>Post Office Address / Location*</FormLabel>
                  <FormControl>
                    <Input 
                      {...field} 
                      onChange={(e) => {
                        field.onChange(e);
                        handleInputChange(e.target.value);
                      }}
                      onFocus={() => setIsFocused(true)}
                      onBlur={() => {
                        setTimeout(() => setIsFocused(false), 200);
                      }}
                      placeholder="Start typing Post Office street address..." 
                      autoComplete="off"
                    />
                  </FormControl>
                  {isFocused && predictions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-[100] mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-md">
                      {predictions.map((pred) => (
                        <button
                          key={pred.place_id}
                          type="button"
                          className="w-full px-4 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handlePredictionSelect(pred);
                          }}
                        >
                          {pred.description}
                        </button>
                      ))}
                    </div>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="address.city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Suburb*</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Ferryden Park" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="address.state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>State*</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. SA" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="address.zip"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Postcode*</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. 5010" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="address.country"
                render={({ field }) => (
                  <FormItem className="hidden">
                    <FormLabel>Country</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Additional PO Boxes (same or different Post Office addresses) */}
            <div className="pt-4 border-t space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <Inbox className="h-4 w-4 text-[#095c7b]" />
                    Additional PO Boxes ({extraPoBoxes.length})
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Add extra PO Box numbers at the same or different Post Office locations.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs font-semibold shrink-0"
                  onClick={() => {
                    setExtraPoBoxes((prev) => [
                      ...prev,
                      {
                        localId: `extra-po-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        boxType: 'PO Box',
                        boxNumber: '',
                        partnerLocationId: '',
                        partnerLocationName: '',
                        suburbSearch: '',
                        address: {
                          street: '',
                          city: '',
                          state: customerState || '',
                          zip: '',
                          country: 'Australia',
                        },
                      },
                    ]);
                  }}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add PO Box
                </Button>
              </div>

              {extraPoBoxes.map((entry, idx) => {
                const entryFilteredLocs = (() => {
                  const q = (entry.suburbSearch || entry.address.city || '').trim().toLowerCase();
                  if (!q) return partnerLocations;
                  return partnerLocations.filter((loc) => {
                    const sub = (loc.suburb || loc.city || '').toLowerCase();
                    const pc = (loc.postCode || loc.postcode || loc.zip || '').toLowerCase();
                    const nm = (loc.name || loc.locationName || '').toLowerCase();
                    const st = (loc.address1 || loc.street || '').toLowerCase();
                    return sub.includes(q) || pc.includes(q) || nm.includes(q) || st.includes(q);
                  });
                })();

                return (
                  <div key={entry.localId} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">
                        PO Box #{idx + 2}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {form.getValues("address.street") && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[11px] text-[#095c7b] hover:bg-[#095c7b]/10"
                            onClick={() => {
                              const primaryAddr = form.getValues("address");
                              const primaryLocId = form.getValues("partnerLocationId") || '';
                              const matched = partnerLocations.find(l => l.id === primaryLocId || l.internalId === primaryLocId);
                              setExtraPoBoxes((prev) =>
                                prev.map((item) =>
                                  item.localId === entry.localId
                                    ? {
                                        ...item,
                                        partnerLocationId: primaryLocId,
                                        partnerLocationName: matched ? (matched.name || matched.locationName || '') : '',
                                        address: {
                                          street: primaryAddr.street || '',
                                          city: primaryAddr.city || '',
                                          state: primaryAddr.state || '',
                                          zip: primaryAddr.zip || '',
                                          country: primaryAddr.country || 'Australia',
                                          lat: primaryAddr.lat ?? undefined,
                                          lng: primaryAddr.lng ?? undefined,
                                        },
                                      }
                                    : item
                                )
                              );
                            }}
                          >
                            <Copy className="h-3 w-3 mr-1" />
                            Same PO as #1
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:bg-destructive/10"
                          onClick={() => setExtraPoBoxes((prev) => prev.filter((item) => item.localId !== entry.localId))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium">Box Type*</label>
                        <Select
                          value={entry.boxType}
                          onValueChange={(val) =>
                            setExtraPoBoxes((prev) =>
                              prev.map((item) => (item.localId === entry.localId ? { ...item, boxType: val } : item))
                            )
                          }
                        >
                          <SelectTrigger className="bg-white h-9 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {boxTypes.map((type) => (
                              <SelectItem key={type} value={type}>{type}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium">Box Number*</label>
                        <Input
                          className="bg-white h-9 text-xs"
                          placeholder="e.g. 5678"
                          value={entry.boxNumber}
                          onChange={(e) =>
                            setExtraPoBoxes((prev) =>
                              prev.map((item) => (item.localId === entry.localId ? { ...item, boxNumber: e.target.value } : item))
                            )
                          }
                        />
                      </div>
                    </div>

                    <Input
                      className="bg-white h-8 text-xs"
                      placeholder="Attention (Optional, e.g. Accounts Payable)"
                      value={entry.attention || ''}
                      onChange={(e) =>
                        setExtraPoBoxes((prev) =>
                          prev.map((item) => (item.localId === entry.localId ? { ...item, attention: e.target.value } : item))
                        )
                      }
                    />

                    <div className="space-y-2 rounded-md border bg-white/80 p-2.5">
                      <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-primary" />
                        Select Partner AusPost Location (Optional)
                      </div>
                      <Input
                        type="text"
                        placeholder="Search suburb or Post Office name..."
                        value={entry.suburbSearch}
                        onChange={(e) =>
                          setExtraPoBoxes((prev) =>
                            prev.map((item) => (item.localId === entry.localId ? { ...item, suburbSearch: e.target.value } : item))
                          )
                        }
                        className="h-8 text-xs bg-white"
                      />
                      <Select
                        value={entry.partnerLocationId || ''}
                        onValueChange={(val) => {
                          const match = partnerLocations.find(l => l.id === val || l.internalId === val);
                          if (!match) return;
                          const lat = parseFloat(match.lat || match.latitude);
                          const lng = parseFloat(match.lng || match.longitude);
                          setExtraPoBoxes((prev) =>
                            prev.map((item) =>
                              item.localId === entry.localId
                                ? {
                                    ...item,
                                    partnerLocationId: val,
                                    partnerLocationName: match.name || match.locationName || '',
                                    address: {
                                      street: match.address1 || match.street || match.address || match.name || '',
                                      city: match.suburb || match.city || '',
                                      state: match.state || customerState || '',
                                      zip: match.postCode || match.postcode || match.zip || '',
                                      country: 'Australia',
                                      lat: !isNaN(lat) ? lat : undefined,
                                      lng: !isNaN(lng) ? lng : undefined,
                                    },
                                  }
                                : item
                            )
                          );
                        }}
                      >
                        <SelectTrigger className="bg-white h-8 text-xs">
                          <SelectValue placeholder="Choose AusPost location..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-56">
                          {entryFilteredLocs.map((loc) => {
                            const locId = loc.id || loc.internalId;
                            const name = loc.name || loc.locationName || 'AusPost Location';
                            const suburb = loc.suburb || loc.city || '';
                            const postcode = loc.postCode || loc.postcode || loc.zip || '';
                            return (
                              <SelectItem key={locId} value={locId} className="text-xs">
                                {name} {suburb ? `(${suburb} ${postcode})` : ''}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>

                    <GoogleAddressInput
                      label="Or Search Post Office Address*"
                      placeholder="Type Post Office street address..."
                      required={false}
                      initialAddress={entry.address.street ? entry.address : undefined}
                      onAddressSelect={(parsed) => {
                        setExtraPoBoxes((prev) =>
                          prev.map((item) =>
                            item.localId === entry.localId
                              ? {
                                  ...item,
                                  address: {
                                    street: parsed.street || parsed.address1 || '',
                                    city: parsed.city || '',
                                    state: parsed.state || '',
                                    zip: parsed.zip || '',
                                    country: parsed.country || 'Australia',
                                    lat: parsed.lat,
                                    lng: parsed.lng,
                                  },
                                }
                              : item
                          )
                        );
                      }}
                    />

                    <div className="grid grid-cols-3 gap-2">
                      <Input
                        className="bg-white h-8 text-xs"
                        placeholder="Suburb*"
                        value={entry.address.city}
                        onChange={(e) =>
                          setExtraPoBoxes((prev) =>
                            prev.map((item) =>
                              item.localId === entry.localId
                                ? { ...item, address: { ...item.address, city: e.target.value } }
                                : item
                            )
                          )
                        }
                      />
                      <Input
                        className="bg-white h-8 text-xs"
                        placeholder="State*"
                        value={entry.address.state}
                        onChange={(e) =>
                          setExtraPoBoxes((prev) =>
                            prev.map((item) =>
                              item.localId === entry.localId
                                ? { ...item, address: { ...item.address, state: e.target.value } }
                                : item
                            )
                          )
                        }
                      />
                      <Input
                        className="bg-white h-8 text-xs"
                        placeholder="Postcode*"
                        value={entry.address.zip}
                        onChange={(e) =>
                          setExtraPoBoxes((prev) =>
                            prev.map((item) =>
                              item.localId === entry.localId
                                ? { ...item, address: { ...item.address, zip: e.target.value } }
                                : item
                            )
                          )
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Multiple AM Street Addresses */}
            <div className="pt-4 border-t space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-[#095c7b]" />
                    AM Street Addresses ({amStreetAddresses.length})
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Add one or more AM Street collection/delivery addresses.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs font-semibold shrink-0"
                  onClick={() => {
                    setAmStreetAddresses((prev) => [
                      ...prev,
                      {
                        localId: `am-street-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        address1: '',
                        street: '',
                        city: '',
                        state: '',
                        zip: '',
                        country: 'Australia',
                      },
                    ]);
                  }}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add AM Street
                </Button>
              </div>

              {amStreetAddresses.map((entry, idx) => (
                <div key={entry.localId} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      AM Street Address #{idx + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:bg-destructive/10"
                      onClick={() => setAmStreetAddresses((prev) => prev.filter((item) => item.localId !== entry.localId))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <GoogleAddressInput
                    label="Street Address*"
                    placeholder="Type AM Street address..."
                    required={false}
                    initialAddress={entry.street ? entry : undefined}
                    onAddressSelect={(parsed) => {
                      setAmStreetAddresses((prev) =>
                        prev.map((item) =>
                          item.localId === entry.localId
                            ? {
                                ...item,
                                street: parsed.street || parsed.address1 || '',
                                city: parsed.city || '',
                                state: parsed.state || '',
                                zip: parsed.zip || '',
                                country: parsed.country || 'Australia',
                                lat: parsed.lat,
                                lng: parsed.lng,
                              }
                            : item
                        )
                      );
                    }}
                  />

                  <Input
                    className="bg-white h-8 text-xs"
                    placeholder="Suite / Unit / Level (Optional)"
                    value={entry.address1 || ''}
                    onChange={(e) =>
                      setAmStreetAddresses((prev) =>
                        prev.map((item) =>
                          item.localId === entry.localId ? { ...item, address1: e.target.value } : item
                        )
                      )
                    }
                  />
                  <Input
                    className="bg-white h-8 text-xs"
                    placeholder="Attention (Optional, e.g. John Smith)"
                    value={entry.attention || ''}
                    onChange={(e) =>
                      setAmStreetAddresses((prev) =>
                        prev.map((item) =>
                          item.localId === entry.localId ? { ...item, attention: e.target.value } : item
                        )
                      )
                    }
                  />
                </div>
              ))}
            </div>

            {isAdmin && (
              <NetSuiteSyncToggle
                id="edit-postal-address-netsuite-sync"
                checked={syncWithNetSuite}
                onCheckedChange={setSyncWithNetSuite}
                disabled={form.formState.isSubmitting}
              />
            )}

            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Saving..." : "Save Address"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

