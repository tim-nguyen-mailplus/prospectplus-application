import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { generateUnifiedCallsReport, type UnifiedCallsReportResponse } from '@/services/unified-calls-reporting-server';
import * as admin from 'firebase-admin';

export const dynamic = 'force-dynamic';

function escapeHtml(value?: string | number | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseDuration(durationStr?: string): number {
  if (!durationStr) return 0;
  const minutesMatch = durationStr.match(/(\d+)m/);
  const secondsMatch = durationStr.match(/(\d+)s/);
  const minutes = minutesMatch ? parseInt(minutesMatch[1], 10) : 0;
  const seconds = secondsMatch ? parseInt(secondsMatch[1], 10) : 0;
  return minutes * 60 + seconds;
}

function formatDurationSeconds(totalSeconds: number): string {
  if (isNaN(totalSeconds) || totalSeconds <= 0) return '0s';
  const m = Math.floor(totalSeconds / 60);
  const s = Math.round(totalSeconds % 60);
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function getSydneyDayRange(dateString: string): { startEpoch: number; endEpoch: number; targetStart: Date; targetEnd: Date } {
  const [dayStr, monthStr, yearStr] = dateString.split('-');
  const y = parseInt(yearStr, 10);
  const m = parseInt(monthStr, 10);
  const d = parseInt(dayStr, 10);

  const pad = (n: number) => n.toString().padStart(2, '0');
  const isoDay = `${y}-${pad(m)}-${pad(d)}`;
  
  const testDate = new Date(`${isoDay}T12:00:00Z`);
  const sydneyHour = parseInt(
    new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour: '2-digit', hour12: false }).format(testDate),
    10
  );
  const offsetHours = (sydneyHour - 12 + 24) % 24;
  const offsetStr = `+${pad(offsetHours)}:00`;

  const targetStart = new Date(`${isoDay}T00:00:00.000${offsetStr}`);
  const targetEnd = new Date(`${isoDay}T23:59:59.999${offsetStr}`);

  return {
    startEpoch: Math.floor(targetStart.getTime() / 1000),
    endEpoch: Math.floor(targetEnd.getTime() / 1000),
    targetStart,
    targetEnd,
  };
}

