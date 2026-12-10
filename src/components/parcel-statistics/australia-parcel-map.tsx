'use client';

import React, { useState } from 'react';
import { AUSTRALIA_STATE_PATHS } from '@/lib/australia-map-data';
import type {
  AustralianStateCode,
  MapHotspotDot,
  StateShareItem,
} from '@/lib/parcel-statistics-types';

interface AustraliaParcelMapProps {
  stateShares: StateShareItem[];
  hotspots: MapHotspotDot[];
  totalParcels: number;
}

function formatPctLabel(pct: number): string {
  if (pct <= 0) return '0%';
  if (pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export function AustraliaParcelMap({
  stateShares,
  hotspots,
  totalParcels,
}: AustraliaParcelMapProps) {
  const [hoveredState, setHoveredState] = useState<AustralianStateCode | null>(null);
  const [hoveredSpot, setHoveredSpot] = useState<MapHotspotDot | null>(null);

  const shareMap = new Map<AustralianStateCode, StateShareItem>();
  stateShares.forEach((s) => shareMap.set(s.state, s));

  const maxPct = Math.max(1, ...stateShares.map((s) => s.pct));

  return (
    <div className="relative rounded-xl bg-slate-50/80 border border-slate-200/80 p-3">
      <svg
        viewBox="0 0 600 556"
        role="img"
        aria-label="Map of Australia showing where parcels were delivered"
        className="w-full h-auto block select-none"
      >
        {/* State Choropleth Paths */}
        {AUSTRALIA_STATE_PATHS.map((st) => {
          const item = shareMap.get(st.state);
          const pct = item?.pct || 0;
          const intensity = pct > 0 ? 0.14 + (pct / maxPct) * 0.66 : 0.06;
          const isHovered = hoveredState === st.state;

          return (
            <path
              key={st.state}
              d={st.d}
              fill="#095c7b"
              fillOpacity={isHovered ? Math.min(0.92, intensity + 0.14) : intensity}
              stroke="#ffffff"
              strokeWidth={isHovered ? 2.2 : 1.4}
              className="transition-opacity duration-150 cursor-pointer"
              onMouseEnter={() => setHoveredState(st.state)}
              onMouseLeave={() => setHoveredState(null)}
            />
          );
        })}

        {/* Delivery Hotspot Dots */}
        {hotspots.map((spot, idx) => (
          <circle
            key={`${spot.x}-${spot.y}-${idx}`}
            cx={spot.x}
            cy={spot.y}
            r={spot.r}
            fill="#f59e0b"
            fillOpacity={0.72}
            stroke="#ffffff"
            strokeWidth={0.9}
            className="cursor-pointer transition-transform duration-150"
            onMouseEnter={() => setHoveredSpot(spot)}
            onMouseLeave={() => setHoveredSpot(null)}
          />
        ))}

        {/* State Labels */}
        {AUSTRALIA_STATE_PATHS.map((st) => {
          const item = shareMap.get(st.state);
          const pct = item?.pct || 0;
          const intensity = pct > 0 ? 0.14 + (pct / maxPct) * 0.66 : 0.06;
          const useLightText = intensity >= 0.44;

          return (
            <text
              key={`label-${st.state}`}
              x={st.labelX}
              y={st.labelY}
              textAnchor="middle"
              className="pointer-events-none font-bold tabular-nums"
              style={{
                fontSize: '14px',
                fill: useLightText ? '#ffffff' : '#0f172a',
                paintOrder: 'stroke',
                stroke: useLightText ? '#095c7b' : '#ffffff',
                strokeWidth: '3.2px',
                strokeLinejoin: 'round',
              }}
            >
              {st.state} {formatPctLabel(pct)}
            </text>
          );
        })}
      </svg>

      {/* Hover Detail Pill */}
      {(hoveredSpot || hoveredState) && (
        <div className="mt-2 flex items-center justify-between rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs text-slate-700 shadow-sm tabular-nums">
          {hoveredSpot ? (
            <>
              <span className="font-semibold text-slate-900">{hoveredSpot.label}</span>
              <span className="text-[#095c7b] font-semibold">
                {hoveredSpot.count.toLocaleString()} parcels (
                {totalParcels > 0 ? ((hoveredSpot.count / totalParcels) * 100).toFixed(1) : '0.0'}%)
              </span>
            </>
          ) : hoveredState ? (
            <>
              <span className="font-semibold text-slate-900">{hoveredState} Total</span>
              <span className="text-[#095c7b] font-semibold">
                {(shareMap.get(hoveredState)?.count || 0).toLocaleString()} parcels (
                {formatPctLabel(shareMap.get(hoveredState)?.pct || 0)})
              </span>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
