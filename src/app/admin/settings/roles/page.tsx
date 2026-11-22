"use client";

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { FullScreenLoader } from '@/components/ui/loader';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_ROLE_ACCESS } from '@/hooks/use-permissions';
import { canAccessMenuAndPageAccess } from '@/lib/lead-permissions';
import { getAllUsers } from '@/services/firebase';
import type { UserProfile } from '@/lib/types';
import {
  APP_FEATURES,
  CustomMenuItem,
  DEFAULT_MENU_CATALOG,
  EMPTY_NAVIGATION_CONFIG,
  MenuItemOverride,
  NAV_GROUP_OPTIONS,
  NAV_ICON_MAP,
  NAV_ICON_OPTIONS,
  NavigationConfig,
} from '@/lib/navigation-config';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

const AVAILABLE_ROLES = [
  'user', 'Outbound Admin', 'Field Sales', 'Field Sales Admin', 'Lead Gen', 'Lead Gen Admin', 'Franchisee',
  'Sales Manager', 'Dashback', 'Account Managers', 'Account Manager',
  'Marketing Manager', 'Customer Success', 'Customer Service', 'super user',
  'Operations', 'Operations Manager', 'Finance', 'Debt Management', 'Finanace Manager', 'Finance Manager', 'Data Admin',
];

