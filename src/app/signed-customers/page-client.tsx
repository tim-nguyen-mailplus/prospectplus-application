'use client'

import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Lead, Address, MapLead, Contact, LeadStatus, Invoice } from '@/lib/types'
import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/use-auth'
import { usePermissions } from '@/hooks/use-permissions'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Button } from '@/components/ui/button'
import { Building, Mail, MapPin, Phone, Star, Filter, SlidersHorizontal, X, ExternalLink, Globe, Search, Sparkles, Eye, PlusCircle, Link as LinkIcon, Download, MousePointerClick, CheckSquare, PenSquare, CircleDot, RectangleHorizontal, Spline, Map as MapIcon, ArrowUpDown, FileX, MoreHorizontal, CalendarCheck, FileText, PackageCheck } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { CancelCustomerDialog } from '@/components/cancel-customer-dialog'
import { OrganiseOnboardingDialog } from '@/components/customer-success/organise-onboarding-dialog'
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog'
import { EnterMultiSiteLeadDialog } from '@/components/enter-multisite-lead-dialog'
import { DiscoverMultiSitesDialog } from '@/components/discover-multisites-dialog'
import { CreateParentCompanyDialog } from '@/components/create-parent-company-dialog'
import { canCreateParentAccount } from '@/lib/lead-permissions'
import { getCompaniesFromFirebase, getLeadsFromFirebase, createNewLead, checkForDuplicateLead, updateLeadDetails, getLastInvoicesForCompanies, getAllFranchisees } from '@/services/firebase'
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver'
import type { Franchisee } from '@/lib/types'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox'
import { GoogleMap, MarkerF, InfoWindowF, DrawingManagerF } from '@react-google-maps/api'
import { useGoogleMapsScript } from '@/hooks/use-google-maps'
import { invokeAiFlow } from '@/lib/ai-client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CalendarIcon } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { format, startOfDay, endOfDay } from 'date-fns'
import type { DateRange } from 'react-day-picker'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { LeadStatusBadge } from '@/components/lead-status-badge'
import { buildCompaniesCsv, triggerCompaniesCsvDownload } from '@/lib/company-export'


type ProspectWithLeadInfo = {
    place: google.maps.places.PlaceResult;
    existingLead?: MapLead;
    isAdding?: boolean;
    classification?: 'B2B' | 'B2C' | 'Unknown';
    description?: string;
};

type SortableCompanyKeys = 'prospectPlusId' | 'entityId' | 'companyName' | 'franchisee' | 'lastProspected';

const containerStyle = {
  width: '100%',
  height: '500px',
  borderRadius: '0.5rem',
};

const center = {
  lat: -25.2744,
  lng: 133.7751,
};

