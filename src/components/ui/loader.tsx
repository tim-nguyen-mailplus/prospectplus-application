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
  mode = "inline",
  className,
  minHeight = "min-h-[65vh]",
}: UnifiedLoaderProps) {
  const isDeterministic = value !== undefined;
  const [visible, setVisible] = useState(false);
  const [displayProgress, setDisplayProgress] = useState<number>(
    isDeterministic ? Math.max(0, Math.min(100, value)) : 0
  );
  const [seconds, setSeconds] = useState(0);

  // 150ms anti-flash delay so near-instant cached transitions don't flicker
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, []);

  // Elapsed timer
  useEffect(() => {
    const interval = setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Smooth deterministic progress calculation only when an explicit `value` is provided
  useEffect(() => {
    if (!isDeterministic) return;
    const target = Math.max(0, Math.min(100, value));
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      setDisplayProgress(target);
      return;
    }

    const interval = setInterval(() => {
      setDisplayProgress((prev) => {
        if (prev >= target) {
          clearInterval(interval);
          return target;
        }
        const step = Math.max(1, Math.ceil((target - prev) / 3));
        return Math.min(target, prev + step);
      });
    }, 30);
    return () => clearInterval(interval);
  }, [isDeterministic, value]);

  const currentVal = isDeterministic
    ? Math.min(100, Math.max(0, Math.round(displayProgress)))
    : null;
  const remainingVal = currentVal !== null ? Math.max(0, 100 - currentVal) : null;

  const resolvedSteps = useMemo(() => {
    if (steps && steps.length > 0) return steps;
    const normalized = message?.trim().toLowerCase() ?? "";
    const cleanMsg =
      normalized && normalized !== "loading..." && normalized !== "loading page..."
        ? message.replace(/\.+$/, "")
        : "Loading page data";
    return ["Verifying session & permissions", cleanMsg];
  }, [steps, message]);

  const totalSteps = resolvedSteps.length;

  const doneStepsCount = useMemo(() => {
    if (completedSteps !== undefined) {
      return Math.min(totalSteps, Math.max(0, completedSteps));
    }
    if (currentVal !== null) {
      if (currentVal >= 100) return totalSteps;
      const ratio = currentVal / 100;
      return Math.min(totalSteps - 1, Math.floor(ratio * totalSteps));
    }
    // Honest indeterminate progression: step 0 during initial second, then active data step
    return seconds >= 1 && totalSteps > 1 ? 1 : 0;
  }, [completedSteps, currentVal, totalSteps, seconds]);

  const remainingStepsCount = Math.max(0, totalSteps - doneStepsCount);

  const cardElement = !visible ? null : (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="loader flex flex-col items-center gap-5 p-7 sm:p-8 rounded-2xl bg-white border border-slate-200/90 shadow-xl max-w-md w-full mx-4 text-left transition-opacity duration-200"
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

      {/* Primary Status Row */}
      <div className="w-full space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="h-4 w-4 text-[#095c7b] animate-spin shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 truncate">
              {message || "Loading page..."}
            </h2>
          </div>
          {currentVal !== null ? (
            <span className="text-lg font-extrabold text-[#095c7b] font-mono tabular-nums shrink-0">
              {currentVal}%
            </span>
          ) : (
            <span className="text-xs font-semibold text-[#095c7b] shrink-0">
              Loading
            </span>
          )}
        </div>

        {sublabel && (
          <p className="text-xs text-slate-500 leading-relaxed pl-6">
            {sublabel}
          </p>
        )}

        {/* Progress Bar (Deterministic or Honest Indeterminate Sweep) */}
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100 border border-slate-200/60">
          {currentVal !== null ? (
            <div
              className="h-full w-full origin-left bg-gradient-to-r from-[#095c7b] via-[#0c749c] to-[#095c7b] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] rounded-full"
              style={{ transform: `scaleX(${currentVal / 100})` }}
            />
          ) : (
            <div
              className="h-full w-full bg-gradient-to-r from-transparent via-[#095c7b] to-transparent animate-[shimmer_1.5s_infinite] -translate-x-full motion-reduce:translate-x-0 motion-reduce:animate-none motion-reduce:opacity-60"
            />
          )}
        </div>

        {/* Remaining Percentage (only when deterministic) or Honest Status */}
        <div className="flex items-center justify-between text-xs pt-0.5 tabular-nums">
          {remainingVal !== null ? (
            <span className="font-semibold text-slate-600 font-mono">
              <strong className="text-slate-900">{remainingVal}%</strong> remaining
            </span>
          ) : (
            <span className="font-medium text-slate-500">
              Preparing workspace view...
            </span>
          )}
          <span className="text-slate-500 font-medium">
            {seconds >= 10 ? "Still working — thanks for waiting" : "Please wait"}
          </span>
        </div>
      </div>

      {/* Step Counter & Live Stage Checklist */}
      <div className="w-full rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/70 pb-2">
          <span>Loading Progress</span>
          <span className="text-[#095c7b] font-mono tabular-nums">
            {remainingStepsCount} {remainingStepsCount === 1 ? "step" : "steps"} remaining (of {totalSteps})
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

  if (mode === "fullscreen") {
    return (
      <div
        aria-busy="true"
        className={cn(
          "loader fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#d0dfcd]/95 backdrop-blur-md",
          className
        )}
      >
        {cardElement}
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      className={cn(
        "loader flex flex-1 flex-col items-center justify-center w-full py-8 bg-[#d0dfcd]",
        minHeight,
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
  mode = "inline",
  minHeight = "min-h-[calc(100vh-4rem)]",
  className,
}: UnifiedLoaderProps) {
  return (
    <UnifiedLoaderCard
      message={message}
      sublabel={sublabel}
      value={value}
      steps={steps}
      completedSteps={completedSteps}
      mode={mode}
      minHeight={minHeight}
      className={className}
    />
  );
}
