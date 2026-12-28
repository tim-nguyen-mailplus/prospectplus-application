'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  MapPin,
  Plus,
  Search,
  Download,
  RefreshCw,
  Upload,
  Edit,
  Trash2,
  AlertCircle,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Map as MapIcon,
  Tag,
  LayoutGrid,
  Table as TableIcon,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { MultiSelectCombobox, Option as MultiSelectOption } from '@/components/ui/multi-select-combobox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { FullScreenLoader } from '@/components/ui/loader';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { collection, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { cn } from '@/lib/utils';
import { parseAndEnrichLodgementPoints } from '@/lib/lodgement-helpers';
import { PartnerLocationsMap, getPartnerTypeColor } from './partner-locations-map';

export interface PartnerLocationRecord {
  id: string;
  internalId: string;
  name: string;
  address1?: string;
  address2?: string;
  state: string;
  suburb: string;
  postCode: string;
  phone?: string;
  siteAccessCode?: string;
  locationType: string;
  latitude?: number | null;
  longitude?: number | null;
  lodgingZees?: { id: string; name: string }[];
  updatedAt?: string;
  createdAt?: string;
}

type SortField = 'internalId' | 'name' | 'locationType' | 'suburb' | 'zeeCount';
type SortDirection = 'asc' | 'desc';
type ViewMode = 'both' | 'table' | 'map';

const AUSTRALIAN_STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];
const COMMON_LOCATION_TYPES = ['AusPost', 'Bank', 'Depot', 'Hub', 'LPO', 'Toll', 'Other'];
const PAGE_SIZE_OPTIONS = [25, 50, 100];
const QUICK_TYPE_PILL_LIMIT = 5; // Top 5 primary types as quick-toggle pills; all types available in MultiSelectCombobox

