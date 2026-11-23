

import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-lg text-sm font-bold ring-offset-background transition-[transform,background-color,border-color,box-shadow,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:transition-transform [&_svg]:duration-150 cursor-pointer select-none active:scale-[0.97] active:translate-y-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground border border-transparent shadow-[0_1px_2px_rgba(26,61,51,0.12),0_4px_12px_rgba(26,61,51,0.12)] hover:bg-primary/95 hover:shadow-[0_2px_4px_rgba(26,61,51,0.14),0_8px_20px_rgba(26,61,51,0.18)] hover:-translate-y-[1px] active:shadow-xs active:scale-[0.97]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_1px_2px_rgba(211,47,47,0.15),0_4px_12px_rgba(211,47,47,0.12)] hover:bg-destructive/90 hover:shadow-[0_4px_14px_rgba(211,47,47,0.22)] hover:-translate-y-[1px] active:shadow-xs active:scale-[0.97]",
        outline:
          "border border-slate-300/90 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 shadow-2xs hover:bg-slate-100/80 dark:hover:bg-slate-800 hover:border-slate-400 dark:hover:border-slate-600 active:scale-[0.97]",
        secondary:
          "bg-secondary text-secondary-foreground shadow-[0_1px_2px_rgba(168,118,58,0.12),0_4px_12px_rgba(168,118,58,0.12)] hover:bg-secondary/90 hover:shadow-[0_4px_16px_rgba(168,118,58,0.2)] hover:-translate-y-[1px] active:shadow-xs active:scale-[0.97]",
        ghost:
          "hover:bg-slate-200/60 dark:hover:bg-slate-800/60 text-foreground hover:text-foreground active:bg-slate-200 dark:active:bg-slate-800 active:scale-[0.97]",
        link: "text-primary underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-10 px-5 py-2",
        sm: "h-9 px-3.5 text-xs",
        lg: "h-11 px-8 text-base",
        icon: "h-10 w-10 active:scale-[0.94]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
