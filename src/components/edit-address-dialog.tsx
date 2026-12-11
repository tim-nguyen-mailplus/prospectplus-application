'use client'

import { useEffect, useState, useCallback } from "react"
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
import { Form } from "@/components/ui/form"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { canEditSignedCustomerAddress, isAdminUser, isSignedCustomer } from "@/lib/lead-permissions"
import { updateLeadDetails, logActivity } from "@/services/firebase"
import { sendAddressUpdateToNetSuite, sendCompanyCustomerUpdateToNetSuite } from "@/services/netsuite"
import type { Lead, UserProfile, Address } from "@/lib/types"
import { AddressAutocomplete } from "./address-autocomplete"
import { NetSuiteSyncToggle } from "./netsuite-sync-toggle"
import { firestore } from "@/lib/firebase"
import { collection, getDocs } from "firebase/firestore"
import { AlertTriangle, CheckCircle2, Mail, Loader2 } from "lucide-react"
import { authFetch } from '@/lib/auth-fetch';

function matchFranchiseesForAddress(
  franchisees: any[],
  city?: string | null,
  state?: string | null,
  zip?: string | null
): any[] {
  const cityLower = (city || '').trim().toLowerCase();
  const stateLower = (state || '').trim().toLowerCase();
  const zipLower = (zip || '').trim().toLowerCase();

  if (!cityLower || !stateLower || !zipLower) return [];

  const matchesList = (tList: any[]) => {
    if (!Array.isArray(tList)) return false;
    return tList.some((t: any) => {
      const subStr = (t.suburbs || t.suburb || '').toLowerCase().trim();
      const subMatch =
        subStr === cityLower ||
        subStr.split(',').map((s: string) => s.trim()).includes(cityLower);
      const stateMatch = (t.state || '').toLowerCase().trim() === stateLower;
      const zipMatch = String(t.post_code ?? t.postcode ?? '').toLowerCase().trim() === zipLower;
      return subMatch && stateMatch && zipMatch;
    });
  };

  return franchisees.filter(
    (f) => matchesList(f.territoryJson) || matchesList(f.ausPostSuburbsJson)
  );
}

const formSchema = z.object({
  address: z.object({
    attention: z.string().nullish(),
    address1: z.string().nullish(),
    street: z.string().min(1, "Street is required"),
    city: z.string().nullish(),
    state: z.string().nullish(),
    zip: z.string().nullish(),
    country: z.string().default("Australia"),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
  })
})

function getInitialAddress(lead: Lead) {
  let addrObj: any = lead.address;
  if (typeof addrObj !== 'object' || addrObj === null) {
    addrObj = {};
  }
  const clean = (val: any) => (val === "undefined" || !val ? "" : String(val));

  return {
    attention: clean(addrObj.attention),
    address1: clean(addrObj.address1 || (lead as any).unit || (lead as any).level || (lead as any).suite),
    street: clean(addrObj.street || (typeof lead.address === 'string' ? lead.address : '') || (lead as any).street),
    city: clean(addrObj.city || (lead as any).suburb || (lead as any).city),
    state: clean(addrObj.state || (lead as any).state),
    zip: clean(addrObj.zip || (lead as any).postcode || (lead as any).zip),
    country: clean(addrObj.country) || "Australia",
    lat: lead.latitude ?? addrObj.lat ?? undefined,
    lng: lead.longitude ?? addrObj.lng ?? undefined,
  };
}

interface EditAddressDialogProps {
  lead: Lead
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onLeadUpdated: (updatedLead: Partial<Lead>, oldLead: Lead) => void
  userProfile?: UserProfile | null
  isSuperAdmin?: boolean
}

