"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement>
>(({ className, ...props }, ref) => {
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const [isScrolledY, setIsScrolledY] = React.useState(false)
  const [isScrolledXLeft, setIsScrolledXLeft] = React.useState(false)
  const [isScrolledXRight, setIsScrolledXRight] = React.useState(false)

  const updateScrollState = React.useCallback((el: HTMLElement | null) => {
    if (!el) return
    setIsScrolledY(el.scrollTop > 2)
    setIsScrolledXLeft(el.scrollLeft > 2)
    setIsScrolledXRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 2)
  }, [])

  React.useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return

    const scrollParent = wrapper.closest(
      '[data-radix-scroll-area-viewport], .overflow-y-auto, .overflow-auto, .max-h-\\[90vh\\]'
    ) as HTMLElement | null

    const handleScroll = () => {
      const yScrolled =
        wrapper.scrollTop > 2 || (scrollParent ? scrollParent.scrollTop > 2 : false)
      setIsScrolledY(yScrolled)
      setIsScrolledXLeft(wrapper.scrollLeft > 2)
      setIsScrolledXRight(
        wrapper.scrollWidth - wrapper.clientWidth - wrapper.scrollLeft > 2
      )
    }

    handleScroll()
    wrapper.addEventListener("scroll", handleScroll, { passive: true })
    scrollParent?.addEventListener("scroll", handleScroll, { passive: true })
    window.addEventListener("resize", handleScroll, { passive: true })

    return () => {
      wrapper.removeEventListener("scroll", handleScroll)
      scrollParent?.removeEventListener("scroll", handleScroll)
      window.removeEventListener("resize", handleScroll)
    }
  }, [updateScrollState])

  return (
    <div
      ref={wrapperRef}
      data-scrolled-y={isScrolledY ? "true" : "false"}
      data-scrolled-x-left={isScrolledXLeft ? "true" : "false"}
      data-scrolled-x-right={isScrolledXRight ? "true" : "false"}
      className="group/table-wrapper relative w-full overflow-auto scroll-smooth"
    >
      <table
        ref={ref}
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
})
Table.displayName = "Table"

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={cn(
      "sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs [&_tr]:border-b transition-[box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[scrolled-y=true]/table-wrapper:shadow-[0_4px_12px_-2px_rgba(15,23,42,0.08)] group-data-[scrolled-y=true]/table-wrapper:[&_tr]:border-b-slate-300/90",
      className
    )}
    {...props}
  />
))
TableHeader.displayName = "TableHeader"

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("stagger-rows [&_tr:last-child]:border-0", className)}
    {...props}
  />
))
TableBody.displayName = "TableBody"

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
      className
    )}
    {...props}
  />
))
TableFooter.displayName = "TableFooter"

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b transition-colors duration-150 ease-out hover:bg-muted/50 data-[state=selected]:bg-muted",
      className
    )}
    {...props}
  />
))
TableRow.displayName = "TableRow"

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-12 px-4 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0",
      className
    )}
    {...props}
  />
))
TableHead.displayName = "TableHead"

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn("p-4 align-middle [&:has([role=checkbox])]:pr-0", className)}
    {...props}
  />
))
TableCell.displayName = "TableCell"

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props}
  />
))
TableCaption.displayName = "TableCaption"

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
