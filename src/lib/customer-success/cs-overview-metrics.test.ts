import { describe, it, expect } from 'vitest';
import { computeCsOverviewMetrics } from './cs-overview-metrics';
import type { Lead, UserProfile } from '@/lib/types';

const makeCsUser = (uid: string, name: string): UserProfile => ({
  uid,
  email: `${uid}@mailplus.com.au`,
  displayName: name,
  activeRole: 'Customer Success',
  assignedRoles: ['Customer Success'],
});

describe('cs-overview-metrics', () => {
  const maya = makeCsUser('maya', 'Maya Patel');
  const now = new Date('2026-11-22T02:00:00.000Z'); // 2026-11-22 13:00 Sydney

  it('computes pending cancellations, stopping today/tomorrow, saved MRR, open CS requests, and today tasks', () => {
    const leads: Lead[] = [
      {
        id: 'lead-stop-today',
        companyName: 'Today Stop Co',
        status: 'Signed' as any,
        profile: 'outbound',
        franchisee: 'Sydney CBD',
        services: [{ name: 'Parcel', rate: 1200, frequency: 'Monthly' }] as any,
        scheduledCancellation: { cancellationDate: '2026-11-22', status: 'Scheduled', reason: 'Price' },
        tasks: [
          { id: 't1', title: 'Confirm equipment pickup', dueDate: '2026-11-22', isCompleted: false, createdAt: '2026-11-20', author: 'Maya Patel' },
          { id: 't2', title: 'Yesterday task', dueDate: '2026-11-21', isCompleted: false, createdAt: '2026-11-19', author: 'Maya Patel' },
        ],
      } as any,
      {
        id: 'lead-stop-tomorrow',
        companyName: 'Tomorrow Stop Co',
        status: 'Signed' as any,
        profile: 'outbound',
        franchisee: 'Melbourne East',
        services: [{ name: 'Parcel', rate: 800, frequency: 'Monthly' }] as any,
        scheduledCancellation: { cancellationDate: '2026-11-23', status: 'Scheduled', reason: 'Volume drop' },
      } as any,
      {
        id: 'lead-stop-past',
        companyName: 'Old Cancelled Co',
        status: 'Signed' as any,
        profile: 'outbound',
        scheduledCancellation: { cancellationDate: '2022-03-02', status: 'Scheduled', reason: 'Old' },
      } as any,
    ];

    const cancellations = [
      {
        id: 'c1',
        leadId: 'lead-pending',
        companyName: 'Pending Cancel Co',
        status: 'Pending',
        mrr: 1500,
      },
      {
        id: 'c2',
        leadId: 'lead-saved',
        companyName: 'Saved Co',
        status: 'Saved',
        savedMRR: 2200,
        savedDate: '2026-11-15',
        savedBy: 'Maya Patel',
      },
    ];

    const csRequests = [
      { id: 'r1', status: 'Pending', companyName: 'Hold Request Co' },
      { id: 'r2', status: 'Completed', companyName: 'Done Co' },
    ];

    const res = computeCsOverviewMetrics({
      cancellations,
      csRequests,
      leads,
      appointments: [],
      users: [maya],
      targetCsUser: maya,
      now,
    });

    expect(res.kpis.pendingCancellationsCount).toBe(1);
    expect(res.kpis.pendingCancellationsMrr).toBe(1500);
    expect(res.kpis.stoppingTodayCount).toBe(1);
    expect(res.kpis.stoppingTomorrowCount).toBe(1);
    expect(res.kpis.stoppingSoonCount).toBe(2);
    expect(res.kpis.stoppingSoonMrr).toBe(2000);
    expect(res.kpis.savedThisMonthMrr).toBe(2200);
    expect(res.kpis.saveRatePct).toBe(100);
    expect(res.kpis.openCsRequestsCount).toBe(1);

    expect(res.stoppingServiceSoon).toHaveLength(2);
    expect(res.stoppingServiceSoon[0].countdownLabel).toBe('today');
    expect(res.stoppingServiceSoon[1].countdownLabel).toBe('tomorrow');

    expect(res.todayItems).toHaveLength(1);
    expect(res.todayItems[0].title).toBe('Confirm equipment pickup');

    expect(res.leaderboard[0].name).toBe('Maya Patel');
    expect(res.leaderboard[0].savedMrr).toBe(2200);
  });
});
