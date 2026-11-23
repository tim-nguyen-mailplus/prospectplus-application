'use client';

import { useEffect, useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Clock, CheckCircle2, Circle, Loader2 } from "lucide-react";

export function Loader({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center justify-center space-x-2 loader", className)}>
      <div className="h-4 w-4 rounded-full bg-primary animate-pulse [animation-delay:-0.3s]"></div>
      <div className="h-4 w-4 rounded-full bg-primary animate-pulse [animation-delay:-0.15s]"></div>
      <div className="h-4 w-4 rounded-full bg-primary animate-pulse"></div>
    </div>
  );
}

export interface UnifiedLoaderProps {
  message?: string;
  sublabel?: string;
  value?: number;
  steps?: string[];
  completedSteps?: number;
  mode?: "fullscreen" | "inline";
  className?: string;
  minHeight?: string;
}

export function UnifiedLoaderCard({
  message = "Loading page...",
  sublabel,
  value,
  steps,
  completedSteps,
  mode = "fullscreen",
  className,
  minHeight = "min-h-[60vh]",
}: UnifiedLoaderProps) {
  const [displayProgress, setDisplayProgress] = useState<number>(
    value !== undefined ? Math.max(8, value) : 12
  );
  const [seconds, setSeconds] = useState(0);

  // Elapsed timer
  useEffect(() => {
    const interval = setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Smooth deterministic or asymptotic progress calculation
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      setDisplayProgress(value !== undefined ? value : 96);
      return;
    }

    if (value !== undefined) {
      const interval = setInterval(() => {
        setDisplayProgress((prev) => {
          if (prev >= value) {
            clearInterval(interval);
            return value;
          }
          const step = Math.max(1, Math.ceil((value - prev) / 3));
          return Math.min(value, prev + step);
        });
      }, 30);
      return () => clearInterval(interval);
    } else {
      const timer = setInterval(() => {
        setDisplayProgress((prev) => {
          if (prev >= 96) {
            clearInterval(timer);
            return 96;
          }
          // Fast initial climb, then smooth deceleration
          const remaining = 97 - prev;
          const increment = prev < 45 ? Math.max(2, Math.floor(remaining / 7)) : Math.max(0.6, remaining / 18);
          return Math.min(96, +(prev + increment).toFixed(1));
        });
      }, 90);
      return () => clearInterval(timer);
    }
  }, [value]);

  const currentVal = Math.min(100, Math.max(0, Math.round(displayProgress)));
  const remainingVal = Math.max(0, 100 - currentVal);

  const resolvedSteps = useMemo(() => {
    if (steps && steps.length > 0) return steps;
    const cleanMsg =
      message && message.trim().toLowerCase() !== "loading..." && message.trim().toLowerCase() !== "loading page..."
        ? message.replace(/\.+$/, "")
        : "Hydrating page records & metrics";
    return [
      "Verifying security & permissions",
      "Connecting to Cloud Firestore",
      cleanMsg,
    ];
  }, [steps, message]);

  const totalSteps = resolvedSteps.length;

  const doneStepsCount = useMemo(() => {
    if (completedSteps !== undefined) {
      return Math.min(totalSteps, Math.max(0, completedSteps));
    }
    if (currentVal >= 100) return totalSteps;
    if (currentVal >= 72) return Math.max(0, totalSteps - 1);
    if (currentVal >= 35) return Math.min(1, Math.max(0, totalSteps - 1));
    return 0;
  }, [completedSteps, currentVal, totalSteps]);

  const remainingStepsCount = Math.max(0, totalSteps - doneStepsCount);

  const etaSeconds = useMemo(() => {
    if (currentVal >= 94) return 1;
    return Math.max(1, Math.ceil((remainingVal / 100) * 6));
  }, [currentVal, remainingVal]);

  const cardElement = (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="loader flex flex-col items-center gap-5 p-7 sm:p-8 rounded-2xl bg-white border border-slate-200/90 shadow-xl max-w-md w-full mx-4 text-left transition-all"
    >
      {/* Top Brand Header & Elapsed Pill */}
      <div className="w-full flex items-center justify-between border-b border-slate-100 pb-4">
        <div className="logo-text !text-[var(--ink)] !text-2xl leading-none">
          prospect<span className="logo-plus">.plus</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#095c7b] bg-[#095c7b]/8 px-2.5 py-1 rounded-full border border-[#095c7b]/20 font-mono tabular-nums">
          <Clock className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
          <span>{seconds}s elapsed</span>
        </div>
      </div>

      {/* Primary Status Row + Completion Percentage */}
      <div className="w-full space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="h-4 w-4 text-[#095c7b] animate-spin shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 truncate">
              {message || "Loading page..."}
            </h2>
          </div>
          <span className="text-lg font-extrabold text-[#095c7b] font-mono tabular-nums shrink-0">
            {currentVal}%
          </span>
        </div>

        {sublabel && (
          <p className="text-xs text-slate-500 leading-relaxed pl-6">
            {sublabel}
          </p>
        )}

        {/* Dual Progress Bar */}
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100 border border-slate-200/60">
          <div
            className="h-full w-full origin-left bg-gradient-to-r from-[#095c7b] via-[#0c749c] to-[#095c7b] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] rounded-full"
            style={{ transform: `scaleX(${currentVal / 100})` }}
          />
        </div>

        {/* Remaining Percentage & ETA Countdown Row */}
        <div className="flex items-center justify-between text-xs pt-0.5 font-mono tabular-nums">
          <span className="font-semibold text-slate-600">
            <strong className="text-slate-900">{remainingVal}%</strong> remaining
          </span>
          <span className="text-slate-500 font-medium">
            {currentVal >= 94 ? "Almost ready (<1s left)" : `Est. ~${etaSeconds}s left`}
          </span>
        </div>
      </div>

      {/* Step Counter & Live Stage Checklist */}
      <div className="w-full rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/70 pb-2">
          <span>Loading Progress</span>
          <span className="text-[#095c7b] font-mono tabular-nums">
            {remainingStepsCount} of {totalSteps} {remainingStepsCount === 1 ? "step" : "steps"} remaining
          </span>
        </div>

        <div className="space-y-2">
          {resolvedSteps.map((stepText, idx) => {
            const isCompleted = idx < doneStepsCount;
            const isCurrent = idx === doneStepsCount;
            return (
              <div
                key={idx}
                className={cn(
                  "flex items-center gap-2.5 text-xs transition-colors",
                  isCompleted
                    ? "text-slate-500"
                    : isCurrent
                    ? "text-slate-900 font-semibold"
                    : "text-slate-400"
                )}
              >
                {isCompleted ? (
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-600 shrink-0"
                    aria-hidden="true"
                  />
                ) : isCurrent ? (
                  <Loader2
                    className="h-4 w-4 text-[#095c7b] animate-spin shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="h-4 w-4 text-slate-300 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{stepText}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (mode === "inline") {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center w-full py-8 bg-[#d0dfcd]",
          minHeight,
          className
        )}
      >
        {cardElement}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#d0dfcd]/95 backdrop-blur-md",
        className
      )}
    >
      {cardElement}
    </div>
  );
}

export function FullScreenLoader({
  message,
  sublabel,
  value,
  steps,
  completedSteps,
}: UnifiedLoaderProps) {
  return (
    <UnifiedLoaderCard
      message={message}
      sublabel={sublabel}
      value={value}
      steps={steps}
      completedSteps={completedSteps}
      mode="fullscreen"
    />
  );
}
