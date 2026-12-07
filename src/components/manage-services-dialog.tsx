'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Trash2, Plus, AlertCircle, Loader2, Building2, Search } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { updateLeadServices, updateLeadDetails } from '@/services/firebase';
import type { Lead, ServiceSelection } from '@/lib/types';
import { deduplicateCompanyServices, areSameServiceItem } from '@/lib/invoice-services-catalog';
import { isFortnightlyFrequency, normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import { isBankingServiceSelected, isH2hServiceSelected, getNearbyBanks, saveOrUpdateTaggedAddress, normalizeState } from '@/lib/bank-utils';
import { GoogleAddressInput } from './google-address-input';

interface ManageServicesDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead;
  onSuccess: () => void;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

export function ManageServicesDialog({ isOpen, onOpenChange, lead, onSuccess }: ManageServicesDialogProps) {
  const pathname = usePathname();
  const isCompany = pathname?.startsWith('/companies/') || false;
  const { toast } = useToast();
  const { userProfile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeServices, setActiveServices] = useState<any[]>([]);
  const [configuredServices, setConfiguredServices] = useState<ServiceSelection[]>([]);
  const [partnerLocations, setPartnerLocations] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>(lead.bankLocationId || '');
  const [selectedBank, setSelectedBank] = useState<any | null>(null);
  const [bankSearchQuery, setBankSearchQuery] = useState<string>('');
  const [h2hAddress, setH2hAddress] = useState<any | null>(null);
  const [effectiveDate, setEffectiveDate] = useState<string>(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' })
  );

  // Fetch active services
  useEffect(() => {
    if (!isOpen) return;

    const isLpo = Boolean(
      lead?.isParentLead ||
      lead?.isChildLead ||
      lead?.bucket === 'lpo_network' ||
      (lead as any)?.source === 'LPO Lead Conversion' ||
      lead?.leadSource === 'LPO Expressions of Interest' ||
      lead?.lpoLeadId ||
      (lead as any)?.linkedLpoLeadId
    );

    const fetchServices = async () => {
      setLoading(true);
      try {
        const { isSurchargeOrFeeLineItem } = await import('@/lib/surcharges-fees-types');
        const q = query(collection(firestore, 'services'), where('isActive', '==', true));
        const snap = await getDocs(q);
        const list: any[] = snap.docs
          .filter(doc => {
            const d = doc.data();
            return d?.isLegacy !== true && !isSurchargeOrFeeLineItem({ id: doc.id, ...d });
          })
          .map(doc => {
            const data = doc.data();
            const rawName = data.code || data.name || doc.id;
            const name = (isLpo && String(rawName).trim().toLowerCase() === 'additional mail bag')
              ? 'Additional LPO Bag'
              : rawName;
            return { id: doc.id, name, ...data };
          });
        if (isLpo && !list.some(s => s.name === 'Additional LPO Bag')) {
          list.push({
            id: '10910',
            name: 'Additional LPO Bag',
            code: 'Additional LPO Bag',
            netsuiteItemName: 'Additional LPO Bag',
            defaultRate: (lead as any)?.additionalBagRate || 3.5,
          });
        }
        list.sort((a, b) => a.name.localeCompare(b.name));
        setActiveServices(list);
        setConfiguredServices(prev => deduplicateCompanyServices(prev, list));
      } catch (err) {
        console.error('Error fetching active services:', err);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Failed to load active services list.',
        });
      } finally {
        setLoading(false);
      }
    };

    fetchServices();

    const fetchPartnerLocations = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'partner_locations'));
        const locs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setPartnerLocations(locs);

        const targetId = lead.bankLocationId || (lead as any).bankLocation?.id;
        const targetName = lead.bankLocationName || (lead as any).bankLocation?.name;

        if (targetId) {
          const found = locs.find(l => l.id === targetId || (l as any).internalId === targetId);
          if (found) {
            setSelectedBank(found);
            setSelectedBankId(found.id || (found as any).internalId);
          }
        } else if (targetName) {
          const found = locs.find(l => (l as any).name?.toLowerCase() === targetName.toLowerCase() || (l as any).locationName?.toLowerCase() === targetName.toLowerCase());
          if (found) {
            setSelectedBank(found);
            setSelectedBankId(found.id || (found as any).internalId);
          }
        }
      } catch (err) {
        console.error('Error fetching partner locations:', err);
      }
    };
    fetchPartnerLocations();

    // Initialize configured services from lead
    const rawInitial = lead.services
      ? JSON.parse(JSON.stringify(lead.services)).map((s: any) => {
          if (isLpo && String(s?.name || s?.service || '').trim().toLowerCase() === 'additional mail bag') {
            return { ...s, name: 'Additional LPO Bag' };
          }
          return s;
        })
      : [];
    const initialServices = rawInitial.length > 0
      ? deduplicateCompanyServices<ServiceSelection>(rawInitial)
      : [];
    setConfiguredServices(initialServices);
  }, [isOpen, lead, toast]);

  const handleAddService = (serviceName: string) => {
    if (configuredServices.some(s => areSameServiceItem(s, serviceName, activeServices))) {
      toast({
        variant: 'destructive',
        title: 'Duplicate Service',
        description: `${serviceName} is already configured for this lead.`,
      });
      return;
    }

    const matchingActive = activeServices.find(s => s.name === serviceName);
    const defaultRate = matchingActive?.rate || matchingActive?.defaultRate || 0;

    const newService: ServiceSelection = {
      name: serviceName as any,
      frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      rate: defaultRate,
      startDate: new Date().toISOString().split('T')[0],
      description: matchingActive?.description || matchingActive?.details || '',
      details: matchingActive?.details || matchingActive?.description || '',
    };

    setConfiguredServices([...configuredServices, newService]);
  };

  const handleRemoveService = (index: number) => {
    const updated = [...configuredServices];
    updated.splice(index, 1);
    setConfiguredServices(updated);
  };

  const handleFrequencyChange = (index: number, day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri', checked: boolean) => {
    const updated = [...configuredServices];
    const service = updated[index];
    const wasFortnightly = isFortnightlyFrequency(service.frequency);
    const norm = normalizeFrequencyDays(service.frequency);
    let currentFreq = Array.isArray(norm) ? [...norm] : [];
    if (checked) {
      if (!currentFreq.includes(day)) {
        currentFreq.push(day);
      }
    } else {
      currentFreq = currentFreq.filter(d => d !== day);
    }

    // Sort to keep Mon-Fri order
    const dayOrder = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 };
    currentFreq.sort((a, b) => dayOrder[a] - dayOrder[b]);

    service.frequency = wasFortnightly
      ? (currentFreq.length > 0 ? `Fortnightly (${currentFreq.join(',')})` : 'Fortnightly')
      : currentFreq;
    setConfiguredServices(updated);
  };

  const handleAdhocToggle = (index: number, isAdhoc: boolean) => {
    const updated = [...configuredServices];
    const service = updated[index];
    if (isAdhoc) {
      service.frequency = 'Adhoc';
    } else {
      service.frequency = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    }
    setConfiguredServices(updated);
  };

  const handleFortnightlyToggle = (index: number, isFortnightly: boolean) => {
    const updated = [...configuredServices];
    const service = updated[index];
    const norm = normalizeFrequencyDays(service.frequency);
    const days = Array.isArray(norm) ? norm : [];
    if (isFortnightly) {
      service.frequency = days.length > 0 ? `Fortnightly (${days.join(',')})` : 'Fortnightly';
    } else {
      service.frequency = days.length > 0 ? days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    }
    setConfiguredServices(updated);
  };

  const handleRateTypeChange = (index: number, rateType: 'per_service' | 'monthly') => {
    const updated = [...configuredServices];
    updated[index].rateType = rateType;
    setConfiguredServices(updated);
  };

  const handleRateChange = (index: number, val: string) => {
    const updated = [...configuredServices];
    updated[index].rate = val === '' ? 0 : parseFloat(val);
    setConfiguredServices(updated);
  };

  const handleStartDateChange = (index: number, val: string) => {
    const updated = [...configuredServices];
    updated[index].startDate = val;
    setConfiguredServices(updated);

    const todaySydney = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
    if (val && val > todaySydney && (!effectiveDate || effectiveDate <= todaySydney)) {
      setEffectiveDate(val);
    }
  };

  const handleDescriptionChange = (index: number, val: string) => {
    const updated = [...configuredServices];
    updated[index].description = val;
    updated[index].details = val;
    setConfiguredServices(updated);
  };

  const handleSave = async () => {
    if (isBankingServiceSelected(configuredServices) && !selectedBankId && !selectedBank && !lead.bankLocationId) {
      toast({
        variant: 'destructive',
        title: 'Bank Selection Required',
        description: 'Selecting a Bank partner location is mandatory when EB or CB service is configured.',
      });
      return;
    }

    if (isH2hServiceSelected(configuredServices) && !h2hAddress) {
      toast({
        variant: 'destructive',
        title: 'H2H Address Required',
        description: 'Selecting a service address is mandatory when an H2H service is configured.',
      });
      return;
    }

    setSaving(true);
    try {
      const previousServices: ServiceSelection[] = Array.isArray(lead.services) ? lead.services : [];
      const todaySydney = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });

      // If the user set a future Start Date on any added or modified service without changing the bottom Effective Date,
      // treat that future Start Date as the effective date so Live Active services remain intact until then.
      let resolvedEffectiveDate = effectiveDate;
      if (!resolvedEffectiveDate || resolvedEffectiveDate <= todaySydney) {
        const futureStartDates = configuredServices
          .filter((svc) => {
            if (!svc.startDate) return false;
            const ymd = svc.startDate.includes('T') ? svc.startDate.split('T')[0] : svc.startDate;
            if (ymd <= todaySydney) return false;
            const prev = previousServices.find((ps) => areSameServiceItem(ps, svc, activeServices));
            if (!prev) return true; // Newly added service with a future start date
            return Number(prev.rate ?? 0) !== Number(svc.rate ?? 0) ||
              JSON.stringify(prev.frequency) !== JSON.stringify(svc.frequency);
          })
          .map((svc) => (svc.startDate!.includes('T') ? svc.startDate!.split('T')[0] : svc.startDate!))
          .sort();
        if (futureStartDates.length > 0) {
          resolvedEffectiveDate = futureStartDates[0];
        }
      }

      const isFutureDated = Boolean(resolvedEffectiveDate && resolvedEffectiveDate > todaySydney && previousServices.length > 0);
      const changedByName = userProfile?.displayName || userProfile?.email || 'Staff';

      await updateLeadServices(lead.id, configuredServices, {
        effectiveDate: resolvedEffectiveDate,
        archiveHistory: true,
        reason: 'Updated via Manage Services',
        updatedBy: changedByName,
      });

      if (selectedBank) {
        const bankLocId = selectedBank.id || selectedBank.internalId || selectedBankId;
        const bankLocName = selectedBank.name || selectedBank.locationName || '';
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'EB/CB Bank',
          address1: selectedBank.address1 || selectedBank.name,
          street: selectedBank.address1 || selectedBank.name,
          city: selectedBank.suburb || selectedBank.city,
          suburb: selectedBank.suburb || selectedBank.city,
          state: selectedBank.state,
          zip: selectedBank.postCode || selectedBank.postcode,
          lat: selectedBank.lat || selectedBank.latitude,
          lng: selectedBank.lng || selectedBank.longitude,
        }, isCompany);
        await updateLeadDetails(lead.id, lead, {
          bankLocationId: bankLocId,
          bankLocationName: bankLocName,
          bankLocation: {
            id: bankLocId,
            name: bankLocName,
            suburb: selectedBank.suburb || selectedBank.city || '',
            state: selectedBank.state || '',
            postCode: selectedBank.postCode || selectedBank.postcode || '',
            address1: selectedBank.address1 || selectedBank.name || ''
          }
        });
      }

      if (h2hAddress) {
        await saveOrUpdateTaggedAddress(lead.id, {
          tag: 'H2H Address',
          ...h2hAddress,
        }, isCompany);
      }

      fetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'company_profile_service_change',
          payload: {
            leadId: lead.id,
            companyName: lead.companyName || 'Customer',
            previousServices,
            updatedServices: configuredServices,
            effectiveDate: resolvedEffectiveDate,
            isFutureDated,
            changedByName,
            changedByEmail: userProfile?.email || '',
          },
        }),
      }).catch((emailErr) => {
        console.warn('[ManageServicesDialog] Failed to send IT notification email:', emailErr);
      });

      toast({
        title: 'Success',
        description: 'Services updated successfully.',
      });
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      console.error('Error saving services:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save service updates.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Find active services not yet configured
  const unconfiguredActive = activeServices.filter(as => !configuredServices.some(cs => cs.name === as.name));

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#095c7b]">Directly Configure Services</DialogTitle>
          <DialogDescription>
            Directly configure services, frequencies, and rates for <strong>{lead.companyName}</strong> without starting a signup form flow.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto my-4 space-y-6 pr-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" />
              <span className="text-xs text-muted-foreground mt-2">Loading active services...</span>
            </div>
          ) : (
            <>
              {/* Add Service Section */}
              {unconfiguredActive.length > 0 ? (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Add Service</h4>
                    <p className="text-[11px] text-slate-400">Choose a service from the active catalog to configure.</p>
                  </div>
                  <Select onValueChange={(val) => handleAddService(val)} value="">
                    <SelectTrigger className="w-[280px] bg-white text-xs border-slate-200 h-9">
                      <SelectValue placeholder="Select a service to add..." />
                    </SelectTrigger>
                    <SelectContent>
                      {unconfiguredActive.map(svc => (
                        <SelectItem key={svc.id} value={svc.name} className="text-xs">
                          {svc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : activeServices.length > 0 ? (
                <div className="flex items-center gap-2 text-xs bg-slate-50 border p-3 rounded-lg text-slate-500">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  All active services from the catalog have been configured.
                </div>
              ) : null}


              {/* Configured Services List */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Configured Services</h4>
                {configuredServices.length === 0 ? (
                  <div className="text-center py-8 text-sm text-slate-400 italic bg-slate-50/50 rounded-xl border border-dashed">
                    No services configured. Click any available service above to add it.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {configuredServices.map((svc, idx) => {
                      const isAdhoc = svc.frequency === 'Adhoc';
                      const isFortnightly = isFortnightlyFrequency(svc.frequency);
                      const normDays = normalizeFrequencyDays(svc.frequency);
                      const freqList = Array.isArray(normDays) ? normDays : [];
                      const isMonthlyRate = svc.rateType === 'monthly';
                      return (
                        <div key={idx} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3 hover:border-slate-300 transition-colors">
                          <div className="flex justify-between items-center pb-2 border-b">
                            <span className="font-bold text-sm text-slate-800">{svc.name}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveService(idx)}
                              className="text-red-500 hover:text-red-700 hover:bg-red-50 h-8 w-8 p-0 rounded-full"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {/* Frequency Selection */}
                            <div className="space-y-2 md:col-span-1">
                              <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">Frequency</span>
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id={`adhoc-${idx}`}
                                    checked={isAdhoc}
                                    onCheckedChange={(checked) => handleAdhocToggle(idx, !!checked)}
                                  />
                                  <Label htmlFor={`adhoc-${idx}`} className="text-xs font-semibold text-slate-700">Adhoc / Non-Recurring</Label>
                                </div>

                                {!isAdhoc && (
                                  <>
                                    <div className="flex items-center gap-2">
                                      <Checkbox
                                        id={`fortnightly-${idx}`}
                                        checked={isFortnightly}
                                        onCheckedChange={(checked) => handleFortnightlyToggle(idx, !!checked)}
                                      />
                                      <Label htmlFor={`fortnightly-${idx}`} className="text-xs font-semibold text-slate-700">Fortnightly (Every 2 Weeks)</Label>
                                    </div>
                                    <div className="flex flex-wrap gap-2 pt-1">
                                      {DAYS.map(day => {
                                        const isChecked = freqList.includes(day);
                                        return (
                                          <div key={day} className="flex items-center gap-1.5 border border-slate-100 bg-slate-50 px-2 py-1 rounded-md">
                                            <Checkbox
                                              id={`day-${day}-${idx}`}
                                              checked={isChecked}
                                              onCheckedChange={(checked) => handleFrequencyChange(idx, day, !!checked)}
                                            />
                                            <Label htmlFor={`day-${day}-${idx}`} className="text-[11px] font-semibold text-slate-600">{day}</Label>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Rate Customization */}
                            <div className="space-y-2">
                              <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">Rate ($)</span>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-slate-400">$</span>
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={svc.rate ?? ''}
                                  onChange={(e) => handleRateChange(idx, e.target.value)}
                                  className="h-8 text-xs max-w-[120px]"
                                />
                              </div>
                              <div className="flex items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleRateTypeChange(idx, 'per_service')}
                                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${!isMonthlyRate
                                    ? 'bg-slate-800 text-white border-slate-800'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                  Per Service
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRateTypeChange(idx, 'monthly')}
                                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${isMonthlyRate
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                  Monthly Rate (Qty 1)
                                </button>
                              </div>
                              {isMonthlyRate && (
                                <p className="text-[10px] text-indigo-700 font-medium">
                                  Billed as qty 1/month regardless of pickup days.
                                </p>
                              )}
                            </div>

                            {/* Start Date */}
                            <div className="space-y-2">
                              <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">Start Date</span>
                              <Input
                                type="date"
                                value={svc.startDate ? (svc.startDate.includes('T') ? svc.startDate.split('T')[0] : svc.startDate) : ''}
                                onChange={(e) => handleStartDateChange(idx, e.target.value)}
                                className="h-8 text-xs max-w-[160px]"
                              />
                            </div>
                          </div>

                          {/* Description / Details (Optional) */}
                          <div className="space-y-1.5 pt-2 border-t border-slate-100">
                            <div className="flex items-center justify-between">
                              <Label className="text-xs font-semibold text-slate-700">Description / Details</Label>
                              <span className="text-[10px] text-slate-400 font-normal">Optional</span>
                            </div>
                            <Input
                              placeholder="e.g. Specific pickup location, desk instructions, run details..."
                              value={svc.description || svc.details || ''}
                              onChange={(e) => handleDescriptionChange(idx, e.target.value)}
                              className="h-8 text-xs bg-slate-50/50"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mandatory Bank Location Selection when EB or CB is configured */}
              {isBankingServiceSelected(configuredServices) && (() => {
                const stateVal = normalizeState(lead?.state || lead?.address?.state || '');
                const nearbyBanks = getNearbyBanks(lead, partnerLocations);
                const query = bankSearchQuery.trim().toLowerCase();

                let displayBanks = nearbyBanks.filter((b) => {
                  if (!query) return true;
                  return (
                    (b.name || '').toLowerCase().includes(query) ||
                    (b.suburb || b.city || '').toLowerCase().includes(query) ||
                    (b.postCode || b.postcode || '').toLowerCase().includes(query) ||
                    (b.displayLabel || '').toLowerCase().includes(query)
                  );
                });

                const isFallback = query !== '' && displayBanks.length === 0;
                if (isFallback) {
                  const allStateBanks = getNearbyBanks({ ...lead, state: '' }, partnerLocations);
                  displayBanks = allStateBanks.filter((b) =>
                    (b.name || '').toLowerCase().includes(query) ||
                    (b.suburb || b.city || '').toLowerCase().includes(query) ||
                    (b.postCode || b.postcode || '').toLowerCase().includes(query) ||
                    (b.displayLabel || '').toLowerCase().includes(query)
                  );
                }

                const activeBankId = selectedBankId || (selectedBank ? String(selectedBank.id || selectedBank.internalId) : '') || String(lead?.bankLocationId || (lead as any)?.partnerLocationId || '');
                const matchingBank = displayBanks.find(b =>
                  b.id === activeBankId ||
                  String(b.raw?.id) === activeBankId ||
                  String(b.raw?.internalId) === activeBankId
                ) || (activeBankId ? null : displayBanks.find(b =>
                  (lead?.bankLocationName && b.name.toLowerCase() === lead.bankLocationName.toLowerCase()) ||
                  ((lead as any)?.partnerLocationName && b.name.toLowerCase() === (lead as any).partnerLocationName.toLowerCase())
                ));
                const effectiveValue = matchingBank ? matchingBank.id : activeBankId;

                return (
                  <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-2.5">
                    <Label className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-[#095c7b]" />
                      Select Bank Location <span className="text-rose-500">*</span>
                    </Label>
                    <p className="text-[11px] text-slate-500">
                      Selecting a Bank partner location is mandatory for Express Banking (EB) and Cash Banking (CB) services.
                      {stateVal ? ` Showing bank locations in ${stateVal}.` : ' Showing all nearby bank locations.'}
                    </p>

                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <Input
                        type="text"
                        placeholder="Search bank name, suburb, or postcode..."
                        value={bankSearchQuery}
                        onChange={(e) => setBankSearchQuery(e.target.value)}
                        className="pl-8 h-8 text-xs bg-white border-slate-200"
                      />
                    </div>

                    <Select
                      value={effectiveValue}
                      onValueChange={(val) => {
                        setSelectedBankId(val);
                        const allLocs = isFallback ? getNearbyBanks({ ...lead, state: '' }, partnerLocations) : nearbyBanks;
                        const found = allLocs.find(b => b.id === val || String(b.raw?.id) === val || String(b.raw?.internalId) === val);
                        setSelectedBank(found ? found.raw : null);
                      }}
                    >
                      <SelectTrigger className="w-full bg-white text-xs border-slate-200 h-9">
                        <SelectValue placeholder="Select Bank location..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-60 overflow-y-auto">
                        {displayBanks.length > 0 ? (
                          displayBanks.map((b) => (
                            <SelectItem key={b.id} value={b.id} className="text-xs">
                              {b.displayLabel}
                            </SelectItem>
                          ))
                        ) : (
                          <div className="p-2 text-xs text-slate-500 text-center">
                            {query
                              ? `No bank locations match "${bankSearchQuery}"`
                              : `No bank locations found${stateVal ? ` in ${stateVal}` : ''}.`}
                          </div>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })()}

              {/* Mandatory H2H Address Selection when H2H service is configured */}
              {isH2hServiceSelected(configuredServices) && (
                <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                  <GoogleAddressInput
                    label="H2H Service Address"
                    placeholder="Type address for H2H service..."
                    required={true}
                    showAttention={true}
                    onAddressSelect={(parsed) => setH2hAddress(parsed)}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="border-t pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="manage-services-effective-date" className="text-xs font-semibold text-slate-700 whitespace-nowrap">
              Effective Date:
            </Label>
            <Input
              id="manage-services-effective-date"
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="h-8 text-xs w-40 bg-white border-slate-200"
            />
          </div>
          <div className="flex items-center gap-2 justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="text-xs h-9">
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || loading}
              className="bg-[#095c7b] hover:bg-[#053647] text-white text-xs h-9 font-semibold"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save Changes'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
