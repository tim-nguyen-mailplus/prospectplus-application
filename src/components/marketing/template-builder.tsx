'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, updateDoc, deleteDoc, getDoc } from 'firebase/firestore';
import { Loader2, Plus, Save, Trash2, FileText, Code, Type, Copy, ChevronDown, AlignLeft, HelpCircle, Image as ImageIcon, Sparkles, ChevronRight, TestTube, Send, Users, ShieldCheck, CheckCircle2, AlertTriangle, Smartphone, MousePointerClick, Monitor, Search, X, Folder, CalendarRange, Check } from 'lucide-react';
import { BrandProfile } from '@/lib/types';
import { Snippet } from '@/components/marketing/snippet-builder';
import { VisualIframeEditor } from '@/components/ui/visual-iframe-editor';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger
} from '@/components/ui/dialog';
import { invokeAiFlow } from '@/lib/ai-client';
import { useAuth } from '@/hooks/use-auth';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { FullScreenLoader } from '@/components/ui/loader';
import { authFetch } from '@/lib/auth-fetch';

interface Template {
  id?: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  createdByRole?: string;
  allowedEditRoles?: string[];
}

export function TemplateBuilder() {
  const { user, userProfile } = useAuth();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [journeys, setJourneys] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);

  const roleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isCsOrSuccessRole = roleNorm === 'customer service' || roleNorm === 'customer success';

  // Permissions states
  const [allowedEditRoles, setAllowedEditRoles] = useState<string[]>([]);
  const [permissionType, setPermissionType] = useState<'everyone' | 'restricted' | 'custom'>('everyone');

  const canEditTemplate = (template: Template | null) => {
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
      if (role === 'Sales Manager') {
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
  const [trackingOpen, setTrackingOpen] = useState(false);

  // Editor states
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const [editorMode, setEditorMode] = useState<'visual' | 'code'>('visual');
  const [previewSize, setPreviewSize] = useState<'desktop' | 'mobile'>('desktop');
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  // Test email states
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  // Tracked CTA Action Button Modal state
  const [isButtonModalOpen, setIsButtonModalOpen] = useState(false);
  const [customBtnText, setCustomBtnText] = useState('Review & Confirm Your Details');
  const [customBtnUrl, setCustomBtnUrl] = useState('{{franchisee_contact_update_link}}');
  const [customBtnColor, setCustomBtnColor] = useState('#095c7b');



  const handleSendTestEmail = async () => {
    if (!testRecipientEmail || !testRecipientEmail.includes('@')) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please enter a valid recipient email address.'
      });
      return;
    }
    if (!subject || !body) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Template subject and body content are required.'
      });
      return;
    }

    setSendingTest(true);
    try {
      // Note: Franchisee leave register and contact links ({{franchisee_leave_register_link}}, etc.)
      // are tokenized server-side in /api/campaigns/send-custom-email with a unique encrypted token for testRecipientEmail.
      const processedHtml = body
        .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, testRecipientEmail);

      const linkedCampaign = campaigns.find(
        (c: any) =>
          (selectedCampaignId !== 'all' && selectedCampaignId !== 'unlinked' && c.id === selectedCampaignId) ||
          (selectedTemplate?.id && (c.templateId === selectedTemplate.id || c.emailTemplateIds?.includes(selectedTemplate.id)))
      );
      const campaignSenderEmail = (linkedCampaign?.senderEmail || linkedCampaign?.replyToEmail || '').trim();
      const campaignSenderName = (linkedCampaign?.senderName || '').trim();
      const customFrom = campaignSenderEmail
        ? (campaignSenderName ? `${campaignSenderName} <${campaignSenderEmail}>` : campaignSenderEmail)
        : undefined;

      const res = await authFetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: testRecipientEmail,
          subject: subject,
          html: processedHtml,
          customFrom,
          authorName: campaignSenderName || undefined,
          isTemplate: true
        })
      });
      const result = await res.json();
      if (result.success) {
        toast({
          title: 'Test Email Dispatched',
          description: `Sent test email to ${testRecipientEmail}`
        });
        setIsTestModalOpen(false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Dispatch Failed',
          description: result.message || 'Failed to send test email.'
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Unexpected error sending test email.'
      });
    } finally {
      setSendingTest(false);
    }
  };

  // AI generation states
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiTargetICP, setAiTargetICP] = useState('');
  const [aiAdditionalContext, setAiAdditionalContext] = useState('');

  const handleGenerateAI = async () => {
    if (!aiTargetICP) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please specify a target audience / ICP.'
      });
      return;
    }

    setIsGenerating(true);
    try {
      const performanceHistory = brandProfile?.marketingBrainContext?.learnedBehaviorModifiers || 'Use B2B best practices.';

      const result = await invokeAiFlow('generateMarketingAsset', {
        assetType: 'email',
        targetICP: aiTargetICP,
        performanceHistory,
        additionalContext: aiAdditionalContext
      });

      if (result) {
        setSelectedTemplate(null);
        setName(`AI: ${aiTargetICP} Outreach`);
        setSubject(result.subject || 'Generated Outbound Campaign');
        setBody(result.body);
        setAiDialogOpen(false);
        setAiTargetICP('');
        setAiAdditionalContext('');
        toast({
          title: 'Template Generated',
          description: 'AI has generated a brand-aligned email draft.'
        });
      }
    } catch (error: any) {
      console.error('AI generation error:', error);
      toast({
        variant: 'destructive',
        title: 'Generation Failed',
        description: error.message || 'AI engine was unable to draft the email.'
      });
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      await Promise.all([fetchBrandProfile(), fetchTemplates(), fetchSnippets(), fetchJourneys(), fetchCampaigns()]);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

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

  const fetchJourneys = async () => {
    try {
      const snap = await getDocs(collection(firestore, 'Journeys'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setJourneys(list);
    } catch (error) {
      console.error('Error fetching journeys:', error);
    }
  };

  const fetchBrandProfile = async () => {
    try {
      const docRef = doc(firestore, 'brandProfiles', 'default_company');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setBrandProfile(docSnap.data() as BrandProfile);
      }
    } catch (error) {
      console.error('Error fetching brand profile:', error);
    }
  };

  const fetchTemplates = async () => {
    try {
      const snap = await getDocs(collection(firestore, 'marketing_templates'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Template[];
      setTemplates(list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
    } catch (error) {
      console.error('Error fetching templates:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to fetch templates.'
      });
    }
  };

  const fetchSnippets = async () => {
    try {
      const snap = await getDocs(collection(firestore, 'marketing_snippets'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Snippet[];
      setSnippets(list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
    } catch (error) {
      console.error('Error fetching snippets:', error);
    }
  };

  const handleSelectTemplate = (template: Template) => {
    setSelectedTemplate(template);
    setName(template.name);
    setSubject(template.subject);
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
    setSubject('');
    setBody(`<h2>Hello {{Contact.Name}}!</h2>\n\n<p>We noticed that <strong>{{Company.Name}}</strong> has been growing rapidly, and we would love to partner with you to streamline your shipping needs.</p>\n\n<p>Let's schedule a call this week. I will be your dedicated contact.</p>\n\n<p>Best regards,<br>{{SalesRep.Name}}</p>`);
    if (isCsOrSuccessRole) {
      setAllowedEditRoles([]);
      setPermissionType('restricted');
    } else {
      setAllowedEditRoles(['everyone']);
      setPermissionType('everyone');
    }
  };

  const insertContent = (htmlContent: string) => {
    if (editorMode === 'visual') {
      if ((window as any).__iframeEditorInsert) {
        (window as any).__iframeEditorInsert(htmlContent);
      }
      return;
    }

    const textarea = bodyTextareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;

    const newValue = value.substring(0, start) + htmlContent + value.substring(end);
    setBody(newValue);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + htmlContent.length, start + htmlContent.length);
    }, 0);
  };

  const insertSubjectPlaceholder = (placeholder: string) => {
    const input = subjectInputRef.current;
    if (!input) return;

    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    const value = input.value;

    const newValue = value.substring(0, start) + placeholder + value.substring(end);
    setSubject(newValue);

    setTimeout(() => {
      input.focus();
      input.setSelectionRange(start + placeholder.length, start + placeholder.length);
    }, 0);
  };

  // Insert Tracked Action Button (CTA)
  const handleInsertCustomButton = (text: string, url: string, color: string = '#095c7b') => {
    const cleanText = text.trim() || 'Review & Confirm Your Details';
    const cleanUrl = url.trim() || '{{franchisee_contact_update_link}}';
    const buttonHtml = `
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 24px 0;">
  <tr>
    <td align="center">
      <a href="${cleanUrl}" target="_blank" data-btn-label="${cleanText.replace(/"/g, '&quot;')}" style="display: inline-block; background-color: ${color}; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25); font-family: 'Inter', system-ui, -apple-system, sans-serif;">
        ${cleanText}
      </a>
    </td>
  </tr>
</table>
`;
    insertContent(buttonHtml);
    toast({
      title: 'Action Button Inserted',
      description: `Tracked button "[${cleanText}]" added to template. Opens & clicks will appear in Real-Time Analytics.`
    });
    setIsButtonModalOpen(false);
  };

  // Insert Franchisee Contact Update Button (CTA)
  const handleInsertFranchiseeButton = () => {
    handleInsertCustomButton('Review & Confirm Your Details', '{{franchisee_contact_update_link}}', '#095c7b');
  };

  // Insert Franchisee Leave Register Button (CTA)
  const handleInsertLeaveRegisterButton = () => {
    handleInsertCustomButton('Register Your Planned Time Off', '{{franchisee_leave_register_link}}', '#095c7b');
  };

  // Insert Franchisee No Leave Button (CTA)
  const handleInsertNoLeaveButton = () => {
    handleInsertCustomButton('No — I Am Not Taking Leave', '{{franchisee_no_leave_link}}', '#334155');
  };

  // Load official Franchisee Leave & Holiday Coverage Notice template
  const handleLoadFranchiseeLeaveTemplate = () => {
    setSelectedTemplate(null);
    setName('Franchisee Leave & Relief Coverage Register');
    setSubject('Action Required: Register Your Planned Leave & Relief Driver Coverage | MailPlus');
    setBody(
      `<h2 style="color: #095c7b; margin-top: 0; font-size: 22px;">Register Your Planned Time Off &amp; Territory Coverage</h2>

<p style="font-size: 15px;">Hello <strong>{{Franchisee.MainContact}}</strong>,</p>

<p style="font-size: 14px; line-height: 1.6;">To ensure uninterrupted pickup and delivery operations across <strong>{{Franchisee.Name}}</strong>, please let Head Office know if you have any upcoming holidays or planned time off in the <strong>MailPlus Franchisee Leave Register</strong>.</p>

<p style="font-size: 14px; line-height: 1.6;">Please select your response below to either register your planned leave and relief driver coverage, or confirm that you are <strong>not going on leave</strong> and will be working as normal:</p>

<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 26px 0 22px;">
  <tr>
    <td align="center" style="padding-bottom: 12px;">
      <a href="{{franchisee_leave_register_link}}" target="_blank" data-btn-label="Register Your Planned Time Off" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25); font-family: 'Inter', system-ui, -apple-system, sans-serif; min-width: 260px; text-align: center;">
        &#10003; Yes &mdash; Register Planned Time Off
      </a>
    </td>
  </tr>
  <tr>
    <td align="center">
      <a href="{{franchisee_no_leave_link}}" target="_blank" data-btn-label="No Planned Leave" style="display: inline-block; background-color: #ffffff; color: #334155; text-decoration: none; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 6px; border: 2px solid #cbd5e1; font-family: 'Inter', system-ui, -apple-system, sans-serif; min-width: 260px; text-align: center;">
        &#10005; No &mdash; I Am Not Taking Leave
      </a>
    </td>
  </tr>
</table>

<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 24px; background-color: #f8fafc; border-radius: 8px; padding: 16px; border: 1px solid #e2e8f0;">
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5;"><strong>If taking leave:</strong> Click &ldquo;Yes&rdquo; to provide your Start &amp; End Dates, covering driver details, and whether your customers have been informed.</td>
  </tr>
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;"><strong>If working as normal:</strong> Click &ldquo;No&rdquo; to instantly record that you are not going on leave so Operations and Dispatch know your territory is fully operational.</td>
  </tr>
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;">Your link is uniquely personalized to <strong>{{Franchisee.Name}}</strong>.</td>
  </tr>
</table>

<div style="border-top: 1px solid #edf2f7; padding-top: 20px; margin-top: 24px; font-size: 13px; color: #718096;">
  <p style="margin: 0;">Kind regards,</p>
  <p style="margin: 4px 0 0 0; font-weight: 700; color: #2d3748;">MailPlus Operations &amp; Customer Service</p>
  <p style="margin: 2px 0 0 0; color: #718096;">operations@mailplus.com.au</p>
</div>`
    );
    setAllowedEditRoles(['everyone']);
    setPermissionType('everyone');
    toast({
      title: 'Template Loaded',
      description: 'Loaded Franchisee Leave & Relief Coverage Register email template with Yes/No action buttons.',
    });
  };

  // Load official Franchisee 2FA and Contact Update notice template
  const handleLoadFranchisee2FATemplate = () => {
    setSelectedTemplate(null);
    setName('Franchisee 2FA & Contact Verification');
    setSubject('Action Required: Confirm Your Contact & 2FA Details | MailPlus');
    setBody(
      `<h2 style="color: #095c7b; margin-top: 0; font-size: 22px;">Confirm Your Contact & Two-Factor Authentication Details</h2>

<p style="font-size: 15px;">Hello <strong>{{Franchisee.MainContact}}</strong>,</p>

<p style="font-size: 14px; line-height: 1.6;">As part of our commitment to platform security and safeguarding your franchise business in <strong>Prospect+</strong>, Two-Factor Authentication (2FA) is being introduced for all franchisee logins.</p>

<p style="font-size: 14px; line-height: 1.6;">Please click the button below to confirm or update your <strong>registered mobile number</strong> (used for SMS verification codes) and your <strong>personal backup email</strong>:</p>

<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 24px 0;">
  <tr>
    <td align="center">
      <a href="{{franchisee_contact_update_link}}" target="_blank" data-btn-label="Review &amp; Confirm Your Details" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25); font-family: 'Inter', system-ui, -apple-system, sans-serif;">
        Review &amp; Confirm Your Details
      </a>
    </td>
  </tr>
</table>

<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 24px; background-color: #f8fafc; border-radius: 8px; padding: 16px; border: 1px solid #e2e8f0;">
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5;">Your link is prefilled with your active account details for <strong>{{Franchisee.Name}}</strong>.</td>
  </tr>
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;">When signing in, you will be able to choose between <strong>SMS codes</strong> or <strong>Google Authenticator</strong>.</td>
  </tr>
  <tr>
    <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">&#9656;</td>
    <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;">This link is unique to your login account and will remain active for 14 days.</td>
  </tr>
</table>

<div style="border-top: 1px solid #edf2f7; padding-top: 20px; margin-top: 24px; font-size: 13px; color: #718096;">
  <p style="margin: 0;">Kind regards,</p>
  <p style="margin: 4px 0 0 0; font-weight: 700; color: #2d3748;">MailPlus National Operations & IT</p>
  <p style="margin: 2px 0 0 0; color: #718096;">mailplusit@mailplus.com.au</p>
</div>`
    );
    setAllowedEditRoles(['everyone']);
    setPermissionType('everyone');
    toast({
      title: 'Template Loaded',
      description: 'Loaded official Franchisee 2FA & Contact Verification template.',
    });
  };


  const handleSave = async () => {
    if (!name || !subject || !body) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Template name, subject, and body content are required.'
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
        subject,
        body,
        updatedAt: now,
        allowedEditRoles: rolesToSave
      };

      if (selectedTemplate?.id) {
        const ref = doc(firestore, 'marketing_templates', selectedTemplate.id);
        await updateDoc(ref, data);
        toast({ title: 'Success', description: 'Template updated successfully.' });
      } else {
        data.createdBy = user?.uid || '';
        data.createdByRole = userProfile?.activeRole || '';
        const docRef = await addDoc(collection(firestore, 'marketing_templates'), {
          ...data,
          createdAt: now
        });
        setSelectedTemplate({ id: docRef.id, ...data, createdAt: now });
        toast({ title: 'Success', description: 'Template created successfully.' });
      }
      fetchTemplates();
    } catch (error) {
      console.error('Error saving template:', error);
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

    if (!confirm('Are you sure you want to delete this template?')) return;

    try {
      await deleteDoc(doc(firestore, 'marketing_templates', id));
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

  const handleDuplicate = async (template: Template, e: React.MouseEvent) => {
    e.stopPropagation();

    setSaving(true);
    const now = new Date().toISOString();
    try {
      const data = {
        name: `${template.name} (Copy)`,
        subject: template.subject,
        body: template.body,
        updatedAt: now,
        createdBy: user?.uid || '',
        createdByRole: userProfile?.activeRole || '',
        allowedEditRoles: isCsOrSuccessRole ? [] : (template.allowedEditRoles || [])
      };

      await addDoc(collection(firestore, 'marketing_templates'), {
        ...data,
        createdAt: now
      });
      toast({ title: 'Success', description: 'Template duplicated successfully.' });
      fetchTemplates();
    } catch (error) {
      console.error('Error duplicating template:', error);
      toast({
        variant: 'destructive',
        title: 'Duplicate Failed'
      });
    } finally {
      setSaving(false);
    }
  };

  // Styling properties derived from brand Profile
  const primaryColor = brandProfile?.designTokens?.primaryColor || '#095C7B';
  const fontFamily = brandProfile?.designTokens?.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const logoUrl = brandProfile?.designTokens?.logoUrl;

  const banners = snippets.filter(s => s.type === 'banner');
  const footers = snippets.filter(s => s.type === 'footer');

  // Filter templates
  const filteredTemplates = templates.filter(t => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const nameMatch = t.name?.toLowerCase().includes(q);
      const subjectMatch = t.subject?.toLowerCase().includes(q);
      const bodyMatch = t.body?.toLowerCase().includes(q);
      if (!nameMatch && !subjectMatch && !bodyMatch) return false;
    }

    if (selectedCampaignId && selectedCampaignId !== 'all') {
      const camp = campaigns.find(c => c.id === selectedCampaignId);
      if (camp) {
        const isDirect = camp.templateId === t.id;
        const isLinked = camp.emailTemplateIds?.includes(t.id);
        if (!isDirect && !isLinked) return false;
      } else {
        return false;
      }
    }

    return true;
  });

  if (loading) {
    return <FullScreenLoader mode="fullscreen" message="Loading email templates..." />;
  }

  const totalJourneyActionNodes = journeys.reduce(
    (sum, j) => sum + (j.nodes?.filter((n: any) => n.type === 'action_button')?.length || 0),
    0
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)] gap-5 lg:h-[calc(100vh-210px)] min-h-[720px]">
      {/* Templates Sidebar */}
      <Card className="flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-4 py-3.5 bg-white shrink-0 space-y-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <CardTitle className="text-sm font-semibold text-slate-900 whitespace-nowrap">Email Templates</CardTitle>
                  <span className="text-[10px] font-bold tabular-nums bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full shrink-0">
                    {templates.length}
                  </span>
                </div>
                <CardDescription className="text-[11px] text-slate-500 truncate">Select or create layout drafts</CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 gap-1 px-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI
                  </Button>
                </DialogTrigger>
              <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl sm:rounded-2xl">
                <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-[#095c7b] flex items-center justify-center text-white shrink-0">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <DialogTitle className="text-base font-semibold text-white">
                        Generate Brand-Aligned Email
                      </DialogTitle>
                      <DialogDescription className="text-xs text-slate-300 mt-0.5">
                        AI will draft an Outlook-ready email layout matching your Brand Bot guidelines.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
                <div className="space-y-4 px-6 py-5 bg-white">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">Target Audience / ICP</label>
                    <Input
                      placeholder="e.g. Small business logistics managers"
                      value={aiTargetICP}
                      onChange={(e) => setAiTargetICP(e.target.value)}
                      className="bg-slate-50 focus-visible:bg-white text-xs h-9"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">Additional Context / CTA / Objective</label>
                    <Textarea
                      placeholder="e.g. Focus on offering our 14-day free trial. Encourage booking a quick call."
                      value={aiAdditionalContext}
                      onChange={(e) => setAiAdditionalContext(e.target.value)}
                      rows={4}
                      className="bg-slate-50 focus-visible:bg-white text-xs"
                    />
                  </div>
                </div>
                <DialogFooter className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setAiDialogOpen(false)} disabled={isGenerating} className="h-8 text-xs cursor-pointer">
                    Cancel
                  </Button>
                  <Button onClick={handleGenerateAI} disabled={isGenerating} size="sm" className="h-8 text-xs gap-1.5 bg-[#095c7b] text-white hover:bg-[#074b64] cursor-pointer">
                    {isGenerating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Generate Copy
                      </>
                    )}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-8 bg-[#095c7b] hover:bg-[#074b64] text-white gap-1 px-2.5 text-xs font-semibold cursor-pointer shadow-xs whitespace-nowrap">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New <ChevronDown className="h-3 w-3" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={handleNewTemplate} className="text-xs cursor-pointer">
                  <FileText className="h-3.5 w-3.5 mr-2 text-slate-500" aria-hidden="true" /> Blank Template
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleLoadFranchisee2FATemplate} className="text-xs cursor-pointer">
                  <ShieldCheck className="h-3.5 w-3.5 mr-2 text-[#095c7b]" aria-hidden="true" /> Franchisee 2FA &amp; Contact Notice
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleLoadFranchiseeLeaveTemplate} className="text-xs cursor-pointer">
                  <CalendarRange className="h-3.5 w-3.5 mr-2 text-[#095c7b]" aria-hidden="true" /> Franchisee Leave Register Notice
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            </div>
          </div>
        </CardHeader>

        {/* Search & Filter bar */}
        <div className="p-3 border-b border-slate-100 bg-slate-50/60 space-y-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" aria-hidden="true" />
            <Input
              placeholder="Search templates by name or subject..."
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
          <SearchableSelect
            value={selectedCampaignId}
            onValueChange={setSelectedCampaignId}
            placeholder="All Campaigns"
            searchPlaceholder="Search campaigns..."
            triggerClassName="h-8 text-xs bg-white border-slate-200/90"
            options={[
              { value: 'all', label: 'All Campaigns' },
              ...campaigns.map(c => ({ value: c.id, label: c.name || 'Unnamed Campaign' })),
            ]}
          />
        </div>

        <CardContent className="flex-1 p-0 overflow-y-auto">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : filteredTemplates.length === 0 ? (
            <div className="flex flex-col h-60 items-center justify-center p-6 text-center text-muted-foreground gap-3">
              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center">
                <FileText className="h-5 w-5 text-slate-400" aria-hidden="true" />
              </div>
              <div>
                <span className="text-xs font-semibold text-slate-700 block">No templates match criteria</span>
                <span className="text-[11px] text-slate-500 mt-0.5 block">Try clearing your search or create a new draft.</span>
              </div>
              {templates.length === 0 && (
                <Button
                  onClick={() => setAiDialogOpen(true)}
                  variant="outline"
                  size="sm"
                  className="mt-1 gap-1.5 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 text-xs cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Draft with Brand Bot AI
                </Button>
              )}
            </div>
          ) : (
            (() => {
              const groupedData: { campaignId: string; campaignName: string; templates: Template[] }[] = [];

              campaigns.forEach(camp => {
                const campaignTemplates = filteredTemplates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id));
                if (campaignTemplates.length > 0) {
                  groupedData.push({
                    campaignId: camp.id,
                    campaignName: camp.name || 'Unnamed Campaign',
                    templates: campaignTemplates
                  });
                }
              });

              const linkedTemplateIds = new Set([
                ...campaigns.map(c => c.templateId),
                ...campaigns.flatMap(c => c.emailTemplateIds || [])
              ]);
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
                                  className={`group px-3.5 py-3 cursor-pointer transition-all flex items-start justify-between gap-2 ${isSelected
                                    ? 'bg-[#095c7b]/[0.07] ring-1 ring-inset ring-[#095c7b]/20'
                                    : 'hover:bg-slate-50/80'
                                    }`}
                                >
                                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-[#095c7b] shrink-0" aria-hidden="true" />}
                                      <span className={`text-xs break-words whitespace-normal leading-snug ${isSelected ? 'font-bold text-[#095c7b]' : 'font-semibold text-slate-800'}`}>
                                        {t.name}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-slate-500 break-words whitespace-normal line-clamp-1">
                                      {t.subject || '(No subject)'}
                                    </span>
                                    <span className="text-[10px] text-slate-400 mt-0.5">
                                      Updated {new Date(t.updatedAt).toLocaleDateString()}
                                    </span>
                                  </div>
                                  <div className={`flex items-center gap-0.5 shrink-0 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-60 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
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

        {/* Collapsible Live Tracking & Journey Tags Footer */}
        <div className="border-t border-slate-200/80 bg-slate-50/80 shrink-0">
          <button
            type="button"
            onClick={() => setTrackingOpen(prev => !prev)}
            aria-expanded={trackingOpen}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold text-slate-700 truncate">
                Live Tracking &amp; Journey Tags
              </span>
              {totalJourneyActionNodes > 0 && (
                <span className="text-[10px] font-bold tabular-nums bg-white border border-slate-200 text-slate-600 px-1.5 py-0.2 rounded-full shrink-0">
                  {totalJourneyActionNodes}
                </span>
              )}
            </div>
            <ChevronDown className={`h-3.5 w-3.5 text-slate-500 shrink-0 transition-transform duration-150 ${trackingOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>

          {trackingOpen && (
            <div className="px-3.5 pb-3 pt-1 text-[11px] space-y-2 overflow-y-auto max-h-[200px] border-t border-slate-200/60 bg-slate-50/40">
              <div className="bg-emerald-50/90 border border-emerald-200/80 text-emerald-900 p-2.5 rounded-lg text-[10px] flex items-start gap-1.5 leading-relaxed">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Real-Time Tracking Enabled:</strong> Buttons inserted into templates automatically record opens and clicks in <strong>Real-Time Analytics</strong>.
                </span>
              </div>
              <p className="text-slate-500 leading-normal text-[10px]">
                To stop nurture sequences upon click, insert these dynamic action links:
              </p>
              {journeys.length === 0 ? (
                <span className="text-muted-foreground italic block text-[10px]">No nurture campaigns built yet.</span>
              ) : (
                <div className="space-y-1.5">
                  {journeys.map(j => {
                    const actionNodes = j.nodes?.filter((n: any) => n.type === 'action_button') || [];
                    if (actionNodes.length === 0) return null;
                    return (
                      <div key={j.id} className="border-b border-slate-100 pb-1.5 last:border-0 last:pb-0">
                        <span className="font-semibold text-slate-700 block truncate text-[10px]" title={j.name}>{j.name}</span>
                        {actionNodes.map((node: any) => {
                          const tag = `{{Journey.${node.id}}}`;
                          const rules: string[] = [];
                          if (node.config?.targetBucket) rules.push(`Move to ${node.config.targetBucket}`);
                          if (node.config?.targetUser) rules.push(`Assign to ${node.config.targetUser}`);
                          return (
                            <div key={node.id} className="mt-1 flex items-center justify-between gap-1.5 bg-white p-1.5 rounded-md border border-slate-200/80 shadow-2xs">
                              <div className="min-w-0 flex-1">
                                <span className="font-mono text-[9px] text-[#095c7b] font-bold block truncate" title={tag}>{tag}</span>
                                <span className="text-[9px] text-slate-500 block truncate" title={rules.join(', ')}>{rules.join(', ') || 'Stop Campaign'}</span>
                              </div>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 shrink-0 text-slate-400 hover:text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer"
                                onClick={() => {
                                  insertContent(tag);
                                  toast({ title: 'Tag inserted into editor.' });
                                }}
                                title="Insert tag"
                                aria-label={`Insert ${tag}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Editor & Previewer Combined */}
      <Card className="flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden min-w-0">
        <CardHeader className="border-b border-slate-100 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            <CardTitle className="text-base font-semibold text-slate-900 truncate">
              {selectedTemplate?.id ? (name || 'Untitled Template') : (name || 'New Custom Email Template')}
            </CardTitle>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${selectedTemplate?.id
              ? 'bg-[#095c7b]/10 text-[#095c7b]'
              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
              }`}>
              {selectedTemplate?.id ? 'Saved' : 'New Draft'}
            </span>
            {!isEditable && (
              <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full shrink-0">
                Read-Only
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2 items-center shrink-0">
            <div className="flex border border-slate-200/80 rounded-lg overflow-hidden bg-slate-100/80 p-0.5 gap-0.5">
              <Button
                size="sm"
                variant={previewSize === 'desktop' ? 'default' : 'ghost'}
                onClick={() => setPreviewSize('desktop')}
                className={`h-7 text-xs px-2.5 gap-1.5 rounded-md cursor-pointer ${previewSize === 'desktop' ? 'bg-white text-slate-900 shadow-2xs hover:bg-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                Desktop
              </Button>
              <Button
                size="sm"
                variant={previewSize === 'mobile' ? 'default' : 'ghost'}
                onClick={() => setPreviewSize('mobile')}
                className={`h-7 text-xs px-2.5 gap-1.5 rounded-md cursor-pointer ${previewSize === 'mobile' ? 'bg-white text-slate-900 shadow-2xs hover:bg-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                Mobile
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => setIsTestModalOpen(true)}
              className="h-8 text-xs border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer"
            >
              <TestTube className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
              Send Test Email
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
          <div className="px-4 py-3.5 border-b border-slate-200/80 bg-white shrink-0 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <div className="h-5 flex items-center">
                <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Template Name</label>
              </div>
              <Input
                placeholder="e.g. Outbound Lead Warm Blast"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 text-xs bg-slate-50/70 focus-visible:bg-white border-slate-200/90 transition-colors"
                disabled={!isEditable}
              />
            </div>

            <div className="space-y-1.5">
              <div className="h-5 flex justify-between items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Subject Line</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      disabled={!isEditable}
                    >
                      + Add Placeholder
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Contact.Name}}')}>Contact Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Company.Name}}')}>Company Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Prospect.ProspectPlusID}}')}>Prospect+ ID</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{SalesRep.Name}}')}>Sales Rep Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Franchisee.Name}}')}>Franchisee Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Franchisee.MainContact}}')}>Franchisee Contact Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Franchisee.Email}}')}>Franchisee Email</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Franchisee.Mobile}}')}>Franchisee Mobile</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{franchisee_contact_update_link}}')}>Franchisee Contact Update Link</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{AccountManager.Name}}')}>AM Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{CurrentUser.Name}}')}>Logged-In User Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{CurrentUser.TelephonyNumber}}')}>Logged-In User Telephony Number (Auto-switches)</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{CurrentUser.AirCallNumber}}')}>Logged-In User AirCall Number (Auto-switches)</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{FuelSurcharge.Rate}}')}>Current Fuel Surcharge Rate</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Lead.City}}')}>Lead City</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Schedule.ServiceDate}}')}>Scheduled Service Date</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Contact.LocalMilePlusAuthLink}}')}>LocalMile Plus Link</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Lead.LocalMileActivationLink}}')}>LocalMile Activation Link</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Lead.LocalMileSecurityCode}}')}>LocalMile Security Code</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Receiver.Name}}')}>Receiver Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Receiver.CompanyName}}')}>Receiver Company Name</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Receiver.FullAddress}}')}>Receiver Full Address</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Ticket.Number}}')}>Ticket Number</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Tracking.ID}}')}>Tracking ID</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Packages.Code}}')}>Package Code</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => insertSubjectPlaceholder('{{Packages.ConnoteNumber}}')}>Connote Number</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <Input
                ref={subjectInputRef}
                placeholder="e.g. Streamline Your Shipping Logistics | MailPlus"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="h-9 text-xs bg-slate-50/70 focus-visible:bg-white border-slate-200/90 transition-colors"
                disabled={!isEditable}
              />
            </div>

            <div className="space-y-1.5">
              <div className="h-5 flex items-center">
                <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Who Can Edit</label>
              </div>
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
          </div>

          {/* Editor Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/90 shrink-0 flex justify-between items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="flex border border-slate-200/80 rounded-lg overflow-hidden bg-white p-0.5 gap-0.5 shadow-2xs">
                <Button
                  size="sm"
                  variant={editorMode === 'visual' ? 'default' : 'ghost'}
                  onClick={() => setEditorMode('visual')}
                  className={`h-7 text-xs px-3 rounded-md gap-1.5 cursor-pointer ${editorMode === 'visual' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  <Type className="h-3 w-3" aria-hidden="true" /> Visual Editor
                </Button>
                <Button
                  size="sm"
                  variant={editorMode === 'code' ? 'default' : 'ghost'}
                  onClick={() => setEditorMode('code')}
                  className={`h-7 text-xs px-3 rounded-md gap-1.5 cursor-pointer ${editorMode === 'code' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  <Code className="h-3 w-3" aria-hidden="true" /> HTML Source
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Insert Tracked CTA Action Button */}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsButtonModalOpen(true)}
                className="h-8 text-xs px-3 border-[#095c7b]/30 text-[#095c7b] bg-white hover:bg-[#095c7b]/5 gap-1.5 font-semibold cursor-pointer shadow-2xs"
                disabled={!isEditable}
                title="Insert customizable tracked CTA action button with real-time click tracking"
              >
                <MousePointerClick className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                Action Button
              </Button>

              {/* Franchisee Quick Action Buttons */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs px-2.5 bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50 gap-1 cursor-pointer"
                    disabled={!isEditable}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                    Franchisee CTAs
                    <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">
                    Franchisee Portal Buttons
                  </DropdownMenuLabel>
                  <DropdownMenuItem onClick={handleInsertLeaveRegisterButton} className="text-xs cursor-pointer">
                    <CalendarRange className="h-3.5 w-3.5 mr-2 text-[#095c7b]" aria-hidden="true" />
                    + Leave Register Button (Yes)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleInsertNoLeaveButton} className="text-xs cursor-pointer">
                    <Check className="h-3.5 w-3.5 mr-2 text-slate-600" aria-hidden="true" />
                    + No Leave Button (No)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleInsertFranchiseeButton} className="text-xs cursor-pointer">
                    <ShieldCheck className="h-3.5 w-3.5 mr-2 text-[#095c7b]" aria-hidden="true" />
                    + Contact Update Button
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Placeholders */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs px-3 bg-white cursor-pointer" disabled={!isEditable}>
                    Placeholders <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto w-64">
                  <DropdownMenuLabel className="text-[10px] text-[#095c7b] uppercase font-bold tracking-wider">Franchisee Links &amp; Portal</DropdownMenuLabel>
                  <DropdownMenuItem onClick={handleInsertLeaveRegisterButton}>
                    <CalendarRange className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" /> + Leave Register Button (Yes)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleInsertNoLeaveButton}>
                    <Check className="h-3.5 w-3.5 mr-1.5 text-slate-600" /> + No Leave Button (No)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{franchisee_leave_register_link}}')}>
                    + Franchisee Leave Register Link URL
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{franchisee_no_leave_link}}')}>
                    + Franchisee No Leave Link URL
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleInsertFranchiseeButton}>
                    <ShieldCheck className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" /> + Franchisee Update Button (CTA)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{franchisee_contact_update_link}}')}>
                    + Franchisee Update Link URL
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Name}}')}>+ Franchisee Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.MainContact}}')}>+ Franchisee Contact Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Email}}')}>+ Franchisee Email</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Franchisee.Mobile}}')}>+ Franchisee Mobile</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Prospect &amp; Contacts</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => insertContent('{{Contact.Name}}')}>+ Contact Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Company.Name}}')}>+ Company Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Prospect.ProspectPlusID}}')}>+ Prospect+ ID</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{SalesRep.Name}}')}>+ Sales Rep Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Name}}')}>+ AM Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.TelcodeNumber}}')}>+ AM Telcode Number</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Mobile}}')}>+ AM Mobile</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{AccountManager.Calendly}}')}>+ AM Calendly</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.Name}}')}>+ Logged-In User Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.TelcodeNumber}}')}>+ Logged-In User Telcode Number</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.TelephonyNumber}}')}>+ Logged-In User Telephony Number (Auto-switches)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{CurrentUser.AirCallNumber}}')}>+ Logged-In User AirCall Number (Auto-switches)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{FuelSurcharge.Rate}}')}>+ Current Fuel Surcharge Rate</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.ContactBookingLink}}')}>+ Contact Booking Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.GeneralBookingLink}}')}>+ General Booking Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.City}}')}>+ Lead City</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Trials.Remaining}}')}>+ Trials Remaining</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.SCFLink}}')}>+ Public SCF Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.StandingOrderFormLink}}')}>+ Standing Order Form Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileRegistrationLink}}')}>+ LocalMile Registration Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileActivationLink}}')}>+ LocalMile Activation Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Contact.LocalMilePlusAuthLink}}')}>+ LocalMile Plus Link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Lead.LocalMileSecurityCode}}')}>+ LocalMile Security Code</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{acceptUrl}}')}>+ Accept URL (SCF Link)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Schedule.ServiceDate}}')}>+ Scheduled Service Date</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => insertContent('{{Receiver.Name}}')}>+ Receiver Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Receiver.CompanyName}}')}>+ Receiver Company Name</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Receiver.FullAddress}}')}>+ Receiver Full Address</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Ticket.Number}}')}>+ Ticket Number</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Tracking.ID}}')}>+ Tracking ID</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Packages.Code}}')}>+ Package Code</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertContent('{{Packages.ConnoteNumber}}')}>+ Connote Number</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => insertContent('{{unsubscribe_link}}')}>+ Unsubscribe Link URL</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Snippets / Banners & Footers */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs px-3 bg-white cursor-pointer" disabled={!isEditable}>
                    Insert Snippet <ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {banners.length > 0 && (
                    <>
                      <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground"><ImageIcon className="h-3 w-3" /> Banners</DropdownMenuLabel>
                      {banners.map(b => (
                        <DropdownMenuItem key={b.id} onClick={() => insertContent(b.content)}>
                          {b.name}
                        </DropdownMenuItem>
                      ))}
                      {footers.length > 0 && <DropdownMenuSeparator />}
                    </>
                  )}
                  {footers.length > 0 && (
                    <>
                      <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground"><AlignLeft className="h-3 w-3" /> Footers</DropdownMenuLabel>
                      {footers.map(f => (
                        <DropdownMenuItem key={f.id} onClick={() => insertContent(f.content)}>
                          {f.name}
                        </DropdownMenuItem>
                      ))}
                    </>
                  )}
                  {banners.length === 0 && footers.length === 0 && (
                    <div className="p-2 text-xs text-muted-foreground text-center">No snippets available</div>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* WYSIWYG Editor Canvas */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 flex justify-center items-start bg-slate-100/80">
            <div
              className={`bg-white rounded-xl shadow-lg border border-slate-200/90 overflow-hidden flex flex-col transition-all duration-300 ${previewSize === 'desktop' ? 'w-full max-w-4xl' : 'w-[375px]'}`}
              style={{ minHeight: '600px' }}
            >
              {/* Simulated Email Client Header */}
              <div className="border-b border-slate-200/80 bg-slate-50/90 px-5 py-3 text-xs text-slate-600 shrink-0 space-y-1.5">
                <div className="flex items-center justify-between border-b border-slate-200/60 pb-2 mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Outlook / Webmail Preview
                  </span>
                  <span className="text-[10px] font-medium tabular-nums text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200/80">
                    {previewSize === 'desktop' ? '600px Desktop' : '375px Mobile'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-500 w-14 shrink-0 text-[11px]">From:</span>
                  <span className="text-xs text-slate-800 font-medium">outbound@mailplus.com.au</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-500 w-14 shrink-0 text-[11px]">Subject:</span>
                  <span className="font-medium text-slate-900 truncate text-xs">{subject || '(No Subject)'}</span>
                </div>
              </div>

              {/* Email Body Wrapper */}
              <div className="flex-1 flex flex-col bg-slate-50 relative group w-full">
                {editorMode === 'visual' ? (
                  <VisualIframeEditor
                    body={body}
                    setBody={setBody}
                    primaryColor={primaryColor}
                    fontFamily={fontFamily}
                    logoUrl={logoUrl}
                    readOnly={!isEditable}
                  />
                ) : (
                  <div className="p-5 md:p-8 flex-1 flex flex-col bg-slate-900">
                    <Textarea
                      ref={bodyTextareaRef}
                      placeholder="HTML campaign content..."
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      className="min-h-[420px] flex-1 font-mono text-xs bg-slate-950 text-slate-100 focus-visible:ring-[#095c7b] p-4 resize-y border-slate-800 rounded-lg shadow-inner w-full"
                      disabled={!isEditable}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Test Email Modal */}
      <Dialog open={isTestModalOpen} onOpenChange={setIsTestModalOpen}>
        <DialogContent className="sm:max-w-[460px] p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl sm:rounded-2xl">
          <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#095c7b] flex items-center justify-center text-white shrink-0">
                <TestTube className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold text-white">
                  Send Test Email
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-300 mt-0.5">
                  Dispatch a live test of this HTML template to verify rendering across email clients.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5 bg-white">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Recipient Email Address</label>
              <Input
                type="email"
                placeholder="e.g. user@mailplus.com.au"
                value={testRecipientEmail}
                onChange={(e) => setTestRecipientEmail(e.target.value)}
                className="bg-slate-50 focus-visible:bg-white text-xs h-9"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Subject Line</label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject..."
                className="bg-slate-50 focus-visible:bg-white text-xs h-9"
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
              onClick={handleSendTestEmail}
              className="h-8 text-xs bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 cursor-pointer"
            >
              {sendingTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
              Send Test Email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tracked Action Button Modal */}
      <Dialog open={isButtonModalOpen} onOpenChange={setIsButtonModalOpen}>
        <DialogContent className="sm:max-w-[520px] max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden bg-white border border-slate-200 shadow-2xl sm:rounded-2xl">
          <DialogHeader className="px-6 py-4 bg-slate-900 text-white border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#095c7b] flex items-center justify-center text-white shrink-0">
                <MousePointerClick className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold text-white">
                  Insert Tracked Action Button
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-300 mt-0.5">
                  Add a table-structured, Outlook-safe CTA button with automatic click tracking.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 px-6 py-5 bg-white overflow-y-auto flex-1 min-h-0">
            {/* Quick Presets */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Quick Presets</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  {
                    name: 'Register Your Planned Time Off',
                    url: '{{franchisee_leave_register_link}}',
                    desc: 'Unique franchisee leave & coverage form'
                  },
                  {
                    name: 'Review & Confirm Your Details',
                    url: '{{franchisee_contact_update_link}}',
                    desc: 'Franchisee 2FA / contact confirmation'
                  },
                  {
                    name: 'Book Strategy Call',
                    url: '{{Lead.GeneralBookingLink}}',
                    desc: 'Calendar / appointment booking'
                  },
                  {
                    name: 'Review & Sign Order Form',
                    url: '{{Lead.StandingOrderFormLink}}',
                    desc: 'Standing Order Form (SOF)'
                  },
                  {
                    name: 'Accept New Fuel Surcharge Rate',
                    url: '{{fs_accept_link}}',
                    desc: 'Customer accepts proposed FS rate (updates company & enquiry)'
                  },
                  {
                    name: 'Decline Fuel Surcharge Offer',
                    url: '{{fs_decline_link}}',
                    desc: 'Customer declines proposed FS rate (escalates to CS)'
                  },
                  {
                    name: 'Activate LocalMile Account',
                    url: '{{Lead.LocalMileActivationLink}}',
                    desc: 'LocalMile onboarding & security'
                  }
                ].map(preset => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setCustomBtnText(preset.name);
                      setCustomBtnUrl(preset.url);
                    }}
                    className={`text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${customBtnText === preset.name
                      ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-2xs ring-1 ring-[#095c7b]/20'
                      : 'border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    <div className="font-semibold text-slate-800 truncate">{preset.name}</div>
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">{preset.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom inputs */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Button Label / Text</label>
              <Input
                value={customBtnText}
                onChange={(e) => setCustomBtnText(e.target.value)}
                placeholder="e.g. Review & Confirm Your Details"
                className="bg-slate-50 focus-visible:bg-white text-xs h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Target URL or Placeholder</label>
              <Input
                value={customBtnUrl}
                onChange={(e) => setCustomBtnUrl(e.target.value)}
                placeholder="e.g. {{franchisee_contact_update_link}} or https://..."
                className="bg-slate-50 focus-visible:bg-white text-xs font-mono h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Button Theme</label>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'MailPlus Navy', value: '#095c7b' },
                  { label: 'Emerald Green', value: '#059669' },
                  { label: 'Sunset Amber', value: '#d97706' },
                  { label: 'Dark Slate', value: '#1e293b' },
                ].map(c => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setCustomBtnColor(c.value)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border font-medium transition-all cursor-pointer ${customBtnColor === c.value ? 'ring-2 ring-offset-1 ring-slate-400 font-bold bg-slate-50' : 'hover:bg-slate-50'
                      }`}
                  >
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: c.value }} />
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Button Preview */}
            <div className="mt-2 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block mb-2">Live Button Preview</span>
              <div
                style={{
                  display: 'inline-block',
                  backgroundColor: customBtnColor,
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '14px',
                  padding: '10px 24px',
                  borderRadius: '6px',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                }}
              >
                {customBtnText || 'Button Text'}
              </div>
            </div>
          </div>

          <DialogFooter className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 shrink-0">
            <Button variant="outline" size="sm" onClick={() => setIsButtonModalOpen(false)} className="h-8 text-xs cursor-pointer">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => handleInsertCustomButton(customBtnText, customBtnUrl, customBtnColor)}
              className="h-8 text-xs bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Insert Button
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
