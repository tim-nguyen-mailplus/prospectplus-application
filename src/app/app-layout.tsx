
"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { getHumanizedPageTitle } from "@/lib/page-titles"
import Image from "next/image"
import { canViewAllCalls } from "@/lib/telephony"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  SidebarTrigger,
  SidebarInset,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarRail,
} from "@/components/ui/sidebar"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Briefcase, LogOut, Archive, FileText, BarChart2, User, UserCheck, ChevronsUpDown, ChevronsDownUp, Phone, PhoneCall, PhoneMissed, PhoneIncoming, ListTodo, Calendar, CalendarOff, CalendarCheck, PlusCircle, Map, Star, Route, History, BarChart3, LayoutDashboard, Settings, Database, Check, CheckSquare, Save, CheckCircle2, ClipboardCheck, LayoutGrid, Clock, MapPin, AlertCircle, Inbox, Mail, ShieldAlert, ShieldCheck, Percent, ChevronRight, ChevronDown, Building, ListFilter, ScanLine, Package, Box, Users, Ticket, HelpCircle, Activity, DollarSign, Sparkles, Laptop, Search, PanelLeft, Layers, UserX, ArrowUpRight, ArrowUp, XCircle, Tag, Plus, X, Globe, Network, TrendingUp, TrendingDown, Store, Home, KeyRound, ListTree, Eye, Menu, Barcode, Receipt, BookOpen, Bookmark } from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import { useToast } from "@/hooks/use-toast"
import { usePermissions } from "@/hooks/use-permissions"
import { useSidebar } from "@/components/ui/sidebar"
import { Fragment, useEffect, useState, useRef } from "react"
import { AccessDenied } from "@/components/access-denied"
import { Loader, FullScreenLoader } from "@/components/ui/loader"
import { NotificationCenter } from "@/components/notification-center"
import { FranchiseeSwitcher } from "@/components/franchisee-switcher"
import { UniversalSearch } from "@/components/universal-search"
import { CommandPalette } from "@/components/command-palette"
import { getUserColor, getUserInitials, USER_COLOR_SWATCHES, generateDefaultUserColor, registerUserColor } from "@/lib/user-colors"
import { HEADER_BREADCRUMB_EVENT, type HeaderBreadcrumbDetail } from "@/lib/breadcrumb-events"
import { salesReps, ALLOWED_ASK_UIDS, EXCLUDED_LOGIN_ACTIVITY_UIDS, canAccessLoginActivity } from "@/lib/constants"
import { DailyAreaLogDialog } from "@/components/daily-area-log-dialog"
import { UnassignedCallDialog } from "@/components/unassigned-call-dialog"
import { getTodayDeploymentForUser } from "@/services/firebase"
import { useOnboarding } from "@/components/onboarding/onboarding-provider"
import { AskChatbot } from "@/components/ask/ask-chatbot"
import { useDialingSession } from "@/hooks/use-dialing-session"
import { usePerformance } from "@/hooks/use-performance"
import { cn } from "@/lib/utils"
import {
  canAccessCustomerInvoicing,
  canManageRunSchedules,
  canAccessAccountingAndFinance,
  canAccessInvoicesAndCredits,
  canAccessInvoicingCompletion,
  canAccessInvoiceRateChanges,
  canManageInvoiceTemplates,
  canAccessInvoicingCatalog,
  canAccessFranchiseeCommission,
  canAccessFinancialReporting,
  canAccessAccountsEnquiriesReporting,
  canAccessAskProspectPlus,
  canAccessDebtManagement,
  canAccessDebtReporting,
  canAccessMissingFuelSurcharge,
  canAccessMenuAndPageAccess,
  canAccessAmLeaveSettings,
  canAccessAmCalendars,
  canAccessLocationsImport,
  canAccessPartnersPages,
  isExcludedAccountingUser,
  isInvoicePdfManager,
  isMarketingSpecialistRole,
} from "@/lib/lead-permissions"
import {
  DEFAULT_MENU_CATALOG,
  getFeatureIdForPath,
  NAV_ICON_MAP,
  resolveMenuItemVisibility,
} from "@/lib/navigation-config"


