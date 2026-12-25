'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { getUserColor, getUserInitials } from '@/lib/user-colors';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface UserBadgeProps {
  name?: string | null;
  email?: string | null;
  customColor?: string | null;
  variant?: 'avatar' | 'pill' | 'compact';
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Renders a user's deterministic avatar, compact first-name chip (with click/focus
 * full-name disclosure), or soft-tinted full-name pill using `@/lib/user-colors`.
 */
export function UserBadge({
  name,
  email,
  customColor,
  variant = 'pill',
  size = 'sm',
  className,
}: UserBadgeProps) {
  const displayName = (name || email || 'Unassigned').trim();
  const isUnassigned = !name && !email || displayName.toLowerCase() === 'unassigned';

  if (isUnassigned) {
    return (
      <span className={cn('text-xs text-muted-foreground', className)}>
        Unassigned
      </span>
    );
  }

  const colors = getUserColor(name, email, customColor);
  const initials = getUserInitials(name, email);

  if (variant === 'avatar') {
    return (
      <span
        style={{ backgroundColor: colors.bg, color: colors.text }}
        title={displayName}
        className={cn(
          'inline-flex items-center justify-center rounded-full font-bold shrink-0 shadow-2xs',
          size === 'sm' ? 'h-6 w-6 text-[10px]' : 'h-8 w-8 text-xs',
          className
        )}
      >
        {initials}
      </span>
    );
  }

  if (variant === 'compact') {
    const firstName = displayName.split(/\s+/)[0] || displayName;
    const isTruncated = firstName !== displayName;

    const chip = (
      <span
        style={{
          backgroundColor: colors.softBg,
          color: colors.softText,
          borderColor: colors.border,
        }}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap pl-1 pr-2 py-0.5 text-xs',
          isTruncated && 'cursor-pointer hover:brightness-95 transition-[filter]',
          className
        )}
      >
        <span
          style={{ backgroundColor: colors.bg, color: colors.text }}
          className="inline-flex items-center justify-center rounded-full font-bold shrink-0 h-4 w-4 text-[9px]"
        >
          {initials}
        </span>
        <span>{firstName}</span>
      </span>
    );

    if (!isTruncated) return chip;

    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={displayName}
            aria-label={`View full name: ${displayName}`}
            className="inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
          >
            {chip}
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-auto px-2.5 py-1.5 text-xs font-semibold text-slate-900">
          {displayName}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <span
      style={{
        backgroundColor: colors.softBg,
        color: colors.softText,
        borderColor: colors.border,
      }}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium max-w-full',
        size === 'sm' ? 'pl-1 pr-2 py-0.5 text-xs' : 'pl-1.5 pr-2.5 py-0.5 text-xs',
        className
      )}
    >
      <span
        style={{ backgroundColor: colors.bg, color: colors.text }}
        className={cn(
          'inline-flex items-center justify-center rounded-full font-bold shrink-0',
          size === 'sm' ? 'h-4 w-4 text-[9px]' : 'h-5 w-5 text-[10px]'
        )}
      >
        {initials}
      </span>
      <span className="truncate">{displayName}</span>
    </span>
  );
}
