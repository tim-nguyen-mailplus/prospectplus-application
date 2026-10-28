'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Lead, SpecialCustomerType, SpecialBillingRole } from '@/lib/types';
import {
  SPECIAL_CUSTOMER_TYPES,
  SPECIAL_BILLING_ROLES,
  cleanSpecialCustomerName,
  formatSpecialCustomerName,
  getSpecialCustomerPrefix,
  resolveSpecialCustomerInfo,
} from '@/lib/special-customer-utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { canManageSpecialCustomers } from '@/lib/lead-permissions';
import { collection, query, where, getDocs, limit } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Loader2, PlusCircle, Link2, ShieldCheck, Mail, Unlink, CheckCircle2, ArrowRight } from 'lucide-react';

interface SpecialCustomerDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  leadOrCompany: Partial<Lead> & { id: string };
  collectionType?: 'leads' | 'companies';
  onUpdated?: () => void;
}

export function SpecialCustomerDialog({
  isOpen,
  onOpenChange,
  leadOrCompany,
  collectionType = 'leads',
  onUpdated,
}: SpecialCustomerDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const canManage = canManageSpecialCustomers(userProfile, isSuperAdmin);

  const resolved = resolveSpecialCustomerInfo(leadOrCompany);
  const [selectedType, setSelectedType] = useState<SpecialCustomerType>(
    resolved.type || 'Secure Cash'
  );

  // Counterpart creation states
  const [isCreatingCounterpart, setIsCreatingCounterpart] = useState(false);
  const cleanName = cleanSpecialCustomerName(leadOrCompany.companyName);
  const currentRole = resolved.role || 'End Customer';
  const targetCounterpartRole: SpecialBillingRole =
    currentRole === 'Parent Company' ? 'End Customer' : 'Parent Company';

  const previewCounterpartName = formatSpecialCustomerName(
    cleanName,
    selectedType,
    targetCounterpartRole
  );

  // Manual linking states
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{ id: string; name: string; collection: 'leads' | 'companies' }>>([]);
  const [selectedTarget, setSelectedTarget] = useState<{ id: string; name: string; collection: 'leads' | 'companies' } | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedType(resolved.type || 'Secure Cash');
      setSearchQuery('');
      setSearchResults([]);
      setSelectedTarget(null);
    }
  }, [isOpen, leadOrCompany]);

  // Handler: Search for existing accounts to link
  const handleSearch = async () => {
    const qTerm = searchQuery.trim().toLowerCase();
    if (qTerm.length < 2) {
      toast({ variant: 'destructive', title: 'Search Query Too Short', description: 'Enter at least 2 characters.' });
      return;
    }

    setIsSearching(true);
    try {
      const results: Array<{ id: string; name: string; collection: 'leads' | 'companies' }> = [];

      // Query leads
      const leadsSnap = await getDocs(
        query(collection(firestore, 'leads'), limit(150))
      );
      leadsSnap.forEach(d => {
        if (d.id === leadOrCompany.id) return;
        const cName = d.data().companyName || '';
        if (cName.toLowerCase().includes(qTerm)) {
          results.push({ id: d.id, name: cName, collection: 'leads' });
        }
      });

      // Query companies
      const compSnap = await getDocs(
        query(collection(firestore, 'companies'), limit(150))
      );
      compSnap.forEach(d => {
        if (d.id === leadOrCompany.id) return;
        const cName = d.data().companyName || '';
        if (cName.toLowerCase().includes(qTerm)) {
          results.push({ id: d.id, name: cName, collection: 'companies' });
        }
      });

      setSearchResults(results.slice(0, 15));
    } catch (e) {
      console.error('Search error:', e);
      toast({ variant: 'destructive', title: 'Search Error', description: 'Failed to search accounts.' });
    } finally {
      setIsSearching(false);
    }
  };

  // Handler: Create new counterpart in NetSuite
  const handleCreateCounterpart = async () => {
    setIsCreatingCounterpart(true);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await fetch('/api/leads/create-special-customer-pair', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          creationMode: 'counterpart',
          specialCustomerType: selectedType,
          companyName: cleanName,
          customerPhone: leadOrCompany.customerPhone,
          customerServiceEmail: leadOrCompany.customerServiceEmail,
          websiteUrl: leadOrCompany.websiteUrl,
          abn: leadOrCompany.abn,
          industryCategory: leadOrCompany.industryCategory,
          address: leadOrCompany.address,
          franchisee: leadOrCompany.franchisee,
          franchiseeInternalId: (leadOrCompany as any).franchisee_id || (leadOrCompany as any).franchiseeInternalId,
          franchiseeName: (leadOrCompany as any).franchiseeName || leadOrCompany.franchisee,
          existingId: leadOrCompany.id,
          existingCollection: collectionType,
          requestorName: userProfile?.displayName || userProfile?.email || 'User',
          requestorEmail: userProfile?.email,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create counterpart lead.');
      }

      toast({
        title: 'Counterpart Lead Created!',
        description: `Successfully created "${data.counterpartName}" in NetSuite and linked both accounts.`,
      });

      onOpenChange(false);
      if (onUpdated) onUpdated();

      // Offer prompt or redirect
      if (data.newLeadId) {
        router.push(`/leads/${data.newLeadId}`);
      }
    } catch (err: any) {
      console.error('Error creating counterpart:', err);
      toast({
        variant: 'destructive',
        title: 'Creation Failed',
        description: err.message || 'Could not create counterpart lead.',
      });
    } finally {
      setIsCreatingCounterpart(false);
    }
  };

  // Handler: Link to an existing account
  const handleLinkExisting = async () => {
    if (!selectedTarget) {
      toast({ variant: 'destructive', title: 'No Account Selected', description: 'Please select an account from the search results.' });
      return;
    }

    setIsLinking(true);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await fetch('/api/leads/create-special-customer-pair', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          creationMode: 'link_existing',
          specialCustomerType: selectedType,
          existingId: leadOrCompany.id,
          existingCollection: collectionType,
          targetId: selectedTarget.id,
          targetCollection: selectedTarget.collection,
          requestorName: userProfile?.displayName || userProfile?.email || 'User',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to link accounts.');
      }

      toast({
        title: 'Accounts Linked',
        description: `Linked successfully with "${selectedTarget.name}".`,
      });

      onOpenChange(false);
      if (onUpdated) onUpdated();
    } catch (err: any) {
      console.error('Error linking accounts:', err);
      toast({
        variant: 'destructive',
        title: 'Linking Failed',
        description: err.message || 'Could not link accounts.',
      });
    } finally {
      setIsLinking(false);
    }
  };

  if (!canManage) {
    return null;
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            Manage Special Customer Link
          </DialogTitle>
          <DialogDescription>
            Configure the link between the Parent-Billed account (e.g. Secure Cash) and the Direct End-Customer account.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Program Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Special Customer Program</Label>
            <Select value={selectedType} onValueChange={(val: any) => setSelectedType(val)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPECIAL_CUSTOMER_TYPES.map(type => (
                  <SelectItem key={type} value={type}>
                    {type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Current Account Details Box */}
          <div className="rounded-lg border bg-muted/30 p-3 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Current Account:</span>
              <span className="font-semibold text-foreground">{leadOrCompany.companyName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Current Billing Role:</span>
              <span className="font-medium text-foreground">{currentRole}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Link Status:</span>
              <span className={leadOrCompany.linkedSpecialAccountId ? 'text-emerald-600 font-medium' : 'text-amber-600 font-medium'}>
                {leadOrCompany.linkedSpecialAccountId ? `Linked to ${leadOrCompany.linkedSpecialAccountName || leadOrCompany.linkedSpecialAccountId}` : 'Not linked'}
              </span>
            </div>
          </div>

          <Tabs defaultValue="create" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="create" className="text-xs">
                Create NetSuite Counterpart
              </TabsTrigger>
              <TabsTrigger value="link" className="text-xs">
                Link Existing Account
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: CREATE COUNTERPART IN NETSUITE */}
            <TabsContent value="create" className="space-y-3 pt-3">
              <div className="rounded-lg border border-dashed p-3 space-y-2 text-xs bg-card">
                <p className="font-medium text-foreground">
                  ProspectPlus will create the corresponding {targetCounterpartRole} lead in NetSuite and automatically link them:
                </p>
                <div className="p-2 bg-muted rounded font-mono text-xs">
                  New Lead Name: <strong className="text-primary">{previewCounterpartName}</strong>
                </div>
                <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                  <li>Copies address, contact, and franchisee from current account</li>
                  <li>Calls NetSuite API (Suitelet 2194) to assign NetSuite ID</li>
                  <li>Cross-links both accounts bi-directionally in ProspectPlus</li>
                </ul>
              </div>

              <Button
                className="w-full gap-2 mt-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={handleCreateCounterpart}
                disabled={isCreatingCounterpart}
              >
                {isCreatingCounterpart ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating in NetSuite & Linking...
                  </>
                ) : (
                  <>
                    <PlusCircle className="w-4 h-4" />
                    Create "{previewCounterpartName}" in NetSuite
                  </>
                )}
              </Button>
            </TabsContent>

            {/* TAB 2: LINK TO EXISTING ACCOUNT */}
            <TabsContent value="link" className="space-y-3 pt-3">
              <div className="flex gap-2">
                <Input
                  placeholder="Search existing lead or company name..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                  className="text-xs"
                />
                <Button size="sm" onClick={handleSearch} disabled={isSearching} className="text-xs">
                  {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
                </Button>
              </div>

              {searchResults.length > 0 && (
                <div className="border rounded-lg max-h-48 overflow-y-auto divide-y text-xs">
                  {searchResults.map(item => (
                    <div
                      key={`${item.collection}_${item.id}`}
                      onClick={() => setSelectedTarget(item)}
                      className={`p-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                        selectedTarget?.id === item.id ? 'bg-primary/10 border-l-4 border-primary' : 'hover:bg-muted/50'
                      }`}
                    >
                      <div>
                        <span className="font-medium text-foreground">{item.name}</span>
                        <span className="text-[10px] text-muted-foreground ml-2 capitalize">
                          ({item.collection === 'companies' ? 'Signed Customer' : 'Lead'} · ID: {item.id})
                        </span>
                      </div>
                      {selectedTarget?.id === item.id && (
                        <CheckCircle2 className="w-4 h-4 text-primary" />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {searchResults.length === 0 && !isSearching && searchQuery.length >= 2 && (
                <p className="text-xs text-muted-foreground text-center py-2">
                  No accounts found matching "{searchQuery}".
                </p>
              )}

              <Button
                className="w-full gap-2 mt-2"
                onClick={handleLinkExisting}
                disabled={!selectedTarget || isLinking}
              >
                {isLinking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Linking Accounts...
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    Link to Selected Account
                  </>
                )}
              </Button>
            </TabsContent>
          </Tabs>
        </div>

        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
