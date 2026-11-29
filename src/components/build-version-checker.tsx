"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useDialingSession } from "@/hooks/use-dialing-session";

const CLIENT_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID;
const CHECK_THROTTLE_MS = 60_000;
const POLL_INTERVAL_MS = 5 * 60_000;
const CHUNK_RELOAD_GUARD_KEY = "pp_chunk_reload_at";

function isChunkLoadFailure(reason: unknown): boolean {
  const message =
    typeof reason === "string"
      ? reason
      : reason instanceof Error
        ? `${reason.name} ${reason.message}`
        : "";
  return (
    message.includes("ChunkLoadError") ||
    message.includes("Loading chunk") ||
    message.includes("Failed to fetch dynamically imported module")
  );
}

/**
 * Monitors for new deployments in the background.
 * - Shows a non-intrusive toast when a new build is live so active work isn't lost.
 * - Automatically reloads on the next route navigation (unless a dialing session is active).
 * - Recovers from stale-chunk errors by reloading once.
 */
export function BuildVersionChecker() {
  const pathname = usePathname();
  const { toast } = useToast();
  const { isSessionActive } = useDialingSession();

  const updateAvailableRef = useRef(false);
  const hasPromptedRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const prevPathnameRef = useRef(pathname);
  const isSessionActiveRef = useRef(isSessionActive);
  isSessionActiveRef.current = isSessionActive;

  const reloadApp = () => {
    window.location.reload();
  };

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !CLIENT_BUILD_ID) {
      return;
    }

    const promptForUpdate = () => {
      if (hasPromptedRef.current) return;
      hasPromptedRef.current = true;

      toast({
        title: "New update available",
        description:
          "A newer version of ProspectPlus is ready. Refresh now or it will update on your next page change.",
        duration: 60 * 60 * 1000,
        action: (
          <ToastAction altText="Refresh now" onClick={reloadApp}>
            Refresh
          </ToastAction>
        ),
      });
    };

    const checkVersion = async () => {
      const now = Date.now();
      if (now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;
      lastCheckAtRef.current = now;

      try {
        const res = await fetch(`/api/version?t=${now}`, {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok) return;

        const data = (await res.json()) as { buildId?: string };
        if (data.buildId && data.buildId !== CLIENT_BUILD_ID) {
          updateAvailableRef.current = true;
          promptForUpdate();
        }
      } catch {
        // Ignore transient network failures during background checks
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void checkVersion();
      }
    };

    const handleChunkError = (event: ErrorEvent | PromiseRejectionEvent) => {
      const reason = "reason" in event ? event.reason : event.error ?? event.message;
      if (!isChunkLoadFailure(reason)) return;

      // Guard against infinite reload loops if the user is genuinely offline
      const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || "0");
      if (Date.now() - lastReload < 30_000) return;

      sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
      reloadApp();
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkVersion();
      }
    }, POLL_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("error", handleChunkError);
    window.addEventListener("unhandledrejection", handleChunkError);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("error", handleChunkError);
      window.removeEventListener("unhandledrejection", handleChunkError);
    };
  }, [toast]);

  // Deferred auto-reload on route change once a new build is detected
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (updateAvailableRef.current && !isSessionActiveRef.current) {
        reloadApp();
      }
    }
  }, [pathname]);

  return null;
}
