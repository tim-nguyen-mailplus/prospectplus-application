'use client';

import React, { Suspense, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { 
  Search, 
  X, 
  Star, 
  FileText, 
  User, 
  HelpCircle, 
  ArrowRight, 
  Package, 
  PlusCircle, 
  History, 
  Phone,
  Sparkles,
  MapPin,
  Building,
  CheckCircle2,
  Clock,
  Trash2,
  ArrowUpRight,
  ShieldCheck,
  Tag,
  Info,
  CornerDownLeft,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { useOnboarding } from '@/components/onboarding/onboarding-provider';
import { useAuth } from '@/hooks/use-auth';
import { getScopedRecentSearchKey } from '@/lib/search/search-utils';
import { useTimeOfDayGreeting } from '@/components/overview/overview-primitives';
import { PageHeader } from '@/components/ui/page-header';

interface Site {
  id: string;
  type: 'lead' | 'company';
  companyName: string;
  prospectPlusId: string | null;
  entityId: string | null;
  status: string;
  customerStatus: string;
  franchisee: string;
  accountManagerAssigned: string;
  address: {
    address1?: string;
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
  } | null;
  lastInvoiceDate: string | null;
  lastInvoiceNumber: string | null;
  matchedInvoiceNumber?: string | null;
  matchedInvoiceId?: string | null;
  matchedCallId?: string | null;
  matchedCallDetails?: {
    callId?: string;
    date?: string;
    notes?: string;
    duration?: string;
    author?: string;
    aircallStatus?: string;
    recordingUrl?: string;
    unassigned?: boolean;
  } | null;
  isMatched?: boolean;
  isDirectIdMatch?: boolean;
  score?: number;
}

interface Group {
  id: string;
  name: string;
  type: 'group';
  meta: {
    total: number;
    serviced: number;
    toWin: number;
    matched?: number;
  };
  sites: Site[];
}

interface Ticket {
  id: string;
  ticketNumber: string;
  enquiryType: string;
  status: string;
  priority: string;
  companyName: string;
  createdAt: string | null;
}

interface InvoiceResult {
  id: string;
  invoiceNumber: string;
  companyId: string;
  companyType: 'company' | 'lead';
  companyName: string;
  status: string | null;
  invoiceDate: string | null;
  totalAmount: number | null;
  franchisee: string;
  url?: string;
}

function AccountLookupPageContent() {
  const searchParams = useSearchParams();
  const initialSearchParam = searchParams.get('search')?.trim() || '';
  const initialTypeParam = searchParams.get('type')?.trim() || '';
  const { user, userProfile } = useAuth();
  const greetingName =
    userProfile?.firstName?.trim() ||
    userProfile?.displayName?.trim().split(/\s+/)[0] ||
    user?.displayName?.trim().split(/\s+/)[0] ||
    'there';
  const greeting = useTimeOfDayGreeting(greetingName);
  const [query, setQuery] = useState(initialSearchParam);
  const [debouncedQuery, setDebouncedQuery] = useState(initialSearchParam);
  const [searchType, setSearchType] = useState<'all' | 'company' | 'id' | 'aircall' | 'invoice' | 'address' | 'email' | 'phone' | 'package' | 'ticket'>(
    initialTypeParam === 'phone' ? 'phone' : 'all'
  );

  useEffect(() => {
    const paramSearch = searchParams.get('search')?.trim() || '';
    if (paramSearch && paramSearch !== query) {
      setQuery(paramSearch);
      setDebouncedQuery(paramSearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [loading, setLoading] = useState(false);
  const [searchingPackage, setSearchingPackage] = useState(false);
  const [packageResult, setPackageResult] = useState<any>(null);
  const [showScans, setShowScans] = useState(false);
  const [results, setResults] = useState<{ groups: Group[]; individuals: Site[]; tickets: Ticket[]; invoices: InvoiceResult[] }>({
    groups: [],
    individuals: [],
    tickets: [],
    invoices: [],
  });
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [groupSiteFilter, setGroupSiteFilter] = useState<Record<string, string>>({});

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const recentLookupsKey = getScopedRecentSearchKey('prospectplus_recent_lookups', user, userProfile);

  useEffect(() => {
    if (!recentLookupsKey) {
      setRecentSearches([]);
      return;
    }
    try {
      const saved = localStorage.getItem(recentLookupsKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        setRecentSearches(Array.isArray(parsed) ? parsed : []);
      } else {
        setRecentSearches([]);
      }
    } catch (e) {
      setRecentSearches([]);
    }
  }, [recentLookupsKey]);

  const addRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) return;
    setRecentSearches(prev => {
      const updated = [trimmed, ...prev.filter(t => t.toLowerCase() !== trimmed.toLowerCase())].slice(0, 6);
      if (recentLookupsKey) {
        try {
          localStorage.setItem(recentLookupsKey, JSON.stringify(updated));
        } catch (e) {}
      }
      return updated;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    if (recentLookupsKey) {
      try {
        localStorage.removeItem(recentLookupsKey);
      } catch (e) {}
    }
  };

  // Keyboard shortcut: '/' to focus search input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Debounce input value
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(query);
    }, 300);

    return () => clearTimeout(handler);
  }, [query]);

  // Fetch results when debounced query or searchType changes
  useEffect(() => {
    const trimmedQuery = debouncedQuery.trim();
    if (trimmedQuery.length < 2) {
      setResults({ groups: [], individuals: [], tickets: [], invoices: [] });
      setPackageResult(null);
      return;
    }

    setLoading(true);
    const controller = new AbortController();

    const getAuthHeaders = async () => {
      const reqHeaders: Record<string, string> = {};
      if (user) {
        const idToken = await user.getIdToken();
        reqHeaders['Authorization'] = `Bearer ${idToken}`;
        if (userProfile?.activeRole) {
          reqHeaders['X-Active-Role'] = userProfile.activeRole;
        }
      }
      return reqHeaders;
    };

    const fetchData = async () => {
      try {
        const headers = await getAuthHeaders();

        // 1. Fetch Accounts & Tickets
        const res = await fetch(`/api/account-lookup?q=${encodeURIComponent(trimmedQuery)}&type=${searchType}`, {
          signal: controller.signal,
          headers,
        });
        const data = await res.json();
        const hasData =
          (data.groups && data.groups.length > 0) ||
          (data.individuals && data.individuals.length > 0) ||
          (data.tickets && data.tickets.length > 0) ||
          (data.invoices && data.invoices.length > 0);
        if (hasData) {
          addRecentSearch(trimmedQuery);
        }
        setResults({
          groups: data.groups || [],
          individuals: data.individuals || [],
          tickets: data.tickets || [],
          invoices: data.invoices || [],
        });
        setExpandedGroups({});
        setGroupSiteFilter({});
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Account lookup failed:', err);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchData();

    // 2. Fetch Package (only if searchType is 'all' or 'package')
    if (searchType === 'all' || searchType === 'package') {
      setSearchingPackage(true);
      getAuthHeaders().then((headers) => {
        fetch(`/api/packages/lookup?id=${encodeURIComponent(trimmedQuery)}`, {
          signal: controller.signal,
          headers,
        })
          .then((res) => {
            if (res.ok) return res.json();
            return null;
          })
          .then((data) => {
            setPackageResult(data);
          })
          .catch((err) => {
            if (err.name !== 'AbortError') {
              console.error('Package lookup failed:', err);
            }
          })
          .finally(() => {
            setSearchingPackage(false);
          });
      });
    } else {
      setPackageResult(null);
      setSearchingPackage(false);
    }

    return () => {
      controller.abort();
    };
  }, [debouncedQuery, searchType, user]);


  const handleClear = () => {
    setQuery('');
    setResults({ groups: [], individuals: [], tickets: [], invoices: [] });
    setPackageResult(null);
    setShowScans(false);
    setExpandedGroups({});
    setGroupSiteFilter({});
  };

  const getStatusColorClass = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s.includes('lost') || s.includes('unqualified') || s.includes('brush off') || s.includes('stopped')) {
      return 'bg-red-100 text-red-800 border border-red-200';
    }
    if (s.includes('won') || s.includes('active') || s.includes('customer') || s.includes('signed') || s.includes('trial') || s.includes('serviced') || s.includes('quote accepted')) {
      return 'bg-[#e4f2e6] text-[#2f7d4f] border border-[#2f7d4f]/10';
    }
    return 'bg-[#fff] text-[#9a6b12] border border-[#e6d4a6]';
  };

  const formatAddress = (address: Site['address']) => {
    if (!address) return 'No address saved';
    const addr1 = address.address1 && address.address1 !== 'undefined' ? address.address1.trim() : '';
    const parts = [
      addr1,
      address.street,
      address.city,
      address.state,
      address.zip
    ].filter(Boolean);
    return parts.join(', ');
  };

  const hasResults = results.groups.length > 0 || results.individuals.length > 0 || results.tickets.length > 0 || results.invoices.length > 0 || packageResult !== null;
  const isSearching = loading || searchingPackage || (query.trim().length >= 2 && query.trim() !== debouncedQuery.trim());

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6 font-sans">
      {/* Top Header & Scope Bar */}
      <PageHeader
        title={greeting}
        description="Find any account, lead, call note, parcel, or ticket in one place."
        actions={
          <div className="hidden sm:flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-[#1A3D33]/10 shadow-xs text-[#1A3D33] font-medium">
              <Building className="h-3.5 w-3.5 text-[#095c7b]" /> Multi-Sites
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-[#1A3D33]/10 shadow-xs text-[#1A3D33] font-medium">
              <Phone className="h-3.5 w-3.5 text-[#095c7b]" /> Call Records
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-[#1A3D33]/10 shadow-xs text-[#1A3D33] font-medium">
              <Package className="h-3.5 w-3.5 text-[#095c7b]" /> Parcels
            </span>
          </div>
        }
      />

      {/* Main Responsive Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column (8 cols): Primary Search & Results */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden transition-all duration-300">
            {/* Search Bar */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 bg-white">
              <Search className="h-5 w-5 text-[#095c7b] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                className="flex-1 text-base sm:text-lg font-medium text-slate-900 placeholder-slate-400 bg-transparent border-none outline-none focus:ring-0 focus:outline-none"
                placeholder="Search by name, ID, Call ID, address, phone, email (@domain.com.au), ticket..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              <div className="hidden sm:flex items-center gap-1.5 text-slate-400">
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 border border-slate-200 rounded text-slate-500 font-semibold">
                  /
                </kbd>
                <span className="text-xs">to focus</span>
              </div>
              {query && (
                <button
                  onClick={handleClear}
                  className="p-1 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>

        {/* Search Categories */}
        <div className="flex flex-wrap gap-2 px-6 py-3 bg-[#f6f8f4] border-t border-b border-[#e3e8e0]">
          <span className="text-xs font-semibold text-[#4a5a50] self-center">Search by:</span>
          
          <button
            onClick={() => setSearchType('all')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'all'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            All
          </button>

          <button
            onClick={() => setSearchType('company')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'company'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Company Name
          </button>

          <button
            onClick={() => setSearchType('id')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'id'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Prospect+ ID
          </button>

          <button
            onClick={() => setSearchType('aircall')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'aircall'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Call ID
          </button>

          <button
            onClick={() => setSearchType('invoice')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'invoice'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Invoice Number
          </button>

          <button
            onClick={() => setSearchType('address')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'address'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Address
          </button>

          <button
            onClick={() => setSearchType('email')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'email'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Email / Domain
          </button>

          <button
            onClick={() => setSearchType('phone')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'phone'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Phone
          </button>

          <button
            onClick={() => setSearchType('package')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'package'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Package Code
          </button>

          <button
            onClick={() => setSearchType('ticket')}
            className={`text-xs border rounded-full px-3 py-1 font-semibold transition-all ${
              searchType === 'ticket'
                ? 'bg-[#17414d] text-white border-[#17414d]'
                : 'bg-white border-[#e3e8e0] hover:border-[#17414d] text-[#4a5a50]'
            }`}
          >
            Ticket ID
          </button>
        </div>

        {/* Results area */}
        <div className="min-h-[250px] p-6">
          {isSearching && (
            <div className="space-y-6 animate-pulse">
              <div className="h-4 bg-[#e3e8e0] rounded-full w-24 mb-4"></div>
              {/* Skeleton for Group */}
              <div className="border border-[#e3e8e0] rounded-xl p-4 bg-white space-y-4">
                <div className="flex justify-between items-center bg-[#f6f8f4] p-3 rounded-lg">
                  <div className="space-y-2 w-1/3">
                    <div className="h-4 bg-[#e3e8e0] rounded-full w-full"></div>
                    <div className="h-3 bg-[#e3e8e0] rounded-full w-2/3"></div>
                  </div>
                  <div className="h-5 bg-[#e3e8e0] rounded-full w-12"></div>
                </div>
                <div className="pl-4 space-y-3">
                  <div className="flex justify-between items-center p-2">
                    <div className="flex items-center gap-3 w-1/2">
                      <div className="h-3 w-3 bg-[#e3e8e0] rounded-full"></div>
                      <div className="space-y-2 w-full">
                        <div className="h-4 bg-[#e3e8e0] rounded-full w-3/4"></div>
                        <div className="h-3 bg-[#e3e8e0] rounded-full w-1/2"></div>
                      </div>
                    </div>
                    <div className="h-4 bg-[#e3e8e0] rounded-full w-16"></div>
                  </div>
                </div>
              </div>
              
              {/* Skeleton for Individual Card */}
              <div className="border border-[#e3e8e0] rounded-xl p-4 bg-white space-y-4">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-3 w-1/2">
                    <div className="h-3 w-3 bg-[#e3e8e0] rounded-full"></div>
                    <div className="space-y-2 w-full">
                      <div className="h-4 bg-[#e3e8e0] rounded-full w-2/3"></div>
                      <div className="h-3 bg-[#e3e8e0] rounded-full w-1/3"></div>
                    </div>
                  </div>
                  <div className="h-5 bg-[#e3e8e0] rounded-full w-20"></div>
                </div>
              </div>
            </div>
          )}

          {!isSearching && !query && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Search className="h-10 w-10 text-[#4a5a50]/40 mb-3" />
              <p className="text-base font-semibold text-[#15251d]">One-Stop Account Lookup</p>
              <p className="text-sm text-[#4a5a50] max-w-sm mt-1">
                Enter a business name, email domain, phone number, package code or order number in the bar above to query across all modules.
              </p>
            </div>
          )}

          {/* Render Package Match Details */}
          {!isSearching && packageResult && (
            <div className="mb-8 border border-[#e3e8e0] rounded-xl overflow-hidden bg-white shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-[#f3f7f1] border-b border-[#e3e8e0] gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-[#17414d] text-white rounded-lg">
                    <Package className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg text-[#15251d] flex items-center gap-2">
                      Package Matched
                      <span className={`text-[10px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded-full ${
                        packageResult.trackingData?.currentStatus?.toLowerCase().includes('delivered')
                          ? 'bg-green-100 text-green-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}>
                        {packageResult.trackingData?.currentStatus || 'Unknown'}
                      </span>
                    </h3>
                    <p className="text-xs text-[#4a5a50] mt-0.5 font-mono">
                      Code: <b className="text-[#15251d]">{packageResult.packageInfo?.code}</b>
                      {packageResult.packageInfo?.orderNumber && packageResult.packageInfo.orderNumber !== 'N/A' && (
                        <> · Order #: <b className="text-[#15251d]">{packageResult.packageInfo.orderNumber}</b></>
                      )}
                    </p>
                  </div>
                </div>

                <Link
                  href={`/admin/tickets/create?identifier=${encodeURIComponent(packageResult.packageInfo?.code)}`}
                  className="inline-flex items-center justify-center gap-2 bg-[#17414d] hover:bg-[#17414d]/90 text-white px-4 py-2 rounded-xl text-sm font-semibold transition-all shadow-sm self-start sm:self-center"
                >
                  <PlusCircle className="h-4 w-4" />
                  Create Ticket
                </Link>
              </div>

              <div className="p-5 space-y-6">
                {/* Specs & Tracking Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Specs */}
                  <div className="bg-[#fcfdfb] p-4 rounded-xl border border-[#e3e8e0] space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#17414d] mb-1">Specifications</h4>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-2 text-xs">
                      <span className="text-[#4a5a50]">Service Type:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.packageInfo?.serviceType || 'N/A'}</span>
                      <span className="text-[#4a5a50]">Weight:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.packageInfo?.weight || 'N/A'}</span>
                      <span className="text-[#4a5a50]">Dimensions:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.packageInfo?.dimensions || 'N/A'}</span>
                      <span className="text-[#4a5a50]">Description:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.packageInfo?.description || 'N/A'}</span>
                    </div>
                  </div>

                  {/* Summary */}
                  <div className="bg-[#fcfdfb] p-4 rounded-xl border border-[#e3e8e0] space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#17414d] mb-1">Transit Status</h4>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-2 text-xs">
                      <span className="text-[#4a5a50]">Last Scan:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.trackingData?.lastScan || 'N/A'}</span>
                      <span className="text-[#4a5a50]">Last Movement:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.trackingData?.lastMovement || 'N/A'}</span>
                      <span className="text-[#4a5a50]">Current Depot:</span>
                      <span className="font-semibold text-[#15251d]">{packageResult.trackingData?.currentDepot || 'N/A'}</span>
                      <span className="text-[#4a5a50]">ETA / POD:</span>
                      <span className="font-semibold text-[#15251d]">
                        {packageResult.trackingData?.currentStatus?.toLowerCase().includes('delivered')
                          ? `Delivered (${packageResult.trackingData?.lastMovement || 'N/A'})`
                          : (packageResult.trackingData?.eta || 'In Transit')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sender & Receiver Details */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Sender */}
                  <div className="space-y-2 text-xs">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#17414d]">Sender (Customer)</h4>
                    <div className="border border-[#e3e8e0] rounded-xl p-3 bg-white space-y-1">
                      {packageResult.customerDetails?.companyId ? (
                        <Link
                          href={`/companies/${packageResult.customerDetails.companyId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-sm text-[#17414d] hover:underline flex items-center gap-1 inline-flex"
                        >
                          {packageResult.customerDetails?.company}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ) : (
                        <div className="font-semibold text-sm text-[#15251d]">{packageResult.customerDetails?.company || 'Unknown Sender'}</div>
                      )}
                      <div className="text-[#4a5a50]">Account #: {packageResult.customerDetails?.accountNumber || 'N/A'}</div>
                      <div className="text-[#4a5a50]">Franchisee: {packageResult.franchisee || 'N/A'}</div>
                      {packageResult.customerDetails?.contactName && (
                        <div className="text-[#4a5a50] mt-1 pt-1 border-t border-gray-100">
                          Primary: {packageResult.customerDetails.contactName} · {packageResult.customerDetails.phone || 'No phone'}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Receiver */}
                  <div className="space-y-2 text-xs">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#17414d]">Receiver (Consignee)</h4>
                    <div className="border border-[#e3e8e0] rounded-xl p-3 bg-white space-y-1">
                      <div className="font-semibold text-sm text-[#15251d]">{packageResult.receiverFullDetails?.name || 'Unknown Receiver'}</div>
                      <div className="text-[#4a5a50]">{packageResult.receiverFullDetails?.address || 'No address saved'}</div>
                      {(packageResult.receiverFullDetails?.phone || packageResult.receiverFullDetails?.email) && (
                        <div className="text-[#4a5a50] mt-1 pt-1 border-t border-gray-100">
                          {packageResult.receiverFullDetails.phone} {packageResult.receiverFullDetails.email && `· ${packageResult.receiverFullDetails.email}`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scan History Toggle */}
                {packageResult.enrichedScans && packageResult.enrichedScans.length > 0 && (
                  <div className="pt-2">
                    <button
                      onClick={() => setShowScans(!showScans)}
                      className="text-xs font-bold uppercase tracking-wider text-[#17414d] hover:text-[#17414d]/80 flex items-center gap-1.5"
                    >
                      <History className="h-4 w-4" />
                      {showScans ? 'Hide Scan History' : `Show Scan History (${packageResult.enrichedScans.length})`}
                    </button>

                    {showScans && (
                      <div className="mt-3 border border-[#e3e8e0] rounded-xl divide-y divide-[#e3e8e0] max-h-60 overflow-y-auto bg-[#fafbfa]">
                        {packageResult.enrichedScans.map((scan: any, idx: number) => (
                          <div key={idx} className="p-3 flex items-start justify-between text-xs gap-3">
                            <div className="space-y-1">
                              <div className="font-semibold text-[#15251d]">{scan.scan_type}</div>
                              <div className="text-gray-500">
                                Depot: <span className="text-[#15251d] font-medium">{scan.partnerLocationName || 'Unknown'}</span>
                                {scan.partnerLocationAddress && <span className="text-gray-400"> ({scan.partnerLocationAddress})</span>}
                              </div>
                              <div className="text-gray-400 font-mono text-[10px]">Operator: {scan.operatorName || 'Unassigned'}</div>
                            </div>
                            <div className="text-right text-gray-400 font-mono text-[10px] whitespace-nowrap">
                              {scan.formattedTime}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {!isSearching && query && !hasResults && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-base font-semibold text-[#15251d]">No matches found</p>
              <p className="text-sm text-[#4a5a50] max-w-sm mt-1">
                No matching accounts, tickets, or packages were found for "{query}". Try checking the spelling or querying by phone or email.
              </p>
            </div>
          )}

          {!isSearching && (results.groups.length > 0 || results.individuals.length > 0 || results.tickets.length > 0 || results.invoices.length > 0) && (
            <div className="space-y-6">
              {/* Render Invoice Matches */}
              {results.invoices && results.invoices.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#4a5a50] px-1">
                    Invoices
                  </div>
                  {results.invoices.map((inv) => (
                    <Link
                      key={`${inv.companyId}-${inv.id}`}
                      href={inv.url || `/companies/${inv.companyId}/invoices/${encodeURIComponent(inv.id)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-[#e3e8e0] hover:border-[#17414d]/30 hover:bg-[#f8faf6] transition-all bg-white group shadow-sm animate-fade-in"
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700 mt-0.5 shrink-0">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-[#15251d] group-hover:text-[#17414d] flex items-center gap-1.5 transition-colors">
                            Invoice #{inv.invoiceNumber}
                            <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                          <div className="text-xs text-[#4a5a50] mt-0.5">
                            Account: <span className="font-semibold text-[#15251d]">{inv.companyName}</span>
                            {inv.invoiceDate && (
                              <> · Date: <span className="font-mono text-gray-500">{inv.invoiceDate}</span></>
                            )}
                            {inv.totalAmount != null && Number.isFinite(Number(inv.totalAmount)) && (
                              <> · Total: <span className="font-semibold text-[#15251d]">${Number(inv.totalAmount).toFixed(2)}</span></>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 sm:mt-0 text-left sm:text-right flex flex-col sm:items-end gap-1">
                        <span className={`text-[10px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded-full ${
                          inv.status?.toLowerCase() === 'paid'
                            ? 'bg-green-100 text-green-800'
                            : inv.status?.toLowerCase() === 'open' || inv.status?.toLowerCase() === 'overdue'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {inv.status || 'Invoice'}
                        </span>
                        {inv.franchisee && (
                          <div className="text-[11px] text-[#4a5a50]">
                            Franchisee <b className="text-[#15251d] font-semibold">{inv.franchisee}</b>
                          </div>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              {/* Render Ticket Matches */}
              {results.tickets && results.tickets.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#4a5a50] px-1">
                    Tickets
                  </div>
                  {results.tickets.map((ticket) => (
                    <Link
                      key={ticket.id}
                      href={`/admin/tickets/${ticket.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-[#e3e8e0] hover:border-[#17414d]/30 hover:bg-[#f8faf6] transition-all bg-white group shadow-sm animate-fade-in"
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 text-base text-[#17414d]">
                          🎫
                        </span>
                        <div>
                          <div className="font-semibold text-sm text-[#15251d] group-hover:text-[#17414d] flex items-center gap-1.5 transition-colors">
                            {ticket.ticketNumber} · {ticket.enquiryType}
                            <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                          <div className="text-xs text-[#4a5a50] mt-0.5">
                            Company: <span className="font-semibold text-[#15251d]">{ticket.companyName}</span>
                            {ticket.createdAt && (
                              <> · Opened: <span className="font-mono text-gray-500">{new Date(ticket.createdAt).toLocaleString()}</span></>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 sm:mt-0 flex items-center gap-2">
                        <span className={`text-[10px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded-full ${
                          ticket.priority.toLowerCase() === 'high' || ticket.priority.toLowerCase() === 'urgent'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-gray-100 text-gray-800'
                        }`}>
                          {ticket.priority}
                        </span>
                        <span className={`text-[10px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded-full ${
                          ticket.status.toLowerCase() === 'closed'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}>
                          {ticket.status}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              {/* Render Group Matches */}
              {results.groups.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#4a5a50] px-1">
                    Group Matches
                  </div>
                  {results.groups.map((group) => {
                    const matchedSites = group.sites.filter((s) => s.isMatched);
                    const otherSites = group.sites.filter((s) => !s.isMatched);
                    const isExpanded = Boolean(expandedGroups[group.id]);
                    const localFilter = (groupSiteFilter[group.id] || '').trim().toLowerCase();

                    const filterSiteFn = (s: Site) => {
                      if (!localFilter) return true;
                      const hay = `${s.companyName || ''} ${s.prospectPlusId || ''} ${s.entityId || ''} ${formatAddress(s.address)} ${s.franchisee || ''}`.toLowerCase();
                      return localFilter.split(/\s+/).every((w) => hay.includes(w));
                    };

                    const visibleMatchedSites = (matchedSites.length > 0 ? matchedSites : group.sites).filter(filterSiteFn);
                    const visibleOtherSites = otherSites.filter(filterSiteFn);
                    const showLocalFilter = group.sites.length > 5 && (isExpanded || matchedSites.length > 5 || matchedSites.length === 0);

                    const renderSiteRow = (site: Site, highlightMatch: boolean) => (
                      <Link
                        key={`${site.type}-${site.id}`}
                        href={site.type === 'company' ? `/companies/${site.id}` : `/leads/${site.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border transition-all group ${
                          highlightMatch
                            ? 'border-[#095c7b]/30 bg-[#f0f7f9]/60 hover:bg-[#e6f3f7]/80 hover:border-[#095c7b]/50 shadow-2xs'
                            : 'border-transparent hover:border-[#e3e8e0] hover:bg-[#f8faf6]'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span className={`mt-0.5 text-base ${site.type === 'company' || site.customerStatus === 'Won' ? 'text-[#d3e24a]' : 'text-gray-300'}`}>
                            ★
                          </span>
                          <div>
                            <div className="font-semibold text-sm text-[#15251d] group-hover:text-[#17414d] flex flex-wrap items-center gap-1.5 transition-colors">
                              <span>{site.companyName}</span>
                              {highlightMatch && (
                                <span
                                  className={`text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full ${
                                    site.isDirectIdMatch
                                      ? 'bg-[#095c7b] text-white'
                                      : 'bg-[#095c7b]/15 text-[#095c7b] border border-[#095c7b]/25'
                                  }`}
                                >
                                  {site.isDirectIdMatch ? 'Exact ID Match' : 'Matched Site'}
                                </span>
                              )}
                              <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                            <div className="text-xs text-[#4a5a50] mt-0.5 font-mono">
                              {site.entityId ? `NetSuite ${site.entityId}` : 'No NetSuite ID'}
                              {site.prospectPlusId && (
                                <>
                                  {' '}· <span className="text-[#17414d] font-semibold">{site.prospectPlusId}</span>
                                </>
                              )}
                              {' '}· <span className="text-xs font-sans text-gray-500">{formatAddress(site.address)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 sm:mt-0 text-left sm:text-right">
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${getStatusColorClass(site.customerStatus)}`}>
                            {site.customerStatus}
                          </span>
                          <div className="text-[11px] text-[#4a5a50] mt-1">
                            Franchisee <b className="text-[#15251d] font-semibold">{site.franchisee}</b> · AM <b className="text-[#15251d] font-semibold">{site.accountManagerAssigned}</b>
                          </div>
                          {site.matchedInvoiceNumber && (
                            <div className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1 mr-1">
                              <FileText className="h-2.5 w-2.5" />
                              <span>Invoice #{site.matchedInvoiceNumber}</span>
                            </div>
                          )}
                          {site.lastInvoiceNumber && (
                            <div className="text-[10px] text-gray-500 mt-0.5">
                              Last invoice {site.lastInvoiceNumber} · {site.lastInvoiceDate}
                            </div>
                          )}
                          {site.matchedCallId && (
                            <div className="text-[10px] font-semibold text-[#095c7b] bg-[#e0f2fe] px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1">
                              <Phone className="h-2.5 w-2.5" />
                              <span>Call #{site.matchedCallId}</span>
                              {site.matchedCallDetails?.duration && (
                                <span className="text-slate-500 font-normal">({site.matchedCallDetails.duration})</span>
                              )}
                            </div>
                          )}
                        </div>
                      </Link>
                    );

                    return (
                      <div key={group.id} className="border border-[#e3e8e0] rounded-xl p-4 bg-white shadow-sm space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-[#f3f7f1]">
                          <div>
                            <div className="font-semibold text-[#15251d] text-lg">
                              {group.name}{' '}
                              <span className="text-sm font-normal text-gray-500 font-mono ml-2">(Parent ID: {group.id})</span>
                            </div>
                            <div className="text-xs text-[#4a5a50] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              {matchedSites.length > 0 && (
                                <>
                                  <span className="font-bold text-[#095c7b]">
                                    {matchedSites.length} matched site{matchedSites.length !== 1 ? 's' : ''}
                                  </span>
                                  <span>·</span>
                                </>
                              )}
                              <span>
                                {group.meta.total} total site{group.meta.total !== 1 ? 's' : ''}
                              </span>
                              <span>·</span>
                              <span>{group.meta.serviced} serviced</span>
                              <span>·</span>
                              <span className="text-[#9a6b12] font-semibold">{group.meta.toWin} to win</span>
                            </div>
                          </div>
                          <span className="self-start sm:self-center text-[10px] tracking-wider font-bold bg-[#17414d] text-white px-2.5 py-1 rounded-full uppercase">
                            Group
                          </span>
                        </div>

                        {showLocalFilter && (
                          <div className="pl-4">
                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70">
                              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <input
                                type="text"
                                value={groupSiteFilter[group.id] || ''}
                                onChange={(e) =>
                                  setGroupSiteFilter((prev) => ({ ...prev, [group.id]: e.target.value }))
                                }
                                placeholder={`Filter sites within ${group.name} by name, suburb, or ID...`}
                                className="w-full text-xs bg-transparent border-none outline-none text-slate-800 placeholder-slate-400"
                              />
                              {groupSiteFilter[group.id] && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGroupSiteFilter((prev) => ({ ...prev, [group.id]: '' }))
                                  }
                                  className="text-slate-400 hover:text-slate-600"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="pl-4 space-y-2.5">
                          {/* Matched Sites pinned at the top */}
                          {visibleMatchedSites.map((site) => renderSiteRow(site, Boolean(site.isMatched)))}

                          {/* Collapsible Sibling Sites when only specific site(s) in the group matched */}
                          {matchedSites.length > 0 && otherSites.length > 0 && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                                }
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:text-[#17414d] bg-[#f6f8f4] hover:bg-[#eaf0e6] border border-[#e3e8e0] px-3 py-1.5 rounded-lg transition-colors"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" />
                                    <span>
                                      Hide {otherSites.length} other sibling site{otherSites.length !== 1 ? 's' : ''} under {group.name}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" />
                                    <span>
                                      Show {otherSites.length} other sibling site{otherSites.length !== 1 ? 's' : ''} under {group.name}
                                    </span>
                                  </>
                                )}
                              </button>

                              {isExpanded && (
                                <div className="mt-2.5 space-y-2 border-t border-dashed border-[#e3e8e0] pt-2.5">
                                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                                    Other Sibling Sites ({visibleOtherSites.length})
                                  </div>
                                  {visibleOtherSites.map((site) => renderSiteRow(site, false))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Render Individual (Ungrouped) Matches - Grouped by type */}
              {results.individuals.filter((s) => s.type === 'company').length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#4a5a50] px-1">
                    Signed Customers
                  </div>
                  {results.individuals
                    .filter((s) => s.type === 'company')
                    .map((site) => (
                      <Link
                        key={site.id}
                        href={`/companies/${site.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-[#e3e8e0] hover:border-[#17414d]/30 hover:bg-[#f8faf6] transition-all bg-white group shadow-sm"
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 text-base text-[#d3e24a]">
                            ★
                          </span>
                          <div>
                            <div className="font-semibold text-sm text-[#15251d] group-hover:text-[#17414d] flex items-center gap-1.5 transition-colors">
                              {site.companyName}
                              <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                            <div className="text-xs text-[#4a5a50] mt-0.5 font-mono">
                              {site.entityId ? `NetSuite ${site.entityId}` : 'No NetSuite ID'}
                              {site.prospectPlusId && (
                                <>
                                  {' '}· <span className="text-[#17414d] font-semibold">{site.prospectPlusId}</span>
                                </>
                              )}
                              {' '}· <span className="text-xs font-sans text-gray-500">{formatAddress(site.address)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 sm:mt-0 text-left sm:text-right">
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${getStatusColorClass(site.customerStatus)}`}>
                            {site.customerStatus}
                          </span>
                          <div className="text-[11px] text-[#4a5a50] mt-1">
                            Franchisee <b className="text-[#15251d] font-semibold">{site.franchisee}</b> · AM <b className="text-[#15251d] font-semibold">{site.accountManagerAssigned}</b>
                          </div>
                          {site.matchedInvoiceNumber && (
                            <div className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1 mr-1">
                              <FileText className="h-2.5 w-2.5" />
                              <span>Invoice #{site.matchedInvoiceNumber}</span>
                            </div>
                          )}
                          {site.lastInvoiceNumber && (
                            <div className="text-[10px] text-gray-500 mt-0.5">
                              Last invoice {site.lastInvoiceNumber} · {site.lastInvoiceDate}
                            </div>
                          )}
                          {site.matchedCallId && (
                            <div className="text-[10px] font-semibold text-[#095c7b] bg-[#e0f2fe] px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1">
                              <Phone className="h-2.5 w-2.5" />
                              <span>Call #{site.matchedCallId}</span>
                              {site.matchedCallDetails?.duration && (
                                <span className="text-slate-500 font-normal">({site.matchedCallDetails.duration})</span>
                              )}
                            </div>
                          )}
                        </div>
                      </Link>
                    ))}
                </div>
              )}

              {results.individuals.filter((s) => s.type === 'lead').length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#4a5a50] px-1">
                    Leads
                  </div>
                  {results.individuals
                    .filter((s) => s.type === 'lead')
                    .map((site) => (
                      <Link
                        key={site.id}
                        href={`/leads/${site.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-[#e3e8e0] hover:border-[#17414d]/30 hover:bg-[#f8faf6] transition-all bg-white group shadow-sm"
                      >
                        <div className="flex items-start gap-3">
                          <span className={`mt-0.5 text-base ${site.customerStatus === 'Won' ? 'text-[#d3e24a]' : 'text-gray-300'}`}>
                            ★
                          </span>
                          <div>
                            <div className="font-semibold text-sm text-[#15251d] group-hover:text-[#17414d] flex items-center gap-1.5 transition-colors">
                              {site.companyName}
                              <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                            <div className="text-xs text-[#4a5a50] mt-0.5 font-mono">
                              {site.entityId ? `NetSuite ${site.entityId}` : 'No NetSuite ID'}
                              {site.prospectPlusId && (
                                <>
                                  {' '}· <span className="text-[#17414d] font-semibold">{site.prospectPlusId}</span>
                                </>
                              )}
                              {' '}· <span className="text-xs font-sans text-gray-500">{formatAddress(site.address)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 sm:mt-0 text-left sm:text-right">
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${getStatusColorClass(site.customerStatus)}`}>
                            {site.customerStatus}
                          </span>
                          <div className="text-[11px] text-[#4a5a50] mt-1">
                            Franchisee <b className="text-[#15251d] font-semibold">{site.franchisee}</b> · AM <b className="text-[#15251d] font-semibold">{site.accountManagerAssigned}</b>
                          </div>
                          {site.matchedInvoiceNumber && (
                            <div className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1 mr-1">
                              <FileText className="h-2.5 w-2.5" />
                              <span>Invoice #{site.matchedInvoiceNumber}</span>
                            </div>
                          )}
                          {site.lastInvoiceNumber && (
                            <div className="text-[10px] text-gray-500 mt-0.5">
                              Last invoice {site.lastInvoiceNumber} · {site.lastInvoiceDate}
                            </div>
                          )}
                          {site.matchedCallId && (
                            <div className="text-[10px] font-semibold text-[#095c7b] bg-[#e0f2fe] px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1">
                              <Phone className="h-2.5 w-2.5" />
                              <span>Call #{site.matchedCallId}</span>
                              {site.matchedCallDetails?.duration && (
                                <span className="text-slate-500 font-normal">({site.matchedCallDetails.duration})</span>
                              )}
                            </div>
                          )}
                        </div>
                      </Link>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>

    {/* Right Column (4 cols): Recent Searches, Quick Actions, Syntax Tips */}
    <div className="lg:col-span-4 space-y-6">
      {/* 1. Recent Searches Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <History className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Recent Lookups</h3>
          </div>
          {recentSearches.length > 0 && (
            <button
              onClick={clearRecentSearches}
              className="text-xs text-slate-400 hover:text-rose-600 transition-colors inline-flex items-center gap-1"
              title="Clear search history"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {recentSearches.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            <Clock className="h-6 w-6 mx-auto mb-2 text-slate-300" />
            <p className="font-medium text-slate-600">No recent lookups</p>
            <p className="text-[11px] mt-0.5 text-slate-400">Queries that return matches will appear here for 1-click recall.</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {recentSearches.map((term) => (
              <button
                key={term}
                onClick={() => {
                  setQuery(term);
                  searchInputRef.current?.focus();
                }}
                className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-50 hover:bg-[#095c7b]/10 text-slate-700 hover:text-[#095c7b] border border-slate-200/80 hover:border-[#095c7b]/30 transition-all text-left"
              >
                <Tag className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b]" />
                <span className="truncate max-w-[180px]">{term}</span>
                <CornerDownLeft className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100 text-[#095c7b] transition-opacity" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Quick Operations Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 space-y-3">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600">
            <Sparkles className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 tracking-tight">Quick Actions</h3>
        </div>

        <div className="grid grid-cols-1 gap-2 pt-1">
          <Link
            href="/leads/new"
            className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:border-[#095c7b]/30 hover:bg-slate-50/80 text-xs font-medium text-slate-700 hover:text-[#095c7b] transition-all group"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100">
                <PlusCircle className="h-3.5 w-3.5" />
              </div>
              <span>Create New Outbound Lead</span>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b]" />
          </Link>

          <Link
            href="/leads/map"
            className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:border-[#095c7b]/30 hover:bg-slate-50/80 text-xs font-medium text-slate-700 hover:text-[#095c7b] transition-all group"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-blue-50 text-blue-600 group-hover:bg-blue-100">
                <MapPin className="h-3.5 w-3.5" />
              </div>
              <span>Territory Coverage Map</span>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b]" />
          </Link>

          <Link
            href="/calls"
            className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:border-[#095c7b]/30 hover:bg-slate-50/80 text-xs font-medium text-slate-700 hover:text-[#095c7b] transition-all group"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-violet-50 text-violet-600 group-hover:bg-violet-100">
                <Phone className="h-3.5 w-3.5" />
              </div>
              <span>Call Interaction Logs</span>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b]" />
          </Link>

          <Link
            href="/admin/tickets/create"
            className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:border-[#095c7b]/30 hover:bg-slate-50/80 text-xs font-medium text-slate-700 hover:text-[#095c7b] transition-all group"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-amber-50 text-amber-600 group-hover:bg-amber-100">
                <FileText className="h-3.5 w-3.5" />
              </div>
              <span>Log Customer Support Ticket</span>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#095c7b]" />
          </Link>
        </div>
      </div>

      {/* 3. Search Syntax & Shortcuts Card */}
      <div className="bg-gradient-to-br from-slate-50 to-slate-100/70 rounded-2xl border border-slate-200/80 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-[#095c7b]" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Search Syntax Pro-Tips</h3>
        </div>

        <ul className="text-xs text-slate-600 space-y-2.5 leading-relaxed">
          <li className="flex items-start gap-2">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold text-[#095c7b]">@domain</span>
            <span>Matches company domains (e.g. <span className="font-medium text-slate-800">@acmelogistics.com</span>)</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold text-[#095c7b]">#ID</span>
            <span>Direct jump by NetSuite Entity ID or Prospect+ ID</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold text-[#095c7b]">Call#</span>
            <span>Look up matched telephony records and durations</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold text-[#095c7b]">Barcode</span>
            <span>Track parcel transit state, service type & specs</span>
          </li>
        </ul>

        <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
          <span>Focus shortcut</span>
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white border border-slate-300 rounded font-semibold text-slate-700 shadow-2xs">/</kbd>
            <span>from anywhere</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
  );
}

export default function AccountLookupPage() {
  return (
    <Suspense fallback={null}>
      <AccountLookupPageContent />
    </Suspense>
  );
}
