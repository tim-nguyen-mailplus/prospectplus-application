"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

export interface AnimatedNumberProps {
  value: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
  formatter?: (val: number) => string;
  variant?: "count" | "odometer";
}

function formatAnimatedValue(
  value: number,
  {
    prefix = "",
    suffix = "",
    decimals = 0,
    formatter,
  }: Pick<AnimatedNumberProps, "prefix" | "suffix" | "decimals" | "formatter">
): string {
  const safeValue = Number.isFinite(value) ? value : 0;
  return formatter
    ? formatter(safeValue)
    : `${prefix}${safeValue.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${suffix}`;
}

/**
 * Rolling-digit odometer display that shifts each 0-9 digit column vertically
 * while keeping separators and currency/percent affixes aligned.
 */
export function OdometerNumber({
  value,
  duration = 850,
  prefix = "",
  suffix = "",
  decimals = 0,
  className = "",
  formatter,
}: Omit<AnimatedNumberProps, "variant">) {
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      setHasMounted(true);
      return;
    }

    // Wait briefly after mount so heavy dashboards finish their initial paint
    // before the odometer drums begin rolling from 0 to their target digits.
    const timer = window.setTimeout(() => {
      setHasMounted(true);
    }, 80);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  const formatted = formatAnimatedValue(value, { prefix, suffix, decimals, formatter });
  const chars = Array.from(formatted);

  return (
    <span
      className={cn("inline-flex items-center tabular-nums", className)}
      aria-label={formatted}
    >
      {chars.map((char, idx) => {
        const posFromRight = chars.length - 1 - idx;
        const digit = char >= "0" && char <= "9" ? Number(char) : null;

        if (digit === null) {
          return (
            <span
              key={`sep-${posFromRight}-${char}`}
              aria-hidden="true"
              className="inline-block h-[1.1em] leading-[1.1em]"
            >
              {char === " " ? "\u00A0" : char}
            </span>
          );
        }

        const targetOffset = hasMounted ? digit * 10 : 0;

        return (
          <span
            key={`digit-${posFromRight}`}
            aria-hidden="true"
            className="relative inline-block h-[1.1em] overflow-hidden leading-[1.1em]"
          >
            <span
              className="flex flex-col will-change-transform transition-transform motion-reduce:transition-none"
              style={{
                transform: `translateY(-${targetOffset}%)`,
                transitionDuration: `${duration}ms`,
                transitionDelay: `${Math.min(idx * 25, 175)}ms`,
                transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="block h-[1.1em] leading-[1.1em] text-center">
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function AnimatedNumber({
  value,
  duration = 150,
  prefix = "",
  suffix = "",
  decimals = 0,
  className = "",
  formatter,
  variant = "count",
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const previousValueRef = useRef<number>(0);
  const startTimeRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
    if (variant === "odometer") return;

    if (duration <= 0 || (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)) {
      setDisplayValue(value);
      previousValueRef.current = value;
      return;
    }

    const startValue = previousValueRef.current;
    if (startValue === value) {
      setDisplayValue(value);
      return;
    }

    startTimeRef.current = null;

    const animate = (timestamp: number) => {
      if (!startTimeRef.current) startTimeRef.current = timestamp;
      const progress = Math.min((timestamp - startTimeRef.current) / duration, 1);

      // Enterprise easeOutQuart curve for crisp, smooth financial counter settle
      const easedProgress = 1 - Math.pow(1 - progress, 4);

      const current = startValue + (value - startValue) * easedProgress;
      setDisplayValue(current);

      if (progress < 1) {
        animRef.current = requestAnimationFrame(animate);
      } else {
        setDisplayValue(value);
        previousValueRef.current = value;
      }
    };

    animRef.current = requestAnimationFrame(animate);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      previousValueRef.current = value;
    };
  }, [value, duration, variant]);

  if (variant === "odometer") {
    return (
      <OdometerNumber
        value={value}
        duration={duration === 150 ? 850 : duration}
        prefix={prefix}
        suffix={suffix}
        decimals={decimals}
        className={className}
        formatter={formatter}
      />
    );
  }

  const formatted = formatAnimatedValue(displayValue, {
    prefix,
    suffix,
    decimals,
    formatter,
  });

  return <span className={cn("tabular-nums", className)}>{formatted}</span>;
}

const METRIC_STRING_REGEX = /^([+-]?\s*\$?|\$?\s*[+-]?)\s*([0-9,]+(?:\.[0-9]+)?)\s*(%?)$/;

export function AnimatedMetric({
  value,
  duration = 850,
  className,
  variant = "odometer",
}: {
  value: string | number | React.ReactNode;
  duration?: number;
  className?: string;
  variant?: "count" | "odometer";
}) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const decimals = Number.isInteger(value) ? 0 : 1;
    return (
      <AnimatedNumber
        value={value}
        decimals={decimals}
        duration={duration}
        className={className}
        variant={variant}
      />
    );
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = trimmed.match(METRIC_STRING_REGEX);
    if (match) {
      const rawPrefix = match[1] || "";
      const rawNumber = match[2].replace(/,/g, "");
      const rawSuffix = match[3] || "";
      const parsed = Number(rawNumber);
      if (Number.isFinite(parsed)) {
        const dotIndex = rawNumber.indexOf(".");
        const decimals = dotIndex >= 0 ? rawNumber.length - dotIndex - 1 : 0;
        return (
          <AnimatedNumber
            value={parsed}
            prefix={rawPrefix}
            suffix={rawSuffix}
            decimals={decimals}
            duration={duration}
            className={className}
            variant={variant}
          />
        );
      }
    }
  }

  return <>{value}</>;
}
