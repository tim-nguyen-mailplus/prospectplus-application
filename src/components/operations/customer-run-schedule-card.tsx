'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Lead, Operator } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import {
  canManageCustomerRunSchedule,
  isFranchiseeRole,
  isSignedCustomer,
} from '@/lib/lead-permissions';
import {
  CustomerScheduledVisit,
  RecurrenceCadence,
  RUN_DAYS_OF_WEEK,
  RunDayOfWeek,
  RunServiceFlowType,
  RunShiftSlot,
} from '@/lib/run-schedule-types';
import {
  addMinutesToTime24,
  buildVisitPickupAndDropoffStops,
  expandCustomerServicesToVisits,
  extractCustomerServicesForSchedule,
  formatTime24To12h,
} from '@/lib/run-schedule-engine';
import {
  fetchCustomerRunSchedule,
  saveCustomerRunSchedule,
} from '@/services/run-schedule-service';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CalendarClock,
  Clock,
  RefreshCw,
  Save,
  Sun,
  Sunset,
  Truck,
  Plus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  Sparkles,
  KeyRound,
  MapPin,
  ArrowRight,
  Building2,
  Landmark,
  Mailbox,
} from 'lucide-react';

const AM_TIME_PRESETS = ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30'];
const PM_TIME_PRESETS = ['14:00', '14:30', '15:00', '15:30', '16:00', '16:30'];

interface CustomerRunScheduleCardProps {
  customer: Lead;
  onScheduleUpdated?: (updatedCustomer: Partial<Lead>) => void;
}

