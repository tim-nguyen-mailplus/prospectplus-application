'use client'

import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/hooks/use-toast"
import { sendContactToNetSuite } from "@/services/netsuite"
import { logActivity, upsertLeadContactInFirestore } from "@/services/firebase"
import { provisionLocalMileAccess, provisionShipMateAccess } from "@/lib/contact-portal-access"
import type { Contact } from "@/lib/types"
import { CONTACT_ROLE_OPTIONS, getContactRoleLabel, resolveContactRole } from "@/lib/contact-roles"
import { cn } from "@/lib/utils"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { AlertTriangle, Lock, Pencil } from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import {
  canEditOrDeleteSignedCustomerContacts,
  getContactPortalAccess,
  isFranchiseeRole,
} from "@/lib/lead-permissions"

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

const formSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  email: z.string()
    .email("Invalid email address")
    .refine(isValidRealEmail, { message: "Placeholder emails (like N/A) are not allowed." }),
  phone: z.string().min(1, "Phone number is required"),
  title: z.string().min(1, "Title is required"),
  contactRole: z.enum(
    ["primary", "accounts_payable", "decision_maker", "product_contact", "shopify_contact"],
    { required_error: "Please select a contact role" }
  ),
  accessToLocalMile: z.boolean().default(false),
  accessToShipMate: z.boolean().default(false),
})

interface EditContactFormProps {
  leadId: string
  contact: Contact
  onContactUpdated: (contact: Contact) => void
  onClose: () => void;
  collectionName?: 'leads' | 'companies'
  isSignedCustomer?: boolean
  portalAccessOverride?: ReturnType<typeof getContactPortalAccess> | null
}

