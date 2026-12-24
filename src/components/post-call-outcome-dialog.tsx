'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { cn } from '@/lib/utils'
import { replaceTemplatePlaceholders, extractUserMobile, extractUserName, extractUserAircallNumber } from '@/lib/template-replacer'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Lead, Activity, LeadStatus, Playbook } from '@/lib/types'
import { useToast } from '@/hooks/use-toast'
import { encryptLeadId } from '@/lib/localmile-security'
import { useAuth } from '@/hooks/use-auth'
import { Loader } from './ui/loader'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, Info, BookOpen, ThumbsUp, Clock, XCircle, AlertTriangle, ChevronDown, ChevronRight, ChevronLeft, Folder, FileText, Check, Mail, Building, Building2, Lock, Sparkles } from 'lucide-react'
import { logCallActivity, logActivity, addTaskToLead, updateTaskInLead, updateContactSendEmail, updateContactInLead, updateLeadDetails, logBucketChange, isLostLeadStatus, getPendingItemsForLead, resolvePendingItemsForLead, updateLeadStatus } from '@/services/firebase'
import { ResolvePendingItemsModal, type AppointmentResolution, type TaskResolution } from '@/components/resolve-pending-items-modal'
import { isAccountManagerUser } from '@/lib/lead-permissions'
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy'
import { initiateLocalMileTrial } from '@/services/netsuite-localmile-proxy'
import { collection, query, where, getDocs, doc, updateDoc, getDoc } from 'firebase/firestore'
import { firestore as db } from '@/lib/firebase'
import { deactivateLocalMileAccessForLead } from '@/services/localmile-deactivation'
import { deactivateMailPlusCustomerForLead } from '@/services/mailplus-customer-deactivation'
import { Checkbox } from '@/components/ui/checkbox'
import { VisualIframeEditor } from '@/components/ui/visual-iframe-editor'
import { LossReasonPicker } from '@/components/loss-reason-picker'
import { isContactEmpty } from '@/lib/contact-utils'
import { getMergedCancellationHierarchy } from '@/lib/cancellation-reasons-mapper'
import { REVERSE_OUTCOME_TO_STATUS_MAP } from '@/lib/status-outcome-mapping'
import { CallAttemptBadge } from './call-attempt-badge'
import { triggerVictoryConfetti } from '@/lib/confetti'
import { getPmpoServiceForLead, isDialerUser } from '@/lib/localmile-utils'
import { isAccountOrSalesManager } from '@/lib/lead-permissions'


const formSchema = z.object({
  outcome: z.string().min(1, 'An outcome is required.'),
  notes: z.string().optional(),
  targetEmail: z.string().optional(),
  targetPhone: z.string().optional(),
  followUpPeriod: z.string().optional(),
  followUpDate: z.string().optional(),
  callBackDateTime: z.string().optional(),
  sendEmail: z.boolean().optional(),
  sendSms: z.boolean().optional(),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  subject: z.string().optional(),
}).refine(data => {
  if (data.outcome === 'Qualified - Call Back/Send Info') {
    return !!data.callBackDateTime && data.callBackDateTime.trim() !== '';
  }
  return true;
}, {
  message: 'Date and time is mandatory for Qualified - Call Back/Send Info.',
  path: ['callBackDateTime'],
});

interface PostCallOutcomeDialogProps {
  lead: Lead
  lpoConnectActive?: boolean
  callActivity?: Activity | null
  isOpen: boolean
  onClose: () => void
  onOutcomeLogged: (newStatus?: LeadStatus, outcome?: string) => void
  onSessionNext?: () => void;
  isSessionActive?: boolean;
  processMode?: boolean;
  initialOutcome?: string;
}

const COURIER_OPTIONS = [
  { value: 'None', label: 'None' },
  { value: 'Australia Post', label: 'Australia Post' },
  { value: 'Startrack', label: 'Startrack' },
  { value: 'CouriersPlease', label: 'CouriersPlease' },
  { value: 'Aramex', label: 'Aramex' },
  { value: 'DHL', label: 'DHL' },
  { value: 'FedEx', label: 'FedEx' },
  { value: 'TNT', label: 'TNT' },
  { value: 'Sendle', label: 'Sendle' },
  { value: 'Toll', label: 'Toll' },
  { value: 'Team Global Express', label: 'Team Global Express' },
  { value: 'Other', label: 'Other' },
];

const parseCarriers = (carrierData?: string | string[]): string[] => {
  if (!carrierData) return [];
  if (Array.isArray(carrierData)) return carrierData;
  return carrierData.split(',').map(s => s.trim()).filter(Boolean);
};

type SubmissionStatus = 'idle' | 'saving_outcome' | 'complete' | 'error';

const outcomeGroups = {
  "Positive / Progressing": [
    'Register Now',
    'Email Interested',
    'Qualified - Call Back/Send Info'
  ],
  "Follow-up / Ongoing": [
    'Call Back/Follow-up',
    'Email Brush-Off',
    'Gatekeeper',
    'No Answer',
    'Prospect - No Access/No Contact',
    'Voicemail',
    'Future Follow-up'
  ],
  "Lost / Disqualified": [
    'Disconnected',
    'DNC - Stop List',
    'Empty / Closed',
    'LOST - No Contact',
    'LOST - No Response',
    'Lost - Out of Territory',
    'LOST - Duplicate',
    'LOST - Existing Customer',
    'Not a Fit',
    'Not Interested',
    'Unqualified Opportunity',
    'Wrong Number'
  ]
};

const isLpoExemptOutcome = (selectedOutcome: string) => {
  if (!selectedOutcome) return false;
  const normalized = selectedOutcome.trim().toLowerCase();
  return (
    normalized === 'lost - no answer' ||
    normalized === 'no answer' ||
    normalized === 'wrong number' ||
    normalized === 'disconnected' ||
    normalized === 'lost - no contact' ||
    normalized === 'lost - no response' ||
    normalized === 'dnc - stop list'
  );
};

const outcomeStructure = [
  {
    name: "Positive / Progressing",
    colorClass: "border-emerald-200 bg-emerald-50/20 dark:border-emerald-900/30 dark:bg-emerald-950/5",
    headerColor: "text-emerald-700 dark:text-emerald-400",
    icon: ThumbsUp,
    badgeColor: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    subgroups: [
      {
        name: "Progressing",
        items: [
          'Register Now',
          'Email Interested',
          'Qualified - Call Back/Send Info'
        ]
      }
    ]
  },
  {
    name: "Follow-up / Ongoing",
    colorClass: "border-blue-200 bg-blue-50/20 dark:border-blue-900/30 dark:bg-blue-950/5",
    headerColor: "text-blue-700 dark:text-blue-400",
    icon: Clock,
    badgeColor: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
    subgroups: [
      {
        name: "Scheduled Follow-up",
        items: ['Call Back/Follow-up', 'Email Brush-Off', 'Future Follow-up']
      },
      {
        name: "No Contact",
        items: ['Gatekeeper', 'No Answer', 'Prospect - No Access/No Contact', 'Voicemail']
      }
    ]
  },
  {
    name: "Lost / Disqualified",
    colorClass: "border-rose-200 bg-rose-50/20 dark:border-rose-900/30 dark:bg-rose-950/5",
    headerColor: "text-rose-700 dark:text-rose-400",
    icon: XCircle,
    badgeColor: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300",
    subgroups: [
      {
        name: "Refusal & Fit",
        items: ['Not Interested', 'Not a Fit', 'Unqualified Opportunity', 'DNC - Stop List']
      },
      {
        name: "Contact Issues",
        items: ['Disconnected', 'Wrong Number', 'LOST - No Response', 'LOST - No Contact']
      },
      {
        name: "Data & Operations",
        items: ['LOST - Duplicate', 'LOST - Existing Customer', 'Lost - Out of Territory', 'Empty / Closed']
      }
    ]
  }
];