export function CustomerRunScheduleCard({
  customer,
  onScheduleUpdated,
}: CustomerRunScheduleCardProps) {
  const { userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const canManage = canManageCustomerRunSchedule(customer, userProfile, isSuperAdmin);
  const isSigned = isSignedCustomer(customer) || Boolean(customer.isCompany);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [hasSavedSchedule, setHasSavedSchedule] = useState(false);
  const [visits, setVisits] = useState<CustomerScheduledVisit[]>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [defaultOperatorId, setDefaultOperatorId] = useState<string>('UNASSIGNED');
  const [accessNotes, setAccessNotes] = useState<string>('');

  const subscribedServices = extractCustomerServicesForSchedule(customer);

  const loadSchedule = useCallback(async () => {
    if (!customer?.id || !canManage) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const res = await fetchCustomerRunSchedule(customer.id, userProfile?.uid);
      setOperators(res.operators || []);
      setHasSavedSchedule(res.hasSavedSchedule);

      const initialVisits =
        res.savedVisits && res.savedVisits.length > 0
          ? res.savedVisits
          : res.suggestedVisits || [];
      setVisits(initialVisits);

      const opId =
        res.runScheduleSummary?.defaultOperatorId ||
        initialVisits[0]?.operatorId ||
        'UNASSIGNED';
      setDefaultOperatorId(opId);

      const notes =
        res.runScheduleSummary?.accessNotes ??
        initialVisits[0]?.accessNotes ??
        '';
      setAccessNotes(notes);
    } catch (err: any) {
      // Fallback to client-side service expansion if API fails
      const fallback = expandCustomerServicesToVisits({
        ...customer,
        id: customer.id,
        companyName: customer.companyName || 'Customer',
      });
      setVisits(fallback);
      setAccessNotes(customer.runSchedule?.accessNotes || '');
    } finally {
      setLoading(false);
    }
  }, [customer, canManage, userProfile?.uid]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  if (!isSigned || !canManage) {
    return null;
  }

  const handleAutoPopulateFromServices = () => {
    const selectedOp = operators.find((o) => o.internalId === defaultOperatorId);
    const opName = selectedOp
      ? `${selectedOp.givenNames || ''} ${selectedOp.surname || ''}`.trim()
      : undefined;

    const generated = expandCustomerServicesToVisits(
      {
        ...customer,
        id: customer.id,
        companyName: customer.companyName || 'Customer',
      },
      visits,
      {
        defaultAmTime: '09:00',
        defaultPmTime: '15:30',
        defaultStopDurationMinutes: 10,
        defaultOperatorId: defaultOperatorId !== 'UNASSIGNED' ? defaultOperatorId : undefined,
        defaultOperatorName: opName,
      }
    );

    if (generated.length === 0) {
      // Create a default AM visit if customer has no services listed yet
      const nowIso = new Date().toISOString();
      generated.push({
        id: `visit_${customer.id}_AM`,
        customerId: customer.id,
        customerEntityId: customer.customerEntityId || customer.entityId,
        companyName: customer.companyName || 'Customer',
        franchiseeId: String(customer.franchisee_id || customer.franchisee || 'unassigned'),
        franchiseeName: String(customer.franchisee || 'Unassigned'),
        shift: 'AM',
        scheduledTime: '09:00',
        timeWindowEnd: '09:10',
        estimatedDurationMinutes: 10,
        activeDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        cadence: 'weekly',
        servicesPerformed: ['AMPO'],
        operatorId: defaultOperatorId !== 'UNASSIGNED' ? defaultOperatorId : undefined,
        operatorName: opName,
        accessNotes,
        isActive: true,
        updatedAt: nowIso,
      });
    }

    setVisits(generated);
    setIsEditing(true);
    toast({
      title: 'Populated from Customer Services',
      description: `Prepared ${generated.length} recurring visit slot(s) based on subscribed services.`,
    });
  };

  const handleToggleDay = (visitIndex: number, day: RunDayOfWeek) => {
    setVisits((prev) =>
      prev.map((v, idx) => {
        if (idx !== visitIndex) return v;
        const exists = v.activeDays.includes(day);
        const nextDays = exists
          ? v.activeDays.filter((d) => d !== day)
          : RUN_DAYS_OF_WEEK.filter((d) => v.activeDays.includes(d) || d === day);
        return {
          ...v,
          activeDays: nextDays,
          cadence: nextDays.length === 0 ? 'adhoc' : v.cadence === 'adhoc' ? 'weekly' : v.cadence,
        };
      })
    );
  };

  const handleUpdateVisitField = <K extends keyof CustomerScheduledVisit>(
    visitIndex: number,
    field: K,
    value: CustomerScheduledVisit[K]
  ) => {
    setVisits((prev) =>
      prev.map((v, idx) => {
        if (idx !== visitIndex) return v;
        const next: CustomerScheduledVisit = { ...v, [field]: value };
        if (field === 'scheduledTime' || field === 'estimatedDurationMinutes') {
          next.timeWindowEnd = addMinutesToTime24(
            String(next.scheduledTime || '09:00'),
            Number(next.estimatedDurationMinutes) || 10
          );
        }
        if (field === 'serviceFlowType' || field === 'shift') {
          next.pickupStop = undefined;
          next.dropoffStop = undefined;
        }
        if (
          field === 'scheduledTime' ||
          field === 'shift' ||
          field === 'serviceFlowType'
        ) {
          const rebuilt = buildVisitPickupAndDropoffStops(next, customer);
          next.serviceFlowType = rebuilt.serviceFlowType;
          next.pickupStop = rebuilt.pickupStop;
          next.dropoffStop = rebuilt.dropoffStop;
        }
        return next;
      })
    );
  };

  const handleUpdateEndpointField = (
    visitIndex: number,
    endpointKey: 'pickupStop' | 'dropoffStop',
    subField: 'locationName' | 'poBoxDetails' | 'scheduledTime',
    value: string
  ) => {
    setVisits((prev) =>
      prev.map((v, idx) => {
        if (idx !== visitIndex) return v;
        const defaults = buildVisitPickupAndDropoffStops(v, customer);
        const currentEndpoint = v[endpointKey] || defaults[endpointKey];
        const nextEndpoint = {
          ...currentEndpoint,
          [subField]: value,
        };
        const next: CustomerScheduledVisit = {
          ...v,
          serviceFlowType: v.serviceFlowType || defaults.serviceFlowType,
          pickupStop: endpointKey === 'pickupStop' ? nextEndpoint : v.pickupStop || defaults.pickupStop,
          dropoffStop: endpointKey === 'dropoffStop' ? nextEndpoint : v.dropoffStop || defaults.dropoffStop,
        };
        // Keep customer scheduledTime synced when editing the customer-site leg time
        if (
          subField === 'scheduledTime' &&
          nextEndpoint.locationType === 'customer' &&
          value
        ) {
          next.scheduledTime = value;
          next.timeWindowEnd = addMinutesToTime24(
            value,
            Number(next.estimatedDurationMinutes) || 10
          );
        }
        return next;
      })
    );
  };

  const handleAddVisitSlot = (
    shift: RunShiftSlot,
    flowType: RunServiceFlowType = shift === 'AM' ? 'AMPO' : 'PMPO'
  ) => {
    const selectedOp = operators.find((o) => o.internalId === defaultOperatorId);
    const opName = selectedOp
      ? `${selectedOp.givenNames || ''} ${selectedOp.surname || ''}`.trim()
      : undefined;
    const defaultTime =
      flowType === 'BANKING' ? '09:30' : shift === 'AM' ? '09:00' : '15:30';
    const defaultService =
      flowType === 'BANKING' ? 'EB' : shift === 'AM' ? 'AMPO' : 'PMPO';
    const draftVisit: CustomerScheduledVisit = {
      id: `visit_${customer.id}_${flowType}_${Date.now()}`,
      customerId: customer.id,
      customerEntityId: customer.customerEntityId || customer.entityId,
      companyName: customer.companyName || 'Customer',
      franchiseeId: String(customer.franchisee_id || customer.franchisee || 'unassigned'),
      franchiseeName: String(customer.franchisee || 'Unassigned'),
      shift,
      serviceFlowType: flowType,
      scheduledTime: defaultTime,
      timeWindowEnd: addMinutesToTime24(defaultTime, 10),
      estimatedDurationMinutes: 10,
      activeDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      cadence: 'weekly',
      servicesPerformed: [defaultService],
      operatorId: defaultOperatorId !== 'UNASSIGNED' ? defaultOperatorId : undefined,
      operatorName: opName,
      accessNotes,
      isActive: true,
      updatedAt: new Date().toISOString(),
    };
    const endpoints = buildVisitPickupAndDropoffStops(draftVisit, customer);
    draftVisit.pickupStop = endpoints.pickupStop;
    draftVisit.dropoffStop = endpoints.dropoffStop;

    setVisits((prev) => [...prev, draftVisit]);
    setIsEditing(true);
  };

  const handleRemoveVisitSlot = (visitIndex: number) => {
    setVisits((prev) => prev.filter((_, idx) => idx !== visitIndex));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const selectedOp = operators.find((o) => o.internalId === defaultOperatorId);
      const opName = selectedOp
        ? `${selectedOp.givenNames || ''} ${selectedOp.surname || ''}`.trim()
        : undefined;

      const visitsToSave = visits.map((v) => ({
        ...v,
        operatorId:
          v.operatorId ||
          (defaultOperatorId !== 'UNASSIGNED' ? defaultOperatorId : undefined),
        operatorName: v.operatorName || opName,
        accessNotes: accessNotes.trim() || v.accessNotes,
      }));

      const res = await saveCustomerRunSchedule({
        customerId: customer.id,
        franchiseeId: customer.franchisee_id,
        franchiseeName: customer.franchisee,
        visits: visitsToSave,
        defaultOperatorId:
          defaultOperatorId !== 'UNASSIGNED' ? defaultOperatorId : undefined,
        defaultOperatorName: opName,
        accessNotes: accessNotes.trim() || undefined,
        uid: userProfile?.uid,
      });

      setHasSavedSchedule(visitsToSave.length > 0);
      setVisits(res.runSchedule.visits);
      setIsEditing(false);

      if (onScheduleUpdated) {
        onScheduleUpdated({ runSchedule: res.runSchedule });
      }

      toast({
        title: 'Run Schedule Saved',
        description: `Updated recurring run schedule for ${customer.companyName}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Save Run Schedule',
        description: err.message || 'Could not save customer run schedule.',
      });
    } finally {
      setSaving(false);
    }
  };

  const workbenchHref = `/operations/run-schedules${
    customer.franchisee
      ? `?franchisee=${encodeURIComponent(customer.franchisee)}`
      : ''
  }`;

  return (
    <Card className="bg-white border-slate-200 shadow-sm">
      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-semibold text-slate-900">
                  Customer Run Schedule
                </CardTitle>
                {hasSavedSchedule ? (
                  <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50 text-[11px]">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Scheduled
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[11px]">
                    Suggested from Services
                  </Badge>
                )}
              </div>
              <CardDescription className="text-xs text-slate-500">
                Usual visit time &amp; recurring weekday schedule based on customer services
              </CardDescription>
            </div>
          </div>

          {canManage && !isFranchiseeRole(userProfile) && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={handleAutoPopulateFromServices}
                title="Populate or refresh schedule slots from customer's subscribed services"
              >
                <Sparkles className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                Sync from Services
              </Button>
              {!isEditing ? (
                <Button
                  size="sm"
                  className="h-8 text-xs bg-[#095c7b] hover:bg-[#074861] text-white"
                  onClick={() => setIsEditing(true)}
                >
                  Configure Schedule
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="h-8 text-xs bg-[#095c7b] hover:bg-[#074861] text-white"
                  onClick={handleSave}
                  disabled={saving}
                >
                  <Save className="h-3.5 w-3.5 mr-1.5" />
                  {saving ? 'Saving...' : 'Save Schedule'}
                </Button>
              )}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* Subscribed Services & Frequency Reference Bar */}
        <div className="rounded-lg bg-slate-50/80 border border-slate-200/80 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-medium text-slate-600">
              Active Subscribed Services ({subscribedServices.length})
            </span>
            {customer.franchisee && (
              <span className="text-xs text-slate-500">
                Franchisee: <strong className="text-slate-700">{customer.franchisee}</strong>
              </span>
            )}
          </div>
          {subscribedServices.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              No active services listed on customer profile yet. You can still configure a custom run schedule below.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {subscribedServices.map((svc, i) => {
                const freqText = Array.isArray(svc.frequency)
                  ? svc.frequency.join(', ')
                  : String(svc.frequency || 'Daily');
                return (
                  <Badge
                    key={`${svc.name}-${i}`}
                    variant="secondary"
                    className="bg-white border border-slate-200 text-slate-700 text-xs font-normal py-0.5 px-2"
                  >
                    <span className="font-semibold text-[#095c7b] mr-1.5">{svc.name}</span>
                    <span className="text-slate-500">• {freqText}</span>
                  </Badge>
                );
              })}
            </div>
          )}
        </div>

        {loading ? (
          <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <RefreshCw className="h-4 w-4 animate-spin text-[#095c7b]" />
            Loading customer run schedule...
          </div>
        ) : visits.length === 0 ? (
          <div className="text-center py-6 border border-dashed border-slate-200 rounded-lg space-y-2">
            <p className="text-sm text-slate-600 font-medium">
              No recurring visits configured yet
            </p>
            <p className="text-xs text-slate-500">
              Click &ldquo;Sync from Services&rdquo; or add an AM/PM visit slot to set this customer&apos;s usual visit time.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8"
                onClick={() => handleAddVisitSlot('AM', 'AMPO')}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add AMPO Run (Post Office → Customer)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8"
                onClick={() => handleAddVisitSlot('PM', 'PMPO')}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add PMPO Run (Customer → Post Office)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8"
                onClick={() => handleAddVisitSlot('AM', 'BANKING')}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Banking Run (Customer → Bank)
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {visits.map((visit, idx) => {
              const resolvedEndpoints = buildVisitPickupAndDropoffStops(visit, customer);
              const flowType = resolvedEndpoints.serviceFlowType;
              const pickup = visit.pickupStop || resolvedEndpoints.pickupStop;
              const dropoff = visit.dropoffStop || resolvedEndpoints.dropoffStop;

              return (
              <div
                key={visit.id || idx}
                className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {visit.shift === 'AM' ? (
                      <Badge className="bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-50 gap-1">
                        <Sun className="h-3.5 w-3.5 text-amber-600" />
                        AM Run
                      </Badge>
                    ) : (
                      <Badge className="bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-50 gap-1">
                        <Sunset className="h-3.5 w-3.5 text-indigo-600" />
                        PM Run
                      </Badge>
                    )}
                    {flowType === 'BANKING' ? (
                      <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-50 gap-1 text-[11px]">
                        <Landmark className="h-3 w-3 text-emerald-700" />
                        Banking (EB/CB): Customer → Bank
                      </Badge>
                    ) : flowType === 'PMPO' ? (
                      <Badge className="bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-50 gap-1 text-[11px]">
                        <Mailbox className="h-3 w-3 text-sky-700" />
                        PMPO: Customer → Post Office
                      </Badge>
                    ) : (
                      <Badge className="bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-50 gap-1 text-[11px]">
                        <Mailbox className="h-3 w-3 text-teal-700" />
                        AMPO: Post Office → Customer
                      </Badge>
                    )}
                    <span className="text-sm font-semibold text-slate-800 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#095c7b]" />
                      Customer Visit: {formatTime24To12h(visit.scheduledTime)}
                    </span>
                    <span className="text-xs text-slate-500">
                      ({visit.servicesPerformed.join(', ') || `${visit.shift} Service`})
                    </span>
                  </div>

                  {isEditing && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-red-600 hover:text-red-700 hover:bg-red-50 text-xs"
                      onClick={() => handleRemoveVisitSlot(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Remove
                    </Button>
                  )}
                </div>

                {/* 2-Step Pickup -> Delivery / Dropoff Visual Route Flow */}
                <div className="rounded-lg bg-slate-50/90 border border-slate-200/90 p-2.5">
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2">
                    {/* Leg 1: Pickup Stop */}
                    <div className="flex items-start gap-2.5 bg-white rounded-md border border-slate-200/80 p-2">
                      <div
                        className={`p-1.5 rounded-md shrink-0 mt-0.5 ${
                          pickup.locationType === 'post_office'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-[#095c7b]/10 text-[#095c7b]'
                        }`}
                      >
                        {pickup.locationType === 'post_office' ? (
                          <Mailbox className="h-4 w-4" />
                        ) : (
                          <Building2 className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            1. Pickup Stop ({pickup.locationType === 'post_office' ? 'Post Office' : 'Customer'})
                          </span>
                          <Badge variant="outline" className="text-[10px] font-semibold px-1.5 py-0 h-4 bg-slate-50">
                            {formatTime24To12h(pickup.scheduledTime || visit.scheduledTime)}
                          </Badge>
                        </div>
                        <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                          {pickup.locationName}
                          {pickup.poBoxDetails ? ` (${pickup.poBoxDetails})` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="hidden md:flex items-center justify-center text-slate-400 px-1">
                      <ArrowRight className="h-4 w-4" />
                    </div>

                    {/* Leg 2: Delivery / Dropoff Stop */}
                    <div className="flex items-start gap-2.5 bg-white rounded-md border border-slate-200/80 p-2">
                      <div
                        className={`p-1.5 rounded-md shrink-0 mt-0.5 ${
                          dropoff.locationType === 'post_office'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : dropoff.locationType === 'bank'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-[#095c7b]/10 text-[#095c7b]'
                        }`}
                      >
                        {dropoff.locationType === 'post_office' ? (
                          <Mailbox className="h-4 w-4" />
                        ) : dropoff.locationType === 'bank' ? (
                          <Landmark className="h-4 w-4" />
                        ) : (
                          <Building2 className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            2. {dropoff.action === 'delivery' ? 'Delivery Stop' : 'Dropoff Stop'} (
                            {dropoff.locationType === 'post_office'
                              ? 'Post Office'
                              : dropoff.locationType === 'bank'
                              ? 'Bank'
                              : 'Customer'}
                            )
                          </span>
                          <Badge variant="outline" className="text-[10px] font-semibold px-1.5 py-0 h-4 bg-slate-50">
                            {formatTime24To12h(dropoff.scheduledTime || visit.scheduledTime)}
                          </Badge>
                        </div>
                        <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                          {dropoff.locationName}
                          {dropoff.poBoxDetails ? ` (${dropoff.poBoxDetails})` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Days of Week Pills */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      {RUN_DAYS_OF_WEEK.map((day) => {
                        const active = visit.activeDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            disabled={!isEditing}
                            onClick={() => handleToggleDay(idx, day)}
                            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors border ${
                              active
                                ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                                : 'bg-slate-50 text-slate-400 border-slate-200'
                            } ${isEditing ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
                          >
                            {day}
                          </button>
                        );
                      })}
                      {(visit.cadence === 'adhoc' || visit.activeDays.length === 0) && (
                        <Badge className="bg-purple-100 text-purple-800 border-purple-200 hover:bg-purple-100 text-xs ml-1">
                          On-Call / Ad-Hoc
                        </Badge>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-3 text-xs text-slate-600">
                        <span className="capitalize">Cadence: {visit.cadence}</span>
                        {visit.operatorName && (
                          <span className="flex items-center gap-1 text-slate-700 font-medium">
                            <Truck className="h-3.5 w-3.5 text-[#095c7b]" />
                            {visit.operatorName}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {(visit.cadence === 'adhoc' || visit.activeDays.length === 0) && (
                    <div className="rounded-md bg-purple-50/70 border border-purple-200/70 px-3 py-2 text-xs text-purple-900">
                      <strong>Ad-Hoc / On-Call Service:</strong> Leave days unselected to add this customer to a single day&apos;s run as needed on the Run Map, or click Configure Schedule and tap weekdays if you visit them on a regular routine.
                    </div>
                  )}

                  {/* Quick Day Presets when editing */}
                  {isEditing && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] text-slate-500 mr-1">Quick days:</span>
                      <button
                        type="button"
                        onClick={() => {
                          handleUpdateVisitField(idx, 'activeDays', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
                          handleUpdateVisitField(idx, 'cadence', 'weekly');
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        Every Weekday (Mon–Fri)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleUpdateVisitField(idx, 'activeDays', ['Mon', 'Wed', 'Fri']);
                          handleUpdateVisitField(idx, 'cadence', 'weekly');
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        Mon / Wed / Fri
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleUpdateVisitField(idx, 'activeDays', ['Tue', 'Thu']);
                          handleUpdateVisitField(idx, 'cadence', 'weekly');
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        Tue / Thu
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleUpdateVisitField(idx, 'activeDays', []);
                          handleUpdateVisitField(idx, 'cadence', 'adhoc');
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-medium bg-purple-100 hover:bg-purple-200 text-purple-800 cursor-pointer"
                      >
                        On-Call Only (No Fixed Days)
                      </button>
                    </div>
                  )}
                </div>

                {/* Editable Controls when in Edit mode */}
                {isEditing && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs text-slate-600">Service Pickup &amp; Dropoff Flow</Label>
                        <Select
                          value={flowType}
                          onValueChange={(val: RunServiceFlowType) => {
                            handleUpdateVisitField(idx, 'serviceFlowType', val);
                            if (val === 'PMPO') {
                              handleUpdateVisitField(idx, 'shift', 'PM');
                            } else if (val === 'AMPO') {
                              handleUpdateVisitField(idx, 'shift', 'AM');
                            }
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs bg-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="AMPO">
                              AMPO: Pickup Post Office → Deliver Customer
                            </SelectItem>
                            <SelectItem value="PMPO">
                              PMPO: Pickup Customer → Dropoff Post Office
                            </SelectItem>
                            <SelectItem value="BANKING">
                              Banking (EB/CB): Pickup Customer → Dropoff Bank
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-600">Customer Visit Time</Label>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 px-2 text-xs font-semibold"
                            onClick={() =>
                              handleUpdateVisitField(
                                idx,
                                'scheduledTime',
                                addMinutesToTime24(visit.scheduledTime, -15)
                              )
                            }
                          >
                            -15m
                          </Button>
                          <Input
                            type="time"
                            value={visit.scheduledTime}
                            onChange={(e) =>
                              handleUpdateVisitField(idx, 'scheduledTime', e.target.value)
                            }
                            className="h-9 text-xs bg-white font-semibold"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 px-2 text-xs font-semibold"
                            onClick={() =>
                              handleUpdateVisitField(
                                idx,
                                'scheduledTime',
                                addMinutesToTime24(visit.scheduledTime, 15)
                              )
                            }
                          >
                            +15m
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-600">How Often?</Label>
                        <Select
                          value={visit.cadence}
                          onValueChange={(val: RecurrenceCadence) => {
                            handleUpdateVisitField(idx, 'cadence', val);
                            if (val === 'adhoc') {
                              handleUpdateVisitField(idx, 'activeDays', []);
                            } else if (visit.activeDays.length === 0) {
                              handleUpdateVisitField(idx, 'activeDays', ['Mon']);
                            }
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs bg-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="weekly">Every Week (Selected Days)</SelectItem>
                            <SelectItem value="fortnightly">Every 2 Weeks (Fortnightly)</SelectItem>
                            <SelectItem value="monthly">Once a Month</SelectItem>
                            <SelectItem value="adhoc">On-Call / Ad-Hoc Only</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Editable Pickup & Dropoff Stop Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/70 p-2.5 rounded-md border border-slate-200/70">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold text-slate-700">
                          1. Pickup Location &amp; Time ({pickup.locationType === 'post_office' ? 'Post Office' : 'Customer'})
                        </Label>
                        <div className="flex items-center gap-2">
                          <Input
                            value={pickup.locationName}
                            onChange={(e) =>
                              handleUpdateEndpointField(idx, 'pickupStop', 'locationName', e.target.value)
                            }
                            placeholder="Post Office or Customer Name"
                            className="h-8 text-xs bg-white flex-1"
                          />
                          <Input
                            type="time"
                            value={pickup.scheduledTime || visit.scheduledTime}
                            onChange={(e) =>
                              handleUpdateEndpointField(idx, 'pickupStop', 'scheduledTime', e.target.value)
                            }
                            className="h-8 text-xs bg-white w-28 font-semibold"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold text-slate-700">
                          2. {dropoff.action === 'delivery' ? 'Delivery' : 'Dropoff'} Location &amp; Time (
                          {dropoff.locationType === 'post_office'
                            ? 'Post Office'
                            : dropoff.locationType === 'bank'
                            ? 'Bank'
                            : 'Customer'}
                          )
                        </Label>
                        <div className="flex items-center gap-2">
                          <Input
                            value={dropoff.locationName}
                            onChange={(e) =>
                              handleUpdateEndpointField(idx, 'dropoffStop', 'locationName', e.target.value)
                            }
                            placeholder="Customer, Post Office, or Bank Name"
                            className="h-8 text-xs bg-white flex-1"
                          />
                          <Input
                            type="time"
                            value={dropoff.scheduledTime || visit.scheduledTime}
                            onChange={(e) =>
                              handleUpdateEndpointField(idx, 'dropoffStop', 'scheduledTime', e.target.value)
                            }
                            className="h-8 text-xs bg-white w-28 font-semibold"
                          />
                        </div>
                      </div>
                    </div>

                    {/* One-Click Common Time Presets */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 mr-1">Quick time:</span>
                      {(visit.shift === 'AM' ? AM_TIME_PRESETS : PM_TIME_PRESETS).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleUpdateVisitField(idx, 'scheduledTime', preset)}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                            visit.scheduledTime === preset
                              ? 'bg-[#095c7b] text-white border-[#095c7b]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {formatTime24To12h(preset)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
            })}

            {isEditing && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => handleAddVisitSlot('AM', 'AMPO')}
                >
                  <Plus className="h-3 w-3 mr-1" /> Add AMPO Slot (PO → Customer)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => handleAddVisitSlot('PM', 'PMPO')}
                >
                  <Plus className="h-3 w-3 mr-1" /> Add PMPO Slot (Customer → PO)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => handleAddVisitSlot('AM', 'BANKING')}
                >
                  <Plus className="h-3 w-3 mr-1" /> Add Banking Slot (Customer → Bank)
                </Button>
              </div>
            )}

            {/* Operator & Access Instructions */}
            {isEditing ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-600 flex items-center gap-1">
                    <Truck className="h-3.5 w-3.5 text-[#095c7b]" />
                    Default Assigned Operator / Driver
                  </Label>
                  <Select
                    value={defaultOperatorId}
                    onValueChange={(val) => {
                      setDefaultOperatorId(val);
                      const op = operators.find((o) => o.internalId === val);
                      const opName = op
                        ? `${op.givenNames || ''} ${op.surname || ''}`.trim()
                        : undefined;
                      setVisits((prev) =>
                        prev.map((v) => ({
                          ...v,
                          operatorId: val === 'UNASSIGNED' ? undefined : val,
                          operatorName: val === 'UNASSIGNED' ? undefined : opName,
                        }))
                      );
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Select Operator" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UNASSIGNED">
                        Primary Franchisee Operator (Default)
                      </SelectItem>
                      {operators.map((op) => {
                        const fullName = `${op.givenNames || ''} ${op.surname || ''}`.trim();
                        return (
                          <SelectItem key={op.internalId} value={op.internalId}>
                            {fullName || op.internalId} ({op.internalId})
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-600 flex items-center gap-1">
                    <KeyRound className="h-3.5 w-3.5 text-[#095c7b]" />
                    Site Access / Mailroom Notes
                  </Label>
                  <Textarea
                    value={accessNotes}
                    onChange={(e) => setAccessNotes(e.target.value)}
                    placeholder="e.g. Level 3 reception, key fob #12, buzz loading dock..."
                    className="min-h-[60px] text-xs bg-white"
                  />
                </div>
              </div>
            ) : (
              accessNotes && (
                <div className="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 flex items-start gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-[#095c7b] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-slate-700 mr-1">Access Notes:</span>
                    {accessNotes}
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <Link
            href={workbenchHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline"
          >
            <MapPin className="h-3.5 w-3.5" />
            View Full Run on Interactive Map &amp; Schedule
            <ExternalLink className="h-3 w-3" />
          </Link>

          {isEditing && (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setIsEditing(false);
                  loadSchedule();
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs bg-[#095c7b] hover:bg-[#074861] text-white"
                onClick={handleSave}
                disabled={saving}
              >
                <Save className="h-3.5 w-3.5 mr-1" />
                {saving ? 'Saving...' : 'Save Customer Run Schedule'}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
