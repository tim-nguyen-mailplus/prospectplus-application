'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Smartphone, ExternalLink, Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  getMobileAppLabel,
  getMobileCallBridgeUrl,
  getMobileDialerUri,
  initiateOutboundCall,
  resolveUserTelephonyProvider,
} from '@/lib/telephony';
import type { UserProfile } from '@/lib/types';
import { cn } from '@/lib/utils';

interface MobileCallQrButtonProps {
  phoneNumber: string;
  recipientName?: string;
  userProfile?: Partial<UserProfile> | null;
  onInitiateMobileCall?: () => void;
  entityCollection?: 'companies' | 'leads' | 'franchisees' | 'operators';
  entityId?: string;
  contactType?: 'contact' | 'operator' | 'franchisee' | 'company';
  sourceLabel?: string;
  csRequestId?: string;
  enquiryId?: string;
  ticketId?: string;
  linkedCompanyId?: string;
  callTargetType?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  className?: string;
  iconClassName?: string;
  buttonLabel?: string;
  title?: string;
}

export function MobileCallQrButton({
  phoneNumber,
  recipientName,
  userProfile,
  onInitiateMobileCall,
  entityCollection,
  entityId,
  contactType,
  sourceLabel,
  csRequestId,
  enquiryId,
  ticketId,
  linkedCompanyId,
  callTargetType,
  franchiseeId,
  franchiseeName,
  className,
  iconClassName,
  buttonLabel,
  title = 'Call on Mobile (QR Code)',
}: MobileCallQrButtonProps) {
  const [open, setOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [pulseTriggered, setPulseTriggered] = useState(false);

  const mobileUri = getMobileDialerUri(phoneNumber, userProfile, '8x8');
  const provider = resolveUserTelephonyProvider(userProfile, '8x8');
  const appLabel =
    typeof getMobileAppLabel === 'function'
      ? getMobileAppLabel(provider)
      : provider === 'dialpad'
        ? 'Dialpad'
        : '8x8 Work';
  const hasTelcodeExtension = provider === 'telcode' && Boolean(String(userProfile?.telcodeUserId || '').trim());

  const qrTarget =
    (provider === '8x8' || provider === 'telcode') &&
    typeof window !== 'undefined' &&
    typeof getMobileCallBridgeUrl === 'function'
      ? getMobileCallBridgeUrl({
          phoneNumber,
          origin: window.location.origin,
          recipientName,
          entityCollection,
          entityId,
          contactType,
          sourceLabel,
          csRequestId,
          enquiryId,
          ticketId,
          linkedCompanyId,
          callTargetType,
          franchiseeId,
          franchiseeName,
        }) || mobileUri
      : mobileUri;

  useEffect(() => {
    if (!open || !qrTarget) return;
    let cancelled = false;
    QRCode.toDataURL(qrTarget, {
      margin: 2,
      width: 220,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('[MobileCallQrButton] Failed to generate QR code:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [open, qrTarget]);

  if (!phoneNumber || !mobileUri) return null;

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPulseTriggered(false);
    setOpen(true);
    if (provider !== '8x8') {
      onInitiateMobileCall?.();
    }
  };

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(qrTarget || mobileUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleOpenAppClick = (e: React.MouseEvent) => {
    if (hasTelcodeExtension || provider === '8x8') {
      e.preventDefault();
      initiateOutboundCall(phoneNumber, userProfile, '8x8', {
        contactName: recipientName,
        contactType,
        entityCollection,
        entityId,
        sourceLabel,
        csRequestId,
        enquiryId,
        ticketId,
        linkedCompanyId,
        callTargetType,
        franchiseeId,
        franchiseeName,
      });
      setPulseTriggered(true);
      setTimeout(() => setPulseTriggered(false), 4000);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={buttonLabel ? 'sm' : 'icon'}
        className={cn(
          buttonLabel
            ? 'h-7 px-2 text-xs gap-1.5 rounded-md text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10'
            : 'h-6 w-6 rounded-md text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10',
          className
        )}
        onClick={handleOpen}
        title={title}
      >
        <QrCode className={cn('h-3 w-3 shrink-0', iconClassName)} />
        {buttonLabel && <span>{buttonLabel}</span>}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="bg-white sm:max-w-sm"
          onClick={(e) => e.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Smartphone className="h-4 w-4 text-[#095c7b]" />
              Call on Mobile
            </DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              {recipientName ? (
                <>
                  <span className="font-semibold text-slate-800">{recipientName}</span>
                  {' · '}
                </>
              ) : null}
              <span className="font-mono font-semibold text-slate-800">{phoneNumber}</span>
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-3 py-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code to call ${phoneNumber} in ${appLabel}`}
                  className="h-[200px] w-[200px]"
                />
              ) : (
                <div className="flex h-[200px] w-[200px] items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
            </div>

            <p className="text-center text-xs text-slate-600">
              Point your phone camera at this QR code to open the number in the{' '}
              <strong className="text-slate-800">{appLabel}</strong> mobile app.
            </p>

            <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              <strong>Prerequisite:</strong> You must have the{' '}
              <strong>{appLabel}</strong> mobile app installed and signed in on your
              phone for click-to-dial and automatic Activity/Calls tracking to work smoothly.
            </div>

            {pulseTriggered && (
              <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-900 text-center">
                {provider === '8x8'
                  ? `Opening ${appLabel}... Call intent logged for automatic CRM tracking.`
                  : `Ringing your ${appLabel} app now... Answer on your phone or desktop to connect.`}
              </div>
            )}

            <div className="flex w-full items-center gap-2 pt-1">
              <Button
                type="button"
                variant="default"
                size="sm"
                className="flex-1 bg-[#095c7b] hover:bg-[#074760] text-white text-xs"
                asChild
              >
                <a href={mobileUri} onClick={handleOpenAppClick}>
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                  {pulseTriggered
                    ? provider === '8x8'
                      ? `Opening ${appLabel}...`
                      : `Ringing ${appLabel} App...`
                    : `Open ${appLabel} App`}
                </a>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={handleCopyUri}
                title="Copy call link"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
