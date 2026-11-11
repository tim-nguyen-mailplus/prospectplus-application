"use client"

import * as React from "react"
import { Calendar as CalendarIcon, Check, ChevronRight, X } from "lucide-react"
import type { DateRange } from "react-day-picker"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import {
  parseFlexibleDate,
  formatDisplayDate,
  formatDateRange,
  maskDateInput,
  getStandardDatePresets,
  type DatePreset,
} from "@/lib/date-parser"
import { differenceInCalendarDays } from "date-fns"

export interface DateRangePickerProps {
  value?: DateRange | { from?: Date | string; to?: Date | string } | null
  onChange?: (range: DateRange | undefined) => void
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  className?: string
  triggerClassName?: string
  align?: "start" | "center" | "end"
  showPresets?: boolean
  customPresets?: DatePreset[]
  numberOfMonths?: number
  id?: string
  "aria-label"?: string
}

export function DateRangePicker({
  value,
  onChange,
  placeholder = "Select date window...",
  disabled = false,
  clearable = true,
  className,
  triggerClassName,
  align = "start",
  showPresets = true,
  customPresets,
  numberOfMonths = 2,
  id,
  "aria-label": ariaLabel,
}: DateRangePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)

  // Normalize resolved DateRange
  const selectedRange: DateRange | undefined = React.useMemo(() => {
    if (!value) return undefined
    const from = value.from ? parseFlexibleDate(value.from) || undefined : undefined
    const to = value.to ? parseFlexibleDate(value.to) || undefined : undefined
    return { from, to }
  }, [value])

  // Draft state while popover is open
  const [draftRange, setDraftRange] = React.useState<DateRange | undefined>(selectedRange)
  const [fromInput, setFromInput] = React.useState("")
  const [toInput, setToInput] = React.useState("")
  const [activePresetId, setActivePresetId] = React.useState<string | null>(null)

  // Sync draft state when popover opens or value changes
  React.useEffect(() => {
    setDraftRange(selectedRange)
    setFromInput(selectedRange?.from ? formatDisplayDate(selectedRange.from, "australian") : "")
    setToInput(selectedRange?.to ? formatDisplayDate(selectedRange.to, "australian") : "")
  }, [selectedRange, isOpen])

  const presets = React.useMemo(() => {
    return customPresets || getStandardDatePresets()
  }, [customPresets])

  // Handle typing in the "From" input
  const handleFromChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskDateInput(e.target.value)
    setFromInput(masked)
    setActivePresetId(null)

    if (masked.length === 10) {
      const parsed = parseFlexibleDate(masked)
      if (parsed) {
        setDraftRange(prev => ({
          from: parsed,
          to: prev?.to && prev.to < parsed ? parsed : prev?.to,
        }))
      }
    } else if (masked.length === 0) {
      setDraftRange(prev => ({ from: undefined, to: prev?.to }))
    }
  }

  // Handle typing in the "To" input
  const handleToChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskDateInput(e.target.value)
    setToInput(masked)
    setActivePresetId(null)

    if (masked.length === 10) {
      const parsed = parseFlexibleDate(masked)
      if (parsed) {
        setDraftRange(prev => ({
          from: prev?.from && prev.from > parsed ? parsed : prev?.from,
          to: parsed,
        }))
      }
    } else if (masked.length === 0) {
      setDraftRange(prev => ({ from: prev?.from, to: undefined }))
    }
  }

  // Handle calendar clicks
  const handleCalendarSelect = (range: DateRange | undefined) => {
    setActivePresetId(null)
    setDraftRange(range)
    if (range?.from) {
      setFromInput(formatDisplayDate(range.from, "australian"))
    } else {
      setFromInput("")
    }
    if (range?.to) {
      setToInput(formatDisplayDate(range.to, "australian"))
    } else {
      setToInput("")
    }
  }

  // Apply a preset
  const handleApplyPreset = (preset: DatePreset) => {
    const r = preset.getRange()
    setActivePresetId(preset.id)
    setDraftRange(r)
    setFromInput(formatDisplayDate(r.from, "australian"))
    setToInput(formatDisplayDate(r.to, "australian"))
    onChange?.(r)
    setIsOpen(false)
  }

  // Confirm changes
  const handleApply = () => {
    onChange?.(draftRange)
    setIsOpen(false)
  }

  // Clear date range
  const handleClear = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    setActivePresetId(null)
    setDraftRange(undefined)
    setFromInput("")
    setToInput("")
    onChange?.(undefined)
    if (e) {
      setIsOpen(false)
    }
  }

  const daysCount = React.useMemo(() => {
    if (draftRange?.from && draftRange?.to) {
      return differenceInCalendarDays(draftRange.to, draftRange.from) + 1
    }
    return null
  }, [draftRange])

  const displayText = React.useMemo(() => {
    if (selectedRange?.from) {
      return formatDateRange(selectedRange, "readable")
    }
    return placeholder
  }, [selectedRange, placeholder])

  return (
    <div className={cn("relative inline-block w-full", className)}>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <div className="relative w-full flex items-center">
          <PopoverTrigger asChild>
            <Button
              id={id}
              aria-label={ariaLabel}
              type="button"
              variant="outline"
              disabled={disabled}
              className={cn(
                "w-full h-9 pl-3 pr-8 justify-start text-left font-normal text-xs sm:text-sm bg-white border-slate-200 hover:border-[#095c7b]/40 focus:ring-1 focus:ring-[#095c7b] shadow-xs rounded-lg transition-all",
                !selectedRange?.from && "text-slate-500",
                selectedRange?.from && "text-[#095c7b] font-medium border-[#095c7b]/30",
                triggerClassName
              )}
            >
              <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-[#095c7b]" />
              <span className="truncate">{displayText}</span>
            </Button>
          </PopoverTrigger>

          {clearable && selectedRange?.from && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 p-1 transition-colors"
              title="Clear date window"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <PopoverContent
          className="w-auto p-0 bg-white border border-slate-200/80 shadow-2xl rounded-2xl overflow-hidden z-50 max-w-[95vw]"
          align={align}
        >
          {/* Header Bar: Direct Manual Typing (From -> To) */}
          <div className="bg-slate-50/70 p-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">From</span>
                <Input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={fromInput}
                  onChange={handleFromChange}
                  maxLength={10}
                  className="h-7 w-28 text-xs bg-white text-slate-800 border-slate-200 focus-visible:ring-1 focus-visible:ring-[#095c7b] rounded-md font-mono"
                />
              </div>

              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">To</span>
                <Input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={toInput}
                  onChange={handleToChange}
                  maxLength={10}
                  className="h-7 w-28 text-xs bg-white text-slate-800 border-slate-200 focus-visible:ring-1 focus-visible:ring-[#095c7b] rounded-md font-mono"
                />
              </div>
            </div>

            {daysCount !== null && (
              <span className="text-[11px] font-semibold text-[#095c7b] bg-[#095c7b]/10 px-2 py-0.5 rounded-full shrink-0">
                {daysCount} {daysCount === 1 ? "day" : "days"}
              </span>
            )}
          </div>

          <div className="flex flex-col md:flex-row">
            {/* Presets Sidebar */}
            {showPresets && (
              <div className="w-full md:w-44 border-b md:border-b-0 md:border-r border-slate-100 p-2.5 bg-slate-50/40 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto max-h-[340px]">
                <div className="hidden md:block px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Presets
                </div>
                {presets.map((preset) => {
                  const isActive = activePresetId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className={cn(
                        "text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 whitespace-nowrap",
                        isActive
                          ? "bg-[#095c7b] text-white font-semibold shadow-xs"
                          : "text-slate-600 hover:text-[#095c7b] hover:bg-slate-100/80"
                      )}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Interactive Dual/Single Calendar Grid */}
            <div className="p-3">
              <Calendar
                mode="range"
                selected={draftRange}
                onSelect={handleCalendarSelect}
                numberOfMonths={numberOfMonths}
                captionLayout="dropdown"
                initialFocus
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="bg-slate-50/70 p-2.5 px-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClear}
              className="h-7 text-xs text-slate-500 hover:text-red-600 hover:bg-red-50"
            >
              Clear
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsOpen(false)}
                className="h-7 text-xs text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleApply}
                className="h-7 text-xs bg-[#095c7b] hover:bg-[#084e68] text-white font-medium px-3 rounded-lg shadow-xs"
              >
                Apply Range
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

