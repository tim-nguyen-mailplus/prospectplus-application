'use client';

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
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Copy,
  Eye,
  Edit3,
  Sparkles,
  Star,
  Loader2,
  CheckCircle2,
  GitBranch,
  ShieldCheck,
  Save,
  RotateCcw,
} from 'lucide-react';
import {
  SurveyDocument,
  SurveyPage,
  SurveyQuestion,
  SurveyQuestionType,
  SurveyStatus,
  SurveyTargetAudience,
  SURVEY_QUESTION_TYPE_LABELS,
  SURVEY_PRESET_TEMPLATES,
} from '@/lib/survey-types';
import type { ParsedSurveyDraft } from '@/lib/survey-import-parser';

interface SurveyBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSurvey: SurveyDocument | null;
  initialDraft?: ParsedSurveyDraft | null;
  customTemplates?: SurveyDocument[];
  getAuthHeaders: () => Promise<HeadersInit>;
  onSaved: (survey: SurveyDocument) => void;
}

function createBlankQuestion(type: SurveyQuestionType = 'short_text'): SurveyQuestion {
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const base: SurveyQuestion = {
    id,
    type,
    title: '',
    description: '',
    required: false,
    page: 1,
  };
  if (
    type === 'multiple_choice' ||
    type === 'checkboxes' ||
    type === 'dropdown' ||
    type === 'ranking'
  ) {
    base.options = ['Option 1', 'Option 2'];
  } else if (type === 'matrix') {
    base.rows = ['Quality', 'Timeliness'];
    base.columns = ['Poor', 'Fair', 'Good', 'Excellent'];
  } else if (type === 'rating') {
    base.minLabel = 'Poor';
    base.maxLabel = 'Excellent';
  } else if (type === 'nps') {
    base.minLabel = 'Not at all likely';
    base.maxLabel = 'Extremely likely';
  }
  return base;
}

