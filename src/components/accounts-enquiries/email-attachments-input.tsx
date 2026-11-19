'use client';

import React, { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Paperclip, X } from 'lucide-react';

export interface EmailAttachmentItem {
  name: string;
  url: string;
  size?: number;
}

interface EmailAttachmentsInputProps {
  attachments: EmailAttachmentItem[];
  onChange: (next: EmailAttachmentItem[]) => void;
  label?: string;
  disabled?: boolean;
  maxFileSizeBytes?: number;
}

const DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per file

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Could not read ${file.name}`));
      }
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function EmailAttachmentsInput({
  attachments,
  onChange,
  label = 'Attachments',
  disabled = false,
  maxFileSizeBytes = DEFAULT_MAX_FILE_BYTES,
}: EmailAttachmentsInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const added: EmailAttachmentItem[] = [];
    for (const file of files) {
      if (file.size > maxFileSizeBytes) {
        toast({
          title: 'File too large',
          description: `${file.name} exceeds ${Math.round(
            maxFileSizeBytes / (1024 * 1024)
          )} MB limit.`,
          variant: 'destructive',
        });
        continue;
      }
      try {
        const url = await readFileAsDataUrl(file);
        added.push({ name: file.name, url, size: file.size });
      } catch (err: any) {
        toast({
          title: 'Attachment error',
          description: err?.message || `Failed to attach ${file.name}`,
          variant: 'destructive',
        });
      }
    }

    if (added.length > 0) {
      onChange([...attachments, ...added]);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-medium text-slate-700">
          {label}{' '}
          <span className="text-slate-400 font-normal">(Optional, multiple)</span>
        </Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="h-7 px-2.5 text-xs bg-white gap-1.5"
        >
          <Paperclip className="h-3 w-3" aria-hidden="true" />
          Add Files
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          onChange={handleFilesSelected}
          aria-label="Attach files to email"
          className="hidden"
        />
      </div>

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((att, index) => (
            <span
              key={`${att.name}-${index}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
            >
              <Paperclip className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="max-w-[180px] truncate font-medium">{att.name}</span>
              {att.size ? (
                <span className="text-[11px] text-slate-500 tabular-nums">
                  ({formatFileSize(att.size)})
                </span>
              ) : null}
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onChange(attachments.filter((_, i) => i !== index))
                }
                aria-label={`Remove ${att.name}`}
                className="rounded-full p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
