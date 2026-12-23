import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';
import { sendAutomatedEmail } from './services/emailDispatcher';

// Value Calculation Logic (MRR) matching frontend
function calculateMonthlyValue(lead: any): number {
  const applicableStatuses = ['Quote Sent', 'Won', 'LocalMile Opportunity', 'LocalMile Pending', 'Trialing LocalMile', 'Free Trial', 'Trialing ShipMate'];
  const currentStatus = lead.customerStatus || lead.status;
  
  if (!applicableStatuses.includes(currentStatus)) {
    return 0;
  }
  
  if (!lead.services || lead.services.length === 0) {
    return 0;
  }
  
  let totalMonthlyValue = 0;
  for (const service of lead.services) {
    if (!service.rate) continue;
    
    if (service.frequency === 'Adhoc') {
      totalMonthlyValue += service.rate * 1;
    } else if (Array.isArray(service.frequency)) {
      const weeklyDays = service.frequency.length;
      if (weeklyDays > 0) {
        totalMonthlyValue += service.rate * weeklyDays * 4.33;
      }
    }
  }
  
  return totalMonthlyValue;
}

// Helper to parse date fields from firestore
function parseDate(dateVal: any): Date | null {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return dateVal;
  if (typeof dateVal === 'object') {
    if (typeof dateVal.toDate === 'function') return dateVal.toDate();
    if ('seconds' in dateVal) return new Date(dateVal.seconds * 1000);
  }
  const d = new Date(dateVal);
  return isNaN(d.getTime()) ? null : d;
}

const APPLICABLE_PIPELINE_STATUSES = [
  'Quote Sent',
  'Won',
  'LocalMile Opportunity',
  'LocalMile Pending',
  'Trialing LocalMile',
  'Free Trial',
  'Trialing ShipMate',
];

const LEAD_SNAPSHOT_FIELDS = [
  'companyName',
  'status',
  'customerStatus',
  'bucket',
  'fieldSales',
  'franchisee',
  'dialerAssigned',
  'salesRepAssigned',
  'accountManagerAssigned',
  'fieldRepAssigned',
  'services',
  'dateCreated',
  'createdAt',
  'dateLeadEntered',
  'quoteSentAt',
  'scfAcceptedAt',
  'trialStartedAt',
  'signedUpAt',
];

