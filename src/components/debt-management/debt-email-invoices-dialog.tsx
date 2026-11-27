'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Mail,
  Send,
  Loader2,
  FileText,
  AlertCircle,
  Plus,
  Receipt,
  User,
  Users,
  Eye,
  Trash2,
  X,
  Sparkles,
  FileSpreadsheet,
  Check,
  Paperclip,
} from 'lucide-react';
import { storage, firestore } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, getDoc } from 'firebase/firestore';
import {
  DebtAccount,
  DebtContact,
  DebtEmailSendMode,
  DebtStatementItem,
  DebtStatementItemType,
  formatCurrency,
} from '@/lib/debt-management-types';
import {
  DEBT_EMAIL_TEMPLATES,
  DebtEmailTemplateId,
  buildOverdueInvoicesEmailHtml,
  computeStatementLedger,
  formatStatementNumber,
} from '@/lib/debt-management-email-templates';
import {
  buildDebtInvoicePdfDataUri,
  buildDebtStatementPdfDataUri,
  resolveCompanyAddressForPdf,
} from '@/lib/debt-invoice-pdf';
import { useToast } from '@/hooks/use-toast';

interface DebtEmailInvoicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: DebtAccount | null;
  contacts?: DebtContact[];
  initialSelectedInvoiceIds?: string[];
  currentUser?: { name?: string; email?: string; uid?: string };
  onSuccess?: () => void;
}

type DialogTab = 'compose' | 'statement' | 'attachments' | 'preview';

