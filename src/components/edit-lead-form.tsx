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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/hooks/use-auth"
import { updateLeadDetails, logActivity } from "@/services/firebase"
import { sendCompanyCustomerUpdateToNetSuite } from "@/services/netsuite"
import type { Lead, Address } from "@/lib/types"
import { industryCategories } from "@/lib/constants"
import { ScrollArea } from "./ui/scroll-area"
import { validateABN } from "@/lib/utils"
import { Headphones, Receipt, Phone, Mail } from "lucide-react"

const formSchema = z.object({
  companyName: z.string().min(1, "Company name is required"),
  customerEmail: z.string().trim().email("Invalid email address").or(z.literal('')).optional(),
  customerServiceEmail: z.string().trim().email("Invalid email address").or(z.literal('')),
  customerPhone: z.string()
    .refine((val) => !val || val.trim() === '' || val.replace(/\D/g, '').length >= 7, {
      message: 'Phone number should have seven digits or more.',
    })
    .optional(),
  accountsPhone: z.string()
    .refine((val) => !val || val.trim() === '' || val.replace(/\D/g, '').length >= 7, {
      message: 'Phone number should have seven digits or more.',
    })
    .optional(),
  websiteUrl: z.string().url().optional().or(z.literal('')),
  industryCategory: z.string().optional(),
  leadType: z.string().optional(),
  abn: z.string()
    .transform(val => val.replace(/\s+/g, '').replace(/-/g, ''))
    .refine(val => val === '' || validateABN(val), {
      message: 'ABN must be a valid 11-digit Australian Business Number.'
    })
    .optional(),
})

interface EditLeadFormProps {
  lead: Lead
  onLeadUpdated: (lead: Partial<Lead>, oldLead: Lead) => void
}

