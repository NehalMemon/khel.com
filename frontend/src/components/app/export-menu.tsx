"use client"

import { useState } from "react"
import { Download, FileSpreadsheet, FileText, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { normalizeError, type AppError } from "@/lib/errors"
import { exportToCsv, exportToXlsx, type ExportColumn } from "@/lib/export-data"
import { cn } from "@/lib/utils"

export interface ExportMenuProps<T> {
  filename: string
  sheetName?: string
  columns: ReadonlyArray<ExportColumn<T>>
  rows: readonly T[]
  label?: string
  size?: "xs" | "sm" | "default"
  disabled?: boolean
  className?: string
  onExported?: (format: "csv" | "xlsx", count: number) => void
  onError?: (error: AppError) => void
}

export function ExportMenu<T>({
  filename,
  sheetName,
  columns,
  rows,
  label = "Export",
  size = "sm",
  disabled = false,
  className,
  onExported,
  onError,
}: ExportMenuProps<T>) {
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null)
  const isDisabled = disabled || rows.length === 0 || exporting !== null

  async function handleExport(format: "csv" | "xlsx") {
    if (rows.length === 0 || exporting !== null) return
    setExporting(format)
    try {
      if (format === "csv") {
        exportToCsv({ filename, columns, rows })
      } else {
        await exportToXlsx({ filename, sheetName, columns, rows })
      }
      onExported?.(format, rows.length)
    } catch (err) {
      onError?.(
        normalizeError(err, {
          source: "ui",
          operation: `export_${format}`,
          fallbackMessage: `Could not export ${format.toUpperCase()} file.`,
        }),
      )
    } finally {
      setExporting(null)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size}
          disabled={isDisabled}
          title={rows.length === 0 ? "No rows available to export" : `Export ${rows.length} row(s)`}
          className={cn(
            "border-border bg-card text-foreground hover:border-[#a21c78] hover:text-[#a21c78] disabled:opacity-50",
            className,
          )}
        >
          {exporting ? (
            <LoaderCircle className="size-3.5 animate-spin text-[#a21c78]" />
          ) : (
            <Download className="size-3.5" />
          )}
          <span>{exporting ? "Exporting..." : label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[168px] border-border bg-card text-foreground">
        <DropdownMenuItem
          disabled={isDisabled}
          onSelect={() => void handleExport("csv")}
          className="cursor-pointer gap-2 text-xs focus:bg-[#a21c78]/10 focus:text-[#a21c78] dark:focus:text-[#F0ABDC]"
        >
          <FileText className="size-3.5 text-[#a21c78]" />
          <span>CSV (.csv)</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={isDisabled}
          onSelect={() => void handleExport("xlsx")}
          className="cursor-pointer gap-2 text-xs focus:bg-[#a21c78]/10 focus:text-[#a21c78] dark:focus:text-[#F0ABDC]"
        >
          <FileSpreadsheet className="size-3.5 text-[#a21c78]" />
          <span>Excel (.xlsx)</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
