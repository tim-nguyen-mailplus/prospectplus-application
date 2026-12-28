'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth, set2FAVerifiedStorage } from '@/hooks/use-auth';
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import Link from 'next/link';
import { FullScreenLoader, Loader } from '@/components/ui/loader';
import { 
  ShieldCheck, 
  Smartphone, 
  KeyRound, 
  RefreshCw, 
  ArrowLeft, 
  ArrowRight,
  Mail, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldAlert,
  ChevronRight,
  Info,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  Truck,
  PhoneCall,
  Shield,
  Receipt,
  Users,
  MapPin,
  LifeBuoy,
  FileText,
  BarChart2
} from 'lucide-react';

interface SixDigitOtpInputProps {
  id: string;
  value: string;
  onChange: (val: string) => void;
  onComplete?: (val: string) => void;
  disabled?: boolean;
}

function SixDigitOtpInput({
  id,
  value,
  onChange,
  onComplete,
  disabled = false,
}: SixDigitOtpInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!disabled) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [disabled]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
    onChange(cleaned);
    if (cleaned.length === 6 && onComplete) {
      onComplete(cleaned);
    }
  };

  const activeIndex = Math.min(value.length, 5);

  return (
    <div
      className="relative w-full select-none"
      onClick={() => {
        if (!disabled) inputRef.current?.focus();
      }}
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        autoComplete="one-time-code"
        autoFocus
        value={value}
        onChange={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        disabled={disabled}
        aria-label="6-Digit Security Code"
        className="absolute inset-0 w-full h-full opacity-0 z-10 cursor-text disabled:cursor-not-allowed"
      />
      <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, idx) => {
          const digit = value[idx] || '';
          const isCurrentSlot = isFocused && !disabled && idx === activeIndex;
          const isFilled = Boolean(digit);
          return (
            <div
              key={idx}
              className={`relative h-13 sm:h-14 rounded-xl border-2 flex items-center justify-center font-mono text-xl sm:text-2xl font-bold transition-all duration-150 ${
                disabled
                  ? 'bg-slate-100 border-slate-200 text-slate-400'
                  : isCurrentSlot
                  ? 'bg-white border-[#095c7b] text-[#052837] ring-4 ring-[#095c7b]/15 shadow-sm scale-[1.02]'
                  : isFilled
                  ? 'bg-[#095c7b]/[0.04] border-[#095c7b]/60 text-[#052837]'
                  : 'bg-slate-50/80 border-slate-200 text-slate-400'
              }`}
            >
              {digit ? (
                <span>{digit}</span>
              ) : isCurrentSlot ? (
                <span className="w-0.5 h-6 bg-[#095c7b] animate-pulse rounded-full" />
              ) : (
                <span className="text-slate-300 text-base">•</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isVerifiedFromQuery = searchParams.get('verified') === 'true';

  const rawRedirect = (
    searchParams?.get('redirect') ||
    searchParams?.get('callbackUrl') ||
    searchParams?.get('returnUrl') ||
    ''
  ).trim();
  const targetRedirect =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
      ? rawRedirect
      : '/';

  const [email, setEmail] = useState(() => (searchParams?.get('email') || '').trim());
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [isExploreOpen, setIsExploreOpen] = useState(false);

  // Sync email if searchParams updates
  useEffect(() => {
    const qEmail = (searchParams?.get('email') || '').trim();
    if (qEmail && !email) {
      setEmail(qEmail);
    }
  }, [searchParams, email]);

  // Seamless Flow & Error State
  const [isSubmittingSignIn, setIsSubmittingSignIn] = useState(false);
  const [isAutoInit2FA, setIsAutoInit2FA] = useState(false);
  const [autoInit2FAFailed, setAutoInit2FAFailed] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [mfaError, setMfaError] = useState<string | null>(null);

  // 2FA Verification State
  const [is2FAModalOpen, setIs2FAModalOpen] = useState(false);
  const [mfaUid, setMfaUid] = useState<string | null>(null);
  const [mfaStage, setMfaStage] = useState<'select_method' | 'confirm_mobile' | 'verify_sms' | 'verify_email' | 'totp' | 'totp_setup'>('select_method');
  const [mfaMethod, setMfaMethod] = useState<'sms' | 'totp' | 'email'>('sms');
  const [mfaMaskedMobile, setMfaMaskedMobile] = useState<string>('');
  const [mfaMaskedEmail, setMfaMaskedEmail] = useState<string>('');
  const [mfaLastDigits, setMfaLastDigits] = useState<string>('');
  const [mfaInputMobile, setMfaInputMobile] = useState<string>('');
  const [mfaSecret, setMfaSecret] = useState<string>('');
  const [mfaQrDataUrl, setMfaQrDataUrl] = useState<string>('');
  const [mfaOtpCode, setMfaOtpCode] = useState('');
  const [isVerifying2FA, setIsVerifying2FA] = useState(false);
  const [isConfirmingMobile, setIsConfirmingMobile] = useState(false);
  const [isResending2FA, setIsResending2FA] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isFranchiseeMfa, setIsFranchiseeMfa] = useState(false);
  const [hasSavedMfaMethod, setHasSavedMfaMethod] = useState(false);
  const [mfaHasMobile, setMfaHasMobile] = useState(true);

  const { 
    signIn, 
    signOut,
    user, 
    userProfile,
    is2FAVerified, 
    loading: authLoading, 
    isSigningIn, 
    sendPasswordReset,
    verify2FACode,
    confirm2FAMobileAndSend,
    resend2FACode,
  } = useAuth();
  const { toast } = useToast();
  
  useEffect(() => {
    if (!authLoading && !isSigningIn && !isSubmittingSignIn && user && user.emailVerified && is2FAVerified) {
      setIsRedirecting(true);
      router.replace(targetRedirect);
    }
  }, [user, is2FAVerified, authLoading, isSigningIn, isSubmittingSignIn, router, targetRedirect]);

  // If user is already authenticated in Firebase Auth session (e.g. page refresh) but requires 2FA and not yet verified
  useEffect(() => {
    if (!authLoading && !isSigningIn && !isSubmittingSignIn && user && user.emailVerified && !is2FAVerified && !is2FAModalOpen && !mfaUid && !autoInit2FAFailed) {
      let cancelled = false;
      const init2FAChallenge = async () => {
        setIsAutoInit2FA(true);
        try {
          const idToken = await user.getIdToken();
          const res = await fetch('/api/auth/2fa/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${idToken}`,
            },
            body: JSON.stringify({ action: 'init_challenge' }),
          });
          const data = await res.json();
          if (cancelled) return;

          if (data.success && data.requires2FA) {
            const isFranchisee = Boolean(data.isFranchisee);
            const hasSaved = Boolean(data.hasSavedMethod);
            setMfaUid(user.uid);
            setIsFranchiseeMfa(isFranchisee);
            setHasSavedMfaMethod(hasSaved);
            setMfaHasMobile(Boolean(data.hasMobile));
            setMfaLastDigits(data.lastDigits || '');
            setMfaMaskedMobile(data.maskedMobile || '');
            setMfaMaskedEmail(data.maskedEmail || '');
            setMfaSecret(data.secret || '');
            setMfaQrDataUrl(data.qrDataUrl || '');

            if (data.method === 'totp') {
              setMfaMethod('totp');
              setMfaStage('totp');
            } else if (data.method === 'totp_setup_needed') {
              setMfaMethod('totp');
              setMfaStage('totp_setup');
            } else if (data.method === 'email') {
              setMfaMethod('email');
              setMfaStage('verify_email');
              setResendCooldown(30);
            } else if (data.method === 'sms') {
              setMfaMethod('sms');
              setMfaStage('verify_sms');
              setResendCooldown(30);
            } else if (data.method === 'sms_confirm_needed') {
              setMfaMethod('sms');
              setMfaStage('confirm_mobile');
            } else if (isFranchisee) {
              setMfaStage('select_method');
            } else {
              setMfaStage('verify_sms');
            }
            setIs2FAModalOpen(true);
            setIsAutoInit2FA(false);
          } else if (data.success && !data.requires2FA) {
            set2FAVerifiedStorage(user.uid);
            setIsRedirecting(true);
            router.replace(targetRedirect);
          } else {
            setAutoInit2FAFailed(true);
            setIsAutoInit2FA(false);
            setSignInError(data.message || 'Could not initialize two-factor authentication.');
            await signOut();
          }
        } catch (e: any) {
          console.error('[2FA Auto-Init Error]:', e);
          if (!cancelled) {
            setAutoInit2FAFailed(true);
            setIsAutoInit2FA(false);
          }
        }
      };
      init2FAChallenge();
      return () => {
        cancelled = true;
      };
    }
  }, [authLoading, isSigningIn, isSubmittingSignIn, user, is2FAVerified, is2FAModalOpen, mfaUid, autoInit2FAFailed, router, signOut]);

  // Countdown timer for 2FA resend
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignInError(null);
    setMfaError(null);
    setAutoInit2FAFailed(false);
    setIsSubmittingSignIn(true);

    try {
      const result: any = await signIn(email, password);

      // Check for Email Verification Requirement
      if (result && result.requiresEmailVerification) {
        const targetEmail = result.email || email;
        setIsRedirecting(true);
        router.push(`/verify-email/pending?email=${encodeURIComponent(targetEmail)}`);
        return;
      }

      // Check for 2FA Challenge Requirement -> transition directly to 2FA view in the same render batch
      if (result && result.requires2FA) {
        const isFranchisee = Boolean(result.isFranchisee);
        const hasSaved = Boolean(result.hasSavedMethod);
        setMfaUid(result.uid);
        setIsFranchiseeMfa(isFranchisee);
        setHasSavedMfaMethod(hasSaved);
        setMfaHasMobile(Boolean(result.hasMobile));
        setMfaLastDigits(result.lastDigits || '');
        setMfaMaskedMobile(result.maskedMobile || '');
        setMfaMaskedEmail(result.maskedEmail || '');
        setMfaSecret(result.secret || '');
        setMfaQrDataUrl(result.qrDataUrl || '');
        setMfaOtpCode('');
        setMfaInputMobile('');
        setResendCooldown(30);

        if (result.method === 'totp') {
          setMfaMethod('totp');
          setMfaStage('totp');
        } else if (result.method === 'totp_setup_needed') {
          setMfaMethod('totp');
          setMfaStage('totp_setup');
        } else if (result.method === 'email') {
          setMfaMethod('email');
          setMfaStage('verify_email');
        } else if (result.method === 'sms') {
          setMfaMethod('sms');
          setMfaStage('verify_sms');
        } else if (result.method === 'sms_confirm_needed') {
          setMfaMethod('sms');
          setMfaStage('confirm_mobile');
        } else if (isFranchisee) {
          // 1st-time franchisee login: choose 2FA method
          setMfaStage('select_method');
        } else {
          setMfaStage('verify_sms');
        }

        // Open 2FA view and clear sign-in loader in the same batched state update so the Sign In form never flashes
        setIs2FAModalOpen(true);
        setIsSubmittingSignIn(false);
        return;
      }

      // Standard sign-in without 2FA challenge -> keep loader active while navigating to workspace
      setIsRedirecting(true);
      router.replace(targetRedirect);
    } catch (error: any) {
      console.error("Sign in failed:", error);
      let errorMessage = "An unexpected error occurred. Please check your credentials.";
      if (error.code === 'auth/wrong-password' || error.code === 'auth/user-not-found' || error.code === 'auth/invalid-credential') {
          errorMessage = "Invalid email or password. Please try again.";
      } else if (error.code === 'auth/invalid-email') {
          errorMessage = "Please enter a valid email address.";
      } else if (error.code === 'auth/user-disabled-custom' || error.code === 'auth/user-disabled') {
          errorMessage = "Your account has been disabled. Please contact an administrator for access.";
      } else if (error.code === 'auth/2fa-no-mobile' || error.code === 'NO_MOBILE_NUMBER') {
          errorMessage = error.message || "2FA is required for your account, but no mobile number is registered. Please contact an administrator.";
      } else {
          errorMessage = error.message;
      }
      setSignInError(errorMessage);
      setIsSubmittingSignIn(false);
      toast({
        variant: "destructive",
        title: "Sign in Failed",
        description: errorMessage,
      });
    }
  };

  // Handler: Franchisee chooses SMS
  const handleSelectSms = () => {
    setMfaError(null);
    setMfaMethod('sms');
    setMfaInputMobile('');
    setMfaStage('confirm_mobile');
  };

  // Handler: Franchisee confirms registered mobile (Step 1A)
  const handleConfirmMobileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    if (!mfaUid || !mfaInputMobile.trim()) {
      setMfaError('Please enter your registered mobile number.');
      toast({
        variant: 'destructive',
        title: 'Mobile Required',
        description: 'Please enter your registered mobile number.',
      });
      return;
    }

    setIsConfirmingMobile(true);
    try {
      const data = await confirm2FAMobileAndSend(mfaUid, mfaInputMobile.trim());
      setMfaMaskedMobile(data.maskedMobile || '');
      setMfaStage('verify_sms');
      setResendCooldown(30);
      toast({
        title: 'SMS Code Sent',
        description: `A 6-digit verification code has been dispatched to ${data.maskedMobile || 'your mobile'}.`,
      });
    } catch (err: any) {
      const msg = err.message || 'The mobile number entered does not match your registered profile.';
      setMfaError(msg);
      toast({
        variant: 'destructive',
        title: 'Mobile Mismatch',
        description: msg,
      });
    } finally {
      setIsConfirmingMobile(false);
    }
  };

  // Handler: Franchisee chooses Google Authenticator
  const handleSelectTotp = async () => {
    setMfaError(null);
    setMfaMethod('totp');
    setIsVerifying2FA(true);
    try {
      if (!user) {
        throw new Error('Authentication session expired. Please sign in again.');
      }
      const idToken = await user.getIdToken();
      const res = await fetch('/api/auth/2fa/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({ method: 'totp' }),
      });
      const data = await res.json();
      if (data.success) {
        if (data.method === 'totp_setup_needed') {
          setMfaSecret(data.secret || '');
          setMfaQrDataUrl(data.qrDataUrl || '');
          setMfaStage('totp_setup');
        } else {
          setMfaStage('totp');
        }
      } else {
        throw new Error(data.message || 'Failed to initialize Google Authenticator.');
      }
    } catch (err: any) {
      const msg = err.message || 'Could not initialize Google Authenticator.';
      setMfaError(msg);
      toast({
        variant: 'destructive',
        title: 'Authenticator Setup Error',
        description: msg,
      });
    } finally {
      setIsVerifying2FA(false);
    }
  };

  // Core 6-digit verification runner (supports both auto-submit on 6th digit and form submit)
  const submit2FACode = useCallback(async (codeToVerify: string) => {
    const trimmed = codeToVerify.trim();
    if (!mfaUid || trimmed.length !== 6 || isVerifying2FA) {
      if (trimmed.length !== 6) {
        setMfaError("Please enter a complete 6-digit verification code.");
        toast({
          variant: "destructive",
          title: "Invalid Code",
          description: "Please enter a complete 6-digit verification code.",
        });
      }
      return;
    }

    setMfaError(null);
    setIsVerifying2FA(true);
    try {
      const activeMethod = (mfaStage === 'totp' || mfaStage === 'totp_setup')
        ? 'totp'
        : mfaStage === 'verify_email'
          ? 'email'
          : 'sms';
      await verify2FACode(
        mfaUid,
        trimmed,
        undefined,
        activeMethod
      );

      toast({
        title: "Authentication Successful",
        description: "Security check passed. Logging into Prospect+...",
      });

      // Keep 2FA view & redirect loader active until navigation completes so the Sign In form never flashes
      setIsRedirecting(true);
      router.replace(targetRedirect);
    } catch (error: any) {
      console.error("2FA verification failed:", error);
      const msg = error.message || "The code you entered is invalid or has expired. Please try again.";
      setMfaError(msg);
      toast({
        variant: "destructive",
        title: "Verification Failed",
        description: msg,
      });
      setMfaOtpCode('');
      setIsVerifying2FA(false);
    }
  }, [mfaUid, isVerifying2FA, mfaStage, mfaSecret, verify2FACode, toast, router, targetRedirect]);

  // Handler: Submit 6-digit OTP code (for either SMS or TOTP)
  const handleVerify2FASubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submit2FACode(mfaOtpCode);
  };

  const handleResend2FA = async () => {
    if (!mfaUid || resendCooldown > 0) return;
    setMfaError(null);
    setIsResending2FA(true);
    try {
      const targetMethod = mfaMethod === 'email' ? 'email' : 'sms';
      const data = await resend2FACode(mfaUid, targetMethod);
      setResendCooldown(30);
      toast({
        title: targetMethod === 'email' ? "New Email Code Sent" : "New SMS Code Sent",
        description: targetMethod === 'email'
          ? `A fresh 6-digit code has been sent to ${data.maskedEmail || mfaMaskedEmail || 'your email'}.`
          : `A fresh 6-digit code has been sent to ${data.maskedMobile || 'your phone'}.`,
      });
    } catch (error: any) {
      const msg = error.message || "Could not resend verification code. Please try again later.";
      setMfaError(msg);
      toast({
        variant: "destructive",
        title: "Resend Failed",
        description: msg,
      });
    } finally {
      setIsResending2FA(false);
    }
  };

  const handleCancel2FA = async () => {
    setIs2FAModalOpen(false);
    setMfaUid(null);
    setMfaOtpCode('');
    setMfaSecret('');
    setMfaQrDataUrl('');
    setMfaError(null);
    setMfaStage('select_method');
    await signOut();
  };

  const handlePasswordReset = async () => {
      if (!resetEmail) {
          toast({
              variant: "destructive",
              title: "Error",
              description: "Please enter your email address.",
          });
          return;
      }
      setIsSendingReset(true);
      try {
          await sendPasswordReset(resetEmail);
          toast({
              title: "Password Reset Email Sent",
              description: "If an account exists with that email, a password reset link has been sent.",
          });
          setIsResetDialogOpen(false);
          setResetEmail('');
      } catch (error: any) {
           console.error("Password reset failed:", error);
          toast({
              variant: "destructive",
              title: "Password Reset Failed",
              description: error.message || "An error occurred while sending the password reset email.",
          });
      } finally {
          setIsSendingReset(false);
      }
  };

  const isPendingAuto2FA =
    !authLoading &&
    !isSigningIn &&
    !isSubmittingSignIn &&
    Boolean(user && user.emailVerified && !is2FAVerified && !is2FAModalOpen && !mfaUid && !autoInit2FAFailed);

  const isFullyVerifiedRedirecting =
    !authLoading &&
    !isSigningIn &&
    !isSubmittingSignIn &&
    Boolean(user && user.emailVerified && is2FAVerified);

  const showFullScreenOverlay =
    authLoading ||
    isSubmittingSignIn ||
    isSigningIn ||
    isAutoInit2FA ||
    isPendingAuto2FA ||
    isRedirecting ||
    isFullyVerifiedRedirecting;

  const overlayMessage = isRedirecting || isFullyVerifiedRedirecting
    ? "Signing into Prospect+..."
    : isSubmittingSignIn || isSigningIn
    ? "Verifying credentials & security..."
    : isAutoInit2FA || isPendingAuto2FA
    ? "Preparing 2FA verification..."
    : "Authenticating...";

  const overlaySublabel = isRedirecting || isFullyVerifiedRedirecting
    ? "Security check passed — opening your workspace"
    : isSubmittingSignIn || isSigningIn
    ? "Checking account security & preparing your 6-digit verification challenge"
    : "Initializing your two-factor security step";

  const overlaySteps = isRedirecting || isFullyVerifiedRedirecting
    ? [
        "Credentials & 2FA verified",
        "Loading role permissions & franchisee profile",
        "Opening Prospect+ workspace",
      ]
    : [
        "Verifying account credentials",
        "Checking 2FA security requirements",
        "Preparing 6-digit verification step",
      ];

  const activeAccountEmail = email || user?.email || '';

  return (
    <>
    {showFullScreenOverlay && (
      <FullScreenLoader
        mode="fullscreen"
        message={overlayMessage}
        sublabel={overlaySublabel}
        steps={overlaySteps}
      />
    )}
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#d0dfcd] dark:bg-slate-950 font-sans">
      
      {/* LEFT COLUMN: BRAND HERO & PLATFORM SHOWCASE (Desktop) */}
      <div className="relative hidden lg:flex lg:w-1/2 xl:w-7/12 flex-col justify-between p-12 xl:p-16 bg-gradient-to-br from-[#052837] via-[#095C7B] to-[#042633] text-white overflow-hidden select-none">
        
        {/* Ambient Glow */}
        <div className="absolute top-0 right-0 -mr-24 -mt-24 w-96 h-96 rounded-full bg-[#EAF044]/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-24 -mb-24 w-96 h-96 rounded-full bg-cyan-400/10 blur-3xl pointer-events-none" />
        
        {/* Brand Header */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="logo-text text-2xl sm:text-3xl text-white tracking-tight whitespace-nowrap">
              <span>prospect<span className="logo-plus">.plus</span></span>
            </div>
            <span className="px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase bg-white/10 rounded-full text-white/90 border border-white/20">
              CRM & Operations
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-white/80 bg-white/10 px-3 py-1 rounded-full border border-white/15">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>Role-based access</span>
          </div>
        </div>

        {/* Hero Narrative */}
        <div className="relative z-10 my-auto py-8 max-w-xl">
          <div className="inline-flex items-center px-3.5 py-1 rounded-full bg-white/10 border border-[#EAF044]/40 text-[#EAF044] text-[11px] font-bold uppercase tracking-wider mb-5">
            MAILPLUS PTY LTD · INTERNAL PLATFORM
          </div>
          <h1 className="text-3xl xl:text-5xl font-extrabold tracking-tight text-white leading-tight mb-4">
            Find, win and keep customers in your area.
          </h1>
          <p className="text-sm xl:text-base text-white/80 leading-relaxed mb-8">
            One place for MailPlus franchisees and Head Office to manage leads, sales and customers.
          </p>

          {/* Four Value Pillars */}
          <div className="space-y-3.5">
            {/* Card 1: For Franchisees */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-9 w-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">For Franchisees</h4>
                <p className="text-xs text-white/75 mt-0.5 leading-relaxed">Your sales activity, all in one place. View leads you add, leads from social media and the website, and leads generated by Head Office, with new leads added every month. Track how our Account Managers and Outbound team are actioning your leads.</p>
              </div>
            </div>

            {/* Card 2: For Head Office */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-9 w-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">For Head Office</h4>
                <p className="text-xs text-white/75 mt-0.5 leading-relaxed">Manage sales, marketing, customer profiles, scan reports, retention and service changes through one connected platform.</p>
              </div>
            </div>

            {/* Card 3: Dashboards and Reports */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-9 w-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <BarChart2 className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-white">Dashboards and Reports</h4>
                <p className="text-xs text-white/75 mt-0.5 leading-relaxed">Clear, live views of leads, sales and customer activity.</p>
              </div>
            </div>

            {/* Card 4: Franchisee Invoicing */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-dashed border-white/25">
              <div className="h-9 w-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-semibold text-white">Franchisee Invoicing</h4>
                  <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#EAF044] text-[#052837] rounded-full">
                    COMING SOON
                  </span>
                </div>
                <p className="text-xs text-white/75 mt-0.5 leading-relaxed">Create and manage customer invoices in ProspectPlus. For now, keep invoicing in NetSuite.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer info */}
        <div className="relative z-10 flex items-center justify-between text-xs text-white/60 pt-4 border-t border-white/15">
          <span>&copy; {new Date().getFullYear()} MailPlus Pty. Ltd. All rights reserved.</span>
          <span className="flex items-center gap-1.5 font-medium text-white/80">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
            System Online · Encrypted Session
          </span>
        </div>
      </div>

      {/* RIGHT COLUMN: AUTHENTICATION FORM & 2FA */}
      <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
        
        {/* Mobile Header Banner */}
        <div className="lg:hidden -mx-6 sm:-mx-10 -mt-6 sm:-mt-10 px-5 py-4 bg-gradient-to-r from-[#052837] via-[#095C7B] to-[#042633] text-white flex items-center justify-between border-b border-white/10 mb-5 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="logo-text text-2xl text-white tracking-tight whitespace-nowrap">
              <span>prospect<span className="logo-plus">.plus</span></span>
            </div>
            <span className="px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase bg-white/10 rounded-full text-white/90 border border-white/20">
              CRM
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsExploreOpen(true)}
            className="flex items-center gap-1.5 text-xs text-[#EAF044] font-semibold bg-white/10 hover:bg-white/15 px-3 py-1.5 rounded-full border border-white/20 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Explore</span>
          </button>
        </div>

        {/* Main Content Area */}
        <div className="w-full max-w-md mx-auto my-auto py-2 sm:py-6">
          {is2FAModalOpen ? (
            /* 2FA Challenge Container */
            <Card className={`w-full ${mfaStage === 'select_method' ? 'max-w-xl' : mfaStage === 'totp_setup' ? 'max-w-lg' : 'max-w-md'} bg-white dark:bg-slate-900 shadow-xl border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200`}>
              {/* 2-Step Authentication Progress Header */}
              <div className="bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 px-5 py-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>1. Credentials Verified</span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="inline-flex items-center gap-1.5 text-[#095c7b] dark:text-sky-400 font-bold">
                    <span className="h-4 w-4 rounded-full bg-[#095c7b] text-white text-[10px] flex items-center justify-center">2</span>
                    <span>Security Code</span>
                  </span>
                </div>
                {activeAccountEmail && (
                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg py-1 px-2.5 truncate">
                    <Mail className="h-3 w-3 text-[#095c7b] shrink-0" aria-hidden="true" />
                    <span className="truncate font-medium">{activeAccountEmail}</span>
                  </div>
                )}
              </div>

              {mfaError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="mx-6 mt-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 p-3 text-xs text-red-800 dark:text-red-300 flex items-start gap-2.5"
                >
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-relaxed font-medium">{mfaError}</span>
                </div>
              )}
          
          {/* STAGE 0: METHOD SELECTION */}
          {mfaStage === 'select_method' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <ShieldCheck className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Two-Factor Authentication
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  Please select your preferred 2FA method to complete sign in.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Option A: SMS */}
                <div 
                  onClick={mfaHasMobile ? handleSelectSms : () => {
                    toast({
                      variant: 'destructive',
                      title: 'SMS 2FA Unavailable',
                      description: 'No mobile number is registered for your account. Please use Google Authenticator, or contact an administrator to register your mobile.',
                    });
                  }}
                  className={`group relative border-2 rounded-xl p-4 transition-all ${
                    mfaHasMobile 
                      ? 'border-slate-200 dark:border-slate-800 hover:border-[#095c7b] dark:hover:border-[#095c7b] cursor-pointer hover:shadow-md bg-card' 
                      : 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50 dark:bg-slate-900/40 opacity-60 cursor-not-allowed border-dashed'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-transform ${
                      mfaHasMobile ? 'bg-blue-50 text-[#095c7b] group-hover:scale-105' : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                    }`}>
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <h3 className={`font-bold text-sm ${mfaHasMobile ? 'text-foreground group-hover:text-[#095c7b]' : 'text-slate-500 dark:text-slate-400'}`}>
                          SMS Text Message
                        </h3>
                        {mfaHasMobile ? (
                          <Badge variant="outline" className="text-[10px] font-semibold">Recommended</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] font-semibold text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-950/40">
                            No Mobile Registered
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {mfaHasMobile 
                          ? 'Receive a 6-digit one-time code on your mobile phone.' 
                          : 'SMS 2FA cannot be used without a registered mobile number. Please choose Google Authenticator.'}
                      </p>
                      
                      {/* Steps Checklist */}
                      {mfaHasMobile && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                          <div className="flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">1</span>
                            <span>Confirm your mobile number ending in <strong>...{mfaLastDigits || '4567'}</strong></span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">2</span>
                            <span>Receive a 6-digit security code via SMS</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">3</span>
                            <span>Enter code to authenticate and sign in</span>
                          </div>
                        </div>
                      )}
                    </div>
                    {mfaHasMobile && (
                      <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#095c7b] group-hover:translate-x-0.5 transition-all shrink-0 self-center" />
                    )}
                  </div>
                </div>

                {/* Option B: Google Authenticator */}
                <div 
                  onClick={handleSelectTotp}
                  className="group relative border-2 border-slate-200 dark:border-slate-800 hover:border-[#095c7b] dark:hover:border-[#095c7b] rounded-xl p-4 cursor-pointer transition-all hover:shadow-md bg-card"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-foreground group-hover:text-[#095c7b] transition-colors">
                          Google Authenticator (TOTP)
                        </h3>
                        <Badge variant="outline" className="text-[10px] font-semibold text-emerald-700 border-emerald-300">App-Based</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Generate dynamic 6-digit codes without relying on mobile network reception.
                      </p>

                      {/* Steps Checklist */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">1</span>
                          <span>Open Google Authenticator on your mobile device</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">2</span>
                          <span>Scan QR code (first time) or locate current code</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-[10px] font-bold">3</span>
                          <span>Enter code to authenticate and sign in</span>
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#095c7b] group-hover:translate-x-0.5 transition-all shrink-0 self-center" />
                  </div>
                </div>

                <div className="pt-2 text-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={handleCancel2FA}
                  >
                    <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Sign In
                  </Button>
                </div>
              </CardContent>
            </>
          )}

          {/* STAGE 1A: CONFIRM MOBILE NUMBER */}
          {mfaStage === 'confirm_mobile' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <Smartphone className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Confirm Registered Mobile
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  Confirm your phone number before dispatching the 6-digit SMS verification code.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Masked Hint Badge */}
                <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg p-3 text-xs flex items-start gap-2.5">
                  <Info className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                      Registered Number on File
                    </span>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Please enter your mobile number ending in <strong className="text-[#095c7b] dark:text-blue-400 font-mono text-sm">...{mfaLastDigits || '4567'}</strong> (or {mfaMaskedMobile || '•••• ••• •••'}).
                    </p>
                  </div>
                </div>

                <form onSubmit={handleConfirmMobileSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="confirm-mobile" className="text-xs font-semibold text-foreground block">
                      Enter Full Mobile Number
                    </Label>
                    <Input
                      id="confirm-mobile"
                      type="tel"
                      placeholder="e.g. 0412 345 678, +61 412 345 678, or 61412345678"
                      autoFocus
                      required
                      value={mfaInputMobile}
                      onChange={(e) => {
                        setMfaInputMobile(e.target.value);
                        if (mfaError) setMfaError(null);
                      }}
                      className="h-11 font-mono text-sm bg-background"
                      disabled={isConfirmingMobile}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      You can enter your number starting with <strong>04</strong>, <strong>+61</strong>, or <strong>61</strong>.
                    </p>
                  </div>

                  {isFranchiseeMfa && (
                    <div className="flex items-center justify-between text-xs pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="p-0 h-auto text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={() => {
                          setMfaError(null);
                          setMfaStage('select_method');
                        }}
                        disabled={isConfirmingMobile}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Choose different method
                      </Button>
                    </div>
                  )}

                  <Button 
                    type="submit" 
                    className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white h-11 font-semibold shadow-sm rounded-xl" 
                    disabled={isConfirmingMobile || !mfaInputMobile.trim()}
                  >
                    {isConfirmingMobile ? (
                      <>
                        <Loader className="mr-2 h-4 w-4" /> Verifying Mobile...
                      </>
                    ) : (
                      <>
                        Verify Mobile & Send Code <ArrowRight className="ml-1.5 h-4 w-4" />
                      </>
                    )}
                  </Button>
                </form>
              </CardContent>
            </>
          )}

          {/* STAGE 1B: ENTER 6-DIGIT SMS CODE */}
          {mfaStage === 'verify_sms' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <Smartphone className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Enter 6-Digit SMS Code
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  We sent a 6-digit verification code to <strong className="text-foreground">{mfaMaskedMobile || 'your mobile'}</strong>.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5">
                <form onSubmit={handleVerify2FASubmit} className="space-y-5">
                  <div className="space-y-2.5">
                    <Label htmlFor="otp" className="text-center block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      6-Digit Verification Code
                    </Label>
                    <SixDigitOtpInput
                      id="otp"
                      value={mfaOtpCode}
                      onChange={(val) => {
                        setMfaOtpCode(val);
                        if (mfaError) setMfaError(null);
                      }}
                      onComplete={(val) => submit2FACode(val)}
                      disabled={isVerifying2FA}
                    />
                    <p className="text-[11px] text-center text-muted-foreground">
                      Tip: You can type or paste the full 6-digit code directly.
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs px-1">
                    {isFranchiseeMfa && !hasSavedMfaMethod ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={() => {
                          setMfaError(null);
                          setMfaStage('confirm_mobile');
                        }}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Change Mobile
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={handleCancel2FA}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs text-primary font-semibold"
                      onClick={handleResend2FA}
                      disabled={resendCooldown > 0 || isResending2FA || isVerifying2FA}
                    >
                      {isResending2FA ? (
                        <span className="flex items-center gap-1"><RefreshCw className="h-3 w-3 animate-spin" /> Sending...</span>
                      ) : resendCooldown > 0 ? (
                        `Resend in ${resendCooldown}s`
                      ) : (
                        "Resend SMS Code"
                      )}
                    </Button>
                  </div>

                  <Button 
                    type="submit" 
                    className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white h-11 font-semibold shadow-sm rounded-xl" 
                    disabled={isVerifying2FA || mfaOtpCode.length !== 6}
                  >
                    {isVerifying2FA ? <Loader className="mr-2 h-4 w-4" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                    {isVerifying2FA ? 'Verifying Code...' : 'Verify & Continue'}
                  </Button>
                </form>
              </CardContent>
            </>
          )}

          {/* STAGE 1C: ENTER 6-DIGIT EMAIL CODE */}
          {mfaStage === 'verify_email' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <Mail className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Enter 6-Digit Email Code
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  We sent a 6-digit verification code to <strong className="text-foreground">{mfaMaskedEmail || 'your email address'}</strong>.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5">
                <form onSubmit={handleVerify2FASubmit} className="space-y-5">
                  <div className="space-y-2.5">
                    <Label htmlFor="otp-email" className="text-center block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      6-Digit Verification Code
                    </Label>
                    <SixDigitOtpInput
                      id="otp-email"
                      value={mfaOtpCode}
                      onChange={(val) => {
                        setMfaOtpCode(val);
                        if (mfaError) setMfaError(null);
                      }}
                      onComplete={(val) => submit2FACode(val)}
                      disabled={isVerifying2FA}
                    />
                    <p className="text-[11px] text-center text-muted-foreground">
                      Tip: You can type or paste the full 6-digit code directly. Check your spam folder if not received.
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs px-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                      onClick={handleCancel2FA}
                      disabled={isVerifying2FA}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                    </Button>

                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs text-primary font-semibold"
                      onClick={handleResend2FA}
                      disabled={resendCooldown > 0 || isResending2FA || isVerifying2FA}
                    >
                      {isResending2FA ? (
                        <span className="flex items-center gap-1"><RefreshCw className="h-3 w-3 animate-spin" /> Sending...</span>
                      ) : resendCooldown > 0 ? (
                        `Resend in ${resendCooldown}s`
                      ) : (
                        "Resend Email Code"
                      )}
                    </Button>
                  </div>

                  <Button 
                    type="submit" 
                    className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white h-11 font-semibold shadow-sm rounded-xl" 
                    disabled={isVerifying2FA || mfaOtpCode.length !== 6}
                  >
                    {isVerifying2FA ? <Loader className="mr-2 h-4 w-4" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                    {isVerifying2FA ? 'Verifying Code...' : 'Verify & Continue'}
                  </Button>
                </form>
              </CardContent>
            </>
          )}

          {/* STAGE 2A: GOOGLE AUTHENTICATOR SETUP */}
          {mfaStage === 'totp_setup' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <KeyRound className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Set Up Google Authenticator
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  Scan the QR code below using Google Authenticator on your mobile device to complete setup.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {mfaQrDataUrl && (
                  <div className="flex flex-col items-center justify-center p-3 bg-white rounded-xl border border-slate-200 shadow-inner w-fit mx-auto">
                    <img 
                      src={mfaQrDataUrl} 
                      alt="TOTP QR Code" 
                      className="w-44 h-44 rounded"
                    />
                    <p className="text-[11px] text-slate-500 mt-1 font-medium">Scan with Google Authenticator</p>
                  </div>
                )}

                {mfaSecret && (
                  <div className="bg-muted/60 p-2.5 rounded-lg border border-border text-center space-y-1">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                      Can't scan? Enter key manually:
                    </p>
                    <code className="text-xs font-mono font-bold text-primary tracking-widest select-all block bg-background py-1 px-2 rounded border border-border">
                      {mfaSecret}
                    </code>
                  </div>
                )}

                <form onSubmit={handleVerify2FASubmit} className="space-y-4">
                  <div className="space-y-2.5">
                    <Label htmlFor="totp-setup-code" className="text-center block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Enter 6-Digit Code to Confirm Setup
                    </Label>
                    <SixDigitOtpInput
                      id="totp-setup-code"
                      value={mfaOtpCode}
                      onChange={(val) => {
                        setMfaOtpCode(val);
                        if (mfaError) setMfaError(null);
                      }}
                      onComplete={(val) => submit2FACode(val)}
                      disabled={isVerifying2FA}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs px-1">
                    {isFranchiseeMfa && !hasSavedMfaMethod ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={() => {
                          setMfaError(null);
                          setMfaStage('select_method');
                        }}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Choose different method
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={handleCancel2FA}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                      </Button>
                    )}
                  </div>

                  <Button 
                    type="submit" 
                    className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white h-11 font-semibold shadow-sm rounded-xl" 
                    disabled={isVerifying2FA || mfaOtpCode.length !== 6}
                  >
                    {isVerifying2FA ? <Loader className="mr-2 h-4 w-4" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                    {isVerifying2FA ? 'Confirming Setup...' : 'Confirm Setup & Sign In'}
                  </Button>
                </form>
              </CardContent>
            </>
          )}

          {/* STAGE 2B: GOOGLE AUTHENTICATOR CODE ENTRY */}
          {mfaStage === 'totp' && (
            <>
              <CardHeader className="text-center pb-3">
                <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-2">
                  <KeyRound className="w-6 h-6 text-[#095c7b]" />
                </div>
                <CardTitle className="text-xl font-bold text-foreground">
                  Enter Authenticator Code
                </CardTitle>
                <CardDescription className="text-xs max-w-sm mx-auto">
                  Open Google Authenticator on your phone and enter the current 6-digit verification code.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5">
                <form onSubmit={handleVerify2FASubmit} className="space-y-5">
                  <div className="space-y-2.5">
                    <Label htmlFor="totp-code" className="text-center block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      6-Digit Authenticator Code
                    </Label>
                    <SixDigitOtpInput
                      id="totp-code"
                      value={mfaOtpCode}
                      onChange={(val) => {
                        setMfaOtpCode(val);
                        if (mfaError) setMfaError(null);
                      }}
                      onComplete={(val) => submit2FACode(val)}
                      disabled={isVerifying2FA}
                    />
                    <p className="text-[11px] text-center text-muted-foreground">
                      Tip: You can type or paste the 6-digit code directly.
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs px-1">
                    {isFranchiseeMfa && !hasSavedMfaMethod ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={() => {
                          setMfaError(null);
                          setMfaStage('select_method');
                        }}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Choose different method
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto p-0 text-muted-foreground hover:text-foreground flex items-center gap-1"
                        onClick={handleCancel2FA}
                        disabled={isVerifying2FA}
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                      </Button>
                    )}
                  </div>

                  <Button 
                    type="submit" 
                    className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white h-11 font-semibold shadow-sm rounded-xl" 
                    disabled={isVerifying2FA || mfaOtpCode.length !== 6}
                  >
                    {isVerifying2FA ? <Loader className="mr-2 h-4 w-4" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                    {isVerifying2FA ? 'Verifying Code...' : 'Verify & Continue'}
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>
      ) : (
        /* STANDARD SIGN IN CARD */
        <div className="space-y-5 animate-in fade-in duration-300">
          {/* Option 2: Mobile Platform Tour Trigger Banner */}
          <div className="lg:hidden">
            <button
              type="button"
              onClick={() => setIsExploreOpen(true)}
              className="w-full group flex items-center justify-between p-4 rounded-2xl bg-gradient-to-r from-[#052837] via-[#095C7B] to-[#042633] text-white shadow-sm hover:shadow-md transition-all border border-white/10 active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0 text-[#EAF044]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="text-left min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white leading-snug">
                      Explore ProspectPlus Platform
                    </span>
                    <span className="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider bg-[#EAF044] text-[#052837] rounded-md shrink-0">
                      Features
                    </span>
                  </div>
                  <p className="text-[11px] text-white/75 mt-1 truncate">Tap to view franchisee tools &amp; value pillars</p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-xs font-semibold text-[#EAF044] group-hover:translate-x-0.5 transition-transform shrink-0 ml-2">
                <span>View</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </div>
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/90 dark:bg-sky-950/50 border border-[#095c7b]/25 dark:border-sky-800 text-[#095c7b] dark:text-sky-300 text-xs font-semibold shadow-sm">
              <ShieldCheck className="h-3.5 w-3.5 text-[#095c7b]" /> Single Sign-On &amp; 2FA Protected
            </div>
            <h2 className="text-[26px] sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              Sign in to your account
            </h2>
            <p className="text-[13px] sm:text-sm text-slate-700 dark:text-slate-400 leading-relaxed">
              Enter your credentials to access your pipeline and lead workspace.
            </p>
          </div>

          {isVerifiedFromQuery && (
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5 animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">Email Verified!</strong>
                Please enter your credentials to sign in.
              </div>
            </div>
          )}

          {signInError && (
            <div
              role="alert"
              aria-live="assertive"
              className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl p-3.5 text-xs text-red-800 dark:text-red-300 flex items-start gap-2.5 animate-in fade-in"
            >
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong className="block font-semibold">Unable to Sign In</strong>
                <span className="leading-relaxed">{signInError}</span>
              </div>
            </div>
          )}

          <Card className="border border-slate-200/90 dark:border-slate-800 shadow-lg bg-white dark:bg-slate-900 rounded-2xl overflow-hidden">
            <CardContent className="p-6">
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Work Email
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      placeholder="name@mailplus.com.au"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (signInError) setSignInError(null);
                      }}
                      disabled={isSigningIn || isSubmittingSignIn}
                      className="pl-10 h-11 rounded-xl bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-sm focus-visible:ring-[#095c7b]"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                      Password
                    </Label>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="px-0 h-auto text-xs text-[#095c7b] hover:text-[#07465e] font-semibold"
                      onClick={() => {
                        setResetEmail(email);
                        setIsResetDialogOpen(true);
                      }}
                      tabIndex={-1}
                    >
                      Forgot Password?
                    </Button>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (signInError) setSignInError(null);
                      }}
                      disabled={isSigningIn || isSubmittingSignIn}
                      className="pl-10 pr-10 h-11 rounded-xl bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-sm focus-visible:ring-[#095c7b]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full h-11 bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold shadow-sm hover:shadow-md transition-all rounded-xl mt-2"
                  disabled={isSigningIn || isSubmittingSignIn}
                >
                  {isSigningIn || isSubmittingSignIn ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {isSigningIn || isSubmittingSignIn ? 'Verifying Credentials...' : 'Sign In to Prospect+'}
                </Button>
              </form>
            </CardContent>

            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 text-xs text-center text-slate-500 leading-relaxed">
              By signing in, you agree to our{" "}
              <Link href="/terms" className="underline text-[#095c7b] font-semibold hover:text-[#07465e]">
                Terms &amp; Conditions
              </Link>{" "}
              and{" "}
              <Link href="/privacy-policy" className="underline text-[#095c7b] font-semibold hover:text-[#07465e]">
                Privacy Policy
              </Link>
              .
            </div>
          </Card>

          {/* Support Contact */}
          <div className="text-center text-xs text-slate-500 leading-relaxed pt-1">
            Need access or experiencing issues? Contact{" "}
            <Link href="mailto:ankith.ravindran@mailplus.com.au" className="underline text-[#095c7b] font-semibold hover:text-[#07465e]">
              Ankith Ravindran
            </Link>{" "}
            or{" "}
            <Link href="mailto:operations@mailplus.com.au" className="underline text-[#095c7b] font-semibold hover:text-[#07465e]">
              Operations
            </Link>
            .
          </div>
        </div>
      )}
      </div>

      {/* Right Footer */}
      <div className="hidden lg:flex items-center justify-center gap-3 text-xs text-slate-400 pt-6">
        <span>Prospect+ &middot; Powered by MailPlus Pty. Ltd</span>
        <span>&middot;</span>
        <Link href="/privacy-policy" className="hover:text-[#095c7b] underline transition-colors">
          Privacy Policy
        </Link>
        <span>&middot;</span>
        <Link href="/terms" className="hover:text-[#095c7b] underline transition-colors">
          Terms &amp; Conditions
        </Link>
      </div>
    </div>
  </div>

    {/* Option 2: Mobile Slide-Up Platform Tour Drawer */}
    <Sheet open={isExploreOpen} onOpenChange={setIsExploreOpen}>
      <SheetContent 
        side="bottom" 
        className="h-[88vh] max-h-[90vh] rounded-t-3xl bg-gradient-to-br from-[#052837] via-[#095C7B] to-[#042633] text-white border-t border-white/20 p-0 overflow-hidden flex flex-col z-[100]"
      >
        {/* Radix UI Accessibility Requirement: Screen Reader Accessible Title & Description */}
        <SheetHeader className="sr-only">
          <SheetTitle>ProspectPlus Platform &amp; Features</SheetTitle>
          <SheetDescription>Explore MailPlus internal CRM and franchisee tools.</SheetDescription>
        </SheetHeader>

        {/* Top Drag Bar & Header */}
        <div className="pt-3 pb-3 px-6 flex flex-col items-center border-b border-white/10 shrink-0">
          <div className="w-12 h-1.5 rounded-full bg-white/25 mb-3" />
          <div className="w-full flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="logo-text text-xl text-white tracking-tight whitespace-nowrap">
                <span>prospect<span className="logo-plus">.plus</span></span>
              </div>
              <span className="px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase bg-white/10 rounded-full text-white/90 border border-white/20">
                CRM
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-white/80 bg-white/10 px-2.5 py-1 rounded-full border border-white/15">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Role-based access</span>
            </div>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* Eyebrow & Headline */}
          <div>
            <div className="inline-flex items-center px-3 py-0.5 rounded-full bg-white/10 border border-[#EAF044]/40 text-[#EAF044] text-[10px] font-bold uppercase tracking-wider mb-2.5">
              MAILPLUS PTY LTD · INTERNAL PLATFORM
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight text-white leading-tight mb-2">
              Find, win and keep customers in your area.
            </h2>
            <p className="text-xs text-white/80 leading-relaxed">
              One place for MailPlus franchisees and Head Office to manage leads, sales and customers.
            </p>
          </div>

          {/* 4 Feature Cards */}
          <div className="space-y-3">
            {/* Card 1: For Franchisees */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <MapPin className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-white">For Franchisees</h4>
                <p className="text-[11px] text-white/75 mt-0.5 leading-relaxed">
                  Your sales activity, all in one place. View leads you add, leads from social media and the website, and leads generated by Head Office, with new leads added every month. Track how our Account Managers and Outbound team are actioning your leads.
                </p>
              </div>
            </div>

            {/* Card 2: For Head Office */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-white">For Head Office</h4>
                <p className="text-[11px] text-white/75 mt-0.5 leading-relaxed">
                  Manage sales, marketing, customer profiles, scan reports, retention and service changes through one connected platform.
                </p>
              </div>
            </div>

            {/* Card 3: Dashboards and Reports */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15">
              <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <BarChart2 className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-white">Dashboards and Reports</h4>
                <p className="text-[11px] text-white/75 mt-0.5 leading-relaxed">
                  Clear, live views of leads, sales and customer activity.
                </p>
              </div>
            </div>

            {/* Card 4: Franchisee Invoicing */}
            <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-white/10 backdrop-blur-md border border-dashed border-white/25">
              <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-white/90">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h4 className="text-xs font-semibold text-white">Franchisee Invoicing</h4>
                  <span className="px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider bg-[#EAF044] text-[#052837] rounded-full">
                    COMING SOON
                  </span>
                </div>
                <p className="text-[11px] text-white/75 mt-0.5 leading-relaxed">
                  Create and manage customer invoices in ProspectPlus. For now, keep invoicing in NetSuite.
                </p>
              </div>
            </div>
          </div>

          {/* Drawer Footer */}
          <div className="pt-4 border-t border-white/15 text-[11px] text-white/60 flex items-center justify-between">
            <span>&copy; {new Date().getFullYear()} MailPlus Pty. Ltd.</span>
            <span className="flex items-center gap-1.5 font-medium text-white/80">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              System Online · Encrypted Session
            </span>
          </div>

          {/* Close Button */}
          <Button
            type="button"
            onClick={() => setIsExploreOpen(false)}
            className="w-full h-11 bg-white hover:bg-slate-100 text-[#052837] font-bold rounded-xl shadow-md transition-all mt-4"
          >
            Return to Sign In
          </Button>
        </div>
      </SheetContent>
    </Sheet>

    {/* Password Reset Modal */}
    <Dialog open={isResetDialogOpen} onOpenChange={setIsResetDialogOpen}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Reset Password</DialogTitle>
                <DialogDescription>
                    Enter your email address below and we'll send you a link to reset your password.
                </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
                <div className="space-y-2">
                    <Label htmlFor="reset-email">Email</Label>
                    <Input
                        id="reset-email"
                        type="email"
                        placeholder="name@mailplus.com.au"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        disabled={isSendingReset}
                    />
                </div>
            </div>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline" disabled={isSendingReset}>
                        Cancel
                    </Button>
                </DialogClose>
                <Button onClick={handlePasswordReset} disabled={isSendingReset} className="bg-[#095c7b] hover:bg-[#07465e] text-white">
                    {isSendingReset ? <Loader/> : "Send Reset Link"}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
    </>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<FullScreenLoader mode="fullscreen" message="Loading sign in..." />}>
      <SignInContent />
    </Suspense>
  );
}
