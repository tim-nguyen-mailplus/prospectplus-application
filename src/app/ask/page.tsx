"use client";

import { useAuth } from '@/hooks/use-auth';
import { AskClient } from './ask-client';
import { Sparkles, Hammer, Loader2 } from 'lucide-react';
import { ALLOWED_ASK_UIDS } from '@/lib/constants';

export default function AskPage() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-full min-h-[calc(100vh-65px)] items-center justify-center bg-[#d0dfcd] text-slate-700">
        <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" aria-hidden="true" />
      </div>
    );
  }

  if (!user || !ALLOWED_ASK_UIDS.includes(user.uid)) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[calc(100vh-65px)] bg-[#d0dfcd] text-foreground p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 shadow-sm text-center flex flex-col items-center gap-5">
          <div className="h-14 w-14 rounded-full bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
            <Hammer className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-[#1A3D33] font-serif">Feature Coming Soon</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              <strong>Ask Prospect+</strong> is currently in private beta. This natural-language database intelligence tool is coming soon to your workspace!
            </p>
          </div>
          <div className="text-[11px] font-semibold text-[#095c7b] bg-[#095c7b]/10 border border-[#095c7b]/20 px-3 py-1 rounded-full flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
            Private Beta
          </div>
        </div>
      </div>
    );
  }

  return <AskClient />;
}
