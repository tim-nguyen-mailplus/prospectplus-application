'use client';

import FranchiseeDirectoryClient from '@/components/admin/franchisee-directory-client';
import { PageHeader } from '@/components/ui/page-header';
import { ShieldCheck } from 'lucide-react';

export default function FranchiseeDirectoryPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd] flex-1 space-y-6 p-6 md:p-8">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-[#095c7b] border border-[#1A3D33]/10 shadow-xs">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Network Operations &amp; Financials
          </span>
        }
        title="Franchisee Directory"
        description="Manage active MailPlus territories, linked owner/investor accounts, franchisor fee structures, and service commission rates."
      />
      <FranchiseeDirectoryClient />
    </div>
  );
}
