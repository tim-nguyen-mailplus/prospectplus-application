import { describe, it, expect } from 'vitest';
import { computeAmOverviewMetrics, doesLeadBelongToAm } from './am-overview-metrics';
import type { Lead, UserProfile } from '@/lib/types';

const makeAm = (uid: string, name: string, target?: number): UserProfile => ({
  uid,
  email: `${uid}@mailplus.com.au`,
  displayName: name,
  activeRole: 'Account Manager',
  assignedRoles: ['Account Manager'],
  monthlyMrrTarget: target,
});

const makeLead = (overrides: Partial<Lead>): Lead =>
  ({
    id: 'lead-1',
    companyName: 'Test Co',
    status: 'Quote Sent',
    profile: 'outbound',
    services: [{ name: 'Parcel', rate: 1000, frequency: 'Monthly' }] as any,
    ...overrides,
  } as Lead);

describe('am-overview-metrics', () => {
  const sarah = makeAm('sarah', 'Sarah Jenkins', 5000);
  const liam = makeAm('liam', 'Liam Chen', 5000);
  const now = new Date('2026-11-22T02:00:00.000Z'); // 2026-11-22 13:00 Sydney

  it('scopes all KPIs, pipeline, today items, and closing soon to targetAm and excludes cancellations', () => {
    const leads: Lead[] = [
      makeLead({
        id: 'l-signed',
        companyName: 'Won Co',
        status: 'Signed' as any,
        accountManagerAssigned: 'Sarah Jenkins',
        startDate: '2026-11-10',
        services: [{ name: 'Parcel', rate: 2000, frequency: 'Monthly' }] as any,
      }),
      makeLead({
        id: 'l-quote',
        companyName: 'Quote Co',
        status: 'Quote Sent',
        accountManagerAssigned: 'Sarah Jenkins',
        followUpDate: '2026-11-25',
        services: [{ name: 'Parcel', rate: 1000, frequency: 'Monthly' }] as any,
        tasks: [
          { id: 't1', title: 'Call today', dueDate: '2026-11-22', isCompleted: false, createdAt: '2026-11-20', author: 'Sarah Jenkins' },
          { id: 't2', title: 'Old overdue task', dueDate: '2026-11-18', isCompleted: false, createdAt: '2026-11-15', author: 'Sarah Jenkins' },
        ],
      }),
      makeLead({
        id: 'l-cancel',
        companyName: 'Cancelled Co',
        status: 'Cancellation Requested' as any,
        accountManagerAssigned: 'Sarah Jenkins',
        services: [{ name: 'Parcel', rate: 5000, frequency: 'Monthly' }] as any,
        tasks: [
          { id: 't3', title: 'Save call', dueDate: '2026-11-22', isCompleted: false, createdAt: '2026-11-20', author: 'Sarah Jenkins' },
        ],
      }),
      makeLead({
        id: 'l-new-uncounted',
        companyName: 'Raw New Co',
        status: 'New' as any,
        accountManagerAssigned: 'Sarah Jenkins',
        services: [{ name: 'Parcel', rate: 9000, frequency: 'Monthly' }] as any,
      }),
      makeLead({
        id: 'l-other-am',
        companyName: 'Liam Co',
        status: 'Signed' as any,
        accountManagerAssigned: 'Liam Chen',
        startDate: '2026-11-12',
        services: [{ name: 'Parcel', rate: 3000, frequency: 'Monthly' }] as any,
      }),
    ];

    const res = computeAmOverviewMetrics({
      leads,
      appointments: [],
      users: [sarah, liam],
      targetAm: sarah,
      now,
    });

    expect(res.kpis.wonThisMonthMrr).toBe(2000);
    expect(res.kpis.wonThisMonthCount).toBe(1);
    expect(res.kpis.targetPct).toBe(40);
    expect(res.kpis.openPipelineMrr).toBe(1000);
    expect(res.kpis.openPipelineCount).toBe(1);
    expect(res.kpis.weightedForecastMrr).toBe(550); // 1000 * 0.55 Quote Sent

    // Today only includes Sarah's task due today on non-cancelled leads
    expect(res.todayItems).toHaveLength(1);
    expect(res.todayItems[0].title).toBe('Call today');

    // Closing soon excludes Cancellation Requested and other AMs
    expect(res.closingSoon).toHaveLength(1);
    expect(res.closingSoon[0].companyName).toBe('Quote Co');

    // Leaderboard includes both AMs ranked by signed MRR
    expect(res.leaderboard[0].name).toBe('Liam Chen');
    expect(res.leaderboard[1].name).toBe('Sarah Jenkins');
    expect(res.leaderboard[1].isCurrentAm).toBe(true);
  });

  it('matches leads by accountManagerAssigned or salesRepAssigned case-insensitively', () => {
    expect(doesLeadBelongToAm(makeLead({ accountManagerAssigned: ' sarah jenkins ' }), sarah)).toBe(true);
    expect(doesLeadBelongToAm(makeLead({ salesRepAssigned: 'sarah@mailplus.com.au' }), sarah)).toBe(true);
    expect(doesLeadBelongToAm(makeLead({ accountManagerAssigned: 'Liam Chen' }), sarah)).toBe(false);
  });
});
