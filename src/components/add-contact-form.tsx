'use client'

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
import { upsertLeadContactInFirestore } from "@/services/firebase"
import { provisionLocalMileAccess, provisionShipMateAccess } from "@/lib/contact-portal-access"
import type { Contact } from "@/lib/types"
import { CONTACT_ROLE_OPTIONS, getContactRoleLabel } from "@/lib/contact-roles"
import { cn } from "@/lib/utils"
import { useAuth } from "@/hooks/use-auth"
import { isFranchiseeRole } from "@/lib/lead-permissions"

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
  phone: z.string().optional(),
  title: z.string().min(1, "Title is required"),
  contactRole: z.enum(
    ["primary", "accounts_payable", "decision_maker", "product_contact", "shopify_contact"],
    { required_error: "Please select a contact role" }
  ),
  accessToLocalMile: z.boolean().default(false),
  accessToShipMate: z.boolean().default(false),
})

interface AddContactFormProps {
  leadId: string
  onContactAdded: (contact: Contact) => void
  collectionName?: 'leads' | 'companies'
}

export function AddContactForm({ leadId, onContactAdded, collectionName = 'leads' }: AddContactFormProps) {
  const { toast } = useToast()
  const { user, userProfile } = useAuth()
  const isFranchisee = isFranchiseeRole(userProfile)

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      title: "",
      contactRole: undefined,
      accessToLocalMile: false,
      accessToShipMate: false,
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      const firstName = values.firstName.trim();
      const lastName = values.lastName.trim();
      const fullName = `${firstName} ${lastName}`.trim();

      const isPrimary = values.contactRole === 'primary';
      const isAccountsPayable = values.contactRole === 'accounts_payable';
      const roleLabel = getContactRoleLabel({ contactRole: values.contactRole });

      const contactData: Omit<Contact, 'id'> = {
        firstName,
        lastName,
        name: fullName,
        title: values.title,
        email: values.email,
        phone: values.phone || '',
        accessToLocalMile: values.accessToLocalMile ? 'yes' : 'no',
        accessToShipMate: values.accessToShipMate ? 'yes' : 'no',
        contactRole: values.contactRole,
        isPrimary,
        isAccountsPayable,
      }
      let response: { success: boolean; message: string; contactId?: string } = {
        success: false,
        message: 'Failed to create contact in NetSuite.',
      };
      try {
        const nsResponse = await sendContactToNetSuite({
          leadId,
          contact: contactData as Contact,
          collectionName,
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
          message: nsErr?.message || 'Failed to create contact in NetSuite.',
        };
      }

      let savedContactId: string;
      let syncedWithNetSuite = true;

      if (!response.success) {
        if (collectionName === 'leads') {
          console.warn(`[AddContactForm] NetSuite contact creation failed for lead ${leadId}, saving to Firestore:`, response.message);
          savedContactId = await upsertLeadContactInFirestore(leadId, contactData, {
            syncedWithNetSuite: false,
            lastNetSuiteError: response.message,
            activityNotes: `New contact added (pending NetSuite sync): ${fullName}${roleLabel ? ` (${roleLabel})` : ''}`,
            author: user?.displayName || 'Unknown',
          });
          syncedWithNetSuite = false;
        } else {
          throw new Error(response.message || "Failed to create contact in NetSuite.");
        }
      } else {
        savedContactId = response.contactId || 'netsuite-temp-' + Date.now();
      }

      let finalContact: Contact = {
        ...contactData,
        id: savedContactId,
        syncedWithNetSuite,
      };
      const portalWarnings: string[] = [];

      if (values.accessToShipMate && values.email && !savedContactId.startsWith('netsuite-temp-')) {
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

      if (values.accessToLocalMile && values.email && !savedContactId.startsWith('netsuite-temp-')) {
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
            ? "Contact created via NetSuite successfully."
            : "Contact saved locally (pending NetSuite sync).",
          portalWarnings.length > 0 ? `Portal provisioning warning (${portalWarnings.join('; ')})` : '',
        ].filter(Boolean).join(' '),
      });
      onContactAdded(finalContact);
      form.reset();

    } catch (error: any) {
      console.error("Failed to add contact:", error)
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to add contact. Please try again.",
      })
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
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
                <Input placeholder="Manager" {...field} />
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
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input placeholder="john.doe@example.com" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Phone Number (Optional)</FormLabel>
              <FormControl>
                <Input placeholder="0412 345 678" {...field} />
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
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Adding..." : "Add Contact"}
            </Button>
        </div>
      </form>
    </Form>
  )
}
