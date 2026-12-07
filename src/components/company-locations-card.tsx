'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building,
  Check,
  ChevronDown,
  ChevronUp,
  Edit,
  Inbox,
  Info,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { CopyButton } from '@/components/ui/copy-button';
import { ClosestAusPostBanner } from '@/components/closest-auspost-banner';
import { TerritoryCoverageBanner } from '@/components/territory-coverage-banner';
import { cn } from '@/lib/utils';
import type { Address, Lead, TaggedAddress } from '@/lib/types';
import type { LocalMileCompanyStatusResponse } from '@/services/localmile-company-service';

type AddressCategory = 'all' | 'h2h' | 'postal' | 'am_street' | 'other';

const DEFAULT_VISIBLE_LOCATIONS = 6;

function classifyAddressTag(tag?: string): Exclude<AddressCategory, 'all'> {
  const normalized = (tag || '').trim().toLowerCase();
  if (normalized.includes('h2h')) return 'h2h';
  if (
    normalized === 'postal address' ||
    normalized === 'postal' ||
    normalized === 'po box' ||
    normalized === 'additional po box'
  ) {
    return 'postal';
  }
  if (normalized === 'am street') return 'am_street';
  return 'other';
}

function getTagBadgeClasses(category: Exclude<AddressCategory, 'all'>): string {
  switch (category) {
    case 'h2h':
      return 'bg-emerald-50 text-emerald-800 ring-emerald-600/20';
    case 'postal':
      return 'bg-[#095c7b]/10 text-[#095c7b] ring-[#095c7b]/20';
    case 'am_street':
      return 'bg-slate-100 text-slate-700 ring-slate-300/60';
    default:
      return 'bg-slate-100 text-slate-700 ring-slate-300/60';
  }
}

export interface CompanyLocationsCardProps {
  lead: Lead;
  fullAddressStr: string;
  isCompanyProfile: boolean;
  isFranchiseeUser: boolean;
  isFranchiseeCompanyProfileLocked: boolean;
  isSigned: boolean;
  userIsFranchiseeRole: boolean;
  canEditAddress: boolean;
  canBtn: (btnName: string) => boolean;
  partnerLocationName: string | null;
  ausPostParentLpoId: string | null;
  ausPostLpoName: string | null;
  ausPostLpoCompany: Lead | null;
  lpoConnectActive: boolean;
  localMileStatus: LocalMileCompanyStatusResponse | null;
  isSyncingLocalMileAddress: boolean;
  showLocationDiagnostics: boolean;
  setShowLocationDiagnostics: (open: boolean) => void;
  formatAddressString: (address?: Address) => string;
  onOpenAddressDialog: () => void;
  onOpenPostalDialog: () => void;
  onOpenEmailAleyna: (type: string, fields?: string[]) => void;
  onOpenRequestProfileChange: (field: string) => void;
  onVerifyAddress: (addressStr: string) => void;
  onAddAdditionalAddress: () => void;
  onEditAdditionalAddress: (addr: TaggedAddress) => void;
  onDeleteAdditionalAddress: (addrId: string) => void;
  onSetBillingAddress: (type: string, addr?: TaggedAddress) => Promise<void>;
  onSyncAddressWithLocalMile: () => void;
  onLeadUpdated: (updatedLead: Lead) => void;
}

