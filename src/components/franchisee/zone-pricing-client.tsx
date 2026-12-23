'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete, CircleF, GoogleMap, InfoWindowF, MarkerF } from '@react-google-maps/api';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  Layers,
  Map as MapIcon,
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

const TIER_OPTIONS: SearchableSelectOption[] = [
  { value: 'national_standard', label: 'National Standard Ladder' },
  { value: 'custom', label: 'Custom Franchisee Zone Rates' },
];

const ZONE_COLOR_MAP: Record<string, { hex: string; label: string }> = {
  '1': { hex: '#095c7b', label: 'Zone 1 · CBD' },
  '2': { hex: '#0d9488', label: 'Zone 2 · Inner' },
  '3': { hex: '#16a34a', label: 'Zone 3 · Middle' },
  '4': { hex: '#ca8a04', label: 'Zone 4 · Outer' },
  '5': { hex: '#ea580c', label: 'Zone 5 · Fringe' },
  '6': { hex: '#dc2626', label: 'Zone 6 · Edge' },
  quote: { hex: '#7c3aed', label: 'Beyond 40 km · Quote' },
  unserviced: { hex: '#64748b', label: 'Unserviced' },
};

function inferTerritoryCentroid(entries: SuburbZoneEntry[]): { label: string; lat: number; lng: number } | null {
  const zone1WithCoords = entries.filter(
    (e) => e.zone === 1 && typeof e.lat === 'number' && typeof e.lng === 'number'
  );
  const pool =
    zone1WithCoords.length > 0
      ? zone1WithCoords
      : entries.filter((e) => typeof e.lat === 'number' && typeof e.lng === 'number');

  if (pool.length === 0) return null;

  const avgLat = pool.reduce((sum, e) => sum + (e.lat as number), 0) / pool.length;
  const avgLng = pool.reduce((sum, e) => sum + (e.lng as number), 0) / pool.length;
  return {
    label: zone1WithCoords.length > 0 ? 'Zone 1 Territory Center' : 'Mapped Territory Center',
    lat: avgLat,
    lng: avgLng,
  };
}