export function SurveyBuilderDialog({
  open,
  onOpenChange,
  editingSurvey,
  initialDraft,
  customTemplates = [],
  getAuthHeaders,
  onSaved,
}: SurveyBuilderDialogProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<'build' | 'settings' | 'preview'>('build');
  const [saving, setSaving] = useState(false);
  const [activeSurvey, setActiveSurvey] = useState<SurveyDocument | null>(editingSurvey);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<{
    savedAt: string;
    data: Record<string, any>;
  } | null>(null);
  const baselineSnapshotRef = useRef<string>('');
  const wasOpenRef = useRef(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState<SurveyTargetAudience>('customers');
  const [status, setStatus] = useState<SurveyStatus>('active');
  const [thankYouTitle, setThankYouTitle] = useState('Thank you for your feedback!');
  const [thankYouMessage, setThankYouMessage] = useState(
    'Your response has been recorded. We appreciate your time!'
  );
  const [allowAnonymous, setAllowAnonymous] = useState(true);
  const [closesAt, setClosesAt] = useState('');
  const [maxResponses, setMaxResponses] = useState('');
  const [isTemplate, setIsTemplate] = useState(false);
  const [logToCrmTimeline, setLogToCrmTimeline] = useState(true);
  const [detractorAlertEmail, setDetractorAlertEmail] = useState('');
  const [pages, setPages] = useState<SurveyPage[]>([]);
  const [questions, setQuestions] = useState<SurveyQuestion[]>([createBlankQuestion('rating')]);

  const draftStorageKey = `mailplus_survey_builder_draft_${activeSurvey?.id || editingSurvey?.id || 'new'}`;

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        title,
        description,
        targetAudience,
        status,
        thankYouTitle,
        thankYouMessage,
        allowAnonymous,
        closesAt,
        maxResponses,
        isTemplate,
        logToCrmTimeline,
        detractorAlertEmail,
        questions,
      }),
    [
      title,
      description,
      targetAudience,
      status,
      thankYouTitle,
      thankYouMessage,
      allowAnonymous,
      closesAt,
      maxResponses,
      isTemplate,
      logToCrmTimeline,
      detractorAlertEmail,
      questions,
    ]
  );

  const hasUnsavedChanges =
    open && baselineSnapshotRef.current !== '' && currentSnapshot !== baselineSnapshotRef.current;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setActiveTab('build');
    setActiveSurvey(editingSurvey);
    setLastSavedAt(null);
    setRecoverableDraft(null);

    let initState: {
      title: string;
      description: string;
      targetAudience: SurveyTargetAudience;
      status: SurveyStatus;
      thankYouTitle: string;
      thankYouMessage: string;
      allowAnonymous: boolean;
      closesAt: string;
      maxResponses: string;
      isTemplate: boolean;
      logToCrmTimeline: boolean;
      detractorAlertEmail: string;
      questions: SurveyQuestion[];
    };

    if (editingSurvey) {
      initState = {
        title: editingSurvey.title || '',
        description: editingSurvey.description || '',
        targetAudience: editingSurvey.targetAudience || 'customers',
        status: editingSurvey.status || 'active',
        thankYouTitle: editingSurvey.thankYouTitle || 'Thank you for your feedback!',
        thankYouMessage:
          editingSurvey.thankYouMessage ||
          'Your response has been recorded. We appreciate your time!',
        allowAnonymous: editingSurvey.allowAnonymous !== false,
        closesAt: editingSurvey.closesAt ? editingSurvey.closesAt.slice(0, 16) : '',
        maxResponses:
          typeof editingSurvey.maxResponses === 'number' ? String(editingSurvey.maxResponses) : '',
        isTemplate: Boolean(editingSurvey.isTemplate),
        logToCrmTimeline: editingSurvey.logToCrmTimeline !== false,
        detractorAlertEmail: editingSurvey.detractorAlertEmail || '',
        questions: editingSurvey.questions?.length
          ? editingSurvey.questions.map((q) => ({
              ...q,
              page: q.page || 1,
              options: q.options ? [...q.options] : undefined,
              rows: q.rows ? [...q.rows] : undefined,
              columns: q.columns ? [...q.columns] : undefined,
            }))
          : [createBlankQuestion('rating')],
      };
    } else if (initialDraft) {
      initState = {
        title: initialDraft.title || '',
        description: initialDraft.description || '',
        targetAudience: initialDraft.targetAudience || 'customers',
        status: initialDraft.status || 'active',
        thankYouTitle: initialDraft.thankYouTitle || 'Thank you for your feedback!',
        thankYouMessage:
          initialDraft.thankYouMessage ||
          'Your response has been recorded. We appreciate your time!',
        allowAnonymous: true,
        closesAt: '',
        maxResponses: '',
        isTemplate: false,
        logToCrmTimeline: true,
        detractorAlertEmail: '',
        questions: initialDraft.questions?.length
          ? initialDraft.questions.map((q) => ({ ...q }))
          : [createBlankQuestion('rating')],
      };
    } else {
      initState = {
        title: '',
        description: '',
        targetAudience: 'customers',
        status: 'active',
        thankYouTitle: 'Thank you for your feedback!',
        thankYouMessage: 'Your response has been recorded. We appreciate your time!',
        allowAnonymous: true,
        closesAt: '',
        maxResponses: '',
        isTemplate: false,
        logToCrmTimeline: true,
        detractorAlertEmail: '',
        questions: [createBlankQuestion('rating')],
      };
    }

    setTitle(initState.title);
    setDescription(initState.description);
    setTargetAudience(initState.targetAudience);
    setStatus(initState.status);
    setThankYouTitle(initState.thankYouTitle);
    setThankYouMessage(initState.thankYouMessage);
    setAllowAnonymous(initState.allowAnonymous);
    setClosesAt(initState.closesAt);
    setMaxResponses(initState.maxResponses);
    setIsTemplate(initState.isTemplate);
    setLogToCrmTimeline(initState.logToCrmTimeline);
    setDetractorAlertEmail(initState.detractorAlertEmail);
    setPages(editingSurvey?.pages ? [...editingSurvey.pages] : []);
    setQuestions(initState.questions);
    baselineSnapshotRef.current = JSON.stringify(initState);

    if (!initialDraft && typeof window !== 'undefined') {
      try {
        const key = `mailplus_survey_builder_draft_${editingSurvey?.id || 'new'}`;
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.data && parsed?.savedAt) {
            setRecoverableDraft(parsed);
          }
        }
      } catch {
        // ignore localStorage read errors
      }
    }
  }, [open, editingSurvey, initialDraft]);

  useEffect(() => {
    if (!open || !hasUnsavedChanges || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            savedAt: new Date().toISOString(),
            data: JSON.parse(currentSnapshot),
          })
        );
      } catch {
        // ignore localStorage write errors
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [open, hasUnsavedChanges, currentSnapshot, draftStorageKey]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft?.data) return;
    const d = recoverableDraft.data;
    setTitle(d.title || '');
    setDescription(d.description || '');
    setTargetAudience(d.targetAudience || 'customers');
    setStatus(d.status || 'draft');
    setThankYouTitle(d.thankYouTitle || 'Thank you for your feedback!');
    setThankYouMessage(
      d.thankYouMessage || 'Your response has been recorded. We appreciate your time!'
    );
    setAllowAnonymous(d.allowAnonymous !== false);
    setClosesAt(d.closesAt || '');
    setMaxResponses(d.maxResponses || '');
    setIsTemplate(Boolean(d.isTemplate));
    setLogToCrmTimeline(d.logToCrmTimeline !== false);
    setDetractorAlertEmail(d.detractorAlertEmail || '');
    setQuestions(
      Array.isArray(d.questions) && d.questions.length > 0
        ? d.questions
        : [createBlankQuestion('rating')]
    );
    setRecoverableDraft(null);
    toast({ title: 'Draft restored', description: 'Your previous unsaved edits were restored.' });
  };

  const handleDiscardRecoverableDraft = () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
    }
    setRecoverableDraft(null);
  };

  const applyPreset = (presetId: string) => {
    const custom = customTemplates.find((t) => t.id === presetId);
    if (custom) {
      setTitle(custom.title.replace(/\s*\(Template\)$/i, ''));
      setDescription(custom.description || '');
      setTargetAudience(custom.targetAudience || 'customers');
      setThankYouTitle(custom.thankYouTitle || 'Thank you for your feedback!');
      setThankYouMessage(custom.thankYouMessage || 'Your response has been recorded.');
      setQuestions(
        (custom.questions || []).map((q, idx) => ({
          ...q,
          id: `q-${Date.now()}-${idx}`,
          options: q.options ? [...q.options] : undefined,
          rows: q.rows ? [...q.rows] : undefined,
          columns: q.columns ? [...q.columns] : undefined,
        }))
      );
      toast({ title: 'Template applied', description: `Loaded "${custom.title}".` });
      return;
    }

    const preset = SURVEY_PRESET_TEMPLATES.find((p) => p.id === presetId);
    if (!preset) return;
    setTitle(preset.title);
    setDescription(preset.description);
    setTargetAudience(preset.targetAudience);
    setThankYouTitle(preset.thankYouTitle);
    setThankYouMessage(preset.thankYouMessage);
    setPages(preset.pages ? preset.pages.map((p) => ({ ...p })) : []);
    const baseTs = Date.now();
    const idMap = new Map<string, string>();
    preset.questions.forEach((q, idx) => {
      idMap.set(q.id, `q-${baseTs}-${idx}`);
    });
    setQuestions(
      preset.questions.map((q, idx) => ({
        ...q,
        id: idMap.get(q.id) || `q-${baseTs}-${idx}`,
        page: q.page || 1,
        options: q.options ? [...q.options] : undefined,
        condition: q.condition
          ? {
              ...q.condition,
              questionId: idMap.get(q.condition.questionId) || q.condition.questionId,
            }
          : undefined,
        conditions: q.conditions
          ? q.conditions.map((c) => ({
              ...c,
              questionId: idMap.get(c.questionId) || c.questionId,
            }))
          : undefined,
      }))
    );
    toast({
      title: 'Template applied',
      description: `Loaded "${preset.name}". Customize any questions before saving.`,
    });
  };

  const addQuestion = (type: SurveyQuestionType = 'short_text') => {
    setQuestions((prev) => [...prev, createBlankQuestion(type)]);
  };

  const updateQuestion = (index: number, patch: Partial<SurveyQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q;
        const next = { ...q, ...patch };
        if (
          (patch.type === 'multiple_choice' ||
            patch.type === 'checkboxes' ||
            patch.type === 'dropdown' ||
            patch.type === 'ranking') &&
          (!next.options || next.options.length === 0)
        ) {
          next.options = ['Option 1', 'Option 2'];
        }
        if (patch.type === 'matrix') {
          if (!next.rows || next.rows.length === 0) next.rows = ['Quality', 'Timeliness'];
          if (!next.columns || next.columns.length === 0) {
            next.columns = ['Poor', 'Fair', 'Good', 'Excellent'];
          }
        }
        if (patch.type === 'rating' && !next.minLabel) {
          next.minLabel = 'Poor';
          next.maxLabel = 'Excellent';
        }
        if (patch.type === 'nps' && !next.minLabel) {
          next.minLabel = 'Not at all likely';
          next.maxLabel = 'Extremely likely';
        }
        return next;
      })
    );
  };

  const moveQuestion = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateQuestion = (index: number) => {
    setQuestions((prev) => {
      const source = prev[index];
      const copy: SurveyQuestion = {
        ...source,
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: source.title ? `${source.title} (Copy)` : '',
        options: source.options ? [...source.options] : undefined,
        rows: source.rows ? [...source.rows] : undefined,
        columns: source.columns ? [...source.columns] : undefined,
      };
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });
  };

  const removeQuestion = (index: number) => {
    if (questions.length <= 1) {
      toast({
        variant: 'destructive',
        title: 'Cannot remove',
        description: 'A survey must have at least one question.',
      });
      return;
    }
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const updateListField = (
    qIndex: number,
    field: 'options' | 'rows' | 'columns',
    itemIndex: number,
    value: string
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const arr = [...(q[field] || [])];
        arr[itemIndex] = value;
        return { ...q, [field]: arr };
      })
    );
  };

  const addListItem = (qIndex: number, field: 'options' | 'rows' | 'columns', prefix: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const arr = [...(q[field] || [])];
        arr.push(`${prefix} ${arr.length + 1}`);
        return { ...q, [field]: arr };
      })
    );
  };

  const removeListItem = (
    qIndex: number,
    field: 'options' | 'rows' | 'columns',
    itemIndex: number,
    fallback: string
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const arr = (q[field] || []).filter((_, oi) => oi !== itemIndex);
        return { ...q, [field]: arr.length > 0 ? arr : [fallback] };
      })
    );
  };

  const handleSave = async (options?: { asDraft?: boolean; closeAfterSave?: boolean }) => {
    const asDraft = Boolean(options?.asDraft);
    const closeAfterSave = options?.closeAfterSave ?? true;
    const effectiveStatus: SurveyStatus = asDraft ? 'draft' : status;

    let effectiveTitle = title.trim();
    if (!effectiveTitle) {
      if (effectiveStatus === 'draft') {
        effectiveTitle = 'Untitled Survey Draft';
        setTitle(effectiveTitle);
      } else {
        toast({
          variant: 'destructive',
          title: 'Missing title',
          description: 'Please enter a survey title, or use "Save as Draft" to save your progress.',
        });
        return;
      }
    }

    const cleanQuestions = questions.map((q) => ({
      ...q,
      title: q.title.trim(),
      description: q.description?.trim() || '',
      page: q.page || 1,
      options: q.options?.map((o) => o.trim()).filter(Boolean),
      rows: q.rows?.map((r) => r.trim()).filter(Boolean),
      columns: q.columns?.map((c) => c.trim()).filter(Boolean),
      condition:
        q.condition && q.condition.questionId && q.condition.value ? q.condition : null,
    }));
    if (effectiveStatus !== 'draft' && cleanQuestions.some((q) => !q.title)) {
      toast({
        variant: 'destructive',
        title: 'Incomplete question',
        description: 'Every question must have a question prompt before publishing, or save as a Draft to finish later.',
      });
      return;
    }

    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const parsedMax = Number(maxResponses);
      const payload = {
        title: effectiveTitle,
        description: description.trim(),
        targetAudience,
        status: effectiveStatus,
        thankYouTitle: thankYouTitle.trim(),
        thankYouMessage: thankYouMessage.trim(),
        allowAnonymous,
        closesAt: closesAt ? new Date(closesAt).toISOString() : undefined,
        maxResponses: !Number.isNaN(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
        isTemplate,
        logToCrmTimeline,
        detractorAlertEmail: detractorAlertEmail.trim() || undefined,
        ...(pages.length > 0 ? { pages } : {}),
        questions: cleanQuestions,
      };

      const targetId = activeSurvey?.id;
      const url = targetId
        ? `/api/marketing/surveys/${targetId}`
        : '/api/marketing/surveys';
      const method = targetId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save survey.');
      }

      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(draftStorageKey);
          if (!targetId) {
            window.localStorage.removeItem('mailplus_survey_builder_draft_new');
          }
        } catch {
          // ignore
        }
      }

      setActiveSurvey(data.survey);
      setStatus(effectiveStatus);
      setQuestions(cleanQuestions);
      setLastSavedAt(new Date());
      setRecoverableDraft(null);
      baselineSnapshotRef.current = JSON.stringify({
        title: effectiveTitle,
        description,
        targetAudience,
        status: effectiveStatus,
        thankYouTitle,
        thankYouMessage,
        allowAnonymous,
        closesAt,
        maxResponses,
        isTemplate,
        logToCrmTimeline,
        detractorAlertEmail,
        questions: cleanQuestions,
      });

      toast({
        title: asDraft
          ? 'Saved as draft'
          : targetId
            ? 'Survey updated'
            : 'Survey created',
        description: asDraft
          ? `"${data.survey.title}" was saved as a draft. You can come back to edit it anytime.`
          : `"${data.survey.title}" has been saved.`,
      });
      onSaved(data.survey);
      if (closeAfterSave) {
        onOpenChange(false);
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Save failed',
        description: error.message || 'Could not save survey.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && hasUnsavedChanges && !saving) {
      const confirmed = window.confirm(
        'You have unsaved changes. Close without saving to the server? (Your edits are backed up locally, or click Cancel and use "Save as Draft" / "Save & Continue" to keep your work.)'
      );
      if (!confirmed) return;
    }
    onOpenChange(nextOpen);
  };

  const maxPageNum = Math.max(1, ...questions.map((q) => q.page || 1));

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col bg-white p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-200 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <DialogTitle className="text-xl text-[#1A3D33]">
                {activeSurvey ? 'Edit Survey' : 'Create New Survey'}
              </DialogTitle>
              <DialogDescription className="text-slate-600 mt-1">
                Build multi-page surveys with conditional skip logic, quotas, and CRM alerts.
              </DialogDescription>
            </div>
            {!activeSurvey && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" /> Quick Start:
                </span>
                {SURVEY_PRESET_TEMPLATES.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => applyPreset(preset.id)}
                    className="h-7 text-xs border-slate-200 hover:bg-slate-50"
                  >
                    {preset.name}
                  </Button>
                ))}
                {customTemplates.map((tpl) => (
                  <Button
                    key={tpl.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => applyPreset(tpl.id)}
                    className="h-7 text-xs border-[#095c7b]/30 text-[#095c7b]"
                  >
                    {tpl.title}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'build' | 'settings' | 'preview')}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="px-6 pt-3 border-b border-slate-100 bg-slate-50/70 shrink-0">
            <TabsList className="bg-white border border-slate-200">
              <TabsTrigger value="build" className="gap-1.5">
                <Edit3 className="h-3.5 w-3.5" /> Builder ({questions.length} Qs • {maxPageNum} Page{maxPageNum > 1 ? 's' : ''})
              </TabsTrigger>
              <TabsTrigger value="settings" className="gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> Quotas & CRM
              </TabsTrigger>
              <TabsTrigger value="preview" className="gap-1.5">
                <Eye className="h-3.5 w-3.5" /> Live Preview
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="build" className="flex-1 overflow-y-auto px-6 py-5 space-y-6 mt-0">
            {recoverableDraft && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs">
                <div className="flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    Unsaved local edits found from{' '}
                    <strong>
                      {new Date(recoverableDraft.savedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </strong>
                    . Would you like to restore them?
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleDiscardRecoverableDraft}
                    className="h-7 text-xs border-amber-300 bg-white hover:bg-amber-100"
                  >
                    Discard
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleRestoreDraft}
                    className="h-7 text-xs bg-amber-700 hover:bg-amber-800 text-white"
                  >
                    Restore Edits
                  </Button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/60">
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Survey Title *</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Q4 Customer Satisfaction Survey"
                  className="bg-white"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Description / Intro</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Briefly explain the purpose of this survey and how long it takes..."
                  rows={2}
                  className="bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Primary Target Audience</Label>
                <SearchableSelect
                  value={targetAudience}
                  onValueChange={(v) => setTargetAudience(v as SurveyTargetAudience)}
                  sortAlphabetically={false}
                >
                  <SearchableSelectItem value="customers">Customers (Signed)</SearchableSelectItem>
                  <SearchableSelectItem value="leads">Leads / Prospects</SearchableSelectItem>
                  <SearchableSelectItem value="franchisees">Franchisees</SearchableSelectItem>
                  <SearchableSelectItem value="all">All Audiences</SearchableSelectItem>
                </SearchableSelect>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Survey Status</Label>
                <SearchableSelect
                  value={status}
                  onValueChange={(v) => setStatus(v as SurveyStatus)}
                  sortAlphabetically={false}
                >
                  <SearchableSelectItem value="active">Active (Accepting Responses)</SearchableSelectItem>
                  <SearchableSelectItem value="draft">Draft (Not Public Yet)</SearchableSelectItem>
                  <SearchableSelectItem value="closed">Closed (No Longer Accepting)</SearchableSelectItem>
                </SearchableSelect>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">Questions</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addQuestion('short_text')}
                  className="gap-1.5 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                >
                  <Plus className="h-4 w-4" /> Add Question
                </Button>
              </div>

              {questions.map((q, idx) => {
                const priorQuestions = questions.slice(0, idx).filter((pq) => pq.title.trim());
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b]">
                          Q{idx + 1}
                        </Badge>
                        <div className="w-44">
                          <SearchableSelect
                            value={q.type}
                            onValueChange={(v) =>
                              updateQuestion(idx, { type: v as SurveyQuestionType })
                            }
                            sortAlphabetically={false}
                          >
                            {Object.entries(SURVEY_QUESTION_TYPE_LABELS).map(([k, label]) => (
                              <SearchableSelectItem key={k} value={k}>
                                {label}
                              </SearchableSelectItem>
                            ))}
                          </SearchableSelect>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <span>Page:</span>
                          <Input
                            type="number"
                            min={1}
                            max={20}
                            value={q.page || 1}
                            onChange={(e) =>
                              updateQuestion(idx, { page: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="h-7 w-14 text-xs text-center"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 mr-2">
                          <Switch
                            checked={q.required}
                            onCheckedChange={(checked) => updateQuestion(idx, { required: checked })}
                            id={`req-${q.id}`}
                          />
                          <Label htmlFor={`req-${q.id}`} className="text-xs text-slate-600 cursor-pointer">
                            Required
                          </Label>
                        </div>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={idx === 0}
                          onClick={() => moveQuestion(idx, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={idx === questions.length - 1}
                          onClick={() => moveQuestion(idx, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => duplicateQuestion(idx)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                          onClick={() => removeQuestion(idx)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Input
                        value={q.title}
                        onChange={(e) => updateQuestion(idx, { title: e.target.value })}
                        placeholder="Enter your question prompt..."
                        className="font-medium"
                      />
                      <Input
                        value={q.description || ''}
                        onChange={(e) => updateQuestion(idx, { description: e.target.value })}
                        placeholder="Optional helper text or section label..."
                        className="text-xs text-slate-600"
                      />
                    </div>

                    {(q.type === 'multiple_choice' ||
                      q.type === 'checkboxes' ||
                      q.type === 'dropdown' ||
                      q.type === 'ranking') && (
                      <div className="pl-2 space-y-2 pt-1">
                        <Label className="text-xs font-semibold text-slate-600">
                          {q.type === 'ranking' ? 'Items to Rank' : 'Options'}
                        </Label>
                        {(q.options || []).map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <span className="text-xs text-slate-400 w-4">{optIdx + 1}.</span>
                            <Input
                              value={opt}
                              onChange={(e) =>
                                updateListField(idx, 'options', optIdx, e.target.value)
                              }
                              className="h-8 text-sm"
                            />
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-slate-400 hover:text-rose-600"
                              onClick={() => removeListItem(idx, 'options', optIdx, 'Option 1')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => addListItem(idx, 'options', 'Option')}
                          className="h-7 text-xs text-[#095c7b]"
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" /> Add Option
                        </Button>
                      </div>
                    )}

                    {q.type === 'matrix' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-2 pt-1">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-slate-600">Rows (Items)</Label>
                          {(q.rows || []).map((r, rIdx) => (
                            <div key={rIdx} className="flex items-center gap-1.5">
                              <Input
                                value={r}
                                onChange={(e) => updateListField(idx, 'rows', rIdx, e.target.value)}
                                className="h-8 text-xs"
                              />
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => removeListItem(idx, 'rows', rIdx, 'Row 1')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => addListItem(idx, 'rows', 'Row')}
                            className="h-7 text-xs text-[#095c7b]"
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Row
                          </Button>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-slate-600">Columns (Scale)</Label>
                          {(q.columns || []).map((c, cIdx) => (
                            <div key={cIdx} className="flex items-center gap-1.5">
                              <Input
                                value={c}
                                onChange={(e) => updateListField(idx, 'columns', cIdx, e.target.value)}
                                className="h-8 text-xs"
                              />
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => removeListItem(idx, 'columns', cIdx, 'Good')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => addListItem(idx, 'columns', 'Col')}
                            className="h-7 text-xs text-[#095c7b]"
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Column
                          </Button>
                        </div>
                      </div>
                    )}

                    {(q.type === 'rating' || q.type === 'nps') && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-slate-500">Low Score Label</Label>
                          <Input
                            value={q.minLabel || ''}
                            onChange={(e) => updateQuestion(idx, { minLabel: e.target.value })}
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-slate-500">High Score Label</Label>
                          <Input
                            value={q.maxLabel || ''}
                            onChange={(e) => updateQuestion(idx, { maxLabel: e.target.value })}
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                    )}

                    {/* Conditional Skip Logic */}
                    {priorQuestions.length > 0 && (
                      <div className="pt-2 border-t border-slate-100">
                        {!q.condition ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-slate-500 hover:text-[#095c7b]"
                            onClick={() =>
                              updateQuestion(idx, {
                                condition: {
                                  questionId: priorQuestions[0].id,
                                  operator: 'equals',
                                  value: '',
                                },
                              })
                            }
                          >
                            <GitBranch className="h-3.5 w-3.5 mr-1.5" /> Add Conditional Display Logic
                          </Button>
                        ) : (
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                            <GitBranch className="h-3.5 w-3.5 text-[#095c7b]" />
                            <span className="font-medium text-slate-700">Show if:</span>
                            <div className="w-48">
                              <SearchableSelect
                                value={q.condition.questionId}
                                onValueChange={(v) =>
                                  updateQuestion(idx, {
                                    condition: { ...q.condition!, questionId: v },
                                  })
                                }
                                sortAlphabetically={false}
                              >
                                {priorQuestions.map((pq, pIdx) => (
                                  <SearchableSelectItem key={pq.id} value={pq.id}>
                                    Q{pIdx + 1}: {pq.title.slice(0, 32)}
                                  </SearchableSelectItem>
                                ))}
                              </SearchableSelect>
                            </div>
                            <div className="w-32">
                              <SearchableSelect
                                value={q.condition.operator}
                                onValueChange={(v) =>
                                  updateQuestion(idx, {
                                    condition: {
                                      ...q.condition!,
                                      operator: v as 'equals' | 'not_equals' | 'contains',
                                    },
                                  })
                                }
                                sortAlphabetically={false}
                              >
                                <SearchableSelectItem value="equals">equals</SearchableSelectItem>
                                <SearchableSelectItem value="not_equals">not equals</SearchableSelectItem>
                                <SearchableSelectItem value="contains">contains</SearchableSelectItem>
                              </SearchableSelect>
                            </div>
                            <Input
                              value={q.condition.value}
                              onChange={(e) =>
                                updateQuestion(idx, {
                                  condition: { ...q.condition!, value: e.target.value },
                                })
                              }
                              placeholder="Expected value (e.g. Yes)"
                              className="h-8 w-40 text-xs bg-white"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs text-rose-600"
                              onClick={() => updateQuestion(idx, { condition: null })}
                            >
                              Remove
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="settings" className="flex-1 overflow-y-auto px-6 py-5 space-y-5 mt-0">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Governance & Quotas
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Auto-Close Date & Time (optional)
                  </Label>
                  <Input
                    type="datetime-local"
                    value={closesAt}
                    onChange={(e) => setClosesAt(e.target.value)}
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Max Response Quota (optional)
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    value={maxResponses}
                    onChange={(e) => setMaxResponses(e.target.value)}
                    placeholder="Unlimited"
                    className="bg-white"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Switch
                  checked={targetAudience === 'franchisees' ? false : allowAnonymous}
                  onCheckedChange={setAllowAnonymous}
                  disabled={targetAudience === 'franchisees'}
                  id="allow-anonymous"
                />
                <Label htmlFor="allow-anonymous" className="text-xs text-slate-700 cursor-pointer">
                  {targetAudience === 'franchisees'
                    ? 'Franchisee surveys require Prospect+ login (anonymous responses disabled)'
                    : 'Allow anonymous responses on public link (when off, Name & Email are required)'}
                </Label>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Switch checked={isTemplate} onCheckedChange={setIsTemplate} id="is-template" />
                <Label htmlFor="is-template" className="text-xs text-slate-700 cursor-pointer">
                  Save as reusable Quick-Start template for the Marketing team
                </Label>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                CRM Timeline & Detractor Alerts
              </h3>
              <div className="flex items-center gap-2">
                <Switch
                  checked={logToCrmTimeline}
                  onCheckedChange={setLogToCrmTimeline}
                  id="log-crm"
                />
                <Label htmlFor="log-crm" className="text-xs text-slate-700 cursor-pointer">
                  Automatically log survey completion to the Lead / Company / Franchisee activity timeline
                </Label>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Detractor / Low-Score Alert Email (optional)
                </Label>
                <Input
                  type="email"
                  value={detractorAlertEmail}
                  onChange={(e) => setDetractorAlertEmail(e.target.value)}
                  placeholder="e.g., marketing@mailplus.com.au (notified when NPS ≤ 6 or Rating ≤ 2)"
                  className="bg-white"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Completion Screen
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Thank You Heading</Label>
                  <Input
                    value={thankYouTitle}
                    onChange={(e) => setThankYouTitle(e.target.value)}
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Thank You Message</Label>
                  <Input
                    value={thankYouMessage}
                    onChange={(e) => setThankYouMessage(e.target.value)}
                    className="bg-white"
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="preview" className="flex-1 overflow-y-auto px-6 py-6 bg-[#d0dfcd]/60 mt-0">
            <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="bg-[#095c7b] px-6 py-5 text-white">
                <p className="text-[11px] uppercase tracking-wider opacity-80 font-semibold">
                  MailPlus Survey Preview
                </p>
                <h2 className="text-xl font-semibold mt-1">{title || 'Untitled Survey'}</h2>
                {description && <p className="text-sm opacity-90 mt-1.5">{description}</p>}
              </div>
              <div className="p-6 space-y-6">
                {questions.map((q, idx) => (
                  <div key={q.id} className="space-y-2 pb-4 border-b border-slate-100 last:border-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800">
                        {idx + 1}. {q.title || 'Untitled Question'}
                        {q.required && <span className="text-rose-500 ml-1">*</span>}
                      </p>
                      <Badge variant="outline" className="text-[10px]">
                        Page {q.page || 1}
                      </Badge>
                    </div>
                    {q.condition?.questionId && (
                      <p className="text-[11px] text-[#095c7b]">
                        Conditional: shown when previous answer {q.condition.operator} &ldquo;{q.condition.value}&rdquo;
                      </p>
                    )}
                    {q.description && <p className="text-xs text-slate-500">{q.description}</p>}

                    {q.type === 'short_text' && <Input disabled placeholder="Short answer text..." />}
                    {q.type === 'long_text' && <Textarea disabled placeholder="Long answer text..." rows={2} />}
                    {q.type === 'date' && <Input disabled type="date" />}
                    {q.type === 'dropdown' && (
                      <div className="p-2 border rounded-md text-xs text-slate-400">
                        Dropdown: {(q.options || []).join(', ')}
                      </div>
                    )}
                    {q.type === 'rating' && (
                      <div className="flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <div key={n} className="h-8 w-8 rounded-lg border flex items-center justify-center text-slate-400">
                            <Star className="h-4 w-4" />
                          </div>
                        ))}
                      </div>
                    )}
                    {q.type === 'nps' && (
                      <div className="grid grid-cols-11 gap-1">
                        {Array.from({ length: 11 }, (_, n) => (
                          <div key={n} className="h-7 rounded border flex items-center justify-center text-xs bg-slate-50">
                            {n}
                          </div>
                        ))}
                      </div>
                    )}
                    {q.type === 'yes_no' && (
                      <div className="flex gap-2">
                        <Badge variant="outline">Yes</Badge>
                        <Badge variant="outline">No</Badge>
                      </div>
                    )}
                    {q.type === 'matrix' && (
                      <div className="text-xs text-slate-500 border rounded-lg p-2">
                        Matrix ({(q.rows || []).length} rows × {(q.columns || []).length} columns)
                      </div>
                    )}
                    {(q.type === 'multiple_choice' || q.type === 'checkboxes' || q.type === 'ranking') && (
                      <div className="space-y-1">
                        {(q.options || []).map((opt, oi) => (
                          <div key={oi} className="p-2 rounded border text-xs text-slate-600">
                            {q.type === 'ranking' ? `#${oi + 1} ` : ''}
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <Button disabled className="w-full bg-[#095c7b] text-white">
                  <CheckCircle2 className="h-4 w-4 mr-2" /> Submit Survey
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0 flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs flex items-center gap-2">
            {hasUnsavedChanges ? (
              <span className="text-amber-700 font-medium flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
                Unsaved changes
              </span>
            ) : lastSavedAt ? (
              <span className="text-emerald-700 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved at{' '}
                {lastSavedAt.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            ) : (
              <span className="text-slate-500">
                {activeSurvey ? 'All changes saved' : 'Save as draft anytime to continue later'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              disabled={saving}
            >
              {hasUnsavedChanges ? 'Cancel' : 'Close'}
            </Button>
            {!activeSurvey ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleSave({ asDraft: true, closeAfterSave: true })}
                  disabled={saving}
                  className="border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-2" />
                  )}
                  Save as Draft
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSave({ asDraft: false, closeAfterSave: true })}
                  disabled={saving}
                  className="bg-[#095c7b] hover:bg-[#074860] text-white"
                >
                  {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Create Survey
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleSave({ asDraft: false, closeAfterSave: false })}
                  disabled={saving}
                  className="border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-2" />
                  )}
                  Save &amp; Continue
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSave({ asDraft: false, closeAfterSave: true })}
                  disabled={saving}
                  className="bg-[#095c7b] hover:bg-[#074860] text-white"
                >
                  {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Save Changes
                </Button>
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