export function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const { user, userProfile, loading, signOut, isSigningOut, isSigningIn, isSwitchingFranchisee, isSuperAdmin, isRealAdmin, isImpersonating, stopImpersonating, switchRole, updateUserProfile, sendPasswordReset } = useAuth()
  const { canView, isExplicitUserGrant, navigationConfig } = usePermissions()
  const { isMobile, state, toggleSidebar, setOpenMobile } = useSidebar()
  const { startTour } = useOnboarding()
  const { isSessionActive, elapsedTime, sessionLeadIds, leadsVisited, endSession } = useDialingSession()
  const { setLoadTime, pageName, setIsCustom } = usePerformance()
  const { toast } = useToast()
  const [isResettingPassword, setIsResettingPassword] = useState(false)
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false)
  const [showScrollTop, setShowScrollTop] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);

  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      setIsHeaderScrolled(y > 10);
      setShowScrollTop(y > 450);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (isCustomPath(pathname)) {
      setIsCustom(true);
      return;
    }

    const start = performance.now();
    let completed = false;
    let timeoutId: NodeJS.Timeout;

    const checkLoadingState = () => {
      if (completed) return;

      const container = containerRef.current;
      if (!container) return;

      // Check if any loaders or Skeletons or pulse animations are present
      const hasLoader = container.querySelector(
        '.animate-pulse, .animate-spin, [class*="loader"], [class*="spinner"]'
      ) !== null;

      if (!hasLoader) {
        // Debounce completion to make sure it is stable
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => {
          if (!completed) {
            completed = true;
            const duration = Math.round(performance.now() - start);
            setLoadTime(duration);
            console.log(`[Performance Dynamic] ${pathname} - Load Time: ${duration}ms`);
          }
        }, 150); // wait 150ms of quiet time
      } else {
        // Loader is present, keep waiting
        clearTimeout(timeoutId);
      }
    };

    // Run initial check
    checkLoadingState();

    // Set up observer to track DOM changes
    const observer = new MutationObserver(() => {
      checkLoadingState();
    });

    const container = containerRef.current;
    if (container) {
      observer.observe(container, {
        childList: true,
        subtree: true,
        attributes: true
      });
    }

    // Safety timeout: if page load takes unusually long, cap safety stop at 60 seconds
    const safetyTimeout = setTimeout(() => {
      if (!completed) {
        completed = true;
        const duration = Math.round(performance.now() - start);
        setLoadTime(duration);
        console.log(`[Performance Dynamic] ${pathname} - Load Time (60s timeout): ${duration}ms`);
      }
    }, 60000);

    return () => {
      observer.disconnect();
      clearTimeout(timeoutId);
      clearTimeout(safetyTimeout);
    };
  }, [pathname, setIsCustom, setLoadTime]);

  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return [
      hrs.toString().padStart(2, '0'),
      mins.toString().padStart(2, '0'),
      secs.toString().padStart(2, '0')
    ].join(':');
  };

  const [showAreaLog, setShowAreaLog] = useState(false);
  const [hasMissingDeployment, setHasMissingDeployment] = useState(false);
  const [expandedStates, setExpandedStates] = useState<Record<string, boolean>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [navFilter, setNavFilter] = useState("")
  const [dynamicBreadcrumb, setDynamicBreadcrumb] = useState<HeaderBreadcrumbDetail | null>(null)
  const persistedAvatarColorForUidRef = useRef<string | null>(null)

  useEffect(() => {
    if (!userProfile?.uid) return;
    if (userProfile.avatarColor) {
      registerUserColor(userProfile.displayName, userProfile.email, userProfile.avatarColor);
      return;
    }
    if (!isImpersonating && updateUserProfile && persistedAvatarColorForUidRef.current !== userProfile.uid) {
      persistedAvatarColorForUidRef.current = userProfile.uid;
      const defaultColor = generateDefaultUserColor(userProfile.uid, userProfile.displayName, userProfile.email);
      registerUserColor(userProfile.displayName, userProfile.email, defaultColor);
      updateUserProfile({ avatarColor: defaultColor }).catch(() => {});
    }
  }, [userProfile?.uid, userProfile?.avatarColor, userProfile?.displayName, userProfile?.email, isImpersonating, updateUserProfile]);;

  const GROUP_LABELS: Record<string, string> = {
    'my-franchise-group': 'My Franchise',
    'dashboards': 'Dashboards',
    'finance-accounting': 'Finance & Accounting',
    'debt-management': 'Debt Management',
    'search-ai': 'Search & AI',
    'sales-crm': 'Sales & CRM',
    'customer-success-group': 'Customer Success',
    'field-logistics': 'Field & Logistics',
    'marketing-group': 'Marketing',
    'partners-group': 'Partners',
    'products-usage': 'Products & Usage',
    'service-desk': 'Service Desk',
    'ops-history': 'Operations & History',
    'analytics-reports': 'Analytics & Reports',
    'network-group': 'Network',
  };

  const getActiveGroupForPath = (path: string): string | null => {
    if (path.startsWith('/admin/accounts-enquiries/reporting')) {
      return 'analytics-reports';
    }
    if (path.startsWith('/admin/debt-management') || path.startsWith('/admin/accounts-enquiries')) {
      return 'debt-management';
    }
    if (path.startsWith('/admin/franchisee-commission')) {
      return 'finance-accounting';
    }
    if (path.startsWith('/admin/chart-of-accounts') || path.startsWith('/admin/financial-dashboard') || path.startsWith('/admin/accounting') || path.startsWith('/admin/services') || path.startsWith('/admin/products') || path.startsWith('/admin/surcharges-fees') || path.startsWith('/admin/non-customer-items') || path.startsWith('/financial-reporting') || path.startsWith('/admin/debt-reporting') || path.startsWith('/admin/customer-invoicing') || path.startsWith('/admin/invoicing-completion') || path.startsWith('/admin/invoice-rate-changes') || path.startsWith('/admin/invoice-templates') || path.startsWith('/admin/invoices')) {
      return 'finance-accounting';
    }
    if (path.startsWith('/admin/dashboard') || path.startsWith('/admin/mailbox') || path.startsWith('/approvals')) {
      return 'dashboards';
    }
    if (path.startsWith('/account-lookup') || path.startsWith('/ask')) {
      return 'search-ai';
    }
    if (path === '/leads/map') return 'field-logistics';
    if (path.startsWith('/leads') || path.startsWith('/inbound-leads') || path.startsWith('/franchisee-leads') || path.startsWith('/admin/marketing/import-leads') || path.startsWith('/franchisee-lead-verification') || path.startsWith('/admin/in-review-leads') || path.startsWith('/admin/mass-link-customers') || path.startsWith('/admin/all-leads') || path.startsWith('/admin/unassigned-leads') || path.startsWith('/account-manager/overview') || path.startsWith('/account-manager/pipeline') || path.startsWith('/account-manager/escalations') || path.startsWith('/multisites') || path.startsWith('/account-manager/multisites') || path.startsWith('/signed-customers') || path.startsWith('/sales-commission') || path.startsWith('/lost-customers')) {
      return 'sales-crm';
    }
    if (path.startsWith('/customer-success') && !path.includes('/reporting')) {
      return 'customer-success-group';
    }
    if (path.startsWith('/field-sales') || path.startsWith('/capture-visit') || path.startsWith('/visit-notes') || path.startsWith('/saved-routes') || path.startsWith('/prospecting-areas') || path.startsWith('/completed-routes')) {
      return 'field-logistics';
    }
    if ((path.startsWith('/admin/marketing') && !path.startsWith('/admin/marketing/import-leads')) || path.startsWith('/leads/suppressions') || path.startsWith('/admin/brand-bot')) {
      return 'marketing-group';
    }
    if (path.startsWith('/lpo-leads') || path.startsWith('/lpo-opportunities') || path.startsWith('/lpo-reporting')) {
      return 'partners-group';
    }
    if (path.startsWith('/scans')) {
      if (path === '/scans/report') return 'analytics-reports';
      return 'products-usage';
    }
    if (path.startsWith('/admin/tickets')) {
      if (path === '/admin/tickets/reporting') return 'analytics-reports';
      return 'service-desk';
    }
    if (path.startsWith('/appointments') || path.startsWith('/calls') || path.startsWith('/reports/telcode-calls') || path.startsWith('/reports/virtual-assistant') || path.startsWith('/unassigned-calls') || path.startsWith('/unassigned_calls') || path.startsWith('/transcripts') || path.startsWith('/check-ins') || path.startsWith('/operations/training-appointments') || path.startsWith('/operations/run-schedules')) {
      if (path === '/appointment-reporting' || path === '/appointments/reporting') return 'analytics-reports';
      return 'ops-history';
    }
    if (path.startsWith('/report-builder') || path.startsWith('/sales-snapshot') || path.startsWith('/reports') || path.startsWith('/revenue-analysis') || path.startsWith('/appointment-reporting') || path.startsWith('/outbound-dialer-performance') || path.startsWith('/inbound-reporting') || path.startsWith('/posthog-analytics') || path.startsWith('/marketing-analytics') || path.startsWith('/multisite-reporting') || path.startsWith('/localmile-trial-reporting') || path.startsWith('/shipmate-trial-reporting') || path.startsWith('/admin/franchisee-invoicing') || path.startsWith('/account-manager/reports') || path.startsWith('/customer-success/reporting') || path.startsWith('/customer-success/cancellation-reporting') || path.startsWith('/field-activity-report') || path.startsWith('/admin/deployments')) {
      return 'analytics-reports';
    }
    if (path.startsWith('/franchisee/leave-register') || path.startsWith('/franchisee/leave-coverage')) {
      return 'network-group';
    }
    if (path.startsWith('/my-franchise') || path.startsWith('/franchisee-home') || path.startsWith('/franchisee/update-details') || path.startsWith('/franchisee/operators')) {
      return 'my-franchise-group';
    }
    if (path.startsWith('/admin/franchisees') || path.startsWith('/operations/franchise-prospects') || path.startsWith('/admin/partner-locations') || path.startsWith('/franchisee/zone-pricing')) {
      return 'network-group';
    }
    return null;
  };

  useEffect(() => {
    setDynamicBreadcrumb(null);
  }, [pathname]);

  useEffect(() => {
    const handleBreadcrumb = (e: Event) => {
      const customEvent = e as CustomEvent<HeaderBreadcrumbDetail | null>;
      setDynamicBreadcrumb(customEvent.detail || null);
    };
    window.addEventListener(HEADER_BREADCRUMB_EVENT, handleBreadcrumb);
    return () => window.removeEventListener(HEADER_BREADCRUMB_EVENT, handleBreadcrumb);
  }, []);

  const getBreadcrumbTrail = (path: string): Array<{ label: string; href?: string }> => {
    const trail: Array<{ label: string; href?: string }> = [];
    const activeGroupKey = getActiveGroupForPath(path);
    let groupTitle = activeGroupKey ? GROUP_LABELS[activeGroupKey] : (PINNABLE_ITEMS[path]?.category || null);
    const currentTitle = PINNABLE_ITEMS[path]?.label || pageName || getPageNameFromPath(path);

    // Dynamic route parent mapping so detail & sub-pages show full context
    if (/^\/companies\/[^/]+\/invoices(\/|$)/.test(path)) {
      groupTitle = 'Finance & Accounting';
      trail.push({ label: groupTitle });
      trail.push({ label: 'Customer Invoicing', href: '/admin/customer-invoicing' });
      if (dynamicBreadcrumb?.entityName) {
        trail.push({ label: dynamicBreadcrumb.entityName, href: dynamicBreadcrumb.entityHref });
      }
      trail.push({ label: currentTitle });
      return trail;
    }

    if (/^\/companies\/[^/]+$/.test(path)) {
      groupTitle = groupTitle || 'Accounts & Customers';
      trail.push({ label: groupTitle });
      trail.push({ label: 'Companies', href: '/companies' });
      trail.push({ label: dynamicBreadcrumb?.entityName || currentTitle });
      return trail;
    }

    if (/^\/leads\/[^/]+$/.test(path)) {
      groupTitle = groupTitle || 'Sales & Pipeline';
      trail.push({ label: groupTitle });
      trail.push({ label: 'Leads', href: '/leads' });
      trail.push({ label: dynamicBreadcrumb?.entityName || currentTitle });
      return trail;
    }

    if (/^\/admin\/tickets\/[^/]+$/.test(path)) {
      groupTitle = groupTitle || 'Service Desk';
      trail.push({ label: groupTitle });
      trail.push({ label: 'Tickets', href: '/admin/tickets' });
      trail.push({ label: dynamicBreadcrumb?.entityName || currentTitle });
      return trail;
    }

    if (groupTitle && groupTitle.toLowerCase() !== currentTitle.toLowerCase()) {
      trail.push({ label: groupTitle });
    }

    const segments = path.split('/').filter(Boolean);
    if (segments.length >= 2) {
      let accumulated = '';
      for (let i = 0; i < segments.length - 1; i++) {
        accumulated += `/${segments[i]}`;
        const known = PINNABLE_ITEMS[accumulated];
        if (known?.label) {
          const alreadyAdded = trail.some((item) => item.label.toLowerCase() === known.label.toLowerCase());
          if (!alreadyAdded && known.label.toLowerCase() !== currentTitle.toLowerCase()) {
            trail.push({ label: known.label, href: accumulated });
          }
        }
      }
    }

    if (dynamicBreadcrumb?.entityName && dynamicBreadcrumb.entityName.toLowerCase() !== currentTitle.toLowerCase()) {
      trail.push({ label: dynamicBreadcrumb.entityName, href: dynamicBreadcrumb.entityHref });
    }

    if (path !== '/' && currentTitle) {
      trail.push({ label: currentTitle });
    } else if (path === '/') {
      trail.push({ label: 'Dashboard' });
    }

    return trail;
  };

  const ALL_NAV_GROUPS = [
    'pinned',
    'my-franchise-group',
    'search-ai',
    'dashboards',
    'sales-crm',
    'customer-success-group',
    'field-logistics',
    'marketing-group',
    'finance-accounting',
    'debt-management',
    'partners-group',
    'products-usage',
    'service-desk',
    'ops-history',
    'analytics-reports',
    'network-group',
  ];

  const [singleExpandMode, setSingleExpandMode] = useState<boolean>(true);
  const navFilterInputRef = useRef<HTMLInputElement>(null);

  const isGroupCollapsedWithState = (groupId: string, stateObj: Record<string, boolean>): boolean => {
    if (stateObj[groupId] !== undefined) {
      return stateObj[groupId];
    }
    if (groupId === 'pinned') {
      return pinnedPaths.length === 0;
    }
    if (groupId === 'my-franchise-group') {
      return false; // Always open 'My Franchise' by default for Franchisees
    }
    const activeGroup = getActiveGroupForPath(pathname);
    if (activeGroup === groupId) {
      return false; // Auto-open active group on load when expanded
    }
    return true; // Collapse other groups by default when expanded
  };

  const isGroupCollapsed = (groupId: string): boolean => {
    return isGroupCollapsedWithState(groupId, collapsedGroups);
  };

  useEffect(() => {
    try {
      const savedSingleMode = localStorage.getItem('prospectplus_sidebar_single_expand');
      const isSingle = savedSingleMode !== null ? savedSingleMode === 'true' : true;
      setSingleExpandMode(isSingle);

      const savedCollapsed = localStorage.getItem('prospectplus_collapsed_groups');
      if (savedCollapsed) {
        const parsed = JSON.parse(savedCollapsed);
        if (isSingle) {
          const activeGroup = getActiveGroupForPath(pathname);
          const sanitized: Record<string, boolean> = { ...parsed };
          let foundOpen = false;
          ALL_NAV_GROUPS.forEach(g => {
            if (g === 'pinned') return;
            if (activeGroup && g === activeGroup) {
              sanitized[g] = false;
              foundOpen = true;
            } else if (!foundOpen && parsed[g] === false && !activeGroup) {
              sanitized[g] = false;
              foundOpen = true;
            } else {
              sanitized[g] = true;
            }
          });
          setCollapsedGroups(sanitized);
        } else {
          setCollapsedGroups(parsed);
        }
      }
    } catch { }
  }, []);

  // When navigating to a new page, ensure its parent group opens (and if in Single-Group mode, auto-close other groups)
  useEffect(() => {
    if (!pathname) return;
    const activeGroup = getActiveGroupForPath(pathname);
    if (!activeGroup) return;

    setCollapsedGroups(prev => {
      const nextState: Record<string, boolean> = { ...prev };
      if (singleExpandMode) {
        ALL_NAV_GROUPS.forEach(g => {
          if (g !== 'pinned') {
            nextState[g] = g !== activeGroup;
          }
        });
        nextState[activeGroup] = false;
      } else {
        nextState[activeGroup] = false;
      }
      try {
        localStorage.setItem('prospectplus_collapsed_groups', JSON.stringify(nextState));
      } catch { }
      return nextState;
    });
  }, [pathname, singleExpandMode]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups(prev => {
      const isCurrentlyCollapsed = isGroupCollapsedWithState(groupId, prev);
      const nextCollapsedState = !isCurrentlyCollapsed;
      let newState: Record<string, boolean>;

      if (singleExpandMode && !nextCollapsedState && groupId !== 'pinned') {
        // In accordion / single-expand mode, opening one group collapses all other non-pinned groups
        newState = { ...prev };
        ALL_NAV_GROUPS.forEach(g => {
          if (g !== 'pinned') {
            newState[g] = g !== groupId;
          }
        });
        newState[groupId] = false;
      } else {
        newState = { ...prev, [groupId]: nextCollapsedState };
      }

      try {
        localStorage.setItem('prospectplus_collapsed_groups', JSON.stringify(newState));
      } catch { }
      return newState;
    });
  };

  const areMostGroupsCollapsed = ALL_NAV_GROUPS.filter(g => g !== 'pinned').every(g => isGroupCollapsed(g));

  const toggleAllGroups = () => {
    const openNonPinnedCount = ALL_NAV_GROUPS.filter(g => g !== 'pinned' && !isGroupCollapsed(g)).length;
    const shouldCollapseAll = openNonPinnedCount > 0;
    const newState: Record<string, boolean> = {};

    ALL_NAV_GROUPS.forEach(g => {
      if (g === 'pinned') {
        newState[g] = isGroupCollapsed('pinned');
      } else {
        newState[g] = shouldCollapseAll;
      }
    });

    if (!shouldCollapseAll && singleExpandMode) {
      // If user explicitly clicks Expand All, switch off singleExpandMode so all groups can stay open
      setSingleExpandMode(false);
      try {
        localStorage.setItem('prospectplus_sidebar_single_expand', 'false');
      } catch { }
    }

    setCollapsedGroups(newState);
    try {
      localStorage.setItem('prospectplus_collapsed_groups', JSON.stringify(newState));
    } catch { }
  };

  const toggleSingleExpandMode = () => {
    const next = !singleExpandMode;
    setSingleExpandMode(next);
    try {
      localStorage.setItem('prospectplus_sidebar_single_expand', String(next));
    } catch { }

    if (next) {
      const activeGroup = getActiveGroupForPath(pathname);
      setCollapsedGroups(prev => {
        const firstOpenGroup = ALL_NAV_GROUPS.find(g => g !== 'pinned' && !isGroupCollapsedWithState(g, prev));
        const groupToKeepOpen = activeGroup || firstOpenGroup || null;
        const newState: Record<string, boolean> = { ...prev };
        ALL_NAV_GROUPS.forEach(g => {
          if (g !== 'pinned') {
            newState[g] = g !== groupToKeepOpen;
          }
        });
        try {
          localStorage.setItem('prospectplus_collapsed_groups', JSON.stringify(newState));
        } catch { }
        return newState;
      });
    }
  };

  const DEFAULT_PINNED: string[] = [];
  const [pinnedPaths, setPinnedPaths] = useState<string[]>([]);
  const [showPinModal, setShowPinModal] = useState(false);

  useEffect(() => {
    if (!user || !userProfile) {
      setPinnedPaths([]);
      return;
    }

    const userId = userProfile.uid || user.uid;
    const userPins = userProfile.pinnedNav ?? userProfile.pinnedPaths;

    if (Array.isArray(userPins)) {
      setPinnedPaths(userPins);
      try {
        localStorage.setItem(`prospectplus_pinned_nav_${userId}`, JSON.stringify(userPins));
      } catch { }
      return;
    }

    // Fallback to user-scoped localStorage if not set in user profile yet
    try {
      const saved = localStorage.getItem(`prospectplus_pinned_nav_${userId}`);
      if (saved) {
        setPinnedPaths(JSON.parse(saved));
      } else {
        setPinnedPaths([]);
      }
    } catch {
      setPinnedPaths([]);
    }
  }, [user, userProfile]);

  const togglePinItem = (href: string) => {
    if (!user && !userProfile) return;
    const userId = userProfile?.uid || user?.uid;

    setPinnedPaths(prev => {
      let updated: string[];
      if (prev.includes(href)) {
        updated = prev.filter(p => p !== href);
      } else {
        updated = [...prev, href];
      }

      if (userId) {
        try {
          localStorage.setItem(`prospectplus_pinned_nav_${userId}`, JSON.stringify(updated));
        } catch { }
      }

      if (user && userProfile && updateUserProfile) {
        updateUserProfile({ pinnedNav: updated, pinnedPaths: updated });
      }

      return updated;
    });
  };

  const PINNABLE_ITEMS: Record<string, { label: string; category: string; icon: React.ElementType; href: string }> = {
    // Search & AI
    '/account-lookup': { label: 'Universal Lookup', category: 'Search & AI', icon: Search, href: '/account-lookup' },
    '/ask': { label: 'Ask Prospect+', category: 'Search & AI', icon: Sparkles, href: '/ask' },

    // Dashboards & Financial
    '/admin/dashboard': { label: 'Executive Dashboard', category: 'Dashboards', icon: LayoutDashboard, href: '/admin/dashboard' },
    '/approvals': { label: 'Approvals Center', category: 'Dashboards', icon: ShieldCheck, href: '/approvals' },
    '/admin/chart-of-accounts': { label: 'Chart of Accounts & GL', category: 'Finance & Accounting', icon: BookOpen, href: '/admin/chart-of-accounts' },
    '/admin/franchisee-commission': { label: 'Franchisee Commission', category: 'Finance & Accounting', icon: Receipt, href: '/admin/franchisee-commission' },
    '/financial-reporting': { label: 'Financial Management Report', category: 'Finance & Accounting', icon: TrendingUp, href: '/financial-reporting' },
    '/admin/debt-reporting': { label: 'Debt Collections Report', category: 'Finance & Accounting', icon: BarChart3, href: '/admin/debt-reporting' },
    '/admin/customer-invoicing': { label: 'Customer Invoicing', category: 'Finance & Accounting', icon: DollarSign, href: '/admin/customer-invoicing' },
    '/admin/invoicing-completion': { label: 'Invoicing Completion', category: 'Finance & Accounting', icon: CheckCircle2, href: '/admin/invoicing-completion' },
    '/admin/invoice-rate-changes': { label: 'Invoice Rate Changes', category: 'Finance & Accounting', icon: History, href: '/admin/invoice-rate-changes' },
    '/admin/invoice-templates': { label: 'Invoice Templates', category: 'Finance & Accounting', icon: Bookmark, href: '/admin/invoice-templates' },
    '/admin/invoices': { label: 'Invoices & Credits', category: 'Finance & Accounting', icon: Receipt, href: '/admin/invoices' },
    '/admin/invoice-pdf-requests': { label: 'Invoice PDF Approvals', category: 'Finance & Accounting', icon: ShieldCheck, href: '/admin/invoice-pdf-requests' },
    '/admin/debt-management/overview': { label: 'Debt Overview', category: 'Debt Management', icon: LayoutDashboard, href: '/admin/debt-management/overview' },
    '/admin/debt-management': { label: 'Debt Management & Collections', category: 'Debt Management', icon: PhoneCall, href: '/admin/debt-management' },
    '/admin/accounts-enquiries': { label: 'Accounts Enquiries', category: 'Debt Management', icon: Mail, href: '/admin/accounts-enquiries' },
    '/admin/mailbox': { label: 'AI Mailbox', category: 'Dashboards', icon: Sparkles, href: '/admin/mailbox' },

    // Sales & CRM
    '/leads/new': { label: 'New Lead', category: 'Sales & CRM', icon: PlusCircle, href: '/leads/new' },
    '/leads': { label: 'Outbound Leads', category: 'Sales & CRM', icon: Briefcase, href: '/leads' },
    '/inbound-leads': { label: 'Inbound Leads', category: 'Sales & CRM', icon: Inbox, href: '/inbound-leads' },
    '/franchisee-leads': { label: 'All Leads', category: 'Sales & CRM', icon: Briefcase, href: '/franchisee-leads' },
    '/franchisee-home': { label: 'Franchisee Home', category: 'My Franchise', icon: Home, href: '/franchisee-home' },
    '/my-franchise': { label: 'My Franchise Profile', category: 'My Franchise', icon: Store, href: '/my-franchise' },
    '/franchisee/operators': { label: 'Operators Directory', category: 'My Franchise', icon: Users, href: '/franchisee/operators' },
    '/franchisee/leave-register': { label: 'Franchisee Leave Register', category: 'Network', icon: CalendarOff, href: '/franchisee/leave-register' },
    '/franchisee/leave-coverage': { label: 'Leave & Coverage Tracker', category: 'Network', icon: ShieldCheck, href: '/franchisee/leave-coverage' },
    '/operations/run-schedules': { label: 'Customer Run Schedules', category: 'Operations & History', icon: Clock, href: '/operations/run-schedules' },
    '/franchisee/update-details': { label: 'Contact & 2FA', category: 'My Franchise', icon: KeyRound, href: '/franchisee/update-details' },
    '/admin/marketing/import-leads': { label: 'Import Leads', category: 'Sales & CRM', icon: PlusCircle, href: '/admin/marketing/import-leads' },
    '/franchisee-lead-verification': { label: 'Franchisee Lead Review', category: 'Sales & CRM', icon: UserCheck, href: '/franchisee-lead-verification' },
    '/admin/in-review-leads': { label: 'In Review Leads', category: 'Sales & CRM', icon: ClipboardCheck, href: '/admin/in-review-leads' },
    '/admin/mass-link-customers': { label: 'Mass Link Customers', category: 'Sales & CRM', icon: Network, href: '/admin/mass-link-customers' },
    '/admin/all-leads': { label: 'Master Leads Directory', category: 'Sales & CRM', icon: Layers, href: '/admin/all-leads' },
    '/admin/unassigned-leads': { label: 'Unassigned Leads', category: 'Sales & CRM', icon: ListTodo, href: '/admin/unassigned-leads' },
    '/leads/archive': { label: 'Archived Leads', category: 'Sales & CRM', icon: Archive, href: '/leads/archive' },
    '/account-manager/overview': { label: 'AM Overview', category: 'Sales & CRM', icon: LayoutDashboard, href: '/account-manager/overview' },
    '/account-manager/pipeline': { label: 'AM Pipeline', category: 'Sales & CRM', icon: ListTodo, href: '/account-manager/pipeline' },
    '/account-manager/escalations': { label: 'AM Escalations', category: 'Sales & CRM', icon: UserCheck, href: '/account-manager/escalations' },
    '/multisites': { label: 'MultiSites', category: 'Sales & CRM', icon: Network, href: '/multisites' },
    '/signed-customers': { label: 'Signed Customers', category: 'Sales & CRM', icon: Star, href: '/signed-customers' },
    '/sales-commission': { label: 'Sales Commission Signups', category: 'Sales & CRM', icon: DollarSign, href: '/sales-commission' },
    '/lost-customers': { label: 'Lost Customers', category: 'Sales & CRM', icon: UserX, href: '/lost-customers' },

    // Customer Success
    '/customer-success/overview': { label: 'CS Overview', category: 'Customer Success', icon: LayoutDashboard, href: '/customer-success/overview' },
    '/customer-success/onboarding': { label: 'Onboarding Requests', category: 'Customer Success', icon: CalendarCheck, href: '/customer-success/onboarding' },
    '/customer-success/pipeline': { label: 'CS Pipeline', category: 'Customer Success', icon: ListTodo, href: '/customer-success/pipeline' },
    '/customer-success/requests': { label: 'CS Requests', category: 'Customer Success', icon: ListTodo, href: '/customer-success/requests' },
    '/customer-success/reporting': { label: 'CS Reporting', category: 'Customer Success', icon: BarChart3, href: '/customer-success/reporting' },
    '/customer-success/cancellation-reporting': { label: 'Cancellation Reporting', category: 'Customer Success', icon: TrendingDown, href: '/customer-success/cancellation-reporting' },
    '/customer-success/churn-risk': { label: 'Churn-Risk Early Warning', category: 'Customer Success', icon: ShieldAlert, href: '/customer-success/churn-risk' },

    // Field & Logistics
    '/field-sales': { label: 'Door-to-Door', category: 'Field & Logistics', icon: Briefcase, href: '/field-sales' },
    '/capture-visit': { label: 'Capture Visit', category: 'Field & Logistics', icon: PlusCircle, href: '/capture-visit' },
    '/visit-notes': { label: 'Visit Notes', category: 'Field & Logistics', icon: FileText, href: '/visit-notes' },
    '/saved-routes': { label: 'Saved Routes', category: 'Field & Logistics', icon: Save, href: '/saved-routes' },
    '/prospecting-areas': { label: 'Prospecting Areas', category: 'Field & Logistics', icon: LayoutGrid, href: '/prospecting-areas' },
    '/field-sales/schedules': { label: 'Team Schedules', category: 'Field & Logistics', icon: Clock, href: '/field-sales/schedules' },
    '/completed-routes': { label: 'Completed Routes', category: 'Field & Logistics', icon: CheckCircle2, href: '/completed-routes' },
    '/leads/map': { label: 'Route Planner Map', category: 'Field & Logistics', icon: Map, href: '/leads/map' },

    // Marketing
    '/admin/marketing/lead-campaigns': { label: 'Lead Campaigns', category: 'Marketing', icon: Tag, href: '/admin/marketing/lead-campaigns' },
    '/admin/marketing/campaigns': { label: 'Campaigns & Queues', category: 'Marketing', icon: Mail, href: '/admin/marketing/campaigns' },
    '/admin/marketing/surveys': { label: 'Surveys & Feedback', category: 'Marketing', icon: ClipboardCheck, href: '/admin/marketing/surveys' },
    '/admin/marketing/nurture-journeys': { label: 'Nurture Journeys', category: 'Marketing', icon: Settings, href: '/admin/marketing/nurture-journeys' },
    '/admin/marketing/nurture-report': { label: 'Nurture Reporting', category: 'Marketing', icon: BarChart2, href: '/admin/marketing/nurture-report' },
    '/admin/marketing': { label: 'Templates & Library', category: 'Marketing', icon: FileText, href: '/admin/marketing' },
    '/admin/marketing/analytics': { label: 'Real-Time Analytics', category: 'Marketing', icon: BarChart3, href: '/admin/marketing/analytics' },
    '/admin/marketing/lists': { label: 'Marketing Lists', category: 'Marketing', icon: ListFilter, href: '/admin/marketing/lists' },
    '/admin/marketing/suppressions': { label: 'Opt-Outs & Suppressions', category: 'Marketing', icon: ShieldAlert, href: '/admin/marketing/suppressions' },
    '/admin/brand-bot': { label: 'Brand Bot', category: 'Marketing', icon: Settings, href: '/admin/brand-bot' },

    // Partners
    '/lpo-leads': { label: 'Participating LPOs', category: 'Partners', icon: Building, href: '/lpo-leads' },
    '/lpo-opportunities': { label: 'Shared Opportunities', category: 'Partners', icon: ArrowUpRight, href: '/lpo-opportunities' },
    '/lpo-reporting': { label: 'LPO.Plus Reporting', category: 'Partners', icon: BarChart3, href: '/lpo-reporting' },

    // Products & Usage
    '/scans': { label: 'Scan Events', category: 'Products & Usage', icon: Package, href: '/scans' },
    '/scans/parcel-insights': { label: 'Parcel Statistics', category: 'Products & Usage', icon: BarChart3, href: '/scans/parcel-insights' },
    '/scans/top-users': { label: 'Top Users', category: 'Products & Usage', icon: Star, href: '/scans/top-users' },
    '/scans/top-users/contact-report': { label: 'Top Users Contact Report', category: 'Products & Usage', icon: Phone, href: '/scans/top-users/contact-report' },

    // Service Desk
    '/admin/tickets/overview': { label: 'Service Desk Overview', category: 'Service Desk', icon: LayoutDashboard, href: '/admin/tickets/overview' },
    '/admin/tickets': { label: 'All Tickets', category: 'Service Desk', icon: Ticket, href: '/admin/tickets' },
    '/admin/tickets/create': { label: 'Create Ticket', category: 'Service Desk', icon: PlusCircle, href: '/admin/tickets/create' },
    '/admin/tickets/extract': { label: 'Barcode & Notes Extractor', category: 'Service Desk', icon: Barcode, href: '/admin/tickets/extract' },
    '/admin/tickets/operations': { label: 'Operations Tickets', category: 'Service Desk', icon: Settings, href: '/admin/tickets/operations' },
    '/admin/tickets/it': { label: 'IT Tickets', category: 'Service Desk', icon: Laptop, href: '/admin/tickets/it' },
    '/admin/tickets/archived': { label: 'Archived Tickets', category: 'Service Desk', icon: Archive, href: '/admin/tickets/archived' },

    // Operations & History
    '/appointments': { label: 'All Appointments', category: 'Operations & History', icon: Calendar, href: '/appointments' },
    '/operations/training-appointments': { label: 'Franchisee Training', category: 'Operations & History', icon: CalendarCheck, href: '/operations/training-appointments' },
    '/my-inbound-calls': { label: 'My Inbound Calls', category: 'Operations & History', icon: PhoneIncoming, href: '/my-inbound-calls' },
    '/calls': { label: 'All Calls', category: 'Operations & History', icon: Phone, href: '/calls' },
    '/reports/virtual-assistant': { label: 'Virtual Assistant Calls', category: 'Operations & History', icon: PhoneCall, href: '/reports/virtual-assistant' },
    '/unassigned-calls': { label: 'Unassigned Calls', category: 'Operations & History', icon: HelpCircle, href: '/unassigned-calls' },
    '/transcripts': { label: 'All Transcripts', category: 'Operations & History', icon: FileText, href: '/transcripts' },
    '/check-ins': { label: 'Check-ins', category: 'Operations & History', icon: CheckSquare, href: '/check-ins' },

    // Analytics & Reports
    '/report-builder': { label: 'Report Builder', category: 'Analytics & Reports', icon: ListFilter, href: '/report-builder' },
    '/sales-snapshot': { label: 'Sales Snapshot', category: 'Analytics & Reports', icon: Layers, href: '/sales-snapshot' },
    '/reports': { label: 'Outbound Reporting', category: 'Analytics & Reports', icon: BarChart2, href: '/reports' },
    '/appointment-reporting': { label: 'Appointment Reporting', category: 'Analytics & Reports', icon: CalendarCheck, href: '/appointment-reporting' },
    '/outbound-dialer-performance': { label: 'Outbound Dialer Performance', category: 'Analytics & Reports', icon: Users, href: '/outbound-dialer-performance' },
    '/inbound-reporting': { label: 'Inbound Reporting', category: 'Analytics & Reports', icon: Inbox, href: '/inbound-reporting' },
    '/reports/missed-calls': { label: 'Missed Calls Report', category: 'Analytics & Reports', icon: PhoneMissed, href: '/reports/missed-calls' },
    '/multisite-reporting': { label: 'MultiSite Reporting', category: 'Analytics & Reports', icon: Network, href: '/multisite-reporting' },
    '/localmile-trial-reporting': { label: 'LocalMile Trial Report', category: 'Analytics & Reports', icon: Activity, href: '/localmile-trial-reporting' },
    '/shipmate-trial-reporting': { label: 'ShipMate Trial Report', category: 'Analytics & Reports', icon: Activity, href: '/shipmate-trial-reporting' },
    '/account-manager/reports': { label: 'AM Reporting', category: 'Analytics & Reports', icon: BarChart3, href: '/account-manager/reports' },
    '/revenue-analysis': { label: 'Revenue Analysis', category: 'Analytics & Reports', icon: DollarSign, href: '/revenue-analysis' },
    '/admin/tickets/reporting': { label: 'Ticket Reporting', category: 'Analytics & Reports', icon: BarChart2, href: '/admin/tickets/reporting' },
    '/scans/report': { label: 'Scan Reporting', category: 'Analytics & Reports', icon: BarChart2, href: '/scans/report' },
    '/field-activity-report': { label: 'Field Activity Report', category: 'Analytics & Reports', icon: BarChart3, href: '/field-activity-report' },
    '/admin/deployments': { label: 'Deployment History', category: 'Analytics & Reports', icon: MapPin, href: '/admin/deployments' },
    '/admin/franchisee-invoicing': { label: 'Franchisee Invoicing', category: 'Analytics & Reports', icon: DollarSign, href: '/admin/franchisee-invoicing' },
    '/admin/accounts-enquiries/reporting': { label: 'Accounts Enquiries Report', category: 'Analytics & Reports', icon: BarChart3, href: '/admin/accounts-enquiries/reporting' },

    // Network
    '/admin/partner-locations': { label: 'Partner Locations', category: 'Network', icon: MapPin, href: '/admin/partner-locations' },
    '/admin/franchisees/directory': { label: 'Franchisees Directory', category: 'Network', icon: Building, href: '/admin/franchisees/directory' },
    '/admin/franchisees/presales': { label: 'Territory Presales', category: 'Network', icon: Tag, href: '/admin/franchisees/presales' },
    '/operations/franchise-prospects': { label: 'Franchise Prospects', category: 'Network', icon: UserCheck, href: '/operations/franchise-prospects' },
    '/admin/franchisees/operators': { label: 'Operators Directory', category: 'Network', icon: Users, href: '/admin/franchisees/operators' },
    '/admin/franchisees/territory-map': { label: 'Franchisee Territory Map', category: 'Network', icon: Map, href: '/admin/franchisees/territory-map' },
    '/admin/franchisees/suburb-mapping': { label: 'Suburb & Lodgement Mapping', category: 'Network', icon: MapPin, href: '/admin/franchisees/suburb-mapping' },
    '/admin/services': { label: 'Invoicing Services', category: 'Settings', icon: Package, href: '/admin/services' },
    '/admin/products': { label: 'Invoicing Products', category: 'Settings', icon: Box, href: '/admin/products' },
    '/admin/surcharges-fees': { label: 'Surcharges & Fees', category: 'Settings', icon: Percent, href: '/admin/surcharges-fees' },
    '/admin/non-customer-items': { label: 'Non-Customer Items', category: 'Settings', icon: ShieldAlert, href: '/admin/non-customer-items' },
    '/admin/settings/cancellation-reasons': { label: 'Cancellation Hierarchy', category: 'Settings', icon: ListTree, href: '/admin/settings/cancellation-reasons' },
    '/admin/api-logs': { label: 'API & Webhook Logs', category: 'Settings', icon: Activity, href: '/admin/api-logs' },
  };

  const toggleExpand = (key: string) => {
    setExpandedStates(prev => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (pathname) {
      if (pathname.startsWith('/admin/settings') || pathname.startsWith('/admin/services') || pathname.startsWith('/admin/products') || pathname.startsWith('/admin/login-report') || pathname.startsWith('/admin/app-tickets') || pathname.startsWith('/admin/api-logs') || pathname.startsWith('/admin/data') || pathname.startsWith('/admin/locations/import')) {
        setExpandedStates(prev => ({ ...prev, 'admin-settings': true }));
      }
    }
  }, [pathname]);

  const EXACT_ACTIVE_PATHS = new Set([
    '/leads',
    '/admin/tickets',
    '/admin/debt-management',
    '/admin/marketing',
    '/scans',
    '/scans/top-users',
    '/admin/accounts-enquiries',
    '/reports',
    '/admin/settings',
  ]);

  const isActive = (path: string) => {
    if (EXACT_ACTIVE_PATHS.has(path)) {
      return pathname === path;
    }
    return pathname === path || pathname.startsWith(`${path}/`);
  }



  const handleSignOut = async () => {
    await signOut()
  }

  const handlePasswordReset = async () => {
    if (!user?.email) {
      toast({
        title: "Error",
        description: "No email address associated with your account.",
        variant: "destructive",
      })
      return
    }
    try {
      setIsResettingPassword(true)
      await sendPasswordReset(user.email)
      toast({
        title: "Password Reset Link Sent",
        description: `A password reset link has been emailed to ${user.email}. Please check your inbox.`,
      })
    } catch (error: any) {
      console.error("Error sending password reset email:", error)
      toast({
        title: "Failed to Send Reset Link",
        description: error?.message || "An error occurred while requesting a password reset.",
        variant: "destructive",
      })
    } finally {
      setIsResettingPassword(false)
    }
  }

  const isAuthPage = pathname === '/signin' || pathname === '/signup' || pathname === '/verify-email' || pathname.startsWith('/verify-email') || pathname === '/reset-password' || pathname.startsWith('/reset-password') || pathname.startsWith('/__/auth/action') || pathname.startsWith('/auth/action');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (user && !isAuthPage) {
        document.body.classList.add('logged-in');
      } else {
        document.body.classList.remove('logged-in');
      }
    }
  }, [user, isAuthPage]);

  // DAILY SESSION & DEPLOYMENT CHECK
  useEffect(() => {
    if (loading || isAuthPage || !user || !userProfile || isImpersonating) {
      return;
    }

    const checkDeploymentAndSession = async () => {
      if (userProfile.disabled) {
        console.log("[Auth] User is disabled. Signing out...");
        localStorage.removeItem('session_init_time');
        await signOut();
        return;
      }

      // 1. Session Revocation (Force Logout) Logic
      const sessionInitTime = localStorage.getItem('session_init_time');
      if (!sessionInitTime) {
        localStorage.setItem('session_init_time', new Date().toISOString());
      } else {
        // @ts-ignore - forceLogoutAt is added to UserProfile
        if (userProfile.forceLogoutAt) {
          // @ts-ignore
          const forceLogoutDate = new Date(userProfile.forceLogoutAt).getTime();
          const sessionDate = new Date(sessionInitTime).getTime();

          if (forceLogoutDate > sessionDate) {
            console.log("[Auth] Session revoked by admin. Signing out...");
            localStorage.removeItem('session_init_time');
            await signOut();
            return;
          }
        }
      }

      // 2. Universal Daily Reset (Sydney Time Midnight Logout)
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
      const lastSessionDay = localStorage.getItem('last_session_day');

      if (lastSessionDay && lastSessionDay !== today) {
        localStorage.removeItem('last_session_day');
        localStorage.removeItem('session_init_time');
        localStorage.removeItem('deployment_skipped_date'); // Reset skip on new day
        console.log("[Auth] Day transition detected. Signing out...");
        await signOut();
        return;
      }

      localStorage.setItem('last_session_day', today);

      // 3. Field Sales Specific Logic (Deployment prompt)
      const isFieldSales = userProfile.activeRole === 'Field Sales';
      if (isFieldSales) {
        const deployment = await getTodayDeploymentForUser(userProfile.uid);
        if (!deployment) {
          setHasMissingDeployment(true);
          // Check if they've already skipped today
          const skippedDate = localStorage.getItem('deployment_skipped_date');
          if (skippedDate !== today) {
            setShowAreaLog(true);
          }
        } else {
          setHasMissingDeployment(false);
        }
      }
    };

    checkDeploymentAndSession();

    // Listen to focus and visibility changes to check immediately on tab reactivations
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkDeploymentAndSession();
      }
    };
    window.addEventListener('focus', checkDeploymentAndSession);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('focus', checkDeploymentAndSession);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, userProfile, isAuthPage, signOut, loading, pathname, isImpersonating]);

  // 2-HOUR INACTIVITY AUTO-LOGOUT CHECK
  useEffect(() => {
    if (loading || isAuthPage || !user) return;

    const INACTIVITY_TIMEOUT = 2 * 60 * 60 * 1000; // 2 hours in ms
    let checkInterval: NodeJS.Timeout;
    let lastUpdate = 0;

    const getLastActivity = () => {
      const stored = localStorage.getItem('last_activity_time');
      return stored ? parseInt(stored, 10) : Date.now();
    };

    const updateActivity = () => {
      const now = Date.now();
      // Throttle updates to local storage (once every 10 seconds)
      if (now - lastUpdate > 10000) {
        localStorage.setItem('last_activity_time', now.toString());
        lastUpdate = now;
      }
    };

    const checkInactivity = async () => {
      const lastActivity = getLastActivity();
      const now = Date.now();
      if (now - lastActivity > INACTIVITY_TIMEOUT) {
        console.log("[Auth] User inactive for more than 2 hours. Logging out...");
        localStorage.removeItem('last_activity_time');
        clearInterval(checkInterval);
        await signOut();
      }
    };

    // Run initial check
    checkInactivity();

    // Event listeners for user activity
    const activityEvents = ['mousemove', 'mousedown', 'keypress', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach(event => {
      window.addEventListener(event, updateActivity);
    });

    // Check every 10 seconds
    checkInterval = setInterval(checkInactivity, 10000);

    // Also check when tab becomes visible/active again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkInactivity();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      activityEvents.forEach(event => {
        window.removeEventListener(event, updateActivity);
      });
      clearInterval(checkInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, loading, isAuthPage, signOut]);

  const [hasPendingMonthlyInvoicing, setHasPendingMonthlyInvoicing] = useState(false);

  useEffect(() => {
    if (!userProfile || isSuperAdmin || isAuthPage) {
      setHasPendingMonthlyInvoicing(false);
      return;
    }
    const roleLower = String(userProfile.activeRole || userProfile.role || '').toLowerCase();
    if (roleLower !== 'franchisee') {
      setHasPendingMonthlyInvoicing(false);
      return;
    }

    const linked = Array.isArray(userProfile.linkedFranchisees) ? userProfile.linkedFranchisees : [];
    const activeId = (userProfile as any).activeFranchiseeId || userProfile.franchiseeId;
    const matchedLinked = linked.find((f) => f?.franchiseeId === activeId) || linked[0];
    const franName = String(matchedLinked?.franchiseeName || userProfile.franchisee || '').trim();
    if (!franName) return;

    const now = new Date();
    const targetDate = now.getDate() <= 14 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
    const billingMonth = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}`;

    let isMounted = true;
    fetch(
      `/api/invoices/complete-month?franchisee=${encodeURIComponent(
        franName
      )}&billingMonth=${encodeURIComponent(billingMonth)}`,
      { cache: 'no-store' }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!isMounted || !data) return;
        setHasPendingMonthlyInvoicing(!data.completed);
      })
      .catch(() => { });

    return () => {
      isMounted = false;
    };
  }, [userProfile, isSuperAdmin, isAuthPage, pathname]);

  const formatAustralianPhoneNumber = (phoneNumber: string) => {
    if (!phoneNumber) return '';
    const digits = phoneNumber.replace(/\D/g, '');
    if (digits.startsWith('61')) {
      const localPart = digits.substring(2);
      if (localPart.length === 9) return `+61 ${localPart.substring(0, 3)} ${localPart.substring(3, 6)} ${localPart.substring(6, 9)}`;
      if (localPart.length === 10) return `+61 ${localPart.substring(0, 2)} ${localPart.substring(2, 6)} ${localPart.substring(6, 10)}`;
      return `+${digits}`;
    }
    if (digits.startsWith('0')) {
      const localPart = digits.substring(1);
      if (localPart.length === 9) return `+61 ${localPart.substring(0, 3)} ${localPart.substring(3, 6)} ${localPart.substring(6, 9)}`;
      if (localPart.length === 10) return `+61 ${localPart.substring(0, 2)} ${localPart.substring(2, 6)} ${localPart.substring(6, 10)}`;
    }
    return phoneNumber;
  };

  const handleCalendlyClick = () => {
    if (userProfile?.linkedSalesRep) {
      const rep = salesReps.find(r => r.name === userProfile.linkedSalesRep);
      if (rep) {
        const url = new URL(rep.url);
        window.open(url.toString(), '_blank');
      }
    }
  };


  if (
    isAuthPage ||
    pathname.startsWith('/verify-email') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/__/auth/action') ||
    pathname.startsWith('/auth/action') ||
    pathname.startsWith('/customer-request') ||
    pathname.startsWith('/scf') ||
    pathname.startsWith('/sof') ||
    pathname.startsWith('/lpo-opportunity') ||
    pathname.startsWith('/hotel-leads') ||
    pathname.startsWith('/book') ||
    pathname.startsWith('/localmile-registration') ||
    pathname.startsWith('/deed-of-variation') ||
    pathname.startsWith('/confidentiality-deed') ||
    pathname.startsWith('/fact-sheet') ||
    pathname.startsWith('/key-fact-sheet') ||
    pathname.startsWith('/eoi') ||
    pathname.startsWith('/franchisee-im') ||
    pathname.startsWith('/franchisee/update-details') ||
    (pathname.startsWith('/franchisee/leave-register') && !user) ||
    pathname.startsWith('/privacy-policy') ||
    pathname.startsWith('/terms') ||
    pathname.startsWith('/accept-terms') ||
    pathname.startsWith('/surcharge-offer') ||
    pathname.startsWith('/survey')
  ) {
    return <main className="flex min-h-svh flex-1 flex-col bg-[#d0dfcd]">{children}</main>;
  }

  if (isSigningOut) return <FullScreenLoader message="Signing out..." />;
  if (isSigningIn) return <FullScreenLoader message="Signing in..." />;
  if (isSwitchingFranchisee) return <FullScreenLoader mode="fullscreen" message="Switching Franchise..." />;

  if (loading || isMobile === null) {
    return <FullScreenLoader mode="fullscreen" message="Loading application..." />;
  }

  const canViewD2D = canView('fieldSalesD2D');
  const canViewReporting = canView('reporting');
  const canViewHistory = canView('historyAppointments') || canView('historyCallsTranscripts') || canView('checkIns');
  const canCreateLead = canView('newLead');
  const canCaptureVisit = canView('captureVisit');
  const canProcessVisits = canView('visitNotes');
  const canViewVisits = canCaptureVisit || canProcessVisits;
  const canViewInbound = canView('inboundLeads');
  const canViewInboundReporting = canView('inboundReporting');
  const canViewMultiSiteReporting = canView('multisiteReporting');


  const isFranchiseeRole = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee';
  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isCsOrSuccessRole = activeRoleNorm === 'customer service' || activeRoleNorm === 'customer success';
  const isMarketingSpecialist = isMarketingSpecialistRole(userProfile);
  const canViewMarketingGroup = canView('marketingGroup');
  const canViewFieldSalesD2D = canView('fieldSalesD2D');
  const canViewFieldSalesMap = (!isFranchiseeRole || isExplicitUserGrant('routesCoverage')) && canView('routesCoverage');
  const canViewFieldSalesGroup = canViewFieldSalesD2D || canViewVisits || canViewFieldSalesMap || canViewD2D;
  const canViewLeadManagementOutbound = canView('outboundLeads');
  const canViewLeadManagementArchive = canView('archivedLeads');
  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user' || userProfile?.role === 'user';
  const canImportLeads = canView('importLeads');
  const canViewFranchiseeVerification = canView('franchiseeVerification');
  const canViewHistoryAppointments = canView('historyAppointments');
  const canViewHistoryCallsTranscripts = canView('historyCallsTranscripts');
  const activeRoleLower = (userProfile?.activeRole as string)?.toLowerCase() || '';
  const isOperationsRole = activeRoleLower === 'operations' || activeRoleLower.includes('operations') || activeRoleLower === 'operations manager';
  const canViewTerritoryMap = (!isFranchiseeRole || isExplicitUserGrant('territoryMap')) && canView('territoryMap');
  const canViewFranchisees = (!isFranchiseeRole || isExplicitUserGrant('franchisees')) && canView('franchisees');
  const canViewAccountManagerPipeline = canView('accountManagerPipeline');
  const canViewMultisite = canView('multisiteReporting') || canViewAccountManagerPipeline;
  const canViewCustomerSuccessPipeline = canView('customerSuccessPipeline');
  const canViewCustomerSuccessReporting = canView('customerSuccessReporting');
  const effectiveUid = userProfile?.uid || user?.uid;
  const canViewCustomerSuccessOnboarding = canView('customerSuccessOnboarding') || effectiveUid === 'Uh71ctLejpg8dietKngBQwnqivI2';
  const canViewScans = canView('scans');
  const canViewCancellationReporting = canView('cancellationReporting');
  const canViewChurnRisk = canView('churnRiskWarning');
  const canViewPostHogReporting = canView('posthogReporting');
  const hasLinkedAircallNumber = !isFranchiseeRole && Boolean(
    (userProfile?.telcodePhoneNumber && userProfile.telcodePhoneNumber.trim().length > 0) ||
    (userProfile?.dialpadPhoneNumber && userProfile.dialpadPhoneNumber.trim().length > 0) ||
    (userProfile?.eightByEightPhoneNumber && userProfile.eightByEightPhoneNumber.trim().length > 0) ||
    userProfile?.telcodeUserId ||
    userProfile?.dialpadUserId ||
    userProfile?.eightByEightExtension
  );
  const canViewTickets = canView('tickets');
  const canViewLpoLeads = canView('lpoLeads');
  const canViewLpoOpportunities = canView('lpoOpportunities');
  const canAccessAsk = canView('askProspectPlus');
  const canAccessLoginReport = !isMarketingSpecialist && canAccessLoginActivity(effectiveUid, isSuperAdmin);
  const activeRoleStr = userProfile?.activeRole as string;
  const isAleynaUser = userProfile?.email?.toLowerCase() === 'aleyna.harnett@mailplus.com.au' || userProfile?.displayName?.toLowerCase().includes('aleyna') || effectiveUid === 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2';
  const canViewAleynaTraining = isSuperAdmin || isAleynaUser || ['admin', 'super user', 'Operations', 'operations', 'Operations Manager', 'operations manager'].includes(activeRoleStr) || isOperationsRole;
  const canViewFranchiseProspects = isSuperAdmin || ['admin', 'super user', 'Operations', 'operations', 'Operations Manager', 'operations manager'].includes(activeRoleStr) || isOperationsRole;
  const isAdmin = isSuperAdmin || activeRoleStr === 'admin' || activeRoleStr === 'super user' || activeRoleStr === 'Sales Manager' || activeRoleStr === 'Marketing Manager' || activeRoleStr === 'Outbound Admin' || activeRoleStr === 'Lead Gen Admin';
  const isMarketingAdmin = isSuperAdmin || activeRoleStr === 'admin' || activeRoleStr === 'super user' || activeRoleStr === 'Marketing Manager' || userProfile?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const canViewMarketingCampaignTools = isMarketingAdmin || isMarketingSpecialist;
  const canViewCampaignsAndQueues = canViewMarketingCampaignTools || activeRoleStr === 'Dashback' || isCsOrSuccessRole;
  const canViewMarketingAnalyticsAndSuppressions = canViewMarketingCampaignTools || activeRoleStr === 'Dashback' || isCsOrSuccessRole || ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'].includes(activeRoleStr);
  const canViewInReviewLeads = canView('inReviewLeads');
  const canViewMassLinkCustomers = Boolean(isSuperAdmin || isMarketingSpecialist);
  const canViewMasterLeadsDirectory = Boolean(isSuperAdmin || isMarketingSpecialist || activeRoleStr === 'admin' || activeRoleStr === 'super user' || activeRoleStr?.toLowerCase() === 'admin' || activeRoleStr?.toLowerCase() === 'superadmin');
  const canViewLeadManagementGroup = canCreateLead || isFranchiseeRole || canViewLeadManagementOutbound || canViewInbound || canViewLeadManagementArchive || canImportLeads || canViewFranchiseeVerification || canViewInReviewLeads || canViewMasterLeadsDirectory;

  const canAccessMailbox = userProfile?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2' || canView('aiMailbox');
  const canViewAppointmentReporting = (!isFranchiseeRole || isExplicitUserGrant('appointmentReporting')) && canView('appointmentReporting');

  const canViewRevenueAnalysis = (!isFranchiseeRole || isExplicitUserGrant('revenueAnalysis')) && (
    canView('revenueAnalysis') ||
    canViewAccountManagerPipeline
  );

  const canViewCustomers = canView('signedCustomers');
  const canViewCustomerInvoicing =
    canView('customerInvoicing') ||
    (isFranchiseeRole && canAccessCustomerInvoicing(userProfile, isSuperAdmin, effectiveUid));
  const canViewInvoicesAndCredits = canAccessInvoicesAndCredits(
    userProfile,
    isSuperAdmin,
    effectiveUid
  );
  const canViewInvoicePdfRequests = isInvoicePdfManager(userProfile, isSuperAdmin);
  const canViewInvoicingCompletion = canAccessInvoicingCompletion(
    userProfile,
    isSuperAdmin,
    effectiveUid
  );
  const canViewInvoiceRateChanges = canAccessInvoiceRateChanges(
    userProfile,
    isSuperAdmin,
    effectiveUid
  );
  const canViewInvoiceTemplates = canManageInvoiceTemplates(
    userProfile,
    isSuperAdmin,
    effectiveUid
  );
  const canAccessAccounting = canView('accountingAndFinance');
  const canAccessInvoicingCatalogItems = canView('invoicingCatalog');
  const canAccessCommission =
    canView('franchiseeCommission') ||
    (isFranchiseeRole && canAccessFranchiseeCommission(userProfile, isSuperAdmin, effectiveUid));
  const canAccessFinReporting =
    canView('financialReporting') ||
    (isFranchiseeRole && canAccessFinancialReporting(userProfile, isSuperAdmin, effectiveUid));
  const canDebt = canView('debtManagement');
  const canAccessDebtReport = canView('debtReporting');
  const canViewRunSchedules = canView('runSchedules');
  const canViewFranchiseeLeaveRegister =
    isSuperAdmin ||
    isFranchiseeRole ||
    canView('franchiseeLeaveRegister');
  const canAccessAccountsEnquiriesReport = canAccessAccountsEnquiriesReporting(userProfile, isSuperAdmin);
  const canViewAnalyticsReportsGroup = canViewReporting ||
    isFranchiseeRole ||
    canViewAppointmentReporting ||
    canViewRevenueAnalysis ||
    canViewInboundReporting ||
    canViewMultiSiteReporting ||
    canViewCustomerSuccessPipeline ||
    canViewCustomerSuccessReporting ||
    canViewCancellationReporting ||
    canViewTickets ||
    canViewScans ||
    canViewAccountManagerPipeline ||
    canAccessAccountsEnquiriesReport ||
    canView('reportBuilder');

  const activeNavGroupId = getActiveGroupForPath(pathname);

  const getBaseItemsForGroup = (groupId: string): Array<{ href: string; label: string; icon: React.ElementType; badge?: string }> => {
    switch (groupId) {
      case 'my-franchise-group':
        return isFranchiseeRole ? [
          { href: '/franchisee-home', label: 'Franchisee Home', icon: Home },
          { href: '/my-franchise', label: 'My Franchise Profile', icon: Store },
          { href: '/franchisee/operators', label: 'Operators Directory', icon: Users },
          { href: '/franchisee/leave-register', label: 'Leave Register', icon: CalendarOff },
          { href: '/franchisee/update-details', label: 'Contact & 2FA', icon: KeyRound },
        ] : [];
      case 'pinned':
        return pinnedPaths
          .filter(href => (!isFranchiseeRole || href !== '/scans/top-users/contact-report') && !isBlockedForUserRole(href, userProfile?.activeRole, isSuperAdmin, userProfile, effectiveUid, canView, isExplicitUserGrant))
          .map(href => PINNABLE_ITEMS[href])
          .filter(Boolean);
      case 'dashboards': {
        const items: Array<{ href: string; label: string; icon: React.ElementType; badge?: string }> = [];
        if (canView('executiveDashboard')) items.push({ href: '/admin/dashboard', label: 'Executive Dashboard', icon: LayoutDashboard });
        if (canAccessMailbox) items.push({ href: '/admin/mailbox', label: 'AI Mailbox', icon: Sparkles });
        if (canViewInvoicePdfRequests) items.push({ href: '/approvals', label: 'Approvals Center', icon: ShieldCheck });
        return items;
      }
      case 'debt-management':
        return canDebt ? [
          { href: '/admin/debt-management/overview', label: 'Debt Overview', icon: LayoutDashboard },
          { href: '/admin/debt-management', label: 'Debt Management & Collections', icon: PhoneCall },
          { href: '/admin/accounts-enquiries', label: 'Accounts Enquiries', icon: Mail },
        ] : [];
      case 'finance-accounting': {
        const financeItems: Array<{ href: string; label: string; icon: React.ElementType; badge?: string }> = [];
        if (canAccessAccounting) {
          financeItems.push({ href: '/admin/chart-of-accounts', label: 'Chart of Accounts & GL', icon: BookOpen });
        }
        if (canAccessAccounting || canAccessCommission) {
          financeItems.push({ href: '/admin/franchisee-commission', label: 'Franchisee Commission', icon: Receipt });
        }
        if (canAccessAccounting || canAccessFinReporting) {
          financeItems.push({ href: '/financial-reporting', label: 'Financial Management Report', icon: TrendingUp });
        }
        if (canAccessDebtReport) {
          financeItems.push({ href: '/admin/debt-reporting', label: 'Debt Collections Report', icon: BarChart3 });
        }
        if (canAccessInvoicingCatalogItems) {
          financeItems.push({ href: '/admin/services', label: 'Invoicing Services', icon: Package });
          financeItems.push({ href: '/admin/products', label: 'Invoicing Products', icon: Box });
          financeItems.push({ href: '/admin/surcharges-fees', label: 'Surcharges & Fees', icon: Percent });
          financeItems.push({ href: '/admin/non-customer-items', label: 'Non-Customer Items', icon: ShieldAlert });
        }
        if (canAccessAccounting || canViewCustomerInvoicing) {
          financeItems.push({ href: '/admin/customer-invoicing', label: 'Customer Invoicing', icon: FileText, badge: hasPendingMonthlyInvoicing ? 'Pending' : undefined });
        }
        if (canViewInvoicingCompletion) {
          financeItems.push({ href: '/admin/invoicing-completion', label: 'Invoicing Completion', icon: CheckCircle2 });
        }
        if (canViewInvoiceRateChanges) {
          financeItems.push({ href: '/admin/invoice-rate-changes', label: 'Invoice Rate Changes', icon: History });
        }
        if (canViewInvoiceTemplates) {
          financeItems.push({ href: '/admin/invoice-templates', label: 'Invoice Templates', icon: Bookmark });
        }
        if (canViewInvoicesAndCredits) {
          financeItems.push({ href: '/admin/invoices', label: 'Invoices & Credits', icon: Receipt });
        }
        if (canViewInvoicePdfRequests) {
          financeItems.push({ href: '/admin/invoice-pdf-requests', label: 'Invoice PDF Approvals', icon: ShieldCheck });
        }
        return financeItems;
      }
      case 'search-ai': {
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [
          { href: '/account-lookup', label: 'Universal Lookup', icon: Search },
        ];
        if (canAccessAsk) items.push({ href: '/ask', label: 'Ask Prospect+', icon: Sparkles });
        return items;
      }
      case 'sales-crm': {
        const items: Array<{ href: string; label: string; icon: React.ElementType; badge?: string }> = [];
        if (canCreateLead) items.push({ href: '/leads/new', label: 'New Lead', icon: PlusCircle });
        if (isFranchiseeRole) {
          items.push({ href: '/franchisee-leads', label: 'All Leads', icon: Briefcase });
        } else {
          if (canViewLeadManagementOutbound) items.push({ href: '/leads', label: 'Outbound Leads', icon: Briefcase });
          if (canViewInbound) items.push({ href: '/inbound-leads', label: 'Inbound Leads', icon: Inbox });
          if (hasLinkedAircallNumber) items.push({ href: '/my-inbound-calls', label: 'My Inbound Calls', icon: PhoneIncoming });
        }
        if (canImportLeads) items.push({ href: '/admin/marketing/import-leads', label: 'Import Leads', icon: PlusCircle });
        if (canViewFranchiseeVerification) items.push({ href: '/franchisee-lead-verification', label: 'Franchisee Lead Review', icon: UserCheck });
        if (canViewInReviewLeads) items.push({ href: '/admin/in-review-leads', label: 'In Review Leads', icon: ClipboardCheck });
        if (canViewMassLinkCustomers) items.push({ href: '/admin/mass-link-customers', label: 'Mass Link Customers', icon: Network });
        if (canViewMasterLeadsDirectory) items.push({ href: '/admin/all-leads', label: 'Master Leads Directory', icon: Layers });
        if (canView('unassignedLeads')) items.push({ href: '/admin/unassigned-leads', label: 'Unassigned Leads', icon: ListTodo });
        if (canViewLeadManagementArchive) items.push({ href: '/leads/archive', label: 'Archived Leads', icon: Archive });
        if (canViewAccountManagerPipeline) items.push({ href: '/account-manager/overview', label: 'AM Overview', icon: LayoutDashboard });
        if (canViewAccountManagerPipeline) items.push({ href: '/account-manager/pipeline', label: 'AM Pipeline', icon: ListTodo });
        if (canViewAccountManagerPipeline || canViewCustomerSuccessPipeline) items.push({ href: '/account-manager/escalations', label: 'AM Escalations', icon: UserCheck });
        if (canViewAccountManagerPipeline || canViewMultisite) items.push({ href: '/multisites', label: 'MultiSites', icon: Network });
        if (canViewCustomers) {
          items.push({ href: '/signed-customers', label: 'Signed Customers', icon: Star });
          items.push({ href: '/lost-customers', label: 'Lost Customers', icon: UserX });
        }
        if (canView('salesCommissionSignups')) {
          items.push({ href: '/sales-commission', label: 'Sales Commission Signups', icon: DollarSign });
        }
        return items;
      }
      case 'customer-success-group': {
        if (!canViewCustomerSuccessPipeline) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        items.push({ href: '/customer-success/overview', label: 'CS Overview', icon: LayoutDashboard });
        if (canViewCustomerSuccessOnboarding) items.push({ href: '/customer-success/onboarding', label: 'Onboarding Requests', icon: CalendarCheck });
        items.push({ href: '/customer-success/pipeline', label: 'CS Pipeline', icon: ListTodo });
        items.push({ href: '/customer-success/requests', label: 'CS Requests', icon: ListTodo });
        if (canViewChurnRisk) items.push({ href: '/customer-success/churn-risk', label: 'Churn-Risk Early Warning', icon: ShieldAlert });
        return items;
      }
      case 'field-logistics': {
        if (!canViewFieldSalesGroup) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canViewFieldSalesD2D) items.push({ href: '/field-sales', label: 'Door-to-Door', icon: Briefcase });
        if (canCaptureVisit) items.push({ href: '/capture-visit', label: 'Capture Visit', icon: PlusCircle });
        if (canProcessVisits) items.push({ href: '/visit-notes', label: 'Visit Notes', icon: FileText });
        if (canViewD2D) {
          items.push({ href: '/saved-routes', label: 'Saved Routes', icon: Save });
          items.push({ href: '/prospecting-areas', label: 'Prospecting Areas', icon: LayoutGrid });
          if (canView('teamSchedules')) items.push({ href: '/field-sales/schedules', label: 'Team Schedules', icon: Clock });
          items.push({ href: '/completed-routes', label: 'Completed Routes', icon: CheckCircle2 });
        }
        if (canViewFieldSalesMap) items.push({ href: '/leads/map', label: 'Route Planner Map', icon: Map });
        return items;
      }
      case 'marketing-group': {
        if (!canViewMarketingGroup) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canViewMarketingCampaignTools) {
          items.push({ href: '/admin/marketing/lead-campaigns', label: 'Lead Campaigns', icon: Tag });
        }
        if (canViewCampaignsAndQueues) {
          items.push({ href: '/admin/marketing/campaigns', label: 'Campaigns & Queues', icon: Mail });
        }
        if (canViewMarketingCampaignTools) {
          items.push({ href: '/admin/marketing/surveys', label: 'Surveys & Feedback', icon: ClipboardCheck });
          items.push({ href: '/admin/marketing/nurture-journeys', label: 'Nurture Journeys', icon: Settings });
          items.push({ href: '/admin/marketing/nurture-report', label: 'Nurture Reporting', icon: BarChart2 });
        }
        items.push({ href: '/admin/marketing', label: 'Templates & Library', icon: FileText });
        if (canViewMarketingAnalyticsAndSuppressions) {
          items.push({ href: '/admin/marketing/analytics', label: 'Real-Time Analytics', icon: BarChart3 });
        }
        if (canViewMarketingCampaignTools) {
          items.push({ href: '/admin/marketing/lists', label: 'Marketing Lists', icon: ListFilter });
        }
        if (canViewMarketingAnalyticsAndSuppressions) {
          items.push({ href: '/admin/marketing/suppressions', label: 'Opt-Outs & Suppressions', icon: ShieldAlert });
        }
        if (isMarketingAdmin && !isMarketingSpecialist) {
          items.push({ href: '/admin/brand-bot', label: 'Brand Bot', icon: Settings });
        }
        return items;
      }
      case 'partners-group': {
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canViewLpoLeads) {
          items.push({ href: '/lpo-leads', label: 'Participating LPOs', icon: Building });
        }
        if (canViewLpoLeads || canViewLpoOpportunities) {
          items.push({ href: '/lpo-opportunities', label: 'Shared Opportunities', icon: ArrowUpRight });
        }
        if (canViewLpoLeads) {
          items.push({ href: '/lpo-reporting', label: 'LPO.Plus Reporting', icon: BarChart3 });
        }
        return items;
      }
      case 'products-usage': {
        if (!canViewScans && !canView('parcelStatistics') && !isFranchiseeRole) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canViewScans) {
          items.push({ href: '/scans', label: 'Scan Events', icon: Package });
        }
        if (canView('parcelStatistics') || canViewScans || isFranchiseeRole) {
          items.push({ href: '/scans/parcel-insights', label: 'Parcel Statistics', icon: BarChart3 });
        }
        if (canViewScans && (canView('topBarcodesUsers') || isFranchiseeRole)) {
          items.push({ href: '/scans/top-users', label: 'Top Users', icon: Star });
          if (!isFranchiseeRole) items.push({ href: '/scans/top-users/contact-report', label: 'Top Users Contact Report', icon: Phone });
        }
        return items;
      }
      case 'service-desk':
        return canViewTickets ? [
          { href: '/admin/tickets/overview', label: 'Service Desk Overview', icon: LayoutDashboard },
          { href: '/admin/tickets', label: 'All Tickets', icon: Ticket },
          { href: '/admin/tickets/create', label: 'Create Ticket', icon: PlusCircle },
          { href: '/admin/tickets/extract', label: 'Barcode & Notes Extractor', icon: Barcode },
          { href: '/admin/tickets/operations', label: 'Operations Tickets', icon: Settings },
          { href: '/admin/tickets/it', label: 'IT Tickets', icon: Laptop },
          { href: '/admin/tickets/archived', label: 'Archived Tickets', icon: Archive },
        ] : [];
      case 'ops-history': {
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canViewRunSchedules) items.push({ href: '/operations/run-schedules', label: 'Customer Run Schedules', icon: Clock });
        if (!isFranchiseeRole) {
          items.push({
            href: '/calls',
            label: canViewAllCalls(userProfile) ? 'All Calls' : 'My Calls',
            icon: Phone,
          });
        }
        if (canViewHistory || canViewAleynaTraining || canView('unassignedCalls')) {
          if (canViewAleynaTraining) items.push({ href: '/operations/training-appointments', label: 'Franchisee Training', icon: CalendarCheck });
          if (canViewHistoryAppointments) items.push({ href: '/appointments', label: 'All Appointments', icon: Calendar });
          if (canView('unassignedCalls')) {
            items.push({ href: '/unassigned-calls', label: 'Unassigned Calls', icon: HelpCircle });
          }
          if (canViewHistoryCallsTranscripts && effectiveUid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2') {
            items.push({ href: '/transcripts', label: 'All Transcripts', icon: FileText });
          }
          if (canViewD2D) items.push({ href: '/check-ins', label: 'Check-ins', icon: CheckSquare });
        }
        return items;
      }
      case 'analytics-reports': {
        if (!canViewAnalyticsReportsGroup) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (canView('reportBuilder')) {
          items.push({ href: '/report-builder', label: 'Report Builder', icon: ListFilter });
        }
        if ((canViewReporting || isFranchiseeRole) && userProfile?.activeRole !== 'user' && userProfile?.activeRole?.toLowerCase() !== 'user' && userProfile?.activeRole !== 'Outbound Admin') {
          items.push({ href: '/sales-snapshot', label: 'Sales Snapshot', icon: Layers });
        }
        if (canViewReporting && !isFranchiseeRole && !(userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers')) {
          items.push({ href: '/reports', label: 'Outbound Reporting', icon: BarChart2 });
          items.push({ href: '/outbound-dialer-performance', label: 'Outbound Dialer Performance', icon: Users });
        }
        if (canViewAppointmentReporting) items.push({ href: '/appointment-reporting', label: 'Appointment Reporting', icon: CalendarCheck });
        if (canViewInboundReporting && !isFranchiseeRole) items.push({ href: '/inbound-reporting', label: 'Inbound Reporting', icon: Inbox });
        if (canViewPostHogReporting && !isFranchiseeRole) items.push({ href: '/posthog-analytics', label: 'PostHog Analytics', icon: BarChart2 });
        if (canViewMultiSiteReporting && !isFranchiseeRole) items.push({ href: '/multisite-reporting', label: 'MultiSite Reporting', icon: Network });
        if (canViewReporting && !isFranchiseeRole) {
          items.push({ href: '/localmile-trial-reporting', label: 'LocalMile Trial Report', icon: Activity });
          items.push({ href: '/shipmate-trial-reporting', label: 'ShipMate Trial Report', icon: Activity });
        }
        if (effectiveUid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2') {
          items.push({ href: '/admin/franchisee-invoicing', label: 'Franchisee Invoicing', icon: DollarSign });
        }
        if (canViewAccountManagerPipeline) items.push({ href: '/account-manager/reports', label: 'AM Reporting', icon: BarChart3 });
        if (canViewRevenueAnalysis) items.push({ href: '/revenue-analysis', label: 'Revenue Analysis', icon: DollarSign });
        if (canViewCustomerSuccessPipeline || canViewCustomerSuccessReporting) items.push({ href: '/customer-success/reporting', label: 'CS Reporting', icon: BarChart3 });
        if (canViewCancellationReporting) items.push({ href: '/customer-success/cancellation-reporting', label: 'Cancellation Reporting', icon: TrendingDown });
        if (canAccessAccountsEnquiriesReport) items.push({ href: '/admin/accounts-enquiries/reporting', label: 'Accounts Enquiries Report', icon: BarChart3 });
        if (canViewTickets) items.push({ href: '/admin/tickets/reporting', label: 'Ticket Reporting', icon: BarChart2 });
        if (canViewScans && !isMarketingSpecialist) items.push({ href: '/scans/report', label: 'Scan Reporting', icon: BarChart2 });
        if (canView('fieldActivityReport') && !isFranchiseeRole) items.push({ href: '/field-activity-report', label: 'Field Activity Report', icon: BarChart3 });
        if (canView('deploymentHistory')) items.push({ href: '/admin/deployments', label: 'Deployment History', icon: MapPin });
        return items;
      }
      case 'network-group': {
        if (!canViewFranchisees && !canViewTerritoryMap && !canViewFranchiseeLeaveRegister) return [];
        const items: Array<{ href: string; label: string; icon: React.ElementType }> = [];
        if (isMarketingSpecialist) {
          items.push({ href: '/admin/franchisees/directory', label: 'Franchisees Directory', icon: Building });
          return items;
        }
        if (!isFranchiseeRole) {
          if (isSuperAdmin) items.push({ href: '/admin/partner-locations', label: 'Partner Locations', icon: MapPin });
          items.push({ href: '/admin/franchisees/directory', label: 'Franchisees Directory', icon: Building });
          items.push({ href: '/admin/franchisees/presales', label: 'Territory Presales', icon: Tag });
          if (canViewFranchiseProspects) items.push({ href: '/operations/franchise-prospects', label: 'Franchise Prospects', icon: UserCheck });
          items.push({ href: '/admin/franchisees/operators', label: 'Operators Directory', icon: Users });
        }
        if (!isFranchiseeRole && canViewFranchiseeLeaveRegister) {
          items.push({ href: '/franchisee/leave-register', label: 'Franchisee Leave Register', icon: CalendarOff });
          items.push({ href: '/franchisee/leave-coverage', label: 'Leave & Coverage Tracker', icon: ShieldCheck });
        }
        if (!isFranchiseeRole) {
          if (canViewTerritoryMap) items.push({ href: '/admin/franchisees/territory-map', label: 'Franchisee Territory Map', icon: Map });
          items.push({ href: '/admin/franchisees/suburb-mapping', label: 'Suburb & Lodgement Mapping', icon: MapPin });
          items.push({ href: '/franchisee/zone-pricing', label: 'LocalMile Zone Pricing', icon: DollarSign });
        }
        return items;
      }
      default:
        return [];
    }
  };

  const getFlyoutItemsForGroup = (groupId: string): Array<{ href: string; label: string; icon: React.ElementType; badge?: string }> => {
    if (groupId === 'pinned') {
      return getBaseItemsForGroup('pinned');
    }

    const overrides = navigationConfig?.overrides || {};
    const customItems = navigationConfig?.customItems || [];
    const activeRoleNormForNav = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
    const isAdminOrSuper = isSuperAdmin || activeRoleNormForNav === 'admin' || activeRoleNormForNav === 'superadmin';
    const currentUid = effectiveUid || null;
    const isExcludedAcct = isExcludedAccountingUser(userProfile, currentUid);
    const excludedFeatureSet = new Set([
      'accountingAndFinance',
      'invoicingCatalog',
      'franchiseeCommission',
      'financialReporting',
      'debtManagement',
      'debtReporting',
      'missingFuelSurcharge',
      'customerInvoicing',
      'lpoLeads',
    ]);

    type NavEntry = { href: string; label: string; icon: React.ElementType; badge?: string; _order: number };
    const collected: NavEntry[] = [];
    const seenDefaultHrefs = new Set<string>();

    // 1. Items whose default group is groupId (unless moved elsewhere or hidden for this user/role)
    const baseItems = getBaseItemsForGroup(groupId);
    baseItems.forEach((item, idx) => {
      const ov = overrides[item.href];
      const vis = resolveMenuItemVisibility(ov, currentUid, userProfile?.activeRole, isAdminOrSuper);
      if (vis === 'hide') return;
      if (vis === 'default') {
        const itemFeature = getFeatureIdForPath(item.href);
        if (itemFeature && !canView(itemFeature)) return;
      }
      if (ov?.group && ov.group !== groupId) return;
      seenDefaultHrefs.add(item.href);
      collected.push({
        href: ov?.href?.trim() ? ov.href.trim() : item.href,
        label: ov?.label?.trim() ? ov.label.trim() : item.label,
        icon: item.icon,
        badge: item.badge,
        _order: typeof ov?.order === 'number' ? ov.order : idx * 10,
      });
    });

    // 2. Items moved INTO groupId from another default group
    const otherGroups = ALL_NAV_GROUPS.filter(g => g !== 'pinned' && g !== groupId);
    otherGroups.forEach((otherGroupId) => {
      const otherItems = getBaseItemsForGroup(otherGroupId);
      otherItems.forEach((item, idx) => {
        const ov = overrides[item.href];
        if (!ov || ov.group !== groupId) return;
        const vis = resolveMenuItemVisibility(ov, currentUid, userProfile?.activeRole, isAdminOrSuper);
        if (vis === 'hide') return;
        if (vis === 'default') {
          const itemFeature = getFeatureIdForPath(item.href);
          if (itemFeature && !canView(itemFeature)) return;
        }
        seenDefaultHrefs.add(item.href);
        collected.push({
          href: ov.href?.trim() ? ov.href.trim() : item.href,
          label: ov.label?.trim() ? ov.label.trim() : item.label,
          icon: item.icon,
          badge: item.badge,
          _order: typeof ov.order === 'number' ? ov.order : 500 + idx * 10,
        });
      });
    });

    // 3. Built-in catalog items explicitly granted to this user/role via Menu Links overrides OR Page Access
    DEFAULT_MENU_CATALOG.forEach((catalogItem, idx) => {
      if (seenDefaultHrefs.has(catalogItem.defaultHref)) return;
      const ov = overrides[catalogItem.defaultHref];
      const effectiveGroup = ov?.group || catalogItem.defaultGroup;
      if (effectiveGroup !== groupId) return;
      if (isExcludedAcct && catalogItem.featureId && excludedFeatureSet.has(catalogItem.featureId)) return;
      const vis = resolveMenuItemVisibility(ov, currentUid, userProfile?.activeRole, isAdminOrSuper);
      if (vis === 'hide') return;
      if (effectiveGroup === 'customer-success-group' && !canViewCustomerSuccessPipeline && vis !== 'show') return;
      const pageGranted = Boolean(catalogItem.featureId && canView(catalogItem.featureId));
      if (vis !== 'show' && !pageGranted) return;
      const IconComp = NAV_ICON_MAP[catalogItem.iconName] || Globe;
      seenDefaultHrefs.add(catalogItem.defaultHref);
      collected.push({
        href: ov?.href?.trim() ? ov.href.trim() : catalogItem.defaultHref,
        label: ov?.label?.trim() ? ov.label.trim() : catalogItem.defaultLabel,
        icon: IconComp,
        _order: typeof ov?.order === 'number' ? ov.order : 700 + idx * 10,
      });
    });

    // 4. Custom menu links assigned to groupId
    customItems.forEach((custom, idx) => {
      if (custom.group !== groupId) return;
      const vis = resolveMenuItemVisibility(custom, currentUid, userProfile?.activeRole, isAdminOrSuper);
      if (vis === 'hide') return;
      const IconComp = NAV_ICON_MAP[custom.iconName] || Globe;
      collected.push({
        href: custom.href,
        label: custom.label,
        icon: IconComp,
        _order: typeof custom.order === 'number' ? custom.order : 900 + idx * 10,
      });
    });

    collected.sort((a, b) => a._order - b._order);
    return collected.map(({ _order, ...rest }) => rest);
  };

  const renderExpandedGroup = (
    groupId: string,
    label: string,
    IconComp: React.ElementType,
    headerExtra?: React.ReactNode
  ) => {
    const items = getFlyoutItemsForGroup(groupId);
    if (items.length === 0) return null;

    return (
      <SidebarGroup key={groupId}>
        {renderGroupHeader(groupId, label, IconComp, headerExtra)}
        {!isGroupCollapsed(groupId) && (
          <SidebarGroupContent className="pt-1">
            <SidebarMenu>
              {items.map((item) => {
                const ItemIcon = item.icon;
                const isExternal = item.href.startsWith('http://') || item.href.startsWith('https://');
                return (
                  <SidebarMenuItem key={`${groupId}-${item.href}-${item.label}`}>
                    <SidebarMenuButton asChild isActive={!isExternal && isActive(item.href)} tooltip={item.label}>
                      {isExternal ? (
                        <a href={item.href} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between w-full">
                          <span className="flex items-center gap-2 truncate">
                            <ItemIcon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                        </a>
                      ) : (
                        <Link href={item.href} className="flex items-center justify-between w-full">
                          <span className="flex items-center gap-2 truncate">
                            <ItemIcon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge && (
                            <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-300/40 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#eaf143]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#eaf143] animate-pulse" />
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        )}
      </SidebarGroup>
    );
  };

  const renderCollapsedFlyoutItem = (groupId: string, label: string, IconComp: React.ElementType, iconClassName?: string) => {
    const items = getFlyoutItemsForGroup(groupId);
    const isGroupActive = activeNavGroupId === groupId;

    return (
      <SidebarMenuItem key={groupId}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              tooltip={label}
              isActive={isGroupActive}
              className={cn(
                "relative hover:bg-white/12 transition-all",
                isGroupActive && "bg-white/15 text-[#eaf143]"
              )}
            >
              <IconComp className={cn("h-4 w-4", isGroupActive ? "text-[#eaf143]" : (iconClassName || "text-white/85"))} />
              <span>{label}</span>
              {isGroupActive && (
                <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#eaf143] shadow-[0_0_6px_#eaf143]" />
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="start"
            sideOffset={10}
            className="w-60 rounded-xl border border-white/15 bg-[#074760] p-1.5 text-white shadow-2xl backdrop-blur-md"
          >
            <DropdownMenuLabel className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-white">
              <span className="flex items-center gap-1.5">
                <IconComp className={cn("h-3.5 w-3.5", isGroupActive ? "text-[#eaf143]" : "text-white/80")} />
                <span>{label}</span>
              </span>
              {groupId === 'pinned' && (
                <button
                  type="button"
                  onClick={() => setShowPinModal(true)}
                  className="text-[10px] font-semibold text-white/80 hover:text-white bg-white/10 hover:bg-white/20 px-1.5 py-0.5 rounded transition-colors normal-case"
                >
                  + Edit
                </button>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-white/10 my-1" />
            <div className="max-h-[65vh] overflow-y-auto space-y-0.5 pr-0.5 hide-scrollbar">
              {items.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-white/60 italic flex items-center justify-between">
                  <span>No pinned shortcuts</span>
                  {groupId === 'pinned' && (
                    <button
                      type="button"
                      onClick={() => setShowPinModal(true)}
                      className="text-[11px] text-[#eaf143] underline not-italic hover:text-white"
                    >
                      Add pins
                    </button>
                  )}
                </div>
              ) : (
                items.map((sub) => {
                  const SubIcon = sub.icon;
                  const subActive = isActive(sub.href);
                  return (
                    <DropdownMenuItem
                      key={sub.href}
                      asChild
                      className={cn(
                        "cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium transition-colors focus:bg-white/15 focus:text-white",
                        subActive
                          ? "bg-white/15 text-white font-semibold shadow-[inset_2px_0_0_0_#eaf143]"
                          : "text-white/85 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <Link href={sub.href} className="flex items-center justify-between w-full gap-2">
                        <span className="flex items-center gap-2.5 truncate">
                          <SubIcon className={cn("h-3.5 w-3.5 shrink-0", subActive ? "text-[#eaf143]" : "text-white/75")} />
                          <span className="truncate">{sub.label}</span>
                        </span>
                        {sub.badge && (
                          <span className="ml-auto rounded-full bg-amber-400/20 border border-amber-300/40 px-1.5 py-0.2 text-[9px] font-extrabold uppercase text-[#eaf143]">
                            {sub.badge}
                          </span>
                        )}
                      </Link>
                    </DropdownMenuItem>
                  );
                })
              )}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  };

  const renderGroupHeader = (groupId: string, label: string, IconComp: React.ElementType, badge?: React.ReactNode) => {
    const collapsed = isGroupCollapsed(groupId);
    const hasActivePage = activeNavGroupId === groupId;
    const itemCount = getFlyoutItemsForGroup(groupId).length;

    return (
      <SidebarGroupLabel
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        onClick={() => toggleGroup(groupId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleGroup(groupId);
          }
        }}
        className={cn(
          "cursor-pointer transition-all flex items-center justify-between select-none group/glabel rounded-lg px-2 py-1.5",
          hasActivePage && collapsed && "bg-white/[0.12] text-white shadow-[inset_3px_0_0_0_#eaf143]",
          hasActivePage && !collapsed && "bg-white/[0.08] text-white shadow-[inset_2px_0_0_0_#eaf143]",
          !hasActivePage && !collapsed && "bg-white/[0.05] text-white"
        )}
      >
        <span className={cn(
          "flex items-center gap-2 font-bold text-[10.5px] uppercase tracking-[0.04em] truncate",
          hasActivePage ? "text-[#eaf143]" : "text-white/85 group-hover/glabel:text-white"
        )}>
          <IconComp className={cn(
            "h-3.5 w-3.5 shrink-0 transition-colors",
            hasActivePage ? "text-[#eaf143]" : "text-white/70 group-hover/glabel:text-white"
          )} />
          <span className="truncate">{label}</span>
          {badge}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasActivePage && collapsed && (
            <span
              title="Contains active page"
              className="h-1.5 w-1.5 rounded-full bg-[#eaf143] mr-0.5"
              aria-label="Contains active page"
            />
          )}
          {!hasActivePage && collapsed && itemCount > 0 && (
            <span className="text-[10px] font-medium text-white/55 group-hover/glabel:text-white/85 tabular-nums transition-colors">
              {itemCount}
            </span>
          )}
          <ChevronDown className={cn(
            "h-3.5 w-3.5 transition-transform duration-200",
            collapsed ? "-rotate-90" : "rotate-0",
            hasActivePage ? "text-[#eaf143]" : "text-white/55 group-hover/glabel:text-white"
          )} />
        </div>
      </SidebarGroupLabel>
    );
  };

  return (
    <>
      <style>{`
        .sidebar-nav-theme {
          font-family: var(--font-inter), 'Inter', sans-serif;
        }
        .sidebar-nav-theme [data-sidebar="group"] {
          padding-top: 0.2rem !important;
          padding-bottom: 0.2rem !important;
        }
        .sidebar-nav-theme [data-sidebar="group-label"] {
          font-size: 0.6875rem !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.035em !important;
          color: rgba(255, 255, 255, 0.85) !important;
          padding: 0.375rem 0.5rem !important;
          border-radius: 0.625rem !important;
          height: auto !important;
          min-height: 2.25rem !important;
          transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease !important;
        }
        .sidebar-nav-theme [data-sidebar="group-label"]:hover {
          background-color: rgba(255, 255, 255, 0.09) !important;
          color: #ffffff !important;
        }
        .sidebar-nav-theme [data-sidebar="menu-button"] {
          height: 2.25rem !important;
          font-size: 0.8125rem !important;
          font-weight: 500 !important;
          color: rgba(255, 255, 255, 0.88) !important;
          border-radius: 0.5rem !important;
          transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease !important;
        }
        .sidebar-nav-theme [data-sidebar="menu-sub-button"] {
          height: 2.15rem !important;
          font-size: 0.785rem !important;
          font-weight: 500 !important;
          color: rgba(255, 255, 255, 0.84) !important;
          border-radius: 0.5rem !important;
          transition: background-color 0.15s ease, color 0.15s ease, transform 0.15s ease !important;
        }
        @media (pointer: coarse), (max-width: 768px) {
          .sidebar-nav-theme [data-sidebar="group-label"] {
            min-height: 2.65rem !important;
            padding: 0.5rem 0.625rem !important;
            font-size: 0.725rem !important;
          }
          .sidebar-nav-theme [data-sidebar="menu-button"] {
            height: 2.65rem !important;
            font-size: 0.875rem !important;
          }
          .sidebar-nav-theme [data-sidebar="menu-sub-button"] {
            height: 2.5rem !important;
            font-size: 0.825rem !important;
          }
        }
        .sidebar-nav-theme [data-sidebar="menu-button"]:hover,
        .sidebar-nav-theme [data-sidebar="menu-sub-button"]:hover {
          background-color: rgba(255, 255, 255, 0.10) !important;
          color: #ffffff !important;
        }
        .sidebar-nav-theme [data-sidebar="menu-button"]:hover svg,
        .sidebar-nav-theme [data-sidebar="menu-sub-button"]:hover svg {
          color: #ffffff !important;
        }
        .sidebar-nav-theme [data-sidebar="menu-button"][data-active="true"] {
          background-color: rgba(255, 255, 255, 0.13) !important;
          color: #ffffff !important;
          font-weight: 600 !important;
          box-shadow: inset 3px 0 0 0 #eaf143 !important;
        }
        .sidebar-nav-theme [data-sidebar="menu-sub-button"][data-active="true"] {
          background-color: rgba(255, 255, 255, 0.12) !important;
          color: #ffffff !important;
          font-weight: 600 !important;
          box-shadow: inset 3px 0 0 0 #eaf143 !important;
        }
        .sidebar-nav-theme [data-active="true"] span {
          color: #ffffff !important;
          font-weight: 600 !important;
        }
        .sidebar-nav-theme [data-active="true"] svg {
          color: #eaf143 !important;
        }
        .sidebar-nav-theme *:focus-visible {
          outline: 2px solid #eaf143 !important;
          outline-offset: 2px;
        }
      `}</style>
      <DailyAreaLogDialog isOpen={showAreaLog} onOpenChange={setShowAreaLog} />
      <Sidebar collapsible="icon" className="sidebar-nav-theme border-r border-white/10 shadow-xl">
        <SidebarHeader className="flex flex-col gap-2 px-3 pt-3 pb-2.5 border-b border-white/[0.08] bg-black/[0.08] overflow-hidden">
          {state === "collapsed" && !isMobile ? (
            !userProfile?.sidebarAlwaysOpen && (
              <div className="flex justify-center py-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleSidebar}
                  title="Expand Sidebar (⌘B)"
                  aria-label="Expand Sidebar"
                  className="h-8 w-8 rounded-lg bg-white/[0.08] text-white/75 hover:bg-white/[0.16] hover:text-white transition-colors"
                >
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between h-6">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45 select-none pl-0.5">
                Navigation
              </span>
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleSingleExpandMode}
                  aria-pressed={singleExpandMode}
                  title={singleExpandMode ? "Auto-Close Other Groups (Accordion): ON — Click to allow multiple open groups" : "Auto-Close Other Groups (Accordion): OFF — Click to auto-close other groups"}
                  aria-label="Toggle Auto-Close Other Groups"
                  className={cn(
                    "h-7 w-7 rounded-[6px] transition-colors",
                    singleExpandMode
                      ? "bg-white/[0.14] text-white hover:bg-white/[0.2]"
                      : "text-white/50 hover:bg-white/[0.08] hover:text-white"
                  )}
                >
                  <ListTree className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleAllGroups}
                  title={areMostGroupsCollapsed ? "Expand All Menu Groups" : "Collapse All Menu Groups"}
                  aria-label={areMostGroupsCollapsed ? "Expand All Menu Groups" : "Collapse All Menu Groups"}
                  className="h-7 w-7 rounded-[6px] text-white/50 hover:bg-white/[0.08] hover:text-white transition-colors"
                >
                  {areMostGroupsCollapsed ? (
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                  )}
                </Button>
                {isMobile ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-[6px] text-white/75 hover:bg-white/[0.1] hover:text-white ml-0.5"
                    onClick={() => setOpenMobile(false)}
                    title="Close Navigation"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : (
                  !userProfile?.sidebarAlwaysOpen && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={toggleSidebar}
                      title="Collapse Sidebar (⌘B)"
                      aria-label="Collapse Sidebar"
                      className="h-7 w-7 rounded-[6px] text-white/50 hover:bg-white/[0.08] hover:text-white transition-colors"
                    >
                      <PanelLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )
                )}
              </div>
            </div>
          )}
          {(state === "expanded" || isMobile) && (
            <div className="relative flex items-center">
              <Search className="h-3.5 w-3.5 text-white/65 absolute left-2.5 pointer-events-none" aria-hidden="true" />
              <input
                ref={navFilterInputRef}
                type="text"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setNavFilter("");
                    navFilterInputRef.current?.blur();
                  }
                }}
                placeholder="Filter menu..."
                aria-label="Filter navigation menu"
                className="w-full h-8 max-md:h-9 pl-8 pr-7 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.12] focus:bg-white/[0.14] border border-white/[0.12] focus:border-white/35 text-xs max-md:text-sm text-white placeholder:text-white/75 focus:outline-none transition-colors"
              />
              {navFilter && (
                <button
                  type="button"
                  onClick={() => setNavFilter("")}
                  aria-label="Clear menu filter"
                  className="absolute right-2 text-white/65 hover:text-white p-0.5 rounded-[4px]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </SidebarHeader>
        <SidebarContent className="px-1 py-1.5">
          {navFilter.trim() !== "" && (state === "expanded" || isMobile) ? (
            <SidebarGroup>
              <SidebarGroupLabel className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[#eaf143]">
                  <Search className="h-3 w-3 text-[#eaf143]" />
                  <span>Matching Pages</span>
                </span>
                <button
                  type="button"
                  onClick={() => setNavFilter("")}
                  className="text-[10px] font-semibold text-white/70 hover:text-white lowercase"
                >
                  clear
                </button>
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {(() => {
                    const q = navFilter.toLowerCase().trim();
                    const seenHrefs = new Set<string>();
                    const matches: Array<{ href: string; label: string; icon: React.ElementType; groupLabel: string }> = [];
                    ALL_NAV_GROUPS.filter((g) => g !== 'pinned').forEach((gId) => {
                      const groupLabel = GROUP_LABELS[gId] || gId;
                      const groupItems = getFlyoutItemsForGroup(gId);
                      groupItems.forEach((item) => {
                        if (seenHrefs.has(item.href)) return;
                        if (item.label.toLowerCase().includes(q) || groupLabel.toLowerCase().includes(q)) {
                          seenHrefs.add(item.href);
                          matches.push({ href: item.href, label: item.label, icon: item.icon, groupLabel });
                        }
                      });
                    });

                    if (matches.length === 0) {
                      return (
                        <div className="px-3 py-6 text-center text-xs text-white/65">
                          No matching pages for &ldquo;{navFilter.trim()}&rdquo;
                        </div>
                      );
                    }

                    return matches.map((item) => {
                      const ItemIcon = item.icon;
                      const isExternal = item.href.startsWith('http://') || item.href.startsWith('https://');
                      return (
                        <SidebarMenuItem key={item.href}>
                          <SidebarMenuButton
                            asChild
                            isActive={!isExternal && isActive(item.href)}
                            tooltip={item.label}
                            onClick={() => {
                              setNavFilter("");
                              setOpenMobile(false);
                            }}
                          >
                            {isExternal ? (
                              <a href={item.href} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between w-full">
                                <span className="flex items-center gap-2 truncate">
                                  <ItemIcon className="h-4 w-4 shrink-0" />
                                  <span className="truncate">{item.label}</span>
                                </span>
                                <span className="text-[10px] text-white/60 font-normal ml-2 shrink-0">
                                  {item.groupLabel}
                                </span>
                              </a>
                            ) : (
                              <Link href={item.href} className="flex items-center justify-between w-full">
                                <span className="flex items-center gap-2 truncate">
                                  <ItemIcon className="h-4 w-4 shrink-0" />
                                  <span className="truncate">{item.label}</span>
                                </span>
                                <span className="text-[10px] text-white/60 font-normal ml-2 shrink-0">
                                  {item.groupLabel}
                                </span>
                              </Link>
                            )}
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    });
                  })()}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ) : state === "collapsed" && !isMobile ? (
            <SidebarMenu className="py-2 gap-1">
              {/* MY FRANCHISE PROFILE (Top for Franchisee Role) */}
              {getFlyoutItemsForGroup('my-franchise-group').length > 0 && renderCollapsedFlyoutItem('my-franchise-group', 'My Franchise', Store)}

              {/* Pinned */}
              {renderCollapsedFlyoutItem('pinned', 'Pinned Shortcuts', Star, 'fill-amber-300 text-amber-300')}

              {/* Search & AI */}
              {getFlyoutItemsForGroup('search-ai').length > 0 &&
                renderCollapsedFlyoutItem('search-ai', 'Search & AI', Sparkles)}

              {/* Dashboards */}
              {getFlyoutItemsForGroup('dashboards').length > 0 &&
                renderCollapsedFlyoutItem('dashboards', 'Dashboards', LayoutDashboard)}

              {/* Sales & CRM */}
              {getFlyoutItemsForGroup('sales-crm').length > 0 &&
                renderCollapsedFlyoutItem('sales-crm', 'Sales & CRM', Briefcase)}

              {/* Customer Success */}
              {getFlyoutItemsForGroup('customer-success-group').length > 0 &&
                renderCollapsedFlyoutItem('customer-success-group', 'Customer Success', CheckCircle2)}

              {/* Field & Logistics */}
              {getFlyoutItemsForGroup('field-logistics').length > 0 &&
                renderCollapsedFlyoutItem('field-logistics', 'Field & Logistics', Route)}

              {/* Marketing */}
              {getFlyoutItemsForGroup('marketing-group').length > 0 &&
                renderCollapsedFlyoutItem('marketing-group', 'Marketing', Mail)}

              {/* Finance & Accounting */}
              {getFlyoutItemsForGroup('finance-accounting').length > 0 &&
                renderCollapsedFlyoutItem('finance-accounting', 'Finance & Accounting', DollarSign)}

              {/* Debt Management */}
              {getFlyoutItemsForGroup('debt-management').length > 0 &&
                renderCollapsedFlyoutItem('debt-management', 'Debt Management', PhoneCall)}

              {/* Partners */}
              {getFlyoutItemsForGroup('partners-group').length > 0 &&
                renderCollapsedFlyoutItem('partners-group', 'Partners', Building)}

              {/* Products & Usage */}
              {getFlyoutItemsForGroup('products-usage').length > 0 &&
                renderCollapsedFlyoutItem('products-usage', 'Products & Usage', Package)}

              {/* Service Desk */}
              {getFlyoutItemsForGroup('service-desk').length > 0 &&
                renderCollapsedFlyoutItem('service-desk', 'Service Desk', Ticket)}

              {/* Operations & History */}
              {getFlyoutItemsForGroup('ops-history').length > 0 &&
                renderCollapsedFlyoutItem('ops-history', 'Operations & History', History)}

              {/* Analytics & Reports */}
              {getFlyoutItemsForGroup('analytics-reports').length > 0 &&
                renderCollapsedFlyoutItem('analytics-reports', 'Analytics & Reports', BarChart2)}

              {/* Network */}
              {getFlyoutItemsForGroup('network-group').length > 0 &&
                renderCollapsedFlyoutItem('network-group', 'Network', Globe)}
            </SidebarMenu>
          ) : (
            <>
              {/* MY FRANCHISE (Top for Franchisee Role) */}
              {renderExpandedGroup('my-franchise-group', 'My Franchise', Store)}

              {/* Pinned Quick Access */}
              <SidebarGroup className="border-b border-white/10 pb-1.5 mb-0.5">
                <SidebarGroupLabel
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isGroupCollapsed('pinned')}
                  onClick={() => toggleGroup('pinned')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleGroup('pinned');
                    }
                  }}
                  className={cn(
                    "cursor-pointer transition-all flex items-center justify-between select-none group/glabel",
                    !isGroupCollapsed('pinned') && "bg-white/[0.05] text-white"
                  )}
                >
                  <span className="flex items-center gap-2 text-white/85 group-hover/glabel:text-white font-bold text-[10.5px] uppercase tracking-wide flex-1 truncate">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-400/15 text-amber-300 shrink-0">
                      <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                    </span>
                    <span>Pinned</span>
                    {pinnedPaths.length > 0 && (
                      <span className="ml-0.5 rounded-full bg-white/10 border border-white/10 px-1.5 py-0.2 text-[9.5px] font-bold text-white/80 tabular-nums">
                        {pinnedPaths.length}
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowPinModal(true);
                      }}
                      className="px-2 py-0.5 text-[10px] font-semibold text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-md transition-colors normal-case"
                      title="Customize Pinned Shortcuts"
                    >
                      + Edit
                    </button>
                    <div className="p-0.5">
                      {isGroupCollapsed('pinned') ? (
                        <ChevronRight className="h-3.5 w-3.5 text-white/50 group-hover/glabel:text-white transition-transform" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-white/60 group-hover/glabel:text-white transition-transform" />
                      )}
                    </div>
                  </div>
                </SidebarGroupLabel>
                {!isGroupCollapsed('pinned') && (
                  <SidebarGroupContent className="pt-1">
                    <SidebarMenu>
                      {pinnedPaths.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-white/60 italic flex items-center justify-between bg-black/10 rounded-lg mx-1">
                          <span>No pinned items</span>
                          <button
                            type="button"
                            onClick={() => setShowPinModal(true)}
                            className="text-[11px] font-semibold text-[#eaf143] underline not-italic hover:text-white"
                          >
                            Add pins
                          </button>
                        </div>
                      ) : (
                        pinnedPaths
                          .filter(href => (!isFranchiseeRole || href !== '/scans/top-users/contact-report') && !isBlockedForUserRole(href, userProfile?.activeRole, isSuperAdmin, userProfile, effectiveUid, canView, isExplicitUserGrant))
                          .map(href => {
                            const item = PINNABLE_ITEMS[href];
                            if (!item) return null;
                            const ItemIcon = item.icon;
                            return (
                              <SidebarMenuItem key={href} className="group/pinitem relative flex items-center">
                                <SidebarMenuButton asChild isActive={isActive(href)} tooltip={item.label} className="w-full pr-7">
                                  <Link href={href}>
                                    <ItemIcon />
                                    <span>{item.label}</span>
                                  </Link>
                                </SidebarMenuButton>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    togglePinItem(href);
                                  }}
                                  className="absolute right-2.5 text-white/50 hover:text-red-300 opacity-0 group-hover/pinitem:opacity-100 max-md:opacity-80 transition-opacity p-1"
                                  title={`Unpin ${item.label}`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </SidebarMenuItem>
                            );
                          })
                      )}
                    </SidebarMenu>
                  </SidebarGroupContent>
                )}
              </SidebarGroup>

              {renderExpandedGroup('search-ai', 'Search & AI', Sparkles, <span className="ml-1 px-1.5 py-0.2 rounded text-[9.5px] font-bold tracking-normal uppercase bg-white/10 text-white/80 border border-white/10">AI</span>)}
              {renderExpandedGroup('dashboards', 'Dashboards', LayoutDashboard)}
              <div className="my-1 border-t border-white/[0.08]" aria-hidden="true" />
              {renderExpandedGroup('sales-crm', 'Sales & CRM', Briefcase)}
              {renderExpandedGroup('customer-success-group', 'Customer Success', CheckCircle2)}
              {renderExpandedGroup('field-logistics', 'Field & Logistics', Route)}
              {renderExpandedGroup('marketing-group', 'Marketing', Mail)}
              <div className="my-1 border-t border-white/[0.08]" aria-hidden="true" />
              {renderExpandedGroup('finance-accounting', 'Finance & Accounting', DollarSign)}
              {renderExpandedGroup('debt-management', 'Debt Management', PhoneCall)}
              <div className="my-1 border-t border-white/[0.08]" aria-hidden="true" />
              {renderExpandedGroup('partners-group', 'Partners', Building)}
              {renderExpandedGroup('products-usage', 'Products & Usage', Package)}
              {renderExpandedGroup('service-desk', 'Service Desk', Ticket)}
              {renderExpandedGroup('ops-history', 'Operations & History', History)}
              <div className="my-1 border-t border-white/[0.08]" aria-hidden="true" />
              {renderExpandedGroup('analytics-reports', 'Analytics & Reports', BarChart2)}
              {renderExpandedGroup('network-group', 'Network', Globe)}
            </>
          )}
        </SidebarContent>
        <SidebarFooter className="p-2 border-t border-white/10 bg-black/15">
          {(isSuperAdmin || isRealAdmin || isMarketingSpecialist || userProfile?.activeRole === 'Sales Manager' || canAccessLoginReport) && (
            <SidebarMenu>
              <SidebarMenuItem>
                {state === "collapsed" && !isMobile ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <SidebarMenuButton
                        tooltip="Admin & System Config"
                        className="hover:bg-white/12 text-white/90 transition-all"
                      >
                        <Settings className="h-4 w-4 text-white/85" aria-hidden="true" />
                        <span>Admin &amp; System Config</span>
                      </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="right"
                      align="end"
                      sideOffset={10}
                      className="w-60 rounded-xl border border-white/15 bg-[#074760] p-1.5 text-white shadow-2xl backdrop-blur-md"
                    >
                      <DropdownMenuLabel className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-white">
                        <Settings className="h-3.5 w-3.5 text-[#eaf143]" />
                        <span>Admin &amp; System Config</span>
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator className="bg-white/10 my-1" />
                      <div className="max-h-[65vh] overflow-y-auto space-y-0.5 pr-0.5 hide-scrollbar">
                        {canAccessLoginReport && (
                          <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                            <Link href="/admin/login-report" className="flex items-center gap-2.5">
                              <Clock className="h-3.5 w-3.5 text-white/75" />
                              <span>Login Activity</span>
                            </Link>
                          </DropdownMenuItem>
                        )}
                        {(isSuperAdmin || isRealAdmin || isMarketingSpecialist) && (
                          <>
                            <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                              <Link href="/admin/settings" className="flex items-center gap-2.5">
                                <User className="h-3.5 w-3.5 text-white/75" />
                                <span>User &amp; Role Settings</span>
                              </Link>
                            </DropdownMenuItem>
                            {canAccessMenuAndPageAccess(userProfile, isSuperAdmin, effectiveUid) && (
                              <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                                <Link href="/admin/settings/roles" className="flex items-center gap-2.5">
                                  <ShieldCheck className="h-3.5 w-3.5 text-white/75" />
                                  <span>Menu &amp; Page Access</span>
                                </Link>
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                        {isSuperAdmin && !isMarketingSpecialist && (
                          <>
                            <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                              <Link href="/admin/app-tickets" className="flex items-center gap-2.5">
                                <Ticket className="h-3.5 w-3.5 text-white/75" />
                                <span>App Tickets</span>
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                              <Link href="/admin/api-logs" className="flex items-center gap-2.5">
                                <Activity className="h-3.5 w-3.5 text-white/75" />
                                <span>API &amp; Webhook Logs</span>
                              </Link>
                            </DropdownMenuItem>
                          </>
                        )}
                        {((isSuperAdmin && !isMarketingSpecialist) || userProfile?.activeRole === 'Sales Manager') && (
                          <>
                            <DropdownMenuSeparator className="bg-white/10 my-1" />
                            {canAccessAmCalendars(userProfile, isSuperAdmin, effectiveUid) && (
                              <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                                <Link href="/admin/settings/am-calendar" className="flex items-center gap-2.5">
                                  <Calendar className="h-3.5 w-3.5 text-white/75" />
                                  <span>AM Calendars</span>
                                </Link>
                              </DropdownMenuItem>
                            )}
                            {canAccessAmLeaveSettings(userProfile, isSuperAdmin, effectiveUid) && (
                              <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                                <Link href="/admin/settings/am-leave" className="flex items-center gap-2.5">
                                  <CalendarOff className="h-3.5 w-3.5 text-white/75" />
                                  <span>AM Leave Settings</span>
                                </Link>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                              <Link href="/admin/settings/cancellation-reasons" className="flex items-center gap-2.5">
                                <ListTree className="h-3.5 w-3.5 text-white/75" />
                                <span>Cancellation Reasons</span>
                              </Link>
                            </DropdownMenuItem>
                          </>
                        )}
                        {(isSuperAdmin || isMarketingSpecialist) && (
                          <>
                            <DropdownMenuSeparator className="bg-white/10 my-1" />
                            <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                              <Link href="/admin/data" className="flex items-center gap-2.5">
                                <Database className="h-3.5 w-3.5 text-white/75" />
                                <span>Data Management</span>
                              </Link>
                            </DropdownMenuItem>
                            {canAccessLocationsImport(userProfile, isSuperAdmin, effectiveUid) && (
                              <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white">
                                <Link href="/admin/locations/import" className="flex items-center gap-2.5">
                                  <MapPin className="h-3.5 w-3.5 text-white/75" />
                                  <span>Locations Import</span>
                                </Link>
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <>
                    <SidebarMenuButton
                      tooltip="Admin & System Config"
                      onClick={() => toggleExpand("admin-settings")}
                      className={cn(
                        "font-semibold transition-all",
                        expandedStates["admin-settings"] ? "bg-white/10 text-white" : "text-white/90"
                      )}
                    >
                      <Settings className={cn("h-4 w-4 transition-colors", expandedStates["admin-settings"] ? "text-[#eaf143]" : "text-white/90")} aria-hidden="true" />
                      <span className="font-bold tracking-tight">Admin &amp; System Config</span>
                      <ChevronDown
                        className={cn(
                          "ml-auto h-3.5 w-3.5 text-white/75 transition-transform duration-200",
                          expandedStates["admin-settings"] ? "rotate-0 text-[#eaf143]" : "-rotate-90"
                        )}
                        aria-hidden="true"
                      />
                    </SidebarMenuButton>
                    {expandedStates["admin-settings"] && (
                      <SidebarMenuSub className="ml-2.5 mr-0.5 pl-2.5 pr-0.5 py-1.5 mt-1.5 border-l border-white/20 space-y-1 max-h-[48vh] overflow-y-auto hide-scrollbar">
                        {/* Group: Platform & Security */}
                        {(canAccessLoginReport || isSuperAdmin || isRealAdmin || isMarketingSpecialist) && (
                          <div className="space-y-0.5">
                            <div className="px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-widest text-[#eaf143]/75 select-none">
                              Platform &amp; Access
                            </div>
                            {canAccessLoginReport && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={isActive('/admin/login-report')}>
                                  <Link href="/admin/login-report" title="Login Activity">
                                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Login Activity</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                            {(isSuperAdmin || isRealAdmin || isMarketingSpecialist) && (
                              <>
                                <SidebarMenuSubItem>
                                  <SidebarMenuSubButton asChild isActive={pathname === '/admin/settings'}>
                                    <Link href="/admin/settings" title="User & Role Settings">
                                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>User &amp; Role Settings</span>
                                    </Link>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                                {canAccessMenuAndPageAccess(userProfile, isSuperAdmin, effectiveUid) && (
                                  <SidebarMenuSubItem>
                                    <SidebarMenuSubButton asChild isActive={isActive('/admin/settings/roles')}>
                                      <Link href="/admin/settings/roles" title="Menu Links & Page Access">
                                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Menu &amp; Page Access</span>
                                      </Link>
                                    </SidebarMenuSubButton>
                                  </SidebarMenuSubItem>
                                )}
                              </>
                            )}
                            {isSuperAdmin && !isMarketingSpecialist && (
                              <>
                                <SidebarMenuSubItem>
                                  <SidebarMenuSubButton asChild isActive={isActive('/admin/app-tickets')}>
                                    <Link href="/admin/app-tickets" title="App Tickets & Feedback">
                                      <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>App Tickets</span>
                                    </Link>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                                <SidebarMenuSubItem>
                                  <SidebarMenuSubButton asChild isActive={isActive('/admin/api-logs')}>
                                    <Link href="/admin/api-logs" title="API & Webhook Logs">
                                      <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>API &amp; Webhook Logs</span>
                                    </Link>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              </>
                            )}
                          </div>
                        )}

                        {/* Group: Sales & CS Config */}
                        {((isSuperAdmin && !isMarketingSpecialist) || userProfile?.activeRole === 'Sales Manager') && (
                          <div className="space-y-0.5 pt-1 border-t border-white/10">
                            <div className="px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-widest text-[#eaf143]/75 select-none">
                              Sales &amp; CS Config
                            </div>
                            {canAccessAmCalendars(userProfile, isSuperAdmin, effectiveUid) && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={isActive('/admin/settings/am-calendar')}>
                                  <Link href="/admin/settings/am-calendar" title="AM Calendars">
                                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>AM Calendars</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                            {canAccessAmLeaveSettings(userProfile, isSuperAdmin, effectiveUid) && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={isActive('/admin/settings/am-leave')}>
                                  <Link href="/admin/settings/am-leave" title="AM Leave Settings">
                                    <CalendarOff className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>AM Leave Settings</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                            <SidebarMenuSubItem>
                              <SidebarMenuSubButton asChild isActive={isActive('/admin/settings/cancellation-reasons')}>
                                <Link href="/admin/settings/cancellation-reasons" title="Cancellation Hierarchy">
                                  <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Cancellation Reasons</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          </div>
                        )}

                        {/* Group: System & Data */}
                        {(isSuperAdmin || isMarketingSpecialist) && (
                          <div className="space-y-0.5 pt-1 border-t border-white/10">
                            <div className="px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-widest text-[#eaf143]/75 select-none">
                              Data &amp; Imports
                            </div>
                            <SidebarMenuSubItem>
                              <SidebarMenuSubButton asChild isActive={isActive('/admin/data')}>
                                <Link href="/admin/data" title="Data Management">
                                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Data Management</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                            {canAccessLocationsImport(userProfile, isSuperAdmin, effectiveUid) && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild isActive={isActive('/admin/locations/import')}>
                                  <Link href="/admin/locations/import" title="Locations Import">
                                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Locations Import</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                          </div>
                        )}
                      </SidebarMenuSub>
                    )}
                  </>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          )}
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        {isImpersonating && userProfile && (
          <div className="bg-amber-400 text-slate-950 px-3 sm:px-5 py-2 border-b border-amber-500/60 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-40 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[11px] bg-slate-950 text-amber-300 px-2 py-0.5 rounded-md shrink-0">
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {isFranchiseeRole ? 'Franchisee Session' : 'User Session'}
              </span>
              <span className="font-semibold truncate">
                Logged in as <strong className="underline decoration-slate-950/40">{userProfile.displayName || userProfile.email}</strong>
                {userProfile.email ? ` (${userProfile.email})` : ''}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold bg-amber-500/40 border border-slate-950/15 px-2 py-0.5 rounded-md capitalize">
                <UserCheck className="h-3 w-3" aria-hidden="true" />
                Role: {userProfile.activeRole || userProfile.role || 'User'}
              </span>
              {userProfile.franchisee && (
                <span className="hidden md:inline-flex items-center gap-1 text-xs font-semibold bg-amber-500/40 border border-slate-950/15 px-2 py-0.5 rounded-md">
                  <Store className="h-3 w-3" aria-hidden="true" />
                  Territory: {userProfile.franchisee}
                </span>
              )}
              <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-950/10 text-slate-900 px-2 py-0.5 rounded-md">
                Full Edit &amp; Debug Access
              </span>
            </div>
            <Button
              size="sm"
              variant="default"
              onClick={() => stopImpersonating()}
              className="h-7 px-3 text-xs font-bold bg-slate-950 hover:bg-slate-800 text-white rounded-lg shrink-0 gap-1.5 shadow-2xs"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {isFranchiseeRole ? 'Exit Franchisee View' : 'Exit User View'}
            </Button>
          </div>
        )}
        <header className={cn(
          "flex h-12 items-center justify-between gap-2 sm:gap-4 border-b bg-sidebar/95 md:bg-[#d0dfcd]/85 backdrop-blur-md text-sidebar-foreground md:text-[#1A3D33] px-2.5 sm:px-5 sticky z-30 transition-[box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
          isHeaderScrolled
            ? "border-white/20 md:border-[#1A3D33]/15 shadow-[0_6px_24px_-4px_rgba(0,0,0,0.28)] md:shadow-[0_4px_20px_-4px_rgba(26,61,51,0.08)] bg-sidebar/98 md:bg-[#d0dfcd]/95"
            : "border-white/10 md:border-[#1A3D33]/10 shadow-xs md:shadow-none",
          isImpersonating ? "top-[41px]" : "top-0"
        )}>
          {/* Left: Mobile Trigger + Logo, or Unboxed Breadcrumb on Desktop */}
          <div className="flex items-center gap-2 min-w-0">
            <SidebarTrigger className="md:hidden h-8 w-8 rounded-full text-white/85 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-[#eaf143]" />
            <Link href="/" className="md:hidden flex items-center shrink-0">
              <span className="logo-text text-lg font-bold text-white tracking-tight leading-none">
                prospect<span className="logo-plus">.plus</span>
              </span>
            </Link>
            <nav
              aria-label="Breadcrumb"
              className="hidden md:flex items-center gap-1 min-w-0 text-[11px]"
            >
              {(() => {
                const trail = getBreadcrumbTrail(pathname);
                return trail.map((crumb, idx) => {
                  const isLast = idx === trail.length - 1;
                  return (
                    <Fragment key={`${crumb.label}-${idx}`}>
                      {idx > 0 && (
                        <ChevronRight className="h-3 w-3 text-[#1A3D33]/35 shrink-0" aria-hidden="true" />
                      )}
                      {isLast ? (
                        <span className="font-semibold text-xs text-[#1A3D33] truncate max-w-[240px]">
                          {crumb.label}
                        </span>
                      ) : crumb.href ? (
                        <Link
                          href={crumb.href}
                          className="text-[#2A4E43]/75 hover:text-[#095c7b] font-medium tracking-wide truncate max-w-[150px] transition-colors"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span className="text-[#2A4E43]/75 font-medium tracking-wide truncate max-w-[150px]">
                          {crumb.label}
                        </span>
                      )}
                    </Fragment>
                  );
                });
              })()}
            </nav>
          </div>

          {/* Right: Clean Utilities Directly on Sage Strip */}
          <div className="flex items-center justify-end gap-1 shrink-0">
            {userProfile?.linkedSalesRep && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleCalendlyClick}
                className="hidden md:inline-flex h-8 rounded-full border-[#095c7b]/20 bg-white/80 text-[#095c7b] font-semibold text-xs hover:bg-white active:scale-[0.97] shadow-none px-3 transition-all duration-150"
              >
                <Calendar className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {userProfile.linkedSalesRep} Calendar
              </Button>
            )}
            <UniversalSearch />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => startTour()}
              title="Start Walkthrough"
              aria-label="Start Interactive Walkthrough"
              className="h-8 w-8 rounded-full text-white/80 md:text-[#1A3D33]/80 hover:text-white md:hover:text-[#095c7b] hover:bg-white/10 md:hover:bg-[#1A3D33]/8 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-all duration-150"
            >
              <HelpCircle className="h-[17px] w-[17px]" aria-hidden="true" />
            </Button>
            <NotificationCenter />
            <FranchiseeSwitcher />
            <div className="h-4 w-px bg-white/15 md:bg-[#1A3D33]/15 hidden sm:block mx-1" aria-hidden="true" />
            {(() => {
              const avatarName = userProfile?.displayName || user?.displayName;
              const avatarEmail = userProfile?.email || user?.email;
              const avatarColors = getUserColor(avatarName, avatarEmail, userProfile?.avatarColor);
              const initials = getUserInitials(avatarName, avatarEmail);
              const displayLabel = avatarName || avatarEmail?.split("@")[0] || "Account";

              return (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      id="step-settings-panel"
                      variant="ghost"
                      size="icon"
                      title={`${displayLabel} — Account & Settings`}
                      aria-label={`${displayLabel} — Account & Settings`}
                      className="group h-8 w-8 rounded-full p-0 hover:bg-white/10 md:hover:bg-[#1A3D33]/8 data-[state=open]:bg-white/15 md:data-[state=open]:bg-[#1A3D33]/12 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-all duration-150"
                    >
                      <div
                        style={{ backgroundColor: avatarColors.bg, color: avatarColors.text }}
                        className="h-8 w-8 rounded-full font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs ring-1 ring-white/25 md:ring-[#1A3D33]/15 group-hover:ring-white/50 md:group-hover:ring-[#095c7b]/40 transition-all"
                      >
                        {initials}
                      </div>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={8}
                    className="w-72 rounded-2xl border border-slate-200/90 bg-white p-1.5 text-slate-900 shadow-xl"
                  >
                    {/* User Identity Card Header */}
                    <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-3 mb-1">
                      <div className="flex items-center gap-3">
                        <div
                          style={{ backgroundColor: avatarColors.bg, color: avatarColors.text }}
                          className="h-10 w-10 rounded-full font-bold text-sm flex items-center justify-center shrink-0 shadow-xs ring-2 ring-slate-200/80"
                        >
                          {initials}
                        </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-900 truncate">
                          {userProfile?.displayName || user?.displayName || 'Account'}
                        </span>
                        {isImpersonating && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                            Impersonating
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-600 truncate">
                        {userProfile?.email || user?.email}
                      </span>
                      {(userProfile?.telcodePhoneNumber || userProfile?.dialpadPhoneNumber || userProfile?.phoneNumber) && (
                        <span className="text-[11px] font-medium text-slate-500 mt-0.5 flex items-center gap-1">
                          <Phone className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
                          {formatAustralianPhoneNumber(userProfile.telcodePhoneNumber || userProfile.dialpadPhoneNumber || userProfile.phoneNumber || '')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-200/80 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Active Role
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#095c7b] bg-[#095c7b]/10 border border-[#095c7b]/20 px-2.5 py-0.5 rounded-full capitalize">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#095c7b]" aria-hidden="true" />
                      {userProfile?.activeRole || userProfile?.role || 'User'}
                    </span>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-200/80">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Badge Color
                      </span>
                      <span className="text-[10px] text-slate-400">Saved to profile</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {USER_COLOR_SWATCHES.map((swatch) => {
                        const isSelected = (userProfile?.avatarColor || avatarColors.bg).toLowerCase() === swatch.hex.toLowerCase();
                        return (
                          <button
                            key={swatch.hex}
                            type="button"
                            title={swatch.label}
                            aria-label={`Set badge color to ${swatch.label}`}
                            aria-pressed={isSelected}
                            onClick={async (e) => {
                              e.stopPropagation();
                              registerUserColor(avatarName, avatarEmail, swatch.hex);
                              if (updateUserProfile) {
                                await updateUserProfile({ avatarColor: swatch.hex });
                              }
                            }}
                            style={{ backgroundColor: swatch.hex }}
                            className={cn(
                              "h-5 w-5 rounded-full transition-all cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1",
                              isSelected ? "ring-2 ring-slate-900 ring-offset-1 scale-110" : "hover:scale-110 opacity-85 hover:opacity-100"
                            )}
                          >
                            {isSelected && <Check className="h-3 w-3 text-white drop-shadow-2xs" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {isImpersonating && (
                  <div className="mb-1">
                    <DropdownMenuItem
                      onClick={() => stopImpersonating()}
                      className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 focus:bg-amber-100 focus:text-amber-950 border border-amber-200/80 mb-1"
                    >
                      <LogOut className="mr-2 h-4 w-4 text-amber-700" aria-hidden="true" />
                      <span>{isFranchiseeRole ? 'Exit Franchisee View' : 'Exit User View'}</span>
                    </DropdownMenuItem>
                  </div>
                )}

                {/* Section: Workspace & Preferences */}
                <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
                  Workspace &amp; Preferences
                </div>

                {isFranchiseeRole ? (
                  <>
                    <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                      <Link href="/my-franchise" className="flex items-center gap-2.5">
                        <Store className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                        <span>My Franchise &amp; Territory</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                      <Link href="/franchisee/leave-register" className="flex items-center gap-2.5">
                        <CalendarOff className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                        <span>Leave Register</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                      <Link href="/franchisee/leave-coverage" className="flex items-center gap-2.5">
                        <ShieldCheck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                        <span>Leave & Coverage Tracker</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                      <Link href="/franchisee/update-details" className="flex items-center gap-2.5">
                        <KeyRound className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                        <span>Contact &amp; 2FA Settings</span>
                      </Link>
                    </DropdownMenuItem>
                  </>
                ) : (
                  canViewFranchiseeLeaveRegister && (
                    <>
                      <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                        <Link href="/franchisee/leave-register" className="flex items-center gap-2.5">
                          <CalendarOff className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                          <span>Franchisee Leave Register</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                        <Link href="/franchisee/leave-coverage" className="flex items-center gap-2.5">
                          <ShieldCheck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                          <span>Leave & Coverage Tracker</span>
                        </Link>
                      </DropdownMenuItem>
                    </>
                  )
                )}

                {userProfile?.assignedRoles && userProfile.assignedRoles.length > 1 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900 data-[state=open]:bg-slate-100 data-[state=open]:text-slate-900">
                      <ChevronsUpDown className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                      <span>Switch Role</span>
                      <span className="ml-auto mr-1 text-[10px] font-semibold text-slate-400">
                        {userProfile.assignedRoles.length} available
                      </span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent
                      alignOffset={-4}
                      sideOffset={6}
                      className="w-52 rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-xl"
                    >
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
                        Assigned Roles
                      </div>
                      <DropdownMenuSeparator className="bg-slate-100 my-1" />
                      {userProfile.assignedRoles.map((r) => {
                        const isCurrentRole = r === userProfile.activeRole;
                        return (
                          <DropdownMenuItem
                            key={r}
                            onClick={() => switchRole(r)}
                            className={cn(
                              "cursor-pointer rounded-lg px-2.5 py-2 text-xs flex items-center justify-between focus:bg-slate-100 focus:text-slate-900",
                              isCurrentRole ? "bg-[#095c7b]/8 font-bold text-[#095c7b]" : "font-medium text-slate-700"
                            )}
                          >
                            <span className="capitalize">{r}</span>
                            {isCurrentRole && <CheckCircle2 className="h-4 w-4 text-[#095c7b] ml-2 shrink-0" aria-hidden="true" />}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}

                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  role="menuitemcheckbox"
                  aria-checked={Boolean(userProfile?.sidebarAlwaysOpen)}
                  className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900 flex items-center justify-between gap-3"
                  onClick={async () => {
                    if (updateUserProfile) {
                      await updateUserProfile({
                        sidebarAlwaysOpen: !userProfile?.sidebarAlwaysOpen
                      });
                    }
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <PanelLeft className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    <span>Keep Sidebar Open</span>
                  </div>
                  <div
                    className={cn(
                      "w-9 h-5 rounded-full transition-colors p-0.5 flex items-center shrink-0",
                      userProfile?.sidebarAlwaysOpen ? "bg-[#095c7b] justify-end" : "bg-slate-300 justify-start"
                    )}
                  >
                    <div className="w-4 h-4 rounded-full bg-white shadow-2xs transition-transform" />
                  </div>
                </DropdownMenuItem>

                {canViewAccountManagerPipeline && (
                  <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                    <Link href="/account-manager/settings" className="w-full flex items-center gap-2.5">
                      <Calendar className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                      <span>AM Calendar &amp; Availability</span>
                    </Link>
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator className="bg-slate-200/75 my-1.5" />

                {/* Section: Support & Security */}
                <div className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
                  Support &amp; Security
                </div>

                <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                  <Link href="/app-tickets/create" className="w-full flex items-center gap-2.5">
                    <PlusCircle className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    <span>Submit Feedback or Bug</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900">
                  <Link href="/app-tickets" className="w-full flex items-center gap-2.5">
                    <Ticket className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    <span>View Feedback &amp; Ideas</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handlePasswordReset}
                  disabled={isResettingPassword}
                  className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 focus:bg-slate-100 focus:text-slate-900 flex items-center gap-2.5"
                >
                  <KeyRound className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                  <span>{isResettingPassword ? "Sending Reset Email..." : "Reset Password"}</span>
                </DropdownMenuItem>

                <DropdownMenuSeparator className="bg-slate-200/75 my-1.5" />

                {/* Compact Footer: Legal Links + Destructive Sign Out */}
                <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-slate-500">
                  <div className="flex items-center gap-2">
                    <Link href="/privacy-policy" className="hover:text-[#095c7b] hover:underline transition-colors">
                      Privacy Policy
                    </Link>
                    <span className="text-slate-300" aria-hidden="true">&bull;</span>
                    <Link href="/terms" className="hover:text-[#095c7b] hover:underline transition-colors">
                      Terms
                    </Link>
                  </div>
                </div>

                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="cursor-pointer rounded-lg px-2.5 py-2 mt-0.5 text-xs font-semibold text-red-600 hover:bg-red-50 focus:bg-red-50 focus:text-red-700 flex items-center gap-2.5 transition-colors"
                >
                  <LogOut className="h-4 w-4 text-red-600" aria-hidden="true" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
              );
            })()}
          </div>
        </header>

        {isSessionActive && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 flex items-center justify-between text-sm text-red-800 sticky top-14 z-20 shadow-sm animate-in slide-in-from-top duration-200">
            <div className="flex flex-wrap items-center gap-3">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600"></span>
              </span>
              <span className="font-bold tracking-wider uppercase text-xs text-red-700">Dialing Session Active</span>
              <span className="text-red-200">|</span>
              <div className="flex items-center gap-1.5 font-mono text-slate-700 bg-white px-2.5 py-1 rounded-md border border-red-200 shadow-inner">
                <Clock className="h-4 w-4 text-red-500 animate-pulse" />
                <span className="font-semibold">{formatTime(elapsedTime)}</span>
              </div>
              <span className="text-red-200">|</span>
              <span className="text-red-900 font-medium">
                Progress: <strong className="text-red-700 bg-red-100 px-2 py-0.5 rounded font-bold">{leadsVisited.length}</strong> / {sessionLeadIds.length + leadsVisited.length} leads
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={endSession}
                className="text-red-700 hover:text-red-800 hover:bg-red-100 h-8 px-3 text-xs flex items-center gap-1.5 border border-red-200"
              >
                <XCircle className="h-4 w-4" />
                End Session
              </Button>
            </div>
          </div>
        )}

        {hasMissingDeployment && userProfile?.activeRole === 'Field Sales' && (
          <div className="bg-amber-100 border-b border-amber-200 px-4 py-3 flex items-center justify-between text-amber-800 text-sm font-medium animate-in slide-in-from-top duration-300">
            <div className="flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
              <span>You haven't logged your area deployment for today yet. Logging your area helps with global reporting.</span>
            </div>
            <Button variant="outline" size="sm" id="step-trigger-daily-area-log" className="bg-amber-600 text-white hover:bg-amber-700 border-none shrink-0" onClick={() => setShowAreaLog(true)}>
              Log Deployment Now
            </Button>
          </div>
        )}

        <div ref={containerRef} className="px-3 sm:px-6 lg:px-8 pt-2 sm:pt-3 lg:pt-4 pb-20 md:pb-8 flex-grow max-w-full overflow-x-hidden animate-enter-fade-up">
          {isBlockedForUserRole(pathname, userProfile?.activeRole, isSuperAdmin, userProfile, effectiveUid, canView, isExplicitUserGrant) ? (
            <AccessDenied />
          ) : (
            children
          )}
        </div>

        {/* Enterprise Smooth Scroll-to-Top Floating Button */}
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll back to top"
          title="Back to top"
          className={cn(
            "fixed z-40 right-4 bottom-20 md:right-24 md:bottom-7 h-10 w-10 rounded-full bg-[#095c7b] text-white border border-white/20 shadow-[0_4px_16px_rgba(9,92,123,0.35)] hover:bg-[#074760] hover:shadow-[0_6px_20px_rgba(9,92,123,0.45)] hover:-translate-y-0.5 active:scale-95 flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer",
            showScrollTop
              ? "opacity-100 translate-y-0 pointer-events-auto"
              : "opacity-0 translate-y-3 pointer-events-none"
          )}
        >
          <ArrowUp className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
        </button>
        <footer className="p-4 sm:p-6 text-center text-xs text-muted-foreground border-t pb-24 md:pb-6 flex flex-wrap items-center justify-center gap-2">
          <span>&copy; {new Date().getFullYear()} prospect.plus. All rights reserved.</span>
          <span>&middot;</span>
          <Link href="/privacy-policy" className="hover:text-[#095c7b] underline transition-colors">
            Privacy Policy
          </Link>
          <span>&middot;</span>
          <Link href="/terms" className="hover:text-[#095c7b] underline transition-colors">
            Terms &amp; Conditions
          </Link>
        </footer>

        {/* Mobile Bottom Navigation Bar */}
        <nav aria-label="Mobile Navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#095c7b]/98 backdrop-blur-md border-t border-white/15 shadow-[0_-4px_20px_rgba(0,0,0,0.2)] px-1.5 py-1 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-5 gap-1 items-end justify-items-center max-w-md mx-auto">
            {/* 1. Left 1: Leads */}
            <Link
              href={isFranchiseeRole ? "/franchisee-leads" : "/leads"}
              className={cn(
                "flex flex-col items-center justify-center w-full min-h-[44px] py-1 rounded-lg transition-colors text-[10px] font-medium gap-0.5 active:bg-white/10",
                isActive("/franchisee-leads") || (isActive("/leads") && !isActive("/leads/new"))
                  ? "text-[#eaf143] font-bold"
                  : "text-slate-200 hover:text-white"
              )}
            >
              <Briefcase className={cn("h-5 w-5", isActive("/franchisee-leads") || (isActive("/leads") && !isActive("/leads/new")) ? "text-[#eaf143] stroke-[2.5]" : "text-slate-300")} />
              <span className="truncate max-w-[64px] text-center leading-tight">Leads</span>
            </Link>

            {/* 2. Left 2: Lookup */}
            <Link
              href="/account-lookup"
              className={cn(
                "flex flex-col items-center justify-center w-full min-h-[44px] py-1 rounded-lg transition-colors text-[10px] font-medium gap-0.5 active:bg-white/10",
                isActive("/account-lookup")
                  ? "text-[#eaf143] font-bold"
                  : "text-slate-200 hover:text-white"
              )}
            >
              <Search className={cn("h-5 w-5", isActive("/account-lookup") ? "text-[#eaf143] stroke-[2.5]" : "text-slate-300")} />
              <span className="truncate max-w-[64px] text-center leading-tight">Lookup</span>
            </Link>

            {/* 3. CENTER: Create Lead (Prominent Action Button) */}
            <Link
              href="/leads/new"
              className="flex flex-col items-center justify-center w-full relative -mt-3.5 group"
            >
              <div className={cn(
                "h-11 w-11 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ring-4 ring-[#095c7b]",
                isActive("/leads/new")
                  ? "bg-[#eaf143] text-[#095c7b]"
                  : "bg-[#eaf143] text-[#095c7b] hover:bg-yellow-300"
              )}>
                <Plus className="h-6 w-6 stroke-[3]" />
              </div>
              <span className={cn(
                "text-[10px] font-semibold mt-0.5 truncate max-w-[68px] text-center leading-tight",
                isActive("/leads/new") ? "text-[#eaf143] font-bold" : "text-slate-200"
              )}>
                Create Lead
              </span>
            </Link>

            {/* 4. Right 1: Snapshot */}
            <Link
              href="/sales-snapshot"
              className={cn(
                "flex flex-col items-center justify-center w-full min-h-[44px] py-1 rounded-lg transition-colors text-[10px] font-medium gap-0.5 active:bg-white/10",
                isActive("/sales-snapshot")
                  ? "text-[#eaf143] font-bold"
                  : "text-slate-200 hover:text-white"
              )}
            >
              <Layers className={cn("h-5 w-5", isActive("/sales-snapshot") ? "text-[#eaf143] stroke-[2.5]" : "text-slate-300")} />
              <span className="truncate max-w-[64px] text-center leading-tight">Snapshot</span>
            </Link>

            {/* 5. Right 2: Full Menu Drawer Trigger (One-Handed Thumb Access) */}
            <button
              type="button"
              onClick={() => setOpenMobile(true)}
              aria-label="Open Navigation Menu"
              className="flex flex-col items-center justify-center w-full min-h-[44px] py-1 rounded-lg transition-colors text-[10px] font-medium gap-0.5 text-slate-200 hover:text-white active:bg-white/10"
            >
              <Menu className="h-5 w-5 text-slate-300" />
              <span className="truncate max-w-[64px] text-center leading-tight">Menu</span>
            </button>
          </div>
        </nav>
        <UnassignedCallDialog />
        <AskChatbot />
        <CommandPalette />

        {/* Customize Pinned Shortcuts Dialog */}
        <Dialog open={showPinModal} onOpenChange={setShowPinModal}>
          <DialogContent className="max-w-md max-h-[85vh] flex flex-col p-6">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                <Star className="h-5 w-5 fill-[#eaf143] text-[#095c7b]" />
                Customize Pinned Quick Access
              </DialogTitle>
            </DialogHeader>
            <p className="text-xs text-muted-foreground -mt-2 mb-2">
              Select the pages you want pinned to the top of your sidebar for instant 1-click access.
            </p>
            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {Array.from(new Set(Object.values(PINNABLE_ITEMS).map(i => i.category)))
                .filter(category => !isFranchiseeRole || category !== 'Field & Logistics')
                .map(category => (
                  <div key={category} className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 border-b pb-1">
                      {category}
                    </h4>
                    <div className="grid grid-cols-1 gap-1.5 pl-1">
                      {Object.values(PINNABLE_ITEMS)
                        .filter(i => i.category === category && (!isFranchiseeRole || (!i.href.startsWith('/admin/franchisees') && i.href !== '/scans/top-users/contact-report')) && !isBlockedForUserRole(i.href, userProfile?.activeRole, isSuperAdmin, userProfile, effectiveUid, canView, isExplicitUserGrant))
                        .map(item => {
                          const isPinned = pinnedPaths.includes(item.href);
                          const ItemIcon = item.icon;
                          return (
                            <label
                              key={item.href}
                              className={`flex items-center justify-between p-2 rounded-md border text-sm cursor-pointer transition-colors ${isPinned ? 'bg-primary/10 border-primary/30 font-medium' : 'bg-card border-border hover:bg-slate-50'
                                }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <ItemIcon className="h-4 w-4 text-primary" />
                                <span>{item.label}</span>
                              </div>
                              <Checkbox
                                checked={isPinned}
                                onCheckedChange={() => togglePinItem(item.href)}
                              />
                            </label>
                          );
                        })}
                    </div>
                  </div>
                ))}
            </div>
            <div className="pt-4 border-t flex justify-end">
              <Button onClick={() => setShowPinModal(false)} className="bg-[#095c7b] text-white hover:bg-[#074760]">
                Done
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </SidebarInset>
    </>
  )
}