export default function RoleSettingsPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'access' | 'menu'>('access');
  const [matrix, setMatrix] = useState<Record<string, string[]>>({});
  const [navConfig, setNavConfig] = useState<NavigationConfig>(EMPTY_NAVIGATION_CONFIG);
  const [fetching, setFetching] = useState(true);
  const [savingAccess, setSavingAccess] = useState(false);
  const [savingMenu, setSavingMenu] = useState(false);

  // Page Access filters
  const [selectedRole, setSelectedRole] = useState('all');
  const [selectedUser, setSelectedUser] = useState('all');
  const [featureSearch, setFeatureSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [users, setUsers] = useState<UserProfile[]>([]);

  // Menu Links filters & custom link dialog
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedMenuGroup, setSelectedMenuGroup] = useState('all');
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
            const loaded = matrixSnap.data().features as Record<string, string[]>;
            const merged: Record<string, string[]> = { ...DEFAULT_ROLE_ACCESS, ...loaded };
            setMatrix(merged);
          } else {
            setMatrix({ ...DEFAULT_ROLE_ACCESS });
          }

          if (navSnap.exists()) {
            const data = navSnap.data();
            setNavConfig({
              overrides: data?.overrides || {},
              customItems: Array.isArray(data?.customItems) ? data.customItems : [],
            });
          } else {
            setNavConfig(EMPTY_NAVIGATION_CONFIG);
          }

          setUsers(
            fetchedUsers.sort((a, b) =>
              (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '')
            )
          );
        } catch (error) {
          console.error('Error fetching settings:', error);
          toast({ title: 'Error loading permissions & menu config', variant: 'destructive' });
        } finally {
          setFetching(false);
        }
      };

      fetchConfig();
    }
  }, [loading, isSuperAdmin, userProfile, router, toast]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(APP_FEATURES.map((f) => f.category)));
    return [
      { value: 'all', label: 'All Categories' },
      ...unique.map((c) => ({ value: c, label: c })),
    ];
  }, []);

  const userOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Users' },
      ...users.map((u) => ({
        value: u.uid,
        label: u.displayName || u.email || u.uid,
        sublabel: u.email || undefined,
      })),
    ];
  }, [users]);

  const roleOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Roles' },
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

  const filteredRoles = useMemo(() => {
    return AVAILABLE_ROLES.filter((role) => {
      if (selectedUser !== 'all') {
        const user = users.find((u) => u.uid === selectedUser);
        if (user) {
          const userRoles = user.assignedRoles || (user.role ? [user.role] : []);
          if (!userRoles.includes(role as any)) {
            return false;
          }
        }
      }
      if (selectedRole !== 'all' && role !== selectedRole) {
        return false;
      }
      return true;
    });
  }, [selectedUser, selectedRole, users]);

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

  if (loading || fetching) {
    return <FullScreenLoader />;
  }

  const handleToggleAccess = (featureId: string, role: string) => {
    setMatrix((prev) => {
      const currentRoles = prev[featureId] || [];
      const newRoles = currentRoles.includes(role)
        ? currentRoles.filter((r) => r !== role)
        : [...currentRoles, role];
      return { ...prev, [featureId]: newRoles };
    });
  };

  const handleSaveAccess = async () => {
    setSavingAccess(true);
    try {
      await setDoc(doc(firestore, 'settings', 'roleAccessMatrix'), { features: matrix });
      toast({ title: 'Page & feature access updated successfully' });
    } catch (error) {
      console.error('Error saving permissions:', error);
      toast({ title: 'Error saving permissions', variant: 'destructive' });
    } finally {
      setSavingAccess(false);
    }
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
    toast({ title: 'Custom link added — click "Save Menu Links" to publish' });
  };

  const handleSaveMenu = async () => {
    setSavingMenu(true);
    try {
      await setDoc(doc(firestore, 'settings', 'navigationConfig'), navConfig);
      toast({ title: 'Menu links & navigation updated for all users' });
    } catch (error) {
      console.error('Error saving navigation config:', error);
      toast({ title: 'Error saving menu links', variant: 'destructive' });
    } finally {
      setSavingMenu(false);
    }
  };

  const handleResetAllMenu = async () => {
    setNavConfig(EMPTY_NAVIGATION_CONFIG);
    setSavingMenu(true);
    try {
      await setDoc(doc(firestore, 'settings', 'navigationConfig'), EMPTY_NAVIGATION_CONFIG);
      toast({ title: 'All menu links reset to defaults' });
    } catch (error) {
      console.error('Error resetting navigation config:', error);
      toast({ title: 'Error resetting menu links', variant: 'destructive' });
    } finally {
      setSavingMenu(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <Card className="bg-white border-slate-200 shadow-xs">
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push('/admin/settings')}
                className="h-8 px-2 text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="h-4 w-4 mr-1" />
                Admin Settings
              </Button>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Menu Links &amp; Page Access
            </h1>
            <p className="text-sm text-muted-foreground">
              Control which roles can access each page/feature, and customize sidebar menu labels, links, groups, visibility, and custom shortcuts.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl self-start md:self-center">
            <button
              type="button"
              onClick={() => setActiveTab('access')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === 'access'
                  ? 'bg-white text-[#095c7b] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              Page &amp; Feature Access
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === 'menu'
                  ? 'bg-white text-[#095c7b] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="h-4 w-4" />
              Menu Links &amp; Navigation
            </button>
          </div>
        </CardHeader>
      </Card>

      {activeTab === 'access' ? (
        <Card className="bg-white border-slate-200 shadow-xs">
          <CardHeader className="flex flex-col gap-4 border-b border-slate-100">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <CardTitle>Role Page &amp; Feature Access Matrix</CardTitle>
                <CardDescription>
                  Changes take effect immediately across the sidebar and protected pages. Note: &quot;admin&quot; and &quot;superadmin&quot; always have full access.
                </CardDescription>
              </div>
              <Button
                onClick={handleSaveAccess}
                disabled={savingAccess}
                className="bg-[#095c7b] hover:bg-[#07465e] text-white shrink-0"
              >
                <Save className="h-4 w-4 mr-2" />
                {savingAccess ? 'Saving...' : 'Save Page Access'}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={featureSearch}
                  onChange={(e) => setFeatureSearch(e.target.value)}
                  placeholder="Search page, feature, or URL..."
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

              <SearchableSelect
                value={selectedUser}
                onValueChange={setSelectedUser}
                options={userOptions}
                placeholder="Filter by User..."
                searchPlaceholder="Search users..."
              />

              <SearchableSelect
                value={selectedRole}
                onValueChange={setSelectedRole}
                options={roleOptions}
                placeholder="Filter by Role..."
                searchPlaceholder="Search roles..."
              />
            </div>
          </CardHeader>

          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="text-xs text-muted-foreground uppercase bg-slate-50 border-b">
                <tr>
                  <th className="px-4 py-3 font-semibold sticky left-0 bg-slate-50 z-10 min-w-[270px] border-r">
                    Page / Feature
                  </th>
                  {filteredRoles.map((role) => (
                    <th key={role} className="px-2 py-4 font-semibold text-center min-w-[90px] border-r align-bottom">
                      <div
                        className="writing-mode-vertical transform -rotate-180 whitespace-nowrap mx-auto"
                        style={{ writingMode: 'vertical-rl' }}
                      >
                        {role}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y border-b">
                {filteredFeatures.map((feature) => (
                  <tr key={feature.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-medium sticky left-0 bg-white z-10 border-r">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-900 font-semibold">{feature.label}</span>
                        <Badge variant="outline" className="text-[10px] font-normal shrink-0">
                          {feature.category}
                        </Badge>
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground mt-0.5 truncate max-w-[260px]" title={feature.route}>
                        {feature.route}
                      </div>
                    </td>
                    {filteredRoles.map((role) => {
                      const isAllowed = (matrix[feature.id] || []).some(
                        (r) => r.toLowerCase().replace(/_/g, ' ').trim() === role.toLowerCase().replace(/_/g, ' ').trim()
                      );
                      return (
                        <td
                          key={`${feature.id}-${role}`}
                          className="px-2 py-3 text-center border-r hover:bg-slate-100/70 transition-colors cursor-pointer"
                          onClick={() => handleToggleAccess(feature.id, role)}
                        >
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded border-gray-300 text-[#095c7b] focus:ring-[#095c7b] cursor-pointer pointer-events-none"
                            checked={isAllowed}
                            readOnly
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardHeader className="flex flex-col gap-4 border-b border-slate-100">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <CardTitle>Sidebar Menu Links &amp; Custom Shortcuts</CardTitle>
                  <CardDescription>
                    Rename menu labels, update destination URLs, move items between sidebar groups, hide links, or add new custom links.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setIsAddLinkOpen(true)}
                    className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                  >
                    <Plus className="h-4 w-4 mr-1.5" />
                    Add Custom Link
                  </Button>
                  <Button
                    variant="outline"
                    onClick={handleResetAllMenu}
                    disabled={savingMenu}
                    className="text-slate-600"
                  >
                    <RotateCcw className="h-4 w-4 mr-1.5" />
                    Reset All
                  </Button>
                  <Button
                    onClick={handleSaveMenu}
                    disabled={savingMenu}
                    className="bg-[#095c7b] hover:bg-[#07465e] text-white"
                  >
                    <Save className="h-4 w-4 mr-1.5" />
                    {savingMenu ? 'Saving...' : 'Save Menu Links'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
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
            </CardHeader>

            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="text-xs text-muted-foreground uppercase bg-slate-50 border-b">
                  <tr>
                    <th className="px-4 py-3 font-semibold min-w-[210px]">Menu Label</th>
                    <th className="px-4 py-3 font-semibold min-w-[240px]">Link URL (href)</th>
                    <th className="px-4 py-3 font-semibold min-w-[190px]">Sidebar Group</th>
                    <th className="px-4 py-3 font-semibold w-[90px]">Order</th>
                    <th className="px-4 py-3 font-semibold w-[110px] text-center">Visible</th>
                    <th className="px-4 py-3 font-semibold w-[90px] text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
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
                            className="h-8 w-20 bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateCustomItem(item.id, { hidden: !item.hidden })}
                            className={item.hidden ? 'text-slate-400' : 'text-emerald-700'}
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
                            className="h-8 w-20 bg-white"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateBuiltInOverride(item.defaultHref, { hidden: !ov.hidden })}
                            className={ov.hidden ? 'text-slate-400' : 'text-emerald-700'}
                            title={ov.hidden ? 'Hidden from sidebar' : 'Visible in sidebar'}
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
            </CardContent>
          </Card>
        </div>
      )}

      {/* Add Custom Link Dialog */}
      <Dialog open={isAddLinkOpen} onOpenChange={setIsAddLinkOpen}>
        <DialogContent className="bg-white sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Add Custom Sidebar Menu Link</DialogTitle>
            <DialogDescription>
              Create a new internal or external link in any sidebar group and optionally restrict it to specific roles.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Menu Label</label>
              <Input
                value={newLinkLabel}
                onChange={(e) => setNewLinkLabel(e.target.value)}
                placeholder="e.g. Marketing Playbook"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Link URL (internal path or https://...)</label>
              <Input
                value={newLinkHref}
                onChange={(e) => setNewLinkHref(e.target.value)}
                placeholder="e.g. /admin/marketing/analytics or https://..."
                className="font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Sidebar Group</label>
                <SearchableSelect
                  value={newLinkGroup}
                  onValueChange={setNewLinkGroup}
                  options={menuGroupSelectOptions}
                  placeholder="Select group..."
                  searchPlaceholder="Search groups..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Icon</label>
                <SearchableSelect
                  value={newLinkIcon}
                  onValueChange={setNewLinkIcon}
                  options={iconOptions}
                  placeholder="Select icon..."
                  searchPlaceholder="Search icons..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Sort Order</label>
                <Input
                  type="number"
                  value={newLinkOrder}
                  onChange={(e) => setNewLinkOrder(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Visible to Roles <span className="font-normal text-muted-foreground">(leave all unchecked for all roles)</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto border rounded-lg p-2.5 bg-slate-50/50">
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
                        className="rounded border-gray-300 text-[#095c7b]"
                      />
                      <span>{role}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddLinkOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddCustomLink} className="bg-[#095c7b] hover:bg-[#07465e] text-white">
              Add Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
