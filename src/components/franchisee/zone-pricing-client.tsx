'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete } from '@react-google-maps/api';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { useAuth } from '@/hooks/use-auth';
import { getAllFranchisees } from '@/services/firebase';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { PageHeader } from '@/components/ui/page-header';
import { FullScreenLoader } from '@/components/ui/loader';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { ApplyFiltersButton } from '@/components/ui/apply-filters-button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  buildSuburbZoneMap,
  calculateLocalMileZonePrice,
  DEFAULT_NATIONAL_ZONE_PRICING_CONFIG,
  haversineKm,
  normalizeSuburbKey,
  roundToCent,
  suggestZoneFromDistanceKm,
} from '@/lib/localmile-zone-pricing';
import type {
  Franchisee,
  LocalMileServiceLevel,
  SuburbZoneEntry,
  ZoneAssignment,
  ZoneNumber,
  ZonePricingConfig,
  ZonePricingHistoryEntry,
} from '@/lib/types';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Edit3,
  History,
  MapPin,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

interface FilterState {
  search: string;
  zone: string;
  serviced: string;
}

const INITIAL_FILTERS: FilterState = {
  search: '',
  zone: 'all',
  serviced: 'all',
};

const ZONE_OPTIONS: SearchableSelectOption[] = [
  { value: 'all', label: 'All Zones' },
  { value: '1', label: 'Zone 1 — CBD (0–5 km)' },
  { value: '2', label: 'Zone 2 — Inner (5–10 km)' },
  { value: '3', label: 'Zone 3 — Middle (10–15 km)' },
  { value: '4', label: 'Zone 4 — Outer (15–20 km)' },
  { value: '5', label: 'Zone 5 — Fringe (20–30 km)' },
  { value: '6', label: 'Zone 6 — Edge (30–40 km)' },
  { value: 'quote', label: 'Beyond 40 km (Quote)' },
];

const ROW_ZONE_OPTIONS: SearchableSelectOption[] = ZONE_OPTIONS.filter((o) => o.value !== 'all');

const SERVICED_OPTIONS: SearchableSelectOption[] = [
  { value: 'all', label: 'All Coverage' },
  { value: 'yes', label: 'Serviced Only' },
  { value: 'no', label: 'Unserviced Only' },
];

const SERVICE_LEVEL_OPTIONS: SearchableSelectOption[] = [
  { value: 'MPND', label: 'MPND · Next Day (1×)' },
  { value: 'MPEX', label: 'MPEX · Same Day (1.6×)' },
  { value: 'MPLA', label: 'MPLA · Platinum (2.7×)' },
];

function extractPlaceSuburbDetails(place: google.maps.places.PlaceResult) {
  let suburb = '';
  let postcode = '';
  let state = '';
  for (const comp of place.address_components || []) {
    if (comp.types.includes('locality') || comp.types.includes('sublocality_level_1')) {
      if (!suburb) suburb = comp.long_name;
    }
    if (comp.types.includes('postal_code')) {
      postcode = comp.long_name;
    }
    if (comp.types.includes('administrative_area_level_1')) {
      state = comp.short_name;
    }
  }
  const lat = place.geometry?.location?.lat();
  const lng = place.geometry?.location?.lng();
  return {
    suburb: suburb.trim().toUpperCase(),
    postcode: postcode.trim(),
    state: state.trim().toUpperCase(),
    lat,
    lng,
  };
}