export function CompanyLocationsCard({
  lead,
  fullAddressStr,
  isCompanyProfile,
  isFranchiseeUser,
  isFranchiseeCompanyProfileLocked,
  isSigned,
  userIsFranchiseeRole,
  canEditAddress,
  canBtn,
  partnerLocationName,
  ausPostParentLpoId,
  ausPostLpoName,
  ausPostLpoCompany,
  lpoConnectActive,
  localMileStatus,
  isSyncingLocalMileAddress,
  showLocationDiagnostics,
  setShowLocationDiagnostics,
  formatAddressString,
  onOpenAddressDialog,
  onOpenPostalDialog,
  onOpenEmailAleyna,
  onOpenRequestProfileChange,
  onVerifyAddress,
  onAddAdditionalAddress,
  onEditAdditionalAddress,
  onDeleteAdditionalAddress,
  onSetBillingAddress,
  onSyncAddressWithLocalMile,
  onLeadUpdated,
}: CompanyLocationsCardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<AddressCategory>('all');
  const [showAllLocations, setShowAllLocations] = useState(false);

  const additionalAddresses = lead.additionalAddresses || [];
  const hasPrimarySite = Boolean(fullAddressStr && fullAddressStr !== 'No address available' && fullAddressStr !== 'N/A');
  const hasPrimaryPostal = Boolean(lead.postalAddress?.street || lead.postalAddress?.address1);
  const totalLocationsCount = (hasPrimarySite ? 1 : 0) + (hasPrimaryPostal ? 1 : 0) + additionalAddresses.length;

  const categoryCounts = useMemo(() => {
    const counts: Record<Exclude<AddressCategory, 'all'>, number> = {
      h2h: 0,
      postal: 0,
      am_street: 0,
      other: 0,
    };
    for (const addr of additionalAddresses) {
      counts[classifyAddressTag(addr.tag)] += 1;
    }
    return counts;
  }, [additionalAddresses]);

  const categoryTabs = useMemo(() => {
    const tabs: { key: AddressCategory; label: string; count: number }[] = [
      { key: 'all', label: 'All', count: additionalAddresses.length },
    ];
    if (categoryCounts.h2h > 0) tabs.push({ key: 'h2h', label: 'H2H Delivery', count: categoryCounts.h2h });
    if (categoryCounts.postal > 0) tabs.push({ key: 'postal', label: 'Postal / PO Box', count: categoryCounts.postal });
    if (categoryCounts.am_street > 0) tabs.push({ key: 'am_street', label: 'AM Street', count: categoryCounts.am_street });
    if (categoryCounts.other > 0) tabs.push({ key: 'other', label: 'Other', count: categoryCounts.other });
    return tabs;
  }, [additionalAddresses.length, categoryCounts]);

  const filteredAddresses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return additionalAddresses.filter((addr) => {
      if (activeCategory !== 'all' && classifyAddressTag(addr.tag) !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        addr.tag,
        addr.address1,
        addr.attention,
        addr.street,
        addr.city,
        addr.state,
        addr.zip,
        addr.partnerLocationName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [additionalAddresses, activeCategory, searchQuery]);

  const isFiltering = Boolean(searchQuery.trim()) || activeCategory !== 'all';
  const hasHiddenOverflow = !isFiltering && !showAllLocations && filteredAddresses.length > DEFAULT_VISIBLE_LOCATIONS;
  const visibleAddresses = hasHiddenOverflow
    ? filteredAddresses.slice(0, DEFAULT_VISIBLE_LOCATIONS)
    : filteredAddresses;

  const canModifyAdditional = !isFranchiseeUser && canEditAddress;

  // LocalMile sync check
  const lmAddr = localMileStatus?.address;
  const cleanCmp = (v?: string) => (v && v !== 'undefined' ? v.trim().toLowerCase() : '');
  const leadAddrObj: any = typeof lead.address === 'object' && lead.address ? lead.address : {};
  const isLmOutOfSync = Boolean(
    localMileStatus?.exists &&
      lmAddr &&
      (cleanCmp(lmAddr.street) !== cleanCmp(leadAddrObj.street || (lead as any).street) ||
        cleanCmp(lmAddr.address1) !== cleanCmp(leadAddrObj.address1) ||
        cleanCmp(lmAddr.city) !== cleanCmp(leadAddrObj.city || (lead as any).city) ||
        cleanCmp(lmAddr.state) !== cleanCmp(leadAddrObj.state || (lead as any).state) ||
        cleanCmp(lmAddr.zip) !== cleanCmp(leadAddrObj.zip || (lead as any).zip))
  );
  const lmFormattedStr = lmAddr
    ? [lmAddr.address1, lmAddr.street, [lmAddr.city, lmAddr.state, lmAddr.zip].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <Card className="bg-white border-slate-200/80 shadow-xs overflow-hidden">
      <CardHeader className="py-3.5 px-5 bg-slate-50/70 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <CardTitle className="font-sans flex items-center gap-2.5 text-sm sm:text-base font-bold text-slate-900">
            <span className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            Locations &amp; Territory Coverage
          </CardTitle>
          {totalLocationsCount > 0 && (
            <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums ring-1 ring-inset ring-slate-200/80">
              {totalLocationsCount} {totalLocationsCount === 1 ? 'Location' : 'Locations'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isFranchiseeUser ? (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 shadow-2xs"
              onClick={() =>
                isFranchiseeCompanyProfileLocked
                  ? onOpenRequestProfileChange('Site Address')
                  : onOpenEmailAleyna('edit_lead', ['Site Address'])
              }
            >
              <Mail className="mr-1.5 h-3 w-3 text-[#095c7b]" />
              Request Address Change
            </Button>
          ) : (
            (!isCompanyProfile || canBtn('btnEditSignedAddress')) && (
              <>
                {(isSigned ? canBtn('btnEditSignedAddress') : !userIsFranchiseeRole) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs font-semibold bg-white shadow-2xs"
                    onClick={onOpenAddressDialog}
                  >
                    <Edit className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                    Edit Site
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs font-semibold bg-white shadow-2xs"
                    onClick={() => onOpenEmailAleyna('edit_site')}
                  >
                    <Mail className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                    Request Site Edit
                  </Button>
                )}
                {(!isSigned || canBtn('btnEditSignedAddress')) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs font-semibold bg-white shadow-2xs"
                    onClick={onOpenPostalDialog}
                  >
                    <Inbox className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                    {lead.postalAddress?.street ? 'Edit Postal' : 'Add Postal'}
                  </Button>
                )}
              </>
            )
          )}
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-5">
        {/* Zone 1: Primary Site & Primary Postal Side-by-Side */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Site Address Box */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                  Primary Site Address
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md"
                    onClick={() => onVerifyAddress(fullAddressStr)}
                    title="Verify Address on Map"
                    aria-label="Verify primary site address on map"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </Button>
                  <CopyButton
                    textToCopy={fullAddressStr}
                    className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md"
                    iconClassName="h-3.5 w-3.5"
                  />
                </div>
              </div>
              {typeof lead.address === 'object' && lead.address?.attention && (
                <p className="text-xs font-semibold text-[#095c7b]">
                  Attention: {lead.address.attention}
                </p>
              )}
              <p className="text-sm font-medium text-slate-800 leading-relaxed break-words tabular-nums">
                {fullAddressStr || 'No site address configured'}
              </p>
            </div>

            <div className="pt-2.5 border-t border-slate-200/60 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 font-medium">Billing Role:</span>
              {!lead.billingAddressType || lead.billingAddressType === 'site' ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                  <Check className="h-3 w-3" /> Billing Address
                </span>
              ) : !isFranchiseeUser && canEditAddress ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 text-[11px] px-2 bg-white hover:bg-slate-50"
                  onClick={() => onSetBillingAddress('site')}
                >
                  Mark as Billing
                </Button>
              ) : (
                <span className="text-[11px] text-slate-500">Not Billing</span>
              )}
            </div>
          </div>

          {/* Primary Postal / PO Box Address Box */}
          <div
            className={cn(
              'rounded-xl border p-3.5 flex flex-col justify-between gap-3',
              hasPrimaryPostal || categoryCounts.postal > 0
                ? 'border-slate-200/80 bg-slate-50/60'
                : 'border-amber-200/90 bg-amber-50/40'
            )}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Inbox className="w-3.5 h-3.5 text-[#095c7b]" />
                  Primary Postal / PO Box
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-medium text-slate-500">AMPO / SOF</span>
                  {hasPrimaryPostal && lead.postalAddress && (
                    <CopyButton
                      textToCopy={formatAddressString(lead.postalAddress)}
                      className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md"
                      iconClassName="h-3.5 w-3.5"
                    />
                  )}
                </div>
              </div>

              {hasPrimaryPostal && lead.postalAddress ? (
                <div className="space-y-0.5">
                  {lead.postalAddress.attention && (
                    <p className="text-xs font-semibold text-[#095c7b]">
                      Attention: {lead.postalAddress.attention}
                    </p>
                  )}
                  {lead.postalAddress.address1 && (
                    <p className="text-sm font-bold text-slate-900">{lead.postalAddress.address1}</p>
                  )}
                  {(partnerLocationName || lead.postalAddress.partnerLocationName) && (
                    <div className="flex items-center gap-1 text-xs font-semibold text-[#095c7b] my-0.5 bg-[#095c7b]/10 px-2 py-0.5 rounded border border-[#095c7b]/20 w-fit">
                      <Building className="w-3 h-3 text-[#095c7b] shrink-0" />
                      <span>{partnerLocationName || lead.postalAddress.partnerLocationName}</span>
                    </div>
                  )}
                  {lead.postalAddress.street && (
                    <p className="text-sm font-medium text-slate-800">{lead.postalAddress.street}</p>
                  )}
                  <p className="text-xs text-slate-600 tabular-nums">
                    {[lead.postalAddress.city, lead.postalAddress.state, lead.postalAddress.zip]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
              ) : categoryCounts.postal > 0 ? (
                <p className="text-xs text-slate-600 py-1">
                  {categoryCounts.postal} postal {categoryCounts.postal === 1 ? 'address' : 'addresses'} listed in the locations directory below.
                </p>
              ) : (
                <div className="flex items-center gap-2 text-amber-800 text-xs font-medium py-1">
                  <Info className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Add a PO Box address to complete Standing Order (AMPO) requirements.</span>
                </div>
              )}
            </div>

            <div className="pt-2.5 border-t border-slate-200/60 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-medium">Billing Role:</span>
              {hasPrimaryPostal ? (
                lead.billingAddressType === 'postal' ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                    <Check className="h-3 w-3" /> Billing Address
                  </span>
                ) : !isFranchiseeUser && canEditAddress ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[11px] px-2 bg-white hover:bg-slate-50"
                    onClick={() => onSetBillingAddress('postal')}
                  >
                    Mark as Billing
                  </Button>
                ) : (
                  <span className="text-[11px] text-slate-500">Not Billing</span>
                )
              ) : (
                <span className="text-[11px] text-slate-500 italic">No primary postal address</span>
              )}
            </div>
          </div>
        </div>

        {/* LocalMile Out-of-Sync Warning */}
        {isLmOutOfSync && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <span className="font-semibold">LocalMile address out of sync:</span>{' '}
                <span>{lmFormattedStr || 'Blank'}</span>
              </div>
            </div>
            {!isFranchiseeUser && (
              <Button
                variant="outline"
                size="sm"
                disabled={isSyncingLocalMileAddress}
                className="h-7 text-xs font-semibold border-amber-300 bg-white hover:bg-amber-100 text-amber-900 shrink-0"
                onClick={onSyncAddressWithLocalMile}
              >
                <RefreshCw className={cn('mr-1.5 h-3 w-3', isSyncingLocalMileAddress && 'animate-spin')} />
                {isSyncingLocalMileAddress ? 'Syncing...' : 'Sync with LocalMile'}
              </Button>
            )}
          </div>
        )}

        {/* Zone 2: Additional & Service Locations Directory */}
        {(additionalAddresses.length > 0 || canModifyAdditional) && (
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Additional &amp; Service Locations
                </h4>
                <span className="inline-flex items-center rounded-md bg-[#095c7b]/10 px-2 py-0.5 text-xs font-semibold text-[#095c7b] tabular-nums">
                  {additionalAddresses.length}
                </span>
              </div>
              {canModifyAdditional && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs font-semibold bg-white shadow-2xs"
                  onClick={onAddAdditionalAddress}
                >
                  <Plus className="h-3.5 w-3.5 mr-1 text-[#095c7b]" />
                  Add Location
                </Button>
              )}
            </div>

            {additionalAddresses.length > 0 ? (
              <>
                {/* Search & Category Filter Toolbar */}
                {(additionalAddresses.length > 3 || categoryTabs.length > 2) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    {categoryTabs.length > 2 && (
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter locations by type">
                        {categoryTabs.map((tab) => {
                          const isActive = activeCategory === tab.key;
                          return (
                            <button
                              key={tab.key}
                              type="button"
                              aria-pressed={isActive}
                              onClick={() => setActiveCategory(tab.key)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
                                isActive
                                  ? 'bg-[#095c7b] text-white shadow-2xs'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                              )}
                            >
                              <span>{tab.label}</span>
                              <span
                                className={cn(
                                  'tabular-nums text-[11px] rounded px-1 py-0',
                                  isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                                )}
                              >
                                {tab.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {additionalAddresses.length > 3 && (
                      <div className="relative w-full sm:w-64 ml-auto">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search street, suburb, postcode..."
                          aria-label="Search company locations"
                          className="h-8 pl-8 pr-7 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            aria-label="Clear location search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Location Grid */}
                {visibleAddresses.length > 0 ? (
                  <div
                    className={cn(
                      'grid grid-cols-1 md:grid-cols-2 gap-2.5',
                      showAllLocations && filteredAddresses.length > 8 && 'max-h-[460px] overflow-y-auto pr-1'
                    )}
                  >
                    {visibleAddresses.map((addr, idx) => {
                      const addrStr = formatAddressString(addr);
                      const category = classifyAddressTag(addr.tag);
                      const isBilling = Boolean(addr.id && lead.billingAddressType === addr.id);
                      const cityStateZip = [addr.city, addr.state, addr.zip].filter(Boolean).join(' ');

                      return (
                        <div
                          key={addr.id || idx}
                          className="group flex flex-col justify-between gap-2 p-3 rounded-xl border border-slate-200/80 bg-slate-50/40 hover:bg-white hover:border-slate-300/90 transition-colors"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={cn(
                                    'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
                                    getTagBadgeClasses(category)
                                  )}
                                >
                                  {addr.tag || 'Additional Address'}
                                </span>
                                {isBilling && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                    <Check className="h-3 w-3" /> Billing
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                                  onClick={() => onVerifyAddress(addrStr)}
                                  title="Verify Address on Map"
                                  aria-label={`Verify ${addrStr} on map`}
                                >
                                  <Search className="h-3.5 w-3.5" />
                                </Button>
                                <CopyButton
                                  textToCopy={addrStr}
                                  className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                                  iconClassName="h-3.5 w-3.5"
                                />
                                {canModifyAdditional && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                                      onClick={() => onEditAdditionalAddress(addr)}
                                      title="Edit Location"
                                      aria-label={`Edit ${addrStr}`}
                                    >
                                      <Edit className="h-3.5 w-3.5" />
                                    </Button>
                                    {addr.id && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-6 w-6 text-destructive hover:bg-destructive/10 rounded-md"
                                        onClick={() => onDeleteAdditionalAddress(addr.id!)}
                                        title="Delete Location"
                                        aria-label={`Delete ${addrStr}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            {addr.attention && (
                              <p className="text-xs font-semibold text-[#095c7b]">
                                Attention: {addr.attention}
                              </p>
                            )}
                            {addr.address1 && addr.address1.trim() !== '' && addr.address1 !== 'undefined' && (
                              <p className="text-xs font-bold text-slate-900 uppercase tracking-tight">
                                {addr.address1}
                              </p>
                            )}
                            {addr.partnerLocationName && (
                              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] bg-[#095c7b]/10 px-2 py-0.5 rounded border border-[#095c7b]/20 w-fit">
                                <Building className="w-3 h-3 text-[#095c7b] shrink-0" />
                                <span>{addr.partnerLocationName}</span>
                              </div>
                            )}
                            <p className="text-sm font-medium text-slate-800 leading-snug break-words">
                              {addr.street || addrStr}
                            </p>
                            {addr.street && cityStateZip && (
                              <p className="text-xs text-slate-600 tabular-nums">
                                {cityStateZip}
                              </p>
                            )}
                          </div>

                          {!isBilling && canModifyAdditional && addr.id && (
                            <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-end">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px] font-medium text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/5"
                                onClick={() => onSetBillingAddress(addr.id!, addr)}
                              >
                                Set as Billing
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-5 text-center space-y-2">
                    <p className="text-xs font-medium text-slate-600">
                      No locations match {searchQuery ? `"${searchQuery}"` : 'the selected filter'}.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveCategory('all');
                      }}
                    >
                      Reset filters
                    </Button>
                  </div>
                )}

                {/* Progressive Disclosure Toggle */}
                {!isFiltering && filteredAddresses.length > DEFAULT_VISIBLE_LOCATIONS && (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-4 text-xs font-semibold bg-white border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5 tabular-nums"
                      onClick={() => setShowAllLocations((prev) => !prev)}
                    >
                      {showAllLocations ? (
                        <>
                          Show fewer locations
                          <ChevronUp className="ml-1.5 h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Show all {filteredAddresses.length} locations
                          <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500 italic">No additional service or delivery locations configured.</p>
            )}
          </div>
        )}

        {/* Zone 3: Progressive Disclosure Drawer — Map, Closest AusPost & Territory Coverage */}
        <Collapsible
          open={showLocationDiagnostics}
          onOpenChange={setShowLocationDiagnostics}
          className="pt-3 border-t border-slate-100"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {ausPostLpoName && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                  <Store className="w-3 h-3 text-[#095c7b]" />
                  Closest LPO: <strong>{ausPostLpoName}</strong>
                </span>
              )}
            </div>

            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs font-semibold text-[#095c7b] hover:text-[#084c66] hover:bg-[#095c7b]/8 ml-auto"
              >
                <span>{showLocationDiagnostics ? 'Hide Map & Territory Tools' : 'Map & Territory Coverage'}</span>
                {showLocationDiagnostics ? (
                  <ChevronUp className="ml-1.5 h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
                )}
              </Button>
            </CollapsibleTrigger>
          </div>

          <CollapsibleContent className="pt-4 mt-3 border-t border-slate-100 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {lead.latitude && lead.longitude ? (
                <div className="h-52 rounded-xl border border-slate-200/80 overflow-hidden shadow-inner bg-muted">
                  <iframe
                    width="100%"
                    height="100%"
                    frameBorder="0"
                    style={{ border: 0 }}
                    title="Primary site location map"
                    src={`https://maps.google.com/maps?q=${lead.latitude},${lead.longitude}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                    allowFullScreen
                  />
                </div>
              ) : (
                <div className="h-52 rounded-xl border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-500">
                  Map coordinates unavailable for primary site
                </div>
              )}

              <div className="space-y-3">
                <ClosestAusPostBanner
                  lead={lead}
                  ausPostParentLpoId={ausPostParentLpoId}
                  ausPostLpoName={ausPostLpoName}
                  ausPostLpoCompany={ausPostLpoCompany}
                  lpoConnectActive={lpoConnectActive}
                />
                <TerritoryCoverageBanner
                  lead={lead}
                  onLeadUpdated={onLeadUpdated}
                />
                {!isFranchiseeUser && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSyncingLocalMileAddress}
                    className="w-full h-8 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 border-slate-200 text-slate-700"
                    onClick={onSyncAddressWithLocalMile}
                  >
                    <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', isSyncingLocalMileAddress && 'animate-spin')} />
                    {isSyncingLocalMileAddress ? 'Syncing with LocalMile...' : 'Sync Address with LocalMile'}
                  </Button>
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}
