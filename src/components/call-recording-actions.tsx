'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';
import type { TranscriptAnalysis } from '@/lib/types';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Volume2,
} from 'lucide-react';

export interface CallRecordingActionsProps {
  callId?: string;
  recordingUrl?: string;
  objectId?: string;
  region?: string;
  recordId?: string;
  collectionType?:
    | 'leads'
    | 'companies'
    | 'franchisees'
    | 'operators'
    | 'cs_requests'
    | 'accounts_enquiries'
    | 'tickets';
  phoneNumber?: string;
  author?: string;
  callDate?: string;
  existingTranscript?: string;
  existingAnalysis?: TranscriptAnalysis;
  allowOnDemandLookup?: boolean;
  compact?: boolean;
  tableCompact?: boolean;
  onFetchTranscript?: () => void;
  isFetchingTranscript?: boolean;
  hasSavedTranscript?: boolean;
  onViewTranscript?: () => void;
  onSuccess?: (result: {
    recordingUrl?: string;
    transcriptId?: string;
    content?: string;
    plainText?: string;
    analysis?: TranscriptAnalysis;
  }) => void;
}

interface Utterance {
  speaker: string;
  text: string;
  participant_type?: 'internal' | 'external';
}

function parseUtterances(content?: string): Utterance[] {
  if (!content) return [];
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // plain text fallback
  }
  return [{ speaker: 'Call', text: content, participant_type: 'external' }];
}

