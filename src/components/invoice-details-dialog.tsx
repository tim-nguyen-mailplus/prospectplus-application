'use client';

import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { MAILPLUS_OG_LOGO_DATA_URI } from '@/lib/mailplus-logo-data';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Printer,
  ExternalLink,
  FileText,
  Trash2,
  Loader2,
  Edit3,
  Plus,
  Save,
  X,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Store,
  ReceiptText,
  Download,
  Clock,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { buildDebtInvoicePdfDataUri, printDebtInvoicePdf } from '@/lib/debt-invoice-pdf';
import type { Invoice } from '@/lib/types';
import { isCompanyOwnedFranchisee, type FranchiseeBill } from '@/lib/accounting-types';
import { FranchiseeBillDialog } from '@/components/admin/franchisee-bill-dialog';
import { RaiseCreditMemoDialog } from '@/components/raise-credit-memo-dialog';
import {
  calculateBillableLineItemsTotal,
  validateInvoiceLineItemsTotal,
} from '@/lib/invoice-line-validation';
import {
  safeFormatDate,
  getInvoiceLineItems,
  isAccountAdminFeeLineItem,
  isFuelSurchargeLineItem,
} from '@/lib/utils';
import { format, addDays } from 'date-fns';
import { useAuth } from '@/hooks/use-auth';
import { useInvoicePdfPermission } from '@/hooks/use-invoice-pdf-permission';
import {
  canAccessAccountingAndFinance,
  canEditLockedHeadOfficeInvoice,
  canAccessMissingFuelSurcharge,
} from '@/lib/lead-permissions';
import {
  canCreateCustomerInvoice,
  STANDARD_NETSUITE_SERVICES,
  resolveServiceCatalogItem,
  ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { isHistoricalLockedInvoice } from '@/lib/customer-invoicing-utils';
import { firestore } from '@/lib/firebase';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';

interface EditableInvoiceLine {
  id: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  qty: number;
  rate: number;
  previousQty?: number;
  itemDetails: string;
  gstApplicable: 'Yes' | 'No';
  isOriginal: boolean;
}

interface InvoiceDetailsDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
  companyId?: string;
  companyName?: string;
  companyAbn?: string;
  maapBankAcctNo?: string;
  companyAddress?: {
    poBox?: string;
    street?: string;
    street1?: string;
    street2?: string;
    city?: string;
    suburb?: string;
    state?: string;
    postcode?: string;
    postalCode?: string;
    [key: string]: any;
  };
  franchiseeName?: string;
  isLocked?: boolean;
  isCompanyOwned?: boolean;
  onInvoiceDeleted?: (invoiceId: string) => void;
  onInvoiceUpdated?: (updatedInvoice: Invoice) => void;
}

const isFuelSurchargeLine = (item: any): boolean => isFuelSurchargeLineItem(item);

const isAdminFeeLine = (item: any): boolean => isAccountAdminFeeLineItem(item);

