import React from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  className?: string;
  titleClassName?: string;
  descriptionClassName?: string;
  actionsClassName?: string;
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
  titleClassName,
  descriptionClassName,
  actionsClassName,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col lg:flex-row lg:items-end justify-between gap-4 lg:gap-6 pt-1 pb-4 border-b border-[#1A3D33]/10',
        className
      )}
    >
      <div className="min-w-[min(100%,280px)] flex-1">
        {eyebrow && <div className="mb-1.5 flex flex-wrap items-center gap-2">{eyebrow}</div>}
        <h1
          className={cn(
            'text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33] text-balance',
            titleClassName
          )}
        >
          {title}
        </h1>
        {description && (
          <p className={cn('text-sm text-[#2A4E43] mt-1.5 max-w-2xl leading-relaxed', descriptionClassName)}>
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className={cn('flex flex-wrap items-center gap-2 lg:justify-end', actionsClassName)}>
          {actions}
        </div>
      )}
    </header>
  );
}
