"use client"

import * as React from "react"
import { Calendar as CalendarIcon, X, Check } from "lucide-react"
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
  maskDateInput,
} from "@/lib/date-parser"
import { startOfDay, addDays, addWeeks, addMonths } from "date-fns"

export interface DatePickerProps {
  value?: Date | string | null
  onChange?: (date: Date | undefined, dateStr: string) => void
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  showPresets?: boolean
  minDate?: Date
  maxDate?: Date
  className?: string
  inputClassName?: string
  align?: "start" | "center" | "end"
  id?: string
  name?: string
  "aria-label"?: string
}

export function DatePicker({
  value,
  onChange,
  placeholder = "DD/MM/YYYY",
  disabled = false,
  clearable = true,
  showPresets = true,
  minDate,
  maxDate,
  className,
  inputClassName,
  align = "start",
  id,
  name,
  "aria-label": ariaLabel,
}: DatePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  
  // Resolve current Date object
  const selectedDate = React.useMemo(() => {
    return parseFlexibleDate(value) || undefined
  }, [value])

  // Internal text state for direct typing
  const [inputValue, setInputValue] = React.useState(() => {
    return selectedDate ? formatDisplayDate(selectedDate, "australian") : ""
  })

  // Synchronize input text when external value changes
  React.useEffect(() => {
    if (selectedDate) {
      setInputValue(formatDisplayDate(selectedDate, "australian"))
    } else if (!value) {
      setInputValue("")
    }
  }, [selectedDate, value])

  const [isInvalid, setIsInvalid] = React.useState(false)

  // Handle direct manual typing
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    const masked = maskDateInput(raw)
    setInputValue(masked)
    setIsInvalid(false)

    if (masked.length === 10) {
      const parsed = parseFlexibleDate(masked)
      if (parsed) {
        if (minDate && parsed < minDate) {
          setIsInvalid(true)
          return
        }
        if (maxDate && parsed > maxDate) {
          setIsInvalid(true)
          return
        }
        onChange?.(parsed, formatDisplayDate(parsed, "iso"))
      } else {
        setIsInvalid(true)
      }
    } else if (masked.length === 0) {
      onChange?.(undefined, "")
    }
  }

  const handleInputBlur = () => {
    if (!inputValue) {
      setIsInvalid(false)
      onChange?.(undefined, "")
      return
    }

    const parsed = parseFlexibleDate(inputValue)
    if (parsed) {
      setIsInvalid(false)
      setInputValue(formatDisplayDate(parsed, "australian"))
      onChange?.(parsed, formatDisplayDate(parsed, "iso"))
    } else {
      setIsInvalid(true)
    }
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      handleInputBlur()
      setIsOpen(false)
    }
  }

  // Handle calendar selection
  const handleCalendarSelect = (date: Date | undefined) => {
    if (date) {
      setInputValue(formatDisplayDate(date, "australian"))
      setIsInvalid(false)
      onChange?.(date, formatDisplayDate(date, "iso"))
      setIsOpen(false)
    } else {
      setInputValue("")
      setIsInvalid(false)
      onChange?.(undefined, "")
    }
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    setInputValue("")
    setIsInvalid(false)
    onChange?.(undefined, "")
  }

  const singlePresets = [
    { label: "Today", getDate: () => startOfDay(new Date()) },
    { label: "Tomorrow", getDate: () => addDays(startOfDay(new Date()), 1) },
    { label: "+1 Week", getDate: () => addWeeks(startOfDay(new Date()), 1) },
    { label: "+1 Month", getDate: () => addMonths(startOfDay(new Date()), 1) },
  ]

  return (
    <div className={cn("relative flex items-center", className)}>
      <div className="relative w-full flex items-center">
        <Input
          id={id}
          name={name}
          aria-label={ariaLabel}
          type="text"
          value={inputValue}
          onChange={handleInputChange}
          onBlur={handleInputBlur}
          onKeyDown={handleInputKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          maxLength={10}
          className={cn(
            "h-9 text-xs sm:text-sm pl-3 pr-16 bg-white border-slate-200 hover:border-[#095c7b]/40 focus-visible:ring-1 focus-visible:ring-[#095c7b] focus-visible:border-[#095c7b] transition-all rounded-lg",
            isInvalid && "border-red-400 focus-visible:ring-red-400 text-red-700 bg-red-50/20",
            inputClassName
          )}
        />
        <div className="absolute right-1 flex items-center gap-0.5">
          {clearable && inputValue && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
              title="Clear date"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          <Popover open={isOpen} onOpenChange={setIsOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={disabled}
                className="h-7 w-7 text-slate-500 hover:text-[#095c7b] hover:bg-[#095c7b]/10 rounded-md transition-colors"
                title="Open calendar"
              >
                <CalendarIcon className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto p-0 bg-white border border-slate-200/80 shadow-xl rounded-2xl overflow-hidden z-50"
              align={align}
            >
              <div className="p-3">
                {showPresets && (
                  <div className="flex items-center gap-1.5 pb-2 mb-2 border-b border-slate-100 overflow-x-auto">
                    {singlePresets.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCalendarSelect(preset.getDate())}
                        className="h-6 px-2 text-[11px] font-medium text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/10 hover:border-[#095c7b]/30 rounded-md"
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                )}

                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={handleCalendarSelect}
                  captionLayout="dropdown"
                  disabled={(date) => {
                    if (minDate && date < minDate) return true
                    if (maxDate && date > maxDate) return true
                    return false
                  }}
                  initialFocus
                />

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span className="text-[11px]">Format: DD/MM/YYYY</span>
                  {selectedDate && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCalendarSelect(undefined)}
                      className="h-6 px-2 text-[11px] text-red-600 hover:text-red-700 hover:bg-red-50"
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  )
}