export function InvoiceDetailsDialog({
  isOpen,
  onOpenChange,
  invoice,
  companyId,
  companyName,
  companyAbn,
  maapBankAcctNo,
  companyAddress,
  franchiseeName,
  isLocked,
  isCompanyOwned,
  onInvoiceDeleted,
  onInvoiceUpdated,
}: InvoiceDetailsDialogProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [localInvoice, setLocalInvoice] = useState<Invoice | null>(invoice);
  const [fetchedMaapBankAcctNo, setFetchedMaapBankAcctNo] = useState<string>('');
  const [linkedBill, setLinkedBill] = useState<FranchiseeBill | null>(null);
  const [isBillDialogOpen, setIsBillDialogOpen] = useState(false);
  const [isCreditMemoDialogOpen, setIsCreditMemoDialogOpen] = useState(false);
  const [isMarkingPaid, setIsMarkingPaid] = useState(false);

  const dialogInvObj = localInvoice || invoice;
  const dialogCompanyId = String(
    companyId || (dialogInvObj as any)?.companyId || (dialogInvObj as any)?.customerId || ''
  ).trim();
  const dialogInvoiceId = String(
    dialogInvObj?.id ||
      dialogInvObj?.invoiceDocumentID ||
      (dialogInvObj as any)?.documentId ||
      dialogInvObj?.invoiceInternalID ||
      ''
  ).trim();
  const dialogInvoiceNumber = String(
    dialogInvObj?.invoiceDocumentID ||
      (dialogInvObj as any)?.documentId ||
      (dialogInvObj as any)?.invoiceNum ||
      dialogInvoiceId
  ).trim();

  const pdfPermission = useInvoicePdfPermission({
    userUid: user?.uid,
    userProfile,
    isSuperAdmin,
    companyId: dialogCompanyId,
    companyName: companyName || (dialogInvObj as any)?.companyName || dialogCompanyId,
    invoiceId: dialogInvoiceId,
    invoiceNumber: dialogInvoiceNumber,
  });

  // Edit mode state
  const [isEditing, setIsEditing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isRecalculatingFs, setIsRecalculatingFs] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [editLines, setEditLines] = useState<EditableInvoiceLine[]>([]);
  const [removedOriginalLines, setRemovedOriginalLines] = useState<EditableInvoiceLine[]>([]);
  const [editIncludeAdminFee, setEditIncludeAdminFee] = useState(false);
  const [editAdminFeeQty, setEditAdminFeeQty] = useState(1);
  const [editAdminFeeRate, setEditAdminFeeRate] = useState(9.0);
  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>([]);

  const isHistoricalLocked = isHistoricalLockedInvoice(localInvoice || invoice);
  const isInvoiceLocked = Boolean(
    isLocked ||
    (localInvoice as any)?.isLocked ||
    (invoice as any)?.isLocked ||
    isHistoricalLocked
  );
  const isHeadOfficeOwned = Boolean(
    isCompanyOwned ||
    (localInvoice as any)?.isCompanyOwned === true ||
    (invoice as any)?.isCompanyOwned === true ||
    isCompanyOwnedFranchisee(
      null,
      franchiseeName || (localInvoice as any)?.franchisee || (invoice as any)?.franchisee
    )
  );
  const canEdit =
    !isHistoricalLocked &&
    canCreateCustomerInvoice(userProfile, isSuperAdmin) &&
    (!isInvoiceLocked ||
      canEditLockedHeadOfficeInvoice(userProfile, isSuperAdmin, isHeadOfficeOwned));
  const canViewAccounting = canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);
  const canRecalculateFs =
    !isHistoricalLocked &&
    canAccessMissingFuelSurcharge(userProfile, isSuperAdmin, user?.uid) &&
    Boolean((activeInvoice as any)?.includeFuelSurcharge) &&
    (activeInvoice as any)?.fuelSurchargeStatus === 'missing_website_rate';

  const handleRecalculateFuelSurcharge = async () => {
    const compId = String((activeInvoice as any)?.companyId || companyId || '').trim();
    const invId = String((activeInvoice as any)?.id || (activeInvoice as any)?.invoiceInternalID || '').trim();
    if (!compId || !invId) return;

    setIsRecalculatingFs(true);
    try {
      const res = await fetch('/api/invoices/recalculate-fuel-surcharge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: compId,
          invoiceId: invId,
          requestorUid: userProfile?.uid || user?.uid,
          requestorName: userProfile?.displayName || userProfile?.name || 'Administrator',
          requestorRole: userProfile?.activeRole || userProfile?.role || 'Admin',
          requestorEmail: user?.email || userProfile?.email || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Could not recalculate Fuel Surcharge.');
      }

      const r = Array.isArray(data.results) ? data.results[0] : null;
      const nextInv = {
        ...(activeInvoice as any),
        ...(r?.newFuelSurchargePercent !== undefined ? { fuelSurchargePercent: r.newFuelSurchargePercent } : {}),
        ...(r?.newFuelSurchargeAmount !== undefined ? { fuelSurchargeAmount: r.newFuelSurchargeAmount } : {}),
        ...(r?.newInvoiceTotal !== undefined ? { invoiceTotal: r.newInvoiceTotal, totalIncGst: r.newInvoiceTotal } : {}),
        fuelSurchargeStatus: 'applied',
      };
      setLocalInvoice(nextInv);
      onInvoiceUpdated?.(nextInv);

      toast({
        title: 'Fuel Surcharge Recalculated',
        description: r
          ? `Updated FS from ${Number(r.oldFuelSurchargePercent || 0).toFixed(2)}% to ${Number(r.newFuelSurchargePercent || 0).toFixed(2)}% and synced to NetSuite.`
          : 'Invoice updated and synced to NetSuite.',
      });
    } catch (err: any) {
      toast({
        title: 'Recalculation Failed',
        description: err?.message || 'Failed to recalculate Fuel Surcharge.',
        variant: 'destructive',
      });
    } finally {
      setIsRecalculatingFs(false);
    }
  };

  useEffect(() => {
    setLocalInvoice(invoice);
  }, [invoice]);

  useEffect(() => {
    if (!isOpen) {
      setIsEditing(false);
      setIsUpdating(false);
      setUpdateError(null);
      setFetchedMaapBankAcctNo('');
      setLinkedBill(null);
      setIsBillDialogOpen(false);
    }
  }, [isOpen, invoice?.id]);

  // Fetch Linked Franchisee Commission Bill when dialog opens (for Admin / SuperAdmin / Finance Manager)
  useEffect(() => {
    if (!isOpen || !canViewAccounting) return;
    const inv = localInvoice || invoice;
    const targetInvId = String(
      inv?.invoiceDocumentID || inv?.documentId || inv?.invoiceInternalID || inv?.id || ''
    )
      .trim()
      .replace(/^#/, '');
    if (!targetInvId) return;

    const targetCompId = String(
      companyId || (inv as any)?.companyId || (inv as any)?.customerId || ''
    ).trim();

    let isMounted = true;
    fetch(
      `/api/accounting/payments?invoiceId=${encodeURIComponent(targetInvId)}&companyId=${encodeURIComponent(
        targetCompId
      )}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted && data?.bill) {
          setLinkedBill(data.bill);
        }
      })
      .catch(() => { });

    return () => {
      isMounted = false;
    };
  }, [isOpen, invoice, localInvoice, companyId]);

  // Resolve MAAP Bank Account Number from the companies collection if not already provided
  useEffect(() => {
    if (!isOpen) return;
    const inv = localInvoice || invoice;
    const directVal = String(
      (inv as any)?.maapBankAcctNo ||
      (inv as any)?.maap_bank_acct_no ||
      (inv as any)?.maapBankAccountNo ||
      (inv as any)?.accountNo ||
      maapBankAcctNo ||
      ''
    ).trim();

    if (directVal) {
      setFetchedMaapBankAcctNo(directVal);
      return;
    }

    const candidateIds = Array.from(
      new Set(
        [
          companyId,
          (inv as any)?.companyId,
          (inv as any)?.leadId,
          (inv as any)?.customerId,
          (inv as any)?.invoiceCustomerId,
          (inv as any)?.resolvedCustomerId,
        ]
          .map((v) => String(v || '').trim())
          .filter((v) => v && v !== 'any')
      )
    );

    if (candidateIds.length === 0) return;

    let isMounted = true;
    const lookupMaap = async () => {
      const extractMaap = (data: any) =>
        String(
          data?.maapBankAcctNo || data?.maap_bank_acct_no || data?.maapBankAccountNo || ''
        ).trim();

      for (const cid of candidateIds) {
        try {
          const compSnap = await getDoc(doc(firestore, 'companies', cid));
          if (compSnap.exists()) {
            const val = extractMaap(compSnap.data());
            if (val) {
              if (isMounted) setFetchedMaapBankAcctNo(val);
              return;
            }
          }
        } catch { }

        try {
          const leadSnap = await getDoc(doc(firestore, 'leads', cid));
          if (leadSnap.exists()) {
            const val = extractMaap(leadSnap.data());
            if (val) {
              if (isMounted) setFetchedMaapBankAcctNo(val);
              return;
            }
          }
        } catch { }
      }

      // Secondary lookup by NetSuite internalid / customerEntityId in companies collection
      for (const cid of candidateIds) {
        try {
          let qSnap = await getDocs(
            query(collection(firestore, 'companies'), where('internalid', '==', cid), limit(1))
          );
          if (qSnap.empty && !isNaN(Number(cid))) {
            qSnap = await getDocs(
              query(
                collection(firestore, 'companies'),
                where('internalid', '==', Number(cid)),
                limit(1)
              )
            );
          }
          if (qSnap.empty) {
            qSnap = await getDocs(
              query(
                collection(firestore, 'companies'),
                where('customerEntityId', '==', cid),
                limit(1)
              )
            );
          }
          if (!qSnap.empty) {
            const val = extractMaap(qSnap.docs[0].data());
            if (val) {
              if (isMounted) setFetchedMaapBankAcctNo(val);
              return;
            }
          }
        } catch { }
      }
    };

    lookupMaap();
    return () => {
      isMounted = false;
    };
  }, [isOpen, localInvoice, invoice, companyId, maapBankAcctNo]);

  // Load Firestore services catalog when entering edit mode
  useEffect(() => {
    if (!isOpen || !isEditing) return;
    let isMounted = true;
    getDocs(collection(firestore, 'services'))
      .then((snap) => {
        if (!isMounted || snap.empty) return;
        const loaded: ServiceCatalogItem[] = [];
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.isActive === false) return;
          const itemId = String(data.netsuiteItemId || data.id || d.id).trim();
          const itemName = String(data.netsuiteItemName || data.name || data.code || '').trim();
          if (!itemId || !itemName) return;
          const exists = loaded.some(
            (c) =>
              c.itemId === itemId &&
              c.code &&
              data.code &&
              c.code.toLowerCase() === String(data.code).toLowerCase()
          );
          if (!exists) {
            loaded.push({
              itemId,
              netsuiteItemId: itemId,
              itemName,
              netsuiteItemName: itemName,
              code: data.code || itemName,
              defaultRate: Number(data.defaultRate || data.rate || 0),
              category: data.category || 'Services',
              itemType: data.itemType === 'extra' ? 'extra' : 'service',
              isFixedRate: Boolean(data.isFixedRate),
              defaultFrequency: data.defaultFrequency || 'Mon,Tue,Wed,Thu,Fri',
              gstApplicable: data.gstApplicable ?? 'Yes',
            });
          }
        });
        setCatalogItems(loaded);
      })
      .catch(() => { });
    return () => {
      isMounted = false;
    };
  }, [isOpen, isEditing]);

  const activeInvoice = localInvoice || invoice;

  const startEditMode = () => {
    if (!activeInvoice) return;
    setUpdateError(null);
    const parsedItems = getInvoiceLineItems(activeInvoice);

    // Check Admin Fee
    const rawAdminFeeRows = (activeInvoice as any).adminFeeRows;
    const adminLineInItems = parsedItems.find((it) => isAdminFeeLine(it));
    if (Array.isArray(rawAdminFeeRows) && rawAdminFeeRows.length > 0) {
      const af = rawAdminFeeRows[0];
      const q = Number(af.qty ?? 1);
      setEditIncludeAdminFee(q > 0);
      setEditAdminFeeQty(q > 0 ? q : 1);
      setEditAdminFeeRate(Number(af.rate ?? 9.0));
    } else if (adminLineInItems) {
      setEditIncludeAdminFee(adminLineInItems.qty > 0);
      setEditAdminFeeQty(adminLineInItems.qty > 0 ? adminLineInItems.qty : 1);
      setEditAdminFeeRate(adminLineInItems.rate || 9.0);
    } else {
      setEditIncludeAdminFee(false);
      setEditAdminFeeQty(1);
      setEditAdminFeeRate(9.0);
    }

    const initialEditableLines: EditableInvoiceLine[] = parsedItems
      .filter((it) => !isFuelSurchargeLine(it) && !isAdminFeeLine(it))
      .map((it, idx) => {
        const cat = resolveServiceCatalogItem(
          it.itemCode || it.itemName || it.service || it.itemId,
          catalogItems
        );
        const resolvedItemId = String(
          cat?.netsuiteItemId || cat?.itemId || it.itemId || ''
        ).trim();
        const resolvedItemName = String(
          cat?.netsuiteItemName || cat?.itemName || it.itemName || it.service || 'Service'
        ).trim();
        const resolvedCode = String(
          it.itemCode || cat?.code || resolvedItemName
        ).trim();
        const isGst =
          it.gstApplicable === 'No' || it.gstApplicable === 'no' || it.gstApplicable === false
            ? 'No'
            : (cat?.gstApplicable === 'No' ? 'No' : 'Yes');

        return {
          id: `edit-line-${idx}-${Date.now()}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          qty: Number(it.qty ?? 1),
          previousQty: Number(it.qty ?? 1),
          rate: Number(it.rate ?? 0),
          itemDetails: String(it.itemDetails || ''),
          gstApplicable: isGst,
          isOriginal: true,
        };
      });

    setEditLines(initialEditableLines);
    setRemovedOriginalLines([]);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setUpdateError(null);
  };

  const handleAddEditLine = () => {
    const defaultItem = catalogItems[0];
    if (!defaultItem) return;
    setEditLines((prev) => [
      ...prev,
      {
        id: `edit-line-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        itemId: defaultItem.netsuiteItemId || defaultItem.itemId || '',
        itemName: defaultItem.netsuiteItemName || defaultItem.itemName || '',
        itemCode: defaultItem.code || defaultItem.itemName || '',
        qty: 1,
        previousQty: 1,
        rate: defaultItem.defaultRate || 0,
        itemDetails: '',
        gstApplicable: defaultItem.gstApplicable === 'No' ? 'No' : 'Yes',
        isOriginal: false,
      },
    ]);
  };

  const handleSelectEditCatalogItem = (rowId: string, selectedItemId: string) => {
    const matched = catalogItems.find(
      (c) => (c.netsuiteItemId || c.itemId) === selectedItemId || c.code === selectedItemId
    );
    if (!matched) return;
    setEditLines((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        return {
          ...row,
          itemId: matched.netsuiteItemId || matched.itemId,
          itemName: matched.netsuiteItemName || matched.itemName,
          itemCode: matched.code || matched.itemName,
          rate: matched.defaultRate || row.rate,
          gstApplicable: matched.gstApplicable === 'No' ? 'No' : 'Yes',
        };
      })
    );
  };

  const handleRemoveOrZeroLine = (row: EditableInvoiceLine) => {
    if (row.isOriginal) {
      // Setting qty to 0 tells NetSuite to remove this item from the invoice
      setEditLines((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
              ...item,
              previousQty: item.qty > 0 ? item.qty : item.previousQty || 1,
              qty: 0,
            }
            : item
        )
      );
    } else {
      setEditLines((prev) => prev.filter((item) => item.id !== row.id));
    }
  };

  const handleRestoreLine = (row: EditableInvoiceLine) => {
    setEditLines((prev) =>
      prev.map((item) =>
        item.id === row.id
          ? {
            ...item,
            qty: item.previousQty && item.previousQty > 0 ? item.previousQty : 1,
          }
          : item
      )
    );
  };

  const editFinancials = useMemo(() => {
    if (!activeInvoice) {
      return { subtotal: 0, gst: 0, total: 0, fuelSurchargeAmount: 0 };
    }
    const linesSubtotal = editLines.reduce(
      (acc, l) => acc + (l.qty > 0 ? Number((l.qty * l.rate).toFixed(2)) : 0),
      0
    );
    const adminTotal = editIncludeAdminFee
      ? Number((editAdminFeeQty * editAdminFeeRate).toFixed(2))
      : 0;

    const hasFuel = Boolean((activeInvoice as any).includeFuelSurcharge);
    const fuelPct = Number((activeInvoice as any).fuelSurchargePercent || 0);
    const fuelAmt =
      hasFuel && fuelPct > 0
        ? Number(((linesSubtotal + adminTotal) * (fuelPct / 100)).toFixed(2))
        : hasFuel
          ? Number((activeInvoice as any).fuelSurchargeAmount || 0)
          : 0;

    let gst = 0;
    editLines.forEach((l) => {
      if (l.qty <= 0) return;
      const amt = Number((l.qty * l.rate).toFixed(2));
      if (l.gstApplicable !== 'No') {
        gst += amt * 0.1;
      }
    });
    if (editIncludeAdminFee) {
      gst += adminTotal * 0.1;
    }
    if (hasFuel && fuelAmt > 0) {
      gst += fuelAmt * 0.1;
    }

    const subtotal = Number((linesSubtotal + adminTotal + fuelAmt).toFixed(2));
    const gstRounded = Number(gst.toFixed(2));
    const total = Number((subtotal + gstRounded).toFixed(2));

    return { subtotal, gst: gstRounded, total, fuelSurchargeAmount: fuelAmt };
  }, [
    activeInvoice,
    editLines,
    editIncludeAdminFee,
    editAdminFeeQty,
    editAdminFeeRate,
  ]);

  const editBillableLinesSummary = useMemo(
    () => calculateBillableLineItemsTotal(editLines),
    [editLines]
  );

  const isZeroEditBillableLinesTotal =
    isEditing &&
    (editBillableLinesSummary.billableLineCount === 0 ||
      editBillableLinesSummary.billableLinesTotal <= 0);

  const handleSaveInvoiceUpdate = async () => {
    if (!activeInvoice || isUpdating) return;

    const lineValidation = validateInvoiceLineItemsTotal(editLines, { mode: 'update' });
    if (!lineValidation.valid) {
      const errMsg =
        lineValidation.error ||
        'Line items total (excluding fuel surcharge and administration fee) cannot be $0.00.';
      setUpdateError(errMsg);
      toast({
        title: 'Cannot Update to $0.00 Invoice',
        description: errMsg,
        variant: 'destructive',
      });
      return;
    }

    const targetNetSuiteId = String(
      activeInvoice.invoiceInternalID ||
      activeInvoice.id ||
      activeInvoice.documentId ||
      activeInvoice.invoiceDocumentID ||
      ''
    )
      .trim()
      .replace(/^#/, '');

    if (!targetNetSuiteId) {
      setUpdateError('Could not resolve Invoice ID to update in NetSuite.');
      return;
    }

    const targetCompId =
      companyId ||
      (activeInvoice as any).companyId ||
      (activeInvoice as any).leadId ||
      (activeInvoice as any).customerId ||
      'any';

    setIsUpdating(true);
    setUpdateError(null);

    try {
      const payload = {
        companyId: targetCompId,
        customerId: (activeInvoice as any).customerId || targetCompId,
        invoiceId: targetNetSuiteId,
        firestoreInvoiceDocId: activeInvoice.id || activeInvoice.documentId || targetNetSuiteId,
        lines: editLines.map((l) => ({
          qty: String(l.qty),
          amount: l.qty > 0 ? Number(l.qty * l.rate).toFixed(2) : '0.00',
          itemId: l.itemId,
          itemName: l.itemName,
          itemCode: l.itemCode,
          rate: Number(l.rate || 0).toFixed(2),
          itemDetails: l.itemDetails || '',
          gstApplicable: l.gstApplicable,
        })),
        removedLines: removedOriginalLines.map((l) => ({
          qty: '0',
          amount: '0.00',
          itemId: l.itemId,
          itemName: l.itemName,
          itemCode: l.itemCode,
          rate: Number(l.rate || 0).toFixed(2),
          itemDetails: l.itemDetails || '',
        })),
        adminFeeRows: editIncludeAdminFee
          ? [{ qty: String(editAdminFeeQty || 1), rate: Number(editAdminFeeRate || 9.0).toFixed(2) }]
          : [],
        includeAdminFee: editIncludeAdminFee,
        includeFuelSurcharge: Boolean((activeInvoice as any).includeFuelSurcharge),
        fuelSurchargePercent: Number((activeInvoice as any).fuelSurchargePercent || 0),
        fuelSurchargeAmount: editFinancials.fuelSurchargeAmount,
        requestorUid: userProfile?.uid || user?.uid,
        requestorName: userProfile?.displayName || userProfile?.name || 'Administrator',
        requestorRole: userProfile?.activeRole || userProfile?.role || 'Admin',
        requestorEmail: user?.email || userProfile?.email || '',
      };

      const res = await fetch('/api/invoices/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        const errMsg =
          data?.error || 'The invoice was not updated successfully in NetSuite.';
        setUpdateError(errMsg);
        toast({
          title: 'Invoice Not Updated',
          description: errMsg,
          variant: 'destructive',
        });
        return;
      }

      const updatedInv: Invoice = data.invoice || {
        ...activeInvoice,
        invoiceTotal: editFinancials.total,
      };
      setLocalInvoice(updatedInv);
      setIsEditing(false);
      setUpdateError(null);
      onInvoiceUpdated?.(updatedInv);

      toast({
        title: 'Invoice Updated Successfully',
        description: `Invoice #${data.invoiceId || targetNetSuiteId} was updated in NetSuite and Firebase.`,
      });
    } catch (err: any) {
      const errMsg =
        err?.message || 'An unexpected error occurred while updating the invoice.';
      setUpdateError(errMsg);
      toast({
        title: 'Invoice Not Updated',
        description: errMsg,
        variant: 'destructive',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  if (!activeInvoice) return null;

  // Franchisee name: Invoice snapshot takes priority over live company prop
  const rawFranchisee = String(
    (activeInvoice as any)?.franchiseeName ||
    (activeInvoice as any)?.franchisee ||
    (activeInvoice as any)?.territoryName ||
    franchiseeName ||
    ''
  ).trim();
  const cleanFranchisee = rawFranchisee.replace(/^mail\s*plus\s*/i, '').trim();
  const displayFranchiseeWithPrefix = cleanFranchisee ? `MailPlus ${cleanFranchisee}` : 'MailPlus';

  const invoiceId =
    activeInvoice.invoiceDocumentID || activeInvoice.documentId || activeInvoice.id || 'N/A';
  const statusStr = activeInvoice.invoiceStatus || activeInvoice.status || 'Open';
  const lowerStatus = statusStr.toLowerCase();

  let statusBadgeClass = 'bg-slate-50 text-slate-700 border-slate-200';
  if (lowerStatus === 'credited') {
    statusBadgeClass = 'bg-teal-50 text-teal-700 border-teal-200';
  } else if (lowerStatus === 'partially credited') {
    statusBadgeClass = 'bg-sky-50 text-sky-700 border-sky-200';
  } else if (lowerStatus.includes('paid')) {
    statusBadgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  } else if (lowerStatus.includes('overdue')) {
    statusBadgeClass = 'bg-rose-50 text-rose-700 border-rose-200';
  } else if (
    lowerStatus.includes('open') ||
    lowerStatus.includes('unpaid') ||
    lowerStatus.includes('pending')
  ) {
    statusBadgeClass = 'bg-amber-50 text-amber-700 border-amber-200';
  }

  const parseInvoiceDateValue = (val: any): Date => {
    if (!val) return new Date();
    if (val instanceof Date && !isNaN(val.getTime())) return val;
    if (typeof val === 'object') {
      if (typeof val.toDate === 'function') {
        const d = val.toDate();
        if (d instanceof Date && !isNaN(d.getTime())) return d;
      }
      if ('seconds' in val) {
        const d = new Date(val.seconds * 1000);
        if (!isNaN(d.getTime())) return d;
      }
    }
    const cleaned = String(val).trim().replace(/\s*\([^)]*\)$/, '');
    const slashParts = cleaned.split('/');
    if (slashParts.length === 3 && slashParts[0] && slashParts[1] && slashParts[2]) {
      const [day, month, year] = slashParts.map(Number);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        const fullYear = year < 100 ? 2000 + year : year;
        const d = new Date(fullYear, month - 1, day, 0, 0, 0, 0);
        if (!isNaN(d.getTime())) return d;
      }
    }
    const parsed = new Date(cleaned);
    return !isNaN(parsed.getTime()) ? parsed : new Date();
  };

  const resolvedTerms = String(
    (activeInvoice as any)?.customerInvoiceTerms ||
    (activeInvoice as any)?.terms ||
    'Net 15 Days'
  ).trim();

  const resolvedTermDays = (() => {
    const lower = resolvedTerms.toLowerCase();
    if (lower.includes('receipt') || lower.includes('immediate') || lower.includes('cod')) {
      return 0;
    }
    const match = resolvedTerms.match(/\d+/);
    return match ? parseInt(match[0], 10) : 15;
  })();

  const rawInvoiceDate = parseInvoiceDateValue(
    activeInvoice.invoiceDate || (activeInvoice as any)?.periodEndDate
  );
  const formattedInvoiceDate = activeInvoice.invoiceDate
    ? safeFormatDate(activeInvoice.invoiceDate, 'd/M/yyyy')
    : format(rawInvoiceDate, 'd/M/yyyy');

  const storedDueDateRaw =
    (activeInvoice as any)?.dueDate || (activeInvoice as any)?.invoiceDueDate;
  const formattedStoredDueDate = storedDueDateRaw
    ? safeFormatDate(storedDueDateRaw, 'd/M/yyyy')
    : '-';
  const formattedDueDate =
    formattedStoredDueDate && formattedStoredDueDate !== '-'
      ? formattedStoredDueDate
      : safeFormatDate(addDays(rawInvoiceDate, resolvedTermDays), 'd/M/yyyy');

  const periodFrom =
    (activeInvoice as any).periodStartDate ||
    (activeInvoice as any).startDate ||
    formattedInvoiceDate;
  const periodTo =
    (activeInvoice as any).periodEndDate ||
    (activeInvoice as any).endDate ||
    formattedInvoiceDate;
  const poNumber =
    activeInvoice.customerPO ||
    (activeInvoice as any).poNumber ||
    (activeInvoice as any).customerPo ||
    '';

  const rawTotal =
    typeof activeInvoice.invoiceTotal === 'number'
      ? activeInvoice.invoiceTotal
      : parseFloat(String(activeInvoice.invoiceTotal || '0'));
  const invoiceTotal = isEditing
    ? editFinancials.total
    : isNaN(rawTotal)
      ? 0
      : rawTotal;

  // Calculate Subtotal and GST
  const subtotal = isEditing
    ? editFinancials.subtotal
    : Number((invoiceTotal / 1.1).toFixed(2));
  const gstAmount = isEditing
    ? editFinancials.gst
    : Number((invoiceTotal - subtotal).toFixed(2));

  const allLineItems = getInvoiceLineItems(activeInvoice);
  const surchargeLineItems = allLineItems.filter((it) => isFuelSurchargeLineItem(it));
  const lineItems = allLineItems.filter((it) => !isFuelSurchargeLineItem(it));
  const surchargeFromLines = surchargeLineItems.reduce(
    (sum, it) => sum + Number(it.totalAmount || 0),
    0
  );
  const surchargeAmount = isEditing
    ? Boolean((activeInvoice as any).includeFuelSurcharge)
      ? Number(editFinancials.fuelSurchargeAmount || 0)
      : 0
    : surchargeFromLines > 0
      ? Number(surchargeFromLines.toFixed(2))
      : Number((activeInvoice as any)?.fuelSurchargeAmount || 0) > 0
        ? Number(Number((activeInvoice as any).fuelSurchargeAmount).toFixed(2))
        : 0;

  // Address, ABN, and Company Name resolution (Invoice snapshot takes priority over live company props)
  const invoiceAddr =
    (activeInvoice as any)?.billingAddress || (activeInvoice as any)?.companyAddress;
  const hasInvoiceAddr = Boolean(
    invoiceAddr &&
    (invoiceAddr.street ||
      invoiceAddr.street1 ||
      invoiceAddr.street2 ||
      invoiceAddr.city ||
      invoiceAddr.suburb ||
      invoiceAddr.state ||
      invoiceAddr.postcode ||
      invoiceAddr.postalCode ||
      invoiceAddr.poBox ||
      invoiceAddr.box)
  );

  const poBoxLine =
    invoiceAddr?.poBox ||
    invoiceAddr?.box ||
    (!hasInvoiceAddr ? (companyAddress as any)?.poBox || (companyAddress as any)?.box || '' : '');
  const streetLine =
    invoiceAddr?.street1 ||
    invoiceAddr?.street ||
    (!hasInvoiceAddr ? companyAddress?.street || companyAddress?.street1 || '' : '');
  const street2Line =
    invoiceAddr?.street2 || (!hasInvoiceAddr ? (companyAddress as any)?.street2 || '' : '');
  const rawCity =
    invoiceAddr?.city ||
    invoiceAddr?.suburb ||
    (!hasInvoiceAddr ? companyAddress?.city || companyAddress?.suburb || '' : '');
  const rawState =
    invoiceAddr?.state || (!hasInvoiceAddr ? companyAddress?.state || '' : '');
  const rawPostcode =
    invoiceAddr?.postcode ||
    invoiceAddr?.postalCode ||
    (!hasInvoiceAddr
      ? companyAddress?.postcode ||
      companyAddress?.postalCode ||
      (companyAddress as any)?.zip ||
      ''
      : '');
  const cityStatePostcode = [rawCity, rawState, rawPostcode].filter(Boolean).join(' ');

  // ABN: Invoice snapshot takes priority over live company prop, fallback to MailPlus ABN
  const resolvedAbn =
    String(
      (activeInvoice as any)?.companyAbn ||
        (activeInvoice as any)?.abn ||
        invoiceAddr?.abn ||
        companyAbn ||
        (companyAddress as any)?.abn ||
        ''
    ).trim() || '14151268106';

  // MAAP Bank Account Number: Invoice snapshot, live company prop, or fetched from companies collection
  const resolvedMaapBankAcctNo = String(
    (activeInvoice as any)?.maapBankAcctNo ||
    (activeInvoice as any)?.maap_bank_acct_no ||
    (activeInvoice as any)?.maapBankAccountNo ||
    (activeInvoice as any)?.accountNo ||
    maapBankAcctNo ||
    fetchedMaapBankAcctNo ||
    ''
  ).trim();

  // Bill To Name: Invoice snapshot takes priority over live company prop
  const resolvedCustomerName =
    invoiceAddr?.companyName ||
    invoiceAddr?.name ||
    (activeInvoice as any)?.companyName ||
    (activeInvoice as any)?.customerName ||
    companyName ||
    'Valued Customer';

  const getPdfInputs = () => {
    if (!activeInvoice) return null;
    return {
      invoiceInput: {
        ...(activeInvoice as any),
        dueDate:
          (activeInvoice as any)?.dueDate ||
          (activeInvoice as any)?.invoiceDueDate ||
          (formattedDueDate && formattedDueDate !== '-' ? formattedDueDate : undefined),
      },
      companyContext: {
        companyName: resolvedCustomerName,
        abn: resolvedAbn,
        address: hasInvoiceAddr ? invoiceAddr : companyAddress,
        maapBankAcctNo: resolvedMaapBankAcctNo,
        franchiseeName: displayFranchiseeWithPrefix,
        customerInvoiceTerms: resolvedTerms,
      },
    };
  };

  const handlePrint = () => {
    if (!pdfPermission.allowed) return;
    const inputs = getPdfInputs();
    if (!inputs) return;
    printDebtInvoicePdf(inputs.invoiceInput, inputs.companyContext);
  };

  const handleDownloadPdf = () => {
    if (!pdfPermission.allowed) return;
    const inputs = getPdfInputs();
    if (!inputs) return;
    const pdf = buildDebtInvoicePdfDataUri(inputs.invoiceInput, inputs.companyContext);
    const link = document.createElement('a');
    link.href = pdf.url;
    link.download = pdf.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePaymentCascade = async (action: 'mark_paid' | 'mark_unpaid') => {
    if (!activeInvoice || isMarkingPaid) return;
    const targetInvId = String(
      activeInvoice.invoiceDocumentID ||
      activeInvoice.documentId ||
      activeInvoice.invoiceInternalID ||
      activeInvoice.id ||
      ''
    )
      .trim()
      .replace(/^#/, '');
    if (!targetInvId) return;

    setIsMarkingPaid(true);
    try {
      const res = await fetch('/api/accounting/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: targetInvId,
          companyId: companyId || (activeInvoice as any)?.companyId,
          action,
          recordedBy: userProfile?.name || user?.email || 'Admin',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update payment status');
      }
      if (data.bill) {
        setLinkedBill(data.bill);
      }
      const newStatus = action === 'mark_paid' ? 'Paid' : 'Open';
      const updatedInv = {
        ...activeInvoice,
        invoiceStatus: newStatus,
        status: newStatus,
        linkedBillStatus: data.bill?.status,
      };
      setLocalInvoice(updatedInv);
      onInvoiceUpdated?.(updatedInv);
      toast({
        title:
          action === 'mark_paid'
            ? 'Invoice Paid & Franchisee Bill Settled'
            : 'Reverted to Open',
        description: data.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Payment Update Failed',
        description: err?.message || 'Could not update payment status.',
      });
    } finally {
      setIsMarkingPaid(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-[95vw] max-h-[92vh] overflow-y-auto p-4 sm:p-6 bg-slate-100">
        <DialogHeader className="flex flex-row items-center justify-between border-b pb-3 no-print">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#095c7b]" />
            <DialogTitle className="text-lg font-bold text-slate-900">
              {isEditing ? `Edit Tax Invoice — #${invoiceId}` : `Tax Invoice Preview — #${invoiceId}`}
            </DialogTitle>
          </div>
          <div className="flex items-center gap-2">
            {isEditing && (
              <Badge className="bg-amber-100 text-amber-800 border-amber-300 text-xs font-semibold">
                Editing Mode
              </Badge>
            )}
            <Badge variant="outline" className={`px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass}`}>
              {statusStr}
            </Badge>
          </div>
        </DialogHeader>

        {updateError && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 flex items-start gap-2.5 no-print">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <div className="font-bold text-rose-950">Invoice Not Updated in NetSuite</div>
              <div className="mt-0.5 text-rose-800">{updateError}</div>
            </div>
            <button
              type="button"
              onClick={() => setUpdateError(null)}
              className="text-rose-500 hover:text-rose-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Linked Franchisee Commission Bill Banner (Accounting Cascade) */}
        {canViewAccounting && linkedBill && (
          <div className="rounded-xl border border-[#095c7b]/25 bg-white p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#095c7b]">
                  <Store className="h-4 w-4" />
                  Linked Franchisee Bill #{linkedBill.billNumber}
                </span>
                <Badge
                  className={
                    linkedBill.status === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 text-[11px] font-semibold'
                      : 'bg-amber-100 text-amber-800 border-amber-300 text-[11px] font-semibold'
                  }
                >
                  {linkedBill.status === 'Paid'
                    ? 'Bill Paid (Commission Settled)'
                    : 'Awaiting Customer Payment'}
                </Badge>
              </div>
              <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>
                  Franchisee: <strong className="text-slate-900">{linkedBill.franchiseeName}</strong>
                </span>
                <span>&bull;</span>
                <span>
                  Franchisee Commission:{' '}
                  <strong className="text-emerald-700 font-mono">
                    ${Number(linkedBill.billSubtotalExGst || 0).toFixed(2)} ex GST ($
                    {Number(linkedBill.billTotalIncGst || 0).toFixed(2)} inc GST)
                  </strong>
                </span>
                <span>&bull;</span>
                <span>
                  MailPlus Retained:{' '}
                  <strong className="text-[#095c7b] font-mono">
                    ${Number(linkedBill.franchisorRetainedExGst || 0).toFixed(2)} ex GST
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsBillDialogOpen(true)}
                className="h-8 text-xs font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
              >
                View Commission Bill
              </Button>
              {canEdit &&
                (linkedBill.status !== 'Paid' ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isMarkingPaid}
                    onClick={() => handlePaymentCascade('mark_paid')}
                    className="h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                  >
                    {isMarkingPaid ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Mark Paid &rarr; Pay Bill
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isMarkingPaid}
                    onClick={() => handlePaymentCascade('mark_unpaid')}
                    className="h-8 text-xs border-slate-300"
                  >
                    {isMarkingPaid ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                  </Button>
                ))}
            </div>
          </div>
        )}

        {/* Redesigned Tax Invoice Document */}
        <div
          ref={printRef}
          className="bg-white text-slate-900 p-7 sm:p-10 rounded-xl shadow-sm border border-slate-200/90 space-y-6 font-sans text-xs print:m-0 print:p-0 print:border-none print:shadow-none"
        >
          {/* Top Header: Brand Logo & Title */}
          <div className="flex items-center justify-between border-b-2 border-[#095c7b] pb-4">
            <div className="flex items-center gap-3.5">
              <img
                src={MAILPLUS_OG_LOGO_DATA_URI}
                alt="MailPlus"
                className="h-12 w-12 rounded-lg object-cover shadow-xs shrink-0"
              />
              <div>
                <div className="text-sm font-bold text-slate-900 tracking-tight">
                  MailPlus Australia
                </div>
                <div className="text-[11px] text-slate-500">
                  Business logistics, made simple.
                </div>
              </div>
            </div>

            <div className="text-right">
              <h1 className="text-2xl sm:text-3xl font-semibold text-[#095c7b] tracking-tight">
                Tax Invoice
              </h1>
            </div>
          </div>

          {/* Bill To & Invoice Info Block */}
          <div className="grid grid-cols-2 gap-6 pt-1">
            {/* Bill To */}
            <div>
              <div className="text-[10px] font-semibold mb-1.5 uppercase tracking-[0.08em] text-[#095c7b]">
                Bill To
              </div>
              <div className="text-slate-950 font-bold text-sm leading-snug">
                {resolvedCustomerName}
              </div>
              {poBoxLine && <div className="text-slate-700 text-xs font-medium mt-0.5">{poBoxLine}</div>}
              {streetLine && <div className="text-slate-600 text-xs">{streetLine}</div>}
              {street2Line && <div className="text-slate-600 text-xs">{street2Line}</div>}
              {cityStatePostcode && (
                <div className="text-slate-600 text-xs">{cityStatePostcode}</div>
              )}
            </div>

            {/* Invoice Details */}
            <div className="text-right space-y-1 tabular-nums">
              <div className="text-sm font-bold text-slate-900">
                Invoice #: <span className="font-extrabold text-slate-950">{invoiceId}</span>
              </div>
              <div className="text-slate-600 text-xs">
                Date: <strong className="text-slate-900 font-semibold">{formattedInvoiceDate}</strong>
              </div>
              <div className="text-slate-600 text-xs">
                Due Date: <strong className="text-slate-900 font-semibold">{formattedDueDate}</strong>
              </div>
              {resolvedAbn ? (
                <div className="text-slate-600 text-xs">
                  ABN: <strong className="text-slate-900 font-semibold">{resolvedAbn}</strong>
                </div>
              ) : null}
            </div>
          </div>

          {/* Terms Strip */}
          <div className="grid grid-cols-4 bg-slate-50 border border-slate-200 rounded-lg divide-x divide-slate-200 py-2.5 text-center text-xs">
            <div className="px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Terms
              </div>
              <div className="font-semibold text-slate-900 mt-0.5">{resolvedTerms}</div>
            </div>
            <div className="px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Services From
              </div>
              <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">{periodFrom}</div>
            </div>
            <div className="px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Service To
              </div>
              <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">{periodTo}</div>
            </div>
            <div className="px-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                PO #
              </div>
              <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                {poNumber || '-'}
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          {isEditing ? (
            <div className="space-y-3 no-print">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800">
                  Edit Invoice Line Items (Setting Qty to 0 removes the item in NetSuite)
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddEditLine}
                  className="h-7 text-xs gap-1 border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Line Item
                </Button>
              </div>

              <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#e9ecef] text-slate-800 font-bold border-b border-slate-300">
                    <tr>
                      <th className="py-2 px-2 text-center w-20">Qty</th>
                      <th className="py-2 px-2 text-left">Item</th>
                      <th className="py-2 px-2 text-left">Details</th>
                      <th className="py-2 px-2 text-right w-28">Rate ($)</th>
                      <th className="py-2 px-2 text-right w-24">Amount</th>
                      <th className="py-2 px-2 text-center w-14">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {editLines.map((row) => {
                      const isZeroQty = row.qty <= 0;
                      const lineAmt = isZeroQty ? 0 : Number((row.qty * row.rate).toFixed(2));
                      return (
                        <tr
                          key={row.id}
                          className={
                            isZeroQty ? 'bg-rose-50/60 text-slate-400' : 'hover:bg-slate-50/50'
                          }
                        >
                          <td className="py-2 px-2 text-center">
                            <Input
                              type="number"
                              min={0}
                              step={1}
                              placeholder="0"
                              value={row.qty === 0 ? '' : row.qty}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const val = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                                setEditLines((prev) =>
                                  prev.map((it) =>
                                    it.id === row.id
                                      ? {
                                        ...it,
                                        previousQty: val > 0 ? val : it.previousQty,
                                        qty: val,
                                      }
                                      : it
                                  )
                                );
                              }}
                              className="h-7 w-20 text-xs text-center font-mono font-bold mx-auto bg-white"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex flex-col gap-1">
                              <Select
                                value={row.itemId}
                                onValueChange={(val) => handleSelectEditCatalogItem(row.id, val)}
                              >
                                <SelectTrigger className="h-7 text-xs bg-white">
                                  <SelectValue placeholder={row.itemName} />
                                </SelectTrigger>
                                <SelectContent className="max-h-64">
                                  {!catalogItems.some(
                                    (c) => (c.netsuiteItemId || c.itemId) === row.itemId
                                  ) && (
                                      <SelectItem value={row.itemId}>
                                        {row.itemName} (#{row.itemId})
                                      </SelectItem>
                                    )}
                                  {catalogItems.map((cat) => {
                                    const cid = cat.netsuiteItemId || cat.itemId;
                                    return (
                                      <SelectItem key={`${cid}-${cat.code}`} value={cid}>
                                        {cat.code ? `${cat.code} — ${cat.itemName}` : cat.itemName}
                                      </SelectItem>
                                    );
                                  })}
                                </SelectContent>
                              </Select>
                              {isZeroQty && (
                                <span className="text-[10px] font-semibold text-rose-600">
                                  Marked for removal (Qty 0)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2">
                            <Input
                              type="text"
                              value={row.itemDetails}
                              placeholder="Optional details..."
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditLines((prev) =>
                                  prev.map((it) =>
                                    it.id === row.id ? { ...it, itemDetails: val } : it
                                  )
                                );
                              }}
                              className="h-7 text-xs bg-white"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder="0.00"
                              value={row.rate === 0 ? '' : row.rate}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const val = raw === '' ? 0 : Math.max(0, parseFloat(raw) || 0);
                                setEditLines((prev) =>
                                  prev.map((it) => (it.id === row.id ? { ...it, rate: val } : it))
                                );
                              }}
                              className="h-7 w-24 text-xs text-right font-mono bg-white ml-auto"
                            />
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold">
                            ${lineAmt.toFixed(2)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {isZeroQty ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleRestoreLine(row)}
                                className="h-7 w-7 p-0 text-emerald-700 hover:bg-emerald-50"
                                title="Restore line item"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleRemoveOrZeroLine(row)}
                                className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50"
                                title="Remove line item (sets Qty to 0)"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {isZeroEditBillableLinesTotal && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="border border-amber-200 bg-amber-50/90 rounded-md px-3 py-2.5 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-amber-950">
                      Line items total is $0.00 (excluding fuel surcharge &amp; admin fee)
                    </p>
                    <p className="text-amber-800 leading-relaxed">
                      An invoice cannot be submitted when service and extra line items total $0.00. Update a line item&apos;s quantity or unit rate above, or add a line item greater than $0.00.
                    </p>
                  </div>
                </div>
              )}

              {/* Admin Fee Row Editor */}
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                  <Checkbox
                    checked={editIncludeAdminFee}
                    onCheckedChange={(checked) => setEditIncludeAdminFee(Boolean(checked))}
                  />
                  <span>Account Administration Fee</span>
                </label>
                {editIncludeAdminFee && (
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-slate-600">
                      Qty: <strong>{editAdminFeeQty}</strong>
                    </span>
                    <span className="text-slate-600">
                      Rate: <strong className="font-mono">${editAdminFeeRate.toFixed(2)}</strong>
                    </span>
                    <span className="font-mono font-bold text-slate-900">
                      ${(editAdminFeeQty * editAdminFeeRate).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {/* Fuel Surcharge Row (Last Line) */}
              {Boolean((activeInvoice as any).includeFuelSurcharge) &&
                editFinancials.fuelSurchargeAmount > 0 && (
                  <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <span>Fuel Surcharge</span>
                      {Number((activeInvoice as any).fuelSurchargePercent || 0) > 0 && (
                        <span className="text-[11px] font-normal text-slate-500">
                          ({Number((activeInvoice as any).fuelSurchargePercent).toFixed(2)}% on invoice subtotal)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-600">
                        Qty: <strong>1</strong>
                      </span>
                      <span className="text-slate-600">
                        Rate:{' '}
                        <strong className="font-mono">
                          ${editFinancials.fuelSurchargeAmount.toFixed(2)}
                        </strong>
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        ${editFinancials.fuelSurchargeAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
            </div>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-700 font-semibold border-b-2 border-[#095c7b]">
                  <tr>
                    <th className="py-2.5 px-3 text-center w-14 text-[10px] uppercase tracking-wider">
                      Qty
                    </th>
                    <th className="py-2.5 px-3 text-left text-[10px] uppercase tracking-wider">
                      Item
                    </th>
                    <th className="py-2.5 px-3 text-left text-[10px] uppercase tracking-wider">
                      Details
                    </th>
                    <th className="py-2.5 px-3 text-right w-24 text-[10px] uppercase tracking-wider">
                      Rate
                    </th>
                    <th className="py-2.5 px-3 text-right w-24 text-[10px] uppercase tracking-wider">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lineItems.length > 0 ? (
                    lineItems.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 text-center font-semibold text-slate-800 tabular-nums">
                          {item.qty}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{item.service}</td>
                        <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                          {item.itemDetails || ''}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                          ${item.rate.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-950 font-semibold tabular-nums">
                          ${item.totalAmount.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="py-2.5 px-3 text-center font-semibold text-slate-800 tabular-nums">
                        1
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {activeInvoice.invoiceType || 'Standard Service'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">-</td>
                      <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                        ${invoiceTotal.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-950 font-semibold tabular-nums">
                        ${invoiceTotal.toFixed(2)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Financial Totals (Right Aligned) */}
          <div className="flex justify-end pt-1">
            <div className="w-72 space-y-1 text-xs">
              {surchargeAmount > 0 && (
                <div className="flex justify-between py-1 text-slate-700">
                  <span className="font-semibold">Surcharge</span>
                  <span className="tabular-nums font-medium text-slate-900">
                    ${surchargeAmount.toFixed(2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-1 text-slate-700">
                <span className="font-semibold">Subtotal</span>
                <span className="tabular-nums font-medium text-slate-900">
                  ${subtotal.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between py-1 text-slate-700">
                <span className="font-semibold">GST</span>
                <span className="tabular-nums font-medium text-slate-900">
                  ${gstAmount.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between py-2.5 px-3 bg-[#095c7b]/8 border border-[#095c7b]/30 rounded-lg font-bold text-slate-950 text-sm">
                <span className="text-[#095c7b]">Total</span>
                <span className="tabular-nums">${invoiceTotal.toFixed(2)}</span>
              </div>

              {(Number((activeInvoice as any).creditAmountTotalIncGst || 0) > 0 ||
                Number((activeInvoice as any).amountPaidTotal || 0) > 0) && (
                  <div className="mt-2 pt-2 border-t border-slate-200 space-y-1">
                    {Number((activeInvoice as any).creditAmountTotalIncGst || 0) > 0 && (
                      <div className="flex justify-between py-0.5 text-teal-700">
                        <span className="font-semibold">Less: Credit Memos</span>
                        <span className="font-mono font-semibold">
                          -${Number((activeInvoice as any).creditAmountTotalIncGst || 0).toFixed(2)}
                        </span>
                      </div>
                    )}
                    {Number((activeInvoice as any).amountPaidTotal || 0) > 0 && (
                      <div className="flex justify-between py-0.5 text-emerald-700">
                        <span className="font-semibold">Less: Payments</span>
                        <span className="font-mono font-semibold">
                          -${Number((activeInvoice as any).amountPaidTotal || 0).toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between py-1.5 px-2.5 bg-slate-900 text-white rounded font-bold text-xs">
                      <span>Net Balance Due</span>
                      <span className="font-mono">
                        $
                        {Math.max(
                          0,
                          Number(
                            (activeInvoice as any).amountRemaining ??
                            invoiceTotal -
                            Number((activeInvoice as any).creditAmountTotalIncGst || 0) -
                            Number((activeInvoice as any).amountPaidTotal || 0)
                          )
                        ).toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
            </div>
          </div>

          {/* Applied Credit Memos Breakdown (Visible to Finance/Admin & Franchisees) */}
          {Array.isArray((activeInvoice as any).creditMemos) &&
            (activeInvoice as any).creditMemos.length > 0 && (
              <div className="border border-teal-200 bg-teal-50/40 rounded-lg p-3 space-y-2 text-xs">
                <div className="font-bold text-teal-900 flex items-center justify-between">
                  <span>Applied Credit Memos ({(activeInvoice as any).creditMemos.length})</span>
                  <span className="font-mono">
                    Total Credited: -$
                    {Number((activeInvoice as any).creditAmountTotalIncGst || 0).toFixed(2)}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {(activeInvoice as any).creditMemos.map((cm: any, idx: number) => (
                    <div
                      key={cm.creditMemoId || idx}
                      className="bg-white border border-teal-100 rounded p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-800">
                        <span>
                          {cm.creditMemoNumber} ({cm.creditType || 'Credit'}) • {cm.creditDate}
                        </span>
                        <span className="font-mono text-teal-700">
                          -${Number(cm.amountIncGst || 0).toFixed(2)}
                        </span>
                      </div>
                      {Array.isArray(cm.lines) && cm.lines.length > 0 && (
                        <div className="text-[11px] text-slate-600 pl-2 border-l-2 border-teal-200 space-y-0.5">
                          {cm.lines.map((line: any, li: number) => (
                            <div key={li} className="flex justify-between">
                              <span>
                                {line.quantity} × {line.itemName} @ ${Number(line.itemRate || 0).toFixed(2)}
                              </span>
                              <span className="font-mono">
                                -${Number(line.amountExGst || 0).toFixed(2)} ex GST
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Franchisee & Direct Deposit Information (2-Column Balanced Footer) */}
          <div className="border-t border-slate-200 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-6 text-[11px] text-slate-700 leading-relaxed">
            <div className="space-y-0.5">
              <div className="font-bold text-[#095c7b] mb-1">
                {displayFranchiseeWithPrefix}
              </div>
              <div>GPO Box 586, Sydney NSW 2001</div>
              <div>Ph: 1300 65 65 95 &bull; Fax: 1300 65 65 94</div>
              <div>
                Email:{' '}
                <a
                  href="mailto:remittance@mailplus.com.au"
                  className="text-[#095c7b] hover:underline"
                >
                  remittance@mailplus.com.au
                </a>
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="font-bold text-[#095c7b] mb-1">
                Direct Deposit Information
              </div>
              <div>Commonwealth Bank of Australia &bull; Mail Plus Pty Ltd</div>
              <div className="tabular-nums">
                BSB: 067-965
                {resolvedMaapBankAcctNo ? ` • Account: ${resolvedMaapBankAcctNo}` : ''}
              </div>
              <div className="pt-0.5">
                Pay with credit card online at:{' '}
                <a
                  href="https://www.bpoint.com.au/pay/mailplus"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#095c7b] underline hover:text-[#07475f] break-all"
                >
                  https://www.bpoint.com.au/pay/mailplus
                </a>
              </div>
            </div>
          </div>

          <div className="text-right text-[10px] text-slate-400 pt-2 border-t border-slate-100 tabular-nums">
            1 of 1
          </div>
        </div>

        <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t pt-4 no-print">
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {!isEditing && (
              <>
                {pdfPermission.checking ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled
                    className="gap-1.5 text-xs font-medium"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking PDF Access...
                  </Button>
                ) : pdfPermission.allowed ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleDownloadPdf}
                      className="gap-1.5 text-xs font-semibold bg-[#095c7b] hover:bg-[#07475f] text-white"
                    >
                      <Download className="h-4 w-4" /> Download PDF
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePrint}
                      className="gap-1.5 text-xs font-medium"
                    >
                      <Printer className="h-4 w-4 text-slate-600" /> Print / Save PDF
                    </Button>
                  </>
                ) : pdfPermission.pendingRequest ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled
                    className="gap-1.5 text-xs font-medium bg-amber-50 border-amber-300 text-amber-800"
                  >
                    <Clock className="h-3.5 w-3.5" /> PDF Approval Pending
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pdfPermission.requesting}
                    onClick={async () => {
                      const res = await pdfPermission.requestPermission();
                      if (res.success) {
                        toast({
                          title: 'PDF permission requested',
                          description: 'A manager will review your request shortly.',
                        });
                      } else {
                        toast({
                          variant: 'destructive',
                          title: 'Request failed',
                          description: res.message || 'Could not submit PDF permission request.',
                        });
                      }
                    }}
                    className="gap-1.5 text-xs font-semibold border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                  >
                    {pdfPermission.requesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    {pdfPermission.latestRequest?.status === 'rejected'
                      ? 'Re-request PDF Permission'
                      : 'Request PDF Permission'}
                  </Button>
                )}
              </>
            )}

            {!isEditing && activeInvoice.invoiceURL && (
              <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs font-medium">
                <a href={activeInvoice.invoiceURL} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" /> NetSuite Link
                </a>
              </Button>
            )}

            {canRecalculateFs && !isEditing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRecalculatingFs}
                onClick={handleRecalculateFuelSurcharge}
                className="gap-1.5 text-xs font-semibold text-amber-700 border-amber-300 bg-amber-50 hover:bg-amber-100"
              >
                {isRecalculatingFs ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Recalculate FS
              </Button>
            )}

            {canEdit && !isEditing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={startEditMode}
                className="gap-1.5 text-xs font-semibold text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Invoice
              </Button>
            )}

            {canViewAccounting &&
              !isEditing &&
              Boolean(
                (activeInvoice as any)?.invoiceInternalId ||
                (activeInvoice as any)?.invoiceInternalID ||
                (activeInvoice as any)?.internalId
              ) &&
              !['Voided', 'Credited'].includes(
                String(
                  (activeInvoice as any)?.invoiceStatus ||
                  (activeInvoice as any)?.status ||
                  ''
                )
              ) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCreditMemoDialogOpen(true)}
                  className="gap-1.5 text-xs font-semibold text-teal-700 border-teal-200 hover:bg-teal-50 hover:text-teal-800"
                >
                  <ReceiptText className="h-3.5 w-3.5" />
                  Raise Credit Memo
                </Button>
              )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {isEditing ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdating}
                  onClick={handleCancelEdit}
                  className="text-xs"
                >
                  Cancel Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isUpdating || isZeroEditBillableLinesTotal}
                  onClick={handleSaveInvoiceUpdate}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white font-bold text-xs gap-1.5"
                >
                  {isUpdating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Updating in NetSuite...
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      Save &amp; Update Invoice
                    </>
                  )}
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto text-xs"
              >
                Close
              </Button>
            )}
          </div>
        </DialogFooter>

        <FranchiseeBillDialog
          isOpen={isBillDialogOpen}
          onOpenChange={setIsBillDialogOpen}
          bill={linkedBill}
          canRecordPayment={canEdit}
          onPaymentCascadeUpdated={(updatedBill) => {
            setLinkedBill(updatedBill);
            const newStatus = updatedBill.status === 'Paid' ? 'Paid' : 'Open';
            const updatedInv = {
              ...activeInvoice,
              invoiceStatus: newStatus,
              status: newStatus,
              linkedBillStatus: updatedBill.status,
            };
            setLocalInvoice(updatedInv);
            onInvoiceUpdated?.(updatedInv);
          }}
        />

        <RaiseCreditMemoDialog
          isOpen={isCreditMemoDialogOpen}
          onOpenChange={setIsCreditMemoDialogOpen}
          invoice={activeInvoice}
          companyId={companyId || (activeInvoice as any)?.companyId}
          catalogItems={catalogItems}
          onSuccess={({ invoicePatch }) => {
            const updatedInv = {
              ...activeInvoice,
              ...invoicePatch,
            } as Invoice;
            setLocalInvoice(updatedInv);
            onInvoiceUpdated?.(updatedInv);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
