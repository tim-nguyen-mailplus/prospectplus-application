'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  GoogleMap,
  MarkerF,
  PolylineF,
  InfoWindowF,
} from '@react-google-maps/api';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { CustomerScheduledVisit } from '@/lib/run-schedule-types';
import {
  DailyRunStopItem,
  formatTime24To12h,
  addMinutesToTime24,
} from '@/lib/run-schedule-engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Truck,
  KeyRound,
  Maximize2,
  Minimize2,
  AlertCircle,
  Sparkles,
  Plus,
  X,
} from 'lucide-react';

interface RunScheduleMapProps {
  stops: DailyRunStopItem[];
  onCallVisits?: CustomerScheduledVisit[];
  selectedDay: string;
  franchiseeName?: string;
  selectedStopId?: string | null;
  onSelectStop?: (stopId: string | null) => void;
  onAdjustStopTime?: (visitId: string, newTime24: string) => void;
  onToggleOnCallToday?: (visit: CustomerScheduledVisit) => void;
  heightClass?: string;
}

interface GeocodedCoord {
  lat: number;
  lng: number;
}

const DEFAULT_AUSTRALIA_CENTER = { lat: -33.8688, lng: 151.2093 }; // Sydney default

export function RunScheduleMap({
  stops,
  onCallVisits = [],
  selectedDay,
  selectedStopId,
  onSelectStop,
  onAdjustStopTime,
  onToggleOnCallToday,
  heightClass = 'h-[540px]',
}: RunScheduleMapProps) {
  const { isLoaded, loadError, authFailure } = useGoogleMapsScript();
  const mapRef = useRef<google.maps.Map | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const leafletContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapInstanceRef = useRef<any>(null);
  const leafletLayerGroupRef = useRef<any>(null);

  const [geocodedCache, setGeocodedCache] = useState<Record<string, GeocodedCoord>>({});
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [showRouteLines, setShowRouteLines] = useState(true);
  const [showOnCallPins, setShowOnCallPins] = useState(true);
  const [selectedOnCallId, setSelectedOnCallId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [detectedGoogleMapError, setDetectedGoogleMapError] = useState(false);
  const [leafletReady, setLeafletReady] = useState(false);

  // Use clean interactive street map fallback if Google Maps has an auth/referrer/key error on localhost
  const useFallbackStreetMap = Boolean(
    loadError || authFailure || detectedGoogleMapError
  );

  // Detect if Google Maps injects the "This page can't load Google Maps correctly" overlay inside our container
  useEffect(() => {
    if (useFallbackStreetMap || !mapWrapperRef.current) return;

    const observer = new MutationObserver(() => {
      const el = mapWrapperRef.current;
      if (!el) return;
      const text = el.innerText || '';
      if (
        text.includes("This page can't load Google Maps correctly") ||
        text.includes('For development purposes only') ||
        el.querySelector('.dismissButton')
      ) {
        setDetectedGoogleMapError(true);
      }
    });

    observer.observe(mapWrapperRef.current, {
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [useFallbackStreetMap, isLoaded]);

  // Load Leaflet CSS & JS dynamically when fallback street map is active
  useEffect(() => {
    if (!useFallbackStreetMap || typeof window === 'undefined') return;

    if ((window as any).L) {
      setLeafletReady(true);
      return;
    }

    if (!document.getElementById('leaflet-css-cdn')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css-cdn';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const existingScript = document.getElementById(
      'leaflet-js-cdn'
    ) as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', () => setLeafletReady(true));
      return;
    }

    const script = document.createElement('script');
    script.id = 'leaflet-js-cdn';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => setLeafletReady(true);
    document.head.appendChild(script);
  }, [useFallbackStreetMap]);

  // Active stops (exclude skipped today)
  const activeStops = useMemo(
    () => stops.filter((s) => !s.isSkippedToday),
    [stops]
  );

  // Unscheduled On-Call visits (not already active on today's run)
  const unscheduledOnCallVisits = useMemo(() => {
    const activeIds = new Set(activeStops.map((s) => s.id));
    return onCallVisits.filter((v) => !activeIds.has(v.id));
  }, [onCallVisits, activeStops]);

  // Format full address string for a visit/stop
  const getVisitAddressString = useCallback(
    (visit: Pick<CustomerScheduledVisit, 'address' | 'companyName'> & { stopLocationType?: string; stopLocationName?: string }): string => {
      const addr = visit.address;
      if (!addr) return '';
      const streetPart =
        addr.street ||
        (visit.stopLocationType === 'post_office' || visit.stopLocationType === 'bank'
          ? visit.stopLocationName
          : '');
      return [
        streetPart,
        addr.city,
        addr.state,
        addr.zip,
        'Australia',
      ]
        .filter(Boolean)
        .join(', ');
    },
    []
  );

  const getStopGeoKey = useCallback(
    (item: { id: string; customerId: string; stopLocationType?: string; stopLocationName?: string }) => {
      if (item.stopLocationType === 'post_office' || item.stopLocationType === 'bank') {
        return `${item.stopLocationType}_${(item.stopLocationName || item.id).toLowerCase()}`;
      }
      return `cust_${item.customerId}`;
    },
    []
  );

  // Automatically geocode any stops or on-call visits missing lat/lng
  // Uses Google Maps Geocoder when active, with automatic fallback to Nominatim AU geocoding on localhost
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const allCandidates: Array<CustomerScheduledVisit & { stopLocationType?: string; stopLocationName?: string }> = [
      ...activeStops,
      ...unscheduledOnCallVisits,
    ];

    const missingStops = allCandidates.filter((s) => {
      const hasExplicitCoords =
        typeof s.address?.lat === 'number' &&
        !isNaN(s.address.lat) &&
        typeof s.address?.lng === 'number' &&
        !isNaN(s.address.lng);
      if (hasExplicitCoords) return false;
      const geoKey = getStopGeoKey(s);
      if (geocodedCache[geoKey]) return false;
      const addrStr = getVisitAddressString(s);
      return addrStr.length > 8;
    });

    if (missingStops.length === 0) return;

    let cancelled = false;

    async function geocodeMissing() {
      setIsGeocoding(true);
      const nextEntries: Record<string, GeocodedCoord> = {};

      const uniqueByKey = new Map<string, CustomerScheduledVisit & { stopLocationType?: string; stopLocationName?: string }>();
      for (const s of missingStops) {
        const geoKey = getStopGeoKey(s);
        if (!uniqueByKey.has(geoKey)) {
          uniqueByKey.set(geoKey, s);
        }
      }

      const canUseGoogleGeocoder =
        isLoaded &&
        !useFallbackStreetMap &&
        Boolean(window.google?.maps?.Geocoder);
      const googleGeocoder = canUseGoogleGeocoder
        ? new window.google.maps.Geocoder()
        : null;

      for (const [geoKey, stop] of Array.from(uniqueByKey.entries()).slice(0, 14)) {
        if (cancelled) break;
        const address = getVisitAddressString(stop);
        let resolved: GeocodedCoord | null = null;

        // 1. Try Google Geocoder first if available
        if (googleGeocoder) {
          try {
            const result = await new Promise<google.maps.GeocoderResult[] | null>(
              (resolve) => {
                googleGeocoder.geocode(
                  { address, region: 'AU' },
                  (results, status) => {
                    if (status === 'OK' && results && results.length > 0) {
                      resolve(results);
                    } else {
                      resolve(null);
                    }
                  }
                );
              }
            );
            if (result && result[0]?.geometry?.location) {
              resolved = {
                lat: result[0].geometry.location.lat(),
                lng: result[0].geometry.location.lng(),
              };
            }
          } catch {}
        }

        // 2. Fallback to OpenStreetMap Nominatim AU lookup if Google Geocoder is unavailable/restricted on localhost
        if (!resolved) {
          try {
            const resp = await fetch(
              `https://nominatim.openstreetmap.org/search?format=json&countrycodes=au&limit=1&q=${encodeURIComponent(
                address
              )}`
            );
            if (resp.ok) {
              const data = await resp.json();
              if (Array.isArray(data) && data[0]?.lat && data[0]?.lon) {
                resolved = {
                  lat: parseFloat(data[0].lat),
                  lng: parseFloat(data[0].lon),
                };
              }
            }
          } catch {}
        }

        if (resolved && !isNaN(resolved.lat) && !isNaN(resolved.lng)) {
          nextEntries[geoKey] = resolved;
        }
      }

      if (!cancelled && Object.keys(nextEntries).length > 0) {
        setGeocodedCache((prev) => ({ ...prev, ...nextEntries }));
      }
      if (!cancelled) {
        setIsGeocoding(false);
      }
    }

    geocodeMissing();
    return () => {
      cancelled = true;
    };
  }, [
    isLoaded,
    useFallbackStreetMap,
    activeStops,
    unscheduledOnCallVisits,
    geocodedCache,
    getVisitAddressString,
    getStopGeoKey,
  ]);

  // Combine active stops with resolved coordinates
  const mappableStops = useMemo(() => {
    return activeStops
      .map((stop) => {
        const explicitLat =
          stop.address?.lat != null ? Number(stop.address.lat) : NaN;
        const explicitLng =
          stop.address?.lng != null ? Number(stop.address.lng) : NaN;
        const geoKey = getStopGeoKey(stop);
        const cached = geocodedCache[geoKey] || geocodedCache[`cust_${stop.customerId}`];

        let lat = !isNaN(explicitLat) ? explicitLat : cached?.lat;
        let lng = !isNaN(explicitLng) ? explicitLng : cached?.lng;

        if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
          return null;
        }

        // Slight visual offset for Post Office or Bank stops that share a customer's fallback suburb coordinate so pins don't overlap identically
        if (stop.stopLocationType === 'post_office' && isNaN(explicitLat)) {
          lat += 0.0022;
          lng -= 0.0022;
        } else if (stop.stopLocationType === 'bank' && isNaN(explicitLat)) {
          lat -= 0.0022;
          lng += 0.0022;
        }

        return {
          ...stop,
          position: { lat, lng },
        };
      })
      .filter((s): s is DailyRunStopItem & { position: GeocodedCoord } => s !== null);
  }, [activeStops, geocodedCache, getStopGeoKey]);

  // Combine unscheduled On-Call visits with resolved coordinates
  const mappableOnCallVisits = useMemo(() => {
    return unscheduledOnCallVisits
      .map((visit) => {
        const explicitLat =
          visit.address?.lat != null ? Number(visit.address.lat) : NaN;
        const explicitLng =
          visit.address?.lng != null ? Number(visit.address.lng) : NaN;
        const cached = geocodedCache[`cust_${visit.customerId}`];

        const lat = !isNaN(explicitLat) ? explicitLat : cached?.lat;
        const lng = !isNaN(explicitLng) ? explicitLng : cached?.lng;

        if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
          return null;
        }

        return {
          ...visit,
          position: { lat, lng },
        };
      })
      .filter((v): v is CustomerScheduledVisit & { position: GeocodedCoord } => v !== null);
  }, [unscheduledOnCallVisits, geocodedCache]);

  const unmappedStopsCount = activeStops.length - mappableStops.length;

  // Separate AM and PM paths
  const amPath = useMemo(
    () =>
      mappableStops
        .filter((s) => s.effectiveShift === 'AM')
        .map((s) => s.position),
    [mappableStops]
  );

  const pmPath = useMemo(
    () =>
      mappableStops
        .filter((s) => s.effectiveShift === 'PM')
        .map((s) => s.position),
    [mappableStops]
  );

  const selectedStop = useMemo(
    () => mappableStops.find((s) => s.id === selectedStopId) || null,
    [mappableStops, selectedStopId]
  );

  const selectedOnCall = useMemo(
    () => mappableOnCallVisits.find((v) => v.id === selectedOnCallId) || null,
    [mappableOnCallVisits, selectedOnCallId]
  );

  // Fit bounds on Google Map or Leaflet Map
  const fitMapToStops = useCallback(() => {
    const points = [
      ...mappableStops.map((s) => s.position),
      ...(showOnCallPins ? mappableOnCallVisits.map((v) => v.position) : []),
    ];

    if (useFallbackStreetMap && leafletMapInstanceRef.current && (window as any).L) {
      const L = (window as any).L;
      if (points.length === 0) {
        leafletMapInstanceRef.current.setView(
          [DEFAULT_AUSTRALIA_CENTER.lat, DEFAULT_AUSTRALIA_CENTER.lng],
          11
        );
        return;
      }
      const latLngs = points.map((p) => [p.lat, p.lng]);
      const bounds = L.latLngBounds(latLngs);
      leafletMapInstanceRef.current.fitBounds(bounds, {
        padding: [45, 45],
        maxZoom: 15,
      });
      return;
    }

    if (!mapRef.current || !window.google?.maps || points.length === 0) return;
    const bounds = new window.google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    mapRef.current.fitBounds(bounds, 60);
    if (points.length === 1) {
      mapRef.current.setZoom(14);
    }
  }, [mappableStops, mappableOnCallVisits, showOnCallPins, useFallbackStreetMap]);

  useEffect(() => {
    fitMapToStops();
  }, [fitMapToStops]);

  // Initialize & Sync Leaflet Interactive Street Map when useFallbackStreetMap is true
  useEffect(() => {
    if (!useFallbackStreetMap || !leafletReady || !leafletContainerRef.current) return;
    const L = (window as any).L;
    if (!L) return;

    if (!leafletMapInstanceRef.current) {
      const initialCenter =
        mappableStops[0]?.position ||
        mappableOnCallVisits[0]?.position ||
        DEFAULT_AUSTRALIA_CENTER;
      const map = L.map(leafletContainerRef.current, {
        center: [initialCenter.lat, initialCenter.lng],
        zoom: 12,
        zoomControl: true,
      });

      // Clean Carto Voyager street map tiles (high contrast, great for logistics routes)
      L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          subdomains: 'abcd',
          maxZoom: 19,
        }
      ).addTo(map);

      leafletLayerGroupRef.current = L.layerGroup().addTo(map);
      leafletMapInstanceRef.current = map;
    }

    const map = leafletMapInstanceRef.current;
    const layerGroup = leafletLayerGroupRef.current;
    if (!map || !layerGroup) return;

    setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {}
    }, 80);

    layerGroup.clearLayers();

    // Draw AM Route Polyline
    if (showRouteLines && amPath.length > 1) {
      L.polyline(
        amPath.map((p) => [p.lat, p.lng]),
        {
          color: '#d97706',
          weight: 4,
          opacity: 0.85,
        }
      ).addTo(layerGroup);
    }

    // Draw PM Route Polyline
    if (showRouteLines && pmPath.length > 1) {
      L.polyline(
        pmPath.map((p) => [p.lat, p.lng]),
        {
          color: '#095c7b',
          weight: 4,
          opacity: 0.85,
        }
      ).addTo(layerGroup);
    }

    // Draw On-Call Pins
    if (showOnCallPins) {
      mappableOnCallVisits.forEach((visit) => {
        const isSel = selectedOnCallId === visit.id;
        const size = isSel ? 32 : 26;
        const icon = L.divIcon({
          className: 'custom-oncall-pin',
          html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#7c3aed;color:#fff;font-weight:700;font-size:10px;display:flex;align-items:center;justify-content:center;border:${
            isSel ? '3px solid #eaf143' : '2px solid #fff'
          };box-shadow:0 2px 6px rgba(0,0,0,0.28);cursor:pointer;">OC</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const marker = L.marker([visit.position.lat, visit.position.lng], {
          icon,
          zIndexOffset: isSel ? 900 : 10,
        });
        marker.on('click', () => {
          onSelectStop?.(null);
          setSelectedOnCallId(visit.id);
        });
        marker.addTo(layerGroup);
      });
    }

    // Draw Numbered Stop Pins
    mappableStops.forEach((stop) => {
      const isAm = stop.effectiveShift === 'AM';
      const isSel = selectedStopId === stop.id;
      const bg =
        stop.stopLocationType === 'post_office'
          ? '#dc2626'
          : stop.stopLocationType === 'bank'
          ? '#059669'
          : isAm
          ? '#d97706'
          : '#095c7b';
      const size = isSel ? 34 : 28;
      const border = isSel
        ? '3px solid #eaf143'
        : stop.isAdhocToday
        ? '3px solid #7c3aed'
        : '2.5px solid #ffffff';

      const icon = L.divIcon({
        className: 'custom-stop-pin',
        html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;font-weight:700;font-size:${
          isSel ? '13px' : '11px'
        };display:flex;align-items:center;justify-content:center;border:${border};box-shadow:0 2px 6px rgba(0,0,0,0.3);cursor:pointer;">${
          stop.stopNumber
        }</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([stop.position.lat, stop.position.lng], {
        icon,
        zIndexOffset: isSel ? 1000 : stop.stopNumber * 10,
      });
      marker.on('click', () => {
        setSelectedOnCallId(null);
        onSelectStop?.(stop.id);
      });
      marker.addTo(layerGroup);
    });
  }, [
    useFallbackStreetMap,
    leafletReady,
    mappableStops,
    mappableOnCallVisits,
    amPath,
    pmPath,
    showRouteLines,
    showOnCallPins,
    selectedStopId,
    selectedOnCallId,
    onSelectStop,
  ]);

  // Pan to selectedStopId when clicked from the schedule table
  useEffect(() => {
    if (!selectedStopId) return;
    const found = mappableStops.find((s) => s.id === selectedStopId);
    const foundOnCall = mappableOnCallVisits.find((v) => v.id === selectedStopId);
    const targetPos = found?.position || foundOnCall?.position;
    if (!targetPos) return;

    if (found) {
      setSelectedOnCallId(null);
    } else if (foundOnCall) {
      setSelectedOnCallId(foundOnCall.id);
    }

    if (useFallbackStreetMap && leafletMapInstanceRef.current) {
      leafletMapInstanceRef.current.panTo([targetPos.lat, targetPos.lng]);
      return;
    }

    if (mapRef.current) {
      mapRef.current.panTo(targetPos);
      if ((mapRef.current.getZoom() || 12) < 14) {
        mapRef.current.setZoom(14);
      }
    }
  }, [selectedStopId, mappableStops, mappableOnCallVisits, useFallbackStreetMap]);

  // Cleanup Leaflet instance on unmount
  useEffect(() => {
    return () => {
      if (leafletMapInstanceRef.current) {
        try {
          leafletMapInstanceRef.current.remove();
        } catch {}
        leafletMapInstanceRef.current = null;
      }
    };
  }, []);

  // Build Google Maps multi-stop turn-by-turn navigation link
  const googleMapsDirectionsUrl = useMemo(() => {
    if (mappableStops.length === 0) return null;
    const coords = mappableStops
      .slice(0, 10)
      .map((s) => `${s.position.lat},${s.position.lng}`);
    return `https://www.google.com/maps/dir/${coords.join('/')}`;
  }, [mappableStops]);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-full">
      {/* Compact Map Header Bar */}
      <div className="p-2.5 px-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 shrink-0">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
            <MapPin className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <span>{selectedDay} Route Map</span>
              <Badge
                variant="outline"
                className="bg-white text-slate-700 border-slate-200 text-[10px] font-semibold px-1.5 py-0"
              >
                {mappableStops.length} Stop{mappableStops.length === 1 ? '' : 's'}
              </Badge>
            </h3>
            <p className="text-[10px] text-slate-500 hidden sm:block">
              Click any pin for Pickup &amp; Dropoff details or 1-click time adjustment
            </p>
          </div>
        </div>

        {/* Map Legend & Easy Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="hidden 2xl:flex items-center gap-2.5 px-2 py-1 rounded-md bg-white border border-slate-200 text-[10px] font-medium text-slate-700">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-red-600 inline-block" />
              PO
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500 inline-block" />
              AM
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#095c7b] inline-block" />
              PM
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 inline-block" />
              Bank
            </span>
            {unscheduledOnCallVisits.length > 0 && (
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-purple-600 inline-block" />
                OC
              </span>
            )}
          </div>

          {unscheduledOnCallVisits.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowOnCallPins((v) => !v)}
              className={`h-7 px-2 text-[11px] cursor-pointer ${
                showOnCallPins
                  ? 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                  : 'bg-white text-slate-600'
              }`}
              title="Show or hide On-Call / Ad-Hoc customers on the map"
            >
              OC Pins ({unscheduledOnCallVisits.length})
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowRouteLines((v) => !v)}
            className="h-7 px-2 text-[11px] bg-white cursor-pointer"
          >
            {showRouteLines ? 'Hide Lines' : 'Show Lines'}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fitMapToStops}
            className="h-7 px-2 text-[11px] bg-white cursor-pointer"
            title="Zoom map to show all stops"
          >
            Fit All
          </Button>

          {googleMapsDirectionsUrl && (
            <Button
              asChild
              size="sm"
              className="h-7 px-2.5 text-[11px] bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
            >
              <a
                href={googleMapsDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Navigation className="h-3 w-3 mr-1" />
                Navigate
              </a>
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-slate-600"
            onClick={() => setIsExpanded((v) => !v)}
            title={isExpanded ? 'Standard map height' : 'Expand map height'}
            aria-label={isExpanded ? 'Collapse map size' : 'Expand map size'}
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      </div>

      {/* Compact Pin Color Key Sub-bar on smaller desktop screens */}
      <div className="px-3 py-1 bg-white border-b border-slate-100 flex 2xl:hidden flex-wrap items-center gap-3 text-[10px] font-medium text-slate-600 shrink-0">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-red-600 inline-block" />
          Post Office
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 inline-block" />
          Customer (AM)
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-[#095c7b] inline-block" />
          Customer (PM)
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 inline-block" />
          Bank
        </span>
        {unscheduledOnCallVisits.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-purple-600 inline-block" />
            On-Call (OC)
          </span>
        )}
      </div>

      {/* Map Canvas */}
      <div
        ref={mapWrapperRef}
        className={`relative w-full flex-1 ${isExpanded ? 'h-[720px]' : heightClass}`}
      >
        {useFallbackStreetMap ? (
          <>
            <div ref={leafletContainerRef} className="h-full w-full z-0" />

            {/* Floating Popup Card on Fallback Street Map when a Stop or On-Call Pin is selected */}
            {(selectedStop || selectedOnCall) && (
              <div className="absolute top-3 right-3 z-[500] w-72 bg-white rounded-xl shadow-xl border border-slate-200 p-3 space-y-2 text-slate-800">
                {selectedStop ? (
                  <>
                    <div className="flex items-center justify-between gap-1.5 border-b border-slate-100 pb-1.5">
                      <div className="flex items-center gap-1">
                        <Badge
                          className={
                            selectedStop.stopLocationType === 'post_office'
                              ? 'bg-red-600 text-white border-0 text-[11px]'
                              : selectedStop.stopLocationType === 'bank'
                              ? 'bg-emerald-600 text-white border-0 text-[11px]'
                              : selectedStop.effectiveShift === 'AM'
                              ? 'bg-amber-500 text-white border-0 text-[11px]'
                              : 'bg-[#095c7b] text-white border-0 text-[11px]'
                          }
                        >
                          Stop #{selectedStop.stopNumber} •{' '}
                          {selectedStop.stopRole && selectedStop.stopRole !== 'combined'
                            ? `${selectedStop.stopRole.toUpperCase()} (${
                                selectedStop.stopLocationType === 'post_office'
                                  ? 'Post Office'
                                  : selectedStop.stopLocationType === 'bank'
                                  ? 'Bank'
                                  : 'Customer'
                              })`
                            : selectedStop.effectiveShift}
                        </Badge>
                        {selectedStop.isAdhocToday && (
                          <Badge className="bg-purple-600 text-white border-0 text-[10px]">
                            Ad-Hoc Today
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold text-slate-900">
                          {formatTime24To12h(selectedStop.effectiveTime)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectStop?.(null)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <Link
                        href={`/companies/${selectedStop.customerId}`}
                        className="font-bold text-sm text-[#095c7b] hover:underline flex items-center gap-1"
                      >
                        {selectedStop.companyName}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </Link>
                      {selectedStop.stopPoBoxDetails && (
                        <p className="text-[11px] font-semibold text-red-700 mt-0.5">
                          PO Boxes: {selectedStop.stopPoBoxDetails}
                        </p>
                      )}
                      {selectedStop.relatedCompanyNames &&
                        selectedStop.relatedCompanyNames.length > 0 &&
                        (selectedStop.stopLocationType === 'post_office' ||
                          selectedStop.stopLocationType === 'bank') && (
                          <p className="text-[11px] text-slate-700 mt-0.5">
                            <strong>For Customer(s):</strong>{' '}
                            {selectedStop.relatedCompanyNames.join(', ')}
                          </p>
                        )}
                      <p className="text-xs text-slate-600 mt-0.5">
                        {[
                          selectedStop.address?.address1,
                          selectedStop.address?.street,
                          selectedStop.address?.city,
                          selectedStop.address?.zip,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    </div>

                    {selectedStop.pickupStop && selectedStop.dropoffStop && (
                      <div className="rounded bg-slate-50 border border-slate-200 p-1.5 text-[11px] text-slate-700 space-y-0.5">
                        <div>
                          <span className="font-semibold text-slate-900">1. Pickup:</span>{' '}
                          {selectedStop.pickupStop.locationName} (
                          {formatTime24To12h(selectedStop.pickupStop.scheduledTime)})
                        </div>
                        <div>
                          <span className="font-semibold text-slate-900">
                            2. {selectedStop.dropoffStop.action === 'delivery' ? 'Deliver' : 'Dropoff'}:
                          </span>{' '}
                          {selectedStop.dropoffStop.locationName} (
                          {formatTime24To12h(selectedStop.dropoffStop.scheduledTime)})
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1">
                      {selectedStop.servicesPerformed.map((svc, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 bg-slate-100 rounded text-[11px] font-medium text-slate-700"
                        >
                          {svc}
                        </span>
                      ))}
                    </div>

                    {onAdjustStopTime && (
                      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-slate-500">
                          Adjust Time:
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onAdjustStopTime(
                                selectedStop.id,
                                addMinutesToTime24(selectedStop.scheduledTime, -15)
                              )
                            }
                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            -15m
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAdjustStopTime(
                                selectedStop.id,
                                addMinutesToTime24(selectedStop.scheduledTime, 15)
                              )
                            }
                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            +15m
                          </button>
                        </div>
                      </div>
                    )}

                    {selectedStop.isAdhocToday && onToggleOnCallToday && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleOnCallToday(selectedStop);
                          onSelectStop?.(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        Remove from {selectedDay}&apos;s Run
                      </button>
                    )}

                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${selectedStop.position.lat},${selectedStop.position.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-[#095c7b] text-white text-xs font-semibold hover:bg-[#074861]"
                    >
                      <Navigation className="h-3 w-3" />
                      Directions to This Stop
                    </a>
                  </>
                ) : selectedOnCall ? (
                  <>
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <Badge className="bg-purple-600 text-white border-0 text-[11px]">
                        On-Call / Ad-Hoc ({selectedOnCall.shift})
                      </Badge>
                      <button
                        type="button"
                        onClick={() => setSelectedOnCallId(null)}
                        className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div>
                      <Link
                        href={`/companies/${selectedOnCall.customerId}`}
                        className="font-bold text-sm text-[#095c7b] hover:underline flex items-center gap-1"
                      >
                        {selectedOnCall.companyName}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </Link>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {[
                          selectedOnCall.address?.address1,
                          selectedOnCall.address?.street,
                          selectedOnCall.address?.city,
                          selectedOnCall.address?.zip,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    </div>
                    {onToggleOnCallToday && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleOnCallToday(selectedOnCall);
                          setSelectedOnCallId(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-purple-600 text-white text-xs font-bold hover:bg-purple-700 shadow-sm cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add to {selectedDay}&apos;s Run (
                        {formatTime24To12h(selectedOnCall.scheduledTime)})
                      </button>
                    )}
                  </>
                ) : null}
              </div>
            )}
          </>
        ) : !isLoaded ? (
          <div className="h-full w-full flex items-center justify-center bg-slate-50 text-xs text-slate-500">
            Loading interactive run map...
          </div>
        ) : (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={
              mappableStops[0]?.position ||
              mappableOnCallVisits[0]?.position ||
              DEFAULT_AUSTRALIA_CENTER
            }
            zoom={12}
            onLoad={(map) => {
              mapRef.current = map;
              fitMapToStops();
            }}
            options={{
              streetViewControl: false,
              mapTypeControl: false,
              fullscreenControl: true,
              clickableIcons: false,
            }}
          >
            {/* AM Chronological Route Line (Warm Amber) */}
            {showRouteLines && amPath.length > 1 && (
              <PolylineF
                path={amPath}
                options={{
                  strokeColor: '#d97706',
                  strokeOpacity: 0.85,
                  strokeWeight: 4,
                  icons: [
                    {
                      icon: {
                        path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                        scale: 3,
                        strokeColor: '#d97706',
                      },
                      offset: '50%',
                      repeat: '120px',
                    },
                  ],
                }}
              />
            )}

            {/* PM Chronological Route Line (MailPlus Navy) */}
            {showRouteLines && pmPath.length > 1 && (
              <PolylineF
                path={pmPath}
                options={{
                  strokeColor: '#095c7b',
                  strokeOpacity: 0.85,
                  strokeWeight: 4,
                  icons: [
                    {
                      icon: {
                        path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                        scale: 3,
                        strokeColor: '#095c7b',
                      },
                      offset: '50%',
                      repeat: '120px',
                    },
                  ],
                }}
              />
            )}

            {/* Unscheduled On-Call / Ad-Hoc Customer Pins (Purple 'OC' Markers) */}
            {showOnCallPins &&
              mappableOnCallVisits.map((visit) => {
                const isSelected = selectedOnCallId === visit.id;
                return (
                  <MarkerF
                    key={`oncall_${visit.id}`}
                    position={visit.position}
                    onClick={() => {
                      onSelectStop?.(null);
                      setSelectedOnCallId(visit.id);
                    }}
                    zIndex={isSelected ? 998 : 1}
                    label={{
                      text: 'OC',
                      color: '#ffffff',
                      fontWeight: 'bold',
                      fontSize: '10px',
                    }}
                    icon={{
                      path: window.google.maps.SymbolPath.CIRCLE,
                      fillColor: '#7c3aed',
                      fillOpacity: 0.9,
                      strokeColor: isSelected ? '#eaf143' : '#ffffff',
                      strokeWeight: isSelected ? 4 : 2,
                      scale: isSelected ? 15 : 12,
                    }}
                    title={`On-Call / Ad-Hoc: ${visit.companyName} (${visit.servicesPerformed.join(
                      ', '
                    )}) — Click to add to ${selectedDay}'s run`}
                  />
                );
              })}

            {/* Numbered Stop Markers (Post Office, Customer, Bank) */}
            {mappableStops.map((stop) => {
              const isAm = stop.effectiveShift === 'AM';
              const isSelected = selectedStopId === stop.id;
              const fillColor =
                stop.stopLocationType === 'post_office'
                  ? '#dc2626'
                  : stop.stopLocationType === 'bank'
                  ? '#059669'
                  : isAm
                  ? '#d97706'
                  : '#095c7b';

              return (
                <MarkerF
                  key={stop.id}
                  position={stop.position}
                  onClick={() => {
                    setSelectedOnCallId(null);
                    onSelectStop?.(stop.id);
                  }}
                  zIndex={isSelected ? 999 : stop.stopNumber + 10}
                  label={{
                    text: String(stop.stopNumber),
                    color: '#ffffff',
                    fontWeight: 'bold',
                    fontSize: isSelected ? '13px' : '11px',
                  }}
                  icon={{
                    path: window.google.maps.SymbolPath.CIRCLE,
                    fillColor,
                    fillOpacity: 1,
                    strokeColor: isSelected
                      ? '#eaf143'
                      : stop.isAdhocToday
                      ? '#7c3aed'
                      : '#ffffff',
                    strokeWeight: isSelected || stop.isAdhocToday ? 3.5 : 2.5,
                    scale: isSelected ? 16 : 13,
                  }}
                  title={`Stop #${stop.stopNumber}: ${stop.companyName} (${formatTime24To12h(
                    stop.effectiveTime
                  )})`}
                />
              );
            })}

            {/* Selected Scheduled Stop Popup InfoWindow */}
            {selectedStop && (
              <InfoWindowF
                position={selectedStop.position}
                onCloseClick={() => onSelectStop?.(null)}
              >
                <div className="p-1 max-w-[280px] space-y-2 text-slate-800 font-sans">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 pb-1.5">
                    <div className="flex items-center gap-1">
                      <Badge
                        className={
                          selectedStop.stopLocationType === 'post_office'
                            ? 'bg-red-600 text-white border-0 text-[11px]'
                            : selectedStop.stopLocationType === 'bank'
                            ? 'bg-emerald-600 text-white border-0 text-[11px]'
                            : selectedStop.effectiveShift === 'AM'
                            ? 'bg-amber-500 text-white border-0 text-[11px]'
                            : 'bg-[#095c7b] text-white border-0 text-[11px]'
                        }
                      >
                        Stop #{selectedStop.stopNumber} •{' '}
                        {selectedStop.stopRole && selectedStop.stopRole !== 'combined'
                          ? `${selectedStop.stopRole.toUpperCase()} (${
                              selectedStop.stopLocationType === 'post_office'
                                ? 'Post Office'
                                : selectedStop.stopLocationType === 'bank'
                                ? 'Bank'
                                : 'Customer'
                            })`
                          : selectedStop.effectiveShift}
                      </Badge>
                      {selectedStop.isAdhocToday && (
                        <Badge className="bg-purple-600 text-white border-0 text-[10px]">
                          Ad-Hoc Today
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#095c7b]" />
                      {formatTime24To12h(selectedStop.effectiveTime)}
                    </span>
                  </div>

                  <div>
                    <Link
                      href={`/companies/${selectedStop.customerId}`}
                      className="font-bold text-sm text-[#095c7b] hover:underline flex items-center gap-1"
                    >
                      {selectedStop.companyName}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Link>
                    {selectedStop.stopPoBoxDetails && (
                      <p className="text-[11px] font-semibold text-red-700 mt-0.5">
                        PO Boxes: {selectedStop.stopPoBoxDetails}
                      </p>
                    )}
                    {selectedStop.relatedCompanyNames &&
                      selectedStop.relatedCompanyNames.length > 0 &&
                      (selectedStop.stopLocationType === 'post_office' ||
                        selectedStop.stopLocationType === 'bank') && (
                        <p className="text-[11px] text-slate-700 mt-0.5">
                          <strong>For Customer(s):</strong>{' '}
                          {selectedStop.relatedCompanyNames.join(', ')}
                        </p>
                      )}
                    <p className="text-xs text-slate-600 mt-0.5">
                      {[
                        selectedStop.address?.address1,
                        selectedStop.address?.street,
                        selectedStop.address?.city,
                        selectedStop.address?.zip,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  </div>

                  {selectedStop.pickupStop && selectedStop.dropoffStop && (
                    <div className="rounded bg-slate-50 border border-slate-200 p-1.5 text-[11px] text-slate-700 space-y-0.5">
                      <div>
                        <span className="font-semibold text-slate-900">1. Pickup:</span>{' '}
                        {selectedStop.pickupStop.locationName} (
                        {formatTime24To12h(selectedStop.pickupStop.scheduledTime)})
                      </div>
                      <div>
                        <span className="font-semibold text-slate-900">
                          2. {selectedStop.dropoffStop.action === 'delivery' ? 'Deliver' : 'Dropoff'}:
                        </span>{' '}
                        {selectedStop.dropoffStop.locationName} (
                        {formatTime24To12h(selectedStop.dropoffStop.scheduledTime)})
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1">
                    {selectedStop.servicesPerformed.map((svc, idx) => (
                      <span
                        key={idx}
                        className="px-1.5 py-0.5 bg-slate-100 rounded text-[11px] font-medium text-slate-700"
                      >
                        {svc}
                      </span>
                    ))}
                  </div>

                  {selectedStop.accessNotes && (
                    <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded p-1.5 flex items-start gap-1">
                      <KeyRound className="h-3 w-3 text-amber-600 shrink-0 mt-0.5" />
                      <span>{selectedStop.accessNotes}</span>
                    </div>
                  )}

                  {selectedStop.effectiveOperatorName && (
                    <div className="text-[11px] text-slate-600 flex items-center gap-1">
                      <Truck className="h-3 w-3 text-[#095c7b]" />
                      <span>Driver: {selectedStop.effectiveOperatorName}</span>
                    </div>
                  )}

                  {onAdjustStopTime && (
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1">
                      <span className="text-[11px] font-medium text-slate-500">
                        Adjust Time:
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onAdjustStopTime(
                              selectedStop.id,
                              addMinutesToTime24(selectedStop.scheduledTime, -15)
                            )
                          }
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          -15m
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAdjustStopTime(
                              selectedStop.id,
                              addMinutesToTime24(selectedStop.scheduledTime, 15)
                            )
                          }
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          +15m
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedStop.isAdhocToday && onToggleOnCallToday && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleOnCallToday(selectedStop);
                        onSelectStop?.(null);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      Remove from {selectedDay}&apos;s Run
                    </button>
                  )}

                  <div className="pt-0.5">
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${selectedStop.position.lat},${selectedStop.position.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-[#095c7b] text-white text-xs font-semibold hover:bg-[#074861]"
                    >
                      <Navigation className="h-3 w-3" />
                      Directions to This Stop
                    </a>
                  </div>
                </div>
              </InfoWindowF>
            )}

            {/* Selected On-Call / Ad-Hoc Customer Popup InfoWindow */}
            {selectedOnCall && (
              <InfoWindowF
                position={selectedOnCall.position}
                onCloseClick={() => setSelectedOnCallId(null)}
              >
                <div className="p-1 max-w-[280px] space-y-2 text-slate-800 font-sans">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                    <Badge className="bg-purple-600 text-white border-0 text-[11px]">
                      On-Call / Ad-Hoc ({selectedOnCall.shift})
                    </Badge>
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-purple-600" />
                      {formatTime24To12h(selectedOnCall.scheduledTime)}
                    </span>
                  </div>

                  <div>
                    <Link
                      href={`/companies/${selectedOnCall.customerId}`}
                      className="font-bold text-sm text-[#095c7b] hover:underline flex items-center gap-1"
                    >
                      {selectedOnCall.companyName}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Link>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {[
                        selectedOnCall.address?.address1,
                        selectedOnCall.address?.street,
                        selectedOnCall.address?.city,
                        selectedOnCall.address?.zip,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {selectedOnCall.servicesPerformed.map((svc, idx) => (
                      <span
                        key={idx}
                        className="px-1.5 py-0.5 bg-purple-50 border border-purple-200 rounded text-[11px] font-medium text-purple-800"
                      >
                        {svc} (Ad-Hoc)
                      </span>
                    ))}
                  </div>

                  {onToggleOnCallToday && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleOnCallToday(selectedOnCall);
                        setSelectedOnCallId(null);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-purple-600 text-white text-xs font-bold hover:bg-purple-700 shadow-sm cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add to {selectedDay}&apos;s Run (
                      {formatTime24To12h(selectedOnCall.scheduledTime)})
                    </button>
                  )}
                </div>
              </InfoWindowF>
            )}
          </GoogleMap>
        )}

        {/* Overlay Status Pill if geocoding addresses in background */}
        {isGeocoding && (
          <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur px-3 py-1.5 rounded-full shadow-md border border-slate-200 text-xs font-medium text-slate-700 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#095c7b] animate-pulse" />
            Locating customer addresses on map...
          </div>
        )}
      </div>

      {/* Footer Notice if some customers are missing street addresses */}
      {unmappedStopsCount > 0 && !isGeocoding && (
        <div className="px-4 py-2 bg-amber-50/70 border-t border-amber-200/60 text-xs text-amber-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            {unmappedStopsCount} scheduled customer{unmappedStopsCount === 1 ? ' does' : 's do'} not have a street address saved on their profile yet.
          </span>
          <span className="text-[11px] text-amber-700">
            Click the customer&apos;s name to add their address
          </span>
        </div>
      )}
    </div>
  );
}
