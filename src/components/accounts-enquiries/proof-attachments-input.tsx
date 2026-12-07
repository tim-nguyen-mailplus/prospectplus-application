'use client';

import React, { useRef, useState } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import type { AccountsEnquiryProofAttachment } from '@/lib/accounts-enquiry-types';
import { cn } from '@/lib/utils';
import {
  ExternalLink,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  Upload,
  X,
} from 'lucide-react';

interface ProofAttachmentsInputProps {
  attachments: AccountsEnquiryProofAttachment[];
  onChange: (next: AccountsEnquiryProofAttachment[]) => void;
  customerKey?: string;
  uploadedBy?: string;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  compact?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  storagePathPrefix?: string;
  toastSuccessNoun?: string;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_BASE64_FALLBACK_BYTES = 700 * 1024; // 700 KB safe Firestore fallback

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

function isImageAttachment(item: AccountsEnquiryProofAttachment): boolean {
  if (item.type?.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(item.name);
}

export function ProofAttachmentsInput({
  attachments,
  onChange,
  customerKey,
  uploadedBy,
  label = 'Customer Enquiry Proof',
  helperText = 'Upload a screenshot, PDF, or email (.eml/.msg) of the customer enquiry as proof.',
  disabled = false,
  compact = false,
  onUploadingChange,
  storagePathPrefix = 'accounts-enquiries/proofs',
  toastSuccessNoun = 'customer enquiry proof',
}: ProofAttachmentsInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const setUploadingState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

  const processFiles = async (files: File[]) => {
    if (files.length === 0 || disabled || uploading) return;

    setUploadingState(true);
    const added: AccountsEnquiryProofAttachment[] = [];
    const safeKey = (customerKey || 'general').replace(/[^a-zA-Z0-9_-]/g, '_');

    try {
      for (const file of files) {
        if (file.size > MAX_FILE_BYTES) {
          toast({
            title: 'File too large',
            description: `${file.name} exceeds the 10 MB limit.`,
            variant: 'destructive',
          });
          continue;
        }

        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        let fileUrl = '';

        const cleanPrefix = storagePathPrefix.replace(/^\/+|\/+$/g, '') || 'accounts-enquiries/proofs';

        try {
          const storageRef = ref(
            storage,
            `${cleanPrefix}/${safeKey}/${Date.now()}_${cleanName}`
          );
          await uploadBytes(storageRef, file);
          fileUrl = await getDownloadURL(storageRef);
        } catch (storageErr) {
          console.warn('[AccountsEnquiryProof] Storage upload failed, checking fallback:', storageErr);
          if (file.size <= MAX_BASE64_FALLBACK_BYTES) {
            fileUrl = await readFileAsDataUrl(file);
          } else {
            toast({
              title: 'Upload failed',
              description: `Could not upload ${file.name} to storage. Try a smaller file or check your connection.`,
              variant: 'destructive',
            });
            continue;
          }
        }

        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          url: fileUrl,
          size: file.size,
          type: file.type || undefined,
          uploadedAt: new Date().toISOString(),
          ...(uploadedBy ? { uploadedBy } : {}),
        });
      }

      if (added.length > 0) {
        onChange([...attachments, ...added]);
        toast({
          title: 'Proof attached',
          description: `${added.length} file${added.length > 1 ? 's' : ''} uploaded as ${toastSuccessNoun}.`,
        });
      }
    } finally {
      setUploadingState(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processFiles(files);
  };

  const handleRemove = (id: string) => {
    onChange(attachments.filter((item) => item.id !== id));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs font-medium text-slate-700">
          {label}{' '}
          <span className="text-slate-400 font-normal">(Optional)</span>
        </Label>
        {compact && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="h-7 px-2.5 text-xs bg-white gap-1.5"
          >
            {uploading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Paperclip className="h-3 w-3" aria-hidden="true" />
            )}
            {uploading ? 'Uploading...' : 'Attach Proof'}
          </Button>
        )}
      </div>

      {!compact && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled && !uploading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!disabled && !uploading) {
              const files = Array.from(e.dataTransfer.files || []);
              void processFiles(files);
            }
          }}
          className={cn(
            'rounded-lg border border-dashed px-3.5 py-3 transition-colors',
            isDragging
              ? 'border-[#095c7b] bg-[#095c7b]/5'
              : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
          )}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-md bg-white border border-slate-200 flex items-center justify-center shrink-0 text-[#095c7b]">
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-700">
                  {uploading ? 'Uploading proof...' : 'Attach customer enquiry proof'}
                </p>
                <p className="text-[11px] text-slate-500 leading-snug">
                  {helperText}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || uploading}
              onClick={() => inputRef.current?.click()}
              className="h-8 px-3 text-xs bg-white gap-1.5 shrink-0"
            >
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {uploading ? 'Uploading...' : 'Choose File'}
            </Button>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.eml,.msg,.doc,.docx,.txt,.csv,.xlsx"
        onChange={handleFileChange}
        aria-label="Upload customer enquiry proof"
        className="hidden"
      />

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {attachments.map((file) => {
            const isImg = isImageAttachment(file);
            return (
              <div
                key={file.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white pl-2 pr-1 py-1 text-xs text-slate-700 max-w-full shadow-2xs"
              >
                {isImg ? (
                  <FileImage className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
                )}
                <a
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate max-w-[200px] font-medium text-slate-800 hover:text-[#095c7b] hover:underline inline-flex items-center gap-1"
                  title={`Open ${file.name}`}
                >
                  <span className="truncate">{file.name}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                </a>
                {file.size ? (
                  <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                    ({formatFileSize(file.size)})
                  </span>
                ) : null}
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => handleRemove(file.id)}
                    aria-label={`Remove ${file.name}`}
                    className="rounded p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
