"use client";

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { 
  Calendar, 
  Plus, 
  Trash2, 
  Loader2, 
  AlertCircle, 
  Sparkles, 
  DollarSign, 
  HelpCircle, 
  Lock, 
  Layers, 
  Search, 
  Check, 
  ChevronsUpDown, 
  ChevronDown, 
  Eye, 
  Building2, 
  FileText, 
  MapPin, 
  Edit3, 
  RotateCcw,
  Mail,
  Copy,
  Camera,
  Download,
  ExternalLink,
  Bookmark,
  Save
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import html2canvas from 'html2canvas-pro';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, query, where, limit, doc, updateDoc, getDoc } from 'firebase/firestore';
import type { Lead, ServiceSelection, Franchisee, CustomerInvoiceTemplate } from '@/lib/types';
import {
  getCustomerInvoiceTemplate,
  saveCustomerInvoiceTemplate,
  deleteCustomerInvoiceTemplate
} from '@/services/customer-invoice-template-service';
import { getAllFranchisees } from '@/services/firebase';
import { 
  calculateServiceWorkingDays, 
  normalizeState, 
  normalizeFrequencyDays,
  ServiceFrequencyCalculation 
} from '@/lib/australian-state-holidays';
import { 
  STANDARD_NETSUITE_SERVICES, 
  AVAILABLE_SERVICES as DEFAULT_SERVICES,
  AVAILABLE_EXTRAS as DEFAULT_EXTRAS,
  resolveServiceCatalogItem,
  canCreateCustomerInvoice,
  ServiceCatalogItem 
} from '@/lib/invoice-services-catalog';
import { isSignedOrWonCompany } from '@/lib/lead-permissions';
import { format, startOfMonth, endOfMonth, subMonths, addDays } from 'date-fns';

interface InvoiceLineDraft {
  id: string;
  itemId: string;
  itemName: string;
  itemCode?: string;
  displayName?: string;
  itemType: 'service' | 'extra';
  isFixedRate: boolean;
  frequency: string; // e.g. "Mon,Wed,Fri" or "Daily" or "Adhoc"
  qty: number;
  rate: number;
  amount: number;
  itemDetails: string;
  isAutoCalculated: boolean;
  calcBreakdown?: ServiceFrequencyCalculation;
}

interface CreateInvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  company: Partial<Lead> & { id: string };
  onInvoiceCreated?: (invoiceId: string) => void;
  onTemplateChanged?: (hasTemplate: boolean) => void;
}

/**
 * Resolves the NetSuite Franchisee ID and Name from company object, franchisees collection, or user profile.
 */
export function resolveFranchiseeDetails(
  comp: any,
  franchisees: Franchisee[],
  userProf: any
): { id: string; name: string; obj?: Franchisee } | null {
  if (!comp) return null;

  // 1. Direct franchisee_id from company document (Absolute Primary Source of Truth)
  const directId = 
    comp.franchisee_id || 
    comp.franchiseeId || 
    comp.franchiseeInternalId || 
    comp.franchisee_internal_id;

  if (directId && String(directId).trim() && String(directId).trim() !== 'Unassigned') {
    const cleanId = String(directId).trim();
    const found = franchisees.find(f => 
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId ||
      String((f as any).prospectPlusId || '').trim() === cleanId ||
      (comp.franchisee && (f.name || '').trim().toLowerCase() === String(comp.franchisee).trim().toLowerCase())
    );
    return {
      id: cleanId,
      name: found?.name || comp.franchisee || comp.franchiseeName || `Franchisee (${cleanId})`,
      obj: found
    };
  }

  // 2. Check if comp.franchisee is actually numeric ID (e.g. "71187521")
  if (comp.franchisee && !isNaN(Number(comp.franchisee)) && String(comp.franchisee).trim() !== '') {
    const cleanId = String(comp.franchisee).trim();
    const found = franchisees.find(f => 
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId
    );
    if (found) {
      return { id: String(found.internalId || found.id), name: found.name, obj: found };
    }
    return { id: cleanId, name: `Franchisee (${cleanId})` };
  }

  // 3. Check linkedFranchisees array / linkedFranchiseeIds
  if (Array.isArray(comp.linkedFranchisees) && comp.linkedFranchisees.length > 0) {
    for (const lf of comp.linkedFranchisees) {
      const lId = lf.franchiseeId || lf.internalId || lf.id;
      if (lId) {
        const cleanId = String(lId).trim();
        const found = franchisees.find(f => 
          String(f.internalId || '').trim() === cleanId ||
          String(f.id || '').trim() === cleanId
        );
        if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
        return { id: cleanId, name: lf.franchiseeName || lf.name || cleanId };
      }
    }
  }

  if (Array.isArray(comp.linkedFranchiseeIds) && comp.linkedFranchiseeIds.length > 0) {
    const firstId = String(comp.linkedFranchiseeIds[0]).trim();
    if (firstId) {
      const found = franchisees.find(f => 
        String(f.internalId || '').trim() === firstId ||
        String(f.id || '').trim() === firstId
      );
      if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
      return { id: firstId, name: `Franchisee (${firstId})` };
    }
  }

  // 4. Franchisee Name match in franchisees list
  const nameCandidate = comp.franchisee || comp.franchiseeName || comp.partner || comp.territoryName || comp.territory;
  if (nameCandidate && typeof nameCandidate === 'string' && nameCandidate.trim() && nameCandidate.trim() !== 'Unassigned') {
    const rawName = nameCandidate.trim().toLowerCase();

    // 4a. Exact name or internalId match
    let matched = franchisees.find(f => 
      (f.name || '').trim().toLowerCase() === rawName ||
      String(f.internalId || '').trim().toLowerCase() === rawName ||
      String(f.id || '').trim().toLowerCase() === rawName
    );

    // 4b. Substring or token match (e.g. "Waterloo" vs "MailPlus Waterloo Alexandria" or "Waterloo, NSW")
    if (!matched) {
      const cleanTarget = rawName.replace(/mailplus|pty|ltd|nsw|vic|qld|wa|sa|act|tas/gi, '').replace(/[^a-z0-9]/g, ' ').trim();
      const targetTokens = cleanTarget.split(/\s+/).filter(t => t.length >= 3);

      matched = franchisees.find(f => {
        const fNameLower = (f.name || '').toLowerCase();
        if (fNameLower === rawName) return true;
        if (fNameLower.includes(rawName) || rawName.includes(fNameLower)) return true;
        if (cleanTarget && fNameLower.includes(cleanTarget)) return true;
        return targetTokens.some(token => fNameLower.includes(token));
      });
    }

    if (matched) {
      return { id: String(matched.internalId || matched.id), name: matched.name, obj: matched };
    }
  }

  // 5. If logged-in user is a franchisee
  const userFranId = userProf?.franchiseeId || userProf?.franchiseeInternalId || userProf?.activeFranchiseeId;
  if (userFranId) {
    const cleanId = String(userFranId).trim();
    const found = franchisees.find(f => 
      String(f.internalId || '').trim() === cleanId ||
      String(f.id || '').trim() === cleanId
    );
    if (found) return { id: String(found.internalId || found.id), name: found.name, obj: found };
    return { id: cleanId, name: userProf?.franchisee || cleanId };
  }

  // 6. Suburb / Postcode territory match
  const addr = comp.billingAddress || comp.address || comp.customerAddress || {};
  const suburb = (addr.suburb || addr.city || comp.suburb || comp.city || '').toLowerCase().trim();
  const postcode = String(addr.postcode || addr.postalCode || comp.postcode || comp.postalCode || '').trim();

  if (suburb || postcode) {
    const territoryMatched = franchisees.find(f => {
      const checkSubList = (list: any[]) => {
        if (!Array.isArray(list)) return false;
        return list.some((t: any) => {
          const s = (t.suburbs || t.suburb || '').toLowerCase();
          const p = String(t.post_code || t.postcode || '');
          if (suburb && (s === suburb || s.includes(suburb))) return true;
          if (postcode && p === postcode) return true;
          return false;
        });
      };
      return (
        checkSubList(f.territoryJson) ||
        checkSubList(f.ausPostSuburbsJson) ||
        checkSubList(f.tgeSuburbsJSON || []) ||
        checkSubList(f.starTrackSuburbsJson || []) ||
        checkSubList(f.ironMountainSuburbsJson || [])
      );
    });

    if (territoryMatched) {
      return { id: String(territoryMatched.internalId || territoryMatched.id), name: territoryMatched.name, obj: territoryMatched };
    }
  }

  return null;
}

