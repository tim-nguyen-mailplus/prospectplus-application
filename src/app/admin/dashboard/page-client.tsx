"use client";

import ExecutiveDashboardClient from "@/components/executive-dashboard-client";
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';

export default function AdminDashboardPage() {
  const { loading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();
  const hasAccess = canView('executiveDashboard');

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-8 max-w-md space-y-2">
          <h2 className="text-xl font-bold text-rose-700">Access Denied</h2>
          <p className="text-sm text-slate-600">
            You do not have permission to view this page. Please contact Ankith Ravindran if you need access.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] flex-1 p-4 sm:p-6 lg:p-8">
      <ExecutiveDashboardClient />
    </div>
  );
}
