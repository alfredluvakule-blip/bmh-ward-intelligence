import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tool, withTempDir } from './tools'
import { ocrPdf } from './ocr'
import { textToBlocks, type Block, type Extraction } from '../types'
import { PermanentError } from '../errors'

/** Text PDFs are read directly; pages with almost no text (scans, photos) are OCRed. */
export async function extractPdf(buf: Buffer): Promise<Extraction> {
  const pagesText = await withTempDir(async (dir) => {
    const input = join(dir, 'doc.pdf')
    await writeFile(input, buf)
    if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF')) throw new PermanentError('This is not a valid PDF file')
    try {
      const out = await tool('pdftotext', ['-layout', '-enc', 'UTF-8', input, '-'], 120_000)
      return out.split('\f')
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/password|encrypt/i.test(msg)) throw new PermanentError('The PDF is password-protected')
      if (/trailer|xref|May not be a PDF/i.test(msg)) throw new PermanentError('The PDF file is damaged and cannot be read')
      throw e
    }
  })
  if (pagesText.length && pagesText[pagesText.length - 1].trim() === '') pagesText.pop()
  const textChars = pagesText.reduce((n, p) => n + p.replace(/\s/g, '').length, 0)
  const scanned = pagesText.length === 0 || textChars / Math.max(1, pagesText.length) < 40

  const blocks: Block[] = []
  const warnings: string[] = []
  if (!scanned) {
    pagesText.forEach((p, i) => {
      blocks.push({ kind: 'page', number: i + 1 })
      blocks.push(...textToBlocks(p.replace(/ {3,}/g, '   ')))
    })
    return { blocks, pageCount: pagesText.length, ocrUsed: false, warnings }
  }
  const { pages } = await ocrPdf(buf)
  pages.forEach((p, i) => {
    blocks.push({ kind: 'page', number: i + 1 })
    blocks.push(...textToBlocks(p.text))
  })
  const conf = pages.length ? pages.reduce((a, p) => a + p.confidence, 0) / pages.length : 0
  if (pages.length >= 60) warnings.push('Only the first 60 pages were OCRed')
  return { blocks, pageCount: pages.length, ocrUsed: true, ocrConfidence: Math.round(conf * 100) / 100, warnings }
}
