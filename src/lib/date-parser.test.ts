import { describe, it, expect } from "vitest"
import {
  parseFlexibleDate,
  formatDisplayDate,
  formatDateRange,
  parseDateRangeString,
  maskDateInput,
  getStandardDatePresets,
} from "./date-parser"

describe("date-parser utility", () => {
  describe("parseFlexibleDate", () => {
    it("should parse Australian DD/MM/YYYY format", () => {
      const parsed = parseFlexibleDate("12/11/2026")
      expect(parsed).not.toBeNull()
      expect(parsed?.getFullYear()).toBe(2026)
      expect(parsed?.getMonth()).toBe(10) // 0-indexed: Nov = 10
      expect(parsed?.getDate()).toBe(12)
    })

    it("should parse ISO YYYY-MM-DD format", () => {
      const parsed = parseFlexibleDate("2026-11-12")
      expect(parsed).not.toBeNull()
      expect(parsed?.getFullYear()).toBe(2026)
      expect(parsed?.getMonth()).toBe(10)
      expect(parsed?.getDate()).toBe(12)
    })

    it("should parse dash separated DD-MM-YYYY format", () => {
      const parsed = parseFlexibleDate("01-05-2026")
      expect(parsed).not.toBeNull()
      expect(parsed?.getFullYear()).toBe(2026)
      expect(parsed?.getMonth()).toBe(4) // May = 4
      expect(parsed?.getDate()).toBe(1)
    })

    it("should parse 8-digit compact DDMMYYYY format", () => {
      const parsed = parseFlexibleDate("15082026")
      expect(parsed).not.toBeNull()
      expect(parsed?.getFullYear()).toBe(2026)
      expect(parsed?.getMonth()).toBe(7) // Aug = 7
      expect(parsed?.getDate()).toBe(15)
    })

    it("should reject invalid dates like 31 Feb", () => {
      const parsed = parseFlexibleDate("31/02/2026")
      expect(parsed).toBeNull()
    })

    it("should handle null or invalid input gracefully", () => {
      expect(parseFlexibleDate(null)).toBeNull()
      expect(parseFlexibleDate("")).toBeNull()
      expect(parseFlexibleDate("gibberish")).toBeNull()
    })
  })

  describe("formatDisplayDate", () => {
    const testDate = new Date(2026, 10, 12, 12, 0, 0)

    it("should format as Australian DD/MM/YYYY by default", () => {
      expect(formatDisplayDate(testDate)).toBe("12/11/2026")
    })

    it("should format as ISO YYYY-MM-DD", () => {
      expect(formatDisplayDate(testDate, "iso")).toBe("2026-11-12")
    })

    it("should format as readable LLL dd, yyyy", () => {
      expect(formatDisplayDate(testDate, "readable")).toBe("Nov 12, 2026")
    })
  })

  describe("formatDateRange & parseDateRangeString", () => {
    it("should format a date range properly", () => {
      const from = new Date(2026, 10, 1)
      const to = new Date(2026, 10, 30)
      expect(formatDateRange({ from, to }, "australian")).toBe("01/11/2026 - 30/11/2026")
      expect(formatDateRange({ from, to }, "readable")).toBe("Nov 01, 2026 - Nov 30, 2026")
    })

    it("should parse user-typed range strings", () => {
      const parsed = parseDateRangeString("01/11/2026 - 30/11/2026")
      expect(parsed).not.toBeNull()
      expect(parsed?.from?.getDate()).toBe(1)
      expect(parsed?.to?.getDate()).toBe(30)
    })

    it("should automatically swap if from > to", () => {
      const parsed = parseDateRangeString("30/11/2026 - 01/11/2026")
      expect(parsed).not.toBeNull()
      expect(parsed?.from?.getDate()).toBe(1)
      expect(parsed?.to?.getDate()).toBe(30)
    })
  })

  describe("maskDateInput", () => {
    it("should add slashes as digits are entered", () => {
      expect(maskDateInput("12")).toBe("12")
      expect(maskDateInput("1211")).toBe("12/11")
      expect(maskDateInput("12112026")).toBe("12/11/2026")
      expect(maskDateInput("12112026 extra")).toBe("12/11/2026")
    })
  })

  describe("getStandardDatePresets", () => {
    it("should provide presets covering Today, Last Month, This Month, etc.", () => {
      const presets = getStandardDatePresets(new Date(2026, 10, 12))
      const ids = presets.map(p => p.id)
      expect(ids).toContain("today")
      expect(ids).toContain("yesterday")
      expect(ids).toContain("last-7-days")
      expect(ids).toContain("this-month")
      expect(ids).toContain("last-month")
      expect(ids).toContain("this-quarter")
      expect(ids).toContain("year-to-date")
    })
  })
})