function formatSignedCurrency(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-$${abs}` : `$${abs}`;
}

export function DebtEmailInvoicesDialog({
  open,
  onOpenChange,
  account,
  contacts = [],
  initialSelectedInvoiceIds,
  currentUser,
  onSuccess,
}: DebtEmailInvoicesDialogProps) {
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<DialogTab>('compose');
  const [sendMode, setSendMode] = useState<DebtEmailSendMode>('statement');
  const [previewAttachmentIdx, setPreviewAttachmentIdx] = useState<number>(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState<DebtEmailTemplateId>('standard');

  // Recipients
  const [includePrimaryEmail, setIncludePrimaryEmail] = useState(true);
  const [selectedContactEmails, setSelectedContactEmails] = useState<string[]>([]);
  const [manualEmails, setManualEmails] = useState<string[]>([]);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [ccEmails, setCcEmails] = useState('');

  // Content
  const [subject, setSubject] = useState('');
  const [customMessage, setCustomMessage] = useState('');

  // Statement Items
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [customStatementItems, setCustomStatementItems] = useState<DebtStatementItem[]>([]);

  // Inline Add Statement Entry form
  const [showAddEntryForm, setShowAddEntryForm] = useState(false);
  const [entryType, setEntryType] = useState<DebtStatementItemType>('credit');
  const [entryReference, setEntryReference] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [entryDescription, setEntryDescription] = useState('');
  const [entryAmount, setEntryAmount] = useState('');

  const [attachments, setAttachments] = useState<Array<{ name: string; url: string }>>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [fullInvoicesMap, setFullInvoicesMap] = useState<Record<string, any>>({});
  const [companyBillingMeta, setCompanyBillingMeta] = useState<{
    address?: any;
    maapBankAcctNo?: string;
    abn?: string;
    franchiseeName?: string;
    customerInvoiceTerms?: string;
  }>({});
  const [isLoadingPdfData, setIsLoadingPdfData] = useState(false);

  // Merge contacts prop + account.contacts and deduplicate by lowercase email
  const availableContacts = useMemo(() => {
    const combined = [...contacts, ...(account?.contacts || [])];
    const seen = new Set<string>();
    const result: DebtContact[] = [];
    for (const c of combined) {
      const email = (c.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;
      if (seen.has(email)) continue;
      seen.add(email);
      result.push({ ...c, email: c.email!.trim() });
    }
    return result;
  }, [contacts, account?.contacts]);

  // Initialize form when dialog opens or account changes
  useEffect(() => {
    if (account && open) {
      setActiveTab('compose');
      setSendMode('statement');
      setPreviewAttachmentIdx(0);
      setSelectedTemplateId('standard');
      setIncludePrimaryEmail(Boolean(account.email));
      setSelectedContactEmails([]);
      setManualEmails([]);
      setNewEmailInput('');
      setCcEmails(currentUser?.email ? currentUser.email : '');
      setCustomStatementItems([]);
      setAttachments([]);
      setShowAddEntryForm(false);
      setEntryType('credit');
      setEntryReference('');
      setEntryDate(new Date().toLocaleDateString('en-AU'));
      setEntryDescription('');
      setEntryAmount('');

      const allIds = account.invoices.map((inv) => inv.id);
      const preselected =
        initialSelectedInvoiceIds && initialSelectedInvoiceIds.length > 0
          ? initialSelectedInvoiceIds
          : allIds;
      setSelectedInvoiceIds(preselected);

      const defaultTpl = DEBT_EMAIL_TEMPLATES[0];
      const initTotal = account.invoices
        .filter((inv) => preselected.includes(inv.id))
        .reduce((sum, inv) => sum + (inv.invoiceTotal || 0), 0);

      setSubject(
        defaultTpl.buildSubject({
          companyName: account.companyName,
          accountNumber: account.accountNumber,
        })
      );
      setCustomMessage(
        defaultTpl.buildBody({
          companyName: account.companyName,
          accountNumber: account.accountNumber,
          totalBalance: initTotal,
          itemCount: preselected.length,
        })
      );

      // Fetch full Firestore invoice line items & company billing address for accurate PDF previews
      setIsLoadingPdfData(true);
      Promise.all([
        getDoc(doc(firestore, 'companies', account.companyId)).catch(() => null),
        ...account.invoices.map((inv) =>
          getDoc(doc(firestore, 'companies', account.companyId, 'invoices', inv.id)).catch(() => null)
        ),
      ])
        .then(([compSnap, ...invSnaps]) => {
          if (compSnap && compSnap.exists()) {
            const cData = compSnap.data() || {};
            setCompanyBillingMeta({
              address: resolveCompanyAddressForPdf(cData),
              maapBankAcctNo:
                cData.maapBankAcctNo || cData.maap_bank_acct_no || cData.maapBankAccountNo || '',
              abn: cData.abn || cData.companyAbn || account.abn || '',
              franchiseeName:
                cData.franchiseeName || cData.franchisee || account.franchiseeName || '',
              customerInvoiceTerms:
                cData.customerInvoiceTerms || cData.invoiceTerms || account.customerInvoiceTerms || '',
            });
          } else {
            setCompanyBillingMeta({});
          }

          const nextMap: Record<string, any> = {};
          account.invoices.forEach((inv, idx) => {
            const snap = invSnaps[idx];
            if (snap && snap.exists()) {
              nextMap[inv.id] = { id: snap.id, ...snap.data() };
            }
          });
          setFullInvoicesMap(nextMap);
        })
        .finally(() => {
          setIsLoadingPdfData(false);
        });
    }
  }, [account, open, initialSelectedInvoiceIds, currentUser?.email]);

  const selectedInvoices = useMemo(() => {
    if (!account?.invoices) return [];
    const set = new Set(selectedInvoiceIds);
    return account.invoices.filter((inv) => set.has(inv.id));
  }, [account?.invoices, selectedInvoiceIds]);

  const statementItems: DebtStatementItem[] = useMemo(() => {
    const balanceForwards = customStatementItems.filter((i) => i.type === 'balance_forward');
    const otherCustom = customStatementItems.filter((i) => i.type !== 'balance_forward');

    const invoiceItems: DebtStatementItem[] = selectedInvoices.map((inv) => ({
      id: inv.id,
      type: 'invoice',
      reference: inv.invoiceDocumentID,
      date: inv.invoiceDate || 'N/A',
      dueDate: inv.dueDate || 'Past Due',
      daysOverdue: inv.daysOverdue,
      taxTotal: inv.gstTotal,
      invoiceTotal: inv.invoiceTotal,
      amount: Number(inv.invoiceTotal || 0),
      isCustom: false,
    }));
    return [...balanceForwards, ...invoiceItems, ...otherCustom];
  }, [selectedInvoices, customStatementItems]);

  const ledger = useMemo(() => {
    return computeStatementLedger(
      statementItems,
      account?.companyName || '',
      account?.accountNumber
    );
  }, [statementItems, account?.companyName, account?.accountNumber]);

  const statementSummary = useMemo(() => {
    let charges = 0;
    let creditsAndPayments = 0;
    for (const item of statementItems) {
      if (item.amount >= 0) {
        charges += item.amount;
      } else {
        creditsAndPayments += Math.abs(item.amount);
      }
    }
    return {
      charges,
      creditsAndPayments,
      netBalance: charges - creditsAndPayments,
    };
  }, [statementItems]);

  const resolvedRecipientEmails = useMemo(() => {
    const list: string[] = [];
    if (includePrimaryEmail && account?.email && account.email.includes('@')) {
      list.push(account.email.trim().toLowerCase());
    }
    for (const e of selectedContactEmails) {
      if (e.includes('@')) list.push(e.trim().toLowerCase());
    }
    for (const e of manualEmails) {
      if (e.includes('@')) list.push(e.trim().toLowerCase());
    }
    if (newEmailInput.trim()) {
      const typed = newEmailInput
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'));
      list.push(...typed);
    }
    return Array.from(new Set(list));
  }, [includePrimaryEmail, account?.email, selectedContactEmails, manualEmails, newEmailInput]);

  const parsedCcEmails = useMemo(() => {
    if (!ccEmails.trim()) return [];
    return Array.from(
      new Set(
        ccEmails
          .split(/[,;\s]+/)
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes('@'))
      )
    );
  }, [ccEmails]);

  const previewHtml = useMemo(() => {
    if (!account) return '';
    return buildOverdueInvoicesEmailHtml({
      companyName: account.companyName,
      accountNumber: account.accountNumber,
      abn: account.abn,
      contactName: account.contactName,
      recipientEmails: resolvedRecipientEmails,
      ccEmails: parsedCcEmails,
      subject: subject.trim() || `Account Statement - ${account.companyName}`,
      customMessage: customMessage.trim(),
      invoices: selectedInvoices,
      statementItems,
      totalOverdueBalance: statementSummary.netBalance,
      collectorName: currentUser?.name || 'MailPlus Credit Management',
      collectorEmail: currentUser?.email || 'accounts@mailplus.com.au',
      sendMode,
    });
  }, [
    account,
    resolvedRecipientEmails,
    parsedCcEmails,
    subject,
    customMessage,
    selectedInvoices,
    statementItems,
    statementSummary.netBalance,
    currentUser?.name,
    currentUser?.email,
    sendMode,
  ]);

  const generatedPdfAttachments = useMemo(() => {
    if (!account || !open) return [];
    const list: Array<{ name: string; url: string; kind: 'statement' | 'invoice' }> = [];
    if (sendMode === 'statement' || sendMode === 'both') {
      const stmtPdf = buildDebtStatementPdfDataUri({
        companyName: account.companyName,
        accountNumber: account.accountNumber,
        abn: account.abn,
        invoices: selectedInvoices,
        statementItems,
      });
      list.push({ ...stmtPdf, kind: 'statement' });
    }
    if ((sendMode === 'invoices' || sendMode === 'both') && selectedInvoices.length > 0) {
      for (const inv of selectedInvoices) {
        const fullDoc = fullInvoicesMap[inv.id] || {};
        const invPdf = buildDebtInvoicePdfDataUri(
          {
            ...fullDoc,
            ...inv,
            franchiseeName: fullDoc.franchiseeName || fullDoc.franchisee || inv.franchiseeName || companyBillingMeta.franchiseeName || account.franchiseeName,
            invoiceTerms:
              fullDoc.customerInvoiceTerms ||
              fullDoc.invoiceTerms ||
              fullDoc.terms ||
              companyBillingMeta.customerInvoiceTerms ||
              account.customerInvoiceTerms ||
              account.invoiceTerms,
            billingAddress: fullDoc.billingAddress || fullDoc.companyAddress,
            periodStartDate: fullDoc.periodStartDate || fullDoc.startDate,
            periodEndDate: fullDoc.periodEndDate || fullDoc.endDate,
            customerPO: fullDoc.customerPO || fullDoc.customerPo || fullDoc.poNumber,
          },
          {
            companyName: account.companyName,
            accountNumber: account.accountNumber,
            abn: companyBillingMeta.abn || account.abn,
            address: companyBillingMeta.address,
            maapBankAcctNo: companyBillingMeta.maapBankAcctNo,
            franchiseeName: companyBillingMeta.franchiseeName || account.franchiseeName,
            customerInvoiceTerms:
              companyBillingMeta.customerInvoiceTerms || account.customerInvoiceTerms || account.invoiceTerms,
          }
        );
        list.push({ ...invPdf, kind: 'invoice' });
      }
    }
    return list;
  }, [account, open, sendMode, selectedInvoices, statementItems, fullInvoicesMap, companyBillingMeta]);

  const handleSelectTemplate = (tplId: DebtEmailTemplateId) => {
    setSelectedTemplateId(tplId);
    if (!account) return;
    const tpl = DEBT_EMAIL_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubject(
      tpl.buildSubject({
        companyName: account.companyName,
        accountNumber: account.accountNumber,
      })
    );
    if (tplId !== 'custom') {
      setCustomMessage(
        tpl.buildBody({
          companyName: account.companyName,
          accountNumber: account.accountNumber,
          totalBalance: statementSummary.netBalance,
          itemCount: statementItems.length,
        })
      );
    }
  };

  const handleToggleContactEmail = (email: string) => {
    const normalized = email.trim().toLowerCase();
    setSelectedContactEmails((prev) =>
      prev.includes(normalized) ? prev.filter((e) => e !== normalized) : [...prev, normalized]
    );
  };

  const handleAddManualEmails = () => {
    if (!newEmailInput.trim()) return;
    const parsed = newEmailInput
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'));
    if (parsed.length === 0) {
      toast({
        title: 'Invalid email address',
        description: 'Please enter a valid email address.',
        variant: 'destructive',
      });
      return;
    }
    setManualEmails((prev) => Array.from(new Set([...prev, ...parsed])));
    setNewEmailInput('');
  };

  const handleRemoveRecipientEmail = (email: string) => {
    const normalized = email.trim().toLowerCase();
    if (account?.email && account.email.trim().toLowerCase() === normalized) {
      setIncludePrimaryEmail(false);
    }
    setSelectedContactEmails((prev) => prev.filter((e) => e !== normalized));
    setManualEmails((prev) => prev.filter((e) => e !== normalized));
  };

  const handleToggleInvoice = (invId: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(invId) ? prev.filter((id) => id !== invId) : [...prev, invId]
    );
  };

  const handleToggleAllInvoices = () => {
    if (!account?.invoices) return;
    if (selectedInvoiceIds.length === account.invoices.length) {
      setSelectedInvoiceIds([]);
    } else {
      setSelectedInvoiceIds(account.invoices.map((i) => i.id));
    }
  };

  const handleAddCustomStatementEntry = () => {
    const rawAmount = parseFloat(entryAmount);
    const effectiveRef =
      entryType === 'balance_forward' && !entryReference.trim()
        ? 'Balance Forward'
        : entryReference.trim();

    if (!effectiveRef) {
      toast({
        title: 'Reference required',
        description: 'Please enter a Reference / Document # (e.g. CR-1042, PMT-8821).',
        variant: 'destructive',
      });
      return;
    }
    if (isNaN(rawAmount) || rawAmount === 0) {
      toast({
        title: 'Valid amount required',
        description: 'Please enter a non-zero amount.',
        variant: 'destructive',
      });
      return;
    }

    const signedAmount =
      entryType === 'credit' || entryType === 'payment'
        ? -Math.abs(rawAmount)
        : entryType === 'invoice'
          ? Math.abs(rawAmount)
          : rawAmount;

    const newItem: DebtStatementItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: entryType,
      reference: effectiveRef,
      date: entryDate.trim() || new Date().toLocaleDateString('en-AU'),
      description:
        entryDescription.trim() ||
        (entryType === 'balance_forward'
          ? 'Balance Forward'
          : entryType === 'credit'
            ? 'Credit Note'
            : entryType === 'payment'
              ? 'Payment Received'
              : entryType === 'adjustment'
                ? 'Account Adjustment'
                : 'Additional Invoice'),
      amount: signedAmount,
      isCustom: true,
    };

    setCustomStatementItems((prev) => [...prev, newItem]);
    setEntryReference('');
    setEntryDescription('');
    setEntryAmount('');
    setShowAddEntryForm(false);
  };

  const handleRemoveStatementItem = (item: DebtStatementItem) => {
    if (item.isCustom) {
      setCustomStatementItems((prev) => prev.filter((i) => i.id !== item.id));
    } else {
      setSelectedInvoiceIds((prev) => prev.filter((id) => id !== item.id));
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !account) return;

    setIsUploading(true);
    try {
      const uploaded: Array<{ name: string; url: string }> = [];
      for (const file of Array.from(files)) {
        const storageRef = ref(
          storage,
          `debt-management/attachments/${account.companyId}/${Date.now()}_${file.name}`
        );
        await uploadBytes(storageRef, file);
        const downloadURL = await getDownloadURL(storageRef);
        uploaded.push({ name: file.name, url: downloadURL });
      }
      setAttachments((prev) => [...prev, ...uploaded]);
      toast({
        title: 'Attachment(s) Added',
        description: `${uploaded.length} file(s) attached to this email.`,
      });
    } catch (err) {
      console.error('Error uploading attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: 'Failed to upload one or more attachments.',
      });
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const removeAttachment = (url: string) => {
    setAttachments((prev) => prev.filter((a) => a.url !== url));
  };

  const handleSend = async () => {
    if (!account) return;

    if (resolvedRecipientEmails.length === 0) {
      toast({
        title: 'Recipient email required',
        description: 'Please specify at least one recipient email address.',
        variant: 'destructive',
      });
      return;
    }

    if (statementItems.length === 0) {
      toast({
        title: 'Statement is empty',
        description: 'Please include at least one invoice, credit, payment, or adjustment.',
        variant: 'destructive',
      });
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Credit Specialist',
          'x-user-email': currentUser?.email || 'accounts@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'send_invoices_email',
          companyId: account.companyId,
          companyName: account.companyName,
          accountNumber: account.accountNumber,
          contactName: account.contactName,
          recipientEmails: resolvedRecipientEmails,
          ccEmails: parsedCcEmails,
          subject: subject.trim(),
          customMessage: customMessage.trim(),
          invoices: selectedInvoices,
          statementItems,
          attachments: attachments.length > 0 ? attachments : undefined,
          templateId: selectedTemplateId,
          totalOverdueBalance: statementSummary.netBalance,
          sendMode,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to dispatch statement email.');
      }

      toast({
        title: 'Statement email dispatched',
        description: `Successfully emailed statement (${statementItems.length} item(s)) to ${resolvedRecipientEmails.join(
          ', '
        )}.`,
      });

      if (onSuccess) {
        onSuccess();
      }
      onOpenChange(false);
    } catch (err: any) {
      console.error('Failed to send statement email:', err);
      toast({
        title: 'Email failed to send',
        description: err.message || 'Could not send statement email. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSending(false);
    }
  };

  if (!account) return null;

  const renderAddEntryForm = () => (
    <div className="p-3.5 rounded-xl bg-slate-50 border border-[#095c7b]/25 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[#095c7b]">
          Add Invoice, Credit, Payment, or Adjustment to Statement
        </span>
        <button
          type="button"
          onClick={() => setShowAddEntryForm(false)}
          className="text-slate-400 hover:text-slate-600 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        <div>
          <Label className="text-[11px] font-semibold text-slate-600 mb-1 block">Type</Label>
          <Select
            value={entryType}
            onValueChange={(v) => setEntryType(v as DebtStatementItemType)}
          >
            <SelectTrigger className="h-8 text-xs bg-white rounded-lg">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="invoice">Invoice (+)</SelectItem>
              <SelectItem value="credit">Credit Note (-)</SelectItem>
              <SelectItem value="payment">Payment (-)</SelectItem>
              <SelectItem value="balance_forward">Balance Forward (+/-)</SelectItem>
              <SelectItem value="adjustment">Adjustment (+/-)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-[11px] font-semibold text-slate-600 mb-1 block">Ref / Doc #</Label>
          <Input
            value={entryReference}
            onChange={(e) => setEntryReference(e.target.value)}
            placeholder="e.g. CR-1042"
            className="h-8 text-xs bg-white rounded-lg"
          />
        </div>
        <div>
          <Label className="text-[11px] font-semibold text-slate-600 mb-1 block">Date</Label>
          <Input
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
            placeholder="DD/MM/YYYY"
            className="h-8 text-xs bg-white rounded-lg"
          />
        </div>
        <div>
          <Label className="text-[11px] font-semibold text-slate-600 mb-1 block">
            Amount ($)
          </Label>
          <Input
            type="number"
            step="0.01"
            value={entryAmount}
            onChange={(e) => setEntryAmount(e.target.value)}
            placeholder="0.00"
            className="h-8 text-xs bg-white rounded-lg font-mono"
          />
        </div>
        <div className="flex items-end">
          <Button
            type="button"
            onClick={handleAddCustomStatementEntry}
            className="w-full h-8 text-xs bg-[#095c7b] hover:bg-[#074760] text-white rounded-lg gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </Button>
        </div>
      </div>
      <div>
        <Input
          value={entryDescription}
          onChange={(e) => setEntryDescription(e.target.value)}
          placeholder="Optional description (e.g. Partial EFT payment received, Fuel surcharge credit)"
          className="h-8 text-xs bg-white rounded-lg"
        />
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] flex flex-col bg-white p-0 border border-slate-200 overflow-hidden">
        {/* Modal Header */}
        <div className="p-5 bg-gradient-to-r from-[#095c7b] via-[#074760] to-[#042838] text-white flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white shrink-0">
                <Mail className="w-4 h-4" />
              </span>
              <DialogTitle className="text-lg font-bold tracking-tight text-white">
                Email Invoices &amp; Account Statement
              </DialogTitle>
            </div>
            <p className="text-xs text-white/80 pl-10">
              Select a template, manage recipients or contacts, customize the statement, and preview before sending.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] text-white/70 uppercase font-bold">Customer</div>
            <div className="text-sm font-bold text-white max-w-[200px] truncate">
              {account.companyName}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 pb-0 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'compose'
                ? 'border-[#095c7b] text-[#095c7b] bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Compose &amp; Recipients
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('statement')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'statement'
                ? 'border-[#095c7b] text-[#095c7b] bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              View Statement ({statementItems.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setPreviewAttachmentIdx(0);
                setActiveTab('attachments');
              }}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'attachments'
                ? 'border-[#095c7b] text-[#095c7b] bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
            >
              <Paperclip className="w-3.5 h-3.5" />
              Preview PDFs ({generatedPdfAttachments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'preview'
                ? 'border-[#095c7b] text-[#095c7b] bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Preview Full Email
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 pb-1.5 text-xs">
            <span className="text-slate-500">Statement Balance:</span>
            <span
              className={`font-mono font-bold px-2 py-0.5 rounded-md border ${statementSummary.netBalance <= 0
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
            >
              {formatSignedCurrency(statementSummary.netBalance)}
            </span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 text-xs text-slate-700">
          {activeTab === 'compose' && (
            <div className="space-y-5">
              {/* Section 0: Email Content Mode */}
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#095c7b]" />
                    What to Include in Email
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {selectedInvoices.length} of {account.invoices.length} invoice(s) selected
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'statement' as const,
                        label: 'Account Statement (PDF)',
                        desc: 'Attach Statement PDF — not in email body',
                      },
                      {
                        id: 'invoices' as const,
                        label: 'Selected Invoices (PDF)',
                        desc: `Attach ${selectedInvoices.length} invoice PDF(s) — not in body`,
                      },
                      {
                        id: 'both' as const,
                        label: 'Both (Statement + Invoice PDFs)',
                        desc: 'Attach Statement PDF & selected invoice PDFs',
                      },
                    ]
                  ).map((opt) => {
                    const active = sendMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSendMode(opt.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[#095c7b]/8 border-[#095c7b] ring-1 ring-[#095c7b]/30'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className={`text-xs font-bold ${active ? 'text-[#095c7b]' : 'text-slate-800'}`}>
                            {opt.label}
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 1: Recipients & Contacts */}
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#095c7b]" />
                    Recipients &amp; Contacts
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {resolvedRecipientEmails.length} recipient(s) selected
                  </span>
                </div>

                {/* Primary customer email option */}
                {account.email ? (
                  <div className="flex items-center gap-2.5 bg-white p-2.5 rounded-lg border border-slate-200">
                    <Checkbox
                      id="include-primary-email"
                      checked={includePrimaryEmail}
                      onCheckedChange={(checked) => setIncludePrimaryEmail(Boolean(checked))}
                    />
                    <label
                      htmlFor="include-primary-email"
                      className="text-xs cursor-pointer flex-1 flex flex-wrap items-center justify-between gap-1"
                    >
                      <span className="font-semibold text-slate-800">
                        Primary on Record: <strong>{account.email}</strong>
                      </span>
                      <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-600">
                        Account Email
                      </Badge>
                    </label>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>No primary email on record. Select a contact or enter an email below.</span>
                  </div>
                )}

                {/* Select from Linked Contacts */}
                {availableContacts.length > 0 && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#095c7b]" />
                      Select from Linked Contacts:
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      {availableContacts.map((c, idx) => {
                        const emailLower = (c.email || '').trim().toLowerCase();
                        const isSelected = resolvedRecipientEmails.includes(emailLower);
                        return (
                          <button
                            key={`${emailLower}-${idx}`}
                            type="button"
                            onClick={() => handleToggleContactEmail(emailLower)}
                            className={`px-2.5 py-1.5 rounded-lg border text-left transition-all flex items-center gap-2 cursor-pointer ${isSelected
                              ? 'bg-[#095c7b]/10 border-[#095c7b] text-[#095c7b]'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                              }`}
                          >
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border ${isSelected
                                ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                : 'bg-white border-slate-300'
                                }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                            <div>
                              <div className="font-semibold text-[11px] flex items-center gap-1">
                                <span>{c.name || 'Contact'}</span>
                                {c.isPrimary && (
                                  <span className="text-[9px] px-1 rounded bg-sky-100 text-sky-800 font-bold">
                                    Primary
                                  </span>
                                )}
                                {c.isAccountsPayable && (
                                  <span className="text-[9px] px-1 rounded bg-emerald-100 text-emerald-800 font-bold">
                                    AP
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">{c.email}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Selected To Chips + Add New Email */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 block">
                    To Email ID(s):
                  </Label>
                  {resolvedRecipientEmails.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 rounded-lg bg-white border border-slate-200">
                      {resolvedRecipientEmails.map((email) => (
                        <span
                          key={email}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 text-[11px] font-mono border border-slate-200"
                        >
                          {email}
                          <button
                            type="button"
                            onClick={() => handleRemoveRecipientEmail(email)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove email"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      value={newEmailInput}
                      onChange={(e) => setNewEmailInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ',') {
                          e.preventDefault();
                          handleAddManualEmails();
                        }
                      }}
                      placeholder="Add email ID (e.g. accounts@customer.com.au) and press Enter"
                      className="bg-white text-xs border-slate-200 rounded-xl h-9 flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAddManualEmails}
                      className="h-9 px-3 rounded-xl text-xs gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </Button>
                  </div>
                </div>

                {/* CC Email */}
                <div>
                  <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                    CC Email (Optional):
                  </Label>
                  <Input
                    type="text"
                    value={ccEmails}
                    onChange={(e) => setCcEmails(e.target.value)}
                    placeholder="e.g. accounts@mailplus.com.au"
                    className="bg-white text-xs border-slate-200 rounded-xl h-9 font-mono"
                  />
                </div>
              </div>

              {/* Section 2: Template, Subject & Email Body */}
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#095c7b]" />
                    Email Template &amp; Content
                  </h3>
                  <div className="w-full sm:w-64">
                    <Select
                      value={selectedTemplateId}
                      onValueChange={(v) => handleSelectTemplate(v as DebtEmailTemplateId)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-white rounded-lg border-slate-200">
                        <SelectValue placeholder="Select email template..." />
                      </SelectTrigger>
                      <SelectContent>
                        {DEBT_EMAIL_TEMPLATES.map((tpl) => (
                          <SelectItem key={tpl.id} value={tpl.id} className="text-xs">
                            {tpl.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                    Email Subject
                  </Label>
                  <Input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="bg-white text-xs border-slate-200 rounded-xl h-9"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                    Email Body / Cover Message
                  </Label>
                  <Textarea
                    rows={5}
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                    placeholder="Write any specific notes or payment deadlines for the customer..."
                    className="bg-white text-xs border-slate-200 rounded-xl resize-y"
                  />
                </div>

                {/* Multiple File Attachments */}
                <div className="pt-2 border-t border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#095c7b]" />
                      Attachments (Optional)
                      {attachments.length > 0 && (
                        <Badge variant="outline" className="text-[10px] bg-white text-[#095c7b] border-[#095c7b]/30">
                          {attachments.length} file{attachments.length === 1 ? '' : 's'}
                        </Badge>
                      )}
                    </Label>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#095c7b] cursor-pointer transition-colors">
                      {isUploading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Uploading...
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          Add Attachment(s)
                        </>
                      )}
                      <input
                        type="file"
                        multiple
                        onChange={handleFileUpload}
                        disabled={isUploading}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {attachments.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((att) => (
                        <div
                          key={att.url}
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                          <span className="max-w-[200px] truncate font-medium">{att.name}</span>
                          <button
                            type="button"
                            onClick={() => removeAttachment(att.url)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove attachment"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Attach supporting invoice PDFs, credit memos, or remittance files (multiple files supported).
                    </p>
                  )}
                </div>
              </div>

              {/* Section 3: Statement Items Quick Selector */}
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
                    Statement Items ({statementItems.length})
                  </h3>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowAddEntryForm((v) => !v)}
                      className="text-xs font-semibold text-[#095c7b] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Invoice / Credit / Payment
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleAllInvoices}
                      className="text-xs font-semibold text-slate-600 hover:underline cursor-pointer"
                    >
                      {selectedInvoiceIds.length === account.invoices.length
                        ? 'Deselect All Invoices'
                        : 'Select All Invoices'}
                    </button>
                  </div>
                </div>

                {showAddEntryForm && renderAddEntryForm()}

                {/* Overdue Invoices Checkboxes */}
                <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                  {account.invoices.map((inv) => {
                    const isSelected = selectedInvoiceIds.includes(inv.id);
                    return (
                      <div
                        key={inv.id}
                        onClick={() => handleToggleInvoice(inv.id)}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all cursor-pointer ${isSelected
                          ? 'bg-white border-[#095c7b] shadow-2xs'
                          : 'bg-white/60 border-slate-200 opacity-60 hover:opacity-100'
                          }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => handleToggleInvoice(inv.id)}
                            onClick={(e) => e.stopPropagation()}
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                {inv.invoiceDocumentID}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                {inv.daysOverdue}d overdue
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Date: {inv.invoiceDate || 'N/A'} • Due:{' '}
                              <strong className="text-rose-600">{inv.dueDate}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="font-mono font-bold text-slate-900 text-sm">
                          {formatCurrency(inv.invoiceTotal)}
                        </div>
                      </div>
                    );
                  })}

                  {/* Custom Added Statement Entries */}
                  {customStatementItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl border bg-white border-emerald-300 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] uppercase ${item.type === 'credit'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : item.type === 'payment'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : item.type === 'adjustment'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                        >
                          {item.type}
                        </Badge>
                        <div>
                          <div className="font-mono font-bold text-slate-900">{item.reference}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.date} {item.description ? `• ${item.description}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono font-bold text-sm ${item.amount < 0 ? 'text-emerald-700' : 'text-slate-900'
                            }`}
                        >
                          {formatSignedCurrency(item.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveStatementItem(item)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove from statement"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'statement' && (
            <div className="space-y-4">
              {/* Statement Header & Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Account Statement Builder</h3>
                  <p className="text-xs text-slate-500">
                    Review the statement below. You can add or remove invoices, credits, payments, and adjustments.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddEntryForm((v) => !v)}
                  className="h-8 text-xs rounded-xl border-[#095c7b]/30 text-[#095c7b] gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Invoice / Credit / Payment
                </Button>
              </div>

              {showAddEntryForm && renderAddEntryForm()}

              {/* Printable-style NetSuite/MailPlus Statement Card */}
              <div className="rounded-xl border border-slate-300 bg-white p-6 shadow-xs space-y-5 text-slate-900">
                {/* Top Header: MailPlus Logo + Company Details (Left) & Statement Meta (Right) */}
                <div className="flex flex-wrap items-start justify-between gap-6">
                  <div className="space-y-3">
                    <div className="inline-flex items-center justify-center bg-[#59595b] px-5 py-2.5 rounded-sm">
                      <span className="text-lg font-extrabold tracking-tight text-white">
                        mail<span className="text-[#f5c518]">plus</span>
                      </span>
                    </div>
                    <div className="text-[11px] leading-relaxed text-slate-800">
                      <div className="text-sm font-bold text-slate-900 mb-1">Mail Plus Pty Ltd</div>
                      <div>GPO Box 586</div>
                      <div>Sydney NSW 2001</div>
                      <div>Ph: 1300 65 65 95</div>
                      <div>Fax: 1300 65 65 94</div>
                      <div>Email: remittance@mailplus.com.au</div>
                      <div>ABN 45 609 801 194</div>
                    </div>
                  </div>

                  <div className="w-full sm:w-64 space-y-3">
                    <div className="text-xl font-bold text-slate-900">Statement</div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">Date</span>
                        <span className="text-slate-800">
                          {new Date().toLocaleDateString('en-AU')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">Amount Due</span>
                        <span className="font-bold text-slate-900">
                          {formatSignedCurrency(ledger.aging.amountDue)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bill To Block */}
                <div className="pl-6 sm:pl-14 text-xs leading-relaxed text-slate-800">
                  <div className="font-bold text-slate-900 mb-0.5">Bill To</div>
                  <div className="font-medium">{account.companyName}</div>
                  {account.accountNumber && (
                    <div className="text-slate-600">Account: {account.accountNumber}</div>
                  )}
                  {account.abn && <div className="text-slate-600">ABN: {account.abn}</div>}
                </div>

                {/* Statement Ledger Table */}
                {ledger.rows.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-lg">
                    No items in this statement. Use &ldquo;Add Invoice / Credit / Payment&rdquo; above or select invoices in the Compose tab.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-[#9ca3af]">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#9ca3af] text-white">
                          <th className="py-1.5 px-2 text-left font-bold border-r border-slate-300">Date</th>
                          <th className="py-1.5 px-2 text-left font-bold border-r border-slate-300">Description</th>
                          <th className="py-1.5 px-2 text-right font-bold border-r border-slate-300">Tax total</th>
                          <th className="py-1.5 px-2 text-right font-bold border-r border-slate-300">Invoice Total</th>
                          <th className="py-1.5 px-2 text-right font-bold border-r border-slate-300">Charge</th>
                          <th className="py-1.5 px-2 text-right font-bold border-r border-slate-300">Payment</th>
                          <th className="py-1.5 px-2 text-right font-bold border-r border-slate-300">Balance</th>
                          <th className="py-1.5 px-2 text-left font-bold border-r border-slate-300">Subcustomer/Project</th>
                          <th className="py-1.5 px-2 text-center font-bold w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {ledger.rows.map((row) => {
                          const {
                            item,
                            formattedDescription,
                            charge,
                            payment,
                            runningBalance,
                            subcustomerLabel,
                          } = row;
                          return (
                            <tr key={item.id} className="hover:bg-slate-50">
                              <td className="py-1.5 px-2 whitespace-nowrap border-r border-slate-200 text-slate-900">
                                {item.date}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 text-slate-900">
                                {formattedDescription}
                              </td>
                              <td className="py-1.5 px-2 text-right border-r border-slate-200 text-slate-700">
                                {item.taxTotal != null ? formatStatementNumber(item.taxTotal) : ''}
                              </td>
                              <td className="py-1.5 px-2 text-right border-r border-slate-200 text-slate-700">
                                {item.invoiceTotal != null && item.type === 'invoice'
                                  ? formatStatementNumber(item.invoiceTotal)
                                  : ''}
                              </td>
                              <td className="py-1.5 px-2 text-right border-r border-slate-200 text-slate-900">
                                {charge !== null ? formatStatementNumber(charge) : ''}
                              </td>
                              <td className="py-1.5 px-2 text-right border-r border-slate-200 text-emerald-700">
                                {payment !== null ? formatStatementNumber(payment) : ''}
                              </td>
                              <td className="py-1.5 px-2 text-right border-r border-slate-200 font-bold text-slate-900">
                                {formatStatementNumber(runningBalance)}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 text-slate-700 max-w-[180px] truncate">
                                {subcustomerLabel}
                              </td>
                              <td className="py-1.5 px-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveStatementItem(item)}
                                  className="text-slate-400 hover:text-rose-600 p-0.5 rounded cursor-pointer"
                                  title="Remove item from statement"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Aging Summary Table */}
                <div className="overflow-x-auto border border-[#9ca3af]">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#9ca3af] text-white">
                        <th className="py-1.5 px-2.5 text-left font-bold">Current</th>
                        <th className="py-1.5 px-2.5 text-left font-bold">1-30 Days</th>
                        <th className="py-1.5 px-2.5 text-left font-bold">31-60 Days</th>
                        <th className="py-1.5 px-2.5 text-left font-bold">61-90 Days</th>
                        <th className="py-1.5 px-2.5 text-left font-bold">Over 90 Days</th>
                        <th className="py-1.5 px-2.5 text-right font-bold">Amount Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-white">
                        <td className="py-2 px-2.5 text-right text-slate-900">
                          {formatStatementNumber(ledger.aging.current)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-900">
                          {formatStatementNumber(ledger.aging.days1to30)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-900">
                          {formatStatementNumber(ledger.aging.days31to60)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-900">
                          {formatStatementNumber(ledger.aging.days61to90)}
                        </td>
                        <td className="py-2 px-2.5 text-right text-slate-900">
                          {formatStatementNumber(ledger.aging.over90)}
                        </td>
                        <td className="py-2 px-2.5 text-right font-bold text-slate-900">
                          {formatSignedCurrency(ledger.aging.amountDue)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="text-xs text-slate-700 pt-1">End of Statement</div>
              </div>
            </div>
          )}

          {activeTab === 'attachments' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-[#095c7b]" />
                    <span>PDF Attachments Preview ({generatedPdfAttachments.length})</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Select any generated PDF below to verify its layout and figures before sending.
                  </p>
                </div>
                {generatedPdfAttachments[previewAttachmentIdx] && (
                  <a
                    href={generatedPdfAttachments[previewAttachmentIdx].url}
                    download={generatedPdfAttachments[previewAttachmentIdx].name}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-[#095c7b] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Download {generatedPdfAttachments[previewAttachmentIdx].name}</span>
                  </a>
                )}
              </div>

              {isLoadingPdfData ? (
                <div className="p-10 rounded-xl border border-slate-200 bg-slate-50 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#095c7b]" />
                  <span>Loading full invoice line items for PDF preview...</span>
                </div>
              ) : generatedPdfAttachments.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No PDF attachments generated for the current selection.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {generatedPdfAttachments.map((pdf, idx) => {
                      const isActive = previewAttachmentIdx === idx;
                      return (
                        <button
                          key={`${pdf.name}-${idx}`}
                          type="button"
                          onClick={() => setPreviewAttachmentIdx(idx)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{pdf.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {generatedPdfAttachments[previewAttachmentIdx] && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100">
                      <iframe
                        title={generatedPdfAttachments[previewAttachmentIdx].name}
                        src={generatedPdfAttachments[previewAttachmentIdx].url}
                        className="w-full h-[520px] border-0"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'preview' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <div>
                  <span className="font-bold text-slate-500 w-16 inline-block">To:</span>
                  <span className="font-mono text-slate-800">
                    {resolvedRecipientEmails.length > 0
                      ? resolvedRecipientEmails.join(', ')
                      : '(No recipient selected)'}
                  </span>
                </div>
                {parsedCcEmails.length > 0 && (
                  <div>
                    <span className="font-bold text-slate-500 w-16 inline-block">CC:</span>
                    <span className="font-mono text-slate-800">{parsedCcEmails.join(', ')}</span>
                  </div>
                )}
                <div>
                  <span className="font-bold text-slate-500 w-16 inline-block">Subject:</span>
                  <span className="font-semibold text-slate-900">{subject}</span>
                </div>
                {(generatedPdfAttachments.length > 0 || attachments.length > 0) && (
                  <div className="flex items-start gap-1 pt-0.5">
                    <span className="font-bold text-slate-500 w-16 shrink-0">PDFs:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {generatedPdfAttachments.map((pdf, idx) => (
                        <button
                          key={`${pdf.name}-${idx}`}
                          type="button"
                          onClick={() => {
                            setPreviewAttachmentIdx(idx);
                            setActiveTab('attachments');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#095c7b]/30 hover:bg-[#095c7b]/5 text-[11px] font-semibold text-[#095c7b] cursor-pointer"
                          title="Click to preview this PDF attachment"
                        >
                          <Paperclip className="w-3 h-3 text-[#095c7b]" />
                          {pdf.name}
                        </button>
                      ))}
                      {attachments.map((att) => (
                        <span
                          key={att.url}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-700"
                        >
                          <Paperclip className="w-3 h-3 text-[#095c7b]" />
                          {att.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden bg-[#f4f7f8]">
                <iframe
                  title="Email Statement Preview"
                  srcDoc={previewHtml}
                  className="w-full h-[460px] border-0"
                />
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="text-xs rounded-xl h-9"
            disabled={isSending}
          >
            Cancel
          </Button>

          <div className="flex items-center gap-2">
            {activeTab !== 'preview' && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setActiveTab('preview')}
                className="text-xs rounded-xl h-9 gap-1.5 border-[#095c7b]/30 text-[#095c7b]"
              >
                <Eye className="w-3.5 h-3.5" />
                Preview Email
              </Button>
            )}

            <Button
              type="button"
              onClick={handleSend}
              disabled={isSending || isUploading || resolvedRecipientEmails.length === 0 || statementItems.length === 0}
              className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Sending Statement Email...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  Confirm &amp; Send Email ({statementItems.length} items)
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
