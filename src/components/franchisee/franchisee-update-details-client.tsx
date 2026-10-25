'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Loader } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { 
  Building2, 
  User, 
  Smartphone, 
  Mail, 
  KeyRound, 
  ShieldCheck, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowRight,
  Send,
  Lock,
  RefreshCw,
  Check
} from 'lucide-react';
import { 
  isValidAustralianMobile, 
  normalizeAustralianMobile, 
  formatAustralianMobileDisplay 
} from '@/lib/phone-utils';

export default function FranchiseeUpdateDetailsClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const router = useRouter();
  const { user, userProfile, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  // Self-service verification link request state (for users arriving without token or with expired token)
  const [requestEmail, setRequestEmail] = useState('');
  const [isRequestingLink, setIsRequestingLink] = useState(false);
  const [requestLinkSent, setRequestLinkSent] = useState(false);

  // User form details
  const [uid, setUid] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [franchisee, setFranchisee] = useState<string>('');
  const [franchiseeId, setFranchiseeId] = useState<string>('');
  const [franchiseeRole, setFranchiseeRole] = useState<string>('Owner');

  const [mobileNumber, setMobileNumber] = useState<string>('');
  const [verifiedMobileCanonical, setVerifiedMobileCanonical] = useState<string>('');
  const [personalEmail, setPersonalEmail] = useState<string>('');
  const [twoFactorMethod, setTwoFactorMethod] = useState<'sms' | 'totp'>('sms');

  // Mobile OTP verification state
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Cooldown timer effect
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  // Load user data either via token or active auth session
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setTokenError(null);

      if (token) {
        try {
          const res = await fetch(`/api/franchisee/profile/token-details?token=${encodeURIComponent(token)}`);
          const data = await res.json();
          if (data.success && data.user) {
            setUid(data.user.uid);
            setName(data.user.name || '');
            setEmail(data.user.email || '');
            setFranchisee(data.user.franchisee || '');
            setFranchiseeId(data.user.franchiseeId || '');
            setFranchiseeRole(data.user.franchiseeRole || 'Owner');
            const initialMobile = data.user.mobileNumber || data.user.rawMobile || '';
            setMobileNumber(initialMobile);
            setPersonalEmail(data.user.personalEmail || '');
            setTwoFactorMethod(data.user.twoFactorMethod === 'totp' ? 'totp' : 'sms');
          } else {
            setTokenError(data.message || 'This contact update link is invalid or has expired.');
          }
        } catch (err: any) {
          setTokenError(err.message || 'Failed to verify contact update link.');
        } finally {
          setLoading(false);
        }
        return;
      }

      // Fallback: If no token provided, check authenticated session
      if (!authLoading && user && userProfile) {
        setUid(user.uid);
        setName(userProfile.displayName || `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim() || user.email || '');
        setEmail(user.email || userProfile.email || '');
        setFranchisee(userProfile.franchisee || (userProfile.linkedFranchisees && userProfile.linkedFranchisees[0]?.franchiseeName) || 'MailPlus Franchise');
        setFranchiseeId(userProfile.franchiseeId || userProfile.franchiseeInternalId || '');
        setFranchiseeRole(userProfile.franchiseeRole || 'Owner');
        const rawMob = userProfile.mobileNumber || userProfile.phoneNumber || '';
        setMobileNumber(formatAustralianMobileDisplay(rawMob) || rawMob);
        setPersonalEmail(userProfile.personalEmail || '');
        setTwoFactorMethod(userProfile.twoFactorMethod === 'totp' ? 'totp' : 'sms');
        setLoading(false);
        return;
      }

      if (!authLoading && !user && !token) {
        setTokenError('No verification token was provided.');
        setLoading(false);
      }
    }

    loadData();
  }, [token, authLoading, user, userProfile]);

  // Live mobile validation
  const mobileValidation = useMemo(() => {
    if (!mobileNumber.trim()) return { isValid: false, message: 'Required for SMS 2FA' };
    const valid = isValidAustralianMobile(mobileNumber);
    if (!valid) {
      return { isValid: false, message: 'Invalid Australian mobile number (must be 04XX, +61, or 61)' };
    }
    const canonical = normalizeAustralianMobile(mobileNumber);
    const formatted = formatAustralianMobileDisplay(mobileNumber);
    return { isValid: true, canonical, message: `Formatted as: ${formatted}` };
  }, [mobileNumber]);

  // Check if currently entered mobile is verified
  const isMobileVerified = useMemo(() => {
    if (!mobileValidation.isValid || !verifiedMobileCanonical) return false;
    return mobileValidation.canonical === verifiedMobileCanonical;
  }, [mobileValidation, verifiedMobileCanonical]);

  // Handle Request Link Submission (Self-service fallback)
  const handleRequestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestEmail || !requestEmail.includes('@')) {
      toast({
        variant: 'destructive',
        title: 'Valid Email Required',
        description: 'Please enter your registered MailPlus email address.',
      });
      return;
    }

    setIsRequestingLink(true);
    try {
      const res = await fetch('/api/franchisee/profile/request-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: requestEmail.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setRequestLinkSent(true);
        toast({
          title: 'Verification Link Sent',
          description: `If an account exists for ${requestEmail}, a secure link has been sent to your inbox.`,
        });
      } else {
        throw new Error(data.message || 'Failed to dispatch verification email.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Request Failed',
        description: err.message || 'Could not send verification email.',
      });
    } finally {
      setIsRequestingLink(false);
    }
  };

  // Handle Send Mobile OTP
  const handleSendMobileOtp = async () => {
    if (!mobileValidation.isValid) {
      toast({
        variant: 'destructive',
        title: 'Invalid Mobile Number',
        description: 'Please enter a valid Australian mobile number before requesting a code.',
      });
      return;
    }

    setIsSendingOtp(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!token && user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/franchisee/profile/send-mobile-otp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: token || undefined,
          uid: token ? undefined : uid,
          mobileNumber: mobileNumber.trim(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setOtpSent(true);
        setResendCooldown(60);
        setOtpCode('');
        toast({
          title: 'Verification Code Sent',
          description: data.message || 'A 6-digit SMS verification code has been dispatched.',
        });
      } else {
        throw new Error(data.message || 'Failed to send SMS code.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'SMS Delivery Failed',
        description: err.message || 'Could not deliver SMS verification code.',
      });
    } finally {
      setIsSendingOtp(false);
    }
  };

  // Handle Verify Mobile OTP
  const handleVerifyMobileOtp = async () => {
    if (!otpCode || otpCode.trim().length !== 6) {
      toast({
        variant: 'destructive',
        title: '6-Digit Code Required',
        description: 'Please enter the 6-digit verification code sent to your phone.',
      });
      return;
    }

    setIsVerifyingOtp(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!token && user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/franchisee/profile/verify-mobile-otp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: token || undefined,
          uid: token ? undefined : uid,
          mobileNumber: mobileNumber.trim(),
          code: otpCode.trim(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setVerifiedMobileCanonical(mobileValidation.canonical || '');
        setOtpSent(false);
        setOtpCode('');
        toast({
          title: 'Mobile Verified!',
          description: 'Your mobile number has been successfully verified via SMS passcode.',
        });
      } else {
        throw new Error(data.message || 'Invalid verification code.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Verification Failed',
        description: err.message || 'Invalid code entered. Please try again.',
      });
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  // Handle Final Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isMobileVerified) {
      toast({
        variant: 'destructive',
        title: 'Mobile Verification Required',
        description: 'Please verify your mobile number with a one-time passcode (OTP) before saving.',
      });
      return;
    }

    if (personalEmail.trim().toLowerCase().endsWith('@mailplus.com.au')) {
      toast({
        variant: 'destructive',
        title: 'Invalid Personal Email',
        description: 'Your personal email must be an external backup email (e.g. Gmail/Outlook), not your MailPlus work address.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/franchisee/profile/update-by-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token || undefined,
          uid: token ? undefined : uid,
          mobileNumber: mobileNumber.trim(),
          personalEmail: personalEmail.trim(),
          twoFactorMethod,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setIsSuccess(true);
        toast({
          title: 'Details Confirmed Successfully',
          description: 'Your verified mobile number and personal email have been saved.',
        });
      } else {
        throw new Error(data.message || 'Failed to update contact details.');
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err.message || 'Could not save contact details.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-3">
        <Loader className="h-8 w-8 text-[#095c7b]" />
        <p className="text-sm text-slate-500 font-medium">Verifying your secure link & loading profile...</p>
      </div>
    );
  }

  // Self-Service Fallback Screen (No Token or Expired Token)
  if (tokenError) {
    return (
      <div className="flex items-center justify-center min-h-[75vh] p-4">
        <Card className="max-w-md w-full shadow-lg border-slate-200">
          <CardHeader className="text-center pb-2">
            <div className="w-12 h-12 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto mb-2">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl font-bold text-foreground">
              {requestLinkSent ? 'Verification Link Dispatched' : 'Verification Link Required'}
            </CardTitle>
            <CardDescription className="text-xs">
              {requestLinkSent 
                ? `We have dispatched a personalized verification link to ${requestEmail}.`
                : 'To confirm your contact details without logging in, please request a secure link below.'}
            </CardDescription>
          </CardHeader>

          {requestLinkSent ? (
            <CardContent className="space-y-4 pt-2 text-center text-xs text-muted-foreground">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-left space-y-1">
                <p className="font-semibold flex items-center gap-1.5 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Check Your Inbox
                </p>
                <p className="text-[11px] leading-relaxed">
                  Open the email from <strong>MailPlus IT Support</strong> and click <strong>&quot;Review &amp; Confirm Details&quot;</strong>. The link is valid for 14 days and allows you to confirm your mobile number securely.
                </p>
              </div>
              <p className="text-[11px]">
                Did not receive the email? Check your junk/spam folder or try again in a moment.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => setRequestLinkSent(false)}
              >
                Send to a different email address
              </Button>
            </CardContent>
          ) : (
            <form onSubmit={handleRequestLink}>
              <CardContent className="space-y-4 pt-2">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 leading-relaxed">
                  Enter your official <strong>@mailplus.com.au</strong> email address. We will verify your identity by sending an encrypted, single-use access link.
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="request-email" className="text-xs font-semibold text-foreground">
                    MailPlus Work Email Address
                  </Label>
                  <Input
                    id="request-email"
                    type="email"
                    placeholder="e.g. yourname@mailplus.com.au"
                    required
                    value={requestEmail}
                    onChange={(e) => setRequestEmail(e.target.value)}
                    disabled={isRequestingLink}
                    className="text-xs h-10"
                  />
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-2 pt-2">
                <Button
                  type="submit"
                  disabled={isRequestingLink || !requestEmail.trim()}
                  className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold text-xs h-10"
                >
                  {isRequestingLink ? (
                    <>
                      <Loader className="mr-2 h-4 w-4" /> Sending Link...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-3.5 w-3.5" /> Send Secure Verification Link
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-slate-500"
                  onClick={() => router.push('/signin')}
                >
                  Go to Standard Sign In
                </Button>
              </CardFooter>
            </form>
          )}
        </Card>
      </div>
    );
  }

  // Success Confirmation State
  if (isSuccess) {
    return (
      <div className="flex items-center justify-center min-h-[75vh] p-4">
        <Card className="max-w-md w-full shadow-xl border-slate-200 animate-in fade-in zoom-in-95 duration-200">
          <CardHeader className="text-center pb-3">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto mb-2">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <CardTitle className="text-2xl font-bold text-foreground">Contact Details Confirmed!</CardTitle>
            <CardDescription className="text-xs">
              Your mobile number has been verified via SMS passcode and registered for 2FA.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-2 text-xs">
            <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Verified Mobile:</span>
                <span className="font-mono font-bold text-[#095c7b] flex items-center gap-1">
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  {formatAustralianMobileDisplay(mobileNumber)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Personal Email:</span>
                <span className="font-medium text-foreground">{personalEmail || 'Not provided'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">2FA Method:</span>
                <Badge variant="outline" className="capitalize text-xs font-semibold">
                  {twoFactorMethod === 'totp' ? 'Google Authenticator' : 'SMS Text Message'}
                </Badge>
              </div>
            </div>

            <p className="text-center text-muted-foreground pt-2">
              When SMS Two-Factor Authentication is enabled for your account, login verification codes will be sent directly to this verified mobile number.
            </p>
          </CardContent>
          <CardFooter className="flex justify-center pt-2">
            <Button className="w-full bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold" onClick={() => router.push('/signin')}>
              Proceed to Sign In <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Brand Header */}
      <div className="text-center space-y-1 pb-2 flex flex-col items-center justify-center">
        <div className="logo-text !text-[var(--ink)] !text-2xl justify-center">
          PROSPECT<span className="logo-plus">.plus</span>
        </div>
        <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
          Franchisee Contact &amp; 2FA Details
        </h1>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Please review and verify your mobile number and backup personal email to ensure secure two-factor authentication access.
        </p>
      </div>

      {/* Identity & Linkage Banner */}
      <Card className="border-slate-200 shadow-sm bg-gradient-to-r from-blue-50/50 via-slate-50 to-white dark:from-slate-900 dark:to-slate-800">
        <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#095c7b] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-foreground">{franchisee || 'My Franchise Territory'}</h3>
                {franchiseeId && (
                  <Badge variant="outline" className="text-[10px] font-mono border-slate-300">
                    ID: {franchiseeId}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
                <span>Account Holder: <strong>{name}</strong></span>
                <span>•</span>
                <span className="capitalize">{franchiseeRole}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 shrink-0 self-start sm:self-center font-medium">
            <ShieldCheck className="h-4 w-4" />
            Verified Link
          </div>
        </CardContent>
      </Card>

      {/* Main Edit Form */}
      <form onSubmit={handleSubmit}>
        <Card className="shadow-md border-slate-200">
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <User className="h-4 w-4 text-[#095c7b]" />
              Account Contact Details
            </CardTitle>
            <CardDescription className="text-xs">
              Verify your mobile number with a one-time passcode to ensure SMS 2FA delivery works on your device.
            </CardDescription>
          </CardHeader>

          <CardContent className="p-5 space-y-6">
            {/* Field 1: Work Login Email (Read Only) */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                <span>MailPlus Work Login Email</span>
                <span className="flex items-center gap-1 text-[11px] text-slate-400 font-normal">
                  <Lock className="h-3 w-3" /> Locked
                </span>
              </Label>
              <Input
                type="email"
                value={email}
                disabled
                className="bg-slate-50 dark:bg-slate-900 border-slate-200 text-slate-600 font-mono text-xs h-10"
              />
              <p className="text-[11px] text-muted-foreground">
                Your primary login email address cannot be changed through this link.
              </p>
            </div>

            {/* Field 2: Registered Mobile Number & OTP Verification */}
            <div className="space-y-3 p-4 rounded-xl border border-slate-200 bg-slate-50/50 dark:bg-slate-900/30">
              <div className="flex items-center justify-between">
                <Label htmlFor="mobile" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-[#095c7b]" />
                  Australian Mobile Number *
                </Label>
                {isMobileVerified ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] font-semibold flex items-center gap-1">
                    <Check className="h-3 w-3" /> Verified via Passcode
                  </Badge>
                ) : mobileValidation.isValid ? (
                  <Badge variant="outline" className="text-amber-700 bg-amber-50 border-amber-300 text-[10px] font-semibold">
                    Verification Required
                  </Badge>
                ) : mobileNumber.trim() ? (
                  <Badge variant="destructive" className="text-[10px]">
                    Invalid Format
                  </Badge>
                ) : null}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  id="mobile"
                  type="tel"
                  placeholder="e.g. 0412 345 678 or +61 412 345 678"
                  required
                  value={mobileNumber}
                  onChange={(e) => {
                    setMobileNumber(e.target.value);
                    // If user alters the mobile number after verifying, require re-verification
                    if (isMobileVerified) {
                      setVerifiedMobileCanonical('');
                    }
                  }}
                  className="font-mono text-sm h-11 bg-background flex-1"
                  disabled={saving || isVerifyingOtp}
                />
                <Button
                  type="button"
                  variant={isMobileVerified ? "outline" : "default"}
                  disabled={!mobileValidation.isValid || isSendingOtp || resendCooldown > 0 || saving}
                  onClick={handleSendMobileOtp}
                  className={`h-11 px-4 text-xs font-semibold whitespace-nowrap ${
                    isMobileVerified 
                      ? 'text-slate-600 border-slate-300 hover:bg-slate-100' 
                      : 'bg-[#095c7b] hover:bg-[#07465e] text-white shadow-sm'
                  }`}
                >
                  {isSendingOtp ? (
                    <>
                      <Loader className="mr-1.5 h-3.5 w-3.5" /> Sending SMS...
                    </>
                  ) : resendCooldown > 0 ? (
                    <>
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Resend in {resendCooldown}s
                    </>
                  ) : isMobileVerified ? (
                    'Re-verify Number'
                  ) : (
                    <>
                      <Send className="mr-1.5 h-3.5 w-3.5" /> Send Passcode
                    </>
                  )}
                </Button>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Enter your mobile number and click <strong>&quot;Send Passcode&quot;</strong> to receive a 6-digit text message code.
              </p>

              {/* OTP Entry Section (Appears after code is requested) */}
              {!isMobileVerified && otpSent && (
                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="otp-input" className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                      Enter 6-Digit SMS Passcode
                    </Label>
                    <span className="text-[11px] text-blue-800 font-medium">Valid for 10 minutes</span>
                  </div>

                  <div className="flex gap-2">
                    <Input
                      id="otp-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      placeholder="123456"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      className="font-mono text-center tracking-widest text-base font-bold h-10 bg-white border-blue-300 flex-1 max-w-[160px]"
                      disabled={isVerifyingOtp}
                    />
                    <Button
                      type="button"
                      disabled={otpCode.length !== 6 || isVerifyingOtp}
                      onClick={handleVerifyMobileOtp}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-10 px-4"
                    >
                      {isVerifyingOtp ? (
                        <>
                          <Loader className="mr-1.5 h-3.5 w-3.5" /> Verifying...
                        </>
                      ) : (
                        <>
                          <Check className="mr-1.5 h-3.5 w-3.5" /> Verify Code
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-[11px] text-blue-900">
                    Did not receive the SMS? Check that your phone has reception, or click &quot;Resend&quot; once the timer expires.
                  </p>
                </div>
              )}
            </div>

            {/* Field 3: Personal Email */}
            <div className="space-y-1.5">
              <Label htmlFor="personal-email" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-[#095c7b]" />
                Personal Backup Email Address
              </Label>
              <Input
                id="personal-email"
                type="email"
                placeholder="e.g. john.smith@gmail.com"
                value={personalEmail}
                onChange={(e) => setPersonalEmail(e.target.value)}
                className="text-sm h-11 bg-background"
                disabled={saving}
              />
              <p className="text-[11px] text-muted-foreground">
                Must be an external personal email (e.g. Gmail/Outlook). Used for emergency account recovery and ownership transfer notifications.
              </p>
            </div>

            {/* Field 4: Preferred 2FA Method */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-[#095c7b]" />
                Preferred 2FA Method
              </Label>
              <RadioGroup
                value={twoFactorMethod}
                onValueChange={(val: any) => {
                  if (val === 'sms' && !mobileValidation.isValid) {
                    toast({
                      variant: 'destructive',
                      title: 'Mobile Number Required',
                      description: 'Please enter a valid Australian mobile number above before selecting SMS 2FA.',
                    });
                    return;
                  }
                  setTwoFactorMethod(val);
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1"
                disabled={saving}
              >
                <div 
                  onClick={() => {
                    if (!mobileValidation.isValid) {
                      toast({
                        variant: 'destructive',
                        title: 'Mobile Number Required',
                        description: 'Please enter a valid Australian mobile number above before selecting SMS 2FA.',
                      });
                      return;
                    }
                    setTwoFactorMethod('sms');
                  }}
                  className={`border-2 rounded-xl p-3.5 transition-all ${
                    !mobileValidation.isValid 
                      ? 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50 dark:bg-slate-900/40 opacity-60 cursor-not-allowed border-dashed'
                      : twoFactorMethod === 'sms' 
                        ? 'border-[#095c7b] bg-[#095c7b]/5 cursor-pointer' 
                        : 'border-slate-200 hover:border-slate-300 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="sms" id="r-sms" disabled={!mobileValidation.isValid} />
                      <Label htmlFor="r-sms" className={`font-bold text-xs ${mobileValidation.isValid ? 'cursor-pointer' : 'cursor-not-allowed text-slate-500'}`}>
                        SMS Text Message
                      </Label>
                    </div>
                    {!mobileValidation.isValid && (
                      <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-950/40">
                        Mobile Required
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 ml-6">
                    {mobileValidation.isValid 
                      ? 'Codes delivered instantly to your confirmed mobile phone.' 
                      : 'Enter a valid Australian mobile above to enable SMS codes.'}
                  </p>
                </div>

                <div 
                  onClick={() => setTwoFactorMethod('totp')}
                  className={`border-2 rounded-xl p-3.5 cursor-pointer transition-all ${twoFactorMethod === 'totp' ? 'border-[#095c7b] bg-[#095c7b]/5' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="totp" id="r-totp" />
                    <Label htmlFor="r-totp" className="font-bold text-xs cursor-pointer">Google Authenticator</Label>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 ml-6">
                    Dynamic time-based codes via authenticator mobile app.
                  </p>
                </div>
              </RadioGroup>
            </div>
          </CardContent>

          <CardFooter className="bg-slate-50 dark:bg-slate-900/50 p-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-[11px] text-muted-foreground text-center sm:text-left">
              {isMobileVerified 
                ? 'Mobile verified. Click below to save your updated contact credentials.' 
                : 'You must verify your mobile number with a one-time passcode before saving.'}
            </p>
            <Button
              type="submit"
              disabled={saving || !isMobileVerified}
              className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold px-6 shadow-sm disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader className="mr-2 h-4 w-4" /> Saving Details...
                </>
              ) : (
                'Save & Confirm Details'
              )}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
