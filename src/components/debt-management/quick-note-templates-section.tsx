'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Zap,
  Settings2,
  Plus,
  Pencil,
  Check,
  X,
  Loader2,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  DEBT_CALL_OUTCOME_OPTIONS,
  DEFAULT_DEBT_NOTE_TEMPLATES,
  DebtNoteTemplate,
  DebtNoteTemplateColor,
  NOTE_TEMPLATE_COLOR_STYLES,
} from '@/lib/debt-management/note-templates';
import type { DebtCallOutcome } from '@/lib/debt-management-types';

interface QuickNoteTemplatesSectionProps {
  currentUser?: {
    uid?: string;
    name?: string;
    email?: string;
    role?: string;
  };
  canManageTags: boolean;
  onSelectTemplate: (tpl: { outcome: DebtCallOutcome; text: string }) => void;
  compact?: boolean;
}

export function QuickNoteTemplatesSection({
  currentUser,
  canManageTags,
  onSelectTemplate,
  compact = false,
}: QuickNoteTemplatesSectionProps) {
  const { toast } = useToast();
  const [templates, setTemplates] = useState<DebtNoteTemplate[]>(
    DEFAULT_DEBT_NOTE_TEMPLATES.filter((t) => t.isActive)
  );
  const [allTemplates, setAllTemplates] = useState<DebtNoteTemplate[]>(DEFAULT_DEBT_NOTE_TEMPLATES);
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formLabel, setFormLabel] = useState('');
  const [formOutcome, setFormOutcome] = useState<DebtCallOutcome>('Spoke - Payment Promised');
  const [formColor, setFormColor] = useState<DebtNoteTemplateColor>('sky');
  const [formText, setFormText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      'x-user-uid': currentUser?.uid || '',
      'x-user-email': currentUser?.email || '',
      'x-user-name': currentUser?.name || '',
      'x-user-role': currentUser?.role || '',
    }),
    [currentUser]
  );

  const loadTemplates = useCallback(
    async (includeInactive = false) => {
      setIsLoading(true);
      try {
        const qs = new URLSearchParams();
        if (includeInactive) qs.set('includeInactive', '1');
        if (currentUser?.uid) qs.set('userUid', currentUser.uid);
        if (currentUser?.role) qs.set('userRole', currentUser.role);

        const res = await fetch(`/api/debt-management/note-templates?${qs.toString()}`, {
          headers: authHeaders(),
        });
        const data = await res.json();
        if (res.ok && data.success && Array.isArray(data.templates)) {
          const list: DebtNoteTemplate[] = data.templates;
          if (includeInactive) {
            setAllTemplates(list);
            setTemplates(list.filter((t) => t.isActive !== false));
          } else {
            setTemplates(list.filter((t) => t.isActive !== false));
          }
        }
      } catch (err) {
        console.error('[QuickNoteTemplatesSection] Failed to load templates:', err);
      } finally {
        setIsLoading(false);
      }
    },
    [authHeaders, currentUser?.uid, currentUser?.role]
  );

  useEffect(() => {
    loadTemplates(false);
  }, [loadTemplates]);

  const handleOpenManage = () => {
    setEditingId(null);
    setFormLabel('');
    setFormOutcome('Spoke - Payment Promised');
    setFormColor('sky');
    setFormText('');
    setIsManageOpen(true);
    loadTemplates(true);
  };

  const startEdit = (tpl: DebtNoteTemplate) => {
    setEditingId(tpl.id);
    setFormLabel(tpl.label);
    setFormOutcome(tpl.outcome);
    setFormColor(tpl.color || 'sky');
    setFormText(tpl.text);
  };

  const resetForm = () => {
    setEditingId(null);
    setFormLabel('');
    setFormOutcome('Spoke - Payment Promised');
    setFormColor('sky');
    setFormText('');
  };

  const handleSaveTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formLabel.trim() || !formText.trim()) {
      toast({
        title: 'Missing Fields',
        description: 'Please enter both a tag label and pre-fill note text.',
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);
    try {
      const isEdit = Boolean(editingId);
      const res = await fetch('/api/debt-management/note-templates', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(
          isEdit
            ? {
                id: editingId,
                label: formLabel.trim(),
                outcome: formOutcome,
                color: formColor,
                text: formText.trim(),
              }
            : {
                label: formLabel.trim(),
                outcome: formOutcome,
                color: formColor,
                text: formText.trim(),
              }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save tag.');
      }

      toast({
        title: isEdit ? 'Tag Updated' : 'Tag Added',
        description: `"${formLabel.trim()}" has been saved.`,
      });
      resetForm();
      await loadTemplates(true);
    } catch (err: any) {
      toast({
        title: 'Save Failed',
        description: err.message || 'Could not save tag.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (tpl: DebtNoteTemplate) => {
    setTogglingId(tpl.id);
    try {
      const nextActive = tpl.isActive === false;
      const res = await fetch('/api/debt-management/note-templates', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          id: tpl.id,
          isActive: nextActive,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update tag status.');
      }

      toast({
        title: nextActive ? 'Tag Activated' : 'Tag Inactivated',
        description: `"${tpl.label}" is now ${nextActive ? 'active' : 'inactive'}.`,
      });
      await loadTemplates(true);
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err.message || 'Could not update tag status.',
        variant: 'destructive',
      });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <>
      <div>
        <div className="flex items-center justify-between mb-2">
          <div
            className={`flex items-center gap-1.5 font-bold uppercase tracking-wider ${
              compact ? 'text-[11px] text-slate-600' : 'text-xs text-slate-700'
            }`}
          >
            <Zap className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-amber-500`} />
            Quick Call Note Templates
          </div>
          <div className="flex items-center gap-2.5">
            <span className={`${compact ? 'text-[10px]' : 'text-xs'} text-slate-400`}>
              Click to pre-fill outcome &amp; details
            </span>
            {canManageTags && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOpenManage}
                className="h-7 px-2.5 text-[11px] font-semibold rounded-lg bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#095c7b]" />
                Manage Tags
              </Button>
            )}
          </div>
        </div>

        <div className={`flex flex-wrap ${compact ? 'gap-2' : 'gap-2.5'}`}>
          {templates.map((tpl) => {
            const style = NOTE_TEMPLATE_COLOR_STYLES[tpl.color] || NOTE_TEMPLATE_COLOR_STYLES.sky;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate({ outcome: tpl.outcome, text: tpl.text })}
                className={`text-xs ${
                  compact ? 'px-3 py-1.5' : 'px-3.5 py-2'
                } rounded-xl border flex items-center gap-1.5 font-medium transition-all cursor-pointer shadow-2xs hover:-translate-y-0.5 active:translate-y-0 ${style.chipClass}`}
              >
                <Tag className={`w-3.5 h-3.5 ${style.iconClass}`} />
                <span>{tpl.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Admin / Superadmin / Finance Manager Tag Management Dialog */}
      <Dialog open={isManageOpen} onOpenChange={setIsManageOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[#095c7b]" />
              Manage Quick Call Note Tags
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Add, edit, or inactivate quick call note tags for the Debt Management team. Only Admins, Superadmins, and Finance Managers can modify these tags.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Add / Edit Form */}
            <form
              onSubmit={handleSaveTag}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  {editingId ? 'Edit Tag' : 'Add New Tag'}
                </h4>
                {editingId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetForm}
                    className="h-6 px-2 text-xs text-slate-500"
                  >
                    <X className="w-3.5 h-3.5 mr-1" />
                    Cancel Edit
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Tag Label</Label>
                  <Input
                    value={formLabel}
                    onChange={(e) => setFormLabel(e.target.value)}
                    placeholder="e.g. Sent Email"
                    className="h-9 text-xs bg-white"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Pre-filled Outcome</Label>
                  <Select
                    value={formOutcome}
                    onValueChange={(val) => setFormOutcome(val as DebtCallOutcome)}
                  >
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white">
                      {DEBT_CALL_OUTCOME_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700">Chip Color</Label>
                  <Select
                    value={formColor}
                    onValueChange={(val) => setFormColor(val as DebtNoteTemplateColor)}
                  >
                    <SelectTrigger className="h-9 text-xs bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white">
                      {(Object.keys(NOTE_TEMPLATE_COLOR_STYLES) as DebtNoteTemplateColor[]).map(
                        (c) => (
                          <SelectItem key={c} value={c} className="text-xs">
                            <span className="flex items-center gap-2">
                              <span
                                className={`w-2.5 h-2.5 rounded-full ${NOTE_TEMPLATE_COLOR_STYLES[c].dotClass}`}
                              />
                              {NOTE_TEMPLATE_COLOR_STYLES[c].label}
                            </span>
                          </SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Pre-fill Call Note Text</Label>
                <Textarea
                  rows={2}
                  value={formText}
                  onChange={(e) => setFormText(e.target.value)}
                  placeholder="Text inserted into the Call Notes box when a collector clicks this tag..."
                  className="text-xs bg-white resize-none"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSaving}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold h-8 px-4 rounded-lg gap-1.5 cursor-pointer"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : editingId ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  {editingId ? 'Save Changes' : 'Add Tag'}
                </Button>
              </div>
            </form>

            {/* Existing Tags List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Configured Tags ({allTemplates.length})
                </h4>
                {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                {allTemplates.map((tpl) => {
                  const style =
                    NOTE_TEMPLATE_COLOR_STYLES[tpl.color] || NOTE_TEMPLATE_COLOR_STYLES.sky;
                  const active = tpl.isActive !== false;
                  return (
                    <div
                      key={tpl.id}
                      className={`p-3 flex items-start justify-between gap-3 text-xs ${
                        active ? 'bg-white' : 'bg-slate-50/80 opacity-65'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${style.chipClass}`}
                          >
                            <Tag className={`w-3 h-3 ${style.iconClass}`} />
                            {tpl.label}
                          </span>
                          <Badge variant="outline" className="text-[10px] font-medium">
                            {tpl.outcome}
                          </Badge>
                          {!active && (
                            <Badge variant="secondary" className="text-[10px] bg-slate-200 text-slate-700">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">{tpl.text}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => startEdit(tpl)}
                          className="h-7 px-2 text-xs text-slate-600 hover:text-[#095c7b]"
                          title="Edit tag"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <div className="flex items-center gap-1.5">
                          <Switch
                            checked={active}
                            disabled={togglingId === tpl.id}
                            onCheckedChange={() => handleToggleActive(tpl)}
                            aria-label={`Toggle ${tpl.label} active status`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsManageOpen(false)}
              className="text-xs"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
