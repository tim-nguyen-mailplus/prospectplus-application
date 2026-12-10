import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { 
  startOfDay, endOfDay, startOfWeek, endOfWeek, 
  startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, 
  startOfYear, endOfYear, subDays, subWeeks, subMonths, subYears,
  format as dateFnsFormat, isValid
} from 'date-fns'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function safeFormatDate(dateVal: any, formatStr: string = 'MMM d, yyyy'): string {
  if (!dateVal) return '-';
  try {
    let d: Date | null = null;
    if (dateVal instanceof Date) {
      d = dateVal;
    } else if (typeof dateVal === 'object') {
      if (typeof dateVal.toDate === 'function') {
        d = dateVal.toDate();
      } else if ('seconds' in dateVal && 'nanoseconds' in dateVal) {
        d = new Date(dateVal.seconds * 1000 + (dateVal.nanoseconds || 0) / 1000000);
      } else if ('_seconds' in dateVal) {
        d = new Date(dateVal._seconds * 1000 + (dateVal._nanoseconds || 0) / 1000000);
      }
    }
    if (!d) {
      let cleaned = String(dateVal).trim();
      cleaned = cleaned.replace(/\s*\([^)]*\)$/, '');
      const slashParts = cleaned.split('/');
      if (slashParts.length === 3 && slashParts[0] && slashParts[1] && slashParts[2]) {
        const [day, month, year] = slashParts.map(Number);
        if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
          const fullYear = year < 100 ? 2000 + year : year;
          d = new Date(fullYear, month - 1, day, 0, 0, 0, 0);
        }
      } else if (/^\d+(\.\d+)?$/.test(cleaned)) {
        const num = Number(cleaned);
        if (!isNaN(num) && num > 0) {
          const ms = num < 1e11 ? Math.round(num * 1000) : (num > 1e14 ? Math.round(num / 1000) : Math.round(num));
          d = new Date(ms);
        }
      } else {
        d = new Date(cleaned);
      }
    }
    if (d && isValid(d)) {
      return dateFnsFormat(d, formatStr);
    }
  } catch (e) {
    console.error("Error formatting date:", dateVal, e);
  }
  return '-';
}

export function getPreviousWorkingDayToTodayRange(): { from: Date; to: Date } {
  const now = new Date();
  let fromDate = subDays(now, 1);
  if (fromDate.getDay() === 0) {
    fromDate = subDays(fromDate, 2);
  } else if (fromDate.getDay() === 6) {
    fromDate = subDays(fromDate, 1);
  }
  return {
    from: startOfDay(fromDate),
    to: endOfDay(now),
  };
}

export function getQuickDateRange(preset: string): { from: Date; to: Date } {
  const now = new Date();
  const normalized = preset.toLowerCase().replace(/[^a-z0-9]/g, '');
  
  switch (normalized) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'yesterday': {
      const yesterday = subDays(now, 1);
      return { from: startOfDay(yesterday), to: endOfDay(yesterday) };
    }
    case 'todayandyesterday':
    case 'todaysandyesterdayscalls':
    case 'yesterdayandtoday':
    case 'yesterdaytoday':
    case 'yesterdayandtodayworkingdays': {
      return getPreviousWorkingDayToTodayRange();
    }
    case 'thisweek':
      return { from: startOfWeek(now, { weekStartsOn: 1 }), to: endOfWeek(now, { weekStartsOn: 1 }) };
    case 'lastweek': {
      const lastWeek = subWeeks(now, 1);
      return { from: startOfWeek(lastWeek, { weekStartsOn: 1 }), to: endOfWeek(lastWeek, { weekStartsOn: 1 }) };
    }
    case 'lastandthisweek':
    case 'lastweekandthisweek':
    case 'lastweekthisweek': {
      const lastWeek = subWeeks(now, 1);
      return { from: startOfWeek(lastWeek, { weekStartsOn: 1 }), to: endOfWeek(now, { weekStartsOn: 1 }) };
    }
    case 'thismonth':
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case 'lastmonth': {
      const lastMonth = subMonths(now, 1);
      return { from: startOfMonth(lastMonth), to: endOfMonth(lastMonth) };
    }
    case 'prevandthismonth':
    case 'previousandthismonth':
    case 'prevmonththismonth': {
      const lastMonth = subMonths(now, 1);
      return { from: startOfMonth(lastMonth), to: endOfMonth(now) };
    }
    case 'thisquarter':
      return { from: startOfQuarter(now), to: endOfQuarter(now) };
    case 'thisyear':
      return { from: startOfYear(now), to: endOfYear(now) };
    case 'lastyear': {
      const lastYear = subYears(now, 1);
      return { from: startOfYear(lastYear), to: endOfYear(lastYear) };
    }
    case 'last7':
    case 'last7days': {
      const start = subDays(now, 7);
      return { from: startOfDay(start), to: endOfDay(now) };
    }
    case 'last30':
    case 'last30days': {
      const start = subDays(now, 30);
      return { from: startOfDay(start), to: endOfDay(now) };
    }
    default:
      return { from: startOfMonth(now), to: endOfMonth(now) };
  }
}