function escapeHtml(value?: string | number | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBucketLabel(lead: any): string {
  const raw = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toString().toLowerCase().trim();
  if (raw === 'outbound') return 'Outbound';
  if (raw === 'inbound') return 'Inbound';
  if (raw === 'field_sales') return 'Field Sales';
  if (raw === 'lpo_network') return 'LPO Network';
  if (!raw) return 'Other';
  return raw
    .split(/[_\s]+/)
    .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getSydneyDayRange(dateString: string): {
  targetStart: Date;
  targetEnd: Date;
  startISO: string;
  endISO: string;
  dateCreatedString: string;
} {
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
    targetStart,
    targetEnd,
    startISO: targetStart.toISOString(),
    endISO: targetEnd.toISOString(),
    dateCreatedString: `${pad(d)}/${pad(m)}/${y}`,
  };
}

export async function runSalesSnapshotReport(dateString: string, recipients: string[], fromAddress?: string): Promise<any> {
  const db = admin.firestore();
  functions.logger.info(`Generating sales snapshot report for date: ${dateString}`);

  const { targetStart, targetEnd, startISO, endISO, dateCreatedString } = getSydneyDayRange(dateString);

  const usersSnap = await db
    .collection('users')
    .select('assignedRoles', 'disabled', 'email', 'firstName', 'lastName', 'displayName')
    .get();
  const amUserIdentifiers = new Set<string>();
  const amCanonicalNameMap = new Map<string, string>();
  usersSnap.docs.forEach(doc => {
    const u = doc.data() || {};
    const roles = u.assignedRoles || [];
    const isAM = roles.some((r: string) => ['Account Manager', 'Account Managers', 'account managers'].includes(r));
    if (isAM && !u.disabled) {
      const firstName = (u.firstName || '').trim();
      const lastName = (u.lastName || '').trim();
      const fullName = `${firstName} ${lastName}`.trim();
      const displayName = (u.displayName || '').trim();
      const email = (u.email || '').trim();
      const canonicalName = fullName || displayName || email;

      if (email) {
        const key = email.toLowerCase();
        amUserIdentifiers.add(key);
        amCanonicalNameMap.set(key, canonicalName);
      }
      if (fullName) {
        const key = fullName.toLowerCase();
        amUserIdentifiers.add(key);
        amCanonicalNameMap.set(key, canonicalName);
      }
      if (displayName) {
        const key = displayName.toLowerCase();
        amUserIdentifiers.add(key);
        amCanonicalNameMap.set(key, canonicalName);
      }
    }
  });

function isManualActivity(act: any): boolean {
  if (!act) return false;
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
  const source = (act.source || '').toString().toLowerCase();
  if (['system', 'automation', 'campaign', 'nurture', 'api', 'webhook', 'netsuite', 'bot', 'cron', 'data_management', 'data-management', 'csv_upload', 'csv', 'bulk_import'].includes(source)) {
    return false;
  }
  const author = (act.author || '').toString().trim().toLowerCase();
  if (!author || author === 'unknown rep' || author === 'unassigned' || author.includes('system') || author.includes('engine') || author.includes('webhook') || author.includes('api') || author.includes('assistant') || author.includes('operator') || author.includes('nudge') || author.includes('cron') || author.includes('automation') || author.includes('bot') || author.includes('prospectplus') || author.includes('netsuite') || author.includes('opt-out') || author.includes('portal') || author.includes('booking') || author.includes('registration') || author.includes('external') || author.includes('data management') || author.includes('csv upload') || author.includes('bulk import')) {
    return false;
  }
  const noteText = (act.notes || act.content || act.event || act.title || '').toString().toLowerCase();
  if (
    noteText.includes('csv') || noteText.includes('bulk import') || noteText.includes('import wizard') || noteText.includes('lead imported') || noteText.includes('imported via') || noteText.includes('imported as') || noteText.includes('imported from') ||
    noteText.includes('data management') || noteText.includes('data-management') || noteText.includes('status changed') || noteText.includes('status updated') || noteText.includes('bucket updated') || noteText.includes('bucket changed') || noteText.includes('stage changed') || noteText.includes('lead moved to') || noteText.includes('reassigned to') || noteText.includes('auto-assigned') || noteText.includes('system note:') || noteText.includes('system:') ||
    noteText.includes('campaign email') || noteText.includes('sent campaign email') || noteText.includes('campaign:') || noteText.includes('nurture:') || noteText.includes('nurture sequence') || noteText.includes('nurture step') || noteText.includes('automated email') || noteText.includes('automated sms') || noteText.includes('drip email') || noteText.includes('enrolled in nurture') || noteText.includes('opt-out') || noteText.includes('unsubscribed') ||
    noteText.includes('netsuite sync') || noteText.includes('transcript added') || noteText.includes('synced from') || noteText.includes('batch updated') || noteText.includes('scanned by') || noteText.includes('triggered') || noteText.includes('rule executed') || noteText.includes('localmile nudge') || noteText.includes('localmile.plus webhook') || noteText.includes('performed by: system') || noteText.includes('system backfill script') || noteText.includes('avatar updated') || noteText.includes('lead merged')
  ) {
    return false;
  }
  return true;
}

  // 1 & 2. Query activities and appointments logged in the target Sydney day in parallel
  const [activitySnap, apptSnap] = await Promise.all([
    db.collectionGroup('activity')
      .where('type', 'in', ['Call', 'Visit Note', 'Visit', 'Email', 'Meeting', 'CS Call', 'Task', 'Note'])
      .where('date', '>=', startISO)
      .where('date', '<=', endISO)
      .select(
        'date', 'type', 'author', 'userName', 'notes', 'content', 'event', 'title',
        'isAutomated', 'automated', 'isSystem', 'autoGenerated', 'isAuto',
        'isDataManagement', 'isCsvUpload', 'channel', 'source'
      )
      .get(),
    db.collectionGroup('appointments')
      .where('duedate', '>=', startISO)
      .where('duedate', '<=', endISO)
      .select('duedate', 'assignedTo', 'userName')
      .get(),
  ]);

  const rawActivities = activitySnap.docs.map(doc => ({
    id: doc.id,
    leadId: doc.ref.parent.parent!.id,
    ...doc.data()
  })).filter((act: any) => {
    if (!act.date) return false;
    const actDate = new Date(act.date);
    if (actDate < targetStart || actDate > targetEnd) return false;
    if (!isManualActivity(act)) return false;

    const author = (act.author || '').trim().toLowerCase();
    if (!author || author === 'system' || author === 'api' || author === 'prospectplus' || author.includes('automated')) {
      return false;
    }
    return amUserIdentifiers.has(author);
  });

  const rawAppointments = apptSnap.docs.map(doc => ({
    id: doc.id,
    leadId: doc.ref.parent.parent!.id,
    ...doc.data()
  })).filter((appt: any) => {
    if (!appt.duedate) return false;
    const apptDate = new Date(appt.duedate);
    return apptDate >= targetStart && apptDate <= targetEnd;
  });

  // 3. Fetch only leads and companies created or progressed on the target date with lean field projection
  const queryCollectionSnapshot = (collectionName: 'leads' | 'companies') => {
    const col = db.collection(collectionName);
    const queries = [
      col.where('createdAt', '>=', targetStart).where('createdAt', '<=', targetEnd).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('createdAt', '>=', startISO).where('createdAt', '<=', endISO).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('quoteSentAt', '>=', targetStart).where('quoteSentAt', '<=', targetEnd).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('quoteSentAt', '>=', startISO).where('quoteSentAt', '<=', endISO).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('scfAcceptedAt', '>=', targetStart).where('scfAcceptedAt', '<=', targetEnd).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('scfAcceptedAt', '>=', startISO).where('scfAcceptedAt', '<=', endISO).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('trialStartedAt', '>=', targetStart).where('trialStartedAt', '<=', targetEnd).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('trialStartedAt', '>=', startISO).where('trialStartedAt', '<=', endISO).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('signedUpAt', '>=', targetStart).where('signedUpAt', '<=', targetEnd).select(...LEAD_SNAPSHOT_FIELDS).get(),
      col.where('signedUpAt', '>=', startISO).where('signedUpAt', '<=', endISO).select(...LEAD_SNAPSHOT_FIELDS).get(),
    ];
    if (collectionName === 'leads') {
      queries.push(
        col.where('dateCreated', '==', dateCreatedString).select(...LEAD_SNAPSHOT_FIELDS).get()
      );
    }
    return Promise.all(queries);
  };

  const [leadSnaps, companySnaps] = await Promise.all([
    queryCollectionSnapshot('leads'),
    queryCollectionSnapshot('companies'),
  ]);

  const allLeadsMap = new Map<string, any>();

  leadSnaps.forEach(snap => {
    snap.forEach(doc => {
      if (!allLeadsMap.has(doc.id)) {
        allLeadsMap.set(doc.id, { id: doc.id, isCompany: false, ...doc.data() });
      }
    });
  });

  companySnaps.forEach(snap => {
    snap.forEach(doc => {
      if (!allLeadsMap.has(doc.id)) {
        allLeadsMap.set(doc.id, { id: doc.id, isCompany: true, ...doc.data() });
      }
    });
  });

  const allLeads = Array.from(allLeadsMap.values());

  // Metrics Calculations
  let totalNewLeads = 0;
  let quotesCount = 0;
  let scfsCount = 0;
  let trialsCount = 0;
  let wonCount = 0;
  let totalWonMRR = 0;
  let totalPipelineMRR = 0;
  const appointmentsCount = rawAppointments.length;

  // Pipeline Status Counts & MRR
  const pipelineStatusMap: Record<string, { count: number; mrr: number }> = {};
  APPLICABLE_PIPELINE_STATUSES.forEach(s => {
    pipelineStatusMap[s] = { count: 0, mrr: 0 };
  });

  // Team / Bucket Breakdown
  const bucketBreakdown: Record<string, { newLeads: number; progressed: number; won: number; wonMrr: number; pipelineMrr: number }> = {};
  const getOrInitBucket = (label: string) => {
    if (!bucketBreakdown[label]) {
      bucketBreakdown[label] = { newLeads: 0, progressed: 0, won: 0, wonMrr: 0, pipelineMrr: 0 };
    }
    return bucketBreakdown[label];
  };

  // Deals Progressed Yesterday
  const dealsProgressed: Array<{ companyName: string; stages: string[]; rep: string; franchisee: string; mrr: number }> = [];

  // Track activity counts per user/agent
  const agentActivity: Record<string, { calls: number; visits: number; appointments: number; tasks: number; total: number }> = {};

  const incrementAgent = (user: string, type: 'calls' | 'visits' | 'appointments' | 'tasks') => {
    const rawName = (user || 'Unassigned').trim() || 'Unassigned';
    const name = amCanonicalNameMap.get(rawName.toLowerCase()) || rawName;
    if (!agentActivity[name]) {
      agentActivity[name] = { calls: 0, visits: 0, appointments: 0, tasks: 0, total: 0 };
    }
    agentActivity[name][type]++;
    agentActivity[name].total++;
  };

  rawActivities.forEach((act: any) => {
    const author = act.author || act.userName || 'Unassigned';
    if (act.type === 'Call') {
      incrementAgent(author, 'calls');
    } else if (act.type === 'Visit Note' || act.type === 'Visit') {
      incrementAgent(author, 'visits');
    } else {
      incrementAgent(author, 'tasks');
    }
  });

  rawAppointments.forEach((appt: any) => {
    const author = appt.assignedTo || appt.userName || 'Unassigned';
    incrementAgent(author, 'appointments');
  });

  allLeads.forEach(lead => {
    const status = lead.customerStatus || lead.status;
    const mrr = calculateMonthlyValue(lead);
    const bucketStats = getOrInitBucket(getBucketLabel(lead));

    // Check if created yesterday
    let createdYesterday = false;
    if (lead.dateCreated === dateCreatedString) {
      createdYesterday = true;
    } else if (lead.createdAt) {
      const createdDate = parseDate(lead.createdAt);
      if (createdDate && createdDate >= targetStart && createdDate <= targetEnd) {
        createdYesterday = true;
      }
    }
    if (createdYesterday) {
      totalNewLeads++;
      bucketStats.newLeads++;
    }

    // Progressions
    let quoteSentYesterday = false;
    if (lead.quoteSentAt) {
      const qDate = parseDate(lead.quoteSentAt);
      if (qDate && qDate >= targetStart && qDate <= targetEnd) {
        quoteSentYesterday = true;
      }
    }
    if (quoteSentYesterday) quotesCount++;

    let scfAcceptedYesterday = false;
    if (lead.scfAcceptedAt) {
      const sDate = parseDate(lead.scfAcceptedAt);
      if (sDate && sDate >= targetStart && sDate <= targetEnd) {
        scfAcceptedYesterday = true;
      }
    }
    if (scfAcceptedYesterday) scfsCount++;

    let trialStartedYesterday = false;
    if (lead.trialStartedAt) {
      const tDate = parseDate(lead.trialStartedAt);
      if (tDate && tDate >= targetStart && tDate <= targetEnd) {
        trialStartedYesterday = true;
      }
    }
    if (trialStartedYesterday) trialsCount++;

    let wonYesterday = false;
    if (lead.signedUpAt) {
      const wDate = parseDate(lead.signedUpAt);
      if (wDate && wDate >= targetStart && wDate <= targetEnd) {
        wonYesterday = true;
      }
    }
    if (wonYesterday) {
      wonCount++;
      totalWonMRR += mrr;
      bucketStats.won++;
      bucketStats.wonMrr += mrr;
    }

    const stages: string[] = [];
    if (wonYesterday) stages.push('Won');
    if (scfAcceptedYesterday) stages.push('SCF Accepted');
    if (trialStartedYesterday) stages.push('Trial Started');
    if (quoteSentYesterday) stages.push('Quote Sent');

    if (stages.length > 0) {
      bucketStats.progressed++;
      dealsProgressed.push({
        companyName: lead.companyName || 'Unknown Company',
        stages,
        rep: lead.accountManagerAssigned || lead.salesRepAssigned || lead.fieldRepAssigned || lead.dialerAssigned || 'Unassigned',
        franchisee: lead.franchisee || '-',
        mrr,
      });
    }

    // Pipeline Status Counts & Pipeline MRR (scoped to deals created or progressed on the target date)
    const isTargetDateLead = createdYesterday || stages.length > 0;
    if (isTargetDateLead) {
      if (status && pipelineStatusMap[status]) {
        pipelineStatusMap[status].count++;
        pipelineStatusMap[status].mrr += mrr;
      }
      totalPipelineMRR += mrr;
      bucketStats.pipelineMrr += mrr;
    }
  });

  // HTML rows for agent activity breakdown
  const agentRowsHtml = Object.entries(agentActivity)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([agent, counts]) => `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 10px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${escapeHtml(agent)}</strong></td>
        <td align="center" style="padding: 10px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${counts.calls}</td>
        <td align="center" style="padding: 10px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${counts.visits}</td>
        <td align="center" style="padding: 10px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${counts.appointments}</td>
        <td align="center" style="padding: 10px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${counts.tasks}</td>
        <td align="right" style="padding: 10px 10px; font-size: 13px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${counts.total}</td>
      </tr>
    `).join('');

  // HTML rows for Pipeline Status Counts
  const pipelineStatusRowsHtml = Object.entries(pipelineStatusMap)
    .filter(([, stats]) => stats.count > 0)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([statusName, stats]) => `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 9px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${escapeHtml(statusName)}</strong></td>
        <td align="center" style="padding: 9px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${stats.count}</td>
        <td align="right" style="padding: 9px 12px; font-size: 13px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">$${stats.mrr.toFixed(2)}</td>
      </tr>
    `).join('');

  // HTML rows for Team / Bucket Breakdown
  const bucketRowsHtml = Object.entries(bucketBreakdown)
    .sort((a, b) => b[1].pipelineMrr - a[1].pipelineMrr)
    .map(([bucketName, stats]) => `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 9px 10px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${escapeHtml(bucketName)}</strong></td>
        <td align="center" style="padding: 9px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${stats.newLeads}</td>
        <td align="center" style="padding: 9px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${stats.progressed}</td>
        <td align="center" style="padding: 9px 8px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${stats.won}</td>
        <td align="right" style="padding: 9px 10px; font-size: 13px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">$${stats.pipelineMrr.toFixed(2)}</td>
      </tr>
    `).join('');

  // HTML rows for Deals Progressed Yesterday
  const dealsProgressedRowsHtml = dealsProgressed
    .sort((a, b) => b.mrr - a.mrr)
    .map(deal => `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 9px 10px; font-size: 12px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${escapeHtml(deal.companyName)}</strong></td>
        <td style="padding: 9px 8px; font-size: 12px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">${escapeHtml(deal.stages.join(', '))}</td>
        <td style="padding: 9px 8px; font-size: 12px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(deal.rep)}</td>
        <td style="padding: 9px 8px; font-size: 12px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(deal.franchisee)}</td>
        <td align="right" style="padding: 9px 10px; font-size: 12px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">$${deal.mrr.toFixed(2)}</td>
      </tr>
    `).join('');

  // Construct Email HTML template adhering to outbound email templates rules
  const emailHtml = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <title>Daily Sales Snapshot Report</title>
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
              <h2 style="margin: 0 0 10px; font-size: 20px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">Daily Sales Snapshot Report</h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.5; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Daily summary of sales pipeline performance, activity volumes, and team breakdowns for yesterday (<strong>${dateString}</strong>).
              </p>
              
              <!-- KPI Grid -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 25px; border-collapse: collapse;">
                <tr>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">New Leads</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${totalNewLeads}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Appointments</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${appointmentsCount}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Won Yesterday</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${wonCount}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Won MRR</div>
                    <div style="font-size: 18px; font-weight: 700; color: #2dd4bf; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">$${totalWonMRR.toFixed(2)}</div>
                  </td>
                </tr>
                <tr>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-top: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Quotes Sent</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${quotesCount}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; border-top: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">SCFs Accepted</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${scfsCount}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; border-top: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Trials Started</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">${trialsCount}</div>
                  </td>
                  <td width="25%" style="padding: 10px 6px; background-color: #f8fafc; border: 1px solid #edf2f7; border-left: 0; border-top: 0; text-align: center;">
                    <div style="font-size: 10px; color: #718096; text-transform: uppercase; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Pipeline MRR</div>
                    <div style="font-size: 18px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; margin-top: 4px;">$${totalPipelineMRR.toFixed(2)}</div>
                  </td>
                </tr>
              </table>

              <!-- Agent Performance Breakdown Table -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Yesterday's Activity by Agent</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Agent</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Calls</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Visits</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Appts</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Other Tasks</th>
                    <th align="right" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${agentRowsHtml || `<tr><td colspan="6" align="center" style="padding: 15px; font-size: 13px; color: #718096;">No activities logged yesterday.</td></tr>`}
                </tbody>
              </table>

              <!-- Deals Progressed Yesterday Table -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Deals Progressed Yesterday</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Company</th>
                    <th align="left" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Stage(s)</th>
                    <th align="left" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Rep</th>
                    <th align="left" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Franchisee</th>
                    <th align="right" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">MRR</th>
                  </tr>
                </thead>
                <tbody>
                  ${dealsProgressedRowsHtml || `<tr><td colspan="5" align="center" style="padding: 15px; font-size: 13px; color: #718096;">No deals progressed yesterday.</td></tr>`}
                </tbody>
              </table>

              <!-- Team / Bucket Breakdown Table -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Team / Bucket Breakdown</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Bucket</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">New Leads</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Progressed</th>
                    <th align="center" style="padding: 10px 8px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Won</th>
                    <th align="right" style="padding: 10px 10px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Pipeline MRR</th>
                  </tr>
                </thead>
                <tbody>
                  ${bucketRowsHtml || `<tr><td colspan="5" align="center" style="padding: 15px; font-size: 13px; color: #718096;">No bucket data available.</td></tr>`}
                </tbody>
              </table>

              <!-- Pipeline Status Counts Table -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Pipeline Status Counts</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 10px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Status</th>
                    <th align="center" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Accounts</th>
                    <th align="right" style="padding: 10px 12px; font-size: 11px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; text-transform: uppercase;">Pipeline MRR</th>
                  </tr>
                </thead>
                <tbody>
                  ${pipelineStatusRowsHtml || `<tr><td colspan="3" align="center" style="padding: 15px; font-size: 13px; color: #718096;">No active pipeline accounts.</td></tr>`}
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

  for (const recipient of recipients) {
    await sendAutomatedEmail({
      to: recipient,
      subject: `Daily Sales Snapshot Report - ${dateString}`,
      html: emailHtml,
      customFrom: fromAddress || 'ankith.ravindran@mailplus.com.au'
    });
  }

  return { success: true, emailHtml };
}

