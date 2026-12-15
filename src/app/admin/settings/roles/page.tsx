"use client";

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { FullScreenLoader } from '@/components/ui/loader';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_ROLE_ACCESS } from '@/hooks/use-permissions';
import { canAccessMenuAndPageAccess, isExcludedAccountingUser } from '@/lib/lead-permissions';
import { getAllUsers } from '@/services/firebase';
import type { UserProfile } from '@/lib/types';
import {
  APP_BUTTONS,
  APP_FEATURES,
  CustomMenuItem,
  DEFAULT_MENU_CATALOG,
  EMPTY_NAVIGATION_CONFIG,
  MenuItemOverride,
  NAV_GROUP_OPTIONS,
  NAV_ICON_MAP,
  NAV_ICON_OPTIONS,
  NavigationConfig,
  UserAccessOverride,
  getParentFeatureId,
  normalizeRoleName,
  resolveMenuItemVisibility,
} from '@/lib/navigation-config';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  Link2,
  MousePointerClick,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const AVAILABLE_ROLES = [
  'Account Manager',
  'Account Managers',
  'Customer Service',
  'Customer Success',
  'Dashback',
  'Data Admin',
  'Debt Management',
  'Field Sales',
  'Field Sales Admin',
  'Finance',
  'Finance Manager',
  'Franchisee',
  'Lead Gen',
  'Lead Gen Admin',
  'Marketing Manager',
  'Marketing Specialist',
  'Operations',
  'Operations Manager',
  'Outbound Admin',
  'Sales Manager',
  'super user',
  'user',
];

function getEffectiveUserRole(u?: Partial<UserProfile> | null): string {
  if (!u) return '';
  const assigned = Array.isArray(u.assignedRoles) && u.assignedRoles.length > 0 ? u.assignedRoles : null;
  if (u.activeRole) {
    if (!assigned || assigned.includes(u.activeRole)) return u.activeRole;
  }
  if (assigned) {
    if (u.defaultRole && assigned.includes(u.defaultRole)) return u.defaultRole;
    return assigned[0] || '';
  }
  return u.defaultRole || u.role || '';
}

function ToggleSwitch({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-[#095c7b]' : 'bg-slate-200 hover:bg-slate-300'
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition-transform duration-150',
          checked ? 'translate-x-5' : 'translate-x-0'
        )}
      />
    </button>
  );
}

