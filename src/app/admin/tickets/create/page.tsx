"use client";

import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { usePermissions } from "@/hooks/use-permissions";
import { useRouter } from "next/navigation";
import { FullScreenLoader } from "@/components/ui/loader";
import { PageHeader } from "@/components/ui/page-header";
import { TicketForm } from "./components/ticket-form";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";

export default function CreateTicketPage() {
  const { userProfile, loading } = useAuth();
  const { canView } = usePermissions();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    if (!userProfile) {
      router.push("/signin");
      return;
    }

    if (!canView("tickets")) {
      router.push("/admin/dashboard");
      return;
    }
  }, [userProfile, loading, canView, router]);

  if (loading || !userProfile) {
    return <FullScreenLoader message="Verifying access..." />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] flex-1 flex flex-col p-4 md:p-6 lg:p-8 font-sans">
      <div className="max-w-7xl mx-auto w-full space-y-6">
        <div className="space-y-2">
          <Link
            href="/admin/tickets"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#095c7b] hover:underline"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Back to Tickets
          </Link>
          <PageHeader
            title="Create Ticket"
            description="Log a transit investigation and verify live consignment telemetry."
          />
        </div>

        <TicketForm />
      </div>
    </div>
  );
}