const isBlockedForUserRole = (
  path: string,
  role?: string,
  isSuperAdminFlag?: boolean,
  userProfileObj?: any,
  userUid?: string | null,
  canViewFeature?: (feature: string) => boolean,
  isExplicitGrant?: (feature: string) => boolean
) => {
  // Strictly lock Login Activity Report to authorized UIDs only (blocks excluded SuperAdmins)
  if (path === '/admin/login-report' || path.startsWith('/admin/login-report/')) {
    return !canAccessLoginActivity(userProfileObj?.uid || userUid, Boolean(isSuperAdminFlag));
  }

  // Strictly lock Accounting, Chart of Accounts, Financial Dashboard, and Service Line Items & Commissions
  if (
    path === '/admin/chart-of-accounts' ||
    path.startsWith('/admin/chart-of-accounts/') ||
    path === '/admin/financial-dashboard' ||
    path.startsWith('/admin/financial-dashboard/') ||
    path === '/admin/accounting' ||
    path.startsWith('/admin/accounting/')
  ) {
    if (canViewFeature) {
      return !canViewFeature('accountingAndFinance');
    }
    return !canAccessAccountingAndFinance(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/invoices' || path.startsWith('/admin/invoices/')) {
    return !canAccessInvoicesAndCredits(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/invoicing-completion' || path.startsWith('/admin/invoicing-completion/')) {
    return !canAccessInvoicingCompletion(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/invoice-rate-changes' || path.startsWith('/admin/invoice-rate-changes/')) {
    return !canAccessInvoiceRateChanges(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/invoice-templates' || path.startsWith('/admin/invoice-templates/')) {
    return !canManageInvoiceTemplates(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  if (
    path === '/admin/services' ||
    path.startsWith('/admin/services/') ||
    path === '/admin/products' ||
    path.startsWith('/admin/products/') ||
    path === '/admin/surcharges-fees' ||
    path.startsWith('/admin/surcharges-fees/') ||
    path === '/admin/non-customer-items' ||
    path.startsWith('/admin/non-customer-items/')
  ) {
    if (canViewFeature) {
      return !canViewFeature('invoicingCatalog');
    }
    return !canAccessInvoicingCatalog(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Strictly lock Franchisee Commission & Financial Reporting
  if (
    path === '/admin/franchisee-commission' ||
    path.startsWith('/admin/franchisee-commission/')
  ) {
    const isFran = role === 'Franchisee' || role?.toLowerCase() === 'franchisee';
    if (canViewFeature) {
      if (canViewFeature('franchiseeCommission')) return false;
      return !(isFran && canAccessFranchiseeCommission(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid));
    }
    return !canAccessFranchiseeCommission(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (
    path === '/financial-reporting' ||
    path.startsWith('/financial-reporting/')
  ) {
    const isFran = role === 'Franchisee' || role?.toLowerCase() === 'franchisee';
    if (canViewFeature) {
      if (canViewFeature('financialReporting')) return false;
      return !(isFran && canAccessFinancialReporting(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid));
    }
    return !canAccessFinancialReporting(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Strictly lock Accounts Enquiries Report
  if (
    path === '/admin/accounts-enquiries/reporting' ||
    path.startsWith('/admin/accounts-enquiries/reporting/')
  ) {
    return !canAccessAccountsEnquiriesReporting(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag));
  }

  // Strictly lock Debt Management and Accounts Enquiries
  if (
    path === '/admin/debt-management' ||
    path.startsWith('/admin/debt-management/') ||
    path === '/admin/accounts-enquiries' ||
    path.startsWith('/admin/accounts-enquiries/')
  ) {
    if (canViewFeature) {
      return !canViewFeature('debtManagement');
    }
    return !canAccessDebtManagement(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Strictly lock Debt Collections Report
  if (path === '/admin/debt-reporting' || path.startsWith('/admin/debt-reporting/')) {
    if (canViewFeature) {
      return !canViewFeature('debtReporting');
    }
    return !canAccessDebtReporting(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Strictly lock Missing Fuel Surcharge page (Admins, SuperAdmins, Finance Managers)
  if (path === '/admin/missing-fuel-surcharge' || path.startsWith('/admin/missing-fuel-surcharge/')) {
    if (canViewFeature) {
      return !canViewFeature('missingFuelSurcharge');
    }
    return !canAccessMissingFuelSurcharge(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Strictly lock Customer Invoicing
  if (path === '/admin/customer-invoicing' || path.startsWith('/admin/customer-invoicing/')) {
    const isFran = role === 'Franchisee' || role?.toLowerCase() === 'franchisee';
    if (canViewFeature) {
      if (canViewFeature('customerInvoicing')) return false;
      return !(isFran && canAccessCustomerInvoicing(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid));
    }
    return !canAccessCustomerInvoicing(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }

  // Control Ask Prospect+ via Menu & Page Access
  if (path === '/ask' || path.startsWith('/ask/')) {
    if (canViewFeature) {
      return !canViewFeature('askProspectPlus');
    }
    return !canAccessAskProspectPlus(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag));
  }

  // Strictly lock Menu & Page Access, AM Leave, AM Calendars, and Locations Import for restricted admin UIDs
  if (path === '/admin/settings/roles' || path.startsWith('/admin/settings/roles/')) {
    return !canAccessMenuAndPageAccess(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/settings/am-leave' || path.startsWith('/admin/settings/am-leave/')) {
    return !canAccessAmLeaveSettings(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/settings/am-calendar' || path.startsWith('/admin/settings/am-calendar/')) {
    return !canAccessAmCalendars(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/locations/import' || path.startsWith('/admin/locations/import/')) {
    return !canAccessLocationsImport(userProfileObj || { activeRole: role, role }, Boolean(isSuperAdminFlag), userUid);
  }
  if (path === '/admin/api-logs' || path.startsWith('/admin/api-logs/')) {
    return !Boolean(isSuperAdminFlag);
  }

  // Strictly lock Partners pages (Participating LPOs, Shared Opportunities, LPO Reporting, Import LPOs) for restricted admin UIDs
  if (
    path === '/lpo-leads' ||
    path.startsWith('/lpo-leads/') ||
    path === '/lpo-opportunities' ||
    path === '/lpo-reporting' ||
    path.startsWith('/lpo-reporting/') ||
    path === '/admin/import-lpos' ||
    path.startsWith('/admin/import-lpos/')
  ) {
    if (!canAccessPartnersPages(userProfileObj || { activeRole: role, role }, userUid)) {
      return true;
    }
  }

  // Strictly lock excluded pages for Marketing Specialist and restricted admin UID a543AEr3TcaHyj4c1Gh0fJoQ6UB2
  const featureForPath = getFeatureIdForPath(path);
  const hasExplicitGrantForPath = Boolean(featureForPath && isExplicitGrant?.(featureForPath));

  const isScopedMarketingSpecialist =
    isMarketingSpecialistRole(userProfileObj || { activeRole: role, role }) ||
    userUid === 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2';
  if (isScopedMarketingSpecialist && !hasExplicitGrantForPath) {
    const blockedMarketingSpecialistPaths = [
      '/admin/dashboard',
      '/admin/mailbox',
      '/admin/brand-bot',
      '/customer-success/overview',
      '/customer-success/onboarding',
      '/customer-success/pipeline',
      '/customer-success/requests',
      '/customer-success/cancellation-reporting',
      '/admin/accounts-enquiries/reporting',
      '/posthog-analytics',
      '/admin/lifecycle-dashboard',
      '/scans/report',
      '/field-activity-report',
      '/admin/deployments',
      '/admin/partner-locations',
      '/admin/franchisees/presales',
      '/operations/franchise-prospects',
      '/admin/franchisees/operators',
      '/franchisee/leave-register',
      '/franchisee/leave-coverage',
      '/admin/franchisees/territory-map',
      '/admin/franchisees/suburb-mapping',
      '/admin/app-tickets',
      '/admin/settings/cancellation-reasons',
      '/admin/login-report',
      '/admin/settings/roles',
      '/admin/settings/am-leave',
      '/admin/settings/am-calendar',
      '/admin/locations/import',
    ];
    if (blockedMarketingSpecialistPaths.some(p => path === p || path.startsWith(p + '/'))) {
      return true;
    }
  }

  const isFranchisee = role === 'Franchisee' || role?.toLowerCase() === 'franchisee';
  if (!isFranchisee && (path === '/my-franchise' || path.startsWith('/my-franchise/'))) {
    return true;
  }
  if (isFranchisee && !hasExplicitGrantForPath) {
    const blockedFranchiseePaths = [
      '/admin/debt-management',
      '/admin/accounts-enquiries',
      '/reports',
      '/revenue-analysis',
      '/outbound-dialer-performance',
      '/inbound-reporting',
      '/field-activity-report',
      '/field-sales',
      '/visit-notes',
      '/capture-visit',
      '/leads/map',
      '/saved-routes',
      '/prospecting-areas',
      '/completed-routes',
      '/admin/franchisees',
      '/operations/franchise-prospects'
    ];
    if (blockedFranchiseePaths.some(p => path === p || path.startsWith(p + '/'))) {
      return true;
    }
  }

  // Enforce Page & Feature Access matrix & per-user overrides for all mapped routes
  if (featureForPath && canViewFeature && !canViewFeature(featureForPath)) {
    return true;
  }

  if (role !== 'user' && role !== 'Outbound Admin') return false;
  if (hasExplicitGrantForPath) return false;
  if (path === '/admin/marketing/import-leads') return false;
  return path.startsWith('/admin/marketing') ||
    path.startsWith('/admin/mailbox') ||
    path.startsWith('/admin/financial-dashboard') ||
    path.startsWith('/admin/lifecycle-dashboard') ||
    path.startsWith('/revenue-analysis') ||
    path === '/leads/suppressions';
};

const CUSTOM_TIMER_PATHS = [
  '/reports',
  '/revenue-analysis',
  '/reports/missed-calls',
  '/my-inbound-calls',
  '/my-calls',
  '/outbound-dialer-performance',
  '/inbound-reporting',
  '/leads',
  '/inbound-leads',
  '/sales-snapshot',
  '/account-manager/overview',
  '/account-manager/pipeline',
  '/account-manager/escalations',
  '/customer-success/overview',
  '/admin/tickets/overview',
  '/admin/debt-management/overview',
  '/admin/invoicing-completion',
  '/admin/invoice-rate-changes',
  '/admin/invoice-templates',
  '/admin/invoices',
  '/account-manager/reports',
  '/franchisee-home',
  '/franchisee-leads'
];

const isCustomPath = (path: string) => {
  if (path === '/leads') return true;
  return CUSTOM_TIMER_PATHS.some(p => p !== '/leads' && (path === p || path.startsWith(p + '/')));
};

const getPageNameFromPath = (path: string) => getHumanizedPageTitle(path);
