import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tool, withTempDir } from './tools'

export interface OcrResult { text: string; confidence: number }

const LANGS = process.env.OCR_LANGUAGES ?? 'swa+eng'

/**
 * OCR an image with Tesseract (Kiswahili + English). Returns text with line breaks preserved and the
 * mean word confidence (0-100) so low-quality scans can be flagged for human verification.
 */
export async function ocrImage(buf: Buffer, ext = '.png'): Promise<OcrResult> {
  return withTempDir(async (dir) => {
    const input = join(dir, `img${ext}`)
    await writeFile(input, buf)
    // TSV gives word-level confidence; psm 3 = automatic page segmentation
    const tsv = await tool('tesseract', [input, 'stdout', '-l', LANGS, '--psm', '3', 'tsv'], 180_000)
    return parseTesseractTsv(tsv)
  })
}

export function parseTesseractTsv(tsv: string): OcrResult {
  const lines = new Map<string, string[]>()
  const confs: number[] = []
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t')
    if (c.length < 12 || c[0] !== '5') continue
    const word = c[11]?.trim()
    const conf = Number(c[10])
    if (!word) continue
    if (conf >= 0) confs.push(conf)
    const key = `${c[2].padStart(4, '0')}-${c[3].padStart(4, '0')}-${c[4].padStart(4, '0')}`
    lines.set(key, [...(lines.get(key) ?? []), word])
  }
  const keys = [...lines.keys()].sort()
  let text = ''
  let prevBlock = ''
  for (const k of keys) {
    const block = k.slice(0, 9)
    if (text && block !== prevBlock) text += '\n'
    text += lines.get(k)!.join(' ') + '\n'
    prevBlock = block
  }
  const confidence = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0
  return { text: text.trim(), confidence: Math.round(confidence * 100) / 100 }
}

/** Render PDF pages to PNG (300 dpi) and OCR each page. */
export async function ocrPdf(buf: Buffer, maxPages = 60): Promise<{ pages: OcrResult[] }> {
  return withTempDir(async (dir) => {
    const input = join(dir, 'doc.pdf')
    await writeFile(input, buf)
    await tool('pdftoppm', ['-r', '300', '-png', '-l', String(maxPages), input, join(dir, 'page')], 300_000)
    const files = (await readdir(dir)).filter((f) => f.startsWith('page') && f.endsWith('.png')).sort()
    const pages: OcrResult[] = []
    for (const f of files) pages.push(await ocrImage(await readFile(join(dir, f)), '.png'))
    return { pages }
  })
}