/**
 * Scheduled Cloud Function that runs daily. Check current hour in Sydney to match schedule.
 */
export const sendDailySalesSnapshotReport = functions
  .region("australia-southeast1")
  .runWith({
    memory: "1GB",
    timeoutSeconds: 300,
  })
  .pubsub.schedule("0 * * * *")
  .timeZone("Australia/Sydney")
  .onRun(async (context) => {
    functions.logger.info("Executing scheduled sendDailySalesSnapshotReport function...");

    const db = admin.firestore();
    let recipients = ["ankith.ravindran@mailplus.com.au"];
    let frequency = "08:00"; // Default to 8 AM Sydney Time
    let fromAddress = "ankith.ravindran@mailplus.com.au";

    try {
      const configDoc = await db.collection("settings").doc("daily_sales_snapshot_report").get();
      if (configDoc.exists) {
        const data = configDoc.data();
        if (data) {
          if (Array.isArray(data.recipients) && data.recipients.length > 0) {
            recipients = data.recipients;
          }
          if (data.frequency) {
            frequency = data.frequency;
          }
          if (data.fromAddress) {
            fromAddress = data.fromAddress;
          }
        }
      } else {
        // Ensure default settings are initialized in Firestore if not present
        await db.collection("settings").doc("daily_sales_snapshot_report").set({
          recipients,
          frequency,
          fromAddress
        });
      }
    } catch (err) {
      functions.logger.error("Failed to load daily_sales_snapshot_report settings", err);
    }

    if (frequency === "disabled") {
      functions.logger.info("Daily sales snapshot report is disabled. Skipping execution.");
      return;
    }

    // Check current hour in Sydney
    const sydneyHourStr = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      hour: "numeric",
      hour12: false
    }).format(new Date());

    const currentHour = parseInt(sydneyHourStr, 10);
    const targetHour = parseInt(frequency.split(":")[0], 10);

    if (currentHour !== targetHour) {
      functions.logger.info(`Current Sydney hour is ${currentHour}, target hour is ${targetHour}. Skipping execution.`);
      return;
    }

    // Generate date for Yesterday in Sydney
    const sydneyFormatter = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    const now = new Date();
    now.setDate(now.getDate() - 1); // Yesterday
    const parts = sydneyFormatter.formatToParts(now);
    const day = parts.find(p => p.type === 'day')?.value || '';
    const month = parts.find(p => p.type === 'month')?.value || '';
    const year = parts.find(p => p.type === 'year')?.value || '';
    const dateString = `${day}-${month}-${year}`;

    try {
      await runSalesSnapshotReport(dateString, recipients, fromAddress);
      functions.logger.info(`Successfully sent Daily Sales Snapshot Report for ${dateString}`);
    } catch (error) {
      functions.logger.error("Error executing Daily Sales Snapshot Report:", error);
    }
  });
