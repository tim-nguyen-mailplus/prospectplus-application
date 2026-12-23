'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import {
  CheckCircle2,
  Loader2,
  Star,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  UserCheck,
  Building2,
} from 'lucide-react';
import {
  SurveyQuestion,
  SurveyPage,
  SurveyAnswerValue,
  getVisibleQuestions,
} from '@/lib/survey-types';

interface PublicSurveyPayload {
  id: string;
  title: string;
  description?: string;
  targetAudience?: string;
  requiresAuth?: boolean;
  pages?: SurveyPage[];
  questions: SurveyQuestion[];
  thankYouTitle: string;
  thankYouMessage: string;
  allowAnonymous: boolean;
}

interface AuthenticatedRespondent {
  uid: string;
  name: string;
  email?: string;
  franchiseeName?: string;
}

export default function PublicSurveyPage() {
  const params = useParams<{ surveyId: string }>();
  const searchParams = useSearchParams();
  const surveyId = params?.surveyId;
  const token = searchParams?.get('t') || '';
  const { user, loading: authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [authSurveyTitle, setAuthSurveyTitle] = useState('');
  const [authenticatedUser, setAuthenticatedUser] = useState<AuthenticatedRespondent | null>(null);
  const [survey, setSurvey] = useState<PublicSurveyPayload | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [inviteCompanyName, setInviteCompanyName] = useState('');
  const [isTokenInvite, setIsTokenInvite] = useState(false);

  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [thankYou, setThankYou] = useState({
    title: 'Thank you for your feedback!',
    message: 'Your response has been recorded. We appreciate your time!',
  });

  const storageKey = surveyId ? `mp_survey_draft_${surveyId}_${token || 'anon'}` : '';

  useEffect(() => {
    if (!surveyId || authLoading) return;
    let cancelled = false;
    const loadSurvey = async () => {
      setLoading(true);
      setRequiresAuth(false);
      setErrorMessage(null);
      try {
        const headers: HeadersInit = {};
        if (user) {
          const idToken = await user.getIdToken();
          if (idToken) headers.Authorization = `Bearer ${idToken}`;
        }

        const url = token
          ? `/api/public/surveys/${surveyId}?t=${encodeURIComponent(token)}`
          : `/api/public/surveys/${surveyId}`;
        const res = await fetch(url, { headers });
        const data = await res.json();
        if (cancelled) return;

        if (res.status === 401 && data.requiresAuth) {
          setRequiresAuth(true);
          setAuthSurveyTitle(data.surveyTitle || '');
          return;
        }

        if (!res.ok || !data.success) {
          setErrorMessage(data.message || 'This survey is unavailable.');
          return;
        }

        setSurvey(data.survey);
        if (data.authenticatedUser) {
          setAuthenticatedUser(data.authenticatedUser);
        }
        setThankYou({
          title: data.survey.thankYouTitle || 'Thank you for your feedback!',
          message:
            data.survey.thankYouMessage ||
            'Your response has been recorded. We appreciate your time!',
        });

        let initialAnswers: Record<string, SurveyAnswerValue> = {};
        if (data.recipientInfo) {
          setIsTokenInvite(true);
          if (data.recipientInfo.recipientName) {
            setRecipientName(data.recipientInfo.recipientName);
          }
          if (data.recipientInfo.companyName) {
            setInviteCompanyName(data.recipientInfo.companyName);
          }
          if (data.recipientInfo.alreadyCompleted) {
            setSubmitted(true);
          }
          if (data.recipientInfo.partialAnswers) {
            initialAnswers = { ...data.recipientInfo.partialAnswers };
          }
        }

        try {
          const savedRaw = localStorage.getItem(`mp_survey_draft_${surveyId}_${token || 'anon'}`);
          if (savedRaw) {
            const parsed = JSON.parse(savedRaw);
            if (parsed && typeof parsed === 'object') {
              initialAnswers = { ...initialAnswers, ...parsed };
            }
          }
        } catch {
          // ignore localStorage errors
        }

        if (Object.keys(initialAnswers).length > 0) {
          setAnswers(initialAnswers);
        }
      } catch {
        if (!cancelled) setErrorMessage('Could not load survey. Please try again later.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadSurvey();
    return () => {
      cancelled = true;
    };
  }, [surveyId, token, user, authLoading]);

  // Auto-save partial answers locally & to server when token exists
  useEffect(() => {
    if (!survey || submitted || Object.keys(answers).length === 0) return;
    try {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(answers));
    } catch {
      // ignore
    }

    if (!token) return;
    const timer = setTimeout(async () => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        try {
          const idToken = await user.getIdToken();
          if (idToken) headers.Authorization = `Bearer ${idToken}`;
        } catch {
          // ignore
        }
      }
      fetch(`/api/public/surveys/${survey.id}/respond`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ token, answers }),
      }).catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [answers, survey, submitted, token, storageKey, user]);

  const visibleQuestions = useMemo(() => {
    if (!survey) return [];
    return getVisibleQuestions(survey.questions || [], answers);
  }, [survey, answers]);

  const pageNumbers = useMemo(() => {
    const nums = Array.from(new Set(visibleQuestions.map((q) => q.page || 1))).sort((a, b) => a - b);
    return nums.length > 0 ? nums : [1];
  }, [visibleQuestions]);

  const safePageIndex = Math.min(currentPageIndex, pageNumbers.length - 1);
  const activePageNumber = pageNumbers[safePageIndex] || 1;
  const activePageMeta = useMemo(() => {
    if (!survey?.pages || survey.pages.length === 0) return null;
    return (
      survey.pages.find((p) => p.id === `page-${activePageNumber}`) ||
      survey.pages[activePageNumber - 1] ||
      null
    );
  }, [survey, activePageNumber]);
  const pageQuestions = useMemo(
    () => visibleQuestions.filter((q) => (q.page || 1) === activePageNumber),
    [visibleQuestions, activePageNumber]
  );

  const progressPct = Math.round(((safePageIndex + 1) / pageNumbers.length) * 100);

  const setAnswer = (questionId: string, value: SurveyAnswerValue) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    if (submitError) setSubmitError(null);
  };

  const toggleCheckbox = (questionId: string, option: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[questionId]) ? (prev[questionId] as string[]) : [];
      const exists = current.includes(option);
      const next = exists ? current.filter((o) => o !== option) : [...current, option];
      return { ...prev, [questionId]: next };
    });
    if (submitError) setSubmitError(null);
  };

  const setMatrixCell = (questionId: string, row: string, col: string) => {
    setAnswers((prev) => {
      const current =
        typeof prev[questionId] === 'object' && prev[questionId] !== null && !Array.isArray(prev[questionId])
          ? { ...(prev[questionId] as Record<string, string>) }
          : {};
      current[row] = col;
      return { ...prev, [questionId]: current };
    });
    if (submitError) setSubmitError(null);
  };

  const moveRankingItem = (questionId: string, defaultOptions: string[], idx: number, dir: -1 | 1) => {
    const current = Array.isArray(answers[questionId])
      ? [...(answers[questionId] as string[])]
      : [...defaultOptions];
    const target = idx + dir;
    if (target < 0 || target >= current.length) return;
    const [item] = current.splice(idx, 1);
    current.splice(target, 0, item);
    setAnswer(questionId, current);
  };

  const validateQuestions = (qs: SurveyQuestion[]): string | null => {
    for (const q of qs) {
      if (!q.required) continue;
      const val = answers[q.id];
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && val.trim() === '') ||
        (Array.isArray(val) && val.length === 0) ||
        (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0);
      if (empty) {
        return `Please answer the required question: "${q.title}"`;
      }
    }
    return null;
  };

  const validateRespondentDetails = (): string | null => {
    if (!survey || isTokenInvite || authenticatedUser) return null;
    if (survey.allowAnonymous === false) {
      if (!recipientName.trim()) {
        return 'Please enter your name.';
      }
      if (!recipientEmail.trim() || !recipientEmail.includes('@')) {
        return 'Please enter a valid email address.';
      }
    }
    return null;
  };

  const handleNextPage = () => {
    if (safePageIndex === 0) {
      const identityErr = validateRespondentDetails();
      if (identityErr) {
        setSubmitError(identityErr);
        return;
      }
    }
    const err = validateQuestions(pageQuestions);
    if (err) {
      setSubmitError(err);
      return;
    }
    setSubmitError(null);
    setCurrentPageIndex((p) => Math.min(pageNumbers.length - 1, p + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!survey) return;

    const identityErr = validateRespondentDetails();
    if (identityErr) {
      setSubmitError(identityErr);
      return;
    }

    const err = validateQuestions(visibleQuestions);
    if (err) {
      setSubmitError(err);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }

      const res = await fetch(`/api/public/surveys/${survey.id}/respond`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: token || undefined,
          respondentName:
            !isTokenInvite && !authenticatedUser ? recipientName.trim() || undefined : undefined,
          respondentEmail:
            !isTokenInvite && !authenticatedUser ? recipientEmail.trim() || undefined : undefined,
          companyName:
            !isTokenInvite && !authenticatedUser ? companyName.trim() || undefined : undefined,
          answers,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to submit response.');
      }
      try {
        if (storageKey) localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      setThankYou({
        title: data.thankYouTitle || thankYou.title,
        message: data.thankYouMessage || thankYou.message,
      });
      setSubmitted(true);
    } catch (err: any) {
      setSubmitError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] py-8 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-[#095c7b] px-6 py-6 text-center">
            <img
              src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
              alt="MailPlus Logo"
              className="h-9 mx-auto object-contain"
            />
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 px-6 text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-[#095c7b] mb-3" />
              <p className="text-sm">Loading survey...</p>
            </div>
          ) : requiresAuth ? (
            <div className="py-14 px-6 text-center space-y-4">
              <div className="h-14 w-14 rounded-full bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center mx-auto">
                <Lock className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-semibold text-[#1A3D33]">
                  Prospect+ Sign-In Required
                </h2>
                {authSurveyTitle && (
                  <p className="text-sm font-medium text-slate-700">{authSurveyTitle}</p>
                )}
                <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                  This survey is for MailPlus Franchisees. Please sign in to your Prospect+ account
                  so we can verify your identity and record your submission.
                </p>
              </div>
              <div className="pt-2">
                <Button asChild className="bg-[#095c7b] hover:bg-[#074860] text-white">
                  <Link
                    href={`/signin?redirect=${encodeURIComponent(
                      `/survey/${surveyId}${token ? `?t=${token}` : ''}`
                    )}`}
                  >
                    Sign In to Prospect+
                  </Link>
                </Button>
              </div>
            </div>
          ) : errorMessage ? (
            <div className="py-16 px-6 text-center space-y-3">
              <AlertCircle className="h-10 w-10 text-amber-500 mx-auto" />
              <h2 className="text-xl font-semibold text-slate-800">Survey Unavailable</h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">{errorMessage}</p>
            </div>
          ) : submitted ? (
            <div className="py-16 px-6 text-center space-y-4">
              <div className="h-14 w-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h2 className="text-2xl font-semibold text-[#1A3D33]">{thankYou.title}</h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                {thankYou.message}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-7">
              <div className="border-b border-slate-100 pb-5">
                {authenticatedUser ? (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#095c7b]/10 text-[#095c7b] text-xs font-medium mb-3">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>
                      Signed in as {authenticatedUser.name}
                      {authenticatedUser.franchiseeName
                        ? ` • ${authenticatedUser.franchiseeName}`
                        : authenticatedUser.email
                          ? ` (${authenticatedUser.email})`
                          : ''}
                    </span>
                  </div>
                ) : isTokenInvite && recipientName ? (
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#095c7b]">
                      Hi {recipientName.split(' ')[0]},
                    </p>
                    {inviteCompanyName && (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                        <Building2 className="h-3 w-3" />
                        {inviteCompanyName}
                      </span>
                    )}
                  </div>
                ) : null}
                <h1 className="text-2xl sm:text-3xl font-normal tracking-[-0.02em] text-[#1A3D33]">
                  {survey?.title}
                </h1>
                {survey?.description && (
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    {survey.description}
                  </p>
                )}

                {pageNumbers.length > 1 && (
                  <div className="mt-4 space-y-1.5">
                    <div className="flex justify-between text-xs text-slate-500 font-medium">
                      <span>Page {safePageIndex + 1} of {pageNumbers.length}</span>
                      <span>{progressPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#095c7b] transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {!isTokenInvite && !authenticatedUser && safePageIndex === 0 && (
                <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Your Details
                    </p>
                    <span className="text-[11px] text-slate-500">
                      {survey?.allowAnonymous === false
                        ? 'Required to record your response'
                        : 'Optional — helps us link your feedback to your account'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-700">
                        Your Name{' '}
                        {survey?.allowAnonymous === false ? (
                          <span className="text-rose-500">*</span>
                        ) : (
                          '(optional)'
                        )}
                      </Label>
                      <Input
                        value={recipientName}
                        onChange={(e) => {
                          setRecipientName(e.target.value);
                          if (submitError) setSubmitError(null);
                        }}
                        placeholder="Jane Smith"
                        className="bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-700">
                        Your Email{' '}
                        {survey?.allowAnonymous === false ? (
                          <span className="text-rose-500">*</span>
                        ) : (
                          '(optional)'
                        )}
                      </Label>
                      <Input
                        type="email"
                        value={recipientEmail}
                        onChange={(e) => {
                          setRecipientEmail(e.target.value);
                          if (submitError) setSubmitError(null);
                        }}
                        placeholder="jane@company.com.au"
                        className="bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <Label className="text-xs font-semibold text-slate-700">
                        Business / Company Name (optional)
                      </Label>
                      <Input
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="Acme Pty Ltd"
                        className="bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {activePageMeta && (activePageMeta.title || activePageMeta.description) && (
                <div className="rounded-xl bg-[#095c7b]/5 border border-[#095c7b]/15 p-4 space-y-1.5">
                  {activePageMeta.title && (
                    <h2 className="text-base font-semibold text-[#1A3D33]">
                      {activePageMeta.title}
                    </h2>
                  )}
                  {activePageMeta.description && (
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {activePageMeta.description}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-7">
                {pageQuestions.map((q, idx) => (
                  <div key={q.id} className="space-y-2.5 pb-6 border-b border-slate-100 last:border-0 last:pb-0">
                    <Label className="text-sm font-semibold text-slate-800 block">
                      {idx + 1}. {q.title}
                      {q.required && <span className="text-rose-500 ml-1">*</span>}
                    </Label>
                    {q.description && (
                      <p className="text-xs text-slate-500">{q.description}</p>
                    )}

                    {q.type === 'short_text' && (
                      <Input
                        value={String(answers[q.id] || '')}
                        onChange={(e) => setAnswer(q.id, e.target.value)}
                        placeholder="Type your answer..."
                      />
                    )}

                    {q.type === 'long_text' && (
                      <Textarea
                        value={String(answers[q.id] || '')}
                        onChange={(e) => setAnswer(q.id, e.target.value)}
                        placeholder="Share your thoughts..."
                        rows={4}
                      />
                    )}

                    {q.type === 'date' && (
                      <Input
                        type="date"
                        value={String(answers[q.id] || '')}
                        onChange={(e) => setAnswer(q.id, e.target.value)}
                        className="max-w-xs"
                      />
                    )}

                    {q.type === 'dropdown' && (
                      <SearchableSelect
                        value={String(answers[q.id] || '')}
                        onValueChange={(v) => setAnswer(q.id, v)}
                        placeholder="Select an option..."
                        sortAlphabetically={false}
                      >
                        {(q.options || []).map((opt) => (
                          <SearchableSelectItem key={opt} value={opt}>
                            {opt}
                          </SearchableSelectItem>
                        ))}
                      </SearchableSelect>
                    )}

                    {q.type === 'rating' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          {[1, 2, 3, 4, 5].map((star) => {
                            const selected = Number(answers[q.id] || 0) >= star;
                            return (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setAnswer(q.id, star)}
                                className={`h-11 w-11 rounded-xl border flex items-center justify-center transition-all ${
                                  selected
                                    ? 'bg-amber-50 border-amber-400 text-amber-500'
                                    : 'border-slate-200 text-slate-300 hover:border-slate-300'
                                }`}
                              >
                                <Star className={`h-5 w-5 ${selected ? 'fill-amber-400' : ''}`} />
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex justify-between text-xs text-slate-400 max-w-[252px]">
                          <span>{q.minLabel || 'Poor'}</span>
                          <span>{q.maxLabel || 'Excellent'}</span>
                        </div>
                      </div>
                    )}

                    {q.type === 'nps' && (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-11 gap-1.5">
                          {Array.from({ length: 11 }, (_, n) => {
                            const active = answers[q.id] === n;
                            return (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setAnswer(q.id, n)}
                                className={`h-10 rounded-lg border text-sm font-semibold transition-all ${
                                  active
                                    ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {n}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex justify-between text-xs text-slate-400">
                          <span>{q.minLabel || 'Not at all likely'}</span>
                          <span>{q.maxLabel || 'Extremely likely'}</span>
                        </div>
                      </div>
                    )}

                    {q.type === 'yes_no' && (
                      <div className="flex gap-3">
                        {['Yes', 'No'].map((opt) => {
                          const active = answers[q.id] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setAnswer(q.id, opt)}
                              className={`px-6 py-2.5 rounded-xl border text-sm font-semibold transition-all ${
                                active
                                  ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'multiple_choice' && (
                      <div className="space-y-2">
                        {(q.options || []).map((opt) => {
                          const active = answers[q.id] === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setAnswer(q.id, opt)}
                              className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left text-sm transition-all ${
                                active
                                  ? 'border-[#095c7b] bg-[#095c7b]/5 text-[#1A3D33] font-medium'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span
                                className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  active ? 'border-[#095c7b]' : 'border-slate-300'
                                }`}
                              >
                                {active && <span className="h-2 w-2 rounded-full bg-[#095c7b]" />}
                              </span>
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'checkboxes' && (
                      <div className="space-y-2">
                        {(q.options || []).map((opt) => {
                          const selectedArr = Array.isArray(answers[q.id])
                            ? (answers[q.id] as string[])
                            : [];
                          const checked = selectedArr.includes(opt);
                          return (
                            <label
                              key={opt}
                              className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm transition-all ${
                                checked
                                  ? 'border-[#095c7b] bg-[#095c7b]/5 text-[#1A3D33] font-medium'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => toggleCheckbox(q.id, opt)}
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'matrix' && (
                      <div className="overflow-x-auto border rounded-xl">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b">
                              <th className="text-left p-2.5 font-semibold text-slate-600">Item</th>
                              {(q.columns || []).map((col) => (
                                <th key={col} className="text-center p-2.5 font-semibold text-slate-600">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(q.rows || []).map((row) => {
                              const rowVal =
                                typeof answers[q.id] === 'object' &&
                                answers[q.id] !== null &&
                                !Array.isArray(answers[q.id])
                                  ? (answers[q.id] as Record<string, string>)[row]
                                  : '';
                              return (
                                <tr key={row} className="border-b last:border-0">
                                  <td className="p-2.5 font-medium text-slate-800">{row}</td>
                                  {(q.columns || []).map((col) => (
                                    <td key={col} className="text-center p-2.5">
                                      <input
                                        type="radio"
                                        name={`${q.id}-${row}`}
                                        checked={rowVal === col}
                                        onChange={() => setMatrixCell(q.id, row, col)}
                                        className="accent-[#095c7b] h-4 w-4 cursor-pointer"
                                      />
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {q.type === 'ranking' && (() => {
                      const items = Array.isArray(answers[q.id])
                        ? (answers[q.id] as string[])
                        : q.options || [];
                      return (
                        <div className="space-y-2">
                          {items.map((item, rIdx) => (
                            <div
                              key={item}
                              className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm"
                            >
                              <span className="font-medium text-slate-800">
                                <span className="text-[#095c7b] font-bold mr-2">#{rIdx + 1}</span>
                                {item}
                              </span>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  disabled={rIdx === 0}
                                  onClick={() => moveRankingItem(q.id, q.options || [], rIdx, -1)}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  disabled={rIdx === items.length - 1}
                                  onClick={() => moveRankingItem(q.id, q.options || [], rIdx, 1)}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>

              {submitError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="flex items-center gap-3">
                {safePageIndex > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSubmitError(null);
                      setCurrentPageIndex((p) => Math.max(0, p - 1));
                    }}
                    className="h-11 px-5"
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" /> Back
                  </Button>
                )}

                {safePageIndex < pageNumbers.length - 1 ? (
                  <Button
                    type="button"
                    onClick={handleNextPage}
                    className="flex-1 h-11 bg-[#095c7b] hover:bg-[#074860] text-white font-semibold text-base"
                  >
                    Next <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 h-11 bg-[#095c7b] hover:bg-[#074860] text-white font-semibold text-base"
                  >
                    {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Submit Survey
                  </Button>
                )}
              </div>
            </form>
          )}
        </div>

        <p className="text-center text-xs text-[#2A4E43]/70 mt-4">
          Powered by MailPlus Australia
        </p>
      </div>
    </div>
  );
}