/**
 * Checks if a given date is outside of standard office hours (9 AM - 5 PM AEST, Mon-Fri).
 * AEST is UTC+10 (using Australia/Brisbane as it doesn't observe Daylight Saving).
 */
export function isOutsideOfficeHours(date: Date) {
  const options: Intl.DateTimeFormatOptions = {
    timeZone: 'Australia/Brisbane',
    hour12: false,
    hour: 'numeric',
    weekday: 'short'
  };
  
  const formatter = new Intl.DateTimeFormat('en-AU', options);
  const parts = formatter.formatToParts(date);
  
  const hourPart = parts.find(p => p.type === 'hour')?.value;
  const weekdayPart = parts.find(p => p.type === 'weekday')?.value;
  
  if (!hourPart || !weekdayPart) return false;
  
  const hour = parseInt(hourPart, 10);
  const isWeekend = weekdayPart === 'Sat' || weekdayPart === 'Sun';
  const isOutsideTime = hour < 9 || hour >= 17;

  return isWeekend || isOutsideTime;
}

/**
 * Formats a date in a specific timezone, defaulting to Australia/Sydney.
 */
export function formatInTimezone(
  date: Date | string | undefined, 
  timezone: string | undefined, 
  options: Intl.DateTimeFormatOptions | 'PP' | 'PPP' | 'PPpp' | 'yyyy-MM-dd' | 'HH:mm' | 'yyyy-MM' = { dateStyle: 'medium' }
) {
  if (!date) return 'N/A';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return 'Invalid Date';
  
  const tz = timezone || 'Australia/Sydney';
  
  if (typeof options === 'string') {
    if (options === 'PP') {
      return new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeZone: tz }).format(d);
    }
    if (options === 'PPP') {
      return new Intl.DateTimeFormat('en-AU', { dateStyle: 'long', timeZone: tz }).format(d);
    }
    if (options === 'PPpp') {
      return new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'medium', timeZone: tz }).format(d);
    }
    if (options === 'yyyy-MM-dd') {
      const year = new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric' }).format(d);
      const month = new Intl.DateTimeFormat('en-AU', { timeZone: tz, month: '2-digit' }).format(d);
      const day = new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: '2-digit' }).format(d);
      return `${year}-${month}-${day}`;
    }
    if (options === 'yyyy-MM') {
      const year = new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric' }).format(d);
      const month = new Intl.DateTimeFormat('en-AU', { timeZone: tz, month: '2-digit' }).format(d);
      return `${year}-${month}`;
    }
    if (options === 'HH:mm') {
      const hour = new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: '2-digit', hour12: false }).format(d);
      const minute = new Intl.DateTimeFormat('en-AU', { timeZone: tz, minute: '2-digit' }).format(d);
      return `${hour}:${minute}`;
    }
  }

  try {
    return new Intl.DateTimeFormat('en-AU', {
      ...(options as Intl.DateTimeFormatOptions),
      timeZone: tz
    }).format(d);
  } catch (e) {
    console.warn(`Invalid timezone or options provided: ${tz}. Falling back to Australia/Sydney.`);
    return new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney'
    }).format(d);
  }
}

