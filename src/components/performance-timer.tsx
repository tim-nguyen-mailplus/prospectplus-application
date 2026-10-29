"use client";

import { useEffect, useState } from "react";
import { Gauge, AlertTriangle } from "lucide-react";
import Link from "next/link";

interface PerformanceTimerProps {
  loadTime: number | null;
  pageName: string;
}

export default function PerformanceTimer({ loadTime, pageName }: PerformanceTimerProps) {
  const [currentPath, setCurrentPath] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setCurrentPath(window.location.pathname);
    }
  }, []);

  if (loadTime === null) return null;

  const isSlow = loadTime > 25000; // Highlight if load time is over 25 seconds

  const seconds = (loadTime / 1000).toFixed(2);

  const ticketTitle = `[Performance Report] Slow Page Load on ${pageName}`;
  const ticketDesc = `User reported performance issue:\n\n- Page: ${pageName}\n- Route: ${currentPath}\n- Recorded Load Time: ${loadTime}ms (${seconds}s)\n\n(Please investigate database query efficiency and index definitions for this page.)`;
  const reportUrl = `/app-tickets/create?title=${encodeURIComponent(ticketTitle)}&desc=${encodeURIComponent(ticketDesc)}&type=issue`;

  return (
    <div className="flex items-center gap-2 bg-white/10 hover:bg-white/15 border border-white/15 rounded-full px-2.5 py-1 text-[11px] font-medium max-h-[30px] text-white/90 transition-colors shadow-2xs">
      <div className="flex items-center gap-1.5 text-white/80">
        <Gauge className={`h-3.5 w-3.5 ${isSlow ? "text-amber-300 animate-pulse" : "text-emerald-300"}`} />
        <span>
          Load:{" "}
          <strong className={isSlow ? "text-amber-300 font-semibold" : "text-emerald-300 font-semibold"}>
            {seconds}s
          </strong>
        </span>
      </div>
      <div className="h-3 w-[1px] bg-white/20" aria-hidden="true"></div>
      <Link
        href={reportUrl}
        className="flex items-center gap-1 text-[#eaf143] hover:text-white font-semibold hover:underline transition-colors"
      >
        {isSlow && <AlertTriangle className="h-3 w-3 text-amber-300" />}
        <span>Report</span>
      </Link>
    </div>
  );
}
