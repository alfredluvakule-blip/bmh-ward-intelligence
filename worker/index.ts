/**
 * Background document processor.
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run worker          # runs continuously
 *   … npm run worker -- --once                                         # empties the queue, then exits
 * Needs on the machine: poppler-utils (pdftotext, pdftoppm), tesseract-ocr with swa+eng, LibreOffice (for .doc/.xls).
 * See worker/Dockerfile.
 */
import { hostname } from 'node:os'
import { createClient } from '@supabase/supabase-js'
import { PermanentError, processDocument, type DocRow } from './process'
import type { OrgUnit } from './sections'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1) }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 2))
const POLL_MS = Number(process.env.POLL_INTERVAL_MS ?? 5000)
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS ?? 3)
const DOC_TIMEOUT_MS = Number(process.env.DOCUMENT_TIMEOUT_MS ?? 15 * 60 * 1000)
const WORKER_ID = process.env.WORKER_ID ?? `${hostname()}-${process.pid}`
const once = process.argv.includes('--once')

let units: OrgUnit[] = []
let unitsLoadedAt = 0
let stopping = false

const log = (m: string) => console.log(`${new Date().toISOString()} [${WORKER_ID}] ${m}`)

async function loadUnits() {
  if (Date.now() - unitsLoadedAt < 5 * 60 * 1000 && units.length) return
  const [d, w] = await Promise.all([
    sb.from('departments').select('id, name, aliases, expected_reports_per_day').eq('active', true),
    sb.from('wards').select('id, department_id, name, aliases').eq('active', true),
  ])
  if (d.error || w.error) throw new Error(`Loading departments failed: ${d.error?.message ?? w.error?.message}`)
  units = [
    ...d.data!.map((x) => ({ id: x.id, departmentId: x.id, name: x.name, aliases: x.aliases ?? [], kind: 'department' as const, reports: x.expected_reports_per_day > 0 })),
    ...w.data!.map((x) => ({ id: x.id, departmentId: x.department_id, name: x.name, aliases: x.aliases ?? [], kind: 'ward' as const })),
  ]
  unitsLoadedAt = Date.now()
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Processing took longer than ${Math.round(ms / 60000)} minutes`)), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}

async function handle(doc: DocRow) {
  const started = Date.now()
  log(`processing ${doc.id} ${doc.original_filename}`)
  try {
    await withTimeout(processDocument(sb, doc, units, (m) => log(`  ${m}`)), DOC_TIMEOUT_MS)
    log(`done ${doc.id} in ${((Date.now() - started) / 1000).toFixed(1)}s`)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const attempts = doc.retry_count + 1
    const permanent = e instanceof PermanentError
    const giveUp = permanent || attempts >= MAX_ATTEMPTS
    log(`${giveUp ? 'FAILED' : 'retry later'} ${doc.id}: ${msg}`)
    await sb.from('documents').update({
      processing_status: giveUp ? 'failed' : 'queued',
      processing_error: giveUp ? msg : `Attempt ${attempts} failed: ${msg}. Retrying automatically.`,
      retry_count: attempts,
      next_attempt_at: giveUp ? null : new Date(Date.now() + 2 ** attempts * 60_000).toISOString(),
      locked_at: null, locked_by: null,
    }).eq('id', doc.id)
  }
}

async function tick(): Promise<number> {
  await loadUnits()
  const { data, error } = await sb.rpc('claim_documents', { p_worker: WORKER_ID, p_limit: CONCURRENCY })
  if (error) throw new Error(`claim failed: ${error.message}`)
  const docs = (data ?? []) as DocRow[]
  await Promise.all(docs.map(handle))
  return docs.length
}

async function main() {
  log(`worker started (concurrency ${CONCURRENCY}${once ? ', once' : ''})`)
  process.on('SIGTERM', () => { stopping = true })
  process.on('SIGINT', () => { stopping = true })
  while (!stopping) {
    let n = 0
    try { n = await tick() } catch (e) { log(`error: ${e instanceof Error ? e.message : e}`) }
    if (n === 0) {
      if (once) break
      await new Promise((r) => setTimeout(r, POLL_MS))
    }
  }
  log('worker stopped')
}

void main()
