"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
  formatter?: (val: number) => string;
}

export function AnimatedNumber({
  value,
  duration = 150,
  prefix = "",
  suffix = "",
  decimals = 0,
  className = "",
  formatter,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const previousValueRef = useRef<number>(0);
  const startTimeRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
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
  }, [value, duration]);

  const safeValue = Number.isFinite(displayValue) ? displayValue : 0;

  const formatted = formatter
    ? formatter(safeValue)
    : `${prefix}${safeValue.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${suffix}`;

  return <span className={cn("tabular-nums", className)}>{formatted}</span>;
}

const METRIC_STRING_REGEX = /^([+-]?\s*\$?|\$?\s*[+-]?)\s*([0-9,]+(?:\.[0-9]+)?)\s*(%?)$/;

export function AnimatedMetric({
  value,
  duration = 150,
  className,
}: {
  value: string | number | React.ReactNode;
  duration?: number;
  className?: string;
}) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const decimals = Number.isInteger(value) ? 0 : 1;
    return <AnimatedNumber value={value} decimals={decimals} duration={duration} className={className} />;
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
          />
        );
      }
    }
  }

  return <>{value}</>;
}
