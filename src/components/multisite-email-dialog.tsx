'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { storage } from '@/lib/firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { encryptLeadId } from '@/lib/localmile-security';
import { isContactEmpty } from '@/lib/contact-utils';
import type { Lead } from '@/lib/types';
import {
  Bell,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Mail,
  Paperclip,
  PlusCircle,
  Send,
  Trash2,
  X,
  ExternalLink,
} from 'lucide-react';

interface MultisiteEmailDialogProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead;
  accountManagerEmail?: string;
  onEmailSent?: (updates: { tncSentAt?: string; tncSentTo?: string }) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function MultisiteEmailDialog({
  isOpen,
  onClose,
  lead,
  accountManagerEmail,
  onEmailSent,
}: MultisiteEmailDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [toEmail, setToEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [bccEmail, setBccEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [includeAcceptTermsButton, setIncludeAcceptTermsButton] = useState(false);
  const [notifyOnOpen, setNotifyOnOpen] = useState(true);
  const [attachments, setAttachments] = useState<{ name: string; url: string }[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen || !lead) return;

    const primaryContact =
      lead.contacts?.find((c) => c.isPrimary && c.email) ||
      lead.contacts?.find((c) => c.email);
    const defaultTo =
      primaryContact?.email ||
      lead.customerServiceEmail ||
      lead.customerEmail ||
      '';

    setToEmail(defaultTo);
    setCcEmail('');
    setBccEmail('');
    setSubject(`MailPlus Service Proposal - ${lead.companyName || ''}`.trim());
    setBodyText('');
    setIncludeAcceptTermsButton(false);
    setAttachments([]);
  }, [isOpen, lead?.id]);

  const senderEmail = useMemo(() => {
    const userMail = userProfile?.email || user?.email || '';
    if (userMail && userMail.toLowerCase().endsWith('@mailplus.com.au')) {
      return userMail;
    }
    if (accountManagerEmail && accountManagerEmail.toLowerCase().endsWith('@mailplus.com.au')) {
      return accountManagerEmail;
    }
    return 'michael.ohalloran@mailplus.com.au';
  }, [userProfile?.email, user?.email, accountManagerEmail]);

  const acceptTermsUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://prospectplus.com.au';
    const token = lead?.id ? encryptLeadId(lead.id) : '';
    const firstRecipient = (toEmail || '').split(',')[0].trim();
    const emailParam = firstRecipient ? `&email=${encodeURIComponent(firstRecipient)}` : '';
    return `${origin}/accept-terms/${encodeURIComponent(token)}?accept=true${emailParam}`;
  }, [lead?.id, toEmail]);

  const acceptButtonTableHtml = useMemo(() => {
    return `<table border="0" cellpadding="0" cellspacing="0" role="presentation" align="center" style="margin: 26px auto; border-collapse: separate;">
  <tr>
    <td align="center" bgcolor="#095c7b" style="background-color: #095c7b; border-radius: 8px; padding: 0;">
      <a href="${acceptTermsUrl}" target="_blank" data-btn-label="Accept the T&C's" style="display: inline-block; background-color: #095c7b; color: #ffffff; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 15px; font-weight: 700; line-height: 1.4; text-decoration: none; padding: 14px 32px; border-radius: 8px; border: 1px solid #095c7b;">
        &#10003; Accept the T&amp;C&apos;s
      </a>
    </td>
  </tr>
</table>`;
  }, [acceptTermsUrl]);

  const compiledEmailHtml = useMemo(() => {
    const rawParagraphs = (bodyText || '').split(/\n\n+/);
    let bodyHtmlContent = rawParagraphs
      .map((para) => {
        const escaped = escapeHtml(para).replace(/\n/g, '<br />');
        return `<p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escaped}</p>`;
      })
      .join('\n');

    if (includeAcceptTermsButton) {
      if (bodyHtmlContent.includes('{{Accept_TnC_Button}}')) {
        bodyHtmlContent = bodyHtmlContent.replace(
          /\{\{Accept_TnC_Button\}\}/g,
          acceptButtonTableHtml
        );
      } else {
        bodyHtmlContent += `\n${acceptButtonTableHtml}\n<p style="margin: 8px 0 0; font-size: 12px; color: #64748b; text-align: center; font-family: 'Inter', system-ui, -apple-system, sans-serif;">By clicking &ldquo;Accept the T&amp;C&apos;s&rdquo;, you confirm your acceptance of the MailPlus Service Terms &amp; Conditions.</p>`;
      }
    } else {
      bodyHtmlContent = bodyHtmlContent.replace(/\{\{Accept_TnC_Button\}\}/g, '');
    }

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
    <table width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f4f7f8; padding: 20px 0;">
      <tr>
        <td align="center">
          <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
            <tr>
              <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
                <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
              </td>
            </tr>
            <tr>
              <td style="padding: 32px 28px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 14px; line-height: 1.6;">
                ${bodyHtmlContent}
              </td>
            </tr>
            <tr>
              <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
                </p>
                <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Powered by MailPlus Australia
                </p>
                <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                  &copy; 2026 MailPlus. All rights reserved. <br />
                  If you no longer wish to receive marketing communications, you can&nbsp;
                  <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  }, [bodyText, includeAcceptTermsButton, acceptButtonTableHtml]);

  const handleAddAcceptTermsButton = () => {
    if (!includeAcceptTermsButton) {
      setIncludeAcceptTermsButton(true);
      toast({
        title: "Accept T&C's Button Added",
        description: "The 'Accept the T&C's' button has been added to your email.",
      });
    } else {
      // If already enabled, insert placeholder at cursor if not present
      const el = textareaRef.current;
      if (el && !bodyText.includes('{{Accept_TnC_Button}}')) {
        const start = el.selectionStart ?? bodyText.length;
        const end = el.selectionEnd ?? bodyText.length;
        const nextText =
          bodyText.slice(0, start) +
          '\n\n{{Accept_TnC_Button}}\n\n' +
          bodyText.slice(end);
        setBodyText(nextText);
      }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      const uploaded: { name: string; url: string }[] = [];
      for (const file of Array.from(files)) {
        const storageRef = ref(
          storage,
          `emails/attachments/${lead.id}/${Date.now()}_${file.name}`
        );
        await uploadBytes(storageRef, file);
        const downloadURL = await getDownloadURL(storageRef);
        uploaded.push({ name: file.name, url: downloadURL });
      }
      setAttachments((prev) => [...prev, ...uploaded]);
      toast({
        title: 'Attachment(s) Added',
        description: `${uploaded.length} file(s) attached to this email.`,
      });
    } catch (err) {
      console.error('Error uploading attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: 'Failed to upload one or more attachments.',
      });
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const removeAttachment = (url: string) => {
    setAttachments((prev) => prev.filter((a) => a.url !== url));
  };

  const handleSend = async () => {
    if (!toEmail.trim()) {
      toast({
        variant: 'destructive',
        title: 'Recipient Required',
        description: 'Please enter at least one recipient email address.',
      });
      return;
    }
    if (!subject.trim()) {
      toast({
        variant: 'destructive',
        title: 'Subject Required',
        description: 'Please enter an email subject line.',
      });
      return;
    }
    if (!bodyText.trim()) {
      toast({
        variant: 'destructive',
        title: 'Email Body Required',
        description: 'Please enter the body of your email.',
      });
      return;
    }

    setIsSending(true);
    try {
      const nowStr = new Date().toISOString();
      const response = await authFetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: toEmail.trim(),
          cc: ccEmail.trim() || undefined,
          bcc: bccEmail.trim() || undefined,
          subject: subject.trim(),
          html: compiledEmailHtml,
          customFrom: senderEmail,
          attachments,
          leadId: lead.id,
          notifyOnOpen,
          notifyUserId: userProfile?.uid || user?.uid,
          notifyUserEmail: senderEmail,
          trackingCategory: includeAcceptTermsButton ? 'quote' : 'custom',
          includedAcceptTermsButton: includeAcceptTermsButton,
          authorName:
            userProfile?.displayName ||
            lead.accountManagerAssigned ||
            user?.email ||
            'Account Manager',
        }),
      });

      const result = await response.json();
      if (result.success) {
        toast({
          title: 'Email Dispatched',
          description: `Email sent to ${toEmail.trim()}${includeAcceptTermsButton ? " with 'Accept the T&C's' button" : ''}.`,
        });
        onEmailSent?.(
          includeAcceptTermsButton
            ? { tncSentAt: nowStr, tncSentTo: toEmail.trim() }
            : {}
        );
        onClose();
      } else {
        toast({
          variant: 'destructive',
          title: 'Failed to Send Email',
          description: result.message || 'Could not dispatch the email.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'An unexpected error occurred while sending.',
      });
    } finally {
      setIsSending(false);
    }
  };

  const validContacts = (lead.contacts || []).filter(
    (c: any) => !isContactEmpty(c) && c.email
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] flex flex-col bg-white border border-slate-200 overflow-hidden">
        <DialogHeader className="pb-3 border-b border-slate-100">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Mail className="h-5 w-5 text-[#095c7b]" />
            <span>Send Email — {lead.companyName}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Compose a custom email, attach documents, and optionally include an &ldquo;Accept the T&amp;C&apos;s&rdquo; button for customer sign-off.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 py-4 overflow-y-auto flex-1 pr-1">
          {/* Left Column: Composer Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600 w-14 shrink-0">From:</span>
                <span className="font-semibold text-slate-900">{senderEmail}</span>
              </div>

              <div className="flex items-center gap-2">
                <Label htmlFor="ms-email-to" className="font-semibold text-slate-600 w-14 shrink-0 text-xs">
                  To:
                </Label>
                <Input
                  id="ms-email-to"
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="recipient@example.com (comma separated)"
                  className="h-8 text-xs bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="ms-email-cc" className="font-semibold text-slate-600 w-14 shrink-0 text-xs">
                    CC:
                  </Label>
                  <Input
                    id="ms-email-cc"
                    value={ccEmail}
                    onChange={(e) => setCcEmail(e.target.value)}
                    placeholder="cc@example.com"
                    className="h-8 text-xs bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="ms-email-bcc" className="font-semibold text-slate-600 w-12 shrink-0 text-xs">
                    BCC:
                  </Label>
                  <Input
                    id="ms-email-bcc"
                    value={bccEmail}
                    onChange={(e) => setBccEmail(e.target.value)}
                    placeholder="bcc@example.com"
                    className="h-8 text-xs bg-white"
                  />
                </div>
              </div>

              {validContacts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-dashed border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                    Contacts:
                  </span>
                  {validContacts.map((c: any) => (
                    <div
                      key={c.id || c.email}
                      className="inline-flex items-center gap-1 bg-white text-slate-700 px-2 py-0.5 rounded-md text-[11px] border border-slate-200 shadow-2xs"
                    >
                      <span className="font-medium truncate max-w-[140px]">
                        {c.name || c.email}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = toEmail.trim();
                          if (!cur) setToEmail(c.email);
                          else if (
                            !cur
                              .split(',')
                              .map((s) => s.trim().toLowerCase())
                              .includes(c.email.toLowerCase())
                          ) {
                            setToEmail(`${cur}, ${c.email}`);
                          }
                        }}
                        className="text-[10px] font-bold text-[#095c7b] hover:underline ml-1"
                      >
                        +To
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = ccEmail.trim();
                          if (!cur) setCcEmail(c.email);
                          else if (
                            !cur
                              .split(',')
                              .map((s) => s.trim().toLowerCase())
                              .includes(c.email.toLowerCase())
                          ) {
                            setCcEmail(`${cur}, ${c.email}`);
                          }
                        }}
                        className="text-[10px] font-bold text-slate-500 hover:text-slate-900 ml-0.5"
                      >
                        +CC
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Subject */}
            <div className="space-y-1.5">
              <Label htmlFor="ms-email-subject" className="text-xs font-bold text-slate-700">
                Subject
              </Label>
              <Input
                id="ms-email-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Enter email subject..."
                className="h-9 text-xs sm:text-sm bg-white"
              />
            </div>

            {/* Email Body & Accept T&C's Button Control */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="ms-email-body" className="text-xs font-bold text-slate-700">
                  Email Body
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={includeAcceptTermsButton ? 'default' : 'outline'}
                    onClick={handleAddAcceptTermsButton}
                    className={
                      includeAcceptTermsButton
                        ? 'h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                        : 'h-8 text-xs font-semibold border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/8 bg-white'
                    }
                  >
                    {includeAcceptTermsButton ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                        &ldquo;Accept the T&amp;C&apos;s&rdquo; Button Added
                      </>
                    ) : (
                      <>
                        <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                        Add &ldquo;Accept the T&amp;C&apos;s&rdquo; Button
                      </>
                    )}
                  </Button>
                  {includeAcceptTermsButton && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setIncludeAcceptTermsButton(false);
                        setBodyText((prev) =>
                          prev.replace(/\n*\{\{Accept_TnC_Button\}\}\n*/g, '\n\n').trim()
                        );
                      }}
                      className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2"
                    >
                      <X className="h-3.5 w-3.5 mr-1" />
                      Remove Button
                    </Button>
                  )}
                </div>
              </div>

              <Textarea
                id="ms-email-body"
                ref={textareaRef}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Type the body of your email here..."
                className="min-h-[210px] text-xs sm:text-sm bg-white leading-relaxed resize-y p-3"
              />

              {includeAcceptTermsButton && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      The <strong>&ldquo;Accept the T&amp;C&apos;s&rdquo;</strong> button will be included in the email. When clicked by the customer, the acceptance date &amp; time is stored and shown under the <strong>Quotes</strong> tab.
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Attachments Section */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Attachments
                  </Label>
                  {attachments.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] font-bold">
                      {attachments.length} file{attachments.length === 1 ? '' : 's'}
                    </Badge>
                  )}
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:text-[#074860] bg-[#095c7b]/8 hover:bg-[#095c7b]/15 px-3 py-1.5 rounded-lg cursor-pointer transition-colors">
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="h-3.5 w-3.5" />
                  )}
                  <span>{isUploading ? 'Uploading...' : 'Add Attachment(s)'}</span>
                  <input
                    type="file"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                    disabled={isUploading}
                  />
                </label>
              </div>

              {attachments.length > 0 ? (
                <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.url}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs bg-white px-3 py-1.5 rounded-lg border border-slate-200/80 shadow-2xs"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <Paperclip className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                        <span className="font-medium text-slate-800 truncate">{att.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-slate-400 hover:text-[#095c7b] p-1"
                          title="View attachment"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => removeAttachment(att.url)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                          title="Remove attachment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 italic">
                  No attachments added. Click &ldquo;Add Attachment(s)&rdquo; to attach files to this email.
                </p>
              )}
            </div>

            {/* Open Tracking Checkbox */}
            <div className="flex items-center space-x-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <Checkbox
                id="ms-notify-open"
                checked={notifyOnOpen}
                onCheckedChange={(c) => setNotifyOnOpen(!!c)}
              />
              <label
                htmlFor="ms-notify-open"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5 text-[#095c7b]" />
                Notify me when the recipient opens or clicks this email
              </label>
            </div>
          </div>

          {/* Right Column: Live Email Preview */}
          <div className="lg:col-span-5 flex flex-col space-y-2 min-h-[380px]">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Live Email Preview
              </Label>
              {includeAcceptTermsButton && (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 text-[10px]">
                  Includes Accept T&amp;C&apos;s Button
                </Badge>
              )}
            </div>
            <div className="flex-1 rounded-xl border border-slate-200 overflow-hidden bg-[#f4f7f8] min-h-[380px]">
              <iframe
                title="MultiSite Outbound Email Preview"
                srcDoc={compiledEmailHtml}
                className="w-full h-full min-h-[380px] border-none"
              />
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-100 pt-3 gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSend}
            disabled={isSending || isUploading || !toEmail.trim() || !subject.trim() || !bodyText.trim()}
            className="bg-[#095c7b] hover:bg-[#074860] text-white font-semibold gap-2"
          >
            {isSending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending Email...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Send Email
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