/**
 * Safely parses a date string, resolving format variations like DD/MM/YYYY
 * and cleaning up timezone name suffixes (e.g. "(PDT)", "(AEST)") which
 * cause standard Date constructor to fail in many browsers (like Safari).
 */
export function parseDateString(dateVal: any): Date | null {
  if (!dateVal) return null;

  // If it's already a Date object
  if (dateVal instanceof Date) {
    const d = new Date(dateVal);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  // If it's a Firestore Timestamp (has toDate method or seconds/nanoseconds properties)
  if (typeof dateVal === 'object') {
    if (typeof dateVal.toDate === 'function') {
      const d = dateVal.toDate();
      d.setHours(0, 0, 0, 0);
      return d;
    }
    if ('seconds' in dateVal && 'nanoseconds' in dateVal) {
      const d = new Date(dateVal.seconds * 1000 + dateVal.nanoseconds / 1000000);
      d.setHours(0, 0, 0, 0);
      return d;
    }
  }
  
  let cleaned = String(dateVal).trim();
  cleaned = cleaned.replace(/\s*\([^)]*\)$/, '');
  
  const dateTimeParts = cleaned.split(' ');
  const datePart = dateTimeParts[0];
  const dateParts = datePart.split('/');
  if (dateParts.length === 3) {
    const [day, month, year] = dateParts.map(Number);
    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      const fullYear = year < 100 ? 2000 + year : year;
      return new Date(fullYear, month - 1, day, 0, 0, 0, 0);
    }
  }
  
  const date = new Date(cleaned);
  if (isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * Returns a date string in Sydney timezone (ISO format with offset).
 */
export function getSydneyISOString(date: Date = new Date()): string {
  const tz = 'Australia/Sydney';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const getVal = (type: string) => parts.find(p => p.type === type)!.value;

  const year = getVal('year');
  const month = getVal('month');
  const day = getVal('day');
  const hour = getVal('hour');
  const minute = getVal('minute');
  const second = getVal('second');

  // Offset format: GMT+10 or GMT+11
  const tzParts = new Intl.DateTimeFormat('en-AU', {
    timeZone: tz,
    timeZoneName: 'longOffset',
  }).formatToParts(date);
  const offsetVal = tzParts.find(p => p.type === 'timeZoneName')?.value || 'GMT+10';
  const offset = offsetVal.replace('GMT', '').replace('UTC', '').trim() || '+10:00';

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`;
}

/**
 * Validates an Australian Business Number (ABN) using the official check digit algorithm.
 */
export function validateABN(abn: string): boolean {
  const cleanAbn = abn.replace(/\s+/g, '').replace(/-/g, '');
  if (!/^\d{11}$/.test(cleanAbn)) {
    return false;
  }
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    let digit = parseInt(cleanAbn[i], 10);
    if (i === 0) {
      digit -= 1;
    }
    sum += digit * weights[i];
  }
  return sum % 89 === 0;
}

/**
 * Checks whether an activity was manually performed by a user (e.g. manual call, email, meeting, or note)
 * rather than automatically generated by system background processes, webhooks, or campaigns.
 */
export function isManualActivity(act: any): boolean {
  if (!act) return false;

  // 1. Check explicit automated / system / data management / csv upload flags
  if (
    act.isAutomated === true ||
    act.automated === true ||
    act.isSystem === true ||
    act.autoGenerated === true ||
    act.isAuto === true ||
    act.isDataManagement === true ||
    act.isCsvUpload === true ||
    act.channel === 'automated'
  ) {
    return false;
  }

  // 2. Check source field
  const source = (act.source || '').toString().toLowerCase();
  if (
    [
      'system',
      'automation',
      'campaign',
      'nurture',
      'api',
      'webhook',
      'netsuite',
      'bot',
      'cron',
      'data_management',
      'data-management',
      'csv_upload',
      'csv',
      'bulk_import',
      'import_wizard'
    ].includes(source)
  ) {
    return false;
  }

  // 3. Check author
  const author = (act.author || '').toString().trim().toLowerCase();
  if (
    !author ||
    author === 'unknown rep' ||
    author === 'unassigned' ||
    author.includes('system') ||
    author.includes('engine') ||
    author.includes('webhook') ||
    author.includes('api') ||
    author.includes('assistant') ||
    author.includes('operator') ||
    author.includes('nudge') ||
    author.includes('cron') ||
    author.includes('automation') ||
    author.includes('bot') ||
    author.includes('prospectplus') ||
    author.includes('netsuite') ||
    author.includes('opt-out') ||
    author.includes('portal') ||
    author.includes('booking') ||
    author.includes('registration') ||
    author.includes('external') ||
    author.includes('data management') ||
    author.includes('csv upload') ||
    author.includes('bulk import')
  ) {
    return false;
  }

  // 4. Check notes / content / title / event for automated, data management, and csv upload patterns
  const noteText = (act.notes || act.content || act.event || act.title || '').toString().toLowerCase();
  
  // CSV Uploads & Bulk Imports
  if (
    noteText.includes('csv') ||
    noteText.includes('bulk import') ||
    noteText.includes('import wizard') ||
    noteText.includes('lead imported') ||
    noteText.includes('imported via') ||
    noteText.includes('imported as') ||
    noteText.includes('imported from')
  ) {
    return false;
  }

  // Data Management, status changes & bucket transitions
  if (
    noteText.includes('data management') ||
    noteText.includes('data-management') ||
    noteText.includes('status changed') ||
    noteText.includes('status updated') ||
    noteText.includes('bucket updated') ||
    noteText.includes('bucket changed') ||
    noteText.includes('stage changed') ||
    noteText.includes('lead moved to') ||
    noteText.includes('reassigned to') ||
    noteText.includes('auto-assigned') ||
    noteText.includes('system note:') ||
    noteText.includes('system:')
  ) {
    return false;
  }

  // Automated campaigns / nurture / drip emails / SMS
  if (
    noteText.includes('campaign email') ||
    noteText.includes('sent campaign email') ||
    noteText.includes('campaign:') ||
    noteText.includes('nurture:') ||
    noteText.includes('nurture sequence') ||
    noteText.includes('nurture step') ||
    noteText.includes('automated email') ||
    noteText.includes('automated sms') ||
    noteText.includes('drip email') ||
    noteText.includes('enrolled in nurture') ||
    noteText.includes('opt-out') ||
    noteText.includes('unsubscribed')
  ) {
    return false;
  }

  // Automated integrations / logs / syncs / maintenance
  if (
    noteText.includes('netsuite sync') ||
    noteText.includes('transcript added') ||
    noteText.includes('synced from') ||
    noteText.includes('batch updated') ||
    noteText.includes('scanned by') ||
    noteText.includes('triggered') ||
    noteText.includes('rule executed') ||
    noteText.includes('localmile nudge') ||
    noteText.includes('localmile.plus webhook') ||
    noteText.includes('performed by: system') ||
    noteText.includes('system backfill script') ||
    noteText.includes('avatar updated') ||
    noteText.includes('lead merged')
  ) {
    return false;
  }

  return true;
}

/**
 * Checks whether an email was manually sent by a user (excluding marketing campaigns and system senders).
 */
export function isManualEmail(email: { campaignId?: string; sender?: string }): boolean {
  if (!email) return false;
  if (email.campaignId) return false;
  
  if (email.sender) {
    const senderLower = email.sender.toLowerCase();
    const isSystemSender = 
      senderLower.includes('system') || 
      senderLower.includes('engine') || 
      senderLower.includes('webhook') || 
      senderLower.includes('api') || 
      senderLower.includes('assistant') || 
      senderLower.includes('operator') || 
      senderLower.includes('nudge') || 
      senderLower.includes('no-reply') || 
      senderLower.includes('noreply');
    if (isSystemSender) return false;
  }
  
  return true;
}

/**
 * Calculates business hours (9:00 AM - 5:00 PM Mon-Fri Sydney time) between two dates.
 */
export function calculateBusinessHoursSydney(start: Date, end: Date): number {
  if (!start || !end || start >= end || !isValid(start) || !isValid(end)) return 0;
  
  const getSydneyLocal = (d: Date): Date => {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Australia/Sydney',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false
    });
    const parts = formatter.formatToParts(d);
    const partObj: Record<string, string> = {};
    for (const part of parts) {
      partObj[part.type] = part.value;
    }
    const hour = parseInt(partObj.hour, 10);
    return new Date(
      parseInt(partObj.year, 10),
      parseInt(partObj.month, 10) - 1,
      parseInt(partObj.day, 10),
      hour === 24 ? 0 : hour,
      parseInt(partObj.minute, 10),
      parseInt(partObj.second, 10)
    );
  };

  const startSyd = getSydneyLocal(start);
  const endSyd = getSydneyLocal(end);

  const startDay = new Date(startSyd.getFullYear(), startSyd.getMonth(), startSyd.getDate());
  const endDay = new Date(endSyd.getFullYear(), endSyd.getMonth(), endSyd.getDate());

  const msPerDay = 24 * 60 * 60 * 1000;

  // If start and end are on the same calendar day
  if (startDay.getTime() === endDay.getTime()) {
    const dayOfWeek = startSyd.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) return 0;

    const businessStart = new Date(startDay);
    businessStart.setHours(9, 0, 0, 0);
    const businessEnd = new Date(startDay);
    businessEnd.setHours(17, 0, 0, 0);

    const clampedStart = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), startSyd.getTime())));
    const clampedEnd = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), endSyd.getTime())));

    return Math.max(0, clampedEnd.getTime() - clampedStart.getTime()) / (1000 * 60 * 60);
  }

  let totalMs = 0;

  // 1. First day business hours
  const startDayOfWeek = startSyd.getDay();
  if (startDayOfWeek !== 0 && startDayOfWeek !== 6) {
    const businessStart = new Date(startDay);
    businessStart.setHours(9, 0, 0, 0);
    const businessEnd = new Date(startDay);
    businessEnd.setHours(17, 0, 0, 0);

    const clampedStart = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), startSyd.getTime())));
    totalMs += Math.max(0, businessEnd.getTime() - clampedStart.getTime());
  }

  // 2. Intermediate days
  let currentDay = new Date(startDay.getTime() + msPerDay);
  while (currentDay.getTime() < endDay.getTime()) {
    const dayOfWeek = currentDay.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      totalMs += 8 * 60 * 60 * 1000; // 8 hours (9am-5pm)
    }
    currentDay.setTime(currentDay.getTime() + msPerDay);
  }

  // 3. Last day business hours
  const endDayOfWeek = endSyd.getDay();
  if (endDayOfWeek !== 0 && endDayOfWeek !== 6) {
    const businessStart = new Date(endDay);
    businessStart.setHours(9, 0, 0, 0);
    const businessEnd = new Date(endDay);
    businessEnd.setHours(17, 0, 0, 0);

    const clampedEnd = new Date(Math.max(businessStart.getTime(), Math.min(businessEnd.getTime(), endSyd.getTime())));
    totalMs += Math.max(0, clampedEnd.getTime() - businessStart.getTime());
  }

  return totalMs / (1000 * 60 * 60);
}

export function getLeadDisplayDateValue(lead: any): string | undefined {
  if (!lead) return undefined;
  const status = typeof lead === 'string' ? lead : (lead.customerStatus || lead.status || '');
  if (status === 'LocalMile Opportunity' || (typeof lead === 'string' && lead.includes('LocalMile Opportunity'))) {
    return (
      lead.dateRegistrationSent ||
      lead.registrationSentAt ||
      lead.localMileRegistrationSentAt ||
      lead.localMileOpportunityAt ||
      lead.trialStartedAt ||
      lead.assignedToDialerAt ||
      lead.dateLeadEntered
    );
  }
  if (status === 'LocalMile Pending' || (typeof lead === 'string' && lead.includes('LocalMile Pending'))) {
    return (
      lead.localMileTermsAcceptedAt ||
      lead.localMileTnCAcceptedAt ||
      lead.dateLocalmileAccepted ||
      lead.localMileAcceptedAt ||
      lead.trialStartedAt ||
      lead.dateLeadEntered
    );
  }
  if (typeof lead === 'object' && lead !== null) {
    return lead.lostAt || lead.archivedAt || lead.dateLocalmileAccepted || lead.localMileAcceptedAt || lead.dateRegistrationSent || lead.dateLeadEntered;
  }
  return typeof lead === 'string' ? undefined : lead.dateLeadEntered;
}

export function getLeadDisplayDateLabel(lead: any): string {
  if (!lead) return 'Date Lead Entered';
  const status = typeof lead === 'string' ? lead : (lead.customerStatus || lead.status || '');
  if (status === 'LocalMile Opportunity' || status.includes('LocalMile Opportunity')) {
    return 'Date Registration Sent';
  }
  if (status === 'LocalMile Pending' || status.includes('LocalMile Pending')) {
    return 'Date LocalMile Accepted';
  }
  if (typeof lead === 'string' && (lead.includes('Lost') || lead.includes('LM Opp'))) {
    return 'Date Lost / Entered';
  }
  return 'Date Lead Entered';
}

/**
 * Checks if a lead has an accepted or signed SCF (Service Confirmation Form).
 */
export function isScfAcceptedForLead(lead: any): boolean {
  if (!lead) return false;
  return Boolean(
    lead.scfAcceptedAt ||
    lead.tncAcceptedAt ||
    lead.termsAcceptedAt ||
    lead.emailTermsAcceptedAt ||
    lead.status === 'Quote Accepted' ||
    lead.customerStatus === 'Quote Accepted' ||
    lead.status === 'Accepted' ||
    lead.customerStatus === 'Accepted' ||
    lead.scfStatus === 'Accepted' ||
    lead.scfStatus === 'Signed' ||
    (Array.isArray(lead.scfLinks) && lead.scfLinks.some((s: any) => s.status === 'Accepted' || s.status === 'Signed' || !!s.acceptedAt)) ||
    (Array.isArray(lead.scfs) && lead.scfs.some((s: any) => s.status === 'Accepted' || s.status === 'Signed' || s.status === 'Quote Accepted' || !!s.acceptedAt || !!s.signedAt))
  );
}

/**
 * Determines if a lead or company is a test entity (e.g. used for testing where company name contains 'test').
 */
export function isTestLeadOrCompany(lead?: any): boolean {
  if (!lead) return false;
  if (lead.isTest || lead.testing) return true;
  const name = (lead.companyName || lead.company || lead.name || lead.leadName || '').toString().trim();
  if (!name) return false;
  return name.toLowerCase().includes('test');
}

/**
 * Determines if a lead or company is a parent container/placeholder record (name ending with '- Parent').
 */
export function isParentSuffixLeadOrCompany(lead?: any): boolean {
  if (!lead) return false;
  const name = (lead.companyName || lead.company || lead.name || lead.leadName || lead.businessName || '').toString().trim().toLowerCase();
  if (!name) return false;
  return name.endsWith('- parent') || name.endsWith(' - parent') || name.endsWith('-parent');
}

/**
 * Normalized representation of an individual invoice line item.
 */
export interface NormalizedInvoiceLineItem {
  service: string;
  itemName?: string;
  itemId?: string;
  itemCode?: string;
  rate: number;
  qty: number;
  totalAmount: number;
  itemDetails?: string;
  frequency?: string;
  gstApplicable?: string | boolean;
}

export function isAccountAdminFeeLineItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const id = String(item.itemId || item.id || '').toLowerCase().trim();
  const code = String(item.itemCode || item.code || '').toLowerCase().trim();
  const name = String(
    item.service ||
      item.itemName ||
      item.item ||
      item.name ||
      item.description ||
      item.memo ||
      item.serviceName ||
      item.product ||
      item.lineItem ||
      item.title ||
      item['Item'] ||
      item['Description'] ||
      item['Service'] ||
      ''
  )
    .toLowerCase()
    .trim();

  return (
    id === '8729' ||
    id === '10909' ||
    code === 'admin fee' ||
    code === 'account admin fee' ||
    code === 'account administration fee' ||
    name === 'account administration fee' ||
    name === 'account admin fee' ||
    name === 'admin fee' ||
    name.includes('administration fee') ||
    name.includes('admin fee')
  );
}

export function isFuelSurchargeLineItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const id = String(item.itemId || item.id || '').toLowerCase().trim();
  const code = String(item.itemCode || item.code || '').toLowerCase().trim();
  const name = String(
    item.service ||
      item.itemName ||
      item.item ||
      item.name ||
      item.description ||
      item.memo ||
      item.serviceName ||
      item.product ||
      item.lineItem ||
      item.title ||
      item['Item'] ||
      item['Description'] ||
      item['Service'] ||
      ''
  )
    .toLowerCase()
    .trim();

  return (
    id === 'fuel_surcharge' ||
    id.includes('fuel_surcharge') ||
    code === 'fuel_surcharge' ||
    code.includes('fuel_surcharge') ||
    name.includes('fuel surcharge')
  );
}

/**
 * Returns sort priority for invoice line items so that:
 * 0 = Standard service/product items
 * 1 = Account Administration Fee (second-to-last line)
 * 2 = Fuel Surcharge (very last line)
 */
export function getInvoiceLineItemSortPriority(item: any): number {
  if (isFuelSurchargeLineItem(item)) return 2;
  if (isAccountAdminFeeLineItem(item)) return 1;
  return 0;
}

/**
 * Robustly parses and normalizes line items from an invoice document.
 * Handles arrays, JSON strings, object dictionaries/maps, and varied key naming conventions
 * (e.g. NetSuite imports with item/quantity/amount or standard service/rate/qty/totalAmount).
 * Ensures Account Administration Fee and Fuel Surcharge are always the last 2 lines.
 */
export function getInvoiceLineItems(invoice: any): NormalizedInvoiceLineItem[] {
  if (!invoice || typeof invoice !== 'object') return [];

  // Check possible field names where items might be stored
  let rawItems = invoice.items ?? invoice.lineItems ?? invoice.invoiceItems ?? invoice.lines ?? invoice.itemLines ?? invoice.products ?? invoice.services;

  if (!rawItems) return [];

  // Handle JSON stringified items
  if (typeof rawItems === 'string') {
    const trimmed = rawItems.trim();
    if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed) || (typeof parsed === 'object' && parsed !== null)) {
          rawItems = parsed;
        } else {
          return [];
        }
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }

  // Handle object dictionary / map (e.g. { "0": {...}, "1": {...} })
  if (typeof rawItems === 'object' && !Array.isArray(rawItems) && rawItems !== null) {
    rawItems = Object.values(rawItems);
  }

  if (!Array.isArray(rawItems)) return [];

  const itemsList = [...rawItems];

  // If invoice has adminFeeRows defined separately and not already in items, include them
  if (Array.isArray(invoice.adminFeeRows) && invoice.adminFeeRows.length > 0) {
    const hasAdminFee = itemsList.some((it: any) => isAccountAdminFeeLineItem(it));

    if (!hasAdminFee) {
      invoice.adminFeeRows.forEach((r: any) => {
        if (!r || typeof r !== 'object') return;
        const q = typeof r.qty === 'number' ? r.qty : parseFloat(String(r.qty || '1'));
        const rate = typeof r.rate === 'number' ? r.rate : parseFloat(String(r.rate || '9.00'));
        const qtyNum = isNaN(q) || q < 0 ? 1 : q;
        const rateNum = isNaN(rate) ? 9.00 : rate;
        itemsList.push({
          service: 'Account Administration Fee',
          itemName: 'Account Administration Fee',
          itemId: '8729',
          qty: qtyNum,
          rate: rateNum,
          totalAmount: Number((qtyNum * rateNum).toFixed(2)),
          itemDetails: 'Standard monthly processing'
        });
      });
    }
  }

  // If invoice has fuelSurcharge defined on header and not already in items, include it
  if (invoice.includeFuelSurcharge && Number(invoice.fuelSurchargeAmount || 0) > 0) {
    const hasFuelSurcharge = itemsList.some((it: any) => isFuelSurchargeLineItem(it));
    if (!hasFuelSurcharge) {
      const fuelAmt = Number(Number(invoice.fuelSurchargeAmount).toFixed(2));
      const fuelPct = Number(invoice.fuelSurchargePercent || 0);
      itemsList.push({
        service: 'Fuel Surcharge',
        itemName: 'Fuel Surcharge',
        itemId: 'fuel_surcharge',
        qty: 1,
        rate: fuelAmt,
        totalAmount: fuelAmt,
        itemDetails: fuelPct > 0 ? `${fuelPct.toFixed(2)}% on invoice subtotal` : undefined,
        gstApplicable: 'Yes',
      });
    }
  }

  return itemsList
    .filter((item: any) => item !== null && item !== undefined && typeof item === 'object')
    .map((item: any) => {
      // 1. Service / Description / Item name
      const service = String(
        item.service ||
        item.itemName ||
        item.item ||
        item.description ||
        item.name ||
        item.memo ||
        item.serviceName ||
        item.product ||
        item.lineItem ||
        item.title ||
        item['Item'] ||
        item['Description'] ||
        item['Service'] ||
        'Service'
      ).trim();

      // 2. Quantity
      const rawQty = item.qty ?? item.quantity ?? item.count ?? item['Quantity'] ?? item['Qty'];
      const qtyNum = typeof rawQty === 'number' ? rawQty : parseFloat(String(rawQty ?? '1'));
      const qty = isNaN(qtyNum) || qtyNum < 0 ? 1 : qtyNum;

      // 3. Rate / Unit Price & Total Amount
      const rawRate = item.rate ?? item.unitPrice ?? item.price ?? item.rateAmount ?? item['Rate'] ?? item['Price'];
      const rawAmount = item.totalAmount ?? item.amount ?? item.total ?? item.grossAmount ?? item.netAmount ?? item['Amount'] ?? item['Total'];

      let rate = typeof rawRate === 'number' ? rawRate : parseFloat(String(rawRate ?? ''));
      let totalAmount = typeof rawAmount === 'number' ? rawAmount : parseFloat(String(rawAmount ?? ''));

      if (isNaN(rate) && !isNaN(totalAmount)) {
        rate = qty > 0 ? totalAmount / qty : totalAmount;
      } else if (isNaN(rate)) {
        rate = 0;
      }

      if (isNaN(totalAmount)) {
        totalAmount = rate * qty;
      }

      return {
        service,
        itemName: String(item.itemName || service).trim(),
        itemId: item.itemId ? String(item.itemId).trim() : undefined,
        itemCode: item.itemCode || item.code ? String(item.itemCode || item.code).trim() : undefined,
        rate,
        qty,
        totalAmount,
        itemDetails: item.itemDetails ? String(item.itemDetails).trim() : undefined,
        frequency: item.frequency ? String(item.frequency).trim() : undefined,
        gstApplicable: item.gstApplicable,
      };
    })
    .sort((a, b) => {
      const priorityDiff = getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b);
      if (priorityDiff !== 0) return priorityDiff;
      return (b.totalAmount || 0) - (a.totalAmount || 0);
    });
}

/**
 * Normalizes an external portal URL for safe rendering as an anchor href.
 * Rejects unsafe schemes (e.g. javascript:) and prefixes https:// if omitted.
 */
export function normalizePortalUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}



