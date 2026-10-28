'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Lead, SpecialCustomerType, SpecialBillingRole } from '@/lib/types';
import {
  isSpecialCustomer,
  resolveSpecialCustomerInfo,
  getSpecialCustomerPrefix,
} from '@/lib/special-customer-utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ShieldCheck, Mail, ArrowRight, Link2, PlusCircle, ExternalLink, Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canManageSpecialCustomers } from '@/lib/lead-permissions';
import { SpecialCustomerDialog } from './special-customer-dialog';

interface SpecialCustomerBannerProps {
  leadOrCompany: Partial<Lead> & { id: string };
  collectionType?: 'leads' | 'companies';
  onUpdated?: () => void;
}

export function SpecialCustomerBanner({
  leadOrCompany,
  collectionType = 'leads',
  onUpdated,
}: SpecialCustomerBannerProps) {
  const [dialogOpen, setDialogOpen] = useState(false);

  const { userProfile, isSuperAdmin } = useAuth();
  const canManage = canManageSpecialCustomers(userProfile, isSuperAdmin);

  const isSpecial = isSpecialCustomer(leadOrCompany);
  if (!isSpecial) return null;

  const resolved = resolveSpecialCustomerInfo(leadOrCompany);
  const specialType = resolved.type || 'Secure Cash';
  const role = resolved.role || 'End Customer';
  const isParentRole = role === 'Parent Company';

  const linkedId = leadOrCompany.linkedSpecialAccountId ? String(leadOrCompany.linkedSpecialAccountId) : undefined;
  const linkedCol = leadOrCompany.linkedSpecialAccountCollection || (collectionType === 'companies' ? 'companies' : 'leads');
  const linkedName = leadOrCompany.linkedSpecialAccountName;
  const isLinked = Boolean(linkedId);

  const counterpartRoleText = isParentRole ? 'Direct End Customer' : 'Parent Company';
  const counterpartPrefix = isParentRole ? '' : getSpecialCustomerPrefix(specialType);

  const isSecureCash = specialType === 'Secure Cash';

  return (
    <>
      <div
        className={`relative overflow-hidden rounded-xl border p-4 shadow-xs transition-all ${
          isSecureCash
            ? 'bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent border-emerald-500/30'
            : 'bg-gradient-to-r from-indigo-500/10 via-purple-500/5 to-transparent border-indigo-500/30'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Left: Program details & badges */}
          <div className="flex items-start md:items-center gap-3">
            <div
              className={`p-2.5 rounded-lg shrink-0 flex items-center justify-center ${
                isSecureCash
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {isSecureCash ? <ShieldCheck className="w-5 h-5" /> : <Mail className="w-5 h-5" />}
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                  {specialType} Account
                </span>
                <Badge
                  variant="outline"
                  className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                    isParentRole
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                      : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30'
                  }`}
                >
                  {isParentRole ? 'Billed to Parent Company' : 'Billed Directly to Customer'}
                </Badge>

                {isLinked ? (
                  <Badge
                    variant="outline"
                    className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-xs px-2 py-0.5 flex items-center gap-1"
                  >
                    <Link2 className="w-3 h-3" /> Linked
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30 text-xs px-2 py-0.5"
                  >
                    Unlinked Counterpart
                  </Badge>
                )}
              </div>

              <p className="text-xs text-muted-foreground mt-0.5">
                {isParentRole
                  ? `Invoices for this account are billed to ${specialType}. Direct customer services should use the linked end-customer account.`
                  : `Invoices for this account are billed directly to the customer. Contract work for ${specialType} should use the linked parent account.`}
              </p>
            </div>
          </div>

          {/* Right: Link action or counterpart jump button */}
          <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0">
            {isLinked ? (
              <div className="flex items-center gap-2">
                <Button
                  asChild
                  size="sm"
                  variant="default"
                  className={`gap-1.5 shadow-xs font-medium text-xs ${
                    isSecureCash
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  }`}
                >
                  <Link href={`/${linkedCol}/${linkedId}`}>
                    <span>View {counterpartRoleText}:</span>
                    <strong className="underline underline-offset-2">
                      {linkedName || `${counterpartPrefix}${resolved.cleanName}`}
                    </strong>
                    <ArrowRight className="w-3.5 h-3.5 ml-1" />
                  </Link>
                </Button>

                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs text-muted-foreground hover:text-foreground h-8 px-2"
                    onClick={() => setDialogOpen(true)}
                    title="Manage link settings"
                  >
                    Edit Link
                  </Button>
                )}
              </div>
            ) : canManage ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs font-medium border-dashed border-primary/40 hover:border-primary hover:bg-primary/5"
                onClick={() => setDialogOpen(true)}
              >
                <PlusCircle className="w-3.5 h-3.5 text-primary" />
                Create or Link Counterpart
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <SpecialCustomerDialog
        isOpen={dialogOpen}
        onOpenChange={setDialogOpen}
        leadOrCompany={leadOrCompany}
        collectionType={collectionType}
        onUpdated={onUpdated}
      />
    </>
  );
}
