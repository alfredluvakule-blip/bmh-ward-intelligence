/** Structured content extracted from a document, preserving its layout as far as needed for analysis. */
export type Block =
  | { kind: 'paragraph'; text: string; heading?: boolean }
  | { kind: 'table'; rows: string[][]; sheet?: string }
  | { kind: 'page'; number: number }

export interface Extraction {
  blocks: Block[]
  pageCount?: number
  ocrUsed: boolean
  ocrConfidence?: number // 0-100, mean word confidence
  warnings: string[]
}

export function blocksToText(blocks: Block[]): string {
  const out: string[] = []
  for (const b of blocks) {
    if (b.kind === 'paragraph') out.push(b.text)
    else if (b.kind === 'table') {
      if (b.sheet) out.push(`[Sheet: ${b.sheet}]`)
      for (const r of b.rows) out.push(r.map((c) => c.replace(/\s*\n\s*/g, ' / ')).join(' | '))
    } else out.push(`--- page ${b.number} ---`)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Split plain text into paragraph blocks (used for PDF text, OCR output and plain text files). */
export function textToBlocks(text: string): Block[] {
  return text.split(/\r?\n/).map((l) => l.replace(/\s+$/g, '')).filter((l) => l.trim().length > 0)
    .map((text) => ({ kind: 'paragraph' as const, text: text.trim() }))
}
