'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { WeeklyEnquiryReportMetrics } from '@/lib/accounts-enquiry-types';
import { getStatusMetadata } from '@/lib/accounts-enquiry-helper';
import { Download, Loader2, Mail, RefreshCw } from 'lucide-react';

export function WeeklyReportPanel() {
  const { toast } = useToast();
  const [metrics, setMetrics] = useState<WeeklyEnquiryReportMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const fetchReport = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts-enquiries/weekly-report');
      const data = await res.json();
      if (data.success) {
        setMetrics(data.metrics);
      }
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to load weekly report',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  const handleSendReport = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/accounts-enquiries/weekly-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to send report');
      }
      toast({
        title: 'Weekly Report Sent',
        description: 'Emailed to Accounts, Sarah, and Leadership.',
      });
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to send report',
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  };

  const handleExportCsv = () => {
    if (!metrics) return;
    const rows = [
      ['Category', 'Company', 'Franchisee', 'Status/Rate', 'Monthly Impact ($)'],
      ...metrics.conceded.accounts.map((a) => [
        'Conceded (22.8%)',
        a.companyName,
        a.franchisee,
        `${a.previousRate}% -> ${a.appliedRate}%`,
        a.estimatedMonthlyConcession.toFixed(2),
      ]),
      ...metrics.atRisk.accounts.map((a) => [
        'At Risk',
        a.companyName,
        a.franchisee,
        getStatusMetadata(a.status).label,
        a.monthlySpend.toFixed(2),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-enquiries-weekly-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <Card className="bg-white">
        <CardContent className="py-12 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </CardContent>
      </Card>
    );
  }

  if (!metrics) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border p-4">
        <div>
          <h3 className="font-semibold text-slate-900">Weekly Accounts Enquiries Summary</h3>
          <p className="text-xs text-slate-500">
            {new Date(metrics.periodStart).toLocaleDateString('en-AU')} &ndash;{' '}
            {new Date(metrics.periodEnd).toLocaleDateString('en-AU')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={fetchReport}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={handleSendReport} disabled={sending}>
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Mail className="h-3.5 w-3.5 mr-1.5" />
            )}
            Email Weekly Report Now
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase">
              Enquiries Received
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{metrics.totalReceived}</div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.byChannel.phone} Phone • {metrics.byChannel.email} Email
            </p>
            <p className="text-xs text-slate-500">
              {metrics.byType.fuelSurcharge} Fuel Surcharge • {metrics.byType.otherInvoicing}{' '}
              Other
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-emerald-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-emerald-700 uppercase">
              Resolved at Full Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">
              {metrics.resolvedAtFullRate.count}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              ${metrics.resolvedAtFullRate.monthlyRevenueRetained.toFixed(2)}/mo retained
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-amber-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-amber-700 uppercase">
              What We Have Conceded
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              ${metrics.conceded.estimatedMonthlyConcession.toFixed(2)}/mo
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.conceded.count} accounts moved to 22.8%
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-rose-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-rose-700 uppercase">
              What Is At Risk
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-700">
              ${metrics.atRisk.totalMonthlySpendAtRisk.toFixed(2)}/mo
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.atRisk.count} accounts ({metrics.atRisk.straightToSarahCount} Straight to
              Sarah)
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="bg-white">
          <CardHeader>
            <CardTitle className="text-sm">Conceded Accounts (22.8% Applied)</CardTitle>
          </CardHeader>
          <CardContent>
            {metrics.conceded.accounts.length === 0 ? (
              <p className="text-sm text-slate-500">No concessions this week.</p>
            ) : (
              <div className="space-y-2">
                {metrics.conceded.accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between text-xs border-b pb-2 last:border-b-0"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{acc.companyName}</div>
                      <div className="text-slate-500">
                        {acc.franchisee} • {acc.previousRate}% &rarr; {acc.appliedRate}%
                      </div>
                    </div>
                    <Badge variant="outline" className="text-amber-700 border-amber-200">
                      -${acc.estimatedMonthlyConcession.toFixed(2)}/mo
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader>
            <CardTitle className="text-sm text-rose-800">
              Accounts At Risk (Sarah &amp; Franchisee Queue)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {metrics.atRisk.accounts.length === 0 ? (
              <p className="text-sm text-slate-500">No accounts currently at risk.</p>
            ) : (
              <div className="space-y-2">
                {metrics.atRisk.accounts.map((acc) => {
                  const meta = getStatusMetadata(acc.status);
                  return (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between text-xs border-b pb-2 last:border-b-0"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{acc.companyName}</div>
                        <div className="text-slate-500">
                          Owner: {acc.owner} • {meta.label}
                        </div>
                      </div>
                      <Badge variant="destructive">${acc.monthlySpend.toFixed(2)}/mo</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