export function CreateInvoiceDialog({
  open,
  onOpenChange,
  company,
  onInvoiceCreated,
  onTemplateChanged
}: CreateInvoiceDialogProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  // Role validation
  const hasAccess = canCreateCustomerInvoice(userProfile, isSuperAdmin);

  // Dynamic services from Firestore 'services' collection
  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>(STANDARD_NETSUITE_SERVICES);
  const [loadingServices, setLoadingServices] = useState<boolean>(false);

  // Billing period state
  const [periodPreset, setPeriodPreset] = useState<'lastMonth' | 'thisMonth' | 'custom'>('lastMonth');
  const [startDateStr, setStartDateStr] = useState<string>('');
  const [endDateStr, setEndDateStr] = useState<string>('');

  // Customer identifiers (Maintained internally, hidden from user view/edit)
  const [customerId, setCustomerId] = useState<string>('');
  const [franchiseeId, setFranchiseeId] = useState<string>('');
  const [franchiseeName, setFranchiseeName] = useState<string>('');
  const [franchiseesList, setFranchiseesList] = useState<Franchisee[]>([]);
  const [loadingFranchisees, setLoadingFranchisees] = useState<boolean>(false);
  const [isFranchiseePickerOpen, setIsFranchiseePickerOpen] = useState<boolean>(false);
  const [franchiseeFilterQuery, setFranchiseeFilterQuery] = useState<string>('');
  
  // Editable fields
  const [customerPo, setCustomerPo] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [department, setDepartment] = useState<string>('');
  const [invoiceType, setInvoiceType] = useState<string>('Service');

  // Franchisee role lockout for invoiceType
  const isFranchiseeRole = useMemo(() => {
    const role = (userProfile?.activeRole || userProfile?.role || '').toLowerCase().trim();
    return role.includes('franchisee') && !isSuperAdmin;
  }, [userProfile, isSuperAdmin]);

  // Editable Billing Address state
  const [billingName, setBillingName] = useState<string>('');
  const [billingPoBox, setBillingPoBox] = useState<string>('');
  const [billingStreet1, setBillingStreet1] = useState<string>('');
  const [billingStreet2, setBillingStreet2] = useState<string>('');
  const [billingSuburb, setBillingSuburb] = useState<string>('');
  const [billingState, setBillingState] = useState<string>('NSW');
  const [billingPostcode, setBillingPostcode] = useState<string>('');
  const [billingAbn, setBillingAbn] = useState<string>('');
  const [isEditingAddress, setIsEditingAddress] = useState<boolean>(false);

  // Line items state
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);

  // Admin fee state
  const [includeAdminFee, setIncludeAdminFee] = useState<boolean>(true);
  const [adminFeeQty, setAdminFeeQty] = useState<number>(1);
  const [adminFeeRate, setAdminFeeRate] = useState<number>(9.00);

  // Customer Invoice Template state
  const [template, setTemplate] = useState<CustomerInvoiceTemplate | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState<boolean>(false);
  const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
  const [deletingTemplate, setDeletingTemplate] = useState<boolean>(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
  const [isTemplateApplied, setIsTemplateApplied] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  // Submission state & error diagnostics
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<{
    message: string;
    rawResponse?: any;
    debugPayload?: any;
    timestamp?: string;
  } | null>(null);
  const [copiedError, setCopiedError] = useState<boolean>(false);
  const [capturingScreenshot, setCapturingScreenshot] = useState<boolean>(false);

  // Row popover open state for item picker
  const [activePickerRowId, setActivePickerRowId] = useState<string | null>(null);
  const [pickerSearchQuery, setPickerSearchQuery] = useState<string>('');

  // Company-scoped addresses (Only addresses belonging to this company and its sites/branches/parent)
  const [companyAddresses, setCompanyAddresses] = useState<Array<{
    id: string;
    label: string;
    companyName: string;
    poBox: string;
    street1: string;
    street2: string;
    suburb: string;
    state: string;
    postcode: string;
    abn: string;
    isDefault?: boolean;
  }>>([]);
  const [loadingCompanyAddresses, setLoadingCompanyAddresses] = useState<boolean>(false);
  const [addressFilterQuery, setAddressFilterQuery] = useState<string>('');
  const [isAddressPickerOpen, setIsAddressPickerOpen] = useState<boolean>(false);

  // Load all addresses belonging specifically to this company
  useEffect(() => {
    if (!open || !company?.id) return;

    let isMounted = true;
    async function fetchAllCompanyAddresses() {
      setLoadingCompanyAddresses(true);
      const list: Array<{
        id: string;
        label: string;
        companyName: string;
        poBox: string;
        street1: string;
        street2: string;
        suburb: string;
        state: string;
        postcode: string;
        abn: string;
        isDefault?: boolean;
      }> = [];

      const seenKeys = new Set<string>();
      const addIfUnique = (item: {
        id: string;
        label: string;
        companyName: string;
        poBox?: string;
        street1?: string;
        street2?: string;
        suburb?: string;
        state?: string;
        postcode?: string;
        abn?: string;
        isDefault?: boolean;
      }) => {
        const po = (item.poBox || '').trim();
        const s1 = (item.street1 || '').trim();
        const sub = (item.suburb || '').trim();
        const st = (item.state || 'NSW').trim().toUpperCase();
        const pc = (item.postcode || '').trim();
        const key = `${po}|${s1}|${sub}|${st}|${pc}`.toLowerCase();

        if ((!po && !s1 && !sub) || seenKeys.has(key)) return;
        seenKeys.add(key);

        list.push({
          id: item.id,
          label: item.label,
          companyName: item.companyName || company.companyName || 'Valued Customer',
          poBox: po,
          street1: s1,
          street2: (item.street2 || '').trim(),
          suburb: sub,
          state: st || 'NSW',
          postcode: pc,
          abn: item.abn || company.abn || '',
          isDefault: Boolean(item.isDefault)
        });
      };

      // 1. Company Primary Billing Address
      const billAddr = (company as any).billingAddress || {};
      addIfUnique({
        id: 'primary-billing',
        label: 'Primary Billing Address',
        companyName: billAddr.name || billAddr.companyName || company.companyName || '',
        poBox: (company as any).poBox || billAddr.poBox || '',
        street1: billAddr.street1 || billAddr.street || (company as any).street || '',
        street2: billAddr.street2 || '',
        suburb: billAddr.suburb || billAddr.city || (company as any).city || '',
        state: billAddr.state || company.state || 'NSW',
        postcode: billAddr.postcode || billAddr.postalCode || (company as any).postcode || '',
        abn: billAddr.abn || company.abn || '',
        isDefault: true
      });

      // 2. Company Physical / Head Office Address
      const physAddr = (company as any).address || (company as any).customerAddress || {};
      addIfUnique({
        id: 'head-office-phys',
        label: 'Head Office / Physical Address',
        companyName: company.companyName || '',
        poBox: (company as any).poBox || physAddr.poBox || '',
        street1: physAddr.street1 || physAddr.street || (company as any).street || '',
        street2: physAddr.street2 || '',
        suburb: physAddr.suburb || physAddr.city || (company as any).city || '',
        state: physAddr.state || company.state || 'NSW',
        postcode: physAddr.postcode || physAddr.postalCode || (company as any).postcode || '',
        abn: company.abn || ''
      });

      // 3. Company Embedded Locations Array
      if (Array.isArray((company as any).locations)) {
        (company as any).locations.forEach((loc: any, idx: number) => {
          const lAddr = loc.address || loc;
          addIfUnique({
            id: `loc-${idx}-${loc.id || loc.name || idx}`,
            label: `Location: ${loc.name || loc.locationName || `Site #${idx + 1}`}`,
            companyName: loc.name || company.companyName || '',
            poBox: loc.poBox || lAddr.poBox || '',
            street1: lAddr.street1 || lAddr.street || '',
            street2: lAddr.street2 || '',
            suburb: lAddr.suburb || lAddr.city || '',
            state: lAddr.state || 'NSW',
            postcode: lAddr.postcode || lAddr.postalCode || '',
            abn: loc.abn || company.abn || ''
          });
        });
      }

      // 4. Company Embedded Sites Array
      if (Array.isArray((company as any).sites)) {
        (company as any).sites.forEach((site: any, idx: number) => {
          const sAddr = site.address || site;
          addIfUnique({
            id: `site-${idx}-${site.id || site.name || idx}`,
            label: `Site: ${site.name || site.siteName || `Site #${idx + 1}`}`,
            companyName: site.name || company.companyName || '',
            poBox: site.poBox || sAddr.poBox || '',
            street1: sAddr.street1 || sAddr.street || '',
            street2: sAddr.street2 || '',
            suburb: sAddr.suburb || sAddr.city || '',
            state: sAddr.state || 'NSW',
            postcode: sAddr.postcode || sAddr.postalCode || '',
            abn: site.abn || company.abn || ''
          });
        });
      }

      // 5. Subcollection addresses from Firestore: companies/{company.id}/addresses
      try {
        const addrSubSnap = await getDocs(collection(firestore, 'companies', company.id, 'addresses'));
        if (!addrSubSnap.empty) {
          addrSubSnap.docs.forEach((docSnap) => {
            const d = docSnap.data();
            addIfUnique({
              id: `sub-addr-${docSnap.id}`,
              label: d.label || d.name || 'Additional Branch Address',
              companyName: d.companyName || company.companyName || '',
              poBox: d.poBox || '',
              street1: d.street1 || d.street || '',
              street2: d.street2 || '',
              suburb: d.suburb || d.city || '',
              state: d.state || 'NSW',
              postcode: d.postcode || d.postalCode || '',
              abn: d.abn || company.abn || ''
            });
          });
        }
      } catch (e) {
        console.warn('Could not fetch subcollection addresses:', e);
      }

      // 6. Child Branches in Firestore companies collection where parentCompanyId === company.id
      try {
        const childSnap = await getDocs(query(collection(firestore, 'companies'), where('parentCompanyId', '==', company.id), limit(25)));
        if (!childSnap.empty) {
          childSnap.docs.forEach((childDoc) => {
            const cd = childDoc.data();
            const cAddr = cd.billingAddress || cd.address || cd.customerAddress || {};
            addIfUnique({
              id: `child-${childDoc.id}`,
              label: `Branch: ${cd.companyName || cd.name || 'Branch'}`,
              companyName: cd.companyName || cd.name || company.companyName || '',
              poBox: cd.poBox || cAddr.poBox || '',
              street1: cAddr.street1 || cAddr.street || cd.street || '',
              street2: cAddr.street2 || '',
              suburb: cAddr.suburb || cAddr.city || cd.city || '',
              state: cAddr.state || cd.state || 'NSW',
              postcode: cAddr.postcode || cAddr.postalCode || cd.postcode || '',
              abn: cd.abn || company.abn || ''
            });
          });
        }
      } catch (e) {
        console.warn('Could not fetch child companies:', e);
      }

      // 7. Parent Company Address if this company has parentCompanyId
      const parentId = (company as any).parentCompanyId || (company as any).parentId;
      if (parentId) {
        try {
          const parentSnap = await getDocs(query(collection(firestore, 'companies'), where('__name__', '==', parentId), limit(1)));
          if (!parentSnap.empty) {
            const pd = parentSnap.docs[0].data();
            const pAddr = pd.billingAddress || pd.address || pd.customerAddress || {};
            addIfUnique({
              id: `parent-${parentSnap.docs[0].id}`,
              label: `Head Office / Parent: ${pd.companyName || 'Parent Company'}`,
              companyName: pd.companyName || company.companyName || '',
              poBox: pd.poBox || pAddr.poBox || '',
              street1: pAddr.street1 || pAddr.street || pd.street || '',
              street2: pAddr.street2 || '',
              suburb: pAddr.suburb || pAddr.city || pd.city || '',
              state: pAddr.state || pd.state || 'NSW',
              postcode: pAddr.postcode || pAddr.postalCode || pd.postcode || '',
              abn: pd.abn || company.abn || ''
            });
          }
        } catch (e) {
          console.warn('Could not fetch parent company:', e);
        }
      }

      if (isMounted) {
        setCompanyAddresses(list);
        setLoadingCompanyAddresses(false);
      }
    }

    fetchAllCompanyAddresses();
    return () => {
      isMounted = false;
    };
  }, [open, company]);

  // Helper to toggle a single day (Mon, Tue, Wed, Thu, Fri) in frequency
  const toggleWeekdayInFrequency = (lineId: string, dayToToggle: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri') => {
    setLines(prev =>
      prev.map(item => {
        if (item.id !== lineId) return item;

        const currentNorm = normalizeFrequencyDays(item.frequency);
        const currentDays: string[] = Array.isArray(currentNorm) ? [...currentNorm] : [];

        let nextDays: string[];
        if (currentDays.includes(dayToToggle)) {
          nextDays = currentDays.filter(d => d !== dayToToggle);
        } else {
          const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
          nextDays = [...currentDays, dayToToggle].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        }

        const nextFreq = nextDays.length > 0 ? nextDays.join(',') : '';
        
        let newQty = 0;
        let calc: ServiceFrequencyCalculation | undefined;
        if (nextFreq && startDateStr && endDateStr) {
          calc = calculateServiceWorkingDays(startDateStr, endDateStr, nextFreq, customerState);
          newQty = calc.billableDaysCount;
        }

        return {
          ...item,
          frequency: nextFreq,
          qty: newQty,
          amount: Number((newQty * item.rate).toFixed(2)),
          isAutoCalculated: Boolean(nextFreq),
          calcBreakdown: calc
        };
      })
    );
  };

  // Customer state for public holiday calculation (automatically adapts if billing state changes)
  const customerState = useMemo(() => {
    return normalizeState(billingState || company.address?.state || company.state || 'NSW');
  }, [billingState, company]);

  // Fetch Firestore 'services' collection when dialog opens
  useEffect(() => {
    if (!open) return;

    let isMounted = true;
    setLoadingServices(true);

    const fetchFirestoreServices = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'services'));

        if (!snap.empty && isMounted) {
          const loaded: ServiceCatalogItem[] = snap.docs
            .map(doc => {
              const data = doc.data();
              if (data.isActive === false) return null;
              const rawCat = String(data.category || '').trim();
              const isExtra = data.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
              const code = String(data.code || doc.id).trim();
              const netsuiteItemId = String(data.netsuiteItemId || data.id || doc.id).trim();
              const netsuiteItemName = String(data.netsuiteItemName || data.name || code).trim();
              const basePrice = data.basePrice != null && !isNaN(Number(data.basePrice)) 
                ? Number(data.basePrice) 
                : (data.defaultRate != null && !isNaN(Number(data.defaultRate)) ? Number(data.defaultRate) : null);
              
              // Fixed rate extras: items under category 'Extras' with a predefined positive basePrice or explicit isFixedRate
              const isFixed = Boolean(data.isFixedRate) || (isExtra && rawCat === 'Extras' && basePrice != null && basePrice > 0);

              return {
                itemId: netsuiteItemId,
                code: code,
                itemName: netsuiteItemName, // Displayed name and NetSuite itemName
                netsuiteItemId: netsuiteItemId,
                netsuiteItemName: netsuiteItemName,
                defaultRate: basePrice ?? (isExtra ? 0 : 10.00),
                category: (rawCat || (isExtra ? 'Extras' : 'Services')) as any,
                itemType: isExtra ? 'extra' : 'service',
                isFixedRate: isFixed,
                defaultFrequency: data.defaultFrequency || (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri'),
                description: code !== netsuiteItemName ? code : undefined
              };
            })
            .filter(Boolean) as ServiceCatalogItem[];

          // Sort by itemName
          loaded.sort((a, b) => a.itemName.localeCompare(b.itemName));
          setCatalogItems(loaded);

          // Update any active draft line items to match resolved netsuiteItemId & netsuiteItemName
          setLines(prevLines => {
            if (prevLines.length === 0) return prevLines;
            return prevLines.map(line => {
              const matched = resolveServiceCatalogItem(line.itemCode || line.itemName, loaded);
              if (!matched) return line;
              return {
                ...line,
                itemId: matched.netsuiteItemId || matched.itemId || line.itemId,
                itemName: matched.netsuiteItemName || matched.itemName || line.itemName,
                itemCode: matched.code || line.itemCode,
                displayName: matched.netsuiteItemName || line.displayName,
                isFixedRate: matched.isFixedRate ?? line.isFixedRate
              };
            });
          });
        }
      } catch (err) {
        console.warn('[CreateInvoiceDialog] Failed to fetch services collection, using fallback:', err);
      } finally {
        if (isMounted) setLoadingServices(false);
      }
    };

    fetchFirestoreServices();

    return () => {
      isMounted = false;
    };
  }, [open]);

  // Load all franchisees from Firestore
  useEffect(() => {
    if (!open) return;
    let isMounted = true;
    async function fetchFranchisees() {
      setLoadingFranchisees(true);
      try {
        const list = await getAllFranchisees();
        if (isMounted) {
          setFranchiseesList(list || []);
        }
      } catch (err) {
        console.warn('[CreateInvoiceDialog] Failed to fetch franchisees:', err);
      } finally {
        if (isMounted) setLoadingFranchisees(false);
      }
    }
    fetchFranchisees();
    return () => {
      isMounted = false;
    };
  }, [open]);

  // Split into available services and available extras
  const availableServices = useMemo(() => {
    return catalogItems.filter(item => item.itemType === 'service');
  }, [catalogItems]);

  const availableExtras = useMemo(() => {
    return catalogItems.filter(item => item.itemType === 'extra');
  }, [catalogItems]);

  // Filtered franchisees for search in selector
  const filteredFranchisees = useMemo(() => {
    if (!franchiseeFilterQuery.trim()) return franchiseesList;
    const q = franchiseeFilterQuery.toLowerCase().trim();
    return franchiseesList.filter(f => 
      (f.name || '').toLowerCase().includes(q) ||
      String(f.internalId || '').toLowerCase().includes(q) ||
      String(f.id || '').toLowerCase().includes(q)
    );
  }, [franchiseesList, franchiseeFilterQuery]);

  const handleSelectFranchisee = (f: Franchisee) => {
    const resolvedId = String(f.internalId || f.id || '').trim();
    setFranchiseeId(resolvedId);
    setFranchiseeName(f.name);
    setIsFranchiseePickerOpen(false);
    setErrorMessage(null);

    // Auto-persist to company profile in background
    if (company?.id && resolvedId) {
      const compRef = doc(firestore, 'companies', company.id);
      updateDoc(compRef, {
        franchisee_id: resolvedId,
        franchisee: f.name
      }).catch(() => {});
    }
  };

  // Set default dates on preset change
  const setPresetDates = useCallback((preset: 'lastMonth' | 'thisMonth' | 'custom') => {
    setPeriodPreset(preset);
    const now = new Date();
    if (preset === 'lastMonth') {
      const prevMonthDate = subMonths(now, 1);
      const start = startOfMonth(prevMonthDate);
      const end = endOfMonth(prevMonthDate);
      setStartDateStr(format(start, 'dd/MM/yyyy'));
      setEndDateStr(format(end, 'dd/MM/yyyy'));
    } else if (preset === 'thisMonth') {
      const start = startOfMonth(now);
      const end = endOfMonth(now);
      setStartDateStr(format(start, 'dd/MM/yyyy'));
      setEndDateStr(format(end, 'dd/MM/yyyy'));
    }
  }, []);

  // Helper to build standard line items from company services or fallback rates
  const buildDefaultCompanyLines = useCallback((sStart: string, sEnd: string): InvoiceLineDraft[] => {
    const initialLines: InvoiceLineDraft[] = [];
    const amRate = Number((company as any).ampoRate || company.ampoRate || 0);
    const pmRate = Number((company as any).pmpoRate || company.pmpoRate || 0);
    const addBagRate = Number((company as any).additionalBagRate || company.additionalBagRate || 0);

    const existingServices = company.services || [];

    if (existingServices.length > 0) {
      existingServices.forEach((s: ServiceSelection, idx: number) => {
        const cat = resolveServiceCatalogItem(s.name || (s as any).code || (s as any).service, catalogItems);
        let freq = '';
        if (Array.isArray(s.frequency) && s.frequency.length > 0) {
          freq = s.frequency.join(',');
        } else if (typeof s.frequency === 'string' && s.frequency.trim()) {
          freq = s.frequency.trim();
        }

        const isExtra = cat?.itemType === 'extra';
        const isFixed = cat?.isFixedRate ?? false;
        const rate = isFixed ? (cat?.defaultRate || 0) : (s.rate != null && s.rate > 0 ? s.rate : (cat?.defaultRate || 10.00));

        const calc = (!isExtra && freq) ? calculateServiceWorkingDays(sStart, sEnd, freq, customerState) : undefined;
        const computedQty = isExtra ? 1 : (calc ? calc.billableDaysCount : 0);
        const computedAmount = Number((computedQty * rate).toFixed(2));

        const resolvedItemId = cat?.netsuiteItemId || cat?.itemId || (idx === 0 ? '501' : '502');
        const resolvedItemName = cat?.netsuiteItemName || cat?.itemName || s.name || 'Service';
        const resolvedCode = cat?.code || s.name || 'Service';

        initialLines.push({
          id: `line-${idx}-${Date.now()}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedCode,
          displayName: resolvedItemName,
          itemType: isExtra ? 'extra' : 'service',
          isFixedRate: isFixed,
          frequency: isExtra ? 'Adhoc' : freq,
          qty: computedQty,
          rate: rate,
          amount: computedAmount,
          itemDetails: '',
          isAutoCalculated: !isExtra && Boolean(freq),
          calcBreakdown: calc
        });
      });
    } else {
      if (amRate > 0) {
        const cat = resolveServiceCatalogItem('AMPO', catalogItems);
        initialLines.push({
          id: `line-am-${Date.now()}`,
          itemId: cat?.netsuiteItemId || '501',
          itemName: cat?.netsuiteItemName || 'Pick up and Delivery from PO',
          itemCode: 'AMPO',
          displayName: cat?.netsuiteItemName || 'Pick up and Delivery from PO',
          itemType: 'service',
          isFixedRate: false,
          frequency: '',
          qty: 0,
          rate: amRate,
          amount: 0,
          itemDetails: '',
          isAutoCalculated: false
        });
      }
      if (pmRate > 0) {
        const cat = resolveServiceCatalogItem('PMPO', catalogItems);
        initialLines.push({
          id: `line-pm-${Date.now()}`,
          itemId: cat?.netsuiteItemId || '502',
          itemName: cat?.netsuiteItemName || 'Pick up and Lodge at PO',
          itemCode: 'PMPO',
          displayName: cat?.netsuiteItemName || 'Pick up and Lodge at PO',
          itemType: 'service',
          isFixedRate: false,
          frequency: '',
          qty: 0,
          rate: pmRate,
          amount: 0,
          itemDetails: '',
          isAutoCalculated: false
        });
      }
      if (addBagRate > 0) {
        const cat = resolveServiceCatalogItem('10910', catalogItems);
        initialLines.push({
          id: `line-bag-${Date.now()}`,
          itemId: cat?.netsuiteItemId || '10910',
          itemName: cat?.netsuiteItemName || 'Additional LPO Bag',
          itemCode: '10910',
          displayName: cat?.netsuiteItemName || 'Additional LPO Bag',
          itemType: 'extra',
          isFixedRate: true,
          frequency: 'Adhoc',
          qty: 1,
          rate: 3.50,
          amount: 3.50,
          itemDetails: '',
          isAutoCalculated: false
        });
      }
    }

    if (initialLines.length === 0) {
      const cat = resolveServiceCatalogItem('AMPO', catalogItems);
      initialLines.push({
        id: `line-default-${Date.now()}`,
        itemId: cat?.netsuiteItemId || '501',
        itemName: cat?.netsuiteItemName || 'Pick up and Delivery from PO',
        itemCode: 'AMPO',
        displayName: cat?.netsuiteItemName || 'Pick up and Delivery from PO',
        itemType: 'service',
        isFixedRate: false,
        frequency: '',
        qty: 0,
        rate: 12.50,
        amount: 0,
        itemDetails: '',
        isAutoCalculated: false
      });
    }

    return initialLines;
  }, [company, catalogItems, customerState]);

  // Helper to apply a loaded CustomerInvoiceTemplate
  const applyTemplateToDialog = useCallback((tmpl: CustomerInvoiceTemplate, sStart: string, sEnd: string) => {
    setTemplate(tmpl);
    setIsTemplateApplied(true);
    setHasUnsavedChanges(false);

    if (tmpl.includeAdminFee !== undefined) setIncludeAdminFee(tmpl.includeAdminFee);
    if (tmpl.adminFeeQty !== undefined) setAdminFeeQty(tmpl.adminFeeQty);
    if (tmpl.adminFeeRate !== undefined) setAdminFeeRate(tmpl.adminFeeRate);
    if (tmpl.invoiceType) setInvoiceType(tmpl.invoiceType);
    if (tmpl.location) setLocation(tmpl.location);
    if (tmpl.department) setDepartment(tmpl.department);

    const mappedLines: InvoiceLineDraft[] = (tmpl.lines || []).map((l, idx) => {
      let qty = l.qty || 0;
      let amount = l.amount || 0;
      let calc: ServiceFrequencyCalculation | undefined;

      if (l.isAutoCalculated && l.frequency && l.itemType === 'service') {
        calc = calculateServiceWorkingDays(sStart, sEnd, l.frequency, customerState);
        qty = calc.billableDaysCount;
        amount = Number((qty * (l.rate || 0)).toFixed(2));
      }

      return {
        id: l.id || `line-tmpl-${idx}-${Date.now()}`,
        itemId: String(l.itemId || '').trim(),
        itemName: String(l.itemName || '').trim(),
        itemCode: String(l.itemCode || '').trim(),
        displayName: l.displayName || l.itemName || '',
        itemType: l.itemType || 'service',
        isFixedRate: Boolean(l.isFixedRate),
        frequency: l.frequency || '',
        qty,
        rate: Number(l.rate || 0),
        amount,
        itemDetails: l.itemDetails || '',
        isAutoCalculated: Boolean(l.isAutoCalculated),
        calcBreakdown: calc
      };
    });

    setLines(mappedLines);
  }, [customerState]);

  // Initialize dialog values when opened and auto-resolve Franchisee
  useEffect(() => {
    if (!open) {
      setErrorMessage(null);
      setErrorDetails(null);
      setTemplate(null);
      setIsTemplateApplied(false);
      setHasUnsavedChanges(false);
      return;
    }

    // 1. Resolve NetSuite Customer ID (Same value as companyId / company.id)
    const resolvedCustomerId = 
      company.id || 
      company.internalid || 
      company.internalId || 
      company.customerEntityId;
    setCustomerId(String(resolvedCustomerId || '').trim());

    // 2. Resolve Franchisee ID and Name via multi-step cascade
    const resolvedFran = resolveFranchiseeDetails(company, franchiseesList, userProfile);
    if (resolvedFran?.id) {
      setFranchiseeId(resolvedFran.id);
      setFranchiseeName(resolvedFran.name);

      // Auto-persist back to company in background if franchisee_id was missing
      if (company?.id && !company.franchisee_id) {
        const compRef = doc(firestore, 'companies', company.id);
        updateDoc(compRef, {
          franchisee_id: resolvedFran.id,
          franchisee: resolvedFran.name
        }).catch(() => {});
      }
    } else {
      const directFallbackId = String(
        company.franchisee_id || 
        (company as any).franchiseeId || 
        (company as any).franchiseeInternalId || 
        userProfile?.franchiseeId || 
        userProfile?.franchiseeInternalId || 
        ''
      ).trim();
      setFranchiseeId(directFallbackId);
      setFranchiseeName(company.franchisee || (company as any).franchiseeName || directFallbackId);
    }

    // 2b. Always fetch live document from Firestore in parallel to guarantee fresh franchisee_id & customer details
    if (company?.id) {
      const loadLiveDoc = async () => {
        try {
          let snap = await getDoc(doc(firestore, 'companies', company.id));
          if (!snap.exists()) {
            snap = await getDoc(doc(firestore, 'leads', company.id));
          }
          if (snap.exists()) {
            const liveData = snap.data();
            const liveFran = resolveFranchiseeDetails({ ...company, ...liveData }, franchiseesList, userProfile);
            if (liveFran?.id) {
              setFranchiseeId(liveFran.id);
              setFranchiseeName(liveFran.name);
            }
            const liveCustomerId = company.id || liveData?.id || liveData?.internalid || liveData?.internalId || liveData?.customerEntityId;
            if (liveCustomerId) {
              setCustomerId(String(liveCustomerId).trim());
            }
          }
        } catch (e) {
          console.warn('Could not fetch live doc for invoice creation:', e);
        }
      };
      loadLiveDoc();
    }

    // 3. Customer PO#
    const initialPo = 
      (company as any).customerPO || 
      (company as any).customerPo || 
      (company as any).poNumber || 
      (company as any).purchaseOrderNumber || 
      '';
    setCustomerPo(String(initialPo || '').trim());

    // 4. Initialize Billing Address
    const addr = (company as any)?.billingAddress || company?.address || (company as any)?.customerAddress || {};
    const initName = company?.companyName || (company as any)?.name || 'Valued Customer';
    const initPoBox = (company as any)?.poBox || addr?.poBox || addr?.box || '';
    const initStreet1 = addr?.street1 || addr?.street || (company as any)?.street || (company as any)?.address1 || '';
    const initStreet2 = addr?.street2 || (company as any)?.address2 || '';
    const initSuburb = addr?.suburb || addr?.city || (company as any)?.suburb || (company as any)?.city || '';
    const initState = addr?.state || company?.state || 'NSW';
    const initPostcode = addr?.postcode || addr?.postalCode || (company as any)?.postcode || (company as any)?.postalCode || '';
    const initAbn = company?.abn || (company as any)?.custentity_abn || '';

    setBillingName(initName);
    setBillingPoBox(initPoBox);
    setBillingStreet1(initStreet1);
    setBillingStreet2(initStreet2);
    setBillingSuburb(initSuburb);
    setBillingState(initState);
    setBillingPostcode(initPostcode);
    setBillingAbn(initAbn);
    setIsEditingAddress(false);

    // 5. Set default dates (Last Month)
    setPresetDates('lastMonth');

    // 6. Check for saved customer invoice template, otherwise use company defaults
    const now = new Date();
    const prevMonthDate = subMonths(now, 1);
    const defaultStart = format(startOfMonth(prevMonthDate), 'dd/MM/yyyy');
    const defaultEnd = format(endOfMonth(prevMonthDate), 'dd/MM/yyyy');
    const sStart = startDateStr || defaultStart;
    const sEnd = endDateStr || defaultEnd;

    setLoadingTemplate(true);
    getCustomerInvoiceTemplate(company.id)
      .then(tmpl => {
        if (tmpl && Array.isArray(tmpl.lines) && tmpl.lines.length > 0) {
          applyTemplateToDialog(tmpl, sStart, sEnd);
        } else {
          setTemplate(null);
          setIsTemplateApplied(false);
          setHasUnsavedChanges(false);
          const defaultLines = buildDefaultCompanyLines(sStart, sEnd);
          setLines(defaultLines);
        }
      })
      .catch(err => {
        console.warn('[CreateInvoiceDialog] Failed to check customer template, using defaults:', err);
        setTemplate(null);
        setIsTemplateApplied(false);
        setHasUnsavedChanges(false);
        const defaultLines = buildDefaultCompanyLines(sStart, sEnd);
        setLines(defaultLines);
      })
      .finally(() => {
        setLoadingTemplate(false);
      });

  }, [open, company, userProfile, setPresetDates, buildDefaultCompanyLines, applyTemplateToDialog]);

  // Recalculate quantities when dates or frequency changes for services
  useEffect(() => {
    if (!startDateStr || !endDateStr || lines.length === 0) return;

    setLines(prevLines =>
      prevLines.map(line => {
        if (!line.isAutoCalculated) return line;

        const calc = calculateServiceWorkingDays(
          startDateStr,
          endDateStr,
          line.frequency,
          customerState
        );

        const newQty = calc.billableDaysCount;
        const newAmount = Number((newQty * line.rate).toFixed(2));

        return {
          ...line,
          qty: newQty,
          amount: newAmount,
          calcBreakdown: calc
        };
      })
    );
  }, [startDateStr, endDateStr, customerState]);

  // Helper to find a catalog item by code or name
  const findItemInCatalog = useCallback((nameOrCode: string): ServiceCatalogItem | undefined => {
    const lower = nameOrCode.toLowerCase().trim();
    return (
      catalogItems.find(i => (i.code || '').toLowerCase() === lower) ||
      catalogItems.find(i => (i.netsuiteItemName || i.itemName).toLowerCase() === lower) ||
      catalogItems.find(i => (i.description || '').toLowerCase() === lower) ||
      resolveServiceCatalogItem(nameOrCode, catalogItems) ||
      undefined
    );
  }, [catalogItems]);

  // Handler to change an item from catalog
  const handleSelectItem = (id: string, catalogItem: ServiceCatalogItem) => {
    setLines(prev =>
      prev.map(item => {
        if (item.id !== id) return item;

        const isExtra = catalogItem.itemType === 'extra';
        const isFixed = catalogItem.isFixedRate ?? false;
        const defaultRate = catalogItem.defaultRate;
        const defaultFreq = catalogItem.defaultFrequency || (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri');

        let newQty = item.qty;
        let calc: ServiceFrequencyCalculation | undefined;

        if (!isExtra) {
          calc = calculateServiceWorkingDays(startDateStr, endDateStr, defaultFreq, customerState);
          newQty = calc.billableDaysCount;
        } else {
          newQty = item.qty > 0 ? item.qty : 1;
        }

        const rate = isFixed ? defaultRate : (item.rate > 0 && !item.isFixedRate ? item.rate : defaultRate);
        const amount = Number((newQty * rate).toFixed(2));

        const finalItemId = catalogItem.netsuiteItemId || catalogItem.itemId;
        const finalItemName = catalogItem.netsuiteItemName || catalogItem.itemName;

        return {
          ...item,
          itemId: finalItemId,
          itemName: finalItemName,
          itemCode: catalogItem.code,
          displayName: finalItemName,
          itemType: catalogItem.itemType,
          isFixedRate: isFixed,
          frequency: defaultFreq,
          qty: newQty,
          rate: rate,
          amount: amount,
          isAutoCalculated: !isExtra,
          calcBreakdown: calc
        };
      })
    );

    setActivePickerRowId(null);
    setPickerSearchQuery('');
    setHasUnsavedChanges(true);
  };

  // Handler to update a line item field
  const updateLine = (id: string, field: keyof InvoiceLineDraft, value: any) => {
    setHasUnsavedChanges(true);
    setLines(prev =>
      prev.map(item => {
        if (item.id !== id) return item;

        // If rate is fixed, prevent manual edit
        if (field === 'rate' && item.isFixedRate) {
          return item;
        }

        const updated = { ...item, [field]: value };

        if (field === 'qty' || field === 'rate') {
          const q = field === 'qty' ? Math.max(0, Number(value || 0)) : item.qty;
          const r = field === 'rate' ? Math.max(0, Number(value || 0)) : item.rate;
          updated.qty = q;
          updated.rate = r;
          updated.amount = Number((q * r).toFixed(2));
          if (field === 'qty') {
            updated.isAutoCalculated = false; // User manually overrode quantity
          }
        }

        if (field === 'frequency') {
          if (updated.itemType === 'service') {
            const hasFreq = String(value || '').trim().length > 0;
            if (hasFreq) {
              const calc = calculateServiceWorkingDays(
                startDateStr,
                endDateStr,
                value,
                customerState
              );
              updated.qty = calc.billableDaysCount;
              updated.amount = Number((calc.billableDaysCount * updated.rate).toFixed(2));
              updated.calcBreakdown = calc;
              updated.isAutoCalculated = true;
            } else {
              updated.qty = 0;
              updated.amount = 0;
              updated.calcBreakdown = undefined;
              updated.isAutoCalculated = false;
            }
          }
        }

        return updated;
      })
    );
  };

  // Add a Service line item
  const handleAddService = (serviceItem?: ServiceCatalogItem) => {
    setHasUnsavedChanges(true);
    const selected = serviceItem || availableServices[0] || DEFAULT_SERVICES[0];
    const calc = calculateServiceWorkingDays(
      startDateStr,
      endDateStr,
      selected.defaultFrequency || 'Mon,Tue,Wed,Thu,Fri',
      customerState
    );

    const finalItemId = selected.netsuiteItemId || selected.itemId;
    const finalItemName = selected.netsuiteItemName || selected.itemName;

    const newLine: InvoiceLineDraft = {
      id: `line-srv-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      itemId: finalItemId,
      itemName: finalItemName,
      itemCode: selected.code,
      displayName: finalItemName,
      itemType: 'service',
      isFixedRate: false,
      frequency: selected.defaultFrequency || 'Mon,Tue,Wed,Thu,Fri',
      qty: calc.billableDaysCount,
      rate: selected.defaultRate,
      amount: Number((calc.billableDaysCount * selected.defaultRate).toFixed(2)),
      itemDetails: '',
      isAutoCalculated: true,
      calcBreakdown: calc
    };
    setLines(prev => [...prev, newLine]);
  };

  // Add an Extra / Ancillary line item
  const handleAddExtra = (extraItem?: ServiceCatalogItem) => {
    setHasUnsavedChanges(true);
    const selected = extraItem || availableExtras[0] || DEFAULT_EXTRAS[0];
    const isFixed = selected.isFixedRate ?? false;
    const finalItemId = selected.netsuiteItemId || selected.itemId;
    const finalItemName = selected.netsuiteItemName || selected.itemName;

    const newLine: InvoiceLineDraft = {
      id: `line-ext-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      itemId: finalItemId,
      itemName: finalItemName,
      itemCode: selected.code,
      displayName: finalItemName,
      itemType: 'extra',
      isFixedRate: isFixed,
      frequency: 'Adhoc',
      qty: 1,
      rate: selected.defaultRate,
      amount: Number(selected.defaultRate.toFixed(2)),
      itemDetails: '',
      isAutoCalculated: false
    };
    setLines(prev => [...prev, newLine]);
  };

  // Remove a line item
  const removeLine = (id: string) => {
    if (lines.length <= 1) {
      toast({
        variant: 'destructive',
        title: 'Cannot remove',
        description: 'An invoice must have at least one line item.'
      });
      return;
    }
    setHasUnsavedChanges(true);
    setLines(prev => prev.filter(l => l.id !== id));
  };

  // Totals calculation
  const linesSubtotal = useMemo(() => {
    return lines.reduce((acc, l) => acc + (Number(l.amount) || 0), 0);
  }, [lines]);

  const adminFeeTotal = useMemo(() => {
    if (!includeAdminFee) return 0;
    return (Number(adminFeeQty) || 1) * (Number(adminFeeRate) || 0);
  }, [includeAdminFee, adminFeeQty, adminFeeRate]);

  const invoiceGrandTotal = useMemo(() => {
    return Number((linesSubtotal + adminFeeTotal).toFixed(2));
  }, [linesSubtotal, adminFeeTotal]);

  // Save / Update Customer Invoice Template
  const handleSaveTemplate = async () => {
    if (!company?.id) {
      toast({
        title: 'Cannot save template',
        description: 'Missing customer/company ID.',
        variant: 'destructive'
      });
      return;
    }

    if (lines.length === 0) {
      toast({
        title: 'Cannot save template',
        description: 'Please add at least one line item.',
        variant: 'destructive'
      });
      return;
    }

    setSavingTemplate(true);
    try {
      const templatePayload = {
        companyId: company.id,
        customerId: customerId || company.id,
        companyName: company.companyName || 'Valued Customer',
        invoiceType: invoiceType || 'Service',
        location: location || '',
        department: department || '',
        includeAdminFee,
        adminFeeQty,
        adminFeeRate,
        lines: lines.map(l => ({
          id: l.id,
          itemId: String(l.itemId || '').trim(),
          itemName: String(l.itemName || '').trim(),
          itemCode: String(l.itemCode || '').trim(),
          displayName: l.displayName || l.itemName || '',
          itemType: l.itemType,
          isFixedRate: l.isFixedRate,
          frequency: l.frequency || '',
          qty: l.qty || 0,
          rate: l.rate || 0,
          amount: l.amount || 0,
          itemDetails: l.itemDetails || '',
          isAutoCalculated: l.isAutoCalculated
        }))
      };

      const saved = await saveCustomerInvoiceTemplate(
        company.id,
        templatePayload,
        {
          uid: user?.uid,
          name: userProfile?.displayName || userProfile?.name,
          role: userProfile?.activeRole
        }
      );

      setTemplate(saved);
      setIsTemplateApplied(true);
      setHasUnsavedChanges(false);
      onTemplateChanged?.(true);

      toast({
        title: 'Invoice Template Saved',
        description: `Template saved for ${company.companyName || 'this customer'}. It will automatically load on future invoices.`,
        className: 'bg-teal-700 text-white font-medium'
      });
    } catch (err: any) {
      console.error('[CreateInvoiceDialog] Failed to save template:', err);
      toast({
        title: 'Failed to Save Template',
        description: err?.message || 'Could not save customer invoice template.',
        variant: 'destructive'
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  // Confirm delete of template
  const handleConfirmDeleteTemplate = async () => {
    if (!company?.id) return;

    setDeletingTemplate(true);
    try {
      await deleteCustomerInvoiceTemplate(company.id);
      setTemplate(null);
      setIsTemplateApplied(false);
      setHasUnsavedChanges(false);
      setIsDeleteDialogOpen(false);
      onTemplateChanged?.(false);

      const defaultLines = buildDefaultCompanyLines(startDateStr, endDateStr);
      setLines(defaultLines);
      setIncludeAdminFee(true);
      setAdminFeeQty(1);
      setAdminFeeRate(9.00);

      toast({
        title: 'Invoice Template Deleted',
        description: `The invoice template for ${company.companyName || 'this customer'} has been removed. Reverted to company defaults.`
      });
    } catch (err: any) {
      console.error('[CreateInvoiceDialog] Failed to delete template:', err);
      toast({
        title: 'Failed to Delete Template',
        description: err?.message || 'Could not delete invoice template.',
        variant: 'destructive'
      });
    } finally {
      setDeletingTemplate(false);
    }
  };

  // Reset to company default services
  const handleResetToDefaults = () => {
    const defaultLines = buildDefaultCompanyLines(startDateStr, endDateStr);
    setLines(defaultLines);
    setIncludeAdminFee(true);
    setAdminFeeQty(1);
    setAdminFeeRate(9.00);
    setIsTemplateApplied(false);
    setHasUnsavedChanges(false);
    toast({
      title: 'Reset to Company Defaults',
      description: 'Template discarded for this invoice. Default company services loaded.'
    });
  };

  // Submit invoice to NetSuite
  const handleSubmitInvoice = async () => {
    setErrorMessage(null);

    if (!customerId) {
      setErrorMessage('Could not resolve NetSuite Customer ID for this record.');
      return;
    }

    let effectiveFranchiseeId = franchiseeId?.trim();
    if (!effectiveFranchiseeId) {
      const fallbackResolved = resolveFranchiseeDetails(company, franchiseesList, userProfile);
      if (fallbackResolved?.id) {
        effectiveFranchiseeId = fallbackResolved.id;
        setFranchiseeId(fallbackResolved.id);
        setFranchiseeName(fallbackResolved.name);
      }
    }

    if (!effectiveFranchiseeId) {
      setErrorMessage('Could not resolve NetSuite Franchisee ID. Please select a Franchisee under Customer Information.');
      return;
    }
    if (!startDateStr || !endDateStr) {
      setErrorMessage('Please enter valid Start and End billing period dates.');
      return;
    }
    if (lines.length === 0) {
      setErrorMessage('Please add at least one line item.');
      return;
    }

    setSubmitting(true);

    const targetCustomerId = String(company.id || customerId).trim();

    try {
      const payload = {
        companyId: company.id,
        customerId: targetCustomerId,
        franchiseeId: effectiveFranchiseeId,
        ...(customerPo.trim() ? { customerPo: customerPo.trim(), poNumber: customerPo.trim() } : {}),
        ...(location.trim() ? { location: location.trim() } : {}),
        ...(department.trim() ? { department: department.trim() } : {}),
        periodStartDate: startDateStr.trim(),
        periodEndDate: endDateStr.trim(),
        invoiceDate: invoiceDateStr,
        tranDate: invoiceDateStr,
        invoiceType: invoiceType,
        billingAddress: {
          name: billingName,
          companyName: billingName,
          poBox: billingPoBox,
          street: billingStreet1,
          street1: billingStreet1,
          street2: billingStreet2,
          suburb: billingSuburb,
          city: billingSuburb,
          state: billingState,
          postcode: billingPostcode,
          postalCode: billingPostcode,
          abn: billingAbn
        },
        companyAbn: billingAbn,
        lines: lines.map(l => ({
          qty: String(l.qty || 0),
          amount: Number(l.amount || 0).toFixed(2),
          itemId: String(l.itemId || '').trim(),
          itemName: String(l.itemName || '').trim(),
          itemCode: String(l.itemCode || '').trim(),
          rate: Number(l.rate || 0).toFixed(2),
          itemDetails: l.itemDetails || '',
          frequency: l.frequency || ''
        })),
        adminFeeRows: includeAdminFee
          ? [{ qty: String(adminFeeQty || 1), rate: Number(adminFeeRate).toFixed(2) }]
          : [],
        requestorUid: user?.uid,
        requestorName: userProfile?.displayName || userProfile?.name || 'Administrator',
        requestorRole: userProfile?.activeRole || 'Admin',
        requestorEmail: user?.email || userProfile?.email || ''
      };

      console.log('🚀 [CreateInvoice] Submitting Invoice to NetSuite API:', {
        companyId: payload.companyId,
        customerId: payload.customerId,
        franchiseeId: payload.franchiseeId,
        periodStartDate: payload.periodStartDate,
        periodEndDate: payload.periodEndDate,
        invoiceType: payload.invoiceType,
        lines: payload.lines,
        adminFeeRows: payload.adminFeeRows,
        payload
      });

      const res = await fetch('/api/invoices/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        console.error('❌ [CreateInvoice] NetSuite Creation Error:', {
          error: data.error,
          customerIdPassed: payload.customerId,
          franchiseeIdPassed: payload.franchiseeId,
          debugPayload: data.debugPayload,
          rawResponse: data.rawResponse,
          fullResponse: data
        });

        const errorMsg = data.error || 'Failed to create invoice in NetSuite.';
        setErrorMessage(errorMsg);
        setErrorDetails({
          message: errorMsg,
          rawResponse: data.rawResponse,
          debugPayload: data.debugPayload || payload,
          timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })
        });

        toast({
          title: 'Invoice Creation Failed',
          description: errorMsg,
          variant: 'destructive'
        });
        return; // Retain pop-up window open so user can troubleshoot and contact support
      }

      console.log('✅ [CreateInvoice] NetSuite Invoice Created Successfully:', data);

      setErrorDetails(null);
      setErrorMessage(null);

      // Update local company.services in memory so next time user creates an invoice, it defaults to the selected frequency
      if (company) {
        if (!Array.isArray(company.services)) {
          (company as any).services = [];
        }
        lines.forEach(l => {
          const match = company.services?.find(s => 
            (s.name || (s as any).service || '').toLowerCase() === (l.itemCode || l.itemName).toLowerCase() ||
            (s.name || (s as any).service || '').toLowerCase() === l.itemName.toLowerCase()
          );
          const freqArr = l.frequency ? (l.frequency.includes(',') ? l.frequency.split(',').map(s => s.trim()) : [l.frequency.trim()]) : [];
          if (match) {
            match.frequency = freqArr as any;
            match.rate = l.rate;
          } else if (l.itemName) {
            company.services?.push({
              name: l.itemCode || l.itemName,
              frequency: freqArr as any,
              rate: l.rate
            });
          }
        });
      }

      // Auto-save/update customer invoice template per confirmed specifications
      try {
        await saveCustomerInvoiceTemplate(
          company.id,
          {
            companyId: company.id,
            customerId: targetCustomerId || company.id,
            companyName: company.companyName || 'Valued Customer',
            invoiceType: invoiceType || 'Service',
            location: location || '',
            department: department || '',
            includeAdminFee,
            adminFeeQty,
            adminFeeRate,
            lines: lines.map(l => ({
              id: l.id,
              itemId: String(l.itemId || '').trim(),
              itemName: String(l.itemName || '').trim(),
              itemCode: String(l.itemCode || '').trim(),
              displayName: l.displayName || l.itemName || '',
              itemType: l.itemType,
              isFixedRate: l.isFixedRate,
              frequency: l.frequency || '',
              qty: l.qty || 0,
              rate: l.rate || 0,
              amount: l.amount || 0,
              itemDetails: l.itemDetails || '',
              isAutoCalculated: l.isAutoCalculated
            }))
          },
          {
            uid: user?.uid,
            name: userProfile?.displayName || userProfile?.name,
            role: userProfile?.activeRole
          }
        );
        console.log('✅ [CreateInvoice] Customer invoice template auto-saved successfully on submit.');
        onTemplateChanged?.(true);
      } catch (templateSaveErr) {
        console.warn('⚠️ [CreateInvoice] Non-blocking: Failed to auto-save customer template on submit:', templateSaveErr);
      }

      toast({
        title: 'Invoice Created Successfully',
        description: `NetSuite Invoice #${data.invoiceId} generated and customer template updated.`,
        className: 'bg-emerald-700 text-white font-medium'
      });

      if (onInvoiceCreated) {
        onInvoiceCreated(data.invoiceId);
      }

      onOpenChange(false);

    } catch (err: any) {
      console.error('[Create Invoice Modal Error]:', err);
      const errorMsg = err?.message || 'Failed to generate invoice. Please review line items and try again.';
      setErrorMessage(errorMsg);
      setErrorDetails({
        message: errorMsg,
        timestamp: new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })
      });
      toast({
        title: 'Invoice Creation Error',
        description: errorMsg,
        variant: 'destructive'
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Copy formatted error report to clipboard
  const handleCopyError = () => {
    const errorText = [
      `=== NETSUITE INVOICE CREATION ERROR REPORT ===`,
      `Timestamp: ${errorDetails?.timestamp || new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}`,
      `Company Name: ${company?.companyName || 'Valued Customer'}`,
      `Company Firestore ID: ${company?.id || 'N/A'}`,
      `NetSuite Customer ID: ${customerId || company?.id || 'N/A'}`,
      `Franchisee: ${franchiseeName || 'Unassigned'} (ID: ${franchiseeId || 'N/A'})`,
      `Invoice Period: ${startDateStr || 'N/A'} to ${endDateStr || 'N/A'}`,
      `Invoice Date: ${invoiceDateStr || 'N/A'}`,
      `Invoice Type: ${invoiceType || 'Service'}`,
      `Error Message: ${errorMessage || errorDetails?.message || 'Unknown error'}`,
      errorDetails?.rawResponse ? `\n--- Raw NetSuite Response ---\n${typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : errorDetails.rawResponse}` : '',
      errorDetails?.debugPayload ? `\n--- Debug Payload Sent ---\n${typeof errorDetails.debugPayload === 'object' ? JSON.stringify(errorDetails.debugPayload, null, 2) : errorDetails.debugPayload}` : ''
    ].filter(Boolean).join('\n');

    navigator.clipboard.writeText(errorText).then(() => {
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 2500);
      toast({
        title: 'Error Report Copied',
        description: 'Formatted error report copied to clipboard. You can paste it in an email.'
      });
    }).catch(err => {
      console.error('Failed to copy to clipboard:', err);
    });
  };

  // Capture screenshot of the dialog container
  const handleTakeScreenshot = async () => {
    try {
      setCapturingScreenshot(true);
      const container = document.getElementById('create-invoice-dialog-container') || document.querySelector('[role="dialog"]') || document.body;
      const canvas = await html2canvas(container as HTMLElement, {
        useCORS: true,
        scale: 2,
        backgroundColor: '#f8fafc',
        logging: false
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `netsuite-invoice-error-${company?.id || 'export'}-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast({
        title: 'Screenshot Captured',
        description: 'Error screenshot downloaded. You can attach it to your email to Ankith Ravindran.',
        className: 'bg-emerald-700 text-white'
      });
    } catch (sErr) {
      console.error('Screenshot capture failed:', sErr);
      toast({
        title: 'Screenshot Capture Failed',
        description: 'Please capture a manual screenshot (Cmd+Shift+4 on Mac / Win+Shift+S on Windows).',
        variant: 'destructive'
      });
    } finally {
      setCapturingScreenshot(false);
    }
  };

  // Direct email to Ankith Ravindran
  const handleSendEmail = () => {
    const recipient = 'ankith.ravindran@mailplus.com.au';
    const subject = encodeURIComponent(`NetSuite Invoice Creation Error - ${company?.companyName || 'Customer'} (ID: ${company?.id || customerId})`);
    
    const bodyContent = [
      `Hi Ankith,`,
      ``,
      `I encountered an error while trying to create and sync a customer invoice in NetSuite.`,
      ``,
      `--- Company & Invoice Details ---`,
      `• Company Name: ${company?.companyName || 'Valued Customer'}`,
      `• Company ID: ${company?.id || 'N/A'}`,
      `• NetSuite Customer ID: ${customerId || company?.id || 'N/A'}`,
      `• Franchisee: ${franchiseeName || 'Unassigned'} (ID: ${franchiseeId || 'N/A'})`,
      `• Invoice Period: ${startDateStr || 'N/A'} to ${endDateStr || 'N/A'}`,
      `• Invoice Date: ${invoiceDateStr || 'N/A'}`,
      `• Invoice Type: ${invoiceType || 'Service'}`,
      `• Timestamp: ${errorDetails?.timestamp || new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })}`,
      ``,
      `--- Error Message ---`,
      `${errorMessage || errorDetails?.message || 'Unknown error occurred'}`,
      ``,
      errorDetails?.rawResponse ? `--- NetSuite Diagnostics ---\n${typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : errorDetails.rawResponse}\n` : '',
      `Please assist in resolving this.`,
      ``,
      `Thanks,`,
      `${userProfile?.displayName || userProfile?.name || 'Administrator'}`
    ].filter(Boolean).join('\n');

    const mailtoUrl = `mailto:${recipient}?subject=${subject}&body=${encodeURIComponent(bodyContent)}`;
    window.location.href = mailtoUrl;
  };

  const handleResetAddress = () => {
    const addr = (company as any)?.billingAddress || company?.address || (company as any)?.customerAddress || {};
    setBillingName(company?.companyName || (company as any)?.name || 'Valued Customer');
    setBillingPoBox((company as any)?.poBox || addr?.poBox || addr?.box || '');
    setBillingStreet1(addr?.street1 || addr?.street || (company as any)?.street || (company as any)?.address1 || '');
    setBillingStreet2(addr?.street2 || (company as any)?.address2 || '');
    setBillingSuburb(addr?.suburb || addr?.city || (company as any)?.suburb || (company as any)?.city || '');
    setBillingState(addr?.state || company?.state || 'NSW');
    setBillingPostcode(addr?.postcode || addr?.postalCode || (company as any)?.postcode || (company as any)?.postalCode || '');
    setBillingAbn(company?.abn || (company as any)?.custentity_abn || '');
    setIsEditingAddress(false);
    toast({
      title: 'Address Reset',
      description: 'Billing address restored to company default.'
    });
  };

  if (!hasAccess) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="w-5 h-5" /> Access Restricted
            </DialogTitle>
            <DialogDescription>
              Invoice creation is currently restricted to Administrators and Superadmins.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  if (company && !isSignedOrWonCompany(company)) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="w-5 h-5" /> Invoicing Restricted
            </DialogTitle>
            <DialogDescription>
              Invoices can only be created for companies with status Signed or Won.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  // Filtered items for popover search
  const filteredServices = availableServices.filter(s => 
    s.itemName.toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.code || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.netsuiteItemId || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (s.description || '').toLowerCase().includes(pickerSearchQuery.toLowerCase())
  );

  const filteredExtras = availableExtras.filter(e => 
    e.itemName.toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.code || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.netsuiteItemId || '').toLowerCase().includes(pickerSearchQuery.toLowerCase()) ||
    (e.description || '').toLowerCase().includes(pickerSearchQuery.toLowerCase())
  );

  // Billing address resolution for live Tax Invoice document
  const resolvedBillingAddress = useMemo(() => {
    const cityStatePostcode = [
      (billingSuburb || '').toUpperCase(),
      (billingState || 'NSW').toUpperCase(),
      billingPostcode || ''
    ].filter(Boolean).join(' ');

    return {
      companyName: billingName || company.companyName || 'Valued Customer',
      poBox: billingPoBox,
      street1: billingStreet1,
      street2: billingStreet2,
      cityStatePostcode,
      abn: billingAbn
    };
  }, [billingName, billingPoBox, billingStreet1, billingStreet2, billingSuburb, billingState, billingPostcode, billingAbn, company.companyName]);

  // Invoice Date is always the end of month of the billing period
  const invoiceDateStr = useMemo(() => {
    if (endDateStr) {
      return endDateStr;
    }
    const now = new Date();
    const prevMonth = subMonths(now, 1);
    return format(endOfMonth(prevMonth), 'dd/MM/yyyy');
  }, [endDateStr]);

  const invoiceDueDateStr = useMemo(() => {
    try {
      if (invoiceDateStr && invoiceDateStr.includes('/')) {
        const parts = invoiceDateStr.split('/').map(Number);
        if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
          const dateObj = new Date(parts[2], parts[1] - 1, parts[0]);
          return format(addDays(dateObj, 15), 'd/M/yyyy');
        }
      }
    } catch {}
    return format(addDays(new Date(), 15), 'd/M/yyyy');
  }, [invoiceDateStr]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent id="create-invoice-dialog-container" className="max-w-7xl w-[96vw] max-h-[94vh] overflow-y-auto p-4 sm:p-6 bg-slate-50">
        {/* Header */}
        <DialogHeader className="border-b border-slate-200 pb-3.5 bg-white -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 px-4 py-4 sm:px-6 rounded-t-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[#095c7b]/10 rounded-xl text-[#095c7b]">
                <DollarSign className="w-6 h-6" />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold text-slate-900 flex items-center gap-2">
                  Create Customer Invoice
                  <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[11px]">
                    Option 1: Live Invoice Split-View
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  Edit line items and frequencies on the left while live-previewing the official NetSuite Tax Invoice on the right.
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {loadingServices && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading services...</span>
                </div>
              )}
              <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 font-semibold px-2.5 py-1">
                State: {customerState}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {errorMessage && (
          <div className="mt-3 bg-red-50/95 border-2 border-red-300 rounded-xl p-4 text-xs shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-red-100 rounded-lg text-red-700 shrink-0 mt-0.5">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-bold text-red-900">
                    NetSuite Invoice Creation Failed
                  </div>
                  <div className="text-xs font-semibold text-red-800 break-words leading-relaxed">
                    {errorMessage}
                  </div>
                  <div className="text-xs text-red-700 mt-2 flex flex-wrap items-center gap-1.5 pt-1 border-t border-red-200/70">
                    <span>Please contact <strong>Ankith Ravindran</strong> at</span>
                    <a 
                      href={`mailto:ankith.ravindran@mailplus.com.au?subject=${encodeURIComponent(`NetSuite Invoice Error - ${company?.companyName || 'Customer'} (ID: ${company?.id || customerId})`)}`}
                      className="font-bold underline text-red-900 hover:text-red-950 inline-flex items-center gap-1"
                    >
                      ankith.ravindran@mailplus.com.au
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyError}
                  className="h-8 text-xs font-semibold bg-white hover:bg-red-50 border-red-200 text-red-800 gap-1.5 shadow-xs"
                  title="Copy error report to clipboard"
                >
                  {copiedError ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedError ? 'Copied' : 'Copy Error'}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleTakeScreenshot}
                  disabled={capturingScreenshot}
                  className="h-8 text-xs font-semibold bg-white hover:bg-red-50 border-red-200 text-red-800 gap-1.5 shadow-xs"
                  title="Capture & download screenshot of error"
                >
                  {capturingScreenshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  {capturingScreenshot ? 'Capturing...' : 'Screenshot'}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  onClick={handleSendEmail}
                  className="h-8 text-xs font-bold bg-red-700 hover:bg-red-800 text-white gap-1.5 shadow-xs"
                  title="Send pre-filled error email directly to Ankith Ravindran"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send Email
                </Button>
              </div>
            </div>

            {errorDetails?.rawResponse && (
              <details className="mt-2 pt-2 border-t border-red-200/80">
                <summary className="text-[11px] font-semibold text-red-800 cursor-pointer hover:underline">
                  View Technical NetSuite Diagnostic Output
                </summary>
                <pre className="mt-1.5 p-2 bg-white/90 border border-red-200 rounded text-[10px] font-mono text-red-950 overflow-x-auto max-h-36">
                  {typeof errorDetails.rawResponse === 'object' ? JSON.stringify(errorDetails.rawResponse, null, 2) : String(errorDetails.rawResponse)}
                </pre>
              </details>
            )}
          </div>
        )}

        {/* 2-Column Split-View: Left Form Editor, Right Live Invoice Document */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-3">
          {/* ================= LEFT COLUMN: FORM EDITOR (7 Cols) ================= */}
          <div className="lg:col-span-7 space-y-4">
            {/* Card 1: Customer Details */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide">
                  <Building2 className="w-4 h-4 text-[#095c7b]" />
                  Customer Information
                </div>
                <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200">
                  Auto-synced
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <Label className="text-xs font-semibold text-slate-700">Customer Name</Label>
                  <div className="text-xs font-bold text-slate-900 truncate mt-1 p-2 bg-slate-50 border border-slate-200 rounded-md">
                    {company.companyName || 'Valued Customer'}
                  </div>
                </div>

                <div className="sm:col-span-6">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                      Franchisee / Territory
                      {franchiseeId ? (
                        <Badge variant="outline" className="text-[10px] font-mono font-semibold text-emerald-700 bg-emerald-50 border-emerald-200 py-0 h-4">
                          ID: {franchiseeId}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-medium text-amber-700 bg-amber-50 border-amber-300 py-0 h-4">
                          Select Franchisee
                        </Badge>
                      )}
                    </Label>
                    {isFranchiseeRole && (
                      <span className="text-[10px] text-slate-400 flex items-center gap-0.5" title="Locked for Franchisee role">
                        <Lock className="w-2.5 h-2.5 text-slate-400" /> Locked
                      </span>
                    )}
                  </div>

                  {isFranchiseeRole ? (
                    <div className="relative flex items-center mt-1">
                      <Input
                        value={franchiseeName ? `${franchiseeName} (${franchiseeId})` : (franchiseeId || 'Assigned Franchisee')}
                        disabled
                        className="h-8 text-xs font-medium bg-slate-100 text-slate-700 cursor-not-allowed pr-7 border-slate-300"
                      />
                      <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
                    </div>
                  ) : (
                    <Popover open={isFranchiseePickerOpen} onOpenChange={setIsFranchiseePickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={isFranchiseePickerOpen}
                          className="w-full h-8 mt-1 justify-between text-xs bg-white border-slate-300 px-2.5 font-normal hover:bg-slate-50"
                        >
                          <span className="truncate font-medium text-slate-800">
                            {franchiseeName ? (
                              <span className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-800">{franchiseeName}</span>
                                {franchiseeId && <span className="text-slate-400 font-mono text-[10px]">({franchiseeId})</span>}
                              </span>
                            ) : franchiseeId ? (
                              <span className="font-mono text-slate-700 font-medium">Franchisee ID: {franchiseeId}</span>
                            ) : (
                              <span className="text-amber-600 font-medium flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" /> Select Franchisee...
                              </span>
                            )}
                          </span>
                          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[340px] p-2 bg-white shadow-xl border border-slate-200 z-[100]" align="start">
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                            <Input
                              placeholder="Search franchisee name or ID..."
                              value={franchiseeFilterQuery}
                              onChange={e => setFranchiseeFilterQuery(e.target.value)}
                              className="h-8 text-xs pl-8 pr-2 bg-slate-50 border-slate-200"
                              autoFocus
                            />
                          </div>
                          <div className="max-h-[220px] overflow-y-auto space-y-1 divide-y divide-slate-100">
                            {filteredFranchisees.length === 0 ? (
                              <div className="p-3 text-center text-xs text-slate-500">
                                {loadingFranchisees ? 'Loading franchisees...' : 'No franchisees found'}
                              </div>
                            ) : (
                              filteredFranchisees.map(f => {
                                const fId = String(f.internalId || f.id || '');
                                const isSelected = fId === franchiseeId || f.name === franchiseeName;
                                return (
                                  <button
                                    key={f.id || f.internalId || f.name}
                                    type="button"
                                    onClick={() => handleSelectFranchisee(f)}
                                    className={`w-full text-left p-2 rounded-md text-xs flex items-center justify-between transition-colors ${
                                      isSelected ? 'bg-[#095c7b]/10 text-[#095c7b] font-semibold' : 'hover:bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    <div className="truncate pr-2">
                                      <div className="font-medium truncate">{f.name}</div>
                                      <div className="text-[10px] text-slate-400 font-mono">ID: {fId || 'N/A'}</div>
                                    </div>
                                    {isSelected && <Check className="w-4 h-4 text-[#095c7b] shrink-0" />}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>

                <div className="sm:col-span-4">
                  <Label className="text-xs font-semibold text-slate-700">Customer PO#</Label>
                  <Input
                    value={customerPo}
                    onChange={e => setCustomerPo(e.target.value)}
                    placeholder="e.g. PO-98421"
                    className="h-8 text-xs mt-1 bg-white border-slate-300"
                  />
                </div>

                <div className="sm:col-span-5">
                  <Label className="text-xs font-semibold text-slate-700">Location / Dept</Label>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    <Input
                      value={location}
                      onChange={e => setLocation(e.target.value)}
                      placeholder="Loc"
                      className="h-8 text-xs bg-white border-slate-300"
                    />
                    <Input
                      value={department}
                      onChange={e => setDepartment(e.target.value)}
                      placeholder="Dept"
                      className="h-8 text-xs bg-white border-slate-300"
                    />
                  </div>
                </div>

                <div className="sm:col-span-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700">Invoice Type</Label>
                    {isFranchiseeRole && (
                      <span className="text-[10px] text-slate-400 flex items-center gap-0.5" title="Locked for Franchisee role">
                        <Lock className="w-2.5 h-2.5 text-slate-400" /> Locked
                      </span>
                    )}
                  </div>
                  {isFranchiseeRole ? (
                    <div className="relative flex items-center mt-1">
                      <Input
                        value={invoiceType}
                        disabled
                        className="h-8 text-xs font-bold bg-slate-100 text-slate-700 cursor-not-allowed pr-7 border-slate-300"
                      />
                      <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
                    </div>
                  ) : (
                    <Select
                      value={invoiceType}
                      onValueChange={(val) => {
                        setInvoiceType(val);
                        setHasUnsavedChanges(true);
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300 font-semibold">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent className="text-xs">
                        <SelectItem value="Service">Service</SelectItem>
                        <SelectItem value="Product">Product</SelectItem>
                        <SelectItem value="Adhoc">Adhoc</SelectItem>
                        <SelectItem value="Consumables">Consumables</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>

              {/* Billing Address Selection & Override Section */}
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                    <span>Billing Address on Invoice</span>
                    {billingState && (
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-bold bg-slate-50 border-slate-200">
                        {billingState}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Select Address Belonging to this Company */}
                    <Popover
                      open={isAddressPickerOpen}
                      onOpenChange={(isOpen) => {
                        setIsAddressPickerOpen(isOpen);
                        if (!isOpen) setAddressFilterQuery('');
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 gap-1 border-slate-300 text-[#095c7b] hover:bg-slate-50 font-medium"
                        >
                          <MapPin className="w-3 h-3 text-[#095c7b]" />
                          <span>Select Company Address ({companyAddresses.length})</span>
                          <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-80 sm:w-96 p-2.5 text-xs" align="end">
                        <div className="space-y-2">
                          <div className="font-semibold text-slate-800 flex items-center justify-between">
                            <span className="text-xs">Saved Company Addresses</span>
                            <span className="text-[10px] text-slate-500 font-normal truncate max-w-[150px]">
                              {company.companyName}
                            </span>
                          </div>

                          {companyAddresses.length > 3 && (
                            <div className="flex items-center border border-slate-200 rounded px-2 bg-slate-50">
                              <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                              <Input
                                value={addressFilterQuery}
                                onChange={(e) => setAddressFilterQuery(e.target.value)}
                                placeholder="Filter company addresses & branches..."
                                className="h-7 border-0 bg-transparent text-xs focus-visible:ring-0 px-0 shadow-none"
                              />
                            </div>
                          )}

                          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                            {loadingCompanyAddresses ? (
                              <div className="flex items-center justify-center py-4 text-slate-400 text-xs gap-1.5">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Loading addresses...</span>
                              </div>
                            ) : companyAddresses.filter(addr => {
                                if (!addressFilterQuery.trim()) return true;
                                const q = addressFilterQuery.trim().toLowerCase();
                                const text = `${addr.label} ${addr.companyName} ${addr.street1} ${addr.suburb} ${addr.state} ${addr.postcode} ${addr.abn}`.toLowerCase();
                                return text.includes(q);
                              }).length > 0 ? (
                              companyAddresses
                                .filter(addr => {
                                  if (!addressFilterQuery.trim()) return true;
                                  const q = addressFilterQuery.trim().toLowerCase();
                                  const text = `${addr.label} ${addr.companyName} ${addr.street1} ${addr.suburb} ${addr.state} ${addr.postcode} ${addr.abn}`.toLowerCase();
                                  return text.includes(q);
                                })
                                .map((addrItem) => {
                                  const fullAddr = [addrItem.street1, addrItem.suburb, addrItem.state, addrItem.postcode]
                                    .filter(Boolean)
                                    .join(', ');
                                  return (
                                    <button
                                      key={addrItem.id}
                                      type="button"
                                      onClick={() => {
                                        setBillingName(addrItem.companyName);
                                        setBillingPoBox(addrItem.poBox || '');
                                        setBillingStreet1(addrItem.street1 || '');
                                        setBillingStreet2(addrItem.street2 || '');
                                        setBillingSuburb(addrItem.suburb || '');
                                        setBillingState(addrItem.state || 'NSW');
                                        setBillingPostcode(addrItem.postcode || '');
                                        if (addrItem.abn) setBillingAbn(addrItem.abn);
                                        setIsAddressPickerOpen(false);
                                        toast({
                                          title: 'Address Applied',
                                          description: `Applied ${addrItem.label}`
                                        });
                                      }}
                                      className="w-full text-left p-2 rounded-md hover:bg-[#095c7b]/10 border border-slate-100 hover:border-[#095c7b]/30 transition-all space-y-0.5 group"
                                    >
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold text-slate-800 group-hover:text-[#095c7b] truncate">
                                          {addrItem.label}
                                        </span>
                                        {addrItem.isDefault && (
                                          <Badge variant="outline" className="text-[9px] px-1 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                            Default
                                          </Badge>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-slate-600 truncate">
                                        {fullAddr || 'No street address recorded'}
                                      </div>
                                      {addrItem.poBox && (
                                        <div className="text-[10px] text-slate-400 truncate">
                                          {addrItem.poBox}
                                        </div>
                                      )}
                                    </button>
                                  );
                                })
                            ) : (
                              <div className="text-center py-3 text-slate-400 text-xs">
                                No matching addresses found for this company.
                              </div>
                            )}
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>

                    <Button
                      type="button"
                      size="sm"
                      variant={isEditingAddress ? 'secondary' : 'outline'}
                      onClick={() => setIsEditingAddress(!isEditingAddress)}
                      className="h-6 text-[11px] px-2 gap-1 border-slate-300 text-slate-700 hover:bg-slate-100"
                    >
                      <Edit3 className="w-3 h-3 text-[#095c7b]" />
                      <span>{isEditingAddress ? 'Done Editing' : 'Edit Fields'}</span>
                    </Button>

                    {isEditingAddress && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleResetAddress}
                        className="h-6 text-[11px] px-1.5 text-slate-400 hover:text-slate-700"
                        title="Reset to default company address"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Collapsible Address Editor Form */}
                {isEditingAddress ? (
                  <div className="bg-slate-50/80 p-3 rounded-lg border border-slate-200 space-y-2.5 mt-1 animate-in fade-in-50 duration-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">Billing Name / Attention</Label>
                        <Input
                          value={billingName}
                          onChange={e => setBillingName(e.target.value)}
                          placeholder="e.g. Taylors Wines - Accounts Payable"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">PO Box (Optional)</Label>
                        <Input
                          value={billingPoBox}
                          onChange={e => setBillingPoBox(e.target.value)}
                          placeholder="e.g. PO BOX 7418"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">Street Address Line 1</Label>
                        <Input
                          value={billingStreet1}
                          onChange={e => setBillingStreet1(e.target.value)}
                          placeholder="e.g. 10-12 Ralph St"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">Street Address Line 2 (Optional)</Label>
                        <Input
                          value={billingStreet2}
                          onChange={e => setBillingStreet2(e.target.value)}
                          placeholder="e.g. Level 2, Suite 4"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div className="sm:col-span-2">
                        <Label className="text-[10px] font-medium text-slate-600">Suburb / City</Label>
                        <Input
                          value={billingSuburb}
                          onChange={e => setBillingSuburb(e.target.value)}
                          placeholder="e.g. Alexandria"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">State</Label>
                        <Input
                          value={billingState}
                          onChange={e => setBillingState(e.target.value.toUpperCase())}
                          placeholder="NSW"
                          className="h-7 text-xs font-bold mt-0.5 bg-white border-slate-300 uppercase"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-medium text-slate-600">Postcode</Label>
                        <Input
                          value={billingPostcode}
                          onChange={e => setBillingPostcode(e.target.value)}
                          placeholder="2015"
                          className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <Label className="text-[10px] font-medium text-slate-600">Customer ABN (Optional - blank if unset)</Label>
                      <Input
                        value={billingAbn}
                        onChange={e => setBillingAbn(e.target.value)}
                        placeholder="e.g. 12 345 678 901"
                        className="h-7 text-xs mt-0.5 bg-white border-slate-300"
                      />
                    </div>
                  </div>
                ) : (
                  /* Compact Preview of Current Billing Address */
                  <div className="bg-slate-50/60 p-2.5 rounded-lg border border-slate-200/70 text-xs flex items-center justify-between">
                    <div className="text-slate-700 truncate pr-2">
                      <strong className="text-slate-900 font-semibold">{resolvedBillingAddress.companyName}</strong>
                      {resolvedBillingAddress.poBox && <span className="text-slate-500"> &bull; {resolvedBillingAddress.poBox}</span>}
                      {resolvedBillingAddress.street1 && <span className="text-slate-500"> &bull; {resolvedBillingAddress.street1}</span>}
                      {resolvedBillingAddress.cityStatePostcode && <span className="text-slate-500"> &bull; {resolvedBillingAddress.cityStatePostcode}</span>}
                      {resolvedBillingAddress.abn && <span className="text-slate-500"> &bull; ABN: {resolvedBillingAddress.abn}</span>}
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px] bg-white border-slate-200 text-slate-600">
                      Live on Invoice
                    </Badge>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Billing Period */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide">
                  <Calendar className="w-4 h-4 text-[#095c7b]" />
                  Billing Period Range
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'lastMonth' ? 'default' : 'outline'}
                    onClick={() => setPresetDates('lastMonth')}
                    className={`h-7 text-xs ${periodPreset === 'lastMonth' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Previous Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'thisMonth' ? 'default' : 'outline'}
                    onClick={() => setPresetDates('thisMonth')}
                    className={`h-7 text-xs ${periodPreset === 'thisMonth' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Current Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={periodPreset === 'custom' ? 'default' : 'outline'}
                    onClick={() => setPeriodPreset('custom')}
                    className={`h-7 text-xs ${periodPreset === 'custom' ? 'bg-[#095c7b] text-white' : 'border-slate-300'}`}
                  >
                    Custom
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-medium text-slate-600">Start Date (DD/MM/YYYY)</Label>
                  <Input
                    value={startDateStr}
                    onChange={e => {
                      setStartDateStr(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    placeholder="01/07/2026"
                    className="h-8 text-xs mt-1 border-slate-300"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-slate-600">End Date (DD/MM/YYYY)</Label>
                  <Input
                    value={endDateStr}
                    onChange={e => {
                      setEndDateStr(e.target.value);
                      setPeriodPreset('custom');
                    }}
                    placeholder="31/07/2026"
                    className="h-8 text-xs mt-1 border-slate-300"
                  />
                </div>
              </div>
            </div>

            {/* Card 3: Line Items Editor (High-Density Table View) */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 bg-slate-50 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    Line Items ({lines.length})
                  </span>
                  <span className="text-[11px] text-slate-400">
                    &bull; Interactive weekday schedule
                  </span>
                </div>
                
                <div className="flex items-center gap-2">
                  {/* Dropdown for adding specific Services */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1.5 border-slate-300 hover:bg-slate-100 text-[#095c7b] font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#095c7b]" />
                        Add Service
                        <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72 max-h-80 overflow-y-auto text-xs">
                      <DropdownMenuLabel className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        Services Catalog ({availableServices.length})
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {availableServices.map(srv => (
                        <DropdownMenuItem
                          key={srv.itemId + srv.itemName}
                          onClick={() => handleAddService(srv)}
                          className="cursor-pointer flex items-center justify-between py-1.5"
                        >
                          <div className="truncate mr-2">
                            <span className="font-semibold text-slate-800 block truncate">{srv.itemName}</span>
                            {srv.description && srv.description !== srv.itemName && (
                              <span className="text-[10px] text-slate-400 block truncate">{srv.description}</span>
                            )}
                          </div>
                          {srv.defaultRate > 0 && (
                            <span className="text-slate-500 shrink-0 font-medium">${srv.defaultRate.toFixed(2)}</span>
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Dropdown for adding Extras */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1.5 border-amber-300 hover:bg-amber-50 text-amber-800 font-semibold"
                      >
                        <Layers className="w-3.5 h-3.5 text-amber-600" />
                        Add Extra
                        <ChevronDown className="w-3 h-3 opacity-60 ml-0.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72 max-h-80 overflow-y-auto text-xs">
                      <DropdownMenuLabel className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                        Extras & Ancillary ({availableExtras.length})
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {availableExtras.map(ext => (
                        <DropdownMenuItem
                          key={ext.itemId + ext.itemName}
                          onClick={() => handleAddExtra(ext)}
                          className="cursor-pointer flex items-center justify-between py-1.5"
                        >
                          <div className="flex items-center gap-1.5 truncate mr-2">
                            {ext.isFixedRate && (
                              <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                            )}
                            <div className="truncate">
                              <span className="font-semibold text-slate-800 block truncate">{ext.itemName}</span>
                              {ext.description && ext.description !== ext.itemName && (
                                <span className="text-[10px] text-slate-400 block truncate">{ext.description}</span>
                              )}
                            </div>
                          </div>
                          <span className="text-slate-600 font-medium shrink-0">
                            {ext.defaultRate > 0 ? `$${ext.defaultRate.toFixed(2)}` : 'Custom'}
                            {ext.isFixedRate && <span className="text-[10px] text-slate-400 ml-1">(fixed)</span>}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Save as Template Button (shown when no template is loaded or applied) */}
                  {(!template || !isTemplateApplied) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleSaveTemplate}
                      disabled={savingTemplate || lines.length === 0}
                      className="h-7 text-xs gap-1.5 border-teal-300 hover:bg-teal-50 text-teal-800 font-semibold"
                      title="Save current invoice lines and settings as customer template"
                    >
                      {savingTemplate ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5 text-teal-600" />
                      )}
                      Save as Template
                    </Button>
                  )}
                </div>
              </div>

              {/* Active Template Banner */}
              {loadingTemplate ? (
                <div className="bg-slate-50 border-b border-slate-200 p-2.5 px-3.5 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                  <span>Checking saved customer template...</span>
                </div>
              ) : template && isTemplateApplied ? (
                <div className="bg-gradient-to-r from-teal-50 via-slate-50 to-blue-50 border-b border-teal-200/80 p-2.5 px-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-teal-600/10 text-teal-700 rounded-md">
                      <Bookmark className="w-4 h-4 text-teal-700" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-800">
                          Saved Customer Invoice Template Applied
                        </span>
                        {hasUnsavedChanges ? (
                          <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-300 font-medium py-0 h-4">
                            Unsaved Changes
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300 font-medium py-0 h-4">
                            Saved
                          </Badge>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Last updated {template.updatedAt ? format(new Date(template.updatedAt), 'dd MMM yyyy, h:mm a') : 'recently'}{template.updatedBy?.name ? ` by ${template.updatedBy.name}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleSaveTemplate}
                      disabled={savingTemplate || lines.length === 0}
                      className="h-6 text-[11px] px-2 gap-1 border-teal-300 bg-white hover:bg-teal-50 text-teal-800 font-semibold"
                      title="Update template with current line items and rates"
                    >
                      {savingTemplate ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3 text-teal-600" />}
                      Update Template
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleResetToDefaults}
                      className="h-6 text-[11px] px-2 text-slate-600 hover:text-slate-900 font-normal"
                      title="Discard template for this invoice and restore company defaults"
                    >
                      <RotateCcw className="w-3 h-3 mr-1 opacity-70" />
                      Reset to Defaults
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setIsDeleteDialogOpen(true)}
                      className="h-6 text-[11px] px-2 text-red-600 hover:text-red-800 hover:bg-red-50 font-normal"
                      title="Delete saved template for this customer"
                    >
                      <Trash2 className="w-3 h-3 mr-1 text-red-500" />
                      Delete Template
                    </Button>
                  </div>
                </div>
              ) : template && !isTemplateApplied ? (
                <div className="bg-slate-50 border-b border-slate-200 p-2 px-3.5 flex items-center justify-between text-xs">
                  <span className="text-slate-600 text-[11px]">Company default services currently loaded.</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applyTemplateToDialog(template, startDateStr, endDateStr)}
                    className="h-6 text-[11px] px-2 text-[#095c7b] border-slate-300 hover:bg-white"
                  >
                    <Bookmark className="w-3 h-3 mr-1 text-[#095c7b]" />
                    Re-apply Saved Template
                  </Button>
                </div>
              ) : null}

              {/* Compact High-Density Table */}
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader className="bg-slate-50/75">
                    <TableRow className="border-b border-slate-200">
                      <TableHead className="min-w-[190px] text-[11px] font-bold text-slate-700 py-2.5">
                        Item / Service
                      </TableHead>
                      <TableHead className="min-w-[240px] text-[11px] font-bold text-slate-700 py-2.5">
                        Schedule & Frequency
                      </TableHead>
                      <TableHead className="w-[75px] text-center text-[11px] font-bold text-slate-700 py-2.5">
                        Days (Qty)
                      </TableHead>
                      <TableHead className="w-[85px] text-right text-[11px] font-bold text-slate-700 py-2.5">
                        Rate ($)
                      </TableHead>
                      <TableHead className="w-[80px] text-right text-[11px] font-bold text-slate-700 py-2.5">
                        Amount ($)
                      </TableHead>
                      <TableHead className="w-[36px] text-center py-2.5"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lines.map((line) => {
                      const isService = line.itemType === 'service';
                      const norm = normalizeFrequencyDays(line.frequency);

                      return (
                        <TableRow key={line.id} className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors">
                          {/* Column 1: Item & Memo */}
                          <TableCell className="py-2.5 align-top space-y-1">
                            <div className="flex items-center gap-1.5">
                              <Badge 
                                variant="outline" 
                                className={isService ? "bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-[9px] px-1 py-0 shrink-0" : "bg-amber-50 text-amber-800 border-amber-300 font-semibold text-[9px] px-1 py-0 shrink-0"}
                              >
                                {isService ? 'Service' : 'Extra'}
                              </Badge>
                              
                              <Popover
                                open={activePickerRowId === line.id}
                                onOpenChange={(isOpen) => {
                                  setActivePickerRowId(isOpen ? line.id : null);
                                  if (isOpen) setPickerSearchQuery('');
                                }}
                              >
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    className="text-xs font-bold text-slate-800 hover:text-[#095c7b] flex items-center gap-1 max-w-[210px] truncate text-left group"
                                    title={line.itemName}
                                  >
                                    <span className="truncate">{line.itemName}</span>
                                    <ChevronsUpDown className="w-3 h-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent className="w-80 p-2 text-xs" align="start">
                                  <div className="flex items-center border border-slate-200 rounded px-2 mb-2 bg-slate-50">
                                    <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                                    <Input
                                      value={pickerSearchQuery}
                                      onChange={(e) => setPickerSearchQuery(e.target.value)}
                                      placeholder="Search services or extras..."
                                      className="h-7 border-0 bg-transparent text-xs focus-visible:ring-0 px-0 shadow-none"
                                    />
                                  </div>

                                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                                    {filteredServices.length > 0 && (
                                      <div>
                                        <div className="text-[10px] font-bold text-[#095c7b] uppercase tracking-wider px-1 py-0.5">
                                          Services ({filteredServices.length})
                                        </div>
                                        <div className="space-y-0.5 mt-0.5">
                                          {filteredServices.map((srv) => (
                                            <button
                                              key={srv.itemId + (srv.code || srv.itemName)}
                                              type="button"
                                              onClick={() => handleSelectItem(line.id, srv)}
                                              className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between hover:bg-slate-100 transition-colors ${
                                                line.itemName === srv.itemName ? 'bg-[#095c7b]/10 text-[#095c7b] font-semibold' : 'text-slate-700'
                                              }`}
                                            >
                                              <div className="flex flex-col truncate mr-2">
                                                <span className="truncate font-semibold text-slate-900">{srv.netsuiteItemName || srv.itemName}</span>
                                                {srv.code && (
                                                  <span className="text-[10px] text-slate-500 font-mono">
                                                    {srv.code} {srv.netsuiteItemId ? `• NetSuite ID: ${srv.netsuiteItemId}` : ''}
                                                  </span>
                                                )}
                                              </div>
                                              {srv.defaultRate > 0 && (
                                                <span className="text-slate-600 font-medium text-[11px] shrink-0">${srv.defaultRate.toFixed(2)}</span>
                                              )}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {filteredExtras.length > 0 && (
                                      <div>
                                        <div className="text-[10px] font-bold text-amber-700 uppercase tracking-wider px-1 py-0.5 mt-1.5">
                                          Extras & Ancillary ({filteredExtras.length})
                                        </div>
                                        <div className="space-y-0.5 mt-0.5">
                                          {filteredExtras.map((ext) => (
                                            <button
                                              key={ext.itemId + (ext.code || ext.itemName)}
                                              type="button"
                                              onClick={() => handleSelectItem(line.id, ext)}
                                              className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between hover:bg-amber-50/60 transition-colors ${
                                                line.itemName === ext.itemName ? 'bg-amber-100 text-amber-900 font-semibold' : 'text-slate-700'
                                              }`}
                                            >
                                              <div className="flex flex-col truncate mr-2">
                                                <div className="flex items-center gap-1.5 truncate">
                                                  {ext.isFixedRate && (
                                                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                                  )}
                                                  <span className="truncate font-semibold text-slate-900">{ext.netsuiteItemName || ext.itemName}</span>
                                                </div>
                                                {ext.code && (
                                                  <span className="text-[10px] text-slate-500 font-mono">
                                                    {ext.code} {ext.netsuiteItemId ? `• NetSuite ID: ${ext.netsuiteItemId}` : ''}
                                                  </span>
                                                )}
                                              </div>
                                              <span className="text-slate-600 font-medium text-[11px] shrink-0">
                                                {ext.defaultRate > 0 ? `$${ext.defaultRate.toFixed(2)}` : 'Custom'}
                                              </span>
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            </div>

                            <Input
                              value={line.itemDetails}
                              onChange={e => updateLine(line.id, 'itemDetails', e.target.value)}
                              placeholder="Memo / description (optional)"
                              className="h-6 text-[11px] bg-slate-50/60 border-slate-200 placeholder:text-slate-400"
                            />
                          </TableCell>

                          {/* Column 2: Schedule & Weekday Pills */}
                          <TableCell className="py-2.5 align-top">
                            {isService ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1">
                                  {/* Weekday Toggle Pills: M, T, W, T, F */}
                                  {(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const).map((day, idx) => {
                                    const isSelected = Array.isArray(norm) && norm.includes(day);
                                    const dayInitial = ['M', 'T', 'W', 'T', 'F'][idx];
                                    return (
                                      <button
                                        key={day}
                                        type="button"
                                        onClick={() => toggleWeekdayInFrequency(line.id, day)}
                                        title={`Toggle ${day}`}
                                        className={`w-5 h-5 rounded text-[10px] font-bold transition-all ${
                                          isSelected
                                            ? 'bg-[#095c7b] text-white shadow-xs'
                                            : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border border-slate-200'
                                        }`}
                                      >
                                        {dayInitial}
                                      </button>
                                    );
                                  })}

                                  {/* Quick Preset Dropdown */}
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-5 px-1.5 text-[10px] font-medium text-[#095c7b] hover:bg-[#095c7b]/10 gap-0.5"
                                        title="Quick presets"
                                      >
                                        <span>Presets</span>
                                        <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="start" className="w-48 text-xs">
                                      <DropdownMenuLabel className="text-[10px] font-bold text-slate-500 uppercase">
                                        Frequency Presets
                                      </DropdownMenuLabel>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Tue,Wed,Thu,Fri')}>
                                        ⚡ Daily (Mon-Fri)
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Wed,Fri')}>
                                        📅 3 Days (Mon, Wed, Fri)
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Tue,Thu')}>
                                        📅 2 Days (Tue, Thu)
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Mon,Thu')}>
                                        📅 2 Days (Mon, Thu)
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', 'Wed')}>
                                        📅 1 Day (Wed)
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem onClick={() => updateLine(line.id, 'frequency', '')} className="text-slate-500">
                                        🚫 Clear / Blank
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>

                                {/* Holiday Deduction Badge */}
                                {line.calcBreakdown && line.calcBreakdown.excludedHolidays.length > 0 && (
                                  <div 
                                    className="text-[9px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1 py-0.5 rounded inline-block truncate max-w-full"
                                    title={line.calcBreakdown.excludedHolidays.map(h => `${h.name} (${h.date})`).join(', ')}
                                  >
                                    ⚡ -{line.calcBreakdown.excludedHolidays.length} {customerState} holiday(s) deducted
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="pt-0.5">
                                <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 text-[10px] font-normal">
                                  Adhoc / Ancillary
                                </Badge>
                              </div>
                            )}
                          </TableCell>

                          {/* Column 3: Days (Qty) */}
                          <TableCell className="py-2.5 align-top text-center">
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              value={line.qty === 0 && !line.frequency ? '' : (line.qty || '')}
                              onChange={e => updateLine(line.id, 'qty', e.target.value)}
                              placeholder={!line.frequency ? '' : '0'}
                              className="h-6 w-14 text-xs font-bold text-center bg-white border-slate-300 mx-auto"
                            />
                          </TableCell>

                          {/* Column 4: Rate ($) */}
                          <TableCell className="py-2.5 align-top text-right">
                            {line.isFixedRate ? (
                              <div className="relative inline-flex items-center">
                                <Input
                                  type="number"
                                  value={line.rate.toFixed(2)}
                                  disabled
                                  className="h-6 w-16 text-xs text-right bg-slate-100 text-slate-700 font-bold cursor-not-allowed pr-4 border-slate-300"
                                />
                                <Lock className="w-2.5 h-2.5 text-slate-400 absolute right-1 pointer-events-none" />
                              </div>
                            ) : (
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.rate}
                                onChange={e => updateLine(line.id, 'rate', e.target.value)}
                                className="h-6 w-16 text-xs text-right font-bold bg-white border-slate-300 ml-auto"
                              />
                            )}
                          </TableCell>

                          {/* Column 5: Amount ($) */}
                          <TableCell className="py-2.5 align-top text-right">
                            <span className="text-xs font-bold text-slate-900 block pt-1">
                              ${line.amount.toFixed(2)}
                            </span>
                          </TableCell>

                          {/* Column 6: Delete action */}
                          <TableCell className="py-2.5 align-top text-center">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeLine(line.id)}
                              className="h-6 w-6 text-slate-400 hover:text-red-600"
                              title="Remove item"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Card 4: Admin Fee */}
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="adminFeeCheck"
                  checked={includeAdminFee}
                  onCheckedChange={checked => {
                    setIncludeAdminFee(Boolean(checked));
                    setHasUnsavedChanges(true);
                  }}
                />
                <label htmlFor="adminFeeCheck" className="text-xs font-semibold text-slate-800 cursor-pointer">
                  Include Account Administration Fee
                </label>
              </div>

              {includeAdminFee && (
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500">Qty:</span>
                    <Input
                      type="number"
                      min="1"
                      value={adminFeeQty}
                      onChange={e => {
                        setAdminFeeQty(Number(e.target.value || 1));
                        setHasUnsavedChanges(true);
                      }}
                      className="h-7 w-12 text-xs text-center font-semibold bg-white border-slate-300"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500">Rate: $</span>
                    <Input
                      type="number"
                      value={adminFeeRate.toFixed(2)}
                      disabled
                      className="h-7 w-14 text-xs text-right bg-slate-100 text-slate-700 font-bold cursor-not-allowed border-slate-300"
                    />
                    <Lock className="w-3 h-3 text-slate-400 -ml-0.5" />
                  </div>
                  <span className="text-xs font-bold text-slate-800">
                    = ${adminFeeTotal.toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* ================= RIGHT COLUMN: LIVE NETSUITE TAX INVOICE PREVIEW (5 Cols) ================= */}
          <div className="lg:col-span-5">
            <div className="sticky top-2 space-y-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wide">
                  <Eye className="w-4 h-4 text-[#095c7b]" />
                  Live Tax Invoice Preview
                </div>
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px] font-semibold">
                  Live NetSuite Sync
                </Badge>
              </div>

              {/* Realistic NetSuite Tax Invoice Document */}
              <div className="bg-white border border-slate-300 rounded-lg p-5 shadow-sm text-xs space-y-4 font-sans text-slate-800">
                {/* Header Logo & Tax Invoice title */}
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    {/* MailPlus Logo Badge */}
                    <div className="inline-flex items-center bg-[#4a4f54] text-[#fcd34d] px-2.5 py-1 rounded">
                      <span className="font-black text-sm tracking-tight text-[#fcd34d]">mail</span>
                      <span className="font-bold text-sm tracking-tight text-white ml-0.5">plus</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <h2 className="text-xl font-light text-slate-800 tracking-tight">Tax Invoice</h2>
                    <span className="text-[10px] text-amber-600 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      Draft Preview
                    </span>
                  </div>
                </div>

                {/* Bill To & Invoice Info Block */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  {/* Bill To with Realistic Formatted Address */}
                  <div className="space-y-0.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Bill To
                    </div>
                    <div className="font-bold text-slate-900 text-xs leading-tight">
                      {resolvedBillingAddress.companyName}
                    </div>
                    {resolvedBillingAddress.poBox && (
                      <div className="text-[11px] text-slate-700 font-medium leading-tight">
                        {resolvedBillingAddress.poBox}
                      </div>
                    )}
                    {resolvedBillingAddress.street1 && (
                      <div className="text-[11px] text-slate-600 leading-tight">
                        {resolvedBillingAddress.street1}
                      </div>
                    )}
                    {resolvedBillingAddress.street2 && (
                      <div className="text-[11px] text-slate-600 leading-tight">
                        {resolvedBillingAddress.street2}
                      </div>
                    )}
                    {resolvedBillingAddress.cityStatePostcode && (
                      <div className="text-[11px] text-slate-600 leading-tight">
                        {resolvedBillingAddress.cityStatePostcode}
                      </div>
                    )}
                    {customerPo && (
                      <div className="text-[10px] text-[#095c7b] font-semibold mt-1">
                        PO#: {customerPo}
                      </div>
                    )}
                  </div>

                  {/* Invoice Details Block */}
                  <div className="text-right space-y-0.5">
                    <div className="text-xs font-bold text-slate-900">
                      Invoice #: <span className="font-mono text-slate-500">[Pending Submit]</span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Date: <strong className="text-slate-800">{invoiceDateStr}</strong>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Due Date: <strong className="text-slate-800">{invoiceDueDateStr}</strong>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Type: <strong className="text-slate-800">{invoiceType}</strong>
                    </div>
                    {resolvedBillingAddress.abn ? (
                      <div className="text-[11px] text-slate-600">
                        ABN: <strong className="text-slate-800">{resolvedBillingAddress.abn}</strong>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Terms Strip */}
                <div className="grid grid-cols-3 bg-[#e9ecef]/80 border border-slate-200 rounded px-2.5 py-1.5 text-center text-[10px]">
                  <div>
                    <span className="text-slate-500 font-semibold block">Terms</span>
                    <span className="font-bold text-slate-800">Net 15 Days</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold block">Period</span>
                    <span className="font-bold text-slate-800 truncate block">
                      {startDateStr && endDateStr ? `${startDateStr.slice(0, 5)} - ${endDateStr.slice(0, 5)}` : 'Month'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold block">State</span>
                    <span className="font-bold text-slate-800">{customerState}</span>
                  </div>
                </div>

                {/* Live Items Table */}
                <div className="border border-slate-200 rounded overflow-hidden">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#4a4f54] text-white text-[10px] uppercase">
                      <tr>
                        <th className="py-1.5 px-2 font-semibold">Description</th>
                        <th className="py-1.5 px-1.5 text-center font-semibold w-10">Qty</th>
                        <th className="py-1.5 px-1.5 text-right font-semibold w-14">Rate</th>
                        <th className="py-1.5 px-2 text-right font-semibold w-16">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {lines.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/80">
                          <td className="py-1.5 px-2">
                            <div className="font-bold text-slate-900 leading-tight">{l.itemName}</div>
                            {l.itemDetails && (
                              <div className="text-[10px] text-slate-500 leading-tight">{l.itemDetails}</div>
                            )}
                            {l.itemType === 'service' && l.frequency && (
                              <div className="text-[9px] text-[#095c7b] font-medium leading-tight">
                                Frequency: {l.frequency} {l.calcBreakdown ? `(${l.calcBreakdown.billableDaysCount} working days)` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-semibold text-slate-800 align-top">
                            {l.qty || 0}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-slate-600 align-top">
                            ${Number(l.rate || 0).toFixed(2)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-bold text-slate-900 align-top">
                            ${Number(l.amount || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}

                      {includeAdminFee && (
                        <tr className="bg-slate-50/50">
                          <td className="py-1.5 px-2">
                            <div className="font-bold text-slate-900 leading-tight">Account Administration Fee</div>
                            <div className="text-[9px] text-slate-500 leading-tight">Standard monthly processing</div>
                          </td>
                          <td className="py-1.5 px-1.5 text-center font-semibold text-slate-800 align-top">
                            {adminFeeQty}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-slate-600 align-top">
                            ${adminFeeRate.toFixed(2)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-bold text-slate-900 align-top">
                            ${adminFeeTotal.toFixed(2)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Subtotal, GST & Total */}
                <div className="flex justify-end pt-1">
                  <div className="w-56 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal:</span>
                      <span className="font-semibold text-slate-800">${invoiceGrandTotal.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>GST (10%):</span>
                      <span className="font-semibold text-slate-800">${(invoiceGrandTotal * 0.10).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold text-slate-900 text-sm">
                      <span>Total (Inc GST):</span>
                      <span className="text-[#095c7b] font-black">${(invoiceGrandTotal * 1.10).toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                {/* MailPlus Remittance Box */}
                <div className="border-t border-slate-200 pt-3 text-[10px] text-slate-500 space-y-1">
                  <div className="font-bold text-slate-700 uppercase tracking-wider">
                    Remittance &amp; Direct Deposit
                  </div>
                  <div className="grid grid-cols-2 gap-1 bg-slate-50 p-2 rounded border border-slate-200 text-[10px]">
                    <div>
                      <span className="text-slate-400 block">Bank:</span>
                      <strong className="text-slate-700">Commonwealth Bank</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Account Name:</span>
                      <strong className="text-slate-700">Mailplus Pty Ltd</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">BSB:</span>
                      <strong className="text-slate-700">062 000</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Account:</span>
                      <strong className="text-slate-700">1501 8863</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Submit Button inside sticky card */}
              <div className="space-y-2 pt-1">
                <Button
                  type="button"
                  onClick={handleSubmitInvoice}
                  disabled={submitting || lines.length === 0}
                  className="w-full h-10 bg-[#095c7b] hover:bg-[#07475f] text-white font-bold gap-2 shadow-sm text-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Submitting to NetSuite...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Submit Invoice (${(invoiceGrandTotal * 1.10).toFixed(2)} AUD)
                    </>
                  )}
                </Button>
                <div className="text-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenChange(false)}
                    disabled={submitting}
                    className="text-xs text-slate-500 hover:text-slate-800 h-7"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Delete Template Confirmation Dialog */}
        <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-red-700">
                <Trash2 className="w-5 h-5 text-red-600" />
                Delete Customer Invoice Template?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-slate-600 leading-relaxed">
                Are you sure you want to permanently delete the saved invoice template for{' '}
                <strong className="text-slate-900">{company.companyName || 'this customer'}</strong>?
                <br /><br />
                Future invoices will revert to the standard company services catalog. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingTemplate}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmDeleteTemplate}
                disabled={deletingTemplate}
                className="bg-red-600 hover:bg-red-700 text-white font-semibold"
              >
                {deletingTemplate ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Deleting...
                  </>
                ) : (
                  'Delete Template'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
