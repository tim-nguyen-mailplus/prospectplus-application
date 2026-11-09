"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  GraduationCap,
  Plus,
  Trash2,
  Check,
  Loader2,
  BarChart3,
  PieChart,
  Table as TableIcon,
  Lightbulb,
  Sparkles,
  SlidersHorizontal,
  Play,
  Globe,
  User,
  Database
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import {
  UserAiTrainingConfig,
  ALLOWED_COLLECTIONS,
  COLLECTION_FIELDS,
  COLLECTION_LABELS,
  KNOWN_FIELD_ENUMS,
  VocabularyTrainingRule,
  CorrectionTrainingRule
} from "@/lib/ask/query-spec";

interface AskTrainingDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigSaved?: (config: UserAiTrainingConfig) => void;
  initialTab?: "instructions" | "vocabulary" | "bookmarks" | "corrections";
  prefillQuestion?: string;
  failedSpec?: any;
  onSaveAndRerun?: (queryText: string) => void;
}

export function AskTrainingDialog({
  isOpen,
  onClose,
  onConfigSaved,
  initialTab = "instructions",
  prefillQuestion = "",
  failedSpec = null,
  onSaveAndRerun
}: AskTrainingDialogProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(initialTab);

  const [customInstructions, setCustomInstructions] = useState("");
  const [defaultChartType, setDefaultChartType] = useState<"bar" | "pie" | "table">("bar");
  const [vocabulary, setVocabulary] = useState<VocabularyTrainingRule[]>([]);
  const [bookmarks, setBookmarks] = useState<{ id: string; label: string; queryText: string; icon?: string }[]>([]);
  const [corrections, setCorrections] = useState<CorrectionTrainingRule[]>([]);
  const [globalVocabulary, setGlobalVocabulary] = useState<VocabularyTrainingRule[]>([]);
  const [globalCorrections, setGlobalCorrections] = useState<CorrectionTrainingRule[]>([]);

  const [newPhrase, setNewPhrase] = useState("");
  const [newMeaning, setNewMeaning] = useState("");

  const [newBookmarkLabel, setNewBookmarkLabel] = useState("");
  const [newBookmarkQuery, setNewBookmarkQuery] = useState("");

  const [newCorrectionQuestion, setNewCorrectionQuestion] = useState("");
  const [newCorrectionText, setNewCorrectionText] = useState("");
  const [shareToGlobal, setShareToGlobal] = useState(true);

  // Guided AI Trainer State (Plain-English AI Assist + Visual Schema Builder)
  const [builderMode, setBuilderMode] = useState<"ai_assist" | "visual">("ai_assist");
  const [plainEnglishExplanation, setPlainEnglishExplanation] = useState("");
  const [assistLoading, setAssistLoading] = useState(false);
  const [assistPreview, setAssistPreview] = useState<{
    ruleType: "vocabulary" | "correction" | "instruction";
    phrase?: string;
    questionPattern?: string;
    schemaRuleText: string;
    targetCollection: string;
    mappedFiltersSummary: string[];
    humanExplanation: string;
    suggestedTestQuery: string;
  } | null>(null);

  // Visual Schema Builder State
  const [visualCollection, setVisualCollection] = useState<string>("leads");
  const [visualField, setVisualField] = useState<string>("customerStatus");
  const [visualOp, setVisualOp] = useState<string>("==");
  const [visualValue, setVisualValue] = useState<string>("");

  const availableFieldsForCollection = useMemo(() => {
    const fields = COLLECTION_FIELDS[visualCollection as keyof typeof COLLECTION_FIELDS];
    return fields ? Array.from(fields) : ["status"];
  }, [visualCollection]);

  const enumSuggestionsForField = useMemo(() => {
    return KNOWN_FIELD_ENUMS[visualField] || [];
  }, [visualField]);

  useEffect(() => {
    if (!availableFieldsForCollection.includes(visualField)) {
      setVisualField(availableFieldsForCollection[0] || "status");
    }
  }, [visualCollection, availableFieldsForCollection, visualField]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || "instructions");
      setAssistPreview(null);
      setPlainEnglishExplanation("");
      if (prefillQuestion) {
        setNewCorrectionQuestion(prefillQuestion);
        setActiveTab("corrections");
      }
      if (failedSpec?.collection) {
        setVisualCollection(failedSpec.collection);
      }
      if (user) {
        loadConfig();
      }
    }
  }, [isOpen, user, initialTab, prefillQuestion, failedSpec]);

  const loadConfig = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask/training", {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      if (res.ok) {
        const data: UserAiTrainingConfig = await res.json();
        setCustomInstructions(data.customInstructions || "");
        setDefaultChartType(data.defaultChartType || "bar");
        setVocabulary(data.customVocabulary || []);
        setBookmarks(data.bookmarkedQueries || []);
        setCorrections(data.corrections || []);
        setGlobalVocabulary(data.globalVocabulary || []);
        setGlobalCorrections(data.globalCorrections || []);
      }
    } catch (err) {
      console.error("Failed to load training config:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleRunAiAssist = async () => {
    if (!user) return;
    if (!plainEnglishExplanation.trim()) {
      toast.error("Describe in plain English how the AI should find this data");
      return;
    }

    setAssistLoading(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask/training/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          originalQuestion: newCorrectionQuestion.trim() || prefillQuestion.trim(),
          userExplanation: plainEnglishExplanation.trim(),
          preferredRuleType: activeTab === "vocabulary" ? "vocabulary" : "correction",
          failedCollection: failedSpec?.collection
        })
      });

      const data = await res.json();
      if (!res.ok || !data.result) {
        throw new Error(data.error || "Failed to translate rule");
      }

      const translated = data.result;
      setAssistPreview(translated);

      if (activeTab === "vocabulary" || translated.ruleType === "vocabulary") {
        if (!newCorrectionQuestion.trim()) {
          setNewPhrase(translated.phrase || newPhrase || "Custom Term");
          setNewMeaning(translated.schemaRuleText);
        } else {
          setNewCorrectionText(translated.schemaRuleText);
        }
      } else {
        if (!newCorrectionQuestion.trim() && translated.questionPattern) {
          setNewCorrectionQuestion(translated.questionPattern);
        }
        setNewCorrectionText(translated.schemaRuleText);
      }

      toast.success("AI translated your explanation into a database rule!");
    } catch (err: any) {
      toast.error(err.message || "Could not auto-translate rule");
    } finally {
      setAssistLoading(false);
    }
  };

  const handleInsertVisualFilter = () => {
    if (!visualValue.trim()) {
      toast.error("Enter or select a filter value first");
      return;
    }
    const colLabel = COLLECTION_LABELS[visualCollection] || visualCollection;
    const clause = `Query collection '${visualCollection}' (${colLabel}) where ${visualField} ${visualOp} '${visualValue.trim()}'`;

    if (activeTab === "vocabulary") {
      setNewMeaning((prev) => (prev ? `${prev} AND ${visualField} ${visualOp} '${visualValue.trim()}'` : clause));
    } else {
      setNewCorrectionText((prev) =>
        prev ? `${prev} AND ${visualField} ${visualOp} '${visualValue.trim()}'` : clause
      );
    }
    setVisualValue("");
    toast.success("Filter clause added to rule!");
  };

  const handleAddVocabulary = () => {
    if (!newPhrase.trim() || !newMeaning.trim()) {
      toast.error("Enter both term phrase and meaning");
      return;
    }
    setVocabulary((prev) => [
      {
        phrase: newPhrase.trim(),
        meaning: newMeaning.trim(),
        targetCollection: assistPreview?.targetCollection || visualCollection,
        scope: shareToGlobal ? "global" : "personal"
      },
      ...prev
    ]);
    setNewPhrase("");
    setNewMeaning("");
    toast.success("Vocabulary term added! Click Save to apply.");
  };

  const handleDeleteVocabulary = (index: number) => {
    setVocabulary((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddBookmark = () => {
    if (!newBookmarkLabel.trim() || !newBookmarkQuery.trim()) {
      toast.error("Enter both a bookmark name and query");
      return;
    }
    setBookmarks((prev) => [
      ...prev,
      {
        id: Math.random().toString(),
        label: newBookmarkLabel.trim(),
        queryText: newBookmarkQuery.trim(),
        icon: "Bookmark"
      }
    ]);
    setNewBookmarkLabel("");
    setNewBookmarkQuery("");
  };

  const handleDeleteBookmark = (id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleAddCorrection = () => {
    if (!newCorrectionQuestion.trim() || !newCorrectionText.trim()) {
      toast.error("Enter both the question and the expected query behavior");
      return;
    }
    setCorrections((prev) => [
      {
        id: Math.random().toString(),
        question: newCorrectionQuestion.trim(),
        correction: newCorrectionText.trim(),
        targetCollection: assistPreview?.targetCollection || visualCollection,
        scope: shareToGlobal ? "global" : "personal",
        createdAt: new Date().toISOString()
      },
      ...prev
    ]);
    setNewCorrectionQuestion("");
    setNewCorrectionText("");
    setPlainEnglishExplanation("");
    setAssistPreview(null);
    toast.success("Correction added! Click Save AI Preferences to apply.");
  };

  const handleDeleteCorrection = (id: string) => {
    setCorrections((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSave = async (shouldRerun: boolean = false) => {
    if (!user) return;
    setSaving(true);
    try {
      const pendingVocabRule =
        newPhrase.trim() && newMeaning.trim()
          ? {
              phrase: newPhrase.trim(),
              meaning: newMeaning.trim(),
              targetCollection: assistPreview?.targetCollection || visualCollection,
              scope: (shareToGlobal ? "global" : "personal") as "global" | "personal"
            }
          : null;

      const pendingCorrectionRule =
        newCorrectionQuestion.trim() && newCorrectionText.trim()
          ? {
              id: Math.random().toString(),
              question: newCorrectionQuestion.trim(),
              correction: newCorrectionText.trim(),
              targetCollection: assistPreview?.targetCollection || visualCollection,
              scope: (shareToGlobal ? "global" : "personal") as "global" | "personal",
              createdAt: new Date().toISOString()
            }
          : null;

      const finalVocabulary = pendingVocabRule ? [pendingVocabRule, ...vocabulary] : vocabulary;
      const finalCorrections = pendingCorrectionRule ? [pendingCorrectionRule, ...corrections] : corrections;

      const newRuleSubmission = pendingCorrectionRule
        ? {
            type: "correction",
            question: pendingCorrectionRule.question,
            correction: pendingCorrectionRule.correction,
            targetCollection: pendingCorrectionRule.targetCollection
          }
        : pendingVocabRule
        ? {
            type: "vocabulary",
            phrase: pendingVocabRule.phrase,
            meaning: pendingVocabRule.meaning,
            targetCollection: pendingVocabRule.targetCollection
          }
        : null;

      const queryToRerun =
        pendingCorrectionRule?.question ||
        assistPreview?.suggestedTestQuery ||
        prefillQuestion.trim() ||
        (finalCorrections.length > 0 ? finalCorrections[0].question : "");

      const idToken = await user.getIdToken();
      const payload: UserAiTrainingConfig = {
        customInstructions: customInstructions.trim(),
        defaultChartType,
        customVocabulary: finalVocabulary,
        bookmarkedQueries: bookmarks,
        corrections: finalCorrections
      };

      const res = await fetch("/api/ask/training", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          ...payload,
          shareToGlobal,
          newRuleSubmission
        })
      });

      if (!res.ok) throw new Error("Failed to save settings");

      setNewPhrase("");
      setNewMeaning("");
      setNewCorrectionQuestion("");
      setNewCorrectionText("");
      setPlainEnglishExplanation("");
      setAssistPreview(null);

      toast.success(
        shouldRerun && queryToRerun
          ? "AI trained! Re-running your query with the new rule..."
          : "AI training preferences saved!"
      );
      if (onConfigSaved) onConfigSaved(payload);
      onClose();

      if (shouldRerun && queryToRerun && onSaveAndRerun) {
        onSaveAndRerun(queryToRerun);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const canRerun = Boolean(
    onSaveAndRerun &&
      (newCorrectionQuestion.trim() || prefillQuestion.trim() || assistPreview?.suggestedTestQuery)
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[680px] max-h-[90vh] overflow-y-auto bg-white border border-slate-200 p-6 flex flex-col gap-4">
        <DialogHeader className="border-b border-slate-200/80 pb-3">
          <div className="flex items-center gap-2 text-[#095c7b]">
            <GraduationCap className="h-6 w-6" aria-hidden="true" />
            <DialogTitle className="text-lg font-serif font-bold text-slate-900">
              Teach & Personalize Ask Prospect+
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-slate-500">
            Train Ask Prospect+ when it can&apos;t find something—use the Plain-English AI Rule Builder or Visual Schema Mapper to teach new business terms and query rules.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" aria-hidden="true" />
            <span className="text-xs">Loading your AI preferences...</span>
          </div>
        ) : (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid grid-cols-4 bg-slate-100 p-1 rounded-lg text-xs">
              <TabsTrigger value="corrections" className="text-xs cursor-pointer">
                Teach / Correct ({corrections.length})
              </TabsTrigger>
              <TabsTrigger value="vocabulary" className="text-xs cursor-pointer">
                Vocabulary ({vocabulary.length})
              </TabsTrigger>
              <TabsTrigger value="instructions" className="text-xs cursor-pointer">
                Instructions
              </TabsTrigger>
              <TabsTrigger value="bookmarks" className="text-xs cursor-pointer">
                Bookmarks ({bookmarks.length})
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: TEACH / CORRECT AI (WITH GUIDED PLAIN-ENGLISH & VISUAL BUILDER) */}
            <TabsContent value="corrections" className="flex flex-col gap-3 pt-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Lightbulb className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    Teach Ask Prospect+ How to Find Something
                  </div>

                  {/* Builder Mode Switcher */}
                  <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBuilderMode("ai_assist")}
                      className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition cursor-pointer ${
                        builderMode === "ai_assist"
                          ? "bg-[#095c7b] text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Plain-English AI Builder
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuilderMode("visual")}
                      className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition cursor-pointer ${
                        builderMode === "visual"
                          ? "bg-[#095c7b] text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                      Visual Field Picker
                    </button>
                  </div>
                </div>

                {/* Step 1: Question / Search Phrase */}
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] font-semibold text-slate-700">
                    1. When a user asks or searches for:
                  </Label>
                  <Input
                    value={newCorrectionQuestion}
                    onChange={(e) => setNewCorrectionQuestion(e.target.value)}
                    placeholder="e.g. 'Show active customers in NSW' or 'Show active LPOs'"
                    className="text-xs bg-white border-slate-200"
                  />
                </div>

                {/* Step 2A: Plain-English AI Translator */}
                {builderMode === "ai_assist" ? (
                  <div className="flex flex-col gap-2 bg-white border border-[#095c7b]/25 rounded-lg p-3">
                    <Label className="text-[11px] font-semibold text-[#095c7b] flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      2. Describe in plain English where the AI should look (no code needed):
                    </Label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        value={plainEnglishExplanation}
                        onChange={(e) => setPlainEnglishExplanation(e.target.value)}
                        placeholder="e.g. 'Look in Signed Companies where status is Won and state is NSW'"
                        className="text-xs bg-slate-50/70 border-slate-200 flex-1"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleRunAiAssist();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleRunAiAssist}
                        disabled={assistLoading || !plainEnglishExplanation.trim()}
                        className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-9 shrink-0 gap-1.5 cursor-pointer"
                      >
                        {assistLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Auto-Build Rule with AI
                      </Button>
                    </div>

                    {assistPreview && (
                      <div className="mt-1 p-2.5 rounded-lg bg-[#095c7b]/6 border border-[#095c7b]/20 flex flex-col gap-1.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge className="bg-[#095c7b] text-white text-[10px] font-mono">
                            <Database className="h-2.5 w-2.5 mr-1" aria-hidden="true" />
                            {assistPreview.targetCollection}
                          </Badge>
                          {assistPreview.mappedFiltersSummary.map((fBadge, idx) => (
                            <Badge
                              key={idx}
                              variant="outline"
                              className="bg-white border-slate-200 text-slate-700 font-mono text-[10px]"
                            >
                              {fBadge}
                            </Badge>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-700 font-medium">
                          {assistPreview.humanExplanation}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Step 2B: Visual Point-and-Click Schema Mapper */
                  <div className="flex flex-col gap-2 bg-white border border-slate-200 rounded-lg p-3">
                    <Label className="text-[11px] font-semibold text-slate-700">
                      2. Pick the Collection, Field, and Value visually:
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <select
                        value={visualCollection}
                        onChange={(e) => setVisualCollection(e.target.value)}
                        aria-label="Target collection"
                        className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
                      >
                        {ALLOWED_COLLECTIONS.map((col) => (
                          <option key={col} value={col}>
                            {COLLECTION_LABELS[col] ? `${COLLECTION_LABELS[col]} (${col})` : col}
                          </option>
                        ))}
                      </select>

                      <select
                        value={visualField}
                        onChange={(e) => setVisualField(e.target.value)}
                        aria-label="Target field"
                        className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800"
                      >
                        {availableFieldsForCollection.map((fld) => (
                          <option key={fld} value={fld}>
                            {fld}
                          </option>
                        ))}
                      </select>

                      <select
                        value={visualOp}
                        onChange={(e) => setVisualOp(e.target.value)}
                        aria-label="Filter operator"
                        className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-mono text-slate-800"
                      >
                        <option value="==">equals (==)</option>
                        <option value="!=">not equals (!=)</option>
                        <option value=">=">&gt;= (at least)</option>
                        <option value="<=">&lt;= (at most)</option>
                        <option value="in">is one of (in)</option>
                      </select>

                      <div className="flex items-center gap-1">
                        <Input
                          value={visualValue}
                          onChange={(e) => setVisualValue(e.target.value)}
                          placeholder="Value (e.g. Won)"
                          className="h-8 text-xs bg-white border-slate-200"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleInsertVisualFilter}
                          className="h-8 px-2.5 bg-[#095c7b] hover:bg-[#07475f] text-white text-xs shrink-0 cursor-pointer"
                        >
                          + Insert
                        </Button>
                      </div>
                    </div>

                    {enumSuggestionsForField.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        <span className="text-[10px] font-semibold text-slate-400 mr-1">
                          Valid {visualField} values:
                        </span>
                        {enumSuggestionsForField.slice(0, 12).map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setVisualValue(val)}
                            className="text-[10px] bg-slate-100 hover:bg-[#095c7b]/10 text-slate-700 hover:text-[#095c7b] px-2 py-0.5 rounded font-mono transition cursor-pointer"
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 3: Resulting Rule Text + Scope */}
                <div className="flex flex-col gap-1.5">
                  <Label className="text-[11px] font-semibold text-slate-700">
                    3. Resulting AI Query Rule (auto-filled above or editable):
                  </Label>
                  <Input
                    value={newCorrectionText}
                    onChange={(e) => setNewCorrectionText(e.target.value)}
                    placeholder="e.g. Query collection 'companies' where customerStatus == 'Won'"
                    className="text-xs bg-white border-slate-200 font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={shareToGlobal}
                      onChange={(e) => setShareToGlobal(e.target.checked)}
                      className="rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b]"
                    />
                    <span className="flex items-center gap-1 font-medium">
                      <Globe className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                      Share this rule with all team members (Team AI Memory)
                    </span>
                  </label>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleAddCorrection}
                    className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/8 text-xs h-7 gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add to List
                  </Button>
                </div>
              </div>

              {/* Saved Personal + Team Corrections List */}
              <div className="max-h-44 overflow-y-auto flex flex-col gap-2">
                {corrections.length === 0 && globalCorrections.length === 0 ? (
                  <div className="text-center py-5 text-xs text-slate-400">
                    No AI corrections recorded yet. Use the Plain-English AI Builder above or click &ldquo;Teach AI&rdquo; on any query.
                  </div>
                ) : (
                  <>
                    {corrections.map((c) => (
                      <div
                        key={c.id}
                        className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs flex flex-col gap-1 relative"
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteCorrection(c.id)}
                          aria-label="Delete correction"
                          className="absolute top-2 right-2 text-slate-400 hover:text-rose-500 p-1 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <div className="flex items-center gap-1.5 text-slate-500 text-[11px] pr-6">
                          <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border-slate-200">
                            {c.scope === "global" ? (
                              <span className="flex items-center gap-0.5 text-[#095c7b]">
                                <Globe className="h-2.5 w-2.5" /> Team
                              </span>
                            ) : (
                              <span className="flex items-center gap-0.5">
                                <User className="h-2.5 w-2.5" /> Personal
                              </span>
                            )}
                          </Badge>
                          <span>
                            When asked: <strong className="text-slate-800">&ldquo;{c.question}&rdquo;</strong>
                          </span>
                        </div>
                        <div className="text-[#095c7b] font-medium text-[11px] font-mono">
                          &rarr; {c.correction}
                        </div>
                      </div>
                    ))}
                    {globalCorrections
                      .filter((gc) => !corrections.some((pc) => pc.question.toLowerCase() === gc.question.toLowerCase()))
                      .map((gc) => (
                        <div
                          key={gc.id}
                          className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-200/80 text-xs flex flex-col gap-1"
                        >
                          <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 bg-white text-[#095c7b] border-[#095c7b]/25">
                              <Globe className="h-2.5 w-2.5 mr-0.5" /> Shared Team Rule
                            </Badge>
                            <span>
                              When asked: <strong className="text-slate-800">&ldquo;{gc.question}&rdquo;</strong>
                            </span>
                          </div>
                          <div className="text-[#095c7b] font-medium text-[11px] font-mono">
                            &rarr; {gc.correction}
                          </div>
                        </div>
                      ))}
                  </>
                )}
              </div>
            </TabsContent>

            {/* TAB 2: CUSTOM VOCABULARY / SHORTHAND */}
            <TabsContent value="vocabulary" className="flex flex-col gap-3 pt-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-800">Add Business Shorthand / Term Rule</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    value={newPhrase}
                    onChange={(e) => setNewPhrase(e.target.value)}
                    placeholder="Phrase (e.g. 'VIP leads' or 'active customers')"
                    className="text-xs bg-white border-slate-200"
                  />
                  <Input
                    value={newMeaning}
                    onChange={(e) => setNewMeaning(e.target.value)}
                    placeholder="Meaning (e.g. 'leads where totalScore >= 80')"
                    className="text-xs bg-white border-slate-200"
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shareToGlobal}
                      onChange={(e) => setShareToGlobal(e.target.checked)}
                      className="rounded border-slate-300 text-[#095c7b]"
                    />
                    <span>Share shorthand with team</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAddVocabulary}
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-7 gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Term
                  </Button>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5">
                {vocabulary.length === 0 && globalVocabulary.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">
                    No custom vocabulary terms defined yet.
                  </div>
                ) : (
                  <>
                    {vocabulary.map((v, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <div>
                          <strong className="text-[#095c7b]">&ldquo;{v.phrase}&rdquo;</strong> &rarr;{" "}
                          <span className="text-slate-700">{v.meaning}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteVocabulary(i)}
                          aria-label={`Delete vocabulary ${v.phrase}`}
                          className="text-slate-400 hover:text-rose-500 transition p-1 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {globalVocabulary
                      .filter((gv) => !vocabulary.some((pv) => pv.phrase.toLowerCase() === gv.phrase.toLowerCase()))
                      .map((gv, idx) => (
                        <div
                          key={`global-v-${idx}`}
                          className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                        >
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 bg-white text-[#095c7b]">
                              Team
                            </Badge>
                            <strong className="text-[#095c7b]">&ldquo;{gv.phrase}&rdquo;</strong> &rarr;{" "}
                            <span className="text-slate-700">{gv.meaning}</span>
                          </div>
                        </div>
                      ))}
                  </>
                )}
              </div>
            </TabsContent>

            {/* TAB 3: CUSTOM INSTRUCTIONS */}
            <TabsContent value="instructions" className="flex flex-col gap-4 pt-3">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Custom Guidance & Default Scoping
                </Label>
                <p className="text-[11px] text-slate-500">
                  Tell Ask Prospect+ your default territory focus, role rules, or preferred query filters.
                </p>
                <Textarea
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="e.g. Always scope queries to NSW by default unless I specify another state. When I ask for 'active customers', query companies where customerStatus == 'Won'."
                  rows={4}
                  className="text-sm bg-white border-slate-200 focus-visible:ring-[#095c7b] font-sans"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Default Visualization Style
                </Label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { type: "bar", label: "Bar Chart", Icon: BarChart3 },
                    { type: "pie", label: "Donut / Pie", Icon: PieChart },
                    { type: "table", label: "Data Table", Icon: TableIcon }
                  ].map((opt) => {
                    const IconComp = opt.Icon;
                    const isSelected = defaultChartType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        onClick={() => setDefaultChartType(opt.type as any)}
                        className={`py-2.5 px-3 rounded-lg border text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? "bg-[#095c7b] text-white border-[#095c7b] shadow-2xs"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <IconComp className="h-3.5 w-3.5" aria-hidden="true" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            {/* TAB 4: SAVED BOOKMARKS */}
            <TabsContent value="bookmarks" className="flex flex-col gap-3 pt-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-800">Add 1-Click Starred Query</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    value={newBookmarkLabel}
                    onChange={(e) => setNewBookmarkLabel(e.target.value)}
                    placeholder="Label (e.g. Top Pipeline)"
                    className="text-xs bg-white border-slate-200"
                  />
                  <Input
                    value={newBookmarkQuery}
                    onChange={(e) => setNewBookmarkQuery(e.target.value)}
                    placeholder="Query (e.g. Show my hot leads this week)"
                    className="text-xs bg-white border-slate-200"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddBookmark}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white self-end text-xs h-7 gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Bookmark
                </Button>
              </div>

              <div className="max-h-48 overflow-y-auto flex flex-col gap-1.5">
                {bookmarks.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">
                    No bookmarked queries yet.
                  </div>
                ) : (
                  bookmarks.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200 text-xs"
                    >
                      <div>
                        <strong className="text-slate-800">{b.label}</strong>:{" "}
                        <span className="text-slate-500 italic">&ldquo;{b.queryText}&rdquo;</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBookmark(b.id)}
                        aria-label={`Delete bookmark ${b.label}`}
                        className="text-slate-400 hover:text-rose-500 transition p-1 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>
          </Tabs>
        )}

        <DialogFooter className="border-t border-slate-200/80 pt-3 gap-2 sm:gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving} className="cursor-pointer">
            Cancel
          </Button>
          <Button
            type="button"
            variant={canRerun ? "outline" : "default"}
            size="sm"
            onClick={() => handleSave(false)}
            disabled={saving || loading}
            className={
              canRerun
                ? "border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                : "bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
            }
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin mr-1.5" aria-hidden="true" />
            ) : (
              <Check className="h-4 w-4 mr-1.5" aria-hidden="true" />
            )}
            Save Preferences
          </Button>
          {canRerun && (
            <Button
              type="button"
              size="sm"
              onClick={() => handleSave(true)}
              disabled={saving || loading}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 font-semibold cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Save & Re-Run Query
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
