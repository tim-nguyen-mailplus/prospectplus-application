'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Upload, Send, X } from 'lucide-react';

interface MissingScfDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  leadName?: string;
  onUploadManualScf: () => void;
  onSendDigitalScf: () => void;
}

export function MissingScfDialog({
  isOpen,
  onOpenChange,
  leadName = 'this lead',
  onUploadManualScf,
  onSendDigitalScf,
}: MissingScfDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-32px)] sm:max-w-xl bg-white dark:bg-slate-900 rounded-2xl border-slate-200/80 dark:border-slate-800 p-6 shadow-2xl gap-5">
        <DialogHeader className="space-y-3 text-left">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 border border-amber-200/70 dark:bg-amber-950/60 dark:border-amber-800/60 shrink-0">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            </div>
            <DialogTitle className="text-lg font-semibold text-amber-700 dark:text-amber-400 leading-snug">
              Signed SCF Required
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            There is currently no accepted or signed Service Commencement Form (SCF) for{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">{leadName}</strong>.
            <br />
            <br />
            To sign up this lead, MailPlus requires an accepted Service Commencement Form and agreed
            Terms &amp; Conditions.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/50 p-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
          <p className="font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            How would you like to proceed?
          </p>
          <ul className="space-y-2 leading-relaxed">
            <li className="flex items-start gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#095c7b] shrink-0" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-slate-800 dark:text-slate-200">Upload Manual SCF:</strong> If you or the account manager received a physical
                or paper-signed form, upload the document and record the date the T&amp;C&apos;s were
                accepted.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-slate-800 dark:text-slate-200">Send Digital SCF:</strong> Generate a formal service quote and email an SCF
                link for the customer to review and sign electronically.
              </span>
            </li>
          </ul>
        </div>

        <DialogFooter className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              onSendDigitalScf();
            }}
            className="w-full sm:w-auto bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            <Send className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            Send Digital SCF
          </Button>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onUploadManualScf();
            }}
            className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#064258] text-white shadow-sm"
          >
            <Upload className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            Upload Manual SCF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
