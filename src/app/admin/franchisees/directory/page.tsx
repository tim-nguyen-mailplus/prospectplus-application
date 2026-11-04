'use client';

import FranchiseeDirectoryClient from '@/components/admin/franchisee-directory-client';
import { Building2, ShieldCheck } from 'lucide-react';

export default function FranchiseeDirectoryPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd] flex-1 space-y-6 p-6 md:p-8">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="p-3 rounded-xl bg-[#095c7b] text-white shadow-sm shrink-0">
            <Building2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900">
                Franchisee Directory
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Network Operations & Financials
              </span>
            </div>
            <p className="text-xs md:text-sm text-slate-600">
              Manage active MailPlus territories, linked owner/investor accounts, franchisor fee structures, and service commission rates.
            </p>
          </div>
        </div>
      </div>
      <FranchiseeDirectoryClient />
    </div>
  );
}
