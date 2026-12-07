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
  isPrimary: z.boolean().default(false),
  isAccountsPayable: z.boolean().default(false),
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
      isPrimary: false,
      isAccountsPayable: false,
      accessToLocalMile: false,
      accessToShipMate: false,
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      const firstName = values.firstName.trim();
      const lastName = values.lastName.trim();
      const fullName = `${firstName} ${lastName}`.trim();

      const contactData: Omit<Contact, 'id'> = {
        firstName,
        lastName,
        name: fullName,
        title: values.title,
        email: values.email,
        phone: values.phone || '',
        accessToLocalMile: values.accessToLocalMile ? 'yes' : 'no',
        accessToShipMate: values.accessToShipMate ? 'yes' : 'no',
        isPrimary: values.isPrimary,
        isAccountsPayable: values.isAccountsPayable,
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
            activityNotes: `New contact added (pending NetSuite sync): ${fullName}${values.isPrimary ? ' (Primary Contact)' : ''}`,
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
        <div className="grid grid-cols-2 gap-3 py-1">
          <FormField
            control={form.control}
            name="isPrimary"
            render={({ field }) => (
              <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-muted/20">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
                <div className="space-y-1 leading-none">
                  <FormLabel className="cursor-pointer font-semibold text-xs sm:text-sm">Primary Contact</FormLabel>
                </div>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="isAccountsPayable"
            render={({ field }) => (
              <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-muted/20">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
                <div className="space-y-1 leading-none">
                  <FormLabel className="cursor-pointer font-semibold text-xs sm:text-sm">Accounts Payable</FormLabel>
                </div>
              </FormItem>
            )}
          />
          {!isFranchisee && (
            <>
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
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Adding..." : "Add Contact"}
            </Button>
        </div>
      </form>
    </Form>
  )
}
