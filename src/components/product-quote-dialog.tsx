'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Send, ChevronDown } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { collection, getDocs, query, where, doc, getDoc } from 'firebase/firestore';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { firestore } from '@/lib/firebase';
import { Lead } from '@/lib/types';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { useAuth } from '@/hooks/use-auth';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from '@/components/ui/select';
import { isContactEmpty } from '@/lib/contact-utils';
import { encryptLeadId } from '@/lib/localmile-security';
import { OpenTrackingTips } from '@/components/ui/open-tracking-tips';
import { authFetch } from '@/lib/auth-fetch';
import { getRepresentativePhoneNumber } from '@/lib/telephony';
import { extractUserName, extractUserTelcodeNumber, formatMobileForDisplay, replaceTemplatePlaceholders } from '@/lib/template-replacer';

interface ProductQuoteDialogProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead;
  products: any[];
  surchargeRates: { express: number; premium: number } | null;
}

export function ProductQuoteDialog({
  isOpen,
  onClose,
  lead,
  products: rawProducts,
  surchargeRates,
}: ProductQuoteDialogProps) {
  const { user, userProfile } = useAuth();
  const [senderEmail, setSenderEmail] = useState('');
  const [allUsers, setAllUsers] = useState<any[]>([]);

  const EXCLUDED_PRODUCTS = useMemo(() => [
    "MailPlus Premium - Small Merchant 1kg (D: REM)",
    "MailPlus Premium - Medium Merchant 3kg (D: REM)",
    "MailPlus Premium - Large Merchant 5kg (D: REM)"
  ], []);

  const products = useMemo(() => {
    return (rawProducts || []).filter(p => !EXCLUDED_PRODUCTS.includes(p.name));
  }, [rawProducts, EXCLUDED_PRODUCTS]);

  const groupedUsers = useMemo(() => {
    let filtered = allUsers.filter(u => u.email && !u.disabled);

    const loggedInRoles = userProfile?.assignedRoles || (userProfile?.activeRole ? [userProfile.activeRole] : []);
    const hasRole = (roleNames: string[]) => {
      return loggedInRoles.some(r => roleNames.map(rn => rn.toLowerCase().trim()).includes(r?.toLowerCase().trim()));
    };

    const isAccountManagerUser = hasRole(['Account Manager', 'Account Managers', 'account managers']);
    const isDialerUser = hasRole(['user', 'Dialer', 'dialers']);

    const userHasRole = (u: any, roleNames: string[]) => {
      const normalizedNames = roleNames.map(name => name.toLowerCase().trim());
      const rolesToCheck = [
        ...(u.assignedRoles || []),
        u.activeRole,
        u.defaultRole,
        u.role
      ].filter(Boolean).map((r: string) => r.toLowerCase().trim());
      return rolesToCheck.some(r => normalizedNames.includes(r));
    };

    // Include all active users irrespective of role

    const getGroupRoleName = (u: any): string => {
      const primaryRole = u.activeRole || u.defaultRole || u.role || (u.assignedRoles && u.assignedRoles[0]) || 'Other';
      const lower = primaryRole.toLowerCase().trim();
      if (lower === 'admin') return 'Admin';
      if (lower === 'user' || lower === 'dialer' || lower === 'dialers') return 'Dialer';
      if (lower === 'field sales' || lower === 'field sales admin' || lower === 'dashback') return 'Field Sales';
      if (lower === 'lead gen' || lower === 'lead gen admin') return 'Lead Gen';
      if (lower === 'account manager' || lower === 'account managers') return 'Account Manager';
      if (lower === 'customer success' || lower === 'customer service') return 'Customer Success/Service';
      if (lower === 'super user') return 'Super User';
      if (lower === 'sales manager') return 'Sales Manager';
      if (lower === 'franchisee') return 'Franchisee';
      if (lower.startsWith('finance')) return 'Finance';
      if (lower === 'operations') return 'Operations';
      return primaryRole.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    };

    const groups: Record<string, any[]> = {};
    filtered.forEach(u => {
      const groupName = getGroupRoleName(u);
      if (!groups[groupName]) {
        groups[groupName] = [];
      }
      groups[groupName].push(u);
    });

    Object.keys(groups).forEach(groupName => {
      groups[groupName].sort((a, b) => {
        const nameA = (a.displayName || a.email || '').toLowerCase();
        const nameB = (b.displayName || b.email || '').toLowerCase();
        return nameA.localeCompare(nameB);
      });
    });

    const sortedGroupNames = Object.keys(groups).sort((a, b) => a.localeCompare(b));
    return sortedGroupNames.map(name => ({
      name,
      users: groups[name]
    }));
  }, [allUsers, userProfile]);

  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendingStep, setSendingStep] = useState<string>('');
  const [sendingProgress, setSendingProgress] = useState<number>(0);
  const [isLoadingTemplate, setIsLoadingTemplate] = useState(true);

  // Email Selections
  const [selectedTo, setSelectedTo] = useState<string[]>([]);
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [accountManagerEmail, setAccountManagerEmail] = useState('');

  useEffect(() => {
    const resolveAmEmail = async () => {
      const amAssigned = lead?.accountManagerAssigned;
      if (!amAssigned) {
        setAccountManagerEmail('');
        return;
      }
      try {
        const usersRef = collection(firestore, 'users');
        // Try UID
        const docRef = doc(usersRef, amAssigned);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists() && docSnap.data()?.email) {
          setAccountManagerEmail(docSnap.data().email);
          return;
        }
        // Try displayName
        const qDisplayName = query(usersRef, where('displayName', '==', amAssigned));
        const snapDisplayName = await getDocs(qDisplayName);
        if (!snapDisplayName.empty && snapDisplayName.docs[0].data()?.email) {
          setAccountManagerEmail(snapDisplayName.docs[0].data().email);
          return;
        }
        // Check all docs
        const qAll = query(usersRef);
        const snapAll = await getDocs(qAll);
        const name = amAssigned.toLowerCase();
        const found = snapAll.docs.find(d => {
          const data = d.data();
          const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
          const dispName = (data.displayName || '').toLowerCase();
          const emailName = (data.email || '').split('@')[0].toLowerCase();
          return fullName === name || dispName === name || emailName === name || d.id === amAssigned;
        });
        if (found && found.data()?.email) {
          setAccountManagerEmail(found.data().email);
        } else {
          setAccountManagerEmail('');
        }
      } catch (error) {
        console.error("Error resolving AM email", error);
      }
    };
    resolveAmEmail();
  }, [lead?.accountManagerAssigned]);

  const { toast } = useToast();

  const availableEmails = useMemo(() => {
    const emails: { email: string; label: string; name?: string }[] = [];
    if (lead.customerServiceEmail) {
      emails.push({ email: lead.customerServiceEmail, label: 'Company Email', name: lead.companyName || 'Company' });
    }
    if (lead.contacts) {
      lead.contacts.forEach((contact, idx) => {
        if (!isContactEmpty(contact) && contact.email?.trim()) {
          emails.push({
            email: contact.email.trim(),
            label: `Contact: ${contact.name?.trim() || 'Unnamed'}`,
            name: contact.name?.trim(),
          });
        }
      });
    }
    if (accountManagerEmail) {
      emails.push({
        email: accountManagerEmail,
        label: `Account Manager: ${lead.accountManagerAssigned || 'AM'}`,
        name: lead.accountManagerAssigned,
      });
    }
    return emails;
  }, [lead, accountManagerEmail]);

  const insertSubjectPlaceholder = (placeholder: string) => {
    const subjectInput = document.getElementById('product-email-subject') as HTMLInputElement;
    if (subjectInput) {
      const start = subjectInput.selectionStart || 0;
      const end = subjectInput.selectionEnd || 0;
      const text = subjectInput.value;
      const before = text.substring(0, start);
      const after = text.substring(end, text.length);
      setSubject(before + placeholder + after);
      setTimeout(() => {
        subjectInput.focus();
        subjectInput.setSelectionRange(start + placeholder.length, start + placeholder.length);
      }, 0);
    }
  };

  useEffect(() => {
    async function fetchUsersAndTemplate() {
      try {
        const snap = await getDocs(collection(firestore, 'users'));
        const list = snap.docs.map(doc => ({ uid: doc.id, ...doc.data() } as any));
        setAllUsers(list);

        const amName = lead.accountManagerAssigned;
        const amUser = list.find(u => u.displayName?.toLowerCase().trim() === amName?.toLowerCase().trim());
        const defaultSender = userProfile?.activeRole === 'user' ? 'sales@mailplus.com.au' : (amUser?.email || user?.email || '');
        setSenderEmail(defaultSender);

        await fetchTemplate(list, defaultSender);
      } catch (error) {
        console.error('Error in fetchUsersAndTemplate:', error);
      }
    }
    if (isOpen) {
      setSelectedTo(availableEmails.length > 0 ? [availableEmails[0].email] : []);
      fetchUsersAndTemplate();
    }
  }, [isOpen, availableEmails, lead, user]);

  const getSurchargeRate = (speed: string) => {
    if (!surchargeRates || !speed) return 0;
    const lowerSpeed = speed.toLowerCase();
    if (lowerSpeed === 'premium') return surchargeRates.premium;
    if (lowerSpeed === 'express') return surchargeRates.express;
    return 0;
  };

  const getProductValue = (weightKey: string, type: 'base' | 'surcharge') => {
    const num = parseInt(weightKey, 10);
    const p = products.find(prod => {
      if (!prod.productWeight) return false;
      const pw = prod.productWeight.toLowerCase();
      return new RegExp(`(^|\\b|\\D)${num}\\s*kg`, 'i').test(pw);
    });
    
    if (!p) return 'N/A';
    
    const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
    if (type === 'base') return basePrice.toFixed(2);
    
    const surchargePerc = getSurchargeRate(p.deliverySpeed);
    const surchargeAmt = basePrice * (surchargePerc / 100);
    return surchargeAmt.toFixed(2);
  };

  const generateProductsTableHTML = () => {
    if (!products || products.length === 0) return '<p>No products selected.</p>';
    
    let html = `
      <table style="width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 15px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; border-bottom: 1px solid #e5e7eb;">
        <thead>
          <tr style="background-color: #f7f6f4; text-align: left; border-bottom: 1px solid #e5e7eb; color: #4b5563;">
            <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Product</th>
            <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Weight</th>
            <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Base Price (Inc. GST)</th>
            <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Total (Inc. Fuel Surcharge & GST)</th>
          </tr>
        </thead>
        <tbody>
    `;

    const sortedProducts = [...products].sort((a, b) => {
      const parseWeight = (p: any) => {
        const weightStr = String(p.productWeight || p.weightRange || p.weight || '');
        const match = weightStr.match(/(\d+(?:\.\d+)?)\s*kg/i);
        return match ? parseFloat(match[1]) : 999;
      };
      return parseWeight(a) - parseWeight(b);
    });

    sortedProducts.forEach((p) => {
      const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
      const surchargePerc = getSurchargeRate(p.deliverySpeed);
      const surchargeAmt = basePrice * (surchargePerc / 100);
      const total = basePrice + surchargeAmt;
      
      html += `
        <tr style="border-bottom: 1px solid #e5e7eb; color: #1f2937;">
          <td style="padding: 12px 10px; vertical-align: middle;">${p.name || p.id}</td>
          <td style="padding: 12px 10px; vertical-align: middle;">${p.productWeight || '-'}</td>
          <td style="padding: 12px 10px; text-align: right; vertical-align: middle;">$${basePrice.toFixed(2)}</td>
          <td style="padding: 12px 10px; text-align: right; vertical-align: middle; font-weight: bold;">$${total.toFixed(2)}</td>
        </tr>
      `;
    });

    html += `
        </tbody>
      </table>
    `;
    return html;
  };

  const fetchTemplate = async (usersList: any[] = [], defaultSender: string = '') => {
    setIsLoadingTemplate(true);
    try {
      const q = query(collection(firestore, 'marketing_templates'));
      const snap = await getDocs(q);
      
      let rawSubject = 'Your Premium Quote from MailPlus';
      let rawBody = `
        <p>Hi {{FirstName}},</p>
        <p>Thank you for your interest in MailPlus Premium services. Please find your custom quote below:</p>
        {{ProductsTable}}
        <p>Let us know if you have any questions or would like to proceed.</p>
        <p>Best regards,<br>The MailPlus Team</p>
      `;

      if (!snap.empty) {
        // Find template case-insensitively, ignoring extra whitespace
        const targetName = 'send quote - premium';
        const docMatch = snap.docs.find(d => {
            const data = d.data();
            return data.name && data.name.trim().toLowerCase() === targetName;
        });

        if (docMatch) {
            const templateData = docMatch.data();
            if (templateData.subject) rawSubject = templateData.subject;
            if (templateData.body) rawBody = templateData.body;
        }
      }

      // Replace variables
      const firstName = lead.contacts?.[0]?.name?.split(' ')[0] || lead.companyName || 'Valued Customer';
      const productsTableHTML = generateProductsTableHTML();

      const currentSenderEmail = defaultSender || senderEmail;
      const senderUser = usersList.find(u => u.email?.toLowerCase().trim() === currentSenderEmail?.toLowerCase().trim());
      const senderNameVal = senderUser?.displayName || (currentSenderEmail ? currentSenderEmail.split('@')[0] : 'Account Manager');
      const senderPhoneVal = formatMobileForDisplay(getRepresentativePhoneNumber(senderUser, 'telcode') || senderUser?.phoneNumber || senderUser?.mobile || '');
      const senderTelcodeVal = extractUserTelcodeNumber(senderUser || userProfile, 'telcode') || senderPhoneVal;
      const senderSignatureVal = `
        <p style="margin-top: 20px;">Kind regards,<br/>
        <strong>${senderNameVal}</strong><br/>
        MailPlus<br/>
        ${senderPhoneVal ? `Phone: ${senderPhoneVal}<br/>` : ''}Email: <a href="mailto:${currentSenderEmail}">${currentSenderEmail}</a></p>
      `;

      const thermoguardLinkVal = `
        <p>Also please see link to thermoguard as promised:<br/>
        Thermo guard cool‑chain packaging<br/>
        <a href="https://www.thermogard.com/" target="_blank" rel="noopener noreferrer">https://www.thermogard.com/</a></p>
      `;

      const encryptedId = lead.id ? encryptLeadId(lead.id) : '';
      const sofPublicLink = lead.sofLink || (lead as any).standingOrderFormLink || (lead.id ? `https://prospectplus.com.au/sof/${encryptedId}` : '');

      let finalBody = rawBody
        .replace(/\{\{Contact\.Name\}\}/gi, firstName)
        .replace(/\{\{FirstName\}\}/gi, firstName)
        .replace(/\{\{Company\.Name\}\}/gi, lead.companyName || 'Your Company')
        .replace(/\{\{Sender\.Signature\}\}/gi, senderSignatureVal)
        .replace(/\{\{Thermoguard\.Link\}\}/gi, thermoguardLinkVal)
        .replace(/\{\{Lead\.StandingOrderFormLink\}\}/gi, sofPublicLink)
        .replace(/\{\{Lead\.SOFLink\}\}/gi, sofPublicLink)
        .replace(/\{\{Lead\.StandingOrderLink\}\}/gi, sofPublicLink)
        .replace(/\{\{StandingOrderFormLink\}\}/gi, sofPublicLink)
        .replace(/\{\{SOFLink\}\}/gi, sofPublicLink)
        .replace(/\{\{StandingOrderLink\}\}/gi, sofPublicLink)
        .replace(/\{\{sof_link\}\}/gi, sofPublicLink)
        .replace(/\{\{SOF_Link\}\}/gi, sofPublicLink)
        .replace(/\{\{prm_1kg\}\}/gi, getProductValue('1kg', 'base'))
        .replace(/\{\{fsc_1kg\}\}/gi, getProductValue('1kg', 'surcharge'))
        .replace(/\{\{prm_3kg\}\}/gi, getProductValue('3kg', 'base'))
        .replace(/\{\{fsc_3kg\}\}/gi, getProductValue('3kg', 'surcharge'))
        .replace(/\{\{prm_5kg\}\}/gi, getProductValue('5kg', 'base'))
        .replace(/\{\{fsc_5kg\}\}/gi, getProductValue('5kg', 'surcharge'))
        .replace(/\{\{prm_10kg\}\}/gi, getProductValue('10kg', 'base'))
        .replace(/\{\{fsc_10kg\}\}/gi, getProductValue('10kg', 'surcharge'))
        .replace(/\{\{prm_20kg\}\}/gi, getProductValue('20kg', 'base'))
        .replace(/\{\{fsc_20kg\}\}/gi, getProductValue('20kg', 'surcharge'))
        .replace(/\{\{ProductsTable\}\}/gi, productsTableHTML)
        .replace(/\{\{Products\}\}/gi, productsTableHTML);

      finalBody = replaceTemplatePlaceholders(finalBody, {
        lead,
        accountManager: {
          name: lead.accountManagerAssigned || senderNameVal,
          mobile: senderPhoneVal,
          telcodeNumber: senderTelcodeVal,
          email: currentSenderEmail,
        },
        currentUser: {
          name: extractUserName(userProfile) || senderNameVal,
          aircallNumber: senderTelcodeVal,
          telcodeNumber: senderTelcodeVal,
          email: currentSenderEmail,
        },
        salesRep: lead.salesRepAssigned || senderNameVal,
      });

      const hasCustomTable = /\{\{prm_1kg\}\}/i.test(rawBody) || /\{\{prm_3kg\}\}/i.test(rawBody);

      if (!/\{\{ProductsTable\}\}/i.test(rawBody) && !/\{\{Products\}\}/i.test(rawBody) && !hasCustomTable) {
        finalBody += `<br/>${productsTableHTML}`;
      }

      let resolvedSubject = rawSubject;
      const primaryContact = lead.contacts?.find((c: any) => c.isPrimary) || (lead.contacts && lead.contacts.length > 0 ? lead.contacts[0] : null);
      const contactName = primaryContact?.name || 'Customer';
      
      resolvedSubject = resolvedSubject.replace(/\{\{Contact\.Name\}\}/gi, contactName);
      resolvedSubject = resolvedSubject.replace(/\{\{Company\.Name\}\}/gi, lead.companyName || '');
      resolvedSubject = resolvedSubject.replace(/\{\{SalesRep\.Name\}\}/gi, userProfile?.displayName || userProfile?.firstName || 'Account Manager');
      resolvedSubject = resolvedSubject.replace(/\{\{Lead\.StandingOrderFormLink\}\}/gi, sofPublicLink);
      resolvedSubject = resolvedSubject.replace(/\{\{Lead\.SOFLink\}\}/gi, sofPublicLink);
      resolvedSubject = resolvedSubject.replace(/\{\{Lead\.StandingOrderLink\}\}/gi, sofPublicLink);
      resolvedSubject = resolvedSubject.replace(/\{\{StandingOrderFormLink\}\}/gi, sofPublicLink);
      resolvedSubject = resolvedSubject.replace(/\{\{SOFLink\}\}/gi, sofPublicLink);
      resolvedSubject = resolvedSubject.replace(/\{\{StandingOrderLink\}\}/gi, sofPublicLink);

      setSubject(resolvedSubject);
      setMessage(finalBody);
    } catch (error) {
      console.error('Error fetching template:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to load quote template.' });
    } finally {
      setIsLoadingTemplate(false);
    }
  };

  const handleSend = async () => {
    if (selectedTo.length === 0) {
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Please select at least one recipient.' });
      return;
    }
    if (!subject.trim()) {
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Subject cannot be empty.' });
      return;
    }
    if (!message.trim()) {
      toast({ variant: 'destructive', title: 'Validation Error', description: 'Message cannot be empty.' });
      return;
    }

    setIsSending(true);
    setSendingProgress(35);
    setSendingStep('Preparing product quote email payload...');
    try {
      const toEmails = selectedTo.join(',');

      setSendingProgress(60);
      setSendingStep('Dispatching quote email via email campaign API...');

      const response = await authFetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: toEmails,
          cc,
          bcc,
          subject,
          html: message,
          customFrom: senderEmail,
          isTemplate: true,
          leadId: lead.id,
          notifyOnOpen: true,
          notifyUserId: user?.uid || userProfile?.uid,
          notifyUserEmail: senderEmail || user?.email,
          trackingCategory: 'quote'
        }),
      });

      const result = await response.json();
      if (result.success) {
        setSendingProgress(100);
        setSendingStep('Quote sent successfully!');
        toast({ title: 'Quote Sent', description: 'Your quote has been dispatched successfully.' });
        onClose();
      } else {
        toast({ variant: 'destructive', title: 'Send Failed', description: result.message || 'Failed to send quote.' });
      }
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: 'An unexpected error occurred while sending the quote.' });
    } finally {
      setIsSending(false);
      setSendingProgress(0);
    }
  };

  const toggleToEmail = (email: string) => {
    setSelectedTo((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Send Product Quote</DialogTitle>
          <DialogDescription>
            Review and edit the quote before sending it to the prospect.
          </DialogDescription>
        </DialogHeader>

        {isSending ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 min-h-[300px]">
            <div className="w-full max-w-md bg-card border border-border/80 rounded-2xl p-6 sm:p-8 shadow-xl text-center space-y-6 animate-in fade-in-50 zoom-in-95 duration-200">
              <div className="relative inline-flex items-center justify-center">
                <div className="absolute -inset-2 rounded-full bg-primary/20 animate-ping opacity-75" />
                <div className="relative p-4 bg-primary/10 text-primary rounded-full border border-primary/20">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              </div>
              
              <div className="space-y-1.5">
                <h3 className="font-bold text-lg text-foreground tracking-tight">Sending Product Quote Email</h3>
                <p className="text-xs text-muted-foreground transition-all duration-300 min-h-[20px] font-medium">
                  {sendingStep || 'Delivering quote email to customer and updating records...'}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-muted-foreground">Sending Progress</span>
                  <span className="font-mono text-primary font-bold text-sm">{Math.round(sendingProgress)}%</span>
                </div>
                <Progress value={sendingProgress} className="h-3 w-full bg-muted transition-all duration-300" />
              </div>
            </div>
          </div>
        ) : isLoadingTemplate ? (
          <div className="flex-1 flex justify-center items-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4 py-4 flex-1 overflow-y-auto pr-2">
            
            {/* From Selection */}
            <div className="space-y-2">
              <Label>From</Label>
               <Select 
                 value={senderEmail} 
                 onValueChange={(val) => setSenderEmail(val)}
               >
                 <SelectTrigger>
                   <SelectValue placeholder="Select Sender Email" />
                 </SelectTrigger>
                 <SelectContent>
                   <SelectItem value="sales@mailplus.com.au">
                     MailPlus Sales (sales@mailplus.com.au)
                   </SelectItem>
                   {groupedUsers.map(group => (
                     <SelectGroup key={group.name}>
                       <SelectLabel>{group.name}</SelectLabel>
                       {group.users.map(u => (
                         <SelectItem key={u.uid || u.email} value={u.email}>
                           {u.displayName || u.email} ({u.email})
                         </SelectItem>
                       ))}
                     </SelectGroup>
                   ))}
                   {groupedUsers.length === 0 && user?.email && (
                     <SelectItem value={user.email}>
                       {user.displayName || user.email} ({user.email})
                     </SelectItem>
                   )}
                 </SelectContent>
               </Select>
            </div>

            {/* To Selection */}
            <div className="space-y-2">
              <Label>To</Label>
              {availableEmails.length === 0 ? (
                <div className="text-sm text-destructive">No email addresses found for this lead.</div>
              ) : (
                <div className="flex flex-col gap-2">
                  {availableEmails.map((item) => (
                    <div key={item.email} className="flex items-center space-x-2">
                      <Checkbox
                        id={`to-${item.email}`}
                        checked={selectedTo.includes(item.email)}
                        onCheckedChange={() => toggleToEmail(item.email)}
                      />
                      <label
                        htmlFor={`to-${item.email}`}
                        className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                      >
                        {item.label} ({item.email})
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* CC and BCC */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="cc">CC</Label>
                <Input
                  id="cc"
                  placeholder="Comma separated emails"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                />
                {accountManagerEmail && !cc.includes(accountManagerEmail) && (
                  <p className="text-xs text-muted-foreground mt-1 cursor-pointer hover:underline" onClick={() => setCc(prev => prev ? `${prev}, ${accountManagerEmail}` : accountManagerEmail)}>
                    Suggestion (Account Manager): <span className="font-semibold text-primary">{accountManagerEmail}</span>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="bcc">BCC</Label>
                <Input
                  id="bcc"
                  placeholder="Comma separated emails"
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                />
                {accountManagerEmail && !bcc.includes(accountManagerEmail) && (
                  <p className="text-xs text-muted-foreground mt-1 cursor-pointer hover:underline" onClick={() => setBcc(prev => prev ? `${prev}, ${accountManagerEmail}` : accountManagerEmail)}>
                    Suggestion (Account Manager): <span className="font-semibold text-primary">{accountManagerEmail}</span>
                  </p>
                )}
              </div>
            </div>

            <OpenTrackingTips className="mt-2" />

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label htmlFor="product-email-subject">Subject</Label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs px-2 py-1 gap-1">
                      Placeholders <ChevronDown className="h-3 w-3" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-60 overflow-y-auto">
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Contact.Name}}')}>Contact Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Company.Name}}')}>Company Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{SalesRep.Name}}')}>Sales Rep Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Lead.StandingOrderFormLink}}')}>Standing Order Form Link</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <Input
                id="product-email-subject"
                placeholder="Quote Subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div className="space-y-2 flex flex-col min-h-[300px]">
              <div className="flex justify-between items-center">
                <Label htmlFor="message">Message</Label>
                <div className="flex gap-2 flex-wrap">
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm" 
                    className="h-8 text-xs" 
                    onClick={() => {
                      setMessage(prev => prev + ' {{Lead.StandingOrderFormLink}}');
                    }}
                  >
                    + Standing Order Link
                  </Button>
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm" 
                    className="h-8 text-xs" 
                    onClick={() => {
                      const thermoguardLinkVal = `
                        <p>Also please see link to thermoguard as promised:<br/>
                        Thermo guard cool‑chain packaging<br/>
                        <a href="https://www.thermogard.com/" target="_blank" rel="noopener noreferrer">https://www.thermogard.com/</a></p>
                      `;
                      setMessage(prev => prev + thermoguardLinkVal);
                    }}
                  >
                    + Thermoguard Link
                  </Button>
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm" 
                    className="h-8 text-xs" 
                    onClick={() => {
                      const senderUser = allUsers.find(u => u.email?.toLowerCase().trim() === senderEmail?.toLowerCase().trim());
                      const senderNameVal = senderUser?.displayName || (senderEmail ? senderEmail.split('@')[0] : 'Account Manager');
                      const senderPhoneVal = senderUser?.phoneNumber || senderUser?.mobile || '';
                      const senderSignatureVal = `
                        <p style="margin-top: 20px;">Kind regards,<br/>
                        <strong>${senderNameVal}</strong><br/>
                        MailPlus<br/>
                        ${senderPhoneVal ? `Phone: ${senderPhoneVal}<br/>` : ''}Email: <a href="mailto:${senderEmail}">${senderEmail}</a></p>
                      `;
                      setMessage(prev => prev + senderSignatureVal);
                    }}
                  >
                    + Sender Signature
                  </Button>
                </div>
              </div>
              <div className="flex-1 border rounded-md overflow-hidden bg-white mt-1">
                 <RichTextEditor 
                    value={message} 
                    onChange={setMessage} 
                    className="h-full border-none shadow-none"
                  />
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={onClose} disabled={isSending}>
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={isSending || selectedTo.length === 0 || isLoadingTemplate}
            className="gap-2"
          >
            {isSending ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending... ({Math.round(sendingProgress)}%)
              </span>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Send Quote
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
