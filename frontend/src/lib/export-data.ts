export type ExportCellValue = string | number | boolean | null | undefined

export interface ExportColumn<T> {
  header: string
  value: (row: T) => ExportCellValue
  width?: number
  asText?: boolean
}

export interface ExportCsvOptions<T> {
  filename: string
  columns: ReadonlyArray<ExportColumn<T>>
  rows: readonly T[]
}

export interface ExportXlsxOptions<T> extends ExportCsvOptions<T> {
  sheetName?: string
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/
const NUMERIC_LITERAL_RE = /^-?\d+(?:\.\d+)?$/
const INVALID_SHEET_CHARS_RE = /[:\\/?*[\]]/g
const INVALID_FILENAME_CHARS_RE = /[^a-zA-Z0-9._-]+/g

export function ensureExtension(filename: string, ext: "csv" | "xlsx"): string {
  const cleaned = filename
    .trim()
    .replace(INVALID_FILENAME_CHARS_RE, "-")
    .replace(/^-+|-+$/g, "")
  const base = cleaned.replace(/\.(csv|xlsx)$/i, "") || "export"
  return `${base}.${ext}`
}

function sanitizeSheetName(raw: string | undefined): string {
  const cleaned = (raw ?? "Export").replace(INVALID_SHEET_CHARS_RE, " ").trim()
  return (cleaned || "Export").slice(0, 31)
}

function formatCellString(raw: ExportCellValue): string {
  if (raw === null || raw === undefined) return ""
  if (typeof raw === "boolean") return raw ? "Yes" : "No"
  return String(raw)
}

export function sanitizeCsvCell(raw: ExportCellValue): string {
  let str = formatCellString(raw)
  if (
    str.length > 0 &&
    FORMULA_PREFIX_RE.test(str) &&
    !(typeof raw === "number" || NUMERIC_LITERAL_RE.test(str))
  ) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function formatExportTimestamp(iso: string | null | undefined): string {
  if (!iso) return ""
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleString("en-PK", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportToCsv<T>({ filename, columns, rows }: ExportCsvOptions<T>): void {
  const headerLine = columns.map((col) => sanitizeCsvCell(col.header)).join(",")
  const dataLines = rows.map((row) =>
    columns.map((col) => sanitizeCsvCell(col.value(row))).join(","),
  )
  const csvContent = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
  triggerBlobDownload(blob, ensureExtension(filename, "csv"))
}

export async function exportToXlsx<T>({
  filename,
  sheetName,
  columns,
  rows,
}: ExportXlsxOptions<T>): Promise<void> {
  const XLSX = await import("xlsx")
  const aoa: Array<Array<string | number | boolean>> = [
    columns.map((col) => col.header),
    ...rows.map((row) =>
      columns.map((col) => {
        const raw = col.value(row)
        if (raw === null || raw === undefined) return ""
        if (col.asText) return formatCellString(raw)
        if (typeof raw === "number" && Number.isFinite(raw)) return raw
        if (typeof raw === "boolean") return raw ? "Yes" : "No"
        return String(raw)
      }),
    ),
  ]

  const worksheet = XLSX.utils.aoa_to_sheet(aoa)

  // Force string cell type on columns marked asText (e.g., phone numbers, IDs)
  // so Excel never strips leading zeros or converts long digits to scientific notation.
  for (let c = 0; c < columns.length; c += 1) {
    if (!columns[c].asText) continue
    for (let r = 1; r <= rows.length; r += 1) {
      const addr = XLSX.utils.encode_cell({ r, c })
      const cell = worksheet[addr]
      if (!cell) continue
      cell.t = "s"
      cell.v = String(cell.v ?? "")
      cell.z = "@"
    }
  }

  worksheet["!cols"] = columns.map((col, idx) => {
    if (typeof col.width === "number") return { wch: col.width }
    let maxLen = col.header.length
    for (let r = 0; r < rows.length; r += 1) {
      const cellVal = formatCellString(aoa[r + 1]?.[idx])
      const firstLineLen = cellVal.split(/\r?\n/, 1)[0]?.length ?? 0
      if (firstLineLen > maxLen) maxLen = firstLineLen
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 2)) }
  })

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeSheetName(sheetName))
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
  triggerBlobDownload(blob, ensureExtension(filename, "xlsx"))
}
