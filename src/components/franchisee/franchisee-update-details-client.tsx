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
  ExternalLink,
  Lock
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

  // User form details
  const [uid, setUid] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [franchisee, setFranchisee] = useState<string>('');
  const [franchiseeId, setFranchiseeId] = useState<string>('');
  const [franchiseeRole, setFranchiseeRole] = useState<string>('Owner');

  const [mobileNumber, setMobileNumber] = useState<string>('');
  const [personalEmail, setPersonalEmail] = useState<string>('');
  const [twoFactorMethod, setTwoFactorMethod] = useState<'sms' | 'totp'>('sms');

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
            setMobileNumber(data.user.mobileNumber || data.user.rawMobile || '');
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
        setTokenError('No verification token was provided. Please use the secure link sent to your email.');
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
    const formatted = formatAustralianMobileDisplay(mobileNumber);
    return { isValid: true, message: `Formatted as: ${formatted}` };
  }, [mobileNumber]);

  // Handle Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!mobileValidation.isValid) {
      toast({
        variant: 'destructive',
        title: 'Valid Mobile Required',
        description: 'Please enter a valid Australian mobile number to receive 2FA codes.',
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
          title: 'Details Updated Successfully',
          description: 'Your mobile number and personal email have been confirmed.',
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

  // Error State (e.g. Expired Token)
  if (tokenError) {
    return (
      <div className="flex items-center justify-center min-h-[75vh] p-4">
        <Card className="max-w-md w-full shadow-lg border-slate-200">
          <CardHeader className="text-center pb-2">
            <div className="w-12 h-12 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center mx-auto mb-2">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl font-bold text-foreground">Link Invalid or Expired</CardTitle>
            <CardDescription className="text-xs">
              {tokenError}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-2 text-center text-xs text-muted-foreground">
            <p>
              Security links expire after 14 days or after single-use confirmation to protect your franchise account.
            </p>
            <p>
              If you need a new link or assistance, please contact the MailPlus IT Support Team:
              <strong className="block text-foreground mt-1">mailplusit@mailplus.com.au</strong>
            </p>
          </CardContent>
          <CardFooter className="flex justify-center pt-2">
            <Button variant="outline" size="sm" onClick={() => router.push('/signin')}>
              Go to Sign In
            </Button>
          </CardFooter>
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
              Your franchise profile and 2FA credentials have been securely updated.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-2 text-xs">
            <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Registered Mobile:</span>
                <span className="font-mono font-bold text-[#095c7b]">{formatAustralianMobileDisplay(mobileNumber)}</span>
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
              When logging into Prospect+, verification codes will now be sent to this confirmed mobile number.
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
      <div className="text-center space-y-1 pb-2">
        <div className="logo-text !text-[var(--ink)] !text-2xl">
          PROSPECT<span className="logo-plus">.plus</span>
        </div>
        <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
          Franchisee Contact & 2FA Details
        </h1>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Please review and confirm your mobile number and backup personal email to ensure secure two-factor authentication access.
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
              These details are tied to your franchisee user profile and drive login authentication.
            </CardDescription>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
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

            {/* Field 2: Registered Mobile Number */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="mobile" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5 text-[#095c7b]" />
                  Registered Mobile Number *
                </Label>
                {mobileValidation.isValid ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] font-semibold">
                    Valid Australian Mobile
                  </Badge>
                ) : mobileNumber.trim() ? (
                  <Badge variant="destructive" className="text-[10px]">
                    Invalid Format
                  </Badge>
                ) : null}
              </div>
              <Input
                id="mobile"
                type="tel"
                placeholder="e.g. 0412 345 678, +61 412 345 678, or 61412345678"
                required
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                className="font-mono text-sm h-11 bg-background"
                disabled={saving}
              />
              <p className="text-[11px] text-muted-foreground">
                This number is used to deliver <strong>SMS verification codes</strong>. Accepts standard <strong>04XX</strong>, <strong>+61</strong>, or <strong>61</strong> format.
              </p>
              {mobileValidation.isValid && (
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {mobileValidation.message}
                </p>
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
              Saving will immediately update your 2FA profile for <strong>Prospect+</strong>.
            </p>
            <Button
              type="submit"
              disabled={saving || !mobileValidation.isValid}
              className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold px-6 shadow-sm"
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
