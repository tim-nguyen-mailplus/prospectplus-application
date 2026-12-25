'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X, Building2, User, Ticket, Package, FileText, History, ArrowRight, CornerDownLeft, Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { getScopedRecentSearchKey, matchesFranchiseeScope } from '@/lib/search/search-utils';

interface SearchResultItem {
  id: string;
  type: 'lead' | 'company' | 'ticket' | 'package' | 'invoice';
  title: string;
  subtitle: string;
  badge?: string;
  badgeColor?: string;
  url: string;
  franchisee?: string;
  franchiseeId?: string;
}

function getInvoiceBadgeClasses(status?: string | null): string {
  const s = String(status || '').toLowerCase();
  if (s === 'paid') return 'bg-[#e4f2e6] text-[#2f7d4f]';
  if (s === 'open' || s === 'unpaid' || s === 'overdue') return 'bg-amber-100 text-amber-900';
  if (s === 'partial' || s === 'partially paid') return 'bg-cyan-100 text-cyan-800';
  if (s === 'credited' || s === 'credit') return 'bg-purple-100 text-purple-800';
  if (s === 'voided' || s === 'void') return 'bg-slate-200 text-slate-600';
  return 'bg-emerald-100 text-emerald-800';
}

function normalizeDisplayStatus(rawStatus: unknown, isCompany: boolean): string {
  if (typeof rawStatus === 'string' && rawStatus.trim()) {
    const trimmed = rawStatus.trim();
    const upper = trimmed.toUpperCase();
    if (
      trimmed === 'SUSPECT-Unqualified' ||
      trimmed === 'SUSPECT - Unqualified' ||
      upper === 'SUSPECT-UNQUALIFIED' ||
      upper === 'SUSPECT - UNQUALIFIED'
    ) {
      return 'New';
    }
    if (
      trimmed === 'Cancellation Requested' ||
      trimmed === 'Service Change Requested' ||
      trimmed === 'Cancellation Pending' ||
      trimmed === 'Won'
    ) {
      return 'Signed';
    }
    return trimmed;
  }
  return isCompany ? 'Signed' : 'New';
}

function getStatusBadgeClasses(status: string): string {
  const map: Record<string, string> = {
    New: 'bg-blue-100 text-blue-800',
    'Hot Leads': 'bg-rose-100 text-rose-800',
    'Hot Lead': 'bg-rose-100 text-rose-800',
    'Priority Lead': 'bg-rose-100 text-rose-800',
    'Priority Field Lead': 'bg-rose-100 text-rose-800',
    'High Touch': 'bg-rose-100 text-rose-800',
    'Trialing ShipMate': 'bg-cyan-100 text-cyan-800',
    'Trialing LocalMile': 'bg-cyan-100 text-cyan-800',
    'Free Trial': 'bg-cyan-100 text-cyan-800',
    'Quote Sent': 'bg-cyan-100 text-cyan-800',
    'Quote Accepted': 'bg-teal-100 text-teal-800',
    Qualified: 'bg-cyan-100 text-cyan-800',
    'Pre Qualified': 'bg-cyan-100 text-cyan-800',
    'In Progress': 'bg-cyan-100 text-cyan-800',
    Contacted: 'bg-cyan-100 text-cyan-800',
    Connected: 'bg-cyan-100 text-cyan-800',
    'Prospect Opportunity': 'bg-cyan-100 text-cyan-800',
    'Customer Opportunity': 'bg-cyan-100 text-cyan-800',
    'In Qualification': 'bg-cyan-100 text-cyan-800',
    'LocalMile Pending': 'bg-cyan-100 text-cyan-800',
    'LocalMile Opportunity': 'bg-cyan-100 text-cyan-800',
    'LPO Opportunity': 'bg-sky-100 text-sky-800',
    Won: 'bg-[#e4f2e6] text-[#2f7d4f]',
    Signed: 'bg-[#e4f2e6] text-[#2f7d4f]',
    'Signed Customer': 'bg-[#e4f2e6] text-[#2f7d4f]',
    Customer: 'bg-[#e4f2e6] text-[#2f7d4f]',
    'Address Confirmed': 'bg-[#e4f2e6] text-[#2f7d4f]',
    'No Answer': 'bg-[#fef3c7] text-[#92400e]',
    'No Response': 'bg-[#fef3c7] text-[#92400e]',
    Reschedule: 'bg-[#fef3c7] text-[#92400e]',
    'Future Follow-up': 'bg-[#fef3c7] text-[#92400e]',
    'Address Check': 'bg-[#fef3c7] text-[#92400e]',
    'LocalMile Trial Stopped': 'bg-amber-100 text-amber-900',
    'ShipMate Trial Stopped': 'bg-amber-100 text-amber-900',
    Lost: 'bg-red-100 text-red-800',
    'Lost Customer': 'bg-red-100 text-red-800',
    Unqualified: 'bg-red-100 text-red-800',
    'Email Brush Off': 'bg-red-100 text-red-800',
    'LPO Review': 'bg-red-100 text-red-800',
  };
  return map[status] || 'bg-slate-100 text-slate-700';
}