export default function RoleSettingsPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'access' | 'buttons' | 'menu'>('access');
  const [scopeMode, setScopeMode] = useState<'role' | 'user'>('role');

  // Saved baselines for dirty tracking
  const [savedMatrix, setSavedMatrix] = useState<Record<string, string[]>>({});
  const [savedUserOverrides, setSavedUserOverrides] = useState<Record<string, UserAccessOverride>>({});
  const [savedNavConfig, setSavedNavConfig] = useState<NavigationConfig>(EMPTY_NAVIGATION_CONFIG);

  // Working state
  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
  const [userOverrides, setUserOverrides] = useState<Record<string, UserAccessOverride>>({});
  const [navConfig, setNavConfig] = useState<NavigationConfig>(EMPTY_NAVIGATION_CONFIG);

  const [fetching, setFetching] = useState(true);
  const [saving, setSaving] = useState(false);

  // Scope selectors
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [users, setUsers] = useState<UserProfile[]>([]);

  // Filters
  const [featureSearch, setFeatureSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [accessStatusFilter, setAccessStatusFilter] = useState<'all' | 'allowed' | 'blocked' | 'overridden'>('all');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [buttonSearch, setButtonSearch] = useState('');
  const [selectedButtonCategory, setSelectedButtonCategory] = useState('all');
  const [selectedButtonPage, setSelectedButtonPage] = useState('all');
  const [collapsedButtonCategories, setCollapsedButtonCategories] = useState<Record<string, boolean>>({});
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedMenuGroup, setSelectedMenuGroup] = useState('all');

  // Inline custom link composer
  const [isAddLinkOpen, setIsAddLinkOpen] = useState(false);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkHref, setNewLinkHref] = useState('');
  const [newLinkGroup, setNewLinkGroup] = useState('dashboards');
  const [newLinkIcon, setNewLinkIcon] = useState('Globe');
  const [newLinkOrder, setNewLinkOrder] = useState('950');
  const [newLinkRoles, setNewLinkRoles] = useState<string[]>([]);

  useEffect(() => {
    if (!loading) {
      if (!canAccessMenuAndPageAccess(userProfile, isSuperAdmin, user?.uid)) {
        router.push('/');
        return;
      }

      const fetchConfig = async () => {
        try {
          const [matrixSnap, navSnap, fetchedUsers] = await Promise.all([
            getDoc(doc(firestore, 'settings', 'roleAccessMatrix')),
            getDoc(doc(firestore, 'settings', 'navigationConfig')),
            getAllUsers(),
          ]);

          if (matrixSnap.exists() && matrixSnap.data().features) {
            const data = matrixSnap.data();
            const mergedFeatures: Record<string, string[]> = {
              ...DEFAULT_ROLE_ACCESS,
              ...(data.features as Record<string, string[]>),
            };
            const loadedUserOverrides = (data.userOverrides || {}) as Record<string, UserAccessOverride>;
            setMatrix(mergedFeatures);
            setSavedMatrix(mergedFeatures);
            setUserOverrides(loadedUserOverrides);
            setSavedUserOverrides(loadedUserOverrides);
          } else {
            setMatrix({ ...DEFAULT_ROLE_ACCESS });
            setSavedMatrix({ ...DEFAULT_ROLE_ACCESS });
            setUserOverrides({});
            setSavedUserOverrides({});
          }

          if (navSnap.exists()) {
            const data = navSnap.data();
            const loadedNav: NavigationConfig = {
              overrides: data?.overrides || {},
              customItems: Array.isArray(data?.customItems) ? data.customItems : [],
            };
            setNavConfig(loadedNav);
            setSavedNavConfig(loadedNav);
          } else {
            setNavConfig(EMPTY_NAVIGATION_CONFIG);
            setSavedNavConfig(EMPTY_NAVIGATION_CONFIG);
          }

          const uniqueUsersMap = new Map<string, UserProfile>();
          for (const u of fetchedUsers) {
            if (u.uid && !uniqueUsersMap.has(u.uid)) {
              uniqueUsersMap.set(u.uid, u);
            }
          }
          const sortedUsers = Array.from(uniqueUsersMap.values()).sort((a, b) =>
            (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '')
          );
          setUsers(sortedUsers);
          if (sortedUsers.length > 0 && !selectedUserId) {
            setSelectedUserId(sortedUsers[0].uid);
          }
        } catch (error) {
          console.error('Error fetching settings:', error);
          toast({ title: 'Error loading permissions & menu config', variant: 'destructive' });
        } finally {
          setFetching(false);
        }
      };

      fetchConfig();
    }
  }, [loading, isSuperAdmin, userProfile, user?.uid, router, toast]);

  const hasUnsavedAccessChanges = useMemo(() => {
    return (
      JSON.stringify(matrix) !== JSON.stringify(savedMatrix) ||
      JSON.stringify(userOverrides) !== JSON.stringify(savedUserOverrides)
    );
  }, [matrix, savedMatrix, userOverrides, savedUserOverrides]);

  const hasUnsavedNavChanges = useMemo(() => {
    return JSON.stringify(navConfig) !== JSON.stringify(savedNavConfig);
  }, [navConfig, savedNavConfig]);

  const hasUnsavedChanges = hasUnsavedAccessChanges || hasUnsavedNavChanges;

  const selectedUserObj = useMemo(
    () => users.find((u) => u.uid === selectedUserId) || null,
    [users, selectedUserId]
  );

  const categories = useMemo(() => {
    const unique = Array.from(new Set(APP_FEATURES.map((f) => f.category)));
    return [
      { value: 'all', label: 'All Categories' },
      ...unique.map((c) => ({ value: c, label: c })),
    ];
  }, []);

  const userOptions = useMemo(() => {
    return users.map((u) => {
      const associatedRole = u.defaultRole || getEffectiveUserRole(u);
      return {
        value: u.uid,
        label: u.displayName || u.email || u.uid,
        sublabel: associatedRole || undefined,
      };
    });
  }, [users]);

  const roleOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Roles (Matrix & Global)' },
      ...AVAILABLE_ROLES.map((r) => ({ value: r, label: r })),
    ];
  }, []);

  const menuGroupFilterOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Sidebar Groups' },
      ...NAV_GROUP_OPTIONS.map((g) => ({ value: g.id, label: g.label })),
    ];
  }, []);

  const menuGroupSelectOptions = useMemo(() => {
    return NAV_GROUP_OPTIONS.map((g) => ({ value: g.id, label: g.label }));
  }, []);

  const iconOptions = useMemo(() => {
    return NAV_ICON_OPTIONS.map((name) => ({ value: name, label: name }));
  }, []);

  const filteredFeatures = useMemo(() => {
    const q = featureSearch.toLowerCase().trim();
    return APP_FEATURES.filter((f) => {
      if (selectedCategory !== 'all' && f.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.route.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q)
      );
    });
  }, [featureSearch, selectedCategory]);

  const groupedFeatures = useMemo(() => {
    const groups: Record<string, typeof APP_FEATURES> = {};
    for (const f of filteredFeatures) {
      if (!groups[f.category]) groups[f.category] = [];
      groups[f.category].push(f);
    }
    return Object.entries(groups);
  }, [filteredFeatures]);

  const buttonCategories = useMemo(() => {
    const unique = Array.from(new Set(APP_BUTTONS.map((b) => b.category)));
    return [
      { value: 'all', label: 'All Button Categories' },
      ...unique.map((c) => ({ value: c, label: c })),
    ];
  }, []);

  const buttonPageOptions = useMemo(
    () => [
      { value: 'all', label: 'All Profile Pages' },
      { value: 'Lead Profile', label: 'Lead Profile' },
      { value: 'Company Profile', label: 'Company Profile' },
      { value: 'Lead & Company Profile', label: 'Lead & Company Profile' },
    ],
    []
  );

  const filteredButtons = useMemo(() => {
    const q = buttonSearch.toLowerCase().trim();
    return APP_BUTTONS.filter((b) => {
      if (selectedButtonCategory !== 'all' && b.category !== selectedButtonCategory) return false;
      if (selectedButtonPage !== 'all' && b.page !== selectedButtonPage) return false;
      if (!q) return true;
      return (
        b.label.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.page.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [buttonSearch, selectedButtonCategory, selectedButtonPage]);

  const groupedButtons = useMemo(() => {
    const groups: Record<string, typeof APP_BUTTONS> = {};
    for (const b of filteredButtons) {
      if (!groups[b.category]) groups[b.category] = [];
      groups[b.category].push(b);
    }
    return Object.entries(groups);
  }, [filteredButtons]);

  const filteredBuiltInMenuItems = useMemo(() => {
    const q = menuSearch.toLowerCase().trim();
    return DEFAULT_MENU_CATALOG.filter((item) => {
      const ov = navConfig.overrides[item.defaultHref] || {};
      const effectiveGroup = ov.group || item.defaultGroup;
      const effectiveLabel = ov.label || item.defaultLabel;
      const effectiveHref = ov.href || item.defaultHref;

      if (selectedMenuGroup !== 'all' && effectiveGroup !== selectedMenuGroup) return false;
      if (!q) return true;
      return (
        effectiveLabel.toLowerCase().includes(q) ||
        effectiveHref.toLowerCase().includes(q) ||
        item.defaultLabel.toLowerCase().includes(q) ||
        item.defaultHref.toLowerCase().includes(q)
      );
    });
  }, [menuSearch, selectedMenuGroup, navConfig.overrides]);

  const filteredCustomItems = useMemo(() => {
    const q = menuSearch.toLowerCase().trim();
    return navConfig.customItems.filter((item) => {
      if (selectedMenuGroup !== 'all' && item.group !== selectedMenuGroup) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.href.toLowerCase().includes(q);
    });
  }, [menuSearch, selectedMenuGroup, navConfig.customItems]);

  const isFeatureLockedForRole = useCallback((featureId: string, role: string): boolean => {
    return featureId === 'invoiceRateChanges' && normalizeRoleName(role) === 'franchisee';
  }, []);

  // Role-level feature check (inherits from parentFeatureId when not explicitly set)
  const isRoleAllowedForFeature = useCallback(
    (featureId: string, role: string): boolean => {
      if (isFeatureLockedForRole(featureId, role)) return false;
      const norm = normalizeRoleName(role);
      if (norm === 'admin' || norm === 'superadmin') return true;
      if (Object.prototype.hasOwnProperty.call(matrix, featureId)) {
        return (matrix[featureId] || []).some((r) => normalizeRoleName(r) === norm);
      }
      const parentId = getParentFeatureId(featureId);
      if (parentId) {
        return (matrix[parentId] || []).some((r) => normalizeRoleName(r) === norm);
      }
      return false;
    },
    [isFeatureLockedForRole, matrix]
  );

  // User-level effective feature resolution
  const EXCLUDED_ADMIN_FEATURES = useMemo(
    () =>
      new Set([
        'accountingAndFinance',
        'invoicingCatalog',
        'franchiseeCommission',
        'financialReporting',
        'debtManagement',
        'debtReporting',
        'customerInvoicing',
      ]),
    []
  );

  const getUserFeatureState = useCallback(
    (featureId: string, targetUser: UserProfile | null) => {
      if (!targetUser) return { allowed: false, origin: 'role' as const, locked: false };
      const parentId = getParentFeatureId(featureId);
      if (
        (EXCLUDED_ADMIN_FEATURES.has(featureId) || (parentId && EXCLUDED_ADMIN_FEATURES.has(parentId))) &&
        isExcludedAccountingUser(targetUser, targetUser.uid)
      ) {
        return { allowed: false, origin: 'locked' as const, roleAllows: false, locked: true };
      }

      const effectiveRole = getEffectiveUserRole(targetUser);
      if (isFeatureLockedForRole(featureId, effectiveRole)) {
        return { allowed: false, origin: 'locked' as const, roleAllows: false, locked: true };
      }
      const roleNorm = normalizeRoleName(effectiveRole);
      const isRoleAdmin = roleNorm === 'admin' || roleNorm === 'superadmin';
      const roleAllows = isRoleAdmin || isRoleAllowedForFeature(featureId, effectiveRole);

      const ov = userOverrides[targetUser.uid];
      if (ov?.deny?.includes(featureId)) {
        return { allowed: false, origin: 'denied' as const, roleAllows, locked: false };
      }
      if (ov?.grant?.includes(featureId)) {
        return { allowed: true, origin: 'granted' as const, roleAllows, locked: false };
      }
      if (parentId && ov?.deny?.includes(parentId)) {
        return { allowed: false, origin: 'denied' as const, roleAllows, locked: false };
      }
      if (parentId && ov?.grant?.includes(parentId)) {
        return { allowed: true, origin: 'granted' as const, roleAllows, locked: false };
      }
      return { allowed: roleAllows, origin: 'role' as const, roleAllows, locked: false };
    },
    [EXCLUDED_ADMIN_FEATURES, isFeatureLockedForRole, isRoleAllowedForFeature, userOverrides]
  );

  const handleToggleRoleAccess = (featureId: string, role: string, forceValue?: boolean) => {
    if (isFeatureLockedForRole(featureId, role)) return;
    setMatrix((prev) => {
      const parentId = getParentFeatureId(featureId);
      const currentRoles = Object.prototype.hasOwnProperty.call(prev, featureId)
        ? prev[featureId] || []
        : parentId
          ? [...(prev[parentId] || [])]
          : [];
      const exists = currentRoles.some((r) => normalizeRoleName(r) === normalizeRoleName(role));
      const shouldAllow = forceValue !== undefined ? forceValue : !exists;
      const newRoles = shouldAllow
        ? exists
          ? currentRoles
          : [...currentRoles, role]
        : currentRoles.filter((r) => normalizeRoleName(r) !== normalizeRoleName(role));
      return { ...prev, [featureId]: newRoles };
    });
  };

  const handleSetUserFeatureOverride = (featureId: string, uid: string, allow: boolean) => {
    const targetUser = users.find((u) => u.uid === uid) || null;
    const effectiveRole = getEffectiveUserRole(targetUser);
    const roleNorm = normalizeRoleName(effectiveRole);
    const roleAllows =
      roleNorm === 'admin' ||
      roleNorm === 'superadmin' ||
      isRoleAllowedForFeature(featureId, effectiveRole);

    setUserOverrides((prev) => {
      const current = prev[uid] || {};
      const nextGrant = (current.grant || []).filter((id) => id !== featureId);
      const nextDeny = (current.deny || []).filter((id) => id !== featureId);

      // Only store an override if it differs from the role's inherited permission
      if (allow && !roleAllows) {
        nextGrant.push(featureId);
      } else if (!allow && roleAllows) {
        nextDeny.push(featureId);
      }

      const next = { ...prev };
      if (nextGrant.length === 0 && nextDeny.length === 0) {
        delete next[uid];
      } else {
        next[uid] = { grant: nextGrant, deny: nextDeny };
      }
      return next;
    });
  };

  const handleResetUserFeatureOverride = (featureId: string, uid: string) => {
    setUserOverrides((prev) => {
      const current = prev[uid];
      if (!current) return prev;
      const nextGrant = (current.grant || []).filter((id) => id !== featureId);
      const nextDeny = (current.deny || []).filter((id) => id !== featureId);
      const next = { ...prev };
      if (nextGrant.length === 0 && nextDeny.length === 0) {
        delete next[uid];
      } else {
        next[uid] = { grant: nextGrant, deny: nextDeny };
      }
      return next;
    });
  };

  const handleClearAllUserOverrides = (uid: string) => {
    setUserOverrides((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
    // Also clear user-specific menu overrides
    setNavConfig((prev) => {
      const nextOverrides: Record<string, MenuItemOverride> = {};
      for (const [key, ov] of Object.entries(prev.overrides)) {
        const cleaned: MenuItemOverride = {
          ...ov,
          visibleToUsers: ov.visibleToUsers?.filter((id) => id !== uid),
          hiddenForUsers: ov.hiddenForUsers?.filter((id) => id !== uid),
        };
        if (cleaned.visibleToUsers?.length === 0) delete cleaned.visibleToUsers;
        if (cleaned.hiddenForUsers?.length === 0) delete cleaned.hiddenForUsers;
        if (Object.keys(cleaned).length > 0) nextOverrides[key] = cleaned;
      }
      const nextCustom = prev.customItems.map((item) => ({
        ...item,
        visibleToUsers: item.visibleToUsers?.filter((id) => id !== uid),
        hiddenForUsers: item.hiddenForUsers?.filter((id) => id !== uid),
      }));
      return { overrides: nextOverrides, customItems: nextCustom };
    });
  };

  const updateBuiltInOverride = (defaultHref: string, patch: Partial<MenuItemOverride>) => {
    setNavConfig((prev) => {
      const current = prev.overrides[defaultHref] || {};
      const nextOverride: MenuItemOverride = { ...current, ...patch };
      return {
        ...prev,
        overrides: {
          ...prev.overrides,
          [defaultHref]: nextOverride,
        },
      };
    });
  };

  const resetBuiltInOverride = (defaultHref: string) => {
    setNavConfig((prev) => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[defaultHref];
      return { ...prev, overrides: nextOverrides };
    });
  };

  const updateCustomItem = (id: string, patch: Partial<CustomMenuItem>) => {
    setNavConfig((prev) => ({
      ...prev,
      customItems: prev.customItems.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const deleteCustomItem = (id: string) => {
    setNavConfig((prev) => ({
      ...prev,
      customItems: prev.customItems.filter((item) => item.id !== id),
    }));
  };

  // Toggle side menu visibility for a specific USER
  const toggleBuiltInMenuForUser = (defaultHref: string, uid: string, show: boolean) => {
    setNavConfig((prev) => {
      const ov = prev.overrides[defaultHref] || {};
      const visibleToUsers = (ov.visibleToUsers || []).filter((id) => id !== uid);
      const hiddenForUsers = (ov.hiddenForUsers || []).filter((id) => id !== uid);
      if (show) {
        visibleToUsers.push(uid);
      } else {
        hiddenForUsers.push(uid);
      }
      return {
        ...prev,
        overrides: {
          ...prev.overrides,
          [defaultHref]: {
            ...ov,
            visibleToUsers,
            hiddenForUsers,
          },
        },
      };
    });
  };

  const resetBuiltInMenuForUser = (defaultHref: string, uid: string) => {
    setNavConfig((prev) => {
      const ov = prev.overrides[defaultHref];
      if (!ov) return prev;
      const nextOv: MenuItemOverride = {
        ...ov,
        visibleToUsers: (ov.visibleToUsers || []).filter((id) => id !== uid),
        hiddenForUsers: (ov.hiddenForUsers || []).filter((id) => id !== uid),
      };
      if (nextOv.visibleToUsers?.length === 0) delete nextOv.visibleToUsers;
      if (nextOv.hiddenForUsers?.length === 0) delete nextOv.hiddenForUsers;
      const nextOverrides = { ...prev.overrides };
      if (Object.keys(nextOv).length === 0) {
        delete nextOverrides[defaultHref];
      } else {
        nextOverrides[defaultHref] = nextOv;
      }
      return { ...prev, overrides: nextOverrides };
    });
  };

  // Toggle side menu visibility for a specific ROLE
  const toggleBuiltInMenuForRole = (defaultHref: string, role: string, show: boolean) => {
    setNavConfig((prev) => {
      const ov = prev.overrides[defaultHref] || {};
      const norm = normalizeRoleName(role);
      const visibleToRoles = (ov.visibleToRoles || []).filter((r) => normalizeRoleName(r) !== norm);
      const hiddenForRoles = (ov.hiddenForRoles || []).filter((r) => normalizeRoleName(r) !== norm);
      if (show) {
        visibleToRoles.push(role);
      } else {
        hiddenForRoles.push(role);
      }
      return {
        ...prev,
        overrides: {
          ...prev.overrides,
          [defaultHref]: {
            ...ov,
            visibleToRoles,
            hiddenForRoles,
          },
        },
      };
    });
  };

  const resetBuiltInMenuForRole = (defaultHref: string, role: string) => {
    setNavConfig((prev) => {
      const ov = prev.overrides[defaultHref];
      if (!ov) return prev;
      const norm = normalizeRoleName(role);
      const nextOv: MenuItemOverride = {
        ...ov,
        visibleToRoles: (ov.visibleToRoles || []).filter((r) => normalizeRoleName(r) !== norm),
        hiddenForRoles: (ov.hiddenForRoles || []).filter((r) => normalizeRoleName(r) !== norm),
      };
      if (nextOv.visibleToRoles?.length === 0) delete nextOv.visibleToRoles;
      if (nextOv.hiddenForRoles?.length === 0) delete nextOv.hiddenForRoles;
      const nextOverrides = { ...prev.overrides };
      if (Object.keys(nextOv).length === 0) {
        delete nextOverrides[defaultHref];
      } else {
        nextOverrides[defaultHref] = nextOv;
      }
      return { ...prev, overrides: nextOverrides };
    });
  };

  const toggleCustomMenuForUser = (id: string, uid: string, show: boolean) => {
    setNavConfig((prev) => ({
      ...prev,
      customItems: prev.customItems.map((item) => {
        if (item.id !== id) return item;
        const visibleToUsers = (item.visibleToUsers || []).filter((u) => u !== uid);
        const hiddenForUsers = (item.hiddenForUsers || []).filter((u) => u !== uid);
        if (show) visibleToUsers.push(uid);
        else hiddenForUsers.push(uid);
        return { ...item, visibleToUsers, hiddenForUsers };
      }),
    }));
  };

  const toggleCustomMenuForRole = (id: string, role: string, show: boolean) => {
    setNavConfig((prev) => ({
      ...prev,
      customItems: prev.customItems.map((item) => {
        if (item.id !== id) return item;
        const norm = normalizeRoleName(role);
        const hiddenForRoles = (item.hiddenForRoles || []).filter((r) => normalizeRoleName(r) !== norm);
        let roles = [...(item.roles || [])];
        if (show) {
          if (roles.length > 0 && !roles.some((r) => normalizeRoleName(r) === norm)) {
            roles.push(role);
          }
        } else {
          if (roles.length > 0) {
            roles = roles.filter((r) => normalizeRoleName(r) !== norm);
          } else {
            hiddenForRoles.push(role);
          }
        }
        return { ...item, roles, hiddenForRoles };
      }),
    }));
  };

  const handleAddCustomLink = () => {
    if (!newLinkLabel.trim() || !newLinkHref.trim()) {
      toast({ title: 'Label and URL are required', variant: 'destructive' });
      return;
    }

    const customItem: CustomMenuItem = {
      id: `custom-${Date.now()}`,
      label: newLinkLabel.trim(),
      href: newLinkHref.trim(),
      group: newLinkGroup,
      iconName: newLinkIcon,
      roles: newLinkRoles,
      hidden: false,
      order: Number.isFinite(Number(newLinkOrder)) ? Number(newLinkOrder) : 950,
    };

    setNavConfig((prev) => ({
      ...prev,
      customItems: [...prev.customItems, customItem],
    }));

    setNewLinkLabel('');
    setNewLinkHref('');
    setNewLinkGroup('dashboards');
    setNewLinkIcon('Globe');
    setNewLinkOrder('950');
    setNewLinkRoles([]);
    setIsAddLinkOpen(false);
    toast({ title: 'Custom link added — click "Save Changes" to publish' });
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const promises: Promise<void>[] = [];
      if (hasUnsavedAccessChanges) {
        promises.push(
          setDoc(
            doc(firestore, 'settings', 'roleAccessMatrix'),
            { features: matrix, userOverrides },
            { merge: true }
          )
        );
      }
      if (hasUnsavedNavChanges) {
        promises.push(setDoc(doc(firestore, 'settings', 'navigationConfig'), navConfig));
      }
      await Promise.all(promises);

      setSavedMatrix(matrix);
      setSavedUserOverrides(userOverrides);
      setSavedNavConfig(navConfig);
      toast({ title: 'Page access & menu links saved and published' });
    } catch (error) {
      console.error('Error saving configuration:', error);
      toast({ title: 'Error saving configuration', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardChanges = () => {
    setMatrix(savedMatrix);
    setUserOverrides(savedUserOverrides);
    setNavConfig(savedNavConfig);
    toast({ title: 'Reverted unsaved changes' });
  };

  const handleResetAllMenu = async () => {
    setNavConfig(EMPTY_NAVIGATION_CONFIG);
    setSaving(true);
    try {
      await setDoc(doc(firestore, 'settings', 'navigationConfig'), EMPTY_NAVIGATION_CONFIG);
      setSavedNavConfig(EMPTY_NAVIGATION_CONFIG);
      toast({ title: 'All menu links reset to defaults' });
    } catch (error) {
      console.error('Error resetting navigation config:', error);
      toast({ title: 'Error resetting menu links', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || fetching) {
    return <FullScreenLoader />;
  }

  const selectedUserOverrideCount = selectedUserObj
    ? (userOverrides[selectedUserObj.uid]?.grant?.length || 0) +
    (userOverrides[selectedUserObj.uid]?.deny?.length || 0)
    : 0;

  return (
    <div className="space-y-6 pb-20">
      <PageHeader
        eyebrow={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push('/admin/settings')}
            className="h-7 px-2 text-[#095c7b] hover:bg-white/60"
          >
            <ArrowLeft className="h-4 w-4 mr-1" />
            Admin Settings
          </Button>
        }
        title="Menu Links & Page Access"
        description="Grant or remove page access and sidebar menu options for any role or individual user, and customize navigation links."
        actions={
          <div className="flex items-center gap-2">
            {hasUnsavedChanges && (
              <Button
                variant="outline"
                onClick={handleDiscardChanges}
                disabled={saving}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                Discard
              </Button>
            )}
            <Button
              onClick={handleSaveAll}
              disabled={saving || !hasUnsavedChanges}
              className={cn(
                'bg-[#095c7b] hover:bg-[#07475f] text-white transition-all',
                hasUnsavedChanges && 'shadow-sm'
              )}
            >
              <Save className="h-4 w-4 mr-2" />
              {saving ? 'Saving...' : hasUnsavedChanges ? 'Save Changes' : 'All Saved'}
            </Button>
          </div>
        }
      />

      {/* Primary Control Strip: Scope Mode + Workspace Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Scope Mode Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => setScopeMode('role')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all',
                  scopeMode === 'role'
                    ? 'bg-white text-[#095c7b] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <Users className="h-3.5 w-3.5" />
                By Role
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('user')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all',
                  scopeMode === 'user'
                    ? 'bg-white text-[#095c7b] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <User className="h-3.5 w-3.5" />
                By User
              </button>
            </div>

            {scopeMode === 'role' ? (
              <div className="w-full sm:w-72">
                <SearchableSelect
                  value={selectedRole}
                  onValueChange={setSelectedRole}
                  options={roleOptions}
                  placeholder="Select Role..."
                  searchPlaceholder="Search roles..."
                />
              </div>
            ) : (
              <div className="w-full sm:w-96">
                <SearchableSelect
                  value={selectedUserId}
                  onValueChange={setSelectedUserId}
                  options={userOptions}
                  placeholder="Select a User..."
                  searchPlaceholder="Search by name or role..."
                />
              </div>
            )}
          </div>

          {/* Workspace Tab Switcher */}
          <div className="inline-flex flex-wrap items-center rounded-lg bg-slate-100 p-1 border border-slate-200/80 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab('access')}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all',
                activeTab === 'access'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Page &amp; Feature Access
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('buttons')}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all',
                activeTab === 'buttons'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              Button &amp; Action Access
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all',
                activeTab === 'menu'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Link2 className="h-3.5 w-3.5" />
              Side Menu Options &amp; Links
            </button>
          </div>
        </div>

        {/* User Context Banner when in User Scope */}
        {scopeMode === 'user' && selectedUserObj && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">
                {selectedUserObj.displayName || selectedUserObj.email}
              </span>
              {selectedUserObj.email && (
                <span className="text-slate-500">{selectedUserObj.email}</span>
              )}
              <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 font-medium">
                Active Role: {getEffectiveUserRole(selectedUserObj) || 'None'}
              </Badge>
              {Array.isArray(selectedUserObj.assignedRoles) && selectedUserObj.assignedRoles.length > 0 && (
                <Badge variant="outline" className="bg-white text-slate-600 border-slate-200 font-normal">
                  Assigned: {selectedUserObj.assignedRoles.join(', ')}
                </Badge>
              )}
              {selectedUserOverrideCount > 0 && (
                <Badge className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-50 tabular-nums">
                  {selectedUserOverrideCount} custom override{selectedUserOverrideCount === 1 ? '' : 's'}
                </Badge>
              )}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleClearAllUserOverrides(selectedUserObj.uid)}
              className="h-7 px-2.5 text-xs text-slate-600 hover:text-slate-900 self-start sm:self-auto"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Reset User to Role Defaults
            </Button>
          </div>
        )}
      </div>

      {/* TAB 1: PAGE & FEATURE ACCESS */}
      {activeTab === 'access' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Filter Bar */}
          <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={featureSearch}
                  onChange={(e) => setFeatureSearch(e.target.value)}
                  placeholder="Search page or route..."
                  className="pl-9 bg-white"
                />
              </div>
              <SearchableSelect
                value={selectedCategory}
                onValueChange={setSelectedCategory}
                options={categories}
                placeholder="Filter by Category..."
                searchPlaceholder="Search categories..."
              />
            </div>

            <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
              {(scopeMode === 'user' || selectedRole !== 'all') && (
                <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200/80" role="group" aria-label="Filter by access status">
                  {(['all', 'allowed', 'blocked', ...(scopeMode === 'user' ? ['overridden'] : [])] as Array<'all' | 'allowed' | 'blocked' | 'overridden'>).map((status) => (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={accessStatusFilter === status}
                      onClick={() => setAccessStatusFilter(status)}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-xs font-semibold capitalize transition-colors',
                        accessStatusFilter === status
                          ? 'bg-white text-[#095c7b] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              )}

              {(scopeMode === 'user' || selectedRole !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    const allCollapsed = groupedFeatures.every(([cat]) => collapsedCategories[cat]);
                    const next: Record<string, boolean> = {};
                    if (!allCollapsed) {
                      groupedFeatures.forEach(([cat]) => {
                        next[cat] = true;
                      });
                    }
                    setCollapsedCategories(next);
                  }}
                  className="text-xs font-semibold text-[#095c7b] hover:underline"
                >
                  {groupedFeatures.every(([cat]) => collapsedCategories[cat]) ? 'Expand all' : 'Collapse all'}
                </button>
              )}

              <div className="text-xs text-slate-500 tabular-nums">
                <span className="font-semibold text-slate-800">{filteredFeatures.length}</span> of{' '}
                {APP_FEATURES.length} pages
              </div>
            </div>
          </div>

          {/* VIEW A: USER SCOPE */}
          {scopeMode === 'user' ? (
            !selectedUserObj ? (
              <div className="p-12 text-center text-sm text-slate-500">
                Select a user above to manage their individual page access.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {groupedFeatures.map(([category, features]) => {
                  const allowedCount = features.filter((f) => getUserFeatureState(f.id, selectedUserObj).allowed).length;
                  const visibleFeatures = features.filter((f) => {
                    const st = getUserFeatureState(f.id, selectedUserObj);
                    if (accessStatusFilter === 'allowed') return st.allowed;
                    if (accessStatusFilter === 'blocked') return !st.allowed;
                    if (accessStatusFilter === 'overridden') return st.origin === 'granted' || st.origin === 'denied';
                    return true;
                  });
                  if (visibleFeatures.length === 0) return null;
                  const isCollapsed = Boolean(collapsedCategories[category]);

                  return (
                    <div key={category}>
                      <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }))
                          }
                          className="flex items-center gap-2 text-left group"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                          )}
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            {category}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                            ({allowedCount}/{features.length} allowed)
                          </span>
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => features.forEach((f) => handleSetUserFeatureOverride(f.id, selectedUserObj.uid, true))}
                            className="text-[11px] font-semibold text-[#095c7b] hover:underline"
                          >
                            Grant all
                          </button>
                          <span className="text-slate-300">·</span>
                          <button
                            type="button"
                            onClick={() => features.forEach((f) => handleSetUserFeatureOverride(f.id, selectedUserObj.uid, false))}
                            className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:underline"
                          >
                            Remove all
                          </button>
                        </div>
                      </div>

                      {!isCollapsed && (
                        <div className="divide-y divide-slate-100">
                          {visibleFeatures.map((feature) => {
                            const state = getUserFeatureState(feature.id, selectedUserObj);
                            return (
                              <div
                                key={feature.id}
                                className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-semibold text-slate-900">
                                      {feature.label}
                                    </span>
                                    {state.origin === 'granted' && (
                                      <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[10px]">
                                        User Grant
                                      </Badge>
                                    )}
                                    {state.origin === 'denied' && (
                                      <Badge className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50 text-[10px]">
                                        User Removed
                                      </Badge>
                                    )}
                                    {state.origin === 'locked' && (
                                      <Badge className="bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-100 text-[10px]">
                                        Security Locked
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                                    {feature.route}
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  {state.origin !== 'role' && state.origin !== 'locked' && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleResetUserFeatureOverride(feature.id, selectedUserObj.uid)}
                                      className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                                      title="Reset to role default"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                                      Reset
                                    </Button>
                                  )}
                                  <span
                                    className={cn(
                                      'text-xs font-semibold w-14 text-right',
                                      state.allowed ? 'text-emerald-700' : 'text-slate-400'
                                    )}
                                  >
                                    {state.allowed ? 'Allowed' : 'Blocked'}
                                  </span>
                                  <ToggleSwitch
                                    checked={state.allowed}
                                    disabled={state.locked}
                                    onCheckedChange={(next) =>
                                      handleSetUserFeatureOverride(feature.id, selectedUserObj.uid, next)
                                    }
                                    label={`Toggle ${feature.label} for ${selectedUserObj.displayName || selectedUserObj.email}`}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : selectedRole !== 'all' ? (
            /* VIEW B: SINGLE ROLE FOCUSED CHECKLIST */
            <div className="divide-y divide-slate-100">
              {groupedFeatures.map(([category, features]) => {
                const allowedCount = features.filter((f) => isRoleAllowedForFeature(f.id, selectedRole)).length;
                const visibleFeatures = features.filter((f) => {
                  const allowed = isRoleAllowedForFeature(f.id, selectedRole);
                  if (accessStatusFilter === 'allowed') return allowed;
                  if (accessStatusFilter === 'blocked') return !allowed;
                  return true;
                });
                if (visibleFeatures.length === 0) return null;
                const isCollapsed = Boolean(collapsedCategories[category]);

                return (
                  <div key={category}>
                    <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }))
                        }
                        className="flex items-center gap-2 text-left group"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                        )}
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          {category}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                          ({allowedCount}/{features.length} allowed)
                        </span>
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => features.forEach((f) => handleToggleRoleAccess(f.id, selectedRole, true))}
                          className="text-[11px] font-semibold text-[#095c7b] hover:underline"
                        >
                          Allow all
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => features.forEach((f) => handleToggleRoleAccess(f.id, selectedRole, false))}
                          className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:underline"
                        >
                          Remove all
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-100">
                        {visibleFeatures.map((feature) => {
                          const allowed = isRoleAllowedForFeature(feature.id, selectedRole);
                          const locked = isFeatureLockedForRole(feature.id, selectedRole);
                          return (
                            <div
                              key={feature.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-slate-900">
                                    {feature.label}
                                  </span>
                                  {locked && (
                                    <Badge className="bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-100 text-[10px]">
                                      Security Locked
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                                  {feature.route}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span
                                  className={cn(
                                    'text-xs font-semibold w-14 text-right',
                                    allowed ? 'text-emerald-700' : 'text-slate-400'
                                  )}
                                >
                                  {allowed ? 'Allowed' : 'Blocked'}
                                </span>
                                <ToggleSwitch
                                  checked={allowed}
                                  disabled={locked}
                                  onCheckedChange={(next) => handleToggleRoleAccess(feature.id, selectedRole, next)}
                                  label={`Toggle ${feature.label} for ${selectedRole}`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* VIEW C: ALL ROLES MATRIX */
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="text-xs text-slate-600 uppercase bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold sticky left-0 bg-slate-50 z-10 min-w-[270px] border-r border-slate-200">
                      Page / Feature
                    </th>
                    {AVAILABLE_ROLES.map((role) => (
                      <th
                        key={role}
                        className="px-2 py-3 font-semibold text-center min-w-[84px] border-r border-slate-200 align-bottom"
                      >
                        <div
                          className="transform -rotate-180 whitespace-nowrap mx-auto text-[11px]"
                          style={{ writingMode: 'vertical-rl' }}
                        >
                          {role}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFeatures.map((feature) => (
                    <tr key={feature.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-medium sticky left-0 bg-white z-10 border-r border-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-900 font-semibold text-xs">{feature.label}</span>
                          <Badge variant="outline" className="text-[10px] font-normal shrink-0">
                            {feature.category}
                          </Badge>
                        </div>
                        <div
                          className="text-[11px] font-mono text-slate-500 mt-0.5 truncate max-w-[250px]"
                          title={feature.route}
                        >
                          {feature.route}
                        </div>
                      </td>
                      {AVAILABLE_ROLES.map((role) => {
                        const isAllowed = isRoleAllowedForFeature(feature.id, role);
                        const isLocked = isFeatureLockedForRole(feature.id, role);
                        return (
                          <td
                            key={`${feature.id}-${role}`}
                            className={cn(
                              'px-2 py-2.5 text-center border-r border-slate-100 transition-colors',
                              isLocked
                                ? 'bg-slate-50/80 cursor-not-allowed'
                                : 'hover:bg-slate-100/70 cursor-pointer'
                            )}
                            title={isLocked ? `${feature.label} is locked for ${role}` : undefined}
                            onClick={() => {
                              if (!isLocked) handleToggleRoleAccess(feature.id, role);
                            }}
                          >
                            <button
                              type="button"
                              disabled={isLocked}
                              aria-label={`${feature.label} for ${role}`}
                              aria-pressed={isAllowed}
                              className={cn(
                                'inline-flex h-5 w-5 items-center justify-center rounded border transition-colors',
                                isLocked
                                  ? 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed opacity-50'
                                  : isAllowed
                                    ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                    : 'bg-white border-slate-300 text-transparent hover:border-slate-400'
                              )}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'buttons' ? (
        /* TAB 2: BUTTON & ACTION ACCESS */
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Filter Bar */}
          <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 max-w-3xl">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={buttonSearch}
                  onChange={(e) => setButtonSearch(e.target.value)}
                  placeholder="Search button or action..."
                  className="pl-9 bg-white"
                />
              </div>
              <SearchableSelect
                value={selectedButtonCategory}
                onValueChange={setSelectedButtonCategory}
                options={buttonCategories}
                placeholder="Filter by Category..."
                searchPlaceholder="Search categories..."
              />
              <SearchableSelect
                value={selectedButtonPage}
                onValueChange={setSelectedButtonPage}
                options={buttonPageOptions}
                placeholder="Filter by Profile Page..."
                searchPlaceholder="Search pages..."
              />
            </div>

            <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
              {(scopeMode === 'user' || selectedRole !== 'all') && (
                <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200/80" role="group" aria-label="Filter buttons by access status">
                  {(['all', 'allowed', 'blocked', ...(scopeMode === 'user' ? ['overridden'] : [])] as Array<'all' | 'allowed' | 'blocked' | 'overridden'>).map((status) => (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={accessStatusFilter === status}
                      onClick={() => setAccessStatusFilter(status)}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-xs font-semibold capitalize transition-colors',
                        accessStatusFilter === status
                          ? 'bg-white text-[#095c7b] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              )}

              {(scopeMode === 'user' || selectedRole !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    const allCollapsed = groupedButtons.every(([cat]) => collapsedButtonCategories[cat]);
                    const next: Record<string, boolean> = {};
                    if (!allCollapsed) {
                      groupedButtons.forEach(([cat]) => {
                        next[cat] = true;
                      });
                    }
                    setCollapsedButtonCategories(next);
                  }}
                  className="text-xs font-semibold text-[#095c7b] hover:underline"
                >
                  {groupedButtons.every(([cat]) => collapsedButtonCategories[cat]) ? 'Expand all' : 'Collapse all'}
                </button>
              )}

              <div className="text-xs text-slate-500 tabular-nums">
                <span className="font-semibold text-slate-800">{filteredButtons.length}</span> of{' '}
                {APP_BUTTONS.length} buttons
              </div>
            </div>
          </div>

          {/* VIEW A: USER SCOPE */}
          {scopeMode === 'user' ? (
            !selectedUserObj ? (
              <div className="p-12 text-center text-sm text-slate-500">
                Select a user above to manage their individual button access.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {groupedButtons.map(([category, buttons]) => {
                  const allowedCount = buttons.filter((b) => getUserFeatureState(b.id, selectedUserObj).allowed).length;
                  const visibleButtons = buttons.filter((b) => {
                    const st = getUserFeatureState(b.id, selectedUserObj);
                    if (accessStatusFilter === 'allowed') return st.allowed;
                    if (accessStatusFilter === 'blocked') return !st.allowed;
                    if (accessStatusFilter === 'overridden') return st.origin === 'granted' || st.origin === 'denied';
                    return true;
                  });
                  if (visibleButtons.length === 0) return null;
                  const isCollapsed = Boolean(collapsedButtonCategories[category]);

                  return (
                    <div key={category}>
                      <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedButtonCategories((prev) => ({ ...prev, [category]: !prev[category] }))
                          }
                          className="flex items-center gap-2 text-left group"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                          )}
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            {category}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                            ({allowedCount}/{buttons.length} allowed)
                          </span>
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => buttons.forEach((b) => handleSetUserFeatureOverride(b.id, selectedUserObj.uid, true))}
                            className="text-[11px] font-semibold text-[#095c7b] hover:underline"
                          >
                            Grant all
                          </button>
                          <span className="text-slate-300">·</span>
                          <button
                            type="button"
                            onClick={() => buttons.forEach((b) => handleSetUserFeatureOverride(b.id, selectedUserObj.uid, false))}
                            className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:underline"
                          >
                            Remove all
                          </button>
                        </div>
                      </div>

                      {!isCollapsed && (
                        <div className="divide-y divide-slate-100">
                          {visibleButtons.map((btn) => {
                            const state = getUserFeatureState(btn.id, selectedUserObj);
                            return (
                              <div
                                key={btn.id}
                                className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-semibold text-slate-900">
                                      {btn.label}
                                    </span>
                                    <Badge variant="outline" className="text-[10px] font-medium bg-slate-50 text-slate-600 border-slate-200">
                                      {btn.page}
                                    </Badge>
                                    {state.origin === 'granted' && (
                                      <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[10px]">
                                        User Grant
                                      </Badge>
                                    )}
                                    {state.origin === 'denied' && (
                                      <Badge className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50 text-[10px]">
                                        User Removed
                                      </Badge>
                                    )}
                                    {state.origin === 'locked' && (
                                      <Badge className="bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-100 text-[10px]">
                                        Security Locked
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate mt-0.5">
                                    {btn.description}
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  {state.origin !== 'role' && state.origin !== 'locked' && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleResetUserFeatureOverride(btn.id, selectedUserObj.uid)}
                                      className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                                      title="Reset to role default"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                                      Reset
                                    </Button>
                                  )}
                                  <span
                                    className={cn(
                                      'text-xs font-semibold w-14 text-right',
                                      state.allowed ? 'text-emerald-700' : 'text-slate-400'
                                    )}
                                  >
                                    {state.allowed ? 'Allowed' : 'Blocked'}
                                  </span>
                                  <ToggleSwitch
                                    checked={state.allowed}
                                    disabled={state.locked}
                                    onCheckedChange={(next) =>
                                      handleSetUserFeatureOverride(btn.id, selectedUserObj.uid, next)
                                    }
                                    label={`Toggle ${btn.label} for ${selectedUserObj.displayName || selectedUserObj.email}`}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : selectedRole !== 'all' ? (
            /* VIEW B: SINGLE ROLE FOCUSED CHECKLIST */
            <div className="divide-y divide-slate-100">
              {groupedButtons.map(([category, buttons]) => {
                const allowedCount = buttons.filter((b) => isRoleAllowedForFeature(b.id, selectedRole)).length;
                const visibleButtons = buttons.filter((b) => {
                  const allowed = isRoleAllowedForFeature(b.id, selectedRole);
                  if (accessStatusFilter === 'allowed') return allowed;
                  if (accessStatusFilter === 'blocked') return !allowed;
                  return true;
                });
                if (visibleButtons.length === 0) return null;
                const isCollapsed = Boolean(collapsedButtonCategories[category]);

                return (
                  <div key={category}>
                    <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedButtonCategories((prev) => ({ ...prev, [category]: !prev[category] }))
                        }
                        className="flex items-center gap-2 text-left group"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
                        )}
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          {category}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                          ({allowedCount}/{buttons.length} allowed)
                        </span>
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => buttons.forEach((b) => handleToggleRoleAccess(b.id, selectedRole, true))}
                          className="text-[11px] font-semibold text-[#095c7b] hover:underline"
                        >
                          Allow all
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => buttons.forEach((b) => handleToggleRoleAccess(b.id, selectedRole, false))}
                          className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:underline"
                        >
                          Remove all
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-100">
                        {visibleButtons.map((btn) => {
                          const allowed = isRoleAllowedForFeature(btn.id, selectedRole);
                          return (
                            <div
                              key={btn.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-slate-900">
                                    {btn.label}
                                  </span>
                                  <Badge variant="outline" className="text-[10px] font-medium bg-slate-50 text-slate-600 border-slate-200">
                                    {btn.page}
                                  </Badge>
                                </div>
                                <div className="text-xs text-slate-500 truncate mt-0.5">
                                  {btn.description}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span
                                  className={cn(
                                    'text-xs font-semibold w-14 text-right',
                                    allowed ? 'text-emerald-700' : 'text-slate-400'
                                  )}
                                >
                                  {allowed ? 'Allowed' : 'Blocked'}
                                </span>
                                <ToggleSwitch
                                  checked={allowed}
                                  onCheckedChange={(next) => handleToggleRoleAccess(btn.id, selectedRole, next)}
                                  label={`Toggle ${btn.label} for ${selectedRole}`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* VIEW C: ALL ROLES MATRIX */
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="text-xs text-slate-600 uppercase bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold sticky left-0 bg-slate-50 z-10 min-w-[300px] border-r border-slate-200">
                      Button / Action
                    </th>
                    {AVAILABLE_ROLES.map((role) => (
                      <th
                        key={role}
                        className="px-2 py-3 font-semibold text-center min-w-[84px] border-r border-slate-200 align-bottom"
                      >
                        <div
                          className="transform -rotate-180 whitespace-nowrap mx-auto text-[11px]"
                          style={{ writingMode: 'vertical-rl' }}
                        >
                          {role}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredButtons.map((btn) => (
                    <tr key={btn.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-medium sticky left-0 bg-white z-10 border-r border-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-900 font-semibold text-xs">{btn.label}</span>
                          <Badge variant="outline" className="text-[10px] font-normal shrink-0">
                            {btn.page}
                          </Badge>
                        </div>
                        <div
                          className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[280px]"
                          title={btn.description}
                        >
                          {btn.category} · {btn.description}
                        </div>
                      </td>
                      {AVAILABLE_ROLES.map((role) => {
                        const isAllowed = isRoleAllowedForFeature(btn.id, role);
                        return (
                          <td
                            key={`${btn.id}-${role}`}
                            className="px-2 py-2.5 text-center border-r border-slate-100 hover:bg-slate-100/70 transition-colors cursor-pointer"
                            onClick={() => handleToggleRoleAccess(btn.id, role)}
                          >
                            <button
                              type="button"
                              aria-label={`${btn.label} for ${role}`}
                              aria-pressed={isAllowed}
                              className={cn(
                                'inline-flex h-5 w-5 items-center justify-center rounded border transition-colors',
                                isAllowed
                                  ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                  : 'bg-white border-slate-300 text-transparent hover:border-slate-400'
                              )}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* TAB 3: SIDE MENU OPTIONS & LINKS */
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Toolbar */}
          <div className="p-4 border-b border-slate-100 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-2xl">
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Search menu label or URL..."
                    className="pl-9 bg-white"
                  />
                </div>
                <SearchableSelect
                  value={selectedMenuGroup}
                  onValueChange={setSelectedMenuGroup}
                  options={menuGroupFilterOptions}
                  placeholder="Filter by Sidebar Group..."
                  searchPlaceholder="Search groups..."
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => setIsAddLinkOpen((v) => !v)}
                  className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                >
                  {isAddLinkOpen ? <X className="h-4 w-4 mr-1.5" /> : <Plus className="h-4 w-4 mr-1.5" />}
                  {isAddLinkOpen ? 'Close Composer' : 'Add Custom Link'}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleResetAllMenu}
                  disabled={saving}
                  className="text-slate-600"
                >
                  <RotateCcw className="h-4 w-4 mr-1.5" />
                  Reset All Menu Links
                </Button>
              </div>
            </div>

            {/* Inline Collapsible Custom Link Composer */}
            {isAddLinkOpen && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-900">
                    New Custom Sidebar Link
                  </div>
                  <span className="text-xs text-slate-500">
                    Leave roles unchecked to show to all authenticated users
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Menu Label</label>
                    <Input
                      value={newLinkLabel}
                      onChange={(e) => setNewLinkLabel(e.target.value)}
                      placeholder="e.g. Marketing Playbook"
                      className="bg-white"
                    />
                  </div>
                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-700">Link URL (path or https://...)</label>
                    <Input
                      value={newLinkHref}
                      onChange={(e) => setNewLinkHref(e.target.value)}
                      placeholder="/admin/marketing/analytics or https://..."
                      className="font-mono text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Sidebar Group</label>
                    <SearchableSelect
                      value={newLinkGroup}
                      onValueChange={setNewLinkGroup}
                      options={menuGroupSelectOptions}
                      placeholder="Group..."
                      searchPlaceholder="Search groups..."
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Icon</label>
                      <SearchableSelect
                        value={newLinkIcon}
                        onValueChange={setNewLinkIcon}
                        options={iconOptions}
                        placeholder="Icon..."
                        searchPlaceholder="Search..."
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Order</label>
                      <Input
                        type="number"
                        value={newLinkOrder}
                        onChange={(e) => setNewLinkOrder(e.target.value)}
                        className="bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Visible to Roles (optional)</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-1.5 max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2.5 bg-white">
                    {AVAILABLE_ROLES.map((role) => {
                      const checked = newLinkRoles.includes(role);
                      return (
                        <label key={role} className="flex items-center gap-2 text-xs cursor-pointer py-0.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewLinkRoles((prev) =>
                                checked ? prev.filter((r) => r !== role) : [...prev, role]
                              )
                            }
                            className="rounded border-slate-300 text-[#095c7b]"
                          />
                          <span className="truncate">{role}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setIsAddLinkOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleAddCustomLink}
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Add to Menu
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* MENU VIEW A: USER SCOPE */}
          {scopeMode === 'user' ? (
            !selectedUserObj ? (
              <div className="p-12 text-center text-sm text-slate-500">
                Select a user above to show or hide sidebar menu options for them.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredCustomItems.map((item) => {
                  const IconComp = NAV_ICON_MAP[item.iconName] || Globe;
                  const vis = resolveMenuItemVisibility(
                    item,
                    selectedUserObj.uid,
                    getEffectiveUserRole(selectedUserObj),
                    false
                  );
                  const isShown = vis === 'show' || vis === 'default';
                  const hasUserOverride =
                    Boolean(item.visibleToUsers?.includes(selectedUserObj.uid)) ||
                    Boolean(item.hiddenForUsers?.includes(selectedUserObj.uid));

                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <IconComp className="h-4 w-4 text-[#095c7b] shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {item.label}
                            </span>
                            <Badge className="bg-[#095c7b] text-white text-[10px]">Custom</Badge>
                            {hasUserOverride && (
                              <Badge className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-50 text-[10px]">
                                User Override
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs font-mono text-slate-500 truncate">{item.href}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className={cn('text-xs font-semibold w-14 text-right', isShown ? 'text-emerald-700' : 'text-slate-400')}>
                          {isShown ? 'Shown' : 'Hidden'}
                        </span>
                        <ToggleSwitch
                          checked={isShown}
                          onCheckedChange={(next) => toggleCustomMenuForUser(item.id, selectedUserObj.uid, next)}
                          label={`Toggle ${item.label} in sidebar for ${selectedUserObj.displayName || selectedUserObj.email}`}
                        />
                      </div>
                    </div>
                  );
                })}

                {filteredBuiltInMenuItems.map((item) => {
                  const ov = navConfig.overrides[item.defaultHref] || {};
                  const IconComp = NAV_ICON_MAP[item.iconName] || Globe;
                  const vis = resolveMenuItemVisibility(
                    ov,
                    selectedUserObj.uid,
                    getEffectiveUserRole(selectedUserObj),
                    false
                  );
                  const featureState = item.featureId
                    ? getUserFeatureState(item.featureId, selectedUserObj)
                    : { allowed: true, origin: 'role' as const };
                  const isShown = vis === 'show' ? true : vis === 'hide' ? false : featureState.allowed;
                  const hasUserOverride =
                    Boolean(ov.visibleToUsers?.includes(selectedUserObj.uid)) ||
                    Boolean(ov.hiddenForUsers?.includes(selectedUserObj.uid));

                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <IconComp className="h-4 w-4 text-slate-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-slate-900">
                              {ov.label || item.defaultLabel}
                            </span>
                            {ov.visibleToUsers?.includes(selectedUserObj.uid) && (
                              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[10px]">
                                Shown to User
                              </Badge>
                            )}
                            {ov.hiddenForUsers?.includes(selectedUserObj.uid) && (
                              <Badge className="bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50 text-[10px]">
                                Hidden for User
                              </Badge>
                            )}
                            {!hasUserOverride && (
                              <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200 font-normal">
                                {featureState.allowed ? 'From Role / Page Access' : 'Hidden by Page Access'}
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                            {ov.href || item.defaultHref}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {hasUserOverride && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => resetBuiltInMenuForUser(item.defaultHref, selectedUserObj.uid)}
                            className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-1" />
                            Reset
                          </Button>
                        )}
                        <span className={cn('text-xs font-semibold w-14 text-right', isShown ? 'text-emerald-700' : 'text-slate-400')}>
                          {isShown ? 'Shown' : 'Hidden'}
                        </span>
                        <ToggleSwitch
                          checked={isShown}
                          onCheckedChange={(next) => toggleBuiltInMenuForUser(item.defaultHref, selectedUserObj.uid, next)}
                          label={`Toggle ${ov.label || item.defaultLabel} for ${selectedUserObj.displayName || selectedUserObj.email}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : selectedRole !== 'all' ? (
            /* MENU VIEW B: SINGLE ROLE SCOPE */
            <div className="divide-y divide-slate-100">
              {filteredCustomItems.map((item) => {
                const IconComp = NAV_ICON_MAP[item.iconName] || Globe;
                const vis = resolveMenuItemVisibility(item, null, selectedRole, false);
                const isShown = vis === 'show' || vis === 'default';
                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <IconComp className="h-4 w-4 text-[#095c7b] shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{item.label}</span>
                          <Badge className="bg-[#095c7b] text-white text-[10px]">Custom</Badge>
                        </div>
                        <div className="text-xs font-mono text-slate-500 truncate">{item.href}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className={cn('text-xs font-semibold w-14 text-right', isShown ? 'text-emerald-700' : 'text-slate-400')}>
                        {isShown ? 'Shown' : 'Hidden'}
                      </span>
                      <ToggleSwitch
                        checked={isShown}
                        onCheckedChange={(next) => toggleCustomMenuForRole(item.id, selectedRole, next)}
                        label={`Toggle ${item.label} for ${selectedRole}`}
                      />
                    </div>
                  </div>
                );
              })}

              {filteredBuiltInMenuItems.map((item) => {
                const ov = navConfig.overrides[item.defaultHref] || {};
                const IconComp = NAV_ICON_MAP[item.iconName] || Globe;
                const vis = resolveMenuItemVisibility(ov, null, selectedRole, false);
                const roleAllowsFeature = item.featureId
                  ? isRoleAllowedForFeature(item.featureId, selectedRole)
                  : true;
                const isShown = vis === 'show' ? true : vis === 'hide' ? false : roleAllowsFeature;
                const norm = normalizeRoleName(selectedRole);
                const hasRoleOverride =
                  Boolean(ov.visibleToRoles?.some((r) => normalizeRoleName(r) === norm)) ||
                  Boolean(ov.hiddenForRoles?.some((r) => normalizeRoleName(r) === norm));

                return (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <IconComp className="h-4 w-4 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900">
                            {ov.label || item.defaultLabel}
                          </span>
                          {hasRoleOverride ? (
                            <Badge className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-50 text-[10px]">
                              Role Menu Override
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200 font-normal">
                              {roleAllowsFeature ? 'Default: Visible' : 'Default: Hidden by Page Access'}
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                          {ov.href || item.defaultHref}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {hasRoleOverride && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => resetBuiltInMenuForRole(item.defaultHref, selectedRole)}
                          className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1" />
                          Reset
                        </Button>
                      )}
                      <span className={cn('text-xs font-semibold w-14 text-right', isShown ? 'text-emerald-700' : 'text-slate-400')}>
                        {isShown ? 'Shown' : 'Hidden'}
                      </span>
                      <ToggleSwitch
                        checked={isShown}
                        onCheckedChange={(next) => toggleBuiltInMenuForRole(item.defaultHref, selectedRole, next)}
                        label={`Toggle ${ov.label || item.defaultLabel} for ${selectedRole}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* MENU VIEW C: GLOBAL EDITOR TABLE */
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="text-xs text-slate-600 uppercase bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold min-w-[210px]">Menu Label</th>
                    <th className="px-4 py-3 font-semibold min-w-[240px]">Link URL (href)</th>
                    <th className="px-4 py-3 font-semibold min-w-[190px]">Sidebar Group</th>
                    <th className="px-4 py-3 font-semibold w-[90px]">Order</th>
                    <th className="px-4 py-3 font-semibold w-[110px] text-center">Global</th>
                    <th className="px-4 py-3 font-semibold w-[80px] text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomItems.map((item) => {
                    const IconComp = NAV_ICON_MAP[item.iconName] || Globe;
                    return (
                      <tr key={item.id} className="bg-emerald-50/30 hover:bg-emerald-50/60">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <IconComp className="h-4 w-4 text-[#095c7b] shrink-0" />
                            <Input
                              value={item.label}
                              onChange={(e) => updateCustomItem(item.id, { label: e.target.value })}
                              className="h-8 bg-white"
                            />
                            <Badge className="bg-[#095c7b] text-white text-[10px] shrink-0">Custom</Badge>
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            value={item.href}
                            onChange={(e) => updateCustomItem(item.id, { href: e.target.value })}
                            className="h-8 font-mono text-xs bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <SearchableSelect
                            value={item.group}
                            onValueChange={(val) => updateCustomItem(item.id, { group: val })}
                            options={menuGroupSelectOptions}
                            placeholder="Group..."
                            searchPlaceholder="Search groups..."
                            triggerClassName="h-8 bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            type="number"
                            value={item.order ?? 950}
                            onChange={(e) => updateCustomItem(item.id, { order: Number(e.target.value) })}
                            className="h-8 w-20 bg-white tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateCustomItem(item.id, { hidden: !item.hidden })}
                            className={item.hidden ? 'text-slate-400' : 'text-emerald-700'}
                            title={item.hidden ? 'Hidden globally' : 'Visible globally'}
                          >
                            {item.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </Button>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteCustomItem(item.id)}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            title="Delete custom link"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredBuiltInMenuItems.map((item) => {
                    const ov = navConfig.overrides[item.defaultHref] || {};
                    const hasOverride = Object.keys(ov).length > 0;
                    const IconComp = NAV_ICON_MAP[item.iconName] || Globe;

                    return (
                      <tr key={item.id} className={ov.hidden ? 'bg-slate-50/70 opacity-65' : 'hover:bg-slate-50/60'}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <IconComp className="h-4 w-4 text-slate-500 shrink-0" />
                            <Input
                              value={ov.label ?? item.defaultLabel}
                              onChange={(e) => updateBuiltInOverride(item.defaultHref, { label: e.target.value })}
                              className="h-8 bg-white"
                            />
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            value={ov.href ?? item.defaultHref}
                            onChange={(e) => updateBuiltInOverride(item.defaultHref, { href: e.target.value })}
                            className="h-8 font-mono text-xs bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <SearchableSelect
                            value={ov.group ?? item.defaultGroup}
                            onValueChange={(val) => updateBuiltInOverride(item.defaultHref, { group: val })}
                            options={menuGroupSelectOptions}
                            placeholder="Group..."
                            searchPlaceholder="Search groups..."
                            triggerClassName="h-8 bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <Input
                            type="number"
                            placeholder="Auto"
                            value={ov.order ?? ''}
                            onChange={(e) =>
                              updateBuiltInOverride(item.defaultHref, {
                                order: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className="h-8 w-20 bg-white tabular-nums"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateBuiltInOverride(item.defaultHref, { hidden: !ov.hidden })}
                            className={ov.hidden ? 'text-slate-400' : 'text-emerald-700'}
                            title={ov.hidden ? 'Hidden globally from sidebar' : 'Visible in sidebar'}
                          >
                            {ov.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </Button>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {hasOverride && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => resetBuiltInOverride(item.defaultHref)}
                              className="text-slate-500 hover:text-slate-900"
                              title="Reset to default"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sticky Unsaved Changes Bar */}
      {hasUnsavedChanges && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl">
          <div className="bg-white border border-slate-200 shadow-lg rounded-xl px-4 py-3 flex items-center justify-between gap-4">
            <div className="text-xs sm:text-sm font-medium text-slate-700">
              You have unsaved{' '}
              <span className="font-semibold text-slate-900">
                {[hasUnsavedAccessChanges && 'Page Access', hasUnsavedNavChanges && 'Menu Links']
                  .filter(Boolean)
                  .join(' & ')}
              </span>{' '}
              changes.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={handleDiscardChanges}
                disabled={saving}
                className="text-slate-600"
              >
                Discard
              </Button>
              <Button
                size="sm"
                onClick={handleSaveAll}
                disabled={saving}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                {saving ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
