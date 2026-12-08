'use client';

import React from 'react';
import { Globe, Lock, ShieldCheck, Users, AlertTriangle } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import type {
  AudienceRoleOption,
  AudienceUserOption,
  AudienceVisibility,
  ReportAudience,
} from '@/lib/report-builder-types';

interface AudienceSharingTabProps {
  collectionLabel: string;
  audience: ReportAudience;
  onChange: (next: ReportAudience) => void;
  roleOptions: AudienceRoleOption[];
  userOptions: AudienceUserOption[];
  loadingAudience?: boolean;
  disabled?: boolean;
}

export function AudienceSharingTab({
  collectionLabel,
  audience,
  onChange,
  roleOptions,
  userOptions,
  loadingAudience = false,
  disabled = false,
}: AudienceSharingTabProps) {
  const eligibleRoles = roleOptions.filter((r) => r.hasCollectionAccess);
  const ineligibleRoles = roleOptions.filter((r) => !r.hasCollectionAccess);

  const eligibleUsers = userOptions.filter((u) => u.hasCollectionAccess);
  const ineligibleUsersCount = userOptions.filter((u) => !u.hasCollectionAccess).length;

  const setVisibility = (visibility: AudienceVisibility) => {
    onChange({ ...audience, visibility });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-start gap-2.5">
        <ShieldCheck className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" />
        <div className="text-xs text-emerald-900 leading-relaxed">
          <strong>Collection Access Enforcement:</strong> Reports based on{' '}
          <strong>{collectionLabel}</strong> can only be shared with users and roles that already
          hold permission to view <strong>{collectionLabel}</strong>. Ineligible roles and users
          are automatically excluded from selection.
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-semibold text-slate-700">Report Visibility</Label>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              value: 'private' as const,
              title: 'Private (Only Me)',
              desc: 'Only you and system admins can view or run this report.',
              icon: Lock,
            },
            {
              value: 'shared' as const,
              title: 'Shared with Selected',
              desc: 'Share with specific eligible roles and users.',
              icon: Users,
            },
            {
              value: 'public' as const,
              title: 'All Eligible Users',
              desc: `Anyone with access to ${collectionLabel} can view and run.`,
              icon: Globe,
            },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = audience.visibility === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => setVisibility(opt.value)}
                className={`text-left rounded-lg border p-3.5 transition-colors ${
                  active
                    ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#095c7b]' : 'text-slate-500'}`}
                  />
                  <span className="text-sm font-semibold text-slate-900">{opt.title}</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {audience.visibility === 'shared' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Share with Eligible Roles ({eligibleRoles.length} eligible)
            </Label>
            <MultiSelectCombobox
              options={eligibleRoles.map((r) => ({
                value: r.role,
                label: r.role,
                sublabel: 'Eligible',
              }))}
              selected={audience.roles || []}
              onSelectedChange={(roles) => onChange({ ...audience, roles })}
              placeholder={loadingAudience ? 'Loading roles...' : 'Select roles...'}
              searchPlaceholder="Search roles..."
              emptyMessage="No eligible roles found."
              sortAlphabetically
              showBulkActions
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Share with Eligible Users ({eligibleUsers.length} eligible)
            </Label>
            <MultiSelectCombobox
              options={eligibleUsers.map((u) => ({
                value: u.uid,
                label: u.displayName,
                sublabel: u.email || u.roles.join(', '),
              }))}
              selected={audience.userIds || []}
              onSelectedChange={(userIds) => onChange({ ...audience, userIds })}
              placeholder={loadingAudience ? 'Loading users...' : 'Select users...'}
              searchPlaceholder="Search users by name or email..."
              emptyMessage="No eligible users found."
              sortAlphabetically
              showBulkActions
            />
          </div>
        </div>
      )}

      {(ineligibleRoles.length > 0 || ineligibleUsersCount > 0) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
          <div>
            <strong>Excluded due to missing collection access:</strong>{' '}
            {ineligibleRoles.length > 0 && (
              <span>
                Roles: {ineligibleRoles.map((r) => r.role).join(', ')}.{' '}
              </span>
            )}
            {ineligibleUsersCount > 0 && (
              <span>{ineligibleUsersCount} user(s) without {collectionLabel} access.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