export function EditAddressDialog({
  lead,
  isOpen,
  onOpenChange,
  onLeadUpdated,
  userProfile: userProfileProp,
  isSuperAdmin: isSuperAdminProp,
}: EditAddressDialogProps) {
  const { toast } = useToast()
  const { userProfile: authUserProfile, isSuperAdmin: authIsSuperAdmin } = useAuth()
  const userProfile = userProfileProp ?? authUserProfile
  const isSuperAdmin = isSuperAdminProp ?? authIsSuperAdmin

  const isSigned = isSignedCustomer(lead)
  const canEditThisSignedCustomer = !isSigned || canEditSignedCustomerAddress(userProfile, isSuperAdmin)
  const isAdmin = isAdminUser(userProfile, isSuperAdmin)

  const [franchiseesList, setFranchiseesList] = useState<any[]>([])
  const [isCheckingTerritory, setIsCheckingTerritory] = useState(false)
  const [matchedFranchisees, setMatchedFranchisees] = useState<any[]>([])
  const [territoryCheckDone, setTerritoryCheckDone] = useState(false)
  const [selectedFranchiseeId, setSelectedFranchiseeId] = useState<string>('')
  const [emailSending, setEmailSending] = useState(false)
  const [emailSent, setEmailSent] = useState(false)
  const [syncWithNetSuite, setSyncWithNetSuite] = useState(false)

  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.role === 'user';

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      address: getInitialAddress(lead),
    },
  })

  const loadFranchisees = useCallback(async () => {
    if (franchiseesList.length > 0) return franchiseesList;
    const snap = await getDocs(collection(firestore, 'franchisees'));
    const loaded = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
    setFranchiseesList(loaded);
    return loaded;
  }, [franchiseesList]);

  const checkTerritory = useCallback(async (city?: string | null, state?: string | null, zip?: string | null) => {
    if (!city?.trim() || !state?.trim() || !zip?.trim()) {
      setMatchedFranchisees([]);
      setTerritoryCheckDone(false);
      return;
    }
    setIsCheckingTerritory(true);
    try {
      const franchisees = await loadFranchisees();
      const matches = matchFranchiseesForAddress(franchisees, city, state, zip);

      setMatchedFranchisees(matches);
      setTerritoryCheckDone(true);
      if (matches.length > 0) {
        setSelectedFranchiseeId((prev) => {
          const stillExists = matches.some(
            (m) => String(m.internalId || m.id) === prev
          );
          return stillExists ? prev : String(matches[0].internalId || matches[0].id);
        });
      } else {
        setSelectedFranchiseeId('');
      }
    } catch (error) {
      console.error('Error checking territory:', error);
    } finally {
      setIsCheckingTerritory(false);
    }
  }, [loadFranchisees]);

  useEffect(() => {
    if (isOpen) {
      const initial = getInitialAddress(lead);
      form.reset({
        address: initial,
      })
      setMatchedFranchisees([])
      setTerritoryCheckDone(false)
      setSelectedFranchiseeId('')
      setEmailSent(false)
      setSyncWithNetSuite(false)

      if (initial.city && initial.state && initial.zip) {
        checkTerritory(initial.city, initial.state, initial.zip);
      }
    }
  }, [isOpen, lead, form, checkTerritory])

  const watchedCity = form.watch('address.city');
  const watchedState = form.watch('address.state');
  const watchedZip = form.watch('address.zip');

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      if (watchedCity?.trim() && watchedState?.trim() && watchedZip?.trim()) {
        checkTerritory(watchedCity, watchedState, watchedZip);
      } else {
        setMatchedFranchisees([]);
        setTerritoryCheckDone(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [isOpen, watchedCity, watchedState, watchedZip, checkTerritory]);

  const handleAddressSelect = (parsed: Address) => {
    if (parsed.city && parsed.state && parsed.zip) {
      checkTerritory(parsed.city, parsed.state, parsed.zip);
    }
  };

  const handleSendConfirmationEmail = async () => {
    setEmailSending(true);
    try {
      const currentAddrStr = lead.address ? `${lead.address.street || ''}, ${lead.address.city || ''} ${lead.address.state || ''} ${lead.address.zip || ''}`.trim() : 'N/A';
      const formVals = form.getValues().address;
      const newAddrStr = `${formVals.street}, ${formVals.city} ${formVals.state} ${formVals.zip}`.trim();
      const matchedNames = matchedFranchisees.map(m => m.name || m.franchiseeName || m.id).join(', ');

      const res = await authFetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'lead_address_check',
          payload: {
            leadId: lead.id,
            companyName: lead.companyName,
            oldAddress: currentAddrStr,
            newAddress: newAddrStr,
            requesterName: userProfile?.displayName || userProfile?.name || 'User',
            requesterEmail: userProfile?.email || 'N/A',
            matchedFranchisees: matchedNames,
          }
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setEmailSent(true);
        toast({
          title: 'Email Sent',
          description: 'Notification email sent to Aleyna & Ankith for address confirmation.',
        });
      } else {
        throw new Error(data.message || 'Failed to send email.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Email Error',
        description: err.message || 'Failed to send notification email.',
      });
    } finally {
      setEmailSending(false);
    }
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (!canEditThisSignedCustomer) {
      toast({
        variant: "destructive",
        title: "Permission Denied",
        description: "Only admins can edit addresses for signed customers.",
      });
      return;
    }

    try {
      const addressUpdate: Address = {
        attention: values.address.attention?.trim() || undefined,
        street: values.address.street || '',
        city: values.address.city || '',
        state: values.address.state || '',
        zip: values.address.zip || '',
        country: values.address.country || 'Australia',
        address1: values.address.address1 ?? undefined,
        lat: values.address.lat ?? lead.latitude ?? undefined,
        lng: values.address.lng ?? lead.longitude ?? undefined,
        partnerLocationId: (values.address as any).partnerLocationId ?? lead.address?.partnerLocationId,
        partnerLocationName: (values.address as any).partnerLocationName ?? lead.address?.partnerLocationName,
      };

      const payload: Partial<Lead> & Record<string, any> = {
        address: addressUpdate,
        street: addressUpdate.street || '',
        city: addressUpdate.city || '',
        state: addressUpdate.state || '',
        zip: addressUpdate.zip || '',
        address1: addressUpdate.address1 || '',
      };

      if (values.address.lat != null && values.address.lng != null) {
        payload.latitude = values.address.lat;
        payload.longitude = values.address.lng;
      }

      let activityNote = `Site address updated to ${addressUpdate.street}, ${addressUpdate.city} ${addressUpdate.state} ${addressUpdate.zip}.`;

      let finalMatches = matchedFranchisees;
      let finalTerritoryCheckDone = territoryCheckDone;

      if (!isSigned && addressUpdate.city?.trim() && addressUpdate.state?.trim() && addressUpdate.zip?.trim()) {
        const franchisees = await loadFranchisees();
        finalMatches = matchFranchiseesForAddress(
          franchisees,
          addressUpdate.city,
          addressUpdate.state,
          addressUpdate.zip
        );
        finalTerritoryCheckDone = true;
      }

      if (!isSigned && finalTerritoryCheckDone) {
        if (finalMatches.length > 1) {
          if (isUserRole) {
            payload.status = 'Address Check';
            payload.customerStatus = 'Address Check';
            activityNote += ` Multiple franchisees match. Status updated to Address Check (Waiting on Aleyna confirmation).`;
          } else {
            const chosen = finalMatches.find(m => String(m.id) === selectedFranchiseeId || String(m.internalId) === selectedFranchiseeId) || finalMatches[0];
            const chosenName = chosen.name || chosen.franchiseeName || chosen.id;
            const chosenId = chosen.internalId || chosen.id;
            payload.franchisee = chosenName;
            payload.franchisee_id = chosenId;
            activityNote += ` Mapped franchisee set to ${chosenName}.`;
          }
        } else if (finalMatches.length === 0) {
          payload.status = 'Lost';
          payload.customerStatus = 'Lost';
          payload.statusReason = 'Out of Territory';
          payload.cancellationTheme = 'Business Changes';
          payload.cancellationThemeId = '5';
          payload.cancellationCategory = 'Relocating the business';
          payload.cancellationWhyId = '4';
          payload.cancellationReason = 'Moving locations to a non-serviceable area';
          payload.cancellationReasonId = '9';
          payload.cancellationdate = new Date().toISOString().split('T')[0];
          activityNote += ` Out of territory. Status changed to Lost (Out of Territory).`;
        } else if (finalMatches.length === 1) {
          const matched = finalMatches[0];
          const matchedName = matched.name || matched.franchiseeName || matched.id;
          const matchedId = matched.internalId || matched.id;
          payload.franchisee = matchedName;
          payload.franchisee_id = matchedId;
          activityNote += ` Territory 1-to-1 match. Franchisee updated to ${matchedName}.`;
        }
      }

      await updateLeadDetails(lead.id, lead, payload, { skipActivityLog: true });
      await logActivity(lead.id, { type: 'Update', notes: activityNote, author: userProfile?.displayName || userProfile?.name || 'System' });

      onLeadUpdated(payload, lead);

      const mergedSiteAddress: Address = {
        street: addressUpdate.street || lead.address?.street || '',
        city: addressUpdate.city || lead.address?.city || '',
        state: addressUpdate.state || lead.address?.state || '',
        zip: addressUpdate.zip || lead.address?.zip || '',
        country: addressUpdate.country || lead.address?.country || 'Australia',
        address1: addressUpdate.address1 ?? lead.address?.address1,
        lat: addressUpdate.lat ?? lead.address?.lat,
        lng: addressUpdate.lng ?? lead.address?.lng,
        partnerLocationId: addressUpdate.partnerLocationId ?? lead.address?.partnerLocationId,
        partnerLocationName: addressUpdate.partnerLocationName ?? lead.address?.partnerLocationName,
      };

      const shouldSyncNetSuite = isAdmin ? syncWithNetSuite : true;

      if (shouldSyncNetSuite) {
        await sendAddressUpdateToNetSuite({
          leadId: lead.id,
          address: mergedSiteAddress,
          postalAddress: lead.postalAddress,
        });
      }

      // Also sync updated site address to LocalMile Plus database
      fetch('/api/localmile/sync-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: lead.id,
          syncedBy: userProfile?.displayName || userProfile?.name || 'System (Address Edit)',
          address: mergedSiteAddress,
        }),
      }).catch((err) => {
        console.warn('[EditAddressDialog] Non-fatal error syncing address to LocalMile:', err);
      });

      const effectiveFranchiseeId = String(payload.franchisee_id || lead.franchisee_id || lead.franchisee || '');
      if (shouldSyncNetSuite && effectiveFranchiseeId) {
        await sendCompanyCustomerUpdateToNetSuite({
          internalId: lead.id,
          companyName: lead.companyName || '',
          email: lead.customerServiceEmail || '',
          serviceEmail: lead.customerServiceEmail || '',
          accountsEmail: lead.customerEmail || '',
          phone: lead.customerPhone || '',
          website: lead.websiteUrl || '',
          industry: lead.industryCategory || '',
          franchiseeId: effectiveFranchiseeId,
          prospectPlusId: lead.id,
          abn: (lead as any).abn || '',
          userEmail: userProfile?.email || undefined,
        });
      }

      if (!isSigned && finalTerritoryCheckDone && finalMatches.length === 0) {
        toast({
          variant: "destructive",
          title: "Out of Territory",
          description: "New address is out of territory. Lead status updated to Lost.",
        });
      } else if (!isSigned && finalTerritoryCheckDone && finalMatches.length > 1 && isUserRole) {
        toast({
          title: "Address Check Needed",
          description: "Multiple franchisees service this area. Status set to Address Check.",
        });
      } else {
        toast({
          title: "Address Updated",
          description: "The address details have been saved successfully.",
        });
      }

      onOpenChange(false);
    } catch (error) {
      console.error("Failed to update address:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to save address. Please try again.",
      });
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border overflow-visible">
        <DialogHeader>
          <DialogTitle>Edit Site Address</DialogTitle>
        </DialogHeader>
        {!canEditThisSignedCustomer ? (
          <div className="space-y-4 py-2">
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle className="font-semibold">Admin Access Required</AlertTitle>
              <AlertDescription className="text-xs">
                Only admins can edit addresses for signed customers.
              </AlertDescription>
            </Alert>
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit, (errors) => {
              console.warn("Form validation errors:", errors);
              toast({
                variant: "destructive",
                title: "Validation Error",
                description: "Please ensure all required address fields are complete.",
              });
            })} className="space-y-4">
              <AddressAutocomplete onAddressSelect={handleAddressSelect} />

              {isCheckingTerritory && (
                <div className="flex items-center gap-2 p-3 text-sm bg-muted rounded-md text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  Checking franchisee territory availability...
                </div>
              )}

              {!isCheckingTerritory && territoryCheckDone && (
                <>
                  {matchedFranchisees.length > 1 && (
                    <Alert className="border-amber-300 bg-amber-50 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <AlertTitle className="font-semibold text-amber-900 dark:text-amber-200">
                        Multiple Franchisees Matched
                      </AlertTitle>
                      <AlertDescription className="text-xs space-y-2 mt-1">
                        <p>
                          Multiple franchisees can service this suburb:{" "}
                          <strong className="font-semibold">{matchedFranchisees.map(m => m.name || m.franchiseeName).join(', ')}</strong>.
                        </p>

                        {!isSigned && isUserRole ? (
                          <div className="pt-1 space-y-2">
                            <p className="font-medium text-amber-800 dark:text-amber-300">
                              Waiting on confirmation from Aleyna. Please send notification email below.
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant={emailSent ? "outline" : "default"}
                              disabled={emailSending || emailSent}
                              onClick={handleSendConfirmationEmail}
                              className="w-full gap-1.5"
                            >
                              {emailSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : emailSent ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Mail className="h-3.5 w-3.5" />
                              )}
                              {emailSent ? "Email Sent to Aleyna & Ankith" : "Send Email Notification to Aleyna & Ankith"}
                            </Button>
                          </div>
                        ) : !isSigned ? (
                          <div className="pt-2 space-y-1.5">
                            <Label className="text-xs font-semibold">Select Assigned Franchisee:</Label>
                            <Select value={selectedFranchiseeId} onValueChange={setSelectedFranchiseeId}>
                              <SelectTrigger className="w-full bg-background text-xs h-8">
                                <SelectValue placeholder="Choose franchisee..." />
                              </SelectTrigger>
                              <SelectContent>
                                {matchedFranchisees.map(f => (
                                  <SelectItem key={f.id || f.internalId} value={String(f.internalId || f.id)}>
                                    {f.name || f.franchiseeName} ({f.internalId || f.id})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : null}
                      </AlertDescription>
                    </Alert>
                  )}

                  {matchedFranchisees.length === 0 && (
                    <Alert variant="destructive">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle className="font-semibold">Out of Territory</AlertTitle>
                      <AlertDescription className="text-xs">
                        No franchisee services this suburb, state, and postcode.
                        {!isSigned && (
                          <> Saving will automatically change the lead status to <strong>Lost (Out of Territory)</strong>.</>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                  {matchedFranchisees.length === 1 && (
                    <Alert className="border-emerald-300 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <AlertTitle className="font-semibold">Serviced Territory Matched</AlertTitle>
                      <AlertDescription className="text-xs">
                        This address is serviced by <strong>{matchedFranchisees[0].name || matchedFranchisees[0].franchiseeName}</strong>.
                        {!isSigned && <> Lead will be assigned to this franchisee on save.</>}
                      </AlertDescription>
                    </Alert>
                  )}
                </>
              )}

              {isAdmin && (
                <NetSuiteSyncToggle
                  id="edit-site-address-netsuite-sync"
                  checked={syncWithNetSuite}
                  onCheckedChange={setSyncWithNetSuite}
                  disabled={form.formState.isSubmitting}
                />
              )}

              <div className="flex justify-end gap-2 pt-4 border-t">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={form.formState.isSubmitting || isCheckingTerritory}>
                  {form.formState.isSubmitting ? "Saving..." : "Save Address"}
                </Button>
              </div>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}
