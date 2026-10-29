"use client";

import React, { useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  CartesianGrid
} from "recharts";
import { BarChart3, PieChart as PieIcon, LineChart as LineIcon, MousePointerClick } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AskChartViewProps {
  data: {
    group: string;
    count: number;
    quoteSent?: number;
    inTrial?: number;
    signed?: number;
  }[];
  title?: string;
  defaultChartType?: "bar" | "pie" | "line" | "table";
  onCategoryClick?: (category: string) => void;
}

const COLORS = [
  "#095c7b",
  "#0ea5e9",
  "#14b8a6",
  "#d97706",
  "#6366f1",
  "#10b981",
  "#ec4899",
  "#8b5cf6",
  "#f97316",
  "#475569"
];

export function AskChartView({
  data,
  title,
  defaultChartType = "bar",
  onCategoryClick
}: AskChartViewProps) {
  const [chartType, setChartType] = useState<"bar" | "pie" | "line">(
    defaultChartType === "pie" || defaultChartType === "line" ? defaultChartType : "bar"
  );

  if (!data || data.length === 0) return null;

  const isMultiStageAm = data.some(
    (d) =>
      typeof d.quoteSent === "number" ||
      typeof d.inTrial === "number" ||
      typeof d.signed === "number"
  );

  const chartData = data.map((d) => ({
    name: String(d.group || "Unassigned"),
    value: Number(d.count || 0),
    "Quote Sent": Number(d.quoteSent || 0),
    "In Trial": Number(d.inTrial || 0),
    Signed: Number(d.signed || 0)
  }));

  const handleBarClick = (entry: any) => {
    if (onCategoryClick && entry && entry.name) {
      onCategoryClick(entry.name);
    }
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs flex flex-col gap-3">
      {/* Header & Chart Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
        <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
          <BarChart3 className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
          <span>{title || "Visual Data Breakdown"}</span>
        </div>
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg self-start">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setChartType("bar")}
            className={`h-7 px-2.5 text-xs rounded-md font-medium transition cursor-pointer ${
              chartType === "bar"
                ? "bg-white text-[#095c7b] shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            Bar
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setChartType("pie")}
            className={`h-7 px-2.5 text-xs rounded-md font-medium transition cursor-pointer ${
              chartType === "pie"
                ? "bg-white text-[#095c7b] shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <PieIcon className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            Donut
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setChartType("line")}
            className={`h-7 px-2.5 text-xs rounded-md font-medium transition cursor-pointer ${
              chartType === "line"
                ? "bg-white text-[#095c7b] shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <LineIcon className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            Trend
          </Button>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="h-72 w-full pt-2">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === "bar" ? (
            <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 28 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: "#475569" }}
                interval={0}
                angle={-20}
                textAnchor="end"
              />
              <YAxis tick={{ fontSize: 11, fill: "#475569" }} allowDecimals={false} />
              <Tooltip
                formatter={(val: any, name: any) => [
                  Number(val).toLocaleString(),
                  name === "value" ? "Value" : String(name)
                ]}
                contentStyle={{
                  backgroundColor: "#ffffff",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px",
                  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)"
                }}
              />
              {isMultiStageAm ? (
                <>
                  <Legend
                    formatter={(value) => (
                      <span className="text-xs text-slate-700 font-semibold">{value}</span>
                    )}
                    wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }}
                  />
                  <Bar
                    dataKey="Quote Sent"
                    fill="#0ea5e9"
                    radius={[4, 4, 0, 0]}
                    onClick={handleBarClick}
                    cursor="pointer"
                  />
                  <Bar
                    dataKey="In Trial"
                    fill="#d97706"
                    radius={[4, 4, 0, 0]}
                    onClick={handleBarClick}
                    cursor="pointer"
                  />
                  <Bar
                    dataKey="Signed"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    onClick={handleBarClick}
                    cursor="pointer"
                  />
                </>
              ) : (
                <Bar
                  dataKey="value"
                  fill="#095c7b"
                  radius={[4, 4, 0, 0]}
                  onClick={handleBarClick}
                  cursor="pointer"
                >
                  {chartData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              )}
            </BarChart>
          ) : chartType === "pie" ? (
            <PieChart>
              <Pie
                data={chartData}
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={90}
                paddingAngle={3}
                dataKey="value"
                onClick={handleBarClick}
                cursor="pointer"
              >
                {chartData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(val: any) => [Number(val).toLocaleString(), "Value"]}
                contentStyle={{
                  backgroundColor: "#ffffff",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px"
                }}
              />
              <Legend
                formatter={(value) => <span className="text-xs text-slate-700 font-medium">{value}</span>}
                wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }}
              />
            </PieChart>
          ) : (
            <LineChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 28 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: "#475569" }}
                interval={0}
                angle={-20}
                textAnchor="end"
              />
              <YAxis tick={{ fontSize: 11, fill: "#475569" }} allowDecimals={false} />
              <Tooltip
                formatter={(val: any) => [Number(val).toLocaleString(), "Value"]}
                contentStyle={{
                  backgroundColor: "#ffffff",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "12px"
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#095c7b"
                strokeWidth={2.5}
                dot={{ r: 4, fill: "#095c7b" }}
                activeDot={{ r: 6 }}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      {onCategoryClick && (
        <div className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5 pt-1">
          <MousePointerClick className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
          <span>Click any bar or chart segment to drill down into those records</span>
        </div>
      )}
    </div>
  );
}