function parseOptionalCoord(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function PartnerLocationsClient() {
  const { isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('franchisee_operations_directory', 'Partner Locations');

  const [locations, setLocations] = useState<PartnerLocationRecord[]>([]);
  const [franchiseesList, setFranchiseesList] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('both');

  // Sorting & Pagination
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  // Search, Type, State & Franchisee Multi-Select Filters (staged)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    stateFilters: string[];
    typeFilters: string[];
    franchiseeFilters: string[];
  }>({
    searchQuery: '',
    stateFilters: [],
    typeFilters: [],
    franchiseeFilters: [],
  });

  // Create / Edit Dialog state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingLocation, setEditingLocation] = useState<PartnerLocationRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [formData, setFormData] = useState({
    internalId: '',
    name: '',
    locationType: 'AusPost',
    customLocationType: '',
    address1: '',
    address2: '',
    suburb: '',
    state: 'NSW',
    postCode: '',
    phone: '',
    siteAccessCode: '',
    latitude: '',
    longitude: '',
  });

  // Lodging Zees Pop-up Dialog state
  const [zeesModalLocation, setZeesModalLocation] = useState<PartnerLocationRecord | null>(null);
  const [zeesModalSearch, setZeesModalSearch] = useState<string>('');

  // Delete Dialog state
  const [deleteTarget, setDeleteTarget] = useState<PartnerLocationRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Fetch Partner Locations & Franchisees from Firestore
  const fetchLocations = useCallback(
    async (showToast = false) => {
      try {
        setRefreshing(true);
        const [snap, franSnap] = await Promise.all([
          getDocs(collection(firestore, 'partner_locations')),
          getDocs(collection(firestore, 'franchisees')),
        ]);

        const locs: PartnerLocationRecord[] = [];
        const locByIdMap = new Map<string, PartnerLocationRecord>();

        snap.forEach((docSnap) => {
          const data = docSnap.data();
          const docId = docSnap.id;
          const record: PartnerLocationRecord = {
            id: docId,
            internalId: data.internalId || docId,
            name: data.name || '',
            address1: data.address1 || '',
            address2: data.address2 || '',
            state: data.state || '',
            suburb: data.suburb || '',
            postCode: data.postCode || data.postcode || '',
            phone: data.phone || '',
            siteAccessCode: data.siteAccessCode || data.site_access_code || '',
            locationType: data.locationType || data.location_type || 'AusPost',
            latitude: parseOptionalCoord(data.latitude ?? data.lat ?? data.alat),
            longitude: parseOptionalCoord(data.longitude ?? data.lng ?? data.long ?? data.alon),
            lodgingZees: [],
            updatedAt: data.updatedAt || '',
            createdAt: data.createdAt || '',
          };
          locs.push(record);
          locByIdMap.set(docId.toLowerCase(), record);
          if (record.internalId) {
            locByIdMap.set(String(record.internalId).toLowerCase(), record);
          }
        });

        // Map franchisees ("zees") lodging at each partner location
        const zeesByLocId = new Map<string, Map<string, { id: string; name: string }>>();
        const allFranchisees: { id: string; name: string }[] = [];

        const linkZeeToLocation = (locId: string | undefined, zee: { id: string; name: string }) => {
          if (!locId) return;
          const matched = locByIdMap.get(String(locId).trim().toLowerCase());
          if (!matched) return;
          if (!zeesByLocId.has(matched.id)) {
            zeesByLocId.set(matched.id, new Map());
          }
          zeesByLocId.get(matched.id)!.set(zee.id, zee);
        };

        franSnap.forEach((fDoc) => {
          const fData = fDoc.data();
          const zeeId = String(fData.internalId || fDoc.id);
          const zeeName = String(fData.name || fData.franchiseeName || zeeId).trim();
          const zee = { id: zeeId, name: zeeName };
          allFranchisees.push(zee);

          // 1. Nominated Post Office
          if (fData.nominatedPostOffice) {
            linkZeeToLocation(String(fData.nominatedPostOffice), zee);
          }

          // 2. AusPost Suburbs parent_lpo_id
          if (Array.isArray(fData.ausPostSuburbsJson)) {
            fData.ausPostSuburbsJson.forEach((entry: any) => {
              if (entry?.parent_lpo_id) {
                linkZeeToLocation(String(entry.parent_lpo_id), zee);
              }
            });
          }

          // 3. Express & StarTrack lodgement points
          const expressPts = parseAndEnrichLodgementPoints(fData.mpExpressLodgementPoints, locs);
          expressPts.forEach((pt) => {
            if (pt.matchedLocation?.id) {
              linkZeeToLocation(pt.matchedLocation.id, zee);
            } else if (pt.depotId) {
              linkZeeToLocation(pt.depotId, zee);
            }
          });

          const starTrackPts = parseAndEnrichLodgementPoints(fData.starTrackLodgementPoints, locs);
          starTrackPts.forEach((pt) => {
            if (pt.matchedLocation?.id) {
              linkZeeToLocation(pt.matchedLocation.id, zee);
            } else if (pt.depotId) {
              linkZeeToLocation(pt.depotId, zee);
            }
          });
        });

        locs.forEach((loc) => {
          const mapForLoc = zeesByLocId.get(loc.id);
          if (mapForLoc) {
            loc.lodgingZees = Array.from(mapForLoc.values()).sort((a, b) =>
              a.name.localeCompare(b.name, undefined, { numeric: true })
            );
          }
        });

        allFranchisees.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        locs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        setFranchiseesList(allFranchisees);
        setLocations(locs);

        if (showToast) {
          toast({ title: 'Refreshed', description: `Loaded ${locs.length} partner locations.` });
        }
      } catch (err) {
        console.error('Error fetching partner locations:', err);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Failed to load partner locations from database.',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  // Reset to page 1 when applied filters or page size change
  useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, pageSize]);

  // Cross-filtered counts for Type pills, State strip, and MultiSelectComboboxes
  const {
    typeCards,
    typeBaseTotal,
    stateCounts,
    stateBaseTotal,
    stateOptions,
    typeOptions,
    franchiseeOptions,
  } = useMemo(() => {
    const tCounts = new Map<string, number>();
    const allTypesSet = new Set<string>();
    let tTotal = 0;

    const sCounts = new Map<string, number>();
    let sTotal = 0;

    const fCounts = new Map<string, number>();
    let withZeesCount = 0;
    let withoutZeesCount = 0;

    const selectedTypesLower = new Set(appliedFilters.typeFilters.map((t) => t.toLowerCase()));
    const selectedStatesUpper = new Set(appliedFilters.stateFilters.map((s) => s.toUpperCase()));

    locations.forEach((loc) => {
      const lt = (loc.locationType || 'Partner').trim();
      const st = (loc.state || '').toUpperCase().trim();
      const zees = loc.lodgingZees || [];
      allTypesSet.add(lt);

      const matchesFranchisee =
        appliedFilters.franchiseeFilters.length === 0 ||
        appliedFilters.franchiseeFilters.some((fVal) => {
          if (fVal === 'HAS_ZEES') return zees.length > 0;
          if (fVal === 'NO_ZEES') return zees.length === 0;
          return zees.some((z) => z.id === fVal);
        });

      const matchesState =
        selectedStatesUpper.size === 0 || selectedStatesUpper.has(st);
      if (matchesState && matchesFranchisee) {
        tTotal++;
        tCounts.set(lt, (tCounts.get(lt) || 0) + 1);
      }

      const matchesType =
        selectedTypesLower.size === 0 || selectedTypesLower.has(lt.toLowerCase());
      if (matchesType && matchesFranchisee) {
        sTotal++;
        if (st) sCounts.set(st, (sCounts.get(st) || 0) + 1);
      }

      if (zees.length > 0) {
        withZeesCount++;
        zees.forEach((z) => fCounts.set(z.id, (fCounts.get(z.id) || 0) + 1));
      } else {
        withoutZeesCount++;
      }
    });

    const sortedTypeCards = Array.from(allTypesSet)
      .map((type) => ({
        type,
        count: tCounts.get(type) || 0,
      }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.type.localeCompare(b.type, undefined, { sensitivity: 'base', numeric: true });
      });

    const sOptions: MultiSelectOption[] = AUSTRALIAN_STATES.map((st) => ({
      value: st,
      label: st,
      sublabel: `${(sCounts.get(st) || 0).toLocaleString()} locations`,
    }));

    const tOptions: MultiSelectOption[] = Array.from(allTypesSet)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }))
      .map((t) => ({
        value: t,
        label: t,
        sublabel: `${(tCounts.get(t) || 0).toLocaleString()}`,
      }));

    const sortedFranchisees = [...franchiseesList].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    );

    const fOptions: MultiSelectOption[] = [
      {
        value: 'HAS_ZEES',
        label: 'With Lodging Zees',
        sublabel: `${withZeesCount.toLocaleString()} locations`,
      },
      {
        value: 'NO_ZEES',
        label: 'Unassigned (No Zees)',
        sublabel: `${withoutZeesCount.toLocaleString()} locations`,
      },
      ...sortedFranchisees.map((f) => ({
        value: f.id,
        label: f.name,
        sublabel: `${f.id} · ${fCounts.get(f.id) || 0} locs`,
      })),
    ];

    return {
      typeCards: sortedTypeCards,
      typeBaseTotal: tTotal,
      stateCounts: sCounts,
      stateBaseTotal: sTotal,
      stateOptions: sOptions,
      typeOptions: tOptions,
      franchiseeOptions: fOptions,
    };
  }, [
    locations,
    franchiseesList,
    appliedFilters.stateFilters,
    appliedFilters.typeFilters,
    appliedFilters.franchiseeFilters,
  ]);

  const quickTypePills = useMemo(
    () => typeCards.slice(0, QUICK_TYPE_PILL_LIMIT),
    [typeCards]
  );

  // Filtered & Sorted Locations
  const filteredLocations = useMemo(() => {
    const selectedStatesUpper = new Set(appliedFilters.stateFilters.map((s) => s.toUpperCase()));
    const selectedTypesLower = new Set(appliedFilters.typeFilters.map((t) => t.toLowerCase()));

    const filtered = locations.filter((loc) => {
      if (
        selectedStatesUpper.size > 0 &&
        !selectedStatesUpper.has((loc.state || '').toUpperCase())
      ) {
        return false;
      }
      if (
        selectedTypesLower.size > 0 &&
        !selectedTypesLower.has((loc.locationType || '').toLowerCase())
      ) {
        return false;
      }
      if (appliedFilters.franchiseeFilters.length > 0) {
        const zees = loc.lodgingZees || [];
        const matchesAny = appliedFilters.franchiseeFilters.some((fVal) => {
          if (fVal === 'HAS_ZEES') return zees.length > 0;
          if (fVal === 'NO_ZEES') return zees.length === 0;
          return zees.some((z) => z.id === fVal);
        });
        if (!matchesAny) return false;
      }
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchInternalId = loc.internalId.toLowerCase().includes(q);
        const matchName = loc.name.toLowerCase().includes(q);
        const matchSuburb = loc.suburb.toLowerCase().includes(q);
        const matchPostcode = loc.postCode.toLowerCase().includes(q);
        const matchType = loc.locationType.toLowerCase().includes(q);
        const matchAddress =
          loc.address1?.toLowerCase().includes(q) || loc.address2?.toLowerCase().includes(q) || false;
        const matchZee = (loc.lodgingZees || []).some((z) => z.name.toLowerCase().includes(q));

        if (
          !matchInternalId &&
          !matchName &&
          !matchSuburb &&
          !matchPostcode &&
          !matchType &&
          !matchAddress &&
          !matchZee
        ) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'internalId') {
        comparison = a.internalId.localeCompare(b.internalId, undefined, { numeric: true });
      } else if (sortField === 'name') {
        comparison = a.name.localeCompare(b.name, undefined, { numeric: true });
      } else if (sortField === 'locationType') {
        comparison = a.locationType.localeCompare(b.locationType, undefined, { numeric: true });
      } else if (sortField === 'suburb') {
        const aLoc = `${a.suburb} ${a.state}`;
        const bLoc = `${b.suburb} ${b.state}`;
        comparison = aLoc.localeCompare(bLoc, undefined, { numeric: true });
      } else if (sortField === 'zeeCount') {
        comparison = (a.lodgingZees?.length || 0) - (b.lodgingZees?.length || 0);
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [locations, appliedFilters, sortField, sortDirection]);

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredLocations.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLocations = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLocations.slice(start, start + pageSize);
  }, [filteredLocations, safePage, pageSize]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" />
    );
  };

  const handleRemoveFilterChip = (
    key: 'searchQuery' | 'stateFilters' | 'typeFilters' | 'franchiseeFilters',
    valueToRemove?: string
  ) => {
    if (key === 'searchQuery') {
      applyFilters({ ...appliedFilters, searchQuery: '' });
      return;
    }
    const nextArr = appliedFilters[key].filter((v) => v !== valueToRemove);
    applyFilters({ ...appliedFilters, [key]: nextArr });
  };

  const handleToggleTypePill = (typeVal: string) => {
    if (typeVal === 'ALL') {
      applyFilters({ ...draftFilters, typeFilters: [] });
      return;
    }
    const exists = appliedFilters.typeFilters.some(
      (t) => t.toLowerCase() === typeVal.toLowerCase()
    );
    const next = exists
      ? appliedFilters.typeFilters.filter((t) => t.toLowerCase() !== typeVal.toLowerCase())
      : [...appliedFilters.typeFilters, typeVal];
    applyFilters({ ...draftFilters, typeFilters: next });
  };

  const handleToggleStateTile = (stateCode: string) => {
    if (stateCode === 'ALL') {
      applyFilters({ ...draftFilters, stateFilters: [] });
      return;
    }
    const upper = stateCode.toUpperCase();
    const exists = appliedFilters.stateFilters.some((s) => s.toUpperCase() === upper);
    const next = exists
      ? appliedFilters.stateFilters.filter((s) => s.toUpperCase() !== upper)
      : [...appliedFilters.stateFilters, upper];
    applyFilters({ ...draftFilters, stateFilters: next });
  };

  const handleOpenCreate = () => {
    setEditingLocation(null);
    setFormData({
      internalId: '',
      name: '',
      locationType: 'AusPost',
      customLocationType: '',
      address1: '',
      address2: '',
      suburb: '',
      state: 'NSW',
      postCode: '',
      phone: '',
      siteAccessCode: '',
      latitude: '',
      longitude: '',
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (loc: PartnerLocationRecord) => {
    setEditingLocation(loc);
    const isStandardType = COMMON_LOCATION_TYPES.includes(loc.locationType);
    setFormData({
      internalId: loc.internalId,
      name: loc.name,
      locationType: isStandardType ? loc.locationType : 'Other',
      customLocationType: isStandardType ? '' : loc.locationType,
      address1: loc.address1 || '',
      address2: loc.address2 || '',
      suburb: loc.suburb,
      state: loc.state || 'NSW',
      postCode: loc.postCode,
      phone: loc.phone || '',
      siteAccessCode: loc.siteAccessCode || '',
      latitude: loc.latitude != null ? String(loc.latitude) : '',
      longitude: loc.longitude != null ? String(loc.longitude) : '',
    });
    setIsFormOpen(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.internalId.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Internal ID / Code is required.',
      });
      return;
    }
    if (!formData.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Location Name is required.',
      });
      return;
    }
    if (!formData.suburb.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Suburb is required.',
      });
      return;
    }
    if (!formData.postCode.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Postcode is required.',
      });
      return;
    }

    const finalLocationType =
      formData.locationType === 'Other' && formData.customLocationType.trim()
        ? formData.customLocationType.trim()
        : formData.locationType;

    setIsSubmitting(true);
    const nowStr = new Date().toISOString();
    const docId = formData.internalId.trim();

    const parsedLat = parseOptionalCoord(formData.latitude);
    const parsedLng = parseOptionalCoord(formData.longitude);

    const payload = {
      internalId: docId,
      name: formData.name.trim(),
      locationType: finalLocationType,
      address1: formData.address1.trim(),
      address2: formData.address2.trim(),
      suburb: formData.suburb.trim(),
      state: formData.state.toUpperCase().trim(),
      postCode: formData.postCode.trim(),
      phone: formData.phone.trim(),
      siteAccessCode: formData.siteAccessCode.trim(),
      ...(parsedLat !== null ? { latitude: parsedLat } : {}),
      ...(parsedLng !== null ? { longitude: parsedLng } : {}),
      updatedAt: nowStr,
      ...(editingLocation ? {} : { createdAt: nowStr }),
    };

    try {
      const locRef = doc(firestore, 'partner_locations', docId);
      await setDoc(locRef, payload, { merge: true });

      toast({
        title: editingLocation ? 'Location Updated' : 'Location Created',
        description: `Successfully saved ${formData.name.trim()} (${docId}).`,
      });

      setIsFormOpen(false);
      fetchLocations();
    } catch (err) {
      console.error('Error saving partner location:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Failed to write location to Firestore database.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteLocation = async () => {
    if (!deleteTarget) return;

    setIsDeleting(true);
    try {
      await deleteDoc(doc(firestore, 'partner_locations', deleteTarget.id));
      toast({
        title: 'Location Deleted',
        description: `Deleted ${deleteTarget.name} (${deleteTarget.internalId}).`,
      });
      setDeleteTarget(null);
      fetchLocations();
    } catch (err) {
      console.error('Error deleting location:', err);
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: 'Could not delete partner location.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredLocations.length === 0) {
      toast({ title: 'No Data', description: 'No locations available to export.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Partner Locations CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Partner Locations CSV', `${filteredLocations.length} locations`);
      return;
    }

    const headers = [
      'Internal ID',
      'Name',
      'Location Type',
      'Address 1',
      'Address 2 (Unit / Level)',
      'Suburb',
      'State',
      'Post Code',
      'Latitude',
      'Longitude',
      'Lodging Zees Count',
      'Lodging Zees',
      'Updated At',
    ];
    const rows = filteredLocations.map((loc) => [
      loc.internalId,
      loc.name,
      loc.locationType,
      loc.address1 || '',
      loc.address2 || '',
      loc.suburb,
      loc.state,
      loc.postCode,
      loc.latitude != null ? String(loc.latitude) : '',
      loc.longitude != null ? String(loc.longitude) : '',
      String(loc.lodgingZees?.length || 0),
      (loc.lodgingZees || []).map((z) => `${z.name} (${z.id})`).join('; '),
      loc.updatedAt || '',
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.map((cell) => `"${(cell || '').replace(/"/g, '""')}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `partner_locations_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({ title: 'Exported CSV', description: `Exported ${filteredLocations.length} locations.` });
  };

  const handleExportLocationZeesCsv = (loc: PartnerLocationRecord) => {
    const zees = loc.lodgingZees || [];
    if (zees.length === 0) {
      toast({ title: 'No Data', description: 'No lodging franchisees to export for this location.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Partner Location Lodging Zees CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(
        'Partner Location Lodging Zees CSV',
        `${zees.length} lodging franchisees for ${loc.name}`
      );
      return;
    }

    const headers = ['Partner Internal ID', 'Partner Name', 'Location Type', 'Franchisee ID', 'Franchisee Name'];
    const rows = zees.map((z) => [
      loc.internalId,
      loc.name,
      loc.locationType,
      z.id,
      z.name,
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.map((cell) => `"${(cell || '').replace(/"/g, '""')}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `lodging_zees_${loc.internalId}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Exported Lodging Zees CSV',
      description: `Exported ${zees.length} lodging franchisees for ${loc.name}.`,
    });
  };

  const getTypeBadge = (typeStr: string) => {
    const color = getPartnerTypeColor(typeStr);
    return (
      <Badge
        variant="outline"
        className="font-medium text-[11px] px-2 py-0.5 inline-flex items-center gap-1.5 bg-white"
        style={{
          borderColor: `${color}40`,
          color,
          backgroundColor: `${color}0D`,
        }}
      >
        <span
          className="h-1.5 w-1.5 rounded-full shrink-0"
          style={{ backgroundColor: color }}
        />
        {typeStr || 'Partner'}
      </Badge>
    );
  };

  if (loading) {
    return <FullScreenLoader message="Loading partner locations..." />;
  }

  return (
    <div className="flex flex-col gap-5 max-w-7xl mx-auto p-4 md:p-6 min-h-screen">
      {/* Page Header */}
      <PageHeader
        title="Partner Locations Directory"
        description="Manage national partner lodgement and collection points across AusPost, Banks, Depots, Hubs, and Courier Partners."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchLocations(true)}
              disabled={refreshing}
              className="h-9 gap-1.5 bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              Refresh
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredLocations.length === 0}
              className="h-9 gap-1.5 bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>

            <Button
              variant="outline"
              size="sm"
              asChild
              className="h-9 gap-1.5 bg-white text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/5"
            >
              <Link href="/admin/locations/import">
                <Upload className="h-4 w-4" />
                Bulk CSV Import
              </Link>
            </Button>

            {isSuperAdmin && (
              <Button
                size="sm"
                onClick={handleOpenCreate}
                className="h-9 gap-1.5 bg-[#095c7b] hover:bg-[#07465e] text-white shadow-xs font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Partner Location
              </Button>
            )}
          </>
        }
      />

      {/* Separate Filter & Facet Section right below PageHeader */}
      <section
        aria-label="Filter partner locations"
        className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        {/* Compact Multi-Select Quick Facet Strips */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50/60 border-b border-slate-200/80 space-y-2.5">
          {/* Top Partner Types Quick Multi-Select Strip */}
          <div
            aria-label="Quick multi-select by top partner types"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">
              <Tag className="h-3 w-3 text-[#095c7b]" />
              Top Types
            </span>

            <button
              type="button"
              onClick={() => handleToggleTypePill('ALL')}
              aria-pressed={appliedFilters.typeFilters.length === 0}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                appliedFilters.typeFilters.length === 0
                  ? 'border-[#095c7b] bg-[#095c7b] text-white font-semibold shadow-2xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 font-medium'
              )}
            >
              <span>All Types</span>
              <span
                className={cn(
                  'text-[11px] tabular-nums',
                  appliedFilters.typeFilters.length === 0 ? 'text-white/85' : 'text-slate-400'
                )}
              >
                {typeBaseTotal.toLocaleString()}
              </span>
            </button>

            {quickTypePills.map((item) => {
              const isSelected = appliedFilters.typeFilters.some(
                (t) => t.toLowerCase() === item.type.toLowerCase()
              );
              const dotColor = getPartnerTypeColor(item.type);
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => handleToggleTypePill(item.type)}
                  aria-pressed={isSelected}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                    isSelected
                      ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b] font-semibold ring-1 ring-[#095c7b]/25'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 font-medium',
                    item.count === 0 && !isSelected && 'opacity-50'
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                  <span>{item.type}</span>
                  <span
                    className={cn(
                      'text-[11px] tabular-nums',
                      isSelected ? 'text-[#095c7b]/80' : 'text-slate-400'
                    )}
                  >
                    {item.count.toLocaleString()}
                  </span>
                </button>
              );
            })}

            {typeCards.length > QUICK_TYPE_PILL_LIMIT && (
              <span className="text-[11px] text-slate-400 ml-1">
                +{typeCards.length - QUICK_TYPE_PILL_LIMIT} more in Location Types filter below
              </span>
            )}
          </div>

          {/* Compact 1-Row Multi-Select States & Territories Strip */}
          <div
            aria-label="Multi-select Australian states or territories"
            className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5 pt-2 border-t border-slate-200/60"
          >
            <button
              type="button"
              onClick={() => handleToggleStateTile('ALL')}
              aria-pressed={appliedFilters.stateFilters.length === 0}
              className={cn(
                'rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                appliedFilters.stateFilters.length === 0
                  ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b] ring-1 ring-[#095c7b]/25'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/70'
              )}
            >
              <span className="text-[11px] font-bold tracking-wide uppercase">ALL</span>
              <span className="text-xs font-semibold tabular-nums">
                {stateBaseTotal.toLocaleString()}
              </span>
            </button>

            {AUSTRALIAN_STATES.map((st) => {
              const count = stateCounts.get(st) || 0;
              const isSelected = appliedFilters.stateFilters.some((s) => s.toUpperCase() === st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleToggleStateTile(st)}
                  aria-pressed={isSelected}
                  className={cn(
                    'rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                    isSelected
                      ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b] ring-1 ring-[#095c7b]/25'
                      : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/70',
                    count === 0 && !isSelected && 'opacity-50'
                  )}
                >
                  <span className="text-[11px] font-bold tracking-wide uppercase">{st}</span>
                  <span className="text-xs font-semibold tabular-nums">
                    {count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Integrated Search & Searchable Filter Toolbar */}
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 bg-white">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            {/* Search Input */}
            <div className="md:col-span-4 space-y-1.5">
              <Label
                htmlFor="partner-search"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <Search className="h-3.5 w-3.5 text-[#095c7b]" />
                Search Directory
              </Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                <Input
                  id="partner-search"
                  placeholder="ID, name, suburb, postcode, address, or zee..."
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="pl-8 pr-8 h-9 text-xs border-slate-300 rounded-lg focus-visible:ring-[#095c7b]"
                />
                {draftFilters.searchQuery && (
                  <button
                    type="button"
                    onClick={() => updateDraftFilter('searchQuery', '')}
                    aria-label="Clear search text"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-sm"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Multi-Select Location Types Filter */}
            <div className="md:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-[#095c7b]" />
                Location Types
              </Label>
              <MultiSelectCombobox
                options={typeOptions}
                selected={draftFilters.typeFilters}
                onSelectedChange={(vals) => updateDraftFilter('typeFilters', vals)}
                placeholder="All Types"
                searchPlaceholder="Search types..."
                emptyMessage="No matching type"
                showBulkActions
                maxVisibleChips={1}
              />
            </div>

            {/* Multi-Select States Filter */}
            <div className="md:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <MapIcon className="h-3.5 w-3.5 text-[#095c7b]" />
                States / Territories
              </Label>
              <MultiSelectCombobox
                options={stateOptions}
                selected={draftFilters.stateFilters}
                onSelectedChange={(vals) => updateDraftFilter('stateFilters', vals)}
                sortAlphabetically={false}
                placeholder="All States"
                searchPlaceholder="Search states..."
                emptyMessage="No matching state"
                showBulkActions
                maxVisibleChips={2}
              />
            </div>

            {/* Multi-Select Lodging Zees (Franchisees) Filter */}
            <div className="md:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                Lodging Zees
              </Label>
              <MultiSelectCombobox
                options={franchiseeOptions}
                selected={draftFilters.franchiseeFilters}
                onSelectedChange={(vals) => updateDraftFilter('franchiseeFilters', vals)}
                sortAlphabetically={false}
                placeholder="All Franchisees"
                searchPlaceholder="Search franchisee..."
                emptyMessage="No matching franchisee"
                showBulkActions
                maxVisibleChips={1}
              />
            </div>

            {/* Apply / Reset */}
            <div className="md:col-span-2 flex items-center justify-start md:justify-end">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                onReset={() => resetFilters()}
                resetLabel="Reset"
                className="w-full md:w-auto justify-end"
              />
            </div>
          </div>

          {/* Active Filter Chips & Results Meta */}
          {(hasActiveFilters || hasUnappliedFilters) && (
            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5 min-h-[24px]">
                {hasActiveFilters ? (
                  <>
                    <span className="text-[11px] font-medium text-slate-500 mr-0.5">
                      Active filters:
                    </span>
                    {appliedFilters.typeFilters.map((t) => (
                      <button
                        key={`type-${t}`}
                        type="button"
                        onClick={() => handleRemoveFilterChip('typeFilters', t)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/20 rounded-md px-2 py-0.5 hover:bg-[#095c7b]/15 transition-colors cursor-pointer"
                      >
                        Type: {t}
                        <X className="h-3 w-3" />
                      </button>
                    ))}
                    {appliedFilters.stateFilters.map((s) => (
                      <button
                        key={`state-${s}`}
                        type="button"
                        onClick={() => handleRemoveFilterChip('stateFilters', s)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/20 rounded-md px-2 py-0.5 hover:bg-[#095c7b]/15 transition-colors cursor-pointer"
                      >
                        State: {s}
                        <X className="h-3 w-3" />
                      </button>
                    ))}
                    {appliedFilters.franchiseeFilters.map((fVal) => {
                      const label =
                        fVal === 'HAS_ZEES'
                          ? 'With Lodging Zees'
                          : fVal === 'NO_ZEES'
                            ? 'Unassigned'
                            : franchiseesList.find((f) => f.id === fVal)?.name || fVal;
                      return (
                        <button
                          key={`zee-${fVal}`}
                          type="button"
                          onClick={() => handleRemoveFilterChip('franchiseeFilters', fVal)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/20 rounded-md px-2 py-0.5 hover:bg-[#095c7b]/15 transition-colors cursor-pointer"
                        >
                          Zee: {label}
                          <X className="h-3 w-3" />
                        </button>
                      );
                    })}
                    {appliedFilters.searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => handleRemoveFilterChip('searchQuery')}
                        className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/20 rounded-md px-2 py-0.5 hover:bg-[#095c7b]/15 transition-colors cursor-pointer"
                      >
                        Search: &ldquo;{appliedFilters.searchQuery.trim()}&rdquo;
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-[11px] text-amber-700 font-medium">
                    Click &ldquo;Apply Filters&rdquo; or press Enter to apply staged changes.
                  </span>
                )}
              </div>

              {hasActiveFilters && (
                <span className="text-[11px] text-slate-500 tabular-nums">
                  Matched{' '}
                  <strong className="text-slate-700">
                    {filteredLocations.length.toLocaleString()}
                  </strong>{' '}
                  of {locations.length.toLocaleString()}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Map & Directory Table Section */}
      <section
        aria-label="Partner locations map and directory"
        className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-800">Locations</h2>
            <span className="text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 tabular-nums">
              {filteredLocations.length.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Switcher: Map + Table / Table Only / Map Only */}
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => setViewMode('both')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                  viewMode === 'both'
                    ? 'bg-white text-[#095c7b] shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <LayoutGrid className="h-3 w-3" />
                Map + Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                  viewMode === 'table'
                    ? 'bg-white text-[#095c7b] shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <TableIcon className="h-3 w-3" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                  viewMode === 'map'
                    ? 'bg-white text-[#095c7b] shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <MapIcon className="h-3 w-3" />
                Map
              </button>
            </div>

            {filteredLocations.length > 0 && viewMode !== 'map' && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>Rows:</span>
                <Select value={String(pageSize)} onValueChange={(val) => setPageSize(Number(val))}>
                  <SelectTrigger className="h-7 w-[68px] text-xs bg-white border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </div>

        {/* Filtered Interactive Map */}
        {viewMode !== 'table' && (
          <PartnerLocationsMap
            locations={filteredLocations}
            isSuperAdmin={isSuperAdmin}
            onEditLocation={handleOpenEdit}
            onCoordsResolved={(updates) => {
              setLocations((prev) =>
                prev.map((loc) =>
                  updates[loc.id]
                    ? {
                        ...loc,
                        latitude: updates[loc.id].lat,
                        longitude: updates[loc.id].lng,
                      }
                    : loc
                )
              );
            }}
            heightClassName={viewMode === 'map' ? 'h-[560px]' : 'h-[300px]'}
          />
        )}

        {/* Directory Table / Empty State */}
        {viewMode !== 'map' && (
          filteredLocations.length === 0 ? (
          <div className="flex flex-col justify-center items-center py-16 px-4 text-center">
            <div className="h-11 w-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
              <MapPin className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">No Partner Locations Found</h3>
            <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
              {locations.length === 0
                ? 'No partner location records exist in the database yet. Add a location or run a bulk CSV import to populate the directory.'
                : 'No records match your active type, state, or search filter criteria. Reset filters to view all locations.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {hasActiveFilters && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => resetFilters()}
                  className="h-8 text-xs gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear All Filters
                </Button>
              )}
              {isSuperAdmin && locations.length === 0 && (
                <Button
                  size="sm"
                  onClick={handleOpenCreate}
                  className="h-8 text-xs bg-[#095c7b] hover:bg-[#07465e] text-white"
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Add First Location
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/60 hover:bg-slate-50/60 border-slate-200">
                    <TableHead className="w-[130px] text-xs font-semibold text-slate-700 pl-5">
                      <button
                        type="button"
                        onClick={() => handleSort('internalId')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer"
                      >
                        Internal ID
                        {renderSortIcon('internalId')}
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 min-w-[200px]">
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer"
                      >
                        Location Name
                        {renderSortIcon('name')}
                      </button>
                    </TableHead>
                    <TableHead className="w-[120px] text-xs font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('locationType')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer"
                      >
                        Type
                        {renderSortIcon('locationType')}
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 min-w-[200px]">
                      Street Address
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 min-w-[180px]">
                      <button
                        type="button"
                        onClick={() => handleSort('suburb')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer"
                      >
                        Suburb &amp; State
                        {renderSortIcon('suburb')}
                      </button>
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 min-w-[180px]">
                      <button
                        type="button"
                        onClick={() => handleSort('zeeCount')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer"
                      >
                        Lodging Zees
                        {renderSortIcon('zeeCount')}
                      </button>
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-slate-700 w-[96px] pr-5">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedLocations.map((loc) => {
                    const fullAddress = [loc.address1, loc.address2].filter(Boolean).join(', ');
                    const zees = loc.lodgingZees || [];
                    return (
                      <TableRow
                        key={loc.id}
                        className="hover:bg-slate-50/80 transition-colors border-slate-100"
                      >
                        <TableCell className="py-3 pl-5">
                          <span className="inline-block font-mono text-xs font-semibold tabular-nums bg-[#095c7b]/8 text-[#095c7b] px-2 py-0.5 rounded-md border border-[#095c7b]/15">
                            {loc.internalId}
                          </span>
                        </TableCell>

                        <TableCell className="py-3 font-medium text-slate-900 text-sm">
                          {loc.name}
                        </TableCell>

                        <TableCell className="py-3">{getTypeBadge(loc.locationType)}</TableCell>

                        <TableCell className="py-3 text-xs text-slate-600 min-w-[220px] max-w-[300px] whitespace-normal">
                          {loc.address1 || loc.address2 ? (
                            <div className="space-y-0.5 leading-snug">
                              {loc.address1 && (
                                <div className="font-medium text-slate-700 break-words">
                                  {loc.address1}
                                </div>
                              )}
                              {loc.address2 && (
                                <div className="text-[11px] text-slate-500 break-words">
                                  {loc.address2}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </TableCell>

                        <TableCell className="py-3 text-sm">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="font-medium text-slate-800">{loc.suburb}</span>
                            {loc.state && (
                              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                {loc.state}
                              </span>
                            )}
                            {loc.postCode && (
                              <span className="text-xs text-slate-500 tabular-nums">
                                {loc.postCode}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="py-3 text-xs">
                          {zees.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setZeesModalSearch('');
                                setZeesModalLocation(loc);
                              }}
                              className="group inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 hover:border-[#095c7b]/40 hover:bg-[#095c7b]/5 transition-colors cursor-pointer text-left max-w-[220px]"
                              title="Click to view all lodging franchisees"
                            >
                              <span className="inline-flex items-center justify-center rounded-md bg-[#095c7b]/10 text-[#095c7b] font-semibold px-1.5 py-0.5 text-[11px] tabular-nums shrink-0">
                                {zees.length}
                              </span>
                              <span className="text-slate-700 group-hover:text-[#095c7b] font-medium truncate">
                                {zees[0].name}
                              </span>
                              {zees.length > 1 && (
                                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                  +{zees.length - 1}
                                </span>
                              )}
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </TableCell>

                        <TableCell className="py-3 text-right pr-5">
                          {isSuperAdmin ? (
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleOpenEdit(loc)}
                                className="h-8 w-8 text-slate-500 hover:text-[#095c7b] hover:bg-[#095c7b]/10"
                                title="Edit location"
                                aria-label={`Edit ${loc.name}`}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>

                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeleteTarget(loc)}
                                className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
                                title="Delete location"
                                aria-label={`Delete ${loc.name}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Read-only</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-slate-200/80 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <span className="tabular-nums">
                  Showing{' '}
                  <strong className="text-slate-800">
                    {((safePage - 1) * pageSize + 1).toLocaleString()}
                  </strong>
                  –
                  <strong className="text-slate-800">
                    {Math.min(safePage * pageSize, filteredLocations.length).toLocaleString()}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-slate-800">
                    {filteredLocations.length.toLocaleString()}
                  </strong>
                </span>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    className="h-7 px-2.5 text-xs bg-white border-slate-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                    Previous
                  </Button>
                  <span className="px-2 font-medium text-slate-700 tabular-nums">
                    Page {safePage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="h-7 px-2.5 text-xs bg-white border-slate-200"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )
        )}
      </section>

      {/* Create / Edit Modal Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#095c7b]" />
              {editingLocation ? 'Edit Partner Location' : 'Add Partner Location'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {editingLocation
                ? `Update details for location ID ${editingLocation.internalId}.`
                : 'Enter the partner location details below to add it to the directory.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveLocation} className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Internal ID / Code <span className="text-red-500">*</span>
                </Label>
                <Input
                  placeholder="e.g. 27852 or DEPOT-01"
                  value={formData.internalId}
                  onChange={(e) => setFormData((prev) => ({ ...prev, internalId: e.target.value }))}
                  disabled={Boolean(editingLocation)}
                  required
                  className="font-mono text-sm border-slate-300"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Location Type <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.locationType}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, locationType: val }))}
                >
                  <SelectTrigger className="border-slate-300">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_LOCATION_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {formData.locationType === 'Other' && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Specify Location Type</Label>
                <Input
                  placeholder="e.g. Distribution Center, Freight Hub"
                  value={formData.customLocationType}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, customLocationType: e.target.value }))
                  }
                  className="border-slate-300"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Location Name <span className="text-red-500">*</span>
              </Label>
              <Input
                placeholder="e.g. Abbotsford DC, Kennards Moore Park"
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                required
                className="border-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Address Line 1</Label>
                <Input
                  placeholder="e.g. 45 Grosvenor St"
                  value={formData.address1}
                  onChange={(e) => setFormData((prev) => ({ ...prev, address1: e.target.value }))}
                  className="border-slate-300"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Address Line 2</Label>
                <Input
                  placeholder="e.g. Building B, Level 1"
                  value={formData.address2}
                  onChange={(e) => setFormData((prev) => ({ ...prev, address2: e.target.value }))}
                  className="border-slate-300"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Suburb <span className="text-red-500">*</span>
                </Label>
                <Input
                  placeholder="e.g. Abbotsford"
                  value={formData.suburb}
                  onChange={(e) => setFormData((prev) => ({ ...prev, suburb: e.target.value }))}
                  required
                  className="border-slate-300"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  State <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.state}
                  onValueChange={(val) => setFormData((prev) => ({ ...prev, state: val }))}
                >
                  <SelectTrigger className="border-slate-300">
                    <SelectValue placeholder="State" />
                  </SelectTrigger>
                  <SelectContent>
                    {AUSTRALIAN_STATES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Postcode <span className="text-red-500">*</span>
                </Label>
                <Input
                  placeholder="e.g. 3067"
                  value={formData.postCode}
                  onChange={(e) => setFormData((prev) => ({ ...prev, postCode: e.target.value }))}
                  required
                  className="border-slate-300 tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Phone</Label>
                <Input
                  placeholder="e.g. 03 9123 4567"
                  value={formData.phone}
                  onChange={(e) => setFormData((prev) => ({ ...prev, phone: e.target.value }))}
                  className="border-slate-300"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Site Access Code</Label>
                <Input
                  placeholder="e.g. Gate code #1234"
                  value={formData.siteAccessCode}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, siteAccessCode: e.target.value }))
                  }
                  className="border-slate-300 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Latitude</Label>
                <Input
                  placeholder="e.g. -37.8053"
                  value={formData.latitude}
                  onChange={(e) => setFormData((prev) => ({ ...prev, latitude: e.target.value }))}
                  className="border-slate-300 font-mono text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Longitude</Label>
                <Input
                  placeholder="e.g. 144.9964"
                  value={formData.longitude}
                  onChange={(e) => setFormData((prev) => ({ ...prev, longitude: e.target.value }))}
                  className="border-slate-300 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t mt-4 flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFormOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-[#095c7b] hover:bg-[#07465e] text-white"
              >
                {isSubmitting ? 'Saving...' : editingLocation ? 'Update Location' : 'Create Location'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-600 flex items-center gap-2">
              <AlertCircle className="h-5 w-5" /> Delete Partner Location?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-slate-600">
              Are you sure you want to permanently delete location{' '}
              <strong className="text-slate-900">{deleteTarget?.name}</strong> (ID:{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                {deleteTarget?.internalId}
              </code>
              )? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteLocation}
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {isDeleting ? 'Deleting...' : 'Delete Location'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Lodging Zees Pop-up Dialog */}
      <Dialog
        open={Boolean(zeesModalLocation)}
        onOpenChange={(open) => {
          if (!open) {
            setZeesModalLocation(null);
            setZeesModalSearch('');
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-5 w-5 text-[#095c7b]" />
              Lodging Franchisees ({zeesModalLocation?.lodgingZees?.length || 0})
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {zeesModalLocation && (
                <>
                  <strong className="text-slate-700">{zeesModalLocation.name}</strong> (ID:{' '}
                  <span className="font-mono text-[#095c7b]">{zeesModalLocation.internalId}</span>) —{' '}
                  {[
                    zeesModalLocation.address1,
                    zeesModalLocation.address2,
                    zeesModalLocation.suburb,
                    zeesModalLocation.state,
                    zeesModalLocation.postCode,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {zeesModalLocation && (
            <div className="space-y-3 py-1">
              {(zeesModalLocation.lodgingZees?.length || 0) > 5 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    placeholder="Filter lodging franchisees by name or ID..."
                    value={zeesModalSearch}
                    onChange={(e) => setZeesModalSearch(e.target.value)}
                    className="pl-8 h-8 text-xs border-slate-300"
                  />
                </div>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                {(zeesModalLocation.lodgingZees || [])
                  .filter((z) => {
                    if (!zeesModalSearch.trim()) return true;
                    const q = zeesModalSearch.toLowerCase().trim();
                    return z.name.toLowerCase().includes(q) || z.id.toLowerCase().includes(q);
                  })
                  .map((z) => (
                    <div
                      key={z.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{z.name}</p>
                        <p className="text-[11px] font-mono text-slate-500">ID: {z.id}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          applyFilters({ ...draftFilters, franchiseeFilters: [z.id] });
                          setZeesModalLocation(null);
                        }}
                        className="h-7 px-2.5 text-xs shrink-0 border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5"
                      >
                        Filter by Zee
                      </Button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <DialogFooter className="pt-3 border-t flex flex-wrap gap-2 justify-between sm:justify-between">
            {zeesModalLocation && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleExportLocationZeesCsv(zeesModalLocation)}
                className="gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                Export Zees CSV
              </Button>
            )}
            <Button
              type="button"
              onClick={() => setZeesModalLocation(null)}
              className="bg-[#095c7b] hover:bg-[#07465e] text-white"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
