'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { Loader2, Plus, Save, Trash2, FileText, Copy, ChevronDown, MessageSquare, ChevronRight, TestTube, Send, Search, X, Folder, Smartphone } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

import { useAuth } from '@/hooks/use-auth';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { FullScreenLoader } from '@/components/ui/loader';

interface SmsTemplate {
  id?: string;
  name: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  createdByRole?: string;
  allowedEditRoles?: string[];
}

export function SmsTemplateBuilder() {
  const { user, userProfile } = useAuth();
  const [templates, setTemplates] = useState<SmsTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<SmsTemplate | null>(null);

  const roleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isCsOrSuccessRole = roleNorm === 'customer service' || roleNorm === 'customer success';

  // Permissions states
  const [allowedEditRoles, setAllowedEditRoles] = useState<string[]>([]);
  const [permissionType, setPermissionType] = useState<'everyone' | 'restricted' | 'custom'>('everyone');

  const canEditTemplate = (template: SmsTemplate | null) => {
    if (!userProfile || !user) return false;
    if (!template || !template.id) return true; // New templates are editable

    const role = userProfile.activeRole || '';
    const userRoleLower = role.toLowerCase().replace(/_/g, ' ').trim();
    const isOwner = Boolean(template.createdBy && template.createdBy === user.uid);
    const isFullAdmin = ['admin', 'superadmin', 'super user', 'marketing manager', 'marketing specialist'].includes(userRoleLower) || user.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

    // Admins and template owner can always edit
    if (isFullAdmin || isOwner) return true;

    // Customer Service and Customer Success can ONLY edit templates they personally created
    if (userRoleLower === 'customer service' || userRoleLower === 'customer success') {
      return isOwner;
    }

    // Check custom permissions first if they exist
    if (template.allowedEditRoles && Array.isArray(template.allowedEditRoles)) {
      if (template.allowedEditRoles.includes('everyone')) {
        return true;
      }

      const hasRolePermission = template.allowedEditRoles.some(r => {
        const rLower = r.toLowerCase().replace(/_/g, ' ').trim();
        if (rLower === 'account manager' && userRoleLower.includes('account manager')) return true;
        return rLower === userRoleLower;
      });

      if (hasRolePermission) return true;
    } else {
      // Legacy fallback: restricted to creator & admins
      if (userRoleLower === 'sales manager') {
        const createdByAm = ['Account Managers', 'Account Manager', 'account managers'].includes(template.createdByRole || '');
        return createdByAm;
      }
    }

    return false;
  };

  const isEditable = canEditTemplate(selectedTemplate);

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Editor states
  const [name, setName] = useState('');
  const [body, setBody] = useState('');

  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();

  // Test SMS states
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testRecipientMobile, setTestRecipientMobile] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const handleSendTestSms = async () => {
    if (!testRecipientMobile || testRecipientMobile.trim().length < 8) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please enter a valid Australian mobile number (e.g. 0412345678).'
      });
      return;
    }
    if (!body || !body.trim()) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'SMS message body cannot be empty.'
      });
      return;
    }

    setSendingTest(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/campaigns/send-custom-sms', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: testRecipientMobile,
          message: body
        })
      });
      const result = await res.json();
      if (result.success) {
        toast({
          title: 'Test SMS Dispatched',
          description: `Sent test SMS to ${testRecipientMobile}`
        });
        setIsTestModalOpen(false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Dispatch Failed',
          description: result.message || 'Failed to send test SMS.'
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Unexpected error sending test SMS.'
      });
    } finally {
      setSendingTest(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  const fetchCampaigns = async () => {
    try {
      const snap = await getDocs(collection(firestore, 'marketing_campaigns'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setCampaigns(list);
    } catch (error) {
      console.error('Error fetching campaigns:', error);
    }
  };

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      await fetchCampaigns();
      const snap = await getDocs(collection(firestore, 'marketing_sms_templates'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as SmsTemplate[];
      setTemplates(list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
    } catch (error) {
      console.error('Error fetching SMS templates:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to fetch SMS templates.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTemplate = (template: SmsTemplate) => {
    setSelectedTemplate(template);
    setName(template.name);
    setBody(template.body);

    const roles = template.allowedEditRoles || [];
    setAllowedEditRoles(roles);
    if (roles.includes('everyone')) {
      setPermissionType('everyone');
    } else if (roles.length > 0) {
      setPermissionType('custom');
    } else {
      setPermissionType('restricted');
    }
  };

  const handleNewTemplate = () => {
    setSelectedTemplate(null);
    setName('');
    setBody(`Hi {{Contact.FirstName}}, this is {{SalesRep.Name}} from {{Company.Name}}...`);
    if (isCsOrSuccessRole) {
      setAllowedEditRoles([]);
      setPermissionType('restricted');
    } else {
      setAllowedEditRoles(['everyone']);
      setPermissionType('everyone');
    }
  };

  const insertContent = (textContent: string) => {
    const textarea = bodyTextareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;

    const newValue = value.substring(0, start) + textContent + value.substring(end);
    setBody(newValue);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + textContent.length, start + textContent.length);
    }, 0);
  };

  const handleSave = async () => {
    if (!name || !body) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Template name and body content are required.'
      });
      return;
    }

    if (!isEditable) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to edit this template.'
      });
      return;
    }

    setSaving(true);
    const now = new Date().toISOString();
    try {
      let rolesToSave: string[] = [];
      if (permissionType === 'everyone') {
        rolesToSave = ['everyone'];
      } else if (permissionType === 'custom') {
        rolesToSave = allowedEditRoles.filter(r => r !== 'everyone');
      }

      const data: any = {
        name,
        body,
        updatedAt: now,
        allowedEditRoles: rolesToSave
      };

      if (selectedTemplate?.id) {
        const ref = doc(firestore, 'marketing_sms_templates', selectedTemplate.id);
        await updateDoc(ref, data);
        toast({ title: 'Success', description: 'SMS Template updated successfully.' });
      } else {
        data.createdBy = user?.uid || '';
        data.createdByRole = userProfile?.activeRole || '';
        const docRef = await addDoc(collection(firestore, 'marketing_sms_templates'), {
          ...data,
          createdAt: now
        });
        setSelectedTemplate({ id: docRef.id, ...data, createdAt: now });
        toast({ title: 'Success', description: 'SMS Template created successfully.' });
      }
      fetchTemplates();
    } catch (error) {
      console.error('Error saving SMS template:', error);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Could not save the template to database.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const templateToDelete = templates.find(t => t.id === id);
    if (!canEditTemplate(templateToDelete || null)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to delete this template.'
      });
      return;
    }

    if (!confirm('Are you sure you want to delete this SMS template?')) return;

    try {
      await deleteDoc(doc(firestore, 'marketing_sms_templates', id));
      toast({ title: 'Template Deleted' });
      if (selectedTemplate?.id === id) {
        handleNewTemplate();
      }
      fetchTemplates();
    } catch (error) {
      console.error('Delete failed:', error);
      toast({
        variant: 'destructive',
        title: 'Delete Failed'
      });
    }
  };

  const handleDuplicate = async (template: SmsTemplate, e: React.MouseEvent) => {
    e.stopPropagation();

    setSaving(true);
    const now = new Date().toISOString();
    try {
      const data = {
        name: `${template.name} (Copy)`,
        body: template.body,
        updatedAt: now,
        createdBy: user?.uid || '',
        createdByRole: userProfile?.activeRole || '',
        allowedEditRoles: isCsOrSuccessRole ? [] : (template.allowedEditRoles || [])
      };

      await addDoc(collection(firestore, 'marketing_sms_templates'), {
        ...data,
        createdAt: now
      });
      toast({ title: 'Success', description: 'SMS Template duplicated successfully.' });
      fetchTemplates();
    } catch (error) {
      console.error('Error duplicating SMS template:', error);
      toast({
        variant: 'destructive',
        title: 'Duplicate Failed'
      });
    } finally {
      setSaving(false);
    }
  };

  // Filter templates
  const filteredTemplates = templates.filter(t => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const nameMatch = t.name?.toLowerCase().includes(q);
      const bodyMatch = t.body?.toLowerCase().includes(q);
      if (!nameMatch && !bodyMatch) return false;
    }

    if (selectedCampaignId && selectedCampaignId !== 'all') {
      const camp = campaigns.find(c => c.id === selectedCampaignId);
      if (camp) {
        const isLinked = camp.smsTemplateIds?.includes(t.id);
        if (!isLinked) return false;
      } else {
        return false;
      }
    }

    return true;
  });

  if (loading) {
    return <FullScreenLoader message="Loading SMS templates..." />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:h-[calc(100vh-220px)] min-h-[700px]">
      {/* Templates Sidebar */}
      <Card className="lg:col-span-4 xl:col-span-3 flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-4 py-3.5 flex flex-row items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <CardTitle className="text-sm font-semibold text-slate-900">SMS Templates</CardTitle>
                <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">
                  {templates.length}
                </span>
              </div>
              <CardDescription className="text-[11px] text-slate-500">Manage outbound SMS copy</CardDescription>
            </div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <Button size="sm" onClick={handleNewTemplate} className="h-8 bg-[#095c7b] hover:bg-[#074b64] text-white gap-1 text-xs font-semibold cursor-pointer shadow-xs">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New
            </Button>
          </div>
        </CardHeader>

        {/* Search & Filter bar */}
        <div className="p-3 border-b border-slate-100 bg-slate-50/60 space-y-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            <Input
              placeholder="Search SMS templates..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 pl-8 pr-7 text-xs bg-white border-slate-200/90"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Select value={selectedCampaignId} onValueChange={setSelectedCampaignId}>
            <SelectTrigger className="h-8 text-xs bg-white border-slate-200/90 cursor-pointer">
              <SelectValue placeholder="Filter by Campaign..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Campaigns</SelectItem>
              {campaigns.map(c => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <CardContent className="flex-1 p-0 overflow-y-auto">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="flex flex-col h-60 items-center justify-center p-6 text-center text-muted-foreground gap-3">
              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center">
                <MessageSquare className="h-5 w-5 text-slate-400" aria-hidden="true" />
              </div>
              <div>
                <span className="text-xs font-semibold text-slate-700 block">No SMS templates match criteria</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">Click &quot;New&quot; above to draft a text template.</span>
              </div>
            </div>
          ) : (
            (() => {
              const groupedData: { campaignId: string; campaignName: string; templates: SmsTemplate[] }[] = [];

              campaigns.forEach(camp => {
                const campaignTemplates = filteredTemplates.filter(t => camp.smsTemplateIds?.includes(t.id));
                if (campaignTemplates.length > 0) {
                  groupedData.push({
                    campaignId: camp.id,
                    campaignName: camp.name || 'Unnamed Campaign',
                    templates: campaignTemplates
                  });
                }
              });

              const linkedTemplateIds = new Set(campaigns.flatMap(c => c.smsTemplateIds || []));
              const unlinkedTemplates = filteredTemplates.filter(t => !linkedTemplateIds.has(t.id));
              if (unlinkedTemplates.length > 0) {
                groupedData.push({
                  campaignId: 'unlinked',
                  campaignName: 'Unlinked Templates',
                  templates: unlinkedTemplates
                });
              }

              const toggleGroup = (groupId: string) => {
                setCollapsedGroups(prev => ({
                  ...prev,
                  [groupId]: prev[groupId] === false ? true : false
                }));
              };

              return (
                <div className="divide-y divide-slate-100">
                  {groupedData.map(group => {
                    const isCollapsed = collapsedGroups[group.campaignId] !== false;
                    return (
                      <div key={group.campaignId} className="flex flex-col">
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleGroup(group.campaignId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleGroup(group.campaignId);
                            }
                          }}
                          className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-100 cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                            )}
                            <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            <span className="font-semibold text-xs text-slate-700 truncate">{group.campaignName}</span>
                          </div>
                          <span className="text-[10px] bg-white border border-slate-200/80 text-slate-600 px-1.5 py-0.2 rounded-full font-bold shrink-0">
                            {group.templates.length}
                          </span>
                        </div>

                        {!isCollapsed && (
                          <div className="divide-y divide-slate-100 bg-white">
                            {group.templates.map(t => {
                              const isSelected = selectedTemplate?.id === t.id;
                              return (
                                <div
                                  key={t.id}
                                  onClick={() => handleSelectTemplate(t)}
                                  className={`p-3.5 cursor-pointer transition-all flex items-start justify-between gap-2 ${isSelected
                                      ? 'bg-[#095c7b]/5 border-l-4 border-l-[#095c7b]'
                                      : 'hover:bg-slate-50/80 border-l-4 border-l-transparent'
                                    }`}
                                >
                                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                                    <span className={`text-xs break-words whitespace-normal leading-snug ${isSelected ? 'font-bold text-[#095c7b]' : 'font-semibold text-slate-800'}`}>
                                      {t.name}
                                    </span>
                                    <span className="text-[11px] text-slate-500 break-words whitespace-normal line-clamp-2">
                                      {t.body}
                                    </span>
                                    <span className="text-[10px] text-slate-400 mt-0.5">
                                      Updated {new Date(t.updatedAt).toLocaleDateString()}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-7 w-7 text-slate-400 hover:text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer"
                                      onClick={(e) => handleDuplicate(t, e)}
                                      title="Duplicate Template"
                                      aria-label={`Duplicate ${t.name}`}
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                    </Button>
                                    {canEditTemplate(t) && (
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 text-slate-400 hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                                        onClick={(e) => handleDelete(t.id!, e)}
                                        title="Delete Template"
                                        aria-label={`Delete ${t.name}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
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
              );
            })()
          )}
        </CardContent>
      </Card>

      {/* Editor Combined */}
      <Card className="lg:col-span-8 xl:col-span-9 flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 bg-white">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${selectedTemplate?.id
                  ? 'bg-[#095c7b]/10 text-[#095c7b]'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                }`}>
                {selectedTemplate?.id ? 'Editing SMS Template' : 'New SMS Draft'}
              </span>
              {!isEditable && (
                <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                  Read-Only
                </span>
              )}
            </div>
            <CardTitle className="text-base font-semibold text-slate-900 mt-1">
              {selectedTemplate?.id ? (name || 'Untitled SMS Template') : (name || 'New SMS Template')}
            </CardTitle>
          </div>
          <div className="flex gap-2 items-center shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsTestModalOpen(true)}
              className="h-8 text-xs border-purple-200 text-purple-700 hover:bg-purple-50 gap-1.5 cursor-pointer"
            >
              <TestTube className="h-3.5 w-3.5 text-purple-600" aria-hidden="true" />
              Send Test SMS
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !isEditable}
              className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 h-8 text-xs font-semibold shadow-xs cursor-pointer"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
              Save Template
            </Button>
          </div>
        </CardHeader>

        <div className="flex-1 flex flex-col overflow-hidden bg-slate-50/70">
          {/* Metadata Section */}
          <div className="p-4 border-b border-slate-200/80 bg-white shrink-0 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Template Name</label>
              <Input
                placeholder="e.g. Appointment Reminder"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 text-xs bg-slate-50/70 focus-visible:bg-white border-slate-200/90 transition-colors"
                disabled={!isEditable}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Who Can Edit</label>
              <div className="flex gap-2">
                <Select
                  value={permissionType}
                  onValueChange={(val: 'everyone' | 'restricted' | 'custom') => {
                    setPermissionType(val);
                    if (val === 'everyone') {
                      setAllowedEditRoles(['everyone']);
                    } else if (val === 'restricted') {
                      setAllowedEditRoles([]);
                    }
                  }}
                  disabled={!isEditable}
                >
                  <SelectTrigger className="bg-slate-50/70 focus-visible:bg-white border-slate-200/90 transition-colors h-9 text-xs cursor-pointer">
                    <SelectValue placeholder="Permissions" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="everyone">Anyone with access</SelectItem>
                    <SelectItem value="restricted">Creator, Admins &amp; Marketing Specialist only</SelectItem>
                    <SelectItem value="custom">Specific Roles...</SelectItem>
                  </SelectContent>
                </Select>

                {permissionType === 'custom' && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9 px-3 shrink-0 text-xs cursor-pointer" disabled={!isEditable}>
                        Roles ({allowedEditRoles.length}) <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 p-2">
                      <div className="space-y-2">
                        {[
                          { label: 'Marketing Specialist', value: 'Marketing Specialist' },
                          { label: 'Sales Managers', value: 'Sales Manager' },
                          { label: 'Account Managers', value: 'Account Manager' },
                          { label: 'Customer Service', value: 'Customer Service' },
                          { label: 'Customer Success', value: 'Customer Success' }
                        ].map((roleOption) => {
                          const isChecked = allowedEditRoles.includes(roleOption.value);
                          return (
                            <div key={roleOption.value} className="flex items-center space-x-2 p-1 hover:bg-slate-50 rounded cursor-pointer" onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (isChecked) {
                                setAllowedEditRoles(allowedEditRoles.filter(r => r !== roleOption.value));
                              } else {
                                setAllowedEditRoles([...allowedEditRoles, roleOption.value]);
                              }
                            }}>
                              <Checkbox
                                checked={isChecked}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setAllowedEditRoles([...allowedEditRoles, roleOption.value]);
                                  } else {
                                    setAllowedEditRoles(allowedEditRoles.filter(r => r !== roleOption.value));
                                  }
                                }}
                                disabled={!isEditable}
                              />
                              <Label className="text-xs font-medium cursor-pointer">{roleOption.label}</Label>
                            </div>
                          );
                        })}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between md:justify-end gap-3 text-xs">
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200/80 px-3 py-1.5 rounded-lg h-9">
                <Smartphone className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                <span className="font-semibold text-slate-700">{body.length} chars</span>
                <span className="text-slate-300">|</span>
                <span className="text-[11px] text-slate-500">
                  ~{Math.max(1, Math.ceil((body.length || 1) / 160))} SMS segment{Math.max(1, Math.ceil((body.length || 1) / 160)) === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </div>

          {/* Editor Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/90 shrink-0 flex justify-between items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <span>Personalize your SMS copy with dynamic CRM merge tags</span>
            </div>

            <div className="flex gap-2 flex-wrap">
              {/* Placeholders */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs px-3 bg-white cursor-pointer" disabled={!isEditable}>
                    + Insert Placeholder <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto w-60">
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.GeneralBookingLink}}')}>+ General Booking Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Contact.Name}}')}>+ Contact Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Contact.FirstName}}')}>+ Contact First Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Company.Name}}')}>+ Company Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Prospect.ProspectPlusID}}')}>+ Prospect+ ID</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{SalesRep.Name}}')}>+ Sales Rep Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Name}}')}>+ Account Manager Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Mobile}}')}>+ Account Manager Mobile</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Calendly}}')}>+ Account Manager Calendly</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Email}}')}>+ Account Manager Email</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.Name}}')}>+ Logged-In User Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.TelephonyNumber}}')}>+ Logged-In User Telephony Number (Auto-switches)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.AirCallNumber}}')}>+ Logged-In User AirCall Number (Auto-switches)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{FuelSurcharge.Rate}}')}>+ Current Fuel Surcharge Rate</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Contact.LocalMilePlusAuthLink}}')}>+ LocalMile Plus Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileActivationLink}}')}>+ LocalMile Activation Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileSecurityCode}}')}>+ LocalMile Security Code</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.StandingOrderFormLink}}')}>+ Standing Order Form Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Schedule.ServiceDate}}')}>+ Scheduled Service Date</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.MainContact}}')}>+ Franchisee Contact Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Email}}')}>+ Franchisee Email</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Mobile}}')}>+ Franchisee Mobile</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Editor & Live Mobile Preview Canvas */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start bg-slate-100/80">
            <div className="xl:col-span-7 bg-white rounded-xl shadow-sm border border-slate-200/90 overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200/70 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">SMS Message Editor</span>
                <span className="text-[10px] text-slate-400">Supports dynamic merge tags</span>
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <Textarea
                  ref={bodyTextareaRef}
                  placeholder="Enter your SMS message here..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="flex-1 min-h-[320px] text-sm bg-slate-50/60 focus-visible:bg-white transition-colors p-4 resize-y border-slate-200/90 rounded-lg w-full leading-relaxed"
                  disabled={!isEditable}
                />
              </div>
            </div>

            {/* Live Handset Bubble Preview */}
            <div className="xl:col-span-5 flex flex-col items-center justify-center">
              <div className="w-full max-w-[320px] bg-slate-900 rounded-[28px] p-3 shadow-xl border-4 border-slate-800">
                <div className="bg-slate-50 rounded-[20px] overflow-hidden flex flex-col min-h-[360px]">
                  <div className="bg-white border-b border-slate-200/80 px-4 py-3 text-center">
                    <div className="w-8 h-8 rounded-full bg-[#095c7b]/15 text-[#095c7b] font-bold text-xs flex items-center justify-center mx-auto">
                      MP
                    </div>
                    <span className="text-[11px] font-semibold text-slate-800 block mt-1">MailPlus Australia</span>
                    <span className="text-[9px] text-slate-400 block">Text Message · Today</span>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-end bg-slate-100/70">
                    <div className="bg-[#095c7b] text-white text-xs leading-relaxed p-3.5 rounded-2xl rounded-bl-xs shadow-xs break-words whitespace-pre-wrap">
                      {body || 'Your SMS message preview will appear here...'}
                    </div>
                    <span className="text-[9px] text-slate-400 mt-1.5 pl-1">Delivered</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Test SMS Modal */}
      <Dialog open={isTestModalOpen} onOpenChange={setIsTestModalOpen}>
        <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl sm:rounded-2xl">
          <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-purple-600 flex items-center justify-center text-white shrink-0">
                <TestTube className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold text-white">
                  Send Test SMS
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-300 mt-0.5">
                  Dispatch a live test of this SMS template to an Australian mobile number.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5 bg-white">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Recipient Mobile Number</label>
              <Input
                type="tel"
                placeholder="e.g. 0412 345 678 or +61412345678"
                value={testRecipientMobile}
                onChange={(e) => setTestRecipientMobile(e.target.value)}
                className="bg-slate-50 focus-visible:bg-white text-xs h-9"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">SMS Message Content</label>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="SMS message text..."
                className="bg-slate-50 focus-visible:bg-white text-xs min-h-[100px]"
              />
            </div>
          </div>
          <DialogFooter className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80">
            <Button variant="outline" size="sm" onClick={() => setIsTestModalOpen(false)} className="h-8 text-xs cursor-pointer">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={sendingTest}
              onClick={handleSendTestSms}
              className="h-8 text-xs bg-purple-600 hover:bg-purple-700 text-white gap-1.5 cursor-pointer"
            >
              {sendingTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
              Send Test SMS
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
