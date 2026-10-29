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
        className="hidden md:inline-flex items-center justify-between gap-3 px-3 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-white/85 hover:text-white border border-white/15 hover:border-white/25 text-xs font-medium transition-all shadow-2xs w-44 lg:w-60 xl:w-72 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eaf143]"
        title="Universal Lookup (Cmd + K)"
      >
        <div className="flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 text-[#EAF044] shrink-0 transition-transform group-hover:scale-105" aria-hidden="true" />
          <span className="truncate text-white/75 group-hover:text-white transition-colors">Search leads, accounts, ID...</span>
        </div>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono bg-black/20 rounded-md text-white/90 font-semibold border border-white/15 shrink-0">
          <span className="text-[11px]">⌘</span>K
        </kbd>
      </button>

      {/* Mobile Icon Button */}
      <button
        type="button"
        onClick={triggerPalette}
        className="md:hidden inline-flex items-center justify-center rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eaf143] hover:bg-white/10 h-9 w-9 text-white/85 hover:text-white relative group"
        title="Universal Lookup (Cmd + K)"
      >
        <Search className="h-[18px] w-[18px] text-[#eaf143]" strokeWidth={2} aria-hidden="true" />
        <span className="sr-only">Universal Lookup</span>
      </button>
    </>
  );
}
