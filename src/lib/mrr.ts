import type { Lead } from '@/lib/types';

/**
 * Calculates monthly recurring revenue (MRR) for a lead or company object based on its configured services, rates, and frequencies.
 */
export function calculateMonthlyValue(lead: Lead | any, ignoreStatusCheck: boolean = false): number {
  if (!lead) return 0;

  const currentStatus = (lead.customerStatus || lead.status || '').trim();

  if (!ignoreStatusCheck) {
    // Filter out lost / inactive leads
    const inactiveStatuses = ['Lost', 'Lost Customer', 'Unqualified', 'Email Brush Off', 'Out of Territory'];
    if (inactiveStatuses.includes(currentStatus)) {
      return 0;
    }

    // Allowed statuses where MRR is calculated
    const applicableStatuses = [
      'Quote Sent', 'Won', 'Signed', 'Customer', 'LocalMile Opportunity',
      'LocalMile Pending', 'Trialing LocalMile', 'Free Trial', 'Trialing ShipMate',
      'Prospect Opportunity', 'Customer Opportunity', 'LPO Review', 'High Touch',
      'Qualified', 'Appointment Booked', 'In Qualification', 'In Progress',
      'Connected', 'Priority Lead', 'Priority Field Lead', 'New'
    ];

    if (currentStatus && !applicableStatuses.includes(currentStatus)) {
      return 0;
    }
  }

  let totalMonthlyValue = 0;

  if (lead.services && Array.isArray(lead.services) && lead.services.length > 0) {
    for (const service of lead.services) {
      if (!service) continue;

      // Extract numeric rate safely
      let rate = 0;
      if (typeof service.rate === 'number') {
        rate = service.rate;
      } else if (typeof service.rate === 'string') {
        const cleanedRate = service.rate.replace(/[^0-9.]/g, '');
        rate = parseFloat(cleanedRate) || 0;
      }
      if (!rate || isNaN(rate)) continue;

      if (service.rateType === 'monthly') {
        totalMonthlyValue += rate * 1;
        continue;
      }

      const freq = service.frequency;

      const isAdhocVal = (val: any) =>
        typeof val === 'string' && ['adhoc', 'ad-hoc', 'ad hoc', 'one-off'].includes(val.trim().toLowerCase());
      const isFortnightlyVal = (val: any) =>
        typeof val === 'string' && /fortnight|bi-?weekly/i.test(val);

      if (isAdhocVal(freq)) {
        totalMonthlyValue += rate * 4.33;
        continue;
      }

      if (Array.isArray(freq)) {
        if (freq.length === 0) continue;
        if (freq.some(f => isAdhocVal(f))) {
          totalMonthlyValue += rate * 4.33;
          continue;
        }
        const hasFortnightly = freq.some(f => isFortnightlyVal(f));
        let daysCount = 0;
        for (const item of freq) {
          if (typeof item === 'string') {
            if (isFortnightlyVal(item)) {
              const weekdayMatches = item.match(/\b(mon|tue|wed|thu|fri)\b/gi);
              daysCount += weekdayMatches ? weekdayMatches.length : 0;
            } else if (item.includes(',')) {
              daysCount += item.split(',').filter(d => d.trim().length > 0).length;
            } else if (item.trim().length > 0) {
              daysCount += 1;
            }
          } else if (typeof item === 'number') {
            daysCount += item;
          }
        }
        if (hasFortnightly) {
          const effectiveDays = daysCount > 0 ? daysCount : 1;
          totalMonthlyValue += rate * effectiveDays * 0.5 * 4.33;
        } else if (daysCount > 0) {
          totalMonthlyValue += rate * daysCount * 4.33;
        }
        continue;
      }

      if (typeof freq === 'string') {
        const lower = freq.trim().toLowerCase();
        if (isFortnightlyVal(lower)) {
          const weekdayMatches = lower.match(/\b(mon|tue|wed|thu|fri)\b/g);
          const effectiveDays = weekdayMatches ? weekdayMatches.length : 1;
          totalMonthlyValue += rate * effectiveDays * 0.5 * 4.33;
          continue;
        }
        const digitMatch = lower.match(/\b([1-7])\s*days?\b/) || lower.match(/^([1-7])\s*days?(\s*\/\s*week)?$/);
        if (digitMatch) {
          const daysCount = parseInt(digitMatch[1], 10);
          totalMonthlyValue += rate * daysCount * 4.33;
        } else if (lower === 'daily' || lower.includes('5 day')) {
          totalMonthlyValue += rate * 5 * 4.33;
        } else if (lower === 'weekly' || lower.includes('1 day')) {
          totalMonthlyValue += rate * 1 * 4.33;
        } else if (lower.includes('3 day')) {
          totalMonthlyValue += rate * 3 * 4.33;
        } else if (lower.includes('2 day')) {
          totalMonthlyValue += rate * 2 * 4.33;
        } else if (lower.includes('4 day')) {
          totalMonthlyValue += rate * 4 * 4.33;
        } else if (lower === 'fortnightly' || lower === 'bi-weekly') {
          totalMonthlyValue += rate * 0.5 * 4.33;
        } else if (lower === 'monthly') {
          totalMonthlyValue += rate * 1;
        } else if (freq.includes(',')) {
          const days = freq.split(',').filter(d => d.trim().length > 0);
          if (days.length > 0) {
            totalMonthlyValue += rate * days.length * 4.33;
          }
        } else if (freq.trim().length > 0) {
          // Single day name string like 'Tue', 'Tuesday', 'Mon' etc.
          totalMonthlyValue += rate * 1 * 4.33;
        }
        continue;
      }

      if (typeof freq === 'number' && freq > 0) {
        totalMonthlyValue += rate * freq * 4.33;
        continue;
      }
    }
  }

  if (totalMonthlyValue > 0) {
    return Math.round(totalMonthlyValue * 100) / 100;
  }

  // Fallback to top-level fields
  const fallbackVal = (
    (lead as any).estimatedMrr ||
    (lead as any).monthlyValue ||
    (lead as any).mrr ||
    (lead as any).value ||
    (lead as any).quoteAmount ||
    0
  );

  const parsedFallback = typeof fallbackVal === 'number'
    ? fallbackVal
    : (parseFloat(String(fallbackVal).replace(/[^0-9.]/g, '')) || 0);

  return Math.round(parsedFallback * 100) / 100;
}
