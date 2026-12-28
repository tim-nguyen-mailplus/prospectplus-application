'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { GoogleMap, MarkerF, InfoWindowF, MarkerClusterer } from '@react-google-maps/api';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { firestore } from '@/lib/firebase';
import { doc, writeBatch } from 'firebase/firestore';
import {
  MapPin,
  Maximize2,
  ChevronUp,
  ChevronDown,
  Phone,
  Edit,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Crosshair,
  X,
  Play,
  Pause,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export interface MapPartnerLocation {
  id: string;
  internalId: string;
  name: string;
  address1?: string;
  address2?: string;
  state: string;
  suburb: string;
  postCode: string;
  phone?: string;
  locationType: string;
  latitude?: number | null;
  longitude?: number | null;
  lodgingZees?: { id: string; name: string }[];
}

const EXTRA_TYPE_PALETTE = [
  '#db2777', // rose-600
  '#7c3aed', // violet-600
  '#0d9488', // teal-600
  '#ea580c', // orange-600
  '#2563eb', // blue-600
  '#65a30d', // lime-600
  '#0891b2', // cyan-600
  '#9333ea', // purple-600
  '#475569', // slate-600
];

export function getPartnerTypeColor(typeStr: string): string {
  const t = (typeStr || '').toLowerCase().trim();
  if (t.includes('auspost') || t.includes('lpo') || t.includes('post')) return '#dc1928'; // AusPost Red
  if (t.includes('toll depot')) return '#0f766e'; // Toll Depots Deep Teal
  if (t.includes('toll')) return '#0d9488'; // Toll Teal
  if (t.includes('sendle')) return '#ff6b00'; // Sendle Orange
  if (t.includes('bank')) return '#059669'; // Bank Emerald
  if (t.includes('kennards')) return '#ca8a04'; // Kennards Gold
  if (t.includes('aramex')) return '#ea580c'; // Aramex Burnt Orange
  if (t.includes('storage king')) return '#1d4ed8'; // Storage King Blue
  if (t.includes('couriers please')) return '#65a30d'; // CouriersPlease Green
  if (t.includes('startrack')) return '#0369a1'; // StarTrack Blue
  if (t.includes('iron mountain')) return '#475569'; // Iron Mountain Slate
  if (t.includes('depot') || t.includes('hub')) return '#4f46e5'; // Generic Depot/Hub Indigo

  let hash = 0;
  for (let i = 0; i < t.length; i++) {
    hash = (hash * 31 + t.charCodeAt(i)) >>> 0;
  }
  return EXTRA_TYPE_PALETTE[hash % EXTRA_TYPE_PALETTE.length];
}

function buildPinSvgUrl(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36"><path d="M14 1C6.82 1 1 6.82 1 14c0 9.75 13 21 13 21s13-11.25 13-21C27 6.82 21.18 1 14 1z" fill="${color}" stroke="#ffffff" stroke-width="2"/><circle cx="14" cy="14" r="5" fill="#ffffff"/></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function buildOutsidePinSvgUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38"><path d="M15 1C7.27 1 1 7.27 1 15c0 10.5 14 22 14 22s14-11.5 14-22C29 7.27 22.73 1 15 1z" fill="#111827" stroke="#facc15" stroke-width="2.5"/><text x="15" y="19" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="bold" fill="#facc15">!</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function isValidCoord(lat?: number | null, lng?: number | null): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function isInsideAustralia(lat: number, lng: number): boolean {
  return lat >= -44.5 && lat <= -9.0 && lng >= 112.0 && lng <= 159.5;
}

function buildFullAddress(loc: MapPartnerLocation): string {
  return [loc.address1, loc.address2, loc.suburb, loc.state, loc.postCode, 'Australia']
    .filter((part) => Boolean(part && String(part).trim()))
    .join(', ');
}

const AUSTRALIA_CENTER = { lat: -25.2744, lng: 133.7751 };
const AUSTRALIA_BOUNDS = {
  north: -9.0,
  south: -44.5,
  west: 112.0,
  east: 159.5,
};
const GEOCODE_CACHE_KEY = 'partner_locations_geocode_cache_v2';
const OUTSIDE_PIN_COLOR = '#111827';
const AUTO_GEOCODE_THRESHOLD = 25;

interface PartnerLocationsMapProps<T extends MapPartnerLocation> {
  locations: T[];
  isSuperAdmin?: boolean;
  onEditLocation?: (loc: T) => void;
  onCoordsResolved?: (updates: Record<string, { lat: number; lng: number }>) => void;
  heightClassName?: string;
}

export function PartnerLocationsMap<T extends MapPartnerLocation>({
  locations,
  isSuperAdmin,
  onEditLocation,
  onCoordsResolved,
  heightClassName = 'h-[300px]',
}: PartnerLocationsMapProps<T>) {
  const { isLoaded, loadError, authFailure } = useGoogleMapsScript();
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [showFlaggedPanel, setShowFlaggedPanel] = useState<boolean>(false);
  const [showAllLegendTypes, setShowAllLegendTypes] = useState<boolean>(false);
  const [mapInstance, setMapInstance] = useState<google.maps.Map | null>(null);
  const [selectedLoc, setSelectedLoc] = useState<T | null>(null);
  const [geocodedCoords, setGeocodedCoords] = useState<Record<string, { lat: number; lng: number }>>(
    () => {
      if (typeof window === 'undefined') return {};
      try {
        const raw = window.localStorage.getItem(GEOCODE_CACHE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    }
  );

  // Explicit batch geocode + persist state
  const [isGeocoding, setIsGeocoding] = useState<boolean>(false);
  const [geocodeProgress, setGeocodeProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [justSyncedCount, setJustSyncedCount] = useState<number>(0);

  const cancelGeocodeRef = useRef<boolean>(false);
  const failedGeocodeIdsRef = useRef<Set<string>>(new Set());
  const geocoderRef = useRef<google.maps.Geocoder | null>(null);
  const lastFitSignatureRef = useRef<string>('');
  const autoAttemptedSigRef = useRef<string>('');

  // Persist geocoded coords to localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(geocodedCoords));
    } catch {
      // Ignore storage quota errors
    }
  }, [geocodedCoords]);

  // Locations missing valid coordinates
  const missingCoordLocations = useMemo(() => {
    return locations.filter((loc) => {
      if (isValidCoord(loc.latitude, loc.longitude)) return false;
      const cached = geocodedCoords[loc.id];
      if (cached && isInsideAustralia(cached.lat, cached.lng)) return false;
      if (failedGeocodeIdsRef.current.has(loc.id)) return false;
      return buildFullAddress(loc).length > 0;
    });
  }, [locations, geocodedCoords]);

  // Batch geocode & persist resolved coordinates to Firestore so future loads are instant
  const runBatchGeocode = useCallback(
    async (targets: T[]) => {
      if (!isLoaded || authFailure || loadError) return;
      if (typeof window === 'undefined' || !window.google?.maps?.Geocoder) return;
      if (targets.length === 0) return;

      if (!geocoderRef.current) {
        geocoderRef.current = new window.google.maps.Geocoder();
      }

      cancelGeocodeRef.current = false;
      setIsGeocoding(true);
      setJustSyncedCount(0);
      setGeocodeProgress({ done: 0, total: targets.length });

      const BATCH_SIZE = 5;
      const pendingFlush: Record<string, { lat: number; lng: number }> = {};
      let totalResolved = 0;

      const flushBatchToStateAndDb = async (chunk: Record<string, { lat: number; lng: number }>) => {
        const entries = Object.entries(chunk);
        if (entries.length === 0) return;

        setGeocodedCoords((prev) => ({ ...prev, ...chunk }));
        onCoordsResolved?.(chunk);

        if (isSuperAdmin) {
          try {
            const batch = writeBatch(firestore);
            entries.forEach(([docId, coords]) => {
              batch.set(
                doc(firestore, 'partner_locations', docId),
                { latitude: coords.lat, longitude: coords.lng },
                { merge: true }
              );
            });
            await batch.commit();
          } catch (err) {
            console.warn('Could not persist geocoded coordinates to Firestore:', err);
          }
        }
      };

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (cancelGeocodeRef.current) break;
        const slice = targets.slice(i, i + BATCH_SIZE);

        await Promise.all(
          slice.map(
            (loc) =>
              new Promise<void>((resolve) => {
                const address = buildFullAddress(loc);
                geocoderRef.current?.geocode(
                  {
                    address,
                    region: 'AU',
                    componentRestrictions: { country: 'AU' },
                  },
                  (results, status) => {
                    if (cancelGeocodeRef.current) {
                      resolve();
                      return;
                    }
                    if (status === 'OK' && results && results[0]?.geometry?.location) {
                      const pos = results[0].geometry.location;
                      pendingFlush[loc.id] = { lat: pos.lat(), lng: pos.lng() };
                      totalResolved++;
                    } else if (status !== 'OVER_QUERY_LIMIT') {
                      failedGeocodeIdsRef.current.add(loc.id);
                    }
                    resolve();
                  }
                );
              })
          )
        );

        const doneCount = Math.min(targets.length, i + slice.length);
        setGeocodeProgress({ done: doneCount, total: targets.length });

        // Flush every 15 items (or on the final batch) to avoid thrashing 4,000+ markers every 350ms
        if (Object.keys(pendingFlush).length >= 15 || doneCount === targets.length) {
          const snapshot = { ...pendingFlush };
          Object.keys(pendingFlush).forEach((k) => delete pendingFlush[k]);
          await flushBatchToStateAndDb(snapshot);
        }

        if (!cancelGeocodeRef.current && doneCount < targets.length) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }

      setIsGeocoding(false);
      if (totalResolved > 0) {
        setJustSyncedCount(totalResolved);
      }
    },
    [isLoaded, authFailure, loadError, isSuperAdmin, onCoordsResolved]
  );

  // Only auto-geocode small filtered subsets (<= 25 missing); large sets are user-triggered
  useEffect(() => {
    if (!isLoaded || authFailure || loadError || !isExpanded || isGeocoding) return;
    if (missingCoordLocations.length === 0 || missingCoordLocations.length > AUTO_GEOCODE_THRESHOLD) {
      return;
    }
    const sig = missingCoordLocations.map((l) => l.id).join(',');
    if (autoAttemptedSigRef.current === sig) return;
    autoAttemptedSigRef.current = sig;
    runBatchGeocode(missingCoordLocations);
  }, [
    isLoaded,
    authFailure,
    loadError,
    isExpanded,
    isGeocoding,
    missingCoordLocations,
    runBatchGeocode,
  ]);

  // Cancel in-flight geocoding on unmount
  useEffect(() => {
    return () => {
      cancelGeocodeRef.current = true;
    };
  }, []);

  // Resolve coordinates & split Australian pins vs outside-Australia flagged pins
  const { mappableLocations, australianLocations, outsideAustraliaLocations } = useMemo(() => {
    const all: {
      loc: T;
      position: { lat: number; lng: number };
      color: string;
      inAustralia: boolean;
      coordSource: 'stored' | 'geocoded';
    }[] = [];
    const inside: typeof all = [];
    const outside: typeof all = [];

    for (const loc of locations) {
      let position: { lat: number; lng: number } | null = null;
      let coordSource: 'stored' | 'geocoded' = 'stored';

      if (isValidCoord(loc.latitude, loc.longitude)) {
        position = { lat: loc.latitude as number, lng: loc.longitude as number };
        coordSource = 'stored';
      } else if (geocodedCoords[loc.id]) {
        position = geocodedCoords[loc.id];
        coordSource = 'geocoded';
      }

      if (position) {
        const inAustralia = isInsideAustralia(position.lat, position.lng);
        const entry = {
          loc,
          position,
          color: inAustralia ? getPartnerTypeColor(loc.locationType) : OUTSIDE_PIN_COLOR,
          inAustralia,
          coordSource,
        };
        all.push(entry);
        if (inAustralia) {
          inside.push(entry);
        } else {
          outside.push(entry);
        }
      }
    }

    return {
      mappableLocations: all,
      australianLocations: inside,
      outsideAustraliaLocations: outside,
    };
  }, [locations, geocodedCoords]);

  // Unique types present in current filtered locations for legend
  const legendTypes = useMemo(() => {
    const map = new Map<string, { type: string; color: string; count: number }>();
    locations.forEach((loc) => {
      const t = (loc.locationType || 'Partner').trim();
      const existing = map.get(t);
      if (existing) {
        existing.count++;
      } else {
        map.set(t, { type: t, color: getPartnerTypeColor(t), count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [locations]);

  // Pre-build icon URLs per color
  const iconUrlByColor = useMemo(() => {
    const cache = new Map<string, string>();
    cache.set(OUTSIDE_PIN_COLOR, buildOutsidePinSvgUrl());
    legendTypes.forEach((item) => {
      if (!cache.has(item.color)) {
        cache.set(item.color, buildPinSvgUrl(item.color));
      }
    });
    return cache;
  }, [legendTypes]);

  // Fit map bounds to Australian pins only
  const fitBoundsToAustralia = useCallback(() => {
    if (!mapInstance || typeof window === 'undefined' || !window.google?.maps) return;
    if (australianLocations.length === 0) {
      mapInstance.fitBounds(AUSTRALIA_BOUNDS, 24);
      return;
    }
    if (australianLocations.length === 1) {
      mapInstance.setCenter(australianLocations[0].position);
      mapInstance.setZoom(13);
      return;
    }
    const bounds = new window.google.maps.LatLngBounds();
    australianLocations.forEach((item) => bounds.extend(item.position));
    mapInstance.fitBounds(bounds, 40);
  }, [mapInstance, australianLocations]);

  useEffect(() => {
    if (!isExpanded || !mapInstance) return;
    const sig = `${locations.length}:${locations[0]?.id || ''}:${locations[locations.length - 1]?.id || ''}`;
    if (lastFitSignatureRef.current !== sig) {
      lastFitSignatureRef.current = sig;
      fitBoundsToAustralia();
    }
    if (selectedLoc && !locations.some((l) => l.id === selectedLoc.id)) {
      setSelectedLoc(null);
    }
  }, [locations, isExpanded, mapInstance, fitBoundsToAustralia, selectedLoc]);

  const handleInspectFlaggedPin = (item: (typeof outsideAustraliaLocations)[number]) => {
    setSelectedLoc(item.loc);
    if (mapInstance) {
      mapInstance.panTo(item.position);
      mapInstance.setZoom(10);
    }
  };

  const progressPct =
    geocodeProgress.total > 0
      ? Math.round((geocodeProgress.done / geocodeProgress.total) * 100)
      : 0;

  return (
    <div aria-label="Partner locations map" className="border-b border-slate-200/80 bg-white">
      {/* Map Header & Legend Bar */}
      <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-[#095c7b]" />
            <span className="text-xs font-semibold text-slate-700">Network Map</span>
          </div>

          <span className="text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-2 py-0.5 tabular-nums">
            {mappableLocations.length.toLocaleString()} of {locations.length.toLocaleString()} pinned
          </span>

          {outsideAustraliaLocations.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFlaggedPanel((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-md px-2 py-0.5 border transition-colors cursor-pointer tabular-nums',
                showFlaggedPanel
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
              )}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              {outsideAustraliaLocations.length} outside Australia
            </button>
          )}

          {/* Calm, Opt-In Coordinate Sync Action for Large Missing Sets */}
          {!isGeocoding && missingCoordLocations.length > AUTO_GEOCODE_THRESHOLD && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => runBatchGeocode(missingCoordLocations)}
              className="h-6 px-2 text-[11px] gap-1 bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100 font-medium"
              title="Geocode missing addresses and save their lat/lng to Firestore so future loads are instant"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              Geocode &amp; Save {missingCoordLocations.length.toLocaleString()} missing
            </Button>
          )}

          {isGeocoding && (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#095c7b] bg-[#095c7b]/8 border border-[#095c7b]/20 rounded-md px-2 py-0.5 tabular-nums">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>
                Saving coords {geocodeProgress.done.toLocaleString()} /{' '}
                {geocodeProgress.total.toLocaleString()} ({progressPct}%)
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelGeocodeRef.current = true;
                }}
                className="ml-1 text-slate-500 hover:text-red-600 cursor-pointer"
                title="Pause geocoding"
                aria-label="Pause geocoding"
              >
                <Pause className="h-3 w-3" />
              </button>
            </div>
          )}

          {!isGeocoding && justSyncedCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5 tabular-nums">
              <CheckCircle2 className="h-3 w-3" />
              Saved {justSyncedCount.toLocaleString()} coords
            </span>
          )}
        </div>

        {/* Map Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {isExpanded && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fitBoundsToAustralia}
              className="h-7 px-2.5 text-xs gap-1 bg-white border-slate-200 text-slate-700"
            >
              <Maximize2 className="h-3 w-3" />
              Fit Australia
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="h-7 px-2.5 text-xs gap-1 bg-white border-slate-200 text-slate-700"
          >
            {isExpanded ? (
              <>
                Hide Map
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Show Map
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Redesigned Dual Map Legend: Cluster Size Tiers + Partner Pin Colors */}
      {isExpanded && (
        <div
          aria-label="Map legend"
          className="px-4 sm:px-5 py-2 bg-slate-50/40 border-b border-slate-100 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[11px]"
        >
          {/* Cluster Size Tiers */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
              Clusters:
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span
                className="h-3 w-3 rounded-full shrink-0"
                style={{
                  backgroundColor: '#eab308',
                  boxShadow: '0 0 0 2px rgba(234, 179, 8, 0.3)',
                }}
              />
              <span className="tabular-nums font-medium">10–99</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span
                className="h-3 w-3 rounded-full shrink-0"
                style={{
                  backgroundColor: '#ea580c',
                  boxShadow: '0 0 0 2px rgba(234, 88, 12, 0.3)',
                }}
              />
              <span className="tabular-nums font-medium">100–999</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span
                className="h-3 w-3 rounded-full shrink-0"
                style={{
                  backgroundColor: '#c026d3',
                  boxShadow: '0 0 0 2px rgba(192, 38, 211, 0.3)',
                }}
              />
              <span className="tabular-nums font-medium">1,000+</span>
            </span>
            <span className="text-slate-400 hidden sm:inline">· Click or zoom to expand pins</span>
          </div>

          {/* Partner Pin Colors */}
          {legendTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                Pins:
              </span>
              {(showAllLegendTypes ? legendTypes : legendTypes.slice(0, 6)).map((item) => (
                <span
                  key={item.type}
                  className="inline-flex items-center gap-1.5 text-slate-700"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0 ring-1 ring-black/15"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.type}</span>
                </span>
              ))}
              {outsideAustraliaLocations.length > 0 && (
                <span className="inline-flex items-center gap-1 text-slate-800 font-medium">
                  <span
                    className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full text-[10px] font-bold leading-none shrink-0"
                    style={{
                      backgroundColor: '#111827',
                      color: '#facc15',
                    }}
                  >
                    !
                  </span>
                  <span>Outside AU</span>
                </span>
              )}
              {legendTypes.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllLegendTypes((prev) => !prev)}
                  className="text-[#095c7b] hover:underline font-medium cursor-pointer"
                >
                  {showAllLegendTypes ? 'Show fewer' : `+${legendTypes.length - 6} more`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Smooth Progress Bar during Active Geocoding */}
      {isGeocoding && (
        <div className="h-1 w-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-[#095c7b] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Flagged Outside-Australia Locations Review Panel */}
      {showFlaggedPanel && outsideAustraliaLocations.length > 0 && (
        <div className="px-4 sm:px-5 py-3 bg-red-50/70 border-b border-red-200/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-red-800">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
              <span>
                Flagged Locations Outside Australia ({outsideAustraliaLocations.length}) — Excluded
                from auto-zoom so the map stays focused on Australia
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowFlaggedPanel(false)}
              aria-label="Close flagged locations panel"
              className="text-red-500 hover:text-red-700 p-1 rounded-sm cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
            {outsideAustraliaLocations.map((item) => (
              <div
                key={item.loc.id}
                className="bg-white border border-red-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">
                    {item.loc.name}{' '}
                    <span className="font-mono text-[11px] text-[#095c7b]">
                      ({item.loc.internalId})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {item.loc.suburb} {item.loc.state} {item.loc.postCode}
                  </div>
                  <div className="text-[10px] font-mono text-red-600 tabular-nums mt-0.5">
                    {item.position.lat.toFixed(4)}, {item.position.lng.toFixed(4)} ({item.coordSource})
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleInspectFlaggedPin(item)}
                    className="h-7 px-2 text-[11px] border-slate-200"
                    title="Zoom map to this pin"
                  >
                    <Crosshair className="h-3 w-3" />
                  </Button>
                  {isSuperAdmin && onEditLocation && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onEditLocation(item.loc)}
                      className="h-7 px-2 text-[11px] bg-[#095c7b] hover:bg-[#07465e] text-white"
                    >
                      Fix
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Map Viewport */}
      {isExpanded && (
        <div className={cn('relative w-full bg-slate-100', heightClassName)}>
          {loadError || authFailure ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center text-slate-500">
              <AlertCircle className="h-6 w-6 text-amber-500 mb-2" />
              <p className="text-xs font-semibold text-slate-700">
                Google Maps could not be loaded
              </p>
              <p className="text-[11px] text-slate-500 mt-1 max-w-sm">
                Verify that <code className="font-mono">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> is
                configured and authorized for this domain.
              </p>
            </div>
          ) : !isLoaded ? (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
              <span>Loading interactive map...</span>
            </div>
          ) : (
            <GoogleMap
              mapContainerStyle={{ width: '100%', height: '100%' }}
              center={AUSTRALIA_CENTER}
              zoom={4}
              onLoad={(map) => {
                setMapInstance(map);
                map.fitBounds(AUSTRALIA_BOUNDS, 24);
              }}
              onUnmount={() => setMapInstance(null)}
              options={{
                minZoom: 3,
                streetViewControl: false,
                mapTypeControl: false,
                fullscreenControl: true,
              }}
            >
              {/* Clustered Australian Pins for clean national overview & fast rendering */}
              <MarkerClusterer
                options={{
                  averageCenter: true,
                  maxZoom: 11,
                  gridSize: 48,
                }}
              >
                {(clusterer) => (
                  <>
                    {australianLocations.map(({ loc, position, color }) => {
                      const iconUrl = iconUrlByColor.get(color) || buildPinSvgUrl(color);
                      return (
                        <MarkerF
                          key={loc.id}
                          position={position}
                          clusterer={clusterer}
                          title={`${loc.name} (${loc.locationType})`}
                          icon={
                            typeof window !== 'undefined' && window.google?.maps
                              ? {
                                  url: iconUrl,
                                  scaledSize: new window.google.maps.Size(24, 31),
                                  anchor: new window.google.maps.Point(12, 31),
                                }
                              : undefined
                          }
                          onClick={() => setSelectedLoc(loc)}
                        />
                      );
                    })}
                  </>
                )}
              </MarkerClusterer>

              {/* Unclustered Flagged Outside-Australia Pins */}
              {outsideAustraliaLocations.map(({ loc, position }) => {
                const iconUrl = iconUrlByColor.get(OUTSIDE_PIN_COLOR) || buildOutsidePinSvgUrl();
                return (
                  <MarkerF
                    key={`outside-${loc.id}`}
                    position={position}
                    title={`⚠ OUTSIDE AUSTRALIA: ${loc.name} (${loc.locationType})`}
                    zIndex={999}
                    icon={
                      typeof window !== 'undefined' && window.google?.maps
                        ? {
                            url: iconUrl,
                            scaledSize: new window.google.maps.Size(26, 33),
                            anchor: new window.google.maps.Point(13, 33),
                          }
                        : undefined
                    }
                    onClick={() => setSelectedLoc(loc)}
                  />
                );
              })}

              {selectedLoc &&
                (() => {
                  const pos = isValidCoord(selectedLoc.latitude, selectedLoc.longitude)
                    ? {
                        lat: selectedLoc.latitude as number,
                        lng: selectedLoc.longitude as number,
                      }
                    : geocodedCoords[selectedLoc.id];

                  if (!pos) return null;

                  const inAustralia = isInsideAustralia(pos.lat, pos.lng);
                  const addr = [selectedLoc.address1, selectedLoc.address2]
                    .filter(Boolean)
                    .join(', ');

                  return (
                    <InfoWindowF position={pos} onCloseClick={() => setSelectedLoc(null)}>
                      <div className="p-1 max-w-[250px] space-y-1.5 text-slate-800">
                        {!inAustralia && (
                          <div className="flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            Outside Australia ({pos.lat.toFixed(3)}, {pos.lng.toFixed(3)})
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-slate-900 leading-snug">
                              {selectedLoc.name}
                            </p>
                            <p className="text-[11px] font-mono text-[#095c7b] font-semibold">
                              ID: {selectedLoc.internalId}
                            </p>
                          </div>
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 shrink-0"
                            style={{
                              borderColor: getPartnerTypeColor(selectedLoc.locationType),
                              color: getPartnerTypeColor(selectedLoc.locationType),
                            }}
                          >
                            {selectedLoc.locationType}
                          </Badge>
                        </div>

                        <p className="text-[11px] text-slate-600 leading-snug">
                          {addr ? `${addr}, ` : ''}
                          {selectedLoc.suburb} {selectedLoc.state} {selectedLoc.postCode}
                        </p>

                        {selectedLoc.phone && (
                          <a
                            href={`tel:${selectedLoc.phone.replace(/\s+/g, '')}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            {selectedLoc.phone}
                          </a>
                        )}

                        {selectedLoc.lodgingZees && selectedLoc.lodgingZees.length > 0 && (
                          <div className="pt-1 border-t border-slate-100">
                            <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
                              Lodging Zees ({selectedLoc.lodgingZees.length})
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {selectedLoc.lodgingZees.slice(0, 4).map((z) => (
                                <span
                                  key={z.id}
                                  className="text-[10px] font-medium bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded"
                                >
                                  {z.name}
                                </span>
                              ))}
                              {selectedLoc.lodgingZees.length > 4 && (
                                <span className="text-[10px] text-slate-500">
                                  +{selectedLoc.lodgingZees.length - 4} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {isSuperAdmin && onEditLocation && (
                          <div className="pt-1 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => onEditLocation(selectedLoc)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer"
                            >
                              <Edit className="h-3 w-3" />
                              Edit Location
                            </button>
                          </div>
                        )}
                      </div>
                    </InfoWindowF>
                  );
                })()}
            </GoogleMap>
          )}
        </div>
      )}
    </div>
  );
}
