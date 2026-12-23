"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { logEvent, setUserId, setUserProperties } from "firebase/analytics";
import { arrayUnion, doc, increment, serverTimestamp, setDoc } from "firebase/firestore";
import { firestore, getFirebaseAnalytics } from "@/lib/firebase";
import { useAuth } from "@/hooks/use-auth";
import { getHumanizedPageTitle } from "@/lib/page-titles";

const getSydneyDateString = () => {
  const options = {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  } as const;
  return new Intl.DateTimeFormat("en-CA", options).format(new Date());
};

const getOrCreateSessionId = () => {
  if (typeof window === "undefined") return "server";
  let sessionId = sessionStorage.getItem("login_session_id");
  if (!sessionId) {
    sessionId = Math.random().toString(36).substring(2, 15);
    sessionStorage.setItem("login_session_id", sessionId);
  }
  return sessionId;
};

/**
 * Syncs authenticated user metadata and Next.js App Router page views
 * to Firebase Analytics, and records lightweight page-usage metrics on
 * the active Firestore login session for superadmin visibility.
 */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const { userProfile, loading, isImpersonating } = useAuth();
  const lastLoggedRef = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    if (loading) return;

    let cancelled = false;
    getFirebaseAnalytics().then((analytics) => {
      if (cancelled || !analytics) return;

      if (userProfile?.uid) {
        const activeRole =
          userProfile.activeRole ||
          userProfile.defaultRole ||
          userProfile.role ||
          "unknown";

        setUserId(analytics, userProfile.uid);
        setUserProperties(analytics, {
          user_role: String(activeRole),
          is_impersonating: isImpersonating ? "true" : "false",
        });
      } else {
        setUserId(analytics, null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    userProfile?.uid,
    userProfile?.activeRole,
    userProfile?.defaultRole,
    userProfile?.role,
    loading,
    isImpersonating,
  ]);

  useEffect(() => {
    if (!pathname) return;

    let cancelled = false;
    // Defer one tick so Next.js App Router updates document.title before we read it,
    // and fall back to the humanized route-title registry if document.title is still generic.
    const timerId = window.setTimeout(() => {
      getFirebaseAnalytics().then((analytics) => {
        if (cancelled || !analytics) return;

        const docTitle = typeof document !== "undefined" ? document.title : "";
        const isGeneric = !docTitle || docTitle === "ProspectPlus | MailPlus CRM";
        const resolvedTitle = isGeneric
          ? `${getHumanizedPageTitle(pathname)} | ProspectPlus`
          : docTitle;

        logEvent(analytics, "page_view", {
          page_path: pathname,
          page_title: resolvedTitle,
        });
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [pathname]);

  // Record lightweight page usage on the active Firestore login session
  useEffect(() => {
    if (loading || !pathname || !userProfile?.uid || isImpersonating) return;

    const dedupeKey = `${userProfile.uid}:${pathname}`;
    const now = Date.now();
    if (
      lastLoggedRef.current &&
      lastLoggedRef.current.key === dedupeKey &&
      now - lastLoggedRef.current.at < 15_000
    ) {
      return;
    }
    lastLoggedRef.current = { key: dedupeKey, at: now };

    const dateStr = getSydneyDateString();
    const sessionId = getOrCreateSessionId();
    const loginDocRef = doc(firestore, "logins", `${userProfile.uid}_${dateStr}_${sessionId}`);

    setDoc(
      loginDocRef,
      {
        lastActivePage: pathname,
        lastActivePageTitle: getHumanizedPageTitle(pathname),
        lastActiveTimestamp: serverTimestamp(),
        pagesVisited: arrayUnion(pathname),
        pageViewCount: increment(1),
      },
      { merge: true }
    ).catch((err) => {
      console.warn("Failed to record page usage on session:", err);
    });
  }, [pathname, userProfile?.uid, loading, isImpersonating]);

  return null;
}
