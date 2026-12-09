import ExcelJS from 'exceljs'
import type { Block } from '../types'

/** Extract every worksheet of an .xlsx as a table block (formulas give their cached results). */
export async function extractXlsx(buf: Buffer): Promise<Block[]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as unknown as ArrayBuffer)
  const blocks: Block[] = []
  wb.eachSheet((ws) => {
    const rows: string[][] = []
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = []
      const n = row.cellCount
      for (let i = 1; i <= n; i++) cells.push(cellText(row.getCell(i)))
      while (cells.length && !cells[cells.length - 1].trim()) cells.pop()
      if (cells.some((c) => c.trim())) rows.push(cells)
    })
    if (rows.length) blocks.push({ kind: 'table', sheet: ws.name, rows })
  })
  return blocks
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('')
    if ('result' in v) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result ?? '')
    if ('text' in v) return String(v.text)
    if ('error' in v) return ''
  }
  return String(v).trim()
}

/** Minimal RFC 4180 CSV parser. */
export function extractCsv(text: string): Block[] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  const delim = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim())) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim())) rows.push(row)
  return rows.length ? [{ kind: 'table', rows }] : []
}
