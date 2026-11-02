"use client";

import { UnifiedLoaderCard } from "@/components/ui/loader";

export interface PercentageLoaderProps {
  label?: string;
  sublabel?: string;
  className?: string;
  minHeight?: string;
  value?: number;
  steps?: string[];
  completedSteps?: number;
  mode?: "fullscreen" | "inline";
}

export function PercentageLoader({
  label = "Loading data...",
  sublabel,
  className = "",
  minHeight = "min-h-[60vh]",
  value,
  steps,
  completedSteps,
  mode = "fullscreen",
}: PercentageLoaderProps) {
  return (
    <UnifiedLoaderCard
      message={label}
      sublabel={sublabel}
      value={value}
      steps={steps}
      completedSteps={completedSteps}
      mode={mode}
      className={className}
      minHeight={minHeight}
    />
  );
}