export function EditContactForm({ leadId, contact, onContactUpdated, onClose, collectionName = 'leads', isSignedCustomer = false, portalAccessOverride = null }: EditContactFormProps) {
  const { toast } = useToast()
  const { user, userProfile, isSuperAdmin } = useAuth()
  const isFranchisee = isFranchiseeRole(userProfile)
  const localPortalAccess = getContactPortalAccess(contact)
  const portalAccess = portalAccessOverride ?? localPortalAccess
  const [isEmailUnlocked, setIsEmailUnlocked] = useState(!portalAccess.hasAnyAccess)
  const [showEmailWarningDialog, setShowEmailWarningDialog] = useState(false)

  const nameParts = (contact.name || '').trim().split(' ');
  const defaultFirstName = contact.firstName || nameParts[0] || '';
  const defaultLastName = contact.lastName || nameParts.slice(1).join(' ') || '';

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      firstName: defaultFirstName,
      lastName: defaultLastName,
      email: contact.email,
      phone: contact.phone,
      title: contact.title,
      contactRole: resolveContactRole(contact),
      accessToLocalMile: contact.accessToLocalMile === 'yes',
      accessToShipMate: contact.accessToShipMate === 'yes' || contact.shipmateStatus === 'Activated' || contact.shipmateStatus === 'Password Sent',
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (isSignedCustomer && !canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin)) {
      toast({
        variant: "destructive",
        title: "Permission Denied",
        description: "Only Admins and Superadmins can edit contacts for signed customers.",
      })
      return
    }
    try {
      const firstName = values.firstName.trim();
      const lastName = values.lastName.trim();
      const fullName = `${firstName} ${lastName}`.trim();
      const newAccessToLocalMile: 'yes' | 'no' = values.accessToLocalMile ? 'yes' : 'no';
      const newAccessToShipMate: 'yes' | 'no' = values.accessToShipMate ? 'yes' : 'no';

      // If LocalMile access was previously 'yes' and is now being revoked, call the deactivation endpoint
      const hadLocalMileAccess = contact.accessToLocalMile === 'yes';
      const hadShipMateAccess =
        contact.accessToShipMate === 'yes' ||
        contact.shipmateStatus === 'Activated' ||
        contact.shipmateStatus === 'Password Sent';
      if (hadLocalMileAccess && !values.accessToLocalMile && values.email) {
        try {
          console.log(`[Edit Contact] Revoking LocalMile access for ${values.email} (lead: ${leadId})...`);
          await fetch('/api/localmile/deactivate-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: values.email,
              leadId: leadId,
              customer_id: leadId,
            }),
          });
        } catch (deactErr) {
          console.warn('[Edit Contact] Could not deactivate LocalMile user account via API:', deactErr);
        }
      }

      const revokedShipMateFields = hadShipMateAccess && !values.accessToShipMate
        ? {
            shipmateStatus: null as any,
            accountActivated: false,
            createPasswordEmailSent: false,
          }
        : {};

      const isPrimary = values.contactRole === 'primary';
      const isAccountsPayable = values.contactRole === 'accounts_payable';
      const roleLabel = getContactRoleLabel({ contactRole: values.contactRole });

      const updatedContactData: Contact = { 
        ...contact, 
        firstName,
        lastName,
        name: fullName,
        title: values.title,
        email: values.email,
        phone: values.phone,
        contactRole: values.contactRole,
        isPrimary,
        isAccountsPayable,
        accessToLocalMile: newAccessToLocalMile,
        accessToShipMate: newAccessToShipMate,
        ...revokedShipMateFields,
      };

      let response: { success: boolean; message: string; contactId?: string } = {
        success: false,
        message: 'Failed to update contact in NetSuite.',
      };
      try {
        const nsResponse = await sendContactToNetSuite({
          leadId,
          collectionName,
          contact: {
            id: contact.id,
            firstName,
            lastName,
            name: fullName,
            title: values.title,
            email: values.email,
            phone: values.phone,
            contactRole: values.contactRole,
            isPrimary,
            isAccountsPayable,
            accessToLocalMile: newAccessToLocalMile,
            accessToShipMate: newAccessToShipMate,
            ...revokedShipMateFields,
          }
        });
        if (nsResponse && typeof nsResponse === 'object') {
          response = nsResponse;
        } else {
          response = {
            success: false,
            message: 'No response received from server. Please refresh the page and try again.',
          };
        }
      } catch (nsErr: any) {
        response = {
          success: false,
          message: nsErr?.message || 'Failed to update contact in NetSuite.',
        };
      }

      const localMileNote = hadLocalMileAccess && !values.accessToLocalMile
        ? ' (LocalMile access revoked)'
        : !hadLocalMileAccess && values.accessToLocalMile
        ? ' (LocalMile access granted)'
        : '';
      const shipMateNote = hadShipMateAccess && !values.accessToShipMate
        ? ' (ShipMate access revoked)'
        : !hadShipMateAccess && values.accessToShipMate
        ? ' (ShipMate access granted)'
        : '';

      let savedContactId = contact.id;
      let syncedWithNetSuite = true;

      if (!response.success) {
        if (collectionName === 'leads') {
          console.warn(`[EditContactForm] NetSuite contact update failed for lead ${leadId}, saving to Firestore:`, response.message);
          savedContactId = await upsertLeadContactInFirestore(leadId, updatedContactData, {
            contactId: contact.id,
            syncedWithNetSuite: false,
            lastNetSuiteError: response.message,
            activityNotes: `Contact details updated locally (pending NetSuite sync) for ${fullName}. Role: ${roleLabel}, LocalMile: ${newAccessToLocalMile}, ShipMate: ${newAccessToShipMate}${localMileNote}${shipMateNote}`,
            author: user?.displayName || 'Unknown',
          });
          syncedWithNetSuite = false;
        } else {
          throw new Error(response.message || "Failed to update contact in NetSuite.");
        }
      } else {
        if (response.contactId) {
          savedContactId = response.contactId;
        }
        await logActivity(leadId, {
            type: 'Update',
            notes: `Contact details updated for ${fullName}. Role: ${roleLabel}, LocalMile: ${newAccessToLocalMile}, ShipMate: ${newAccessToShipMate}${localMileNote}${shipMateNote}`,
            author: user?.displayName || 'Unknown'
        }, collectionName);
      }

      let finalContact: Contact = {
        ...updatedContactData,
        id: savedContactId,
        syncedWithNetSuite,
      };
      const portalWarnings: string[] = [];

      if (values.accessToShipMate && values.email && (!hadShipMateAccess || !contact.shipmateStatus || contact.shipmateStatus === 'No Access')) {
        const smRes = await provisionShipMateAccess({
          parentId: leadId,
          parentType: collectionName,
          contactId: savedContactId,
          firstName,
          lastName,
          email: values.email,
          phone: values.phone || '',
          userName: user?.displayName || '',
          userEmail: user?.email || '',
        });
        if (smRes.success && smRes.updates) {
          finalContact = { ...finalContact, ...smRes.updates };
        } else if (!smRes.success) {
          portalWarnings.push(`ShipMate: ${smRes.error || 'provisioning failed'}`);
        }
      }

      if (values.accessToLocalMile && values.email && (!hadLocalMileAccess || !contact.localMilePlusAuthLink)) {
        const lmRes = await provisionLocalMileAccess({
          leadId,
          collectionName,
          contactId: savedContactId,
          firstName,
          lastName,
          email: values.email,
          phone: values.phone || '',
          userName: user?.displayName || '',
          userEmail: user?.email || '',
        });
        if (lmRes.success && lmRes.updates) {
          finalContact = { ...finalContact, ...lmRes.updates };
        } else if (!lmRes.success) {
          portalWarnings.push(`LocalMile: ${lmRes.error || 'provisioning failed'}`);
        }
      }

      toast({
        title: syncedWithNetSuite ? "Success" : "Saved Locally",
        description: [
          syncedWithNetSuite
            ? `Contact updated successfully.${localMileNote}${shipMateNote}`
            : `Contact saved locally (pending NetSuite sync).${localMileNote}${shipMateNote}`,
          portalWarnings.length > 0 ? `Portal provisioning warning (${portalWarnings.join('; ')})` : '',
        ].filter(Boolean).join(' '),
      })
      onContactUpdated(finalContact);
      onClose();
    } catch (error: any) {
      console.error("Failed to update contact:", error)
      toast({
        variant: "destructive",
        title: "Error",
        description: error?.message || "Failed to update contact. Please try again.",
      })
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>First Name</FormLabel>
                <FormControl>
                  <Input placeholder="John" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="lastName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Last Name</FormLabel>
                <FormControl>
                  <Input placeholder="Doe" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Job Title</FormLabel>
              <FormControl>
                <Input placeholder="CEO" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between gap-2">
                <FormLabel>Email</FormLabel>
                {portalAccess.hasAnyAccess && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                    <Lock className="h-3 w-3" />
                    {portalAccess.platformLabel} Access
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <FormControl>
                  <Input
                    placeholder="john.doe@example.com"
                    {...field}
                    readOnly={!isEmailUnlocked}
                    className={!isEmailUnlocked ? "bg-slate-100 text-slate-600 cursor-not-allowed" : undefined}
                    onClick={() => {
                      if (!isEmailUnlocked) {
                        setShowEmailWarningDialog(true)
                      }
                    }}
                  />
                </FormControl>
                {portalAccess.hasAnyAccess && !isEmailUnlocked && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 border-amber-300 text-amber-800 hover:bg-amber-50"
                    onClick={() => setShowEmailWarningDialog(true)}
                  >
                    <Pencil className="h-3.5 w-3.5 mr-1.5" />
                    Edit Email
                  </Button>
                )}
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Phone Number</FormLabel>
              <FormControl>
                <Input placeholder="(123) 456-7890" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="contactRole"
          render={({ field }) => (
            <FormItem className="space-y-2 py-1">
              <FormLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Contact Role
              </FormLabel>
              <FormControl>
                <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Contact Role">
                  {CONTACT_ROLE_OPTIONS.map((option) => {
                    const isSelected = field.value === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => field.onChange(option.value)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-md border p-3 text-left transition-colors",
                          isSelected
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "border-border bg-muted/20 hover:bg-muted/40"
                        )}
                      >
                        <span
                          className={cn(
                            "h-4 w-4 shrink-0 rounded-full border flex items-center justify-center",
                            isSelected ? "border-primary" : "border-muted-foreground/50"
                          )}
                        >
                          {isSelected && <span className="h-2 w-2 rounded-full bg-primary" />}
                        </span>
                        <span className="font-semibold text-xs sm:text-sm leading-none">
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {!isFranchisee && (
          <div className="space-y-2 py-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Portal Access
            </p>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="accessToLocalMile"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-emerald-50/40 border-emerald-200">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel className="cursor-pointer font-semibold text-xs sm:text-sm text-emerald-950">LocalMile Access</FormLabel>
                      <p className="text-[11px] text-emerald-700">Parcel Pickup portal login</p>
                    </div>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="accessToShipMate"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-blue-50/40 border-blue-200">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel className="cursor-pointer font-semibold text-xs sm:text-sm text-blue-950">ShipMate Access</FormLabel>
                      <p className="text-[11px] text-blue-700">Courier Shipping portal login</p>
                    </div>
                  </FormItem>
                )}
              />
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving..." : "Save Changes"}
            </Button>
        </div>
      </form>
      <AlertDialog open={showEmailWarningDialog} onOpenChange={setShowEmailWarningDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              {portalAccess.platformLabel} Access Warning
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-700">
              <strong>{contact.name || contact.email}</strong> currently has active{" "}
              <strong>{portalAccess.platformLabel}</strong> access using{" "}
              <strong>{contact.email}</strong>. Changing this email address may affect
              their {portalAccess.platformLabel} portal login and notifications.
              <br />
              <br />
              Are you sure you want to edit the email address?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => {
                setIsEmailUnlocked(true)
                setShowEmailWarningDialog(false)
              }}
            >
              Proceed to Edit Email
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Form>
  )
}