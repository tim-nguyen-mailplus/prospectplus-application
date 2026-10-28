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
import { updateLeadDetails, logActivity } from "@/services/firebase"
import { sendLeadUpdateToNetSuite, sendAddressUpdateToNetSuite, sendCompanyCustomerUpdateToNetSuite } from "@/services/netsuite"
import type { Lead, Address } from "@/lib/types"
import { industryCategories } from "@/lib/constants"
import { ScrollArea } from "./ui/scroll-area"
import { validateABN } from "@/lib/utils"
import { useAuth } from "@/hooks/use-auth"
import { Lock, Receipt } from "lucide-react"

const formSchema = z.object({
  companyName: z.string().min(1, "Company name is required"),
  customerServiceEmail: z.string().email("Invalid email address").or(z.literal('')),
  customerPhone: z.string()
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
  accountAdminFeeNotApplicable: z.string().optional(),
  customerInvoiceTerms: z.string().optional(),
  serviceFuelSurcharge: z.string().optional(),
  serviceFuelSurchargeValue: z.string().optional(),
  maapBankAcctNo: z.string().optional(),
})

interface EditLeadFormProps {
  lead: Lead
  onLeadUpdated: (lead: Partial<Lead>, oldLead: Lead) => void
}

export function EditLeadForm({ lead, onLeadUpdated }: EditLeadFormProps) {
  const { toast } = useToast()
  const { userProfile } = useAuth()

  const isAdmin = Boolean(
    userProfile?.activeRole === 'admin' ||
    (userProfile?.activeRole as string)?.toLowerCase() === 'superadmin' ||
    (userProfile?.role as string)?.toLowerCase() === 'superadmin' ||
    userProfile?.role === 'admin' ||
    userProfile?.assignedRoles?.some((r: string) => ['admin', 'superadmin'].includes(r.toLowerCase()))
  )

  const isFinance = Boolean(
    userProfile?.activeRole && ['finance', 'finance manager', 'finanace manager'].includes(userProfile.activeRole.toLowerCase())
  )

  const canManageInvoicingRules = isAdmin || isFinance

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      companyName: lead.companyName,
      customerServiceEmail: lead.customerServiceEmail ?? '',
      customerPhone: lead.customerPhone ?? '',
      websiteUrl: lead.websiteUrl ?? '',
      industryCategory: lead.industryCategory ?? '',
      leadType: lead.leadType ?? '',
      abn: lead.abn ?? '',
      accountAdminFeeNotApplicable: lead.accountAdminFeeNotApplicable ?? '',
      customerInvoiceTerms: lead.customerInvoiceTerms ?? lead.invoiceTerms ?? '',
      serviceFuelSurcharge: lead.serviceFuelSurcharge ?? '',
      serviceFuelSurchargeValue: lead.serviceFuelSurchargeValue !== undefined && lead.serviceFuelSurchargeValue !== null ? String(lead.serviceFuelSurchargeValue) : '',
      maapBankAcctNo: lead.maapBankAcctNo || (lead as any)?.maap_bank_acct_no || (lead as any)?.maapBankAccountNo || '',
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      // Record activity log detailing changed fields before calling APIs
      const changes: string[] = [];
      if (values.companyName && values.companyName !== lead.companyName) {
        changes.push(`Company Name ("${lead.companyName || 'None'}" → "${values.companyName}")`);
      }
      if (values.customerServiceEmail !== (lead.customerServiceEmail ?? '')) {
        changes.push(`Email ("${lead.customerServiceEmail || 'None'}" → "${values.customerServiceEmail || 'None'}")`);
      }
      if (values.customerPhone !== (lead.customerPhone ?? '')) {
        changes.push(`Phone ("${lead.customerPhone || 'None'}" → "${values.customerPhone || 'None'}")`);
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

      if (!canManageInvoicingRules) {
        // Enforce admin & finance-only restriction: others cannot change invoicing fee & terms rules
        delete (values as any).accountAdminFeeNotApplicable;
        delete (values as any).customerInvoiceTerms;
        delete (values as any).serviceFuelSurcharge;
        delete (values as any).serviceFuelSurchargeValue;
        delete (values as any).maapBankAcctNo;
      } else {
        if ((values.accountAdminFeeNotApplicable ?? '') !== (lead.accountAdminFeeNotApplicable ?? '')) {
          changes.push(`Account Admin Fee Not Applicable ("${lead.accountAdminFeeNotApplicable || 'None'}" → "${values.accountAdminFeeNotApplicable || 'None'}")`);
        }
        const oldTerms = lead.customerInvoiceTerms || lead.invoiceTerms || '';
        if ((values.customerInvoiceTerms ?? '') !== oldTerms) {
          changes.push(`Customer Invoice Terms ("${oldTerms || 'Net 15 Days (Default)'}" → "${values.customerInvoiceTerms || 'Net 15 Days (Default)'}")`);
        }
        if ((values.serviceFuelSurcharge ?? '') !== (lead.serviceFuelSurcharge ?? '')) {
          changes.push(`Service Fuel Surcharge ("${lead.serviceFuelSurcharge || 'None'}" → "${values.serviceFuelSurcharge || 'None'}")`);
        }
        const oldFuelVal = lead.serviceFuelSurchargeValue !== undefined && lead.serviceFuelSurchargeValue !== null ? String(lead.serviceFuelSurchargeValue) : '';
        if ((values.serviceFuelSurchargeValue ?? '') !== oldFuelVal) {
          changes.push(`Fuel Surcharge Value ("${oldFuelVal || 'None'}" → "${values.serviceFuelSurchargeValue || 'None'}")`);
        }
        const oldMaapVal = lead.maapBankAcctNo || (lead as any)?.maap_bank_acct_no || (lead as any)?.maapBankAccountNo || '';
        if ((values.maapBankAcctNo ?? '') !== oldMaapVal) {
          changes.push(`MAAP Bank Account No. ("${oldMaapVal || 'None'}" → "${values.maapBankAcctNo || 'None'}")`);
        }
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

      // Call NetSuite (Script 2165)
      const nsResult = await sendLeadUpdateToNetSuite({
        leadId: lead.id,
        companyName: values.companyName,
        email: values.customerServiceEmail,
        phone: values.customerPhone,
        website: values.websiteUrl,
        industry: values.industryCategory,
        abn: values.abn,
      });

      // Call NetSuite Customer Update (Script 1900 - operation: updateCustomer)
      const nsCustomerResult = await sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: values.companyName || lead.companyName || '',
        email: values.customerServiceEmail ?? lead.customerServiceEmail ?? '',
        phone: values.customerPhone ?? lead.customerPhone ?? '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: values.abn ?? lead.abn ?? '',
      });

      if (nsResult.success && nsCustomerResult.success) {
        toast({
          title: "Profile Updated",
          description: "Details successfully saved and synced with NetSuite.",
        });
      } else if (nsResult.success || nsCustomerResult.success) {
        toast({
          title: "Profile Updated",
          description: "Details saved. Partial sync completed with NetSuite.",
        });
      } else {
        toast({
          variant: "destructive",
          title: "NetSuite Sync Failed",
          description: nsCustomerResult.message || nsResult.message,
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
            <FormField
              control={form.control}
              name="customerServiceEmail"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input placeholder="contact@acme.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="customerPhone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Phone</FormLabel>
                  <FormControl>
                    <Input placeholder="0400 000 000" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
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

            {/* Invoicing, Fee & Payment Terms Rules (Admin & Finance Only) */}
            <div className="pt-4 border-t space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Receipt className="h-4 w-4 text-[#095c7b]" />
                  Invoicing Fee &amp; Payment Terms Settings
                </h4>
                {!canManageInvoicingRules && (
                  <span className="text-[10px] text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded flex items-center gap-1">
                    <Lock className="h-3 w-3 text-slate-400" /> Admin &amp; Finance Only
                  </span>
                )}
              </div>

              <FormField
                control={form.control}
                name="customerInvoiceTerms"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold">Customer Invoice Terms</FormLabel>
                      {!canManageInvoicingRules && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <Select
                      disabled={!canManageInvoicingRules}
                      onValueChange={(val) => field.onChange(val === 'default' ? '' : val)}
                      value={field.value || 'default'}
                    >
                      <FormControl>
                        <SelectTrigger className="text-xs">
                          <SelectValue placeholder="Select invoice payment terms" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="default">Net 15 Days (Default - Due in 15 days)</SelectItem>
                        <SelectItem value="Net 7 Days">Net 7 Days (Due in 7 days)</SelectItem>
                        <SelectItem value="Net 14 Days">Net 14 Days (Due in 14 days)</SelectItem>
                        <SelectItem value="Net 15 Days">Net 15 Days (Due in 15 days)</SelectItem>
                        <SelectItem value="Net 30 Days">Net 30 Days (Due in 30 days)</SelectItem>
                        <SelectItem value="Net 45 Days">Net 45 Days (Due in 45 days)</SelectItem>
                        <SelectItem value="Net 60 Days">Net 60 Days (Due in 60 days)</SelectItem>
                        <SelectItem value="Due on Receipt">Due on Receipt / COD (Immediate)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-slate-500">
                      Calculates the invoice due date. Priority: <code>customerInvoiceTerms</code> &rarr; <code>invoiceTerms</code> &rarr; Default 15 days.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="accountAdminFeeNotApplicable"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold">Account Admin Fee Not Applicable</FormLabel>
                      {!canManageInvoicingRules && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <Select
                      disabled={!canManageInvoicingRules}
                      onValueChange={(val) => field.onChange(val === 'default' ? '' : val)}
                      value={field.value || 'default'}
                    >
                      <FormControl>
                        <SelectTrigger className="text-xs">
                          <SelectValue placeholder="Select admin fee status" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="default">No - Fee Applicable (Add $9.00 Standard Fee)</SelectItem>
                        <SelectItem value="Yes">Yes - Fee Not Applicable (Do NOT add $9.00 Fee)</SelectItem>
                        <SelectItem value="No">No - Fee Applicable (Add $9.00 Standard Fee)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-slate-500">
                      If set to <strong>Yes</strong>, the $9.00 Account Administration Fee is not added to invoices.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="serviceFuelSurcharge"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold">Service Fuel Surcharge</FormLabel>
                      {!canManageInvoicingRules && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <Select
                      disabled={!canManageInvoicingRules}
                      onValueChange={(val) => field.onChange(val === 'default' ? '' : val)}
                      value={field.value || 'default'}
                    >
                      <FormControl>
                        <SelectTrigger className="text-xs">
                          <SelectValue placeholder="Select surcharge status" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="default">Yes - Apply Fuel Surcharge (Default)</SelectItem>
                        <SelectItem value="Yes">Yes - Apply Fuel Surcharge</SelectItem>
                        <SelectItem value="No">No - Exempt from Fuel Surcharge</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-slate-500">
                      If set to <strong>No</strong>, fuel surcharge is not added to invoices for this customer.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="serviceFuelSurchargeValue"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold">Custom Fuel Surcharge Rate (%)</FormLabel>
                      {!canManageInvoicingRules && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <FormControl>
                      <Input
                        disabled={!canManageInvoicingRules}
                        placeholder="e.g. 28.60 (leave blank for MailPlus monthly rate)"
                        {...field}
                        className="text-xs"
                      />
                    </FormControl>
                    <p className="text-[11px] text-slate-500">
                      Fixed percentage override. If left blank, uses the official monthly rate from mailplus.com.au/surcharges.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="maapBankAcctNo"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel className="text-xs font-semibold">MAAP Bank Account No.</FormLabel>
                      {!canManageInvoicingRules && <Lock className="h-3 w-3 text-slate-400" />}
                    </div>
                    <FormControl>
                      <Input
                        disabled={!canManageInvoicingRules}
                        placeholder="Enter MAAP Bank Account No."
                        {...field}
                        className="text-xs"
                      />
                    </FormControl>
                    <p className="text-[11px] text-slate-500">
                      Customer direct deposit MAAP bank account number displayed on invoices.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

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
