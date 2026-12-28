'use client';

import React, { useState, useRef, useEffect } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import {
  Upload,
  FileSpreadsheet,
  FileText,
  Download,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Edit3,
  Trash2,
} from 'lucide-react';
import {
  SurveyDocument,
  SurveyStatus,
  SurveyTargetAudience,
  SURVEY_QUESTION_TYPE_LABELS,
} from '@/lib/survey-types';
import type { ParsedSurveyDraft } from '@/lib/survey-import-parser';

interface SurveyImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  getAuthHeaders: () => Promise<HeadersInit>;
  onCreated: (survey: SurveyDocument) => void;
  onOpenInBuilder: (draft: ParsedSurveyDraft) => void;
}

export function SurveyImportDialog({
  open,
  onOpenChange,
  getAuthHeaders,
  onCreated,
  onOpenInBuilder,
}: SurveyImportDialogProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);

  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingFmt, setDownloadingFmt] = useState<'xlsx' | 'docx' | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [draft, setDraft] = useState<ParsedSurveyDraft | null>(null);
  const [fileName, setFileName] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep('upload');
    setErrorMsg(null);
    setWarnings([]);
    setDraft(null);
    setFileName('');
  }, [open]);

  useEffect(() => {
    if (errorMsg && errorBannerRef.current) {
      errorBannerRef.current.focus();
    }
  }, [errorMsg]);

  const handleDownloadTemplate = async (format: 'xlsx' | 'docx') => {
    setDownloadingFmt(format);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/import/template?format=${format}`, {
        headers,
      });
      if (!res.ok) throw new Error('Could not download sample template.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'docx' ? 'mailplus-survey-template.docx' : 'mailplus-survey-template.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Download failed', description: err.message });
    } finally {
      setDownloadingFmt(null);
    }
  };

  const processFile = async (file: File) => {
    setErrorMsg(null);
    setWarnings([]);
    const lower = file.name.toLowerCase();
    if (
      !lower.endsWith('.docx') &&
      !lower.endsWith('.xlsx') &&
      !lower.endsWith('.xls') &&
      !lower.endsWith('.csv')
    ) {
      setErrorMsg('Unsupported file type. Please upload a .docx, .xlsx, .xls, or .csv file.');
      return;
    }

    setParsing(true);
    setFileName(file.name);
    try {
      const headers = await getAuthHeaders();
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/marketing/surveys/import/parse', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not parse the uploaded file.');
      }

      setDraft(data.draft);
      setWarnings(data.warnings || []);
      setStep('preview');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to parse file. Check the format guide and try again.');
    } finally {
      setParsing(false);
    }
  };

  const handleCreateSurvey = async () => {
    if (!draft || !draft.title.trim() || draft.questions.length === 0) {
      setErrorMsg('Survey title and at least one question are required.');
      return;
    }

    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/marketing/surveys', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to create survey.');
      }
      if (data.survey?.id) {
        await fetch('/api/admin/imports/record', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            importType: 'surveys',
            fileName: fileName || `${data.survey.title || 'survey'}.xlsx`,
            summary: {
              totalRows: draft.questions.length,
              created: 1,
            },
            operations: [
              {
                docPath: `surveys/${data.survey.id}`,
                action: 'create',
                previousData: null,
              },
            ],
          }),
        }).catch(() => {});
      }
      toast({
        title: 'Survey imported!',
        description: `"${data.survey.title}" created with ${draft.questions.length} questions.`,
      });
      onCreated(data.survey);
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save imported survey.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col bg-white p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-200 shrink-0">
          <DialogTitle className="text-xl text-[#1A3D33] flex items-center gap-2">
            <Upload className="h-5 w-5 text-[#095c7b]" aria-hidden="true" />
            Import Survey from Word or Excel
          </DialogTitle>
          <DialogDescription className="text-slate-600 mt-1">
            {step === 'upload'
              ? 'Download a sample template or follow the format guide below, then upload your .docx or .xlsx/.csv file.'
              : `Previewing ${draft?.questions.length || 0} parsed questions from "${fileName}".`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {errorMsg && (
            <div
              ref={errorBannerRef}
              role="alert"
              tabIndex={-1}
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            >
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold">Import issue</p>
                <p className="text-xs mt-0.5">{errorMsg}</p>
              </div>
            </div>
          )}

          {step === 'upload' ? (
            <>
              {/* Sample Template Downloads */}
              <div className="p-4 rounded-xl border border-[#095c7b]/20 bg-[#095c7b]/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#1A3D33]">
                    Start with a Ready-to-Use Template
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Download our formatted sample file, fill in your questions, and upload it below.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadTemplate('xlsx')}
                    disabled={downloadingFmt !== null}
                    className="bg-white border-slate-200 gap-1.5"
                  >
                    {downloadingFmt === 'xlsx' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    )}
                    Excel Template (.xlsx)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadTemplate('docx')}
                    disabled={downloadingFmt !== null}
                    className="bg-white border-slate-200 gap-1.5"
                  >
                    {downloadingFmt === 'docx' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                    )}
                    Word Template (.docx)
                  </Button>
                </div>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) processFile(file);
                }}
                className={`rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
                  dragging
                    ? 'border-[#095c7b] bg-[#095c7b]/5'
                    : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx,.xlsx,.xls,.csv"
                  className="sr-only"
                  id="survey-import-file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) processFile(file);
                    e.target.value = '';
                  }}
                />
                {parsing ? (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" aria-hidden="true" />
                    <p className="text-sm font-medium text-slate-700">Parsing {fileName}...</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="h-12 w-12 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center mx-auto text-[#095c7b]">
                      <Upload className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        Drag & drop your Word or Excel file here
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Supports <code className="font-mono">.docx</code>,{' '}
                        <code className="font-mono">.xlsx</code>,{' '}
                        <code className="font-mono">.xls</code>, and{' '}
                        <code className="font-mono">.csv</code> (max 5 MB)
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      className="bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    >
                      Browse Files
                    </Button>
                  </div>
                )}
              </div>

              {/* Format Guide */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Required Document Format Guide
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    11 question types supported
                  </span>
                </div>
                <Tabs defaultValue="excel" className="p-4">
                  <TabsList className="bg-slate-100 mb-3">
                    <TabsTrigger value="excel" className="gap-1.5 text-xs">
                      <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" /> Excel / CSV Format
                    </TabsTrigger>
                    <TabsTrigger value="word" className="gap-1.5 text-xs">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Word (.docx) Format
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="excel" className="space-y-3 mt-0 text-xs text-slate-700">
                    <p>
                      Include a <strong>Questions</strong> sheet (or single sheet) with these column headers:
                    </p>
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b text-[11px] text-slate-600">
                            <th className="p-2 font-semibold">Section / Description</th>
                            <th className="p-2 font-semibold">Question *</th>
                            <th className="p-2 font-semibold">Type</th>
                            <th className="p-2 font-semibold">Required</th>
                            <th className="p-2 font-semibold">Options (pipe | separated)</th>
                            <th className="p-2 font-semibold">Page</th>
                          </tr>
                        </thead>
                        <tbody className="text-[11px]">
                          <tr className="border-b">
                            <td className="p-2 text-slate-500">1. Experience</td>
                            <td className="p-2 font-medium">How satisfied are you?</td>
                            <td className="p-2 font-mono">rating</td>
                            <td className="p-2">Yes</td>
                            <td className="p-2 text-slate-400">—</td>
                            <td className="p-2">1</td>
                          </tr>
                          <tr>
                            <td className="p-2 text-slate-500">2. Preferences</td>
                            <td className="p-2 font-medium">Which format works best?</td>
                            <td className="p-2 font-mono">multiple_choice</td>
                            <td className="p-2">Yes</td>
                            <td className="p-2">Option A | Option B | Option C</td>
                            <td className="p-2">2</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Optional: add a second sheet named <strong>Metadata</strong> with <code>Field</code> / <code>Value</code> rows for <code>Title</code>, <code>Description</code>, <code>Target Audience</code> (<code>customers</code>, <code>leads</code>, <code>franchisees</code>), and <code>Status</code>.
                    </p>
                  </TabsContent>

                  <TabsContent value="word" className="space-y-3 mt-0 text-xs text-slate-700">
                    <p>
                      Word documents support <strong>two formats</strong> automatically:
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                        <div className="font-semibold text-slate-800">Option A: Table Format</div>
                        <p className="text-[11px] text-slate-600">
                          Insert a Word table with columns <code>Question</code>, <code>Type</code>, <code>Required</code>, <code>Options</code>, and <code>Page</code>.
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                        <div className="font-semibold text-slate-800">Option B: Outline / Headings</div>
                        <pre className="text-[10px] bg-white p-2 rounded border text-slate-700 overflow-x-auto leading-relaxed">{`Title: Franchisee Pulse Survey
Audience: franchisees

1. Participation
Do you confirm participation? [yes_no] [required]
Which format suits you? [multiple_choice] *
- Option 1: Weekdays
- Option 2: Weekends`}</pre>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>

                <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap gap-1.5 items-center">
                  <span className="text-[11px] font-semibold text-slate-600 mr-1">Supported Types:</span>
                  {Object.keys(SURVEY_QUESTION_TYPE_LABELS).map((t) => (
                    <Badge key={t} variant="secondary" className="text-[10px] font-mono bg-white border border-slate-200">
                      {t}
                    </Badge>
                  ))}
                </div>
              </div>

              <ImportHistoryCard
                importType="surveys"
                itemLabel="surveys"
                compact
              />
            </>
          ) : (
            draft && (
              <div className="space-y-5">
                {warnings.length > 0 && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1"
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                      {warnings.length} import notice{warnings.length === 1 ? '' : 's'}
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="md:col-span-2 space-y-1.5">
                    <Label htmlFor="imp-title" className="text-xs font-semibold text-slate-700">
                      Survey Title *
                    </Label>
                    <Input
                      id="imp-title"
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      className="bg-white"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1.5">
                    <Label htmlFor="imp-desc" className="text-xs font-semibold text-slate-700">
                      Description
                    </Label>
                    <Textarea
                      id="imp-desc"
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                      rows={2}
                      className="bg-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">Target Audience</Label>
                    <SearchableSelect
                      value={draft.targetAudience}
                      onValueChange={(v) =>
                        setDraft({ ...draft, targetAudience: v as SurveyTargetAudience })
                      }
                      sortAlphabetically={false}
                    >
                      <SearchableSelectItem value="customers">Customers</SearchableSelectItem>
                      <SearchableSelectItem value="leads">Leads</SearchableSelectItem>
                      <SearchableSelectItem value="franchisees">Franchisees</SearchableSelectItem>
                      <SearchableSelectItem value="all">All Audiences</SearchableSelectItem>
                    </SearchableSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">Initial Status</Label>
                    <SearchableSelect
                      value={draft.status}
                      onValueChange={(v) => setDraft({ ...draft, status: v as SurveyStatus })}
                      sortAlphabetically={false}
                    >
                      <SearchableSelectItem value="active">Active (Ready to Send)</SearchableSelectItem>
                      <SearchableSelectItem value="draft">Draft</SearchableSelectItem>
                    </SearchableSelect>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-800">
                    Parsed Questions ({draft.questions.length})
                  </h3>
                  {draft.questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] text-[11px]">
                            Q{idx + 1}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            {SURVEY_QUESTION_TYPE_LABELS[q.type]}
                          </Badge>
                          {q.required && (
                            <Badge className="bg-rose-50 text-rose-700 hover:bg-rose-50 text-[10px]">
                              Required
                            </Badge>
                          )}
                          {(q.page || 1) > 1 && (
                            <Badge variant="outline" className="text-[10px]">
                              Page {q.page}
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm font-medium text-slate-900">{q.title}</p>
                        {q.description && (
                          <p className="text-xs text-slate-500">{q.description}</p>
                        )}
                        {q.options && q.options.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {q.options.map((opt, oi) => (
                              <span
                                key={oi}
                                className="px-2 py-0.5 rounded bg-slate-100 text-[11px] text-slate-700"
                              >
                                {opt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-slate-400 hover:text-rose-600 shrink-0"
                        title="Remove question"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            questions: draft.questions.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0 flex items-center justify-between">
          {step === 'preview' && draft ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep('upload');
                  setErrorMsg(null);
                }}
                className="gap-1.5"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Upload Different File
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenInBuilder(draft);
                  }}
                  className="gap-1.5"
                >
                  <Edit3 className="h-4 w-4" aria-hidden="true" /> Open in Full Builder
                </Button>
                <Button
                  type="button"
                  onClick={handleCreateSurvey}
                  disabled={saving || draft.questions.length === 0}
                  className="bg-[#095c7b] hover:bg-[#074860] text-white gap-1.5"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  Create Survey
                </Button>
              </div>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
