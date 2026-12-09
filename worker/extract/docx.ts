import JSZip from 'jszip'
import { DOMParser, type Element } from '@xmldom/xmldom'
import type { Block } from '../types'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

/** Extract paragraphs and tables (with nested tables flattened into cells) from a .docx, in document order. */
export async function extractDocx(buf: Buffer): Promise<{ blocks: Block[]; images: { name: string; data: Buffer }[] }> {
  const zip = await JSZip.loadAsync(buf)
  const xml = await zip.file('word/document.xml')?.async('string')
  if (!xml) throw new Error('Not a valid Word document (word/document.xml missing)')
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const body = doc.getElementsByTagNameNS(W, 'body')[0]
  const blocks: Block[] = []
  if (body) walk(body, blocks)

  const images: { name: string; data: Buffer }[] = []
  for (const name of Object.keys(zip.files)) {
    if (/^word\/media\/.+\.(png|jpe?g|gif|bmp|tiff?)$/i.test(name)) {
      images.push({ name: name.split('/').pop()!, data: await zip.file(name)!.async('nodebuffer') })
    }
  }
  return { blocks, images }
}

function children(el: Element): Element[] {
  const out: Element[] = []
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n as Element)
  return out
}

function walk(el: Element, out: Block[]) {
  for (const c of children(el)) {
    if (c.namespaceURI === W && c.localName === 'p') {
      const text = paragraphText(c)
      if (text.trim()) out.push({ kind: 'paragraph', text: text.trim(), heading: isHeading(c) || undefined })
    } else if (c.namespaceURI === W && c.localName === 'tbl') {
      const rows = tableRows(c)
      if (rows.length) out.push({ kind: 'table', rows })
    } else if (c.localName === 'sdt' || c.localName === 'sdtContent' || c.localName === 'customXml') {
      walk(c, out)
    }
  }
}

function paragraphText(p: Element): string {
  let s = ''
  const visit = (el: Element) => {
    for (const c of children(el)) {
      if (c.namespaceURI !== W) { if (c.localName === 'AlternateContent' || c.localName === 'Fallback') continue; visit(c); continue }
      switch (c.localName) {
        case 't': s += c.textContent ?? ''; break
        case 'tab': s += '\t'; break
        case 'br': case 'cr': s += '\n'; break
        case 'noBreakHyphen': s += '-'; break
        case 'delText': break // tracked deletions are not part of the report
        case 'drawing': case 'pict': break
        case 'txbxContent': for (const tp of children(c)) if (tp.localName === 'p') s += paragraphText(tp) + '\n'; break
        default: visit(c)
      }
    }
  }
  visit(p)
  return s.replace(/[ \t]+/g, ' ')
}

function isHeading(p: Element): boolean {
  const style = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') ?? ''
  return /heading|title/i.test(style)
}

function tableRows(tbl: Element): string[][] {
  const rows: string[][] = []
  for (const tr of children(tbl)) {
    if (tr.localName !== 'tr') continue
    const cells: string[] = []
    for (const tc of children(tr)) {
      if (tc.localName !== 'tc') continue
      const parts: string[] = []
      for (const c of children(tc)) {
        if (c.localName === 'p') { const t = paragraphText(c).trim(); if (t) parts.push(t) }
        else if (c.localName === 'tbl') for (const r of tableRows(c)) parts.push(r.join(' | '))
      }
      cells.push(parts.join('\n'))
    }
    if (cells.some((x) => x.trim())) rows.push(cells)
  }
  return rows
}
