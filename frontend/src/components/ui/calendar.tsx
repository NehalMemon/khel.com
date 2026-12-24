"use client"

import * as React from "react"
import { DayPicker } from "react-day-picker"
import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={{
        months: "relative flex flex-col sm:flex-row gap-4",
        month: "flex flex-col gap-3",
        month_caption: "flex justify-center h-8 relative items-center w-full px-8",
        caption_label: "text-sm font-semibold",
        nav: "absolute inset-x-0 top-0 flex h-8 items-center justify-between px-1 pointer-events-none z-10",
        button_previous: cn(
          buttonVariants({ variant: "outline" }),
          "pointer-events-auto size-7 border-border bg-card p-0 text-foreground opacity-80 hover:border-[#a21c78]/50 hover:text-[#a21c78] hover:opacity-100 focus-visible:ring-[#a21c78]",
        ),
        button_next: cn(
          buttonVariants({ variant: "outline" }),
          "pointer-events-auto size-7 border-border bg-card p-0 text-foreground opacity-80 hover:border-[#a21c78]/50 hover:text-[#a21c78] hover:opacity-100 focus-visible:ring-[#a21c78]",
        ),
        month_grid: "w-full border-collapse space-y-1",
        weekdays: "flex",
        weekday: "text-muted-foreground rounded-md w-9 font-medium text-[0.75rem]",
        week: "flex w-full mt-1",
        day: "relative p-0 text-center text-sm focus-within:relative focus-within:z-20",
        day_button: cn(
          buttonVariants({ variant: "ghost" }),
          "size-9 p-0 font-normal aria-selected:opacity-100 focus-visible:ring-[#a21c78]",
        ),
        selected:
          "bg-[#a21c78] text-white hover:bg-[#a21c78] hover:text-white focus:bg-[#a21c78] focus:text-white rounded-md",
        today: "bg-accent text-accent-foreground rounded-md",
        outside: "text-muted-foreground/50 opacity-50",
        disabled: "text-muted-foreground opacity-40",
        range_middle: "aria-selected:bg-[#a21c78]/10 aria-selected:text-[#a21c78] dark:aria-selected:text-[#F0ABDC] rounded-none",
        hidden: "invisible",
        ...classNames,
      }}
      {...props}
    />
  )
}

export { Calendar }