export async function POST(request: Request) {
  const authResult = await requireAdminOrSuperAdmin(request);
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const { recipients, date } = body;

    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return NextResponse.json({ error: 'Recipients list is required' }, { status: 400 });
    }

    const db = getFirestore(adminApp);

    const sydneyFormatter = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    let dateString: string;

    if (date) {
      const [y, m, d] = date.split("-");
      dateString = `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`;
    } else {
      const now = new Date();
      now.setDate(now.getDate() - 1); // Yesterday
      const parts = sydneyFormatter.formatToParts(now);
      const day = parts.find(p => p.type === 'day')?.value || '';
      const month = parts.find(p => p.type === 'month')?.value || '';
      const year = parts.find(p => p.type === 'year')?.value || '';
      dateString = `${day}-${month}-${year}`;
    }

    const { startEpoch: fromSeconds, endEpoch: toSeconds, targetStart, targetEnd } = getSydneyDayRange(dateString);

    // 1. Fetch Unified Calls via Telephony Reporting (8x8 Work & DialPad, Inbound + Outbound)
    let inboundReport: UnifiedCallsReportResponse | null = null;
    try {
      inboundReport = await generateUnifiedCallsReport({
        fromSeconds,
        toSeconds,
        direction: 'all',
      });
    } catch (inboundErr) {
      console.warn('[Calls Report] Failed to fetch live unified calls report:', inboundErr);
    }

    // 2. Query all activities of type "Call" (Outbound / Activity Calls)
    const activityQuery = db.collectionGroup('activity').where('type', '==', 'Call');
    const snapshot = await activityQuery.get();

    const rawCalls = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        leadId: doc.ref.parent.parent!.id
      };
    }).filter((c: any) => {
      if (!c.date) return false;
      const callDate = new Date(c.date);
      return callDate >= targetStart && callDate <= targetEnd;
    });

    const totalInboundCallsCount = inboundReport?.summary?.totalInbound || 0;

    if (rawCalls.length === 0 && totalInboundCallsCount === 0) {
      return NextResponse.json({ message: `No call data (outbound or inbound) found for ${dateString}.` });
    }

    // Load lead status (customerStatus) from leads and companies collections
    const leadIds = [...new Set(rawCalls.map(c => c.leadId))];
    const leadsData: Record<string, any> = {};

    for (let i = 0; i < leadIds.length; i += 30) {
      const chunk = leadIds.slice(i, i + 30);
      const leadsSnap = await db.collection('leads').where(admin.firestore.FieldPath.documentId(), 'in', chunk).get();
      leadsSnap.forEach(doc => {
        leadsData[doc.id] = doc.data();
      });
    }

    const missingIds = leadIds.filter(id => !leadsData[id]);
    if (missingIds.length > 0) {
      for (let i = 0; i < missingIds.length; i += 30) {
        const chunk = missingIds.slice(i, i + 30);
        const companiesSnap = await db.collection('companies').where(admin.firestore.FieldPath.documentId(), 'in', chunk).get();
        companiesSnap.forEach(doc => {
          leadsData[doc.id] = doc.data();
        });
      }
    }

    // Populate lead details for outbound calls
    const populatedCalls = rawCalls.map(c => {
      const lead = leadsData[c.leadId];
      return {
        ...c,
        leadName: lead?.companyName || 'Unknown Lead',
        customerStatus: lead?.customerStatus || lead?.status || 'Unknown',
        bucket: lead?.bucket || (lead?.fieldSales ? 'field_sales' : 'outbound') || 'outbound'
      };
    });

    // Separate outbound calls from inbound calls so inbound calls are not counted as outbound
    const isCallInbound = (c: any) => {
      if (c.direction === 'inbound') return true;
      if (typeof c.notes === 'string') {
        const lower = c.notes.toLowerCase();
        if (lower.includes('inbound call') || lower.includes('missed inbound')) return true;
      }
      return false;
    };

    const outboundCalls = populatedCalls.filter(c => !isCallInbound(c));

    // Outcomes vs attempts deduplication logic matching frontend / Firestore service
    const finalCalls: any[] = [];
    const callsByLead: Record<string, any[]> = {};
    outboundCalls.forEach(c => {
      if (!callsByLead[c.leadId]) callsByLead[c.leadId] = [];
      callsByLead[c.leadId].push(c);
    });

    Object.values(callsByLead).forEach(leadCalls => {
      const outcomes = leadCalls.filter(c => (c.notes && c.notes.includes('Outcome: ')) || c.callId);
      const attempts = leadCalls.filter(
        c =>
          !c.callId &&
          !(c.notes && c.notes.includes('Outcome: ')) &&
          ((c.notes && c.notes.includes('Initiated call')) ||
            c.aircallStatus === 'initiated' ||
            c.telephonyStatus === 'initiated')
      );
      finalCalls.push(...outcomes);
      attempts.forEach(attempt => {
        const attemptTime = new Date(attempt.date).getTime();
        const matched = outcomes.some(outcome => Math.abs(new Date(outcome.date).getTime() - attemptTime) < 5 * 60 * 1000);
        if (!matched) finalCalls.push(attempt);
      });
    });

    // 1. Calls with unique Call IDs
    const uniqueCallIdCalls = finalCalls.filter(c => !!c.callId);
    
    // Deduplicate calls by Call ID
    const seenCallIds = new Set();
    const uniqueCallIdCallsDeduplicated = uniqueCallIdCalls.filter(c => {
      if (seenCallIds.has(c.callId)) return false;
      seenCallIds.add(c.callId);
      return true;
    });
    
    const uniqueCallIdsCount = uniqueCallIdCallsDeduplicated.length;

    // 2. Unique Leads/Companies
    const uniqueLeads = new Set(finalCalls.map(c => c.leadId));
    const uniqueLeadsCount = uniqueLeads.size;

    // 3. Unique Call IDs per User and Bucket
    const uniqueCallIdsPerUser: Record<string, number> = {};
    const callsByUser: Record<string, any[]> = {};
    const durationByUser: Record<string, number[]> = {};

    const callsByBucket: Record<string, any[]> = {};
    const uniqueCallIdsPerBucket: Record<string, number> = {};
    const durationByBucket: Record<string, number[]> = {};

    const callsByUserBucket: Record<string, any[]> = {};
    const uniqueCallIdsPerUserBucket: Record<string, number> = {};
    const durationByUserBucket: Record<string, number[]> = {};

    uniqueCallIdCallsDeduplicated.forEach(c => {
      const user = c.author || 'Unassigned';
      const bucket = c.bucket || 'outbound';
      const userBucketKey = `${user}__${bucket}`;

      uniqueCallIdsPerUser[user] = (uniqueCallIdsPerUser[user] || 0) + 1;
      uniqueCallIdsPerBucket[bucket] = (uniqueCallIdsPerBucket[bucket] || 0) + 1;
      uniqueCallIdsPerUserBucket[userBucketKey] = (uniqueCallIdsPerUserBucket[userBucketKey] || 0) + 1;
    });

    // Initialize all users and buckets in breakdown
    finalCalls.forEach(c => {
      const user = c.author || 'Unassigned';
      const bucket = c.bucket || 'outbound';
      const userBucketKey = `${user}__${bucket}`;

      if (!callsByUser[user]) callsByUser[user] = [];
      callsByUser[user].push(c);

      if (!callsByBucket[bucket]) callsByBucket[bucket] = [];
      callsByBucket[bucket].push(c);

      if (!callsByUserBucket[userBucketKey]) callsByUserBucket[userBucketKey] = [];
      callsByUserBucket[userBucketKey].push(c);
      
      const seconds = parseDuration(c.duration);
      if (seconds > 0) {
        if (!durationByUser[user]) durationByUser[user] = [];
        durationByUser[user].push(seconds);

        if (!durationByBucket[bucket]) durationByBucket[bucket] = [];
        durationByBucket[bucket].push(seconds);

        if (!durationByUserBucket[userBucketKey]) durationByUserBucket[userBucketKey] = [];
        durationByUserBucket[userBucketKey].push(seconds);
      }
    });

    // 4. Avg duration of call
    const durations = finalCalls.map(c => parseDuration(c.duration)).filter(d => d > 0);
    const avgDurationOverall = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;

    // 5. Avg duration per user, bucket, user+bucket
    const avgDurationPerUser: Record<string, string> = {};
    Object.entries(durationByUser).forEach(([user, list]) => {
      const avg = list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
      avgDurationPerUser[user] = formatDurationSeconds(avg);
    });

    const avgDurationPerBucket: Record<string, string> = {};
    Object.entries(durationByBucket).forEach(([bucket, list]) => {
      const avg = list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
      avgDurationPerBucket[bucket] = formatDurationSeconds(avg);
    });

    const avgDurationPerUserBucket: Record<string, string> = {};
    Object.entries(durationByUserBucket).forEach(([key, list]) => {
      const avg = list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
      avgDurationPerUserBucket[key] = formatDurationSeconds(avg);
    });

    const bucketNamesMap: Record<string, string> = {
      outbound: 'Outbound',
      field_sales: 'Field Sales',
      inbound: 'Inbound',
      account_manager: 'Account Manager',
      customer_success: 'Customer Success',
      nurture: 'Nurture',
      marketing: 'Marketing',
      lpo_plus: 'LPO.Plus',
    };

    const formatBucketLabel = (bucketKey: string): string => {
      if (!bucketKey) return 'Unassigned';
      const key = bucketKey.toLowerCase();
      if (bucketNamesMap[key]) return bucketNamesMap[key];
      return bucketKey.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    };

    // ==========================================
    // INBOUND CALLS DATA AGGREGATION
    // ==========================================
    const inboundSummary = inboundReport?.summary || {
      totalCalls: 0,
      totalInbound: 0,
      totalOutbound: 0,
      inboundAnswered: 0,
      inboundMissed: 0,
      outboundConnected: 0,
      outboundUnanswered: 0,
      answerRate: 0,
      missedRate: 0,
      inHoursMissed: 0,
      outOfHoursMissed: 0,
      outOfHoursTotal: 0,
      unreturnedCount: 0,
      resolvedCount: 0,
      followupRate: 0,
      totalDurationSeconds: 0,
      avgDurationSeconds: 0,
      avgResponseTimeMinutes: 0,
      matchedLeadsCount: 0,
      activeTelephonyUsersCount: 0,
    };

    const allUnifiedCalls = inboundReport?.calls || [];
    const inboundCalls = allUnifiedCalls.filter(c => c.direction === 'inbound');

    // Group Inbound Calls by Agent / Recipient ("To Who")
    // Calls that entered via Ext 4000 (Main AA) and chose an option are already routed to their destination;
    // only calls that remained on 4000 (no option chosen) stay under Ext 4000.
    const inboundByUser: Record<string, {
      user: string;
      total: number;
      answered: number;
      missed: number;
      durations: number[];
      lines: Set<string>;
      ivrOptions: Map<string, number>;
    }> = {};

    inboundCalls.forEach(call => {
      const user = call.userName || 'Team Line / Unassigned';
      if (!inboundByUser[user]) {
        inboundByUser[user] = {
          user,
          total: 0,
          answered: 0,
          missed: 0,
          durations: [],
          lines: new Set(),
          ivrOptions: new Map(),
        };
      }
      inboundByUser[user].total++;
      if (call.callType === 'answered') {
        inboundByUser[user].answered++;
        if (call.duration > 0) inboundByUser[user].durations.push(call.duration);
      } else {
        inboundByUser[user].missed++;
      }
      if (call.lineName) {
        inboundByUser[user].lines.add(call.lineName);
      }
      if (call.ivrLabel) {
        inboundByUser[user].ivrOptions.set(call.ivrLabel, (inboundByUser[user].ivrOptions.get(call.ivrLabel) || 0) + 1);
      }
    });

    const inboundUserBreakdownRowsHtml = Object.keys(inboundByUser)
      .sort((a, b) => inboundByUser[b].total - inboundByUser[a].total)
      .map(user => {
        const item = inboundByUser[user];
        const answeredRate = item.total > 0 ? Math.round((item.answered / item.total) * 100) : 0;
        const avgDur = item.durations.length > 0 
          ? formatDurationSeconds(item.durations.reduce((a, b) => a + b, 0) / item.durations.length)
          : '—';
        const linesStr = Array.from(item.lines).map(escapeHtml).join(', ') || '—';
        const ivrTags = Array.from(item.ivrOptions.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([lbl, cnt]) => `${escapeHtml(lbl)} (${cnt})`)
          .join(' · ');

        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
            <strong>${escapeHtml(user)}</strong>
            <div style="font-size: 11px; color: #718096; margin-top: 2px;">${linesStr}</div>
            ${ivrTags ? `<div style="font-size: 11px; color: #92400e; margin-top: 2px;">IVR: ${ivrTags}</div>` : ''}
          </td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.total}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: #16a34a; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.answered}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: ${item.missed > 0 ? '#dc2626' : '#718096'}; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.missed}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: ${answeredRate >= 80 ? '#16a34a' : answeredRate >= 50 ? '#d97706' : '#dc2626'}; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${answeredRate}%</td>
          <td align="right" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${avgDur}</td>
        </tr>`;
      }).join('');

    // Inbound IVR / Auto Attendant Options Breakdown
    const ivrBreakdownList = inboundReport?.ivrBreakdown || [];
    const ivrBreakdownRowsHtml = ivrBreakdownList
      .map(item => {
        const isNoOption = item.label.endsWith('No Option');
        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 9px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
            <span style="display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background-color: ${isNoOption ? '#f1f5f9' : '#fffbeb'}; color: ${isNoOption ? '#475569' : '#92400e'}; border: 1px solid ${isNoOption ? '#cbd5e1' : '#fde68a'};">
              ${escapeHtml(item.label)}
            </span>
          </td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: #2d3748; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.count}</td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: #16a34a; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.answered}</td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: ${item.missed > 0 ? '#dc2626' : '#718096'}; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.missed}</td>
          <td align="right" style="padding: 9px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${item.percentage}%</td>
        </tr>`;
      }).join('');

    // Calls by Source / Workspace Breakdown (matches Call Intelligence & Reporting)
    const sourceMap = new Map<string, { source: string; total: number; outbound: number; inbound: number }>();
    allUnifiedCalls.forEach(c => {
      const src = c.callSource || 'Direct / Unmatched';
      const entry = sourceMap.get(src) || { source: src, total: 0, outbound: 0, inbound: 0 };
      entry.total++;
      if (c.direction === 'inbound') entry.inbound++;
      else entry.outbound++;
      sourceMap.set(src, entry);
    });
    const callSourceList = Array.from(sourceMap.values()).sort((a, b) => b.total - a.total);
    const callSourceRowsHtml = callSourceList
      .map(s => {
        const share = allUnifiedCalls.length > 0 ? Math.round((s.total / allUnifiedCalls.length) * 1000) / 10 : 0;
        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 9px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${escapeHtml(s.source)}</strong></td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: #2d3748; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${s.total}</td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${s.outbound}</td>
          <td align="center" style="padding: 9px 12px; font-size: 13px; color: #16a34a; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${s.inbound}</td>
          <td align="right" style="padding: 9px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${share}%</td>
        </tr>`;
      }).join('');

    // Inbound Calls by Phone Line Breakdown
    const inboundLineBreakdownRowsHtml = (inboundReport?.linesBreakdown || [])
      .filter(n => n.inboundTotal > 0)
      .map(n => {
        const answeredRate = n.inboundTotal > 0 ? Math.round((n.inboundAnswered / n.inboundTotal) * 100) : 0;
        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
            <strong>${escapeHtml(n.name)}</strong>
            ${n.digits ? `<div style="font-size: 11px; color: #718096; margin-top: 2px;">${escapeHtml(n.digits)}</div>` : ''}
          </td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(n.assignedUserName || 'Team Line')}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${n.inboundTotal}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: #16a34a; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${n.inboundAnswered}</td>
          <td align="center" style="padding: 10px 12px; font-size: 13px; color: ${n.inboundMissed > 0 ? '#dc2626' : '#718096'}; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${n.inboundMissed}</td>
          <td align="right" style="padding: 10px 12px; font-size: 13px; color: ${answeredRate >= 80 ? '#16a34a' : answeredRate >= 50 ? '#d97706' : '#dc2626'}; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${answeredRate}%</td>
        </tr>`;
      }).join('');

    // Missed Inbound Calls Log Rows
    const missedInboundCalls = inboundCalls.filter(c => c.callType === 'missed');
    const missedCallsRowsHtml = missedInboundCalls.slice(0, 15).map(c => {
      const callTimeStr = new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Sydney',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }).format(new Date(c.startedAt));

      const contactDisplay = c.matchedLead?.companyName 
        ? `<strong>${escapeHtml(c.matchedLead.companyName)}</strong> <span style="color: #718096; font-size: 11px;">(${escapeHtml(c.callerOrRecipientNumber)})</span>`
        : `<strong>${escapeHtml(c.callerOrRecipientNumber)}</strong>`;

      const recipientDisplay = c.userName 
        ? `${escapeHtml(c.userName)} <span style="color: #718096; font-size: 11px;">(${escapeHtml(c.lineName)})</span>`
        : escapeHtml(c.lineName);

      const ivrDisplay = c.ivrLabel
        ? `<span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; background-color: ${c.ivrLabel.endsWith('No Option') ? '#f1f5f9' : '#fffbeb'}; color: ${c.ivrLabel.endsWith('No Option') ? '#475569' : '#92400e'};">${escapeHtml(c.ivrLabel)}</span>`
        : '<span style="color: #a0aec0; font-size: 11px;">—</span>';

      const followupDisplay = c.followup.status === 'unreturned'
        ? `<span style="color: #dc2626; font-weight: 700;">Resolve Needed</span>`
        : `<span style="color: #16a34a; font-weight: 600;">${escapeHtml(c.followup.label)}</span>`;

      return `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 8px 10px; font-size: 12px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; white-space: nowrap;">${callTimeStr}</td>
        <td style="padding: 8px 10px; font-size: 12px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${contactDisplay}</td>
        <td style="padding: 8px 10px; font-size: 12px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${recipientDisplay}</td>
        <td style="padding: 8px 10px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${ivrDisplay}</td>
        <td style="padding: 8px 10px; font-size: 12px; color: #dc2626; font-weight: 600; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(c.missedReason)}<div style="font-size: 11px; margin-top: 2px;">${followupDisplay}</div></td>
      </tr>`;
    }).join('');

    // Outbound Agent Breakdown rows
    const userBreakdownRowsHtml = Object.keys(callsByUser).map(user => {
      const callsCount = callsByUser[user].length;
      const uniqueCallIds = uniqueCallIdsPerUser[user] || 0;
      const avgDur = avgDurationPerUser[user] || 'N/A';
      return `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${user}</strong></td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${callsCount}</td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${uniqueCallIds}</td>
        <td align="right" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${avgDur}</td>
      </tr>`;
    }).join('');

    const bucketBreakdownRowsHtml = Object.keys(callsByBucket)
      .sort((a, b) => callsByBucket[b].length - callsByBucket[a].length)
      .map(bucket => {
        const callsCount = callsByBucket[bucket].length;
        const uniqueCallIds = uniqueCallIdsPerBucket[bucket] || 0;
        const avgDur = avgDurationPerBucket[bucket] || 'N/A';
        return `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${formatBucketLabel(bucket)}</strong></td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${callsCount}</td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${uniqueCallIds}</td>
        <td align="right" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${avgDur}</td>
      </tr>`;
      }).join('');

    const userBucketBreakdownRowsHtml = Object.keys(callsByUserBucket)
      .sort((a, b) => {
        const [userA] = a.split('__');
        const [userB] = b.split('__');
        if (userA !== userB) return userA.localeCompare(userB);
        return callsByUserBucket[b].length - callsByUserBucket[a].length;
      })
      .map(key => {
        const [user, bucket] = key.split('__');
        const callsCount = callsByUserBucket[key].length;
        const uniqueCallIds = uniqueCallIdsPerUserBucket[key] || 0;
        const avgDur = avgDurationPerUserBucket[key] || 'N/A';
        return `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${user}</strong></td>
        <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${formatBucketLabel(bucket)}</td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${callsCount}</td>
        <td align="center" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${uniqueCallIds}</td>
        <td align="right" style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${avgDur}</td>
      </tr>`;
      }).join('');

    // Construct Email HTML template adhering to outbound email templates rules
    const emailHtml = `
  <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
  <html xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
    <title>Daily Call Performance Report</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f4f7f8; -webkit-text-size-adjust: 100%;">
    <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      <tr>
        <td align="center">
          <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; border-collapse: separate;">
            <!-- Banner Logo -->
            <tr>
              <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
                <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
              </td>
            </tr>
            <!-- Body Content -->
            <tr>
              <td style="padding: 30px 25px; background-color: #ffffff;">
                <h2 style="margin: 0 0 10px; font-size: 20px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">Daily Call Performance Report</h2>
                <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.5; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Daily summary of outbound sales calls and inbound calls for yesterday (<strong>${dateString}</strong>).
                </p>
                
                <!-- Summary Metrics 2x3 Grid (Unified Telephony + CRM Outbound) -->
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 24px; border-collapse: collapse;">
                  <tr>
                    <td width="33.33%" style="padding: 10px; background-color: #f8fafc; border: 1px solid #edf2f7;">
                      <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Total Calls</div>
                      <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${inboundSummary.totalCalls}</div>
                      <div style="font-size: 10px; color: #718096; margin-top: 2px;">${inboundSummary.totalInbound} in · ${inboundSummary.totalOutbound} out</div>
                    </td>
                    <td width="33.33%" style="padding: 10px; background-color: #f0fdf4; border: 1px solid #bbf7d0; border-left: 0;">
                      <div style="font-size: 10px; color: #15803d; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Inbound Answer Rate</div>
                      <div style="font-size: 18px; font-weight: 700; color: #16a34a; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${inboundSummary.answerRate}%</div>
                      <div style="font-size: 10px; color: #15803d; margin-top: 2px;">${inboundSummary.inboundAnswered} ans · ${inboundSummary.inboundMissed} missed</div>
                    </td>
                    <td width="33.33%" style="padding: 10px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0;">
                      <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Outbound Activity</div>
                      <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${inboundSummary.totalOutbound}</div>
                      <div style="font-size: 10px; color: #718096; margin-top: 2px;">${inboundSummary.outboundConnected} conn · ${finalCalls.length} CRM logged</div>
                    </td>
                  </tr>
                  <tr>
                    <td width="33.33%" style="padding: 10px; background-color: ${inboundSummary.unreturnedCount > 0 ? '#fef2f2' : '#f0fdf4'}; border: 1px solid ${inboundSummary.unreturnedCount > 0 ? '#fecaca' : '#bbf7d0'}; border-top: 0;">
                      <div style="font-size: 10px; color: ${inboundSummary.unreturnedCount > 0 ? '#b91c1c' : '#15803d'}; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Unaddressed Missed</div>
                      <div style="font-size: 18px; font-weight: 700; color: ${inboundSummary.unreturnedCount > 0 ? '#dc2626' : '#16a34a'}; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${inboundSummary.unreturnedCount}</div>
                      <div style="font-size: 10px; color: ${inboundSummary.unreturnedCount > 0 ? '#b91c1c' : '#15803d'}; margin-top: 2px;">${inboundSummary.followupRate}% follow-up (${inboundSummary.resolvedCount} resolved)</div>
                    </td>
                    <td width="33.33%" style="padding: 10px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; border-top: 0;">
                      <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Total Talk Time</div>
                      <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${formatDurationSeconds(inboundSummary.totalDurationSeconds)}</div>
                      <div style="font-size: 10px; color: #718096; margin-top: 2px;">Avg ${formatDurationSeconds(inboundSummary.avgDurationSeconds)} / call</div>
                    </td>
                    <td width="33.33%" style="padding: 10px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; border-top: 0;">
                      <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">After-Hours Calls</div>
                      <div style="font-size: 18px; font-weight: 700; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${inboundSummary.outOfHoursTotal}</div>
                      <div style="font-size: 10px; color: #718096; margin-top: 2px;">${inboundSummary.inHoursMissed} missed in-hrs</div>
                    </td>
                  </tr>
                </table>

                ${ivrBreakdownList.length > 0 ? `
                <!-- Inbound IVR / Auto Attendant Options -->
                <h3 style="margin: 22px 0 6px; font-size: 16px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">
                  Inbound IVR / Auto Attendant Options
                </h3>
                <p style="margin: 0 0 10px; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Menu selections chosen by callers entering via Main AA (Ext 4000) vs. callers who hung up without choosing an option.
                </p>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 24px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 9px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">IVR Option</th>
                      <th align="center" style="padding: 9px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Calls</th>
                      <th align="center" style="padding: 9px 12px; font-size: 11px; color: #15803d; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Answered</th>
                      <th align="center" style="padding: 9px 12px; font-size: 11px; color: #b91c1c; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Missed</th>
                      <th align="right" style="padding: 9px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${ivrBreakdownRowsHtml}
                  </tbody>
                </table>
                ` : ''}

                <!-- SECTION 1: INBOUND CALLS PERFORMANCE & AGENT BREAKDOWN -->
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-top: 25px; margin-bottom: 6px;">
                  <tr>
                    <td>
                      <h3 style="margin: 0; font-size: 16px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">
                        Inbound Calls — To Who & Response Breakdown
                      </h3>
                    </td>
                  </tr>
                </table>
                <p style="margin: 0 0 12px; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Breakdown of incoming calls by destination team member or line (calls routed via IVR options are attributed to their destination; Ext 4000 only includes calls that remained on Main AA).
                </p>

                ${Object.keys(inboundByUser).length > 0 ? `
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Recipient / User</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Inbound</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #15803d; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Answered</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #b91c1c; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Missed</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Ans Rate</th>
                      <th align="right" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Avg Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${inboundUserBreakdownRowsHtml}
                  </tbody>
                </table>
                ` : `
                <div style="background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; padding: 12px; text-align: center; color: #64748b; font-size: 12px; margin-bottom: 25px;">
                  No inbound call activity recorded for ${dateString}.
                </div>
                `}

                ${(inboundReport?.linesBreakdown || []).filter(n => n.inboundTotal > 0).length > 0 ? `
                <!-- Inbound Calls by Phone Line Table -->
                <h4 style="margin: 20px 0 10px; font-size: 14px; color: #1a202c; border-bottom: 1px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Inbound Calls by Line / Number</h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Line Name</th>
                      <th align="left" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Assigned Rep</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Inbound</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #15803d; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Answered</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #b91c1c; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Missed</th>
                      <th align="right" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Ans Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${inboundLineBreakdownRowsHtml}
                  </tbody>
                </table>
                ` : ''}

                ${callSourceList.length > 0 ? `
                <!-- Calls by Source / Workspace -->
                <h4 style="margin: 20px 0 10px; font-size: 14px; color: #1a202c; border-bottom: 1px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Calls by Source / Workspace</h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Source / Workspace</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Total</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Outbound</th>
                      <th align="center" style="padding: 8px 12px; font-size: 11px; color: #15803d; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Inbound</th>
                      <th align="right" style="padding: 8px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${callSourceRowsHtml}
                  </tbody>
                </table>
                ` : ''}

                ${missedInboundCalls.length > 0 ? `
                <!-- Missed Inbound Calls Log -->
                <h4 style="margin: 20px 0 10px; font-size: 14px; color: #b91c1c; border-bottom: 1px solid #fee2e2; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">
                  Missed Inbound Calls (${missedInboundCalls.length})
                </h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #fef2f2; border-bottom: 2px solid #fecaca;">
                      <th align="left" style="padding: 8px 10px; font-size: 11px; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Time</th>
                      <th align="left" style="padding: 8px 10px; font-size: 11px; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Caller</th>
                      <th align="left" style="padding: 8px 10px; font-size: 11px; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">To Who / Line</th>
                      <th align="left" style="padding: 8px 10px; font-size: 11px; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">IVR Option</th>
                      <th align="left" style="padding: 8px 10px; font-size: 11px; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Reason &amp; Follow-Up</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${missedCallsRowsHtml}
                  </tbody>
                </table>
                ` : ''}

                <!-- SECTION 2: OUTBOUND & ACTIVITY PERFORMANCE -->
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-top: 30px; margin-bottom: 6px; border-top: 2px solid #edf2f7; padding-top: 20px;">
                  <tr>
                    <td>
                      <h3 style="margin: 0; font-size: 16px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">
                        Outbound & Activity Calls Performance
                      </h3>
                    </td>
                  </tr>
                </table>

                <!-- User Breakdown Table -->
                <h4 style="margin: 15px 0 10px; font-size: 14px; color: #1a202c; border-bottom: 1px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Agent Outbound Breakdown</h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">User</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Total Calls</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Unique Call IDs</th>
                      <th align="right" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Avg Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${userBreakdownRowsHtml.length > 0 ? userBreakdownRowsHtml : '<tr><td colspan="4" style="padding: 12px; text-align: center; color: #718096; font-size: 12px;">No outbound calls logged.</td></tr>'}
                  </tbody>
                </table>

                <!-- Calls per Bucket Table -->
                <h4 style="margin: 20px 0 10px; font-size: 14px; color: #1a202c; border-bottom: 1px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Calls per Bucket</h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Bucket</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Total Calls</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Unique Call IDs</th>
                      <th align="right" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Avg Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${bucketBreakdownRowsHtml.length > 0 ? bucketBreakdownRowsHtml : '<tr><td colspan="4" style="padding: 12px; text-align: center; color: #718096; font-size: 12px;">No bucket calls logged.</td></tr>'}
                  </tbody>
                </table>

                <!-- User Calls per Bucket Table -->
                <h4 style="margin: 20px 0 10px; font-size: 14px; color: #1a202c; border-bottom: 1px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">User Calls per Bucket</h4>
                <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                  <thead>
                    <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                      <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">User</th>
                      <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Bucket</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Total Calls</th>
                      <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Unique Call IDs</th>
                      <th align="right" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Avg Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${userBucketBreakdownRowsHtml.length > 0 ? userBucketBreakdownRowsHtml : '<tr><td colspan="5" style="padding: 12px; text-align: center; color: #718096; font-size: 12px;">No user bucket calls logged.</td></tr>'}
                  </tbody>
                </table>
              </td>
            </tr>
            <!-- Legal Footer -->
            <tr>
              <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
                </p>
                <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Powered by MailPlus Australia
                </p>
                <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                  &copy; 2026 MailPlus. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
    `;

    // Send the email to configured recipients
    let fromAddress = 'ankith.ravindran@mailplus.com.au';
    try {
      const configDoc = await db.collection('settings').doc('daily_calls_report').get();
      if (configDoc.exists) {
        fromAddress = configDoc.data()?.fromAddress || fromAddress;
      }
    } catch (dbErr) {
      console.warn('Failed to load daily_calls_report settings:', dbErr);
    }

    const toStr = recipients.join(', ');

    const result = await sendPhysicalEmail({
      to: toStr,
      subject: `Daily Call Performance Report - ${dateString}`,
      html: emailHtml,
      customFrom: fromAddress
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error || 'Failed to transmit email' }, { status: 500 });
    }

    return NextResponse.json({ message: `Daily call report manually triggered successfully for ${toStr}` });
  } catch (error: any) {
    console.error('Error sending test calls report:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

