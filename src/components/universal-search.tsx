'use client';

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface UniversalSearchProps {
  className?: string;
}

export function UniversalSearch({ className }: UniversalSearchProps) {
  const [expanded, setExpanded] = useState(false);
  const [value, setValue] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const openCommandPalette = (initialQuery?: string) => {
    window.dispatchEvent(
      new CustomEvent('prospectplus:open-search', {
        detail: initialQuery ? { query: initialQuery } : undefined,
      })
    );
  };

  const handleExpand = () => {
    setExpanded(true);
    requestAnimationFrame(() => {
      setTimeout(() => inputRef.current?.focus(), 60);
    });
  };

  const handleCollapse = () => {
    setExpanded(false);
    setValue('');
  };

  useEffect(() => {
    if (!expanded) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        if (!value.trim()) {
          setExpanded(false);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [expanded, value]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    openCommandPalette(value.trim());
    handleCollapse();
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex items-center h-8 rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden',
        expanded
          ? 'w-52 sm:w-64 bg-white/15 md:bg-white/90 border border-white/25 md:border-[#1A3D33]/15 shadow-sm px-2.5'
          : 'w-8 bg-transparent border border-transparent hover:bg-white/10 md:hover:bg-[#1A3D33]/8',
        className
      )}
    >
      {!expanded ? (
        <button
          type="button"
          onClick={handleExpand}
          className="inline-flex items-center justify-center h-8 w-8 rounded-full text-white/80 md:text-[#1A3D33]/80 hover:text-white md:hover:text-[#095c7b] active:scale-[0.95] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
          title="Search leads, accounts, ID... (⌘K)"
          aria-label="Open Search"
          aria-expanded={false}
        >
          <Search className="h-[17px] w-[17px]" strokeWidth={2} aria-hidden="true" />
        </button>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-center gap-2 w-full animate-in fade-in slide-in-from-right-2 duration-200">
          <Search className="h-3.5 w-3.5 text-[#eaf143] md:text-[#095c7b] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                handleCollapse();
              }
            }}
            placeholder="Search leads, accounts, ID..."
            aria-label="Search leads, accounts, or ID"
            className="w-full bg-transparent text-xs text-white md:text-[#1A3D33] placeholder:text-white/60 md:placeholder:text-[#2A4E43]/55 focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={() => {
              openCommandPalette(value.trim());
              handleCollapse();
            }}
            title="Open Full Command Palette (⌘K)"
            className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono bg-black/25 md:bg-slate-100 hover:bg-black/40 md:hover:bg-slate-200 rounded text-white/85 md:text-slate-600 font-semibold border border-white/15 md:border-slate-200 shrink-0 transition-colors"
          >
            <span className="text-[11px]">⌘</span>K
          </button>
          <button
            type="button"
            onClick={handleCollapse}
            aria-label="Close Search"
            className="inline-flex items-center justify-center h-5 w-5 rounded text-white/65 md:text-slate-400 hover:text-white md:hover:text-slate-700 hover:bg-white/10 md:hover:bg-slate-100 shrink-0 transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      )}
    </div>
  );
}
