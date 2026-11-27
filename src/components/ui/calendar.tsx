"use client"

import * as React from "react"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react"
import {
  DayPicker,
  getDefaultClassNames,
  DayButton,
} from "react-day-picker"
import { type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  buttonVariant = "ghost",
  captionLayout,
  startMonth,
  endMonth,
  ...props
}: React.ComponentProps<typeof DayPicker> & {
  buttonVariant?: VariantProps<typeof buttonVariants>["variant"]
}) {
  const defaultClassNames = getDefaultClassNames()

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      weekStartsOn={1}
      className={cn("p-2 select-none bg-white", className)}
      captionLayout={captionLayout}
      startMonth={startMonth || new Date(2018, 0)}
      endMonth={endMonth || new Date(2035, 11)}
      classNames={{
        months: cn(
          "flex flex-col sm:flex-row gap-4 sm:gap-6",
          defaultClassNames.months
        ),
        month: cn("relative flex flex-col gap-2.5 max-w-full", defaultClassNames.month),
        month_caption: cn(
          "flex justify-center items-center h-8 px-8 relative",
          defaultClassNames.month_caption
        ),
        caption_label: cn(
          "inline-flex items-center gap-1 select-none pointer-events-none",
          captionLayout === "dropdown" || captionLayout === "dropdown-months" || captionLayout === "dropdown-years"
            ? "text-xs font-semibold text-[#095c7b]"
            : "text-sm font-bold text-[#095c7b]",
          defaultClassNames.caption_label
        ),
        dropdowns: cn("flex justify-center items-center gap-1.5 z-10"),
        dropdown_root: cn(
          "relative inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 shadow-2xs hover:border-[#095c7b]/40 hover:bg-slate-50/70 focus-within:ring-1 focus-within:ring-[#095c7b] transition-colors cursor-pointer"
        ),
        dropdown: cn(
          "absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
        ),
        months_dropdown: cn(""),
        years_dropdown: cn(""),
        nav: cn(
          "flex items-center justify-between",
          defaultClassNames.nav
        ),
        button_previous: cn(
          buttonVariants({ variant: "outline", size: "icon" }),
          "h-7 w-7 bg-white p-0 text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/5 hover:border-[#095c7b]/40 rounded-lg absolute left-0 top-0.5 z-20 shadow-2xs transition-colors",
          defaultClassNames.button_previous
        ),
        button_next: cn(
          buttonVariants({ variant: "outline", size: "icon" }),
          "h-7 w-7 bg-white p-0 text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/5 hover:border-[#095c7b]/40 rounded-lg absolute right-0 top-0.5 z-20 shadow-2xs transition-colors",
          defaultClassNames.button_next
        ),
        table: "w-full border-collapse",
        weekdays: cn(
          "grid grid-cols-7 border-b border-slate-100 pb-1.5 mb-1",
          defaultClassNames.weekdays
        ),
        weekday: cn(
          "h-8 w-8 sm:h-9 sm:w-9 flex items-center justify-center rounded-md text-[11px] font-bold text-slate-400 uppercase tracking-wider select-none",
          defaultClassNames.weekday
        ),
        week: cn("mt-1 grid grid-cols-7", defaultClassNames.week),
        week_number_header: cn(
          "w-8 sm:w-9 select-none",
          defaultClassNames.week_number_header
        ),
        week_number: cn(
          "text-[0.75rem] text-muted-foreground select-none",
          defaultClassNames.week_number
        ),
        day: cn(
          "group/day relative h-8 w-8 sm:h-9 sm:w-9 p-0 text-center text-sm select-none",
          defaultClassNames.day
        ),
        range_start: cn(
          "rounded-l-lg bg-[#095c7b]/10",
          defaultClassNames.range_start
        ),
        range_middle: cn(
          "rounded-none bg-[#095c7b]/10 text-[#095c7b]",
          defaultClassNames.range_middle
        ),
        range_end: cn(
          "rounded-r-lg bg-[#095c7b]/10",
          defaultClassNames.range_end
        ),
        today: cn(
          "font-bold text-[#095c7b]",
          defaultClassNames.today
        ),
        outside: cn(
          "text-slate-300 opacity-50 aria-selected:text-muted-foreground aria-selected:opacity-30",
          defaultClassNames.outside
        ),
        disabled: cn(
          "text-slate-300 opacity-40 cursor-not-allowed",
          defaultClassNames.disabled
        ),
        hidden: cn("invisible", defaultClassNames.hidden),
        ...classNames,
      }}
      components={{
        Root: ({ className, rootRef, ...props }) => {
          return (
            <div
              data-slot="calendar"
              ref={rootRef}
              className={cn("max-w-full overflow-x-auto", className)}
              {...props}
            />
          )
        },
        Chevron: ({ orientation }) => {
          const Icon =
            orientation === "left"
              ? ChevronLeftIcon
              : orientation === "right"
                ? ChevronRightIcon
                : ChevronDownIcon
          return <Icon className="h-4 w-4" />
        },
        DayButton: (props) => (
          <CalendarDayButton
            variant={buttonVariant}
            {...props}
          />
        ),
      }}
      {...props}
    />
  )
}

function CalendarDayButton({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof DayButton> & {
  variant?: VariantProps<typeof buttonVariants>["variant"]
}) {
  return (
    <DayButton
      data-slot="calendar-day-button"
      className={cn(
        buttonVariants({ variant, size: "icon" }),
        "relative z-10 h-8 w-8 sm:h-9 sm:w-9 p-0 font-normal transition-colors active:scale-95 min-w-0 text-xs sm:text-sm rounded-lg",
        "data-[selected=true]:bg-[#095c7b] data-[selected=true]:text-white data-[selected=true]:font-bold data-[selected=true]:shadow-sm hover:data-[selected=true]:bg-[#084e68]",
        "data-[range-middle=true]:bg-transparent data-[range-middle=true]:text-[#095c7b] data-[range-middle=true]:font-medium",
        // Today indicator
        "data-[today=true]:font-bold data-[today=true]:text-[#095c7b]",
        "data-[today=true]:not([data-selected=true]):after:content-[''] data-[today=true]:not([data-selected=true]):after:absolute data-[today=true]:not([data-selected=true]):after:bottom-1 data-[today=true]:not([data-selected=true]):after:left-1/2 data-[today=true]:not([data-selected=true]):after:-translate-x-1/2 data-[today=true]:not([data-selected=true]):after:w-1.25 data-[today=true]:not([data-selected=true]):after:h-1.25 data-[today=true]:not([data-selected=true]):after:rounded-full data-[today=true]:not([data-selected=true]):after:bg-[#095c7b]",
        "data-[today=true]:data-[selected=true]:ring-2 data-[today=true]:data-[selected=true]:ring-[#eaf143] data-[today=true]:data-[selected=true]:ring-offset-1",
        className
      )}
      {...props}
    />
  )
}

export { Calendar, CalendarDayButton }
