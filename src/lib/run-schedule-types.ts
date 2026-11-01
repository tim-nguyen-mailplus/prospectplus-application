export type RunDayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';

export const RUN_DAYS_OF_WEEK: RunDayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export type RunShiftSlot = 'AM' | 'PM';

export type RecurrenceCadence = 'weekly' | 'fortnightly' | 'monthly' | 'adhoc';

export type RunStopLocationType = 'customer' | 'post_office' | 'bank';

export type RunServiceFlowType = 'AMPO' | 'PMPO' | 'BANKING' | 'CUSTOM';

export type RunStopActionType = 'pickup' | 'delivery' | 'dropoff' | 'pickup_and_delivery';

export interface RunLocationEndpoint {
  locationType: RunStopLocationType;
  /**
   * Action performed at this leg stop ('pickup' for leg 1, 'delivery' or 'dropoff' for leg 2)
   */
  action?: 'pickup' | 'delivery' | 'dropoff';
  /**
   * Display name of the stop location (e.g. "Sydney GPO (PO Box 123)", "Acme Corp", "Commonwealth Bank")
   */
  locationName: string;
  /**
   * Optional PO Box / Locked Bag identifier for Post Office stops
   */
  poBoxDetails?: string;
  address?: {
    address1?: string;
    street: string;
    city: string;
    state: string;
    zip: string;
    lat?: number;
    lng?: number;
  };
  /**
   * 24h HH:mm time for this specific pickup or delivery/dropoff leg
   */
  scheduledTime: string;
  notes?: string;
}

export interface CustomerScheduledVisit {
  id: string;
  customerId: string;
  customerEntityId?: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  shift: RunShiftSlot;
  /**
   * Service flow category determining the Pickup -> Delivery/Dropoff direction:
   * - AMPO: Pickup from Post Office -> Delivery to Customer Location
   * - PMPO: Pickup from Customer Location -> Dropoff to Post Office
   * - BANKING (EB/CB): Pickup from Customer Location -> Dropoff to Bank
   */
  serviceFlowType?: RunServiceFlowType;
  /**
   * First leg of the service (Pickup stop: Post Office for AMPO, Customer for PMPO & EB/CB)
   */
  pickupStop?: RunLocationEndpoint;
  /**
   * Second leg of the service (Delivery/Dropoff stop: Customer for AMPO, Post Office for PMPO, Bank for EB/CB)
   */
  dropoffStop?: RunLocationEndpoint;
  /**
   * 24h HH:mm format representing the customer's usual visit time, e.g. '09:15' or '15:45'
   */
  scheduledTime: string;
  /**
   * Optional end of time window in HH:mm format, e.g. '09:30'
   */
  timeWindowEnd?: string;
  /**
   * Estimated duration at the customer stop in minutes (default 10)
   */
  estimatedDurationMinutes: number;
  /**
   * Days of the week the customer is visited in this shift slot
   */
  activeDays: RunDayOfWeek[];
  /**
   * Recurrence cadence derived from customer's service frequency
   */
  cadence: RecurrenceCadence;
  /**
   * Canonical service names performed during this visit (e.g. ['AMPO'], ['PMPO'], ['EB', 'CB'])
   */
  servicesPerformed: string[];
  /**
   * Raw frequency labels from the customer's services (for audit/display)
   */
  sourceFrequencyLabels?: string[];
  /**
   * Assigned operator / driver internalId (optional — defaults to franchisee primary operator)
   */
  operatorId?: string;
  operatorName?: string;
  /**
   * Customer site address details
   */
  address?: {
    address1?: string;
    street: string;
    city: string;
    state: string;
    zip: string;
    lat?: number;
    lng?: number;
  };
  contactName?: string;
  contactPhone?: string;
  /**
   * Site entry, key/fob, mailroom, or special instructions for this customer visit
   */
  accessNotes?: string;
  /**
   * Manual tie-breaker order when two visits share the exact same scheduledTime
   */
  sequenceOrder?: number;
  /**
   * Whether this visit schedule is active or paused (e.g., customer holiday hold)
   */
  isActive: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface DailyRunException {
  id: string;
  date: string; // YYYY-MM-DD
  visitId: string;
  customerId: string;
  type: 'skip' | 'reschedule' | 'extra_adhoc' | 'reassign_operator';
  overrideTime?: string; // HH:mm
  overrideShift?: RunShiftSlot;
  overrideOperatorId?: string;
  overrideOperatorName?: string;
  reason?: string;
  createdBy?: string;
  createdAt: string;
}

export interface CustomerRunScheduleSummary {
  hasSchedule: boolean;
  visits: CustomerScheduledVisit[];
  defaultOperatorId?: string;
  defaultOperatorName?: string;
  accessNotes?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface FranchiseeRunScheduleDoc {
  id: string; // franchiseeId (or normalized franchisee slug)
  franchiseeId: string;
  franchiseeName: string;
  defaultAmStartTime: string; // e.g. '08:00'
  defaultPmStartTime: string; // e.g. '14:00'
  defaultStopDurationMinutes: number; // e.g. 10
  visits: CustomerScheduledVisit[];
  exceptions?: DailyRunException[];
  updatedAt: string;
  updatedBy: string;
  updatedByName?: string;
}

export interface CustomerScheduleDriftItem {
  customerId: string;
  customerEntityId?: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  driftType: 'unscheduled_customer' | 'missing_shift' | 'frequency_mismatch';
  description: string;
  expectedVisits: CustomerScheduledVisit[];
  existingVisits: CustomerScheduledVisit[];
}
