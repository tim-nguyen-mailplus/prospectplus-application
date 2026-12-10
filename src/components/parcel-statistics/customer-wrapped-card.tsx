'use client';

import React from 'react';
import { ArrowUp, MapPin, CalendarDays, Scale } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CustomerWrappedStats } from '@/lib/parcel-statistics-types';
import { AustraliaParcelMap } from './australia-parcel-map';
import { HorizontalShareBars, VerticalPeakChart, formatSharePct } from './parcel-bar-charts';

interface CustomerWrappedCardProps {
  stats: CustomerWrappedStats;
}

export function CustomerWrappedCard({ stats }: CustomerWrappedCardProps) {
  const isAll = stats.rank === 0;

  return (
    <section
      id={stats.id}
      className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 scroll-mt-24 print:break-inside-avoid print:shadow-none"
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={cn(
              'flex-none h-12 w-12 rounded-xl flex items-center justify-center font-bold tabular-nums shadow-sm',
              isAll
                ? 'bg-[#095c7b] text-white text-sm tracking-wide'
                : 'bg-amber-400 text-slate-950 text-lg'
            )}
          >
            {isAll ? 'ALL' : `#${stats.rank}`}
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight truncate">
              {stats.name}
            </h2>
            <p className="text-sm text-slate-600 truncate">{stats.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
          <span className="inline-flex items-center rounded-full bg-[#095c7b]/10 text-[#095c7b] px-3 py-1">
            {stats.totalParcels.toLocaleString()} parcels
          </span>
          {!isAll && (
            <span className="inline-flex items-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1">
              {stats.shareOfNetworkPct.toFixed(1)}% of network
            </span>
          )}
        </div>
      </header>

      {/* Headline Insight Strip */}
      <div className="mt-4 rounded-xl bg-[#095c7b]/[0.05] border border-[#095c7b]/20 px-4 py-3 text-sm leading-relaxed text-slate-800">
        {stats.topState ? (
          <>
            <strong className="font-semibold text-[#095c7b]">{stats.topState}</strong> took{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {formatSharePct(stats.topStatePct)}
            </strong>{' '}
            of parcels.{' '}
          </>
        ) : null}
        <strong className="font-semibold text-[#095c7b]">{stats.peakDay}</strong> was the peak day
        at{' '}
        <strong className="font-semibold text-slate-900 tabular-nums">
          {formatSharePct(stats.peakDayPct)}
        </strong>
        .{' '}
        {stats.interstatePct > 0 && (
          <>
            <strong className="font-semibold text-emerald-700 tabular-nums">
              {Math.round(stats.interstatePct)}%
            </strong>{' '}
            crossed a state border.{' '}
          </>
        )}
        Most common size:{' '}
        <strong className="font-semibold text-amber-700">{stats.mostCommonWeightBand}</strong>.
      </div>

      {/* Main 2-Column Responsive Layout */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Map + Top 5 Destinations */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#095c7b]">
            <MapPin className="h-3.5 w-3.5" />
            <span>Where the parcels went</span>
          </div>

          <AustraliaParcelMap
            stateShares={stats.stateShares}
            hotspots={stats.hotspots}
            totalParcels={stats.totalParcels}
          />

          <p className="text-xs text-slate-500 tabular-nums">
            Shading shows state share of parcels; amber dots mark delivery hotspots.{' '}
            <span className="font-medium text-slate-700">
              {stats.uniqueSuburbsCount.toLocaleString()} unique suburbs reached.
            </span>
          </p>

          <div className="pt-1">
            <h3 className="text-sm font-semibold text-slate-900 mb-2.5">Top 5 destinations</h3>
            <HorizontalShareBars
              items={stats.topDestinations.map((d) => ({
                label: d.label,
                pct: d.pct,
                count: d.count,
              }))}
            />
          </div>
        </div>

        {/* Right: Days of the Week + Weight Distribution */}
        <div className="lg:col-span-6 space-y-6">
          {/* Days of the Week */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#095c7b]">
              <CalendarDays className="h-3.5 w-3.5" />
              <span>Days of the week</span>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white p-4">
              <VerticalPeakChart
                columns={stats.weekdayDistribution.map((w) => ({
                  label: w.day,
                  pct: w.pct,
                  count: w.count,
                  isPeak: w.isPeak,
                }))}
              />
            </div>

            <p className="text-xs text-slate-500 tabular-nums">{stats.busiestPeriodNote}</p>
          </div>

          {/* Weight */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#095c7b]">
              <Scale className="h-3.5 w-3.5" />
              <span>Weight</span>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Parcels by size booked
                </h3>
                <VerticalPeakChart
                  columns={stats.weightBandDistribution.map((b) => ({
                    label: b.band,
                    pct: b.pct,
                    count: b.count,
                    isPeak: b.isPeak,
                  }))}
                />
              </div>

              {stats.kgByState.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <h3 className="text-sm font-semibold text-slate-900 mb-2.5">
                    Where the kilograms went
                  </h3>
                  <HorizontalShareBars
                    compactLabel
                    items={stats.kgByState.map((s) => ({
                      label: s.state,
                      pct: s.pct,
                      count: s.kg,
                    }))}
                  />
                </div>
              )}
            </div>

            <p className="text-xs text-slate-500 tabular-nums">
              Average{' '}
              <span className="font-semibold text-slate-700">{stats.avgKgPerParcel} kg</span> per
              parcel
              {stats.heaviestState ? `; ${stats.heaviestState} received the most weight.` : '.'}
            </p>
          </div>
        </div>
      </div>

      {/* Back to top */}
      <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end print:hidden">
        <a
          href="#parcel-stats-top"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#095c7b] hover:text-[#07475f] transition-colors"
        >
          <ArrowUp className="h-3.5 w-3.5" />
          Back to top
        </a>
      </div>
    </section>
  );
}