export function EditLeadForm({ lead, onLeadUpdated }: EditLeadFormProps) {
  const { toast } = useToast()
  const { user, userProfile } = useAuth()

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      companyName: lead.companyName,
      customerEmail: lead.customerEmail ?? '',
      customerServiceEmail: lead.customerServiceEmail ?? '',
      customerPhone: lead.customerPhone ?? '',
      accountsPhone: lead.accountsPhone ?? '',
      websiteUrl: lead.websiteUrl ?? '',
      industryCategory: lead.industryCategory ?? '',
      leadType: lead.leadType ?? '',
      abn: lead.abn ?? '',
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      // Record activity log detailing changed fields before calling APIs
      const changes: string[] = [];
      if (values.companyName && values.companyName !== lead.companyName) {
        changes.push(`Company Name ("${lead.companyName || 'None'}" → "${values.companyName}")`);
      }
      if ((values.customerEmail ?? '') !== (lead.customerEmail ?? '')) {
        changes.push(`Accounts Email ("${lead.customerEmail || 'None'}" → "${values.customerEmail || 'None'}")`);
      }
      if (values.customerServiceEmail !== (lead.customerServiceEmail ?? '')) {
        changes.push(`Service Email ("${lead.customerServiceEmail || 'None'}" → "${values.customerServiceEmail || 'None'}")`);
      }
      if (values.customerPhone !== (lead.customerPhone ?? '')) {
        changes.push(`Phone ("${lead.customerPhone || 'None'}" → "${values.customerPhone || 'None'}")`);
      }
      if ((values.accountsPhone ?? '') !== (lead.accountsPhone ?? '')) {
        changes.push(`Accounts Phone ("${lead.accountsPhone || 'None'}" → "${values.accountsPhone || 'None'}")`);
      }
      if (values.websiteUrl !== (lead.websiteUrl ?? '')) {
        changes.push(`Website ("${lead.websiteUrl || 'None'}" → "${values.websiteUrl || 'None'}")`);
      }
      if (values.industryCategory !== (lead.industryCategory ?? '')) {
        changes.push(`Industry ("${lead.industryCategory || 'None'}" → "${values.industryCategory || 'None'}")`);
      }
      if (values.leadType !== (lead.leadType ?? '')) {
        changes.push(`Lead Type ("${lead.leadType || 'None'}" → "${values.leadType || 'None'}")`);
      }
      if (values.abn !== (lead.abn ?? '')) {
        changes.push(`ABN ("${lead.abn || 'None'}" → "${values.abn || 'None'}")`);
      }

      if (changes.length > 0) {
        try {
          await logActivity(lead.id, {
            type: 'Update',
            notes: `Company details updated: ${changes.join(', ')}`,
          });
        } catch (actErr) {
          console.warn('[Activity Log Warning] Failed to log company details update activity:', actErr);
        }
      }

      await updateLeadDetails(lead.id, lead, values);
      onLeadUpdated(values, lead);

      // Call NetSuite Customer Update (Script 1900 - operation: updateCustomer)
      const nsCustomerResult = await sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: values.companyName || lead.companyName || '',
        email: values.customerServiceEmail ?? lead.customerServiceEmail ?? '',
        serviceEmail: values.customerServiceEmail ?? lead.customerServiceEmail ?? '',
        accountsEmail: values.customerEmail ?? lead.customerEmail ?? '',
        phone: values.customerPhone ?? lead.customerPhone ?? '',
        accountsPhone: values.accountsPhone ?? lead.accountsPhone ?? '',
        website: values.websiteUrl ?? lead.websiteUrl ?? '',
        industry: values.industryCategory ?? lead.industryCategory ?? '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: values.abn ?? lead.abn ?? '',
        userEmail: user?.email || userProfile?.email || undefined,
      });

      if (nsCustomerResult.success) {
        toast({
          title: "Profile Updated",
          description: "Details successfully saved and synced with NetSuite.",
        });
      } else {
        toast({
          variant: "destructive",
          title: "NetSuite Sync Failed",
          description: nsCustomerResult.message,
        });
      }

    } catch (error) {
      console.error("Failed to update lead details:", error)
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update lead details. Please try again.",
      })
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <ScrollArea className="max-h-[60vh] pr-4">
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="companyName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Company Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Acme Inc." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {/* Service & Operational Contact */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3.5 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200/60">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Headphones className="w-3.5 h-3.5 text-[#095c7b]" />
                  Service &amp; Operations Contact
                </div>
                <span className="text-[10px] font-semibold text-[#095c7b] bg-[#095c7b]/10 px-2 py-0.5 rounded-full">
                  Day-to-day
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="customerPhone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-400" /> Service Phone
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="0400 000 000" className="h-8 text-xs bg-white" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="customerServiceEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-slate-400" /> Service Email
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="service@acme.com" className="h-8 text-xs bg-white" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* Accounts Payable & Billing Contact */}
            <div className="rounded-xl border border-purple-100 bg-purple-50/30 p-3.5 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between pb-1 border-b border-purple-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Receipt className="w-3.5 h-3.5 text-purple-700" />
                  Accounts Payable &amp; Billing
                </div>
                <span className="text-[10px] font-semibold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                  Accounts
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="accountsPhone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Phone className="w-3 h-3 text-purple-400" /> Accounts Phone
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="0400 000 000" className="h-8 text-xs bg-white" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="customerEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-purple-400" /> Accounts Email
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="accounts@acme.com" className="h-8 text-xs bg-white" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>
            <FormField
              control={form.control}
              name="websiteUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Website</FormLabel>
                  <FormControl>
                    <Input placeholder="https://example.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="abn"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>ABN</FormLabel>
                  <FormControl>
                    <Input placeholder="11 digits" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="industryCategory"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Industry</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select an industry" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {industryCategories.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="leadType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Lead Type</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Product">Product</SelectItem>
                      <SelectItem value="Service">Service</SelectItem>
                      <SelectItem value="Service & Product">Service &amp; Product</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </ScrollArea>
        <div className="flex justify-end gap-2 pt-4 border-t">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Form>
  )
}
