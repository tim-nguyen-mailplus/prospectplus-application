'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { authFetch } from '@/lib/auth-fetch';
import { useToast } from '@/hooks/use-toast';
import { Download, Loader2, Volume2 } from 'lucide-react';

interface TelcodeAudioPlayerProps {
  recordingUrl?: string;
  telcodeRecordingId?: string | number;
  compact?: boolean;
}

export function TelcodeAudioPlayer({
  recordingUrl,
  telcodeRecordingId,
  compact = false,
}: TelcodeAudioPlayerProps) {
  const { toast } = useToast();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const proxyPath = recordingUrl?.startsWith('/api/telcode/')
    ? recordingUrl
    : telcodeRecordingId
      ? `/api/telcode/recordings/${encodeURIComponent(String(telcodeRecordingId))}/audio`
      : null;

  if (!proxyPath) return null;

  const fetchFreshUrl = async (): Promise<string | null> => {
    setLoading(true);
    try {
      const res = await authFetch(proxyPath, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        toast({
          variant: 'destructive',
          title: 'Audio Unavailable',
          description: data?.message || 'Could not load Telcode recording audio.',
        });
        return null;
      }
      setResolvedUrl(data.url);
      return data.url as string;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Audio Error',
        description: err?.message || 'Failed to fetch recording audio.',
      });
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    const url = resolvedUrl || (await fetchFreshUrl());
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  if (resolvedUrl) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <audio
          controls
          autoPlay
          preload="none"
          src={resolvedUrl}
          className={compact ? 'h-8 max-w-[260px]' : 'h-9 w-full max-w-md'}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          onClick={handleDownload}
          disabled={loading}
          title="Download recording"
        >
          <Download className="h-3.5 w-3.5 mr-1" />
          WAV
        </Button>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 px-2.5 text-xs border-blue-200 text-blue-700 hover:bg-blue-50/50 hover:text-blue-800 font-semibold"
        onClick={fetchFreshUrl}
        disabled={loading}
      >
        {loading ? (
          <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
        ) : (
          <Volume2 className="mr-1.5 h-3 w-3" />
        )}
        Play Recording
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 px-2 text-xs border-blue-200 text-blue-700 hover:bg-blue-50/50 hover:text-blue-800"
        onClick={handleDownload}
        disabled={loading}
        title="Download recording WAV"
      >
        <Download className="h-3 w-3" />
      </Button>
    </div>
  );
}
