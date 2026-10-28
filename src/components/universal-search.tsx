'use client';

import { Search } from 'lucide-react';

export function UniversalSearch() {
  const triggerPalette = () => {
    // Dispatch Cmd+K event to open CommandPalette modal
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      bubbles: true,
    });
    window.dispatchEvent(event);
  };

  return (
    <>
      {/* Desktop Searchbar Pill */}
      <button
        type="button"
        onClick={triggerPalette}
        className="hidden md:inline-flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/80 hover:text-white border border-white/20 text-xs font-medium transition-all shadow-2xs w-44 lg:w-60 xl:w-72 group"
        title="Universal Lookup (Cmd + K)"
      >
        <div className="flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 text-[#EAF044] shrink-0" />
          <span className="truncate text-white/70 group-hover:text-white">Search leads, accounts, ID...</span>
        </div>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono bg-white/15 rounded text-white/90 font-semibold border border-white/20 shrink-0">
          <span className="text-[11px]">⌘</span>K
        </kbd>
      </button>

      {/* Mobile Icon Button */}
      <button
        type="button"
        onClick={triggerPalette}
        className="md:hidden inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring hover:bg-accent hover:text-accent-foreground h-9 w-9 text-sidebar-accent hover:text-sidebar-hover-foreground relative group"
        title="Universal Lookup (Cmd + K)"
      >
        <Search className="h-5 w-5" strokeWidth={2.5} />
        <span className="sr-only">Universal Lookup</span>
      </button>
    </>
  );
}
