"use client";

import React, { useEffect, useState } from 'react';
import { doc, getDoc, updateDoc, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp, getDocs, where, deleteDoc, deleteField } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { logActivity, logNoteActivity, getAllFranchisees, getPendingItemsForLead, resolvePendingItemsForLead } from '@/services/firebase';
import { ResolvePendingItemsModal, type AppointmentResolution, type TaskResolution } from '@/components/resolve-pending-items-modal';
import { isAccountManagerUser } from '@/lib/lead-permissions';
import { useAuth } from '@/hooks/use-auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Building, Phone, Mail, MapPin, Calendar, Clock, Save, FileText, Send, User, CheckCircle2, DollarSign, Truck, UserCheck, Edit3, Link2, ArrowUpRight, RefreshCw, Lock, Trash2, RotateCcw, Copy, Key, ExternalLink, Ban, Loader2 } from 'lucide-react';
import { LpoConversionWizard, buildLpoServicesArray } from './lpo-conversion-wizard';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { CopyButton } from '@/components/ui/copy-button';
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony';

interface LpoLeadProfileProps {
  initialLead: any;
}

export function LpoLeadProfile({ initialLead }: LpoLeadProfileProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const [lead, setLead] = useState(initialLead);

  useEffect(() => {
    setLead(initialLead);
  }, [initialLead]);

  const rawStatus = lead?.status || initialLead.status || 'New';
  const initialStatus = (rawStatus === 'LPO.PLUS Sign In Email Sent' || rawStatus === 'LPO.Plus Sign In Email Sent') ? 'LPO.Plus Logged In' : rawStatus;
  const [status, setStatus] = useState(initialStatus);
  const [noteContent, setNoteContent] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [activities, setActivities] = useState<any[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(true);
  const [isEditingConversion, setIsEditingConversion] = useState(false);

  // Pending Items Modal State
  const [pendingItemsModalOpen, setPendingItemsModalOpen] = useState(false);
  const [pendingAppts, setPendingAppts] = useState<any[]>([]);
  const [pendingTasks, setPendingTasks] = useState<any[]>([]);
  const [pendingConfirmed, setPendingConfirmed] = useState(false);

  // Service Rate Editing State
  const [isEditRatesOpen, setIsEditRatesOpen] = useState(false);
  const [editAmpo, setEditAmpo] = useState(String(lead?.ampoRate ?? '0'));
  const [editPmpo, setEditPmpo] = useState(String(lead?.pmpoRate ?? '0'));
  const [editPackage, setEditPackage] = useState(String(lead?.packageRate ?? '0'));
  const [editAddBag, setEditAddBag] = useState(String(lead?.additionalBagRate ?? '0'));
  const [savingRates, setSavingRates] = useState(false);

  useEffect(() => {
    if (lead) {
      setEditAmpo(String(lead.ampoRate ?? '0'));
      setEditPmpo(String(lead.pmpoRate ?? '0'));
      setEditPackage(String(lead.packageRate ?? '0'));
      setEditAddBag(String(lead.additionalBagRate ?? '0'));
    }
  }, [lead]);

  const isScfAccepted = ['SCF Accepted', 'LPO.Plus Access Sent', 'LPO.Plus Logged In'].includes(lead?.status || status);
  const hasLinkedCustomer = Boolean(
    lead.linkedLeadId ||
      lead.createdParentLeadId ||
      lead.linkedLeadCompanyName ||
      lead.rawCustomerName ||
      lead.linkedCustomerId ||
      (Array.isArray(lead.createdChildLeadIds) && lead.createdChildLeadIds.length > 0)
  );

  // Live discovery of linked Parent & Child records across `leads` and `companies`
  const [linkedDiscovery, setLinkedDiscovery] = useState<{
    parents: Array<{ id: string; collection: 'leads' | 'companies'; companyName: string; status: string; franchisee?: string; isParent: boolean }>;
    children: Array<{ id: string; collection: 'leads' | 'companies'; companyName: string; status: string; franchisee?: string; isParent: boolean }>;
    hasAnyLinkedRecord: boolean;
  } | null>(null);
  const [loadingLinkedDiscovery, setLoadingLinkedDiscovery] = useState(false);

  const refreshLinkedDiscovery = async () => {
    if (!lead?.id) return;
    setLoadingLinkedDiscovery(true);
    try {
      const res = await fetch(`/api/lpo-leads/sync-linked?lpoLeadId=${encodeURIComponent(lead.id)}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setLinkedDiscovery({
          parents: json.parents || [],
          children: json.children || [],
          hasAnyLinkedRecord: Boolean(json.hasAnyLinkedRecord),
        });
      }
    } catch (e) {
      console.warn('Could not refresh linked CRM discovery:', e);
    } finally {
      setLoadingLinkedDiscovery(false);
    }
  };

  useEffect(() => {
    refreshLinkedDiscovery();
  }, [lead?.id, lead?.createdParentLeadId, lead?.linkedLeadId, lead?.isConverted]);

  // LPO.Plus Suburb Validation & Syncing
  const [lpoSuburbs, setLpoSuburbs] = useState<any[]>([]);
  const [loadingLpoSuburbs, setLoadingLpoSuburbs] = useState(false);
  const [isSyncingLpoSuburbs, setIsSyncingLpoSuburbs] = useState(false);

  useEffect(() => {
    if (!lead?.id) return;

    async function checkLpoSuburbs() {
      setLoadingLpoSuburbs(true);
      try {
        const franchiseeRefs = new Set<string>();
        const parentLpoId = (lead as any).ausPostParentLpoId || lead.lpoLeadId || lead.linkedLpoLeadId || lead.id;
        const extractedSuburbs: any[] = [];

        if (lead.franchisee_id) franchiseeRefs.add(String(lead.franchisee_id));
        if ((lead as any).franchiseeInternalId) franchiseeRefs.add(String((lead as any).franchiseeInternalId));
        if ((lead as any).franchisee) franchiseeRefs.add(String((lead as any).franchisee));

        // Check linkedFranchisees array on lead
        const linkedFrans = (lead as any).linkedFranchisees;
        if (Array.isArray(linkedFrans)) {
          linkedFrans.forEach((lf: any) => {
            if (!lf) return;
            if (lf.franchiseeId) franchiseeRefs.add(String(lf.franchiseeId));
            if (lf.internalId) franchiseeRefs.add(String(lf.internalId));
            if (lf.id) franchiseeRefs.add(String(lf.id));
            if (lf.name) franchiseeRefs.add(String(lf.name));
            if (lf.franchiseeName) franchiseeRefs.add(String(lf.franchiseeName));

            let embedded = lf.ausPostSuburbsJson || lf.ausPostTerritoryJson || lf.suburbs;
            if (typeof embedded === 'string') {
              try { embedded = JSON.parse(embedded); } catch (e) {}
            }
            if (Array.isArray(embedded) && embedded.length > 0) {
              extractedSuburbs.push(...embedded);
            }
          });
        }

        // Check linkedFranchiseeIds array on lead
        const linkedFranIds = (lead as any).linkedFranchiseeIds;
        if (Array.isArray(linkedFranIds)) {
          linkedFranIds.forEach((id: any) => {
            if (id) franchiseeRefs.add(String(id));
          });
        }

        // Candidate parent IDs to match child companies / leads
        const parentIdSet = new Set<string>();
        if (lead.id) parentIdSet.add(String(lead.id));
        if ((lead as any).internalId) parentIdSet.add(String((lead as any).internalId));
        if ((lead as any).netsuiteId) parentIdSet.add(String((lead as any).netsuiteId));
        if ((lead as any).prospectPlusId) parentIdSet.add(String((lead as any).prospectPlusId));
        if (lead.lpoLeadId) parentIdSet.add(String(lead.lpoLeadId));
        if ((lead as any).linkedLpoLeadId) parentIdSet.add(String((lead as any).linkedLpoLeadId));
        if ((lead as any).ausPostParentLpoId) parentIdSet.add(String((lead as any).ausPostParentLpoId));
        if (parentLpoId) parentIdSet.add(String(parentLpoId));

        // Build queries across leads and companies collections
        const childQueries: any[] = [];
        for (const pId of Array.from(parentIdSet)) {
          childQueries.push(
            query(collection(firestore, 'leads'), where('parentLeadId', '==', pId)),
            query(collection(firestore, 'leads'), where('parentCompanyId', '==', pId)),
            query(collection(firestore, 'leads'), where('createdParentLeadId', '==', pId)),
            query(collection(firestore, 'leads'), where('ausPostParentLpoId', '==', pId)),
            query(collection(firestore, 'companies'), where('parentCompanyId', '==', pId)),
            query(collection(firestore, 'companies'), where('parentLeadId', '==', pId)),
            query(collection(firestore, 'companies'), where('createdParentLeadId', '==', pId)),
            query(collection(firestore, 'companies'), where('ausPostParentLpoId', '==', pId))
          );
        }

        const childSnaps = await Promise.all(childQueries.map(q => getDocs(q).catch(() => ({ docs: [] }))));

        childSnaps.forEach(snap => {
          snap.docs.forEach((docSnap: any) => {
            const d = docSnap.data();
            if (!d) return;

            if (d.franchisee_id) franchiseeRefs.add(String(d.franchisee_id));
            if (d.franchiseeInternalId) franchiseeRefs.add(String(d.franchiseeInternalId));
            if (d.franchisee) franchiseeRefs.add(String(d.franchisee));
            if (Array.isArray(d.linkedFranchiseeIds)) {
              d.linkedFranchiseeIds.forEach((id: any) => { if (id) franchiseeRefs.add(String(id)); });
            }
            if (Array.isArray(d.linkedFranchisees)) {
              d.linkedFranchisees.forEach((lf: any) => {
                if (!lf) return;
                if (lf.franchiseeId) franchiseeRefs.add(String(lf.franchiseeId));
                if (lf.internalId) franchiseeRefs.add(String(lf.internalId));
                if (lf.id) franchiseeRefs.add(String(lf.id));
                if (lf.name) franchiseeRefs.add(String(lf.name));
                if (lf.franchiseeName) franchiseeRefs.add(String(lf.franchiseeName));

                let embedded = lf.ausPostSuburbsJson || lf.ausPostTerritoryJson || lf.suburbs;
                if (typeof embedded === 'string') {
                  try { embedded = JSON.parse(embedded); } catch (e) {}
                }
                if (Array.isArray(embedded) && embedded.length > 0) {
                  extractedSuburbs.push(...embedded);
                }
              });
            }
          });
        });

        // Load all franchisees from franchisees collection
        const allFranchisees = await getAllFranchisees();

        for (const ref of Array.from(franchiseeRefs)) {
          if (!ref) continue;
          const cleanRef = String(ref).trim().toLowerCase();

          // Match franchisee document from franchisees collection
          const fData = allFranchisees.find(f => {
            if (!f) return false;
            return (
              String(f.id || '').trim().toLowerCase() === cleanRef ||
              String(f.internalId || '').trim().toLowerCase() === cleanRef ||
              String((f as any).prospectPlusId || '').trim().toLowerCase() === cleanRef ||
              String(f.name || '').trim().toLowerCase() === cleanRef ||
              String((f as any).code || '').trim().toLowerCase() === cleanRef
            );
          });

          if (fData) {
            let suburbs = fData.ausPostSuburbsJson || (fData as any).ausPostTerritoryJson || (fData as any).territoryJson || (fData as any).ausPostSuburbsRaw || (fData as any).custentity_ap_suburbs_json;
            if (typeof suburbs === 'string') {
              try { suburbs = JSON.parse(suburbs); } catch (e) {}
            }
            if (Array.isArray(suburbs) && suburbs.length > 0) {
              const matchingByParentLpo = suburbs.filter((s: any) =>
                s?.parent_lpo_id && parentIdSet.has(String(s.parent_lpo_id).trim())
              );
              const suburbsToUse =
                matchingByParentLpo.length > 0
                  ? matchingByParentLpo
                  : suburbs.filter((s: any) => !s?.parent_lpo_id || s.parent_lpo_id === '- None -');
              extractedSuburbs.push(...suburbsToUse);
            }
          }
        }

        const seenSuburbs = new Set<string>();
        const uniqueSuburbs = extractedSuburbs.filter((item: any) => {
          if (!item) return false;
          const key = `${item.suburbs || item.suburb || ''}|${item.state || ''}|${item.post_code || item.postcode || ''}`.toLowerCase();
          if (seenSuburbs.has(key)) return false;
          seenSuburbs.add(key);
          return true;
        });

        setLpoSuburbs(uniqueSuburbs);
      } catch (err) {
        console.error('Error checking LPO franchisee suburbs:', err);
      } finally {
        setLoadingLpoSuburbs(false);
      }
    }

    checkLpoSuburbs();
  }, [lead?.id]);

  const handleSyncLpoSuburbs = async () => {
    const targetNetsuiteId = lead?.createdParentLeadId || lead?.linkedLeadId || lead?.netsuiteId || lead?.id;
    if (!targetNetsuiteId) return;

    setIsSyncingLpoSuburbs(true);
    try {
      const res = await fetch('/api/lpo-plus/resync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerInternalId: targetNetsuiteId,
          netsuiteId: targetNetsuiteId,
          lpoId: lead.id,
          lpoName: lead.lpoName,
          address1: lead.address1 || '',
          street: lead.address2 || lead.street || '',
          city: lead.city || '',
          state: lead.state || '',
          zip: lead.postcode || lead.zip || '',
          latitude: lead.lat ?? lead.latitude ?? '',
          longitude: lead.lng ?? lead.longitude ?? '',
          ampoRate: lead.ampoRate,
          pmpoRate: lead.pmpoRate,
          packageRate: lead.packageRate,
          additionalBagRate: lead.additionalBagRate,
          territorySuburbs: lpoSuburbs,
          upsert: true,
        })
      });

      const data = await res.json();
      if (data.success) {
        toast({
          title: 'Parent LPO Details Resynced',
          description: `Successfully resynced Parent LPO details, rates, address, and ${data.count ?? lpoSuburbs.length} suburb mapping(s) into mp-lpo-connect database.`
        });

        await logActivity(
          lead.id,
          {
            type: 'Update',
            notes: `Resynced Parent LPO details (${lead.lpoName}), rates, address, and ${data.count ?? lpoSuburbs.length} suburb mapping(s) into mp-lpo-connect DB.`,
            author: userProfile?.displayName || userProfile?.email || 'System User',
          },
          'lpo_leads'
        );
      } else {
        throw new Error(data.error || data.message || 'Failed to resync Parent LPO details');
      }
    } catch (err: any) {
      console.error('Error resyncing LPO details:', err);
      toast({
        variant: 'destructive',
        title: 'Resync Error',
        description: err.message || 'Failed to resync Parent LPO details to LPO.Plus database.'
      });
    } finally {
      setIsSyncingLpoSuburbs(false);
    }
  };

  // Sync real-time updates for activities/notes
  useEffect(() => {
    const q = query(
      collection(firestore, 'lpo_leads', lead.id, 'activity'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      setActivities(list);
      setLoadingActivities(false);
    }, (err) => {
      console.error('Error fetching activities:', err);
      setLoadingActivities(false);
    });

    return () => unsubscribe();
  }, [lead.id]);

  const handleStatusChange = async (newStatus: string) => {
    if (newStatus === 'Lost') {
      if (isAccountManagerUser(userProfile) && !pendingConfirmed) {
        try {
          const { pendingAppointments, pendingTasks: tasks } = await getPendingItemsForLead(lead.id, lead);
          if (pendingAppointments.length > 0) {
            setPendingAppts(pendingAppointments);
            setPendingTasks(tasks);
            setPendingItemsModalOpen(true);
            return;
          }
        } catch (e) {
          console.error('Error checking pending items for LPO lead:', e);
        }
      }

      const confirmLost = window.confirm(
        'Marking this LPO Lead as Lost will update all linked parent and child leads/companies to Lost, disable LPO.Plus account access, and send an email notification to Fiona Harrison & Michael McDaid.\n\nDo you wish to proceed?'
      );
      if (!confirmLost) return;
    }

    setSavingStatus(true);
    try {
      if (newStatus === 'Lost') {
        const res = await fetch('/api/lpo-leads/mark-lost', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lpoLeadId: lead.id,
            updatedBy: userProfile?.displayName || userProfile?.email || 'System User'
          })
        });
        const data = await res.json();
        if (!data.success) {
          throw new Error(data.error || 'Failed to process Lost status');
        }
      } else {
        const docRef = doc(firestore, 'lpo_leads', lead.id);
        const updatePayload: any = { status: newStatus };
        if (newStatus === 'Not Using LPO.Plus') {
          updatePayload.notUsingLpoPlus = true;
        } else if (lead.notUsingLpoPlus) {
          updatePayload.notUsingLpoPlus = false;
        }
        await updateDoc(docRef, updatePayload);
        
        // Log status change activity
        await addDoc(collection(firestore, 'lpo_leads', lead.id, 'activity'), {
          type: 'StatusChange',
          notes: `Status updated from "${status}" to "${newStatus}"`,
          author: userProfile?.displayName || userProfile?.email || 'System User',
          createdAt: serverTimestamp(),
        });
      }

      setStatus(newStatus);
      setLead((prev: any) => ({ ...prev, status: newStatus, notUsingLpoPlus: newStatus === 'Not Using LPO.Plus' ? true : false }));
      toast({
        title: newStatus === 'Lost' ? 'LPO Lead & Linked Records Marked Lost' : 'Status Updated',
        description: newStatus === 'Lost'
          ? 'LPO Lead and all linked parent/child leads marked as Lost. LPO.Plus access disabled & email notification sent to Fiona & Michael.'
          : `Lead status changed to ${newStatus}.`,
      });
    } catch (err: any) {
      console.error('Error updating status:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err.message || 'Failed to update lead status.',
      });
    } finally {
      setSavingStatus(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;

    try {
      const authorName = userProfile?.displayName || userProfile?.email || 'System User';
      const nowIso = new Date().toISOString();
      const content = noteContent.trim();

      await addDoc(collection(firestore, 'lpo_leads', lead.id, 'activity'), {
        type: 'Note',
        notes: content,
        author: authorName,
        createdAt: serverTimestamp(),
      });

      const targetParentId = lead.createdParentLeadId || lead.linkedLeadId || lead.parentLeadId;
      const childIds: string[] = Array.isArray(lead.createdChildLeadIds) ? lead.createdChildLeadIds : [];
      const crmLeadIdsToSync = new Set<string>();
      if (targetParentId) crmLeadIdsToSync.add(targetParentId);
      childIds.forEach(id => crmLeadIdsToSync.add(id));

      for (const crmId of Array.from(crmLeadIdsToSync)) {
        try {
          const lRef = doc(firestore, 'leads', crmId);
          const lSnap = await getDoc(lRef);
          if (lSnap.exists()) {
            await logNoteActivity(crmId, {
              content: `LPO Lead Note: ${content}`,
              author: authorName,
              date: nowIso,
            }, 'leads');
          } else {
            const cRef = doc(firestore, 'companies', crmId);
            const cSnap = await getDoc(cRef);
            if (cSnap.exists()) {
              await logNoteActivity(crmId, {
                content: `LPO Lead Note: ${content}`,
                author: authorName,
                date: nowIso,
              }, 'companies');
            }
          }
        } catch (e) {
          console.warn(`Could not sync LPO note to CRM lead ${crmId}:`, e);
        }
      }

      setNoteContent('');
      toast({
        title: 'Note Added',
        description: 'Staff note successfully recorded and synced to linked CRM lead records.',
      });
    } catch (err) {
      console.error('Error adding note:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to add staff note.',
      });
    }
  };

  const handleSaveServiceRates = async () => {
    if (isScfAccepted) {
      toast({
        variant: 'destructive',
        title: 'Editing Locked',
        description: 'Service rates cannot be updated after SCF has been accepted.'
      });
      return;
    }

    setSavingRates(true);
    try {
      const am = parseFloat(editAmpo) || 0;
      const pm = parseFloat(editPmpo) || 0;
      const pkg = parseFloat(editPackage) || 0;
      const add = parseFloat(editAddBag) || 0;

      const updatedRates = {
        ampoRate: am,
        pmpoRate: pm,
        packageRate: pkg,
        additionalBagRate: add,
      };

      const res = await fetch('/api/lpo-leads/sync-linked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lpoLeadId: lead.id,
          updates: updatedRates,
          author: userProfile?.displayName || userProfile?.email || 'System User',
          resyncLpoPlus: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to sync service rates');
      }

      setLead((prev: any) => ({
        ...prev,
        ...updatedRates,
        servicesAndRates: {
          ...(prev.servicesAndRates || {}),
          ...updatedRates,
        },
      }));
      await refreshLinkedDiscovery();

      toast({
        title: 'Service Rates Updated & Synced',
        description: `Updated LPO Lead and synced rates to ${json.updatedParentsCount || 0} parent & ${json.updatedChildrenCount || 0} child CRM record(s).`
      });

      setIsEditRatesOpen(false);
    } catch (err) {
      console.error('Error updating service rates:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to update service rates.'
      });
    } finally {
      setSavingRates(false);
    }
  };

  // Franchisee Resolution & Editing State
  const [isEditFranchiseesOpen, setIsEditFranchiseesOpen] = useState(false);
  const [allFranchisees, setAllFranchisees] = useState<any[]>([]);
  const [selectedFranchiseeNames, setSelectedFranchiseeNames] = useState<string[]>([]);
  const [savingFranchisees, setSavingFranchisees] = useState(false);

  const getResolvedFranchisees = (leadData: any): string[] => {
    if (!leadData) return [];
    const names: string[] = [];

    if (leadData.linkedFranchisees && Array.isArray(leadData.linkedFranchisees) && leadData.linkedFranchisees.length > 0) {
      leadData.linkedFranchisees.forEach((f: any) => {
        if (typeof f === 'string' && f.trim()) names.push(f.trim());
        else if (typeof f === 'object' && f) {
          const n = f.name || f.franchiseeName || f.companyName || f.label || f.title;
          if (n && typeof n === 'string' && n.trim()) names.push(n.trim());
        }
      });
    }

    if (leadData.franchisees && Array.isArray(leadData.franchisees) && leadData.franchisees.length > 0) {
      leadData.franchisees.forEach((f: any) => {
        if (typeof f === 'string' && f.trim()) names.push(f.trim());
        else if (typeof f === 'object' && f) {
          const n = f.name || f.franchiseeName || f.companyName || f.label || f.title;
          if (n && typeof n === 'string' && n.trim()) names.push(n.trim());
        }
      });
    }

    const directFields = [
      leadData.linkedFranchiseeName,
      leadData.companyNameFranchise,
      leadData.franchiseeName,
      leadData.franchisee,
      leadData.assignedFranchisee,
      leadData.assignedFranchiseeName
    ];

    directFields.forEach((val) => {
      if (val && typeof val === 'string' && val.trim()) {
        val.split(',').forEach((s) => {
          if (s.trim()) names.push(s.trim());
        });
      }
    });

    return Array.from(new Set(names));
  };

  const handleOpenEditFranchisees = async () => {
    setSelectedFranchiseeNames(getResolvedFranchisees(lead));
    setIsEditFranchiseesOpen(true);
    if (allFranchisees.length === 0) {
      try {
        const snap = await getDocs(collection(firestore, 'franchisees'));
        const list: any[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          const fName = data.name || data.mainContact || docSnap.id;
          list.push({ id: docSnap.id, name: fName, ...data });
        });
        list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setAllFranchisees(list);
      } catch (err) {
        console.error('Error fetching franchisees:', err);
      }
    }
  };

  const handleSaveFranchisees = async () => {
    setSavingFranchisees(true);
    try {
      const linkedFranchiseesPayload = selectedFranchiseeNames.map((name) => {
        const matchingDoc = allFranchisees.find((f) => (f.name || f.mainContact) === name);
        return {
          franchiseeId: matchingDoc?.id || name,
          name: name,
        };
      });

      const combinedName = selectedFranchiseeNames.join(', ');
      const updatePayload: any = {
        linkedFranchisees: linkedFranchiseesPayload,
        linkedFranchiseeName: combinedName || null,
        companyNameFranchise: combinedName || null,
      };

      const res = await fetch('/api/lpo-leads/sync-linked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lpoLeadId: lead.id,
          updates: updatePayload,
          author: userProfile?.displayName || userProfile?.email || 'System User',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to sync franchisee assignment');
      }

      setLead((prev: any) => ({
        ...prev,
        linkedFranchisees: linkedFranchiseesPayload,
        linkedFranchiseeName: combinedName || null,
        companyNameFranchise: combinedName || null,
      }));
      await refreshLinkedDiscovery();

      toast({
        title: 'Franchisee Assignment Updated & Synced',
        description: `Linked franchisee(s) set to: ${combinedName || 'Unassigned'} (synced to ${json.updatedParentsCount || 0} parent record(s)).`,
      });

      setIsEditFranchiseesOpen(false);
    } catch (err) {
      console.error('Error updating franchisee assignment:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to update franchisee assignment.',
      });
    } finally {
      setSavingFranchisees(false);
    }
  };

  // Reset CRM Leads State
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [resettingLeads, setResettingLeads] = useState(false);

  const executeUnlinkAndReset = async (mode: 'delete_and_unlink' | 'verify_unlinked') => {
    setResettingLeads(true);
    try {
      const res = await fetch('/api/lpo-leads/unlink-and-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lpoLeadId: lead.id,
          mode,
          author: userProfile?.displayName || userProfile?.email || 'System User',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to unlink CRM records');
      }

      const updatedLeadState = {
        ...lead,
        isConverted: false,
        createdParentLeadId: undefined,
        createdChildLeadIds: undefined,
        linkedLeadId: undefined,
        linkedCustomerId: undefined,
        linkedLeadCompanyName: undefined,
        rawCustomerName: undefined,
        status: 'Franchisees Assigned',
        conversionStep: 1,
      };
      setLead(updatedLeadState);
      setStatus('Franchisees Assigned');
      setIsEditingConversion(true);
      await refreshLinkedDiscovery();

      toast({
        title: mode === 'delete_and_unlink' ? 'CRM Records Deleted & Unlinked' : 'Link Verified & Removed',
        description:
          mode === 'delete_and_unlink'
            ? `Deleted ${json.deletedCount || 0} linked Parent/Child record(s) across leads & companies and reset conversion.`
            : 'Verified no linked leads/companies remain and removed the link.',
      });

      setIsResetDialogOpen(false);
    } catch (err: any) {
      console.error('Error resetting CRM leads:', err);
      toast({
        variant: 'destructive',
        title: 'Cannot Remove Link',
        description: err.message || 'Failed to delete or unlink CRM records.',
      });
    } finally {
      setResettingLeads(false);
    }
  };

  const handleResetCrmLeads = async () => {
    await executeUnlinkAndReset('delete_and_unlink');
  };

  const handleUpdateLpoStatus = async (newStatus: string, notes: string) => {
    try {
      if (newStatus === 'Lost') {
        const res = await fetch('/api/lpo-leads/mark-lost', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lpoLeadId: lead.id,
            lossReason: notes,
            updatedBy: userProfile?.displayName || userProfile?.email || 'System User'
          })
        });
        const data = await res.json();
        if (!data.success) {
          throw new Error(data.error || 'Failed to process Lost status');
        }
      } else {
        const docRef = doc(firestore, 'lpo_leads', lead.id);
        const updatePayload: any = { status: newStatus };
        if (newStatus === 'Not Using LPO.Plus') {
          updatePayload.notUsingLpoPlus = true;
        } else if (lead.notUsingLpoPlus) {
          updatePayload.notUsingLpoPlus = false;
        }
        await updateDoc(docRef, updatePayload);
        
        await addDoc(collection(firestore, 'lpo_leads', lead.id, 'activity'), {
          type: 'StatusChange',
          notes,
          author: userProfile?.displayName || userProfile?.email || 'System User',
          createdAt: serverTimestamp(),
        });
      }

      setLead((prev: any) => ({ ...prev, status: newStatus, notUsingLpoPlus: newStatus === 'Not Using LPO.Plus' ? true : false }));
      setStatus(newStatus);
      toast({
        title: newStatus === 'Lost' ? 'LPO Lead & Linked Records Marked Lost' : 'Status Updated',
        description: newStatus === 'Lost'
          ? 'LPO Lead and linked records marked as Lost. LPO.Plus access disabled & email notification sent to Fiona & Michael.'
          : `Status changed to ${newStatus}.`,
      });
    } catch (err: any) {
      console.error('Error updating LPO status:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err.message || 'Failed to update status.',
      });
    }
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return '—';
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return date.toLocaleDateString('en-AU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const statusOptions = ['New', 'Linked to Partner Location', 'Induction', 'Operations Setup', 'Franchisees Assigned', 'SCF Sent', 'SCF Accepted', 'Signed', 'LPO.Plus Access Sent', 'LPO.Plus Logged In', 'Not Using LPO.Plus', 'Lead Created', 'Lost'];

  const [isRecheckingPortal, setIsRecheckingPortal] = useState(false);

  const handleRecheckLpoPlusStatus = async () => {
    setIsRecheckingPortal(true);
    try {
      const res = await fetch('/api/lpo-leads/sync-portal-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lpoLeadId: lead.id }),
      });
      const data = await res.json();
      if (data.success) {
        if (data.updatesLog && data.updatesLog.length > 0) {
          const newSt = data.updatesLog[0].newStatus;
          setStatus(newSt);
          setLead((prev: any) => ({ ...prev, status: newSt }));
          toast({
            title: 'LPO.Plus Status Updated',
            description: `Status updated to '${newSt}' based on live LPO.Plus database check.`,
          });
        } else {
          toast({
            title: 'Status Verified',
            description: `LPO.Plus status is up-to-date ('${status}').`,
          });
        }
      } else {
        throw new Error(data.error || 'Failed to verify portal status');
      }
    } catch (err: any) {
      console.error('Error rechecking LPO.Plus status:', err);
      toast({
        variant: 'destructive',
        title: 'Check Failed',
        description: err.message || 'Failed to re-check status against LPO.Plus database.',
      });
    } finally {
      setIsRecheckingPortal(false);
    }
  };

  const isLiveLpoPlusActive =
    status === 'LPO.Plus Logged In' ||
    status === 'LPO.Plus Access Sent' ||
    lead.lpoPlusStatus === 'Provisioned';

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {!isLiveLpoPlusActive && (lead.status === 'Not Using LPO.Plus' || lead.notUsingLpoPlus) && (
        <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-xl text-amber-950 flex items-center justify-between flex-wrap gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-200/60 text-amber-900 rounded-lg">
              <Ban className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-amber-950">Not Using LPO.Plus System</h4>
              <p className="text-xs text-amber-800 mt-0.5">This Licensed Post Office lead has been marked as not utilizing the LPO.Plus platform.</p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleUpdateLpoStatus('New', 'LPO.Plus system usage re-enabled.')}
            className="border-amber-600 text-amber-900 hover:bg-amber-100 font-bold text-xs"
          >
            Re-enable LPO.Plus System
          </Button>
        </div>
      )}

      {/* Header card */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200/80 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="p-3 bg-teal-50 text-[#095c7b] rounded-lg">
            <Building className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900">{lead.lpoName}</h1>
              <Badge className="bg-slate-100 text-[#095c7b] hover:bg-slate-100 border-[#095c7b]/20">
                {lead.prospectPlusId}
              </Badge>
              <Badge className="bg-[#eef6ed] text-[#095c7b] hover:bg-[#eef6ed] border-[#095c7b]/10 font-semibold">
                {status}
              </Badge>
            </div>
            <p className="text-slate-500 text-sm mt-1">
              LPO Owner: <span className="font-semibold text-slate-700">{lead.lpoOwnerName}</span>
              {lead.abn && <span className="ml-3 text-xs bg-slate-100 text-slate-700 font-mono px-2 py-0.5 rounded border border-slate-200">ABN: {lead.abn}</span>}
            </p>
            
            {hasLinkedCustomer && (
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-100 flex-wrap text-xs">
                <span className="text-slate-500 font-semibold flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                  Linked CRM Customer:
                </span>
                {lead.linkedLeadId ? (
                  <a
                    href={`/leads/${lead.linkedLeadId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#095c7b] hover:underline bg-blue-50 px-2 py-0.5 rounded border border-blue-200"
                  >
                    {lead.linkedLeadCompanyName || lead.rawCustomerName || 'CRM Lead'}
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                ) : (
                  <span className="font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                    {lead.linkedLeadCompanyName || lead.rawCustomerName}
                  </span>
                )}
                {lead.linkedCustomerId && (
                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 font-mono text-[10px] font-bold">
                    ID: {lead.linkedCustomerId}
                  </Badge>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <Button
            onClick={handleSyncLpoSuburbs}
            disabled={isSyncingLpoSuburbs || loadingLpoSuburbs}
            variant="outline"
            size="sm"
            className="border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isSyncingLpoSuburbs ? 'animate-spin' : ''}`} />
            {isSyncingLpoSuburbs ? 'Resyncing LPO Details...' : `Resync LPO Details (${lpoSuburbs.length})`}
          </Button>
          <Button
            onClick={handleRecheckLpoPlusStatus}
            disabled={isRecheckingPortal}
            variant="outline"
            size="sm"
            className="border-teal-600 text-teal-700 hover:bg-teal-50 font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isRecheckingPortal ? 'animate-spin' : ''}`} />
            Re-check LPO.Plus Status
          </Button>
          {(lead.isConverted || linkedDiscovery?.hasAnyLinkedRecord) && (
            <Button
              onClick={() => setIsEditingConversion((prev) => !prev)}
              className="bg-[#095c7b] hover:bg-[#053647] text-white font-semibold text-sm rounded-lg"
            >
              <Edit3 className="w-4 h-4 mr-1.5" />
              {isEditingConversion ? 'Cancel Edit' : 'Edit & Sync Linked Details'}
            </Button>
          )}
          <span className="text-sm font-semibold text-slate-600">Sales Process:</span>
          <select
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            disabled={savingStatus}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#095c7b]"
          >
            {statusOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Contact and address details */}
        <div className="lg:col-span-2 space-y-6">
          {lead.isConverted && !isEditingConversion ? (
            <Card className="border-emerald-200 bg-emerald-50/10 shadow-sm border-2">
              <CardHeader className="bg-emerald-50/30 border-b border-emerald-100 flex flex-row items-center justify-between py-4">
                <div>
                  <CardTitle className="text-lg font-bold text-slate-800 flex items-center gap-1.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    LPO Lead Converted
                  </CardTitle>
                  <CardDescription className="text-emerald-700/80 text-xs">
                    This LPO Lead has been successfully converted.
                  </CardDescription>
                </div>
                {lead.convertedAt && (
                  <span className="text-xs text-emerald-600 font-medium">
                    Converted: {new Date(lead.convertedAt).toLocaleDateString('en-AU')}
                  </span>
                )}
              </CardHeader>
              <CardContent className="p-5 space-y-6">
                
                {/* Linked Inbound Lead & Child Records */}
                <div className="p-4 bg-blue-50/50 rounded-lg border border-blue-150 shadow-sm space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">Linked CRM Parent &amp; Child Records</p>
                      {lead.linkedLeadId || lead.createdParentLeadId || (linkedDiscovery?.parents?.length ?? 0) > 0 ? (
                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#095c7b]">{lead.linkedLeadCompanyName || lead.lpoName || 'CRM Lead'}</span>
                          <Badge className="bg-[#095c7b] text-white text-[10px]">ID: {lead.createdParentLeadId || lead.linkedLeadId || linkedDiscovery?.parents?.[0]?.id}</Badge>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-400 mt-1 italic">No linked CRM lead or company</p>
                      )}
                    </div>
                    {(lead.linkedLeadId || lead.createdParentLeadId) && (
                      <Button asChild size="sm" className="bg-[#095c7b] hover:bg-[#053647]">
                        <a href={`/${linkedDiscovery?.parents?.[0]?.collection || 'leads'}/${lead.createdParentLeadId || lead.linkedLeadId}`}>
                          View Parent Record
                        </a>
                      </Button>
                    )}
                  </div>

                  {linkedDiscovery && (linkedDiscovery.parents.length > 0 || linkedDiscovery.children.length > 0) && (
                    <div className="pt-2 border-t border-blue-200/60 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Active Links ({linkedDiscovery.parents.length} Parent, {linkedDiscovery.children.length} Child) — Updates sync automatically; new lead creation is locked while linked:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {[...linkedDiscovery.parents, ...linkedDiscovery.children].map((rec) => (
                          <a
                            key={`${rec.collection}:${rec.id}`}
                            href={`/${rec.collection}/${rec.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-[11px] font-medium text-slate-700"
                          >
                            <Badge variant="outline" className="text-[9px] px-1 py-0 uppercase">
                              {rec.collection === 'companies' ? 'Company' : 'Lead'} · {rec.isParent ? 'Parent' : 'Child'}
                            </Badge>
                            <span className="truncate max-w-[180px]">{rec.companyName}</span>
                            <ArrowUpRight className="w-3 h-3 text-[#095c7b]" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* LPO.PLUS Account & Access Credentials */}
                {(() => {
                  const isLiveActive = status === 'LPO.Plus Logged In' || status === 'LPO.Plus Access Sent' || lead.lpoPlusStatus === 'Provisioned';
                  const isNotUsing = !isLiveActive && (status === 'Not Using LPO.Plus' || Boolean(lead.notUsingLpoPlus));

                  return (
                    <div className={`p-4 rounded-xl border shadow-sm space-y-3 ${isNotUsing ? 'bg-slate-50 border-slate-200' : 'bg-teal-50/50 border-teal-200/80'}`}>
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <div className={`p-1.5 text-white rounded-md ${isNotUsing ? 'bg-slate-500' : 'bg-[#095c7b]'}`}>
                            <Key className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-800">LPO.PLUS Account & Access Credentials</h4>
                            <p className="text-xs text-slate-500">
                              {isNotUsing
                                ? 'Not Using LPO.Plus (Opted Out) — Account not provisioned in lpoconnect DB'
                                : isLiveActive
                                ? 'Provisioned in mp-lpo-connect / lpoconnect database'
                                : 'Awaiting provisioning in lpoconnect database'}
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={
                            isNotUsing
                              ? 'bg-slate-100 text-slate-700 border-slate-300 text-xs font-semibold'
                              : isLiveActive
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 text-xs font-semibold'
                              : 'bg-amber-100 text-amber-800 border-amber-300 text-xs font-semibold'
                          }
                        >
                          {status || (isNotUsing ? 'Not Using LPO.Plus' : 'Not Created Yet')}
                        </Badge>
                      </div>

                      {isNotUsing ? (
                        <div className="bg-white p-3 rounded-lg border border-slate-200 text-xs text-slate-600">
                          This LPO is currently designated as <strong>Not Using LPO.Plus</strong>. No user or access credentials have been created in the <code>lpoconnect</code> database.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                          <div className="p-2.5 bg-white rounded-lg border border-slate-200/80">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Sign-In Portal</p>
                            <a
                              href="https://lpo.plus/signin"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-bold text-[#095c7b] hover:underline flex items-center gap-1 mt-0.5"
                            >
                              https://lpo.plus/signin
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>

                          <div className="p-2.5 bg-white rounded-lg border border-slate-200/80">
                            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Username (Email)</p>
                            <p className="text-xs font-mono font-bold text-slate-800 truncate mt-0.5">{lead.email}</p>
                          </div>

                          <div className="p-2.5 bg-white rounded-lg border border-slate-200/80 flex items-center justify-between">
                            <div>
                              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Default Password</p>
                              <p className="text-xs font-mono font-bold text-[#095c7b] mt-0.5">{lead.defaultPassword || 'MailPlus2026!'}</p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={handleSyncLpoSuburbs}
                                disabled={isSyncingLpoSuburbs || loadingLpoSuburbs}
                                className="h-8 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 font-medium text-xs px-2.5"
                              >
                                {isSyncingLpoSuburbs ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                                    Resyncing...
                                  </>
                                ) : (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 mr-1 text-[#095c7b]" />
                                    Resync LPO Details ({lpoSuburbs.length})
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  const credText = `LPO.PLUS Credentials:\nPortal: https://lpo.plus/signin\nUsername: ${lead.email}\nPassword: ${lead.defaultPassword || 'MailPlus2026!'}`;
                                  navigator.clipboard.writeText(credText);
                                  toast({
                                    title: 'Credentials Copied',
                                    description: 'LPO.PLUS sign-in details copied to clipboard.',
                                  });
                                }}
                                className="h-8 px-2 text-slate-600 hover:text-[#095c7b] hover:bg-slate-100"
                                title="Copy Credentials"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Delete Created CRM Leads & Reset Conversion Button */}
                {(lead.createdParentLeadId || lead.linkedLeadId) && (
                  <div className="p-4 bg-rose-50/70 rounded-lg border border-rose-200 shadow-xs flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <p className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                        <Trash2 className="w-4 h-4 text-rose-600" />
                        CRM Leads Management & Re-Conversion
                      </p>
                      <p className="text-xs text-rose-700 mt-0.5">
                        Delete created CRM Parent & Child leads from database to restart conversion wizard from scratch.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setIsResetDialogOpen(true)}
                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                      Delete CRM Leads & Reset Wizard
                    </Button>
                  </div>
                )}

                {/* Linked Partner & Kerry Induction */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3 bg-white rounded-lg border border-slate-100 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500">Linked AusPost Partner Location</p>
                    <p className="text-sm font-bold text-[#095c7b] mt-1">
                      {lead.linkedPartnerLocationName || 'None Linked'}
                    </p>
                    {lead.linkedPartnerLocationId && (
                      <p className="text-xs text-slate-400 mt-0.5">ID: {lead.linkedPartnerLocationId}</p>
                    )}
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-100 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500">Inducted by Kerry</p>
                    <p className="text-sm font-bold text-slate-800 mt-1">
                      {lead.inductedByKerry || 'Yes'}
                    </p>
                  </div>
                </div>

                {/* Agreed Rates */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                      <DollarSign className="w-4 h-4 text-emerald-600" />
                      Agreed Rates (Ex GST)
                    </h4>
                    {isScfAccepted ? (
                      <Badge variant="outline" className="text-[10px] text-slate-500 border-slate-200 bg-slate-50 font-semibold px-2 py-0.5">
                        <Lock className="w-3 h-3 mr-1 text-slate-400" /> Rates Locked (SCF Accepted)
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setIsEditRatesOpen(true)}
                        className="border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 text-xs font-bold py-1 h-7"
                      >
                        <Edit3 className="w-3 h-3 mr-1" /> Edit Rates
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-center">
                      <p className="text-xs text-slate-500 font-medium">AMPO Rate</p>
                      <p className="text-base font-bold text-[#095c7b] mt-0.5">${lead.ampoRate ?? '0'}</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-center">
                      <p className="text-xs text-slate-500 font-medium">PMPO Rate</p>
                      <p className="text-base font-bold text-[#095c7b] mt-0.5">${lead.pmpoRate ?? '0'}</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-center">
                      <p className="text-xs text-slate-500 font-medium">Package Rate</p>
                      <p className="text-base font-bold text-[#095c7b] mt-0.5">${lead.packageRate ?? '0'}</p>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-center">
                      <p className="text-xs text-slate-500 font-medium">Add. Bag Rate</p>
                      <p className="text-base font-bold text-[#095c7b] mt-0.5">${lead.additionalBagRate ?? '0'}</p>
                    </div>
                  </div>
                </div>

                {/* Operations Overview */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                    <Truck className="w-4 h-4 text-emerald-600" />
                    Operations Overview
                  </h4>
                  <div className="p-4 bg-white rounded-lg border border-slate-100 shadow-sm text-sm space-y-2">
                    <p>
                      <span className="text-slate-500 font-medium">Operates own service:</span>{' '}
                      <span className="font-semibold text-slate-800">{lead.operatesCollectionDelivery || 'Yes'}</span>
                    </p>
                    <p>
                      <span className="text-slate-500 font-medium">Last Sweep Time:</span>{' '}
                      <span className="font-semibold text-slate-800">{lead.lastDailySweepTime || '02:00 pm'}</span>
                    </p>
                    <p>
                      <span className="text-slate-500 font-medium">Franchisee Access:</span>{' '}
                      <span className="font-semibold text-slate-800">{lead.franchiseeAccess || 'Car Park'}</span>
                    </p>
                  </div>
                </div>

                {/* Linked Franchisees */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      Linked Franchisees
                    </h4>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleOpenEditFranchisees}
                      className="border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/10 text-xs font-bold py-1 h-7"
                    >
                      <Edit3 className="w-3 h-3 mr-1" /> Edit Franchisees
                    </Button>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {getResolvedFranchisees(lead).length > 0 ? (
                      getResolvedFranchisees(lead).map((fName) => (
                        <Badge key={fName} className="bg-[#095c7b] hover:bg-[#095c7b] text-white py-1.5 px-3 text-xs rounded-full">
                          {fName}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-sm text-slate-500 italic">No franchisees linked.</span>
                    )}
                  </div>
                </div>

                {/* Workflow Actions */}
                <div className="border-t border-slate-200/80 pt-4 space-y-2">
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Workflow Actions
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleUpdateLpoStatus('SCF Sent', 'Service Commencement Form (SCF) emailed to LPO.')}
                      disabled={lead.status !== 'Franchisees Assigned'}
                      className="bg-[#095c7b] text-white hover:bg-[#053647]"
                    >
                      Send SCF
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleUpdateLpoStatus('SCF Accepted', 'SCF accepted and signed by LPO.')}
                      disabled={lead.status !== 'SCF Sent'}
                      className="bg-teal-650 text-white hover:bg-teal-700 font-semibold"
                    >
                      Mark SCF Accepted
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleUpdateLpoStatus('Signed', 'LPO Lead marked as Signed.')}
                      disabled={lead.status === 'Signed'}
                      className="bg-purple-600 text-white hover:bg-purple-700 font-semibold"
                    >
                      Mark Signed
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleUpdateLpoStatus('LPO.Plus Access Sent', 'Access credentials sent to LPO.Plus.')}
                      disabled={lead.status !== 'SCF Accepted' && lead.status !== 'Signed'}
                      className="bg-indigo-600 text-white hover:bg-indigo-700 font-semibold"
                    >
                      Send LPO.Plus Access
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleUpdateLpoStatus('LPO.Plus Logged In', 'LPO owner logged into LPO.Plus.')}
                      disabled={lead.status !== 'LPO.Plus Access Sent'}
                      className="bg-emerald-600 text-white hover:bg-emerald-700 font-semibold"
                    >
                      Simulate LPO.Plus Login
                    </Button>
                    <Button
                      size="sm"
                      variant={lead.status === 'Not Using LPO.Plus' || lead.notUsingLpoPlus ? "outline" : "secondary"}
                      onClick={() => {
                        const isNotUsing = lead.status === 'Not Using LPO.Plus' || lead.notUsingLpoPlus;
                        const nextStatus = isNotUsing ? 'New' : 'Not Using LPO.Plus';
                        handleUpdateLpoStatus(nextStatus, isNotUsing ? 'LPO.Plus system usage re-enabled.' : 'LPO Lead marked as NOT using the LPO.Plus system.');
                      }}
                      className={lead.status === 'Not Using LPO.Plus' || lead.notUsingLpoPlus ? "border-amber-500 text-amber-800 hover:bg-amber-50 font-bold" : "bg-amber-600 text-white hover:bg-amber-700 font-bold"}
                    >
                      <Ban className="w-3.5 h-3.5 mr-1" />
                      {lead.status === 'Not Using LPO.Plus' || lead.notUsingLpoPlus ? 'Re-enable LPO.Plus' : 'Not Using LPO.Plus'}
                    </Button>
                  </div>
                </div>

              </CardContent>
            </Card>
          ) : (
            <LpoConversionWizard
              lead={lead}
              onSuccess={(updatedLead) => {
                setLead((prev: any) => ({ ...prev, ...updatedLead }));
                setStatus(updatedLead.status || status);
                refreshLinkedDiscovery();
                if (updatedLead.isConverted) {
                  setIsEditingConversion(false);
                }
              }}
            />
          )}
        </div>

        {/* Activity Timeline & Enquiry Info Column */}
        <div className="space-y-6">
          <Card className="border-slate-200/80 shadow-sm">
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800">Enquiry Information</CardTitle>
              <CardDescription>Details submitted by LPO owner</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* LPO Overview */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <p className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">LPO Details</p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 text-xs font-medium">LPO Name:</span>
                  <span className="font-bold text-slate-900 text-sm text-right">{lead.lpoName || '—'}</span>
                </div>
                {lead.lpoOwnerName && (
                  <div className="flex items-center justify-between gap-2 border-t border-slate-200/50 pt-1.5">
                    <span className="text-slate-600 text-xs font-medium">LPO Owner:</span>
                    <span className="font-semibold text-slate-800 text-xs text-right">{lead.lpoOwnerName}</span>
                  </div>
                )}
                {lead.abn && (
                  <div className="flex items-center justify-between gap-2 border-t border-slate-200/50 pt-1.5">
                    <span className="text-slate-600 text-xs font-medium">ABN:</span>
                    <span className="font-mono font-semibold text-slate-800 text-xs text-right">{lead.abn}</span>
                  </div>
                )}
              </div>

              {/* Contact Information (Single Column with break-all to prevent overflow) */}
              <div className="grid grid-cols-1 gap-3">
                <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50/70 border border-slate-100 min-w-0 overflow-hidden">
                  <Mail className="h-5 w-5 text-slate-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500 font-medium">Contact Email</p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <a href={`mailto:${lead.email}`} className="text-xs font-semibold text-[#095c7b] hover:underline break-all">
                        {lead.email}
                      </a>
                      {lead.email && (
                        <CopyButton 
                          textToCopy={lead.email} 
                          className="h-5 w-5 text-muted-foreground hover:text-foreground" 
                          iconClassName="h-3 w-3" 
                          toastTitle="Copied" 
                          toastDescription="Email copied to clipboard." 
                        />
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50/70 border border-slate-100 min-w-0 overflow-hidden">
                  <Phone className="h-5 w-5 text-slate-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500 font-medium">Contact Phone</p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!lead.phone) return;
                          initiateOutboundCall(lead.phone, userProfile);
                          const activityPayload = buildInitiatedCallActivity(lead.phone, userProfile, {
                            contextLabel: 'from LPO Lead Profile',
                          });
                          try {
                            await addDoc(collection(firestore, 'lpo_leads', lead.id, 'activity'), {
                              ...activityPayload,
                              createdAt: serverTimestamp(),
                            });
                            const parentId = lead.linkedLeadId || lead.createdParentLeadId;
                            if (parentId) {
                              await logActivity(parentId, activityPayload);
                            }
                          } catch (err) {
                            console.error('Failed to log call activity:', err);
                          }
                        }}
                        className="text-xs font-semibold text-[#095c7b] hover:underline break-all text-left"
                        title="Click to call"
                      >
                        {lead.phone}
                      </button>
                      {lead.phone && (
                        <CopyButton 
                          textToCopy={lead.phone} 
                          className="h-5 w-5 text-muted-foreground hover:text-foreground" 
                          iconClassName="h-3 w-3" 
                          toastTitle="Copied" 
                          toastDescription="Phone number copied to clipboard." 
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {(hasLinkedCustomer || lead.createdParentLeadId || lead.linkedLeadId) && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                    <Building className="h-4 w-4 text-[#095c7b]" />
                    Linked CRM Lead & Quotes
                  </h3>
                  <div className="p-4 border border-blue-200/80 rounded-xl bg-blue-50/50 text-xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-sm">{lead.lpoName || lead.linkedLeadCompanyName || lead.rawCustomerName || 'LPO Parent Lead'}</span>
                      <Badge className="bg-[#095c7b] text-white text-[10px] font-semibold">LPO Network</Badge>
                    </div>
                    <div className="space-y-1 text-slate-600">
                      <p><span className="text-slate-500 font-medium">Assigned Account Manager:</span> <strong className="text-slate-900 font-semibold">Kerry O'Neill</strong></p>
                      <p><span className="text-slate-500 font-medium">Assigned Franchisee:</span> <strong className="text-slate-800">MailPlus Pty Ltd (435)</strong></p>
                      {lead.linkedCustomerId && (
                        <p><span className="text-slate-500 font-medium">Customer Entity ID:</span> <span className="font-mono font-bold text-[#095c7b]">{lead.linkedCustomerId}</span></p>
                      )}
                    </div>
                    <div className="pt-2 border-t border-blue-200/60 flex items-center gap-2 flex-wrap">
                      <a 
                        href={`/leads/${lead.createdParentLeadId || lead.linkedLeadId}`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        className="text-xs font-bold text-[#095c7b] hover:bg-[#095c7b]/10 bg-white px-3 py-1.5 rounded-lg border border-[#095c7b]/30 inline-flex items-center gap-1 shadow-xs transition-colors"
                      >
                        View CRM Lead Profile
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                      <a 
                        href={`/leads/${lead.createdParentLeadId || lead.linkedLeadId}?tab=scf`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        className="text-xs font-bold text-emerald-800 hover:bg-emerald-100 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-300 inline-flex items-center gap-1 shadow-xs transition-colors"
                      >
                        <FileText className="h-3.5 w-3.5 text-emerald-600" />
                        Send Quote / Create SCF
                        <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-slate-400" />
                  Address Details
                </h3>
                <div className="p-4 border border-slate-100 rounded-lg bg-slate-50/20 text-sm space-y-2">
                  <p><span className="text-slate-500 font-medium">Street Address:</span> {lead.address1 ? `${lead.address1}, ` : ''}{lead.address2}</p>
                  <p><span className="text-slate-500 font-medium">Suburb:</span> {lead.city || '—'}</p>
                  <p><span className="text-slate-500 font-medium">State:</span> {lead.state || '—'}</p>
                  <p><span className="text-slate-500 font-medium">Postcode:</span> {lead.postcode || '—'}</p>
                  {(lead.lat && lead.lng) && (
                    <p><span className="text-slate-500 font-medium">Coordinates:</span> {lead.lat}, {lead.lng}</p>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-slate-400" />
                  Form Notes & Comments
                </h3>
                <div className="p-4 border border-slate-100 rounded-lg bg-slate-50/20 text-sm whitespace-pre-wrap">
                  {lead.notes || 'No notes were provided during submission.'}
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs text-slate-400 pt-4 border-t border-slate-100 flex-wrap">
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  Received: {formatDate(lead.createdAt)}
                </span>
                <span className="flex items-center gap-1">
                  <Building className="h-3.5 w-3.5" />
                  Source: <span className="font-semibold text-slate-650">{lead.source || 'Website'}</span>
                </span>
                {lead.pageURL && (
                  <span className="flex items-center gap-1">
                    <Building className="h-3.5 w-3.5" />
                    URL: <a href={lead.pageURL} target="_blank" rel="noopener noreferrer" className="hover:underline">{lead.pageURL}</a>
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Add Staff Note Card */}
          <Card className="border-slate-200/80 shadow-sm">
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800">Add Staff Note</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddNote} className="space-y-4">
                <Textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Record an interaction, call details, or follow-up notes..."
                  rows={4}
                  className="w-full border-slate-200 focus-visible:ring-[#095c7b]"
                />
                <div className="flex justify-end">
                  <Button type="submit" className="bg-[#095c7b] hover:bg-[#053647] text-white font-bold">
                    <Send className="h-4 w-4 mr-2" />
                    Save Note
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="border-slate-200/80 shadow-sm h-full flex flex-col">
            <CardHeader>
              <CardTitle className="text-lg font-semibold text-slate-800">Activity Timeline</CardTitle>
              <CardDescription>History and system updates</CardDescription>
            </CardHeader>
            <CardContent className="flex-1 overflow-y-auto max-h-[600px] space-y-6">
              {loadingActivities ? (
                <div className="text-center text-slate-500 py-4">Loading activities...</div>
              ) : activities.length === 0 ? (
                <div className="text-center text-slate-500 py-4">No activities logged yet.</div>
              ) : (
                <div className="relative border-l-2 border-slate-100 pl-4 ml-2 space-y-6">
                  {activities.map((act) => (
                    <div key={act.id} className="relative">
                      {/* Dot icon */}
                      <span className="absolute -left-[25px] top-1 p-1 bg-white border-2 border-slate-200 rounded-full text-slate-400">
                        {act.type === 'StatusChange' ? (
                          <Clock className="h-3 w-3 text-[#095c7b]" />
                        ) : (
                          <User className="h-3 w-3 text-slate-500" />
                        )}
                      </span>

                      <div>
                        <p className="text-sm font-semibold text-slate-800">{act.author}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{formatDate(act.createdAt)}</p>
                        <div className="text-sm text-slate-600 mt-2 p-2 bg-slate-50/50 rounded-lg border border-slate-100">
                          {act.notes}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* EDIT SERVICE RATES DIALOG */}
      <Dialog open={isEditRatesOpen} onOpenChange={setIsEditRatesOpen}>
        <DialogContent className="max-w-md bg-white rounded-xl shadow-xl p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-emerald-600" />
              Update Service Rates & Sync
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Modify agreed service rates for this LPO lead. Saving will automatically update and synchronize the services and rates on all linked CRM lead records.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">AMPO Rate ($ / sweep)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editAmpo}
                  onChange={(e) => setEditAmpo(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">PMPO Rate ($ / sweep)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editPmpo}
                  onChange={(e) => setEditPmpo(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Package Rate ($ / parcel)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editPackage}
                  onChange={(e) => setEditPackage(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Add. Bag Rate ($ / bag)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editAddBag}
                  onChange={(e) => setEditAddBag(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="p-3 bg-amber-50 rounded-lg border border-amber-200/80 text-xs text-amber-900 flex items-start gap-2">
              <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>Note: Service rates can only be modified <strong>before</strong> the Service Commencement Form (SCF) is accepted.</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setIsEditRatesOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSaveServiceRates}
              disabled={savingRates}
              className="bg-[#095c7b] hover:bg-[#053647] text-white font-bold"
            >
              {savingRates ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Saving & Syncing...
                </>
              ) : (
                'Save & Sync Service Rates'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* DELETE CRM LEADS CONFIRMATION ALERT DIALOG */}
      <AlertDialog open={isResetDialogOpen} onOpenChange={setIsResetDialogOpen}>
        <AlertDialogContent className="bg-white rounded-xl shadow-xl max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-rose-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-rose-600" />
              Delete Linked CRM Records &amp; Remove Link?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-xs text-slate-600 space-y-2.5">
                <p>
                  New leads/companies cannot be created for this LPO Lead until all linked CRM records are deleted and the link is removed.
                </p>
                {linkedDiscovery && (linkedDiscovery.parents.length > 0 || linkedDiscovery.children.length > 0) ? (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg max-h-40 overflow-y-auto space-y-1">
                    <p className="font-bold text-slate-700 text-[11px] uppercase tracking-wider">
                      Records to be deleted ({linkedDiscovery.parents.length + linkedDiscovery.children.length}):
                    </p>
                    {[...linkedDiscovery.parents, ...linkedDiscovery.children].map((rec) => (
                      <div key={`${rec.collection}:${rec.id}`} className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-800 truncate">{rec.companyName}</span>
                        <span className="font-mono text-slate-500">{rec.collection}/{rec.id}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-500 italic">
                    Parent ID: <strong className="font-mono text-slate-800">{lead.createdParentLeadId || lead.linkedLeadId}</strong>
                  </p>
                )}
                <p className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-900 font-medium">
                  This permanently deletes all linked Parent &amp; Child records from <code className="bg-white px-1 rounded">leads</code> / <code className="bg-white px-1 rounded">companies</code> and removes the link so you can re-convert from scratch.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 flex-wrap gap-2">
            <AlertDialogCancel disabled={resettingLeads}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              disabled={resettingLeads}
              onClick={() => executeUnlinkAndReset('verify_unlinked')}
              className="border-slate-300 text-slate-700 text-xs"
            >
              Verify Already Deleted &amp; Remove Link
            </Button>
            <AlertDialogAction
              onClick={handleResetCrmLeads}
              disabled={resettingLeads}
              aria-busy={resettingLeads}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-50"
            >
              {resettingLeads ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Deleting &amp; Unlinking...
                </>
              ) : (
                'Delete Linked Records & Unlink'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* EDIT LINKED FRANCHISEES DIALOG */}
      <Dialog open={isEditFranchiseesOpen} onOpenChange={setIsEditFranchiseesOpen}>
        <DialogContent className="max-w-md bg-white rounded-xl shadow-xl p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-[#095c7b]" />
              Assign / Edit Linked Franchisees
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Select the franchisee(s) linked to this Licensed Post Office (LPO) lead.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Select Franchisees</Label>
              <MultiSelectCombobox
                options={allFranchisees.map((f) => ({
                  label: f.name || f.mainContact || f.id,
                  value: f.name || f.mainContact || f.id,
                }))}
                selected={selectedFranchiseeNames}
                onSelectedChange={setSelectedFranchiseeNames}
                placeholder="Choose linked franchisees..."
              />
            </div>

            {selectedFranchiseeNames.length > 0 && (
              <div className="p-3 bg-teal-50/70 rounded-lg border border-teal-200/80 text-xs text-teal-900">
                <p className="font-semibold">Selected ({selectedFranchiseeNames.length}):</p>
                <p className="mt-0.5 text-teal-800 font-medium">{selectedFranchiseeNames.join(', ')}</p>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" onClick={() => setIsEditFranchiseesOpen(false)} disabled={savingFranchisees}>
              Cancel
            </Button>
            <Button
              onClick={handleSaveFranchisees}
              disabled={savingFranchisees}
              className="bg-[#095c7b] hover:bg-[#053647] text-white font-bold"
            >
              {savingFranchisees ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Franchisee Assignment'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ResolvePendingItemsModal
        isOpen={pendingItemsModalOpen}
        onClose={() => setPendingItemsModalOpen(false)}
        leadName={lead?.companyName || lead?.name || 'LPO Lead'}
        targetStatus="Lost"
        pendingAppointments={pendingAppts}
        pendingTasks={pendingTasks}
        onConfirm={async (apptResolutions, taskResolutions) => {
          if (!lead?.id) return;
          const author = userProfile?.displayName || userProfile?.email || 'Account Manager';
          await resolvePendingItemsForLead(lead.id, apptResolutions, taskResolutions, author);
          setPendingItemsModalOpen(false);
          setPendingConfirmed(true);
          await handleStatusChange('Lost');
        }}
      />
    </div>
  );
}
