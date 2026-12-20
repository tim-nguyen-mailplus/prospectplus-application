'use client';

import { useState, useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { Loader } from '../ui/loader';
import { ShieldCheck, AlertTriangle, Key, UserPlus, Eye, EyeOff, RefreshCw, Globe, Phone, Building2, Mail } from 'lucide-react';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { isMarketingSpecialistRole } from '@/lib/lead-permissions';
import { generateWelcomeEmailHtml } from '@/lib/welcome-email-template';
import { getAllUsers, getAllFranchisees } from '@/services/firebase';
import type { UserProfile, Franchisee } from '@/lib/types';
import { authFetch } from '@/lib/auth-fetch';


const formSchema = z.object({
  firstName: z.string().min(1, 'First name is required.'),
  lastName: z.string().min(1, 'Last name is required.'),
  email: z.string().email('A valid email is required.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  role: z.enum(['user', 'Outbound Admin', 'admin', 'Field Sales', 'Field Sales Admin', 'Lead Gen', 'Lead Gen Admin', 'Franchisee', 'Dashback', 'Sales Manager', 'Account Managers', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'Customer Service', 'Operations', 'Finance', 'Debt Management', 'Finance Manager', 'Data Admin']),
  phoneNumber: z.string().optional(),
  mobileNumber: z.string().optional(),
  aircallPhoneNumber: z.string().optional(),
  aircallUserId: z.string().optional(),
  dialpadPhoneNumber: z.string().optional(),
  dialpadUserId: z.string().optional(),
  telcodePhoneNumber: z.string().optional(),
  telcodeUserId: z.string().optional(),
  eightByEightExtension: z.string().optional(),
  eightByEightPhoneNumber: z.string().optional(),
  preferredTelephonyProvider: z.enum(['default', 'aircall', 'dialpad', 'telcode', '8x8']).default('default'),
  linkedSalesRep: z.string().optional(),
  linkedBDR: z.string().optional(),
  managerId: z.string().optional(),
  franchisee: z.string().optional(),
  franchiseeId: z.string().optional(),
  franchiseeRole: z.enum(['owner', 'investor']).default('owner'),
  personalEmail: z.string().optional(),
  abn: z.string().optional(),
  street: z.string().optional(),
  suburb: z.string().optional(),
  state: z.string().optional(),
  postcode: z.string().optional(),
  bsb: z.string().optional(),
  accountNumber: z.string().optional(),
  accountName: z.string().optional(),
  isOwnershipTransfer: z.boolean().optional().default(false),
  oldOwnerPersonalEmail: z.string().optional(),
  customerInvoicingAccess: z.boolean().default(false),
  sendWelcomeEmail: z.boolean().default(true),
  twoFactorOption: z.enum(['disabled', 'flexible', 'sms', 'totp', 'email']).default('disabled'),
});

interface CreateUserDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onUserCreated: () => void;
}

export function CreateUserDialog({ isOpen, onOpenChange, onUserCreated }: CreateUserDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { toast } = useToast();
  const { signUpAndCreateProfile, userProfile, isRealAdmin, user } = useAuth();

  const generateRandomPassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*";
    let pass = "";
    for (let i = 0; i < 12; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return pass;
  };

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      role: 'user',
      phoneNumber: '',
      mobileNumber: '',
      twoFactorOption: 'disabled',
      aircallPhoneNumber: '',
      aircallUserId: '',
      dialpadPhoneNumber: '',
      dialpadUserId: '',
      telcodePhoneNumber: '',
      telcodeUserId: '',
      eightByEightExtension: '',
      eightByEightPhoneNumber: '',
      preferredTelephonyProvider: 'default',
      linkedSalesRep: '',
      linkedBDR: '',
      managerId: '',
      franchisee: '',
      franchiseeId: '',
      franchiseeRole: 'owner',
      personalEmail: '',
      abn: '',
      street: '',
      suburb: '',
      state: '',
      postcode: '',
      bsb: '',
      accountNumber: '',
      accountName: '',
      isOwnershipTransfer: false,
      oldOwnerPersonalEmail: '',
      customerInvoicingAccess: false,
      sendWelcomeEmail: true,
    },
  });

  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const fetchData = async () => {
        setLoadingUsers(true);
        try {
          const [users, frs] = await Promise.all([getAllUsers(), getAllFranchisees()]);
          setAllUsers(users);
          setAllFranchisees(frs);
        } catch (error) {
          console.error('Failed to fetch users/franchisees:', error);
        } finally {
          setLoadingUsers(false);
        }
      };
      fetchData();
    }
  }, [isOpen]);

  const activeBDRs = allUsers.filter(u => u.assignedRoles?.includes('user') && !u.disabled);

  const availableManagers = allUsers
    .filter((u) => {
      if (u.disabled) return false;
      const roles = u.assignedRoles || [];
      return !roles.includes('Franchisee') && u.defaultRole !== 'Franchisee' && u.role !== 'Franchisee';
    })
    .sort((a, b) =>
      (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '', undefined, {
        sensitivity: 'base',
        numeric: true,
      })
    );

  const role = form.watch('role');
  const isOwnershipTransfer = form.watch('isOwnershipTransfer');

  const handleSubmit = async (values: z.infer<typeof formSchema>) => {
    setIsSubmitting(true);
    try {
      const isSuperAdminRequiringApproval = userProfile?.uid === 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2';
      const isGrantingAdmin = values.role === 'admin';

      const effectiveRole = (isSuperAdminRequiringApproval && isGrantingAdmin) ? 'user' : values.role;

      if (values.twoFactorOption === 'sms' && !values.mobileNumber?.trim()) {
        toast({
          variant: "destructive",
          title: "Mobile Number Required",
          description: "Cannot enable SMS 2FA: Please enter a mobile number for this user.",
        });
        setIsSubmitting(false);
        return;
      }

      let newUserId: string | undefined;

      // Handle Franchise Ownership Transfer flow if requested
      if (values.role === 'Franchisee' && values.isOwnershipTransfer && values.franchiseeId && values.oldOwnerPersonalEmail) {
        if (!user) {
          throw new Error('Authentication session expired. Please sign in again.');
        }
        const idToken = await user.getIdToken();
        const transferRes = await fetch('/api/admin/transfer-franchisee-ownership', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            franchiseeId: values.franchiseeId,
            newOwnerEmail: values.email,
            newOwnerName: `${values.firstName} ${values.lastName}`.trim(),
            oldOwnerPersonalEmail: values.oldOwnerPersonalEmail,
          }),
        });
        const transferData = await transferRes.json();
        if (!transferRes.ok || !transferData.success) {
          throw new Error(transferData.message || 'Franchise ownership transfer failed');
        }
        newUserId = transferData.newUserId || transferData.userId;
      } else {
        const fullAddressStr = [values.street, values.suburb, values.state, values.postcode].filter(Boolean).join(', ');
        const selectedManager = effectiveRole !== 'Franchisee' && values.managerId
          ? allUsers.find((u) => u.uid === values.managerId)
          : undefined;
        const createdId = await signUpAndCreateProfile({
          ...values,
          role: effectiveRole,
          managerId: selectedManager ? selectedManager.uid : undefined,
          managerName: selectedManager ? (selectedManager.displayName || selectedManager.email || '') : undefined,
          requires2FA: values.twoFactorOption !== 'disabled',
          twoFactorMethod: values.twoFactorOption === 'email'
            ? 'email'
            : values.twoFactorOption === 'totp'
              ? 'totp'
              : values.twoFactorOption === 'sms'
                ? 'sms'
                : undefined,
          addressDetails: {
            street: values.street || '',
            suburb: values.suburb || '',
            state: values.state || '',
            postcode: values.postcode || '',
            fullAddress: fullAddressStr,
          },
          bankDetails: {
            bsb: values.bsb || '',
            accountNumber: values.accountNumber || '',
            accountName: values.accountName || '',
          },
        });
        if (createdId) newUserId = createdId;
      }

      if (isSuperAdminRequiringApproval && isGrantingAdmin && newUserId) {
        const { createAdminApprovalRequest } = await import('@/services/admin-approval');
        await createAdminApprovalRequest({
          targetUserId: newUserId,
          targetUserEmail: values.email,
          targetUserName: `${values.firstName} ${values.lastName}`.trim(),
          requestedByUid: userProfile.uid,
          requestedByName: userProfile.displayName || userProfile.email || 'Admin',
        });
      }

      if (values.sendWelcomeEmail) {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://prospectplus.com.au';
        const signInLink = `${origin}/signin`;
        const fullName = `${values.firstName || ''} ${values.lastName || ''}`.trim() || values.email;
        const emailHtml = generateWelcomeEmailHtml({
          recipientName: fullName,
          email: values.email,
          password: values.password,
          signInLink,
          isPasswordReset: false,
        });

        await authFetch('/api/campaigns/send-custom-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            to: values.email,
            subject: 'Your Prospect+ Account is Ready',
            customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
            bcc: userProfile?.email || undefined,
            html: emailHtml,
          }),
        });
      }

      if (isSuperAdminRequiringApproval && isGrantingAdmin) {
        toast({
          title: 'User Created - Admin Approval Pending',
          description: `User ${values.email} has been created. A request to grant Admin access has been sent to Original Admin for approval.`,
          duration: 10000,
        });
      } else {
        toast({
          title: 'Success',
          description: `User ${values.email} has been created${values.sendWelcomeEmail ? ' and welcome email sent' : ''}.`,
        });
      }
      onUserCreated();
      onOpenChange(false);
      form.reset();
    } catch (error: any) {
      console.error('Failed to create user:', error);
      toast({
        variant: 'destructive',
        title: 'Creation Failed',
        description: error.message || "An unexpected error occurred. Please try again.",
        duration: 10000,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px] bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 shadow-xl">
        <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#38bdf8]/15 dark:text-[#38bdf8] flex items-center justify-center shrink-0">
              <UserPlus className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight">Create New User</DialogTitle>
              <DialogDescription className="text-xs">
                Provision a new user account, assign role permissions, and configure security &amp; telephony settings.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField control={form.control} name="firstName" render={({ field }) => (
                <FormItem><FormLabel className="text-xs font-semibold">First Name</FormLabel><FormControl><Input placeholder="e.g. Jane" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="lastName" render={({ field }) => (
                <FormItem><FormLabel className="text-xs font-semibold">Last Name</FormLabel><FormControl><Input placeholder="e.g. Doe" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem><FormLabel className="text-xs font-semibold">Work Email</FormLabel><FormControl><Input type="email" placeholder="name@mailplus.com.au" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="mobileNumber" render={({ field }) => (
                <FormItem><FormLabel className="text-xs font-semibold">Mobile Number</FormLabel><FormControl><Input placeholder="e.g. 0412 345 678" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold">Initial Password</FormLabel>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <FormControl>
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Minimum 6 characters"
                        className="pr-10 font-mono text-sm"
                        {...field}
                      />
                    </FormControl>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-muted-foreground"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      const generated = generateRandomPassword();
                      form.setValue('password', generated, { shouldValidate: true });
                      setShowPassword(true);
                    }}
                    className="shrink-0 text-xs font-medium"
                  >
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                    Generate
                  </Button>
                </div>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="role" render={({ field }) => (
              <FormItem><FormLabel className="text-xs font-semibold">Primary Role</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value="user">Dialer (user)</SelectItem>
                    {!(isMarketingSpecialistRole(userProfile) || userProfile?.uid === 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2') && (
                      <>
                        <SelectItem value="Outbound Admin">Outbound Admin</SelectItem>
                        <SelectItem value="admin">Admin (admin)</SelectItem>
                        <SelectItem value="Field Sales Admin">Field Sales Admin</SelectItem>
                        <SelectItem value="Lead Gen Admin">Lead Gen Admin</SelectItem>
                        <SelectItem value="Sales Manager">Sales Manager</SelectItem>
                        <SelectItem value="Account Managers">Account Managers</SelectItem>
                        <SelectItem value="Marketing Manager">Marketing Manager</SelectItem>
                        <SelectItem value="Finance Manager">Finance Manager</SelectItem>
                        <SelectItem value="Data Admin">Data Admin</SelectItem>
                      </>
                    )}
                    <SelectItem value="Field Sales">Field Sales</SelectItem>
                    <SelectItem value="Lead Gen">Lead Gen</SelectItem>
                    <SelectItem value="Marketing Specialist">Marketing Specialist</SelectItem>
                    <SelectItem value="Franchisee">Franchisee</SelectItem>
                    <SelectItem value="Dashback">Dashback</SelectItem>
                    <SelectItem value="Customer Success">Customer Success</SelectItem>
                    <SelectItem value="Customer Service">Customer Service</SelectItem>
                    <SelectItem value="Operations">Operations</SelectItem>
                    <SelectItem value="Finance">Finance</SelectItem>
                    <SelectItem value="Debt Management">Debt Management</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage /></FormItem>
            )} />
            {role === 'Franchisee' && (
              <div className="space-y-4 border p-3 rounded-md bg-muted/30">
                <FormField control={form.control} name="franchiseeId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Link Franchise Entity*</FormLabel>
                    <Select
                      onValueChange={(val) => {
                        field.onChange(val);
                        const selectedFr = allFranchisees.find(f => String(f.internalId) === val);
                        if (selectedFr) {
                          form.setValue('franchisee', selectedFr.name);
                        }
                      }}
                      value={field.value}
                    >
                      <FormControl><SelectTrigger><SelectValue placeholder="Select existing franchise..." /></SelectTrigger></FormControl>
                      <SelectContent className="max-h-60">
                        {allFranchisees.map(fr => (
                          <SelectItem key={fr.internalId} value={String(fr.internalId)}>
                            {fr.name || 'Unnamed'} ({fr.internalId})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>Select the official franchise entity to link with this user account.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="franchiseeRole" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Franchisee Relationship / Type*</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select designation..." /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="owner">Owner</SelectItem>
                        <SelectItem value="investor">Investor</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>Specify whether this user is an Owner or Investor of the linked franchise.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="personalEmail" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Personal Email Address</FormLabel>
                    <FormControl><Input type="email" {...field} placeholder="e.g. personal.email@gmail.com" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="pt-2 border-t space-y-3">
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-700">Business & Bank Details</FormLabel>
                  <FormField control={form.control} name="abn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">ABN (Australian Business Number)</FormLabel>
                      <FormControl><Input {...field} placeholder="e.g. 12 345 678 901" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />

                  <div className="grid grid-cols-3 gap-2">
                    <FormField control={form.control} name="bsb" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">BSB</FormLabel>
                        <FormControl><Input {...field} placeholder="000-000" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="accountNumber" render={({ field }) => (
                      <FormItem className="col-span-2">
                        <FormLabel className="text-xs">Bank Account Number</FormLabel>
                        <FormControl><Input {...field} placeholder="12345678" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>

                  <FormField control={form.control} name="accountName" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Bank Account Name</FormLabel>
                      <FormControl><Input {...field} placeholder="e.g. Smith Logistics Pty Ltd" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                <div className="pt-2 border-t space-y-3">
                  <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-700">Address Details</FormLabel>
                  <FormField control={form.control} name="street" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Street Address</FormLabel>
                      <FormControl><Input {...field} placeholder="123 High Street" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <div className="grid grid-cols-3 gap-2">
                    <FormField control={form.control} name="suburb" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Suburb</FormLabel>
                        <FormControl><Input {...field} placeholder="Sydney" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="state" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">State</FormLabel>
                        <FormControl><Input {...field} placeholder="NSW" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="postcode" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Postcode</FormLabel>
                        <FormControl><Input {...field} placeholder="2000" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </div>

                <div className="pt-2 border-t space-y-3">
                  <FormField control={form.control} name="customerInvoicingAccess" render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-3 bg-background">
                      <FormControl>
                        <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="text-sm font-semibold text-[#095c7b] dark:text-[#38bdf8]">
                          Customer Invoicing Page Access
                        </FormLabel>
                        <FormDescription className="text-xs">
                          Allow this franchisee user to access the Customer Invoicing hub and Create Invoice pages.
                        </FormDescription>
                      </div>
                    </FormItem>
                  )} />

                  <FormField control={form.control} name="isOwnershipTransfer" render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                          Is Franchise Ownership Transfer / Sale?
                        </FormLabel>
                        <FormDescription className="text-xs">
                          Check this if replacing an existing franchisee owner so their historic account is preserved under their personal email.
                        </FormDescription>
                      </div>
                    </FormItem>
                  )} />

                  {isOwnershipTransfer && (
                    <FormField control={form.control} name="oldOwnerPersonalEmail" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Old Owner Personal Email*</FormLabel>
                        <FormControl>
                          <Input {...field} type="email" placeholder="e.g. tanvi.hegde@mailplus.com.au" />
                        </FormControl>
                        <FormDescription className="text-xs">
                          The outgoing franchisee will sign in using this personal email to retain access to their past leads & activity.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                </div>
              </div>
            )}
            {role === 'Field Sales' && (
              <>
                <FormField control={form.control} name="linkedSalesRep" render={({ field }) => (
                  <FormItem><FormLabel>Account Manager</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select an Account Manager" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="Kerina Helliwell">Kerina Helliwell</SelectItem>
                        <SelectItem value="Lee Russell">Lee Russell</SelectItem>
                        <SelectItem value="Luke Forbes">Luke Forbes</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="linkedBDR" render={({ field }) => (
                  <FormItem><FormLabel>BDR</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select a BDR" /></SelectTrigger></FormControl>
                      <SelectContent>
                        {loadingUsers ? (
                          <div className="p-2 text-center text-sm"><Loader /></div>
                        ) : activeBDRs.length > 0 ? (
                          activeBDRs.map((bdr) => (
                            <SelectItem key={bdr.uid} value={bdr.displayName || bdr.email}>
                              {bdr.displayName || bdr.email}
                            </SelectItem>
                          ))
                        ) : (
                          <div className="p-2 text-center text-sm text-muted-foreground">No active BDRs found</div>
                        )}
                      </SelectContent>
                    </Select>
                    <FormMessage /></FormItem>
                )} />
              </>
            )}
            {role !== 'Franchisee' && (
              <>
                <FormField control={form.control} name="managerId" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-semibold">Manager (Optional)</FormLabel>
                    <FormControl>
                      <SearchableSelect
                        value={field.value || ''}
                        onValueChange={field.onChange}
                        options={availableManagers.map((m) => ({
                          value: m.uid,
                          label: m.displayName || m.email,
                          sublabel: m.defaultRole || m.role || m.email,
                        }))}
                        placeholder="Select a Manager (optional)..."
                        searchPlaceholder="Search users by name or role..."
                        emptyMessage="No matching users found"
                        clearable={true}
                        sortAlphabetically={true}
                        className="w-full"
                      />
                    </FormControl>
                    <FormDescription className="text-[11px]">
                      Link a manager to this user. Applies to all non-franchisee users.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-900/40 space-y-3.5">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Phone className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    <span>Telephony &amp; Dialer Routing</span>
                  </div>
                  <FormField control={form.control} name="preferredTelephonyProvider" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">Phone System Provider</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="bg-white dark:bg-slate-950">
                            <SelectValue placeholder="Select Phone System" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="default">
                            <span className="inline-flex items-center gap-2">
                              <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              <span>System Default (Follows Global Switch)</span>
                            </span>
                          </SelectItem>
                          {/* Telcode hidden — integration disabled
                          <SelectItem value="telcode">
                            <span className="inline-flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />
                              <span>Telcode (User Override)</span>
                            </span>
                          </SelectItem>
                          */}
                          <SelectItem value="dialpad">
                            <span className="inline-flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-purple-600" aria-hidden="true" />
                              <span>Dialpad (User Override)</span>
                            </span>
                          </SelectItem>
                          <SelectItem value="8x8">
                            <span className="inline-flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                              <span>8x8 Work (User Override)</span>
                            </span>
                          </SelectItem>
                          {/* AirCall licenses suspended
                          <SelectItem value="aircall">
                            <span className="inline-flex items-center gap-2">
                              <span className="h-2 w-2 rounded-full bg-teal-600" aria-hidden="true" />
                              <span>AirCall (User Override)</span>
                            </span>
                          </SelectItem>
                          */}
                        </SelectContent>
                      </Select>
                      <FormDescription className="text-xs">
                        Choose whether this user inherits the global telephony switch (8x8 Work) or is directly routed to 8x8 Work or Dialpad.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* AirCall fields hidden — licenses suspended
                    <FormField control={form.control} name="aircallPhoneNumber" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">AirCall Number</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="e.g. +61298765432" /></FormControl><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="aircallUserId" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">AirCall User ID</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="Optional ID" /></FormControl><FormMessage /></FormItem>
                    )} />
                    */}
                    <FormField control={form.control} name="dialpadPhoneNumber" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">Dialpad Number</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="e.g. +61298765432" /></FormControl><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="dialpadUserId" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">Dialpad User ID / Email</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="Optional ID / Email" /></FormControl><FormMessage /></FormItem>
                    )} />
                    {/* Telcode fields hidden — integration disabled
                    <FormField control={form.control} name="telcodePhoneNumber" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">Telcode Number</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="e.g. +61298765432" /></FormControl><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="telcodeUserId" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">Telcode User ID / Extension</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="Optional ID / Extension" /></FormControl><FormMessage /></FormItem>
                    )} />
                    */}
                    <FormField control={form.control} name="eightByEightExtension" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">8x8 Extension</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="e.g. 301" /></FormControl><FormMessage /></FormItem>
                    )} />
                    <FormField control={form.control} name="eightByEightPhoneNumber" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs">8x8 Phone Number</FormLabel><FormControl><Input className="bg-white dark:bg-slate-950" {...field} placeholder="e.g. +61298765432" /></FormControl><FormMessage /></FormItem>
                    )} />
                  </div>
                </div>
              </>
            )}
            <FormField control={form.control} name="sendWelcomeEmail" render={({ field }) => (
              <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-950 shadow-2xs">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
                <div className="space-y-1 leading-none">
                  <FormLabel className="text-sm font-semibold flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                    Send Branded Welcome Email
                  </FormLabel>
                  <FormDescription className="text-xs">
                    Automatically dispatch an account setup email containing login credentials and a direct sign-in link.
                  </FormDescription>
                </div>
              </FormItem>
            )} />
            <FormField control={form.control} name="twoFactorOption" render={({ field }) => (
              <div className="rounded-lg border p-4 bg-slate-50/50 dark:bg-slate-900/50 space-y-3">
                <div className="space-y-1">
                  <FormLabel className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                    <ShieldCheck className="h-4 w-4 text-[#095c7b]" />
                    Two-Factor Authentication (2FA)
                  </FormLabel>
                  <FormDescription className="text-xs">
                    Choose the required 2FA verification method for this user on login (defaults to Disabled).
                  </FormDescription>
                </div>

                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!(SUPER_ADMIN_UIDS.includes(userProfile?.uid || '') || (isRealAdmin && form.watch('role') === 'Franchisee'))}
                >
                  <FormControl>
                    <SelectTrigger className="bg-background">
                      <SelectValue placeholder="Select 2FA Method" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="disabled">Disabled (No 2FA Required)</SelectItem>
                    {form.watch('role') === 'Franchisee' ? (
                      <>
                        <SelectItem value="flexible">
                          Enabled (User Selects Google Authenticator or SMS on Login)
                        </SelectItem>
                        <SelectItem value="totp">Google Authenticator Only (TOTP App Code)</SelectItem>
                        <SelectItem value="sms" disabled={!form.watch('mobileNumber')?.trim()}>
                          SMS Verification Only {!form.watch('mobileNumber')?.trim() ? '(Requires Mobile Number)' : '(MailPlus SMS Gateway)'}
                        </SelectItem>
                        <SelectItem value="email">
                          Email Verification Only (Assigned by Admin)
                        </SelectItem>
                      </>
                    ) : (
                      <>
                        <SelectItem value="sms" disabled={!form.watch('mobileNumber')?.trim()}>
                          SMS Verification {!form.watch('mobileNumber')?.trim() ? '(Requires Mobile Number)' : '(MailPlus SMS Gateway)'}
                        </SelectItem>
                        <SelectItem value="totp">Google Authenticator (TOTP App Code)</SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>

                {!(SUPER_ADMIN_UIDS.includes(userProfile?.uid || '') || (isRealAdmin && form.watch('role') === 'Franchisee')) && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    * Only Super Administrators can configure 2FA requirements for staff accounts.
                  </p>
                )}

                {field.value === 'email' && (
                  <div className="text-xs space-y-1 bg-amber-50/70 dark:bg-amber-950/40 p-2.5 rounded border border-amber-200/70 dark:border-amber-800/40">
                    <div className="font-medium text-amber-900 dark:text-amber-300 flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-amber-600" />
                      Admin-Assigned Email 2FA
                    </div>
                    <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                      A 6-digit verification code will be sent to this franchisee&apos;s login email address on sign-in. Franchisees cannot choose or override this method.
                    </p>
                  </div>
                )}

                {field.value === 'flexible' && (
                  <div className="text-xs space-y-1 bg-emerald-50/70 dark:bg-emerald-950/40 p-2.5 rounded border border-emerald-200/70 dark:border-emerald-800/40">
                    <div className="font-medium text-emerald-900 dark:text-emerald-300 flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Dual-Method 2FA Enabled
                    </div>
                    <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                      This franchisee will be required to authenticate with 2FA when logging in. They will be able to select between <strong>Google Authenticator</strong> and <strong>SMS Text Message</strong>.
                    </p>
                  </div>
                )}

                {field.value === 'sms' && !form.watch('mobileNumber') && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" /> Please enter a Mobile Number above for SMS code delivery.
                  </p>
                )}

                {field.value === 'totp' && (
                  <div className="text-xs space-y-1 bg-purple-50/60 dark:bg-purple-950/40 p-2.5 rounded border border-purple-200/60 dark:border-purple-800/40">
                    <div className="font-medium text-purple-900 dark:text-purple-300 flex items-center gap-1">
                      <Key className="h-3.5 w-3.5 text-purple-600" />
                      Setup on First Login
                    </div>
                    <p className="text-[11px] text-purple-800/80 dark:text-purple-300/80">
                      The user will be prompted with a QR code on their first sign-in to connect their Google Authenticator app.
                    </p>
                  </div>
                )}
                <FormMessage />
              </div>
            )} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Loader /> : 'Create User'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
