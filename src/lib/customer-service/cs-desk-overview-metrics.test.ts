import { describe, it, expect } from 'vitest';
import { computeCsDeskOverviewMetrics } from './cs-desk-overview-metrics';
import type { Lead, UserProfile } from '@/lib/types';

const makeCsDeskUser = (uid: string, name: string): UserProfile => ({
  uid,
  email: `${uid}@mailplus.com.au`,
  displayName: name,
  activeRole: 'Customer Service',
  assignedRoles: ['Customer Service'],
});

describe('cs-desk-overview-metrics', () => {
  const alex = makeCsDeskUser('alex', 'Alex Morgan');
  const now = new Date('2026-11-22T02:00:00.000Z'); // 2026-11-22 13:00 Sydney

  it('computes open tickets, unassigned queue, follow-ups today, resolved count, and today tasks', () => {
    const tickets = [
      {
        id: 'tk-1',
        trackingIdentifier: 'MP1001',
        customerCompany: 'Acme Freight',
        priority: 'Urgent',
        status: 'Investigating',
        assignedUser: 'alex',
        followUpDate: '2026-11-22',
        createdAt: '2026-11-21T01:00:00.000Z',
      },
      {
        id: 'tk-2',
        trackingIdentifier: 'MP1002',
        customerCompany: 'Beta Retail',
        priority: 'Standard',
        status: 'New',
        assignedUser: 'unassigned',
        createdAt: '2026-11-22T01:00:00.000Z',
      },
      {
        id: 'tk-3',
        trackingIdentifier: 'MP1003',
        customerCompany: 'Gamma Co',
        priority: 'High',
        status: 'Resolved',
        assignedUser: 'Alex Morgan',
        createdAt: '2026-11-18T01:00:00.000Z',
        resolvedAt: '2026-11-22T01:00:00.000Z',
      },
    ];

    const leads: Lead[] = [
      {
        id: 'lead-1',
        companyName: 'Acme Freight',
        status: 'Signed' as any,
        profile: 'outbound',
        tasks: [
          { id: 't1', title: 'Send POD image', dueDate: '2026-11-22', isCompleted: false, createdAt: '2026-11-21', author: 'Alex Morgan' },
          { id: 't2', title: 'Old task', dueDate: '2026-11-20', isCompleted: false, createdAt: '2026-11-19', author: 'Alex Morgan' },
        ],
      } as any,
    ];

    const res = computeCsDeskOverviewMetrics({
      tickets,
      leads,
      appointments: [],
      users: [alex],
      targetUser: alex,
      now,
    });

    expect(res.kpis.myOpenTicketsCount).toBe(1);
    expect(res.kpis.myUrgentOrHighCount).toBe(1);
    expect(res.kpis.unassignedOrNewCount).toBe(1);
    expect(res.kpis.followUpsDueTodayCount).toBe(1);
    expect(res.kpis.resolvedThisMonthCount).toBe(1);
    expect(res.kpis.resolutionRatePct).toBe(50);

    expect(res.todayItems).toHaveLength(2); // 1 ticket follow-up + 1 task due today
    expect(res.priorityQueue).toHaveLength(1);
    expect(res.priorityQueue[0].trackingIdentifier).toBe('MP1001');
    expect(res.leaderboard[0].resolvedCount).toBe(1);
  });
});
