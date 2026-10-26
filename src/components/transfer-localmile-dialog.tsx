'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  ArrowRightLeft,
  Search,
  Loader2,
  Building,
  MapPin,
  Users,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import type { Lead } from '@/lib/types';
import type { PriorAccountCandidate } from '@/services/localmile-transfer-service';

interface TransferLocalMileDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead;
  onSuccess?: () => void;
}

export function TransferLocalMileDialog({
  isOpen,
  onOpenChange,
  lead,
  onSuccess,
}: TransferLocalMileDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [candidates, setCandidates] = useState<PriorAccountCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<PriorAccountCandidate | null>(null);

  const [carryOverTrialBalance, setCarryOverTrialBalance] = useState(true);
  const [transferAddressBook, setTransferAddressBook] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Pre-populate search query if lead has matching keywords or similar brand name
  useEffect(() => {
    if (isOpen) {
      setSelectedCandidate(null);
      setCandidates([]);
      // Default search query to company brand name or part of company name
      const defaultTerm = lead.companyName
        ? lead.companyName.replace(/-(?:[^-]+)$/, '').trim()
        : '';
      setSearchQuery(defaultTerm);
    }
  }, [isOpen, lead.companyName]);

  const handleSearch = async (termToSearch?: string) => {
    const q = (termToSearch !== undefined ? termToSearch : searchQuery).trim();
    if (!q || q.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Search Term Too Short',
        description: 'Please enter at least 2 characters to search for the prior account.',
      });
      return;
    }

    setIsSearching(true);
    try {
      const res = await fetch(
        `/api/localmile/transfer-account?query=${encodeURIComponent(q)}&targetId=${encodeURIComponent(lead.id)}`
      );
      const data = await res.json();
      if (res.ok && data.success) {
        setCandidates(data.candidates || []);
        if (data.candidates?.length === 1) {
          setSelectedCandidate(data.candidates[0]);
        }
      } else {
        throw new Error(data.message || 'Search failed');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Search Error',
        description: err.message || 'Failed to search prior accounts.',
      });
    } finally {
      setIsSearching(false);
    }
  };

  const handleTransfer = async () => {
    if (!selectedCandidate) {
      toast({
        variant: 'destructive',
        title: 'No Prior Account Selected',
        description: 'Please select a prior account to transfer from.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const staffName =
        userProfile?.displayName ||
        user?.displayName ||
        user?.email ||
        'Staff';

      const res = await fetch('/api/localmile/transfer-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetId: lead.id,
          sourceId: selectedCandidate.leadId,
          staffName,
          carryOverTrialBalance,
          transferAddressBook,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Transfer failed.');
      }

      toast({
        title: 'LocalMile Account Transferred',
        description: `Successfully linked ${data.migratedUsersCount} user login(s) to ${data.targetFranchisee || lead.franchisee || 'new territory'}.`,
      });

      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      console.error('[TransferLocalMileDialog] Error:', err);
      toast({
        variant: 'destructive',
        title: 'Transfer Failed',
        description: err.message || 'An unexpected error occurred during transfer.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-6 overflow-hidden">
        <DialogHeader className="pb-3 border-b">
          <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-lg">
            <ArrowRightLeft className="h-5 w-5 text-[#095c7b]" />
            Transfer LocalMile Account (Customer Relocation)
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Migrate a customer&apos;s existing LocalMile login, credentials, and saved addresses from a prior account or territory (e.g. following a business relocation).
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto py-4 space-y-5 pr-1">
          {/* Search Box */}
          <div className="space-y-2">
            <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Find Prior Account (Enter NetSuite ID, Account Code, or Company Name)
            </Label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSearch();
                    }
                  }}
                  placeholder="e.g. MPJZFYWZ, 2026870, or Lepidora Entomology"
                  className="pl-8 text-xs h-9"
                />
              </div>
              <Button
                type="button"
                onClick={() => handleSearch()}
                disabled={isSearching}
                className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs h-9 px-4 shrink-0"
              >
                {isSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                Search
              </Button>
            </div>
          </div>

          {/* Search Results */}
          {candidates.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Found Matching Prior Accounts ({candidates.length})
              </Label>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {candidates.map((c) => {
                  const isSelected = selectedCandidate?.leadId === c.leadId;
                  return (
                    <div
                      key={c.leadId}
                      onClick={() => setSelectedCandidate(c)}
                      className={cn(
                        'p-3 rounded-lg border text-xs cursor-pointer transition-all flex flex-col gap-1.5',
                        isSelected
                          ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Building className="h-3.5 w-3.5 text-slate-500" />
                          <span>{c.companyName}</span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            (#{c.leadId}{c.customerEntityId ? ` / ${c.customerEntityId}` : ''})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[10px] px-1.5 py-0',
                              c.localMileCompanyExists
                                ? c.localMileStatus === 'active'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-rose-50 text-rose-800 border-rose-300'
                                : 'bg-slate-100 text-slate-600 border-slate-300'
                            )}
                          >
                            LM: {c.localMileStatus || (c.localMileCompanyExists ? 'Exists' : 'None')}
                          </Badge>
                          {isSelected && <CheckCircle2 className="h-4 w-4 text-[#095c7b]" />}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          Franchisee: <strong className="text-slate-700 dark:text-slate-300 font-semibold">{c.franchisee || 'Unknown'}</strong>
                        </span>
                        {c.address && <span className="truncate max-w-xs">{c.address}</span>}
                      </div>

                      {c.users.length > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          <Users className="h-3 w-3 text-slate-400" />
                          <span>Logins:</span>
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {c.users.map((u) => u.email).filter(Boolean).join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Transfer Comparison View */}
          {selectedCandidate && (
            <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/50 dark:border-sky-900 dark:bg-sky-950/20 space-y-3">
              <div className="text-xs font-bold text-sky-900 dark:text-sky-200 uppercase tracking-wide flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#095c7b]" />
                Transfer Routing Preview
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {/* Source Column */}
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground">Prior / Source Account</span>
                  <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                    {selectedCandidate.companyName}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Franchisee: <strong>{selectedCandidate.franchisee || 'Brendale'}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Account: #{selectedCandidate.leadId}
                  </div>
                  <div className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-medium mt-1">
                    Trials remaining: {selectedCandidate.trialCreditsBalance ?? 0}
                  </div>
                </div>

                {/* Target Column */}
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-[#095c7b]/30 space-y-1.5">
                  <span className="text-[10px] uppercase font-bold text-[#095c7b]">New / Target Account (Current)</span>
                  <div className="font-bold text-[#095c7b] truncate">
                    {lead.companyName}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Franchisee: <strong>{lead.franchisee || 'Sunshine Coast'}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Account: #{lead.id}
                  </div>
                  <div className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-medium mt-1">
                    Status: Active in LocalMile
                  </div>
                </div>
              </div>

              {/* Transfer Options */}
              <div className="pt-2 border-t border-sky-200 dark:border-sky-900 space-y-2 text-xs">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="carryOverTrial"
                    checked={carryOverTrialBalance}
                    onCheckedChange={(checked) => setCarryOverTrialBalance(Boolean(checked))}
                  />
                  <Label htmlFor="carryOverTrial" className="text-xs font-medium cursor-pointer">
                    Maintain existing trial balance ({selectedCandidate.trialCreditsBalance ?? 0} trials left) to prevent duplicate free trials
                  </Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="transferAddresses"
                    checked={transferAddressBook}
                    onCheckedChange={(checked) => setTransferAddressBook(Boolean(checked))}
                  />
                  <Label htmlFor="transferAddresses" className="text-xs font-medium cursor-pointer">
                    Transfer saved client delivery addresses (Address Book)
                  </Label>
                </div>
              </div>
            </div>
          )}

          {!selectedCandidate && candidates.length === 0 && !isSearching && (
            <Alert className="bg-slate-50 border-slate-200 text-slate-700 text-xs">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <AlertDescription>
                Search for the customer&apos;s old NetSuite account code (e.g. <code>MPJZFYWZ</code>) or prior company name to select it for transfer.
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter className="pt-3 border-t flex items-center justify-between sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="text-xs h-9"
          >
            Cancel
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleTransfer}
            disabled={!selectedCandidate || isSubmitting}
            className="bg-[#095c7b] hover:bg-[#074760] text-white font-semibold text-xs h-9 px-4 flex items-center gap-1.5 shadow-sm"
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5 mr-1" />
            )}
            Complete Relocation Transfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
