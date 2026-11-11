import {
  format,
  isValid,
  parseISO,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subDays,
  subMonths,
  startOfQuarter,
  endOfQuarter,
  subQuarters,
  startOfYear,
  endOfYear,
  subYears,
  getDaysInMonth,
} from "date-fns"

export type DateRangeValue = {
  from?: Date
  to?: Date
}

/**
 * Forgiving date parser that handles Australian (DD/MM/YYYY), ISO (YYYY-MM-DD),
 * and common user-typed variations.
 */
export function parseFlexibleDate(input: unknown): Date | null {
  if (!input) return null

  if (input instanceof Date) {
    return isValid(input) ? input : null
  }

  if (typeof input !== "string") return null
  const trimmed = input.trim()
  if (!trimmed) return null

  // 1. Try ISO YYYY-MM-DD or full ISO string
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(trimmed)) {
    const parts = trimmed.split("T")[0].split("-")
    const year = parseInt(parts[0], 10)
    const month = parseInt(parts[1], 10)
    const day = parseInt(parts[2], 10)
    if (isValidDateParts(year, month, day)) {
      return new Date(year, month - 1, day, 12, 0, 0)
    }
  }

  // 2. Try Australian DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/)
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10)
    const month = parseInt(dmyMatch[2], 10)
    let year = parseInt(dmyMatch[3], 10)
    if (year < 100) {
      year += year < 50 ? 2000 : 1900
    }
    if (isValidDateParts(year, month, day)) {
      return new Date(year, month - 1, day, 12, 0, 0)
    }
  }

  // 3. Compact 8-digit string DDMMYYYY
  if (/^\d{8}$/.test(trimmed)) {
    const day = parseInt(trimmed.slice(0, 2), 10)
    const month = parseInt(trimmed.slice(2, 4), 10)
    const year = parseInt(trimmed.slice(4, 8), 10)
    if (isValidDateParts(year, month, day)) {
      return new Date(year, month - 1, day, 12, 0, 0)
    }
  }

  // 4. Try native Date constructor as fallback for strings like "Nov 12, 2026"
  const parsed = new Date(trimmed)
  if (isValid(parsed) && !isNaN(parsed.getTime())) {
    return parsed
  }

  return null
}

function isValidDateParts(year: number, month: number, day: number): boolean {
  if (isNaN(year) || isNaN(month) || isNaN(day)) return false
  if (year < 1900 || year > 2100) return false
  if (month < 1 || month > 12) return false
  if (day < 1) return false
  const testDate = new Date(year, month - 1, 1)
  const maxDays = getDaysInMonth(testDate)
  return day <= maxDays
}

/**
 * Format a Date to Australian (DD/MM/YYYY), ISO, or readable format
 */
export function formatDisplayDate(
  date: Date | string | null | undefined,
  mode: "australian" | "iso" | "readable" = "australian"
): string {
  const d = parseFlexibleDate(date)
  if (!d) return ""

  try {
    switch (mode) {
      case "australian":
        return format(d, "dd/MM/yyyy")
      case "iso":
        return format(d, "yyyy-MM-dd")
      case "readable":
        return format(d, "LLL dd, yyyy")
      default:
        return format(d, "dd/MM/yyyy")
    }
  } catch {
    return ""
  }
}

/**
 * Formats a date range into a concise human-readable string
 */
export function formatDateRange(
  range: DateRangeValue | null | undefined,
  mode: "readable" | "australian" = "readable"
): string {
  if (!range || (!range.from && !range.to)) return ""

  const from = range.from ? parseFlexibleDate(range.from) : null
  const to = range.to ? parseFlexibleDate(range.to) : null

  if (from && to) {
    if (mode === "australian") {
      return `${format(from, "dd/MM/yyyy")} - ${format(to, "dd/MM/yyyy")}`
    }
    return `${format(from, "LLL dd, yyyy")} - ${format(to, "LLL dd, yyyy")}`
  }

  if (from) {
    return mode === "australian" ? format(from, "dd/MM/yyyy") : format(from, "LLL dd, yyyy")
  }

  if (to) {
    return mode === "australian" ? format(to, "dd/MM/yyyy") : format(to, "LLL dd, yyyy")
  }

  return ""
}

/**
 * Parses user-typed date range strings like:
 * "01/11/2026 - 30/11/2026", "2026-11-01 to 2026-11-30", "01/11/2026"
 */
export function parseDateRangeString(input: string): DateRangeValue | null {
  if (!input || !input.trim()) return null
  const trimmed = input.trim()

  const delimiters = [" - ", " to ", " – ", " — "]
  for (const delim of delimiters) {
    if (trimmed.includes(delim)) {
      const [startStr, endStr] = trimmed.split(delim).map(s => s.trim())
      const from = parseFlexibleDate(startStr)
      const to = parseFlexibleDate(endStr)
      if (from || to) {
        if (from && to && from > to) {
          return { from: to, to: from }
        }
        return { from: from || undefined, to: to || undefined }
      }
    }
  }

  const single = parseFlexibleDate(trimmed)
  if (single) {
    return { from: single, to: single }
  }

  return null
}

/**
 * Automatically masks keystrokes to Australian DD/MM/YYYY format as user types digits
 */
export function maskDateInput(val: string): string {
  const digits = val.replace(/\D/g, "").slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

export type DatePreset = {
  id: string
  label: string
  getRange: () => { from: Date; to: Date }
}

/**
 * Standardized Date Presets across all MailPlus filter bars
 */
export function getStandardDatePresets(now = new Date()): DatePreset[] {
  return [
    {
      id: "today",
      label: "Today",
      getRange: () => ({
        from: startOfDay(now),
        to: endOfDay(now),
      }),
    },
    {
      id: "yesterday",
      label: "Yesterday",
      getRange: () => {
        const y = subDays(now, 1)
        return {
          from: startOfDay(y),
          to: endOfDay(y),
        }
      },
    },
    {
      id: "last-7-days",
      label: "Last 7 Days",
      getRange: () => ({
        from: startOfDay(subDays(now, 6)),
        to: endOfDay(now),
      }),
    },
    {
      id: "last-30-days",
      label: "Last 30 Days",
      getRange: () => ({
        from: startOfDay(subDays(now, 29)),
        to: endOfDay(now),
      }),
    },
    {
      id: "this-month",
      label: "This Month",
      getRange: () => ({
        from: startOfMonth(now),
        to: endOfMonth(now),
      }),
    },
    {
      id: "last-month",
      label: "Last Month",
      getRange: () => {
        const lastM = subMonths(now, 1)
        return {
          from: startOfMonth(lastM),
          to: endOfMonth(lastM),
        }
      },
    },
    {
      id: "this-quarter",
      label: "This Quarter",
      getRange: () => ({
        from: startOfQuarter(now),
        to: endOfQuarter(now),
      }),
    },
    {
      id: "last-quarter",
      label: "Last Quarter",
      getRange: () => {
        const lastQ = subQuarters(now, 1)
        return {
          from: startOfQuarter(lastQ),
          to: endOfQuarter(lastQ),
        }
      },
    },
    {
      id: "year-to-date",
      label: "Year to Date (YTD)",
      getRange: () => ({
        from: startOfYear(now),
        to: endOfDay(now),
      }),
    },
    {
      id: "all-time",
      label: "All Time (Past 365 Days)",
      getRange: () => ({
        from: startOfDay(subYears(now, 1)),
        to: endOfDay(now),
      }),
    },
  ]
}