export default function SignedCustomersPage() {
  const exportAccess = useExportAccess('sales_leads_reporting', 'Signed Customers');
  const [allMapData, setAllMapData] = useState<MapLead[]>([]);
  const [allCompaniesRaw, setAllCompaniesRaw] = useState<Lead[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    companyName: '',
    franchisee: [] as string[],
    prospectedStatus: 'all' as 'all' | 'prospected' | 'not-prospected',
    prospectedDate: undefined as DateRange | undefined,
  });
  const [sortConfig, setSortConfig] = useState<{ key: SortableCompanyKeys; direction: 'ascending' | 'descending' } | null>(null);
  const router = useRouter();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';
  const isAdmin = userProfile?.activeRole === 'admin' || userProfile?.role === 'admin' || isSuperAdmin;
  const canCreateParent = canCreateParentAccount(userProfile, isSuperAdmin, user?.uid);
  const [isCreateParentDialogOpen, setIsCreateParentDialogOpen] = useState(false);
  const { canView, loadingPermissions } = usePermissions();
  const { toast } = useToast();
  const [selectedGroup, setSelectedGroup] = useState<MapLead[] | null>(null);

  const [selectedCancelLead, setSelectedCancelLead] = useState<Lead | null>(null);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancelMode, setCancelMode] = useState<'request' | 'cancel'>('request');

  const [selectedOnboardingLead, setSelectedOnboardingLead] = useState<Lead | null>(null);
  const [isOnboardingDialogOpen, setIsOnboardingDialogOpen] = useState(false);

  const [map, setMap] = useState<google.maps.Map | null>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const geoSearchInputNodeRef = useRef<HTMLInputElement | null>(null);
  const [isSearchingNearby, setIsSearchingNearby] = useState(false);
  const [prospects, setProspects] = useState<ProspectWithLeadInfo[]>([])
  const [isProspectsDialogOpen, setIsProspectsDialogOpen] = useState(false);
  const [duplicateLeadId, setDuplicateLeadId] = useState<string | null>(null);
  const [viewingDescription, setViewingDescription] = useState<string | null>(null);
  
  const [prospectToCreate, setProspectToCreate] = useState<google.maps.places.PlaceResult | null>(null);
  const [isCreatingLead, setIsCreatingLead] = useState(false);
  const [campaign, setCampaign] = useState('');
  const [initialNotes, setInitialNotes] = useState('');

  const [tableSelectedCompanyIds, setTableSelectedCompanyIds] = useState<string[]>([]);
  const [mapSelectedCompanyIds, setMapSelectedCompanyIds] = useState<string[]>([]);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawingMode, setDrawingMode] = useState<google.maps.drawing.OverlayType | null>(null);
  const drawingManagerRef = useRef<google.maps.drawing.DrawingManager | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [companiesPerPage, setCompaniesPerPage] = useState(500);

  const [invoicesMap, setInvoicesMap] = useState<Record<string, Invoice | null>>({});
  const [loadingInvoicesMap, setLoadingInvoicesMap] = useState<Record<string, boolean>>({});
  const [selectedInvoiceForModal, setSelectedInvoiceForModal] = useState<{ invoice: Invoice; companyName: string } | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);

  const [selectedMultiSiteCompany, setSelectedMultiSiteCompany] = useState<MapLead | null>(null);
  const [isMultiSiteDialogOpen, setIsMultiSiteDialogOpen] = useState(false);
  const [selectedPlaceForChildLead, setSelectedPlaceForChildLead] = useState<google.maps.places.PlaceResult | null>(null);

  const [selectedDiscoverCompany, setSelectedDiscoverCompany] = useState<MapLead | null>(null);
  const [isDiscoverDialogOpen, setIsDiscoverDialogOpen] = useState(false);


  const { isLoaded, loadError } = useGoogleMapsScript();
  
  const geoSearchInputRef = useCallback((node: HTMLInputElement) => {
    if (node !== null && isLoaded && map && !autocompleteRef.current) {
        geoSearchInputNodeRef.current = node;
        const autocomplete = new window.google.maps.places.Autocomplete(node, {
            types: ['geocode'],
            componentRestrictions: { country: 'au' },
        });
        autocomplete.setFields(['geometry']);
        
        autocomplete.addListener('place_changed', () => {
            const place = autocomplete.getPlace();
            if (place.geometry?.viewport) {
                map.fitBounds(place.geometry.viewport);
            } else if (place.geometry?.location) {
                map.panTo(place.geometry.location);
                map.setZoom(15);
            }
        });
        autocompleteRef.current = autocomplete;
    }
  }, [isLoaded, map]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [companies, leads, fetchedFrans] = await Promise.all([
        getCompaniesFromFirebase({
            franchisee: userProfile?.activeRole === 'Franchisee' ? userProfile.franchisee : undefined,
            skipCoordinateCheck: true,
        }),
        getLeadsFromFirebase({ 
            summary: true,
            franchisee: userProfile?.activeRole === 'Franchisee' ? userProfile.franchisee : undefined
        }),
        getAllFranchisees().catch(() => [] as Franchisee[])
      ]);
      setAllFranchisees(fetchedFrans || []);
      setAllCompaniesRaw(companies || []);
      const companyMapLeads = companies
        .filter(c => c.status !== 'Lost' && c.status !== 'Lost Customer' && c.customerStatus !== 'Lost' && c.customerStatus !== 'Lost Customer')
        .map(c => ({
          ...c,
          latitude: c.latitude != null ? Number(c.latitude) : undefined,
          longitude: c.longitude != null ? Number(c.longitude) : undefined,
          isCompany: true,
          isProspect: false,
          status: 'Won' as const
        } as MapLead));
      
      const leadMapLeads = leads
        .filter(l => l.status !== 'Lost' && l.status !== 'Lost Customer' && l.customerStatus !== 'Lost' && l.customerStatus !== 'Lost Customer')
        .map(l => ({
          ...l,
          latitude: l.latitude != null ? Number(l.latitude) : undefined,
          longitude: l.longitude != null ? Number(l.longitude) : undefined,
          isCompany: false,
          isProspect: false
        } as MapLead));

      setAllMapData([...companyMapLeads, ...leadMapLeads]);
    } catch (error) {
      console.error("Failed to fetch signed customers:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch map data.' });
    } finally {
      setLoading(false);
    }
  }

  const hasAccess = canView('signedCustomers');

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
      return;
    }
    if (authLoading || loadingPermissions || !userProfile) return;
    
    if (hasAccess) {
      fetchData();
    } else {
      setLoading(false);
    }

  }, [user, authLoading, loadingPermissions, router, userProfile, hasAccess]);
  
  const handleFilterChange = (filterName: keyof typeof filters, value: any) => {
    setFilters(prev => ({ ...prev, [filterName]: value }));
    setCurrentPage(1);
  };
  
  const clearFilters = () => {
    setFilters({ 
        companyName: '', 
        franchisee: [], 
        prospectedStatus: 'all',
        prospectedDate: undefined,
    });
    if (geoSearchInputNodeRef.current) {
        geoSearchInputNodeRef.current.value = '';
    }
    setCurrentPage(1);
  };
  
  const franchiseeLookup = useMemo(() => {
    return buildFranchiseeLookup(allFranchisees, allMapData);
  }, [allFranchisees, allMapData]);

  const uniqueFranchisees: Option[] = useMemo(() => {
    return buildFranchiseeFilterOptions(allFranchisees, allMapData.filter(l => l.isCompany));
  }, [allFranchisees, allMapData]);

  const filteredCompanies = useMemo(() => {
    return allMapData.filter(item => {
        if (!item.isCompany) return false;
        
        const searchTerm = filters.companyName.trim().toLowerCase();
        const companyMatch = searchTerm
          ? (item.companyName || '').toLowerCase().includes(searchTerm) ||
            String((item as any).prospectPlusId || '').toLowerCase().includes(searchTerm) ||
            String((item as any).customerEntityId || '').toLowerCase().includes(searchTerm) ||
            String((item as any).entityId || '').toLowerCase().includes(searchTerm) ||
            String(item.id || '').toLowerCase().includes(searchTerm)
          : true;
        const franchiseeMatch = franchiseeLookup.matchesFilter(item, filters.franchisee);
        
        const prospectedStatusMatch = filters.prospectedStatus === 'all' || 
                                     (filters.prospectedStatus === 'prospected' && !!item.lastProspected) || 
                                     (filters.prospectedStatus === 'not-prospected' && !item.lastProspected);

        let prospectedDateMatch = true;
        if (filters.prospectedDate?.from && item.lastProspected) {
            const prospectedDate = new Date(item.lastProspected);
            const fromDate = startOfDay(filters.prospectedDate.from);
            const toDate = filters.prospectedDate.to ? endOfDay(filters.prospectedDate.to) : endOfDay(filters.prospectedDate.from);
            prospectedDateMatch = prospectedDate >= fromDate && prospectedDate <= toDate;
        } else if (filters.prospectedDate?.from) {
            prospectedDateMatch = false;
        }

        return companyMatch && franchiseeMatch && prospectedStatusMatch && prospectedDateMatch;
    });
  }, [allMapData, filters]);
  
  const sortedCompanies = useMemo(() => {
    let sortableItems = [...filteredCompanies];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue: string | number | undefined;
        let bValue: string | number | undefined;

        if (sortConfig.key === 'prospectPlusId') {
            aValue = (a as any).prospectPlusId || (a as any).customerEntityId || (a as any).entityId || '';
            bValue = (b as any).prospectPlusId || (b as any).customerEntityId || (b as any).entityId || '';
        } else if (sortConfig.key === 'lastProspected') {
            aValue = a.lastProspected ? new Date(a.lastProspected).getTime() : 0;
            bValue = b.lastProspected ? new Date(b.lastProspected).getTime() : 0;
        } else {
            aValue = (a as any)[sortConfig.key as keyof MapLead] as string | number | undefined;
            bValue = (b as any)[sortConfig.key as keyof MapLead] as string | number | undefined;
        }

        if (aValue === undefined || aValue === '') aValue = sortConfig.direction === 'ascending' ? Infinity : -Infinity;
        if (bValue === undefined || bValue === '') bValue = sortConfig.direction === 'ascending' ? Infinity : -Infinity;
        
        if (aValue < bValue) {
          return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableItems;
  }, [filteredCompanies, sortConfig]);

  const totalPages = Math.ceil(sortedCompanies.length / companiesPerPage);

  const requestSort = (key: SortableCompanyKeys) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending';
    }
    setSortConfig({ key, direction });
  };
  
  const getSortIndicator = (key: SortableCompanyKeys) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-2 h-4 w-4 opacity-0 group-hover:opacity-50" />;
    }
    return sortConfig.direction === 'ascending' ? '▲' : '▼';
  };

  const paginatedCompanies = useMemo(() => {
    const startIndex = (currentPage - 1) * companiesPerPage;
    return sortedCompanies.slice(startIndex, startIndex + companiesPerPage);
  }, [sortedCompanies, currentPage, companiesPerPage]);

  useEffect(() => {
    if (paginatedCompanies.length === 0) return;

    const missingIds = paginatedCompanies
      .map(c => c.id)
      .filter(id => invoicesMap[id] === undefined && !loadingInvoicesMap[id]);

    if (missingIds.length === 0) return;

    setLoadingInvoicesMap(prev => {
      const next = { ...prev };
      missingIds.forEach(id => { next[id] = true; });
      return next;
    });

    getLastInvoicesForCompanies(missingIds).then(fetchedMap => {
      setInvoicesMap(prev => ({ ...prev, ...fetchedMap }));
      setLoadingInvoicesMap(prev => {
        const next = { ...prev };
        missingIds.forEach(id => { delete next[id]; });
        return next;
      });
    }).catch(err => {
      console.error("Failed to load last invoices for companies:", err);
      setLoadingInvoicesMap(prev => {
        const next = { ...prev };
        missingIds.forEach(id => { delete next[id]; });
        return next;
      });
    });
  }, [paginatedCompanies, invoicesMap, loadingInvoicesMap]);

  const renderServicesCell = (services?: any[]) => {
    if (!services || services.length === 0) {
      return <span className="text-xs text-muted-foreground">No services</span>;
    }

    const serviceNames = services.map(s => {
      if (typeof s === 'string') return s;
      return s.name || s.service || s.code || 'Service';
    });

    const visibleServices = serviceNames.slice(0, 2);
    const remainingServices = serviceNames.slice(2);

    return (
      <div className="flex flex-wrap items-center gap-1">
        {visibleServices.map((name, idx) => (
          <Badge key={idx} variant="outline" className="text-[11px] bg-blue-50/80 text-blue-700 border-blue-200 font-medium">
            {name}
          </Badge>
        ))}
        {remainingServices.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Badge variant="outline" className="text-[11px] bg-slate-100 text-slate-700 border-slate-300 font-medium cursor-pointer hover:bg-slate-200">
                +{remainingServices.length} more
              </Badge>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-3 text-xs space-y-1.5">
              <div className="font-semibold text-slate-800 border-b pb-1">All Associated Services</div>
              <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                {serviceNames.map((name, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 text-muted-foreground">
                    <PackageCheck className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    );
  };

  const renderLastInvoiceCell = (companyId: string, companyName: string) => {
    if (loadingInvoicesMap[companyId]) {
      return (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader className="h-3.5 w-3.5 animate-spin" />
          <span>Loading...</span>
        </div>
      );
    }

    const invoice = invoicesMap[companyId];
    if (!invoice) {
      return <span className="text-xs text-muted-foreground">No invoices</span>;
    }

    const statusStr = invoice.invoiceStatus || invoice.status || 'Paid';
    const lowerStatus = statusStr.toLowerCase();
    let badgeClass = 'bg-slate-50 text-slate-700 border-slate-200';
    if (lowerStatus.includes('paid')) {
      badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    } else if (lowerStatus.includes('overdue')) {
      badgeClass = 'bg-rose-50 text-rose-700 border-rose-200';
    } else if (lowerStatus.includes('open') || lowerStatus.includes('unpaid') || lowerStatus.includes('pending')) {
      badgeClass = 'bg-amber-50 text-amber-700 border-amber-200';
    }

    const totalNum = typeof invoice.invoiceTotal === 'number'
      ? invoice.invoiceTotal
      : parseFloat(String(invoice.invoiceTotal || '0'));

    return (
      <Button
        variant="outline"
        size="sm"
        className="h-7 text-xs gap-1.5 px-2 bg-background hover:bg-muted font-normal border-slate-200"
        onClick={() => {
          setSelectedInvoiceForModal({ invoice, companyName });
          setIsInvoiceModalOpen(true);
        }}
        title="Click to view full invoice details"
      >
        <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
        <span>
          {invoice.invoiceDate ? new Date(invoice.invoiceDate).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : 'N/A'}
        </span>
        <span className="font-semibold text-foreground">${isNaN(totalNum) ? '0.00' : totalNum.toFixed(2)}</span>
        <Badge variant="outline" className={`text-[10px] py-0 px-1 font-medium ${badgeClass}`}>
          {statusStr}
        </Badge>
      </Button>
    );
  };

  const mapCompanies = useMemo(() => {
    return paginatedCompanies.filter(
      (company) =>
        company.latitude != null &&
        company.longitude != null &&
        !isNaN(Number(company.latitude)) &&
        !isNaN(Number(company.longitude))
    );
  }, [paginatedCompanies]);

  const groupedMapCompanies = useMemo(() => {
    const groups = new Map<string, MapLead[]>();
    mapCompanies.forEach(company => {
        const key = `${company.latitude},${company.longitude}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(company);
    });
    return Array.from(groups.values());
  }, [mapCompanies]);

    const getPlaceDetails = useCallback(async (placeId: string): Promise<google.maps.places.PlaceResult | null> => {
        if (!map) return Promise.resolve(null);
        const placesService = new window.google.maps.places.PlacesService(map);
        return new Promise((resolve) => {
            placesService.getDetails({
                placeId,
                fields: ['name', 'formatted_address', 'address_components', 'website', 'formatted_phone_number', 'geometry', 'place_id', 'business_status', 'types', 'vicinity']
            }, (place: google.maps.places.PlaceResult | null, status: any) => {
                if (status === google.maps.places.PlacesServiceStatus.OK && place) {
                    resolve(place);
                } else {
                    resolve(null);
                }
            });
        });
    }, [map]);

  const handleFindNearbyLeads = useCallback((group: MapLead[]) => {
    const selected = group[0];
    if (!selected || !selected.latitude || !selected.longitude || !window.google?.maps?.geometry) return;
    const centerLatLng = new google.maps.LatLng(selected.latitude, selected.longitude);
    
    const nearby = allMapData
      .filter(item => {
        if (item.isCompany || !item.latitude || !item.longitude) return false;
        const itemLatLng = new window.google.maps.LatLng(item.latitude, item.longitude);
        const distance = window.google.maps.geometry.spherical.computeDistanceBetween(centerLatLng, itemLatLng);
        return distance <= 500;
      })
      .map(lead => ({ place: { name: lead.companyName, vicinity: (lead.address as any)?.street, place_id: lead.id }, existingLead: lead, classification: 'B2B' as const }));

    setProspects(nearby);
    if (nearby.length > 0) {
      setIsProspectsDialogOpen(true);
    } else {
      toast({ title: 'No Nearby Leads', description: 'No leads found within a 500m radius.' });
    }
    setSelectedGroup(null);
  }, [allMapData, toast]);

 const findProspects = useCallback(async (location: google.maps.LatLngLiteral, keyword: string, useTextSearch: boolean = false) => {
    if (!map) return;
    setProspects([]); 

    setIsSearchingNearby(true);
    toast({ title: 'AI Analysis', description: 'Searching for similar prospects nearby...' });

    const placesService = new window.google.maps.places.PlacesService(map);
    
    // Use the core name for a broader match
    const coreName = keyword.split(' - ')[0];

    const handleResults = async (results: google.maps.places.PlaceResult[] | null, status: any) => {
      if (status === google.maps.places.PlacesServiceStatus.OK && results) {
        const openProspects = results.filter(place => place.business_status === 'OPERATIONAL');

        const detailedProspectsPromises = openProspects.map(async (place): Promise<ProspectWithLeadInfo | null> => {
          if (!place.place_id) return null;
          
          const detailedPlace = await getPlaceDetails(place.place_id);
          if (!detailedPlace) return null;

          const getComponent = (type: string) => detailedPlace.address_components?.find(c => c.types.includes(type))?.long_name;
          const prospectSuburb = (getComponent('locality') || getComponent('postal_town') || '').toLowerCase();
          const prospectPostcode = (getComponent('postal_code') || '').toLowerCase();
          
          const isDuplicate = allMapData.some(existing => {
              const existingNameLower = existing.companyName.toLowerCase().replace(/[^a-z0-9]/gi, '');
              
              const coreNameToMatch = coreName.toLowerCase().replace(/[^a-z0-9]/gi, '');
              if (!existingNameLower.includes(coreNameToMatch)) {
                  return false;
              }

              const existingCity = ((existing as any).city || '').trim().toLowerCase();
              const existingZip = ((existing as any).zip || '').trim().toLowerCase();
              
              if (!existingCity || !existingZip) return false;

              const isSuburbMatch = existingCity.includes(prospectSuburb) || prospectSuburb.includes(existingCity);
              const isPostcodeMatch = existingZip === prospectPostcode;

              return isSuburbMatch && isPostcodeMatch;
          });

          if (isDuplicate) {
             const existingLead = allMapData.find(l => {
                  const existingNameLower = l.companyName.toLowerCase().replace(/[^a-z0-9]/gi, '');
                  if (!existingNameLower.includes(coreName.toLowerCase().replace(/[^a-z0-9]/gi, ''))) return false;
                  
                  const existingCity = ((l as any).city || '').trim().toLowerCase();
                  const existingZip = ((l as any).zip || '').trim().toLowerCase();
                  
                   if (!existingCity || !existingZip) return false;

                   const isSuburbMatch = existingCity.includes(prospectSuburb) || prospectSuburb.includes(existingCity);
                   const isPostcodeMatch = existingZip === prospectPostcode;

                   return isSuburbMatch && isPostcodeMatch;
             });
             return { place: detailedPlace, existingLead: existingLead, classification: 'B2B', description: 'Existing lead/customer.' };
          }

          let description = 'No website to analyze.';
          if (detailedPlace.website) {
            try {
              const prospectResult = await invokeAiFlow('prospectWebsiteTool', {
                leadId: 'new-lead-prospecting',
                websiteUrl: detailedPlace.website,
              });
              description = prospectResult.companyDescription || 'AI analysis of website failed.';
            } catch (e) {
              console.error('Error prospecting website for description', e);
              description = 'AI analysis of website failed.';
            }
          }

          const b2cTypes = ['store', 'clothing_store', 'convenience_store', 'department_store', 'shoe_store', 'supermarket', 'bakery', 'cafe', 'restaurant'];
          const classification = detailedPlace.types?.some(type => b2cTypes.includes(type)) ? 'B2C' : 'B2B';
          
          return { place: detailedPlace, existingLead: undefined, classification, description };
        });

        const resolvedProspects = (await Promise.all(detailedProspectsPromises))
            .filter((p): p is ProspectWithLeadInfo => p !== null);

        setProspects(resolvedProspects);
        setIsSearchingNearby(false);

        if (resolvedProspects.length > 0) {
            setIsProspectsDialogOpen(true);
        } else {
            toast({ variant: "destructive", title: "Search Complete", description: "No new prospects found." });
        }
      } else {
        toast({ variant: "destructive", title: "Search Failed", description: "No new prospects found." });
        setIsSearchingNearby(false);
      }
    };
    
    if (useTextSearch) {
        const request: google.maps.places.TextSearchRequest = {
            query: keyword,
            region: 'AU',
        };
        placesService.textSearch(request, handleResults);
    } else {
        const request: google.maps.places.PlaceSearchRequest = {
            location,
            radius: 2000,
            keyword,
        };
        placesService.nearbySearch(request, handleResults);
    }
    
  }, [map, allMapData, getPlaceDetails, toast]);
  
    const handleBulkFindSimilar = useCallback(async (companyIds: string[]) => {
        if (companyIds.length === 0 || !map) return;

        setIsSearchingNearby(true);
        toast({ title: "Bulk Analysis Started...", description: `AI is analyzing ${companyIds.length} companies to find prospects.` });
        
        let allFoundProspects = new Map<string, ProspectWithLeadInfo>();
        let updatedCompanyIds: string[] = [];

        for (const companyId of companyIds) {
            const company = allMapData.find(c => c.id === companyId);
            if (!company) continue;

            let searchKeywords: string[] = [];
            if (company.websiteUrl) {
                try {
                    const prospectResult = await invokeAiFlow('prospectWebsiteTool', { leadId: company.id, websiteUrl: company.websiteUrl });
                    if (prospectResult.searchKeywords && prospectResult.searchKeywords.length > 0) {
                        searchKeywords = prospectResult.searchKeywords;
                    }
                } catch (e) {
                    console.warn(`AI keyword extraction failed for ${company.companyName}.`);
                }
            }

            if (searchKeywords.length === 0 && company.industryCategory) {
                searchKeywords = [company.industryCategory];
            }

            if (searchKeywords.length > 0 && company.latitude && company.longitude) {
                await new Promise<void>(resolve => {
                     const placesService = new window.google.maps.places.PlacesService(map);
                     const request: google.maps.places.PlaceSearchRequest = {
                         location: { lat: company.latitude!, lng: company.longitude! },
                         radius: 2000,
                         keyword: searchKeywords.join(' '),
                     };
                     placesService.nearbySearch(request, async (results: google.maps.places.PlaceResult[] | null, status: any) => {
                         if (status === google.maps.places.PlacesServiceStatus.OK && results) {
                              const prospectPromises = results.map(async (place: google.maps.places.PlaceResult) => {
                                 if (!place.place_id || allFoundProspects.has(place.place_id)) return null;
                                 const isDuplicate = allMapData.some(existing => existing.companyName.toLowerCase() === place.name?.toLowerCase());
                                 if (isDuplicate) return null;
                                 const detailedPlace = await getPlaceDetails(place.place_id);
                                 if (!detailedPlace) return null;
                                 return { place: detailedPlace, existingLead: undefined, classification: 'B2B', description: 'Bulk search result' } as ProspectWithLeadInfo;
                             });
                             const newProspects = (await Promise.all(prospectPromises)).filter((p): p is ProspectWithLeadInfo => p !== null);
                             newProspects.forEach(p => p && allFoundProspects.set(p.place.place_id!, p));
                         }
                         resolve();
                     });
                 });
            }
             await updateLeadDetails(company.id, company, { lastProspected: new Date().toISOString() });
             updatedCompanyIds.push(company.id);
        }
        
        setAllMapData(prev => prev.map(c => updatedCompanyIds.includes(c.id) ? { ...c, lastProspected: new Date().toISOString() } : c));
        
        const finalProspects = Array.from(allFoundProspects.values());
        setProspects(finalProspects);
        setIsSearchingNearby(false);

        if (finalProspects.length > 0) {
            setIsProspectsDialogOpen(true);
        } else {
            toast({ variant: "destructive", title: "Bulk Search Complete", description: "No new unique prospects found." });
        }
        setTableSelectedCompanyIds([]);
        setMapSelectedCompanyIds([]);
    }, [map, allMapData, getPlaceDetails, toast]);
  
  const handleFindSimilar = useCallback((group: MapLead[]) => {
    const selected = group[0];
    if (!selected) return;
    handleBulkFindSimilar([selected.id]);
    setSelectedGroup(null);
  }, [handleBulkFindSimilar]);

  const handleFindMultiSites = useCallback((group: MapLead[]) => {
    const selected = group[0];
    if (!selected) return;
    setSelectedDiscoverCompany(selected);
    setIsDiscoverDialogOpen(true);
    setSelectedGroup(null);
  }, []);

    const escapeCsvCell = (cellData: any) => {
        if (cellData === null || cellData === undefined) {
            return '';
        }
        const stringData = String(cellData);
        if (stringData.includes('"') || stringData.includes(',') || stringData.includes('\n')) {
            return `"${stringData.replace(/"/g, '""')}"`;
        }
        return stringData;
    };
    
  const handleExportProspects = () => {
    if (prospects.length === 0) {
      toast({ variant: 'destructive', title: 'No Data', description: 'There are no prospects to export.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Nearby Prospects CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Nearby Prospects CSV', `${prospects.length} prospects`);
      return;
    }

    const headers = ['Name', 'Address', 'Classification', 'Description', 'Website', 'Phone'];
    const rows = prospects.map(p => {
      return [
        escapeCsvCell(p.place.name),
        escapeCsvCell(p.place.vicinity),
        escapeCsvCell(p.classification),
        escapeCsvCell(p.description),
        escapeCsvCell(p.place.website),
        escapeCsvCell(p.place.formatted_phone_number),
      ];
    });

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute('download', `nearby_prospects_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
    const handleExportCompanies = () => {
    if (sortedCompanies.length === 0) {
      toast({ variant: 'destructive', title: 'No Data', description: 'There are no signed customers to export.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Signed Customers CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Signed Customers CSV', `${sortedCompanies.length} companies`);
      return;
    }

    const headers = ['ProspectPlus ID', 'Company Name', 'Franchisee', 'Address', 'Services', 'Last Invoice Date', 'Last Invoice Total', 'Last Invoice Status'];
    const rows = sortedCompanies.map(lead => {
      const inv = invoicesMap[lead.id];
      const servicesStr = ((lead as any).services || []).map((s: any) => typeof s === 'string' ? s : (s.name || s.service || '')).filter(Boolean).join('; ');
      return [
        escapeCsvCell((lead as any).prospectPlusId || (lead as any).customerEntityId || (lead as any).entityId || 'N/A'),
        escapeCsvCell(lead.companyName),
        escapeCsvCell(franchiseeLookup.resolveName(lead.franchisee, lead) || 'N/A'),
        escapeCsvCell(formatAddress(lead.address as Address)),
        escapeCsvCell(servicesStr || 'None'),
        escapeCsvCell(inv?.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString() : 'N/A'),
        escapeCsvCell(inv?.invoiceTotal != null ? `$${Number(inv.invoiceTotal).toFixed(2)}` : 'N/A'),
        escapeCsvCell(inv?.invoiceStatus || inv?.status || 'N/A'),
      ];
    });

    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute('download', `signed_customers_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportAllCompanies = () => {
    if (allCompaniesRaw.length === 0) {
      toast({ variant: 'destructive', title: 'No Data', description: 'There are no companies to export.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('All Companies CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('All Companies CSV', `${allCompaniesRaw.length} companies`);
      return;
    }

    const csvContent = buildCompaniesCsv(allCompaniesRaw, {
      franchiseeLookup,
      invoicesMap,
    });
    triggerCompaniesCsvDownload(
      csvContent,
      `all_companies_export_${new Date().toISOString().split('T')[0]}.csv`
    );
    toast({
      title: 'Export Successful',
      description: `Exported ${allCompaniesRaw.length} companies (all statuses) to CSV.`,
    });
  };


  const formatAddress = (address?: Address) => {
    if (!address) return 'N/A';
    return [address.street, address.city, address.state, address.zip].filter(Boolean).join(', ');
  }
  
  const onMarkerClick = useCallback((group: MapLead[]) => {
      if (isMultiSelectMode) {
        setMapSelectedCompanyIds(prev => {
            const groupIds = group.map(c => c.id);
            const allSelected = groupIds.every(id => prev.includes(id));
            if (allSelected) {
                return prev.filter(id => !groupIds.includes(id));
            } else {
                return [...new Set([...prev, ...groupIds])];
            }
        });
      } else {
        setSelectedGroup(group);
      }
  }, [isMultiSelectMode]);

  const onInfoWindowClose = useCallback(() => {
    setSelectedGroup(null);
  }, []);
  
  const handleAddLeadClick = async (place: google.maps.places.PlaceResult) => {
    if (!place.website) {
        openCreateLeadPage(place);
        return;
    }
    
    try {
        const prospectResult = await invokeAiFlow('prospectWebsiteTool', { leadId: 'new-lead-prospecting', websiteUrl: place.website });
        const hasEmail = prospectResult.contacts?.some((c: any) => c.email);
        const hasPhone = prospectResult.contacts?.some((c: any) => c.phone && c.phone !== 'N/A') || place.formatted_phone_number;

        const formattedContacts: Contact[] | undefined = prospectResult.contacts?.map((c: any) => ({
            id: c.id,
            name: c.name || '',
            title: c.title || '',
            email: c.email || '',
            phone: c.phone || '',
        }));

        if (hasEmail && hasPhone) {
            setProspectToCreate(place);
        } else {
            openCreateLeadPage(place, formattedContacts);
        }

    } catch (error) {
        console.error('Error during prospecting, redirecting to manual entry:', error);
        openCreateLeadPage(place);
    }
  };
  
    const openCreateLeadPage = (place: google.maps.places.PlaceResult, contacts?: Contact[]) => {
        const params = new URLSearchParams();
        if (place.name) params.set('companyName', place.name);
        if (place.website) params.set('websiteUrl', place.website);
        if (place.formatted_phone_number) params.set('phone', place.formatted_phone_number);
        
        if (place.address_components) {
            const get = (type: string) => place.address_components?.find(c => c.types.includes(type))?.long_name || '';
            const street_number = get('street_number');
            const route = get('route');
            params.set('street', `${street_number} ${route}`.trim());
            params.set('city', get('locality') || get('postal_town'));
            params.set('state', get('administrative_area_level_1'));
            params.set('zip', get('postal_code'));
        } else if (place.vicinity) {
            params.set('street', place.vicinity);
        }
        
        if (place.geometry?.location) {
            params.set('lat', place.geometry.location.lat().toString());
            params.set('lng', place.geometry.location.lng().toString());
        }

        const primaryContact = contacts?.[0];
        if (primaryContact?.email) {
            // Even if one is missing, we pass what we have. The form will require the rest.
        }

        window.open(`/leads/new?${params.toString()}`, '_blank');
        toast({ title: "Complete Lead Details", description: "Please fill in the missing email or phone number." });
    };


  const handleCreateLeadFromProspect = async () => {
    if (!prospectToCreate || !userProfile?.displayName) return;

    const place = prospectToCreate;
    if (!place.name || !place.vicinity || !place.geometry?.location) {
        toast({ variant: 'destructive', title: 'Error', description: 'Prospect is missing required information (name, address, location).' });
        return;
    }

    const placeId = place.place_id;
    if (!placeId) {
        toast({ variant: 'destructive', title: 'Error', description: 'Prospect is missing a Place ID.' });
        return;
    }

    const duplicateId = await checkForDuplicateLead(place.name, place.formatted_phone_number || '');
    if (duplicateId) {
        setDuplicateLeadId(duplicateId);
        setProspectToCreate(null);
        return;
    }

    setIsCreatingLead(true);
    setProspects(prev => prev.map(p => p.place.place_id === placeId ? { ...p, isAdding: true } : p));
    
    let leadCampaign = campaign;
    if (userProfile?.activeRole === 'Field Sales' || userProfile?.activeRole === 'Field Sales Admin') {
        leadCampaign = 'Door-to-Door';
    }
    if (!leadCampaign && (userProfile?.activeRole === 'user' || userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Lead Gen Admin')) {
         toast({ variant: 'destructive', title: 'Campaign Required', description: 'Please select a campaign for this lead.' });
         setIsCreatingLead(false);
         setProspects(prev => prev.map(p => p.place.place_id === placeId ? { ...p, isAdding: false } : p));
         return;
    }

    let primaryContact: Omit<Contact, 'id'> | null = null;
    if (place.website) {
        try {
            const hunterResult = await invokeAiFlow('prospectWebsiteTool', { leadId: 'new-lead-prospecting', websiteUrl: place.website });
            if (hunterResult.contacts && hunterResult.contacts.length > 0) {
                const firstContact = hunterResult.contacts[0];
                primaryContact = {
                    name: firstContact.name || 'Info',
                    title: firstContact.title || 'Primary Contact',
                    email: firstContact.email || '',
                    phone: firstContact.phone || place.formatted_phone_number || '',
                };
                toast({ title: 'Contact Found!', description: `Automatically found contact: ${primaryContact.name}.` });
            }
        } catch (error) { console.warn('AI prospecting for contact failed.', error); }
    }
    
    if (!primaryContact) {
        const websiteDomain = (place.website || '').replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0];
        primaryContact = {
            name: `Info ${place.name}`,
            title: 'Primary Contact',
            email: websiteDomain ? `info@${websiteDomain}` : '',
            phone: place.formatted_phone_number || '',
        };
    }
    const nameParts = primaryContact.name.split(' ');
    
    const addressData: Partial<Address> = { country: 'Australia' };
    if (place.address_components) {
        const get = (type: string, useShortName = false) => {
            const comp = place.address_components?.find(c => c.types.includes(type));
            return useShortName ? comp?.short_name : comp?.long_name;
        };
        addressData.city = get('locality') || get('postal_town') || '';
        addressData.state = get('administrative_area_level_1', true) || '';
        addressData.zip = get('postal_code') || '';
    }
    addressData.street = place.vicinity;

    const newLeadData = {
        companyName: place.name,
        websiteUrl: place.website || '',
        campaign: leadCampaign,
        address: {
            lat: place.geometry.location.lat(),
            lng: place.geometry.location.lng(),
            ...addressData,
        } as Address,
        contact: {
            firstName: nameParts[0] || 'Info',
            lastName: nameParts.slice(1).join(' ') || place.name,
            title: primaryContact.title,
            email: primaryContact.email,
            phone: primaryContact.phone,
        },
        initialNotes: initialNotes,
        dialerAssigned: userProfile.displayName,
        franchisee: userProfile.activeRole === 'Franchisee' ? userProfile.franchisee : undefined
    };

    try {
        const result = await createNewLead(newLeadData as any);
        if (result.success && result.leadId) {
            toast({ title: 'Lead Created', description: `${newLeadData.companyName} has been created successfully.` });
            
            const newMapLead: MapLead = {
              id: result.leadId!,
              companyName: newLeadData.companyName,
              status: 'New',
              address: newLeadData.address as Address,
              latitude: newLeadData.address.lat,
              longitude: newLeadData.address.lng,
              dialerAssigned: undefined,
              customerPhone: newLeadData.contact.phone,
              franchisee: newLeadData.franchisee,
              isCompany: false,
            };
            setAllMapData(prev => [...prev, newMapLead]);
            setProspects(prev => prev.map(p => p.place.place_id === placeId
                ? { ...p, isAdding: false, existingLead: newMapLead }
                : p
            ));
        } else {
            toast({
                variant: 'destructive',
                title: 'Creation Failed',
                description: result.message || 'Failed to create lead.',
            });
            setProspects(prev => prev.map(p => p.place.place_id === placeId ? { ...p, isAdding: false } : p));
        }
    } catch (error: any) {
        toast({ variant: 'destructive', title: 'Error', description: error.message || 'An unexpected error occurred.' });
        setProspects(prev => prev.map(p => p.place.place_id === placeId ? { ...p, isAdding: false } : p));
    } finally {
        setIsCreatingLead(false);
        setProspectToCreate(null);
        setInitialNotes('');
        setCampaign('');
    }
  };
  
  const handleSelectAllTable = (checked: boolean) => {
    setTableSelectedCompanyIds(checked ? paginatedCompanies.map(c => c.id) : []);
  };
  
  const handleSelectTableCompany = (companyId: string, checked: boolean) => {
    setTableSelectedCompanyIds(prev => 
      checked ? [...prev, companyId] : prev.filter(id => id !== companyId)
    );
  };
  
  const isToday = (dateString: string) => {
    const date = new Date(dateString);
    const today = new Date();
    return date.getDate() === today.getDate() &&
           date.getMonth() === today.getMonth() &&
           date.getFullYear() === today.getFullYear();
  };
  
    const onDrawingComplete = (overlay: google.maps.Circle | google.maps.Rectangle | google.maps.Polygon) => {
        const companiesInShape = filteredCompanies.filter(company => {
            if (company.latitude && company.longitude) {
                const companyLatLng = new window.google.maps.LatLng(company.latitude, company.longitude);
                if ((overlay as any).get('radius')) { // Circle
                    return google.maps.geometry.spherical.computeDistanceBetween(
                        (overlay as google.maps.Circle).getCenter()!, 
                        companyLatLng
                    ) <= (overlay as google.maps.Circle).getRadius();
                } else if ((overlay as any).get('bounds')) { // Rectangle
                    return (overlay as google.maps.Rectangle).getBounds()!.contains(companyLatLng);
                } else { // Polygon
                    return google.maps.geometry.poly.containsLocation(companyLatLng, overlay as google.maps.Polygon);
                }
            }
            return false;
        });

        setMapSelectedCompanyIds(prev => [...new Set([...prev, ...companiesInShape.map(c => c.id)])]);
        
        toast({
          title: `${companiesInShape.length} Companies Added to Selection`,
          description: "You can continue to select more areas or individual pins.",
        });
        
        (overlay as any).setMap(null);
        setDrawingMode(null);
        setIsDrawing(false);
    };

    const startDrawing = (mode: google.maps.drawing.OverlayType) => {
        setIsDrawing(true);
        setDrawingMode(mode);
        toast({
            title: "Drawing Mode Activated",
            description: `Draw a ${mode.toLowerCase()} on the map to select companies. Press Esc or click Cancel to exit.`,
        });
    };

    const cancelDrawing = () => {
        setIsDrawing(false);
        setDrawingMode(null);
        if (drawingManagerRef.current) {
            drawingManagerRef.current.setDrawingMode(null);
        }
        toast({ title: "Drawing Mode Canceled" });
    };

  if (loading || authLoading || loadingPermissions) {
    return <FullScreenLoader message="Loading Signed Customers..." />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view this page. Please contact Ankith Ravindran if you need access.</p>
      </div>
    );
  }
  
  const hasActiveFilters = filters.companyName !== '' || filters.franchisee.length > 0 || filters.prospectedStatus !== 'all' || !!filters.prospectedDate || (geoSearchInputNodeRef.current && geoSearchInputNodeRef.current.value !== '');

  return (
    <>
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Signed Customers"
        description="A list of all your won accounts."
      />

       <Collapsible>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Filter className="h-5 w-5" />
                <span>Filters</span>
              </CardTitle>
               <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm">
                      <SlidersHorizontal className="h-4 w-4" />
                      <span className="ml-2">Toggle Filters</span>
                  </Button>
              </CollapsibleTrigger>
            </CardHeader>
            <CollapsibleContent>
                <CardContent className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end">
                    <div className="space-y-2">
                        <Label htmlFor="companyName">Company Name / Prospect+ ID</Label>
                        <Input id="companyName" placeholder="Search by name, Prospect+ ID, or Customer ID..." value={filters.companyName} onChange={(e) => handleFilterChange('companyName', e.target.value)} />
                    </div>
                    {!isFranchisee && (
                      <div className="space-y-2">
                          <Label htmlFor="franchisee">Franchisee</Label>
                           <MultiSelectCombobox
                              options={uniqueFranchisees}
                              selected={filters.franchisee}
                              onSelectedChange={(selected) => handleFilterChange('franchisee', selected)}
                              placeholder="Select franchisees..."
                          />
                      </div>
                    )}
                     <div className="space-y-2">
                        <Label htmlFor="prospected-status">Prospected Status</Label>
                        <Select value={filters.prospectedStatus} onValueChange={(value) => handleFilterChange('prospectedStatus', value)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All</SelectItem>
                                <SelectItem value="prospected">Prospected</SelectItem>
                                <SelectItem value="not-prospected">Not Prospected</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="prospected-date">Prospected Date</Label>
                         <Popover>
                            <PopoverTrigger asChild>
                              <Button id="prospected-date" variant={"outline"} className="w-full justify-start text-left font-normal">
                                <CalendarIcon className="mr-2 h-4 w-4" />
                                {filters.prospectedDate?.from ? (filters.prospectedDate.to ? <>{format(filters.prospectedDate.from, "LLL dd, y")} - {format(filters.prospectedDate.to, "LLL dd, y")}</> : format(filters.prospectedDate.from, "LLL dd, y")) : <span>Pick a date range</span>}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 align-start">
                              <Calendar mode="range" selected={filters.prospectedDate} onSelect={(range) => handleFilterChange('prospectedDate', range)} />
                            </PopoverContent>
                        </Popover>
                    </div>
                     {hasActiveFilters && (
                        <div className="space-y-2 col-start-1">
                            <Button variant="ghost" onClick={clearFilters}>
                                <X className="mr-2 h-4 w-4" /> Clear Filters
                            </Button>
                        </div>
                    )}
                </CardContent>
            </CollapsibleContent>
          </Card>
      </Collapsible>
      
      <Card>
        <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2"><MapIcon className="h-5 w-5" />Customer Map</CardTitle>
                <CardDescription>Visual representation of your signed customers.</CardDescription>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                 <div className="flex-1 min-w-[200px] max-w-xs">
                     <Input
                        id="geo-search"
                        ref={geoSearchInputRef}
                        placeholder="Go to location..."
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                          }
                        }}
                     />
                 </div>
                 <Button onClick={() => setIsMultiSelectMode(!isMultiSelectMode)} variant={isMultiSelectMode ? 'secondary' : 'outline'} size="sm">
                    <MousePointerClick className="mr-2 h-4 w-4" />
                    {isMultiSelectMode ? 'Exit Select Mode' : 'Select on Map'}
                 </Button>
                 <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" disabled={isDrawing}>
                            <PenSquare className="mr-2 h-4 w-4" />
                            Draw to Select
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <DropdownMenuItem onClick={() => startDrawing(google.maps.drawing.OverlayType.CIRCLE)}><CircleDot className="mr-2 h-4 w-4" />Circle</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => startDrawing(google.maps.drawing.OverlayType.RECTANGLE)}><RectangleHorizontal className="mr-2 h-4 w-4" />Rectangle</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => startDrawing(google.maps.drawing.OverlayType.POLYGON)}><Spline className="mr-2 h-4 w-4" />Polygon</DropdownMenuItem>
                    </DropdownMenuContent>
                 </DropdownMenu>
                 {isDrawing && (<Button onClick={cancelDrawing} variant="destructive" size="sm"><X className="mr-2 h-4 w-4" />Cancel Draw</Button>)}
                 {mapSelectedCompanyIds.length > 0 && (
                     <Button size="sm" onClick={() => handleBulkFindSimilar(mapSelectedCompanyIds)} disabled={isSearchingNearby}>
                        {isSearchingNearby ? <Loader /> : <><Sparkles className="mr-2 h-4 w-4" /><span>AI Find Similar for Selected ({mapSelectedCompanyIds.length})</span></>}
                     </Button>
                 )}
              </div>
            </div>
        </CardHeader>
        <CardContent>
            <div style={{ height: '500px', width: '100%' }}>
                {isLoaded ? (
                    <GoogleMap
                        mapContainerStyle={containerStyle}
                        center={center}
                        zoom={4}
                        onLoad={setMap}
                        onClick={() => setSelectedGroup(null)}
                    >
                        {isDrawing && (
                            <DrawingManagerF
                                onLoad={(dm) => (drawingManagerRef.current = dm)}
                                onCircleComplete={(c) => onDrawingComplete(c)}
                                onRectangleComplete={(r) => onDrawingComplete(r)}
                                onPolygonComplete={(p) => onDrawingComplete(p)}
                                drawingMode={drawingMode}
                                options={{
                                    drawingControl: false,
                                    circleOptions: { fillColor: '#8884d8', fillOpacity: 0.2, strokeColor: '#8884d8', strokeWeight: 2, clickable: false, editable: false, zIndex: 1, },
                                    rectangleOptions: { fillColor: '#8884d8', fillOpacity: 0.2, strokeColor: '#8884d8', strokeWeight: 2, clickable: false, editable: false, zIndex: 1, },
                                    polygonOptions: { fillColor: '#8884d8', fillOpacity: 0.2, strokeColor: '#8884d8', strokeWeight: 2, clickable: false, editable: false, zIndex: 1, },
                                }}
                            />
                        )}
                        {groupedMapCompanies.map((group, idx) => (
                            <MarkerF
                                key={`group-${idx}-${group[0].id}`}
                                position={{ lat: Number(group[0].latitude!), lng: Number(group[0].longitude!) }}
                                onClick={() => onMarkerClick(group)}
                                label={group.length > 1 ? { text: group.length.toString(), color: 'white', fontWeight: 'bold' } : undefined}
                                icon={{
                                    url: isMultiSelectMode && group.some(c => mapSelectedCompanyIds.includes(c.id))
                                        ? 'http://maps.google.com/mapfiles/ms/icons/purple-dot.png'
                                        : 'http://maps.google.com/mapfiles/ms/icons/green-dot.png',
                                }}
                            />
                        ))}

                        {selectedGroup && (
                            <InfoWindowF
                                position={{ lat: Number(selectedGroup[0].latitude!), lng: Number(selectedGroup[0].longitude!) }}
                                onCloseClick={onInfoWindowClose}
                            >
                                <div className="p-2 max-w-md">
                                    {selectedGroup.length === 1 ? (
                                        <div className="space-y-2">
                                            <h3 className="font-bold text-lg">{selectedGroup[0].companyName}</h3>
                                            {selectedGroup[0].lastProspected && (
                                                <div className="flex items-center gap-2 text-xs text-muted-foreground p-2 bg-secondary rounded-md">
                                                    <Sparkles className="h-4 w-4 text-amber-500" />
                                                    <span>Last prospected: {new Date(selectedGroup[0].lastProspected).toLocaleDateString()}</span>
                                                </div>
                                            )}
                                            <p className="text-sm text-muted-foreground">{formatAddress(selectedGroup[0].address as Address)}</p>
                                            <div className="flex flex-col gap-2">
                                                <Button size="sm" onClick={() => window.open(`/companies/${selectedGroup[0].id}`, '_blank')}>
                                                    <ExternalLink className="mr-2 h-4 w-4" /> View Profile
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={() => handleFindNearbyLeads(selectedGroup)}>
                                                    <Search className="mr-2 h-4 w-4" /> Nearby Leads
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={() => handleFindSimilar(selectedGroup)} disabled={isSearchingNearby || !!(selectedGroup[0].lastProspected && isToday(selectedGroup[0].lastProspected))}>
                                                    {isSearchingNearby ? <Loader /> : <Sparkles className="mr-2 h-4 w-4" />}
                                                    {isSearchingNearby ? 'Searching...' : 'AI Find Similar'}
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={() => handleFindMultiSites(selectedGroup)}>
                                                    <Building className="mr-2 h-4 w-4" /> Find Multi-sites
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            <h3 className="font-bold border-b pb-2">{selectedGroup.length} Records at this Location</h3>
                                            <ScrollArea className="h-64">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead>Company</TableHead>
                                                            <TableHead className="text-right">Action</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {selectedGroup.map((lead) => (
                                                            <TableRow key={lead.id}>
                                                                <TableCell className="font-medium p-2 text-xs">
                                                                    {lead.companyName}
                                                                </TableCell>
                                                                <TableCell className="text-right p-2">
                                                                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => window.open(`/companies/${lead.id}`, '_blank')}>
                                                                        View
                                                                    </Button>
                                                                </TableCell>
                                                            </TableRow>
                                                        ))}
                                                    </TableBody>
                                                </Table>
                                            </ScrollArea>
                                        </div>
                                    )}
                                </div>
                            </InfoWindowF>
                        )}
                    </GoogleMap>
                ) : loadError ? (
                  <div className="flex h-full items-center justify-center text-destructive">Error loading map.</div>
                ) : (
                  <div className="flex h-full items-center justify-center"><Loader /></div>
                )}
            </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
                <CardTitle className="flex items-center gap-2">
                  <Star className="h-5 w-5" />
                  <span>All Signed Customers</span>
                </CardTitle>
                <Badge variant="secondary">{sortedCompanies.length} customer(s)</Badge>
            </div>
            <div className="flex items-center gap-2">
                 {canCreateParent && (
                    <Button
                      size="sm"
                      onClick={() => setIsCreateParentDialogOpen(true)}
                      className="bg-[#1A3D33] hover:bg-[#143028] text-white"
                    >
                      <PlusCircle className="mr-2 h-4 w-4" />
                      Create Parent Company
                    </Button>
                 )}
                 {tableSelectedCompanyIds.length > 0 && (
                    <Button size="sm" onClick={() => handleBulkFindSimilar(tableSelectedCompanyIds)} disabled={isSearchingNearby}>
                        {isSearchingNearby ? <Loader /> : <><Sparkles className="mr-2 h-4 w-4" /><span>AI Find Similar for Selected ({tableSelectedCompanyIds.length})</span></>}
                     </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" disabled={sortedCompanies.length === 0 && allCompaniesRaw.length === 0}>
                      <Download className="mr-2 h-4 w-4" />
                      Export
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={handleExportCompanies}
                      disabled={sortedCompanies.length === 0}
                      className="cursor-pointer"
                    >
                      Export Signed Customers ({sortedCompanies.length})
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={handleExportAllCompanies}
                      disabled={allCompaniesRaw.length === 0}
                      className="cursor-pointer"
                    >
                      Export All Companies - All Statuses ({allCompaniesRaw.length})
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                   <TableHead>
                     <Checkbox
                        checked={paginatedCompanies.length > 0 && tableSelectedCompanyIds.length === paginatedCompanies.length}
                        onCheckedChange={handleSelectAllTable}
                      />
                  </TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('prospectPlusId')} className="group -ml-4">ProspectPlus ID{getSortIndicator('prospectPlusId')}</Button></TableHead>
                  <TableHead className="max-w-xs"><Button variant="ghost" onClick={() => requestSort('companyName')} className="group -ml-4">Company Name{getSortIndicator('companyName')}</Button></TableHead>
                  <TableHead><Button variant="ghost" onClick={() => requestSort('franchisee')} className="group -ml-4">Franchisee{getSortIndicator('franchisee')}</Button></TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Services</TableHead>
                  <TableHead>Last Invoice</TableHead>
                  {!isFranchisee && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={isFranchisee ? 7 : 8} className="text-center"><Loader /></TableCell>
                  </TableRow>
                ) : paginatedCompanies.length > 0 ? (
                  paginatedCompanies.map((lead) => (
                    <TableRow key={lead.id} data-state={tableSelectedCompanyIds.includes(lead.id) && "selected"}>
                      <TableCell>
                        <Checkbox
                          checked={tableSelectedCompanyIds.includes(lead.id)}
                          onCheckedChange={(checked) => handleSelectTableCompany(lead.id, !!checked)}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{(lead as any).prospectPlusId || (lead as any).customerEntityId || (lead as any).entityId || 'N/A'}</TableCell>
                      <TableCell className="max-w-xs">
                         <Button variant="link" className="p-0 h-auto flex items-start gap-2 text-left whitespace-normal" onClick={() => window.open(`/companies/${lead.id}`, '_blank')}>
                            <Building className="h-4 w-4 mt-1 shrink-0" />
                            <span>{lead.companyName}</span>
                        </Button>
                      </TableCell>
                      <TableCell>
                        {franchiseeLookup.resolveName(lead.franchisee, lead) || 'N/A'}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                            <MapPin className="h-4 w-4 text-muted-foreground" />
                            <span>{formatAddress(lead.address as Address)}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {renderServicesCell((lead as any).services)}
                      </TableCell>
                      <TableCell>
                        {renderLastInvoiceCell(lead.id, lead.companyName)}
                      </TableCell>
                      {!isFranchisee && (
                       <TableCell className="text-right">
                         <DropdownMenu>
                           <DropdownMenuTrigger asChild>
                             <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                               <span className="sr-only">Open menu</span>
                               <MoreHorizontal className="h-4 w-4" />
                             </Button>
                           </DropdownMenuTrigger>
                           <DropdownMenuContent align="end">
                             <DropdownMenuItem onClick={() => window.open(`/companies/${lead.id}`, '_blank')}>
                               <Building className="mr-2 h-4 w-4" /> View Profile
                             </DropdownMenuItem>
                             <DropdownMenuItem onClick={() => {
                               setSelectedDiscoverCompany(lead);
                               setIsDiscoverDialogOpen(true);
                             }}>
                               <Search className="mr-2 h-4 w-4 text-blue-600" /> Discover Multi-sites
                             </DropdownMenuItem>
                             <DropdownMenuItem onClick={() => {
                                setSelectedMultiSiteCompany(lead);
                               setSelectedPlaceForChildLead(null);
                               setIsMultiSiteDialogOpen(true);
                             }}>
                               <Building className="mr-2 h-4 w-4 text-purple-600" /> Enter Multi-site Lead
                             </DropdownMenuItem>
                             {invoicesMap[lead.id] && (
                                <DropdownMenuItem onClick={() => {
                                  setSelectedInvoiceForModal({ invoice: invoicesMap[lead.id]!, companyName: lead.companyName });
                                  setIsInvoiceModalOpen(true);
                                }}>
                                  <FileText className="mr-2 h-4 w-4 text-primary" /> View Last Invoice
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => {
                                setSelectedOnboardingLead(lead as unknown as Lead);
                                setIsOnboardingDialogOpen(true);
                              }}>
                                <CalendarCheck className="mr-2 h-4 w-4 text-primary" /> Organise Onboarding
                              </DropdownMenuItem>
                              {lead.bucket !== 'lpo_network' && (
                                <DropdownMenuItem 
                                  className="text-amber-700 focus:text-amber-800"
                                  onClick={() => {
                                    setSelectedCancelLead(lead as unknown as Lead);
                                    setCancelMode('request');
                                    setIsCancelDialogOpen(true);
                                  }}
                                >
                                  <FileX className="mr-2 h-4 w-4 text-amber-600" />
                                  Request Cancellation
                                </DropdownMenuItem>
                              )}
                              {isAdmin && (
                                <DropdownMenuItem 
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => {
                                    setSelectedCancelLead(lead as unknown as Lead);
                                    setCancelMode('cancel');
                                    setIsCancelDialogOpen(true);
                                  }}
                                >
                                  <FileX className="mr-2 h-4 w-4 text-destructive" />
                                  Cancel Customer Directly
                                </DropdownMenuItem>
                              )}
                           </DropdownMenuContent>
                         </DropdownMenu>
                       </TableCell>
                      )}
                     </TableRow>
                   ))
                 ) : (
                   <TableRow>
                        <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                          No signed customers found.
                      </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
         <CardFooter className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              {tableSelectedCompanyIds.length} of {sortedCompanies.length} row(s) selected.
            </div>
            <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                    <p className="text-sm">Rows per page</p>
                     <Select
                        value={`${companiesPerPage}`}
                        onValueChange={(value) => {
                            setCompaniesPerPage(Number(value));
                            setCurrentPage(1);
                        }}
                    >
                        <SelectTrigger className="h-8 w-[70px]">
                            <SelectValue placeholder={`${companiesPerPage}`} />
                        </SelectTrigger>
                        <SelectContent>
                            {[100, 250, 500].map(size => (
                                <SelectItem key={size} value={`${size}`}>{size}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="text-sm font-medium">Page {currentPage} of {totalPages}</div>
                 <div className="flex gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(prev => prev - 1)}
                        disabled={currentPage === 1}
                    >
                        Previous
                    </Button>
                     <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(prev => prev + 1)}
                        disabled={currentPage === totalPages}
                    >
                        Next
                    </Button>
                 </div>
            </div>
        </CardFooter>
      </Card>
    </div>
        <Dialog open={isProspectsDialogOpen} onOpenChange={setIsProspectsDialogOpen}>
            <DialogContent className="w-[95vw] md:w-full max-w-4xl">
                <DialogHeader>
                    <DialogTitle>Nearby Prospects</DialogTitle>
                    <DialogDescription>
                        Found {prospects.length} potential leads.
                    </DialogDescription>
                </DialogHeader>
                <ScrollArea className="max-h-[60vh] -mx-6 px-6">
                    <div className="md:hidden space-y-4">
                        {prospects.map(prospectInfo => (
                            <Card key={prospectInfo.place.place_id} className="p-4">
                                <div className="font-medium pr-2">{prospectInfo.place.name}</div>
                                <div className="text-sm text-muted-foreground mt-1">
                                    {prospectInfo.place.vicinity}
                                </div>
                                {prospectInfo.description && (
                                    <div>
                                    <p className="text-sm my-2 text-muted-foreground line-clamp-2">
                                        {prospectInfo.description}
                                    </p>
                                    <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setViewingDescription(prospectInfo.description || null)}>Read More</Button>
                                    </div>
                                )}
                                <div className="flex justify-between items-center mt-2">
                                    <Badge variant={prospectInfo.classification === 'B2B' ? 'default' : 'secondary'}>
                                        {prospectInfo.classification}
                                    </Badge>
                                    {prospectInfo.existingLead ? (
                                        <Button size="sm" variant="outline" onClick={() => window.open(prospectInfo.existingLead!.isCompany ? `/companies/${prospectInfo.existingLead!.id}` : `/leads/${prospectInfo.existingLead!.id}`, '_blank')}>
                                            <Eye className="mr-2 h-4 w-4" /> View
                                        </Button>
                                    ) : (
                                        <Button size="sm" onClick={() => handleAddLeadClick(prospectInfo.place)} disabled={prospectInfo.isAdding}>
                                            {prospectInfo.isAdding ? <Loader /> : <PlusCircle className="mr-2 h-4 w-4" />}
                                            Add
                                        </Button>
                                    )}
                                </div>
                                 {prospectInfo.place.website && (
                                    <Button asChild variant="outline" size="sm" className="mt-2 w-full">
                                        <a href={prospectInfo.place.website} target="_blank" rel="noopener noreferrer">
                                            <Globe className="mr-2 h-4 w-4" />
                                            Visit Website
                                        </a>
                                    </Button>
                                )}
                            </Card>
                        ))}
                    </div>
                    <div className="hidden md:block">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Company</TableHead>
                                    <TableHead>Description</TableHead>
                                    <TableHead>Address</TableHead>
                                    <TableHead>Type</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {prospects.map(prospectInfo => (
                                    <TableRow key={prospectInfo.place.place_id}>
                                        <TableCell>
                                            <div className="font-medium">{prospectInfo.place.name}</div>
                                             {prospectInfo.place.website && (
                                                <Button asChild variant="link" size="sm" className="p-0 h-auto">
                                                    <a href={prospectInfo.place.website} target="_blank" rel="noopener noreferrer" className="text-xs flex items-center gap-1">
                                                        <Globe className="h-3 w-3" />
                                                        Website
                                                    </a>
                                                </Button>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                                <div className="flex flex-col items-start max-w-xs">
                                                    <p className="text-sm text-muted-foreground line-clamp-2">
                                                        {prospectInfo.description}
                                                    </p>
                                                    <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setViewingDescription(prospectInfo.description || null)}>Read More</Button>
                                                </div>
                                        </TableCell>
                                        <TableCell>{prospectInfo.place.vicinity}</TableCell>
                                        <TableCell><Badge variant={prospectInfo.classification === 'B2B' ? 'default' : 'secondary'}>{prospectInfo.classification}</Badge></TableCell>
                                        <TableCell className="text-right">
                                            {prospectInfo.existingLead ? (
                                                <Button size="sm" variant="outline" onClick={() => window.open(prospectInfo.existingLead!.isCompany ? `/companies/${prospectInfo.existingLead!.id}` : `/leads/${prospectInfo.existingLead!.id}`, '_blank')}>
                                                    <Eye className="mr-2 h-4 w-4" />
                                                    View
                                                </Button>
                                            ) : (
                                                <Button size="sm" onClick={() => setProspectToCreate(prospectInfo.place)} disabled={prospectInfo.isAdding}>
                                                    {prospectInfo.isAdding ? <Loader /> : <PlusCircle className="mr-2 h-4 w-4"/>}
                                                    {prospectInfo.isAdding ? 'Adding...' : 'Add Lead'}
                                                </Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </ScrollArea>
                 <DialogFooter>
                    <Button onClick={handleExportProspects} variant="outline" disabled={prospects.length === 0}>
                        <Download className="mr-2 h-4 w-4" />
                        Export Prospects
                    </Button>
                    <Button variant="outline" onClick={() => setIsProspectsDialogOpen(false)}>Close</Button>
                 </DialogFooter>
            </DialogContent>
        </Dialog>
         <Dialog open={!!duplicateLeadId} onOpenChange={() => setDuplicateLeadId(null)}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Duplicate Lead Found</DialogTitle>
                    <DialogDescription>
                        A lead with this name or phone number already exists in the system.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setDuplicateLeadId(null)}>Cancel</Button>
                    <Button onClick={() => { window.open(`/leads/${duplicateLeadId}`, '_blank'); setDuplicateLeadId(null); }}>
                        View Existing Lead
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
         <Dialog open={!!viewingDescription} onOpenChange={() => setViewingDescription(null)}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>AI Company Description</DialogTitle>
                </DialogHeader>
                <ScrollArea className="max-h-[60vh] text-sm text-muted-foreground">
                    {viewingDescription}
                </ScrollArea>
            </DialogContent>
        </Dialog>
        <Dialog open={!!prospectToCreate} onOpenChange={(open) => !open && setProspectToCreate(null)}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Add New Lead</DialogTitle>
                    <DialogDescription>Confirm details for {prospectToCreate?.name}.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    {(userProfile?.activeRole === 'user' || userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Lead Gen Admin') && (
                        <div className="space-y-2">
                            <Label htmlFor="campaign-select">Campaign *</Label>
                            <Select value={campaign} onValueChange={setCampaign}>
                                <SelectTrigger id="campaign-select">
                                    <SelectValue placeholder="Select a campaign" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Outbound">Outbound</SelectItem>
                                    <SelectItem value="Door-to-Door">Door-to-Door</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                     <div className="space-y-2">
                        <Label htmlFor="initial-notes">Initial Notes (Optional)</Label>
                        <Textarea id="initial-notes" placeholder="e.g., Found via AI prospect search for cafes." value={initialNotes} onChange={(e) => setInitialNotes(e.target.value)} />
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setProspectToCreate(null)}>Cancel</Button>
                    <Button onClick={handleCreateLeadFromProspect} disabled={isCreatingLead || ((userProfile?.activeRole === 'user' || userProfile?.activeRole === 'admin' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Lead Gen Admin') && !campaign)}>
                        {isCreatingLead ? <Loader /> : 'Confirm & Create Lead'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <CancelCustomerDialog
          isOpen={isCancelDialogOpen}
          onOpenChange={setIsCancelDialogOpen}
          lead={selectedCancelLead}
          mode={cancelMode}
          onSuccess={(updates) => {
            if (selectedCancelLead && updates?.status === 'Lost Customer') {
              setAllMapData((prev) => prev.filter((item) => item.id !== selectedCancelLead.id));
            }
          }}
        />

        <OrganiseOnboardingDialog
          open={isOnboardingDialogOpen}
          onOpenChange={setIsOnboardingDialogOpen}
          lead={selectedOnboardingLead}
          onSuccess={() => {
            toast({ title: 'Success', description: 'Onboarding request submitted successfully.' });
          }}
        />
        <InvoiceDetailsDialog
          isOpen={isInvoiceModalOpen}
          onOpenChange={setIsInvoiceModalOpen}
          invoice={selectedInvoiceForModal?.invoice || null}
          companyName={selectedInvoiceForModal?.companyName}
          companyAbn={(selectedInvoiceForModal as any)?.lead?.abn || (selectedInvoiceForModal as any)?.abn}
        />
        <EnterMultiSiteLeadDialog
          isOpen={isMultiSiteDialogOpen}
          onOpenChange={(open) => {
            setIsMultiSiteDialogOpen(open);
            if (!open) setSelectedPlaceForChildLead(null);
          }}
          parentCompany={selectedMultiSiteCompany}
          initialPlace={selectedPlaceForChildLead}
        />
        <DiscoverMultiSitesDialog
          isOpen={isDiscoverDialogOpen}
          onOpenChange={setIsDiscoverDialogOpen}
          parentCompany={selectedDiscoverCompany}
          allSystemRecords={allMapData}
          map={map}
          onLocationsUpdated={fetchData}
        />
        <ExportRequestDialog {...exportAccess.dialogProps} />
        <CreateParentCompanyDialog
          open={isCreateParentDialogOpen}
          onOpenChange={setIsCreateParentDialogOpen}
          onCreated={() => {
            fetchData();
          }}
        />
    </>
  )
}
