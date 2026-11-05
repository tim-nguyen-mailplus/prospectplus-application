'use client';

import React, { useState, useEffect, useCallback } from 'react';
import type { Lead, Franchisee, LeadTerritoryAudit } from '@/lib/types';
import { 
  evaluateLeadTerritory, 
  type TerritoryAuditResult 
} from '@/lib/territory-distance-utils';
import { getAllFranchisees, saveLeadTerritoryAudit } from '@/services/firebase';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { isFranchiseeRole } from '@/lib/lead-permissions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Compass, 
  ShieldCheck, 
  AlertTriangle, 
  Users, 
  CheckCircle2, 
  RefreshCw, 
  Play, 
  Navigation, 
  MapPin, 
  Building2,
  Calendar,
  UserCheck,
  ExternalLink
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Link from 'next/link';

interface TerritoryCoverageBannerProps {
  lead: Lead;
  onLeadUpdated?: (updatedLead: Lead) => void;
  className?: string;
}

// Module-level cache for franchisees list to avoid refetching on each button click
let cachedFranchisees: Franchisee[] | null = null;

export function TerritoryCoverageBanner({
  lead,
  onLeadUpdated,
  className,
}: TerritoryCoverageBannerProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const audit = lead.territoryAudit;
  const isFranchisee = isFranchiseeRole(userProfile);

  // Analysis executor: calculates and persists to Firestore leads collection
  const handleRunAnalysis = useCallback(async () => {
    if (isFranchisee) return;
    setIsAnalyzing(true);
    try {
      if (!cachedFranchisees) {
        cachedFranchisees = await getAllFranchisees();
      }

      // Filter out corporate MailPlus holding pen
      const activeFranchisees = cachedFranchisees.filter(
        (f) =>
          f.internalId !== '435' &&
          f.id !== '435' &&
          !f.name?.toLowerCase().includes('mailplus pty')
      );

      const result: TerritoryAuditResult = evaluateLeadTerritory(lead, activeFranchisees);

      const auditData: LeadTerritoryAudit = {
        matchType: result.matchType,
        distanceOutsideKm: result.distanceOutsideKm,
        distanceTier: result.distanceTier,
        matchedFranchisees: result.matchedFranchisees,
        nearestFranchisee: result.nearestFranchisee,
        nearestSuburb: result.nearestSuburb,
        coordinates: result.coordinates,
        analyzedAt: new Date().toISOString(),
        analyzedBy: userProfile?.name || userProfile?.email || 'Admin',
      };

      // 1. Persist directly to Firestore lead document
      await saveLeadTerritoryAudit(lead.id, auditData, userProfile?.name || userProfile?.email);

      // 2. Propagate to parent state so UI updates immediately
      const updatedLead: Lead = {
        ...lead,
        territoryAudit: auditData,
      };

      if (onLeadUpdated) {
        onLeadUpdated(updatedLead);
      }

      toast({
        title: 'Territory Evaluated & Saved',
        description:
          result.matchType === 'multiple_zees'
            ? `Lead is covered by ${result.matchedFranchisees.length} servicing franchisees.`
            : result.matchType === 'single_zee'
            ? `Lead matches territory of ${result.matchedFranchisees[0]?.name}.`
            : result.matchType === 'out_of_territory'
            ? `Lead is outside territory by ${result.distanceOutsideKm} km.`
            : 'Territory coverage evaluated.',
      });
    } catch (error) {
      console.error('Failed to run territory analysis:', error);
      toast({
        variant: 'destructive',
        title: 'Analysis Error',
        description: 'Failed to analyze territory coverage for this lead.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  }, [lead, onLeadUpdated, userProfile, toast, isFranchisee]);

  // Format date helper
  const formattedAnalyzedDate = audit?.analyzedAt
    ? (() => {
        try {
          const d = new Date(audit.analyzedAt);
          return d.toLocaleDateString('en-AU', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
        } catch {
          return audit.analyzedAt;
        }
      })()
    : null;

  // Case 1: Analysis not yet performed
  if (!audit) {
    return (
      <div
        className={cn(
          'rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 transition-all duration-200 mt-4',
          className
        )}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-sky-100 text-[#095c7b] shrink-0">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-slate-800">Territory Coverage</h4>
                <Badge variant="outline" className="text-[10px] text-slate-500 bg-white">
                  Not Analyzed
                </Badge>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Check whether this lead is inside a franchisee territory, overlaps multiple zees, or is out of territory with border distance.
              </p>
            </div>
          </div>

          {!isFranchisee && (
            <Button
              size="sm"
              onClick={handleRunAnalysis}
              disabled={isAnalyzing}
              className="w-full sm:w-auto shrink-0 bg-[#095c7b] hover:bg-[#074b64] text-white text-xs h-8 px-3 shadow-sm"
            >
              {isAnalyzing ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 mr-1.5 fill-current" />
                  Analyze Territory
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Case 2: Analysis exists
  const isMultiple = audit.matchType === 'multiple_zees';
  const isSingle = audit.matchType === 'single_zee';
  const isOOT = audit.matchType === 'out_of_territory';
  const isMissing = audit.matchType === 'missing_address';
  const isNearBorder = isOOT && audit.distanceOutsideKm <= 15;

  return (
    <div
      className={cn(
        'rounded-xl border transition-all duration-200 p-4 mt-4 shadow-sm',
        isSingle && 'border-emerald-200 bg-emerald-50/40',
        isMultiple && 'border-purple-200 bg-purple-50/40',
        isOOT && !isNearBorder && 'border-rose-200 bg-rose-50/40',
        isNearBorder && 'border-amber-200 bg-amber-50/40',
        isMissing && 'border-slate-200 bg-slate-50',
        className
      )}
    >
      {/* Header bar */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200/60">
        <div className="flex items-start gap-2.5">
          <div
            className={cn(
              'p-2 rounded-lg shrink-0 mt-0.5',
              isSingle && 'bg-emerald-100 text-emerald-700',
              isMultiple && 'bg-purple-100 text-purple-700',
              isOOT && !isNearBorder && 'bg-rose-100 text-rose-700',
              isNearBorder && 'bg-amber-100 text-amber-700',
              isMissing && 'bg-slate-200 text-slate-600'
            )}
          >
            {isSingle && <ShieldCheck className="h-4 w-4" />}
            {isMultiple && <Users className="h-4 w-4" />}
            {isOOT && <AlertTriangle className="h-4 w-4" />}
            {isMissing && <Compass className="h-4 w-4" />}
          </div>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Territory Coverage
              </span>

              {/* Status Badge */}
              {isSingle && (
                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border-emerald-300 text-xs font-semibold">
                  <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600" />
                  Single Zee Match
                </Badge>
              )}

              {isMultiple && (
                <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-200 border-purple-300 text-xs font-semibold">
                  <Users className="w-3 h-3 mr-1 text-purple-600" />
                  Multiple Franchisees ({audit.matchedFranchisees.length})
                </Badge>
              )}

              {isNearBorder && (
                <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-200 border-amber-300 text-xs font-semibold">
                  <AlertTriangle className="w-3 h-3 mr-1 text-amber-600" />
                  Near Border ({audit.distanceOutsideKm.toFixed(1)} km)
                </Badge>
              )}

              {isOOT && !isNearBorder && (
                <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-200 border-rose-300 text-xs font-semibold">
                  <AlertTriangle className="w-3 h-3 mr-1 text-rose-600" />
                  Out of Territory ({audit.distanceOutsideKm.toFixed(1)} km)
                </Badge>
              )}

              {isMissing && (
                <Badge variant="outline" className="text-slate-600 border-slate-300 text-xs">
                  Missing Address
                </Badge>
              )}
            </div>

            {/* Quick summary line */}
            <p className="text-xs text-slate-600 mt-1">
              {isSingle && (
                <>
                  Serviced by <span className="font-semibold text-slate-900">{audit.matchedFranchisees[0]?.name}</span> ({audit.matchedFranchisees[0]?.internalId}).
                </>
              )}
              {isMultiple && (
                <>
                  Falls inside the overlapping territory of {audit.matchedFranchisees.length} active franchisees.
                </>
              )}
              {isOOT && (
                <>
                  Address is <span className="font-bold text-slate-900">{audit.distanceOutsideKm.toFixed(1)} km</span> outside the nearest franchisee service boundary.
                </>
              )}
              {isMissing && 'Please add a suburb or postcode to evaluate territory.'}
            </p>
          </div>
        </div>

        {/* Re-evaluate button */}
        {!isFranchisee && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleRunAnalysis}
            disabled={isAnalyzing}
            className="h-7 px-2.5 text-xs bg-white/90 hover:bg-white text-slate-700 border-slate-300 shadow-2xs shrink-0"
            title="Re-run territory evaluation"
          >
            <RefreshCw className={cn('h-3 w-3 mr-1.5', isAnalyzing && 'animate-spin')} />
            Re-evaluate
          </Button>
        )}
      </div>

      {/* Details Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-1 text-xs">
        {/* Metric 1: Distance to Territory */}
        <div className="bg-white/80 rounded-lg p-2.5 border border-slate-200/70">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Boundary Distance:</span>
            {isOOT ? (
              <span className="font-bold font-mono text-slate-900 text-xs">
                {audit.distanceOutsideKm.toFixed(1)} km outside
              </span>
            ) : isSingle || isMultiple ? (
              <span className="font-semibold text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" /> 0.0 km (Inside Territory)
              </span>
            ) : (
              <span className="text-slate-400">&mdash;</span>
            )}
          </div>
        </div>

        {/* Metric 2: Nearest Franchisee */}
        <div className="bg-white/80 rounded-lg p-2.5 border border-slate-200/70">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">
              {isOOT ? 'Nearest Zee:' : 'Assigned/Matched Zee:'}
            </span>
            <span className="font-semibold text-slate-900 truncate max-w-[150px] text-right">
              {isOOT && audit.nearestFranchisee ? (
                `${audit.nearestFranchisee.name} (${audit.nearestFranchisee.internalId})`
              ) : isSingle && audit.matchedFranchisees[0] ? (
                `${audit.matchedFranchisees[0].name} (${audit.matchedFranchisees[0].internalId})`
              ) : isMultiple ? (
                `${audit.matchedFranchisees.length} matching`
              ) : (
                '&mdash;'
              )}
            </span>
          </div>
        </div>

        {/* Metric 3: Closest Covered Suburb (if OOT) */}
        {isOOT && audit.nearestSuburb && (
          <div className="bg-white/80 rounded-lg p-2.5 border border-slate-200/70 sm:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                Closest Territory Suburb:
              </span>
              <span className="font-semibold text-slate-800">
                {audit.nearestSuburb.suburb} {audit.nearestSuburb.postcode} ({audit.nearestSuburb.state})
              </span>
            </div>
          </div>
        )}

        {/* Metric 4: Matched Franchisees List (if Multiple Zees) */}
        {isMultiple && audit.matchedFranchisees.length > 0 && (
          <div className="bg-white/80 rounded-lg p-2.5 border border-slate-200/70 sm:col-span-2 space-y-1.5">
            <span className="text-slate-500 font-medium block">Covering Franchisees:</span>
            <div className="flex flex-wrap gap-1.5">
              {audit.matchedFranchisees.map((f) => (
                <Badge
                  key={f.internalId}
                  variant="outline"
                  className="bg-purple-50 text-purple-700 border-purple-200 text-xs py-0.5 px-2 font-medium"
                >
                  <Building2 className="h-3 w-3 mr-1 opacity-70" />
                  {f.name} ({f.internalId})
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Audit Metadata */}
      <div className="flex items-center justify-between mt-3 pt-2 text-[11px] text-slate-400 border-t border-slate-200/50">
        <span className="flex items-center gap-1">
          <Calendar className="h-3 w-3" />
          {formattedAnalyzedDate ? `Evaluated ${formattedAnalyzedDate}` : 'Evaluation stored in database'}
        </span>
        {audit.analyzedBy && (
          <span className="flex items-center gap-1">
            <UserCheck className="h-3 w-3" />
            {audit.analyzedBy}
          </span>
        )}
      </div>
    </div>
  );
}