export function CallRecordingActions({
  callId,
  recordingUrl: initialRecordingUrl,
  objectId,
  region,
  recordId,
  collectionType,
  phoneNumber,
  author,
  callDate,
  existingTranscript,
  existingAnalysis,
  allowOnDemandLookup = false,
  compact = false,
  tableCompact = false,
  onFetchTranscript,
  isFetchingTranscript = false,
  hasSavedTranscript = false,
  onViewTranscript,
  onSuccess,
}: CallRecordingActionsProps) {
  const { toast } = useToast();
  const [recordingUrl, setRecordingUrl] = useState<string | undefined>(initialRecordingUrl);
  const [transcriptContent, setTranscriptContent] = useState<string | undefined>(existingTranscript);
  const [analysis, setAnalysis] = useState<TranscriptAnalysis | undefined>(existingAnalysis);
  const [loadingMode, setLoadingMode] = useState<'transcribe' | 'analyze' | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setElapsedSec(0);
  }, [initialRecordingUrl, recordingUrl]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const effectiveRecordingUrl = initialRecordingUrl || recordingUrl;
  const hasRecording = Boolean(effectiveRecordingUrl || objectId || allowOnDemandLookup);

  if (!hasRecording && !transcriptContent && !analysis && !onFetchTranscript && !hasSavedTranscript) {
    return null;
  }

  const runAction = async (mode: 'transcribe' | 'analyze') => {
    if (!callId && !objectId) {
      toast({
        variant: 'destructive',
        title: 'Missing Call Identifier',
        description: 'Cannot process recording without a call ID or recording ID.',
      });
      return;
    }

    setLoadingMode(mode);
    try {
      const res = await authFetch('/api/8x8/recordings/transcribe-and-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId,
          objectId,
          region,
          recordId,
          collectionType,
          phoneNumber,
          author,
          callDate,
          recordingUrl: effectiveRecordingUrl,
          mode: mode === 'analyze' && !transcriptContent ? 'both' : mode,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to process 8x8 recording.');
      }

      if (data.recordingUrl) setRecordingUrl(data.recordingUrl);
      if (data.content) setTranscriptContent(data.content);
      if (data.analysis) setAnalysis(data.analysis);

      onSuccess?.({
        recordingUrl: data.recordingUrl,
        transcriptId: data.transcriptId,
        content: data.content,
        plainText: data.plainText,
        analysis: data.analysis,
      });

      setDialogOpen(true);
      toast({
        title: mode === 'transcribe' ? 'Transcript Generated' : 'AI Analysis Complete',
        description:
          mode === 'transcribe'
            ? 'Recording transcribed and saved.'
            : 'Transcript and AI analysis saved.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'AI Processing Failed',
        description: error?.message || 'Could not process the recording.',
      });
    } finally {
      setLoadingMode(null);
    }
  };

  const utterances = parseUtterances(transcriptContent);

  return (
    <>
      <div
        className={
          tableCompact
            ? 'inline-flex items-center gap-1.5 whitespace-nowrap'
            : compact
              ? 'flex flex-wrap items-center gap-1.5'
              : 'flex flex-col sm:flex-row sm:items-center flex-wrap gap-2'
        }
        onClick={(e) => e.stopPropagation()}
      >
        {effectiveRecordingUrl && (
          tableCompact ? (
            <>
              <audio
                ref={audioRef}
                preload="none"
                src={effectiveRecordingUrl}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => {
                  setIsPlaying(false);
                  setElapsedSec(0);
                }}
                onTimeUpdate={(e) => setElapsedSec(e.currentTarget.currentTime || 0)}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={togglePlay}
                title={isPlaying ? 'Pause recording' : 'Play recording'}
                aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                className={
                  isPlaying
                    ? 'h-7 px-2 text-[11px] font-medium gap-1 border-[#095c7b]/40 bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/15 tabular-nums'
                    : 'h-7 w-7 p-0 border-slate-200 bg-slate-50/80 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3 w-3 fill-current" />
                    <span>{formatTimer(elapsedSec)}</span>
                  </>
                ) : (
                  <Play className="h-3 w-3 fill-current" />
                )}
              </Button>
            </>
          ) : compact ? (
            <audio
              controls
              preload="none"
              className="h-7 w-44"
              src={effectiveRecordingUrl}
            />
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1">
              <Volume2 className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
              <audio
                controls
                preload="none"
                className="h-8 w-56 sm:w-64"
                src={effectiveRecordingUrl}
              />
            </div>
          )
        )}

        {tableCompact ? (
          <div className="inline-flex items-center gap-1 whitespace-nowrap">
            {hasSavedTranscript && onViewTranscript && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onViewTranscript}
                title="View saved transcript"
                className="h-7 px-2 text-[11px] font-medium gap-1 border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70"
              >
                <FileText className="h-3 w-3" />
                <span>Transcript</span>
              </Button>
            )}

            {analysis && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDialogOpen(true)}
                title="View AI insights"
                className="h-7 px-2 text-[11px] font-medium gap-1 border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70"
              >
                <Sparkles className="h-3 w-3" />
                <span>Insights</span>
              </Button>
            )}

            {(onFetchTranscript || hasRecording || transcriptContent) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={loadingMode !== null || isFetchingTranscript}
                    title="Transcript & AI actions"
                    className="h-7 px-2 text-[11px] font-medium gap-1 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
                  >
                    {loadingMode !== null || isFetchingTranscript ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    <span>AI</span>
                    <ChevronDown className="h-3 w-3 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {onFetchTranscript && !hasSavedTranscript && (
                    <DropdownMenuItem
                      onClick={onFetchTranscript}
                      disabled={isFetchingTranscript}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5 text-violet-600" />
                      <span>Fetch Transcript</span>
                    </DropdownMenuItem>
                  )}
                  {hasRecording && (
                    <DropdownMenuItem
                      onClick={() => runAction('transcribe')}
                      disabled={loadingMode !== null}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5 text-slate-600" />
                      <span>{transcriptContent ? 'Re-transcribe' : 'Transcribe Recording'}</span>
                    </DropdownMenuItem>
                  )}
                  {(hasRecording || transcriptContent) && (
                    <DropdownMenuItem
                      onClick={() => runAction('analyze')}
                      disabled={loadingMode !== null}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" />
                      <span>{analysis ? 'Refresh AI Analysis' : 'Run AI Analysis'}</span>
                    </DropdownMenuItem>
                  )}
                  {(transcriptContent || analysis) && (
                    <DropdownMenuItem
                      onClick={() => setDialogOpen(true)}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <Bot className="h-3.5 w-3.5 text-emerald-600" />
                      <span>View AI Results</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {hasRecording && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingMode !== null}
                onClick={() => runAction('transcribe')}
                className="h-7 px-2.5 text-xs gap-1"
              >
                {loadingMode === 'transcribe' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FileText className="h-3 w-3" />
                )}
                {transcriptContent ? 'Re-transcribe' : 'Transcribe'}
              </Button>
            )}

            {(hasRecording || transcriptContent) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingMode !== null}
                onClick={() => runAction('analyze')}
                className="h-7 px-2.5 text-xs gap-1 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5"
              >
                {loadingMode === 'analyze' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {analysis ? 'Refresh AI Analysis' : 'AI Analysis'}
              </Button>
            )}

            {(transcriptContent || analysis) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDialogOpen(true)}
                className="h-7 px-2 text-xs gap-1 text-slate-600"
              >
                <Bot className="h-3 w-3" />
                View Results
              </Button>
            )}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#095c7b]" />
              Call Recording, Transcript &amp; AI Analysis
            </DialogTitle>
            <DialogDescription>
              {author ? `Call with ${author}` : 'Call recording details'}
              {callDate ? ` • ${new Date(callDate).toLocaleString()}` : ''}
            </DialogDescription>
          </DialogHeader>

          {effectiveRecordingUrl && (
            <div className="flex items-center gap-2 rounded-lg border bg-slate-50 p-2.5">
              <Volume2 className="h-4 w-4 text-[#095c7b] shrink-0" />
              <audio
                controls
                preload="none"
                className="w-full h-9"
                src={effectiveRecordingUrl}
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-0 overflow-hidden">
            <div className="flex flex-col min-h-0 border rounded-lg p-3 bg-white">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                Transcript
              </h4>
              <ScrollArea className="flex-1 max-h-[45vh] pr-2">
                {utterances.length > 0 ? (
                  <div className="space-y-3">
                    {utterances.map((u, idx) => (
                      <div key={idx} className="text-sm">
                        <span
                          className={
                            u.participant_type === 'internal'
                              ? 'font-semibold text-[#095c7b]'
                              : 'font-semibold text-slate-800'
                          }
                        >
                          {u.speaker}:{' '}
                        </span>
                        <span className="text-slate-700">{u.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">
                    No transcript generated yet. Click Transcribe to generate one.
                  </p>
                )}
              </ScrollArea>
            </div>

            <div className="flex flex-col min-h-0 border rounded-lg p-3 bg-slate-50/60">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  AI Analysis
                </h4>
                {analysis?.sentiment && (
                  <Badge
                    variant={
                      analysis.sentiment === 'Positive'
                        ? 'default'
                        : analysis.sentiment === 'Negative'
                          ? 'destructive'
                          : 'secondary'
                    }
                  >
                    {analysis.sentiment}
                  </Badge>
                )}
              </div>
              <ScrollArea className="flex-1 max-h-[45vh] pr-2">
                {analysis ? (
                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs font-semibold text-slate-600 mb-1">Summary</p>
                      <p className="text-slate-800 leading-relaxed">{analysis.summary}</p>
                    </div>
                    {analysis.actionItems?.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1">Action Items</p>
                        <ul className="space-y-1">
                          {analysis.actionItems.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-1.5 text-slate-700">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {analysis.keyTopics?.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1">Key Topics</p>
                        <div className="flex flex-wrap gap-1">
                          {analysis.keyTopics.map((topic, idx) => (
                            <Badge key={idx} variant="outline" className="text-xs">
                              {topic}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">
                    No AI analysis yet. Click AI Analysis to generate one.
                  </p>
                )}
              </ScrollArea>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