const DISTANCE_RINGS_METERS = [
  { radius: 5000, color: '#095c7b' },
  { radius: 10000, color: '#0d9488' },
  { radius: 15000, color: '#16a34a' },
  { radius: 20000, color: '#ca8a04' },
  { radius: 30000, color: '#ea580c' },
  { radius: 40000, color: '#dc2626' },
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

  // Bulk selection state
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [bulkZoneTarget, setBulkZoneTarget] = useState<string>('1');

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
  const [historyOpen, setHistoryOpen] = useState(false);

  // Per-franchisee custom zone rates editor dialog
  const [customRatesOpen, setCustomRatesOpen] = useState(false);
  const [customDraftZones, setCustomDraftZones] = useState<Record<ZoneNumber, string>>({
    1: '16.00',
    2: '21.00',
    3: '31.00',
    4: '36.00',
    5: '44.00',
    6: '51.00',
  });
  const [customRateReason, setCustomRateReason] = useState('');

  // Map selected marker & geocoding status
  const [activeMapEntry, setActiveMapEntry] = useState<SuburbZoneEntry | null>(null);
  const [geocodingMap, setGeocodingMap] = useState(false);
  const [showDistanceRings, setShowDistanceRings] = useState(false);
  const geocodedKeysRef = useRef<Set<string>>(new Set());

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
      setSelectedIndices(new Set());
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
    const newHub = {
      label,
      suburb: details.suburb,
      postcode: details.postcode,
      state: details.state,
      lat: details.lat,
      lng: details.lng,
    };
    setCbdHub(newHub);
    setHubSearchText(label);

    // Recalculate Est. Distance & suggestedZone for all geocoded suburbs
    setSuburbEntries((prev) =>
      prev.map((entry) => {
        if (typeof entry.lat !== 'number' || typeof entry.lng !== 'number') return entry;
        const dist = haversineKm(newHub.lat, newHub.lng, entry.lat, entry.lng);
        const suggested = suggestZoneFromDistanceKm(dist);
        return {
          ...entry,
          distanceKm: dist,
          suggestedZone: suggested === 'quote' ? undefined : suggested,
        };
      })
    );

    toast({ title: 'CBD Hub Updated', description: `Distances recalculated from ${label}.` });
  };

  const handleAddSuburbPlace = () => {
    const place = suburbAutocompleteRef.current?.getPlace();
    if (!place) return;
    const details = extractPlaceSuburbDetails(place);
    if (!details.suburb || !details.postcode) {
      toast({
        variant: 'destructive',
        title: 'Incomplete Suburb',
        description: 'Select an Australian suburb with a postcode from Google suggestions.',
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
        description: `${details.suburb} (${details.postcode}) is already in this territory.`,
      });
      setSuburbSearchText('');
      return;
    }

    let distanceKm: number | undefined;
    let suggestedZone: ZoneNumber | undefined;
    let zone: ZoneAssignment = 1;

    const hubOrigin = effectiveHub;
    if (hubOrigin && details.lat !== undefined && details.lng !== undefined) {
      distanceKm = haversineKm(hubOrigin.lat, hubOrigin.lng, details.lat, details.lng);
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
    setSelectedIndices(new Set());
  };

  const handleBulkAssignZone = () => {
    if (selectedIndices.size === 0) return;
    const zVal: ZoneAssignment = bulkZoneTarget === 'quote' ? 'quote' : (Number(bulkZoneTarget) as ZoneNumber);
    setSuburbEntries((prev) =>
      prev.map((entry, idx) => (selectedIndices.has(idx) ? { ...entry, zone: zVal } : entry))
    );
    toast({
      title: 'Bulk Zone Applied',
      description: `Updated ${selectedIndices.size} suburb(s) to ${zVal === 'quote' ? 'Quote' : `Zone ${zVal}`}.`,
    });
    setSelectedIndices(new Set());
  };

  const handleBulkServiced = (serviced: boolean) => {
    if (selectedIndices.size === 0) return;
    setSuburbEntries((prev) =>
      prev.map((entry, idx) => (selectedIndices.has(idx) ? { ...entry, serviced } : entry))
    );
    toast({
      title: 'Bulk Coverage Updated',
      description: `Marked ${selectedIndices.size} suburb(s) as ${serviced ? 'Serviced' : 'Unserviced'}.`,
    });
    setSelectedIndices(new Set());
  };

  const handleBulkRemove = () => {
    if (selectedIndices.size === 0) return;
    const count = selectedIndices.size;
    setSuburbEntries((prev) => prev.filter((_, idx) => !selectedIndices.has(idx)));
    setSelectedIndices(new Set());
    toast({ title: 'Removed Suburbs', description: `Removed ${count} suburb(s) from the list.` });
  };

  const handleSaveFranchiseePricing = async (opts: {
    submitForReview?: boolean;
    approveImmediately?: boolean;
    syncAfter?: boolean;
    overrideTier?: 'national_standard' | 'custom';
    overrideConfig?: ZonePricingConfig;
    customRateReason?: string;
  }) => {
    if (!selectedFranchiseeId) return;
    setSaving(true);
    try {
      const targetTier = opts.overrideTier ?? zoneTier;
      const targetConfig = opts.overrideConfig ?? effectiveConfig;
      const res = await authFetch(
        `/api/franchisees/${encodeURIComponent(selectedFranchiseeId)}/zone-pricing`,
        {
          method: 'PUT',
          body: JSON.stringify({
            zonePricingTier: targetTier,
            zonePricingConfig: targetConfig,
            customRateReason: opts.customRateReason,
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
      toast({ title: 'Approved', description: 'Zone pricing approved. Syncing eligible LocalMile customers...' });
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
      toast({ title: 'Synced to LocalMile', description: data.message });
    } finally {
      setSyncing(false);
    }
  };

  const openCustomRatesEditor = () => {
    setCustomDraftZones({
      1: String(effectiveConfig.zones[1].nextDayBase),
      2: String(effectiveConfig.zones[2].nextDayBase),
      3: String(effectiveConfig.zones[3].nextDayBase),
      4: String(effectiveConfig.zones[4].nextDayBase),
      5: String(effectiveConfig.zones[5].nextDayBase),
      6: String(effectiveConfig.zones[6].nextDayBase),
    });
    setCustomRateReason('');
    setCustomRatesOpen(true);
  };

  const handleSaveCustomFranchiseeRates = async () => {
    if (!customRateReason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Reason Required',
        description: 'Enter a reason for setting custom franchisee zone rates.',
      });
      return;
    }
    const updatedZones = { ...effectiveConfig.zones };
    for (const z of [1, 2, 3, 4, 5, 6] as ZoneNumber[]) {
      const val = Number(customDraftZones[z]);
      if (!Number.isFinite(val) || val <= 0) {
        toast({
          variant: 'destructive',
          title: 'Invalid Rate',
          description: `Zone ${z} rate must be a positive number.`,
        });
        return;
      }
      updatedZones[z] = { ...updatedZones[z], nextDayBase: roundToCent(val) };
    }
    const nextConfig: ZonePricingConfig = {
      ...effectiveConfig,
      version: (effectiveConfig.version || 1) + 1,
      zones: updatedZones,
      updatedAt: new Date().toISOString(),
    };
    setZoneTier('custom');
    setEffectiveConfig(nextConfig);
    setCustomRatesOpen(false);
    await handleSaveFranchiseePricing({
      overrideTier: 'custom',
      overrideConfig: nextConfig,
      customRateReason: customRateReason.trim(),
    });
  };

  const handleTierSwitch = async (newTier: string) => {
    const typed = newTier === 'custom' ? 'custom' : 'national_standard';
    setZoneTier(typed);
    if (typed === 'national_standard') {
      setEffectiveConfig(nationalConfig);
    } else {
      openCustomRatesEditor();
    }
  };

  const mapCenter = useMemo(() => {
    if (cbdHub?.lat && cbdHub?.lng) return { lat: cbdHub.lat, lng: cbdHub.lng };
    const withCoords = suburbEntries.find((e) => typeof e.lat === 'number' && typeof e.lng === 'number');
    if (withCoords && withCoords.lat !== undefined && withCoords.lng !== undefined) {
      return { lat: withCoords.lat, lng: withCoords.lng };
    }
    return { lat: -27.4698, lng: 153.0251 };
  }, [cbdHub, suburbEntries]);

  const mappableSuburbs = useMemo(
    () => suburbEntries.filter((e) => typeof e.lat === 'number' && typeof e.lng === 'number'),
    [suburbEntries]
  );

  const effectiveHub = useMemo(() => {
    if (cbdHub?.lat && cbdHub?.lng) {
      return { label: cbdHub.label, lat: cbdHub.lat, lng: cbdHub.lng, isFallback: false };
    }
    const centroid = inferTerritoryCentroid(suburbEntries);
    return centroid ? { ...centroid, isFallback: true } : null;
  }, [cbdHub, suburbEntries]);

  // Auto-geocode pre-seeded suburbs that lack lat/lng when Google Maps is loaded
  useEffect(() => {
    if (!mapsLoaded || typeof window === 'undefined' || !window.google?.maps?.Geocoder) return;
    const missing = suburbEntries.filter(
      (e) =>
        (typeof e.lat !== 'number' || typeof e.lng !== 'number') &&
        !geocodedKeysRef.current.has(normalizeSuburbKey(e.suburb, e.postcode))
    );
    if (missing.length === 0) return;

    let cancelled = false;
    const geocoder = new window.google.maps.Geocoder();
    setGeocodingMap(true);

    async function geocodeMissing() {
      const toProcess = missing.slice(0, 25);
      for (const item of toProcess) {
        if (cancelled) break;
        const key = normalizeSuburbKey(item.suburb, item.postcode);
        geocodedKeysRef.current.add(key);

        try {
          const query = [item.suburb, item.state, item.postcode, 'Australia'].filter(Boolean).join(', ');
          const result = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
            geocoder.geocode({ address: query, componentRestrictions: { country: 'AU' } }, (results, status) => {
              if (status === 'OK' && results && results[0]?.geometry?.location) {
                resolve({
                  lat: results[0].geometry.location.lat(),
                  lng: results[0].geometry.location.lng(),
                });
              } else {
                resolve(null);
              }
            });
          });

          if (result && !cancelled) {
            setSuburbEntries((prev) =>
              prev.map((row) => {
                if (normalizeSuburbKey(row.suburb, row.postcode) !== key) return row;
                const dist =
                  effectiveHub?.lat && effectiveHub?.lng
                    ? haversineKm(effectiveHub.lat, effectiveHub.lng, result.lat, result.lng)
                    : row.distanceKm;
                return {
                  ...row,
                  lat: result.lat,
                  lng: result.lng,
                  ...(dist !== undefined ? { distanceKm: dist } : {}),
                };
              })
            );
          }
        } catch {
          // Ignore single geocode failure
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      if (!cancelled) setGeocodingMap(false);
    }

    geocodeMissing();
    return () => {
      cancelled = true;
    };
  }, [mapsLoaded, suburbEntries, effectiveHub]);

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
        description: 'Enter a change reason for audit history.',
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
        title: `Saved Version ${data.config.version}`,
        description: 'History recorded. Click "Publish & Sync All" to propagate to LocalMile.',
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
      toast({ title: 'Published & Synced All', description: data.message });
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

  const allVisibleSelected =
    filteredSuburbs.length > 0 &&
    filteredSuburbs.every(({ originalIndex }) => selectedIndices.has(originalIndex));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(filteredSuburbs.map((r) => r.originalIndex)));
    }
  };

  const toggleRowSelection = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const metrics = useMemo(() => {
    const total = suburbEntries.length;
    const serviced = suburbEntries.filter((e) => e.serviced).length;
    const overridden = suburbEntries.filter(
      (e) => e.suggestedZone !== undefined && e.zone !== e.suggestedZone
    ).length;
    return { total, serviced, overridden };
  }, [suburbEntries]);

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
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
        <PageHeader
          title="LocalMile H2H Zone Pricing"
          description="Manage franchisee 6-zone H2H pricing tiers, map suburbs and postcodes via Google Places, and sync eligible LocalMile customers."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={
                  zoneStatus === 'approved'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 font-medium'
                    : zoneStatus === 'pending_review'
                      ? 'bg-amber-50 text-amber-800 border-amber-300 font-medium'
                      : 'bg-white text-[#1A3D33] border-[#1A3D33]/20 font-medium'
                }
              >
                {zoneStatus === 'approved'
                  ? 'Approved for LocalMile'
                  : zoneStatus === 'pending_review'
                    ? 'Pending Head Office Review'
                    : 'Draft'}
              </Badge>
              {canEditBasePrices && (
                <Button variant="outline" className="bg-white border-[#1A3D33]/15 text-[#1A3D33]" onClick={() => setHistoryOpen(true)}>
                  <History className="h-4 w-4 mr-2" />
                  History · v{nationalConfig.version}
                </Button>
              )}
              {canEditBasePrices && pendingSync && (
                <Button
                  className="bg-amber-600 hover:bg-amber-700 text-white shadow-sm"
                  onClick={() => setPublishConfirmOpen(true)}
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Publish & Sync All
                </Button>
              )}
            </div>
          }
        />

        {/* Territory Control & Summary Strip */}
        <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
          <CardContent className="pt-5 space-y-4">
            {!isFranchiseeUser && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-4 space-y-1.5">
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
                <div className="lg:col-span-4 space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    Territory Hub / Center (Optional)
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
                        placeholder={effectiveHub?.isFallback ? `Auto: ${effectiveHub.label}` : 'Optional: set franchisee hub or depot...'}
                      />
                    </Autocomplete>
                  ) : (
                    <Input value={hubSearchText} disabled placeholder="Loading Google Maps..." />
                  )}
                </div>
                <div className="lg:col-span-4 flex flex-wrap items-center lg:justify-end gap-2">
                  <Button
                    variant="outline"
                    className="border-[#1A3D33]/15"
                    onClick={handleExportCsv}
                    disabled={suburbEntries.length === 0}
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Rate Card CSV
                  </Button>
                  {isAdminOrSuperAdmin && (
                    <Button
                      variant="outline"
                      className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                      onClick={handleSyncFranchisee}
                      disabled={syncing || zoneStatus !== 'approved'}
                    >
                      <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? 'animate-spin' : ''}`} />
                      Sync Eligible Customers
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* Compact Unified Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="px-4 py-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Mapped Suburbs
                </span>
                <span className="text-xl font-semibold text-[#1A3D33] tabular-nums">{metrics.total}</span>
              </div>
              <div className="px-4 py-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Serviced
                </span>
                <span className="text-xl font-semibold text-emerald-700 tabular-nums">{metrics.serviced}</span>
              </div>
              <div className="px-4 py-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Zone Overrides
                </span>
                <span className="text-xl font-semibold text-amber-700 tabular-nums">{metrics.overridden}</span>
              </div>
              <div className="px-4 py-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                  Pricing Tier
                </span>
                <span className="text-sm font-semibold text-[#095c7b] block mt-1 tabular-nums">
                  {zoneTier === 'custom' ? 'Custom Tier' : `National Standard · v${effectiveConfig.version}`}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Tabbed Workspace */}
        <Tabs defaultValue="mapping" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <TabsList className="bg-white/90 border border-[#1A3D33]/10 p-1">
              <TabsTrigger value="mapping" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                <MapPin className="h-4 w-4 mr-2" />
                Suburb & Zone Mapping
              </TabsTrigger>
              <TabsTrigger value="map" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                <MapIcon className="h-4 w-4 mr-2" />
                Zone Map ({mappableSuburbs.length})
              </TabsTrigger>
              <TabsTrigger value="ladder" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                <Layers className="h-4 w-4 mr-2" />
                6-Zone Price Ladder
              </TabsTrigger>
              <TabsTrigger value="simulator" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white">
                <Calculator className="h-4 w-4 mr-2" />
                H2H Price Simulator
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="bg-white border-[#1A3D33]/15"
                onClick={() => handleSaveFranchiseePricing({ submitForReview: false })}
                disabled={saving || loadingFranchisee}
              >
                <Save className="h-4 w-4 mr-2" />
                Save Draft
              </Button>
              {!isAdminOrSuperAdmin && (
                <Button
                  className="bg-[#095c7b] hover:bg-[#074962] text-white"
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
                    className="bg-[#095c7b] hover:bg-[#074962] text-white"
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

          {/* TAB 1: SUBURB & ZONE MAPPING */}
          <TabsContent value="mapping" className="space-y-4">
            <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
              <CardContent className="pt-5 space-y-4">
                {/* Google Places Suburb Adder */}
                <div className="p-3.5 rounded-lg border border-[#095c7b]/20 bg-[#095c7b]/[0.03] space-y-1.5">
                  <Label className="text-xs font-semibold text-[#095c7b] flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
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
                        placeholder="Search any Australian suburb or postcode (e.g. Chermside 4032)..."
                        className="bg-white"
                      />
                    </Autocomplete>
                  ) : (
                    <Input disabled placeholder="Loading Google Maps..." className="bg-white" />
                  )}
                </div>

                {/* Staged Filter Toolbar */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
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

                {/* Bulk Action Toolbar */}
                {selectedIndices.size > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#095c7b]/10 border border-[#095c7b]/25">
                    <span className="text-sm font-semibold text-[#095c7b] tabular-nums">
                      {selectedIndices.size} suburb(s) selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-[185px]">
                        <SearchableSelect
                          value={bulkZoneTarget}
                          onValueChange={setBulkZoneTarget}
                          options={ROW_ZONE_OPTIONS}
                        />
                      </div>
                      <Button size="sm" variant="secondary" onClick={handleBulkAssignZone}>
                        Apply Zone
                      </Button>
                      <Button size="sm" variant="outline" className="bg-white" onClick={() => handleBulkServiced(true)}>
                        Mark Serviced
                      </Button>
                      <Button size="sm" variant="outline" className="bg-white" onClick={() => handleBulkServiced(false)}>
                        Mark Unserviced
                      </Button>
                      <Button size="sm" variant="destructive" onClick={handleBulkRemove}>
                        Remove
                      </Button>
                    </div>
                  </div>
                )}

                {/* Suburb Table */}
                <div className="overflow-x-auto border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-slate-50/80">
                        <TableHead className="w-[40px]">
                          <Checkbox
                            checked={allVisibleSelected}
                            onCheckedChange={toggleSelectAllVisible}
                            aria-label="Select all visible suburbs"
                          />
                        </TableHead>
                        <TableHead>Suburb</TableHead>
                        <TableHead>Postcode</TableHead>
                        <TableHead>State</TableHead>
                        <TableHead className="text-right">Est. Distance</TableHead>
                        <TableHead className="w-[220px]">Zone</TableHead>
                        <TableHead>Next Day Rate</TableHead>
                        <TableHead>Serviced</TableHead>
                        <TableHead>Override Reason</TableHead>
                        <TableHead className="w-[52px]" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {loadingFranchisee ? (
                        Array.from({ length: 5 }).map((_, i) => (
                          <TableRow key={i}>
                            <TableCell colSpan={10}>
                              <Skeleton className="h-8 w-full" />
                            </TableCell>
                          </TableRow>
                        ))
                      ) : filteredSuburbs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={10} className="text-center py-10 text-slate-500">
                            No suburbs match the current filters. Search above with Google Places to add suburbs.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredSuburbs.map(({ entry, originalIndex }) => {
                          const isOverridden =
                            entry.suggestedZone !== undefined && entry.zone !== entry.suggestedZone;
                          const rateDisplay =
                            entry.zone === 'quote'
                              ? 'Quote'
                              : `$${effectiveConfig.zones[entry.zone].nextDayBase.toFixed(2)}`;
                          return (
                            <TableRow key={`${entry.suburb}-${entry.postcode}-${originalIndex}`}>
                              <TableCell>
                                <Checkbox
                                  checked={selectedIndices.has(originalIndex)}
                                  onCheckedChange={() => toggleRowSelection(originalIndex)}
                                  aria-label={`Select ${entry.suburb}`}
                                />
                              </TableCell>
                              <TableCell className="font-medium text-[#1A3D33]">{entry.suburb}</TableCell>
                              <TableCell className="tabular-nums">{entry.postcode}</TableCell>
                              <TableCell>{entry.state}</TableCell>
                              <TableCell className="text-right text-slate-600 tabular-nums">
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
                              <TableCell className="font-semibold text-[#095c7b] tabular-nums">
                                {rateDisplay}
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
                                  aria-label={`Remove ${entry.suburb}`}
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
          </TabsContent>

          {/* TAB 2: COLOR-CODED ZONE MAP */}
          <TabsContent value="map" className="space-y-4">
            <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg text-[#1A3D33]">
                      Visual Suburb &amp; Rate Map
                    </CardTitle>
                    <CardDescription>
                      Click any suburb marker to inspect its assigned zone and H2H rates. Concentric rings show 5–40 km bands from the CBD Hub.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 self-start">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <Checkbox
                        checked={showDistanceRings}
                        onCheckedChange={(c) => setShowDistanceRings(Boolean(c))}
                      />
                      Show 5–40 km rings
                    </label>
                    <Badge variant="outline" className="bg-slate-50 tabular-nums">
                      {geocodingMap
                        ? `Geocoding suburbs (${mappableSuburbs.length}/${suburbEntries.length})...`
                        : `${mappableSuburbs.length} of ${suburbEntries.length} suburbs geocoded`}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Color Legend */}
                <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-lg border bg-slate-50/70">
                  {([1, 2, 3, 4, 5, 6] as ZoneNumber[]).map((z) => {
                    const meta = ZONE_COLOR_MAP[String(z)];
                    const rate = effectiveConfig.zones[z].nextDayBase;
                    return (
                      <div key={z} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white px-2.5 py-1 rounded-md border">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.hex }} />
                        <span>{meta.label}:</span>
                        <span className="font-semibold text-[#1A3D33] tabular-nums">${rate.toFixed(2)}</span>
                      </div>
                    );
                  })}
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white px-2.5 py-1 rounded-md border">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: ZONE_COLOR_MAP.quote.hex }} />
                    <span>Beyond 40 km: Quote</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white px-2.5 py-1 rounded-md border">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: ZONE_COLOR_MAP.unserviced.hex }} />
                    <span>Unserviced</span>
                  </div>
                </div>

                {mapsLoaded ? (
                  <div className="h-[520px] w-full rounded-lg overflow-hidden border border-slate-200">
                    <GoogleMap
                      mapContainerStyle={{ width: '100%', height: '100%' }}
                      center={mapCenter}
                      zoom={11}
                      options={{ streetViewControl: false, mapTypeControl: false }}
                    >
                      {effectiveHub?.lat && effectiveHub?.lng && (
                        <>
                          {!effectiveHub.isFallback && (
                            <MarkerF
                              position={{ lat: effectiveHub.lat, lng: effectiveHub.lng }}
                              title={`Hub: ${effectiveHub.label}`}
                              label={{ text: 'HUB', color: '#ffffff', fontWeight: 'bold', fontSize: '10px' }}
                            />
                          )}
                          {(showDistanceRings || !effectiveHub.isFallback) &&
                            DISTANCE_RINGS_METERS.map((ring) => (
                              <CircleF
                                key={ring.radius}
                                center={{ lat: effectiveHub.lat, lng: effectiveHub.lng }}
                                radius={ring.radius}
                                options={{
                                  strokeColor: ring.color,
                                  strokeOpacity: 0.45,
                                  strokeWeight: 1.5,
                                  fillColor: ring.color,
                                  fillOpacity: 0.04,
                                  clickable: false,
                                }}
                              />
                            ))}
                        </>
                      )}

                      {mappableSuburbs.map((entry, idx) => {
                        const colorKey = !entry.serviced ? 'unserviced' : String(entry.zone);
                        const hex = ZONE_COLOR_MAP[colorKey]?.hex || '#095c7b';
                        return (
                          <MarkerF
                            key={`${entry.suburb}-${entry.postcode}-${idx}`}
                            position={{ lat: entry.lat!, lng: entry.lng! }}
                            onClick={() => setActiveMapEntry(entry)}
                            icon={{
                              path: google.maps.SymbolPath.CIRCLE,
                              scale: 9,
                              fillColor: hex,
                              fillOpacity: 0.92,
                              strokeColor: '#ffffff',
                              strokeWeight: 2,
                            }}
                          />
                        );
                      })}

                      {activeMapEntry && activeMapEntry.lat !== undefined && activeMapEntry.lng !== undefined && (
                        <InfoWindowF
                          position={{ lat: activeMapEntry.lat, lng: activeMapEntry.lng }}
                          onCloseClick={() => setActiveMapEntry(null)}
                        >
                          <div className="p-1 min-w-[200px] text-xs space-y-1">
                            <div className="font-bold text-[#1A3D33] text-sm">
                              {activeMapEntry.suburb} ({activeMapEntry.postcode})
                            </div>
                            <div className="text-slate-600">
                              {activeMapEntry.state}
                              {activeMapEntry.distanceKm !== undefined ? ` · ${activeMapEntry.distanceKm} km from hub` : ''}
                            </div>
                            <div className="font-semibold text-[#095c7b]">
                              {!activeMapEntry.serviced
                                ? 'Status: Unserviced (Blocked)'
                                : activeMapEntry.zone === 'quote'
                                  ? 'Zone: Beyond 40 km (Quote)'
                                  : `Zone ${activeMapEntry.zone} · Next Day $${effectiveConfig.zones[activeMapEntry.zone].nextDayBase.toFixed(2)}`}
                            </div>
                            {activeMapEntry.serviced && activeMapEntry.zone !== 'quote' && (
                              <div className="text-slate-600 tabular-nums">
                                Same Day: ${roundToCent(effectiveConfig.zones[activeMapEntry.zone].nextDayBase * effectiveConfig.multipliers.MPEX).toFixed(2)} · Platinum: ${roundToCent(effectiveConfig.zones[activeMapEntry.zone].nextDayBase * effectiveConfig.multipliers.MPLA).toFixed(2)}
                              </div>
                            )}
                          </div>
                        </InfoWindowF>
                      )}
                    </GoogleMap>
                  </div>
                ) : (
                  <div className="h-[320px] flex items-center justify-center border rounded-lg bg-slate-50 text-sm text-slate-500">
                    Loading Google Maps...
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 3: 6-ZONE PRICE LADDER & RULES */}
          <TabsContent value="ladder" className="space-y-4">
            <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
                <div>
                  <CardTitle className="text-lg text-[#1A3D33]">
                    6-Zone H2H Price Ladder (ex GST · {zoneTier === 'custom' ? 'Custom Franchisee Rates' : `National Standard v${effectiveConfig.version}`})
                  </CardTitle>
                  <CardDescription>
                    Each franchisee can use the National Standard ladder or separate custom rates per zone. Same Day (1.6×) and Platinum (2.7×) derive automatically.
                  </CardDescription>
                </div>
                {canEditBasePrices && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-[230px]">
                      <SearchableSelect
                        value={zoneTier}
                        onValueChange={handleTierSwitch}
                        options={TIER_OPTIONS}
                      />
                    </div>
                    {zoneTier === 'custom' ? (
                      <Button variant="outline" size="sm" onClick={openCustomRatesEditor}>
                        <Edit3 className="h-4 w-4 mr-2" />
                        Edit Franchisee Rates
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={openBasePriceEditor}>
                        <Edit3 className="h-4 w-4 mr-2" />
                        Edit National Base Prices
                      </Button>
                    )}
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="overflow-x-auto border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-slate-50/80">
                        <TableHead>Zone</TableHead>
                        <TableHead>Road Distance</TableHead>
                        <TableHead className="text-right">Next Day (MPND · 1×)</TableHead>
                        <TableHead className="text-right">Same Day (MPEX · 1.6×)</TableHead>
                        <TableHead className="text-right">Platinum (MPLA · 2.7×)</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {([1, 2, 3, 4, 5, 6] as ZoneNumber[]).map((z) => {
                        const def = effectiveConfig.zones[z];
                        return (
                          <TableRow key={z}>
                            <TableCell className="font-medium text-[#1A3D33]">
                              Zone {z} · {def.name}
                            </TableCell>
                            <TableCell className="text-slate-600 tabular-nums">{def.distanceBand}</TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              ${def.nextDayBase.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              ${roundToCent(def.nextDayBase * effectiveConfig.multipliers.MPEX).toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              ${roundToCent(def.nextDayBase * effectiveConfig.multipliers.MPLA).toFixed(2)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      <TableRow className="bg-amber-50/60">
                        <TableCell className="font-medium text-amber-900">Beyond 40 km / Unmapped</TableCell>
                        <TableCell className="text-amber-800">&gt; 40 km</TableCell>
                        <TableCell colSpan={3} className="text-right text-amber-900 font-medium">
                          Quote Required (Self-service booking blocked in LocalMile)
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>

                {/* National Rules Summary */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                  <div className="p-3.5 rounded-lg border bg-slate-50">
                    <span className="font-semibold text-[#1A3D33] block">Fuel Surcharge</span>
                    <span className="text-slate-600 tabular-nums">
                      Fixed {effectiveConfig.fuelSurchargePct}% applied to job base + weight surcharge.
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg border bg-slate-50">
                    <span className="font-semibold text-[#1A3D33] block">Weight Allowance</span>
                    <span className="text-slate-600 tabular-nums">
                      First {effectiveConfig.includedWeightKg} kg included; ${effectiveConfig.extraWeightRate.toFixed(2)} ex GST per extra {effectiveConfig.extraWeightStepKg} kg.
                    </span>
                  </div>
                  <div className="p-3.5 rounded-lg border bg-slate-50">
                    <span className="font-semibold text-[#1A3D33] block">Suburb-to-Suburb &amp; Guardrail</span>
                    <span className="text-slate-600">
                      Charges the higher of pickup/delivery zones; unmapped suburbs cannot book online.
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 3: H2H PRICE SIMULATOR */}
          <TabsContent value="simulator" className="space-y-4">
            <Card className="bg-white border-[#1A3D33]/10 shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg text-[#1A3D33] flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-[#095c7b]" />
                  H2H Booking Price Simulator
                </CardTitle>
                <CardDescription>
                  Preview the exact price LocalMile will calculate for an H2H booking from a customer pickup suburb to a delivery suburb.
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
                          <p className="text-slate-600 tabular-nums">
                            Base: ${simulationResult.baseServicePrice?.toFixed(2)} · Weight Surcharge: $
                            {simulationResult.weightSurcharge?.toFixed(2)} · Fuel ({effectiveConfig.fuelSurchargePct}%): $
                            {simulationResult.fuelSurcharge?.toFixed(2)}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-xs uppercase text-slate-500 block">Total ex GST</span>
                          <span className="text-2xl font-bold text-[#095c7b] tabular-nums">
                            ${simulationResult.totalExGst?.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-rose-800 text-sm font-medium">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>Booking Blocked in LocalMile: {simulationResult.reason}</span>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Edit Custom Franchisee Zone Rates Dialog */}
      <Dialog open={customRatesOpen} onOpenChange={setCustomRatesOpen}>
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>Custom Franchisee Zone Rates</DialogTitle>
            <DialogDescription>
              Set separate Next Day base rates for each zone for this franchisee. Same Day (1.6×) and Platinum (2.7×) calculate automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              {([1, 2, 3, 4, 5, 6] as ZoneNumber[]).map((z) => (
                <div key={z} className="space-y-1">
                  <Label className="text-xs font-semibold">
                    Zone {z} ({effectiveConfig.zones[z].name}) Next Day ($)
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    className="tabular-nums"
                    value={customDraftZones[z]}
                    onChange={(e) =>
                      setCustomDraftZones((prev) => ({ ...prev, [z]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Reason for Custom Rates (Required)</Label>
              <Input
                value={customRateReason}
                onChange={(e) => setCustomRateReason(e.target.value)}
                placeholder="e.g. Regional fuel/bridge corridor agreement"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCustomRatesOpen(false)}>
              Cancel
            </Button>
            <Button className="bg-[#095c7b] hover:bg-[#074962] text-white" onClick={handleSaveCustomFranchiseeRates} disabled={saving}>
              {saving ? 'Saving...' : 'Save Custom Rates'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit National Base Prices Dialog */}
      <Dialog open={editPricesOpen} onOpenChange={setEditPricesOpen}>
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>Edit National H2H Base Prices</DialogTitle>
            <DialogDescription>
              Saving creates an immutable version in pricing history. Click &quot;Publish &amp; Sync All&quot; afterwards to propagate to LocalMile.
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
                    className="tabular-nums"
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
                  className="tabular-nums"
                  value={draftFuelPct}
                  onChange={(e) => setDraftFuelPct(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Extra Weight Rate ($ / 16 kg)</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="tabular-nums"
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
            <Button className="bg-[#095c7b] hover:bg-[#074962] text-white" onClick={handleSaveBasePrices} disabled={savingBasePrices}>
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
            <Button className="bg-[#095c7b] hover:bg-[#074962] text-white" onClick={handlePublishAndSyncAll} disabled={syncing}>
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
                    <span className="font-semibold text-[#1A3D33] tabular-nums">Version {h.version}</span>
                    <span className="text-xs text-slate-500">
                      {new Date(h.effectiveFrom).toLocaleString()} · {h.changedByEmail}
                    </span>
                  </div>
                  <p className="text-slate-700">Reason: {h.changeReason}</p>
                  <p className="text-xs text-slate-600 tabular-nums">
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