const DEFAULT_NO_ANSWER_SHIPMATE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Your MailPlus enquiry</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    body, html {
      margin: 0;
      padding: 0;
      width: 100% !important;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    img {
      border: 0;
      outline: none;
      text-decoration: none;
      -ms-interpolation-mode: bicubic;
    }
    @media screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
        border-radius: 8px !important;
      }
      .content-cell {
        padding: 30px 20px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">Hi {{contact.firstName}},</p>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">Thanks again for your enquiry. I've tried to reach you without luck, so here's a quick rundown of our shipping service. If you'd like to talk rates or any of our other services, you can book a time that suits you here:</p>
              <p style="margin: 0 0 24px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong>Link:</strong> <span style="background-color: #eaf044; color: #095c7b; font-weight: bold; padding: 4px 8px; border-radius: 4px;">{{Lead.ContactBookingLink}}</span>
              </p>
              <p style="margin: 0 0 12px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6; font-weight: bold;">Here's what you get with MailPlus:</p>
              <div style="margin-bottom: 20px;">
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td valign="top" style="width: 24px; font-size: 14px; line-height: 1.6; color: #095c7b;">•</td>
                    <td valign="top" style="font-size: 14.5px; color: #4a5568; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      <strong style="color: #2d3748;">A dedicated pickup run</strong> &mdash; the same local driver every time, on the collection day(s) you choose each week, with same-day lodgement guaranteed. Minimum is just one collection a week.
                    </td>
                  </tr>
                </table>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td valign="top" style="width: 24px; font-size: 14px; line-height: 1.6; color: #095c7b;">•</td>
                    <td valign="top" style="font-size: 14.5px; color: #4a5568; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      <strong style="color: #2d3748;">Flat-rate shipping Australia-wide up to 5kg</strong>, 1&ndash;2 day delivery, with items up to 20kg on our Premium service.
                    </td>
                  </tr>
                </table>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td valign="top" style="width: 24px; font-size: 14px; line-height: 1.6; color: #095c7b;">•</td>
                    <td valign="top" style="font-size: 14.5px; color: #4a5568; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      <strong style="color: #2d3748;">ShipMate, our free portal</strong> &mdash; create consignments, print labels, notify receivers and track everything in one place.
                    </td>
                  </tr>
                </table>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td valign="top" style="width: 24px; font-size: 14px; line-height: 1.6; color: #095c7b;">•</td>
                    <td valign="top" style="font-size: 14.5px; color: #4a5568; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      <strong style="color: #2d3748;">Shopify, WooCommerce or custom API integration</strong> if you're shipping from a store.
                    </td>
                  </tr>
                </table>
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td valign="top" style="width: 24px; font-size: 14px; line-height: 1.6; color: #095c7b;">•</td>
                    <td valign="top" style="font-size: 14.5px; color: #4a5568; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      <strong style="color: #2d3748;">Australia Post collection and lodgement</strong> &mdash; we pick up and lodge your AP mail and parcels too.
                    </td>
                  </tr>
                </table>
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">Worth knowing: we run the largest overnight network in Australia (currently 96% next-day delivery), every shipment is covered by our service guarantee up to $250, and there's no fixed term or commitment required.</p>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">If a call's not your thing, just hit reply &mdash; happy to answer anything by email.</p>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">Thank you,</p>
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                {{AccountManager.Name}}<br />
                <strong style="color: #2d3748;">M:</strong> {{AccountManager.Mobile}}
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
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

function getAiSummaryNotesFromActivity(callActivity?: Activity | null): string {
  if (!callActivity) return '';
  const anyAct = callActivity as any;
  if (typeof anyAct.aiSummaryNotes === 'string' && anyAct.aiSummaryNotes.trim()) {
    return anyAct.aiSummaryNotes.trim();
  }
  const analysis = anyAct.transcriptAnalysis;
  if (!analysis || typeof analysis !== 'object') return '';
  const lines: string[] = [];
  if (typeof analysis.summary === 'string' && analysis.summary.trim()) {
    lines.push(`• Summary: ${analysis.summary.trim()}`);
  }
  if (Array.isArray(analysis.keyTopics) && analysis.keyTopics.length > 0) {
    lines.push(`• Key Topics: ${analysis.keyTopics.filter(Boolean).slice(0, 3).join(', ')}`);
  }
  if (Array.isArray(analysis.actionItems) && analysis.actionItems.length > 0) {
    lines.push(`• Next Steps: ${analysis.actionItems.filter(Boolean).slice(0, 3).join('; ')}`);
  }
  return lines.join('\n');
}

function isBoilerplateCallNotes(notes?: string | null): boolean {
  const trimmed = String(notes || '').trim();
  if (!trimmed) return true;
  return /^(Initiated call to |Inbound call \(|Outbound call \()/i.test(trimmed);
}

export function PostCallOutcomeDialog({ lead, lpoConnectActive = true, callActivity, isOpen, onClose, onOutcomeLogged, onSessionNext, isSessionActive, processMode = false, initialOutcome = '' }: PostCallOutcomeDialogProps) {
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [submissionState, setSubmissionState] = useState<SubmissionStatus>('idle');
  const [firebaseDuration, setFirebaseDuration] = useState<number | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [playbook, setPlaybook] = useState<Playbook | null>(null);
  const [uniqueEmails, setUniqueEmails] = useState<{email: string, label: string, name: string}[]>([]);
  const [uniquePhones, setUniquePhones] = useState<{phone: string, label: string, name: string}[]>([]);
  const [accountManagerEmail, setAccountManagerEmail] = useState('');
  const [accountManagerMobile, setAccountManagerMobile] = useState('');
  const [accountManagerCalendly, setAccountManagerCalendly] = useState('');
  const [pendingItemsModalOpen, setPendingItemsModalOpen] = useState(false);
  const [pendingAppts, setPendingAppts] = useState<any[]>([]);
  const [pendingTasks, setPendingTasks] = useState<any[]>([]);
  const [pendingLostStatus, setPendingLostStatus] = useState<string>('Lost');
  const [pendingOutcomeValues, setPendingOutcomeValues] = useState<z.infer<typeof formSchema> | null>(null);
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const [currentFuelSurchargeRate, setCurrentFuelSurchargeRate] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/surcharges')
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (!cancelled && data) {
          const rate = data.latest?.rate ?? data.resolvedRate;
          if (typeof rate === 'number' && !isNaN(rate)) {
            setCurrentFuelSurchargeRate(rate);
          }
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const leadAttemptsCount = useMemo(() => {
    if (Array.isArray(lead.activity) && lead.activity.length > 0) {
      const callActs = lead.activity.filter(a => a.type === 'Call');
      if (callActs.length > 0) return callActs.length;
    }
    if (typeof lead.attemptCount === 'number') return lead.attemptCount;
    if (typeof lead.totalCalls === 'number') return lead.totalCalls;
    if (Array.isArray(lead.activity)) return lead.activity.filter(a => a.type === 'Call').length;
    return 0;
  }, [lead]);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      outcome: '',
      notes: '',
      targetEmail: '',
      targetPhone: '',
      followUpPeriod: '6_months',
      followUpDate: '',
      sendEmail: true,
      sendSms: true,
      cc: '',
      bcc: '',
      subject: '',
    },
  });
  
  // Local LPO questions states
  const [hasMyPostBusinessAccount, setHasMyPostBusinessAccount] = useState<'Yes' | 'No' | ''>('');
  const [parcelVolumeGreaterThan20, setParcelVolumeGreaterThan20] = useState<'Yes' | 'No' | ''>('');
  const [selectedCarriers, setSelectedCarriers] = useState<string[]>([]);
  const [pushToLpoPlusRequested, setPushToLpoPlusRequested] = useState<boolean>(false);

  // Multi-Site child accounts states (non-LPO leads only)
  const isLpoProcessLead = Boolean(
    lead?.bucket === 'lpo_network' ||
    (lead?.bucket as string)?.toLowerCase() === 'lpo_network' ||
    lead?.bucket === 'LPO Network' ||
    (lead as any)?.source === 'LPO Lead Conversion' ||
    lead?.leadSource === 'LPO Expressions of Interest' ||
    lead?.lpoLeadId ||
    (lead as any)?.linkedLpoLeadId
  );

  const [availableChildLeads, setAvailableChildLeads] = useState<Lead[]>([]);
  const [selectedChildLeadIds, setSelectedChildLeadIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    async function fetchMultiSiteChildLeads() {
      if (!isOpen || !lead?.id || isLpoProcessLead) {
        setAvailableChildLeads([]);
        setSelectedChildLeadIds(new Set());
        return;
      }
      try {
        const parentId = lead.isParentLead ? lead.id : (lead.parentLeadId || lead.id);
        const childMap = new Map<string, Lead>();

        if (parentId) {
          const qChildLeads = query(collection(db, 'leads'), where('parentLeadId', '==', parentId));
          const qChildComps = query(collection(db, 'companies'), where('parentLeadId', '==', parentId));
          const [snapLeads, snapComps] = await Promise.all([getDocs(qChildLeads), getDocs(qChildComps)]);
          
          [...snapLeads.docs, ...snapComps.docs].forEach(d => {
            const data = d.data();
            if (d.id !== lead.id && d.id !== parentId && !data.isParentLead) {
              childMap.set(d.id, { id: d.id, ...data } as Lead);
            }
          });
        }

        if (lead.createdChildLeadIds && Array.isArray(lead.createdChildLeadIds)) {
          for (const cId of lead.createdChildLeadIds) {
            if (cId !== lead.id && cId !== parentId && !childMap.has(cId)) {
              try {
                let cSnap = await getDoc(doc(db, 'leads', cId));
                if (!cSnap.exists()) cSnap = await getDoc(doc(db, 'companies', cId));
                if (cSnap.exists()) {
                  const cData = cSnap.data();
                  if (!cData?.isParentLead) {
                    childMap.set(cSnap.id, { id: cSnap.id, ...cData } as Lead);
                  }
                }
              } catch (e) {}
            }
          }
        }

        const childArray = Array.from(childMap.values());
        setAvailableChildLeads(childArray);
        setSelectedChildLeadIds(new Set());
      } catch (err) {
        console.warn('Error fetching multi-site child leads in post-call outcome dialog:', err);
      }
    }

    fetchMultiSiteChildLeads();
  }, [isOpen, lead?.id, isLpoProcessLead]);

  const processMultiSiteLostChildLeads = async (
    targetStatus: LeadStatus,
    lossDetails?: {
      cancellationTheme?: string;
      cancellationThemeId?: string;
      cancellationCategory?: string;
      cancellationWhyId?: string;
      cancellationReason?: string;
      cancellationReasonId?: string;
    },
    outcomeName?: string,
    notesText?: string
  ) => {
    if (selectedChildLeadIds.size === 0 || !lead) return;

    const selectedIds = Array.from(selectedChildLeadIds);
    console.log(`[Multi-Site Lost Batch Action] Applying ${targetStatus} to ${selectedIds.length} child leads:`, selectedIds);

    for (const childId of selectedIds) {
      try {
        const childDoc = availableChildLeads.find(c => c.id === childId);
        if (!childDoc) continue;

        const nowIso = new Date().toISOString();
        const updates: any = {
          updatedAt: nowIso,
          ...(lossDetails?.cancellationThemeId ? {
            cancellationTheme: lossDetails.cancellationTheme || '',
            cancellationThemeId: lossDetails.cancellationThemeId,
            cancellationCategory: lossDetails.cancellationCategory || '',
            cancellationWhyId: lossDetails.cancellationWhyId || '',
            cancellationReason: lossDetails.cancellationReason || '',
            cancellationReasonId: lossDetails.cancellationReasonId || '',
            cancellationdate: nowIso.split('T')[0]
          } : {})
        };

        await updateDoc(doc(db, 'leads', childId), updates).catch(err => console.warn(`Could not update loss details for child ${childId}:`, err));
        await updateLeadStatus(childId, targetStatus);

        await logActivity(childId, {
          type: 'Call',
          notes: `Outcome: ${outcomeName || targetStatus}. Multi-site action replicated from ${lead.companyName} (${lead.id}). Notes: ${notesText || 'Marked lost via multi-site action.'}`,
          author: user?.displayName || user?.email || 'Unknown User'
        });
      } catch (childErr) {
        console.error(`Failed to process multi-site child lead ${childId} as lost:`, childErr);
      }
    }
  };

  const handleCarrierToggle = (courierValue: string) => {
    setSelectedCarriers(prev => {
      if (courierValue === 'None') {
        return prev.includes('None') ? [] : ['None'];
      }
      const filtered = prev.filter(v => v !== 'None');
      if (filtered.includes(courierValue)) {
        return filtered.filter(v => v !== courierValue);
      } else {
        return [...filtered, courierValue];
      }
    });
  };
  
  const outcome = form.watch('outcome');
  const followUpPeriod = form.watch('followUpPeriod');
  const targetPhone = form.watch('targetPhone');

  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user';

  const isEmailOutcome = useMemo(() => {
    if (!outcome) return false;
    if (outcome === 'Email Interested' || outcome === 'Email Brush-Off' || outcome === 'Email Brush Off') return true;
    if (!isUserRole && (outcome === 'LOST - No Response' || outcome === 'Lost - Out of Territory' || outcome === 'No Answer')) return true;
    return false;
  }, [outcome, isUserRole]);

  const getSmsPreview = () => {
    const targetPhoneObj = uniquePhones.find(p => p.phone === targetPhone);
    const contactNameFull = targetPhoneObj ? (targetPhoneObj.name === lead.companyName ? 'there' : targetPhoneObj.name) : 'there';
    const contactFirstName = contactNameFull === 'there' ? 'there' : contactNameFull.split(' ')[0];
    const displayName = userProfile?.displayName || user?.displayName || 'your MailPlus rep';
    const userPhone = userProfile?.phoneNumber || 'my number';
    return `Hi ${contactFirstName}, thanks for your interest in MailPlus. I'm ${displayName}. I just tried to call you for a quick chat. Save my number ${userPhone} and call me back, or text me your best day/time for a call. We've got great solutions and prices I think you'll love. Please respond to my number (not this one). Thank you, ${displayName}.`;
  };

  // Cancellation hierarchy selector states
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [selectedThemeId, setSelectedThemeId] = useState<string>('');
  const [selectedWhyId, setSelectedWhyId] = useState<string>('');
  const [selectedReasonId, setSelectedReasonId] = useState<string>('');

  // Email Interested template states
  const [marketingTemplates, setMarketingTemplates] = useState<{ id: string; name: string; subject?: string; body?: string; campaignId?: string }[]>([]);
  const [marketingCampaigns, setMarketingCampaigns] = useState<{ id: string; name: string; templateId?: string; emailTemplateIds?: string[] }[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [editableEmailBody, setEditableEmailBody] = useState<string>('');
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<Record<string, boolean>>({});
  const [isTemplateDropdownOpen, setIsTemplateDropdownOpen] = useState<boolean>(false);

  // Group templates by campaign container
  const groupedTemplates = useMemo(() => {
    const groups: { campaignId: string; campaignName: string; templates: any[] }[] = [];
    
    marketingCampaigns.forEach(camp => {
      const campName = (camp.name || '').toLowerCase();
      if (campName.includes('sales quotes') || campName.includes('quotes & sign up')) {
        return;
      }

      const campTemplates = marketingTemplates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id) || t.campaignId === camp.id);
      if (campTemplates.length > 0) {
        groups.push({
          campaignId: camp.id,
          campaignName: camp.name || 'Unnamed Campaign',
          templates: campTemplates,
        });
      }
    });
    
    const linkedTemplateIds = new Set([
      ...marketingCampaigns.map(c => c.templateId),
      ...marketingCampaigns.flatMap(c => c.emailTemplateIds || []),
      ...marketingTemplates.filter(t => t.campaignId).map(t => t.id)
    ]);
    const unlinkedTemplates = marketingTemplates.filter(t => !linkedTemplateIds.has(t.id));
    if (unlinkedTemplates.length > 0) {
      groups.push({
        campaignId: 'unlinked',
        campaignName: 'General / Unlinked Templates',
        templates: unlinkedTemplates,
      });
    }
    
    return groups;
  }, [marketingTemplates, marketingCampaigns]);



  // Registration inline states
  const [tempLeadType, setTempLeadType] = useState<string>('');
  const [selectedRegisterContacts, setSelectedRegisterContacts] = useState<string[]>([]);
  const [registerServiceType, setRegisterServiceType] = useState<'Adhoc' | 'Recurring'>('Adhoc');
  const [registerRate, setRegisterRate] = useState<string>('15');
  const [hasPmpo, setHasPmpo] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && lead) {
      const pmpo = getPmpoServiceForLead(lead);
      setHasPmpo(pmpo.hasPmpoService);
      setRegisterServiceType(pmpo.serviceType);
      setRegisterRate(String(pmpo.rate));
    }
  }, [isOpen, lead]);

  useEffect(() => {
    if (!hasPmpo && registerServiceType) {
      if (registerServiceType === 'Adhoc') {
        setRegisterRate('15');
      } else if (registerServiceType === 'Recurring') {
        setRegisterRate('10');
      }
    }
  }, [registerServiceType, hasPmpo]);

  const resetAndClose = () => {
    onClose();
  };

  // Fetch cancellation hierarchy
  useEffect(() => {
    async function fetchHierarchy() {
      try {
        const snap = await getDocs(collection(db, 'cancellation_hierarchy'));
        setCancellationThemes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.error("Error fetching hierarchy:", e);
      }
    }
    if (isOpen) {
      fetchHierarchy();
    }
  }, [isOpen]);

  // Handle outcome auto-mapping
  useEffect(() => {
    if (!outcome) return;
    async function triggerAutoMap() {
      const { autoMapLostOutcome } = await import('@/lib/cancellation-reasons-mapper');
      const match = autoMapLostOutcome(outcome);
      if (match) {
        setSelectedThemeId(match.themeId);
        setSelectedWhyId(match.whyId);
        setSelectedReasonId(match.reasonId);
      } else {
        setSelectedThemeId('');
        setSelectedWhyId('');
        setSelectedReasonId('');
      }
    }
    triggerAutoMap();
  }, [outcome]);

  useEffect(() => {
    if (!isOpen) {
      form.reset();
      setSubmissionState('idle');
      setWizardStep(1);
      setFirebaseDuration(null);
      setSyncMessage(null);
      setSelectedThemeId('');
      setSelectedWhyId('');
      setSelectedReasonId('');
      setSelectedTemplateId('');
      setEditableEmailBody('');
      setHasMyPostBusinessAccount('');
      setParcelVolumeGreaterThan20('');
      setSelectedCarriers([]);
      setPushToLpoPlusRequested(false);
      setTempLeadType('');
      setSelectedRegisterContacts([]);
      setRegisterServiceType('Adhoc');
      setRegisterRate('15');
    } else {
        setWizardStep(initialOutcome ? 2 : 1);
        setHasMyPostBusinessAccount(lead?.hasMyPostBusinessAccount || '');
        setParcelVolumeGreaterThan20(lead?.parcelVolumeGreaterThan20 || '');
        setSelectedCarriers(parseCarriers(lead?.currentCarrier));
        setPushToLpoPlusRequested(false);
        setTempLeadType(lead?.leadType || '');
        const validContacts = (lead?.contacts || []).filter(c => !isContactEmpty(c));
        const primaryContactIds = validContacts.filter(c => c.isPrimary).map(c => c.id);
        if (primaryContactIds.length > 0) {
          setSelectedRegisterContacts(primaryContactIds);
        } else if (validContacts.length > 0) {
          setSelectedRegisterContacts([validContacts[0].id]);
        } else {
          setSelectedRegisterContacts([]);
        }
        setRegisterServiceType('Adhoc');
        setRegisterRate('15');
        const aiSummaryNotes = getAiSummaryNotesFromActivity(callActivity);
        const initialNotes =
          aiSummaryNotes && isBoilerplateCallNotes(callActivity?.notes)
            ? aiSummaryNotes
            : callActivity?.notes || aiSummaryNotes || '';
        setIsAiPreFilled(Boolean(aiSummaryNotes && initialNotes === aiSummaryNotes));

        form.reset({
            outcome: initialOutcome || '',
            notes: initialNotes,
            targetEmail: '',
            targetPhone: '',
            sendEmail: true,
            sendSms: true,
            cc: '',
            bcc: '',
            subject: '',
        });
        
        // Fetch playbook for the current stage
        const fetchPlaybook = async () => {
          if (!lead.status) return;
          try {
             const pbRef = collection(db, 'playbooks');
             const q = query(pbRef, where('stage', '==', lead.status));
             const snapshot = await getDocs(q);
             if (!snapshot.empty) {
               setPlaybook({ id: snapshot.docs[0].id, ...snapshot.docs[0].data() } as Playbook);
             } else {
               setPlaybook(null);
             }
          } catch (e) {
            console.error('Error fetching playbook', e);
          }
        };
        fetchPlaybook();
    }
  }, [isOpen, callActivity, form, lead.status]);

  const [franchiseeDetails, setFranchiseeDetails] = useState<any | null>(null);
  const [isAiPreFilled, setIsAiPreFilled] = useState(false);
  const availableAiSummaryNotes = useMemo(() => getAiSummaryNotesFromActivity(callActivity), [callActivity]);

  useEffect(() => {
    const fetchFranchisee = async () => {
      if (!lead?.franchisee_id && !lead?.franchisee) {
        setFranchiseeDetails(null);
        return;
      }
      try {
        let fDocData = null;
        if (lead.franchisee_id) {
          const fIdStr = String(lead.franchisee_id);
          const fDoc = await getDoc(doc(db, 'franchisees', fIdStr));
          if (fDoc.exists()) {
            fDocData = { id: fDoc.id, ...fDoc.data() };
          } else {
            const q1 = query(collection(db, 'franchisees'), where('internalId', '==', fIdStr));
            const qSnap1 = await getDocs(q1);
            if (!qSnap1.empty) {
              fDocData = { id: qSnap1.docs[0].id, ...qSnap1.docs[0].data() };
            } else {
              const q2 = query(collection(db, 'franchisees'), where('internalId', '==', Number(lead.franchisee_id)));
              const qSnap2 = await getDocs(q2);
              if (!qSnap2.empty) {
                fDocData = { id: qSnap2.docs[0].id, ...qSnap2.docs[0].data() };
              }
            }
          }
        }
        if (!fDocData && lead.franchisee) {
          const q = query(collection(db, 'franchisees'), where('name', '==', lead.franchisee));
          const qSnap = await getDocs(q);
          if (!qSnap.empty) {
            fDocData = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
          }
        }
        setFranchiseeDetails(fDocData);
      } catch (e) {
        console.error('Error fetching franchisee in post call outcome dialog:', e);
      }
    };
    fetchFranchisee();
  }, [lead?.franchisee_id, lead?.franchisee]);

  const compilePlaceholders = useCallback((text: string) => {
    if (!text) return '';
    let result = text;
    
    const primaryContact = lead.contacts?.find((c: any) => c.isPrimary) || lead.contacts?.[0];
    const contactName = primaryContact?.name || lead.companyName || 'Valued Customer';
    const contactFirstName = primaryContact?.firstName || contactName.split(' ')[0] || contactName;

    const salesRep = lead.salesRepAssigned || userProfile?.displayName || userProfile?.name || 'MailPlus Representative';
    const franchiseeName = franchiseeDetails?.name || franchiseeDetails?.mainContact || lead.franchisee || userProfile?.franchisee || 'MailPlus';
    const franchiseeContact = franchiseeDetails?.mainContact || franchiseeDetails?.name || lead.franchisee || franchiseeName;
    const franchiseeEmail = franchiseeDetails?.email || (lead as any).franchiseeEmail || 'sales@mailplus.com.au';
    const franchiseeMobile = franchiseeDetails?.mobile || franchiseeDetails?.phone || (lead as any).franchiseeMobile || '';

    const companyName = lead.companyName || 'your company';
    const city = lead.address?.city || lead.city || '';

    const bookingLink = lead.bookingUrlId ? `https://prospectplus.com.au/book/${lead.bookingUrlId}` : '';
    const generalBookingLink = lead.generalBookingUrlId ? `https://prospectplus.com.au/book/${lead.generalBookingUrlId}` : '';
    const scfLink = lead.dynamicScfUrl || (lead.id ? `https://prospectplus.com.au/scf/${lead.id}` : '');
    const encryptedId = lead.id ? encryptLeadId(lead.id) : '';
    const sofLink = lead.sofLink || (lead as any).standingOrderFormLink || (lead.id ? `https://prospectplus.com.au/sof/${encryptedId}` : '');
    const regLink = (lead as any).localMileRegistrationLink || (lead.id ? `https://prospectplus.com.au/localmile-registration/${lead.id}` : '');
    const actLink = primaryContact?.localMilePlusAuthLink || (lead as any).localMileActivationLink || '';
    const securityCode = primaryContact?.securityCode || (lead as any).securityCode || (lead as any).localMileSecurityCode || '';

    result = replaceTemplatePlaceholders(result, {
      lead: lead,
      contact: { ...primaryContact, name: contactName, firstName: contactFirstName, localMilePlusAuthLink: actLink, securityCode },
      accountManager: {
        name: lead.accountManagerAssigned || salesRep,
        mobile: accountManagerMobile || (lead as any).accountManagerMobile || '',
        calendly: accountManagerCalendly || (lead as any).salesRepAssignedCalendlyLink || ''
      },
      currentUser: {
        name: extractUserName(userProfile || user),
        aircallNumber: extractUserAircallNumber(userProfile)
      },
      fuelSurchargeRate: currentFuelSurchargeRate,
      salesRep: salesRep,
      franchisee: {
        name: franchiseeName,
        mainContact: franchiseeContact,
        email: franchiseeEmail,
        mobile: franchiseeMobile
      },
      scheduledServiceDate: (lead as any).scheduledServiceDate || '',
      customLinks: {
        bookingUrlId: lead.bookingUrlId || '',
        generalBookingUrlId: lead.generalBookingUrlId || '',
        scfLink,
        sofLink,
        localMileLink: regLink,
        localMileActivationLink: actLink,
        localMileSecurityCode: securityCode
      }
    });

    return result;
  }, [lead, user, userProfile, franchiseeDetails, currentFuelSurchargeRate]);

  const applyTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const found = marketingTemplates.find(t => t.id === templateId);
    if (found) {
      if (found.subject) {
        form.setValue('subject', compilePlaceholders(found.subject));
      }
      const bodyContent = found.body || (found as any).html || (found as any).content || (found as any).templateHtml || '';
      if (bodyContent) {
        setEditableEmailBody(compilePlaceholders(bodyContent));
      }
    } else if (templateId) {
      getDoc(doc(db, 'marketing_templates', templateId)).then(docSnap => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data?.subject) form.setValue('subject', compilePlaceholders(data.subject));
          const bodyContent = data?.body || data?.html || data?.content || data?.templateHtml || '';
          if (bodyContent) setEditableEmailBody(compilePlaceholders(bodyContent));
        }
      }).catch(console.error);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    async function fetchTemplatesAndCampaigns() {
      try {
        const [templatesSnap, campaignsSnap] = await Promise.all([
          getDocs(collection(db, 'marketing_templates')),
          getDocs(collection(db, 'marketing_campaigns'))
        ]);
        const loadedTemplates = templatesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        setMarketingTemplates(loadedTemplates);
        setMarketingCampaigns(campaignsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)));

        // If template ID was already selected or defaulted, apply it now with loaded templates
        if (selectedTemplateId) {
          const found = loadedTemplates.find(t => t.id === selectedTemplateId);
          if (found) {
            if (found.subject) form.setValue('subject', compilePlaceholders(found.subject));
            const bodyContent = found.body || found.html || found.content || found.templateHtml || '';
            if (bodyContent) setEditableEmailBody(compilePlaceholders(bodyContent));
          }
        }
      } catch (e) {
        console.error("Error fetching marketing templates or campaigns", e);
      }
    }
    fetchTemplatesAndCampaigns();
  }, [isOpen, selectedTemplateId, compilePlaceholders, form]);

  useEffect(() => {
    if (!isOpen || !outcome) return;
    const activeRole = userProfile?.activeRole;
    const isUserRole = activeRole === 'user' || activeRole?.toLowerCase() === 'user';

    if (outcome === 'Email Interested' || outcome === 'Email Brush-Off' || outcome === 'Email Brush Off') {
      if (isUserRole || !selectedTemplateId) {
        applyTemplate('ZNI8yZ4PP5Q7UawHhbZh');
      }
    } else if (!isUserRole && outcome === 'LOST - No Response') {
      applyTemplate('IxIOJNAExBaWNsnKfHs0');
    } else if (!isUserRole && outcome === 'Lost - Out of Territory') {
      const found = marketingTemplates.find(t => t.name === 'Sales - Out of Territory');
      if (found) {
        applyTemplate(found.id);
      }
    } else if (!isUserRole && outcome === 'No Answer') {
      const found = marketingTemplates.find(t => t.name === 'No Answer - ShipMate Info' || t.name.toLowerCase().includes('no answer - shipmate'));
      if (found) {
        applyTemplate(found.id);
      } else {
        form.setValue('subject', compilePlaceholders('Your MailPlus enquiry'));
        setEditableEmailBody(compilePlaceholders(DEFAULT_NO_ANSWER_SHIPMATE_HTML));
      }
    }
  }, [isOpen, outcome, userProfile, marketingTemplates]);

  useEffect(() => {
    async function fetchTemplateSubject() {
      if (!isOpen || !outcome) return;
      const activeRole = userProfile?.activeRole;
      const isUserRole = activeRole === 'user' || activeRole?.toLowerCase() === 'user';
      if (isUserRole) return;
      
      if (outcome === 'LOST - No Response') {
        try {
          const docRef = doc(db, 'marketing_templates', 'IxIOJNAExBaWNsnKfHs0');
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const subj = docSnap.data()?.subject || 'Outbound Update';
            form.setValue('subject', compilePlaceholders(subj));
          }
        } catch (e) {
          console.error("Error fetching No Response template subject:", e);
        }
      } else if (outcome === 'Lost - Out of Territory') {
        try {
          const templatesRef = collection(db, 'marketing_templates');
          const q = query(templatesRef, where('name', '==', 'Sales - Out of Territory'));
          const querySnapshot = await getDocs(q);
          if (!querySnapshot.empty) {
            const subj = querySnapshot.docs[0].data()?.subject || 'Outbound Update';
            form.setValue('subject', compilePlaceholders(subj));
          }
        } catch (e) {
          console.error("Error fetching Out of Territory template subject:", e);
        }
      } else if (outcome === 'No Answer') {
        try {
          const templatesRef = collection(db, 'marketing_templates');
          const q = query(templatesRef, where('name', '==', 'No Answer - ShipMate Info'));
          const querySnapshot = await getDocs(q);
          if (!querySnapshot.empty) {
            const subj = querySnapshot.docs[0].data()?.subject || 'Your MailPlus enquiry';
            form.setValue('subject', compilePlaceholders(subj));
          } else {
            form.setValue('subject', compilePlaceholders('Your MailPlus enquiry'));
          }
        } catch (e) {
          console.error("Error fetching No Answer template subject:", e);
          form.setValue('subject', compilePlaceholders('Your MailPlus enquiry'));
        }
      }
    }
    fetchTemplateSubject();
  }, [isOpen, outcome, form, compilePlaceholders, userProfile]);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;

    const fetchAllContacts = async () => {
      const emails: { email: string; label: string; name: string }[] = [];

      if (lead?.customerServiceEmail) {
        emails.push({ email: lead.customerServiceEmail, label: 'Company Email', name: lead.companyName || 'Valued Customer' });
      }

      lead?.contacts?.forEach(c => {
        if (c.email) {
          emails.push({ email: c.email, label: c.name || 'Contact', name: c.name || 'Valued Customer' });
        }
      });

      try {
        if (lead?.id) {
          const contactsRef = collection(db, 'leads', lead.id, 'contacts');
          const snap = await getDocs(contactsRef);
          snap.docs.forEach(docSnap => {
            const data = docSnap.data();
            if (data.email) {
              const fullName = data.name || ([data.firstName, data.lastName].filter(Boolean).join(' ')) || 'Contact';
              emails.push({
                email: data.email,
                label: fullName,
                name: fullName
              });
            }
          });
        }

        const compId = (lead as any)?.companyId;
        if (compId) {
          const companyContactsRef = collection(db, 'companies', compId, 'contacts');
          const compSnap = await getDocs(companyContactsRef);
          compSnap.docs.forEach(docSnap => {
            const data = docSnap.data();
            if (data.email) {
              const fullName = data.name || ([data.firstName, data.lastName].filter(Boolean).join(' ')) || 'Company Contact';
              emails.push({
                email: data.email,
                label: fullName,
                name: fullName
              });
            }
          });
        }
      } catch (err) {
        console.error("Error fetching contacts subcollection:", err);
      }

      if (!isMounted) return;

      const uniqueMap = new Map<string, { email: string; label: string; name: string }>();
      emails.forEach(item => {
        const lower = item.email.trim().toLowerCase();
        if (lower && !uniqueMap.has(lower)) {
          uniqueMap.set(lower, { ...item, email: item.email.trim() });
        }
      });

      const unique = Array.from(uniqueMap.values());
      setUniqueEmails(unique);

      if (unique.length === 1 && !form.getValues('targetEmail')) {
        form.setValue('targetEmail', unique[0].email);
      }
    };

    fetchAllContacts();

    const resolveAmEmail = async () => {
      const amAssigned = lead?.accountManagerAssigned;
      if (!amAssigned) {
        setAccountManagerEmail('');
        setAccountManagerMobile('');
        setAccountManagerCalendly('');
        return;
      }
      try {
        const usersRef = collection(db, 'users');
        const qAll = query(usersRef);
        const snapAll = await getDocs(qAll);
        const name = amAssigned.toLowerCase().trim();
        const found = snapAll.docs.find(d => {
          const data = d.data();
          const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
          const dispName = (data.displayName || '').toLowerCase();
          const emailName = (data.email || '').split('@')[0].toLowerCase();
          return fullName === name || dispName === name || emailName === name || d.id.toLowerCase() === name || (data.email || '').toLowerCase() === name;
        });
        if (found) {
          const data = found.data();
          setAccountManagerEmail(data.email || '');
          setAccountManagerMobile(data.mobileNumber || data.mobile || data.phoneNumber || data.phone || data.aircallPhoneNumber || '');
          setAccountManagerCalendly(data.calendlyLink || data.calendly || (lead as any).salesRepAssignedCalendlyLink || '');
        } else {
          setAccountManagerEmail('');
          setAccountManagerMobile('');
          setAccountManagerCalendly((lead as any).salesRepAssignedCalendlyLink || '');
        }
      } catch (error) {
        console.error("Error resolving AM details", error);
      }
    };
    resolveAmEmail();

    const phones: {phone: string, label: string, name: string}[] = [];
    if (lead.customerPhone) {
        phones.push({ phone: lead.customerPhone, label: 'Company Phone', name: lead.companyName });
    }
    lead.contacts?.forEach(c => {
        if (c.phone) {
            phones.push({ phone: c.phone, label: c.name || 'Contact', name: c.name || 'there' });
        }
    });
    const uniqueP = Array.from(new Map(phones.map(item => [item.phone, item])).values());
    setUniquePhones(uniqueP);
    
    if (uniqueP.length === 1 && !form.getValues('targetPhone')) {
        form.setValue('targetPhone', uniqueP[0].phone);
    }
  }, [isOpen, lead, form]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (!user) {
        toast({
            variant: 'destructive',
            title: 'Authentication Error',
            description: 'Could not identify the current user.',
        });
        return;
    }

    const isLostOutcome = outcomeGroups["Lost / Disqualified"].includes(values.outcome);
    if (userProfile?.activeRole === 'user' && isLostOutcome && !isLpoExemptOutcome(values.outcome)) {
        if (!hasMyPostBusinessAccount || !parcelVolumeGreaterThan20) {
            toast({
                variant: 'destructive',
                title: 'Parting LPO Questions Required',
                description: 'You must answer both required parting questions (MyPost Business Account and Weekly Parcel Volume 20+ per week) before logging a Lost outcome.',
            });
            return;
        }
    }

    if (values.outcome === 'Register Now' || values.outcome === 'Register') {
        if (!lead.leadType && !tempLeadType) {
            toast({
                variant: 'destructive',
                title: 'Lead Type Required',
                description: 'Please select a lead type before registering.',
            });
            return;
        }
        const validRegisterContacts = selectedRegisterContacts.filter((contactId) => {
            const c = lead.contacts?.find((ct) => ct.id === contactId);
            return Boolean(c?.name?.trim() && c?.email?.trim());
        });
        if (validRegisterContacts.length === 0) {
            toast({
                variant: 'destructive',
                title: 'No Valid Contacts Selected',
                description: 'Please select at least one contact with a valid name and email address for LocalMile access.',
            });
            return;
        }
        if (!registerRate || isNaN(parseFloat(registerRate))) {
            toast({
                variant: 'destructive',
                title: 'Invalid Rate',
                description: 'Please enter a valid rate number.',
            });
            return;
        }
    }

    const isUserRoleSubmitted = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user';
    const isEmailOutcomeSubmitted = (values.outcome === 'Email Interested' || values.outcome === 'Email Brush-Off' || values.outcome === 'Email Brush Off') ||
      (!isUserRoleSubmitted && (values.outcome === 'LOST - No Response' || values.outcome === 'Lost - Out of Territory' || values.outcome === 'No Answer'));

    if (isEmailOutcomeSubmitted && values.sendEmail && uniqueEmails.length > 0 && !values.targetEmail) {
        form.setError('targetEmail', { type: 'manual', message: 'Please select an email address.' });
        return;
    }
    
    const mappedStatusObj = REVERSE_OUTCOME_TO_STATUS_MAP[values.outcome];
    const targetStatus = mappedStatusObj?.status || lead.status;
    const isTargetLost = isLostOutcome || isLostLeadStatus(targetStatus) || isLostLeadStatus(values.outcome);

    if (isTargetLost && isAccountManagerUser(userProfile) && !pendingOutcomeValues) {
        try {
            const { pendingAppointments, pendingTasks: tasks } = await getPendingItemsForLead(lead.id, lead);
            if (pendingAppointments.length > 0) {
                setPendingAppts(pendingAppointments);
                setPendingTasks(tasks);
                setPendingLostStatus(targetStatus || 'Lost');
                setPendingOutcomeValues(values);
                setPendingItemsModalOpen(true);
                return;
            }
        } catch (e) {
            console.error('Error checking pending items for lost lead:', e);
        }
    }

    setFirebaseDuration(null);
    setSubmissionState('saving_outcome');

    try {
        const firebaseStartTime = performance.now();
        let newStatus: LeadStatus | undefined = lead.status;
        
        // 1. Prepare NetSuite outcome sync promise
        const nsOutcomePromise = sendFieldSalesOutcomeToNetSuite({
            leadId: lead.id,
            outcome: values.outcome,
            linkedSalesRep: lead.salesRepAssigned || 'Unassigned',
            processedBy: user.displayName || lead.dialerAssigned || 'Unknown'
        });

        // 2. Prepare Firebase call logging promise
        const logCallPromise = logCallActivity(
            lead.id,
            {
                outcome: values.outcome,
                notes: values.notes || '',
                author: user.displayName || 'Unknown',
                salesRecordInternalId: lead.salesRecordInternalId,
                userRole: userProfile?.activeRole || userProfile?.role || 'user'
            }
        );

        // 3. Prepare extra Firestore metadata updates
        const isLost = outcomeGroups["Lost / Disqualified"].includes(values.outcome);
        const extraFirestorePromises: Promise<any>[] = [];

        if (isLost && selectedThemeId) {
            const activeThemesList = getMergedCancellationHierarchy(cancellationThemes);
            const selectedThemeObj = activeThemesList.find(t => String(t.id) === String(selectedThemeId));
            const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => String(w.id) === String(selectedWhyId));
            const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => String(r.id) === String(selectedReasonId));

            const nowIso = new Date().toISOString();
            const processedByAuthor = user?.displayName || userProfile?.displayName || user?.email || 'User';
            extraFirestorePromises.push(
                updateDoc(doc(db, 'leads', lead.id), {
                    cancellationTheme: selectedThemeObj?.name || '',
                    cancellationThemeId: selectedThemeId,
                    cancellationCategory: selectedWhyObj?.name || '',
                    cancellationWhyId: selectedWhyId,
                    cancellationReason: selectedReasonObj?.name || '',
                    cancellationReasonId: selectedReasonId,
                    cancellationdate: nowIso.split('T')[0],
                    cancellationProcessedAt: nowIso,
                    cancellationProcessedBy: processedByAuthor,
                })
            );
        }

        const effectiveHasAccount = hasMyPostBusinessAccount || lead.hasMyPostBusinessAccount || 'No';
        const effectiveParcelVol = parcelVolumeGreaterThan20 || lead.parcelVolumeGreaterThan20 || 'No';
        const carrierValue = selectedCarriers.join(', ');

        if (hasMyPostBusinessAccount || parcelVolumeGreaterThan20 || selectedCarriers.length > 0) {
            extraFirestorePromises.push(
                updateDoc(doc(db, 'leads', lead.id), {
                    hasMyPostBusinessAccount: effectiveHasAccount,
                    parcelVolumeGreaterThan20: effectiveParcelVol,
                    ...(selectedCarriers.length > 0 ? { currentCarrier: carrierValue } : {})
                })
            );
        }

        if (pushToLpoPlusRequested) {
            const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
            const author = user?.displayName || user?.email || 'System';

            extraFirestorePromises.push(
                updateLeadDetails(lead.id, lead, {
                    lpoPlusOpportunity: true,
                    status: 'LPO Opportunity',
                    customerStatus: 'LPO Opportunity',
                    bucket: 'lpo_plus'
                }).then(() => logBucketChange(lead.id, oldBucket, 'lpo_plus', author))
            );
            logActivity(lead.id, {
                type: 'Update',
                notes: `Pushed to LPO.Plus via Log Outcome dialog. Status changed to LPO Opportunity and bucket moved to LPO.Plus.`,
                author
            });
            toast({
                title: 'Pushed to LPO.Plus',
                description: `Lead ${lead.companyName} is now in LPO.Plus Opportunities.`
            });
        }

        // 4. Execution of Register Now / Register process inline or regular outcome processing
        if (values.outcome === 'Register Now' || values.outcome === 'Register') {
            if (tempLeadType && tempLeadType !== lead.leadType) {
                extraFirestorePromises.push(updateLeadDetails(lead.id, lead, { leadType: tempLeadType }));
            }

            const selectedContactsInfo: any[] = [];
            const contactUpdatePromises: Promise<any>[] = [];
            selectedRegisterContacts.forEach((contactId) => {
                const c = lead.contacts?.find(c => c.id === contactId);
                if (c) {
                    selectedContactsInfo.push({
                        id: c.id,
                        name: c.name || '',
                        email: c.email || '',
                        phone: c.phone || '',
                    });
                }
                contactUpdatePromises.push(updateContactSendEmail(lead.id, contactId));
                contactUpdatePromises.push(updateContactInLead(lead.id, contactId, { accessToLocalMile: 'yes' }));
            });

            const contact = selectedContactsInfo[0] || {};
            const numericRate = parseFloat(registerRate) || 15;

            const trialPromise = initiateLocalMileTrial({
                leadId: lead.id,
                serviceType: registerServiceType,
                rate: numericRate,
                contactFirstName: contact.name,
                contactEmail: contact.email,
                contactPhone: contact.phone,
                userEmail: user?.email || undefined,
                userName: user?.displayName || undefined,
                accountManagerName: lead.accountManagerAssigned
            });

            // Execute NetSuite calls and Firestore updates concurrently
            const [nsResult, loggedStatus, regResult] = await Promise.all([
                nsOutcomePromise,
                logCallPromise,
                trialPromise,
                Promise.all(contactUpdatePromises),
                Promise.all(extraFirestorePromises)
            ]);
            newStatus = loggedStatus as LeadStatus;

            if (nsResult.success) {
                setSyncMessage("Successfully synced with NetSuite.");
            } else {
                setSyncMessage(`Note: Data saved locally but NetSuite sync failed: ${nsResult.message}`);
            }

            if (regResult.success) {
                toast({ title: 'Success', description: 'LocalMile trial initiated and synced with NetSuite.' });
                
                const postTrialPromises: Promise<any>[] = [];
                if (contact.id && regResult.localMilePlusAuthLink && regResult.securityCode) {
                    postTrialPromises.push(
                        updateContactInLead(lead.id, contact.id, {
                            localMilePlusAuthLink: regResult.localMilePlusAuthLink,
                            securityCode: regResult.securityCode
                        })
                    );
                }

                const isOutbound = lead.bucket === 'outbound';
                const nowIso = new Date().toISOString();
                const regPmpoRate = regResult.localmilePMPORate !== undefined 
                    ? (parseFloat(String(regResult.localmilePMPORate)) || numericRate)
                    : numericRate;

                postTrialPromises.push(
                    updateLeadDetails(lead.id, lead, {
                        status: 'LocalMile Opportunity',
                        customerStatus: 'LocalMile Opportunity',
                        serviceType: registerServiceType,
                        rate: numericRate,
                        pmpoRate: regPmpoRate,
                        dateRegistrationSent: nowIso,
                        registrationSentAt: nowIso,
                        ...(!isOutbound ? {
                            bucket: 'account_manager',
                        } : {}),
                        localMileTrialsRemaining: 5,
                        ...(regResult.services ? { services: regResult.services } : {}),
                        ...(regResult.localmilePMPOInternalID ? { localmilePMPOInternalID: String(regResult.localmilePMPOInternalID) } : {}),
                        ...(regResult.localmileTrialInternalID ? { localmileTrialInternalID: String(regResult.localmileTrialInternalID) } : {}),
                        ...(regResult.localmilePMPORate !== undefined ? { localmilePMPORate: regPmpoRate } : {})
                    })
                );
                postTrialPromises.push(
                    logActivity(lead.id, {
                        type: 'Update',
                        notes: `Initiated LocalMile Trial (${registerServiceType} at $${numericRate})`,
                        author: user?.displayName || 'Unknown'
                    })
                );
                await Promise.all(postTrialPromises);
            } else {
                console.error('[LocalMile Trial] Error during submission:', regResult.message);
                toast({
                    variant: 'destructive',
                    title: 'LocalMile Trial Warning',
                    description: regResult.message || 'Could not initiate LocalMile trial with NetSuite.',
                });
            }
        } else {
            // For non-register outcomes, execute NS sync, call activity logging, and extra updates concurrently
            const [nsResult, loggedStatus] = await Promise.all([
                nsOutcomePromise,
                logCallPromise,
                Promise.all(extraFirestorePromises)
            ]);
            newStatus = loggedStatus as LeadStatus;

            if (nsResult.success) {
                setSyncMessage("Successfully synced with NetSuite.");
            } else {
                setSyncMessage(`Note: Data saved locally but NetSuite sync failed: ${nsResult.message}`);
            }

            if (isLost || newStatus === 'Lost' || newStatus === 'Lost Customer' || newStatus?.toLowerCase().includes('lost') || isLostLeadStatus(newStatus)) {
                const resolvedNsId = String(
                    (lead as any)?.netsuiteId ||
                    lead.internalid ||
                    lead.internalId ||
                    (lead as any)?.customerEntityId ||
                    (/^\d+$/.test(String(lead.id).trim()) ? String(lead.id).trim() : '')
                ).trim();
                deactivateMailPlusCustomerForLead(
                    lead.id,
                    resolvedNsId || undefined,
                    user?.displayName || user?.email || 'User'
                ).catch(err => {
                    console.error("Failed to deactivate MailPlus lead/customer during outcome save:", err);
                });

                deactivateLocalMileAccessForLead(lead.id, lead.contacts).catch(err => {
                    console.error("Failed to deactivate LocalMile access during outcome save:", err);
                });

                if (selectedChildLeadIds.size > 0) {
                    const activeThemesList = getMergedCancellationHierarchy(cancellationThemes);
                    const selectedThemeObj = activeThemesList.find(t => String(t.id) === String(selectedThemeId));
                    const selectedWhyObj = selectedThemeObj?.whys?.find((w: any) => String(w.id) === String(selectedWhyId));
                    const selectedReasonObj = selectedWhyObj?.reasons?.find((r: any) => String(r.id) === String(selectedReasonId));
                    
                    await processMultiSiteLostChildLeads(
                        (newStatus || 'Lost') as LeadStatus,
                        {
                            cancellationTheme: selectedThemeObj?.name || '',
                            cancellationThemeId: selectedThemeId,
                            cancellationCategory: selectedWhyObj?.name || '',
                            cancellationWhyId: selectedWhyId,
                            cancellationReason: selectedReasonObj?.name || '',
                            cancellationReasonId: selectedReasonId,
                        },
                        values.outcome,
                        values.notes
                    );
                }
            }
        }
        
        const firebaseEndTime = performance.now();
        setFirebaseDuration((firebaseEndTime - firebaseStartTime) / 1000);

        // Special handling for Qualified - Call Back/Send Info & Call Back/Follow-up
        if ((values.outcome === 'Qualified - Call Back/Send Info' || values.outcome === 'Call Back/Follow-up') && values.callBackDateTime) {
            const callBackIso = new Date(values.callBackDateTime).toISOString();
            const actionText = values.outcome === 'Qualified - Call Back/Send Info' ? 'Call Back / Send Info' : 'Call Back / Follow-up';
            
            await updateDoc(doc(db, 'leads', lead.id), { 
                followUpDate: callBackIso,
                nextBestAction: actionText
            });

            const createdTask = await addTaskToLead(lead.id, {
                title: actionText,
                dueDate: callBackIso,
                author: userProfile?.displayName || user?.displayName || 'System',
                durationMinutes: 30,
            });

            const userEmail = userProfile?.email || user?.email || '';
            const userId = userProfile?.uid || user?.uid || '';
            if (userId && userEmail) {
                try {
                    const syncRes = await fetch('/api/tasks/outlook-sync', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action: 'create',
                            userId,
                            userEmail,
                            title: actionText,
                            dueDate: callBackIso,
                            durationMinutes: 30,
                            leadId: lead.id,
                            leadName: lead.companyName,
                        })
                    });
                    const syncData = await syncRes.json();
                    if (syncData.synced && syncData.outlookEventId) {
                        await updateTaskInLead(lead.id, createdTask.id, { outlookEventId: syncData.outlookEventId });
                    }
                } catch (syncErr) {
                    console.error("Outlook sync error in post-call dialog:", syncErr);
                }
            }
        }

        // Special handling for Future Follow-up
        if (values.outcome === 'Future Follow-up') {
            const period = values.followUpPeriod || '6_months';
            const d = new Date();
            if (period === '1_month') {
                d.setMonth(d.getMonth() + 1);
            } else if (period === '3_months') {
                d.setMonth(d.getMonth() + 3);
            } else if (period === '6_months') {
                d.setMonth(d.getMonth() + 6);
            } else if (period === 'custom' && values.followUpDate) {
                const customD = new Date(values.followUpDate);
                if (!isNaN(customD.getTime())) {
                    d.setTime(customD.getTime());
                } else {
                    d.setMonth(d.getMonth() + 6);
                }
            } else {
                d.setMonth(d.getMonth() + 6);
            }
            const followUpIso = d.toISOString();
            
            const activeRoleStr = String(userProfile?.activeRole || userProfile?.role || 'user').toLowerCase().trim();
            const dialerRoles = ['dialer', 'dialers', 'lead gen', 'lead_gen', 'leadgen', 'user'];
            const isDialerUser = dialerRoles.includes(activeRoleStr);

            const isLocalMileOpp = (lead.status === 'LocalMile Opportunity' || lead.customerStatus === 'LocalMile Opportunity') && isDialerUser;
            await updateDoc(doc(db, 'leads', lead.id), { 
                followUpDate: followUpIso,
                ...(!isLocalMileOpp ? { customerStatus: 'Future Follow-up' } : {})
            });

            const taskTitle = `Future Follow-up: Re-contact Lead`;
            const createdFollowUpTask = await addTaskToLead(lead.id, {
                title: taskTitle,
                dueDate: followUpIso,
                author: userProfile?.displayName || user?.displayName || 'System',
                durationMinutes: 30,
            });

            const userEmail = userProfile?.email || user?.email || '';
            const userId = userProfile?.uid || user?.uid || '';
            if (userId && userEmail) {
                try {
                    const syncRes = await fetch('/api/tasks/outlook-sync', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action: 'create',
                            userId,
                            userEmail,
                            title: taskTitle,
                            dueDate: followUpIso,
                            durationMinutes: 30,
                            leadId: lead.id,
                            leadName: lead.companyName,
                        })
                    });
                    const syncData = await syncRes.json();
                    if (syncData.synced && syncData.outlookEventId) {
                        await updateTaskInLead(lead.id, createdFollowUpTask.id, { outlookEventId: syncData.outlookEventId });
                    }
                } catch (syncErr) {
                    console.error("Outlook sync error in post-call follow-up task:", syncErr);
                }
            }
        }

        // Special handling for SMS on No Answer for Account Managers / non-user roles
        if (!isUserRoleSubmitted && values.outcome === 'No Answer' && values.sendSms) {
            const targetPhone = values.targetPhone || uniquePhones[0]?.phone;
            if (targetPhone) {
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
                            to: targetPhone,
                            message: getSmsPreview(),
                            leadId: lead.id,
                            author: user.displayName || userProfile?.name || 'System'
                        })
                    });

                    const smsResult = await res.json();
                    if (res.ok && smsResult.success) {
                        toast({ title: 'SMS Sent', description: "Automatic 'Missed Call' SMS sent successfully." });
                    } else if (res.status === 429) {
                        toast({ variant: 'destructive', title: 'Rate Limit Reached', description: smsResult.message || 'SMS rate limit exceeded. Please wait.' });
                    } else {
                        toast({ variant: 'destructive', title: 'SMS Failed', description: smsResult.message || 'Failed to send No Answer SMS.' });
                    }
                } catch (e: any) {
                    console.error('Error sending No Answer SMS:', e);
                    toast({ variant: 'destructive', title: 'SMS Error', description: e.message || 'Error sending No Answer SMS.' });
                }
            } else if (uniquePhones.length > 0) {
                toast({ variant: 'destructive', title: 'No Phone Selected', description: 'Could not send the No Answer SMS.' });
            }
        }

        // Special handling for Email outcomes
        if (isEmailOutcomeSubmitted && values.sendEmail) {
            const targetEmail = values.targetEmail;
            const targetEmailObj = uniqueEmails.find(e => e.email === targetEmail);
            const contactName = targetEmailObj ? targetEmailObj.name : '';

            let templateIdToUse = selectedTemplateId;
            if (!templateIdToUse) {
                if (values.outcome === 'LOST - No Response') {
                    templateIdToUse = 'IxIOJNAExBaWNsnKfHs0';
                } else if (values.outcome === 'Lost - Out of Territory') {
                    const found = marketingTemplates.find(t => t.name === 'Sales - Out of Territory');
                    templateIdToUse = found?.id || 'ZNI8yZ4PP5Q7UawHhbZh';
                } else if (values.outcome === 'No Answer') {
                    const found = marketingTemplates.find(t => t.name === 'No Answer - ShipMate Info' || t.name.toLowerCase().includes('no answer - shipmate'));
                    templateIdToUse = found?.id || 'no_answer_shipmate_info';
                } else {
                    templateIdToUse = 'ZNI8yZ4PP5Q7UawHhbZh';
                }
            }

            if (targetEmail) {
                try {
                    const response = await fetch('/api/campaigns/send-direct', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            leadIds: [lead.id],
                            templateId: templateIdToUse,
                            targetEmail: targetEmail,
                            cc: values.cc || undefined,
                            bcc: values.bcc || undefined,
                            customSubject: values.subject || undefined,
                            customHtml: editableEmailBody || undefined,
                            customSenderEmail: isUserRoleSubmitted ? 'localmile@mailplus.com.au' : (user?.email?.endsWith('@mailplus.com.au') ? user.email : undefined),
                            overrideContactName: contactName
                        })
                    });
                    const result = await response.json();
                    if (!result.success) {
                        console.error(`Failed to send ${values.outcome} email`, result.message);
                        toast({ variant: 'destructive', title: 'Email Error', description: result.message || 'Failed to send email.' });
                    } else {
                        toast({ title: 'Email Sent', description: `${values.outcome} email was sent successfully.` });
                    }
                } catch (e: any) {
                    console.error(`Error sending ${values.outcome} email:`, e);
                    toast({ variant: 'destructive', title: 'Email Error', description: e.message || 'Error sending email.' });
                }
            } else {
                toast({ variant: 'destructive', title: 'No Email Found', description: 'Could not find a valid email address to send the email to.' });
            }
        }

        setSubmissionState('complete');

        const outcomeLower = (values.outcome || '').toLowerCase();
        const statusLower = (newStatus || '').toLowerCase();
        if (
            outcomeLower.includes('won') ||
            outcomeLower.includes('signed') ||
            outcomeLower.includes('register') ||
            statusLower.includes('won') ||
            statusLower.includes('signed') ||
            statusLower.includes('customer')
        ) {
            triggerVictoryConfetti();
        }

        onOutcomeLogged(newStatus, values.outcome); 


    } catch (error: any) {
        setSubmissionState('error');
        console.error("Failed to save call outcome:", error);
        toast({
            variant: 'destructive',
            title: 'Save Failed',
            description: 'Could not save the call outcome. Please try again.',
        });
    }
  }

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => {
        if (!open) resetAndClose();
    }}>
      <DialogContent
        className="sm:max-w-xl max-h-[90vh] overflow-y-auto"
        onInteractOutside={(e) => {
            if (submissionState !== 'idle' && submissionState !== 'error' && submissionState !== 'complete') {
                e.preventDefault();
            }
        }}
      >
        <DialogHeader>
          <DialogTitle>Stage Guidance & Outcome</DialogTitle>
          <DialogDescription>
            {lead.companyName} is currently in <strong>{lead.status}</strong>.
          </DialogDescription>
          <CallAttemptBadge attempts={leadAttemptsCount} variant="banner" className="mt-2" />
        </DialogHeader>
        
        {submissionState === 'idle' || submissionState === 'error' ? (
          <div className="space-y-4">
             {playbook && (
               <div className="bg-primary/10 border border-primary/20 rounded-md p-4 text-sm mb-4">
                 <h4 className="font-semibold text-primary flex items-center gap-2 mb-2">
                   <BookOpen className="h-4 w-4" /> Playbook: {lead.status}
                 </h4>
                 <p className="text-muted-foreground mb-3">{playbook.script}</p>
                 
                 {playbook.mandatoryFields?.length > 0 && (
                   <div className="mb-2">
                     <span className="font-semibold">Must Cover: </span>
                     {playbook.mandatoryFields.join(', ')}
                   </div>
                 )}
                 {playbook.resources?.length > 0 && (
                   <div className="flex gap-2 text-xs">
                     <span className="font-semibold">Resources: </span>
                     {playbook.resources.map((r, i) => (
                       <a key={i} href={r.url} target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">
                         {r.title}
                       </a>
                     ))}
                   </div>
                 )}
               </div>
             )}

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                {/* 2-Step Progress Indicator Bar */}
                <div className="flex items-center justify-between border-b pb-3 mb-2 text-xs">
                  <div className="flex items-center gap-2">
                    <div className={`flex items-center justify-center h-5 w-5 rounded-full text-[10px] font-bold ${wizardStep === 1 ? 'bg-primary text-primary-foreground' : 'bg-emerald-100 text-emerald-800'}`}>
                      {wizardStep === 2 ? '✓' : '1'}
                    </div>
                    <span className={wizardStep === 1 ? 'font-semibold text-foreground' : 'text-muted-foreground'}>
                      1. Select Outcome
                    </span>
                  </div>
                  <div className="h-0.5 w-12 bg-slate-200" />
                  <div className="flex items-center gap-2">
                    <div className={`flex items-center justify-center h-5 w-5 rounded-full text-[10px] font-bold ${wizardStep === 2 ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-400'}`}>
                      2
                    </div>
                    <span className={wizardStep === 2 ? 'font-semibold text-foreground' : 'text-muted-foreground'}>
                      2. Outcome Details &amp; Send
                    </span>
                  </div>
                </div>

                {wizardStep === 1 ? (
                  /* STEP 1: SELECT OUTCOME */
                  <div className="space-y-4">
                    <FormField
                      control={form.control}
                      name="outcome"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Choose an outcome to proceed:
                          </FormLabel>
                          <FormControl>
                            <div className="space-y-3">
                              {outcomeStructure.map((group) => {
                                const GroupIcon = group.icon;
                                
                                const filteredSubgroups = group.subgroups.map(sub => {
                                  const visibleItems = sub.items.filter(o => {
                                    const activeRole = userProfile?.activeRole;

                                    if (activeRole === 'user') {
                                      const hiddenForUserRole = [
                                        'Lost - Out of Territory',
                                        'Voicemail',
                                        'LOST - Duplicate',
                                        'LOST - Existing Customer',
                                        'Future Follow-up'
                                      ];
                                      if (hiddenForUserRole.includes(o)) {
                                        return false;
                                      }
                                    }

                                    const exceptFieldSales = [
                                      'Busy',
                                      'Call Back/Follow-up',
                                      'Disconnected',
                                      'DNC - Stop List',
                                      'LOST - No Contact',
                                      'LOST - No Response',
                                      'No Answer',
                                      'Voicemail',
                                      'Wrong Number'
                                    ];
                                    const fieldSalesOnly = [
                                      'Empty / Closed',
                                      'Prospect - No Access/No Contact',
                                      'Unqualified Opportunity'
                                    ];

                                    if (o === 'Register Now' || o === 'Register') {
                                      return activeRole === 'admin' || activeRole === 'user';
                                    }
                                    if (exceptFieldSales.includes(o)) {
                                      return activeRole !== 'Field Sales';
                                    }
                                    if (fieldSalesOnly.includes(o)) {
                                      return activeRole === 'Field Sales' || activeRole === 'Field Sales Admin';
                                    }
                                    return true;
                                  });
                                  return { ...sub, visibleItems };
                                }).filter(sub => sub.visibleItems.length > 0);

                                if (filteredSubgroups.length === 0) return null;

                                return (
                                  <div 
                                    key={group.name} 
                                    className={`rounded-xl border p-3.5 shadow-sm transition-all ${group.colorClass}`}
                                  >
                                    <div className="flex items-center gap-2 mb-2.5">
                                      <GroupIcon className={`h-4 w-4 ${group.headerColor}`} />
                                      <h4 className={`text-xs font-semibold tracking-tight ${group.headerColor}`}>
                                        {group.name}
                                      </h4>
                                    </div>

                                    <div className="space-y-2.5">
                                      {filteredSubgroups.map((sub, idx) => (
                                        <div key={idx} className="space-y-1.5">
                                          {group.subgroups.length > 1 && (
                                            <h5 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                                              {sub.name}
                                            </h5>
                                          )}
                                          <div className="flex flex-wrap gap-1.5">
                                            {sub.visibleItems.map(o => {
                                              const isSelected = field.value === o;
                                              
                                              let btnClasses = 'bg-sky-50 text-sky-950 border-sky-300 hover:bg-sky-600 hover:text-white font-semibold shadow-xs';
                                              if (group.name === 'Positive / Progressing') {
                                                btnClasses = isSelected
                                                  ? 'bg-emerald-700 border-emerald-700 text-white shadow-md font-bold scale-[1.03] ring-2 ring-emerald-400/50'
                                                  : 'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 font-semibold shadow-xs';
                                              } else if (group.name === 'Follow-up / Ongoing') {
                                                btnClasses = isSelected
                                                  ? 'bg-blue-700 border-blue-700 text-white shadow-md font-bold scale-[1.03] ring-2 ring-blue-400/50'
                                                  : 'bg-blue-50 text-blue-950 border-blue-300 hover:bg-blue-600 hover:text-white hover:border-blue-600 font-semibold shadow-xs';
                                              } else if (group.name === 'Lost / Disqualified') {
                                                btnClasses = isSelected
                                                  ? 'bg-rose-700 border-rose-700 text-white shadow-md font-bold scale-[1.03] ring-2 ring-rose-400/50'
                                                  : 'bg-rose-50 text-rose-950 border-rose-300 hover:bg-rose-600 hover:text-white hover:border-rose-600 font-semibold shadow-xs';
                                              }

                                              return (
                                                <button
                                                  key={o}
                                                  type="button"
                                                  onClick={() => {
                                                    field.onChange(o);
                                                    setWizardStep(2);
                                                  }}
                                                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1 hover:scale-[1.02] ${btnClasses}`}
                                                >
                                                  {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                                  {o}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <DialogFooter className="mt-4 flex items-center justify-between sm:justify-between w-full">
                      <Button type="button" variant="outline" onClick={resetAndClose}>Cancel</Button>
                      <Button 
                        type="button" 
                        disabled={!outcome}
                        onClick={() => setWizardStep(2)}
                      >
                        Next: Log Details →
                      </Button>
                    </DialogFooter>
                  </div>
                ) : (
                  /* STEP 2: LOG DETAILS & SUBMIT */
                  <div className="space-y-4">
                    {/* Selected Outcome Top Banner */}
                    <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50/80 border border-blue-200/80 dark:bg-blue-950/40 dark:border-blue-900 shadow-sm">
                      <div className="flex items-center gap-2 truncate">
                        <CheckCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">Selected Outcome:</span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{outcome}</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-100/50 px-2 shrink-0 font-medium"
                        onClick={() => setWizardStep(1)}
                      >
                        <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Change
                      </Button>
                    </div>

                    {isEmailOutcome && uniqueEmails.length > 0 && (
                      <div className="space-y-4">
                        <FormField
                          control={form.control}
                          name="sendEmail"
                          render={({ field }) => (
                            <FormItem className="flex flex-row items-center space-x-2 space-y-0 rounded-md border p-3 bg-muted/40">
                              <FormControl>
                                <Checkbox
                                  checked={field.value}
                                  onCheckedChange={field.onChange}
                                />
                              </FormControl>
                              <div className="space-y-1 leading-none">
                                <FormLabel className="text-xs font-medium cursor-pointer">
                                  {outcome === 'Lost - Out of Territory'
                                    ? "Send automatic 'Sales - Out of Territory' email"
                                    : outcome === 'LOST - No Response'
                                    ? "Send automatic 'No Response' email"
                                    : outcome === 'No Answer'
                                    ? "Send automatic 'No Answer - ShipMate Info' email to prospect"
                                    : outcome === 'Email Brush-Off' || outcome === 'Email Brush Off'
                                    ? "Send 'Email Brush-Off' template email"
                                    : "Send 'Email Interested' template email"}
                                </FormLabel>
                              </div>
                            </FormItem>
                          )}
                        />
                        {form.watch('sendEmail') && (
                          <div className="space-y-4 border rounded-md p-3 bg-muted/20">
                            <div className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-900/40 rounded-md border border-slate-200/80 text-xs">
                              <div className="flex items-center gap-2 truncate">
                                <Mail className="h-4 w-4 text-blue-600 shrink-0" />
                                <span className="font-semibold text-slate-700 dark:text-slate-300">From Address:</span>
                                <span className="font-mono text-slate-900 dark:text-slate-100 font-medium truncate">
                                  {userProfile?.activeRole === 'user'
                                    ? 'localmile@mailplus.com.au'
                                    : (user?.email?.endsWith('@mailplus.com.au') ? user.email : (user?.email || 'sales@mailplus.com.au'))}
                                </span>
                              </div>
                              {userProfile?.activeRole === 'user' && (
                                <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 shrink-0">
                                  Default Sender
                                </Badge>
                              )}
                            </div>

                            {(outcome === 'Email Interested' || outcome === 'Email Brush-Off' || outcome === 'Email Brush Off') && (
                              <div className="space-y-1.5">
                                <FormLabel className="text-xs font-semibold">Select Email Template</FormLabel>
                                {userProfile?.activeRole === 'user' ? (
                                  <div className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-900/40 rounded-md border border-slate-200/80 text-xs font-normal">
                                    <span className="truncate text-slate-700 dark:text-slate-300 font-medium">
                                      {marketingTemplates.find(t => t.id === selectedTemplateId)?.name || "Defaulted Template"}
                                    </span>
                                    <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 shrink-0">
                                      Default Template
                                    </Badge>
                                  </div>
                                ) : (
                                  <Popover open={isTemplateDropdownOpen} onOpenChange={setIsTemplateDropdownOpen}>
                                    <PopoverTrigger asChild>
                                      <Button
                                        variant="outline"
                                        role="combobox"
                                        aria-expanded={isTemplateDropdownOpen}
                                        className="w-full justify-between bg-white text-xs h-9 font-normal border-slate-200"
                                      >
                                        <span className="truncate">
                                          {marketingTemplates.find(t => t.id === selectedTemplateId)?.name || "Select a template..."}
                                        </span>
                                        <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-[440px] p-2 max-h-80 overflow-y-auto z-[9999]" align="start" onWheel={(e) => e.stopPropagation()}>
                                      <div className="space-y-1 text-xs">
                                        {groupedTemplates.map(group => {
                                          const isExpanded = !!expandedCampaignIds[group.campaignId];
                                          return (
                                            <div key={group.campaignId} className="border rounded-md overflow-hidden bg-slate-50/50">
                                              <button
                                                type="button"
                                                onClick={() => setExpandedCampaignIds(prev => ({ ...prev, [group.campaignId]: !prev[group.campaignId] }))}
                                                className="w-full flex items-center justify-between p-2 font-semibold text-slate-700 hover:bg-slate-100/80 transition-colors text-left"
                                              >
                                                <div className="flex items-center gap-1.5 truncate">
                                                  {isExpanded ? (
                                                    <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                                  ) : (
                                                    <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                                  )}
                                                  <Folder className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                                                  <span className="truncate">{group.campaignName}</span>
                                                </div>
                                                <span className="text-[10px] font-normal px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 shrink-0">
                                                  {group.templates.length}
                                                </span>
                                              </button>

                                              {isExpanded && (
                                                <div className="divide-y border-t bg-white">
                                                  {group.templates.map((t: any) => {
                                                    const isSelected = t.id === selectedTemplateId;
                                                    return (
                                                      <button
                                                        key={t.id}
                                                        type="button"
                                                        onClick={() => {
                                                          applyTemplate(t.id);
                                                          setIsTemplateDropdownOpen(false);
                                                        }}
                                                        className={`w-full flex items-center justify-between p-2 text-left hover:bg-blue-50/60 transition-colors ${
                                                          isSelected ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-700'
                                                        }`}
                                                      >
                                                        <div className="flex items-center gap-2 truncate">
                                                          <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                                          <span className="truncate">{t.name}</span>
                                                        </div>
                                                        {isSelected && <Check className="h-3.5 w-3.5 text-blue-600 shrink-0" />}
                                                      </button>
                                                    );
                                                  })}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                )}
                              </div>
                            )}

                            <FormField
                              control={form.control}
                              name="targetEmail"
                              render={({ field }) => (
                                <FormItem>
                                  <div className="flex items-center justify-between">
                                    <FormLabel className="text-xs font-semibold">
                                      {outcome === 'Lost - Out of Territory'
                                        ? "Send 'Sales - Out of Territory' Email To"
                                        : outcome === 'LOST - No Response'
                                        ? "Send 'No Response' Email To"
                                        : outcome === 'No Answer'
                                        ? "Send 'No Answer - ShipMate Info' Email To"
                                        : "Send Email To"}
                                    </FormLabel>
                                    {uniqueEmails.length > 1 && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-6 text-[10px] px-2"
                                        onClick={() => {
                                          const allEmails = uniqueEmails.map(e => e.email).join(', ');
                                          form.setValue('targetEmail', allEmails);
                                        }}
                                      >
                                        Select All Contacts
                                      </Button>
                                    )}
                                  </div>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      placeholder="Enter recipient email(s), comma separated"
                                      className="text-xs"
                                    />
                                  </FormControl>
                                  {uniqueEmails.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                                      {uniqueEmails.map(e => {
                                        const currentVal = form.getValues('targetEmail') || '';
                                        const isSelected = currentVal
                                          .split(',')
                                          .map(x => x.trim().toLowerCase())
                                          .includes(e.email.toLowerCase());
                                        return (
                                          <button
                                            key={e.email}
                                            type="button"
                                            onClick={() => {
                                              const emails = currentVal.split(',').map(x => x.trim()).filter(Boolean);
                                              const idx = emails.findIndex(x => x.toLowerCase() === e.email.toLowerCase());
                                              if (idx > -1) {
                                                emails.splice(idx, 1);
                                              } else {
                                                emails.push(e.email);
                                              }
                                              form.setValue('targetEmail', emails.join(', '));
                                            }}
                                            className={`px-2 py-1 text-[10px] font-medium rounded border transition-all ${
                                              isSelected
                                                ? 'bg-primary/10 border-primary/30 text-primary'
                                                : 'bg-background hover:bg-muted border-input text-muted-foreground'
                                            }`}
                                          >
                                            {isSelected ? '✓ ' : '+ '}
                                            {e.email} ({e.label})
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            {isEmailOutcome && !isUserRole && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold uppercase text-slate-400 block">Dynamic Placeholders</span>
                                <div className="flex flex-wrap gap-1.5 p-2 bg-white rounded-lg border max-h-36 overflow-y-auto" onWheel={(e) => e.stopPropagation()}>
                                  {[
                                    { label: 'Contact Name', placeholder: '{{Contact.Name}}' },
                                    { label: 'First Name', placeholder: '{{Contact.FirstName}}' },
                                    { label: 'Company Name', placeholder: '{{Company.Name}}' },
                                    { label: 'Sales Rep', placeholder: '{{SalesRep.Name}}' },
                                    { label: 'Franchisee', placeholder: '{{Franchisee.Name}}' },
                                    { label: 'Franchisee Contact Name', placeholder: '{{Franchisee.MainContact}}' },
                                    { label: 'Franchisee Email', placeholder: '{{Franchisee.Email}}' },
                                    { label: 'Franchisee Mobile', placeholder: '{{Franchisee.Mobile}}' },
                                    { label: 'Scheduled Service Date', placeholder: '{{Schedule.ServiceDate}}' },
                                    { label: 'Remaining Trials', placeholder: '{{Trials.Remaining}}' },
                                    { label: 'Prospect ID', placeholder: '{{Prospect.ProspectPlusID}}' },
                                    { label: 'AM Name', placeholder: '{{AccountManager.Name}}' },
                                    { label: 'AM Telcode Number', placeholder: '{{AccountManager.TelcodeNumber}}' },
                                    { label: 'AM Mobile', placeholder: '{{AccountManager.Mobile}}' },
                                    { label: 'AM Calendly', placeholder: '{{AccountManager.Calendly}}' },
                                    { label: 'Logged-In User Name', placeholder: '{{CurrentUser.Name}}' },
                                    { label: 'Logged-In User Telcode Number', placeholder: '{{CurrentUser.TelcodeNumber}}' },
                                    { label: 'Logged-In User AirCall Number', placeholder: '{{CurrentUser.AirCallNumber}}' },
                                    { label: 'Current Fuel Surcharge Rate', placeholder: '{{FuelSurcharge.Rate}}' },
                                    { label: 'Contact Booking Link', placeholder: '{{Lead.ContactBookingLink}}' },
                                    { label: 'General Booking Link', placeholder: '{{Lead.GeneralBookingLink}}' },
                                    { label: 'City', placeholder: '{{Lead.City}}' },
                                    { label: 'Public SCF Link', placeholder: '{{Lead.SCFLink}}' },
                                    { label: 'Standing Order Form Link', placeholder: '{{Lead.StandingOrderFormLink}}' },
                                    { label: 'LocalMile Registration Link', placeholder: '{{Lead.LocalMileRegistrationLink}}' },
                                    { label: 'LocalMile Activation Link', placeholder: '{{Lead.LocalMileActivationLink}}' },
                                    { label: 'LocalMile Security Code', placeholder: '{{Lead.LocalMileSecurityCode}}' },
                                    { label: 'Accept URL', placeholder: '{{acceptUrl}}' },
                                    { label: 'Receiver Name', placeholder: '{{Receiver.Name}}' },
                                    { label: 'Receiver Company Name', placeholder: '{{Receiver.CompanyName}}' },
                                    { label: 'Receiver Full Address', placeholder: '{{Receiver.FullAddress}}' },
                                    { label: 'Ticket Number', placeholder: '{{Ticket.Number}}' },
                                    { label: 'Tracking ID', placeholder: '{{Tracking.ID}}' },
                                    { label: 'Package Code', placeholder: '{{Packages.Code}}' },
                                    { label: 'Connote Number', placeholder: '{{Packages.ConnoteNumber}}' },
                                    { label: 'Unsubscribe Link', placeholder: '{{unsubscribe_link}}' },
                                    { label: 'Service Table', placeholder: '{{Service.Table}}' },
                                    { label: 'Product Table', placeholder: '{{Product.Table}}' },
                                  ].map((ph) => (
                                    <button
                                      key={ph.placeholder}
                                      type="button"
                                      onClick={() => {
                                        const subjectInput = document.getElementById('outcome-email-subject-input') as HTMLInputElement;
                                        if (document.activeElement === subjectInput) {
                                          const start = subjectInput.selectionStart || 0;
                                          const end = subjectInput.selectionEnd || 0;
                                          const text = subjectInput.value;
                                          const before = text.substring(0, start);
                                          const after = text.substring(end, text.length);
                                          form.setValue('subject', before + ph.placeholder + after);
                                          setTimeout(() => {
                                            subjectInput.focus();
                                            subjectInput.setSelectionRange(start + ph.placeholder.length, start + ph.placeholder.length);
                                          }, 0);
                                        } else if (typeof window !== 'undefined' && (window as any).__iframeEditorInsert) {
                                          (window as any).__iframeEditorInsert(ph.placeholder);
                                        }
                                      }}
                                      className="text-[10px] font-medium bg-slate-50 text-slate-700 px-2 py-1 rounded border hover:bg-slate-100 transition-colors shadow-sm"
                                    >
                                      + {ph.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            <FormField
                              control={form.control}
                              name="subject"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="text-xs font-semibold">Subject</FormLabel>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      id="outcome-email-subject-input"
                                      placeholder="Enter email subject"
                                      className="text-xs"
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            {isEmailOutcome && (
                              <div className="space-y-1.5">
                                <FormLabel className="text-xs font-semibold">Email Preview / Editor</FormLabel>
                                <div className="border rounded-md bg-white flex flex-col min-h-[350px] relative overflow-hidden">
                                  <VisualIframeEditor
                                    body={editableEmailBody}
                                    setBody={setEditableEmailBody}
                                    primaryColor="#095c7b"
                                    fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                                    readOnly={false}
                                  />
                                </div>
                              </div>
                            )}

                            <FormField
                              control={form.control}
                              name="cc"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="text-xs font-semibold">CC</FormLabel>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      placeholder="Enter CC email(s), comma separated"
                                      className="text-xs"
                                    />
                                  </FormControl>
                                  <div className="flex gap-1.5 mt-1">
                                    {user?.email && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-6 text-[10px] px-2"
                                        onClick={() => {
                                          const current = form.getValues('cc') || '';
                                          const emails = current.split(',').map(x => x.trim()).filter(Boolean);
                                          const userEmail = user.email;
                                          if (userEmail && !emails.includes(userEmail)) {
                                            emails.push(userEmail);
                                            form.setValue('cc', emails.join(', '));
                                          }
                                        }}
                                      >
                                        + Add Me ({user.email})
                                      </Button>
                                    )}
                                    {accountManagerEmail && user?.email !== accountManagerEmail && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-6 text-[10px] px-2"
                                        onClick={() => {
                                          const current = form.getValues('cc') || '';
                                          const emails = current.split(',').map(x => x.trim()).filter(Boolean);
                                          if (!emails.includes(accountManagerEmail)) {
                                            emails.push(accountManagerEmail);
                                            form.setValue('cc', emails.join(', '));
                                          }
                                        }}
                                      >
                                        + Add AM ({accountManagerEmail})
                                      </Button>
                                    )}
                                  </div>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name="bcc"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="text-xs font-semibold">BCC</FormLabel>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      placeholder="Enter BCC email(s), comma separated"
                                      className="text-xs"
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {!isUserRole && outcome === 'No Answer' && uniqueEmails.length === 0 && (
                      <p className="text-sm text-destructive">No email addresses found for this lead. The No Answer email will not be sent.</p>
                    )}
                    {!isUserRole && outcome === 'No Answer' && uniquePhones.length > 0 && (
                      <div className="space-y-4 border p-4 rounded-lg bg-amber-50/40 border-amber-200">
                        <FormField
                          control={form.control}
                          name="sendSms"
                          render={({ field }) => (
                            <FormItem className="flex flex-row items-center space-x-2 space-y-0 rounded-md border p-3 bg-white">
                              <FormControl>
                                <Checkbox
                                  checked={field.value}
                                  onCheckedChange={field.onChange}
                                />
                              </FormControl>
                              <div className="space-y-1 leading-none">
                                <FormLabel className="text-xs font-semibold cursor-pointer">
                                  Send automatic 'Missed Call' SMS to prospect
                                </FormLabel>
                              </div>
                            </FormItem>
                          )}
                        />
                        {form.watch('sendSms') && (
                          <FormField
                            control={form.control}
                            name="targetPhone"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs font-semibold">Select Target Phone Number</FormLabel>
                                <Select onValueChange={field.onChange} value={field.value || uniquePhones[0]?.phone}>
                                  <FormControl>
                                    <SelectTrigger className="bg-white text-xs">
                                      <SelectValue placeholder="Select phone number" />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    {uniquePhones.map(p => (
                                        <SelectItem key={p.phone} value={p.phone}>
                                          {p.phone} ({p.label})
                                        </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {field.value && (
                                  <div className="mt-3 text-xs bg-muted/65 border border-border/80 rounded-md p-3 text-muted-foreground space-y-1.5">
                                    <span className="font-semibold text-foreground flex items-center gap-1.5">
                                      <Info className="h-3.5 w-3.5 text-blue-500" />
                                      Automatic SMS will be sent:
                                    </span>
                                    <p className="italic bg-background/60 p-2.5 rounded border border-border/50 font-mono text-[11px] leading-relaxed">
                                      "{getSmsPreview()}"
                                    </p>
                                  </div>
                                )}
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}
                      </div>
                    )}
                    {!isUserRole && outcome === 'No Answer' && uniquePhones.length === 0 && (
                       <p className="text-sm text-destructive">No phone numbers found for this lead. The automatic SMS will not be sent.</p>
                    )}



                    {(outcome === 'Qualified - Call Back/Send Info' || outcome === 'Call Back/Follow-up') && (
                      <div className="space-y-3 border p-4 rounded-lg bg-blue-50/40 border-blue-200">
                        <FormField
                          control={form.control}
                          name="callBackDateTime"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold flex items-center gap-1.5">
                                <Clock className="h-3.5 w-3.5 text-blue-600" />
                                <span>
                                  Call Back Date &amp; Time{' '}
                                  {outcome === 'Qualified - Call Back/Send Info' ? (
                                    <span className="text-destructive">*</span>
                                  ) : (
                                    <span className="text-muted-foreground font-normal text-[11px]">(Optional)</span>
                                  )}
                                </span>
                              </FormLabel>
                              <FormControl>
                                <Input 
                                  type="datetime-local" 
                                  {...field} 
                                  className="bg-white text-xs"
                                />
                              </FormControl>
                              <p className="text-[11px] text-muted-foreground">
                                {outcome === 'Qualified - Call Back/Send Info'
                                  ? 'A task will automatically be created for this date & time to remind you when to call back.'
                                  : 'Optional: Select a date & time to automatically create a follow-up task reminder.'}
                              </p>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    )}

                    {outcome === 'Future Follow-up' && (
                      <div className="space-y-4 border p-3 rounded-lg bg-slate-50/50">
                        <FormField
                          control={form.control}
                          name="followUpPeriod"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Follow-up In</FormLabel>
                              <Select onValueChange={field.onChange} value={field.value}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue placeholder="Select period" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="6_months">6 Months (Recommended)</SelectItem>
                                  <SelectItem value="3_months">3 Months</SelectItem>
                                  <SelectItem value="1_month">1 Month</SelectItem>
                                  <SelectItem value="custom">Custom Date</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        {followUpPeriod === 'custom' && (
                          <FormField
                            control={form.control}
                            name="followUpDate"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Custom Follow-up Date</FormLabel>
                                <FormControl>
                                  <Input type="date" {...field} />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}
                      </div>
                    )}

                    {(userProfile?.activeRole === 'user' || isAccountOrSalesManager(userProfile)) && !outcomeGroups["Lost / Disqualified"].includes(outcome) && outcome && (() => {
                      const currentHasAccount = hasMyPostBusinessAccount || lead.hasMyPostBusinessAccount || '';
                      const currentParcelVol = parcelVolumeGreaterThan20 || lead.parcelVolumeGreaterThan20 || '';
                      const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';
                      const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
                      
                      const isAmOrSalesMgr = isAccountOrSalesManager(userProfile);
                      const hasValidLpoAnswers = (currentHasAccount === 'No' && currentParcelVol === 'Yes');
                      const canPushToLpo = (lpoConnectActive ?? true) && !isTrialingLocalMile && !isLost && (hasValidLpoAnswers || isAmOrSalesMgr);

                      return (
                        <div className="space-y-3 border p-3.5 rounded-lg bg-slate-50/70 border-slate-200">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                            <Building className="h-4 w-4 text-[#095c7b]" />
                            <span>Local LPO Account Details (LPO.Plus Qualification)</span>
                          </div>
                          <p className="text-[11px] text-slate-600">
                            Answer the LPO account questions below. Existing Account = &apos;No&apos; AND Volume &gt; 20 = &apos;Yes&apos; enables the option to push to LPO.Plus. Account &amp; Sales Managers can push to LPO.Plus directly.
                          </p>

                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold text-slate-700">
                              Existing MyPost Business Account?
                            </Label>
                            <Select value={hasMyPostBusinessAccount} onValueChange={(val: any) => setHasMyPostBusinessAccount(val)}>
                              <SelectTrigger className="bg-white text-xs h-8">
                                <SelectValue placeholder="Select Yes / No" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Yes">Yes</SelectItem>
                                <SelectItem value="No">No</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold text-slate-700">
                              Weekly parcel volume 20+ per week (with competitor)?
                            </Label>
                            <Select value={parcelVolumeGreaterThan20} onValueChange={(val: any) => setParcelVolumeGreaterThan20(val)}>
                              <SelectTrigger className="bg-white text-xs h-8">
                                <SelectValue placeholder="Select Yes / No" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Yes">Yes</SelectItem>
                                <SelectItem value="No">No</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <Label className="text-xs font-semibold text-slate-800">
                              Current Couriers / Carriers (Optional)
                            </Label>
                            <div className="flex flex-wrap gap-1.5">
                              {COURIER_OPTIONS.map((courier) => {
                                const isSelected = selectedCarriers.includes(courier.value);
                                return (
                                  <Badge
                                    key={courier.value}
                                    variant={isSelected ? "default" : "outline"}
                                    className={`cursor-pointer text-[11px] px-2 py-0.5 transition-colors ${
                                      isSelected 
                                        ? "bg-[#095c7b] text-white hover:bg-[#053647]" 
                                        : "bg-white text-slate-700 hover:bg-slate-100 border-slate-300"
                                    }`}
                                    onClick={() => handleCarrierToggle(courier.value)}
                                  >
                                    {isSelected && <Check className="w-3 h-3 mr-1 inline" />}
                                    {courier.label}
                                  </Badge>
                                );
                              })}
                            </div>
                          </div>

                          {canPushToLpo && (
                            <div className="pt-2 border-t border-slate-200 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-800">LPO.Plus Option:</span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={pushToLpoPlusRequested ? "default" : "outline"}
                                  onClick={() => setPushToLpoPlusRequested(!pushToLpoPlusRequested)}
                                  className={pushToLpoPlusRequested 
                                    ? "bg-[#095c7b] hover:bg-[#053647] text-white h-8 text-xs font-semibold shadow-sm" 
                                    : "border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 bg-white h-8 text-xs font-semibold"}
                                >
                                  <Building className="mr-1.5 h-3.5 w-3.5" />
                                  {pushToLpoPlusRequested ? "✓ Push to LPO.Plus Selected" : "Push to LPO.Plus"}
                                </Button>
                              </div>
                              <p className="text-[11px] text-slate-600">
                                {pushToLpoPlusRequested
                                  ? "Lead will be saved as 'LPO Opportunity' and moved to the LPO.Plus bucket."
                                  : isAmOrSalesMgr
                                    ? "As an Account / Sales Manager, you can push this lead to LPO.Plus directly."
                                    : `Based on LPO answers, this lead is eligible for LPO.Plus. Click 'Push to LPO.Plus' to push, or leave unclicked to log as '${outcome}'.`}
                              </p>
                            </div>
                          )}
                        </div>

                      );
                    })()}

                    {outcomeGroups["Lost / Disqualified"].includes(outcome) && (
                      <div className="space-y-4 border p-4 rounded-lg bg-slate-50/50">
                        {(userProfile?.activeRole === 'user' || isAccountOrSalesManager(userProfile)) && (() => {
                          const isMandatory = !isLpoExemptOutcome(outcome) && userProfile?.activeRole === 'user';
                          const currentHasAccount = hasMyPostBusinessAccount || lead.hasMyPostBusinessAccount || '';
                          const currentParcelVol = parcelVolumeGreaterThan20 || lead.parcelVolumeGreaterThan20 || '';
                          const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';
                          const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');

                          const isAmOrSalesMgr = isAccountOrSalesManager(userProfile);
                          const hasValidLpoAnswers = (currentHasAccount === 'No' && currentParcelVol === 'Yes');
                          const canPushToLpo = (lpoConnectActive ?? true) && !isTrialingLocalMile && !isLost && (hasValidLpoAnswers || isAmOrSalesMgr);

                          return (
                            <div className={`space-y-3 border p-3.5 rounded-md ${isMandatory ? 'bg-amber-50/80 border-amber-300' : 'bg-slate-100/60 border-slate-200'}`}>
                              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 uppercase tracking-wider">
                                {isMandatory && <AlertTriangle className="h-4 w-4 text-amber-600" />}
                                <span>{isMandatory ? 'Mandatory Parting LPO Questions' : 'Parting LPO Questions (Optional)'}</span>
                              </div>
                              <p className="text-[11px] text-amber-800/90">
                                {isMandatory
                                  ? 'Please answer both structural parting questions before saving this Lost/Declined outcome:'
                                  : 'Answer both account questions if known:'}
                              </p>

                              <div className="space-y-1.5">
                                <Label className="text-xs font-semibold text-slate-800">
                                  Existing MyPost Business Account?{isMandatory ? ' *' : ''}
                                </Label>
                                <Select value={hasMyPostBusinessAccount} onValueChange={(val: any) => setHasMyPostBusinessAccount(val)}>
                                  <SelectTrigger className="bg-white text-xs h-8 border-slate-300">
                                    <SelectValue placeholder="Select Yes / No" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="Yes">Yes</SelectItem>
                                    <SelectItem value="No">No</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1.5">
                                <Label className="text-xs font-semibold text-slate-800">
                                  Weekly parcel volume 20+ per week (with competitor)?{isMandatory ? ' *' : ''}
                                </Label>
                                <Select value={parcelVolumeGreaterThan20} onValueChange={(val: any) => setParcelVolumeGreaterThan20(val)}>
                                  <SelectTrigger className="bg-white text-xs h-8 border-slate-300">
                                    <SelectValue placeholder="Select Yes / No" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="Yes">Yes</SelectItem>
                                    <SelectItem value="No">No</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1.5 pt-1">
                                <Label className="text-xs font-semibold text-slate-800">
                                  Current Couriers / Carriers (Optional)
                                </Label>
                                <div className="flex flex-wrap gap-1.5">
                                  {COURIER_OPTIONS.map((courier) => {
                                    const isSelected = selectedCarriers.includes(courier.value);
                                    return (
                                      <Badge
                                        key={courier.value}
                                        variant={isSelected ? "default" : "outline"}
                                        className={`cursor-pointer text-[11px] px-2 py-0.5 transition-colors ${
                                          isSelected 
                                            ? "bg-[#095c7b] text-white hover:bg-[#053647]" 
                                            : "bg-white text-slate-700 hover:bg-slate-100 border-slate-300"
                                        }`}
                                        onClick={() => handleCarrierToggle(courier.value)}
                                      >
                                        {isSelected && <Check className="w-3 h-3 mr-1 inline" />}
                                        {courier.label}
                                      </Badge>
                                    );
                                  })}
                                </div>
                              </div>

                              {canPushToLpo && (
                                <div className="pt-2 border-t border-amber-200/80 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-800">LPO.Plus Option:</span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={pushToLpoPlusRequested ? "default" : "outline"}
                                      onClick={() => setPushToLpoPlusRequested(!pushToLpoPlusRequested)}
                                      className={pushToLpoPlusRequested 
                                        ? "bg-[#095c7b] hover:bg-[#053647] text-white h-8 text-xs font-semibold shadow-sm" 
                                        : "border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 bg-white h-8 text-xs font-semibold"}
                                    >
                                      <Building className="mr-1.5 h-3.5 w-3.5" />
                                      {pushToLpoPlusRequested ? "✓ Push to LPO.Plus Selected" : "Push to LPO.Plus"}
                                    </Button>
                                  </div>
                                  <p className="text-[11px] text-slate-600">
                                    {pushToLpoPlusRequested
                                      ? "Lead will be saved as 'LPO Opportunity' and moved to the LPO.Plus bucket."
                                      : isAmOrSalesMgr
                                        ? "As an Account / Sales Manager, you can push this lead to LPO.Plus directly."
                                        : `Based on LPO answers, this lead is eligible for LPO.Plus. Click 'Push to LPO.Plus' to push, or leave unclicked to log as '${outcome}'.`}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })()}


                        <LossReasonPicker
                          cancellationThemes={cancellationThemes}
                          selectedThemeId={selectedThemeId}
                          selectedWhyId={selectedWhyId}
                          selectedReasonId={selectedReasonId}
                          onSelect={(tId, wId, rId) => {
                            setSelectedThemeId(tId);
                            setSelectedWhyId(wId);
                            setSelectedReasonId(rId);
                          }}
                          disabled={submissionState !== 'idle'}
                        />

                        {availableChildLeads.length > 0 && !isLpoProcessLead && (
                          <div className="border border-amber-200 bg-amber-50/60 rounded-lg p-3 space-y-2.5 mt-3">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5">
                                <Building2 className="w-4 h-4 text-amber-700 shrink-0" />
                                <span className="text-xs font-semibold text-amber-950">
                                  Also Apply Lost Status to Linked Child Accounts ({availableChildLeads.length} available)
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-6 text-[11px] px-2 bg-white hover:bg-amber-100"
                                  onClick={() => setSelectedChildLeadIds(new Set(availableChildLeads.map(c => c.id)))}
                                >
                                  Select All
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 text-[11px] px-2 text-slate-600 hover:text-slate-900"
                                  onClick={() => setSelectedChildLeadIds(new Set())}
                                >
                                  Clear
                                </Button>
                              </div>
                            </div>
                            <p className="text-[11px] text-amber-800">
                              By default, only this account is marked as lost. Select any linked child accounts below to also mark them as lost.
                            </p>
                            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                              {availableChildLeads.map((child) => {
                                const isChecked = selectedChildLeadIds.has(child.id);
                                const suburb = child.postalAddress?.city || child.address?.city || (child as any).suburb || '';
                                const fran = child.franchisee || (child as any).franchisee_name || '';
                                return (
                                  <div
                                    key={child.id}
                                    onClick={() => {
                                      setSelectedChildLeadIds(prev => {
                                        const next = new Set(prev);
                                        if (next.has(child.id)) next.delete(child.id);
                                        else next.add(child.id);
                                        return next;
                                      });
                                    }}
                                    className={cn(
                                      "flex items-center justify-between p-2 rounded border text-xs cursor-pointer transition-colors bg-white",
                                      isChecked ? "border-amber-500 bg-amber-50/80 text-amber-950 font-medium" : "border-slate-200 hover:bg-slate-50 text-slate-700"
                                    )}
                                  >
                                    <div className="flex items-center gap-2 min-w-0 pr-2">
                                      <Checkbox
                                        checked={isChecked}
                                        onCheckedChange={(checked) => {
                                          setSelectedChildLeadIds(prev => {
                                            const next = new Set(prev);
                                            if (checked) next.add(child.id);
                                            else next.delete(child.id);
                                            return next;
                                          });
                                        }}
                                      />
                                      <div className="truncate">
                                        <span>{child.companyName || (child as any).businessName || 'Child Account'}</span>
                                        {(suburb || fran) && (
                                          <span className="text-[10px] text-muted-foreground ml-1.5">
                                            ({suburb ? `${suburb}, ` : ''}{fran})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <Badge variant="outline" className="text-[10px] py-0 shrink-0">
                                      {child.customerStatus || child.status || 'New'}
                                    </Badge>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {(outcome === 'Register Now' || outcome === 'Register') && (
                      <div className="space-y-4 border p-4 rounded-lg bg-emerald-50/50 border-emerald-200">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                          <h4 className="text-xs font-bold text-emerald-950 uppercase tracking-wider">LocalMile Registration Details</h4>
                        </div>

                        {!lead.leadType && (
                          <div className="space-y-1.5 border p-3 rounded-md bg-white border-slate-200">
                            <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                              Select Lead Type <span className="text-destructive">*</span>
                            </Label>
                            <Select value={tempLeadType} onValueChange={setTempLeadType}>
                              <SelectTrigger className="bg-white text-xs h-8">
                                <SelectValue placeholder="Select Lead Type..." />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Product">Product</SelectItem>
                                <SelectItem value="Service">Service</SelectItem>
                                <SelectItem value="Service & Product">Service &amp; Product</SelectItem>
                              </SelectContent>
                            </Select>
                            <p className="text-[11px] text-muted-foreground">Please specify the type of this lead to complete registration.</p>
                          </div>
                        )}

                        <div className="space-y-2">
                          <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                            Select Contact(s) for Trial Access <span className="text-destructive">*</span>
                          </Label>
                          {lead.contacts && lead.contacts.filter(c => !isContactEmpty(c)).length > 0 ? (
                            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                              {lead.contacts.filter(c => !isContactEmpty(c)).map((contact) => {
                                const isValidContact = Boolean(contact.name?.trim() && contact.email?.trim());
                                return (
                                  <div key={contact.id} className={cn("flex items-center space-x-2.5 rounded-md border p-2 bg-white text-xs", !isValidContact && "opacity-60 bg-slate-50")}>
                                    <Checkbox
                                      id={`reg-contact-${contact.id}`}
                                      disabled={!isValidContact}
                                      checked={isValidContact && selectedRegisterContacts.includes(contact.id)}
                                      onCheckedChange={(checked) => {
                                        if (!isValidContact) return;
                                        setSelectedRegisterContacts(prev =>
                                          checked ? [...prev, contact.id] : prev.filter(id => id !== contact.id)
                                        );
                                      }}
                                    />
                                    <Label htmlFor={`reg-contact-${contact.id}`} className={cn("flex flex-col text-xs leading-tight", isValidContact ? "cursor-pointer" : "cursor-not-allowed")}>
                                      <span className="font-semibold flex items-center gap-1">
                                        {contact.name || 'Unnamed Contact'}
                                        {contact.isPrimary && <Badge variant="secondary" className="text-[9px] py-0 px-1">Primary</Badge>}
                                        {!isValidContact && <span className="text-[10px] text-destructive font-normal">(Name & email required)</span>}
                                      </span>
                                      <span className="text-[11px] text-muted-foreground">{contact.email || 'No email'}</span>
                                    </Label>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-xs text-destructive">No contacts found for this lead. Please add a contact in the profile before registering.</p>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold text-slate-700">Service Type</Label>
                            <Select
                              value={registerServiceType}
                              onValueChange={(val: 'Adhoc' | 'Recurring') => !hasPmpo && setRegisterServiceType(val)}
                              disabled={hasPmpo || !isDialerUser(userProfile)}
                            >
                              <SelectTrigger className="bg-white text-xs h-8">
                                <SelectValue placeholder="Select Service Type" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Adhoc">Adhoc ($15)</SelectItem>
                                <SelectItem value="Recurring">Recurring ($10)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                              Rate ($)
                              {!isDialerUser(userProfile) && <Lock className="h-3 w-3 text-slate-400" />}
                            </Label>
                            <Input
                              type="text"
                              value={registerRate}
                              readOnly={!isDialerUser(userProfile)}
                              disabled={!isDialerUser(userProfile)}
                              onChange={(e) => {
                                if (!isDialerUser(userProfile)) return;
                                const val = e.target.value;
                                if (val === '' || /^\d*\.?\d*$/.test(val)) setRegisterRate(val);
                              }}
                              className={`bg-white text-xs h-8 ${!isDialerUser(userProfile) ? 'bg-slate-100 cursor-not-allowed opacity-90' : ''}`}
                              placeholder="Rate"
                            />
                          </div>
                        </div>
                        {!isDialerUser(userProfile) && (
                          <div className="mt-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 flex items-center gap-1.5">
                            <Info className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>Rate is locked to PMPO service rate. To edit, please update PMPO service in lead profile.</span>
                          </div>
                        )}
                      </div>
                    )}

                    <FormField
                      control={form.control}
                      name="notes"
                      render={({ field }) => (
                        <FormItem>
                          <div className="flex items-center justify-between gap-2">
                            <FormLabel className="text-xs font-semibold">Notes</FormLabel>
                            {availableAiSummaryNotes && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px] text-violet-700 hover:text-violet-900 hover:bg-violet-50 gap-1"
                                onClick={() => {
                                  field.onChange(availableAiSummaryNotes);
                                  setIsAiPreFilled(true);
                                }}
                              >
                                <Sparkles className="h-3 w-3" />
                                Fill from AI Summary
                              </Button>
                            )}
                          </div>
                          {isAiPreFilled && (
                            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-violet-50 border border-violet-200 text-[11px] text-violet-800">
                              <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-600" />
                              <span>Pre-filled from AI call summary — please review before saving.</span>
                            </div>
                          )}
                          <FormControl>
                            <Textarea placeholder="Add any notes from the interaction..." {...field} className="text-xs min-h-[80px]" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    {userProfile?.activeRole === 'user' && outcomeGroups["Lost / Disqualified"].includes(outcome) && !isLpoExemptOutcome(outcome) && (!hasMyPostBusinessAccount || !parcelVolumeGreaterThan20) && (
                      <div className="flex items-center gap-1.5 p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 font-medium">
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>Please answer both required parting LPO questions (MyPost Account &amp; Parcel Volume 20+) above before saving.</span>
                      </div>
                    )}

                    <DialogFooter className="mt-4 flex items-center justify-between sm:justify-between w-full">
                      <Button type="button" variant="outline" onClick={() => setWizardStep(1)}>
                        <ChevronLeft className="h-4 w-4 mr-1" /> Back
                      </Button>
                      <Button type="submit" disabled={form.formState.isSubmitting || !outcome}>
                        {form.formState.isSubmitting ? 'Processing...' : 'Save Outcome'}
                      </Button>
                    </DialogFooter>
                  </div>
                )}
              </form>
            </Form>
          </div>
        ) : (
            <div className="py-8">
                <ul className="space-y-4">
                    <li className="flex items-center justify-between gap-3">
                       <div className="flex items-center gap-3">
                         {submissionState === 'saving_outcome' ? <Loader /> : <CheckCircle className="h-5 w-5 text-green-500" />}
                        <div className="flex flex-col">
                            <span className={submissionState !== 'saving_outcome' ? 'text-muted-foreground font-medium' : 'font-medium'}>
                                Updating record...
                            </span>
                            {syncMessage && <span className="text-[10px] text-muted-foreground">{syncMessage}</span>}
                        </div>
                       </div>
                        {firebaseDuration !== null && <span className="text-xs text-muted-foreground">{firebaseDuration.toFixed(2)}s</span>}
                    </li>
                </ul>
                {submissionState === 'complete' && (
                     <DialogFooter className="mt-8 flex w-full items-center justify-end">
                        {isSessionActive && onSessionNext ? (
                            <Button onClick={onSessionNext}>Next in Session</Button>
                        ) : (
                            <Button variant="secondary" onClick={resetAndClose}>Done</Button>
                        )}
                     </DialogFooter>
                )}
            </div>
        )}
      </DialogContent>
    </Dialog>

    <ResolvePendingItemsModal
      isOpen={pendingItemsModalOpen}
      onClose={() => {
        setPendingItemsModalOpen(false);
        setPendingOutcomeValues(null);
      }}
      leadName={lead.companyName || 'Lead'}
      targetStatus={pendingLostStatus}
      pendingAppointments={pendingAppts}
      pendingTasks={pendingTasks}
      onConfirm={async (apptResolutions, taskResolutions) => {
        const author = user?.displayName || 'Unknown';
        await resolvePendingItemsForLead(lead.id, apptResolutions, taskResolutions, author);
        setPendingItemsModalOpen(false);
        if (pendingOutcomeValues) {
          const vals = pendingOutcomeValues;
          onSubmit(vals);
        }
      }}
    />
    </>
  )
}