export default function FranchiseeZonePricingClient() {
  const { user: firebaseUser, userProfile, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { isLoaded: mapsLoaded } = useGoogleMapsScript();

  const hasInitializedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [selectedFranchiseeId, setSelectedFranchiseeId] = useState<string>('');
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingFranchisee, setLoadingFranchisee] = useState(false);

  // National config & history
  const [nationalConfig, setNationalConfig] = useState<ZonePricingConfig>(DEFAULT_NATIONAL_ZONE_PRICING_CONFIG);
  const [pendingSync, setPendingSync] = useState(false);
  const [nationalHistory, setNationalHistory] = useState<ZonePricingHistoryEntry[]>([]);
  const [canEditBasePrices, setCanEditBasePrices] = useState(false);

  // Selected franchisee state
  const [zoneTier, setZoneTier] = useState<'national_standard' | 'custom'>('national_standard');
  const [zoneStatus, setZoneStatus] = useState<'draft' | 'pending_review' | 'approved'>('draft');
  const [effectiveConfig, setEffectiveConfig] = useState<ZonePricingConfig>(DEFAULT_NATIONAL_ZONE_PRICING_CONFIG);
  const [cbdHub, setCbdHub] = useState<{
    label: string;
    suburb: string;
    postcode: string;
    state: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [suburbEntries, setSuburbEntries] = useState<SuburbZoneEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Admin / Finance base price editor dialog
  const [editPricesOpen, setEditPricesOpen] = useState(false);
  const [draftZones, setDraftZones] = useState<Record<ZoneNumber, string>>({
    1: '16.00',
    2: '21.00',
    3: '31.00',
    4: '36.00',
    5: '44.00',
    6: '51.00',
  });
  const [draftFuelPct, setDraftFuelPct] = useState('14.5');
  const [draftExtraWeightRate, setDraftExtraWeightRate] = useState('3.50');
  const [priceChangeReason, setPriceChangeReason] = useState('');
  const [savingBasePrices, setSavingBasePrices] = useState(false);

  // Publish & Sync All dialog
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);

  // History dialog
  const [historyOpen, setHistoryOpen] = useState(false);

  // Google Places Autocomplete refs
  const suburbAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const hubAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const [suburbSearchText, setSuburbSearchText] = useState('');
  const [hubSearchText, setHubSearchText] = useState('');

  // Simulator state
  const [simPickupKey, setSimPickupKey] = useState('');
  const [simDeliveryKey, setSimDeliveryKey] = useState('');
  const [simService, setSimService] = useState<LocalMileServiceLevel>('MPND');
  const [simWeight, setSimWeight] = useState('10');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<FilterState>(INITIAL_FILTERS);

  const normalizedRole = String(userProfile?.role || '').toLowerCase();
  const isAdminOrSuperAdmin =
    normalizedRole.includes('admin') || normalizedRole.includes('super');
  const isFranchiseeUser = normalizedRole === 'franchisee' || normalizedRole.includes('franchisee');

  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const token = firebaseUser ? await firebaseUser.getIdToken() : '';
      return fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {}),
        },
      });
    },
    [firebaseUser]
  );

  const loadNationalConfig = useCallback(async () => {
    const res = await authFetch('/api/admin/localmile/zone-pricing');
    if (!res.ok) return;
    const data = await res.json();
    if (data.success && data.config) {
      setNationalConfig(data.config);
      setPendingSync(Boolean(data.pendingSync));
      setNationalHistory(data.history || []);
      setCanEditBasePrices(Boolean(data.canEdit));
    }
  }, [authFetch]);

  const loadFranchiseePricing = useCallback(
    async (internalId: string) => {
      if (!internalId) return;
      setLoadingFranchisee(true);
      try {
        const res = await authFetch(`/api/franchisees/${encodeURIComponent(internalId)}/zone-pricing`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast({
            variant: 'destructive',
            title: 'Error loading zone pricing',
            description: data.message || 'Could not load franchisee zone pricing.',
          });
          return;
        }
        setZoneTier(data.franchisee.zonePricingTier || 'national_standard');
        setZoneStatus(data.franchisee.zonePricingStatus || 'draft');
        setEffectiveConfig(data.franchisee.zonePricingConfig || nationalConfig);
        setCbdHub(data.franchisee.zonePricingCbdHub || null);
        setHubSearchText(data.franchisee.zonePricingCbdHub?.label || '');
        setSuburbEntries(data.suburbZoneEntries || []);
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: err?.message || 'Failed to load franchisee data.',
        });
      } finally {
        setLoadingFranchisee(false);
      }
    },
    [authFetch, nationalConfig, toast]
  );

  useEffect(() => {
    if (authLoading || !firebaseUser || hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    async function init() {
      try {
        const [, franResult] = await Promise.allSettled([
          loadNationalConfig(),
          getAllFranchisees(),
        ]);
        const allFran = franResult.status === 'fulfilled' ? [...franResult.value] : [];
        allFran.sort((a, b) =>
          (a.name || '').localeCompare(b.name || '', undefined, { numeric: true })
        );
        if (!mountedRef.current) return;
        setFranchisees(allFran);

        const userFranId = String(
          (userProfile as any)?.franchiseeId || (userProfile as any)?.internalId || ''
        ).trim();

        const targetId =
          isFranchiseeUser && userFranId
            ? userFranId
            : allFran.length > 0
              ? String(allFran[0].internalId || allFran[0].id || '')
              : '';

        if (targetId) {
          setSelectedFranchiseeId(targetId);
          setLoadingPage(false);
          await loadFranchiseePricing(targetId);
        }
      } catch (err: any) {
        console.error('[ZonePricing] Init error:', err);
      } finally {
        if (mountedRef.current) setLoadingPage(false);
      }
    }

    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, firebaseUser]);

  const franchiseeOptions: SearchableSelectOption[] = useMemo(() => {
    return franchisees
      .map((f) => ({
        value: String(f.internalId || f.id || ''),
        label: f.name || String(f.internalId || f.id),
        sublabel: `ID: ${f.internalId || f.id}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [franchisees]);

  const handleSelectFranchisee = (id: string) => {
    setSelectedFranchiseeId(id);
    loadFranchiseePricing(id);
  };

  const handleHubPlaceChanged = () => {
    const place = hubAutocompleteRef.current?.getPlace();
    if (!place) return;
    const details = extractPlaceSuburbDetails(place);
    if (details.lat === undefined || details.lng === undefined) return;
    const label = place.formatted_address || `${details.suburb}, ${details.state} ${details.postcode}`;
    setCbdHub({
      label,
      suburb: details.suburb,
      postcode: details.postcode,
      state: details.state,
      lat: details.lat,
      lng: details.lng,
    });
    setHubSearchText(label);
    toast({ title: 'CBD Hub Set', description: `Distance calculations will measure from ${label}.` });
  };

  const handleAddSuburbPlace = () => {
    const place = suburbAutocompleteRef.current?.getPlace();
    if (!place) return;
    const details = extractPlaceSuburbDetails(place);
    if (!details.suburb || !details.postcode) {
      toast({
        variant: 'destructive',
        title: 'Incomplete Suburb',
        description: 'Please select a valid Australian suburb with a postcode from Google suggestions.',
      });
      return;
    }

    const key = normalizeSuburbKey(details.suburb, details.postcode);
    const exists = suburbEntries.some(
      (e) => normalizeSuburbKey(e.suburb, e.postcode) === key
    );
    if (exists) {
      toast({
        title: 'Already Mapped',
        description: `${details.suburb} (${details.postcode}) is already in this franchisee's zone list.`,
      });
      setSuburbSearchText('');
      return;
    }

    let distanceKm: number | undefined;
    let suggestedZone: ZoneNumber | undefined;
    let zone: ZoneAssignment = 1;

    if (cbdHub && details.lat !== undefined && details.lng !== undefined) {
      distanceKm = haversineKm(cbdHub.lat, cbdHub.lng, details.lat, details.lng);
      const suggested = suggestZoneFromDistanceKm(distanceKm);
      zone = suggested;
      if (suggested !== 'quote') {
        suggestedZone = suggested;
      }
    }

    const newEntry: SuburbZoneEntry = {
      suburb: details.suburb,
      postcode: details.postcode,
      state: details.state,
      distanceKm,
      suggestedZone,
      zone,
      serviced: true,
      lat: details.lat,
      lng: details.lng,
    };

    setSuburbEntries((prev) => [newEntry, ...prev]);
    setSuburbSearchText('');
    toast({
      title: 'Suburb Added',
      description: `${newEntry.suburb} (${newEntry.postcode}) assigned to ${
        newEntry.zone === 'quote' ? 'Beyond 40 km (Quote)' : `Zone ${newEntry.zone}`
      }.`,
    });
  };

  const updateSuburbRow = (index: number, patch: Partial<SuburbZoneEntry>) => {
    setSuburbEntries((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const removeSuburbRow = (index: number) => {
    setSuburbEntries((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveFranchiseePricing = async (opts: {
    submitForReview?: boolean;
    approveImmediately?: boolean;
    syncAfter?: boolean;
  }) => {
    if (!selectedFranchiseeId) return;
    setSaving(true);
    try {
      const res = await authFetch(
        `/api/franchisees/${encodeURIComponent(selectedFranchiseeId)}/zone-pricing`,
        {
          method: 'PUT',
          body: JSON.stringify({
            zonePricingTier: zoneTier,
            zonePricingCbdHub: cbdHub,
            suburbZoneEntries: suburbEntries,
            submitForReview: Boolean(opts.submitForReview),
            approveImmediately: Boolean(opts.approveImmediately),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          variant: 'destructive',
          title: 'Save Failed',
          description: data.message || 'Could not save zone pricing.',
        });
        return;
      }

      setZoneStatus(data.status);
      toast({ title: 'Saved', description: data.message });

      if (opts.syncAfter) {
        await handleSyncFranchisee();
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Unexpected error saving zone pricing.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleApproveOnly = async () => {
    if (!selectedFranchiseeId) return;
    setSaving(true);
    try {
      const res = await authFetch(
        `/api/franchisees/${encodeURIComponent(selectedFranchiseeId)}/zone-pricing`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          variant: 'destructive',
          title: 'Approval Failed',
          description: data.message || 'Could not approve zone pricing.',
        });
        return;
      }
      setZoneStatus('approved');
      toast({ title: 'Approved', description: 'Franchisee zone pricing approved. Syncing eligible LocalMile customers...' });
      await handleSyncFranchisee();
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFranchisee = async () => {
    if (!selectedFranchiseeId) return;
    setSyncing(true);
    try {
      const res = await authFetch('/api/localmile/sync-zone-pricing', {
        method: 'POST',
        body: JSON.stringify({ franchiseeId: selectedFranchiseeId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          variant: 'destructive',
          title: 'Sync Failed',
          description: data.message || 'Could not sync to LocalMile.',
        });
        return;
      }
      toast({
        title: 'Synced to LocalMile',
        description: data.message,
      });
    } finally {
      setSyncing(false);
    }
  };

  const openBasePriceEditor = () => {
    setDraftZones({
      1: String(nationalConfig.zones[1].nextDayBase),
      2: String(nationalConfig.zones[2].nextDayBase),
      3: String(nationalConfig.zones[3].nextDayBase),
      4: String(nationalConfig.zones[4].nextDayBase),
      5: String(nationalConfig.zones[5].nextDayBase),
      6: String(nationalConfig.zones[6].nextDayBase),
    });
    setDraftFuelPct(String(nationalConfig.fuelSurchargePct));
    setDraftExtraWeightRate(String(nationalConfig.extraWeightRate));
    setPriceChangeReason('');
    setEditPricesOpen(true);
  };

  const handleSaveBasePrices = async () => {
    if (!priceChangeReason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Reason Required',
        description: 'Please enter a reason for updating the National Base Prices.',
      });
      return;
    }
    setSavingBasePrices(true);
    try {
      const res = await authFetch('/api/admin/localmile/zone-pricing', {
        method: 'PUT',
        body: JSON.stringify({
          zones: {
            1: Number(draftZones[1]),
            2: Number(draftZones[2]),
            3: Number(draftZones[3]),
            4: Number(draftZones[4]),
            5: Number(draftZones[5]),
            6: Number(draftZones[6]),
          },
          fuelSurchargePct: Number(draftFuelPct),
          extraWeightRate: Number(draftExtraWeightRate),
          changeReason: priceChangeReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          variant: 'destructive',
          title: 'Update Failed',
          description: data.message || 'Could not update base prices.',
        });
        return;
      }

      setNationalConfig(data.config);
      if (zoneTier === 'national_standard') {
        setEffectiveConfig(data.config);
      }
      setPendingSync(true);
      setEditPricesOpen(false);
      await loadNationalConfig();
      toast({
        title: `Base Prices Saved (v${data.config.version})`,
        description: 'History recorded. Click "Publish & Sync All" when ready to push to LocalMile.',
      });
    } finally {
      setSavingBasePrices(false);
    }
  };

  const handlePublishAndSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await authFetch('/api/localmile/sync-zone-pricing', {
        method: 'POST',
        body: JSON.stringify({ publishAll: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          variant: 'destructive',
          title: 'Publish Failed',
          description: data.message || 'Could not publish to LocalMile.',
        });
        return;
      }
      setPendingSync(false);
      setPublishConfirmOpen(false);
      toast({
        title: 'Published & Synced All',
        description: data.message,
      });
    } finally {
      setSyncing(false);
    }
  };

  const filteredSuburbs = useMemo(() => {
    return suburbEntries
      .map((entry, originalIndex) => ({ entry, originalIndex }))
      .filter(({ entry }) => {
        if (appliedFilters.search.trim()) {
          const q = appliedFilters.search.trim().toLowerCase();
          const match =
            entry.suburb.toLowerCase().includes(q) ||
            entry.postcode.toLowerCase().includes(q) ||
            entry.state.toLowerCase().includes(q);
          if (!match) return false;
        }
        if (appliedFilters.zone !== 'all' && String(entry.zone) !== appliedFilters.zone) {
          return false;
        }
        if (appliedFilters.serviced === 'yes' && !entry.serviced) return false;
        if (appliedFilters.serviced === 'no' && entry.serviced) return false;
        return true;
      });
  }, [appliedFilters, suburbEntries]);

  const suburbMap = useMemo(() => buildSuburbZoneMap(suburbEntries), [suburbEntries]);

  const simulatorSuburbOptions: SearchableSelectOption[] = useMemo(() => {
    return suburbEntries.map((e) => ({
      value: normalizeSuburbKey(e.suburb, e.postcode),
      label: `${e.suburb} (${e.postcode})`,
      sublabel: e.serviced
        ? e.zone === 'quote'
          ? 'Beyond 40 km · Quote'
          : `Zone ${e.zone}`
        : 'Unserviced',
    }));
  }, [suburbEntries]);

  const simulationResult = useMemo(() => {
    if (!simPickupKey || !simDeliveryKey) return null;
    const [pSub, pPost] = simPickupKey.split('|');
    const [dSub, dPost] = simDeliveryKey.split('|');
    return calculateLocalMileZonePrice({
      pickupSuburb: pSub || '',
      pickupPostcode: pPost || '',
      deliverySuburb: dSub || '',
      deliveryPostcode: dPost || '',
      serviceLevel: simService,
      weightKg: Number(simWeight) || 0,
      config: effectiveConfig,
      suburbMap,
    });
  }, [effectiveConfig, simDeliveryKey, simPickupKey, simService, simWeight, suburbMap]);

  const handleExportCsv = () => {
    const headers = ['Suburb', 'Postcode', 'State', 'DistanceKm', 'Zone', 'Serviced', 'NextDay_ExGST', 'SameDay_ExGST', 'Platinum_ExGST', 'OverrideReason'];
    const rows = suburbEntries.map((e) => {
      const z = e.zone === 'quote' ? null : effectiveConfig.zones[e.zone];
      const nd = z ? z.nextDayBase.toFixed(2) : 'Quote';
      const sd = z ? roundToCent(z.nextDayBase * effectiveConfig.multipliers.MPEX).toFixed(2) : 'Quote';
      const pl = z ? roundToCent(z.nextDayBase * effectiveConfig.multipliers.MPLA).toFixed(2) : 'Quote';
      return [
        `"${e.suburb}"`,
        `"${e.postcode}"`,
        `"${e.state}"`,
        e.distanceKm ?? '',
        e.zone,
        e.serviced ? 'Yes' : 'No',
        nd,
        sd,
        pl,
        `"${(e.overrideReason || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `localmile-zone-rate-card-${selectedFranchiseeId || 'franchisee'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authLoading || loadingPage) {
    return <FullScreenLoader message="Loading LocalMile H2H Zone Pricing..." />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <PageHeader
          title="LocalMile H2H Zone Pricing"
          description="Configure franchisee 6-zone H2H pricing tiers, map suburbs & postcodes via Google Places, and sync eligible LocalMile customers."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={
                  zoneStatus === 'approved'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : zoneStatus === 'pending_review'
                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                      : 'bg-white text-slate-700 border-slate-300'
                }
              >
                {zoneStatus === 'approved'
                  ? 'Approved'
                  : zoneStatus === 'pending_review'
                    ? 'Pending Head Office Review'
                    : 'Draft'}
              </Badge>
              {canEditBasePrices && (
                <Button variant="outline" className="bg-white" onClick={() => setHistoryOpen(true)}>
                  <History className="h-4 w-4 mr-2" />
                  Price History (v{nationalConfig.version})
                </Button>
              )}
              {canEditBasePrices && pendingSync && (
                <Button
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  onClick={() => setPublishConfirmOpen(true)}
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Publish & Sync All
                </Button>
              )}
            </div>
          }
        />

        {/* Franchisee & Tier Selector Bar (Visible to Admins / SuperAdmins / Finance) */}
        {!isFranchiseeUser && (
          <Card className="bg-white border-slate-200 shadow-sm">
            <CardContent className="pt-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    Franchisee Territory
                  </Label>
                  <SearchableSelect
                    value={selectedFranchiseeId}
                    onValueChange={handleSelectFranchisee}
                    options={franchiseeOptions}
                    placeholder="Select franchisee..."
                    searchPlaceholder="Search franchisee name or ID..."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    CBD Hub Address (Distance Origin)
                  </Label>
                  {mapsLoaded ? (
                    <Autocomplete
                      onLoad={(inst) => {
                        hubAutocompleteRef.current = inst;
                      }}
                      onPlaceChanged={handleHubPlaceChanged}
                      options={{ componentRestrictions: { country: 'au' } }}
                    >
                      <Input
                        value={hubSearchText}
                        onChange={(e) => setHubSearchText(e.target.value)}
                        placeholder="Search franchisee CBD hub..."
                      />
                    </Autocomplete>
                  ) : (
                    <Input value={hubSearchText} disabled placeholder="Loading Google Maps..." />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="outline" onClick={handleExportCsv} disabled={suburbEntries.length === 0}>
                    <Download className="h-4 w-4 mr-2" />
                    Rate Card CSV
                  </Button>
                  {isAdminOrSuperAdmin && (
                    <Button
                      variant="outline"
                      onClick={handleSyncFranchisee}
                      disabled={syncing || zoneStatus !== 'approved'}
                    >
                      <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? 'animate-spin' : ''}`} />
                      Sync Eligible Customers
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* National / Effective 6-Zone Price Ladder */}
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="text-lg text-[#1A3D33]">
                6-Zone H2H Price Ladder (ex GST · v{effectiveConfig.version})
              </CardTitle>
              <CardDescription>
                Fuel surcharge: {effectiveConfig.fuelSurchargePct}% on job + weight · First{' '}
                {effectiveConfig.includedWeightKg} kg included, then ${effectiveConfig.extraWeightRate.toFixed(2)} per{' '}
                {effectiveConfig.extraWeightStepKg} kg.
              </CardDescription>
            </div>
            {canEditBasePrices && (
              <Button variant="outline" size="sm" onClick={openBasePriceEditor}>
                <Edit3 className="h-4 w-4 mr-2" />
                Edit Base Prices
              </Button>
            )}
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Zone</TableHead>
                    <TableHead>Distance Band</TableHead>
                    <TableHead>Next Day (MPND · 1×)</TableHead>
                    <TableHead>Same Day (MPEX · 1.6×)</TableHead>
                    <TableHead>Platinum (MPLA · 2.7×)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {([1, 2, 3, 4, 5, 6] as ZoneNumber[]).map((z) => {
                    const def = effectiveConfig.zones[z];
                    return (
                      <TableRow key={z}>
                        <TableCell className="font-medium">
                          {z} · {def.name}
                        </TableCell>
                        <TableCell className="text-slate-600">{def.distanceBand}</TableCell>
                        <TableCell className="font-semibold">${def.nextDayBase.toFixed(2)}</TableCell>
                        <TableCell>
                          ${roundToCent(def.nextDayBase * effectiveConfig.multipliers.MPEX).toFixed(2)}
                        </TableCell>
                        <TableCell>
                          ${roundToCent(def.nextDayBase * effectiveConfig.multipliers.MPLA).toFixed(2)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  <TableRow className="bg-slate-50">
                    <TableCell className="font-medium">Beyond 40 km / Unmapped</TableCell>
                    <TableCell className="text-slate-600">&gt; 40 km</TableCell>
                    <TableCell colSpan={3} className="text-amber-700 font-medium">
                      Quote Required (Self-service booking blocked in LocalMile)
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Suburb & Postcode Google Places Picker + Table */}
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle className="text-lg text-[#1A3D33]">
                  Suburb & Postcode Zone Mapping ({suburbEntries.length})
                </CardTitle>
                <CardDescription>
                  Keyed by Suburb + Postcode so shared postcodes can have distinct zone prices. Unmapped or unserviced suburbs cannot be booked in LocalMile.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => handleSaveFranchiseePricing({ submitForReview: false })}
                  disabled={saving || loadingFranchisee}
                >
                  <Save className="h-4 w-4 mr-2" />
                  Save Draft
                </Button>
                {!isAdminOrSuperAdmin && (
                  <Button
                    className="bg-[#1A3D33] hover:bg-[#143028] text-white"
                    onClick={() => handleSaveFranchiseePricing({ submitForReview: true })}
                    disabled={saving || loadingFranchisee}
                  >
                    <Send className="h-4 w-4 mr-2" />
                    Submit for Approval
                  </Button>
                )}
                {isAdminOrSuperAdmin && (
                  <>
                    <Button
                      className="bg-[#1A3D33] hover:bg-[#143028] text-white"
                      onClick={() =>
                        handleSaveFranchiseePricing({ approveImmediately: true, syncAfter: true })
                      }
                      disabled={saving || syncing || loadingFranchisee}
                    >
                      <ShieldCheck className="h-4 w-4 mr-2" />
                      Save, Approve & Sync
                    </Button>
                    {zoneStatus === 'pending_review' && (
                      <Button
                        variant="secondary"
                        onClick={handleApproveOnly}
                        disabled={saving || syncing}
                      >
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                        Approve Submission
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Google Places Add Suburb */}
            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#1A3D33]" />
                Add Suburb / Postcode via Google Places
              </Label>
              {mapsLoaded ? (
                <Autocomplete
                  onLoad={(inst) => {
                    suburbAutocompleteRef.current = inst;
                  }}
                  onPlaceChanged={handleAddSuburbPlace}
                  options={{
                    componentRestrictions: { country: 'au' },
                    types: ['(regions)'],
                  }}
                >
                  <Input
                    value={suburbSearchText}
                    onChange={(e) => setSuburbSearchText(e.target.value)}
                    placeholder="Type an Australian suburb or postcode (e.g. Chermside 4032)..."
                    className="bg-white"
                  />
                </Autocomplete>
              ) : (
                <Input disabled placeholder="Loading Google Maps..." className="bg-white" />
              )}
            </div>

            {/* Staged Filter Bar */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  Search Suburb / Postcode
                </Label>
                <Input
                  value={draftFilters.search}
                  onChange={(e) => updateDraftFilter('search', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyFilters();
                  }}
                  placeholder="Suburb, postcode, state..."
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  Zone
                </Label>
                <SearchableSelect
                  value={draftFilters.zone}
                  onValueChange={(v) => updateDraftFilter('zone', v)}
                  options={ZONE_OPTIONS}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  Coverage
                </Label>
                <SearchableSelect
                  value={draftFilters.serviced}
                  onValueChange={(v) => updateDraftFilter('serviced', v)}
                  options={SERVICED_OPTIONS}
                />
              </div>
              <div className="flex items-center gap-2">
                <ApplyFiltersButton
                  hasUnappliedFilters={hasUnappliedFilters}
                  onApply={() => applyFilters()}
                />
                {hasActiveFilters && (
                  <Button variant="ghost" size="sm" onClick={() => resetFilters()}>
                    Reset
                  </Button>
                )}
              </div>
            </div>

            {/* Suburb Table */}
            <div className="overflow-x-auto border rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Suburb</TableHead>
                    <TableHead>Postcode</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Est. Distance</TableHead>
                    <TableHead className="w-[210px]">Zone</TableHead>
                    <TableHead>Serviced</TableHead>
                    <TableHead>Override Reason</TableHead>
                    <TableHead className="w-[60px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSuburbs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-slate-500">
                        No suburbs match the current filters. Search above with Google Places to add suburbs.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredSuburbs.map(({ entry, originalIndex }) => {
                      const isOverridden =
                        entry.suggestedZone !== undefined && entry.zone !== entry.suggestedZone;
                      return (
                        <TableRow key={`${entry.suburb}-${entry.postcode}-${originalIndex}`}>
                          <TableCell className="font-medium">{entry.suburb}</TableCell>
                          <TableCell>{entry.postcode}</TableCell>
                          <TableCell>{entry.state}</TableCell>
                          <TableCell className="text-slate-600">
                            {entry.distanceKm !== undefined ? `${entry.distanceKm} km` : '—'}
                          </TableCell>
                          <TableCell>
                            <SearchableSelect
                              value={String(entry.zone)}
                              onValueChange={(val) =>
                                updateSuburbRow(originalIndex, {
                                  zone: val === 'quote' ? 'quote' : (Number(val) as ZoneNumber),
                                })
                              }
                              options={ROW_ZONE_OPTIONS}
                            />
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Checkbox
                                checked={entry.serviced}
                                onCheckedChange={(checked) =>
                                  updateSuburbRow(originalIndex, { serviced: Boolean(checked) })
                                }
                              />
                              <span className="text-xs text-slate-700">
                                {entry.serviced ? 'Yes' : 'No'}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              value={entry.overrideReason || ''}
                              onChange={(e) =>
                                updateSuburbRow(originalIndex, { overrideReason: e.target.value })
                              }
                              placeholder={
                                isOverridden
                                  ? 'Required (bridge, toll, corridor)...'
                                  : 'Optional note...'
                              }
                              className={isOverridden && !entry.overrideReason?.trim() ? 'border-amber-500' : ''}
                            />
                          </TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => removeSuburbRow(originalIndex)}
                              aria-label="Remove suburb"
                            >
                              <Trash2 className="h-4 w-4 text-rose-600" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Live H2H Price Simulator */}
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg text-[#1A3D33] flex items-center gap-2">
              <Calculator className="h-5 w-5" />
              H2H Booking Price Simulator
            </CardTitle>
            <CardDescription>
              Test how LocalMile prices an H2H job from a customer location to a delivery suburb (including unmapped/unserviced blocks).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Pickup Suburb</Label>
                <SearchableSelect
                  value={simPickupKey}
                  onValueChange={setSimPickupKey}
                  options={simulatorSuburbOptions}
                  placeholder="Select pickup suburb..."
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Delivery Suburb</Label>
                <SearchableSelect
                  value={simDeliveryKey}
                  onValueChange={setSimDeliveryKey}
                  options={simulatorSuburbOptions}
                  placeholder="Select delivery suburb..."
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Service Level</Label>
                <SearchableSelect
                  value={simService}
                  onValueChange={(v) => setSimService(v as LocalMileServiceLevel)}
                  options={SERVICE_LEVEL_OPTIONS}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Weight (kg)</Label>
                <Input
                  type="number"
                  min={0}
                  value={simWeight}
                  onChange={(e) => setSimWeight(e.target.value)}
                />
              </div>
            </div>

            {simulationResult && (
              <div className="p-4 rounded-lg border bg-slate-50">
                {simulationResult.status === 'priced' ? (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 text-sm">
                      <p className="font-semibold text-[#1A3D33]">
                        Applied Zone {simulationResult.appliedZone} ({simService})
                      </p>
                      <p className="text-slate-600">
                        Base: ${simulationResult.baseServicePrice?.toFixed(2)} · Weight Surcharge: $
                        {simulationResult.weightSurcharge?.toFixed(2)} · Fuel ({effectiveConfig.fuelSurchargePct}%): $
                        {simulationResult.fuelSurcharge?.toFixed(2)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs uppercase text-slate-500 block">Total ex GST</span>
                      <span className="text-2xl font-bold text-[#1A3D33]">
                        ${simulationResult.totalExGst?.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-amber-800 text-sm font-medium">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Booking Blocked in LocalMile: {simulationResult.reason}</span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit National Base Prices Dialog (Admin / SuperAdmin / Finance Manager) */}
      <Dialog open={editPricesOpen} onOpenChange={setEditPricesOpen}>
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>Edit National H2H Base Prices</DialogTitle>
            <DialogDescription>
              Updating base prices saves a new immutable version in history. Click &quot;Publish &amp; Sync All&quot; afterwards to propagate to LocalMile.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              {([1, 2, 3, 4, 5, 6] as ZoneNumber[]).map((z) => (
                <div key={z} className="space-y-1">
                  <Label className="text-xs font-semibold">
                    Zone {z} ({nationalConfig.zones[z].name}) Next Day ($)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={draftZones[z]}
                    onChange={(e) =>
                      setDraftZones((prev) => ({ ...prev, [z]: e.target.value }))
                    }
                  />
                </div>
              ))}
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Fuel Surcharge (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={draftFuelPct}
                  onChange={(e) => setDraftFuelPct(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Extra Weight Rate ($ / 16 kg)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draftExtraWeightRate}
                  onChange={(e) => setDraftExtraWeightRate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Change Reason (Required)</Label>
              <Input
                value={priceChangeReason}
                onChange={(e) => setPriceChangeReason(e.target.value)}
                placeholder="e.g. Annual CPI adjustment approved by Finance"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditPricesOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveBasePrices} disabled={savingBasePrices}>
              {savingBasePrices ? 'Saving...' : 'Save New Version'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Publish & Sync All Confirmation Dialog */}
      <Dialog open={publishConfirmOpen} onOpenChange={setPublishConfirmOpen}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Publish &amp; Sync All to LocalMile?</DialogTitle>
            <DialogDescription>
              This will propagate National Base Prices (v{nationalConfig.version}) to all approved National Standard franchisees and their eligible H2H LocalMile customers.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handlePublishAndSyncAll} disabled={syncing}>
              {syncing ? 'Syncing...' : 'Confirm Publish & Sync All'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pricing History Dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-2xl bg-white max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>National Base Price History</DialogTitle>
            <DialogDescription>
              Immutable audit log of all National Standard Zone 1–6 base price changes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {nationalHistory.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No base price changes recorded yet (currently on v{nationalConfig.version}).</p>
            ) : (
              nationalHistory.map((h) => (
                <div key={h.id || h.version} className="p-3 rounded-lg border bg-slate-50 text-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1A3D33]">Version {h.version}</span>
                    <span className="text-xs text-slate-500">
                      {new Date(h.effectiveFrom).toLocaleString()} · {h.changedByEmail}
                    </span>
                  </div>
                  <p className="text-slate-700">Reason: {h.changeReason}</p>
                  <p className="text-xs text-slate-600">
                    Z1–Z6 Next Day:{' '}
                    {([1, 2, 3, 4, 5, 6] as ZoneNumber[])
                      .map((z) => `Z${z}: $${h.newConfig.zones[z].nextDayBase.toFixed(2)}`)
                      .join(' · ')}
                  </p>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
