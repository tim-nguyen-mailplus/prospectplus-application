'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { PageHeader } from '@/components/ui/page-header';
import { OpenTrackingTips } from '@/components/ui/open-tracking-tips';
import { firestore, storage } from '@/lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useRouter } from 'next/navigation';
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import {
  Mail,
  Search,
  Sparkles,
  RefreshCw,
  Loader2,
  Clock,
  Copy,
  Bell,
  Check,
  Send,
  HelpCircle,
  Inbox,
  User,
  ExternalLink,
  Plus,
  CornerUpLeft,
  ChevronRight,
  Paperclip,
  X,
  Settings,
  CheckCircle2,
  Flame,
  ListChecks,
  UserCheck,
  Trash2,
  Radio,
  Folder,
  DownloadCloud,
} from 'lucide-react';
import Link from 'next/link';
import { authFetch } from '@/lib/auth-fetch';
import type { SharedMailbox, SharedMailboxMessage } from '@/lib/types';

interface AssignableUser {
  uid: string;
  name: string;
  email: string;
  role: string;
}

/** Strips <style>, <head>, and HTML tags so raw CSS never leaks into email snippets. */
function getCleanPreview(raw?: string, fallbackHtml?: string): string {
  const source = raw && !raw.trim().startsWith('body {') ? raw : fallbackHtml || raw || '';
  return source
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function MailboxPage() {
  const { user, userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const allowedMailboxRoles = [
    'admin',
    'super user',
    'Sales Manager',
    'Marketing Manager',
    'Customer Success',
    'Account Managers',
    'Account Manager',
    'account managers',
  ];
  const hasAccess =
    isSuperAdmin ||
    userProfile?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2' ||
    (userProfile?.activeRole && allowedMailboxRoles.includes(userProfile.activeRole));

  const [mailboxes, setMailboxes] = useState<SharedMailbox[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [canManage, setCanManage] = useState<boolean>(false);
  const [selectedMailboxId, setSelectedMailboxId] = useState<string>('all');

  const [messages, setMessages] = useState<SharedMailboxMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMode, setFilterMode] = useState<string>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [selectedMessage, setSelectedMessage] = useState<SharedMailboxMessage | null>(null);

  // Compose / Reply Modal States
  const [isComposeOpen, setIsComposeOpen] = useState<boolean>(false);
  const [leadsList, setLeadsList] = useState<any[]>([]);
  const [composeFromMailboxId, setComposeFromMailboxId] = useState<string>('');
  const [composeToLeadId, setComposeToLeadId] = useState<string>('');
  const [composeToEmail, setComposeToEmail] = useState<string>('');
  const [composeSubject, setComposeSubject] = useState<string>('');
  const [composeBody, setComposeBody] = useState<string>('');
  const [replyToMessageId, setReplyToMessageId] = useState<string>('');
  const [replyConversationId, setReplyConversationId] = useState<string>('');
  const [sendLoading, setSendLoading] = useState<boolean>(false);
  const [composeAttachments, setComposeAttachments] = useState<{ name: string; url: string }[]>([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState<boolean>(false);
  const [composeNotifyOnOpen, setComposeNotifyOnOpen] = useState<boolean>(true);

  // AI Draft States
  const [customInstruction, setCustomInstruction] = useState<string>('');
  const [draftSubject, setDraftSubject] = useState<string>('');
  const [draftBody, setDraftBody] = useState<string>('');
  const [draftLoading, setDraftLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  // Admin Shared Mailbox Management Modal
  const [isManageOpen, setIsManageOpen] = useState<boolean>(false);
  const [editingMailboxId, setEditingMailboxId] = useState<string | null>(null);
  const [mbEmail, setMbEmail] = useState<string>('');
  const [mbDisplayName, setMbDisplayName] = useState<string>('');
  const [mbDepartment, setMbDepartment] = useState<string>('');
  const [mbPlaybook, setMbPlaybook] = useState<string>('');
  const [mbAssignedUserIds, setMbAssignedUserIds] = useState<string[]>([]);
  const [mbIsActive, setMbIsActive] = useState<boolean>(true);
  const [mbActivateSub, setMbActivateSub] = useState<boolean>(true);
  const [mbUserSearch, setMbUserSearch] = useState<string>('');
  const [mbSaving, setMbSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!authLoading && !hasAccess) {
      router.push('/');
    }
  }, [authLoading, hasAccess, router]);

  const fetchMailboxData = async (mailboxFilter = selectedMailboxId, showFullLoader = false) => {
    if (showFullLoader) setLoading(true);
    else setRefreshing(true);

    try {
      const [mbRes, msgRes] = await Promise.all([
        authFetch('/api/mailbox/mailboxes'),
        authFetch(`/api/mailbox/messages?mailboxId=${encodeURIComponent(mailboxFilter)}`),
      ]);
      const mbData = await mbRes.json();
      const msgData = await msgRes.json();

      if (mbData.success) {
        setMailboxes(mbData.mailboxes || []);
        setAssignableUsers(mbData.assignableUsers || []);
        setCanManage(Boolean(mbData.canManage));
        if (!composeFromMailboxId && mbData.mailboxes?.length > 0) {
          setComposeFromMailboxId(mbData.mailboxes[0].id);
        }
      }

      if (msgData.success) {
        const list: SharedMailboxMessage[] = msgData.messages || [];
        setMessages(list);
        setSelectedMessage((prev) => {
          if (prev) {
            const updated = list.find((m) => m.id === prev.id);
            if (updated) return updated;
          }
          return list.length > 0 ? list[0] : null;
        });
      }
    } catch (err: any) {
      console.error('Failed to load shared mailbox data:', err);
      toast({
        variant: 'destructive',
        title: 'Error loading shared mailbox',
        description: err.message || 'Failed to retrieve shared mailboxes and messages.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (hasAccess) {
      fetchMailboxData(selectedMailboxId, true);
      getDocs(collection(firestore, 'leads'))
        .then((snap) => {
          setLeadsList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        })
        .catch(() => {});
    }
  }, [hasAccess]);

  const handleSelectMailbox = (mbId: string) => {
    setSelectedMailboxId(mbId);
    setFolderFilter('all');
    if (mbId !== 'all') {
      setComposeFromMailboxId(mbId);
    }
    fetchMailboxData(mbId, false);
  };

  const handleSyncEmails = async () => {
    setSyncing(true);
    try {
      const res = await authFetch('/api/mailbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mailboxId: selectedMailboxId, limit: 25 }),
      });
      const data = await res.json();
      if (data.success) {
        toast({
          title: 'Mailbox Sync Complete',
          description:
            data.syncedCount > 0
              ? `Synced & AI-classified ${data.syncedCount} email(s).`
              : 'Inbox & folders are already up to date.',
        });
        if (Array.isArray(data.errors) && data.errors.length > 0) {
          toast({
            variant: 'destructive',
            title: 'Partial Sync Warning',
            description: data.errors[0],
          });
        }
        await fetchMailboxData(selectedMailboxId, false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Sync Failed',
          description: data.error || 'Could not sync emails from Microsoft Graph.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Sync Error',
        description: err.message || 'Network error syncing emails.',
      });
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (composeToLeadId) {
      const selected = leadsList.find((l) => l.id === composeToLeadId);
      if (selected) {
        setComposeToEmail(selected.customerServiceEmail || '');
      }
    }
  }, [composeToLeadId, leadsList]);

  useEffect(() => {
    setCustomInstruction('');
    setDraftSubject('');
    setDraftBody('');
  }, [selectedMessage?.id]);

  const handleGenerateDraft = async () => {
    if (!selectedMessage) return;
    setDraftLoading(true);
    try {
      const res = await authFetch('/api/copilot/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId: selectedMessage.id,
          leadId: selectedMessage.leadId || undefined,
          customInstruction,
        }),
      });
      const data = await res.json();
      if (data.success && data.draft) {
        setDraftSubject(data.draft.subject);
        setDraftBody(data.draft.body);
        toast({
          title: 'Draft Generated',
          description: 'Gemini drafted a reply addressing the sender’s questions.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Generation Failed',
          description: data.error || 'Failed to generate email reply draft.',
        });
      }
    } catch {
      toast({
        variant: 'destructive',
        title: 'Network Error',
        description: 'Unable to connect to Gemini draft generator.',
      });
    } finally {
      setDraftLoading(false);
    }
  };

  const handleCopyDraft = () => {
    const fullText = `Subject: ${draftSubject}\n\n${draftBody}`;
    navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: 'Copied to Clipboard', description: 'Draft subject and body copied.' });
  };

  const openReplyModal = (prefillDraft = false) => {
    if (!selectedMessage) return;
    setComposeFromMailboxId(selectedMessage.mailboxId || mailboxes[0]?.id || '');
    setComposeToLeadId(selectedMessage.leadId || '');
    setComposeToEmail(selectedMessage.senderEmail);
    setReplyToMessageId(selectedMessage.id);
    setReplyConversationId(selectedMessage.conversationId || '');

    const dateStr = new Date(selectedMessage.receivedAt).toLocaleString();
    const cleanBody = getCleanPreview(undefined, selectedMessage.bodyHtml);

    if (prefillDraft && (draftSubject || draftBody)) {
      setComposeSubject(draftSubject || `Re: ${selectedMessage.subject}`);
      setComposeBody(
        `${draftBody}\n\nOn ${dateStr}, ${selectedMessage.senderEmail} wrote:\n> ${cleanBody}`
      );
    } else {
      setComposeSubject(
        selectedMessage.subject.toLowerCase().startsWith('re:')
          ? selectedMessage.subject
          : `Re: ${selectedMessage.subject}`
      );
      setComposeBody(`\n\nOn ${dateStr}, ${selectedMessage.senderEmail} wrote:\n> ${cleanBody}`);
    }
    setIsComposeOpen(true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingAttachment(true);
    try {
      const storageRef = ref(storage, `mailbox/attachments/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(storageRef);
      setComposeAttachments((prev) => [...prev, { name: file.name, url: downloadURL }]);
      toast({ title: 'Attachment Added', description: `${file.name} attached successfully.` });
    } catch {
      toast({ variant: 'destructive', title: 'Upload Failed', description: 'Failed to upload attachment.' });
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeToEmail || !composeSubject || !composeBody) {
      toast({
        variant: 'destructive',
        title: 'Fields Required',
        description: 'Please specify recipient email, subject, and body.',
      });
      return;
    }

    const fromMailbox = mailboxes.find((m) => m.id === composeFromMailboxId);
    const customFrom = fromMailbox
      ? `${fromMailbox.displayName || fromMailbox.email} <${fromMailbox.email}>`
      : undefined;

    setSendLoading(true);
    try {
      const res = await authFetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: composeToEmail,
          subject: composeSubject,
          html: composeBody.replace(/\n/g, '<br>'),
          customFrom,
          sharedMailboxId: fromMailbox?.id || undefined,
          replyToMessageId: replyToMessageId || undefined,
          conversationId: replyConversationId || undefined,
          attachments: composeAttachments,
          leadId: composeToLeadId || undefined,
          notifyOnOpen: composeNotifyOnOpen,
          notifyUserId: userProfile?.uid || user?.uid,
          notifyUserEmail: userProfile?.email || user?.email,
          trackingCategory: 'custom',
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast({ title: 'Email Sent', description: data.message || 'Email dispatched from shared mailbox.' });
        setIsComposeOpen(false);
        setComposeToLeadId('');
        setComposeToEmail('');
        setComposeSubject('');
        setComposeBody('');
        setComposeAttachments([]);
        setReplyToMessageId('');
        setReplyConversationId('');
        fetchMailboxData(selectedMailboxId, false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Failed to Send',
          description: data.message || 'Error occurred during sending.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Send Error',
        description: err.message || 'Network failure dispatching email.',
      });
    } finally {
      setSendLoading(false);
    }
  };

  const handleUpdateMessage = async (
    messageId: string,
    payload: { status?: 'open' | 'replied' | 'resolved'; assignToMe?: boolean; unassign?: boolean }
  ) => {
    try {
      const res = await authFetch('/api/mailbox/messages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, ...payload }),
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: 'Updated', description: 'Message state updated.' });
        fetchMailboxData(selectedMailboxId, false);
      } else {
        toast({ variant: 'destructive', title: 'Update Failed', description: data.error });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  // Admin Mailbox CRUD
  const openCreateMailboxForm = () => {
    setEditingMailboxId(null);
    setMbEmail('');
    setMbDisplayName('');
    setMbDepartment('');
    setMbPlaybook('');
    setMbAssignedUserIds([]);
    setMbIsActive(true);
    setMbActivateSub(true);
    setMbUserSearch('');
    setIsManageOpen(true);
  };

  const openEditMailboxForm = (mb: SharedMailbox) => {
    setEditingMailboxId(mb.id);
    setMbEmail(mb.email);
    setMbDisplayName(mb.displayName || '');
    setMbDepartment(mb.department || '');
    setMbPlaybook(mb.playbookContext || '');
    setMbAssignedUserIds(mb.assignedUserIds || []);
    setMbIsActive(mb.isActive);
    setMbActivateSub(mb.subscriptionStatus !== 'active');
    setMbUserSearch('');
    setIsManageOpen(true);
  };

  const handleSaveMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    setMbSaving(true);
    try {
      const res = await authFetch('/api/mailbox/mailboxes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          id: editingMailboxId || undefined,
          email: mbEmail,
          displayName: mbDisplayName,
          department: mbDepartment,
          playbookContext: mbPlaybook,
          assignedUserIds: mbAssignedUserIds,
          isActive: mbIsActive,
          activateSubscription: mbActivateSub,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast({
          title: editingMailboxId ? 'Shared Mailbox Updated' : 'Shared Mailbox Added',
          description: data.subscriptionError
            ? `Saved, but webhook subscription warning: ${data.subscriptionError}`
            : 'Shared mailbox saved and ready.',
        });
        setEditingMailboxId(null);
        setMbEmail('');
        setMbDisplayName('');
        fetchMailboxData(selectedMailboxId, false);
      } else {
        toast({ variant: 'destructive', title: 'Save Failed', description: data.error });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setMbSaving(false);
    }
  };

  const handleMailboxSubAction = async (id: string, action: 'subscribe' | 'renew' | 'unsubscribe' | 'delete') => {
    try {
      const res = await authFetch('/api/mailbox/mailboxes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: 'Success', description: `Action '${action}' completed.` });
        fetchMailboxData(selectedMailboxId, false);
      } else {
        toast({ variant: 'destructive', title: 'Action Failed', description: data.error });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const availableFolders = useMemo(() => {
    const set = new Set<string>();
    for (const mb of mailboxes) {
      if (selectedMailboxId === 'all' || mb.id === selectedMailboxId) {
        for (const f of mb.folders || []) {
          set.add(f);
        }
      }
    }
    for (const m of messages) {
      if (m.folderName) set.add(m.folderName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [messages, mailboxes, selectedMailboxId]);

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      if (folderFilter !== 'all' && (m.folderName || 'Inbox') !== folderFilter) {
        return false;
      }

      const q = searchQuery.toLowerCase();
      const preview = getCleanPreview(m.bodyPreview, m.bodyHtml).toLowerCase();
      const matchesSearch =
        !q ||
        m.senderEmail.toLowerCase().includes(q) ||
        m.recipientEmail.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        (m.companyName && m.companyName.toLowerCase().includes(q)) ||
        preview.includes(q);

      if (!matchesSearch) return false;
      if (filterMode === 'all') return true;
      if (filterMode === 'open') return m.status === 'open' && m.direction === 'inbound';
      if (filterMode === 'high') return m.urgency === 'High';
      if (filterMode === 'sales')
        return m.category === 'Sales Inquiry' || m.category === 'Pricing / Quote' || m.intent === 'Interested';
      if (filterMode === 'support')
        return m.category === 'Customer Support' || m.category === 'Billing / Invoice' || m.category === 'Account Update';
      if (filterMode === 'retention')
        return m.category === 'Cancellation / Retention' || m.category === 'Complaint / Escalation';
      if (filterMode === 'replied') return m.status === 'replied' || m.status === 'resolved';
      return true;
    });
  }, [messages, searchQuery, filterMode, folderFilter]);

  const openCountsByMailbox = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const m of messages) {
      if (m.direction === 'inbound' && m.status === 'open') {
        counts.all = (counts.all || 0) + 1;
        counts[m.mailboxId] = (counts[m.mailboxId] || 0) + 1;
      }
    }
    return counts;
  }, [messages]);

  const getUrgencyBadge = (urgency?: string) => {
    if (urgency === 'High') return 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-50';
    if (urgency === 'Medium') return 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-50';
    return 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-100';
  };

  const getCategoryBadge = (cat?: string) => {
    if (!cat) return 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-100';
    if (cat.includes('Sales') || cat.includes('Pricing') || cat === 'Interested') {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50';
    }
    if (cat.includes('Cancellation') || cat.includes('Complaint') || cat.includes('Unsubscribe')) {
      return 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-50';
    }
    if (cat.includes('Billing') || cat.includes('Support')) {
      return 'bg-sky-50 text-[#095c7b] border-sky-200 hover:bg-sky-50';
    }
    return 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-100';
  };

  if (authLoading || loading || !hasAccess) {
    return <FullScreenLoader message="Loading your assigned Shared Mailboxes..." />;
  }

  return (
    <div className="min-h-[calc(100vh-56px)] bg-[#d0dfcd]">
      <div className="max-w-[1600px] mx-auto px-6 py-6 space-y-5">
        <PageHeader
          title="AI Shared Mailbox"
          description="Manage your assigned shared mailboxes with AI-assisted email classification, extracted questions, and contextual reply drafts."
          actions={
            <>
              {canManage && (
                <Button
                  onClick={openCreateMailboxForm}
                  variant="outline"
                  className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 gap-1.5 h-9 text-xs font-medium whitespace-nowrap shadow-sm"
                >
                  <Settings className="h-3.5 w-3.5 text-[#095c7b]" />
                  Manage Shared Mailboxes
                </Button>
              )}
              <Button
                onClick={() => {
                  setReplyToMessageId('');
                  setReplyConversationId('');
                  setComposeToLeadId('');
                  setComposeToEmail('');
                  setComposeSubject('');
                  setComposeBody('');
                  setIsComposeOpen(true);
                }}
                disabled={mailboxes.length === 0}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white font-medium gap-1.5 h-9 text-xs whitespace-nowrap shadow-sm"
              >
                <Plus className="h-4 w-4" />
                Compose Email
              </Button>
              <Button
                onClick={handleSyncEmails}
                disabled={syncing || mailboxes.length === 0}
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 gap-1.5 h-9 text-xs font-medium whitespace-nowrap shadow-sm"
              >
                <DownloadCloud className={`h-3.5 w-3.5 text-[#095c7b] ${syncing ? 'animate-pulse' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Emails'}
              </Button>
              <Button
                onClick={() => fetchMailboxData(selectedMailboxId, false)}
                disabled={refreshing}
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 gap-1.5 h-9 text-xs font-medium whitespace-nowrap shadow-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#095c7b] ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </>
          }
        />

        {/* Shared Mailbox Switcher Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => handleSelectMailbox('all')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border transition-colors whitespace-nowrap shadow-sm ${
              selectedMailboxId === 'all'
                ? 'bg-[#095c7b] text-white border-[#095c7b]'
                : 'bg-white text-[#1A3D33] border-[#1A3D33]/15 hover:bg-white/90'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            <span>All Assigned</span>
            <span className="tabular-nums opacity-80">({mailboxes.length})</span>
            {openCountsByMailbox.all > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                  selectedMailboxId === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {openCountsByMailbox.all} open
              </span>
            )}
          </button>

          {mailboxes.map((mb) => (
            <button
              key={mb.id}
              type="button"
              onClick={() => handleSelectMailbox(mb.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border transition-colors whitespace-nowrap shadow-sm ${
                selectedMailboxId === mb.id
                  ? 'bg-[#095c7b] text-white border-[#095c7b]'
                  : 'bg-white text-[#1A3D33] border-[#1A3D33]/15 hover:bg-white/90'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>{mb.displayName || mb.email}</span>
              <span className="text-[11px] opacity-75 font-normal hidden sm:inline">{mb.email}</span>
              {(openCountsByMailbox[mb.id] || 0) > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                    selectedMailboxId === mb.id
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {openCountsByMailbox[mb.id]}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Main Workspace */}
        {mailboxes.length === 0 ? (
          <Card className="bg-white border-[#1A3D33]/10 shadow-sm rounded-xl max-w-lg mx-auto my-12 text-center p-8">
            <Inbox className="h-12 w-12 text-[#095c7b]/40 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-[#1A3D33]">No Shared Mailboxes Assigned</h2>
            <p className="text-xs text-[#2A4E43] mt-1.5 leading-relaxed">
              You don&apos;t have any shared mailboxes assigned to your account yet.
              {canManage
                ? ' Click "Manage Shared Mailboxes" above to link a @mailplus.com.au shared mailbox and assign team members.'
                : ' Please contact an Administrator to assign you to a shared mailbox.'}
            </p>
            {canManage && (
              <Button
                onClick={openCreateMailboxForm}
                className="mt-5 bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-9"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Add Shared Mailbox
              </Button>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Message Queue Card */}
            <Card className="lg:col-span-4 bg-white border-[#1A3D33]/10 shadow-sm rounded-xl overflow-hidden flex flex-col lg:max-h-[calc(100vh-230px)]">
              <div className="p-4 border-b border-slate-100 space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="Search sender, company, subject..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 text-xs h-9 bg-slate-50/70 border-slate-200 focus-visible:ring-[#095c7b]"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {[
                    { label: 'All', value: 'all' },
                    { label: 'Open', value: 'open' },
                    { label: 'High Urgency', value: 'high' },
                    { label: 'Sales', value: 'sales' },
                    { label: 'Support', value: 'support' },
                    { label: 'Retention', value: 'retention' },
                    { label: 'Replied', value: 'replied' },
                  ].map((tab) => (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => setFilterMode(tab.value)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors border ${
                        filterMode === tab.value
                          ? 'bg-[#095c7b] text-white border-[#095c7b]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                {availableFolders.length > 1 && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <select
                      value={folderFilter}
                      onChange={(e) => setFolderFilter(e.target.value)}
                      className="w-full text-xs border border-slate-200 bg-white h-8 px-2 rounded-md text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
                    >
                      <option value="all">All Outlook Folders ({availableFolders.length})</option>
                      {availableFolders.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1">
                {filteredMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-slate-400 gap-3 px-4 text-center">
                    <Inbox className="h-8 w-8 text-slate-300" />
                    <span className="text-xs font-medium text-slate-500">No matching messages found.</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSyncEmails}
                      disabled={syncing}
                      className="text-xs h-8 border-slate-200 text-[#095c7b] gap-1.5"
                    >
                      <DownloadCloud className="h-3.5 w-3.5" />
                      {syncing ? 'Syncing from M365...' : 'Sync Recent Emails'}
                    </Button>
                  </div>
                ) : (
                  filteredMessages.map((msg) => {
                    const isOutbound = msg.direction === 'outbound';
                    const isSelected = selectedMessage?.id === msg.id;
                    const cleanSnippet = getCleanPreview(msg.bodyPreview, msg.bodyHtml);

                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => setSelectedMessage(msg)}
                        className={`w-full text-left p-3 rounded-lg transition-colors ${
                          isSelected
                            ? 'bg-[#095c7b]/[0.07] ring-1 ring-[#095c7b]/30'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-semibold text-slate-900 text-xs truncate flex items-center gap-1.5 min-w-0">
                            {isOutbound ? (
                              <>
                                <Send className="h-3 w-3 text-[#095c7b] shrink-0" />
                                <span className="text-[10px] text-[#095c7b] font-bold shrink-0">SENT</span>
                                <span className="truncate">{msg.recipientEmail}</span>
                              </>
                            ) : (
                              <>
                                <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                <span className="truncate">{msg.senderName || msg.senderEmail}</span>
                              </>
                            )}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                            {new Date(msg.receivedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                          </span>
                        </div>

                        <div className="text-[11px] text-[#095c7b] font-medium mt-0.5 truncate">
                          {msg.mailboxDisplayName || msg.mailboxEmail}
                          {msg.companyName ? ` · ${msg.companyName}` : ''}
                        </div>

                        <div className="text-xs font-medium text-slate-800 mt-1 truncate">{msg.subject}</div>
                        {cleanSnippet && (
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">
                            {cleanSnippet}
                          </div>
                        )}

                        <div className="mt-2 flex items-center flex-wrap gap-1.5">
                          <Badge variant="outline" className={`text-[10px] font-semibold px-2 py-0 ${getCategoryBadge(msg.category || msg.intent)}`}>
                            {msg.category || msg.intent || (isOutbound ? 'Outbound Reply' : 'Unclassified')}
                          </Badge>
                          {msg.folderName && msg.folderName !== 'Inbox' && (
                            <Badge variant="outline" className="text-[10px] font-medium px-2 py-0 bg-slate-50 text-slate-600 border-slate-200 gap-1">
                              <Folder className="h-2.5 w-2.5" />
                              {msg.folderName}
                            </Badge>
                          )}
                          {!isOutbound && msg.urgency && (
                            <Badge variant="outline" className={`text-[10px] font-semibold px-2 py-0 ${getUrgencyBadge(msg.urgency)}`}>
                              {msg.urgency}
                            </Badge>
                          )}
                          {!isOutbound && msg.status !== 'open' && (
                            <Badge variant="outline" className="text-[10px] font-semibold px-2 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                              {msg.status.toUpperCase()}
                            </Badge>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </Card>

            {/* Right Column: Email Reading + AI Triage + Copilot */}
            <div className="lg:col-span-8 space-y-5">
              {selectedMessage ? (
                <>
                  {/* Email Content Card */}
                  <Card className="bg-white border-[#1A3D33]/10 shadow-sm rounded-xl overflow-hidden">
                    <CardHeader className="bg-slate-50/70 border-b border-slate-100 p-5">
                      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
                        <div className="space-y-1.5 min-w-0">
                          <CardTitle className="text-base font-semibold text-slate-900 leading-snug">
                            {selectedMessage.subject}
                          </CardTitle>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            <span className="flex items-center gap-1.5">
                              <User className="h-3.5 w-3.5 text-slate-400" />
                              From: <strong className="text-slate-800 font-medium">{selectedMessage.senderEmail}</strong>
                            </span>
                            <span className="flex items-center gap-1.5">
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                              Mailbox: <strong className="text-[#095c7b] font-medium">{selectedMessage.mailboxEmail}</strong>
                            </span>
                            <span className="flex items-center gap-1.5 tabular-nums text-[11px]">
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                              {new Date(selectedMessage.receivedAt).toLocaleString()}
                            </span>
                          </div>
                          {selectedMessage.assignedToName && (
                            <div className="text-xs text-emerald-700 font-medium pt-0.5">
                              Assigned to {selectedMessage.assignedToName}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {selectedMessage.direction === 'inbound' && (
                            <>
                              <Button
                                onClick={() => openReplyModal(false)}
                                className="bg-[#095c7b] hover:bg-[#07475f] text-white h-8 px-3 text-xs font-medium gap-1.5 whitespace-nowrap"
                              >
                                <CornerUpLeft className="h-3.5 w-3.5" />
                                Reply
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleUpdateMessage(selectedMessage.id, { assignToMe: true })}
                                className="h-8 px-3 text-xs border-slate-200 text-slate-700 gap-1.5 whitespace-nowrap"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                Claim
                              </Button>
                              {selectedMessage.status !== 'resolved' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleUpdateMessage(selectedMessage.id, { status: 'resolved' })}
                                  className="h-8 px-3 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50 gap-1.5 whitespace-nowrap"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Resolve
                                </Button>
                              )}
                            </>
                          )}
                          {selectedMessage.leadId && (
                            <Link
                              href={`/leads/${selectedMessage.leadId}`}
                              className="inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/5 bg-white h-8 whitespace-nowrap"
                            >
                              View Lead
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                          {selectedMessage.companyId && (
                            <Link
                              href={`/companies/${selectedMessage.companyId}`}
                              className="inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/5 bg-white h-8 whitespace-nowrap"
                            >
                              View Company
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="p-5">
                      {selectedMessage.bodyHtml ? (
                        <div
                          className="text-sm text-slate-700 leading-relaxed overflow-auto max-h-[340px]"
                          dangerouslySetInnerHTML={{ __html: selectedMessage.bodyHtml }}
                        />
                      ) : (
                        <p className="text-xs italic text-slate-400 text-center py-6">No email body available.</p>
                      )}
                    </CardContent>
                  </Card>

                  {/* AI Triage + Reply Assistant */}
                  {selectedMessage.direction === 'inbound' && (
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                      {/* AI Triage Card */}
                      <Card className="xl:col-span-5 bg-white border-[#1A3D33]/10 shadow-sm rounded-xl">
                        <CardHeader className="pb-3 border-b border-slate-100">
                          <CardTitle className="text-xs font-semibold text-[#1A3D33] uppercase tracking-wider flex items-center gap-1.5">
                            <Sparkles className="h-4 w-4 text-[#095c7b]" />
                            AI Triage &amp; Questions
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="p-5 space-y-4 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className={`text-xs font-semibold ${getCategoryBadge(selectedMessage.category || selectedMessage.intent)}`}>
                              {selectedMessage.category || selectedMessage.intent || 'Unclassified'}
                            </Badge>
                            <Badge variant="outline" className={`text-xs font-semibold gap-1 ${getUrgencyBadge(selectedMessage.urgency)}`}>
                              {selectedMessage.urgency === 'High' && <Flame className="h-3 w-3" />}
                              {selectedMessage.urgency || 'Medium'} Urgency
                            </Badge>
                            <Badge variant="outline" className="text-xs font-medium bg-slate-50 text-slate-700 border-slate-200">
                              {selectedMessage.sentiment || 'Neutral'}
                            </Badge>
                          </div>

                          {selectedMessage.suggestedAction && (
                            <div className="space-y-1">
                              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide block">
                                Recommended Next Step
                              </span>
                              <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                                {selectedMessage.suggestedAction}
                              </p>
                            </div>
                          )}

                          {Array.isArray(selectedMessage.keyQuestions) && selectedMessage.keyQuestions.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
                                <ListChecks className="h-3.5 w-3.5 text-[#095c7b]" />
                                Questions to Answer
                              </span>
                              <ul className="space-y-1.5 list-disc pl-4 text-xs text-slate-700 leading-relaxed">
                                {selectedMessage.keyQuestions.map((q, idx) => (
                                  <li key={idx}>{q}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {selectedMessage.reasoning && (
                            <div className="space-y-1 pt-2 border-t border-slate-100">
                              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                                <HelpCircle className="h-3.5 w-3.5 text-[#095c7b]" />
                                AI Reasoning
                              </span>
                              <p className="text-xs text-slate-600 italic leading-relaxed">
                                &ldquo;{selectedMessage.reasoning}&rdquo;
                              </p>
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      {/* AI Reply Copilot Card */}
                      <Card className="xl:col-span-7 bg-white border-[#1A3D33]/10 shadow-sm rounded-xl overflow-hidden">
                        <CardHeader className="bg-[#095c7b] text-white p-4">
                          <CardTitle className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5">
                            <Sparkles className="h-4 w-4 text-[#eaf143]" />
                            AI Reply Assistant
                          </CardTitle>
                          <p className="text-xs text-white/80 mt-0.5">
                            Drafts a contextual answer using this mailbox&apos;s playbook, CRM record, and extracted questions.
                          </p>
                        </CardHeader>

                        <CardContent className="p-5 space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-700 block">
                              Custom Directive (Optional)
                            </label>
                            <Textarea
                              placeholder="e.g. 'Confirm their pickup is scheduled for tomorrow morning and attach the rate card.'"
                              value={customInstruction}
                              onChange={(e) => setCustomInstruction(e.target.value)}
                              className="text-xs border-slate-200 focus-visible:ring-[#095c7b] min-h-[72px]"
                            />
                          </div>

                          <Button
                            onClick={handleGenerateDraft}
                            disabled={draftLoading}
                            className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white font-medium text-xs h-9 gap-1.5"
                          >
                            {draftLoading ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Generating Reply Draft...
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" />
                                Generate Reply Draft
                              </>
                            )}
                          </Button>

                          {(draftSubject || draftBody) && (
                            <div className="space-y-3 bg-slate-50 p-4 border border-slate-200 rounded-lg">
                              <div className="flex justify-between items-center gap-2">
                                <span className="text-[11px] uppercase font-semibold text-slate-500">
                                  Suggested Reply
                                </span>
                                <div className="flex items-center gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleCopyDraft}
                                    className="h-7 text-xs border-slate-200 text-slate-700 gap-1"
                                  >
                                    {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                    {copied ? 'Copied' : 'Copy'}
                                  </Button>
                                  <Button
                                    size="sm"
                                    onClick={() => openReplyModal(true)}
                                    className="h-7 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1 whitespace-nowrap"
                                  >
                                    <CornerUpLeft className="h-3 w-3" />
                                    Use Draft in Reply
                                  </Button>
                                </div>
                              </div>
                              <Input value={draftSubject} readOnly className="bg-white text-xs border-slate-200 font-medium" />
                              <Textarea value={draftBody} readOnly className="bg-white text-xs border-slate-200 min-h-[150px]" />
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  )}
                </>
              ) : (
                <Card className="bg-white border-[#1A3D33]/10 shadow-sm rounded-xl p-16 text-center">
                  <Mail className="h-12 w-12 text-[#095c7b]/30 mx-auto mb-3" />
                  <h2 className="font-semibold text-sm text-[#1A3D33]">No Message Selected</h2>
                  <p className="text-xs max-w-xs mx-auto text-[#2A4E43] mt-1">
                    Select an email from the queue on the left to inspect AI triage, extracted questions, and reply options.
                  </p>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Compose / Reply Dialog */}
      <Dialog open={isComposeOpen} onOpenChange={setIsComposeOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto p-0 gap-0">
          <DialogHeader className="bg-[#095c7b] text-white p-4 rounded-t-lg">
            <DialogTitle className="text-sm font-semibold flex items-center gap-2 text-white">
              <Send className="h-4 w-4" />
              {replyToMessageId ? 'Reply from Shared Mailbox' : 'Compose New Email'}
            </DialogTitle>
            <DialogDescription className="text-xs text-white/80">
              Emails are dispatched directly via Microsoft 365 and saved to the shared mailbox&apos;s Sent Items.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSendEmail} className="p-5 space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">Send From Shared Mailbox *</label>
              <select
                value={composeFromMailboxId}
                onChange={(e) => setComposeFromMailboxId(e.target.value)}
                className="w-full text-xs border border-slate-200 bg-white h-9 px-2.5 rounded-md focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
              >
                {mailboxes.map((mb) => (
                  <option key={mb.id} value={mb.id}>
                    {mb.displayName || mb.email} ({mb.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">Link to Lead Contact (Optional)</label>
              <select
                value={composeToLeadId}
                onChange={(e) => setComposeToLeadId(e.target.value)}
                className="w-full text-xs border border-slate-200 bg-white h-9 px-2.5 rounded-md focus:outline-none focus:ring-1 focus:ring-[#095c7b]"
              >
                <option value="">-- Select Lead --</option>
                {leadsList.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.companyName || lead.firstName || 'Unnamed Lead'}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">Recipient Email Address *</label>
              <Input
                type="email"
                required
                placeholder="name@domain.com"
                value={composeToEmail}
                onChange={(e) => setComposeToEmail(e.target.value)}
                className="text-xs border-slate-200 h-9"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">Subject Line *</label>
              <Input
                required
                placeholder="Enter email subject..."
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                className="text-xs border-slate-200 h-9"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-md p-3">
                <Checkbox
                  id="composeNotifyOnOpenMailbox"
                  checked={composeNotifyOnOpen}
                  onCheckedChange={(checked) => setComposeNotifyOnOpen(!!checked)}
                />
                <label
                  htmlFor="composeNotifyOnOpenMailbox"
                  className="text-xs font-medium flex items-center gap-1.5 cursor-pointer text-slate-800"
                >
                  <Bell className="h-3.5 w-3.5 text-[#095c7b]" />
                  Notify me when recipient opens this email
                </label>
              </div>
              {composeNotifyOnOpen && <OpenTrackingTips className="mt-1" />}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 block">Message Body *</label>
              <Textarea
                required
                placeholder="Draft your email message details here..."
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                className="text-xs border-slate-200 min-h-[160px]"
              />
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex justify-between items-center">
                <label className="text-xs font-semibold text-slate-700 block">Attachments</label>
                <label className="text-xs font-semibold text-[#095c7b] cursor-pointer flex items-center gap-1">
                  {isUploadingAttachment ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
                  <span>{isUploadingAttachment ? 'Uploading...' : 'Attach File'}</span>
                  <input type="file" onChange={handleFileUpload} className="hidden" disabled={isUploadingAttachment} />
                </label>
              </div>
              {composeAttachments.length > 0 && (
                <div className="space-y-1 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  {composeAttachments.map((file, idx) => (
                    <div key={idx} className="flex justify-between items-center text-xs text-slate-700 py-0.5">
                      <span className="truncate max-w-[85%]">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => setComposeAttachments((prev) => prev.filter((a) => a.url !== file.url))}
                        className="text-slate-400 hover:text-red-500 p-0.5"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="outline" onClick={() => setIsComposeOpen(false)} className="text-xs h-9">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={sendLoading || isUploadingAttachment}
                className="text-xs bg-[#095c7b] hover:bg-[#07475f] text-white font-medium gap-1.5 h-9"
              >
                {sendLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {sendLoading ? 'Sending...' : 'Send Email'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Admin Manage Shared Mailboxes Dialog */}
      {canManage && (
        <Dialog open={isManageOpen} onOpenChange={setIsManageOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0 gap-0">
            <DialogHeader className="bg-[#095c7b] text-white p-4 rounded-t-lg">
              <DialogTitle className="text-sm font-semibold flex items-center gap-2 text-white">
                <Settings className="h-4 w-4" />
                Manage Shared Mailboxes &amp; User Assignments
              </DialogTitle>
              <DialogDescription className="text-xs text-white/80">
                Link @mailplus.com.au shared mailboxes, configure AI playbooks, and assign team members.
              </DialogDescription>
            </DialogHeader>

            <div className="p-5 space-y-6">
              {mailboxes.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                    Configured Shared Mailboxes
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {mailboxes.map((mb) => (
                      <div key={mb.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-800 flex flex-wrap items-center gap-2">
                            {mb.displayName} <span className="font-normal text-slate-500">({mb.email})</span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                mb.subscriptionStatus === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : mb.subscriptionStatus === 'error'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              Webhook: {mb.subscriptionStatus || 'none'}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Assigned Users: {mb.assignedUserIds?.length || 0}
                            {mb.department ? ` · Dept: ${mb.department}` : ''}
                          </div>
                          {mb.lastSyncError && (
                            <div className="text-[11px] text-rose-600 mt-0.5">{mb.lastSyncError}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button variant="outline" size="sm" onClick={() => openEditMailboxForm(mb)} className="h-7 text-xs">
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              handleMailboxSubAction(mb.id, mb.subscriptionStatus === 'active' ? 'renew' : 'subscribe')
                            }
                            className="h-7 text-xs text-[#095c7b] gap-1 whitespace-nowrap"
                          >
                            <Radio className="h-3 w-3" />
                            {mb.subscriptionStatus === 'active' ? 'Renew Sync' : 'Enable Sync'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleMailboxSubAction(mb.id, 'delete')}
                            className="h-7 text-xs text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveMailbox} className="space-y-4 border-t border-slate-200 pt-4">
                <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  {editingMailboxId ? 'Edit Shared Mailbox' : 'Add New Shared Mailbox'}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Shared Email *</label>
                    <Input
                      type="email"
                      required
                      placeholder="customerservice@mailplus.com.au"
                      value={mbEmail}
                      onChange={(e) => setMbEmail(e.target.value)}
                      className="text-xs h-9"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Display Name *</label>
                    <Input
                      required
                      placeholder="Customer Service"
                      value={mbDisplayName}
                      onChange={(e) => setMbDisplayName(e.target.value)}
                      className="text-xs h-9"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Department</label>
                    <Input
                      placeholder="e.g. Support, Sales, Accounts"
                      value={mbDepartment}
                      onChange={(e) => setMbDepartment(e.target.value)}
                      className="text-xs h-9"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    AI Playbook / Response Guidelines
                  </label>
                  <Textarea
                    placeholder="e.g. 'Answer parcel pickup, tracking, and account enquiries politely. Direct billing disputes to accounts@mailplus.com.au.'"
                    value={mbPlaybook}
                    onChange={(e) => setMbPlaybook(e.target.value)}
                    className="text-xs min-h-[70px]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Assign Users ({mbAssignedUserIds.length} selected)
                    </label>
                    <Input
                      placeholder="Search users..."
                      value={mbUserSearch}
                      onChange={(e) => setMbUserSearch(e.target.value)}
                      className="text-xs h-7 w-48"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 p-1">
                    {assignableUsers
                      .filter(
                        (u) =>
                          u.name.toLowerCase().includes(mbUserSearch.toLowerCase()) ||
                          u.email.toLowerCase().includes(mbUserSearch.toLowerCase())
                      )
                      .map((u) => {
                        const checked = mbAssignedUserIds.includes(u.uid);
                        return (
                          <label
                            key={u.uid}
                            className="flex items-center justify-between p-2 hover:bg-slate-50 cursor-pointer text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(val) => {
                                  setMbAssignedUserIds((prev) =>
                                    val ? [...prev, u.uid] : prev.filter((id) => id !== u.uid)
                                  );
                                }}
                              />
                              <span className="font-medium text-slate-800">{u.name}</span>
                              <span className="text-slate-400">({u.email})</span>
                            </div>
                            <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{u.role}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <Checkbox checked={mbIsActive} onCheckedChange={(v) => setMbIsActive(Boolean(v))} />
                    Mailbox Active
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <Checkbox checked={mbActivateSub} onCheckedChange={(v) => setMbActivateSub(Boolean(v))} />
                    Activate / Refresh Microsoft Graph Inbound Sync on Save
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  {editingMailboxId && (
                    <Button type="button" variant="outline" onClick={openCreateMailboxForm} className="text-xs h-9">
                      New Mailbox
                    </Button>
                  )}
                  <Button
                    type="submit"
                    disabled={mbSaving}
                    className="text-xs bg-[#095c7b] hover:bg-[#07475f] text-white font-medium h-9"
                  >
                    {mbSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                    {editingMailboxId ? 'Save Changes' : 'Create Shared Mailbox'}
                  </Button>
                </div>
              </form>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