export function CommandPalette() {
  const router = useRouter();
  const { user, userProfile } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<SearchResultItem[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const recentSearchesKey = getScopedRecentSearchKey('prospectplus_recent_searches', user, userProfile);

  // Load recent searches from localStorage scoped to the current user, role, and franchisee
  useEffect(() => {
    if (!recentSearchesKey) {
      setRecentSearches([]);
      return;
    }
    try {
      const saved = localStorage.getItem(recentSearchesKey);
      if (saved) {
        const parsed: SearchResultItem[] = JSON.parse(saved);
        const filtered = Array.isArray(parsed)
          ? parsed.filter((item) => matchesFranchiseeScope(item, userProfile))
          : [];
        setRecentSearches(filtered);
      } else {
        setRecentSearches([]);
      }
    } catch (e) {
      console.error('Failed to load recent searches:', e);
      setRecentSearches([]);
    }
  }, [recentSearchesKey, userProfile]);

  // Keyboard shortcut listener (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    const handleOpenSearch = (e: Event) => {
      const customEvent = e as CustomEvent<{ query?: string }>;
      if (customEvent.detail?.query !== undefined) {
        setQuery(customEvent.detail.query);
      }
      setIsOpen(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('prospectplus:open-search', handleOpenSearch);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('prospectplus:open-search', handleOpenSearch);
    };
  }, [isOpen]);

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
      setResults([]);
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Debounce query
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(handler);
  }, [query]);

  // Fetch search results
  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const controller = new AbortController();

    const fetchSearch = async () => {
      try {
        let headers: HeadersInit = {};
        if (user) {
          const idToken = await user.getIdToken();
          headers['Authorization'] = `Bearer ${idToken}`;
          if (userProfile?.activeRole) {
            headers['X-Active-Role'] = userProfile.activeRole;
          }
        }

        const res = await fetch(`/api/account-lookup?q=${encodeURIComponent(trimmed)}&type=all`, {
          signal: controller.signal,
          headers,
        });

        if (!res.ok) throw new Error('Search failed');

        const data = await res.json();
        const items: SearchResultItem[] = [];

        // Add matched Invoices first so searching an invoice number opens the invoice page directly
        (data.invoices || []).slice(0, 6).forEach((inv: any) => {
          const amountPart =
            inv.totalAmount != null && Number.isFinite(Number(inv.totalAmount))
              ? ` · $${Number(inv.totalAmount).toFixed(2)}`
              : '';
          const datePart = inv.invoiceDate ? ` · ${inv.invoiceDate}` : '';
          const franchiseePart = inv.franchisee ? ` · ${inv.franchisee}` : '';
          items.push({
            id: `invoice-${inv.companyId}-${inv.id}`,
            type: 'invoice',
            title: `Invoice #${inv.invoiceNumber}`,
            subtitle: `${inv.companyName}${datePart}${amountPart}${franchiseePart}`,
            badge: inv.status || 'Invoice',
            badgeColor: getInvoiceBadgeClasses(inv.status),
            url: inv.url || `/companies/${inv.companyId}/invoices/${encodeURIComponent(inv.id)}`,
            franchisee: inv.franchisee || '',
            franchiseeId: inv.franchiseeId || '',
          });
        });

        const seenIds = new Set<string>();
        const companyIdsSet = new Set<string>();
        const combinedAccounts: any[] = [];

        // Extract matched sites from groups first (omit unmatched sibling sites in Command Palette)
        (data.groups || []).forEach((group: any) => {
          const allSites = group.sites || [];
          const matchedOnly = allSites.filter((s: any) => s.isMatched);
          const sitesToInclude = matchedOnly.length > 0 ? matchedOnly : allSites;
          sitesToInclude.forEach((site: any) => {
            const key = `${site.type}-${site.id}`;
            if (!seenIds.has(key)) {
              seenIds.add(key);
              combinedAccounts.push({
                ...site,
                groupName: group.name,
              });
            }
          });
        });

        // Add individual accounts
        (data.individuals || []).forEach((item: any) => {
          const key = `${item.type}-${item.id}`;
          if (!seenIds.has(key)) {
            seenIds.add(key);
            combinedAccounts.push(item);
          }
        });

        // Sort combined accounts by match status and relevance score descending
        combinedAccounts.sort((a: any, b: any) => {
          if (Boolean(a.isDirectIdMatch) !== Boolean(b.isDirectIdMatch)) return a.isDirectIdMatch ? -1 : 1;
          if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
          return 0;
        });

        combinedAccounts.forEach((item: any) => {
          if (item.type === 'company') {
            if (item.id) companyIdsSet.add(String(item.id).toLowerCase());
            if (item.prospectPlusId) companyIdsSet.add(String(item.prospectPlusId).toLowerCase());
            if (item.entityId) companyIdsSet.add(String(item.entityId).toLowerCase());
          }
        });

        // Add Companies / Leads (omit duplicate leads if company exists with same ID)
        combinedAccounts
          .filter((item: any) => {
            if (item.type === 'lead') {
              const leadId = String(item.id || '').toLowerCase();
              const prospectPlusId = String(item.prospectPlusId || '').toLowerCase();
              const entityId = String(item.entityId || '').toLowerCase();
              if (
                (leadId && companyIdsSet.has(leadId)) ||
                (prospectPlusId && companyIdsSet.has(prospectPlusId)) ||
                (entityId && companyIdsSet.has(entityId))
              ) {
                return false;
              }
            }
            return true;
          })
          .slice(0, 10)
          .forEach((item: any) => {
            const isCompany = item.type === 'company';
            const displayStatus = normalizeDisplayStatus(item.customerStatus || item.status, isCompany);
            const groupTag = item.groupName ? ` · Group: ${item.groupName}` : '';
            const callTag = item.matchedCallId ? ` · 📞 Call #${item.matchedCallId}` : '';
            const invoiceTag = item.matchedInvoiceNumber ? ` · Invoice #${item.matchedInvoiceNumber}` : '';
            items.push({
              id: `${item.type}-${item.id}`,
              type: item.type,
              title: item.companyName,
              subtitle: `${item.prospectPlusId ? `ID: ${item.prospectPlusId} · ` : ''}${item.franchisee || 'Unassigned'} · ${item.accountManagerAssigned || 'Unassigned'}${groupTag}${invoiceTag}${callTag}`,
              badge: displayStatus,
              badgeColor: getStatusBadgeClasses(displayStatus),
              url: isCompany ? `/companies/${item.id}` : `/leads/${item.id}`,
              franchisee: item.franchisee || item.franchiseeName || '',
              franchiseeId: item.franchisee_id || item.franchiseeId || item.franchiseeInternalId || '',
            });
          });

        // Add Tickets
        (data.tickets || []).slice(0, 4).forEach((ticket: any) => {
          items.push({
            id: `ticket-${ticket.id}`,
            type: 'ticket',
            title: `Ticket #${ticket.ticketNumber || ticket.id}: ${ticket.companyName}`,
            subtitle: `${ticket.enquiryType} · Priority: ${ticket.priority}`,
            badge: ticket.status || 'Ticket',
            badgeColor: 'bg-[#e0f2fe] text-[#0369a1]',
            url: `/app-tickets`,
            franchisee: ticket.franchisee || '',
            franchiseeId: ticket.franchiseeId || '',
          });
        });

        setResults(items);
        setSelectedIndex(0);
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Command Palette search error:', err);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchSearch();

    return () => controller.abort();
  }, [debouncedQuery, user]);

  // Handle item selection & navigate
  const handleSelect = (item: SearchResultItem) => {
    // Save to recent searches (scoped by user, role, and franchisee)
    const updated = [item, ...recentSearches.filter((r) => r.id !== item.id)]
      .filter((r) => matchesFranchiseeScope(r, userProfile))
      .slice(0, 5);
    setRecentSearches(updated);
    if (recentSearchesKey) {
      try {
        localStorage.setItem(recentSearchesKey, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save recent search:', e);
      }
    }

    setIsOpen(false);
    window.open(item.url, '_blank', 'noopener,noreferrer');
  };

  // Keyboard navigation within list
  const activeList = results.length > 0 ? results : recentSearches;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (activeList.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % activeList.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + activeList.length) % activeList.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeList[selectedIndex]) {
        handleSelect(activeList[selectedIndex]);
      }
    }
  };

  const isPending = loading || (query.trim().length >= 2 && query.trim() !== debouncedQuery.trim());

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-slate-900/40 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setIsOpen(false);
        }
      }}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[80vh]"
        onKeyDown={handleKeyDown}
      >
        {/* Search Bar Input */}
        <div className="flex items-center px-4 py-3.5 border-b border-slate-100 bg-white gap-3">
          <Search className="h-5 w-5 text-[#095c7b] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            className="flex-1 text-base text-slate-800 placeholder-slate-400 bg-transparent outline-none border-none focus:outline-none focus:ring-0"
            placeholder="Search company, ID, invoice #, Call ID, email (@domain.com), address, ticket..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <span className="hidden sm:inline-block text-xs font-medium text-slate-400 border border-slate-200 px-1.5 py-0.5 rounded bg-slate-50">
            ESC
          </span>
        </div>

        {/* Search Results / Recent List */}
        <div className="flex-1 overflow-y-auto p-2 divide-y divide-slate-100">
          {isPending && (
            <div className="p-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <div className="w-4 h-4 border-2 border-[#095c7b] border-t-transparent rounded-full animate-spin" />
              Searching accounts, invoices & tickets...
            </div>
          )}

          {!isPending && results.length > 0 && (
            <div className="py-1">
              <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Matching Results
              </div>
              {results.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelect(item)}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#f0f7f9] text-[#095c7b]' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.type === 'company' && <Building2 className="h-5 w-5 text-[#095c7b] shrink-0" />}
                      {item.type === 'lead' && <User className="h-5 w-5 text-amber-600 shrink-0" />}
                      {item.type === 'ticket' && <Ticket className="h-5 w-5 text-sky-600 shrink-0" />}
                      {item.type === 'invoice' && <FileText className="h-5 w-5 text-emerald-600 shrink-0" />}
                      <div className="truncate">
                        <div className="text-sm font-medium truncate">{item.title}</div>
                        <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge && (
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${item.badgeColor}`}>
                          {item.badge}
                        </span>
                      )}
                      {isSelected && <CornerDownLeft className="h-4 w-4 text-[#095c7b]" />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!isPending && query.trim().length >= 2 && results.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">
              No matching accounts or tickets found for <span className="font-semibold">"{query}"</span>.
            </div>
          )}

          {!isPending && query.trim().length < 2 && recentSearches.length > 0 && (
            <div className="py-1">
              <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" /> Recent Searches
              </div>
              {recentSearches.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelect(item)}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#f0f7f9] text-[#095c7b]' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {item.type === 'invoice' ? (
                        <FileText className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : item.type === 'ticket' ? (
                        <Ticket className="h-4 w-4 text-sky-600 shrink-0" />
                      ) : (
                        <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <div className="truncate">
                        <div className="text-sm font-medium truncate">{item.title}</div>
                        <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-300" />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-600">
                ↑↓
              </kbd>{' '}
              Navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-600">
                ↵
              </kbd>{' '}
              Select
            </span>
          </div>
          <button
            onClick={() => {
              setIsOpen(false);
              router.push('/account-lookup');
            }}
            className="text-[#095c7b] hover:underline font-medium flex items-center gap-1"
          >
            <Sparkles className="h-3.5 w-3.5" /> Full Universal Lookup
          </button>
        </div>
      </div>
    </div>
  );
}
